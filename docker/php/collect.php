<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;

// Installed only into this application's FPM SAPI. CLI setup and unrelated browser
// requests cannot contribute to the report.
$token = $_SERVER['HTTP_X_APPLICATION_COVERAGE'] ?? $_COOKIE['application_coverage'] ?? '';
if (PHP_SAPI !== 'fpm-fcgi' || !is_string($token) || !preg_match('/^[a-f0-9]{32}$/D', $token)) {
    return;
}
require_once '/opt/php-coverage/index.php';
$collectionLock = (new Php\Collection())->acquire($token);
if ($collectionLock === null) return;
$record = '/coverage/raw/php/' . $token . '/' . bin2hex(random_bytes(16));
if (!function_exists('pcov\\export')) {
    file_put_contents($record . '.error', 'VitaliyBoyko PCOV native export is unavailable');
    return;
}
$state = json_decode(file_get_contents('/coverage/collector.json'), true, flags: JSON_THROW_ON_ERROR);
$twigBaseline = '/coverage/twig-baseline.json';
$twig = is_file($twigBaseline);
if ($twig) {
    require_once '/tools/twig-hits.php';
    PhplensTwigHits::start();
}
pcov\start();
// Retain the shared lock until request shutdown. Reporting takes an exclusive
// lock and closes the run, without terminating or restarting the FPM worker.
register_shutdown_function(static function () use ($record, $token, $state, $collectionLock, $twig, $twigBaseline): void {
    pcov\stop();
    try {
        if ($twig && file_put_contents($record . '.twig.json', json_encode([
            'run' => $token,
            'hits' => (object) PhplensTwigHits::records(),
            'blockHits' => (object) PhplensTwigHits::blockRecords($twigBaseline, $token),
        ], JSON_THROW_ON_ERROR)) === false) {
            throw new RuntimeException('Cannot write the Twig request record');
        }
        Php\exportRecord($record, $token, $state, [
            'uri' => $_SERVER['REQUEST_URI'],
            'method' => $_SERVER['REQUEST_METHOD'],
            'status' => http_response_code(),
        ]);
    } catch (Throwable $error) {
        file_put_contents($record . '.error', $error->getMessage());
        error_log('Application coverage: ' . $error->getMessage());
    } finally {
        fclose($collectionLock);
    }
});
