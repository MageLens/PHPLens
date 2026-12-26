/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const cypress = require('cypress');
require('@magelens/core/browser-runner/v1').verifyInstalled();
const {cypressWarmupOptions, cypressResults, suitePassed} = require('@magelens/core/browser-suite/v1');
const warmup = process.argv.includes('--warmup');
const run = JSON.parse(fs.readFileSync('coverage/run.json'));
const projectFixtures = JSON.parse(fs.readFileSync('coverage/project-fixtures.json'));
// resolve() applies the same discovery rules as coverage preparation and names the searched patterns when empty.
const expectedSpecs = warmup ? ['cypress/warmup/storefront.cy.js'] : (run.specs || require('./test-suites.cjs').resolve('cypress'));
if (!expectedSpecs.length) throw new Error('The prepared Cypress suite is empty. Rerun ./bin/run-coverage.');
const options = warmup ? cypressWarmupOptions({
    projectFixtures, specPattern: expectedSpecs, supportFile: 'cypress/support/warmup.js',
    screenshotsFolder: 'coverage/warmup-screenshots'
}) : {expose: {warmup: false, coverageRun: run.id, projectFixtures}, config: {specPattern: expectedSpecs}};
const resultsFile = warmup ? 'coverage/warmup-results.json' : 'coverage/cypress-results.json';
cypress.run({browser: 'chrome-for-testing', headed: true, ...options}).then(results => {
    const report = cypressResults(run.id, results);
    fs.writeFileSync(resultsFile, JSON.stringify(report, null, 2));
    if (!suitePassed(report, expectedSpecs)) {
        throw new Error(warmup
            ? 'Browser warm-up did not pass. Inspect coverage/warmup-results.json, coverage/warmup-diagnostics.json and coverage/warmup-screenshots.'
            : 'The full Cypress suite did not pass. Inspect coverage/cypress-results.json and cypress/screenshots.');
    }
}).catch(error => { console.error(error); process.exitCode = 1; });
