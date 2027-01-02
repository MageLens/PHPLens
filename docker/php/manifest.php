<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;

require_once '/opt/php-coverage/index.php';
require_once '/opt/pcov-tools/pcov_manifest_tools.php';
require_once __DIR__ . '/project.php';

function applicationIdentity(): array
{
    require_once '/application/docker/shopware/identity.php';
    return shopwareCoverageIdentity();
}

if (realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    Php\prepareManifest(applicationIdentity());
}
