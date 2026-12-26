/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {installCypressWarmup, pendingModules} = require('@magelens/core/browser-suite/v1/browser');

installCypressWarmup({
    inspect(win) {
        return {pendingModules: pendingModules(win)};
    },
    checkReady(state) {
        expect(state.pendingModules, 'RequireJS components and templates resolved').to.deep.equal([]);
    },
    onReady(current) {
        return cy.task('warmup:page', {
            page: current.location.href, javascriptFiles: Object.keys(current.__coverage__ || {})
        }, {log: false});
    }
});
