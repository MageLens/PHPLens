/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {runnerVersions, verifyCypress, verifyPlaywright} = require('@magelens/core/browser-runner/v1');

test('only Core selects Cypress, its coverage adapter and Playwright versions for coverage and installer acceptance', () => {
    const {devDependencies} = require('../package.json');
    const {packages} = require('../package-lock.json');
    const core = packages['node_modules/@magelens/core'];
    for (const name of ['cypress', '@cypress/code-coverage', '@playwright/test']) {
        assert.equal(devDependencies[name], '*');
        assert.equal(packages[''].devDependencies[name], '*');
        assert.equal(core.peerDependencies[name], runnerVersions[name]);
        assert.equal(packages['node_modules/' + name].version, runnerVersions[name]);
    }
    for (const name of ['playwright', 'playwright-core']) {
        assert.equal(devDependencies[name], undefined);
        assert.equal(packages['node_modules/' + name].version, runnerVersions['@playwright/test']);
    }
    verifyCypress(require('cypress/package.json').version);
    verifyPlaywright();
});
