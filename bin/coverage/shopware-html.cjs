/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const core = require('@magelens/core/shared-coverage/v1');

const output = 'coverage';
const read = file => JSON.parse(fs.readFileSync(path.join(output, file), 'utf8'));
const headings = labels => labels.map(label => typeof label === 'string' ? {label} : label);
const metricHeading = label => ({label, span: 3});
const metric = ({covered, total}) => ({metric: core.metric(covered, total)});
const text = (value, href, className) => ({text: value, href, className});
const table = (label, labels, rows) => core.render('table', {label, headings: headings(labels), rows});
const overview = file => ({label: 'Coverage overview', href: core.link(file, 'index.html')});

function originalSource(run, file) {
    assert.ok(Object.hasOwn(run.sources, 'src/' + file), 'Unknown report source: ' + file);
    const source = fs.readFileSync(path.join('src', file));
    assert.equal(createHash('sha256').update(source).digest('hex'), run.sources['src/' + file],
        'Original report source changed: ' + file);
    return source.toString('utf8');
}

function lineMap(hits) {
    return new Map(Object.entries(hits).map(([line, hits]) => [Number(line), {hits}]));
}

function writeReport({directory, title, labels, guide, files, sourcePrefix = 'source'}) {
    const index = directory + '/index.html';
    const entries = [];
    for (const [file, metrics, renderSourcePage, lineTotals] of files) {
        const name = sourcePrefix + '-' + createHash('sha256').update(file).digest('hex') + '.html';
        const target = directory + '/' + name;
        const totals = table('Source coverage', labels.map(metricHeading), [{cells: metrics.map(metric)}]);
        core.writePage(output, target, {title: file, breadcrumbs: [overview(target), {label: title, href: 'index.html'}],
            body: totals + renderSourcePage()});
        entries.push({path: file, href: name, extension: path.extname(file).slice(1), ...(lineTotals ?? metrics[0])});
    }
    core.writePage(output, index, {title, breadcrumbs: [overview(index)],
        body: guide + core.renderDirectory({overviewHref: '../index.html', files: entries, directories: [...core.hierarchy.directoryTotals(entries).values()] }),
        scripts: ['../tree.js']});
    return entries.map(entry => ({...entry, href: directory + '/' + entry.href}));
}

function writePhp(run, summary) {
    const files = Object.entries(read('php/line-coverage.json')).sort(([a], [b]) => a.localeCompare(b));
    const totals = core.adapters.countUnits(files.flatMap(([, hits]) => Object.values(hits)));
    assert.deepEqual(totals, {covered: summary.covered, total: summary.total}, 'PHP report line totals differ from the collector');
    return writeReport({directory: 'php', title: 'PHP line coverage', labels: ['Lines'],
        guide: '<p>Executable PHP lines in original source.</p><p><a href="clover.xml">Clover XML</a> · <a href="coverage-summary.json">JSON summary</a></p>',
        files: files.map(([file, hits]) => [file, [core.adapters.countUnits(Object.values(hits))],
            () => core.renderSource(originalSource(run, file), lineMap(hits))])});
}

function writeJavascript(run, groups) {
    let allFiles;
    for (const [group, title] of [['all', 'JavaScript and TypeScript coverage'], ['application', 'Application JavaScript and TypeScript coverage'],
        ['libraries', 'Bundled JavaScript library coverage']]) {
        const directory = group === 'all' ? 'js' : 'js-' + group;
        const counters = read(directory + '/coverage-final.json');
        const files = Object.values(counters).map(file => {
            const name = path.relative(path.resolve('src'), file.path).split(path.sep).join('/');
            const data = core.adapters.javascript(file);
            const metrics = ['Statements', 'Functions', 'Branches'].map(label => data.metrics[label]);
            return [name, metrics, () => {
                const units = data.counters.map(({kind, label, line, column, hits}) => ({
                    heading: {label: kind}, cells: [text(label),
                        text(line ? line + (column === null ? '' : ':' + column) : 'Unmapped', line ? '#L' + line : undefined), text(hits)],
                }));
                return table('JavaScript counters', ['Unit', 'Name', 'Location', 'Hits'], units)
                    + core.renderSource(originalSource(run, name), data.lines,
                        ['Source lines describe statement coverage. Functions and branches are listed separately.']);
            }, core.hierarchy.lineTotals(data.lines)];
        }).sort(([a], [b]) => a.localeCompare(b));
        for (const [index, unit] of ['statements', 'functions', 'branches'].entries()) {
            for (const key of ['covered', 'total']) {
                assert.equal(files.reduce((sum, [, metrics]) => sum + metrics[index][key], 0), groups[group][unit][key],
                    'JavaScript report differs from the native ' + unit + ' totals for ' + group);
            }
        }
        const entries = writeReport({directory, title, labels: ['Statements', 'Functions', 'Branches'],
            guide: '<p><a href="coverage-summary.json">JSON summary</a> · <a href="../javascript-scope.json">Coverage scope</a></p>', files});
        if (group === 'all') allFiles = entries;
    }
    return allFiles;
}

function writeTwig({summary, sources}) {
    const files = [...sources].map(([file, source]) => {
        const hits = summary.files[file];
        const blocks = Object.values(summary.blocks[file]);
        const definitions = blocks.map(block => ({
            heading: {label: block.name},
            cells: [text(block.line + (block.column === null ? '' : ':' + block.column), '#L' + block.line),
                text(block.covered ? 'Covered' : 'Uncovered', undefined, block.covered ? 'covered' : 'uncovered')],
        }));
        const diagnostics = summary.diagnostics[file].map(item => ({
            heading: {label: 'Line ' + item.line, href: '#L' + item.line}, cells: [text(item.reason)],
        }));
        const lines = lineMap(hits);
        source.forEach((_, offset) => {
            if (!lines.has(offset + 1)) lines.set(offset + 1, {state: 'unmeasured'});
        });
        const body = () => (definitions.length ? '<h2>Block definitions</h2>'
            + table('Twig block definitions', ['Block', 'Line and column', 'Status'], definitions) : '')
            + (diagnostics.length ? '<h2>Measurement diagnostics</h2>'
                + table('Twig measurement diagnostics', ['Location', 'Reason'], diagnostics) : '')
            + '<h2>Source</h2>' + core.renderSource(source.join('\n'), lines);
        return [file, [core.adapters.countUnits(Object.values(hits)), core.adapters.countUnits(blocks.map(block => block.covered))], body];
    });
    return writeReport({directory: 'twig', title: 'Twig line coverage', labels: ['Lines', 'Block definitions'],
        sourcePrefix: 'template',
        guide: '<p>Coverage is measured during browser test requests. A covered condition line means the condition was evaluated. Comments, whitespace, and tags with no probe are unmeasured.</p><p><a href="coverage-summary.json">JSON report</a></p>',
        files});
}

function writeShopwareHtml({run, generatedAt, php, javascript, twig, tests}) {
    core.writeStyles(output);
    core.writeTreeScript(path.join(output, 'tree.js'));
    const files = [...writePhp(run, php), ...writeJavascript(run, javascript.groups), ...writeTwig(twig)];
    const reports = [
        ['PHP lines', 'php', php],
        ['JavaScript statements', 'js', javascript.groups.all.statements],
        ['Twig lines', 'twig', twig.summary],
        ['Twig block definitions', 'twig', twig.summary.blockTotals],
    ];
    const rows = reports.map(([label, directory, counts]) => ({
        heading: {label, href: directory + '/index.html'}, cells: [metric(counts)],
    }));
    const runner = run.runner === 'playwright' ? 'Playwright' : 'Cypress';
    const directory = core.renderDirectory({embedded: true, files,
        directories: [...core.hierarchy.directoryTotals(files).values()],
        guide: ['PHP executable lines, JavaScript statement lines, and Twig probe lines are counted using their original source locations.']});
    const body = core.render('overview', {
        intro: runner + ' passed ' + tests.totalPassed + ' of ' + tests.totalTests + ' tests.',
        notes: ['Inline scripts and client-side templates are excluded.',
            ...(javascript.unsupported.length ? ['JavaScript measurement is partial. See the JavaScript scope for excluded component sources.'] : [])],
        sections: [
            {id: 'by-directory', title: 'Coverage by directory', open: true, content: directory},
            {title: 'Coverage by report', content: table('Coverage overview', ['Report', metricHeading('Coverage')], rows)},
        ],
        links: [
            {label: 'Application JavaScript', href: 'js-application/index.html'},
            {label: 'Bundled libraries', href: 'js-libraries/index.html'},
            {label: 'JavaScript group totals', href: 'javascript-summary.json'},
            {label: 'JavaScript scope', href: 'javascript-scope.json'},
        ],
    });
    const footer = '<p>Run <code>' + core.escapeHtml(run.id) + '</code> · ' + core.escapeHtml(generatedAt)
        + ' · <a href="summary.json">Coverage data (JSON)</a></p>';
    core.writePage(output, 'index.html', {title: 'MageLens coverage report', body, footer, scripts: ['tree.js']});
}

module.exports = {writeShopwareHtml};
