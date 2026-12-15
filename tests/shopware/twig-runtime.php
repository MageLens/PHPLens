<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Composer\Autoload\ClassLoader;
use MageLens\TwigCodeCoverage\TemplateParser;
use Twig\Environment;
use Twig\Loader\FilesystemLoader;
use Twig\Source;
use Twig\TwigFunction;

require 'vendor/autoload.php';
require '/tools/twig-parser-bootstrap.php';
$parserLoader = new ClassLoader();
$namespace = 'MageLens\TwigCodeCoverage\\';
$composerDirectory = '/cache/phplens-twig-parser/vendor/composer';
$lockFile = '/tools/twig-parser/composer.lock';
$parserLoader->setPsr4($namespace, phplensTwigParserPaths($composerDirectory, $lockFile));
$parserLoader->register(prepend: true);
require '/tools/twig-visitor.php';

function expectSame(mixed $expected, mixed $actual, string $message): void
{
    if ($expected !== $actual) {
        throw new RuntimeException($message . "\n" . json_encode(compact('expected', 'actual'), JSON_THROW_ON_ERROR));
    }
}

$directory = sys_get_temp_dir() . '/phplens-twig-runtime-' . bin2hex(random_bytes(8));
mkdir($directory);
try {
    copy("$composerDirectory/autoload_psr4.php", "$directory/autoload_psr4.php");
    file_put_contents("$directory/installed.php", "<?php return ['versions' => ['magelens/twig-code-coverage' => ['reference' => 'stale']]];");
    try {
        phplensTwigParserPaths($directory, $lockFile);
        throw new LogicException('A stale Twig parser was accepted');
    } catch (RuntimeException $error) {
        expectSame('The installed Twig template parser does not match the PHPLens lockfile. Run ./install.sh to update it.',
            $error->getMessage(), 'Wrong stale parser diagnostic');
    }

    $sources = [
        'base.twig' => '{% block item %}base{% endblock %}',
        'dynamic.twig' => <<<'TWIG'
{% import 'macros.twig' as helpers %}
{% include target %}
{{ helpers.label(value) }}
TWIG,
        'macros.twig' => <<<'TWIG'
{% macro label(value) %}
<span>{{ value }}</span>
{% endmacro %}
TWIG,
        'outside.twig' => '<strong>Out of scope</strong>',
        'logic.twig' => <<<'TWIG'
{% if (first and observe('and')) or (second and not observe('or')) %}
Matched
{% else %}
Unmatched
{% endif %}
TWIG,
        'ambiguous.twig' => <<<'TWIG'
{% if first %}{% endif %}{% if second %}
Left
{% else %}
Right
{% endif %}
TWIG,
        'probe.twig' => "{% if first %}{% embed 'base.twig' %}{% block item %}{{ parent() }}{{ value }}{% endblock %}{% endembed %}{% else %}{% embed 'base.twig' %}{% block item %}second{% endblock %}{% endembed %}{% endif %}",
    ];
    foreach ($sources as $name => $source) {
        file_put_contents("$directory/$name", $source);
    }
    $loader = new class($directory) extends FilesystemLoader {
        public function getSourceContext(string $name): Source
        {
            $source = parent::getSourceContext($name);

            return new Source($source->getCode(), $name, '/var/www/html/' . $name);
        }
    };
    $normal = new Environment($loader, ['use_yield' => true]);
    $calls = [];
    $observe = new TwigFunction('observe', static function (string $operator) use (&$calls): bool {
        $calls[] = $operator;

        return $operator === 'and';
    });
    $normal->addFunction($observe);
    $ambiguous = new Source($sources['ambiguous.twig'], 'ambiguous.twig');
    expectSame([['line' => 3, 'kind' => 'else', 'reason' => 'Multiple if tags start on line 1, so this branch cannot be attributed.']],
        PhplensTwigControls::diagnostics(PhplensTwigControls::scan($normal->tokenize($ambiguous))),
        'An ambiguous branch must have a source diagnostic');
    $instrumented = new Environment($loader, ['use_yield' => true]);
    $runFile = "$directory/run.json";
    $baselineFile = "$directory/baseline.json";
    file_put_contents($runFile, json_encode(['twigSources' => array_values(array_diff(array_keys($sources), ['outside.twig']))], JSON_THROW_ON_ERROR));
    $instrumented->addFunction($observe);
    $instrumented->addExtension(new PhplensTwigExtension($runFile));

    $context = ['first' => true, 'value' => '<partial> & text'];
    $expected = $normal->render('probe.twig', $context);
    expectSame('base&lt;partial&gt; &amp; text', $expected, 'Normal rendering must escape the output');
    expectSame($expected, $instrumented->render('probe.twig', $context), 'Warm-up must preserve output');
    expectSame([], PhplensTwigHits::blockRecords($baselineFile, 'test'), 'Warm-up must leave no block hits');

    $parser = new TemplateParser($normal);
    $base = $parser->parse(new Source($sources['base.twig'], 'base.twig'));
    $probe = $parser->parse(new Source($sources['probe.twig'], 'probe.twig'));
    [$first, $second] = $probe['blocks'];
    expectSame($first['line'], $second['line'], 'Fixture blocks should share a line');
    if ($first['id'] === $second['id']) {
        throw new RuntimeException('Each definition must have a distinct parser ID');
    }
    file_put_contents($baselineFile, json_encode(['run' => 'test', 'files' => [$base, $probe]], JSON_THROW_ON_ERROR));

    PhplensTwigHits::start();
    expectSame($expected, $instrumented->render('probe.twig', $context), 'Collection must preserve escaping and parent output');
    expectSame($expected, $instrumented->render('probe.twig', $context), 'Repeated rendering must preserve output');
    expectSame(['base.twig' => [$base['blocks'][0]['id']], 'probe.twig' => [$first['id']]],
        PhplensTwigHits::blockRecords($baselineFile, 'test'), 'Cached blocks must record the exact first override and parent once');

    PhplensTwigHits::start();
    $context['first'] = false;
    expectSame($normal->render('probe.twig', $context), $instrumented->render('probe.twig', $context), 'Second override must preserve output');
    expectSame(['probe.twig' => [$second['id']]], PhplensTwigHits::blockRecords($baselineFile, 'test'),
        'The second override must record its own ID without the parent');

    $dynamic = $parser->parse(new Source($sources['dynamic.twig'], 'dynamic.twig'));
    expectSame(['import', 'include'], array_column($dynamic['references'], 'syntax'), 'Macro import and dynamic include must be discoverable');
    expectSame(['kind' => 'unresolved', 'values' => []], $dynamic['references'][1]['target'],
        'A dynamic include target must be unresolved in the parser');

    PhplensTwigHits::start();
    $context['target'] = 'outside.twig';
    $expected = $normal->render('dynamic.twig', $context);
    expectSame(true, str_contains($expected, '<strong>Out of scope</strong>'), 'Out-of-scope include must still render');
    expectSame(true, str_contains($expected, '<span>&lt;partial&gt; &amp; text</span>'), 'Macro output must be escaped');
    expectSame($expected, $instrumented->render('dynamic.twig', $context), 'Macro and dynamic include must preserve output');
    expectSame(['dynamic.twig' => [3], 'macros.twig' => [2]], PhplensTwigHits::records(),
        'Macro and escaped output must map to their original templates');

    foreach ([[true, [1, 2]], [false, [1, 4]]] as [$second, $lines]) {
        PhplensTwigHits::start();
        $context = ['first' => false, 'second' => $second];
        expectSame($normal->render('ambiguous.twig', $context), $instrumented->render('ambiguous.twig', $context),
            'Same-line control tags must preserve output');
        expectSame(['ambiguous.twig' => $lines], PhplensTwigHits::records(),
            'An ambiguous else clause is unmeasured while its body is attributed');
    }

    foreach ([[true, true, ['and']], [true, false, ['and']], [false, true, ['or']], [false, false, []]] as [$first, $second, $expectedCalls]) {
        $context = compact('first', 'second');
        $calls = [];
        $expected = $normal->render('logic.twig', $context);
        expectSame($expectedCalls, $calls, 'Normal Twig must short-circuit the condition');
        $calls = [];
        PhplensTwigHits::start();
        expectSame($expected, $instrumented->render('logic.twig', $context), 'Boolean output must be preserved');
        expectSame($expectedCalls, $calls, 'Instrumentation must preserve operand evaluation');
        expectSame(['logic.twig' => $first || $second ? [1, 2] : [1, 3, 4]], PhplensTwigHits::records(),
            'Boolean combination must cover only the evaluated condition and selected body');
    }

    PhplensTwigHits::start();
    PhplensTwigHits::block('probe.twig', 1, 999, 'item');
    try {
        PhplensTwigHits::blockRecords($baselineFile, 'test');
        throw new LogicException('An unresolved block was accepted');
    } catch (RuntimeException $error) {
        expectSame('Twig block is missing from the baseline: probe.twig:1:999:item', $error->getMessage(), 'Wrong block diagnostic');
    }
} finally {
    foreach (glob("$directory/*") as $file) {
        unlink($file);
    }
    rmdir($directory);
}
echo "Twig runtime verified: embed and parent blocks, warm-up, cached rendering, escaping, macro imports, dynamic includes, ambiguous clauses and boolean short-circuiting.\n";
