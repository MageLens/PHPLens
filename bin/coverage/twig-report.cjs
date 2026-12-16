/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {twigEvidence} = require('./twig-evidence.cjs');

const run = JSON.parse(fs.readFileSync('coverage/run.json', 'utf8'));
const {summary} = twigEvidence(run);
fs.mkdirSync('coverage/twig', {recursive: true});
fs.writeFileSync('coverage/twig/coverage-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log('Twig: ' + summary.covered + '/' + summary.total + ' lines (' + summary.percent.toFixed(2) + '%)');
