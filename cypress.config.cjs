/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {defineConfig} = require('cypress');
const {specPatterns} = require('./bin/project.cjs');
const {repositoryExcludes} = require('./bin/test-suites.cjs');
const {cypressConfig} = require('@magelens/core/coverage-command/v1');

module.exports = defineConfig(cypressConfig({
    origin: 'https://shopware.test',
    specPattern: specPatterns(),
    expose: {platform: process.env.PHPLENS_PLATFORM || 'shopware'},
    load: require,
    exclude: repositoryExcludes,
    trackPages: true
}));
