/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {domainFixture} = require('@magelens/core/compose-project/v1/contract');

test('Shopware installations default to shopware.test', t => {
    const helper = path.resolve(__dirname, '../../bin/compose-project');
    const {file, run} = domainFixture(t, helper, '');
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'shopware.test');
    assert.match(fs.readFileSync(file, 'utf8'), /^APPLICATION_DOMAIN=shopware\.test$/m);
});
