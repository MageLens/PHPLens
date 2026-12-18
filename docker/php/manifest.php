<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);
require_once '/opt/pcov-tools/pcov_manifest_tools.php';
require_once __DIR__ . '/project.php';

function applicationFiles(string $directory): array
{
    $files = [];
    if (is_dir($directory)) {
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($directory, FilesystemIterator::SKIP_DOTS)) as $file) {
            if ($file->isFile()) $files[] = $file->getRealPath();
        }
    }
    sort($files, SORT_STRING);
    return $files;
}

function applicationIdentity(): array
{
    require_once '/application/docker/shopware/identity.php';
    return shopwareCoverageIdentity();
}

if (realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    $state = applicationIdentity();
    $base = '/pcov-state/' . $state['identity']['id'];
    $manifest = $base . '.pcov';
    // Retain invalid generations for old records and publish a new path next time.
    $pointer = $base . '.current';
    if (is_file($pointer)) $manifest = trim(file_get_contents($pointer));
    if (is_file($manifest . '.invalid')) $manifest = $base . '-' . bin2hex(random_bytes(8)) . '.pcov';
    $state['manifestTarget'] = $manifest;
    $state['manifestPointer'] = $pointer;
    $state['manifest'] = is_file($manifest) ? $manifest : null;
    if ($state['manifest']) {
        $record = pcov_record_load($manifest);
        if ($record['record_type'] !== PCOV_RECORD_MANIFEST || $record['environment_id'] !== $state['identity']['id'] ||
            $record['fingerprints'] !== $state['scope']) {
            throw new RuntimeException('Persistent PCOV manifest does not match the authoritative source inventory. Remove .runtime/pcov/*.pcov and rerun.');
        }
    }
    file_put_contents('/coverage/collector.json', json_encode($state, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));
    echo $state['manifest'] ? "Reusing immutable PCOV manifest $manifest\n" : "Full discovery: this run will publish $manifest\n";
}
