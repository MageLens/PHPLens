/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

// HTML/PHTML reports remain separate from server-rendered Twig reports.

const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {badge, cypressBadge, setBadgeSection} = require('./badges.cjs');
const {writeIndex, templateLimitations} = require('./report-index.cjs');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const run = read('coverage/run.json');
const php = read('coverage/php/coverage-summary.json');
const js = read('coverage/js/coverage-summary.json');
const templates = run.collectors?.templates === false ? null : read('coverage/templates/coverage-summary.json');
const twig = run.collectors?.twig ? read('coverage/twig/coverage-summary.json') : null;
const runner = run.runner || 'cypress';
assert.ok(['cypress', 'playwright'].includes(runner));
const label = runner === 'playwright' ? 'Playwright' : 'Cypress';
const tests = read(`coverage/${runner}-results.json`);
assert.equal(tests.run, run.id);
assert.ok(tests.totalTests > 0);
assert.equal(tests.totalPassed, tests.totalTests);
assert.equal(tests.totalFailed, 0);
assert.equal(tests.totalPending, 0);
assert.equal(tests.totalSkipped, 0);
assert.equal(php.run, run.id);
assert.ok(php.requests.length > 0, 'No current-run PHP requests were collected');
if (php.collection === 'manifest') assert.ok(php.requests.every(request => request.mode === 'hit-only'), 'Expected validated native hit-only exports');
if (templates) {
    assert.equal(templates.schemaVersion, 2);
    assert.ok(templates.templates.every(template => template.path.endsWith('.html') || template.path.endsWith('.phtml') && template.kind === 'browser-phtml'), 'Only HTML and browser PHTML belong in template coverage');
}
for (const [covered, total] of [[php.covered, php.total], [js.total.statements.covered, js.total.statements.total], ...(templates ? [[templates.lines.covered, templates.lines.total]] : [])]) {
    assert.ok(Number.isFinite(covered) && Number.isFinite(total) && covered >= 0 && covered <= total, 'Invalid coverage totals');
}
let currentSources;
if (run.platform === 'shopware') {
    const {inventory} = require('./coverage/prepare.cjs');
    const twigFiles = inventory(run.twigRoots, 'src', true);
    assert.deepEqual(Object.keys(twigFiles).sort().map(file => file.slice(4)), run.twigSources, 'Twig inventory changed during the suite');
    currentSources = {...inventory(run.roots), ...twigFiles};
} else {
    currentSources = require('./prepare.cjs').sourceHashes(run.roots);
}
assert.deepEqual(currentSources, run.sources, 'Original sources changed during instrumentation');
let shopwareReports;
if (run.platform === 'shopware') {
    assert.deepEqual(run.collectors, {php: true, js: true, templates: false, twig: true});
    const twigEvidence = require('./coverage/twig-evidence.cjs').twigEvidence(run);
    assert.deepEqual(twig, twigEvidence.summary,
        'Published Twig data differs from the current request evidence');
    assert.deepEqual(require('./coverage/prepare.cjs').deploymentSources(), run.deploymentSources, 'Original deployment inputs changed during the suite');
    const javascript = read('coverage/javascript-summary.json');
    assert.equal(javascript.run, run.id);
    assert.deepEqual(javascript.groups.all.statements, js.total.statements);
    assert.equal(createHash('sha256').update(JSON.stringify(require('./test-suites.cjs').configuration())).digest('hex'), run.configHash, 'Coverage configuration changed');
    const normalize = file => path.relative(process.cwd(), path.resolve(file)).replaceAll(path.sep, '/');
    assert.deepEqual(tests.specs.map(spec => normalize(typeof spec === 'string' ? spec : spec.path)).sort(), run.specs, 'The configured full suite did not run');
    assert.deepEqual(require('./test-suites.cjs').resolve(runner), run.specs, 'Test inventory changed during the run');
    assert.equal(tests.browser?.version, run.browser.version, 'Pinned Chrome version did not run');
    assert.ok(['chrome', 'chrome-for-testing'].includes(tests.browser?.name), 'Expected Chrome for Testing');
    shopwareReports = {javascript, twig: twigEvidence};
}

const generatedAt = new Date().toISOString();
if (shopwareReports) {
    require('./coverage/shopware-html.cjs').writeShopwareHtml({run, generatedAt, php, tests, ...shopwareReports});
}
const pages = shopwareReports
    ? ['index.html', ...['php', 'js', 'js-application', 'js-libraries', 'twig'].map(type => type + '/index.html')]
    : ['php/index.html', 'js/index.html', ...(templates ? ['templates/index.html'] : [])];
for (const file of pages) {
    const html = fs.readFileSync(`coverage/${file}`, 'utf8');
    assert.ok(/<html/i.test(html), `Missing HTML entry point: ${file}`);
}
const metrics = {
    php: {label: 'PHP lines', percent: php.percent},
    js: {label: 'JavaScript statements', percent: js.total.statements.total ? js.total.statements.pct : 0},
    ...(twig ? {twig: {label: 'Twig lines', percent: twig.percent}} : {}),
    ...(templates ? {templates: {label: 'Template executable lines', percent: templates.lines.percent}} : {})
};
fs.mkdirSync('coverage/badges', {recursive: true});
fs.writeFileSync(`coverage/badges/${runner}.svg`, cypressBadge(tests, runner));
for (const [type, metric] of Object.entries(metrics)) {
    fs.writeFileSync(`coverage/badges/${type}.svg`, badge(type, metric.percent));
}
fs.writeFileSync('coverage/summary.json', JSON.stringify({run: run.id, generatedAt, collectors: run.collectors, metrics,
    templateLimitations: templateLimitations(templates)}, null, 2));
if (!shopwareReports) writeIndex({run, generatedAt, metrics, php, js, templates, twig, tests});
if (run.platform !== 'shopware') setBadgeSection(`[![${label}: ${tests.totalPassed}/${tests.totalTests} passed](coverage/badges/${runner}.svg)](coverage/index.html)\n` + Object.entries(metrics).map(([type, metric]) =>
    `[![${metric.label}: ${metric.percent.toFixed(2)}%](coverage/badges/${type}.svg)](coverage/${type}/index.html)`
).join('\n') + `\n\nFull ${label} run: \`${run.id}\` · ${generatedAt}`);
fs.rmSync('coverage/.active-run', {force: true});
console.log('Verified all reports, current HTTP collection and unchanged original sources.');
console.log(JSON.stringify(metrics, null, 2));
