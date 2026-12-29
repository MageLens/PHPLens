/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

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

module.exports = require('@magelens/core/coverage-command/v1').reporter({annotation: 'phplens-browser', publicationError});
