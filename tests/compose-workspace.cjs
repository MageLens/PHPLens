/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

// Disposable checkout with a fake docker command for Compose project tests.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const repo = path.resolve(__dirname, '..');
// Inputs of coverage_fingerprint, so bin/run-coverage reaches its first Compose command.
const tooling = ['package.json', 'package-lock.json', 'compose.coverage.yaml', 'docker/shopware'];

function workspace(t, content = '') {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-project-')));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    for (const file of ['install.sh', 'dependencies.yaml', 'bin/install', 'bin/common', 'bin/dependencies', 'bin/compose-project',
        'bin/application-compose', 'bin/start', 'bin/runner', 'bin/install-coverage', 'bin/run-coverage', ...tooling]) {
        fs.cpSync(path.join(repo, file), path.join(root, file), {recursive: true});
    }
    fs.mkdirSync(path.join(root, '.runtime'));
    fs.mkdirSync(path.join(root, 'commands'));
    if (content) fs.writeFileSync(path.join(root, '.env'), content, {mode: 0o600});
    // Docker stops a fresh installation at the scaffold, after its project settings are saved.
    fs.writeFileSync(path.join(root, 'commands/docker'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === 'info') process.exit(0);
if (args[0] === 'ps') {
    if (process.env.TEST_CHECKOUT) console.log('db\\t' + process.env.TEST_CHECKOUT);
    process.exit(Number(process.env.TEST_INSPECT_EXIT || 0));
}
if (args[0] === 'volume') {
    if (args[1] === 'create') fs.writeFileSync('created-volume', args.at(-1));
    if (args[1] === 'ls' && process.env.TEST_EXISTING_VOLUME) console.log(process.env.COMPOSE_PROJECT_NAME + '_dbdata');
    if (args[1] === 'inspect') console.log(process.env.TEST_VOLUME_OWNER || fs.realpathSync(process.cwd()));
    process.exit(0);
}
if (args[0] === 'compose' && args[1] === 'version') {console.log('2.24.4'); process.exit(0);}
if (args[0] === 'run') {
    if (args.at(-1) === '/tools/latest-version.php') console.log('6.7.16.1');
    else if (args.at(-1) === '--version') console.log('shopware-cli version 0.20.0');
    else process.exit(29);
    process.exit(0);
}
fs.appendFileSync('calls.jsonl', JSON.stringify({args, project: process.env.COMPOSE_PROJECT_NAME, runner: process.env.PHPLENS_RUNNER}) + '\\n');
process.exit(Number(process.env.TEST_DOCKER_EXIT || 0));
`, {mode: 0o755});
    const run = (script, args = [], env = {}, cwd = root) => spawnSync('bash', [script, ...args], {
        cwd, encoding: 'utf8', env: {...process.env, COMPOSE_PROJECT_NAME: '', APPLICATION_DOMAIN: '', APPLICATION_PORT: '',
            APPLICATION_HTTPS_PORT: '', RUNNER_VIEW_PORT: '', PHPLENS_RUNNER: '', MAGELENS_RUNNER: '', PATH: `${root}/commands:${process.env.PATH}`, ...env}
    });
    const read = file => fs.readFileSync(path.join(root, file), 'utf8');
    const write = (file, value) => fs.writeFileSync(path.join(root, file), value);
    const exists = file => fs.existsSync(path.join(root, file));
    const resolve = (requested = '', env = {}) => run('-c', [
        'ROOT=$PWD; source bin/compose-project; resolve_compose_project "$1" && printf "%s" "$COMPOSE_PROJECT_NAME"', 'test', requested
    ], env);
    const install = (args = [], env = {}) => run('install.sh', ['--container-only', ...args], env);
    const calls = () => exists('calls.jsonl') ? read('calls.jsonl').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    const coverageFingerprint = () => {
        const result = run('-c', ['source bin/common; coverage_fingerprint']);
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
    };
    const installed = () => {
        for (const file of ['composer.json', 'composer.lock', 'bin/console', 'public/index.php']) {
            fs.mkdirSync(path.dirname(path.join(root, 'src', file)), {recursive: true});
            write(`src/${file}`, '');
        }
        write('.runtime/installed', '6.7.16.1\n');
        write('.runtime/compose-project-name', 'client-shop\n');
        write('.runtime/coverage-build', `cypress ${coverageFingerprint()}\n`);
        write('.runtime/coverage-profile', `1 application cypress managed\n${root}\n`);
    };
    return {root, run, read, write, exists, resolve, install, calls, installed, coverageFingerprint};
}

module.exports = {workspace};
