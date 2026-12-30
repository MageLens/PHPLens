<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;

require '/opt/report/vendor/autoload.php';
require __DIR__ . '/manifest.php';

Php\reportCoverage('applicationIdentity', commands: false);
