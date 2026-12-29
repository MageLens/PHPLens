/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const suites = require('./test-suites.cjs');

const markerLicense = `Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
`;

function installDemo(runner, source, checkOnly = false) {
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    const marker = plugin + '/.magelens-demo';
    const patterns = suites.patterns(runner);
    const missing = [];
    const stat = file => fs.lstatSync(file, {throwIfNoEntry: false});

    // Validate every destination before adding anything. Never follow a link or
    // replace an existing file, even when repairing an interrupted installation.
    function plan(from, to, digest) {
        const input = fs.lstatSync(from);
        const existing = stat(to);
        if (input.isDirectory()) {
            if (existing && !existing.isDirectory()) throw new Error('Expected a directory at ' + to);
            for (const name of fs.readdirSync(from).sort()) {
                if (name === '.DS_Store') continue;
                plan(path.join(from, name), path.join(to, name), digest);
            }
            return;
        }
        if (!input.isFile()) throw new Error('Invalid demo file: ' + from);
        const content = fs.readFileSync(from);
        if (digest) digest.update(path.relative(source, from) + '\0' + content.length + '\0').update(content);
        if (existing?.isFile() && content.equals(fs.readFileSync(to))) return;
        // An older, unmarked installation must match every bundled plugin file.
        if (digest && installed && !owned) {
            throw new Error('OpenBlogware already exists. Use a separate project for --demo.');
        }
        if (existing) throw new Error(to + ' differs from the demo. Use a separate project for --demo.');
        missing.push([from, to]);
    }

    const specs = 'src/tests/e2e/' + runner;
    for (const directory of ['src', 'src/custom', 'src/custom/plugins', 'src/tests', 'src/tests/e2e', specs]) {
        const existing = stat(directory);
        if (existing && !existing.isDirectory()) throw new Error('Expected a directory at ' + directory);
    }
    const installed = stat(plugin);
    if (installed && !installed.isDirectory()) throw new Error('Expected a directory at ' + plugin);
    const owned = stat(marker);
    if (owned && !owned.isFile()) throw new Error('Invalid demo installation marker.');
    // Identify the bundled plugin independently of the selected runner and checkout.
    const digest = createHash('sha256');
    plan(source + '/plugin', plugin, digest);
    const revision = digest.digest('hex') + '\n';
    if (owned && fs.readFileSync(marker, 'utf8') !== revision) {
        throw new Error('OpenBlogware belongs to a different demo revision. Use a separate project for --demo.');
    }
    const license = stat(marker + '.license');
    if (license && (!license.isFile() || fs.readFileSync(marker + '.license', 'utf8') !== markerLicense)) {
        throw new Error(marker + '.license differs from the demo. Use a separate project for --demo.');
    }
    for (const name of ['blog-baseline', 'blog-pagination']) {
        const spec = specs + '/' + name + (runner === 'playwright' ? '.spec.js' : '.cy.js');
        if (!patterns.some(pattern => path.matchesGlob(spec, pattern))) {
            throw new Error('coverage.config.json excludes ' + spec + '. Use a separate project for --demo.');
        }
        plan(source + '/samples/' + runner + '/' + path.basename(spec), spec);
    }
    if (checkOnly) return;
    if (!owned) {
        fs.mkdirSync(plugin, {recursive: true});
        fs.writeFileSync(marker, revision, {flag: 'wx'});
    }
    if (!license) fs.writeFileSync(marker + '.license', markerLicense, {flag: 'wx'});
    for (const [from, to] of missing) {
        fs.mkdirSync(path.dirname(to), {recursive: true});
        fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    }
}

try {
    installDemo(process.argv[2], process.argv[3], process.argv[4] === '--check');
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
