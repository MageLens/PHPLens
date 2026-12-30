/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {reportBrowser} = require('@magelens/core/istanbul-coverage/v1');
const {createContext} = require('istanbul-lib-report');
const reports = require('istanbul-reports');
const {javascriptExclusions, sourcePath} = require('./javascript-scope.cjs');

const run = JSON.parse(fs.readFileSync('coverage/run.json'));
reportBrowser(run, {
    createContext, reports, html: run.platform !== 'shopware', unsupported: true,
    exclusions(scope) {
        const isExcluded = javascriptExclusions(run.testFiles, scope.excluded);
        return file => isExcluded(sourcePath(file));
    }
});
