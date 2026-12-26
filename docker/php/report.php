<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;
use SebastianBergmann\CodeCoverage\Report\Clover;

require '/opt/report/vendor/autoload.php';
require __DIR__ . '/manifest.php';
require_once '/opt/php-coverage/index.php';

(new Php\Collection())->stop();

$runData = json_decode(file_get_contents('/coverage/run.json'), true, flags: JSON_THROW_ON_ERROR);
$run = $runData['id'];
$state = json_decode(file_get_contents('/coverage/collector.json'), true, flags: JSON_THROW_ON_ERROR);
$requests = [];
$result = Php\mergeRecords("/coverage/raw/php/$run", $run, $state, applicationIdentity()['identity']['id'],
    static function (string $name, array $metadata) use (&$requests): void {
        $requests[] = $metadata;
    });
$merged = $result['merged'];
if ($state['manifest'] === null) {
    $files = array_keys($merged);
    sort($files, SORT_STRING);
    // Unvisited files belong in the report with zero hits. A native manifest is
    // reusable only once HTTP requests have discovered every file in its scope.
    if ($files === array_keys($state['scope'])) {
        // New immutable generations are published at unique paths, never overwritten.
        pcov_manifest_bootstrap($state['manifestTarget'], $state['identity']['id'], array_values($result['paths']));
        if (pcov_record_load($state['manifestTarget'])['fingerprints'] !== $state['scope']) {
            throw new RuntimeException('Manifest fingerprints do not match the complete source inventory');
        }
        pcov_atomic_publish($state['manifestPointer'], $state['manifestTarget']);
    }
}
$runner = ($runData['runner'] ?? 'cypress') === 'playwright' ? 'Playwright' : 'Cypress';
$coverage = Php\reportData($state['scope'], $merged, $runData['sources'], "$runner HTTP run $run");
$report = $coverage->getReport();
(new Clover)->process($report, '/coverage/php/clover.xml');
$total = $report->numberOfExecutableLines();
$covered = $report->numberOfExecutedLines();
file_put_contents('/coverage/php/coverage-summary.json', json_encode([
    'run' => $run, 'metric' => 'lines', 'lineScope' => 'php-only', 'sourceRoot' => '/source',
    'total' => $total, 'covered' => $covered,
    'percent' => $total ? round(100 * $covered / $total, 2) : 0, 'requests' => $requests,
    'collection' => $state['manifest'] ? 'manifest' : 'full-discovery',
    'deploymentId' => $state['identity']['id'], 'manifest' => $state['manifestTarget'],
    'cache' => array_count_values(array_column($requests, 'cache')),
    'undiscovered' => array_values(array_diff(array_keys($state['scope']), array_keys($merged))),
], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR) . "\n");
file_put_contents('/coverage/php/merged-lines.json', json_encode($merged, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));
$lines = [];
foreach ($coverage->getData()->lineCoverage() as $file => $hits) {
    $lines[substr($file, strlen('/source/'))] = (object) array_map(static fn(?array $tests): int => $tests ? 1 : 0, $hits);
}
file_put_contents('/coverage/php/line-coverage.json', json_encode($lines, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR) . "\n");
printf("PHP: %d/%d lines (%.2f%%), %d HTTP records\n", $covered, $total, $total ? 100 * $covered / $total : 0, count($requests));
