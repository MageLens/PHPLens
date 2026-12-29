/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const {test} = require('node:test');
const suites = require('../../bin/test-suites.cjs');
const repo = path.resolve(__dirname, '../..');

function workspace(t) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-coverage-')));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const write = (file, content) => {
        fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
        fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
    };
    return {root, write};
}

function defaultSuites(f) {
    f.write('src/tests/e2e/cypress/store.cy.ts', '');
    f.write('src/tests/e2e/playwright/admin.spec.ts', '');
    f.write('src/custom/plugins/Blog/tests/e2e/cypress/nested/blog.cy.js', '');
    f.write('src/custom/plugins/Blog/tests/e2e/playwright/blog.spec.js', '');
    // Not default locations: repository tooling, plugin sources and nested plugin folders.
    f.write('tests/shopware/tooling.spec.ts', '');
    f.write('tests/e2e/cypress/tooling.cy.js', '');
    f.write('src/custom/plugins/Blog/src/Resources/app/storefront/src/blog.spec.js', '');
    f.write('src/custom/plugins/Vendor/Blog/tests/e2e/playwright/nested.spec.js', '');
}
const defaultCypress = ['src/custom/plugins/Blog/tests/e2e/cypress/nested/blog.cy.js', 'src/tests/e2e/cypress/store.cy.ts'];
const defaultPlaywright = ['src/custom/plugins/Blog/tests/e2e/playwright/blog.spec.js', 'src/tests/e2e/playwright/admin.spec.ts'];

test('defaults select application and plugin browser suites and never tooling tests', t => {
    const f = workspace(t);
    defaultSuites(f);
    assert.deepEqual(suites.resolve('cypress', {root: f.root}), defaultCypress);
    assert.deepEqual(suites.resolve('playwright', {root: f.root}), defaultPlaywright);
});

for (const runner of ['cypress', 'playwright']) {
    const suffix = runner === 'cypress' ? '.cy.js' : '.spec.js';
    const other = runner === 'cypress' ? 'playwright' : 'cypress';
    const otherSuffix = other === 'cypress' ? '.cy.js' : '.spec.js';
    for (const scenario of ['baseline', 'pagination']) {
        test(`${runner}: demo scenario ${scenario} selects one spec, preserves full exclusions and validates finalization`, t => {
            const baseline = `src/tests/e2e/${runner}/blog-baseline${suffix}`;
            const pagination = `src/tests/e2e/${runner}/blog-pagination${suffix}`;
            const userSpec = `src/tests/e2e/${runner}/app${suffix}`;
            const otherSpec = `src/tests/e2e/${other}/app${otherSuffix}`;
            const selected = scenario === 'baseline' ? baseline : pagination;
            const unselected = scenario === 'baseline' ? pagination : baseline;
            const expectedTestFiles = [userSpec, baseline, pagination, otherSpec].sort();

            const f = prepared(t, runner, fixture => {
                fixture.write(baseline, 'runBaseline();');
                fixture.write(pagination, 'runPagination();');
            }, {PHPLENS_DEMO_SCENARIO: scenario});

            const run = f.read('coverage/run.json');
            assert.equal(run.scenario, scenario);
            assert.deepEqual(run.specs, [selected]);
            assert.deepEqual(run.testFiles, expectedTestFiles);
            for (const spec of expectedTestFiles) {
                assert.ok(!Object.hasOwn(run.sources, spec), spec);
            }

            // Prepare and finalize must reject a scenario when coverage.config.json excludes it.
            const excludeSelected = {tests: {[runner]: [unselected]}};
            const discoverCheck = spawnSync(process.execPath, ['-e', `
                const assert = require('node:assert/strict');
                const suites = require(${JSON.stringify(path.join(repo, 'bin/test-suites.cjs'))});
                assert.throws(() => suites.discover(${JSON.stringify(runner)}, ${JSON.stringify(excludeSelected)}, ${JSON.stringify(scenario)}), /missing or excluded/);
            `], {cwd: f.root, encoding: 'utf8'});
            assert.equal(discoverCheck.status, 0, discoverCheck.stderr);

            f.write('coverage/php/line-coverage.json', {'custom/plugins/Probe/src/Probe.php': {1: 1}});
            f.write('coverage/php/coverage-summary.json', {run: run.id, total: 1, covered: 1, percent: 100, requests: [{run: run.id}]});
            const [twig] = run.twigSources;
            const block = 'b'.repeat(64);
            f.write('coverage/twig-baseline.json', {run: run.id, files: [{
                path: twig, fingerprint: run.sources['src/' + twig],
                units: [{kind: 'if', line: 1}], blocks: [{id: block, name: '<probe>', line: 1, column: 1}], diagnostics: [],
            }]});
            f.write(`coverage/raw/php/${run.id}/req.pcov`, '');
            f.write(`coverage/raw/php/${run.id}/req.twig.json`, {run: run.id, hits: {[twig]: [1]}, blockHits: {[twig]: [block]}});
            assert.equal(f.execute('bin/report-browser.cjs').status, 0);
            assert.equal(f.execute('bin/coverage/twig-report.cjs').status, 0);

            const makeResults = specs => ({
                schema: 1, runner, status: runner === 'cypress' ? 'finished' : 'passed',
                run: run.id, totalTests: 1, totalPassed: 1, totalFailed: 0, totalPending: 0, totalSkipped: 0,
                tests: [{title: scenario, status: 'passed'}],
                specs: runner === 'cypress' ? specs.map(file => ({path: file, tests: 1})) : specs,
                browser: {name: 'chrome-for-testing', version: run.browser.version},
            });
            f.write(`coverage/${runner}-results.json`, makeResults([unselected]));
            assert.match(f.execute('bin/finalize.cjs').stderr, /The configured full suite did not pass/);
            f.write(`coverage/${runner}-results.json`, makeResults([selected]));
            const finalized = f.execute('bin/finalize.cjs');
            assert.equal(finalized.status, 0, finalized.stderr);
        });
    }
}

test('broad application patterns exclude repository tooling for both runners', t => {
    const f = workspace(t);
    defaultSuites(f);
    const config = {tests: {cypress: ['**/*.cy.{js,ts}'], playwright: ['**/*.spec.ts']}};
    assert.deepEqual(suites.resolve('cypress', {root: f.root, config}), defaultCypress);
    assert.deepEqual(suites.resolve('playwright', {root: f.root, config}), ['src/tests/e2e/playwright/admin.spec.ts']);
});

test('a runner without configured paths uses its defaults, also when only the other runner is configured', t => {
    const f = workspace(t);
    defaultSuites(f);
    f.write('src/acceptance/cart.cy.js', '');
    f.write('src/acceptance/cart.spec.js', '');
    for (const config of [{}, {vendorRoots: []}, {tests: {}}]) {
        assert.deepEqual(suites.resolve('cypress', {root: f.root, config}), defaultCypress, JSON.stringify(config));
        assert.deepEqual(suites.resolve('playwright', {root: f.root, config}), defaultPlaywright, JSON.stringify(config));
    }
    assert.deepEqual(suites.resolve('cypress', {root: f.root}), defaultCypress, 'missing coverage.config.json');
    const cypressOnly = {tests: {cypress: ['src/acceptance/*.cy.js']}};
    assert.deepEqual(suites.resolve('cypress', {root: f.root, config: cypressOnly}), ['src/acceptance/cart.cy.js']);
    assert.deepEqual(suites.resolve('playwright', {root: f.root, config: cypressOnly}), defaultPlaywright);
    const playwrightOnly = {tests: {playwright: ['src/acceptance/*.spec.js']}};
    assert.deepEqual(suites.resolve('playwright', {root: f.root, config: playwrightOnly}), ['src/acceptance/cart.spec.js']);
    assert.deepEqual(suites.resolve('cypress', {root: f.root, config: playwrightOnly}), defaultCypress);
});

test('Cypress and Playwright configurations use the same discovery rules as coverage runs', t => {
    const f = workspace(t);
    const load = config => {
        if (config === undefined) fs.rmSync(path.join(f.root, 'coverage.config.json'), {force: true});
        else f.write('coverage.config.json', config);
        const result = spawnSync(process.execPath, ['-e', `
            const cypress = require(${JSON.stringify(path.join(repo, 'cypress.config.cjs'))});
            const playwright = require(${JSON.stringify(path.join(repo, 'playwright.config.cjs'))});
            const assert = require('node:assert/strict');
            const path = require('node:path');
            for (const [file, excluded] of [['examples/shopware/e2e', true], ['src/tests/e2e', false]]) {
                assert.equal(cypress.e2e.excludeSpecPattern.some(pattern =>
                    path.matchesGlob(file + '/cypress/shopware.js', pattern)), excluded);
                assert.equal(playwright.testIgnore.some(pattern =>
                    path.matchesGlob(path.join(${JSON.stringify(repo)}, file, 'playwright/shopware.js'), pattern)), excluded);
            }
            console.log(JSON.stringify({cypress: cypress.e2e.specPattern, playwright: playwright.testMatch}));`],
        {cwd: f.root, encoding: 'utf8', env: {...process.env, PHPLENS_PLATFORM: ''}});
        assert.equal(result.status, 0, result.stderr);
        return JSON.parse(result.stdout);
    };
    for (const config of [undefined, {}, {tests: {playwright: ['src/acceptance/*.spec.js']}}, {tests: {cypress: ['src/acceptance/*.cy.js']}}]) {
        const expected = {cypress: suites.patterns('cypress', config || {}), playwright: suites.patterns('playwright', config || {})};
        assert.deepEqual(load(config), expected, JSON.stringify(config));
    }
    // A Magento-shaped checkout no longer switches the runners to Magento module discovery.
    f.write('src/app/code/Acme/Blog/etc/module.xml', '<module name="Acme_Blog"/>');
    assert.deepEqual(load(undefined), {cypress: suites.patterns('cypress', {}), playwright: suites.patterns('playwright', {})});
});

test('Playwright discovers current application specs after a previous coverage run', t => {
    const f = workspace(t);
    fs.symlinkSync(path.join(repo, 'node_modules'), path.join(f.root, 'node_modules'), 'dir');
    for (const file of ['playwright.config.cjs', 'playwright/reporter.cjs', 'bin/project.cjs', 'bin/test-suites.cjs']) {
        f.write(file, fs.readFileSync(path.join(repo, file), 'utf8'));
    }
    f.write('coverage/run.json', {runner: 'cypress', specs: ['src/tests/e2e/cypress/old.cy.js']});
    f.write('coverage.config.json', {tests: {playwright: ['**/*.spec.js', '**/e2e/playwright/**/*.js']}});
    f.write('examples/shopware/e2e/playwright/shopware.js', "throw new Error('bundled example was loaded')");
    f.write('tests/tooling.spec.js', "throw new Error('tooling was loaded')");
    f.write('src/tests/e2e/playwright/current.spec.js', "require('@playwright/test').test('current spec', () => {})");
    const result = spawnSync(process.execPath, [require.resolve('@playwright/test/cli'), 'test', '--list', '--reporter=list',
        '--config=playwright.config.cjs'], {cwd: f.root, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /current spec/);
});

test('coverage preparation reports the paths it searched when the suite is empty', t => {
    const {root} = workspace(t);
    const result = spawnSync(process.execPath, [path.join(repo, 'bin/coverage/prepare.cjs')], {
        cwd: root, encoding: 'utf8', env: {...process.env, MAGELENS_RUNNER: 'cypress'}
    });
    assert.equal(result.status, 1);
    assert.equal(result.stderr, 'No cypress browser tests found. Searched: src/tests/e2e/cypress/**/*.cy.{js,ts}, src/custom/plugins/*/tests/e2e/cypress/**/*.cy.{js,ts}\n'
        + 'Add a spec at a matching path or update tests.cypress in coverage.config.json.\n');
});

test('coverage configuration rejects non-object JSON roots', t => {
    const f = workspace(t);
    for (const value of [null, [], true, 42, 'tests']) {
        f.write('coverage.config.json', JSON.stringify(value));
        assert.throws(() => suites.configuration(f.root), /must contain a JSON object/);
    }
});

test('configured suite paths replace defaults, include extensions and deduplicate', t => {
    const f = workspace(t);
    f.write('src/tests/e2e/playwright/default.spec.js', '');
    f.write('src/acceptance/shop.spec.ts', '');
    f.write('src/acceptance/custom-name.test.ts', '');
    f.write('src/custom/plugins/Example/tests/e2e/admin.spec.js', '');
    const config = {tests: {playwright: ['src/acceptance/**/*.spec.ts', 'src/acceptance/shop.spec.ts', 'src/acceptance/custom-name.test.ts', 'src/custom/plugins/*/tests/e2e/*.spec.js']}};
    assert.deepEqual(suites.resolve('playwright', {root: f.root, config}), [
        'src/acceptance/custom-name.test.ts', 'src/acceptance/shop.spec.ts', 'src/custom/plugins/Example/tests/e2e/admin.spec.js'
    ]);
});

test('invalid, empty, escaping and symlinked suite discovery fails explicitly', t => {
    const f = workspace(t);
    for (const patterns of [[], null, 'tests/*.js', ['../outside/*.spec.js'], ['/tmp/*.spec.js'], ['C:/tests/*.spec.js'], ['src/{broken.spec.js'], ['src/**/../*.spec.js']]) {
        assert.throws(() => suites.resolve('playwright', {root: f.root, config: {tests: {playwright: patterns}}}), /test|glob|pattern/i);
    }
    assert.throws(() => suites.resolve('cypress', {root: f.root}), /No cypress browser tests/);
    f.write('outside.spec.js', '');
    fs.mkdirSync(path.join(f.root, 'src/tests/e2e/playwright'), {recursive: true});
    fs.symlinkSync(path.join(f.root, 'outside.spec.js'), path.join(f.root, 'src/tests/e2e/playwright/link.spec.js'));
    assert.throws(() => suites.resolve('playwright', {root: f.root}), /Symlinked/);
});

for (const runner of ['cypress', 'playwright']) {
    const directory = 'src/tests/e2e/' + runner;
    const suffix = runner === 'cypress' ? '.cy.js' : '.spec.js';
    const broad = {tests: {[runner]: ['**/e2e/' + runner + '/**/*.js', directory + '/*.js']}};

    test(runner + ': bundled examples alone leave coverage with no application tests', t => {
        const f = workspace(t);
        fs.cpSync(path.join(repo, 'examples'), path.join(f.root, 'examples'), {recursive: true});
        assert.throws(() => suites.resolve(runner, {root: f.root}), suites.NoBrowserTestsError);
        f.write('coverage.config.json', broad);
        const result = spawnSync(process.execPath, [path.join(repo, 'bin/coverage/prepare.cjs')], {
            cwd: f.root, encoding: 'utf8', env: {...process.env, MAGELENS_RUNNER: runner}
        });
        assert.equal(result.status, 1);
        assert.ok(result.stderr.includes('No ' + runner + ' browser tests found. Searched: ' + broad.tests[runner].join(', ')), result.stderr);
    });

    test(runner + ': overlapping patterns prepare each application and installed demo spec once', t => {
        const app = directory + '/app' + suffix;
        const {root, read} = prepared(t, runner, f => {
            fs.cpSync(path.join(repo, 'examples'), path.join(f.root, 'examples'), {recursive: true});
            f.write('staged-demo/plugin/composer.json', {name: 'werkstattl/openblogware'});
            for (const scenario of ['baseline', 'pagination']) {
                f.write('staged-demo/samples/' + runner + '/blog-' + scenario + suffix, '');
            }
            f.write('coverage.config.json', broad);
            assert.deepEqual(suites.resolve(runner, {root: f.root}), [app]);
            const install = spawnSync(process.execPath, ['bin/install-demo.cjs', runner, 'staged-demo'], {cwd: f.root, encoding: 'utf8'});
            assert.equal(install.status, 0, install.stderr);
        });
        const expected = [app, directory + '/blog-baseline' + suffix, directory + '/blog-pagination' + suffix];
        assert.deepEqual(read('coverage/run.json').specs, expected);
        fs.unlinkSync(path.join(root, 'coverage.config.json'));
        assert.deepEqual(suites.resolve(runner, {root}), expected);
    });
}

function prepared(t, runner = 'playwright', setup = () => {}, extraEnv = {}) {
    const f = workspace(t);
    for (const directory of ['bin', 'playwright', 'cypress', 'assets', 'docker']) fs.cpSync(path.join(repo, directory), path.join(f.root, directory), {recursive: true});
    fs.symlinkSync(path.join(repo, 'node_modules'), path.join(f.root, 'node_modules'), 'dir');
    f.write('coverage.config.json', {vendorRoots: [], javascript: {requiredExecuted: []}});
    f.write('.runtime/shopware-project.json', {platform: 'shopware', roots: ['custom/plugins/Probe'], twigRoots: ['custom/plugins/Probe'], hooks: [], modules: []});
    f.write('src/tests/e2e/playwright/app.spec.js', '');
    f.write('src/tests/e2e/cypress/app.cy.js', '');
    f.write('src/composer.json', '{}');
    f.write('src/composer.lock', '{}');
    f.write('src/custom/plugins/Probe/src/Probe.php', '<?php function visited() { return 1; }');
    f.write('src/custom/plugins/Probe/src/Resources/views/storefront/probe.html.twig', "{% if ready %}\n{{ title }}\n{% endif %}");
    f.write('src/custom/plugins/Probe/src/Resources/app/administration/src/component.html.twig', '{% block admin %}{% endblock %}');
    const source = "globalThis.probe = function(input) { if (input) return 1; return 0; }; probe(true);";
    f.write('src/custom/plugins/Probe/src/Resources/app/storefront/src/main.js', source);
    f.write('src/custom/plugins/Probe/src/Resources/app/storefront/src/lazy.ts', 'export function lazy(x: number): number { return x + 1; }');
    f.write('src/custom/plugins/Probe/src/Resources/app/administration/src/main.js', 'globalThis.adminProbe = 1;');
    f.write('src/custom/plugins/Probe/src/Resources/app/administration/src/component.vue', '<template><p>Ignored</p></template>');
    f.write('src/custom/plugins/Probe/tests/unit/fixture.php', '<?php throw new Exception("not runtime");');
    f.write('src/custom/plugins/Probe/src/Resources/public/administration/assets/generated.js', 'throw new Error("generated output is not source");');
    const env = {...process.env, MAGELENS_RUNNER: runner, CHROME_VERSION: '157.0.8103.78', ...extraEnv};
    const execute = file => spawnSync(process.execPath, [file], {cwd: f.root, env, encoding: 'utf8'});
    setup(f);
    const preparation = execute('bin/coverage/prepare.cjs');
    assert.equal(preparation.status, 0, preparation.stderr);
    const read = file => JSON.parse(fs.readFileSync(path.join(f.root, file), 'utf8'));
    return {...f, execute, read, source, runner};
}

test('Twig inventory lists selected templates with checkout-relative paths and original fingerprints', t => {
    const {createHash} = require('node:crypto');
    const template = "{% if ready %}\\r\\n{{ title }}\\r\\n{% endif %}\\r\\n";
    const included = [
        'custom/apps/EnabledApp/Resources/views/app.twig',
        'custom/plugins/AssignedTheme/src/Resources/views/theme.twig',
        'custom/plugins/InheritedTheme/src/Resources/views/parent.twig',
        'custom/plugins/Probe/src/Resources/views/storefront/probe.html.twig',
        'custom/plugins/Probe/src/Resources/views/unvisited.twig',
        'templates/default.twig',
        'vendor/selected/package/views/vendor.twig',
        'views/custom.twig',
    ];
    const excluded = [
        'custom/apps/DisabledApp/Resources/views/app.twig',
        'custom/plugins/DisabledPlugin/src/Resources/views/plugin.twig',
        'custom/plugins/UnusedTheme/src/Resources/views/theme.twig',
        'custom/plugins/Probe/src/Resources/app/storefront/src/component.twig',
        'custom/plugins/Probe/tests/fixture.twig',
        'templates/acceptance-fixtures/generated.twig',
        'templates/var/cache/generated.twig',
        'vendor/selected/package/tests/fixture.twig',
        'vendor/unselected/package/views/dependency.twig',
    ];
    const f = prepared(t, 'cypress', fixture => {
        for (const file of [...included, ...excluded]) fixture.write('src/' + file, template);
        fixture.write('src/views/custom.php', '<?php');
        fixture.write('src/templates/acceptance-fixtures/shop.cy.js', '');
        fixture.write('coverage.config.json', {tests: {cypress: ['src/templates/acceptance-fixtures/**/*.cy.js']}});
        fixture.write('.runtime/shopware-project.json', {
            platform: 'shopware',
            roots: ['custom/plugins/Probe', 'custom/plugins/UnusedTheme', 'templates', 'vendor/selected/package'],
            twigRoots: ['views', 'templates', 'custom/plugins/Probe/src/Resources/views', 'custom/plugins/Probe',
                'custom/apps/EnabledApp', 'custom/plugins/InheritedTheme', 'custom/plugins/AssignedTheme', 'vendor/selected/package'],
        });
    });
    const run = f.read('coverage/run.json');
    assert.deepEqual(run.twigSources, included);
    assert.ok(!Object.hasOwn(run.sources, 'src/views/custom.php'));
    const fingerprint = createHash('sha256').update(template).digest('hex');
    for (const file of included) {
        assert.equal(run.sources['src/' + file], fingerprint);
        assert.equal(fs.readFileSync(path.join(f.root, '.runtime/coverage-app', file), 'utf8'), template);
    }
    assert.ok(fs.existsSync(path.join(f.root, '.runtime/coverage-app', excluded.at(-1))),
        'Out-of-scope templates must remain available to Twig');
});

test('Twig inventory rejects escaping roots and selected symlinked templates', t => {
    const f = prepared(t);
    const metadata = f.read('.runtime/shopware-project.json');
    const marker = f.read('coverage/run.json').id;
    const external = path.join(f.root, 'outside');
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, 'external.twig'), 'external');
    fs.symlinkSync(external, path.join(f.root, 'src/outside-link'), 'dir');
    for (const root of ['../outside', '/outside', 'outside-link']) {
        f.write('.runtime/shopware-project.json', {...metadata, twigRoots: [root]});
        assert.match(f.execute('bin/coverage/prepare.cjs').stderr, /Invalid Shopware Twig source root/);
    }

    f.write('.runtime/shopware-project.json', metadata);
    f.write('src/custom/plugins/Probe/views/safe.twig', 'safe');
    fs.symlinkSync(path.join(external, 'external.twig'), path.join(f.root, 'src/custom/plugins/Probe/views/escape.twig'));
    assert.match(f.execute('bin/coverage/prepare.cjs').stderr, /Symlinked source is unsupported/);
    assert.equal(f.read('coverage/run.json').id, marker);
});

test('preparation isolates originals, instruments source JS/TS and inventories unsupported components', t => {
    const f = prepared(t);
    const run = f.read('coverage/run.json');
    assert.deepEqual(run.collectors, {php: true, js: true, templates: false, twig: true});
    assert.deepEqual(run.twigSources, ['custom/plugins/Probe/src/Resources/views/storefront/probe.html.twig']);
    assert.ok(fs.existsSync(path.join(f.root, '.runtime/coverage-app/config/packages/phplens_twig_coverage.php')));
    assert.ok(!fs.existsSync(path.join(f.root, 'src/config/packages/phplens_twig_coverage.php')));
    assert.ok(!Object.keys(run.sources).some(file => file.includes('/tests/')));
    assert.ok(!Object.keys(run.sources).some(file => file.includes('/Resources/public/administration/')));
    const original = 'src/custom/plugins/Probe/src/Resources/app/storefront/src/main.js';
    assert.equal(fs.readFileSync(path.join(f.root, original), 'utf8'), f.source);
    const sandbox = {};
    vm.runInNewContext(fs.readFileSync(path.join(f.root, '.runtime/coverage-app', original.slice(4)), 'utf8'), sandbox);
    const coverage = sandbox.__coverage__[path.join(f.root, original)];
    assert.ok(Object.values(coverage.s).some(hits => hits > 0));
    assert.ok(Object.values(coverage.s).some(hits => hits === 0));
    assert.ok(f.read('.runtime/js-baseline.json')[path.join(f.root, original)].s);
    const scope = f.read('coverage/javascript-scope.json');
    assert.equal(scope.included.length, 3);
    assert.equal(scope.unsupported.length, 1);
    assert.ok(!fs.existsSync(path.join(f.root, 'coverage/template-manifest.json')));
    const filter = fs.readFileSync(path.join(f.root, '.runtime/php-scope.ini'), 'utf8').match(/pcov.exclude="~(.*)~"/)[1];
    const excluded = new RegExp(filter);
    assert.equal(excluded.test('/var/www/html/custom/plugins/Probe/src/Probe.php'), false, 'The /var runtime prefix must not exclude eligible PHP');
    assert.equal(excluded.test('/var/www/html/custom/plugins/Probe/tests/fixture.php'), true);
    assert.equal(excluded.test('/var/www/html/var/cache/container.php'), true);
    assert.equal(excluded.test('/var/www/html/vendor/unselected/package/Code.php'), true);
});

for (const runner of ['cypress', 'playwright']) test(`${runner}: report includes Twig and rejects incomplete evidence`, t => {
    const f = prepared(t, runner, fixture => {
        fixture.write('src/custom/plugins/Probe/src/Resources/views/storefront/probe.html.twig',
            '{% if ready %}\r\n<p>{{ title }}</p>\r\n{% else %}{% endif %}\r\n');
    });
    const run = f.read('coverage/run.json');
    f.write('coverage/php/line-coverage.json', {'custom/plugins/Probe/src/Probe.php': {1: 1}});
    f.write('coverage/php/coverage-summary.json', {run: run.id, total: 1, covered: 1, percent: 100, requests: [{run: run.id}]});
    f.write(`coverage/${runner}-results.json`, {schema: 1, runner, status: runner === 'cypress' ? 'finished' : 'passed',
        run: run.id, totalTests: 1, totalPassed: 1, totalFailed: 0, tests: [{title: 'storefront', status: 'passed'}],
        totalPending: 0, totalSkipped: 0, specs: runner === 'cypress' ? run.specs.map(file => ({path: file, tests: 1})) : run.specs,
        browser: {name: 'chrome-for-testing', version: run.browser.version}});
    assert.equal(f.execute('bin/report-browser.cjs').status, 0);
    const [twig] = run.twigSources;
    const block = 'a'.repeat(64);
    const baseline = {run: run.id, files: [{
        path: twig, fingerprint: run.sources['src/' + twig],
        units: [{kind: 'if', line: 1}, {kind: 'expression', line: 2}, {kind: 'else', line: 3}],
        blocks: [{id: block, name: '<probe>', line: 1, column: 1}],
        diagnostics: [{line: 3, kind: 'else', reason: 'Ambiguous branch location'}],
    }]};
    f.write('coverage/twig-baseline.json', baseline);
    const raw = 'coverage/raw/php/' + run.id + '/test';
    f.write(raw + '.pcov', '');
    assert.match(f.execute('bin/coverage/twig-report.cjs').stderr, /Twig records do not match/);
    const record = {run: run.id, hits: {[twig]: [1, 3]}, blockHits: {[twig]: [block]}};
    for (const [change, error] of [
        [{run: 'stale'}, /Stale Twig request record/],
        [{blockHits: {[twig]: ['unknown-block']}}, /Unknown Twig block ID/],
        [{hits: {'unknown.twig': [1]}}, /Unexpected Twig hit source/],
        [{hits: {[twig]: [4]}}, /Invalid Twig source line/],
    ]) {
        f.write(raw + '.twig.json', {...record, ...change});
        assert.match(f.execute('bin/coverage/twig-report.cjs').stderr, error);
    }
    f.write(raw + '.twig.json', record);
    const twigReport = f.execute('bin/coverage/twig-report.cjs');
    assert.equal(twigReport.status, 0, twigReport.stderr);
    const twigSummary = f.read('coverage/twig/coverage-summary.json');
    assert.deepEqual(twigSummary.files[twig], {1: 1, 2: 0});
    assert.deepEqual(twigSummary.blocks[twig][block], {name: '<probe>', line: 1, column: 1, covered: 1});
    const file = 'coverage/' + runner + '-results.json';
    const results = f.read(file);
    const tests = status => [{...results.tests[0], status}];
    for (const change of [{specs: []}, {tests: tests('failed')}, {tests: []}, {schema: 2},
        {totalPassed: 0, totalSkipped: 1, tests: tests('skipped')},
        {totalPassed: 0, totalPending: 1, tests: tests('pending')},
        {totalPassed: 0, totalFailed: 1, tests: tests('failed')}]) {
        f.write(file, {...results, ...change});
        assert.match(f.execute('bin/finalize.cjs').stderr, /The configured full suite did not pass/);
        assert.ok(!fs.existsSync(path.join(f.root, 'coverage/summary.json')));
    }
    f.write(file, results);
    const report = f.execute('bin/finalize.cjs');
    assert.equal(report.status, 0, report.stderr);
    const inactiveSpec = runner === 'cypress' ? 'src/tests/e2e/playwright/added.spec.js' : 'src/tests/e2e/cypress/added.cy.js';
    f.write(inactiveSpec, '');
    assert.match(f.execute('bin/finalize.cjs').stderr, /Test exclusions changed during the run/);
    fs.unlinkSync(path.join(f.root, inactiveSpec));
    assert.ok(fs.existsSync(path.join(f.root, 'coverage/php-code-coverage.LICENSE')));
    const publishedPage = (file, style) => {
        const html = fs.readFileSync(path.join(f.root, 'coverage', file), 'utf8');
        assert.ok(html.includes('href="' + style + '"'), 'Missing shared theme in ' + file);
        return html;
    };
    const overview = publishedPage('index.html', 'report.css');
    const overviewData = JSON.parse(overview.match(/<script type="application\/json" id="coverage-data">(.*?)<\/script>/s)[1]);
    assert.equal(overviewData.embedded, true);
    assert.ok(overviewData.files.some(file => file.path.endsWith('.twig')));
    assert.ok(overview.includes('src="tree.js"'));
    for (const type of ['php', 'js', 'js-application', 'js-libraries', 'twig']) {
        const index = publishedPage(type + '/index.html', '../report.css');
        const data = JSON.parse(index.match(/<script type="application\/json" id="coverage-data">(.*?)<\/script>/s)[1]);
        const sources = data.files.map(file => [null, file.href]);
        if (type !== 'js-libraries') assert.ok(sources.length > 0, 'No sources in ' + type);
        for (const [, source] of sources) publishedPage(type + '/' + source, '../report.css');
    }
    const twigIndex = fs.readFileSync(path.join(f.root, 'coverage/twig/index.html'), 'utf8');
    const templatePage = JSON.parse(twigIndex.match(/<script type="application\/json" id="coverage-data">(.*?)<\/script>/s)[1]).files[0].href;
    const templateHtml = fs.readFileSync(path.join(f.root, 'coverage/twig', templatePage), 'utf8');
    assert.match(templateHtml, /&lt;probe&gt;/);
    assert.match(templateHtml, /&lt;p&gt;\{\{ title \}\}&lt;\/p&gt;/);
    assert.doesNotMatch(templateHtml, /<p>\{\{ title \}\}<\/p>/);
    assert.match(templateHtml, /id="L1" class="line covered"/);
    assert.match(templateHtml, /id="L2" class="line uncovered"/);
    assert.match(templateHtml, /id="L3" class="line unmeasured"/);
    assert.match(templateHtml, /Ambiguous branch location/);
    f.write(raw + '.twig.json', {...record, blockHits: {[twig]: ['unknown-block']}});
    assert.match(f.execute('bin/finalize.cjs').stderr, /Unknown Twig block ID/);
    f.write(raw + '.twig.json', {...record, blockHits: {}});
    assert.match(f.execute('bin/finalize.cjs').stderr, /Published Twig data differs/);
    f.write(raw + '.twig.json', record);
    const twigSource = fs.readFileSync(path.join(f.root, 'src', twig), 'utf8');
    f.write('src/' + twig, twigSource + '\nChanged');
    assert.match(f.execute('bin/finalize.cjs').stderr, /Original sources changed/);
    assert.match(f.execute('bin/coverage/twig-report.cjs').stderr, /Original Twig source changed/);
    f.write('src/' + twig, twigSource);
    assert.deepEqual(Object.keys(f.read('coverage/summary.json').metrics), ['php', 'js', 'twig']);
    assert.match(fs.readFileSync(path.join(f.root, 'coverage/index.html'), 'utf8'), /Inline scripts and client-side templates are excluded/);
    assert.match(fs.readFileSync(path.join(f.root, 'coverage/index.html'), 'utf8'), /JavaScript measurement is partial/);
    assert.ok(!fs.existsSync(path.join(f.root, 'coverage/badges/templates.svg')));
    for (const change of [{totalSkipped: 1}, {browser: {name: 'chromium', version: run.browser.version}}, {run: 'stale'}]) {
        f.write(`coverage/${runner}-results.json`, {...results, ...change});
        assert.notEqual(f.execute('bin/finalize.cjs').status, 0);
    }
    f.write(`coverage/${runner}-results.json`, results);
    const originalPhp = fs.readFileSync(path.join(f.root, 'src/custom/plugins/Probe/src/Probe.php'), 'utf8');
    f.write('src/custom/plugins/Probe/src/Probe.php', '<?php function changed() { return 2; }');
    assert.match(f.execute('bin/finalize.cjs').stderr, /Original sources changed/);
    f.write('src/custom/plugins/Probe/src/Probe.php', originalPhp);
    f.write('src/composer.lock', {packages: []});
    assert.match(f.execute('bin/finalize.cjs').stderr, /Original deployment inputs changed/);
});

function browserCounters(f) {
    const original = path.join(f.root, 'src/custom/plugins/Probe/src/Resources/app/storefront/src/main.js');
    const sandbox = {};
    vm.runInNewContext(fs.readFileSync(path.join(f.root, '.runtime/coverage-app/custom/plugins/Probe/src/Resources/app/storefront/src/main.js'), 'utf8'), sandbox);
    return {original, counters: sandbox.__coverage__};
}

for (const runner of ['cypress', 'playwright']) test(`${runner}: broad custom spec patterns keep tests out of application coverage`, t => {
    const other = runner === 'cypress' ? 'playwright' : 'cypress';
    const specs = ['assets/Setup/cart.e2e.ts', 'assets/tailwind/shop.e2e.ts'];
    const tests = [...specs, 'assets/Setup/cart.journey.js', 'assets/tailwind/shop.journey.js'];
    const source = 'assets/Setup/feature.ts';
    const f = prepared(t, runner, fixture => {
        fixture.write('.runtime/shopware-project.json', {platform: 'shopware', roots: ['assets', 'src'], twigRoots: []});
        fixture.write('src/src/Probe.php', '<?php');
        fixture.write('coverage.config.json', {tests: {[runner]: ['src/**/*.e2e.ts'], [other]: ['src/**/*.journey.js']}});
        for (const file of tests) fixture.write('src/' + file, 'runTest();');
        fixture.write('src/' + source, 'globalThis.feature = true;');
    });
    assert.deepEqual(f.read('coverage/run.json').specs, specs.map(file => 'src/' + file));
    const original = path.join(f.root, 'src', source);
    const sandbox = {};
    vm.runInNewContext(fs.readFileSync(path.join(f.root, '.runtime/coverage-app', source), 'utf8'), sandbox);
    const input = runner === 'cypress' ? '.nyc_output/out.json' : '.nyc_output/playwright-example.json';
    f.write(input, sandbox.__coverage__);
    const report = f.execute('bin/report-browser.cjs');
    assert.equal(report.status, 0, report.stderr);
    const summary = f.read('coverage/js/coverage-summary.json');
    assert.equal(summary.total.statements.pct, 100);
    assert.deepEqual(Object.keys(summary).sort(), [original, 'total'].sort());
    assert.deepEqual(Object.keys(f.read('.runtime/js-baseline.json')), [original]);
    for (const file of tests) {
        assert.equal(fs.readFileSync(path.join(f.root, '.runtime/coverage-app', file), 'utf8'), 'runTest();');
    }
});

for (const runner of ['cypress', 'playwright']) {
    const other = runner === 'cypress' ? 'playwright' : 'cypress';
    const input = runner === 'cypress' ? '.nyc_output/out.json' : '.nyc_output/playwright-example.json';

    test(`${runner}: equivalent spec globs preserve application inventories and hits`, t => {
        const broad = name => [`src/**/*.${name}.e2e.js`];
        const narrow = name => [`src/assets/**/*.${name}.e2e.js`];
        const exact = name => [`src/assets/Setup/cart.${name}.e2e.js`, `src/assets/tailwind/shop.${name}.e2e.js`];
        const overlap = name => [...broad(name), ...narrow(name), ...exact(name)];
        const visited = ['Setup/feature.ts', 'tailwind/feature.js'];
        const unvisited = ['Setup/unvisited.js', 'tailwind/unvisited.ts'];
        const f = prepared(t, runner, fixture => {
            fixture.write('.runtime/shopware-project.json', {platform: 'shopware', roots: ['assets', 'src'], twigRoots: ['assets']});
            fixture.write('src/src/Probe.php', '<?php');
            fixture.write('src/assets/Setup/Live.php', '<?php function live() {}');
            fixture.write('src/assets/tailwind/live.twig', '{{ title }}');
            fixture.write('src/assets/' + visited[0], 'function choose(active) { return active ? 1 : 0; } choose(true);');
            fixture.write('src/assets/' + visited[1], 'globalThis.seen = true;');
            for (const file of unvisited) fixture.write('src/assets/' + file, 'function unused(x) { return x ? 1 : 0; }');
            for (const file of [...exact(runner), ...exact(other)]) fixture.write(file, 'runTest();');
            fixture.write('coverage.config.json', {tests: {[runner]: broad(runner), [other]: broad(other)}});
        });
        const absolute = file => path.join(f.root, 'src/assets', file);
        const paths = [...visited, ...unvisited].map(absolute).sort();
        let reference;
        for (const [active, inactive] of [[broad, broad], [narrow, narrow], [overlap, exact], [exact, broad], [broad, exact]]) {
            const tests = {[runner]: active(runner), [other]: inactive(other)};
            if (reference) {
                f.write('coverage.config.json', {tests});
                const preparation = f.execute('bin/coverage/prepare.cjs');
                assert.equal(preparation.status, 0, preparation.stderr);
            }
            const run = f.read('coverage/run.json');
            assert.deepEqual(run.specs, exact(runner));
            assert.deepEqual(run.testFiles, [...exact(runner), ...exact(other)].sort());
            const sandbox = {__coverage__: {}};
            for (const file of visited) {
                vm.runInNewContext(fs.readFileSync(path.join(f.root, '.runtime/coverage-app/assets', file), 'utf8'), sandbox);
            }
            f.write(input, sandbox.__coverage__);
            const report = f.execute('bin/report-browser.cjs');
            assert.equal(report.status, 0, report.stderr);
            const summary = f.read('coverage/js/coverage-summary.json');
            const js = f.read('coverage/js/coverage-final.json');
            const baseline = f.read('.runtime/js-baseline.json');
            const label = JSON.stringify(tests);
            for (const [metric, expected] of [['statements', [3, 5]], ['functions', [1, 3]], ['branches', [1, 6]]]) {
                const {covered, total} = summary.total[metric];
                assert.deepEqual([covered, total], expected, label);
            }
            assert.deepEqual(Object.keys(js).sort(), paths);
            assert.deepEqual(Object.keys(baseline).sort(), paths);
            assert.ok(Object.hasOwn(run.sources, 'src/assets/Setup/Live.php'));
            assert.deepEqual(run.twigSources, ['assets/tailwind/live.twig']);
            for (const file of visited) assert.ok(Object.values(js[absolute(file)].s).some(hit => hit > 0));
            for (const file of unvisited) assert.deepEqual(js[absolute(file)].s, {'0': 0});
            const outcome = {sources: run.sources, baseline, js, summary};
            if (!reference) reference = outcome;
            else assert.deepEqual(outcome, reference, label);
        }
        fs.symlinkSync('feature.ts', path.join(f.root, 'src/assets/Setup/linked.ts'));
        assert.match(f.execute('bin/coverage/prepare.cjs').stderr, /Symlinked source is unsupported/);
    });

    test(`${runner}: stale counters for discovered specs outside application sources are discarded`, t => {
        const directory = 'src/assets/Setup/scenarios';
        const spec = name => `${directory}/cart.${name}.e2e.js`;
        const f = prepared(t, runner, fixture => {
            const roots = ['custom/plugins/Probe', 'assets'];
            fixture.write('.runtime/shopware-project.json', {platform: 'shopware', roots, twigRoots: roots});
            fixture.write('coverage.config.json', {tests: {[runner]: [`${directory}/*.${runner}.e2e.js`], [other]: [spec(other)]}});
            for (const name of [runner, other]) fixture.write(spec(name), 'runTest();');
            for (const file of ['helper.js', 'fixtures/seed.ts', 'Fixture.php', 'fixture.twig']) fixture.write(directory + '/' + file, '');
        });
        const run = f.read('coverage/run.json');
        assert.deepEqual(run.specs, [spec(runner)]);
        assert.deepEqual(run.testFiles, [spec(runner), spec(other)].sort());
        assert.ok(!Object.keys(run.sources).some(file => file.startsWith(directory + '/')));
        assert.ok(!run.twigSources.includes('assets/Setup/scenarios/fixture.twig'));
        const {original, counters} = browserCounters(f);
        const record = file => ({...counters[original], path: path.join(f.root, file)});
        for (const name of [runner, other]) {
            const stale = record(spec(name));
            counters[stale.path] = stale;
        }
        f.write(input, counters);
        const report = f.execute('bin/report-browser.cjs');
        assert.equal(report.status, 0, report.stderr);
        const js = f.read('coverage/js/coverage-final.json');
        assert.deepEqual(Object.keys(js).sort(), Object.keys(f.read('.runtime/js-baseline.json')).sort());
        assert.deepEqual(js[original].s, {...counters[original].s});
        const unexpected = record(directory + '/unknown.e2e.js');
        f.write(input, {...counters, [unexpected.path]: unexpected});
        assert.match(f.execute('bin/report-browser.cjs').stderr, /Browser coverage outside the discovered scope/);
        f.write(input, {...counters, [original]: {...counters[original], statementMap: {}}});
        assert.match(f.execute('bin/report-browser.cjs').stderr, /instrumentation is stale/);
    });

    test(`${runner}: explicit helper exclusions are validated in every test directory`, t => {
        const folders = ['e2e', 'scenarios', 'specs', 'acceptance', 'fixtures', 'cart-fixtures', '__tests__',
            'cypress', 'playwright', 'test', 'tests', 'Test', 'Tests'];
        const exclude = folders.map(dir => `assets/${dir}/helper.ts`).sort().map(path => ({path, reason: 'Shared browser helper'}));
        const tests = {cypress: ['src/**/*.cy.js'], playwright: ['src/**/*.spec.js']};
        const f = prepared(t, runner, fixture => {
            const roots = ['assets', 'custom/plugins/Probe'];
            fixture.write('.runtime/shopware-project.json', {platform: 'shopware', roots, twigRoots: roots});
            fixture.write('coverage.config.json', {tests, javascript: {exclude}});
            // An unrelated test fixture can contain a relative link within the checkout.
            fs.symlinkSync('fixture.php', path.join(fixture.root, 'src/custom/plugins/Probe/tests/unit/copy.php'));
            for (const [index, dir] of folders.entries()) {
                fixture.write(`src/assets/${dir}/nested/` + (index % 2 ? 'shop.spec.js' : 'shop.cy.js'), '');
                fixture.write(`src/assets/${dir}/helper.ts`, 'export const helper = true;');
            }
        });
        const scope = f.read('coverage/javascript-scope.json');
        assert.deepEqual(scope.excluded, exclude);
        assert.ok(!scope.included.some(entry => entry.path.startsWith('assets/')));
        const {original, counters} = browserCounters(f);
        for (const entry of exclude) {
            const file = path.join(f.root, 'src', entry.path);
            counters[file] = {...counters[original], path: file};
        }
        f.write(input, counters);
        const report = f.execute('bin/report-browser.cjs');
        assert.equal(report.status, 0, report.stderr);
        assert.deepEqual(f.read('coverage/javascript-summary.json').excluded, scope.excluded);
        assert.deepEqual(Object.keys(f.read('coverage/js/coverage-final.json')).sort(), scope.included.map(entry => entry.coveragePath));
        for (const asset of ['assets/e2e/dist/bundle.js', 'src/e2e/outside.ts']) {
            f.write('src/' + asset, '');
            f.write('coverage.config.json', {tests, javascript: {exclude: [{path: asset, reason: 'Invalid helper'}]}});
            assert.ok(f.execute('bin/coverage/prepare.cjs').stderr.includes('Configured JS asset is missing from the selected scope: ' + asset));
        }
        f.write('coverage.config.json', {tests, javascript: {exclude}});
        const helper = path.join(f.root, 'src/assets/e2e/helper.ts');
        fs.unlinkSync(helper);
        assert.match(f.execute('bin/coverage/prepare.cjs').stderr, /Configured JS asset is missing from the selected scope: assets\/e2e\/helper.ts/);
        fs.symlinkSync('../specs/helper.ts', helper);
        assert.match(f.execute('bin/coverage/prepare.cjs').stderr, /Symlinked source is unsupported/);
    });

    test(`${runner}: __tests__ helpers and fixtures stay out of application coverage`, t => {
        const directories = ['assets/__tests__', 'assets/tailwind/__tests__'];
        const specs = directories.map((dir, i) => `src/${dir}/shop.${i ? other : runner}.e2e.js`);
        const f = prepared(t, runner, fixture => {
            fixture.write('.runtime/shopware-project.json', {platform: 'shopware', roots: ['assets'], twigRoots: ['assets']});
            fixture.write('coverage.config.json', {tests: {[runner]: [`src/assets/__tests__/*.${runner}.e2e.js`], [other]: [specs[1]]}});
            fixture.write('src/assets/App.php', '<?php');
            fixture.write('src/assets/tailwind/app.twig', '{{ title }}');
            fixture.write('src/assets/tailwind/app.js', 'globalThis.shop = true;');
            for (const spec of specs) fixture.write(spec, 'runTest();');
            for (const dir of directories) {
                fixture.write(`src/${dir}/helper.ts`, 'helper();');
                fixture.write(`src/${dir}/fixtures/data.js`, 'seed();');
                fixture.write(`src/${dir}/Fixture.php`, '<?php');
                fixture.write(`src/${dir}/fixture.twig`, '{{ fixture }}');
            }
        });
        const run = f.read('coverage/run.json');
        assert.deepEqual(run.specs, [specs[0]]);
        assert.deepEqual(run.testFiles, specs);
        const sandbox = {};
        vm.runInNewContext(fs.readFileSync(path.join(f.root, '.runtime/coverage-app/assets/tailwind/app.js'), 'utf8'), sandbox);
        f.write(input, sandbox.__coverage__);
        const report = f.execute('bin/report-browser.cjs');
        assert.equal(report.status, 0, report.stderr);
        const {covered, total} = f.read('coverage/js/coverage-summary.json').total.statements;
        assert.deepEqual([covered, total], [1, 1]);
        assert.deepEqual(Object.keys(f.read('.runtime/js-baseline.json')), [path.join(f.root, 'src/assets/tailwind/app.js')]);
        assert.deepEqual(Object.keys(run.sources), ['src/assets/App.php', 'src/assets/tailwind/app.js', 'src/assets/tailwind/app.twig']);
        assert.deepEqual(run.twigSources, ['assets/tailwind/app.twig']);
    });
}

test('explicit exclusions for existing runner helpers are validated before filtering', t => {
    const exclude = ['assets/cypress/helpers.ts', 'assets/playwright/helpers.ts'].map(path => ({path, reason: 'Browser helpers'}));
    const f = prepared(t, 'cypress', fixture => {
        fixture.write('.runtime/shopware-project.json', {platform: 'shopware', roots: ['custom/plugins/Probe', 'assets'], twigRoots: []});
        fixture.write('coverage.config.json', {javascript: {exclude}});
        for (const {path} of exclude) fixture.write('src/' + path, 'helper();');
    });
    assert.deepEqual(f.read('coverage/javascript-scope.json').excluded, exclude);
    const baseline = f.read('.runtime/js-baseline.json');
    for (const entry of exclude) assert.ok(!Object.hasOwn(baseline, path.join(f.root, 'src', entry.path)));
    const tests = {};
    for (const runner of ['cypress', 'playwright']) {
        const directory = 'src/assets/' + runner;
        const spec = runner === 'cypress' ? 'shop.cy.js' : 'shop.spec.ts';
        tests[runner] = [directory + '/' + spec];
        f.write(directory + '/' + spec, '');
        f.write(directory + '/fixtures/seed.php', '<?php');
        f.write(directory + '/helper.twig', '');
    }
    f.write('coverage.config.json', {tests, javascript: {exclude}});
    const result = f.execute('bin/coverage/prepare.cjs');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(f.read('coverage/javascript-scope.json').excluded, exclude);
    assert.ok(!Object.keys(f.read('coverage/run.json').sources).some(file => /(?:seed.php|helper.twig)$/.test(file)));
    fs.unlinkSync(path.join(f.root, 'src', exclude[0].path));
    assert.match(f.execute('bin/coverage/prepare.cjs').stderr, /Configured JS asset is missing from the selected scope: assets\/cypress\/helpers.ts/);
});

test('Cypress NYC filters agree with Shopware source exclusions', () => {
    const NYC = require('nyc');
    const nyc = new NYC(require('../../package.json').nyc);
    const shopware = require('../../bin/platforms/shopware.cjs');
    const {createJavascriptScope} = require('../../bin/javascript-scope.cjs');
    for (const file of ['Setup/feature.ts', 'tailwind/feature.js', 'Setup/feature.mts', 'tailwind/feature.cts',
        'Setup/feature.test.ts', 'tailwind/tests/helper.js', 'Setup/dist/generated.js', 'tailwind/build/output.ts',
        'Setup/playwright/support.ts', 'tailwind/cypress/support.js', 'tailwind/types.d.ts']) {
        const source = 'custom/plugins/Probe/src/Resources/app/storefront/src/' + file;
        const scope = createJavascriptScope(shopware.javascript(source) ? ['src/' + source] : [], {});
        assert.equal(nyc.exclude.shouldInstrument(path.resolve('src', source)), scope.included.length === 1, file);
    }
});

for (const runner of ['cypress', 'playwright']) test(`${runner}: Shopware JS reports retain Setup and tailwind sources and drop excluded records`, t => {
    const root = 'custom/plugins/Probe/src/Resources/app/storefront/src/';
    const visited = ['Setup/feature.ts', 'tailwind/feature.js'];
    const unvisited = ['Setup/unvisited.js', 'tailwind/unvisited.ts'];
    const excluded = ['Setup/feature.test.ts', 'tailwind/tests/helper.js', 'Setup/dist/generated.js',
        'tailwind/build/output.ts', 'Setup/playwright/support.ts', 'tailwind/cypress/support.js', 'Setup/duplicate.js'];
    const exclusion = {path: root + 'Setup/duplicate.js', reason: 'Duplicate source'};
    const f = prepared(t, runner, fixture => {
        fixture.write('coverage.config.json', {javascript: {exclude: [exclusion], requiredExecuted: visited.map(file => root + file)}});
        for (const file of [...visited, ...unvisited, ...excluded]) fixture.write('src/' + root + file, 'globalThis.feature = true;');
    });
    const {original, counters} = browserCounters(f);
    const scope = f.read('coverage/javascript-scope.json');
    assert.ok(scope.excluded.some(entry => entry.path === exclusion.path && entry.reason === exclusion.reason));
    const scoped = scope.included.map(entry => path.join(f.root, 'src', entry.path));
    const absolute = file => path.join(f.root, 'src', root, file);
    for (const file of [...visited, ...unvisited]) assert.ok(scoped.includes(absolute(file)), file);
    for (const file of excluded) assert.ok(!scoped.includes(absolute(file)), file);
    for (const file of visited) {
        vm.runInNewContext(fs.readFileSync(path.join(f.root, '.runtime/coverage-app', root, file), 'utf8'), {__coverage__: counters});
    }
    const stale = counters[original];
    for (const file of ['src/custom/plugins/Probe/src/Test/helper.js', 'src/custom/plugins/Probe/src/example.cy.js', 'cypress/e2e/example.cy.js',
        ...excluded.map(file => 'src/' + root + file)]) {
        counters[path.join(f.root, file)] = {...stale, path: path.join(f.root, file)};
    }
    f.write(runner === 'cypress' ? '.nyc_output/out.json' : '.nyc_output/playwright-example.json', counters);
    const result = f.execute('bin/report-browser.cjs');
    assert.equal(result.status, 0, result.stderr);
    const summary = f.read('coverage/js/coverage-summary.json');
    assert.deepEqual(Object.keys(summary).sort(), [...scoped, 'total'].sort());
    const executed = [original, ...visited.map(absolute)];
    for (const file of scoped) {
        assert.ok(summary[file].statements.total > 0, file);
        if (executed.includes(file)) assert.ok(summary[file].statements.covered > 0, file);
        else assert.equal(summary[file].statements.covered, 0, file);
    }
    assert.deepEqual(Object.keys(f.read('.nyc_output/out.json')).sort(), [...scoped].sort());
});

test('JavaScript reports reject coverage outside the scope, stale counters and unexecuted required files', t => {
    const required = 'custom/plugins/Probe/src/Resources/app/administration/src/main.js';
    const f = prepared(t, 'cypress', fixture => {
        fixture.write('coverage.config.json', {javascript: {requiredExecuted: [required]}});
    });
    const {original, counters} = browserCounters(f);
    const outside = path.join(f.root, 'src/vendor/unexpected.js');
    f.write('.nyc_output/out.json', {[outside]: {...counters[original], path: outside}});
    assert.match(f.execute('bin/report-browser.cjs').stderr, /Browser coverage outside the discovered scope/);
    f.write('.nyc_output/out.json', {[original]: {...counters[original], statementMap: {}}});
    assert.match(f.execute('bin/report-browser.cjs').stderr, /instrumentation is stale/);
    f.write('.nyc_output/out.json', counters);
    assert.match(f.execute('bin/report-browser.cjs').stderr, /Required JavaScript asset did not execute/);
});

test('rebuilding a Playwright report does not count its generated aggregate twice', t => {
    const f = prepared(t, 'playwright');
    f.write('.nyc_output/playwright-example.json', browserCounters(f).counters);
    assert.equal(f.execute('bin/report-browser.cjs').status, 0);
    const first = fs.readFileSync(path.join(f.root, 'coverage/js/coverage-final.json'), 'utf8');
    assert.equal(f.execute('bin/report-browser.cjs').status, 0);
    assert.equal(fs.readFileSync(path.join(f.root, 'coverage/js/coverage-final.json'), 'utf8'), first);
});

test('missing PHP scope fails before replacing previous evidence', t => {
    const f = prepared(t);
    const run = f.read('coverage/run.json');
    fs.rmSync(path.join(f.root, 'src/custom/plugins/Probe/src/Probe.php'));
    assert.match(f.execute('bin/coverage/prepare.cjs').stderr, /No eligible PHP application source/);
    assert.equal(f.read('coverage/run.json').id, run.id);
});

test('preparation prints the viewer root URL for configured and default ports', t => {
    const f = prepared(t);
    const runPrepare = extra => spawnSync(process.execPath, ['bin/coverage/prepare.cjs'], {
        cwd: f.root, encoding: 'utf8',
        env: {...process.env, MAGELENS_RUNNER: 'playwright', CHROME_VERSION: '157.0.8103.78',
            APPLICATION_DOMAIN: 'shopware.test', RUNNER_VIEW_PORT: '', CYPRESS_VIEW_PORT: '', ...extra}
    });
    const custom = runPrepare({RUNNER_VIEW_PORT: '6081'});
    assert.equal(custom.status, 0, custom.stderr);
    assert.match(custom.stdout, /^Watch tests at https:\/\/shopware\.test:6081\/$/m);
    const fallback = runPrepare({});
    assert.equal(fallback.status, 0, fallback.stderr);
    assert.match(fallback.stdout, /^Watch tests at https:\/\/shopware\.test:6080\/$/m);
});

test('viewer proxy redirects root to auto-reconnecting read-only noVNC and runner receives viewer port', () => {
    const serve = fs.readFileSync(path.join(repo, 'docker/shopware/serve.sh'), 'utf8');
    assert.match(serve, /redir \/ \/vnc\.html\?autoconnect=1&resize=scale&view_only=1&reconnect=1&reconnect_delay=1000 302/);
    assert.match(serve, /header Cache-Control no-cache/);
    assert.match(serve, /reverse_proxy runner:6080/);
    const compose = fs.readFileSync(path.join(repo, 'compose.yaml'), 'utf8');
    const runnerBlock = compose.slice(compose.indexOf('\n  runner:\n'), compose.indexOf('\n  db:\n'));
    assert.match(runnerBlock, /^\s+init:\s*true$/m);
    assert.match(runnerBlock, /^\s+RUNNER_VIEW_PORT:\s*\$\{RUNNER_VIEW_PORT:-6080\}$/m);
});

for (const runner of ['cypress', 'playwright']) test(`${runner} preserves JavaScript and TypeScript group inventories and totals`, t => {
    const root = 'custom/plugins/Probe/src/Resources/app/';
    const loaded = root + 'storefront/src/main.js', unvisited = root + 'storefront/src/lazy.ts';
    const library = root + 'administration/src/main.js';
    const f = prepared(t, runner, fixture => {
        fixture.write('src/' + library, 'globalThis.lib = x => x ? 1 : 0; lib(false);');
        fixture.write('coverage.config.json', {javascript: {libraries: [library], requiredExecuted: [loaded]}});
    });
    const {read} = f;
    const {counters} = browserCounters(f);
    vm.runInNewContext(fs.readFileSync(path.join(f.root, '.runtime/coverage-app', library), 'utf8'), {__coverage__: counters});
    f.write(runner === 'cypress' ? '.nyc_output/out.json' : '.nyc_output/playwright-example.json', counters);
    const result = f.execute('bin/report-browser.cjs');
    assert.equal(result.status, 0, result.stderr);

    const {groups} = read('coverage/javascript-summary.json');
    for (const [group, inventory, expected] of [
        ['all', [loaded, unvisited, library], [[7, 9], [2, 3], [2, 4]]],
        ['application', [loaded, unvisited], [[4, 6], [1, 2], [1, 2]]],
        ['libraries', [library], [[3, 3], [1, 1], [1, 2]]]
    ]) {
        const dir = group === 'all' ? 'coverage/js' : 'coverage/js-' + group;
        const counters = read(dir + '/coverage-final.json');
        const {total, ...files} = read(dir + '/coverage-summary.json');
        const paths = inventory.map(file => path.join(f.root, 'src', file)).sort();
        assert.deepEqual(Object.keys(counters).sort(), paths);
        assert.deepEqual(Object.keys(files).sort(), paths);
        for (const [index, unit] of ['statements', 'functions', 'branches'].entries()) {
            assert.deepEqual([total[unit].covered, total[unit].total], expected[index], group + ' ' + unit);
            assert.deepEqual(groups[group][unit], total[unit]);
        }
    }
});

for (const runner of ['cypress', 'playwright']) {
    test(`${runner}: library hits cannot satisfy an unexecuted required application asset`, t => {
        const root = 'custom/plugins/Probe/src/Resources/app/';
        const library = root + 'storefront/src/main.js', required = root + 'administration/src/main.js';
        const f = prepared(t, runner, fixture => {
            fixture.write('coverage.config.json', {javascript: {libraries: [library], requiredExecuted: [required]}});
        });
        f.write(runner === 'cypress' ? '.nyc_output/out.json' : '.nyc_output/playwright-example.json', browserCounters(f).counters);
        const file = 'coverage/javascript-scope.json';
        const scope = f.read(file);
        assert.match(f.execute('bin/report-browser.cjs').stderr, /Required JavaScript asset did not execute/);
        for (const change of [
            data => { delete data.requiredExecuted; },
            data => { data.requiredExecuted = []; },
            data => {
                const app = data.included.find(entry => entry.path === required);
                const lib = data.included.find(entry => entry.path === library);
                [app.coveragePath, lib.coveragePath] = [lib.coveragePath, app.coveragePath];
            }
        ]) {
            const changed = structuredClone(scope);
            change(changed);
            f.write(file, changed);
            const result = f.execute('bin/report-browser.cjs');
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, /JavaScript scope changed/);
            assert.ok(!fs.existsSync(path.join(f.root, 'coverage/javascript-summary.json')));
        }
    });
}

test('removing unvisited statement, function or branch counters cannot increase coverage', t => {
    const unvisited = 'custom/plugins/Probe/src/Resources/app/administration/src/main.js';
    const f = prepared(t, 'cypress', fixture => {
        fixture.write('src/' + unvisited, 'globalThis.admin = value => value ? 1 : 0;');
    });
    f.write('.nyc_output/out.json', browserCounters(f).counters);
    const file = '.runtime/js-baseline.json';
    const baseline = f.read(file);
    for (const type of ['s', 'f', 'b']) {
        const changed = structuredClone(baseline);
        const counts = changed[path.join(f.root, 'src', unvisited)][type];
        if (type === 'b') counts[0].pop();
        else delete counts[0];
        f.write(file, changed);
        const result = f.execute('bin/report-browser.cjs');
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /JavaScript baseline changed/);
        assert.ok(!fs.existsSync(path.join(f.root, 'coverage/javascript-summary.json')));
    }
});
