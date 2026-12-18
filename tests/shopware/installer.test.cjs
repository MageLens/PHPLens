/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {test} = require('node:test');

function workspace(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-install-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const repo = path.resolve(__dirname, '../..');
    for (const file of ['bin', 'install.sh', 'dependencies.yaml']) {
        fs.cpSync(path.join(repo, file), path.join(root, file), {recursive: true});
    }
    fs.mkdirSync(path.join(root, 'commands'));
    fs.writeFileSync(path.join(root, 'commands/docker'), `#!/usr/bin/env bash
set -eu
case "$1" in
    info) exit 0 ;;
    ps) if [[ -n \${FOREIGN_CHECKOUT:-} ]]; then printf 'db\\t%s\\n' "$FOREIGN_CHECKOUT"; fi ;;
    volume)
        if [[ -n \${FOREIGN_VOLUME:-} ]]; then
            case "$2" in ls) echo shopware_dbdata ;; inspect) echo /other ;; esac
        elif [[ "$2" == inspect ]]; then pwd -P; fi ;;
    compose)
        if [[ -n \${REDIS_UNAVAILABLE:-} ]]; then
            printf '%s\\n' "$*" >> compose-calls
            case "$*" in
                *' up '*' redis') exit 1 ;;
                *' stop '*|*' up '*' db') exit 0 ;;
            esac
        fi
        if [[ "$2" == version ]]; then echo 2.24.4
        elif [[ -z \${DATABASE_STATE:-} ]]; then echo "Unexpected Compose call" >&2; exit 71
        elif [[ "\${*: -2}" == '/tools/database.php state' ]]; then echo "$DATABASE_STATE"; fi ;;
    run)
        if [[ "$*" == *redis-settings.php* ]]; then printf '%s' "\${REDIS_SETTINGS:-}"; exit 0; fi
        case "\${*: -1}" in
            --version) echo 'shopware-cli version 0.20.0' ;;
            /tools/latest-version.php)
                [[ -z \${LATEST_VERSION_UNAVAILABLE:-} ]] || exit 74
                echo 6.7.20.1 ;;
            /source) echo "\${SCAFFOLD_VERSION:-6.7.16.1}" ;;
            --git=false)
                printf '%s\\n' "$@" > scaffold-args
                [[ -z \${SCAFFOLD_VERSION:-} ]] || exit 0
                echo 'Interrupted scaffold' >&2
                exit 130 ;;
            *) exit 72 ;;
        esac ;;
    *) exit 73 ;;
esac
`, {mode: 0o755});
    const run = (args, env = {}) => spawnSync('bash', ['install.sh', ...args], {
        cwd: root, encoding: 'utf8', env: {
            ...process.env, COMPOSE_PROJECT_NAME: '', APPLICATION_DOMAIN: '', APPLICATION_PORT: '',
            APPLICATION_HTTPS_PORT: '', PATH: path.join(root, 'commands') + ':' + process.env.PATH, ...env,
        },
    });
    return {root, run, exists: file => fs.existsSync(path.join(root, file))};
}

function adoptProject(f) {
    for (const file of ['composer.json', 'composer.lock', 'bin/console', 'public/index.php']) {
        const target = path.join(f.root, 'src', file);
        fs.mkdirSync(path.dirname(target), {recursive: true});
        fs.writeFileSync(target, '');
    }
}

test('foreign source fails before project settings or volumes are created', t => {
    const f = workspace(t);
    fs.mkdirSync(path.join(f.root, 'src'));
    fs.writeFileSync(path.join(f.root, 'src/composer.json'), '{}');
    assert.match(f.run([]).stderr, /complete Shopware project/);
    assert.ok(!f.exists('.runtime') && !f.exists('.env'));
});

test('foreign containers and orphaned volumes are rejected before installation', t => {
    const f = workspace(t);
    for (const env of [{FOREIGN_CHECKOUT: '/other'}, {FOREIGN_VOLUME: 'yes'}]) {
        assert.match(f.run([], env).stderr, /another checkout/);
        assert.ok(!f.exists('.runtime') && !f.exists('.env'));
    }
});

test('failed scaffolding leaves src available for a retry under the saved project', t => {
    const f = workspace(t);
    for (const args of [['--project-name', 'client', 'client.test'], []]) {
        const result = f.run(['--container-only', ...args], {APPLICATION_HTTPS_PORT: '18443', RUNNER_VIEW_PORT: '16080'});
        assert.equal(result.status, 130, result.stderr);
        assert.ok(!f.exists('src') && !f.exists('.runtime/installed') && !f.exists('.runtime/workflow.lock'));
        assert.ok(!fs.readdirSync(path.join(f.root, '.runtime')).some(name => name.startsWith('create.')));
    }
    const settings = fs.readFileSync(path.join(f.root, '.env'), 'utf8');
    assert.match(settings, /^APPLICATION_DOMAIN=client.test$/m);
    assert.match(settings, /^APPLICATION_HTTPS_PORT=18443$/m);
    assert.match(settings, /^RUNNER_VIEW_PORT=16080$/m);
    assert.match(settings, /^COMPOSE_PROJECT_NAME=client$/m);
    assert.match(f.run(['--project-name', 'other']).stderr, /refusing to switch/);
});

test('runner selection is validated, saved and reused without replacing it with the default', t => {
    const f = workspace(t);
    assert.equal(f.run(['--runner=playwright', 'shopware.test']).status, 130);
    const selection = () => fs.readFileSync(path.join(f.root, '.runtime/runner'), 'utf8').trim();
    assert.equal(selection(), 'playwright');
    assert.equal(f.run([], {MAGELENS_RUNNER: ''}).status, 130);
    assert.equal(selection(), 'playwright');
    assert.equal(f.run(['--runner=cypress'], {MAGELENS_RUNNER: ''}).status, 130);
    assert.equal(selection(), 'cypress');
    assert.equal(f.run(['--runner=selenium'], {MAGELENS_RUNNER: ''}).status, 1);
    assert.equal(selection(), 'cypress');
});

test('a fresh install scaffolds the latest resolved stable version by default', t => {
    const f = workspace(t);
    const result = f.run(['shopware.test']);
    assert.equal(result.status, 130, result.stderr);
    assert.match(fs.readFileSync(path.join(f.root, 'scaffold-args'), 'utf8'),
        /project\ncreate\nshopware\n6\.7\.20\.1\n/);
});

test('an explicit version bypasses the latest lookup and reaches the scaffold exactly', t => {
    const f = workspace(t);
    for (const args of [['shopware.test', '--version', '6.7.15.1'], ['--version=v6.7.15.1', 'shopware.test']]) {
        const result = f.run(args, {LATEST_VERSION_UNAVAILABLE: 'yes'});
        assert.equal(result.status, 130, result.stderr);
        assert.match(fs.readFileSync(path.join(f.root, 'scaffold-args'), 'utf8'),
            /project\ncreate\nshopware\n6\.7\.15\.1\n/);
    }
});

test('invalid version arguments and unavailable metadata fail before saving settings', t => {
    const f = workspace(t);
    for (const args of [['--version'], ['--version='], ['--version', '6.6.10.32'],
        ['--version', '6.7.16.1-rc1']]) {
        const result = f.run(args);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /--version/);
        assert.ok(!f.exists('.runtime') && !f.exists('.env'));
    }
    const result = f.run(['shopware.test'], {LATEST_VERSION_UNAVAILABLE: 'yes'});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Could not resolve the latest stable Shopware 6.7 release/);
    assert.ok(!f.exists('scaffold-args') && !f.exists('src') && !f.exists('.env'));
});

test('a scaffold that locks a different version is discarded', t => {
    const f = workspace(t);
    const result = f.run(['--version', '6.7.15.1'], {SCAFFOLD_VERSION: '6.7.16.1'});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Requested Shopware 6.7.15.1, but the scaffold locked 6.7.16.1/);
    assert.ok(!f.exists('src') && !f.exists('.runtime/workflow.lock'));
});

test('an existing project uses its locked version and rejects a conflicting selection', t => {
    const f = workspace(t);
    adoptProject(f);
    const conflict = f.run(['--version', '6.7.15.1', 'shopware.test']);
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /src\/composer.lock uses Shopware 6.7.16.1/);
    assert.ok(!f.exists('.env') && !f.exists('scaffold-args'));

    for (const args of [['shopware.test'], ['--version', '6.7.16.1', 'shopware.test']]) {
        const result = f.run(args, {LATEST_VERSION_UNAVAILABLE: 'yes'});
        assert.equal(result.status, 71, result.stderr);
        assert.match(result.stdout, /Preparing local Shopware 6.7.16.1/);
        assert.ok(f.exists('coverage'), 'The installer must create the host report directory before Compose starts');
        assert.ok(!f.exists('scaffold-args'));
    }
});

test('an unavailable Redis stops setup before Shopware commands run', t => {
    const f = workspace(t);
    adoptProject(f);
    for (const cache of ['dev_h0123', 'prod_h0123']) fs.mkdirSync(path.join(f.root, 'src/var/cache', cache), {recursive: true});
    const result = f.run(['--container-only', 'shopware.test'], {REDIS_UNAVAILABLE: 'yes'});
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Redis did not become ready/);
    const calls = fs.readFileSync(path.join(f.root, 'compose-calls'), 'utf8');
    assert.match(calls, / stop app redis\n/);
    assert.doesNotMatch(calls, / (?:run|exec) /);
    assert.ok(f.exists('src/config/packages/dev/zz-phplens'));
    // A container compiled elsewhere would keep using the cache server it was built with.
    assert.ok(!f.exists('src/var/cache/dev_h0123') && f.exists('src/var/cache/prod_h0123'));
    assert.ok(!f.exists('.runtime/installed') && !f.exists('.runtime/workflow.lock'));
});

test('an adopted project with its own Redis servers gets a warning', t => {
    const f = workspace(t);
    adoptProject(f);
    assert.match(f.run(['shopware.test'], {REDIS_SETTINGS: '.env.local:2'}).stderr, /Warning: .*name a Redis server.*\n\.env\.local:2\n/);
    assert.doesNotMatch(f.run(['shopware.test']).stderr, /Warning/);
});

test('an active workflow lock protects source and readiness state', t => {
    const f = workspace(t);
    fs.mkdirSync(path.join(f.root, '.runtime/workflow.lock'), {recursive: true});
    fs.writeFileSync(path.join(f.root, '.runtime/installed'), 'previous');
    assert.match(f.run([]).stderr, /installation is active/);
    assert.ok(f.exists('.runtime/installed') && f.exists('.runtime/workflow.lock') && !f.exists('.env'));
});

for (const version of ['main (eeeb94118572b0675cbcf4a425c5513d8860125a)', undefined]) {
    test(`a completed installation ${version ? 'shows the PHPLens version' : 'from a checkout shows no version'} next to the shop URLs`, t => {
        const f = workspace(t);
        for (const file of ['composer.json', 'composer.lock', 'bin/console', 'public/index.php']) {
            fs.mkdirSync(path.dirname(path.join(f.root, 'src', file)), {recursive: true});
            fs.writeFileSync(path.join(f.root, 'src', file), '');
        }
        if (version) {
            fs.mkdirSync(path.join(f.root, '.runtime'));
            fs.writeFileSync(path.join(f.root, '.runtime/phplens-version'), version + '\n');
        }
        fs.writeFileSync(path.join(f.root, 'bin/install-coverage'), '#!/usr/bin/env bash\n', {mode: 0o755});
        const result = f.run(['--container-only', 'shop.test'], {DATABASE_STATE: 'installed'});
        assert.equal(result.status, 0, result.stderr);
        const summary = 'Storefront  https://shop.test/\nAdministration  https://shop.test/admin\n';
        assert.ok(result.stdout.endsWith((version ? `PHPLens  ${version}\n` : '') + summary), result.stdout);
        assert.equal(/PHPLens  /.test(result.stdout), Boolean(version));
    });
}
