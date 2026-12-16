<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Twig\Loader\ChainLoader;
use Twig\Loader\FilesystemLoader;
use Twig\Loader\LoaderInterface;

/** @return list<string> */
function applicationTwigPaths(LoaderInterface $loader, string $root): array
{
    if ($loader instanceof ChainLoader) {
        $paths = [];
        foreach ($loader->getLoaders() as $child) {
            array_push($paths, ...applicationTwigPaths($child, $root));
        }

        return $paths;
    }
    if (!$loader instanceof FilesystemLoader) {
        return [];
    }

    $paths = [];
    foreach ($loader->getNamespaces() as $namespace) {
        foreach ($loader->getPaths($namespace) as $path) {
            // TwigBundle's filesystem loader uses the Shopware project directory.
            $absolute = str_starts_with($path, '/') ? $path : "$root/$path";
            if (!str_starts_with($absolute, "$root/")) {
                continue;
            }

            $parts = array_values(array_filter(
                explode('/', substr($absolute, strlen($root) + 1)),
                static fn(string $part): bool => $part !== '' && $part !== '.',
            ));
            $topLevel = $parts[0] ?? '';
            if ($topLevel === '') {
                continue;
            }
            // Extensions and vendors can only enter through their explicit scope.
            if (in_array($topLevel, ['custom', 'vendor', 'public'], true) || ($topLevel !== '..' && str_starts_with($topLevel, '.'))) {
                continue;
            }

            $paths[] = implode('/', $parts);
        }
    }

    return $paths;
}

/**
 * @param array<string, string> $extensions
 * @param array<string, string> $themes
 * @param list<string> $assignedThemes
 * @param callable(string): list<string> $themeViews
 * @return list<string>
 */
function scopedTwigExtensions(array $extensions, array $themes, array $assignedThemes, callable $themeViews): array
{
    $selected = array_diff_key($extensions, $themes);
    $visited = [];
    while ($assignedThemes !== []) {
        $name = array_pop($assignedThemes);
        if (isset($visited[$name])) {
            continue;
        }
        $visited[$name] = true;
        if (isset($themes[$name])) {
            $selected[$name] = $themes[$name];
        }

        foreach ($themeViews($name) as $namespace) {
            if (str_starts_with($namespace, '@') && isset($themes[substr($namespace, 1)])) {
                $assignedThemes[] = substr($namespace, 1);
            }
        }
    }

    return array_values($selected);
}
