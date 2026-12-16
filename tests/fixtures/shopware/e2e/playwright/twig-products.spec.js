/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test, expect} = require('../../../../playwright/support.cjs');

const scenarios = [
    ['/coverage-probe/single', 'Featured products', ['<Lamp>', 'First product']],
    ['/coverage-probe/large', 'Featured products', ['<Lamp>', 'First product', 'Desk & Chair', 'Additional product', 'Shelf', 'Additional product']],
    ['/coverage-probe', 'Featured products', ['<Lamp>', 'First product', 'Desk & Chair', 'Additional product']],
    ['/coverage-probe/regular', 'Regular products', ['<Lamp>', 'First product', 'Desk & Chair', 'Additional product']],
    ['/coverage-probe/child-only', 'No products', ['Empty catalog']],
];

for (const [url, heading, items] of scenarios) {
    test(`renders the Twig catalog at ${url}`, async ({page}) => {
        await page.goto(url);
        await expect(page.locator('#twig-products h2')).toHaveText(heading);
        await expect(page.locator('#twig-products li')).toHaveText(items);
        if (url.endsWith('/large')) {
            await expect(page.locator('#twig-products')).toContainText('Large catalog');
        } else {
            await expect(page.locator('#twig-products')).not.toContainText('Large catalog');
        }
    });
}

const tagOutput = {
    trait: 'Shared block',
    import: 'Import macro',
    from: 'From macro',
    block: 'Shared block',
    embed: 'Embed with Shared block',
    fallback: 'Resolved partial',
    'sw-include-tag': 'Resolved partial',
    'sw-include-function': 'Resolved partial',
    multiline: '<TWIG>',
};

test('renders Shopware tag variants, fallback and multiline Twig', async ({page}) => {
    await page.goto('/coverage-probe/tags');
    for (const [id, text] of Object.entries(tagOutput)) {
        await expect(page.locator('#twig-' + id)).toHaveText(text);
    }
});
