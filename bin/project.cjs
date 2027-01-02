/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {readConfig: readCoverageConfig} = require('@magelens/core/coverage-command/v1');

// Runner configurations and ./bin/run-coverage share these discovery rules.
function specPatterns(runner = 'cypress') {
    return require('./test-suites.cjs').patterns(runner);
}

function isCoverageExcluded(file) {
    return require('./platforms/shopware.cjs').excludedSource(file, {includeSupport: false});
}

module.exports = {specPatterns, isCoverageExcluded, readCoverageConfig};
