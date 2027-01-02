/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

require('@magelens/core/coverage-command/v1').runBrowser('cypress', {policy: require('./test-suites.cjs').policy});
