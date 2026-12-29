/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const path = require('node:path');
const {createScope} = require('@magelens/core/istanbul-coverage/v1');
const {isCoverageExcluded, readCoverageConfig} = require('./project.cjs');

function sourcePath(file) {
    return path.relative('src', file.replaceAll('\\', '/')).replaceAll(path.sep, '/');
}

// Keep exact spec paths even when their directories are outside the source inventory.
function javascriptExclusions(testFiles, excluded = []) {
    const paths = new Set(excluded.map(entry => entry.path));
    for (const file of testFiles) paths.add(sourcePath(file));
    return file => paths.has(file) || isCoverageExcluded(file);
}

function createJavascriptScope(sourceFiles, config = readCoverageConfig().javascript || {}, testFiles = []) {
    const files = sourceFiles.filter(file => /\.[cm]?[jt]s$/.test(file) && !/\.d\.[cm]?ts$/.test(file)).map(sourcePath);
    const isExcluded = javascriptExclusions(testFiles);
    return createScope(files, config, {
        sourceRoot: 'src',
        exclusion: (file, configured) => configured ?? (isExcluded(file) ? {path: file, reason: 'Test or generated source.'} : null)
    });
}

module.exports = {createJavascriptScope, javascriptExclusions, sourcePath};
