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
const {workspace} = require('./compose-workspace.cjs');

// Platform defaults (project name, ports) are checked by each platform suite.
test('new projects follow argument, environment, saved name, default precedence without changing domain or ports', t => {
    for (const [content, argument, env, expected] of [
        ['COMPOSE_PROJECT_NAME=saved-shop\n', [], {}, 'saved-shop'],
        ['COMPOSE_PROJECT_NAME=saved-shop\n', [], {COMPOSE_PROJECT_NAME: 'env-shop'}, 'env-shop'],
        ['COMPOSE_PROJECT_NAME=saved-shop\n', ['--project-name', 'client-shop'], {COMPOSE_PROJECT_NAME: 'env-shop'}, 'client-shop'],
        ['', ['--project-name=9_client-shop'], {}, '9_client-shop']
    ]) {
        const f = workspace(t, content + 'APPLICATION_DOMAIN=independent.test\nAPPLICATION_PORT=18080\nAPPLICATION_HTTPS_PORT=18443\nRUNNER_VIEW_PORT=16080\n');
        const result = f.install(argument, env);
        assert.equal(result.status, 29, result.stderr);
        assert.equal(f.read('.runtime/compose-project-name'), expected + '\n');
        assert.match(f.read('.env'), new RegExp(`^COMPOSE_PROJECT_NAME=${expected}$`, 'm'));
        assert.match(f.read('.env'), /^APPLICATION_DOMAIN=independent.test$/m);
        assert.match(f.read('.env'), /^APPLICATION_PORT=18080\nAPPLICATION_HTTPS_PORT=18443\nRUNNER_VIEW_PORT=16080$/m);
        assert.equal(fs.statSync(path.join(f.root, '.env')).mode & 0o777, 0o600);
        const saved = f.read('.env');
        assert.equal(f.install().status, 29);
        assert.equal(f.read('.env'), saved, 'Interrupted installation reuses its saved name');
        assert.equal(f.resolve().stdout, expected);
        assert.equal(f.exists('.runtime/workflow.lock'), false);
    }
});

test('literal quoted dotenv names, comments, CRLF and duplicate keys are normalized without executing code', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=old\r\n COMPOSE_PROJECT_NAME = "client_shop-2"\t# comment\r\nUNRELATED=$(touch should-not-exist)\n');
    assert.equal(f.resolve().stdout, 'client_shop-2');
    assert.equal(f.install().status, 29);
    assert.equal(f.read('.env').match(/^COMPOSE_PROJECT_NAME=/gm).length, 1);
    assert.match(f.read('.env'), /^UNRELATED=\$\(touch should-not-exist\)$/m);
    assert.equal(f.exists('should-not-exist'), false);
});

test('invalid and missing project names fail before mutating configuration or installation state', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    f.write('.runtime/installed', '6.7.16.1\n');
    const original = f.read('.env');
    for (const args of [['--project-name'], ['--project-name', ''], ['--project-name='], ['--project-name', '--runner=playwright'],
        ...['Uppercase', '-shop', '_shop', 'shop.test', 'two shops', '../shop', '$(touch should-not-exist)', 'éshop', 'shop\nnext'].map(name => ['--project-name', name])]) {
        const result = f.install(args);
        assert.notEqual(result.status, 0, JSON.stringify(args));
        assert.match(result.stderr, /Usage: \.\/install\.sh|Invalid Compose project name/);
        assert.equal(f.read('.env'), original);
        assert.equal(f.read('.runtime/installed'), '6.7.16.1\n');
        assert.equal(f.exists('.runtime/workflow.lock'), false);
    }
    assert.notEqual(f.resolve('', {COMPOSE_PROJECT_NAME: 'INVALID'}).status, 0);
    f.write('.env', 'COMPOSE_PROJECT_NAME=$(touch should-not-exist)\n');
    assert.notEqual(f.resolve().status, 0);
    assert.equal(f.exists('should-not-exist'), false);
});

test('installed projects reject renames and preserve state; matching explicit names override a conflicting shell', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    f.write('.runtime/installed', '6.7.16.1\n');
    f.write('.runtime/compose-project-name', 'client-shop\n');
    for (const [args, env] of [[['--project-name', 'other-shop'], {}], [[], {COMPOSE_PROJECT_NAME: 'other-shop'}]]) {
        const result = f.install(args, env);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /different database volumes/);
        assert.match(result.stderr, /separate directory/);
        assert.equal(f.read('.env'), 'COMPOSE_PROJECT_NAME=client-shop\n');
        assert.equal(f.read('.runtime/installed'), '6.7.16.1\n');
    }
    assert.equal(f.install(['--project-name', 'client-shop'], {COMPOSE_PROJECT_NAME: 'other-shop'}).status, 29);
    assert.equal(f.read('.runtime/compose-project-name'), 'client-shop\n');
    f.write('.env', 'COMPOSE_PROJECT_NAME=edited-shop\n');
    assert.equal(f.resolve().status, 1, 'A manual .env edit cannot silently change the recorded project');
});

test('service, runner and coverage entry points reuse the saved project and reject conflicting overrides', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    f.installed();
    for (const [script, args] of [['bin/application-compose', ['stop']], ['bin/start', []],
        ['bin/runner', ['node', '-p', '1 + 1']], ['bin/run-coverage', []]]) {
        f.write('calls.jsonl', '');
        const result = f.run(script, args, {TEST_DOCKER_EXIT: '23'});
        assert.notEqual(result.status, 0, 'Return the container failure');
        assert.ok(f.calls().length > 0, script);
        assert.ok(f.calls().every(call => call.project === 'client-shop'), script);
        f.write('calls.jsonl', '');
        const rejected = f.run(script, args, {COMPOSE_PROJECT_NAME: 'other-shop'});
        assert.notEqual(rejected.status, 0);
        assert.match(rejected.stderr, /different database volumes/, script);
        assert.deepEqual(f.calls(), [], 'No Compose command may target the other project');
        assert.equal(f.exists('.runtime/workflow.lock'), false);
    }
    for (const args of [['-p', 'other-shop', 'down'], ['--profile', '*', '--project-name=other-shop', 'down'], ['-pother-shop', 'stop']]) {
        assert.match(f.run('bin/application-compose', args).stderr, /different database volumes/);
    }
    assert.equal(f.run('bin/application-compose', ['--project-name', 'client-shop', 'ps'], {COMPOSE_PROJECT_NAME: 'other-shop'}).status, 0);
});

test('installer help documents project-name input without Docker', t => {
    const f = workspace(t);
    fs.writeFileSync(path.join(f.root, 'commands/docker'), '#!/bin/sh\nexit 98\n');
    const result = f.run('install.sh', ['--help']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--project-name NAME/);
    assert.equal(f.exists('.env'), false);
});

test('another checkout using the same project is rejected before coverage, service or installation changes', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    const other = workspace(t);
    f.installed();
    fs.mkdirSync(path.join(f.root, 'coverage'));
    f.write('coverage/project-fixtures.json', '{"preserve":true}');
    const profile = f.read('.runtime/coverage-profile');
    for (const [script, args] of [['bin/run-coverage', []], ['bin/application-compose', ['stop']],
        ['bin/application-compose', ['up', '-d']], ['bin/start', []], ['install.sh', ['--container-only']]]) {
        f.write('calls.jsonl', '');
        const result = f.run(script, args, {TEST_CHECKOUT: other.root});
        assert.notEqual(result.status, 0, result.stderr);
        assert.match(result.stderr, /another checkout/);
        assert.ok(result.stderr.includes(other.root));
        assert.deepEqual(f.calls(), [], 'No Compose action may reach the other application');
        assert.equal(f.read('coverage/project-fixtures.json'), '{"preserve":true}');
        assert.equal(f.read('.runtime/installed'), '6.7.16.1\n');
        assert.equal(f.read('.runtime/coverage-profile'), profile);
        assert.equal(f.read('.env'), 'COMPOSE_PROJECT_NAME=client-shop\n');
        assert.equal(f.exists('.runtime/workflow.lock'), false);
    }
});

test('matching checkout labels and filesystem aliases still allow Compose commands', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    const alias = path.join(f.root, 'checkout-alias');
    fs.symlinkSync(f.root, alias, 'dir');
    for (const directory of [f.root, alias]) {
        const result = f.run('bin/application-compose', ['ps'], {TEST_CHECKOUT: directory});
        assert.equal(result.status, 0, result.stderr);
    }
});

test('container lookup failure prevents Compose actions', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    const result = f.run('bin/application-compose', ['stop'], {TEST_INSPECT_EXIT: '23'});
    assert.notEqual(result.status, 0);
    assert.deepEqual(f.calls(), []);
});

test('configuration rendering does not require ownership of running containers', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    const result = f.run('bin/application-compose', ['config'], {TEST_CHECKOUT: '/another/checkout'});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(f.calls().length, 1);
    assert.equal(f.calls()[0].args.at(-1), 'config');
});

for (const runner of ['cypress', 'playwright']) {
    test(`${runner}: runner helper uses the saved runner, preserves arguments and returns command failures`, t => {
        const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
        f.write('.runtime/runner', `${runner}\n`);
        const invoke = (args, exit = 0) => f.run(path.join(f.root, 'bin/runner'), args, {TEST_DOCKER_EXIT: String(exit)}, os.tmpdir());
        for (const args of [['node', '-e', 'console.log("argument with spaces")'], ['npm', '--version'], ['bash']]) {
            f.write('calls.jsonl', '');
            const result = invoke(args);
            assert.equal(result.status, 0, result.stderr);
            const [call] = f.calls();
            assert.equal(call.runner, runner);
            assert.equal(call.project, 'client-shop');
            assert.deepEqual(call.args.slice(-args.length - 3), ['exec', '-T', 'runner', ...args]);
        }
        assert.equal(invoke(['node', '-e', 'process.exit(23)'], 23).status, 23);
        for (const args of [[], ['--help']]) {
            f.write('calls.jsonl', '');
            const result = invoke(args);
            assert.equal(result.status, 0);
            assert.match(result.stdout, /Usage: .\/bin\/runner/);
            assert.deepEqual(f.calls(), []);
        }
    });
}

test('a concurrent checkout winning volume creation blocks Compose before it can attach the database', t => {
    const f = workspace(t);
    const other = workspace(t);
    for (const command of ['up', 'create', 'run']) {
        const result = f.run('bin/application-compose', ['--profile', 'coverage', '-pclient', command, 'db'],
            {TEST_VOLUME_OWNER: other.root});
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /Database volume client_dbdata belongs to another checkout/);
        assert.deepEqual(f.calls(), []);
    }
});

test('Shopware help, dry runs and empty runner probes never claim a database volume', t => {
    const f = workspace(t, 'COMPOSE_PROJECT_NAME=client-shop\n');
    f.installed();
    for (const args of [['up', '--help'], ['--dry-run', 'run', '--rm', 'runner', 'true']]) {
        const result = f.run('bin/application-compose', args);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(f.exists('created-volume'), false, args.join(' '));
    }
    for (const runner of ['cypress', 'playwright']) {
        f.write('calls.jsonl', '');
        f.write('.runtime/runner', runner + '\n');
        f.write('.runtime/coverage-profile', `1 application ${runner} managed\n${f.root}\n`);
        f.write('.runtime/coverage-build', runner + ' ' + f.coverageFingerprint() + '\n');
        const args = ['--start', '--refresh-cache', '--refresh-assets', '--restart-php'];
        const result = f.run('bin/run-coverage', args, {TEST_DOCKER_EXIT: '3'});
        assert.equal(result.status, 3, result.stderr);
        assert.equal(f.calls().length, 1);
        assert.match(f.calls()[0].args.join(' '), /run --rm --no-deps -T runner node bin\/test-suites.cjs/);
        assert.equal(f.exists('created-volume'), false);
        const foreign = f.run('bin/run-coverage', args, {TEST_EXISTING_VOLUME: '1', TEST_VOLUME_OWNER: '/other'});
        assert.equal(foreign.status, 1);
        assert.match(foreign.stderr, /another checkout/);
        assert.equal(f.calls().length, 1);
    }
});
