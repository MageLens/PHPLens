/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {defineConfig} = require('@playwright/test');
const {playwrightSpecMatch} = require('@magelens/core/coverage-command/v1');
const {specPatterns} = require('./bin/project.cjs');
const {repositoryExcludes} = require('./bin/test-suites.cjs');
module.exports = defineConfig({
    testDir: '.',
    // Only an active collection should pin discovery to its prepared inventory.
    testMatch: playwrightSpecMatch({config: {tests: {
        playwright: require('node:fs').existsSync('coverage/.active-run') ? require('./coverage/run.json').specs : specPatterns('playwright')
    }}}),
    testIgnore: ['**/node_modules/**', '**/.runtime/**', ...repositoryExcludes.map(pattern => `${__dirname}/${pattern}`)],
    workers: 1,
    retries: 0,
    forbidOnly: true,
    timeout: 90000,
    expect: {timeout: 15000},
    reporter: [['list'], ['./playwright/reporter.cjs']],
    outputDir: 'coverage/playwright-artifacts',
    use: {
        browserName: 'chromium',
        channel: 'chrome',
        baseURL: process.env.PLAYWRIGHT_BASE_URL || process.env.CYPRESS_BASE_URL || 'https://shopware.test',
        ignoreHTTPSErrors: true,
        viewport: {width: 1100, height: 900},
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
        headless: false
    }
});
