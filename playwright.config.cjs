/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {defineConfig} = require('@playwright/test');
const {playwrightConfig, playwrightSpecMatch} = require('@magelens/core/coverage-command/v1');
const {specPatterns} = require('./bin/project.cjs');
const {repositoryExcludes} = require('./bin/test-suites.cjs');

module.exports = defineConfig(playwrightConfig({
    origin: 'https://shopware.test',
    testMatch: playwrightSpecMatch({config: {tests: {playwright: specPatterns('playwright')}}}),
    exclude: repositoryExcludes,
    checkout: __dirname
}));
