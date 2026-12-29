/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const suites = require('./test-suites.cjs');

const plugin = 'src/custom/plugins/WerklOpenBlogware';
const marker = plugin + '/.magelens-demo';
const buildManifest = plugin + '/.magelens-demo-build.json';
const markerLicense = `Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
`;
const generatedFiles = new Set([
    'src/Resources/app/administration/package-lock.json',
]);
const generatedDirectories = [
    'src/Resources/public/administration',
];

const stat = file => fs.lstatSync(file, {throwIfNoEntry: false});
const toPosix = file => file.split(path.sep).join('/');
const sha256 = content => createHash('sha256').update(content).digest('hex');
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const hasRecordedFile = (buildState, rel) => Boolean(buildState && Object.prototype.hasOwnProperty.call(buildState.files, rel));
const matchesRecordedBuild = (buildState, rel, target) =>
    hasRecordedFile(buildState, rel) && buildState.files[rel] === sha256(fs.readFileSync(target));

function isGeneratedDirectoryPath(relativePath) {
    const normalized = toPosix(relativePath);
    return generatedDirectories.some(dir => normalized === dir || normalized.startsWith(dir + '/'));
}

function isGeneratedPath(relativePath) {
    const normalized = toPosix(relativePath);
    return generatedFiles.has(normalized) || isGeneratedDirectoryPath(normalized);
}

function readMarkerRevision() {
    const existing = stat(marker);
    if (!existing) return null;
    if (!existing.isFile()) throw new Error('Invalid demo installation marker.');
    return fs.readFileSync(marker, 'utf8');
}

function readBuildManifest() {
    const existing = stat(buildManifest);
    if (!existing) return null;
    if (!existing.isFile()) throw new Error('Invalid demo build manifest.');
    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(buildManifest, 'utf8'));
    } catch {
        throw new Error('Invalid demo build manifest.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
        || Object.keys(parsed).some(key => key !== 'version' && key !== 'revision' && key !== 'files')
        || parsed.version !== 1 || !isHash(parsed.revision)
        || !parsed.files || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
        throw new Error('Invalid demo build manifest.');
    }
    for (const [relativePath, hash] of Object.entries(parsed.files)) {
        if (!isGeneratedPath(relativePath) || relativePath.includes('..') || path.isAbsolute(relativePath) || !isHash(hash)) {
            throw new Error('Invalid demo build manifest.');
        }
    }
    return parsed;
}

function walkGeneratedDirectory(directory, onFile, invalidMessage) {
    const existing = stat(directory);
    if (!existing) return;
    if (!existing.isDirectory()) throw new Error('Expected a directory at ' + directory);
    for (const name of fs.readdirSync(directory).sort()) {
        if (name === '.DS_Store') continue;
        const target = path.join(directory, name);
        const entry = stat(target);
        if (entry.isDirectory()) {
            walkGeneratedDirectory(target, onFile, invalidMessage);
        } else if (entry.isFile()) {
            onFile(toPosix(path.relative(plugin, target)), target);
        } else {
            throw new Error(invalidMessage(target));
        }
    }
}

function collectGeneratedFiles() {
    const files = {};
    for (const relativePath of [...generatedFiles].sort()) {
        const target = path.join(plugin, relativePath);
        const existing = stat(target);
        if (!existing) continue;
        if (!existing.isFile()) throw new Error('Expected a file at ' + target);
        files[relativePath] = sha256(fs.readFileSync(target));
    }
    for (const directory of generatedDirectories) {
        walkGeneratedDirectory(
            path.join(plugin, directory),
            (rel, target) => { files[rel] = sha256(fs.readFileSync(target)); },
            target => 'Expected a file at ' + target
        );
    }
    return files;
}

function recordBuildManifest() {
    const markerRevision = readMarkerRevision();
    if (!markerRevision || !isHash(markerRevision.trim())) {
        throw new Error('Invalid demo installation marker.');
    }
    const existing = stat(buildManifest);
    if (existing && !existing.isFile()) throw new Error('Invalid demo build manifest.');
    const payload = JSON.stringify({
        version: 1,
        revision: markerRevision.trim(),
        files: collectGeneratedFiles(),
    }, null, 2) + '\n';
    const temp = buildManifest + '.tmp.' + process.pid;
    fs.writeFileSync(temp, payload, {flag: 'wx'});
    try {
        fs.renameSync(temp, buildManifest);
    } catch (error) {
        fs.rmSync(temp, {force: true});
        throw error;
    }
}

function installDemo(runner, source, mode = '') {
    if (mode === '--record-build') {
        recordBuildManifest();
        return;
    }
    if (mode && mode !== '--check') {
        throw new Error('Unknown install-demo option: ' + mode);
    }
    const checkOnly = mode === '--check';
    const patterns = suites.patterns(runner);
    const missing = [];
    const upstreamPluginFiles = new Set();

    const specs = 'src/tests/e2e/' + runner;
    for (const directory of ['src', 'src/custom', 'src/custom/plugins', 'src/tests', 'src/tests/e2e', specs]) {
        const existing = stat(directory);
        if (existing && !existing.isDirectory()) throw new Error('Expected a directory at ' + directory);
    }
    const installed = stat(plugin);
    if (installed && !installed.isDirectory()) throw new Error('Expected a directory at ' + plugin);
    const markerRevision = readMarkerRevision();
    const owned = markerRevision !== null;
    const buildState = readBuildManifest();
    if (buildState && !owned) {
        throw new Error('OpenBlogware already exists. Use a separate project for --demo.');
    }
    if (buildState && buildState.revision !== markerRevision.trim()) {
        throw new Error('OpenBlogware belongs to a different demo revision. Use a separate project for --demo.');
    }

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
        const rel = digest ? toPosix(path.relative(plugin, to)) : '';
        if (digest) upstreamPluginFiles.add(rel);
        if (existing?.isFile() && content.equals(fs.readFileSync(to))) return;
        // An older, unmarked installation must match every bundled plugin file.
        if (digest && installed && !owned) {
            throw new Error('OpenBlogware already exists. Use a separate project for --demo.');
        }
        if (digest && owned && buildState && isGeneratedPath(rel)) {
            if (existing) {
                if (existing.isFile() && matchesRecordedBuild(buildState, rel, to)) return;
                throw new Error(to + ' differs from the demo. Use a separate project for --demo.');
            }
            if (isGeneratedDirectoryPath(rel) && !hasRecordedFile(buildState, rel)) return;
            missing.push([from, to]);
            return;
        }
        if (existing) throw new Error(to + ' differs from the demo. Use a separate project for --demo.');
        missing.push([from, to]);
    }

    // Identify the bundled plugin independently of the selected runner and checkout.
    const digest = createHash('sha256');
    plan(source + '/plugin', plugin, digest);
    const revision = digest.digest('hex') + '\n';
    if (owned && markerRevision !== revision) {
        throw new Error('OpenBlogware belongs to a different demo revision. Use a separate project for --demo.');
    }
    if (installed) {
        for (const directory of generatedDirectories) {
            walkGeneratedDirectory(
                path.join(plugin, directory),
                (rel, target) => {
                    if (upstreamPluginFiles.has(rel) || matchesRecordedBuild(buildState, rel, target)) return;
                    throw new Error(target + ' differs from the demo. Use a separate project for --demo.');
                },
                target => target + ' differs from the demo. Use a separate project for --demo.'
            );
        }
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
    installDemo(process.argv[2], process.argv[3], process.argv[4]);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
