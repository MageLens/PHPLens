/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');

function readCoverageConfig() {
    return fs.existsSync('coverage.config.json') ? JSON.parse(fs.readFileSync('coverage.config.json', 'utf8')) : {};
}

function warmupPaths(fixtures) {
    const paths = ['/'];
    for (const fixture of Object.values(fixtures)) {
        const extra = fixture?.warmupPaths ?? [];
        if (!Array.isArray(extra)) throw new Error('Fixture warmupPaths must be an array of application paths');
        for (const value of extra) {
            if (typeof value !== 'string' || !/^\/(?!\/)[^\\\s]*$/.test(value)) {
                throw new Error('Fixture warmupPaths must contain paths on the application origin');
            }
            paths.push(value);
        }
    }
    return [...new Set(paths)];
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

module.exports = {specPatterns, isCoverageExcluded, readCoverageConfig, warmupPaths};
