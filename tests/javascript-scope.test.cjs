/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {scopeContract} = require('@magelens/core/istanbul-coverage/v1/contract');
const {createJavascriptScope} = require('../bin/javascript-scope.cjs');

scopeContract(createJavascriptScope, {
    unvisited: 'assets/Setup/unvisited.js',
    original: 'assets/tailwind/library.js',
    minified: 'assets/tailwind/library.min.js',
    excluded: 'assets/tailwind/dist/config.js',
    example: 'app/code/A/example.js'
});
