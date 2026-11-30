// Copyright (c)  MageLens
// SPDX-License-Identifier: Elastic-2.0
// License: see LICENSE in the repository root.

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {isCoverageExcluded, warmupPaths} = require('../../bin/project.cjs');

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

test('coverage exclusions match whole directory names across file types and path separators', () => {
    for (const file of ['Test/fixture.php', 'Setup/Patch/Data/Example.php',
        'app/code/Acme/Blog/Test/Unit/example.js', 'app/code/Acme/Blog/Setup/example.html',
        'app/design/frontend/Acme/shop/Test/example.phtml', 'app/design/adminhtml/Acme/admin/Setup/example.js',
        'C:\\project\\src\\app\\code\\Acme\\Blog\\Test\\fixture.php']) {
        assert.equal(isCoverageExcluded(file), true, file);
    }
    for (const file of ['app/code/Acme/Blog/Test.php', 'app/code/Acme/Blog/Setup.php',
        'app/code/Acme/Blog/TestHelper/example.js', 'app/code/Acme/Blog/SetupTools/example.html']) {
        assert.equal(isCoverageExcluded(file), false, file);
    }
});

test('Playwright specs and support code cannot inflate application coverage', () => {
    for (const file of ['custom/plugins/Client/tests/e2e/playwright/cart.spec.js', 'custom/plugins/Client/src/Resources/app/storefront/src/cart.spec.ts',
        'custom/plugins/Client/src/Resources/app/storefront/src/playwright/support.js']) {
        assert.equal(isCoverageExcluded(file), true, file);
    }
    assert.equal(isCoverageExcluded('custom/plugins/Client/src/Resources/app/storefront/src/cart.js'), false);
});
