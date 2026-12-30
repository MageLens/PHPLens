/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {isCoverageExcluded} = require('../bin/project.cjs');

const contract = require('@magelens/core/coverage-command/v1/contract');
contract.registerWarmupTests();

test('Shopware coverage exclusions match whole directory names across file types and path separators', () => {
    contract.assertSourcePaths(isCoverageExcluded, {
        excluded: ['Test/fixture.php', 'tests/fixture.php', 'Tests/fixture.js', 'test/helper.ts',
            'plugins/Acme/Blog/Test/Unit/example.js', 'plugins/Acme/Blog/dist/example.js',
            'themes/Acme/Shop/Test/example.twig', 'plugins/Acme/Blog/node_modules/package/index.js',
            'assets/build/config.js', 'C:\\project\\src\\plugins\\Acme\\Blog\\Test\\fixture.php'],
        included: ['plugins/Acme/Blog/Test.php', 'plugins/Acme/Blog/Setup.php',
            'plugins/Acme/Blog/TestHelper/example.js', 'plugins/Acme/Blog/SetupTools/example.html',
            'assets/Setup/feature.ts', 'assets/tailwind/feature.js', 'assets\\Setup\\feature.ts']
    });
});

test('Playwright specs and support code cannot inflate application coverage', () => {
    for (const file of ['plugins/Client/tests/e2e/playwright/cart.spec.js', 'plugins/Client/assets/cart.spec.ts',
        'plugins/Client/assets/cart.cy.js', 'plugins/Client/assets/playwright/support.js', 'plugins/Client/assets/cypress/support.js']) {
        assert.equal(isCoverageExcluded(file), true, file);
    }
    assert.equal(isCoverageExcluded('plugins/Client/assets/cart.js'), false);
});
