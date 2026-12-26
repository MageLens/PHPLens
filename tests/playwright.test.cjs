/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Reporter = require('../playwright/reporter.cjs');

test('Playwright honors expected failures and distinguishes skipped, interrupted and unexecuted tests', t => {
    const cwd = process.cwd();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-playwright-report-'));
    t.after(() => {process.chdir(cwd); fs.rmSync(root, {recursive: true, force: true});});
    process.chdir(root);
    fs.mkdirSync('coverage');
    fs.writeFileSync('coverage/run.json', JSON.stringify({id: 'current-run'}));
    // Last attempt, Playwright outcome and reported state.
    const states = [
        ['passed', 'expected', 'passed'], ['failed', 'unexpected', 'failed'],
        ['timedOut', 'unexpected', 'failed'], ['interrupted', 'skipped', 'failed'],
        ['skipped', 'skipped', 'skipped'], [null, 'skipped', 'pending'],
        ['failed', 'expected', 'passed'], ['passed', 'unexpected', 'failed'],
        ['passed', 'flaky', 'passed']
    ];
    const reporter = new Reporter();
    reporter.onBegin({}, {allTests: () => states.map(([status, outcome], index) => ({
        outcome: () => outcome,
        title: `scenario ${index}`, results: status ? [{status}] : [], location: {file: `spec-${index}.js`},
        annotations: [{type: 'phplens-browser', description: JSON.stringify({name: 'chrome', version: '156.0.8078.80'})}]
    }))});
    reporter.onEnd({status: 'failed'});
    const result = JSON.parse(fs.readFileSync('coverage/playwright-results.json'));
    assert.equal(result.run, 'current-run');
    assert.equal(result.runner, 'playwright');
    assert.deepEqual(result.browser, {name: 'chrome', version: '156.0.8078.80'});
    assert.equal(result.totalTests, 9);
    assert.equal(result.totalPassed, 3);
    assert.equal(result.totalFailed, 4);
    assert.equal(result.totalSkipped, 1);
    assert.equal(result.totalPending, 1);
    assert.deepEqual(result.tests, states.map(([, , status], index) => ({title: `scenario ${index}`, status})));
});
