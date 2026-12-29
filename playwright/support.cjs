/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {browserIdentityFixture, observeApplicationErrors, withPlaywrightCoverage} = require('@magelens/core/browser-suite/v1');
const playwright = require('@playwright/test');

function publishPageCoverage(binding) {
    const id = crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
    const publish = () => window[binding]({id, coverage: window.__coverage__ || {}});
    window[binding + '_flush'] = publish;
    setInterval(() => publish().catch(() => {}), 250);
    addEventListener('pagehide', () => publish().catch(() => {}));
}

function withCoverage(base = playwright.test) {
    return base.extend({
        browserIdentity: browserIdentityFixture('phplens-browser'),
        applicationErrors: [async ({context}, use, testInfo) => {
            await observeApplicationErrors(context, use, playwright.expect,
                () => testInfo.annotations.push({type: 'phplens-application-error'}));
        }, {auto: true}],
        context: async ({context, baseURL}, use, testInfo) => {
            await withPlaywrightCoverage(context, baseURL, use, {
                publisher: publishPageCoverage,
                onCollected(_coverage, {flushFailed}) {
                    if (!flushFailed) testInfo.annotations.push({type: 'phplens-coverage-collected'});
                }
            });
        }
    });
}
module.exports = {withCoverage, test: withCoverage(), expect: playwright.expect};
