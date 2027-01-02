<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

// Run in a disposable container with writable /coverage and /pcov-state.
declare(strict_types=1);
use MageLens\Core\PhpCoverage\V1 as Php;

require dirname(__DIR__) . '/node_modules/@magelens/core/php-coverage/v1/collection-contract.php';
Php\assertCollectionLifecycle('/coverage', '/pcov-state');
