/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {playwrightBrowser} = require('@magelens/core/browser-suite/v1');
const {randomUUID} = require('node:crypto');
const {createCoverageMap} = require('istanbul-lib-coverage');
const playwright = require('@playwright/test');
const {disablePageTransitions} = require('@magelens/core/browser-suite/v1/browser');
function withCoverage(base = playwright.test) {
    return base.extend({
        browserIdentity: [async ({browser}, use, testInfo) => {
            testInfo.annotations.push({type: 'phplens-browser', description: JSON.stringify(await playwrightBrowser(browser))});
            await use();
        }, {auto: true}],
        applicationErrors: [async ({context}, use, testInfo) => {
            const errors = [];
            const record = error => {
                if (!errors.length) testInfo.annotations.push({type: 'phplens-application-error'});
                errors.push(error.message);
            };
            const track = page => page.on('pageerror', record);
            context.on('page', track);
            for (const page of context.pages()) track(page);
            try { await use(); }
            finally {
                context.off('page', track);
                for (const page of context.pages()) page.off('pageerror', record);
                playwright.expect(errors, 'Uncaught application errors').toEqual([]);
            }
        }, {auto: true}],
        context: async ({context, baseURL}, use, testInfo) => {
            const run = JSON.parse(fs.readFileSync('coverage/run.json'));
            await context.addInitScript(disablePageTransitions);
            await context.addCookies([{name: 'application_coverage', value: run.id,
                domain: new URL(baseURL).hostname, path: '/', sameSite: 'Lax', httpOnly: true, secure: true}]);
            const snapshots = new Map();
            const binding = '__phplensJS' + randomUUID().replaceAll('-', '');
            await context.exposeBinding(binding, (_source, snapshot) => snapshots.set(snapshot.id, snapshot.coverage));
            await context.addInitScript(({binding}) => {
                const id = crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
                const publish = () => window[binding]({id, coverage: window.__coverage__ || {}});
                window[binding + '_flush'] = publish;
                setInterval(() => publish().catch(() => {}), 250);
                addEventListener('pagehide', () => publish().catch(() => {}));
            }, {binding});
            // A failed page.close() flush can precede a successful final flush.
            let flushFailed = false;
            const flush = async page => {
                for (const frame of page.frames()) {
                    try { await frame.evaluate(key => window[key]?.(), binding + '_flush'); }
                    catch (error) {
                        if (/closed|detached|destroyed|navigation/i.test(error.message)) continue;
                        flushFailed = true;
                        throw error;
                    }
                }
            };
            const closeMethods = new Map();
            const track = page => {
                const close = page.close;
                closeMethods.set(page, close);
                page.close = async function (...args) { await flush(page); return close.apply(this, args); };
            };
            context.on('page', track);
            for (const page of context.pages()) track(page);
            try { await use(context); }
            finally {
                context.off('page', track);
                for (const [page, close] of closeMethods) page.close = close;
                for (const page of context.pages()) await flush(page);
                const coverage = createCoverageMap({});
                for (const snapshot of snapshots.values()) coverage.merge(snapshot);
                fs.mkdirSync('.nyc_output', {recursive: true});
                fs.writeFileSync(`.nyc_output/playwright-${randomUUID()}.json`, JSON.stringify(coverage));
                if (!flushFailed) testInfo.annotations.push({type: 'phplens-coverage-collected'});
            }
        }
    });
}
module.exports = {withCoverage, test: withCoverage(), expect: playwright.expect};
