<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Twig\Attribute\YieldReady;
use Twig\Compiler;
use Twig\Environment;
use Twig\Extension\AbstractExtension;
use Twig\Node\BlockNode;
use Twig\Node\Expression\AbstractExpression;
use Twig\Node\ForNode;
use Twig\Node\IfNode;
use Twig\Node\Node;
use Twig\Node\Nodes;
use Twig\Node\PrintNode;
use Twig\Node\TextNode;
use Twig\NodeVisitor\NodeVisitorInterface;
use Twig\Source;
use Twig\Token;

require_once __DIR__ . '/twig-hits.php';

#[YieldReady]
final class PhplensTwigStatement extends Node
{
    public function __construct(private string $path, private array $lines)
    {
        parent::__construct();
    }

    public function compile(Compiler $compiler): void
    {
        $compiler->write('\PhplensTwigHits::hit(')->string($this->path);
        foreach ($this->lines as $line) {
            $compiler->raw(', ')->repr($line);
        }
        $compiler->raw(");\n");
    }
}

#[YieldReady]
final class PhplensTwigExpression extends AbstractExpression
{
    public function __construct(AbstractExpression $expression, private string $path, private int $line)
    {
        parent::__construct(['expression' => $expression], [], $expression->getTemplateLine());
    }

    public function compile(Compiler $compiler): void
    {
        $compiler->raw('(\PhplensTwigHits::hit(')->string($this->path)->raw(', ')->repr($this->line)
            ->raw(') ? null : ')->subcompile($this->getNode('expression'))->raw(')');
    }
}

final class PhplensTwigVisitor implements NodeVisitorInterface
{
    private array $scope;
    private ?Source $source = null;
    private array $controls = [];

    public function __construct()
    {
        $run = json_decode(file_get_contents('/coverage/run.json'), true, flags: JSON_THROW_ON_ERROR);
        $this->scope = array_fill_keys($run['twigSources'], true);
    }

    public function getPriority(): int
    {
        // After escaping and before Twig can replace output nodes with optimized forms.
        return 10;
    }

    public function enterNode(Node $node, Environment $env): Node
    {
        return $node;
    }

    public function leaveNode(Node $node, Environment $env): Node
    {
        $source = $node->getSourceContext();
        $path = $source?->getPath() ?? '';
        if (!str_starts_with($path, '/var/www/html/')) {
            return $node;
        }

        $file = substr($path, strlen('/var/www/html/'));
        if (!isset($this->scope[$file])) {
            return $node;
        }

        $line = $node->getTemplateLine();
        if ($node instanceof TextNode) {
            $lines = [];
            foreach (explode("\n", $node->getAttribute('data')) as $offset => $text) {
                if (trim($text) !== '') {
                    $lines[] = $line + $offset;
                }
            }

            return $lines === [] ? $node : new Nodes([new PhplensTwigStatement($file, $lines), $node]);
        }

        if ($node instanceof PrintNode) {
            return new Nodes([new PhplensTwigStatement($file, [$line]), $node]);
        }

        if ($node instanceof BlockNode) {
            $node->setNode('body', new Nodes([new PhplensTwigStatement($file, [$line]), $node->getNode('body')]));
        }

        if ($node instanceof IfNode || $node instanceof ForNode) {
            $control = $this->controlFor($source, $env, $node instanceof IfNode ? 'if' : 'for', $line);
            if ($node instanceof IfNode) {
                $tests = $node->getNode('tests');
                $tests->setNode('0', new PhplensTwigExpression($tests->getNode('0'), $file, $line));
                foreach ($control['elseif'] ?? [] as $index => $branch) {
                    $key = ($index + 1) * 2;
                    if ($tests->hasNode((string) $key)) {
                        $tests->setNode((string) $key, new PhplensTwigExpression($tests->getNode((string) $key), $file, $branch));
                    }
                }
            } else {
                $node->setNode('seq', new PhplensTwigExpression($node->getNode('seq'), $file, $line));
            }

            if (isset($control['else']) && $node->hasNode('else')) {
                $else = $node->getNode('else');
                $probe = new PhplensTwigStatement($file, [$control['else']]);
                if ($node instanceof ForNode) {
                    $else->setNode('body', new Nodes([$probe, $else->getNode('body')]));
                } else {
                    $node->setNode('else', new Nodes([$probe, $else]));
                }
            }
        }

        return $node;
    }

    private function controlFor(Source $source, Environment $env, string $kind, int $line): array
    {
        if ($source !== $this->source) {
            $this->source = $source;
            $this->controls = [];
            $stack = [];
            $tokens = $env->tokenize($source);
            while (!$tokens->isEOF()) {
                $token = $tokens->next();
                if (!$token->test(Token::BLOCK_START_TYPE)) {
                    continue;
                }

                $name = $tokens->getCurrent();
                $tag = $name->getValue();
                if ($tag === 'if' || $tag === 'for') {
                    $index = $name->getLine();
                    $stack[] = [$tag, $index];
                    // Distinct control structures on the same line cannot be distinguished by the AST line.
                    $this->controls[$tag][$index][] = [];
                } elseif ($tag === 'endif' || $tag === 'endfor') {
                    array_pop($stack);
                } elseif (($tag === 'elseif' || $tag === 'else') && $stack !== []) {
                    [$parent, $index] = end($stack);
                    $entry = array_key_last($this->controls[$parent][$index]);
                    if ($tag === 'elseif') {
                        $this->controls[$parent][$index][$entry]['elseif'][] = $token->getLine();
                    } else {
                        $this->controls[$parent][$index][$entry]['else'] = $token->getLine();
                    }
                }
            }
        }

        $controls = $this->controls[$kind][$line] ?? [];

        return count($controls) === 1 ? $controls[0] : [];
    }
}

final class PhplensTwigExtension extends AbstractExtension
{
    public function getNodeVisitors(): array
    {
        return [new PhplensTwigVisitor()];
    }
}
