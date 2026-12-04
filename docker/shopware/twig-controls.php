<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Twig\Token;
use Twig\TokenStream;

final class PhplensTwigControls
{
    public static function scan(TokenStream $tokens): array
    {
        $controls = [];
        $stack = [];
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
                $controls[$tag][$index][] = [];
            } elseif ($tag === 'endif' || $tag === 'endfor') {
                array_pop($stack);
            } elseif (($tag === 'elseif' || $tag === 'else') && $stack !== []) {
                [$parent, $index] = end($stack);
                $entry = array_key_last($controls[$parent][$index]);
                if ($tag === 'elseif') {
                    $controls[$parent][$index][$entry]['elseif'][] = $token->getLine();
                } else {
                    $controls[$parent][$index][$entry]['else'] = $token->getLine();
                }
            }
        }
        return $controls;
    }

    public static function diagnostics(array $controls): array
    {
        $diagnostics = [];
        foreach ($controls as $tag => $openers) {
            foreach ($openers as $line => $instances) {
                if (count($instances) < 2) {
                    continue;
                }

                $clauses = [];
                foreach ($instances as $instance) {
                    foreach ($instance['elseif'] ?? [] as $branch) {
                        $clauses[] = ['line' => $branch, 'kind' => 'elseif'];
                    }
                    if (isset($instance['else'])) {
                        $clauses[] = ['line' => $instance['else'], 'kind' => $tag === 'for' ? 'for_else' : 'else'];
                    }
                }
                foreach ($clauses as $clause) {
                    $diagnostics[] = [...$clause, 'reason' => "Multiple $tag tags start on line $line, so this branch cannot be attributed."];
                }
            }
        }

        return $diagnostics;
    }
}
