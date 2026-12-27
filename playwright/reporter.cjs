/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {playwrightResults} = require('@magelens/core/browser-suite/v1');

// Playwright can accept a fixture failure under test.fail() or after a retry.
function publicationError(tests) {
    for (const test of tests) {
        for (const attempt of test.results) {
            const annotations = attempt.annotations ?? [];
            if (annotations.some(item => item.type === 'phplens-application-error')) {
                return `Uncaught application errors in "${test.title}" prevent coverage publication.`;
            }
            if (attempt.status !== 'skipped' && !annotations.some(item => item.type === 'phplens-coverage-collected')) {
                return `Incomplete coverage collection in "${test.title}" prevents coverage publication.`;
            }
        }
        if (test.results.at(-1)?.status === 'skipped') return 'A skipped final attempt prevents coverage publication.';
    }
}

class CoverageReporter {
    onBegin(_config, suite) { this.tests = suite.allTests(); }
    onEnd(result) {
        const run = JSON.parse(fs.readFileSync('coverage/run.json'));
        const tests = this.tests || [];
        const report = playwrightResults(run.id, result.status, tests, {annotation: 'phplens-browser', useOutcome: true});
        report.message = publicationError(tests);
        if (report.message && report.status === 'passed') report.status = 'failed';
        fs.writeFileSync('coverage/playwright-results.json', JSON.stringify(report, null, 2));
        if (report.message) {
            console.error(report.message);
            return {status: report.status};
        }
    }
}
module.exports = CoverageReporter;
