/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomBytes} = require('node:crypto');
const {createInstrumenter} = require('istanbul-lib-instrument');
const suites = require('../test-suites.cjs');
const adapter = require('../platforms/shopware.cjs');
const {createJavascriptScope} = require('../javascript-scope.cjs');

function inventory(roots, {testDirectories, testAssets, exclude, twigOnly = false, source = 'src'}) {
    const output = {};
    function visit(relative, testOnly = false) {
        if (twigOnly && (testOnly || (relative + '/').includes('/Resources/app/'))) return;
        // Only descend into normally ignored test trees along configured helper paths.
        const includeTests = testOnly && exclude?.some(entry =>
            typeof entry.path === 'string' && (entry.path === relative || entry.path.startsWith(relative + '/')));
        if (adapter.excludedSource(relative + '/', {includeTests})) return;
        const file = path.join(source, relative);
        const stat = fs.lstatSync(file);
        if (stat.isSymbolicLink()) throw new Error(`Symlinked source is unsupported: ${file}`);
        if (stat.isDirectory()) {
            for (const entry of fs.readdirSync(file).sort()) {
                const child = `${relative}/${entry}`;
                visit(child, testOnly || testDirectories.has('src/' + child) || adapter.testSource(entry + '/'));
            }
        } else if (stat.isFile() && testOnly) {
            // Validate helper exclusions without adding tests to the application fingerprints.
            if (adapter.javascript(relative, {includeTests})) testAssets?.push('src/' + relative);
        } else if (stat.isFile() && (!twigOnly || relative.endsWith('.twig'))) {
            output[`src/${relative}`] = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
        }
    }
    for (const root of roots) visit(root);
    return output;
}

function mirror(source, target) {
    fs.rmSync(target, {recursive: true, force: true});
    const base = fs.realpathSync(source);
    fs.cpSync(source, target, {recursive: true, verbatimSymlinks: true, filter: file => {
        const relative = path.relative(source, file).replaceAll(path.sep, '/');
        if (/(?:^|\/)(?:node_modules|\.git)(?:\/|$)/.test(relative)
            || /^(?:var|public\/(?:bundles|theme))(?:\/|$)/.test(relative)) return false;
        if (fs.lstatSync(file).isSymbolicLink()) {
            const real = fs.realpathSync(file);
            if (!real.startsWith(base + path.sep) || path.isAbsolute(fs.readlinkSync(file))) {
                throw new Error(`Cannot isolate application symlink: ${relative}`);
            }
        }
        return true;
    }});
    fs.mkdirSync(`${target}/var`, {recursive: true});
    fs.mkdirSync(`${target}/public`, {recursive: true});
}

function deploymentSources(source = 'src') {
    const result = {};
    const add = relative => {
        const file = path.join(source, relative);
        if (!fs.existsSync(file)) return;
        if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`Symlinked deployment input: ${relative}`);
        if (fs.statSync(file).isDirectory()) {
            for (const entry of fs.readdirSync(file).sort()) add(`${relative}/${entry}`);
        } else result[relative] = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    };
    for (const input of ['composer.json', 'composer.lock', 'config', '.env', '.env.local', '.env.local.php']) add(input);
    return result;
}

function prepare(selectionFile) {
    const runner = process.env.MAGELENS_RUNNER || 'cypress';
    const config = suites.configuration();
    const {specs, testFiles, testDirectories} = suites.discover(runner, config, selectionFile);
    const inputs = JSON.parse(fs.readFileSync('.runtime/shopware-project.json'));
    const vendors = require('@magelens/core/coverage-command/v1').vendorRoots('src', config);
    if (vendors.length !== (config.vendorRoots?.length ?? 0)) throw new Error('Missing vendor coverage root');
    inputs.roots.push(...vendors);
    inputs.twigRoots.push(...vendors);
    const metadata = adapter.project(inputs);
    const testAssets = [];
    const generalSources = inventory(metadata.roots, {testDirectories, testAssets, exclude: config.javascript?.exclude});
    const twigFiles = inventory(metadata.twigRoots, {testDirectories, twigOnly: true});
    const sources = {...generalSources, ...twigFiles};
    if (!Object.keys(sources).some(file => file.endsWith('.php'))) {
        throw new Error('No eligible PHP application source. Add local application code or configure vendorRoots in coverage.config.json.');
    }
    // Scope and source validation must finish before replacing previous evidence.
    const twigSources = Object.keys(twigFiles).sort().map(file => file.slice(4));
    const browserFiles = Object.keys(generalSources).filter(file => adapter.javascript(file.slice(4)));
    const scope = createJavascriptScope([...browserFiles, ...testAssets], config.javascript || {}, [...testFiles, ...testAssets]);
    mirror('src', '.runtime/coverage-app');
    if (twigSources.length) {
        const packages = '.runtime/coverage-app/config/packages';
        fs.mkdirSync(packages, {recursive: true});
        fs.copyFileSync(path.resolve(__dirname, '../../docker/shopware/twig-service.php'),
            path.join(packages, 'phplens_twig_coverage.php'), fs.constants.COPYFILE_EXCL);
    }
    const baseline = {};
    for (const entry of scope.included) {
        const instrumenter = createInstrumenter({compact: false, preserveComments: true, esModules: true,
            parserPlugins: /\.[cm]?ts$/.test(entry.path) ? ['typescript'] : [],
            coverageGlobalScope: 'globalThis', coverageGlobalScopeFunc: false});
        const original = `src/${entry.path}`;
        const result = instrumenter.instrumentSync(fs.readFileSync(original, 'utf8'), path.resolve(original));
        fs.writeFileSync(`.runtime/coverage-app/${entry.path}`, result);
        baseline[path.resolve(original)] = instrumenter.lastFileCoverage();
    }
    const unsupported = Object.keys(sources).filter(file => /\.(?:vue|jsx|tsx)$/.test(file)
        && /\/Resources\/app\/(?:storefront|administration)\/src\//.test(file))
        .map(file => ({path: file.slice(4), reason: 'Component/JSX source instrumentation is not supported; compiled template code is not measured.'}));
    for (const directory of ['coverage', '.nyc_output', 'cypress/screenshots', 'cypress/videos']) fs.rmSync(directory, {recursive: true, force: true});
    const run = {id: randomBytes(16).toString('hex'), platform: 'shopware', runner, startedAt: new Date().toISOString(),
        collectors: {php: true, js: true, templates: false, twig: true}, roots: metadata.roots, twigRoots: metadata.twigRoots, sources, specs, testFiles, twigSources,
        deploymentSources: deploymentSources(),
        configHash: createHash('sha256').update(JSON.stringify(config)).digest('hex'),
        browser: {name: 'chrome-for-testing', version: process.env.CHROME_VERSION}};
    fs.mkdirSync(`coverage/raw/php/${run.id}`, {recursive: true});
    fs.mkdirSync('.runtime/pcov', {recursive: true});
    const baselineBytes = JSON.stringify(baseline);
    const scopeBytes = JSON.stringify({run: run.id, ...scope, unsupported}, null, 2);
    run.javascriptBaselineHash = createHash('sha256').update(baselineBytes).digest('hex');
    run.javascriptScopeHash = createHash('sha256').update(scopeBytes).digest('hex');
    fs.writeFileSync('coverage/run.json', JSON.stringify(run, null, 2));
    fs.writeFileSync('.runtime/js-baseline.json', baselineBytes);
    fs.writeFileSync('coverage/javascript-scope.json', scopeBytes);
    fs.writeFileSync('coverage/project-fixtures.json', '{}');
    fs.writeFileSync('.runtime/project.json', JSON.stringify(metadata, null, 2));
    const escape = value => value.replace(/[.*+?^${}()|[\]\\~]/g, '\\$&');
    const allowed = metadata.roots.map(root => escape(`/var/www/html/${root}/`)).join('|') || '(?!)';
    fs.writeFileSync('.runtime/php-scope.ini', `pcov.exclude="~^(?!(?:${allowed}))|/(?:tests?|Test|Tests|node_modules)/~"\n`);
    console.log(`Prepared ${runner} run ${run.id}: ${specs.length} specs, ${scope.included.length} JavaScript/TypeScript files, ${twigSources.length} Twig templates.`);
    if (process.env.APPLICATION_DOMAIN) {
        console.log(`Watch tests at https://${process.env.APPLICATION_DOMAIN}:${process.env.RUNNER_VIEW_PORT || process.env.CYPRESS_VIEW_PORT || 6080}/`);
    }
}

if (require.main === module) {
    try {
        prepare(process.argv[2]);
    } catch (error) {
        if (!(error instanceof suites.NoBrowserTestsError)) throw error;
        console.error(error.message);
        process.exitCode = error.exitCode;
    }
}
module.exports = {inventory, mirror, prepare, deploymentSources};
