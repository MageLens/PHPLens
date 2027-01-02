/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const pages = [];
require('@magelens/core/coverage-command/v1').runBrowser('playwright', {
    policy: require('./test-suites.cjs').policy,
    warmup: {
        async onReady(page) {
            pages.push({page: page.url(), javascriptFiles: await page.evaluate(() => Object.keys(window.__coverage__ || {}))});
        },
        evidence: () => ({pages})
    }
});
