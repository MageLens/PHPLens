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
    for (const file of ['bin', 'install.sh', 'dependencies.yaml', 'examples']) {
        fs.cpSync(path.join(repo, file), path.join(root, file), {recursive: true});
    }
    fs.mkdirSync(path.join(root, 'commands'));
    fs.writeFileSync(path.join(root, 'commands/docker'), `#!/usr/bin/env bash
set -eu
printf '%s\\n' "$*" >> docker-calls
case "$1" in
    info) exit 0 ;;
    ps) if [[ -n \${FOREIGN_CHECKOUT:-} ]]; then printf 'db\\t%s\\n' "$FOREIGN_CHECKOUT"; fi ;;
    volume)
        if [[ -n \${FOREIGN_VOLUME:-} ]]; then
            case "$2" in ls) echo shopware_dbdata ;; inspect) echo /other ;; esac
        elif [[ "$2" == inspect ]]; then pwd -P
        elif [[ "$2" == ls && \${DATABASE_STATE:-} == installed ]]; then echo "$COMPOSE_PROJECT_NAME"_dbdata; fi ;;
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
        elif [[ "\${*: -5}" == 'ps --status running -q db' ]]; then echo "\${RUNNING_DB:-}"
        elif [[ "\${*: -2}" == '/tools/database.php state' ]]; then echo "$DATABASE_STATE"
        elif [[ "$*" == *'shopware-cli project admin-build'* && -n \${DEMO_ADMIN_BUILD:-} ]]; then
            node -e "$DEMO_ADMIN_BUILD"
            exit "\${DEMO_ADMIN_BUILD_EXIT:-0}"
        fi ;;
    run)
        if [[ "$*" == *redis-settings.php* ]]; then printf '%s' "\${REDIS_SETTINGS:-}"; exit 0; fi
        if [[ "$*" == *" node bin/install-demo.cjs "* ]]; then
            [[ -d .runtime/workflow.lock ]] || exit 81
            while [[ "$1" != node ]]; do shift; done
            exec "$@"
        fi
        case "\${*: -1}" in
            demo)
                [[ "\${*: -2}" == '/tools/database.php demo' && -d .runtime/workflow.lock ]] || exit 81
                exit "\${DEMO_LOGIN_STATUS:-0}" ;;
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
            ...process.env, PHPLENS_RUNNER: '', MAGELENS_RUNNER: '', COMPOSE_PROJECT_NAME: '', APPLICATION_DOMAIN: '', APPLICATION_PORT: '',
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

function acceptanceWorkspace(t) {
    const {root} = workspace(t);
    const options = {cwd: root, encoding: 'utf8'};
    for (const file of ['assets', 'docker', 'cypress', 'playwright', 'cypress.config.cjs', 'playwright.config.cjs',
        'compose.yaml', 'compose.coverage.yaml', 'coverage.config.json', 'package.json', 'package-lock.json', '.dockerignore']) {
        fs.cpSync(path.resolve(__dirname, '../..', file), path.join(root, file), {recursive: true});
    }
    fs.mkdirSync(path.join(root, 'tests/shopware'), {recursive: true});
    fs.copyFileSync(path.join(__dirname, 'e2e.sh'), path.join(root, 'tests/shopware/e2e.sh'));
    fs.mkdirSync(path.join(root, 'src/custom/plugins/Local'), {recursive: true});
    fs.writeFileSync(path.join(root, 'src/custom/plugins/Local/plugin.php'), '<?php');
    for (const runner of ['cypress', 'playwright']) {
        const directory = path.join(root, 'qa/e2e', runner);
        fs.mkdirSync(directory, {recursive: true});
        fs.writeFileSync(path.join(directory, 'local.js'), 'throw new Error("external scenario")');
    }
    // Inspect both exports at the first installer call, before starting any services.
    fs.writeFileSync(path.join(root, 'bin/application-compose'), '#!/bin/sh\nexit 0\n');
    fs.writeFileSync(path.join(root, 'install.sh'), `#!/usr/bin/env bash
[[ -z \${PHPLENS_RUNNER+x} && -z \${MAGELENS_RUNNER+x} ]] || exit 41
for shop in ../fresh ../restored; do
    [[ ! -e "$shop/src" && -f "$shop/examples/shopware/CoverageProbe/src/CoverageProbe.php" ]] || exit 1
    for runner in cypress playwright; do
        [[ ! -e "$shop/qa/e2e/$runner/local.js" && -f "$shop/examples/shopware/e2e/$runner/shopware.js" ]] || exit 1
    done
done
echo 'Both exports isolated'
echo "Installer flags: $*"
exit 42
`);
    for (const args of [['init', '-q'], ['add', '-f', '.'],
        ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'Fixture']]) {
        const git = spawnSync('git', args, options);
        assert.equal(git.status, 0, git.stderr);
    }
    return env => spawnSync('bash', ['tests/shopware/e2e.sh'], {...options, env: {
        ...process.env, PHPLENS_RUNNER: undefined, MAGELENS_RUNNER: undefined, ...env,
    }});
}

test('acceptance exports omit tracked application source and external suites but keep the demo', t => {
    const result = acceptanceWorkspace(t)({SHOPWARE_COVERAGE_ACCEPTANCE: '0'});
    assert.equal(result.status, 42, result.stderr);
    assert.match(result.stdout, /Both exports isolated/);
});

test('coverage acceptance translates runner overrides into demo flags without passing them to installation', t => {
    const run = acceptanceWorkspace(t);
    const legacy = {SHOPWARE_COVERAGE_ACCEPTANCE: '1', MAGELENS_RUNNER: 'playwright'};
    const result = run(legacy);
    assert.equal(result.status, 42, result.stderr);
    assert.match(result.stdout, /Installer flags: --playwright --demo /);
    assert.match(result.stderr, /MAGELENS_RUNNER is deprecated/);
    const preferred = run({...legacy, PHPLENS_RUNNER: 'cypress'});
    assert.equal(preferred.status, 42, preferred.stderr);
    assert.match(preferred.stdout, /Installer flags: --demo /);
    assert.doesNotMatch(preferred.stderr, /MAGELENS_RUNNER/);
});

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
        assert.ok(!fs.readdirSync(path.join(f.root, '.runtime')).some(name => name.startsWith('create.') || name.startsWith('demo.')));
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
    assert.equal(f.run([], {PHPLENS_RUNNER: ''}).status, 130);
    assert.equal(selection(), 'playwright');
    assert.equal(f.run(['--runner=cypress'], {PHPLENS_RUNNER: ''}).status, 130);
    assert.equal(selection(), 'cypress');
    assert.equal(f.run(['--runner=selenium'], {PHPLENS_RUNNER: ''}).status, 1);
    assert.equal(selection(), 'cypress');
});

test('PHPLENS_RUNNER selects the runner and the former MAGELENS_RUNNER still works with a notice', t => {
    const f = workspace(t);
    const selection = () => fs.readFileSync(path.join(f.root, '.runtime/runner'), 'utf8').trim();
    let result = f.run(['shopware.test'], {PHPLENS_RUNNER: 'playwright'});
    assert.equal(result.status, 130);
    assert.equal(selection(), 'playwright');
    assert.doesNotMatch(result.stderr, /MAGELENS_RUNNER/);
    result = f.run([], {PHPLENS_RUNNER: '', MAGELENS_RUNNER: 'cypress'});
    assert.equal(result.status, 130);
    assert.equal(selection(), 'cypress');
    assert.match(result.stderr, /MAGELENS_RUNNER is deprecated; use PHPLENS_RUNNER\./);
    result = f.run([], {PHPLENS_RUNNER: 'playwright', MAGELENS_RUNNER: 'cypress'});
    assert.equal(result.status, 130);
    assert.equal(selection(), 'playwright');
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

test('adoption rejects linked cache paths before deleting or creating anything outside src', t => {
    for (const relative of ['var', 'var/cache', 'config', 'config/packages/dev']) {
        const f = workspace(t);
        adoptProject(f);
        const outside = path.join(f.root, 'outside');
        const link = path.join(f.root, 'src', relative);
        fs.mkdirSync(path.dirname(link), {recursive: true});
        fs.mkdirSync(outside);
        fs.symlinkSync(outside, link, 'dir');
        const data = path.join(f.root, 'src/var/cache/dev_h0123');
        fs.mkdirSync(data, {recursive: true});
        fs.writeFileSync(path.join(data, 'keep'), 'saved');
        const result = f.run(['--container-only'], {REDIS_UNAVAILABLE: 'yes'});
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /Expected a directory inside src/);
        assert.ok(f.exists('src/var/cache/dev_h0123/keep'));
        assert.ok(!f.exists('src/config/packages/dev/zz-phplens'));
        assert.ok(!f.exists('.env') && !f.exists('.runtime/workflow.lock'));
    }
});

test('adoption refuses to hide existing project configuration behind the Redis mount', t => {
    const f = workspace(t);
    adoptProject(f);
    const mount = 'src/config/packages/dev/zz-phplens';
    fs.mkdirSync(path.join(f.root, mount), {recursive: true});
    fs.writeFileSync(path.join(f.root, mount, 'project.yaml'), 'framework: {}');
    const result = f.run(['shopware.test']);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /zz-phplens must be empty/);
    assert.ok(f.exists(mount + '/project.yaml') && !f.exists('.env'));
});

test('an unavailable Redis stops setup before Shopware commands run', t => {
    const f = workspace(t);
    adoptProject(f);
    for (const cache of ['dev_h0123', 'prod_h0123', 'dev_other']) fs.mkdirSync(path.join(f.root, 'src/var/cache', cache), {recursive: true});
    const result = f.run(['--container-only', 'shopware.test'], {REDIS_UNAVAILABLE: 'yes'});
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Redis did not become ready/);
    const calls = fs.readFileSync(path.join(f.root, 'compose-calls'), 'utf8');
    assert.match(calls, / stop app redis\n/);
    assert.doesNotMatch(calls, / (?:run|exec) /);
    assert.ok(f.exists('src/config/packages/dev/zz-phplens'));
    // A container compiled elsewhere would keep using the cache server it was built with.
    assert.ok(!f.exists('src/var/cache/dev_h0123') && f.exists('src/var/cache/prod_h0123') && f.exists('src/var/cache/dev_other'));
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

function demoWorkspace(t, adopted = true) {
    const f = workspace(t);
    const file = name => path.join(f.root, name);
    const write = (name, value) => {
        fs.mkdirSync(path.dirname(file(name)), {recursive: true});
        fs.writeFileSync(file(name), value);
    };
    write('commands/curl', `#!/usr/bin/env bash
set -eu
while [[ "$1" != -o ]]; do previous=$1; shift; done
case "$2" in
    .runtime/*|*/.runtime/*) ;;
    *) exit 83 ;;
esac
case "$previous" in
    *Werkstattl/OpenBlogware/tar.gz/*) source=demo-fixtures/plugin ;;
    *MageLens/ShopwareSampleTests/tar.gz/*) source=demo-fixtures/samples ;;
    *) exit 84 ;;
esac
tar -czf "$2" -C "$(dirname "$source")" "$(basename "$source")"
`);
    fs.chmodSync(file('commands/curl'), 0o755);
    write('demo-fixtures/plugin/composer.json', '{"name":"werkstattl/openblogware"}');
    write('demo-fixtures/plugin/src/WerklOpenBlogware.php', '<?php');
    write('demo-fixtures/samples/seed.php', '<?php');
    for (const runner of ['cypress', 'playwright']) {
        for (const scenario of ['baseline', 'pagination']) {
            const suffix = runner === 'cypress' ? 'cy.js' : 'spec.js';
            write('demo-fixtures/samples/' + runner + '/blog-' + scenario + '.' + suffix, scenario);
        }
    }
    if (adopted) adoptProject(f);
    write('bin/install-coverage', '#!/usr/bin/env bash\n');
    write('bin/run-coverage', `#!/usr/bin/env bash
set -eu
[[ -f .runtime/installed && ! -d .runtime/workflow.lock ]] || exit 82
echo "$PHPLENS_RUNNER" >> coverage-calls
exit "\${COVERAGE_STATUS:-0}"
`);
    return {...f, file, write, read: name => fs.readFileSync(file(name), 'utf8'),
        install: (args, env = {}) => f.run(['--container-only', ...args], {DATABASE_STATE: 'installed', ...env})};
}

for (const runner of ['cypress', 'playwright']) {
    test(runner + ': demo installs only its suite, hands off to coverage and safely repairs missing files', t => {
        const f = demoWorkspace(t);
        const args = runner === 'playwright' ? ['--playwright', '--demo'] : ['--demo'];
        const spec = 'src/tests/e2e/' + runner + '/blog-baseline.' + (runner === 'playwright' ? 'spec' : 'cy') + '.js';
        const plugin = 'src/custom/plugins/WerklOpenBlogware';
        f.write('src/tests/coverage/hooks.php', 'custom hook');
        f.write('src/tests/e2e/' + runner + '/local.js', 'custom file');
        const result = f.install(args);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(f.read(spec), 'baseline');
        assert.ok(f.exists(plugin + '/src/WerklOpenBlogware.php'));
        assert.ok(f.exists('.runtime/openblogware-demo'));
        assert.ok(!f.exists('src/tests/e2e/' + (runner === 'playwright' ? 'cypress' : 'playwright')));
        assert.match(f.read('docker-calls'), /plugin:refresh.*plugin:install --activate WerklOpenBlogware.*project storefront-build.*project admin-build/s);
        assert.doesNotMatch(f.read('docker-calls'), /stop db/);
        fs.unlinkSync(f.file(spec));
        const repeat = f.install(['--demo'], {COVERAGE_STATUS: '23'});
        assert.equal(repeat.status, 23, repeat.stderr);
        assert.ok(f.exists(spec));
        assert.equal(f.read('coverage-calls'), runner + '\n' + runner + '\n');
        assert.equal(f.read('src/tests/coverage/hooks.php'), 'custom hook');
        assert.equal(f.read('src/tests/e2e/' + runner + '/local.js'), 'custom file');
        f.write(spec, 'local customization');
        const conflict = f.install(['--demo']);
        assert.equal(conflict.status, 1);
        assert.match(conflict.stderr, /differs from the demo/);
        assert.equal(f.read(spec), 'local customization');
        assert.ok(f.exists('.runtime/installed') && !f.exists('.runtime/workflow.lock'));
        f.write('docker-calls', '');
        const plain = f.install([]);
        assert.equal(plain.status, 0, plain.stderr);
        assert.doesNotMatch(f.read('docker-calls'), /install-demo|database.php demo|plugin:install|project (admin|storefront)-build/);
        assert.equal(f.read('.runtime/runner').trim(), runner);
        assert.equal(f.read('coverage-calls'), runner + '\n' + runner + '\n');
    });
}

test('demo installation ignores .DS_Store when copying files and checking the plugin revision', t => {
    const f = demoWorkspace(t);
    const source = 'demo-fixtures/plugin';
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    f.write(source + '/.DS_Store', 'Finder metadata');
    const initial = f.install(['--demo']);
    assert.equal(initial.status, 0, initial.stderr);
    assert.ok(!f.exists(plugin + '/.DS_Store'));
    const revision = f.read(plugin + '/.magelens-demo');

    fs.unlinkSync(f.file(source + '/.DS_Store'));
    f.write(source + '/src/.DS_Store', 'new Finder metadata');
    f.write(plugin + '/.DS_Store', 'local Finder metadata');
    const repeat = f.install(['--playwright', '--demo']);
    assert.equal(repeat.status, 0, repeat.stderr);
    assert.equal(f.read(plugin + '/.magelens-demo'), revision);
    assert.equal(f.read(plugin + '/.DS_Store'), 'local Finder metadata');
    assert.ok(!f.exists(plugin + '/src/.DS_Store'));
});

test('demo ownership survives restoring src alone and switching runners, while protecting local edits', t => {
    const original = demoWorkspace(t);
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    const marker = plugin + '/.magelens-demo';
    assert.equal(original.install(['--demo']).status, 0);
    const revision = original.read(marker);
    assert.match(revision, /^[a-f0-9]{64}\n$/);
    assert.match(original.read(marker + '.license'), /^Copyright \(c\)  PHPLens\n/);
    const restored = demoWorkspace(t);
    fs.cpSync(original.file('src'), restored.file('src'), {recursive: true});
    fs.unlinkSync(restored.file(plugin + '/src/WerklOpenBlogware.php'));
    const result = restored.install(['--playwright', '--demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(restored.read(marker), revision);
    assert.equal(restored.read(plugin + '/src/WerklOpenBlogware.php'), original.read(plugin + '/src/WerklOpenBlogware.php'));
    restored.write('demo-fixtures/plugin/new.php', 'new revision');
    assert.match(restored.install(['--demo']).stderr, /different demo revision/);
    assert.ok(!restored.exists(plugin + '/new.php'));
    fs.unlinkSync(restored.file('demo-fixtures/plugin/new.php'));
    restored.write(plugin + '/src/WerklOpenBlogware.php', 'customized');
    assert.match(restored.install(['--demo']).stderr, /differs from the demo/);
    assert.equal(restored.read(plugin + '/src/WerklOpenBlogware.php'), 'customized');
});

test('a stale runtime marker cannot authorize a replacement plugin or an incomplete unmarked copy', t => {
    const f = demoWorkspace(t);
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    f.write('.runtime/openblogware-demo', '');
    f.write(plugin + '/README.md', 'unrelated');
    assert.match(f.install(['--demo']).stderr, /OpenBlogware already exists/);
    assert.deepEqual(fs.readdirSync(f.file(plugin)), ['README.md']);
    f.write(plugin + '/composer.json', f.read('demo-fixtures/plugin/composer.json'));
    assert.equal(f.install(['--demo']).status, 1);
    assert.ok(!f.exists(plugin + '/src') && !f.exists('.env'));
    assert.doesNotMatch(f.read('docker-calls'), /compose --project-directory/);
});

test('only an intact legacy demo is adopted and invalid or symlinked revisions are refused', t => {
    const f = demoWorkspace(t);
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    const marker = plugin + '/.magelens-demo';
    fs.cpSync(f.file('demo-fixtures/plugin'), f.file(plugin), {recursive: true});
    assert.equal(f.install(['--demo'], {DEMO_LOGIN_STATUS: '1'}).status, 1);
    assert.ok(!f.exists(marker), 'preflight must not write the marker');
    const result = f.install(['--demo']);
    assert.equal(result.status, 0, result.stderr);
    const revision = f.read(marker);
    f.write('docker-calls', '');
    f.write(marker, '0'.repeat(64) + '\n');
    assert.match(f.install(['--demo']).stderr, /revision/);
    fs.unlinkSync(f.file(marker));
    f.write('other', revision);
    fs.symlinkSync(f.file('other'), f.file(marker));
    assert.equal(f.install(['--demo']).status, 1);
    assert.equal(f.read('other'), revision);
    assert.doesNotMatch(f.read('docker-calls'), /compose --project-directory/);
});

test('invalid demo domain restores the database state after a successful login check', t => {
    for (const running of [false, true]) {
        const f = demoWorkspace(t);
        const result = f.install(['--demo', 'invalid'], {RUNNING_DB: running ? 'db-id' : ''});
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /Enter a domain name/);
        const calls = f.read('docker-calls');
        assert.match(calls, /database.php demo/);
        if (running) assert.doesNotMatch(calls, /up .* db|stop db/);
        else assert.match(calls, /up .* db.*database.php demo.*stop db/s);
        assert.ok(!f.exists('.runtime/workflow.lock') && !f.exists('.runtime/openblogware-demo'));
    }
});

test('interrupted demo scaffolding cleans up both the staging directory and temporary database startup', t => {
    const f = demoWorkspace(t, false);
    const result = f.run(['--demo', 'shop.test'], {DATABASE_STATE: 'installed'});
    assert.equal(result.status, 130, result.stderr);
    assert.match(fs.readFileSync(path.join(f.root, 'docker-calls'), 'utf8'), /database.php demo.*project create.*stop db/s);
    assert.ok(!f.exists('.runtime/workflow.lock') && !f.exists('src'));
    assert.ok(!fs.readdirSync(path.join(f.root, '.runtime')).some(name => name.startsWith('create.') || name.startsWith('demo.')));
});

test('incompatible demo login preserves the installed shop, saved selection and stopped database', t => {
    const f = demoWorkspace(t);
    const files = {
        '.env': 'COMPOSE_PROJECT_NAME=existing-shop\n',
        '.runtime/installed': '6.7.16.1\n',
        '.runtime/runner': 'cypress\n',
        'src/tests/e2e/cypress/app.cy.js': 'local test',
        'src/composer.lock': 'original lock'
    };
    for (const [file, value] of Object.entries(files)) f.write(file, value);
    const result = f.install(['--playwright', '--demo'], {DEMO_LOGIN_STATUS: '1'});
    assert.equal(result.status, 1, result.stderr);
    const calls = f.read('docker-calls');
    assert.match(calls, /--network existing-shop_default .*\/tools\/database.php demo.*stop db/s);
    assert.doesNotMatch(calls, /stop app|composer install|database.php domains|plugin:|system:install/);
    for (const [file, value] of Object.entries(files)) assert.equal(f.read(file), value);
    for (const file of ['.runtime/workflow.lock', '.runtime/openblogware-demo', 'src/custom', 'src/tests/e2e/playwright', 'coverage-calls']) {
        assert.ok(!f.exists(file), file);
    }
});

test('demo rejects foreign plugins, symlinks and incompatible suites before changing an existing shop', t => {
    const f = demoWorkspace(t);
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    f.write(plugin + '/composer.json', 'existing');
    assert.match(f.install(['--demo']).stderr, /OpenBlogware already exists/);
    assert.equal(f.read(plugin + '/composer.json'), 'existing');
    fs.renameSync(f.file(plugin), f.file('other'));
    fs.symlinkSync(f.file('other'), f.file('src/tests'), 'dir');
    assert.match(f.install(['--demo']).stderr, /Expected a directory/);
    fs.unlinkSync(f.file('src/tests'));
    f.write('coverage.config.json', JSON.stringify({tests: {cypress: ['custom/*.cy.js']}}));
    assert.match(f.install(['--demo']).stderr, /excludes/);
    assert.ok(!f.exists(plugin) && !f.exists('.env') && !f.exists('other/e2e'));
    assert.doesNotMatch(f.read('docker-calls'), /compose --project-directory/);
});

function addAdminFixtureFiles(f) {
    const base = 'demo-fixtures/plugin/src/Resources';
    f.write(base + '/app/administration/package-lock.json', '{"lockfileVersion":3,"origin":"upstream"}\n');
    f.write(base + '/public/administration/.vite/entrypoints.json', '{"entry":"upstream"}\n');
    f.write(base + '/public/administration/.vite/manifest.json', '{"manifest":"upstream"}\n');
    f.write(base + '/public/administration/assets/index-old.js', 'console.log("upstream");\n');
    f.write(base + '/public/administration/assets/index-old.js.map', '{"version":3}\n');
}

const simulateAdminBuild = `
const fs = require('node:fs');
const plugin = 'src/custom/plugins/WerklOpenBlogware/src/Resources';
fs.writeFileSync(plugin + '/app/administration/package-lock.json', '{"lockfileVersion":3,"origin":"built"}\\n');
fs.writeFileSync(plugin + '/public/administration/.vite/entrypoints.json', '{"entry":"built"}\\n');
fs.writeFileSync(plugin + '/public/administration/.vite/manifest.json', '{"manifest":"built"}\\n');
fs.rmSync(plugin + '/public/administration/assets/index-old.js', {force: true});
fs.rmSync(plugin + '/public/administration/assets/index-old.js.map', {force: true});
fs.writeFileSync(plugin + '/public/administration/assets/index-new.js', 'console.log("built");\\n');
`;

test('demo reinstall accepts installer-written admin build outputs while detecting local edits to lockfile and generated assets', t => {
    const f = demoWorkspace(t);
    addAdminFixtureFiles(f);
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    const lockfile = plugin + '/src/Resources/app/administration/package-lock.json';
    const manifest = plugin + '/src/Resources/public/administration/.vite/manifest.json';
    const addedAsset = plugin + '/src/Resources/public/administration/assets/index-new.js';
    const deletedMap = plugin + '/src/Resources/public/administration/assets/index-old.js.map';
    const buildFile = plugin + '/.magelens-demo-build.json';

    const first = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(first.status, 0, first.stderr);
    assert.ok(!f.exists(deletedMap), 'admin-build deleted upstream source map');
    assert.ok(f.exists(addedAsset), 'admin-build created hashed asset');
    const recorded = JSON.parse(f.read(buildFile));
    assert.equal(recorded.version, 1);
    assert.equal(recorded.revision, f.read(plugin + '/.magelens-demo').trim());
    assert.ok(recorded.files['src/Resources/app/administration/package-lock.json']);
    assert.ok(recorded.files['src/Resources/public/administration/assets/index-new.js']);
    assert.equal(recorded.files['src/Resources/public/administration/assets/index-old.js.map'], undefined);

    // Repeat install succeeds and does not re-create build-deleted files.
    const repeat = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(repeat.status, 0, repeat.stderr);
    assert.ok(!f.exists(deletedMap));
    assert.ok(f.exists(addedAsset));

    // Restoring src alone and switching runners also succeeds.
    const restored = demoWorkspace(t);
    addAdminFixtureFiles(restored);
    fs.cpSync(f.file('src'), restored.file('src'), {recursive: true});
    const switched = restored.install(['--playwright', '--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(switched.status, 0, switched.stderr);

    // Genuine local edit to the tracked lockfile is detected and preserved.
    const builtLock = f.read(lockfile);
    f.write(lockfile, '{"lockfileVersion":3,"origin":"local-edit"}\n');
    let conflict = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /package-lock\.json differs from the demo/);
    assert.equal(f.read(lockfile), '{"lockfileVersion":3,"origin":"local-edit"}\n');
    f.write(lockfile, builtLock);

    // Genuine local edit to a build-modified Vite manifest is detected and preserved.
    const builtManifest = f.read(manifest);
    f.write(manifest, '{"manifest":"local-edit"}\n');
    conflict = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /manifest\.json differs from the demo/);
    assert.equal(f.read(manifest), '{"manifest":"local-edit"}\n');
    f.write(manifest, builtManifest);

    // Genuine local edit to a build-added asset is detected and preserved.
    const builtAsset = f.read(addedAsset);
    f.write(addedAsset, 'console.log("local-edit");\n');
    conflict = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /index-new\.js differs from the demo/);
    assert.equal(f.read(addedAsset), 'console.log("local-edit");\n');
    f.write(addedAsset, builtAsset);

    // Genuine local file added inside the generated directory is detected and preserved.
    const customAsset = plugin + '/src/Resources/public/administration/assets/custom.js';
    f.write(customAsset, 'console.log("custom");\n');
    conflict = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /custom\.js differs from the demo/);
    assert.equal(f.read(customAsset), 'console.log("custom");\n');
    fs.unlinkSync(f.file(customAsset));

    // Genuine local edit to plugin PHP source remains protected.
    f.write(plugin + '/src/WerklOpenBlogware.php', '<?php // custom');
    conflict = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /WerklOpenBlogware\.php differs from the demo/);
    assert.equal(f.read(plugin + '/src/WerklOpenBlogware.php'), '<?php // custom');
});

test('interrupted demo build records catchable failure outputs and fails closed on unrecorded differences', t => {
    const f = demoWorkspace(t);
    addAdminFixtureFiles(f);
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    const lockfile = plugin + '/src/Resources/app/administration/package-lock.json';
    const unrecordedAsset = plugin + '/src/Resources/public/administration/assets/unrecorded.js';
    const buildFile = plugin + '/.magelens-demo-build.json';

    // Catchable build failure: admin-build mutates files then exits non-zero; cleanup records exact partial bytes.
    const failed = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild, DEMO_ADMIN_BUILD_EXIT: '1'});
    assert.equal(failed.status, 1, failed.stderr);
    assert.ok(!f.exists('.runtime/workflow.lock'));
    assert.ok(JSON.parse(f.read(buildFile)).files['src/Resources/app/administration/package-lock.json']);

    // A local edit to the lockfile after the failed build is still detected.
    const partialLock = f.read(lockfile);
    f.write(lockfile, '{"lockfileVersion":3,"origin":"after-failure-edit"}\n');
    const edited = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(edited.status, 1);
    assert.match(edited.stderr, /package-lock\.json differs from the demo/);
    f.write(lockfile, partialLock);

    // Retrying without local edits recovers and completes.
    const recovered = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(recovered.status, 0, recovered.stderr);

    // Unrecorded mid-build mutation (for example after SIGKILL before cleanup could snapshot) fails closed.
    const builtLock = f.read(lockfile);
    f.write(lockfile, '{"lockfileVersion":3,"origin":"unrecorded-sigkill"}\n');
    const unrecordedLock = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(unrecordedLock.status, 1);
    assert.match(unrecordedLock.stderr, /package-lock\.json differs from the demo/);
    assert.equal(f.read(lockfile), '{"lockfileVersion":3,"origin":"unrecorded-sigkill"}\n');
    f.write(lockfile, builtLock);

    f.write(unrecordedAsset, 'console.log("unrecorded-sigkill");\n');
    const unrecordedAdded = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(unrecordedAdded.status, 1);
    assert.match(unrecordedAdded.stderr, /unrecorded\.js differs from the demo/);
    assert.equal(f.read(unrecordedAsset), 'console.log("unrecorded-sigkill");\n');
});

test('same-revision older install without a build manifest fails safely on modified lockfile and rejects invalid manifests', t => {
    const f = demoWorkspace(t);
    addAdminFixtureFiles(f);
    const plugin = 'src/custom/plugins/WerklOpenBlogware';
    const buildFile = plugin + '/.magelens-demo-build.json';

    assert.equal(f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild}).status, 0);
    // Simulate a pre-fix same-revision install (marker matches, but no build manifest exists).
    fs.unlinkSync(f.file(buildFile));
    const older = f.install(['--demo'], {DEMO_ADMIN_BUILD: simulateAdminBuild});
    assert.equal(older.status, 1);
    assert.match(older.stderr, /package-lock\.json differs from the demo/);

    // Invalid, unexpected-field or symlinked build manifest is rejected before mutating the workspace.
    f.write('manifest-target', '{}');
    fs.symlinkSync(f.file('manifest-target'), f.file(buildFile));
    assert.match(f.install(['--demo']).stderr, /Invalid demo build manifest/);
    fs.unlinkSync(f.file(buildFile));
    const revision = f.read(plugin + '/.magelens-demo').trim();
    f.write(buildFile, JSON.stringify({version: 1, revision, building: true, files: {}}));
    assert.match(f.install(['--demo']).stderr, /Invalid demo build manifest/);
    f.write(buildFile, JSON.stringify({version: 1, revision, files: {'src/WerklOpenBlogware.php': '0'.repeat(64)}}));
    assert.match(f.install(['--demo']).stderr, /Invalid demo build manifest/);
});
