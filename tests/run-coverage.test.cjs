/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {workspace} = require('./compose-workspace.cjs');

function coverageWorkspace(t, {runner = 'cypress', config, interrupted = false} = {}) {
    const f = workspace(t);
    const {root, write} = f;
    for (const name of ['.runtime/pcov', 'coverage']) fs.mkdirSync(path.join(root, name));
    write('.runtime/installed', '6.7.16.1\n');
    write('.runtime/runner', `${runner}\n`);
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
coverage_dc() { execute coverage "$@"; }
execute() {
    printf '%s\\n' "$*" >> calls
    case "$*" in
        *runner\\ true) [[ "$TEST_FAILURE" != stopped ]] || return 1 ;;
        *flushdb) [[ "$TEST_FAILURE" != redis-stopped ]] || return 1 ;;
        */tools/cache.php) [[ "$TEST_FAILURE" != redis-cache ]] || return 1 ;;
        *project.php) [[ "$TEST_FAILURE" != metadata ]] || return 1; cat > metadata-input.json; echo '{}' ;;
        *prepare.cjs)
            [[ "$TEST_FAILURE" != prepare ]] || return 1
            rm -rf coverage; mkdir coverage
            printf '{"id":"%s"}' "\${TEST_RUN_ID:-0123456789abcdef0123456789abcdef}" > coverage/run.json ;;
        *hooks.php\\ cleanup) [[ "$TEST_FAILURE" != cleanup ]] || return 1 ;;
        *hooks.php\\ before) [[ "$TEST_FAILURE" != hook ]] || return 1 ;;
        *hooks.php\\ prepare) echo '{}' ;;
        *theme-state.php\\ save) [[ "$TEST_FAILURE" != theme-save ]] || return 1; echo '[]' > .runtime/pcov/theme-state.json ;;
        *theme-state.php\\ restore) [[ "$TEST_FAILURE" != theme-restore ]] || return 1; rm -f .runtime/pcov/theme-state.json ;;
        *storefront-build*) [[ "$TEST_FAILURE" != build ]] || return 1 ;;
        *twig-baseline.php) [[ "$TEST_FAILURE" != twig-baseline ]] || return 1 ;;
        *collection.php\\ start) touch coverage/.active-run ;;
        *collection.php\\ stop) rm -f coverage/.active-run ;;
        *run-browser.cjs\\ --warmup|*run-playwright.cjs\\ --warmup) [[ "$TEST_FAILURE" != warmup ]] || return 124 ;;
        *run-browser.cjs|*run-playwright.cjs)
            [[ "$TEST_FAILURE" != signal ]] || kill -TERM $$
            [[ "$TEST_FAILURE" != tests ]] || return 23 ;;
        *report.php) [[ "$TEST_FAILURE" != php-report ]] || return 1; rm -f coverage/.active-run ;;
        *report-browser.cjs*) [[ "$TEST_FAILURE" != finalize ]] || return 1; echo '<html>current</html>' > coverage/index.html ;;
        *normal\\ up*) [[ "$TEST_FAILURE" != restore ]] || return 1 ;;
        *runner\\ node\\ -p*) [[ "$TEST_FAILURE" != publish ]] || return 1; echo "\${TEST_RUN_ID:-0123456789abcdef0123456789abcdef}" ;;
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
    const runCoverage = (args = [], failure = '', extraEnv = {}) =>
        f.run('bin/run-coverage', args, {TEST_FAILURE: failure, ...extraEnv});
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

test('Shopware metadata uses the current coverage configuration or an empty object without creating the file', t => {
    for (const config of [undefined, {vendorRoots: ['vendor/shopware/storefront/Controller']}]) {
        const r = workflow(t, {config});
        assert.equal(r.status, 0, r.stderr);
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r.root, 'metadata-input.json'))), config ?? {});
        assert.equal(r.exists('coverage.config.json'), !!config);
    }
});

for (const runner of ['cypress', 'playwright']) {
    for (const file of ['package-lock.json', 'docker/shopware/runner.Dockerfile',
        'docker/shopware/twig-parser/composer.json', 'docker/shopware/twig-parser/composer.lock', 'docker/shopware/config/cache.yaml']) {
        test(`${runner}: changing ${file} requires reinstall before touching reports or services`, t => {
            const f = coverageWorkspace(t, {runner});
            const previous = f.coverageFingerprint();
            f.installCoverage();
            assert.equal(f.read('.runtime/coverage-profile'), `1 ${runner} ${previous}\n`);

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
            assert.equal(f.read('.runtime/coverage-profile'), `1 ${runner} ${previous}\n`);
            assert.equal(f.read('coverage/index.html'), '<html>previous report</html>');
            assert.equal(f.read('coverage/.published'), 'old');

            f.installCoverage();
            assert.equal(f.read('.runtime/coverage-profile'), `1 ${runner} ${updated}\n`);
            const resumed = f.runCoverage(args);
            assert.equal(resumed.status, 0, resumed.stderr);
            assert.match(f.read('calls'), runner === 'cypress' ? /node bin\/run-browser\.cjs\n/ : /node bin\/run-playwright\.cjs\n/);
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
    test(`${runner}: --demo-scenario requires the OpenBlogware demo and saves separate baseline and pagination reports`, t => {
        const f = coverageWorkspace(t, {runner});
        f.installCoverage();

        const unknown = f.runCoverage(['--demo-scenario=unknown']);
        assert.equal(unknown.status, 1);
        assert.match(unknown.stderr, /Unknown option: --demo-scenario=unknown/);
        assert.equal(f.read('calls'), '');

        for (const scenario of ['baseline', 'pagination']) {
            const rejected = f.runCoverage([`--demo-scenario=${scenario}`]);
            assert.equal(rejected.status, 1);
            assert.match(rejected.stderr, /Install the OpenBlogware demo with \.\/install\.sh --demo first\./);
            assert.equal(f.read('calls'), '');
            assert.equal(f.read('coverage/.published'), 'old');
        }

        f.write('.runtime/openblogware-demo', '');
        const runs = [
            ['baseline', '11111111111111111111111111111111'],
            ['pagination', '22222222222222222222222222222222'],
        ];
        for (const [scenario, runId] of runs) {
            f.write('calls', '');
            const result = f.runCoverage([`--demo-scenario=${scenario}`], '', {TEST_RUN_ID: runId});
            assert.equal(result.status, 0, result.stderr);
            assert.match(f.read('calls'), new RegExp(`-e PHPLENS_DEMO_SCENARIO=${scenario} runner node bin/coverage/prepare\\.cjs`));
            assert.match(result.stdout, new RegExp(`Saved comparison report: .*\\.runtime/demo-reports/${scenario}-${runId}/index\\.html`));
            assert.match(result.stdout, /Open the combined coverage report: https:\/\/custom\.test:18443\/coverage\/index\.html/);
            assert.equal(f.read(`.runtime/demo-reports/${scenario}-${runId}/.published`), `${runId}\n`);
            assert.equal(f.read(`.runtime/demo-reports/${scenario}-${runId}/index.html`), '<html>current</html>\n');
        }
        for (const [scenario, runId] of runs) {
            assert.equal(f.exists(`.runtime/demo-reports/${scenario}-${runId}/index.html`), true);
        }

        const failed = f.runCoverage(['--demo-scenario=baseline'], 'tests', {TEST_RUN_ID: '33333333333333333333333333333333'});
        assert.notEqual(failed.status, 0);
        assert.doesNotMatch(failed.stdout, /Saved comparison report:/);
        assert.equal(f.exists('.runtime/demo-reports/baseline-33333333333333333333333333333333'), false);
    });
}

test('missing coverage installation directs existing shops to reinstall before any execution', t => {
    const r = workflow(t, {profile: false});
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /install the coverage runtime/);
    assert.equal(r.calls, '');
});
