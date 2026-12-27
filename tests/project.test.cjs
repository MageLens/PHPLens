/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const {warmupPaths} = require('@magelens/core/browser-suite/v1');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {isCoverageExcluded} = require('../bin/project.cjs');

test('warm-up visits the homepage and each fixture page once, without assuming an Admin path', () => {
    assert.deepEqual(warmupPaths({}), ['/']);
    assert.deepEqual(warmupPaths({Blog: {warmupPaths: ['/custom-admin/', '/']},
        Catalog: {warmupPaths: ['/custom-admin/', '/catalog/']}, Other: {id: 1}}),
    ['/', '/custom-admin/', '/catalog/']);
});

test('warm-up rejects malformed lists and paths outside the application origin', () => {
    for (const paths of ['/admin/', [null], [42], ['https://outside.test/'], ['//outside.test/'],
        ['/\\outside.test/'], ['/admin/\n'], ['admin/']]) {
        assert.throws(() => warmupPaths({Blog: {warmupPaths: paths}}), /warmupPaths/);
    }
});

test('Shopware coverage exclusions match whole directory names across file types and path separators', () => {
    for (const file of ['Test/fixture.php', 'tests/fixture.php', 'Tests/fixture.js', 'test/helper.ts',
        'plugins/Acme/Blog/Test/Unit/example.js', 'plugins/Acme/Blog/dist/example.js',
        'themes/Acme/Shop/Test/example.twig', 'plugins/Acme/Blog/node_modules/package/index.js',
        'assets/build/config.js', 'C:\\project\\src\\plugins\\Acme\\Blog\\Test\\fixture.php']) {
        assert.equal(isCoverageExcluded(file), true, file);
    }
    for (const file of ['plugins/Acme/Blog/Test.php', 'plugins/Acme/Blog/Setup.php',
        'plugins/Acme/Blog/TestHelper/example.js', 'plugins/Acme/Blog/SetupTools/example.html',
        'assets/Setup/feature.ts', 'assets/tailwind/feature.js', 'assets\\Setup\\feature.ts']) {
        assert.equal(isCoverageExcluded(file), false, file);
    }
});

test('Playwright specs and support code cannot inflate application coverage', () => {
    for (const file of ['plugins/Client/tests/e2e/playwright/cart.spec.js', 'plugins/Client/assets/cart.spec.ts',
        'plugins/Client/assets/cart.cy.js', 'plugins/Client/assets/playwright/support.js', 'plugins/Client/assets/cypress/support.js']) {
        assert.equal(isCoverageExcluded(file), true, file);
    }
    assert.equal(isCoverageExcluded('plugins/Client/assets/cart.js'), false);
});
