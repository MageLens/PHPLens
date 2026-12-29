/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');

// Checkout-relative so application and plugin tests under src/ stay eligible.
const repositoryExcludes = ['tests/**', 'examples/shopware/**'];
const exclude = ['**/node_modules/**', '.runtime/**', ...repositoryExcludes];

// Used for a runner whose key is missing from the tests section of coverage.config.json.
const defaults = {
    cypress: ['src/tests/e2e/cypress/**/*.cy.{js,ts}', 'src/custom/plugins/*/tests/e2e/cypress/**/*.cy.{js,ts}'],
    playwright: ['src/tests/e2e/playwright/**/*.spec.{js,ts}', 'src/custom/plugins/*/tests/e2e/playwright/**/*.spec.{js,ts}']
};

class NoBrowserTestsError extends Error {}

function configuration(root = process.cwd()) {
    const file = path.join(root, 'coverage.config.json');
    const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('coverage.config.json must contain a JSON object');
    return config;
}

function patterns(runner, config = configuration()) {
    if (!Object.hasOwn(defaults, runner)) throw new Error(`Unknown browser runner: ${runner}`);
    if (config.tests !== undefined && (!config.tests || typeof config.tests !== 'object' || Array.isArray(config.tests))) {
        throw new Error('coverage.config.json tests must be an object keyed by runner');
    }
    for (const key of Object.keys(config.tests || {})) {
        if (!Object.hasOwn(defaults, key)) throw new Error(`Unknown test runner configuration: ${key}`);
    }
    const selected = config.tests && Object.hasOwn(config.tests, runner) ? config.tests[runner] : defaults[runner];
    if (!Array.isArray(selected) || !selected.length) throw new Error(`tests.${runner} must be a nonempty array of glob patterns`);
    for (const pattern of selected) {
        if (typeof pattern !== 'string' || !pattern || pattern.startsWith('/') || /[\\\x00-\x1f:!]/.test(pattern)
            || pattern.split('/').some(part => part === '..' || part === '.' || part === '')
            || /(?:^|[/{,])\.\.(?:[/},]|$)/.test(pattern)) {
            throw new Error(`Invalid test pattern in tests.${runner}: ${JSON.stringify(pattern)}. Use checkout-relative paths.`);
        }
        // Refuse malformed delimiters rather than silently discovering no tests.
        const stack = [];
        for (const character of pattern) {
            if ('[{('.includes(character)) stack.push(character);
            if (']})'.includes(character) && stack.pop() !== ({']': '[', '}': '{', ')': '('})[character]) {
                throw new Error(`Invalid test glob: ${pattern}`);
            }
        }
        if (stack.length) throw new Error(`Invalid test glob: ${pattern}`);
    }
    return [...new Set(selected)];
}

function resolve(runner, {root = process.cwd(), config = configuration(root), allowEmpty = false} = {}) {
    const base = fs.realpathSync(root);
    const matches = new Set();
    const selected = patterns(runner, config);
    for (const pattern of selected) {
        for (const file of fs.globSync(pattern, {cwd: root, exclude})) {
            const absolute = path.resolve(root, file);
            const real = fs.realpathSync(absolute);
            if (!real.startsWith(base + path.sep) || real !== path.join(base, file)) {
                throw new Error(`Symlinked or escaping browser spec is unsupported: ${file}`);
            }
            if (!fs.statSync(absolute).isFile() || !/\.[cm]?[jt]sx?$/.test(file)) {
                throw new Error(`Test pattern matched an unsupported browser test file: ${file}`);
            }
            matches.add(file.replaceAll(path.sep, '/'));
        }
    }
    if (!matches.size && !allowEmpty) {
        throw new NoBrowserTestsError(`No ${runner} browser tests found. Searched: ${selected.join(', ')}\nAdd a spec at a matching path or update tests.${runner} in coverage.config.json.`);
    }
    return [...matches].sort();
}

function discover(runner, config = configuration(), scenario) {
    const specs = resolve(runner, {config});
    const testFiles = new Set(specs);
    for (const other of Object.keys(defaults)) {
        if (other === runner) continue;
        for (const file of resolve(other, {config, allowEmpty: true})) testFiles.add(file);
    }
    // A glob's search prefix can be an application root. Only dedicated folders
    // containing a spec exclude their entire subtree of helpers and fixtures.
    const testDirectories = new Set();
    for (const file of testFiles) {
        for (let dir = path.posix.dirname(file); dir !== '.'; dir = path.posix.dirname(dir)) {
            const name = path.posix.basename(dir);
            if (Object.hasOwn(defaults, name) || /^(?:__tests__|e2e|scenarios|specs|acceptance|(?:.+-)?fixtures)$/.test(name)) {
                testDirectories.add(dir);
            }
        }
    }
    if (scenario) {
        const suffix = runner === 'playwright' ? 'spec.js' : 'cy.js';
        const expected = `src/tests/e2e/${runner}/blog-${scenario}.${suffix}`;
        if (!specs.includes(expected)) throw new Error(`The OpenBlogware ${scenario} spec is missing or excluded by coverage.config.json.`);
        return {specs: [expected], testFiles: [...testFiles].sort(), testDirectories};
    }
    return {specs, testFiles: [...testFiles].sort(), testDirectories};
}

module.exports = {configuration, patterns, resolve, discover, repositoryExcludes, NoBrowserTestsError};
