/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {disablePageTransitions, installCypressCoverage, setCoverageCookies} = require('@magelens/core/browser-suite/v1/browser');

installCypressCoverage();
Cypress.on('window:before:load', disablePageTransitions);
beforeEach(() => setCoverageCookies());
