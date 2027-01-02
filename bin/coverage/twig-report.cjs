/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {readJson} = require('@magelens/core/shared-coverage/v1/data');
const {twigEvidence} = require('./twig-evidence.cjs');

const run = readJson('coverage/run.json');
const {summary} = twigEvidence(run);
fs.mkdirSync('coverage/twig', {recursive: true});
fs.writeFileSync('coverage/twig/coverage-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log('Twig: ' + summary.covered + '/' + summary.total + ' lines (' + summary.percent.toFixed(2) + '%)');
