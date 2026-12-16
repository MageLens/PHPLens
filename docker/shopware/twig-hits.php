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
    /** @var array<string, array<string, true>> */
    private static array $blocks = [];

    public static function start(): void
    {
        self::$hits = [];
        self::$blocks = [];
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

    public static function block(string $path, int $line, ?int $column, string $name): void
    {
        if (self::$hits !== null) {
            self::$blocks[$path][self::blockLocation($line, $column, $name)] = true;
        }
    }

    public static function blockRecords(string $baselineFile, string $run): array
    {
        if (self::$blocks === []) {
            return [];
        }

        $baseline = json_decode(file_get_contents($baselineFile), true, flags: JSON_THROW_ON_ERROR);
        if ($baseline['run'] !== $run) {
            throw new RuntimeException('Twig block baseline does not belong to the active coverage run');
        }

        $ids = [];
        foreach ($baseline['files'] as $file) {
            $path = $file['path'];
            if (!isset(self::$blocks[$path])) {
                continue;
            }
            foreach ($file['blocks'] as $block) {
                $location = self::blockLocation($block['line'], $block['column'], $block['name']);
                $ids[$path][$location] = $block['id'];
            }
        }

        $records = [];
        foreach (self::$blocks as $path => $locations) {
            foreach (array_keys($locations) as $location) {
                $records[$path][] = $ids[$path][$location]
                    ?? throw new RuntimeException("Twig block is missing from the baseline: $path:$location");
            }
            sort($records[$path], SORT_STRING);
        }
        ksort($records, SORT_STRING);

        return $records;
    }

    private static function blockLocation(int $line, ?int $column, string $name): string
    {
        return "$line:$column:$name";
    }
}
