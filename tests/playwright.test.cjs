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
const {EventEmitter} = require('node:events');
const {readJson} = require('@magelens/core/shared-coverage/v1/data');
const {suitePassed} = require('@magelens/core/browser-suite/v1');
const {withCoverage} = require('../playwright/support.cjs');
const Reporter = require('../playwright/reporter.cjs');
const browser = {type: 'phplens-browser', description: JSON.stringify({name: 'chrome', version: '157.0.8103.78'})};
const collected = {type: 'phplens-coverage-collected'};

function prepareReport(t) {
    const cwd = process.cwd();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-playwright-report-'));
    t.after(() => {process.chdir(cwd); fs.rmSync(root, {recursive: true, force: true});});
    process.chdir(root);
    fs.mkdirSync('coverage');
    fs.writeFileSync('coverage/run.json', JSON.stringify({id: 'a'.repeat(32)}));
}

function checkPublication(results, publish) {
    const reporter = new Reporter();
    const scenario = {title: 'scenario', location: {file: 'spec.js'}, results,
        outcome: () => results.length === 1 ? 'expected' : 'flaky'};
    reporter.onBegin({projects: [], filteredProjects: []}, {suites: [], allTests: () => [scenario]});
    const override = reporter.onEnd({status: 'passed'});
    const report = readJson('coverage/playwright-results.json');
    assert.equal(Object.hasOwn(report, 'nativeExitCode'), false);
    assert.equal(suitePassed(report, ['spec.js']), false, 'a reporter cannot confirm process completion');
    assert.equal(suitePassed({...report, nativeExitCode: 0}, ['spec.js']), publish, JSON.stringify(results));
    assert.equal(suitePassed({...report, nativeExitCode: 1}, ['spec.js']), false);
    assert.equal(override?.status ?? 'passed', publish ? 'passed' : 'failed');
    return report;
}

test('Playwright honors expected failures and distinguishes skipped, interrupted and unexecuted tests', t => {
    prepareReport(t);
    // Last attempt, Playwright outcome and reported state.
    const states = [
        ['passed', 'expected', 'passed'], ['failed', 'unexpected', 'failed'],
        ['timedOut', 'unexpected', 'failed'], ['interrupted', 'skipped', 'failed'],
        ['skipped', 'skipped', 'skipped'], [null, 'skipped', 'pending'],
        ['failed', 'expected', 'passed'], ['passed', 'unexpected', 'failed'],
        ['passed', 'flaky', 'passed']
    ];
    const reporter = new Reporter();
    reporter.onBegin({projects: [], filteredProjects: []}, {suites: [], allTests: () => states.map(([status, outcome], index) => ({
        outcome: () => outcome,
        title: `scenario ${index}`, results: status ? [{status, annotations: [browser, collected]}] : [],
        location: {file: `spec-${index}.js`}
    }))});
    reporter.onEnd({status: 'failed'});
    const result = readJson('coverage/playwright-results.json');
    assert.equal(result.run, 'a'.repeat(32));
    assert.equal(result.runner, 'playwright');
    assert.deepEqual(result.browser, JSON.parse(browser.description));
    assert.equal(result.totalTests, 9);
    assert.equal(result.totalPassed, 3);
    assert.equal(result.totalFailed, 4);
    assert.equal(result.totalSkipped, 1);
    assert.equal(result.totalPending, 1);
    assert.deepEqual(result.tests, states.map(([, , status], index) => ({title: `scenario ${index}`, status})));
});

test('Playwright blocks publication for an application error on any attempt, even under test.fail()', async t => {
    prepareReport(t);
    const {applicationErrors: [trackErrors]} = withCoverage({extend: fixtures => fixtures});
    const context = new EventEmitter();
    const page = new EventEmitter();
    context.pages = () => [page];
    const broken = {status: 'failed', annotations: [browser, collected]};
    await assert.rejects(trackErrors({context}, async () => {
        page.emit('pageerror', new Error('uncaught exception'));
    }, broken), /Uncaught application errors/);

    const failed = {status: 'failed', annotations: [browser, collected]};
    const passed = {status: 'passed', annotations: [browser, collected]};
    const skipped = {status: 'skipped', annotations: [browser]};
    for (const [results, publish] of [
        [[failed], true], [[broken], false], [[failed, passed], true], [[broken, passed], false],
        [[failed, skipped], false]
    ]) {
        const report = checkPublication(results, publish);
        if (results.includes(broken)) assert.match(report.message, /Uncaught application errors/);
    }
});

for (const failure of ['page.close', 'flush', 'merge', 'write', null]) {
    test(`Playwright requires completed coverage collection under test.fail() and on retries: ${failure || 'empty snapshot'}`, async t => {
        prepareReport(t);
        const {context: collect} = withCoverage({extend: fixtures => fixtures});
        const attempt = {status: 'failed', annotations: [browser]};
        const close = async () => {};
        let flushes = 0;
        const frame = {evaluate: async () => {
            flushes++;
            if (failure === 'flush' || (failure === 'page.close' && flushes === 1)) throw new Error('transfer failed');
        }};
        const page = {close, frames: () => [frame]};
        const context = Object.assign(new EventEmitter(), {
            pages: () => [page], addInitScript: async () => {}, addCookies: async () => {},
            exposeBinding: async (_, publish) => {
                publish({}, {id: 'page', coverage: failure === 'merge' ? {'bad.js': {}} : {}});
            }
        });
        if (failure === 'write') fs.writeFileSync('.nyc_output', 'blocked');
        const result = collect({context, baseURL: 'https://shopware.test'}, async () => {
            if (failure === 'page.close') await assert.rejects(page.close(), /transfer failed/);
        }, attempt);
        if (failure && failure !== 'page.close') {
            await assert.rejects(result, /transfer failed|Invalid file coverage|EEXIST/);
        } else {
            await result;
            const [file] = fs.readdirSync('.nyc_output');
            assert.deepEqual(readJson(path.join('.nyc_output', file)), {});
        }
        assert.equal(context.listenerCount('page'), 0);
        assert.equal(page.close, close);
        const retry = {status: 'passed', annotations: [browser, collected]};
        for (const results of [[attempt], [attempt, retry]]) {
            const report = checkPublication(results, !failure);
            if (failure) assert.match(report.message, /coverage collection/i);
        }
    });
}
