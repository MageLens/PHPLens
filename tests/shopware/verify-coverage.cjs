/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const directory = process.argv[2] || 'coverage';
const read = file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
const run = read('run.json');
const results = read(run.runner + '-results.json');
assert.equal(results.totalPassed, 8);
assert.equal(results.totalTests, 8);
assert.equal(new Set(results.tests.map(test => test.title)).size, 8, 'Each demo scenario must run exactly once');
const summary = read('summary.json');
assert.equal(summary.run, run.id);
assert.equal(fs.readFileSync(path.join(directory, '.published'), 'utf8').trim(), run.id);
assert.deepEqual(summary.collectors, {php: true, js: true, templates: false, twig: true});
const php = read('php/coverage-summary.json');
assert.equal(php.run, run.id);
assert.ok(php.requests.length > 0);
assert.ok(php.requests.every(request => request.run === run.id && !/unvisited|warmup-only/.test(request.uri)));
const lines = read('php/line-coverage.json');
const controller = Object.entries(lines).find(([file]) => file.endsWith('/Controller/ProbeController.php'))?.[1];
assert.ok(controller, 'Controlled PHP controller missing');
assert.ok(Object.values(controller).some(hit => hit === 1), 'No PHP execution collected');
assert.ok(Object.values(controller).some(hit => hit === 0), 'Unvisited PHP path must remain uncovered');
const controllerSource = fs.readFileSync(path.resolve(directory, '../src/custom/plugins/CoverageProbe/src/Controller/ProbeController.php'), 'utf8').split('\n');
for (const marker of ["return new Response('This endpoint must remain uncovered')", "['warmupOnly' => true]"]) {
    const line = controllerSource.findIndex(source => source.includes(marker)) + 1;
    assert.ok(line > 0);
    assert.equal(controller[line], 0, `Unvisited/warm-up PHP leaked into line ${line}`);
}
const js = read('js/coverage-final.json');
const lookup = suffix => {
    const entry = Object.entries(js).find(([file]) => file.endsWith(suffix));
    assert.ok(entry, `Missing original source: ${suffix}`);
    return entry[1];
};
if (['adopted', 'restored'].includes(process.argv[3])) {
    const specs = runner => [
        `src/assets/Setup/e2e/shopware.${runner}.e2e.js`,
        `src/assets/tailwind/__tests__/twig-products.${runner}.e2e.js`
    ];
    assert.deepEqual(run.specs, specs(run.runner));
    assert.deepEqual(run.testFiles, [...specs('cypress'), ...specs('playwright')].sort());
    assert.ok(!Object.keys(js).some(file => file.endsWith('.e2e.js')), 'Browser specs entered application coverage');
    const testOnly = file => /\/assets\/(?:Setup\/e2e|tailwind\/__tests__)\//.test(file);
    assert.ok(!Object.keys(run.sources).some(testOnly), 'Test assets entered application fingerprints');
    assert.ok(!Object.keys(js).some(testOnly), 'Test helpers entered JavaScript coverage');
    assert.ok(read('javascript-summary.json').excluded.some(entry =>
        entry.path === 'assets/Setup/e2e/helper.ts' && entry.reason === 'Browser helper'));
    for (const file of ['/assets/Setup/unvisited.js', '/assets/tailwind/unvisited.ts']) {
        const hits = Object.values(lookup(file).s);
        assert.ok(hits.length > 0 && hits.every(hit => hit === 0), `Expected zero hits in ${file}`);
    }
}
for (const suffix of ['/storefront/src/main.js', '/storefront/src/lazy.ts', '/administration/src/main.js']) {
    assert.ok(Object.values(lookup(suffix).s).some(hit => hit > 0), `No browser execution for ${suffix}`);
}
assert.ok(Object.values(lookup('/storefront/src/lazy.ts').s).some(hit => hit === 0));
assert.ok(Object.values(lookup('/storefront/src/unvisited.js').s).every(hit => hit === 0));
// The repeated run adds these modules to the shop that is later copied and restored.
if (['fresh', 'adopted', 'restored'].includes(process.argv[3])) {
    for (const folder of ['Setup', 'tailwind']) {
        const prefix = '/storefront/src/' + folder + '/';
        assert.ok(Object.values(lookup(prefix + 'feature.ts').s).some(hit => hit > 0), 'No browser execution in ' + folder);
        const hits = Object.values(lookup(prefix + 'unvisited.js').s);
        assert.ok(hits.length > 0 && hits.every(hit => hit === 0), 'Expected unvisited JavaScript in ' + folder);
    }
}
assert.ok(Object.values(lookup('/storefront/src/warmup-only.js').s).every(hit => hit === 0), 'Warm-up JavaScript leaked into collection');
const warmup = read(run.runner === 'cypress' ? 'warmup-diagnostics.json' : 'warmup-results.json');
assert.ok(warmup.pages.some(page => page.javascriptFiles.some(file => file.endsWith('/storefront/src/warmup-only.js'))), 'The warm-up-only module did not execute during warm-up');
assert.ok(!fs.existsSync(path.join(directory, 'templates')));
const twig = read('twig/coverage-summary.json');
assert.equal(twig.run, run.id);
const probe = run.twigSources.find(file => file.endsWith('/storefront/probe.html.twig'));
assert.ok(probe, 'The controlled Twig template is missing from scope');
const neighbor = name => path.posix.join(path.posix.dirname(probe), name + '.html.twig');
const [parent, partial, products, unvisited] = ['probe-parent', 'probe-partial', 'probe-products', 'unvisited'].map(neighbor);
assert.deepEqual(run.twigSources, [...['probe-fallback', 'probe-macros', 'probe-tags', 'probe-trait'].map(neighbor), parent, partial, products, probe, unvisited].sort(), 'The scoped Twig inventory must exclude the vendor parent');
assert.deepEqual(twig.files[unvisited], {4: 0}, 'Unvisited Twig must remain in the report with zero hits');
const baseline = read('twig-baseline.json');
assert.equal(baseline.run, run.id);
const parsed = baseline.files.find(file => file.path === probe);
const parentTemplate = baseline.files.find(file => file.path === parent);
const childBlock = parsed.blocks.find(block => block.name === 'base_main_inner');
const parentBlock = parentTemplate.blocks.find(block => block.name === 'base_main_inner');
assert.equal(childBlock.line, 5);
assert.ok(parsed.units.some(unit => unit.kind === 'if' && unit.line === 6));
assert.deepEqual(parsed.references.find(ref => ref.syntax === 'sw_extends').target,
    {kind: 'literal', values: ['@CoverageProbe/storefront/probe-parent.html.twig']});
assert.deepEqual(parentTemplate.references.find(ref => ref.syntax === 'sw_extends').target,
    {kind: 'literal', values: ['@Storefront/storefront/base.html.twig']});
assert.equal(parsed.references.find(ref => ref.syntax === 'parent').ownerBlockId, childBlock.id);
const lineWith = (file, marker) => {
    const source = fs.readFileSync(path.resolve(directory, '../src', file), 'utf8').split('\n');
    const line = source.findIndex(text => text.includes(marker)) + 1;
    assert.ok(line > 0, 'Missing Twig fixture marker: ' + marker);
    return line;
};
const taken = lineWith(probe, 'id="coverage-probe-taken"');
const untaken = lineWith(probe, 'id="coverage-probe-untaken"');
const partialLine = lineWith(partial, 'id="coverage-probe-partial"');
assert.equal(twig.files[probe][lineWith(probe, 'id="coverage-probe-button"')], 1);
assert.equal(twig.files[probe][lineWith(probe, 'Warm-up Twig only')], 0);
assert.equal(twig.files[probe][taken], 1);
assert.equal(twig.files[probe][untaken], 0);
assert.equal(twig.files[partial][partialLine], 1);
const twigIndex = fs.readFileSync(path.join(directory, 'twig/index.html'), 'utf8');
const templatePage = file => {
    const name = 'template-' + createHash('sha256').update(file).digest('hex') + '.html';
    const data = JSON.parse(twigIndex.match(/<script type="application\/json" id="coverage-data">(.*?)<\/script>/s)[1]);
    assert.ok(data.files.some(entry => entry.path === file && entry.href === name), 'Twig overview is missing the source link for ' + file);
    return fs.readFileSync(path.join(directory, 'twig', name), 'utf8');
};
const childHtml = templatePage(probe);
assert.match(childHtml, /base_main_inner/);
assert.match(childHtml, /coverage_warmup_only/);
assert.ok(childHtml.includes(`id="L${taken}" class="line covered"`));
assert.ok(childHtml.includes(`id="L${untaken}" class="line uncovered"`));
const parentHtml = templatePage(parent);
assert.match(parentHtml, /<th scope="row" class="name">base_main_inner<\/th>/);
assert.match(parentHtml, /class="covered">Covered<\/td>/);
const partialHtml = templatePage(partial);
assert.ok(partialHtml.includes(`id="L${partialLine}" class="line covered"`));
assert.ok(partialHtml.includes('&lt;p id=&quot;coverage-probe-partial&quot;&gt;'));
assert.match(templatePage(unvisited), /id="L4" class="line uncovered"/);

const requestDirectory = path.join('raw/php', run.id);
const raw = fs.readdirSync(path.join(directory, requestDirectory)).filter(file => file.endsWith('.pcov'))
    .map(file => {
        const base = path.join(requestDirectory, file.slice(0, -5));
        return {http: read(base + '.json'), twig: read(base + '.twig.json')};
    });
for (const [uri, expected] of [
    ['/coverage-probe', {[probe]: [childBlock.id], [parent]: [parentBlock.id]}],
    ['/coverage-probe/child-only', {[probe]: [childBlock.id]}],
]) {
    const requests = raw.filter(({http}) => http.uri === uri && http.status === 200);
    assert.ok(requests.length > 0, 'No measured request for ' + uri);
    for (const {twig: record} of requests) {
        assert.equal(record.run, run.id);
        assert.deepEqual(record.blockHits, expected, 'Unexpected executed blocks for ' + uri);
        assert.ok(record.hits[probe].includes(taken));
        assert.ok(!record.hits[probe].includes(untaken));
        assert.ok(record.hits[partial].includes(partialLine));
    }
}
const executedBlocks = new Set(raw.flatMap(({twig: record}) => Object.values(record.blockHits).flat()));
assert.deepEqual(twig.blocks, Object.fromEntries(baseline.files.map(file => [file.path,
    Object.fromEntries(file.blocks.map(({id, name, line, column}) =>
        [id, {name, line, column, covered: Number(executedBlocks.has(id))}]))])));
assert.deepEqual(twig.blockTotals, {covered: 4, total: 5});
assert.equal(twig.blocks[probe][parsed.blocks.find(block => block.name === 'coverage_warmup_only').id].covered, 0);
assert.ok(!fs.existsSync(path.join(directory, '.active-run')));

// Compare semantic outcomes across runner/container paths, not hit frequencies.
const binary = counters => Object.fromEntries(Object.entries(counters).map(([key, value]) => [key,
    Array.isArray(value) ? value.map(count => Number(count > 0)) : Number(value > 0)]));
const relative = file => {
    const normalized = file.replaceAll('\\', '/');
    for (const prefix of ['/workspace/src/', '/source/', '/var/www/html/']) {
        if (normalized.startsWith(prefix)) return normalized.slice(prefix.length);
    }
    return normalized;
};
const equivalence = {
    twig: twig.files,
    twigBlocks: twig.blocks,
    twigDiagnostics: twig.diagnostics,
    php: Object.fromEntries(Object.entries(lines).map(([file, values]) => [relative(file), values]).sort()),
    js: Object.fromEntries(Object.entries(js).map(([file, data]) => [relative(file), {
        statementMap: data.statementMap, fnMap: data.fnMap, branchMap: data.branchMap,
        s: binary(data.s), f: binary(data.f), b: binary(data.b),
    }]).sort()),
    sources: Object.fromEntries(Object.entries(run.sources).map(([file, hash]) => [file.slice(4), hash]).sort()),
};
fs.writeFileSync(path.join(directory, 'equivalence.json'), JSON.stringify(equivalence, null, 2));
console.log(`${run.runner}: original-source PHP, Storefront/Admin JavaScript, and Twig line and block hits verified.`);
