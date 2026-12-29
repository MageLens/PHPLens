/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');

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

function writeEquivalence(directory) {
    const read = file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
    const run = read('run.json');
    const lines = read('php/line-coverage.json');
    const js = read('js/coverage-final.json');
    const twig = read('twig/coverage-summary.json');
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
    return equivalence;
}

module.exports = {writeEquivalence};
