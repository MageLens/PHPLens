/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {installCypressWarmup} = require('@magelens/core/browser-suite/v1/browser');

installCypressWarmup({
    requireModules: true,
    onReady(current) {
        return cy.task('warmup:page', {
            page: current.location.href, javascriptFiles: Object.keys(current.__coverage__ || {})
        }, {log: false});
    }
});
