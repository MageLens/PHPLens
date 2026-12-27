/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {spawnSync} = require('node:child_process');
const {chromium} = require('@playwright/test');
const {warmupPlaywright, suitePassed} = require('@magelens/core/browser-suite/v1');

async function main() {
    if (process.argv.includes('--warmup')) {
        const pages = [];
        const report = await warmupPlaywright({
            chromium, baseURL: process.env.PLAYWRIGHT_BASE_URL || process.env.CYPRESS_BASE_URL,
            projectFixtures: JSON.parse(fs.readFileSync('coverage/project-fixtures.json')),
            async onReady(page) {
                pages.push({page: page.url(), javascriptFiles: await page.evaluate(() => Object.keys(window.__coverage__ || {}))});
            }
        });
        fs.writeFileSync('coverage/warmup-results.json', JSON.stringify({...report, pages}));
        return;
    }
    const run = JSON.parse(fs.readFileSync('coverage/run.json'));
    const expectedSpecs = run.specs;
    if (!expectedSpecs?.length) throw new Error('Missing prepared Playwright suite');
    const result = spawnSync(process.execPath, [require.resolve('@playwright/test/cli'), 'test', '--config=playwright.config.cjs'], {stdio: 'inherit'});
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Playwright failed. Inspect coverage/playwright-results.json and coverage/playwright-artifacts.');
    const tests = JSON.parse(fs.readFileSync('coverage/playwright-results.json'));
    if (tests.run !== run.id || !suitePassed(tests, expectedSpecs)) {
        throw new Error('The full Playwright suite did not pass.');
    }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
