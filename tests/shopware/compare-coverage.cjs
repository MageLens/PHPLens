/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {readJson} = require('@magelens/core/shared-coverage/v1/data');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = process.argv[2] || 'shopware-reports';
for (const installation of ['demo', 'reinstall', 'rerun', 'fresh', 'adopted', 'restored']) {
    const read = runner => readJson(path.join(root, runner, installation, 'equivalence.json'));
    assert.deepEqual(read('cypress'), read('playwright'), `PHP/JavaScript/Twig coverage differs between runners: ${installation}`);
}
console.log('Complete PHP/JavaScript/Twig source inventories and covered/uncovered outcomes match across both runners.');
