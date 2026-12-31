<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;

function project(): array
{
    return Php\readJson(getenv('COVERAGE_PROJECT_FILE') ?: '/application/project.json');
}
