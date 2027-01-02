<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;

require_once '/opt/php-coverage/report-contract.php';

Php\assertReportCoverage(
    compressed: false,
    sidecar: static function (string $record, string $run): void {
        file_put_contents("$record.twig.json", json_encode(['run' => $run, 'hits' => []]));
    },
);
