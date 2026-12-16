/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {workspace} = require('../compose-workspace.cjs');

test('fresh Shopware installation without .env uses the shopware project name and default ports', t => {
    const f = workspace(t);
    assert.equal(f.install().status, 29);
    assert.equal(f.read('.runtime/compose-project-name'), 'shopware\n');
    assert.match(f.read('.env'), /^COMPOSE_PROJECT_NAME=shopware$/m);
    assert.match(f.read('.env'), /^APPLICATION_PORT=80\nAPPLICATION_HTTPS_PORT=443\nRUNNER_VIEW_PORT=6080$/m);
    assert.equal(f.resolve().stdout, 'shopware');
});
