/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const scenarios = [
    ['/coverage-probe/single', 'Featured products', ['<Lamp>', 'First product']],
    ['/coverage-probe/large', 'Featured products', ['<Lamp>', 'First product', 'Desk & Chair', 'Additional product', 'Shelf', 'Additional product']],
    ['/coverage-probe', 'Featured products', ['<Lamp>', 'First product', 'Desk & Chair', 'Additional product']],
    ['/coverage-probe/regular', 'Regular products', ['<Lamp>', 'First product', 'Desk & Chair', 'Additional product']],
    ['/coverage-probe/child-only', 'No products', ['Empty catalog']],
];

for (const [url, heading, items] of scenarios) {
    it(`renders the Twig catalog at ${url}`, () => {
        cy.visit(url);
        cy.get('#twig-products h2').should('have.text', heading);
        cy.get('#twig-products li').should(elements => {
            expect([...elements].map(element => element.textContent)).to.deep.equal(items);
        });
        cy.get('#twig-products').should(url.endsWith('/large') ? 'contain.text' : 'not.contain.text', 'Large catalog');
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

it('renders Shopware tag variants, fallback and multiline Twig', () => {
    cy.visit('/coverage-probe/tags');
    for (const [id, text] of Object.entries(tagOutput)) {
        cy.get('#twig-' + id).should(element => expect(element.text().trim()).to.equal(text));
    }
});
