/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {readJson} = require('@magelens/core/shared-coverage/v1/data');
const {reportBrowser} = require('@magelens/core/istanbul-coverage/v1');
const {createContext} = require('istanbul-lib-report');
const reports = require('istanbul-reports');
const {javascriptExclusions, sourcePath} = require('./javascript-scope.cjs');

const run = readJson('coverage/run.json');
reportBrowser(run, {
    createContext, reports, html: run.platform !== 'shopware', unsupported: true,
    exclusions(scope) {
        const isExcluded = javascriptExclusions(run.testFiles, scope.excluded);
        return file => isExcluded(sourcePath(file));
    }
});
