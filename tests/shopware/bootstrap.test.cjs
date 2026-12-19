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
const {execFileSync, spawnSync} = require('node:child_process');

const repo = path.resolve(__dirname, '../..');
const bootstrap = path.join(repo, 'bootstrap.sh');
const commit = 'eeeb94118572b0675cbcf4a425c5513d8860125a';
const api = 'https://api.github.com/repos/MageLens/PHPLens';
const latestUrl = `${api}/releases/latest`;
const mainUrl = `${api}/commits/main`;
const tagUrl = 'https://github.com/MageLens/PHPLens/archive/refs/tags/v1.2.0.tar.gz';
const commitUrl = `https://github.com/MageLens/PHPLens/archive/${commit}.tar.gz`;
const bootstrapUrl = 'https://raw.githubusercontent.com/MageLens/PHPLens/main/bootstrap.sh';
const readmeCommands = fs.readFileSync(path.join(repo, 'README.md'), 'utf8').split(/\r?\n/).filter(line => line.includes(bootstrapUrl));
const developmentCommand = readmeCommands.find(line => line.endsWith(' --dev shopware.test'));
const stableCommand = readmeCommands.find(line => line.endsWith(' -- shopware.test'));
const released = {[latestUrl]: {body: '{\n  "tag_name": "v1.2.0",\n  "prerelease": false\n}\n'}, [tagUrl]: {archive: true}};
const development = {[mainUrl]: {body: commit}, [commitUrl]: {archive: true}};

function workspace(t, responses, options = {}) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phplens-bootstrap-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    const at = name => path.join(directory, name);
    const destination = at('project with spaces');
    for (const name of ['project with spaces', 'temporary', 'release', 'commands']) fs.mkdirSync(at(name));
    if (!options.missingInstaller) {
        fs.writeFileSync(at('release/install.sh'), `#!/usr/bin/env bash
printf '%s\\n' "$@" > arguments
read -r answer
printf '%s\\n' "$answer" > answer
exit ${options.installStatus ?? 0}
`, {mode: 0o755});
    }
    fs.writeFileSync(at('release/.hidden'), 'release contents\n');
    fs.writeFileSync(at('release/README.md'), 'release readme\n');
    execFileSync('tar', ['-czf', at('release.tar.gz'), '-C', directory, 'release']);
    if (options.corruptArchive) fs.truncateSync(at('release.tar.gz'), 20);
    // Like curl, the fake fails on HTTP errors
    // with -f, reports the status through -w and reaches no undeclared URL.
    fs.writeFileSync(at('commands/curl'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const url = args.at(-1);
fs.appendFileSync(${JSON.stringify(at('requests'))}, url + '\\n');
const response = ${JSON.stringify(responses)}[url];
if (!response) process.exit(6);
if (response.createReadme) fs.writeFileSync('README.md', 'local readme\\n');
const status = response.status ?? 200;
if (status >= 400 && args.some(arg => /^-[a-zA-Z]*f/.test(arg))) process.exit(22);
const body = response.archive ? fs.readFileSync(${JSON.stringify(at('release.tar.gz'))}) : response.body ?? '';
const output = args.findIndex(arg => /^-[a-zA-Z]*o$/.test(arg));
if (output < 0) process.stdout.write(body);
else fs.writeFileSync(args[output + 1], body);
if (args.includes('-w')) process.stdout.write(args[args.indexOf('-w') + 1].replace('%{http_code}', status));
process.exitCode = response.exitCode ?? 0;
`, {mode: 0o755});
    return {
        destination,
        commands: at('commands'),
        read: file => fs.readFileSync(path.join(destination, file), 'utf8'),
        requests: () => fs.existsSync(at('requests')) ? fs.readFileSync(at('requests'), 'utf8').trim().split('\n') : [],
        run(args = [], command = fs.readFileSync(bootstrap, 'utf8'), input) {
            // Early refusals can exit before Node writes to stdin. Only supply input for interactive installs.
            const result = spawnSync('bash', ['-c', command, '--', ...args], {
                cwd: destination, encoding: 'utf8', input, timeout: 10000,
                env: {...process.env, PATH: `${at('commands')}:${process.env.PATH}`, TMPDIR: at('temporary')},
            });
            assert.ifError(result.error);
            assert.deepEqual(fs.readdirSync(at('temporary')), [], 'Temporary downloads must be cleaned up');
            return result;
        },
    };
}

for (const [channel, responses, command, requests, version] of [
    ['stable', released, stableCommand, [latestUrl, tagUrl], 'v1.2.0'],
    ['development', development, developmentCommand, [mainUrl, commitUrl], `main (${commit})`],
]) {
    for (const [failure, response, expectedStatus] of [
        ['failed', {status: 404}, 22],
        ['truncated', {body: 'touch partial-script\n', exitCode: 18}, 18],
    ]) {
        test(`${channel} README command stops on a ${failure} bootstrap download`, t => {
            assert.ok(command);
            const f = workspace(t, {[bootstrapUrl]: response});
            const result = f.run([], command);
            assert.equal(result.status, expectedStatus, result.stderr);
            assert.deepEqual(f.requests(), [bootstrapUrl]);
            assert.deepEqual(fs.readdirSync(f.destination), []);
        });
    }

    test(`${channel} install records its version and passes arguments and stdin to the installer`, t => {
        assert.ok(command);
        const f = workspace(t, {...responses, [bootstrapUrl]: {body: fs.readFileSync(bootstrap, 'utf8')}});
        fs.chmodSync(f.destination, 0o700);
        const args = ['--version', '6.7.16.1', '--container-only', 'one argument'];
        // The extracted source directory will be 0755 even on hosts with a private umask.
        const result = f.run(args, `umask 022; ${command} "$@"`, 'interactive answer\n');
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(f.requests(), [bootstrapUrl, ...requests]);
        assert.equal(fs.statSync(f.destination).mode & 0o777, 0o700);
        assert.equal(f.read('.runtime/phplens-version'), version + '\n');
        assert.equal(f.read('arguments'), 'shopware.test\n' + args.join('\n') + '\n');
        assert.equal(f.read('answer'), 'interactive answer\n');
        assert.equal(f.read('.hidden'), 'release contents\n');
    });
}

for (const [format, body] of [
    ['compact', JSON.stringify({id: 42, tag_name: 'v1.2.0', prerelease: false})],
    ['line-wrapped', '{\n  "id": 42,\n  "tag_name" \n :\n  "v1.2.0"\n}'],
]) {
    test(`stable install reads the tag from ${format} release metadata`, t => {
        const f = workspace(t, {...released, [latestUrl]: {body}});
        const result = f.run();
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(f.requests(), [latestUrl, tagUrl]);
        assert.equal(f.read('.runtime/phplens-version'), 'v1.2.0\n');
    });
}

test('stable install without a release points to the development command and never uses main', t => {
    const f = workspace(t, {...development, [latestUrl]: {status: 404, body: '{"message":"Not Found"}'}});
    const result = f.run(['shopware.test']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no stable PHPLens release/i);
    assert.ok(result.stderr.includes(developmentCommand), result.stderr);
    assert.deepEqual(f.requests(), [latestUrl]);
    assert.deepEqual(fs.readdirSync(f.destination), []);
});

for (const [name, responses, flags, message, options] of [
    ['an unreachable release lookup', {}, [], /Could not look up the latest release/],
    ['a rate-limited release lookup', {[latestUrl]: {status: 403, body: '{"message":"API rate limit exceeded"}'}}, [], /Could not look up the latest release/],
    ['a release without a tag', {[latestUrl]: {body: '{}'}}, [], /valid release tag/],
    ['a tag only in release notes', {[latestUrl]: {body: JSON.stringify({body: '{"tag_name":"v1.2.0"}'})}}, [], /valid release tag/],
    ['a release tag that is a path', {[latestUrl]: {body: '{"tag_name": "../main"}'}}, [], /valid release tag/],
    ['an unreachable main lookup', {}, ['--dev'], /Could not look up the latest commit/],
    ['a main lookup without a commit', {[mainUrl]: {body: '{}'}}, ['--dev'], /Could not look up the latest commit/],
    ['a failed download', {[latestUrl]: released[latestUrl], [tagUrl]: {status: 404}}, [], /Could not download PHPLens v1\.2\.0/],
    ['a corrupt archive', released, [], /Could not extract/, {corruptArchive: true}],
    ['an archive without an installer', released, [], /executable install\.sh/, {missingInstaller: true}],
]) {
    test(`bootstrap rejects ${name} and leaves the directory empty`, t => {
        const f = workspace(t, responses, options);
        const result = f.run(flags);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, message);
        assert.doesNotMatch(result.stderr, /no stable PHPLens release/i);
        assert.deepEqual(fs.readdirSync(f.destination), []);
    });
}

for (const existing of ['user-file', '.env', 'dangling-link']) {
    test(`bootstrap refuses a directory containing ${existing} before any download`, t => {
        const f = workspace(t, released);
        const file = path.join(f.destination, existing);
        if (existing === 'dangling-link') fs.symlinkSync('missing', file);
        else fs.writeFileSync(file, 'preserve me\n');
        const result = f.run();
        assert.equal(result.status, 1);
        assert.match(result.stderr, /empty directory.*\.\/install\.sh/);
        assert.deepEqual(f.requests(), []);
        assert.deepEqual(fs.readdirSync(f.destination), [existing]);
    });
}

test('bootstrap rechecks the directory after downloading and leaves new files alone', t => {
    const f = workspace(t, {...released, [tagUrl]: {archive: true, createReadme: true}});
    const result = f.run();
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /empty directory/);
    assert.deepEqual(fs.readdirSync(f.destination), ['README.md']);
    assert.equal(f.read('README.md'), 'local readme\n');
});

test('a collision after the final directory check neither replaces nor runs a local installer', t => {
    const f = workspace(t, released);
    fs.writeFileSync(path.join(f.commands, 'mv'), `#!/usr/bin/env bash
printf '#!/bin/sh\\ntouch ran-local-installer\\n' > install.sh
chmod +x install.sh
command -p mv "$@"
`, {mode: 0o755});
    const result = f.run();
    assert.equal(result.status, 1, result.stderr);
    assert.equal(f.read('install.sh'), '#!/bin/sh\ntouch ran-local-installer\n');
    assert.ok(!fs.existsSync(path.join(f.destination, 'ran-local-installer')));
    assert.ok(!fs.existsSync(path.join(f.destination, 'arguments')));
});

test('a failed installation keeps its exit status and files for a retry', t => {
    const f = workspace(t, released, {installStatus: 37});
    assert.equal(f.run().status, 37);
    assert.ok(fs.existsSync(path.join(f.destination, 'install.sh')));
    assert.equal(f.read('.runtime/phplens-version'), 'v1.2.0\n');
});

test('the README demo command forwards the selected runner without a checkout', t => {
    const demo = readmeCommands.find(line => line.endsWith(' --dev --demo'));
    assert.ok(demo);
    for (const flags of ['--demo', '--playwright --demo']) {
        const f = workspace(t, {...development, [bootstrapUrl]: {body: fs.readFileSync(bootstrap, 'utf8')}});
        const result = f.run([], demo.replace('--demo', flags), 'shopware.test\n');
        assert.equal(result.status, 0, result.stderr);
        assert.equal(f.read('arguments'), flags.split(' ').join('\n') + '\n');
        assert.equal(f.read('answer'), 'shopware.test\n');
        assert.deepEqual(f.requests(), [bootstrapUrl, mainUrl, commitUrl]);
    }
});
