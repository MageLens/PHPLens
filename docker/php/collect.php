<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;

// CLI setup must not contribute to browser coverage.
if (PHP_SAPI !== 'fpm-fcgi') return;
require_once '/opt/php-coverage/index.php';

(new Php\Collection())->collect(Php\requestToken(), static function (string $token): callable {
    $baseline = '/coverage/twig-baseline.json';
    if (!is_file($baseline)) return static fn() => [];
    require_once '/tools/twig-hits.php';
    PhplensTwigHits::start();
    return static function (string $record) use ($baseline, $token): array {
        $json = json_encode([
            'run' => $token,
            'hits' => (object) PhplensTwigHits::records(),
            'blockHits' => (object) PhplensTwigHits::blockRecords($baseline, $token),
        ], JSON_THROW_ON_ERROR);
        if (file_put_contents($record . '.twig.json', $json) !== strlen($json)) {
            throw new RuntimeException('Cannot write the Twig request record');
        }
        return [];
    };
});
