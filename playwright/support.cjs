/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {browserIdentityFixture, observeApplicationErrors, withPlaywrightCoverage} = require('@magelens/core/browser-suite/v1');
const playwright = require('@playwright/test');

function withCoverage(base = playwright.test) {
    return base.extend({
        browserIdentity: browserIdentityFixture('phplens-browser'),
        applicationErrors: [async ({context}, use, testInfo) => {
            await observeApplicationErrors(context, use, playwright.expect,
                () => testInfo.annotations.push({type: 'phplens-application-error'}));
        }, {auto: true}],
        context: async ({context, baseURL}, use, testInfo) => {
            await withPlaywrightCoverage(context, baseURL, use, {
                onCollected(_coverage, {flushFailed}) {
                    if (!flushFailed) testInfo.annotations.push({type: 'phplens-coverage-collected'});
                }
            });
        }
    });
}
module.exports = {withCoverage, test: withCoverage(), expect: playwright.expect};
