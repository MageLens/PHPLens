/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function twigEvidence(run) {
    const baseline = read('coverage/twig-baseline.json');
    assert.equal(baseline.run, run.id, 'Stale Twig baseline');
    assert.deepEqual(baseline.files.map(file => file.path), run.twigSources, 'Twig baseline inventory differs from the active run');

    const sources = new Map();
    const files = {};
    const blocks = {};
    const diagnostics = {};
    for (const file of baseline.files) {
        const name = file.path;
        assert.ok(typeof name === 'string' && name.endsWith('.twig') && !path.isAbsolute(name)
            && !name.split('/').some(part => part === '..' || part === '.' || !part),
            'Invalid Twig source path: ' + name);
        const source = fs.readFileSync(path.join('src', name));
        const fingerprint = createHash('sha256').update(source).digest('hex');
        assert.equal(file.fingerprint, run.sources['src/' + name], 'Twig baseline fingerprint changed: ' + name);
        assert.equal(fingerprint, file.fingerprint, 'Original Twig source changed: ' + name);
        const lines = source.toString('utf8').replace(/\r\n?/g, '\n').split('\n');
        if (lines.length > 1 && lines.at(-1) === '') lines.pop();
        sources.set(name, lines);

        diagnostics[name] = file.diagnostics;
        const excluded = new Map();
        for (const diagnostic of file.diagnostics) {
            assertLine(diagnostic.line, lines.length, name);
            assert.ok(['elseif', 'else', 'for_else'].includes(diagnostic.kind) && typeof diagnostic.reason === 'string',
                'Invalid Twig measurement diagnostic: ' + name);
            const key = diagnostic.kind + ':' + diagnostic.line;
            excluded.set(key, (excluded.get(key) || 0) + 1);
        }

        files[name] = {};
        for (const unit of file.units) {
            assertLine(unit.line, lines.length, name);
            const key = unit.kind + ':' + unit.line;
            const remaining = excluded.get(key) || 0;
            if (remaining > 0) {
                excluded.set(key, remaining - 1);
            } else {
                files[name][unit.line] = 0;
            }
        }
        assert.ok([...excluded.values()].every(count => count === 0), 'Unknown Twig diagnostic location: ' + name);

        blocks[name] = {};
        for (const {id, name: blockName, line, column} of file.blocks) {
            assertLine(line, lines.length, name);
            assert.ok(/^[a-f0-9]{64}$/.test(id) && typeof blockName === 'string' && !Object.hasOwn(blocks[name], id),
                'Invalid or duplicate Twig block ID: ' + name);
            assert.ok(column === null || Number.isInteger(column) && column > 0, 'Invalid Twig block column: ' + name);
            blocks[name][id] = {name: blockName, line, column, covered: 0};
        }
    }

    const directory = path.join('coverage/raw/php', run.id);
    const entries = fs.readdirSync(directory);
    const requests = entries.filter(file => file.endsWith('.pcov')).map(file => file.slice(0, -5)).sort();
    assert.ok(requests.length > 0 && !entries.some(file => file.endsWith('.error')), 'Missing or failed PHP/Twig request evidence');
    const twigRecords = entries.filter(file => file.endsWith('.twig.json')).map(file => file.slice(0, -10)).sort();
    assert.deepEqual(twigRecords, requests, 'Twig records do not match the collected PHP requests');
    for (const request of requests) {
        const record = read(path.join(directory, request + '.twig.json'));
        assert.equal(record.run, run.id, 'Stale Twig request record: ' + request);
        assertObject(record.blockHits, 'Missing Twig block hit map');
        for (const [file, hits] of Object.entries(record.blockHits)) {
            assert.ok(Object.hasOwn(blocks, file), 'Unexpected Twig block hit source: ' + file);
            assert.ok(Array.isArray(hits), 'Invalid Twig block hits for ' + file);
            assert.deepEqual(hits, [...new Set(hits)].sort(), 'Twig block hits must be sorted and unique');
            for (const id of hits) {
                assert.ok(Object.hasOwn(blocks[file], id), 'Unknown Twig block ID for ' + file + ': ' + id);
                blocks[file][id].covered = 1;
            }
        }

        assertObject(record.hits, 'Missing Twig line hit map');
        for (const [file, hits] of Object.entries(record.hits)) {
            assert.ok(sources.has(file), 'Unexpected Twig hit source: ' + file);
            assert.ok(Array.isArray(hits), 'Invalid Twig line hits for ' + file);
            for (const line of hits) {
                assertLine(line, sources.get(file).length, file);
                if (Object.hasOwn(files[file], line)) files[file][line] = 1;
            }
        }
    }

    const lines = Object.values(files).flatMap(Object.values);
    const definitions = Object.values(blocks).flatMap(Object.values);
    const covered = lines.filter(Boolean).length;
    const summary = {
        run: run.id,
        total: lines.length,
        covered,
        percent: lines.length ? 100 * covered / lines.length : 0,
        files,
        blocks,
        blockTotals: {covered: definitions.filter(block => block.covered).length, total: definitions.length},
        diagnostics,
    };

    return {summary, sources};
}

function assertLine(line, last, source) {
    assert.ok(Number.isInteger(line) && line > 0 && line <= last, 'Invalid Twig source line for ' + source + ': ' + line);
}

function assertObject(value, message) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value), message);
}

module.exports = {twigEvidence};
