/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {load: parseYaml} = require('js-yaml');
const root = path.resolve(__dirname, '..');
const yaml = fs.readFileSync(path.join(root, 'dependencies.yaml'), 'utf8');
const keys = [...yaml.matchAll(/^([A-Z][A-Z0-9_]*):/gm)].map(match => match[1]);
const configured = key => yaml.match(new RegExp(`^${key}: "([^"]+)"`, 'm'))[1];
const select = (content, values) => Object.entries(values).reduce((text, [key, value]) =>
    text.replace(new RegExp(`^${key}:.*$`, 'm'), `${key}: "${value}"`), content);

function load(t, content, env = {}) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dependencies-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    const file = path.join(directory, 'dependencies.yaml');
    fs.writeFileSync(file, content);
    return spawnSync('bash', ['-eu', '-c', 'source "$1"; load_dependencies "$2"; for key in "${@:3}"; do printf "%s\\n" "${!key}"; done',
        'test', path.join(root, 'bin/dependencies'), file, ...keys], {encoding: 'utf8', env: {...process.env, ...env}});
}

test('dependency YAML overrides stale environment variables and accepts comments, quotes and CRLF', t => {
    const stale = Object.fromEntries(keys.map(key => [key, 'stale']));
    const content = yaml.replaceAll('"', "'").replaceAll('\n', ' # note\r\n');
    const result = load(t, content, stale);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, keys.map(configured).join('\n') + '\n');
});

test('dependency YAML rejects missing, duplicate, unknown, unpinned and unsafe values', t => {
    for (const [content, message] of [
        ...keys.map(key => [yaml.replace(new RegExp(`^${key}:.*\\n`, 'm'), ''), `missing dependency ${key}`]),
        [yaml + `SHOPWARE_CLI_VERSION: "${configured('SHOPWARE_CLI_VERSION')}"\n`, 'duplicate key SHOPWARE_CLI_VERSION'],
        [yaml + 'TYPO_VERSION: "1.2.3"\n', 'unknown dependency key TYPO_VERSION'],
        [yaml + 'PCOV_VERSION=1.2.3\n', 'expected KEY: "value"'],
        [select(yaml, {SHOPWARE_CLI_VERSION: '$(touch must-not-execute)'}), 'expected KEY: "value"'],
        [select(yaml, {SHOPWARE_CLI_VERSION: 'latest'})],
        [yaml + 'PCOV_VERSION: "1.2.3"\n', 'unknown dependency key PCOV_VERSION'],
        [select(yaml, {CHROME_VERSION: '157.0.8103'})],
        [select(yaml, {CHROME_LINUX_X64_SHA256: '1234'})],
        [select(yaml, {SHOPWARE_IMAGE: 'ghcr.io/shopware/docker-dev:php8.4-node24-caddy'})],
        [select(yaml, {DATABASE_IMAGE: 'mariadb:11.4'})],
        [select(yaml, {REDIS_IMAGE: 'redis:7.4-alpine'})]
    ]) {
        const result = load(t, content);
        assert.notEqual(result.status, 0, content);
        if (message) assert.ok(result.stderr.includes(message), result.stderr);
    }
    assert.equal(fs.existsSync(path.join(root, 'must-not-execute')), false);
});

function dependabotUpdates(config) {
    return parseYaml(config).updates
        .filter(update => ['npm', 'composer'].includes(update['package-ecosystem']))
        .map(update => `${update['package-ecosystem']} ${update.directory}`);
}

test('Dependabot entries accept CRLF, quoted paths and reordered keys', () => {
    const config = [
        'updates:',
        '  - directory: "/tests/shopware"',
        '    package-ecosystem: npm',
        '    schedule: {interval: weekly}',
    ].join('\r\n');
    assert.deepEqual(dependabotUpdates(config), ['npm /tests/shopware']);
});

test('Dependabot updates every committed npm and Composer lockfile except the Twig parser', () => {
    const config = fs.readFileSync(path.join(root, '.github/dependabot.yml'), 'utf8');
    const updated = dependabotUpdates(config);
    const listed = spawnSync('git', ['ls-files', '*package-lock.json', '*composer.lock'], {cwd: root, encoding: 'utf8'});
    assert.equal(listed.status, 0, listed.stderr);
    const locked = listed.stdout.trim().split('\n').map(file =>
        `${file.endsWith('composer.lock') ? 'composer' : 'npm'} ${path.posix.join('/', path.posix.dirname(file))}`);
    // The parser follows an unreleased branch; its locked commit is updated by hand.
    assert.deepEqual(updated.sort(), locked.filter(entry => entry !== 'composer /docker/shopware/twig-parser').sort());
});

test('Dependabot leaves the runner versions to Core', () => {
    const config = parseYaml(fs.readFileSync(path.join(root, '.github/dependabot.yml'), 'utf8'));
    const npm = config.updates.find(update => update['package-ecosystem'] === 'npm' && update.directory === '/');
    for (const name of ['cypress', '@cypress/code-coverage', '@playwright/test', 'playwright', 'playwright-core']) {
        assert.ok(npm.ignore.some(rule => rule['dependency-name'] === name), name);
    }
});

test('the host uses the same Core archive as npm and has no Compose implementation', () => {
    const entry = require('../package-lock.json').packages['node_modules/@magelens/core'];
    assert.equal(entry.version, configured('CORE_VERSION'));
    assert.equal(entry.resolved, 'https://codeload.github.com/MageLens/Core/tar.gz/' + configured('CORE_REVISION'));
    assert.equal(entry.integrity, 'sha512-' + Buffer.from(configured('CORE_SHA512'), 'hex').toString('base64'));
    const copies = spawnSync('git', ['grep', '-nE', '^[[:space:]]*core_[[:alnum:]_]+[(][)]', '--', '.', ':!tests'],
        {cwd: root, encoding: 'utf8'});
    assert.equal(copies.status, 1, copies.stderr || copies.stdout);
});

test('Core download, verification and cache failures stop before Docker and clean up temporary archives', t => {
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'phplens-cache-'));
    t.after(() => fs.rmSync(cache, {recursive: true, force: true}));
    const run = command => spawnSync('bash', ['-eu', '-c', command + '; docker() { echo unexpected; }; source bin/common; dc up'],
        {cwd: root, encoding: 'utf8', env: {...process.env, XDG_CACHE_HOME: cache}});
    require('@magelens/core/coverage-command/v1/contract').seedLoader(cache);
    const cacheDir = path.join(cache, 'magelens/core');
    const failed = run('curl() { return 7; }');
    assert.notEqual(failed.status, 0);
    assert.equal(failed.stdout, '');
    assert.deepEqual(fs.readdirSync(cacheDir), []);
    const download = 'curl() { echo downloaded > "${!#}"; }';
    const checksumFailure = download + '; openssl() { if [[ -n ${CORE_SHA512:-} ]]; then return 1; fi; command openssl "$@"; }';
    const unverified = run(checksumFailure);
    assert.notEqual(unverified.status, 0);
    assert.equal(unverified.stdout, '');
    assert.deepEqual(fs.readdirSync(cacheDir), []);

    const moveFailed = run(download + '; openssl() { if [[ -n ${CORE_SHA512:-} ]]; then echo "$CORE_SHA512"; else command openssl "$@"; fi; }; mv() { echo "move failed" >&2; return 1; }');
    assert.notEqual(moveFailed.status, 0);
    assert.match(moveFailed.stderr, /move failed/);
    assert.equal(moveFailed.stdout, '');
    assert.deepEqual(fs.readdirSync(cacheDir), []);

    const archive = path.join(cacheDir, configured('CORE_SHA512') + '.tar.gz');
    fs.writeFileSync(archive, 'invalid');
    const cached = run(checksumFailure);
    assert.notEqual(cached.status, 0);
    assert.equal(cached.stdout, '');
    assert.equal(fs.readFileSync(archive, 'utf8'), 'invalid');
    const corrupt = run('curl() { return 7; }');
    assert.notEqual(corrupt.status, 0);
    assert.match(corrupt.stderr, /Core archive checksum mismatch/);
    assert.equal(corrupt.stdout, '');
    assert.deepEqual(fs.readdirSync(cacheDir), []);
});
