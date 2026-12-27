/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');

function readCoverageConfig() {
    return fs.existsSync('coverage.config.json') ? JSON.parse(fs.readFileSync('coverage.config.json', 'utf8')) : {};
}

// Runner configurations and ./bin/run-coverage share these discovery rules.
function specPatterns(runner = 'cypress') {
    return require('./test-suites.cjs').patterns(runner);
}

function isCoverageExcluded(file) {
    const normalized = file.replaceAll('\\', '/');
    // Runner helpers remain available for validation of explicit JavaScript exclusions.
    return require('./platforms/shopware.cjs').excludedSource(normalized)
        || /(?:^|\/)(?:cypress|playwright)\/.*\.[cm]?[jt]sx?$/.test(normalized);
}

module.exports = {specPatterns, isCoverageExcluded, readCoverageConfig};
