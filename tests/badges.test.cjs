/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {badge, cypressBadge} = require('../bin/badges.cjs');

test('SVG values derive from the supplied report and invalid metrics are rejected', () => {
    assert.match(badge('php', 37.125), /37\.13%/);
    assert.match(badge('templates', 0), /0\.00%/);
    for (const value of [null, undefined, NaN, Infinity, -1, 101]) {
        assert.throws(() => badge('php', value));
    }
});

test('Cypress badge derives its rate and status from complete test results', () => {
    const results = {totalTests: 8, totalPassed: 8, totalFailed: 0, totalPending: 0, totalSkipped: 0};
    assert.match(cypressBadge(results), /100% \(8\/8\) - Passed/);
    assert.match(cypressBadge({...results, totalPassed: 6, totalFailed: 2}), /75% \(6\/8\) - Failed/);
    assert.match(cypressBadge({...results, totalPassed: 7, totalSkipped: 1}), /87\.5% \(7\/8\) - Incomplete/);
    assert.match(cypressBadge({...results, status: 'failed'}), /Failed/);
    assert.match(cypressBadge({...results, status: 'interrupted'}, 'playwright'), /Failed/);
    assert.throws(() => cypressBadge({...results, tests: []}), /Invalid test result details/);
    assert.throws(() => cypressBadge({...results, totalTests: 9}), /Invalid/);
    assert.throws(() => cypressBadge({...results, totalSkipped: undefined}), /Invalid/);
    assert.throws(() => cypressBadge({...results, totalTests: 0, totalPassed: 0}), /Invalid/);
});
