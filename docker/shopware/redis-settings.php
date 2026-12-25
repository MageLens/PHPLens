<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

// Print locations only: a Redis address can contain a password.
$root = $argv[1];
$files = glob("$root/.env*");
if (is_dir("$root/config")) {
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator("$root/config", FilesystemIterator::SKIP_DOTS)) as $file) {
        if (in_array($file->getExtension(), ['yaml', 'yml', 'php', 'xml'], true) && !str_contains($file->getPathname(), '/zz-phplens/')) {
            $files[] = $file->getPathname();
        }
    }
}
sort($files);
foreach (array_filter($files, is_file(...)) as $file) {
    foreach (file($file) as $index => $line) {
        if (!preg_match('~^\s*(?:#|//)~', $line) && preg_match('~\b(?:redis|valkey)s?:(?://|\?)~', $line)) {
            echo substr($file, strlen($root) + 1), ':', $index + 1, "\n";
        }
    }
}
