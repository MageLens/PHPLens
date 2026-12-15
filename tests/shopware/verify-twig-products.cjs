/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const directory = process.argv[2] || 'coverage';
const read = file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
const run = read('run.json');
const file = run.twigSources.find(source => source.endsWith('/storefront/probe-products.html.twig'));
assert.ok(file, 'Twig catalog is missing from scope');
assert.equal(fs.readFileSync(path.join(directory, '.published'), 'utf8').trim(), run.id);

const baseline = read('twig-baseline.json').files.find(template => template.path === file);
assert.deepEqual(baseline.units.filter(({kind}) => kind !== 'text'), [
    {kind: 'if', line: 7},
    {kind: 'elseif', line: 9},
    {kind: 'else', line: 11},
    {kind: 'for', line: 15},
    {kind: 'expression', line: 16},
    {kind: 'if', line: 17},
    {kind: 'else', line: 19},
    {kind: 'for_else', line: 22},
    {kind: 'if', line: 26},
]);
assert.deepEqual(baseline.diagnostics, []);

const templates = read('twig-baseline.json').files;
const fixturePath = name => path.posix.join(path.posix.dirname(file), name + '.html.twig');
const child = fixturePath('probe');
const parent = fixturePath('probe-parent');
const partial = fixturePath('probe-partial');
const mainBlockId = source => templates.find(template => template.path === source)
    .blocks.find(block => block.name === 'base_main_inner').id;

const rawDirectory = path.join('raw/php', run.id);
const requests = fs.readdirSync(path.join(directory, rawDirectory)).filter(name => name.endsWith('.pcov'))
    .map(name => {
        const stem = path.join(rawDirectory, name.slice(0, -5));
        return {http: read(stem + '.json'), twig: read(stem + '.twig.json')};
    });
const scenarios = [
    ['/coverage-probe/single', [6, 7, 8, 14, 15, 16, 17, 18, 25, 26, 29]],
    ['/coverage-probe/large', [6, 7, 8, 14, 15, 16, 17, 18, 19, 20, 25, 26, 27, 29]],
    ['/coverage-probe', [6, 7, 8, 14, 15, 16, 17, 18, 19, 20, 25, 26, 29]],
    ['/coverage-probe/regular', [6, 7, 9, 10, 14, 15, 16, 17, 18, 19, 20, 25, 26, 29]],
    ['/coverage-probe/child-only', [6, 7, 9, 11, 12, 14, 15, 22, 23, 25, 26, 29]],
];
for (const [uri, expected] of scenarios) {
    const matches = requests.filter(({http}) => http.uri === uri && http.status === 200);
    assert.ok(matches.length, 'Missing successful measured request to ' + uri);
    for (const {twig} of matches) {
        assert.equal(twig.run, run.id);
        assert.deepEqual(twig.hits[file]?.toSorted((left, right) => left - right), expected, uri);
        const callsParent = uri !== '/coverage-probe/child-only';
        assert.deepEqual(twig.blockHits, callsParent
            ? {[child]: [mainBlockId(child)], [parent]: [mainBlockId(parent)]}
            : {[child]: [mainBlockId(child)]}, uri + ' block IDs');
        assert.equal(twig.hits[child].includes(13), callsParent, uri + ' parent() call');
        assert.deepEqual(twig.hits[parent], callsParent ? [5, 6] : undefined, uri + ' parent source');
        assert.deepEqual(twig.hits[partial], [4], uri + ' included partial');
    }
    console.log(`${uri}: ${matches.length} measured request(s), exact Twig lines ${expected.join(', ')}`);
}

const tags = fixturePath('probe-tags');
const trait = fixturePath('probe-trait');
const macros = fixturePath('probe-macros');
const fallback = fixturePath('probe-fallback');
const parsedTags = templates.find(template => template.path === tags);
assert.deepEqual(parsedTags.references.map(({syntax, line}) => [syntax, line]), [
    ['sw_use', 5], ['sw_import', 6], ['sw_from', 7], ['block', 8], ['sw_block', 11],
    ['sw_embed', 13], ['parent', 14], ['include', 18], ['sw_include', 21], ['sw_include', 24],
]);
assert.deepEqual(parsedTags.references.find(reference => reference.syntax === 'include').target, {
    kind: 'literal',
    values: ['@CoverageProbe/storefront/missing.html.twig', '@CoverageProbe/storefront/probe-fallback.html.twig'],
});
assert.deepEqual(parsedTags.references.filter(reference => reference.syntax === 'sw_include')
    .map(({form, target}) => [form, target.kind]), [['tag', 'unresolved'], ['function', 'literal']]);
assert.deepEqual(parsedTags.units.filter(unit => unit.kind === 'expression').map(unit => unit.line),
    [8, 9, 10, 11, 14, 24, 26]);

const tagRequests = requests.filter(({http}) => http.uri === '/coverage-probe/tags' && http.status === 200);
assert.ok(tagRequests.length, 'Missing successful Shopware tag request');
const tagLines = [4, 8, 9, 10, 11, 12, 14, 16, 17, 19, 20, 22, 23, 24, 25, 26, 29, 30];
for (const {twig} of tagRequests) {
    assert.equal(twig.run, run.id);
    assert.deepEqual(twig.hits[tags]?.toSorted((left, right) => left - right), tagLines);
    assert.deepEqual(twig.hits[trait], [4]);
    assert.deepEqual(twig.hits[macros], [5]);
    assert.deepEqual(twig.hits[fallback], [4]);
    assert.deepEqual(twig.blockHits, {
        [tags]: [parsedTags.blocks[0].id],
        [trait]: [templates.find(template => template.path === trait).blocks[0].id],
    });
}
console.log(`Shopware tags: exact template hits ${tagLines.join(', ')}; trait L4, macro L5, fallback L4`);

const summary = read('twig/coverage-summary.json');
assert.deepEqual(summary.files[tags], Object.fromEntries(tagLines.map(line => [line, 1])));
assert.deepEqual(summary.files[fallback], {4: 1});
const covered = new Set(scenarios.flatMap(([, lines]) => lines));
assert.deepEqual(summary.files[file], Object.fromEntries([...covered].map(line => [line, 1])));
assert.deepEqual(summary.blocks[file], {});

const overview = fs.readFileSync(path.join(directory, 'twig/index.html'), 'utf8');
const data = JSON.parse(overview.match(/<script type="application\/json" id="coverage-data">(.*?)<\/script>/s)[1]);
const sourceReport = source => {
    const report = 'template-' + createHash('sha256').update(source).digest('hex') + '.html';
    assert.ok(data.files.some(entry => entry.path === source && entry.href === report));
    return fs.readFileSync(path.join(directory, 'twig', report), 'utf8');
};
const html = sourceReport(file);
const tagHtml = sourceReport(tags);
assert.ok(tagHtml.includes('id="L26" class="line covered"'));
for (const line of [5, 6, 7, 13, 18, 21, 27, 28]) {
    assert.ok(tagHtml.includes(`id="L${line}" class="line unmeasured"`), 'Shopware tag HTML line ' + line);
}
assert.ok(sourceReport(fallback).includes('id="L4" class="line covered"'));
for (const line of covered) assert.ok(html.includes(`id="L${line}" class="line covered"`), 'HTML line ' + line);
for (const line of [1, 4, 5, 13, 24]) {
    assert.ok(html.includes(`id="L${line}" class="line unmeasured"`), 'HTML line ' + line);
}
console.log(`Twig catalog report verified: ${covered.size}/${Object.keys(summary.files[file]).length} lines`);
