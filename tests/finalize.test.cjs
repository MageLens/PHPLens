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
const {spawnSync} = require('node:child_process');

function reports(t, covered) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'magelens-finalize-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const json = (file, data) => fs.writeFileSync(path.join(root, file), JSON.stringify(data));
    const percent = covered * 100;
    for (const type of ['php', 'js']) {
        fs.mkdirSync(`${root}/coverage/${type}`, {recursive: true});
        fs.writeFileSync(`${root}/coverage/${type}/index.html`, '<html></html>');
    }
    fs.writeFileSync(`${root}/coverage/.active-run`, 'fixture');
    json('coverage/run.json', {id: 'fixture', platform: 'shopware', sources: {}});
    json('coverage/php/coverage-summary.json', {run: 'fixture', covered, total: 1, percent, requests: [{uri: '/customer/', method: 'GET'}]});
    json('coverage/js/coverage-summary.json', {total: {statements: {covered, total: 1, pct: percent}}});
    json('coverage/cypress-results.json', {run: 'fixture', totalTests: 1, totalPassed: 1, totalFailed: 0, totalPending: 0, totalSkipped: 0});
    return {root, run: () => spawnSync(process.execPath, [path.join(__dirname, '../bin/finalize.cjs')], {cwd: root, encoding: 'utf8'})};
}

test('a run that was not prepared for Shopware cannot publish reports', t => {
    const fixture = reports(t, 1);
    fs.writeFileSync(`${fixture.root}/coverage/run.json`, JSON.stringify({id: 'fixture', sources: {}}));
    const result = fixture.run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Expected a Shopware coverage run/);
    assert.ok(!fs.existsSync(`${fixture.root}/coverage/summary.json`));
});

test('a report from a different run cannot publish passing badges', t => {
    const fixture = reports(t, 1);
    fs.writeFileSync(`${fixture.root}/coverage/run.json`, JSON.stringify({id: 'new-run', platform: 'shopware', sources: {}}));
    const result = fixture.run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Browser test results belong to a different coverage run/);
    assert.ok(!fs.existsSync(`${fixture.root}/coverage/summary.json`));
});
