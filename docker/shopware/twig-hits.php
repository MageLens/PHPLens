<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

final class PhplensTwigHits
{
    /** @var array<string, array<int, true>>|null */
    private static ?array $hits = null;

    public static function start(): void
    {
        self::$hits = [];
    }

    /** Always false so a probe can run before an expression without changing its value. */
    public static function hit(string $path, int ...$lines): false
    {
        if (self::$hits !== null) {
            foreach ($lines as $line) {
                self::$hits[$path][$line] = true;
            }
        }

        return false;
    }

    public static function records(): array
    {
        return array_map('array_keys', self::$hits ?? []);
    }
}
