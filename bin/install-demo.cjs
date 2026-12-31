/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {checkRunner} = require('@magelens/core/coverage-command/v1');
const {digest} = require('@magelens/core/istanbul-coverage/v1');
const suites = require('./test-suites.cjs');

const markerLicense = `Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
`;

function installDemo(runner, checkOnly = false) {
    const source = 'examples/shopware';
    const plugin = 'src/custom/plugins/CoverageProbe';
    const marker = plugin + '/.magelens-demo';
    checkRunner(runner);
    const missing = [];
    const stat = file => fs.lstatSync(file, {throwIfNoEntry: false});

    // Validate every destination before adding anything. Never follow a link or
    // replace an existing file, even when repairing an interrupted installation.
    function plan(from, to, inputs) {
        const input = fs.lstatSync(from);
        const existing = stat(to);
        if (input.isDirectory()) {
            if (existing && !existing.isDirectory()) throw new Error('Expected a directory at ' + to);
            for (const name of fs.readdirSync(from).sort()) {
                if (name === '.DS_Store') continue;
                plan(path.join(from, name), path.join(to, name), inputs);
            }
            return;
        }
        if (!input.isFile()) throw new Error('Invalid demo file: ' + from);
        const content = fs.readFileSync(from);
        if (inputs) inputs.push(Buffer.from(from + '\0' + content.length + '\0'), content);
        if (existing?.isFile() && content.equals(fs.readFileSync(to))) return;
        // An older, unmarked installation must match every bundled plugin file.
        if (inputs && installed && !owned) {
            throw new Error('CoverageProbe already exists. Use a separate project for --demo.');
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
    const inputs = [];
    plan(source + '/CoverageProbe', plugin, inputs);
    const revision = digest(Buffer.concat(inputs)) + '\n';
    if (owned && fs.readFileSync(marker, 'utf8') !== revision) {
        throw new Error('CoverageProbe belongs to a different demo revision. Use a separate project for --demo.');
    }
    const license = stat(marker + '.license');
    if (license && (!license.isFile() || fs.readFileSync(marker + '.license', 'utf8') !== markerLicense)) {
        throw new Error(marker + '.license differs from the demo. Use a separate project for --demo.');
    }
    // Only the proposed destinations belong in this check. Existing tests
    // must not make an excluded example appear installable.
    const preview = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-specs-'));
    try {
        fs.mkdirSync(path.join(preview, specs), {recursive: true});
        const destinations = ['shopware', 'twig-products'].map(name => {
            const spec = specs + '/' + name + (runner === 'playwright' ? '.spec.js' : '.cy.js');
            plan(source + '/e2e/' + runner + '/' + name + '.js', spec);
            fs.writeFileSync(path.join(preview, spec), '');
            return spec;
        });
        const selected = suites.resolve(runner, {root: preview, config: suites.configuration()});
        const excluded = destinations.find(file => !selected.includes(file));
        if (excluded) throw new Error('coverage.config.json excludes ' + excluded + '. Use a separate project for --demo.');
    } catch (error) {
        if (error instanceof suites.NoBrowserTestsError) error.message = 'coverage.config.json excludes the demo. ' + error.message;
        throw error;
    } finally {
        fs.rmSync(preview, {recursive: true, force: true});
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
    installDemo(process.argv[2], process.argv[3] === '--check');
} catch (error) {
    console.error(error.message);
    process.exitCode = error.exitCode ?? 1;
}
