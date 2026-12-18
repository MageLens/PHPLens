<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

function project(): array
{
    return json_decode(file_get_contents(getenv('COVERAGE_PROJECT_FILE') ?: '/application/project.json'), true, flags: JSON_THROW_ON_ERROR);
}

