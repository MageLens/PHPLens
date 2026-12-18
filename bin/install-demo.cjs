/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');
const suites = require('./test-suites.cjs');

function installDemo(runner, checkOnly = false) {
    const source = 'examples/shopware';
    const plugin = 'src/custom/plugins/CoverageProbe';
    const marker = '.runtime/demo-enabled';
    const patterns = suites.patterns(runner);
    const missing = [];
    const stat = file => fs.lstatSync(file, {throwIfNoEntry: false});

    // Validate every destination before adding anything. Never follow a link or
    // replace an existing file, even when repairing an interrupted installation.
    function plan(from, to) {
        const input = fs.lstatSync(from);
        const existing = stat(to);
        if (input.isDirectory()) {
            if (existing && !existing.isDirectory()) throw new Error('Expected a directory at ' + to);
            for (const name of fs.readdirSync(from)) plan(path.join(from, name), path.join(to, name));
            return;
        }
        if (!input.isFile()) throw new Error('Invalid demo file: ' + from);
        if (!existing) missing.push([from, to]);
        else if (!existing.isFile() || !fs.readFileSync(from).equals(fs.readFileSync(to))) {
            throw new Error(to + ' differs from the demo. Use a separate project for --demo.');
        }
    }

    const specs = 'src/tests/e2e/' + runner;
    for (const directory of ['src', 'src/custom', 'src/custom/plugins', 'src/tests', 'src/tests/e2e', specs]) {
        const existing = stat(directory);
        if (existing && !existing.isDirectory()) throw new Error('Expected a directory at ' + directory);
    }
    const owned = stat(marker);
    if (owned && !owned.isFile()) throw new Error('Invalid demo installation marker.');
    if (stat(plugin) && !owned) throw new Error('CoverageProbe already exists. Use a separate project for --demo.');
    plan(source + '/CoverageProbe', plugin);
    for (const name of ['shopware', 'twig-products']) {
        const spec = specs + '/' + name + (runner === 'playwright' ? '.spec.js' : '.cy.js');
        if (!patterns.some(pattern => path.matchesGlob(spec, pattern))) {
            throw new Error('coverage.config.json excludes ' + spec + '. Use a separate project for --demo.');
        }
        plan(source + '/e2e/' + runner + '/' + name + '.js', spec);
    }
    if (checkOnly) return;
    if (!owned) fs.writeFileSync(marker, '', {flag: 'wx'});
    for (const [from, to] of missing) {
        fs.mkdirSync(path.dirname(to), {recursive: true});
        fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    }
}

try {
    installDemo(process.argv[2], process.argv[3] === '--check');
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
