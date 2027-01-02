/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {workspace} = require('./compose-workspace.cjs');

function coverageWorkspace(t, {runner = 'cypress', config, interrupted = false} = {}) {
    const f = workspace(t);
    const {root, write} = f;
    for (const name of ['.runtime/pcov', 'coverage']) fs.mkdirSync(path.join(root, name));
    write('.runtime/installed', '6.7.16.1\n');
    write('.runtime/runner', `${runner}\n`);
    for (const file of ['bin/test-suites.cjs', 'bin/project.cjs', 'cypress.config.cjs', 'playwright.config.cjs', 'playwright/reporter.cjs']) {
        fs.cpSync(path.join(__dirname, '..', file), path.join(root, file));
    }
    fs.symlinkSync(path.join(__dirname, '../node_modules'), path.join(root, 'node_modules'), 'dir');
    if (config) write('coverage.config.json', JSON.stringify(config));
    write('coverage/.published', 'old');
    write('coverage/index.html', '<html>previous report</html>');
    if (interrupted) {
        write('.runtime/hooks-active', '');
        write('.runtime/coverage-override-active', '');
        write('.runtime/pcov/theme-state.json', '[]');
    }
    // Keep the real fingerprint, saved runner selection, preflight and workflow lock.
    fs.appendFileSync(path.join(root, 'bin/common'), `
SHOPWARE_ORIGIN=https://custom.test:18443
APPLICATION_DOMAIN=custom.test
RUNNER_VIEW_PORT=16081
dc() { execute normal "$@"; }
source_core coverage-command/v1/runner-stub.sh
adapter_test_selection() {
    [[ "$TEST_FAILURE" != signal ]] || kill -TERM $$
    [[ "$TEST_FAILURE" != tests ]] || return 23
}
coverage_dc() { execute coverage "$@"; }
execute() {
    printf '%s\\n' "$*" >> calls
    case "$*" in
        *runner\\ true) [[ "$TEST_FAILURE" != stopped ]] || return 1 ;;
        *flushdb) [[ "$TEST_FAILURE" != redis-stopped ]] || return 1 ;;
        */tools/cache.php) [[ "$TEST_FAILURE" != redis-cache ]] || return 1 ;;
        *project.php) [[ "$TEST_FAILURE" != metadata ]] || return 1; echo '{}' ;;
        *test-suites.cjs*)
            if [[ "$TEST_FAILURE" == discovery ]]; then
                node bin/test-suites.cjs "$PHPLENS_RUNNER" .runtime/browser-spec-selection.json || return $?
            fi ;;
        *prepare.cjs*)
            [[ "$TEST_FAILURE" != prepare ]] || return 1
            rm -rf coverage; mkdir coverage
            printf '{"id":"0123456789abcdef0123456789abcdef"}' > coverage/run.json ;;
        *hooks.php\\ cleanup) [[ "$TEST_FAILURE" != cleanup ]] || return 1 ;;
        *hooks.php\\ before) [[ "$TEST_FAILURE" != hook ]] || return 1 ;;
        *hooks.php\\ prepare) echo '{}' ;;
        *theme-state.php\\ save) [[ "$TEST_FAILURE" != theme-save ]] || return 1; echo '[]' > .runtime/pcov/theme-state.json ;;
        *theme-state.php\\ restore) [[ "$TEST_FAILURE" != theme-restore ]] || return 1; rm -f .runtime/pcov/theme-state.json ;;
        *storefront-build*) [[ "$TEST_FAILURE" != build ]] || return 1 ;;
        *twig-baseline.php) [[ "$TEST_FAILURE" != twig-baseline ]] || return 1 ;;
        *collection.php\\ start) touch coverage/.active-run ;;
        *collection.php\\ stop) rm -f coverage/.active-run ;;
        *report.php) [[ "$TEST_FAILURE" != php-report ]] || return 1; rm -f coverage/.active-run ;;
        *report-browser.cjs*) [[ "$TEST_FAILURE" != finalize ]] || return 1; echo '<html>current</html>' > coverage/index.html ;;
        *normal\\ up*) [[ "$TEST_FAILURE" != restore ]] || return 1 ;;
        *runner\\ node\\ -p*) [[ "$TEST_FAILURE" != publish ]] || return 1; echo 0123456789abcdef0123456789abcdef ;;
        *) core_test_browser "$*" || return $? ;;
    esac
    return 0
}
`);
    const installCoverage = () => {
        const result = f.run('bin/install-coverage');
        assert.equal(result.status, 0, result.stderr);
        const bootstrap = f.calls();
        assert.equal(bootstrap.length, 1);
        assert.equal(bootstrap[0].args[0], 'build');
        assert.ok(bootstrap[0].args.includes('docker/shopware/runner.Dockerfile'));
        assert.ok(bootstrap[0].args.includes('type=local,dest=.runtime/core'));
        assert.match(f.read('calls'), /runner node \/opt\/magelens\/browser-smoke\.cjs/);
        write('calls.jsonl', '');
        write('calls', '');
    };
    const runCoverage = (args = [], failure = '') => f.run('bin/run-coverage', args, {TEST_FAILURE: failure});
    return {...f, installCoverage, runCoverage};
}

function workflow(t, {failure, args, profile = true, ...options} = {}) {
    const {root, installCoverage, runCoverage, exists, read} = coverageWorkspace(t, options);
    if (profile) installCoverage();
    const result = runCoverage(args, failure);
    const calls = exists('calls') ? read('calls') : '';
    assert.equal(exists('.runtime/workflow.lock'), false);
    assert.equal(exists('coverage/.active-run'), false);
    if (result.status) {
        assert.doesNotMatch(result.stdout, /Open the combined coverage report/);
        // An incompatible installation fails before acquiring the lock or invalidating reports.
        if (profile) assert.equal(exists('coverage/.published'), false);
    }
    return {...result, root, calls, exists};
}

test('offline help needs no archive and the verified cache rejects invalid requests without Docker or network', t => {
    const f = workspace(t);
    const bootstrap = f.run('-c', ['source bin/common']);
    assert.equal(bootstrap.status, 0, bootstrap.stderr);
    for (const command of ['curl', 'docker']) {
        fs.writeFileSync(path.join(f.root, 'commands', command), '#!/bin/sh\ntouch invoked\nexit 1\n', {mode: 0o755});
    }
    for (const [option, status, message] of [['--help', 0, /Usage/], ['--unknown', 1, /Unknown option/],
        ['--runner=playwright', 1, /not installed/]]) {
        const result = f.run('bin/run-coverage', [option], option === '--help' ? {XDG_CACHE_HOME: path.join(f.root, 'cache')} : {});
        assert.equal(result.status, status);
        assert.match(result.stdout + result.stderr, message);
    }
    assert.equal(f.exists('invoked'), false);
});

test('a profile copied from another checkout cannot start services or invalidate reports', t => {
    const f = coverageWorkspace(t);
    f.installCoverage();
    f.write('.runtime/coverage-profile', `1 application cypress managed\n${fs.realpathSync(os.tmpdir())}\n`);
    const result = f.runCoverage(['--start']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /conflicts with the installed target/);
    assert.equal(f.read('calls'), '');
    assert.equal(f.read('coverage/.published'), 'old');
});

test('a failed Core download preserves the published report before checking or starting services', t => {
    const f = workspace(t);
    f.installed();
    fs.mkdirSync(path.join(f.root, 'coverage'));
    f.write('coverage/.published', 'old');
    f.write('coverage/index.html', '<html>previous report</html>');
    fs.writeFileSync(path.join(f.root, 'commands/curl'), '#!/bin/sh\nexit 7\n', {mode: 0o755});

    for (const args of [[], ['--start']]) {
        const result = f.run('bin/run-coverage', args, {XDG_CACHE_HOME: path.join(f.root, 'cache')});
        assert.equal(result.status, 1, result.stderr);
        assert.doesNotMatch(result.stderr, /Browser runner is stopped/);
        assert.match(result.stderr, /Core/);
        assert.deepEqual(f.calls(), []);
        assert.equal(f.exists('.runtime/workflow.lock'), false);
        assert.equal(f.read('coverage/.published'), 'old');
        assert.equal(f.read('coverage/index.html'), '<html>previous report</html>');
    }
});

test('Shopware metadata leaves existing or absent coverage configuration untouched', t => {
    for (const config of [undefined, {vendorRoots: ['vendor/shopware/storefront/Controller']}]) {
        const r = workflow(t, {config});
        assert.equal(r.status, 0, r.stderr);
        if (config) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r.root, 'coverage.config.json'))), config);
        assert.equal(r.exists('coverage.config.json'), !!config);
    }
});

for (const mixed of [false, true]) {
    test('Playwright rejects a linked spec ' + (mixed ? 'alongside a regular spec' : 'on its own') + ' before shop changes', t => {
        const f = coverageWorkspace(t, {runner: 'playwright', interrupted: true});
        f.installCoverage();
        const directory = 'src/tests/e2e/playwright';
        fs.mkdirSync(path.join(f.root, directory), {recursive: true});
        if (mixed) {
            fs.appendFileSync(path.join(f.root, 'playwright.config.cjs'), '\nmodule.exports.respectGitIgnore = true;\n');
            f.write('src/tests/e2e/.gitignore', 'playwright/\n!playwright/linked.spec.ts\n!playwright/valid.spec.js\n');
            f.write(directory + '/valid.spec.js', '');
        }
        f.write(directory + '/failure.js', 'throw Error("failing spec")');
        fs.symlinkSync('failure.js', path.join(f.root, directory, 'linked.spec.ts'));
        for (const args of [[], ['--start']]) {
            f.write('calls', '');
            const result = f.runCoverage(args, 'discovery');
            assert.equal(result.status, 1, result.stderr);
            assert.match(result.stderr, /Symlinked.*linked\.spec\.ts/);
            assert.equal(f.read('calls').trim().split('\n').length, 1);
            assert.equal(f.exists('.runtime/browser-spec-selection.json'), false);
            assert.equal(f.read('coverage/.published'), 'old');
            assert.equal(f.read('coverage/index.html'), '<html>previous report</html>');
            assert.ok(f.exists('.runtime/hooks-active') && !f.exists('.runtime/workflow.lock'));
        }
    });
}

for (const runner of ['cypress', 'playwright']) {
    test(`${runner}: empty selection preserves reports, services, Redis and pending cleanup`, t => {
        const f = coverageWorkspace(t, {runner, interrupted: true});
        f.installCoverage();
        assert.equal(f.read('.runtime/coverage-profile'), `1 application ${runner} managed\n${f.root}\n`);
        for (const args of [[], ['--start', '--refresh-cache', '--refresh-assets', '--restart-php']]) {
            f.write('calls', '');
            const result = f.runCoverage(args, 'discovery');
            assert.equal(result.status, 3, result.stderr);
            const patterns = require('../bin/test-suites.cjs').patterns(runner, {});
            assert.ok(result.stdout.includes('Searched: ' + patterns.join(', ')), result.stdout);
            assert.equal(f.read('calls').trim().split('\n').length, 1);
            assert.match(f.read('calls'), args.length ? /run --rm --no-deps -T runner/ : /exec -T runner/);
            assert.equal(f.read('coverage/.published'), 'old');
            assert.equal(f.read('coverage/index.html'), '<html>previous report</html>');
            assert.ok(f.exists('.runtime/hooks-active') && !f.exists('.runtime/workflow.lock'));
        }
    });
    for (const file of ['package-lock.json', 'docker/shopware/runner.Dockerfile',
        'docker/shopware/twig-parser/composer.json', 'docker/shopware/twig-parser/composer.lock', 'docker/shopware/config/cache.yaml']) {
        test(`${runner}: changing ${file} requires reinstall before touching reports or services`, t => {
            const f = coverageWorkspace(t, {runner});
            const previous = f.coverageFingerprint();
            f.installCoverage();
            assert.equal(f.read('.runtime/coverage-build'), `${runner} ${previous}\n`);

            f.write(file, f.read(file) + '\n');
            const updated = f.coverageFingerprint();
            assert.notEqual(updated, previous);
            const args = ['--start', '--refresh-assets', '--restart-php'];
            const rejected = f.runCoverage(args);
            assert.equal(rejected.status, 1, rejected.stderr);
            assert.match(rejected.stderr, /Coverage tooling changed\. Rerun \.\/install\.sh with your saved runner selection\./);
            assert.equal(f.read('calls'), '', 'No service commands, fixture hooks or asset builds');
            assert.deepEqual(f.calls(), [], 'No direct Docker service commands');
            assert.equal(f.exists('.runtime/workflow.lock'), false);
            assert.equal(f.read('.runtime/coverage-build'), `${runner} ${previous}\n`);
            assert.equal(f.read('coverage/index.html'), '<html>previous report</html>');
            assert.equal(f.read('coverage/.published'), 'old');

            f.installCoverage();
            assert.equal(f.read('.runtime/coverage-build'), `${runner} ${updated}\n`);
            const resumed = f.runCoverage(args);
            assert.equal(resumed.status, 0, resumed.stderr);
            assert.match(f.read('calls'), runner === 'cypress' ? /node bin\/run-browser\.cjs --selection \.runtime\/browser-spec-selection\.json\n/ : /node bin\/run-playwright\.cjs --selection \.runtime\/browser-spec-selection\.json\n/);
            assert.equal(f.read('coverage/index.html'), '<html>current</html>\n');
            assert.equal(f.read('coverage/.published'), '0123456789abcdef0123456789abcdef\n');
        });
    }
    test(`${runner}: publishes only after fixture cleanup and normal application restoration`, t => {
        const r = workflow(t, {runner});
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /https:\/\/custom.test:18443\/coverage\/index.html/);
        assert.ok(r.exists('coverage/.published'));
        assert.ok(!r.exists('.runtime/hooks-active') && !r.exists('.runtime/coverage-override-active'));
        assert.ok(r.calls.indexOf('hooks.php cleanup') < r.calls.lastIndexOf('normal up'));
        assert.ok(r.calls.lastIndexOf('normal up') < r.calls.indexOf('runner node -p'));
        assert.match(r.calls, /^normal exec -T redis redis-cli -e -n 1 flushdb$/m);
        assert.ok(r.calls.indexOf('flushdb') < r.calls.indexOf('coverage up'));
        assert.match(r.calls, /^coverage exec -T app .*\/tools\/cache\.php$/m);
        assert.ok(r.calls.indexOf('/tools/cache.php') < r.calls.indexOf('hooks.php before'));
        // Symfony's cache:clear leaves Redis pools untouched.
        assert.match(r.calls, /console cache:clear --no-interaction\nnormal exec -T redis redis-cli -e -n 1 flushdb\n(?:.*\n)*.*--warmup\n/);
        // Shopware's own command would also clear project pools on other servers.
        assert.doesNotMatch(r.calls, /cache:pool:clear/);
        assert.match(r.calls, /normal exec -T -e APPLICATION_DOMAIN=custom\.test -e RUNNER_VIEW_PORT=16081 runner node bin\/coverage\/prepare\.cjs/);
        assert.ok(r.calls.indexOf('twig-baseline.php') < r.calls.indexOf('collection.php start'));
        assert.match(r.calls, /bin\/coverage\/twig-report.cjs/);
        assert.doesNotMatch(r.calls, /phpfpm|bin\/magento|template|theme-scope/);
    });
    for (const failure of ['stopped', 'redis-stopped', 'redis-cache', 'metadata', 'prepare', 'theme-save', 'theme-restore', 'hook', 'build', 'twig-baseline', 'warmup', 'tests', 'php-report', 'finalize', 'cleanup', 'restore', 'publish', 'signal']) {
        test(`${runner}: ${failure} leaves no public success and releases the lock`, t => {
            const r = workflow(t, {runner, failure});
            assert.notEqual(r.status, 0, r.stdout);
            if (failure === 'redis-stopped') {
                assert.match(r.stderr, /Redis is stopped\. Use --start\./);
                assert.doesNotMatch(r.calls, /^coverage /m);
            }
            if (failure === 'redis-cache') {
                assert.doesNotMatch(r.calls, /hooks\.php|storefront-build|--warmup/);
                assert.ok(r.calls.lastIndexOf('normal up') > r.calls.indexOf('/tools/cache.php'));
            }
            if (failure === 'cleanup') assert.ok(r.exists('.runtime/hooks-active'));
            if (failure === 'restore') assert.ok(r.exists('.runtime/coverage-override-active'));
            if (failure === 'theme-restore') assert.ok(r.exists('.runtime/coverage-override-active') && r.exists('.runtime/pcov/theme-state.json'));
            if (failure === 'signal') assert.equal(r.status, 143);
        });
    }
    test(`${runner}: interrupted hooks recover before replacing the disposable application`, t => {
        const r = workflow(t, {runner, interrupted: true});
        assert.equal(r.status, 0, r.stderr);
        assert.ok(r.calls.indexOf('hooks.php cleanup') < r.calls.indexOf('prepare.cjs'));
        assert.ok(r.calls.indexOf('theme-state.php restore') < r.calls.indexOf('prepare.cjs'));
        assert.equal(r.exists('.runtime/hooks-active'), false);
        assert.equal(r.exists('.runtime/pcov/theme-state.json'), false);
    });
    test(`${runner}: refresh and startup flags use Shopware services and native commands`, t => {
        const r = workflow(t, {runner, args: ['--start', '--refresh-cache', '--refresh-assets', '--restart-php']});
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.calls, /normal --profile coverage up.*app runner/);
        assert.equal(r.calls.match(/bin\/console cache:clear/g).length, 2);
        assert.equal(r.calls.match(/redis-cli -e -n 1 flushdb/g).length, 3);
        assert.match(r.calls, /storefront-build --no-interaction --force-install-dependencies/);
        assert.match(r.calls, /coverage restart -t 60 app/);
    });
}

test('missing coverage installation directs existing shops to reinstall before any execution', t => {
    const r = workflow(t, {profile: false});
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /install the coverage runtime/);
    assert.equal(r.calls, '');
});

test('the standalone installer and coverage entry points follow the shared command contract', () => {
    require('@magelens/core/coverage-command/v1/contract').checkAdapter(path.resolve(__dirname, '..'));
});
