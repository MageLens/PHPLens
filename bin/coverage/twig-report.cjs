/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {escapeHtml} = require('../report-index.cjs');
const {twigEvidence} = require('./twig-evidence.cjs');

const run = JSON.parse(fs.readFileSync('coverage/run.json', 'utf8'));
const {summary, sources} = twigEvidence(run);
const directory = 'coverage/twig';
const styles = `
:root{color-scheme:light;font:1rem system-ui;color:#17233a;background:#fff}
body{max-width:90rem;margin:2.5rem auto;padding:0 1.5rem}
a{color:#174c95} th{text-align:left} td,th{padding:.55rem .8rem;border-bottom:1px solid #dce3ed}
table{width:100%;border-collapse:collapse} h1{overflow-wrap:anywhere} nav{margin-bottom:1.75rem}
pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}
td.line{width:1%;text-align:right;font-variant-numeric:tabular-nums}
td.status{width:1%;white-space:nowrap} .covered{background:#e8f5eb}
.uncovered{background:#fff0eb} .unmeasured{color:#4d5d72}
tr:target{outline:2px solid #245eab;outline-offset:-2px}
`;

function page(title, links, content) {
    return [
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
        '<title>' + escapeHtml(title) + '</title><style>' + styles + '</style>',
        '<main><nav aria-label="Coverage navigation">' + links + '</nav><h1>' + escapeHtml(title) + '</h1>',
        ...content, '</main></html>',
    ].join('\n');
}

function counts(template) {
    const lines = Object.values(summary.files[template]);
    const blocks = Object.values(summary.blocks[template]);
    return [lines.filter(Boolean).length + ' of ' + lines.length,
        blocks.filter(block => block.covered).length + ' of ' + blocks.length];
}

function templatePage(template, source) {
    const [lines, blocks] = counts(template);
    const definitions = Object.values(summary.blocks[template]).map(block => {
        const location = block.line + (block.column === null ? '' : ':' + block.column);
        const status = block.covered ? 'Covered' : 'Uncovered';
        return `<tr class="${status.toLowerCase()}"><td>${escapeHtml(block.name)}</td><td><a href="#L${block.line}">${location}</a></td><td>${status}</td></tr>`;
    });
    const diagnostics = summary.diagnostics[template].map(item =>
        `<li><a href="#L${item.line}">Line ${item.line}</a> ${escapeHtml(item.reason)}</li>`);
    const rows = source.map((text, index) => {
        const line = index + 1;
        const hit = summary.files[template][line];
        const status = hit === undefined ? 'Unmeasured' : hit ? 'Covered' : 'Uncovered';
        return `<tr id="L${line}" class="${status.toLowerCase()}"><td class="line"><a href="#L${line}">${line}</a></td><td class="status">${status}</td><td><pre>${escapeHtml(text)}</pre></td></tr>`;
    });

    return page(template, '<a href="index.html">Twig coverage</a> · <a href="../index.html">Coverage overview</a>', [
        '<p>' + lines + ' measured lines covered · ' + blocks + ' block definitions covered</p>',
        ...(definitions.length ? ['<h2>Block definitions</h2><table><thead><tr><th>Block</th><th>Line and column</th><th>Status</th></tr></thead><tbody>',
            ...definitions, '</tbody></table>'] : []),
        ...(diagnostics.length ? ['<h2>Measurement diagnostics</h2><ul>', ...diagnostics, '</ul>'] : []),
        '<h2>Source</h2><table><thead><tr><th>Line</th><th>Status</th><th>Twig</th></tr></thead><tbody>',
        ...rows, '</tbody></table>',
    ]);
}

fs.mkdirSync(directory, {recursive: true});
const rows = [];
for (const [template, source] of sources) {
    const filename = 'template-' + createHash('sha256').update(template).digest('hex') + '.html';
    const [lines, blocks] = counts(template);
    fs.writeFileSync(directory + '/' + filename, templatePage(template, source));
    rows.push(`<tr><th scope="row"><a href="${filename}">${escapeHtml(template)}</a></th><td>${lines}</td><td>${blocks}</td></tr>`);
}
fs.writeFileSync(directory + '/index.html', page('Twig line coverage',
    '<a href="../index.html">Coverage overview</a> · <a href="coverage-summary.json">JSON report</a>', [
        `<p>${summary.covered} of ${summary.total} measured source lines ran during browser test requests. ${summary.blockTotals.covered} of ${summary.blockTotals.total} block definitions ran.</p>`,
        '<p>Line coverage combines measured units on the same line. Unmeasured lines include comments, whitespace, and tags with no execution probe. A covered condition line means the condition was evaluated.</p>',
        '<table><thead><tr><th>Template</th><th>Covered lines</th><th>Covered blocks</th></tr></thead><tbody>',
        ...rows, '</tbody></table>',
    ]));
fs.writeFileSync(directory + '/coverage-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log('Twig: ' + summary.covered + '/' + summary.total + ' lines (' + summary.percent.toFixed(2) + '%)');
