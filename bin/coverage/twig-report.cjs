/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {escapeHtml} = require('../report-index.cjs');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const run = read('coverage/run.json');
const baseline = read('coverage/twig-baseline.json');
assert.equal(baseline.run, run.id);
assert.deepEqual(baseline.files.map(file => file.path), run.twigSources);

const files = Object.fromEntries(baseline.files.map(file => {
    assert.equal(file.fingerprint, run.sources['src/' + file.path]);
    assert.ok(file.units.every(unit => Number.isInteger(unit.line) && unit.line > 0));
    return [file.path, Object.fromEntries(file.units.map(unit => [unit.line, 0]))];
}));

const requestDirectory = 'coverage/raw/php/' + run.id;
const requests = fs.readdirSync(requestDirectory).filter(file => file.endsWith('.pcov')).sort();
assert.ok(requests.length > 0, 'No current-run Twig request records');
for (const request of requests) {
    const record = read(requestDirectory + '/' + request.slice(0, -5) + '.twig.json');
    assert.equal(record.run, run.id);
    for (const [file, hits] of Object.entries(record.hits)) {
        assert.ok(Object.hasOwn(files, file), 'Unexpected Twig hit source: ' + file);
        for (const line of hits) {
            assert.ok(Number.isInteger(line) && line > 0, 'Invalid Twig hit line');
            if (Object.hasOwn(files[file], line)) files[file][line] = 1;
        }
    }
}

const totals = Object.values(files).flatMap(Object.values);
const covered = totals.filter(Boolean).length;
const summary = {run: run.id, total: totals.length, covered,
    percent: totals.length ? 100 * covered / totals.length : 0, files};
fs.mkdirSync('coverage/twig', {recursive: true});
fs.writeFileSync('coverage/twig/coverage-summary.json', JSON.stringify(summary, null, 2) + '\n');

const rows = Object.entries(files).map(([file, checks]) => {
    const lines = Object.entries(checks);
    const executed = lines.filter(([, hit]) => hit).map(([line]) => line);
    const unvisited = lines.filter(([, hit]) => !hit).map(([line]) => line);
    return '<tr><th scope="row">' + escapeHtml(file) + '</th><td>' + (executed.join(', ') || 'None') +
        '</td><td>' + (unvisited.join(', ') || 'None') + '</td></tr>';
});
fs.writeFileSync('coverage/twig/index.html', [
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Twig coverage</title>',
    '<style>body{font:1rem system-ui;max-width:90rem;margin:2rem auto;padding:0 1rem}',
    'table{border-collapse:collapse;width:100%}td,th{padding:.75rem;text-align:left;border-bottom:1px solid #ccc}</style>',
    '<h1>Twig line coverage</h1>',
    '<p><a href="../index.html">Coverage overview</a> · <a href="coverage-summary.json">JSON report</a></p>',
    '<p>' + covered + ' of ' + totals.length + ' measured source lines ran during browser test requests.</p>',
    '<table><thead><tr><th>Template</th><th>Covered lines</th><th>Uncovered lines</th></tr></thead><tbody>',
    ...rows,
    '</tbody></table></html>',
].join('\n'));
console.log('Twig: ' + covered + '/' + totals.length + ' lines (' + summary.percent.toFixed(2) + '%)');
