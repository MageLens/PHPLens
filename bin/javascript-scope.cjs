/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {createSourceScope, sourcePath} = require('@magelens/core/istanbul-coverage/v1');
const {isCoverageExcluded, readCoverageConfig} = require('./project.cjs');

// Keep exact spec paths even when their directories are outside the source inventory.
function javascriptExclusions(testFiles, excluded = []) {
    const paths = new Set(excluded.map(entry => entry.path));
    for (const file of testFiles) paths.add(sourcePath(file));
    return file => paths.has(file) || isCoverageExcluded(file);
}

function createJavascriptScope(sourceFiles, config = readCoverageConfig().javascript || {}, testFiles = []) {
    return createSourceScope(sourceFiles, config, {
        accept: file => /\.[cm]?[jt]s$/.test(file) && !/\.d\.[cm]?ts$/.test(file),
        exclude: javascriptExclusions(testFiles), configuredFirst: true, reason: 'Test or generated source.'
    });
}

module.exports = {createJavascriptScope, javascriptExclusions, sourcePath};
