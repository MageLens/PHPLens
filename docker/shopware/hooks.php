<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;

require_once '/opt/php-coverage/index.php';

Php\runFixtureHooks($argv[1] ?? '', static function (): iterable {
    $project = json_decode(file_get_contents('/project.json'), true, flags: JSON_THROW_ON_ERROR);
    foreach ($project['hooks'] as $relative) yield $relative => $relative;
}, continueCleanup: true, phpOptions: ['-d', 'error_reporting=-1', '-d', 'display_errors=stderr', '-d', 'log_errors=0']);
