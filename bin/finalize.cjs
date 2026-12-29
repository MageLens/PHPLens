/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {badge, cypressBadge} = require('./badges.cjs');
const suites = require('./test-suites.cjs');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const run = read('coverage/run.json');
assert.equal(run.platform, 'shopware', 'Expected a Shopware coverage run');
const php = read('coverage/php/coverage-summary.json');
const js = read('coverage/js/coverage-summary.json');
const twig = run.collectors?.twig ? read('coverage/twig/coverage-summary.json') : null;
const runner = run.runner || 'cypress';
assert.ok(['cypress', 'playwright'].includes(runner));
const tests = read(`coverage/${runner}-results.json`);
assert.equal(tests.run, run.id, 'Browser test results belong to a different coverage run');
assert.ok(tests.totalTests > 0);
assert.equal(tests.totalPassed, tests.totalTests);
assert.equal(tests.totalFailed, 0);
assert.equal(tests.totalPending, 0);
assert.equal(tests.totalSkipped, 0);
assert.equal(php.run, run.id);
assert.ok(php.requests.length > 0, 'No current-run PHP requests were collected');
if (php.collection === 'manifest') assert.ok(php.requests.every(request => request.mode === 'hit-only'), 'Expected validated native hit-only exports');
for (const [covered, total] of [[php.covered, php.total], [js.total.statements.covered, js.total.statements.total]]) {
    assert.ok(Number.isFinite(covered) && Number.isFinite(total) && covered >= 0 && covered <= total, 'Invalid coverage totals');
}
const {inventory, deploymentSources} = require('./coverage/prepare.cjs');
const config = suites.configuration();
assert.equal(createHash('sha256').update(JSON.stringify(config)).digest('hex'), run.configHash, 'Coverage configuration changed');
const {specs, testFiles, testDirectories} = suites.discover(runner, config, run.scenario);
assert.deepEqual(specs, run.specs, 'Test inventory changed during the run');
assert.deepEqual(testFiles, run.testFiles, 'Test exclusions changed during the run');
const twigFiles = inventory(run.twigRoots, {testDirectories, twigOnly: true});
assert.deepEqual(Object.keys(twigFiles).sort().map(file => file.slice(4)), run.twigSources, 'Twig inventory changed during the suite');
const generalSources = inventory(run.roots, {testDirectories, exclude: config.javascript?.exclude});
assert.deepEqual({...generalSources, ...twigFiles}, run.sources, 'Original sources changed during instrumentation');
assert.deepEqual(run.collectors, {php: true, js: true, templates: false, twig: true});
const twigEvidence = require('./coverage/twig-evidence.cjs').twigEvidence(run);
assert.deepEqual(twig, twigEvidence.summary,
    'Published Twig data differs from the current request evidence');
assert.deepEqual(deploymentSources(), run.deploymentSources, 'Original deployment inputs changed during the suite');
const javascript = read('coverage/javascript-summary.json');
assert.equal(javascript.run, run.id);
assert.deepEqual(javascript.groups.all.statements, js.total.statements);
const normalize = file => path.relative(process.cwd(), path.resolve(file)).replaceAll(path.sep, '/');
assert.deepEqual(tests.specs.map(spec => normalize(typeof spec === 'string' ? spec : spec.path)).sort(), run.specs, 'The configured full suite did not run');
assert.equal(tests.browser?.version, run.browser.version, 'Pinned Chrome version did not run');
assert.ok(['chrome', 'chrome-for-testing'].includes(tests.browser?.name), 'Expected Chrome for Testing');

const generatedAt = new Date().toISOString();
require('./coverage/shopware-html.cjs').writeShopwareHtml({run, generatedAt, php, tests, javascript, twig: twigEvidence});
for (const file of ['index.html', ...['php', 'js', 'js-application', 'js-libraries', 'twig'].map(type => type + '/index.html')]) {
    const html = fs.readFileSync(`coverage/${file}`, 'utf8');
    assert.ok(/<html/i.test(html), `Missing HTML entry point: ${file}`);
}
const metrics = {
    php: {label: 'PHP lines', percent: php.percent},
    js: {label: 'JavaScript statements', percent: js.total.statements.total ? js.total.statements.pct : 0},
    ...(twig ? {twig: {label: 'Twig lines', percent: twig.percent}} : {})
};
fs.mkdirSync('coverage/badges', {recursive: true});
fs.writeFileSync(`coverage/badges/${runner}.svg`, cypressBadge(tests, runner));
for (const [type, metric] of Object.entries(metrics)) {
    fs.writeFileSync(`coverage/badges/${type}.svg`, badge(type, metric.percent));
}
fs.writeFileSync('coverage/summary.json', JSON.stringify({run: run.id, generatedAt, collectors: run.collectors, metrics}, null, 2));
fs.rmSync('coverage/.active-run', {force: true});
console.log('Verified all reports, current HTTP collection and unchanged original sources.');
console.log(JSON.stringify(metrics, null, 2));
