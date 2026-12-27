/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const command = require('@magelens/core/coverage-command/v1');
const path = require('node:path');

// Checkout-relative so application and plugin tests under src/ stay eligible.
const repositoryExcludes = ['tests/**', 'examples/shopware/**'];

// Used for a runner whose key is missing from the tests section of coverage.config.json.
const defaults = {
    cypress: ['src/tests/e2e/cypress/**/*.cy.{js,ts}', 'src/custom/plugins/*/tests/e2e/cypress/**/*.cy.{js,ts}'],
    playwright: ['src/tests/e2e/playwright/**/*.spec.{js,ts}', 'src/custom/plugins/*/tests/e2e/playwright/**/*.spec.{js,ts}']
};

function configuration(root = process.cwd()) {
    return command.readConfig(path.join(root, 'coverage.config.json'));
}

function patterns(runner, config = configuration()) {
    return command.specPatterns(runner, {config, defaults: defaults[runner]});
}

function select(runner, {root = process.cwd(), config = configuration(root)} = {}) {
    const exclude = runner === 'cypress' ? ['*.hot-update.js', ...repositoryExcludes] : repositoryExcludes;
    return command.discoverSpecs(runner, {root, config, defaults: defaults[runner], exclude});
}

function resolve(runner, options) {
    return select(runner, options).specs;
}

function discover(runner, config, selectionFile) {
    const {specs} = selectionFile ? command.readSelection(selectionFile, runner) : select(runner, {config});
    const testFiles = new Set(specs);
    // Keep the other runner's tests and helpers out of application coverage.
    const other = runner === 'cypress' ? 'playwright' : 'cypress';
    try {
        for (const file of resolve(other, {config})) testFiles.add(file);
    } catch (error) {
        if (!(error instanceof command.NoSpecsError)) throw error;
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
    return {specs, testFiles: [...testFiles].sort(), testDirectories};
}

if (require.main === module) {
    command.discoverForCommand(process.argv[3], () => select(process.argv[2]));
}

module.exports = {configuration, patterns, resolve, discover, repositoryExcludes, NoBrowserTestsError: command.NoSpecsError};
