/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {browserInputs, mergeCoverage} = require('@magelens/core/istanbul-coverage/v1');
const {createContext} = require('istanbul-lib-report');
const reports = require('istanbul-reports');
const {javascriptExclusions, sourcePath} = require('./javascript-scope.cjs');
const run = JSON.parse(fs.readFileSync('coverage/run.json'));
const scope = JSON.parse(fs.readFileSync('coverage/javascript-scope.json'));
// Match the source-relative paths used during preparation, even under a checkout like /var/build.
const isExcluded = javascriptExclusions(run.testFiles, scope.excluded);
const maps = mergeCoverage({
    runId: run.id, scope, baseline: JSON.parse(fs.readFileSync('.runtime/js-baseline.json')),
    inputs: browserInputs(run.runner || 'cypress'),
    isExcluded: file => isExcluded(sourcePath(file))
});
fs.mkdirSync('.nyc_output', {recursive: true});
fs.writeFileSync('.nyc_output/out.json', JSON.stringify(maps.all));
const groups = {};
for (const [group, coverageMap] of Object.entries(maps)) {
    const dir = group === 'all' ? 'coverage/js' : `coverage/js-${group}`;
    const context = createContext({dir, coverageMap, sourceFinder: file => fs.readFileSync(file, 'utf8')});
    const reporters = ['json', 'json-summary', ...(group === 'all' ? ['text-summary'] : [])];
    if (run.platform !== 'shopware') reporters.unshift('html');
    for (const reporter of reporters) reports.create(reporter).execute(context);
    groups[group] = coverageMap.getCoverageSummary().toJSON();
}
fs.writeFileSync('coverage/javascript-summary.json', JSON.stringify({run: run.id, metric: 'statements', groups,
    excluded: scope.excluded, unsupported: scope.unsupported || []}, null, 2));
