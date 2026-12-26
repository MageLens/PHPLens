/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {source} = require('@magelens/core/browser-runner/v1');

test('the Cypress CLI and lock match the Core source build', () => {
    const manifest = require('../package.json');
    const lock = require('../package-lock.json');
    assert.equal(manifest.devDependencies.cypress, source.version);
    assert.equal(lock.packages['node_modules/cypress'].version, source.version);
});
