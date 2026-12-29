/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('runner and acceptance dependencies exclude Magento template coverage', () => {
    const removed = ['@vitaliiboiko/magento-template-coverage', '@magelens/magento-template-coverage'];
    const files = ['package.json', 'package-lock.json'];
    for (const file of files) {
        assert.equal(fs.existsSync(path.join(root, 'tests/shopware', file)), false, 'Share the root runner dependencies');
        const manifest = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
        const packages = manifest.packages ?? {};
        // npm lockfiles can omit the name when it follows from the installation path.
        const names = new Set(Object.keys(packages).map(location => location.split('node_modules/').pop()));
        for (const entry of [manifest, ...Object.values(packages)]) {
            if (entry.name) names.add(entry.name);
            for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
                for (const name of Object.keys(entry[field] ?? {})) names.add(name);
            }
        }
        for (const name of removed) assert.ok(!names.has(name), `${file} includes ${name}`);
    }
});

const tooling = [
    'bin/', 'docker/', 'cypress/', 'playwright/', '.github/', 'tests/ci/', 'tests/shopware/',
    'bootstrap.sh', 'install.sh', 'compose.yaml', 'compose.coverage.yaml', 'dependencies.yaml',
    'cypress.config.cjs', 'playwright.config.cjs', 'coverage.config.json', 'package.json'
];
const magentoRuntime = [
    /\bMagento\\|\bapp\/(?:bootstrap|etc\/(?:config|env))\.php\b|\bbin\/magento\b/i,
    /\b(?:magento|mage-os|hyva-themes|markshust)\/|\b(?:docker-magento|MARKSHUST_DOCKER_MAGENTO_VERSION)\b/i,
    /\b(?:hyvaCsp|HYVA_VERSION)\b|--hyva\b|['"]hyva['"]/i,
    /\b(?:data-mage-init|x-magento-init|magento-template-coverage)\b/i
];

test('PHPLens tooling no longer uses Magento images, bootstrap or browser hooks', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--', ...tooling], {cwd: root, encoding: 'utf8'}).split('\0')
        .filter(file => file && !/\.(?:md|license)$/.test(file))
        .filter(file => fs.lstatSync(path.join(root, file), {throwIfNoEntry: false})?.isFile());
    const offenders = files.flatMap(file => fs.readFileSync(path.join(root, file), 'utf8').split('\n')
        .flatMap((line, index) => magentoRuntime.some(pattern => pattern.test(line))
            ? [`${file}:${index + 1}: ${line.trim().slice(0, 120)}`] : []));
    assert.deepEqual(offenders, []);
});

test('the package, agent instructions and tooling use current PHPLens names', () => {
    const read = file => fs.readFileSync(path.join(root, file), 'utf8');
    const lock = JSON.parse(read('package-lock.json'));
    assert.deepEqual([JSON.parse(read('package.json')).name, lock.name, lock.packages[''].name], ['phplens', 'phplens', 'phplens']);
    assert.deepEqual(read('AGENTS.md').split('\n').filter(line => magentoRuntime.some(pattern => pattern.test(line))), []);
    const notes = execFileSync('git', ['ls-files', '-z', '--', 'AGENTS.md', ...tooling], {cwd: root, encoding: 'utf8'})
        .split('\0').filter(file => file && fs.lstatSync(path.join(root, file), {throwIfNoEntry: false})?.isFile())
        .filter(file => read(file).includes('SW-AUDIT'));
    assert.deepEqual(notes, []);
});
