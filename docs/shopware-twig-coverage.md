<!--
Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
-->

# Demo: see which Twig code ran in Shopware

We added a small product catalog to a Shopware test plugin and ran six Cypress scenarios. Change the data sent to the same Twig template and you can see exactly which lines turn blue. In the first demo, three requests each produce a different heading from the same `if` / `elseif` / `else`.

Each demo shows the Twig code, what the test checks, and what the coverage proves. The **request comparison** images show selected source lines from the saved Cypress requests. Each column uses the hits from one HTTP request. The **combined report** images show the hits merged across the suite. Blue `1` means the line ran, orange `0` means the request did not reach a measured line, and `—` means the line is unmeasured. [Saved Cypress results and raw Twig request evidence](evidence/shopware-twig-demo.json)

## 1. Test every arm of an if / elseif / else

**Twig we added.** The catalog chooses its heading from the featured flag and the product count. [Catalog template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-products.html.twig)

```twig
{% set count = products|length %}
{% if featured and count > 0 %}
    <h2>Featured products</h2>
{% elseif count > 0 %}
    <h2>Regular products</h2>
{% else %}
    <h2>No products</h2>
{% endif %}
```

**Test we ran.** The Cypress spec runs this assertion for each row below. [Controller inputs](../tests/fixtures/shopware/coverage-probe/src/Controller/ProbeController.php) · [Cypress spec](../tests/fixtures/shopware/e2e/cypress/twig-products.cy.js)

```js
cy.visit(url);
cy.get('#twig-products h2').should('have.text', heading);
```

| Request | Input | Heading that the test verified | Heading line that hit |
| --- | --- | --- | --- |
| `/coverage-probe` | Featured, two products | Featured products | 8 |
| `/coverage-probe/regular` | Regular, two products | Regular products | 10 |
| `/coverage-probe/child-only` | Featured, zero products | No products | 12 |

**Why the colors change.** Line 7 is blue in all three columns because every request evaluates the first condition. In the featured request, line 9 is orange because Twig skips `elseif` after the first condition succeeds. In the empty request, line 9 is blue because Twig evaluates it, line 10 stays orange because its body does not run, and the `else` heading on line 12 turns blue.

![Recorded requests showing each of the three conditional bodies covered independently](images/shopware-twig-coverage/twig-demo-conditions.png)

<details>
<summary>See the three headings on the full Shopware pages</summary>

**Featured request**

![Shopware storefront displaying Featured products](images/shopware-twig-coverage/twig-featured-rendered.png)

**Regular request**

![Shopware storefront displaying Regular products](images/shopware-twig-coverage/twig-regular-rendered.png)

**Empty request**

![Shopware storefront displaying No products and Empty catalog](images/shopware-twig-coverage/twig-empty-rendered.png)

</details>

## 2. Run a loop with zero, one and two products

**Twig we added.** The inner condition displays a different marker on the first iteration. The outer `for … else` displays an empty-catalog row when the list is empty. [Catalog template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-products.html.twig)

```twig
{% for product in products %}
    <li>{{ product }}</li>
    {% if loop.first %}
        <li class="twig-first">First product</li>
    {% else %}
        <li class="twig-subsequent">Additional product</li>
    {% endif %}
{% else %}
    <li>Empty catalog</li>
{% endfor %}
```

**Test we ran.** Cypress compared the complete list in order. With zero products it expected only `Empty catalog`. With one it expected `<Lamp>` and `First product`. With two it also expected `Desk & Chair` and `Additional product`. The two product names also exercise HTML escaping. [Cypress spec](../tests/fixtures/shopware/e2e/cypress/twig-products.cy.js)

```js
cy.get('#twig-products li').should(elements => {
    expect([...elements].map(element => element.textContent)).to.deep.equal(items);
});
```

**Why the colors change.** Line 15 is blue even with an empty list because Twig evaluates the loop. Lines 22–23 turn blue only in that request. With one product, line 18 is blue and the subsequent-item body at line 20 is orange. With two products, line 20 turns blue on the second iteration.

![Recorded empty, single-item and two-item requests compared on the loop source](images/shopware-twig-coverage/twig-demo-loops.png)

<details>
<summary>See the single-product output in Shopware</summary>

![Full Shopware page showing one product and the First product marker](images/shopware-twig-coverage/twig-single-rendered.png)

</details>

## 3. Cover a line by adding the three-product test

**Twig in the fixture.** The first suite exercised the product loop and evaluated this condition with zero or two products. [Catalog template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-products.html.twig)

```twig
{% if count > 2 %}
    <p>Large catalog</p>
{% endif %}
```

**Test we added.** The new route supplies `['<Lamp>', 'Desk & Chair', 'Shelf']`. The browser test checks all three names and their iteration markers, then checks the message. The other catalog tests check that the message is absent. [Fixture controller](../tests/fixtures/shopware/coverage-probe/src/Controller/ProbeController.php) · [Cypress spec](../tests/fixtures/shopware/e2e/cypress/twig-products.cy.js)

```js
cy.visit('/coverage-probe/large');
cy.get('#twig-products').should('contain.text', 'Large catalog');
```

**Why the colors change.** Before the new test, line 26 was blue because the condition was evaluated, while line 27 was orange because the catalog never exceeded two products. The three-product request entered the body and turned line 27 blue. The fixture rose from **19/20 to 20/20 measured lines**. Line 16 printed three items on that request and still shows `1` because Hits records whether the line ran.

![Full Shopware page with three products and the Large catalog message](images/shopware-twig-coverage/twig-large-rendered.png)

<details open>
<summary>Compare the combined coverage report before and after the test</summary>

**Before.** Line 27 is orange and shows `0`.

![Combined report before the three-product case, with line 27 uncovered](images/shopware-twig-coverage/twig-catalog-lines.png)

**After.** Line 27 is blue and shows `1`.

![Combined report after the three-product case, with line 27 covered](images/shopware-twig-coverage/twig-catalog-expanded.png)

</details>

## 4. Call an inherited block, then skip the parent

**Twig in the fixture.** The child replaces `base_main_inner` from its plugin parent. Inside that override, it can also run the parent definition by calling `parent()`. [Child template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe.html.twig) · [Parent template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-parent.html.twig)

```twig
{% sw_extends '@CoverageProbe/storefront/probe-parent.html.twig' %}
{% block base_main_inner %}
    {% if not skipParent|default(false) %}
        {{ parent() }}
    {% endif %}
{% endblock %}
```

**Test we ran.** The featured request leaves `skipParent` off. The child-only request sets it to `true`. Chrome showed “Parent block” on the featured page and only the child output on the child-only page. The coverage verifier checks the call-site hit, parent source lines, and the ID of each executed definition. [Coverage verifier](../tests/shopware/verify-twig-products.cjs)

```js
assert.equal(twig.hits[child].includes(13), callsParent, uri + ' parent() call');
assert.deepEqual(twig.hits[parent], callsParent ? [5, 6] : undefined, uri + ' parent source');
```

**Why the colors change.** Both requests enter the child's block at line 5. Only the featured request turns child line 13 and the parent's lines 5–6 blue. In the child-only request, the parent's definition is uncovered even though the child override shares its name.

![Recorded block definitions and parent call-site hits for featured and child-only requests](images/shopware-twig-coverage/twig-demo-parent.png)

<details>
<summary>See the block table in the combined report</summary>

![Combined report showing the covered child override and the unvisited warm-up-only block](images/shopware-twig-coverage/twig-inheritance-blocks.png)

</details>

## 5. Include a partial and fall back when a template is missing

**Twig we exercised.** The catalog page includes a known partial. The Shopware tag page tries a list whose first candidate is deliberately missing. [Child template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe.html.twig) · [Tag template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-tags.html.twig)

```twig
{% include '@CoverageProbe/storefront/probe-partial.html.twig' %}

{% include ['@CoverageProbe/storefront/missing.html.twig',
            '@CoverageProbe/storefront/probe-fallback.html.twig'] %}
```

**Test we ran.** Cypress checks that the fallback wrapper contains “Resolved partial”. The coverage verifier checks the parser's two candidate paths in order and asserts line 4 on the selected source. The catalog request separately records line 4 of the ordinary partial. [Cypress spec](../tests/fixtures/shopware/e2e/cypress/twig-products.cy.js) · [Coverage verifier](../tests/shopware/verify-twig-products.cjs)

```js
cy.get('#twig-fallback').should(element => {
    expect(element.text().trim()).to.equal('Resolved partial');
});
// Check the original file in the recorded request.
assert.deepEqual(twig.hits[fallback], [4]);
```

**Why the colors change.** The include tags on child line 15 and tag-template line 18 appear neutral because they have no line probe. The selected file's rendered output is blue on its own line 4. The screenshot also shows that the variable `sw_include` tag and the `sw_include()` function can reach the same fallback template.

![Recorded hits showing that the included partial owns the covered output line](images/shopware-twig-coverage/twig-demo-includes.png)

<details>
<summary>See the selected fallback template in the original-source report</summary>

![Combined Twig report showing line 4 of the actual fallback template covered](images/shopware-twig-coverage/twig-fallback-source.png)

</details>

## 6. Locate the hit for an expression split across lines

**Twig we added.** The controller passes `<Twig>` as `label`. The filter uppercases it and Twig escapes it when printing it into HTML. [Tag template](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-tags.html.twig)

```twig
<p id="twig-multiline">{{
    label
    |upper
}}</p>
```

**Test we ran.** Cypress checked that the shopper sees the literal text `<TWIG>`. The verifier checked the parser's expression unit at line 26 and the state of lines 26–28 in the generated report. [Cypress spec](../tests/fixtures/shopware/e2e/cypress/twig-products.cy.js) · [Coverage verifier](../tests/shopware/verify-twig-products.cjs)

```js
cy.get('#twig-multiline').should('have.text', '<TWIG>');
```

**Why the colors change.** Line 26 is blue because it opens the print. Lines 27–28 are neutral because they continue the same expression. Line 29 is blue for a different reason: Twig renders the closing `</p>` as text there.

![Recorded multiline expression showing the covered opening line and unmeasured continuation lines](images/shopware-twig-coverage/twig-demo-multiline.png)

## 7. Trace Shopware tags to their original source

**Twig we added.** The tag template imports a trait block and macros, calls a block from another file, embeds a block override, and includes a partial using both tag and function forms. Here are the import and embed excerpts. [Complete tag fixture](../tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-tags.html.twig)

```twig
{% sw_import '@CoverageProbe/storefront/probe-macros.html.twig' as macros %}
{% sw_from '@CoverageProbe/storefront/probe-macros.html.twig' import label as render_label %}
{{ macros.label('Import') }}
{{ render_label('From') }}

{% sw_embed '@CoverageProbe/storefront/probe-trait.html.twig' %}
    {% block sample %}Embed with {{ parent() }}{% endblock %}
{% end_sw_embed %}
```

**Test we ran.** Cypress visited `/coverage-probe/tags` and asserted nine output values by element ID. The verifier then checked the exact caller lines, original dependency lines, and executed block IDs. [Cypress spec](../tests/fixtures/shopware/e2e/cypress/twig-products.cy.js) · [Coverage verifier](../tests/shopware/verify-twig-products.cjs)

| Construct | Output the browser checked | What the request recorded |
| --- | --- | --- |
| `sw_use` with a block alias | “Shared block” | Caller line 8 and the original trait block at line 4. |
| `sw_import` and `sw_from` | “Import macro” and “From macro” | Caller lines 9–10 and the macro's original output at line 5. |
| `sw_block()` | “Shared block” | Caller line 11 and the original trait block. |
| `sw_embed` and `parent()` | “Embed with Shared block” | The override at line 14 and the trait block at line 4, with distinct IDs. |
| Variable `sw_include` tag and literal `sw_include()` function | “Resolved partial” in each wrapper | The selected partial's line 4. The function's print also hits caller line 24. |

**Why some lines stay neutral.** Import and embed declarations set up the render. The report marks the measured output expressions and block entries, so the declaration at line 6 can stay neutral while the macro output at line 5 in the other file is covered.

![Recorded Shopware tag request showing hits at call sites and in macro and trait definitions](images/shopware-twig-coverage/twig-demo-shopware-tags.png)

<details>
<summary>See the rendered tag output and the original-source report</summary>

![Full Shopware page showing the nine values asserted by the tag test](images/shopware-twig-coverage/twig-tags-rendered.png)

The presentation screenshot wraps the same tag fixture in the Storefront layout. The source report uses the original measured route.

![Combined Twig source report for Shopware tags, includes and the multiline expression](images/shopware-twig-coverage/twig-tag-source.png)

</details>

## Run the demo or use it on your shop

The repository's Shopware acceptance fixture installs the demo plugin and its specs. With those fixtures loaded in a local Cypress test checkout, run the following from the repository root. For your own shop, use its configured Cypress or Playwright suite and follow the printed report URL. [Shopware fixture setup](../tests/shopware/e2e.sh) · [Browser test setup](../README.md#run-browser-tests-with-coverage)

```bash
./bin/run-coverage
node tests/shopware/verify-twig-products.cjs
```

Open **Twig line coverage** at the printed URL or in `coverage/twig/index.html`. PHPLens parses eligible originals to build the baseline, records lines and block IDs from browser requests in a disposable application copy, and merges those hits after excluding warm-up activity. To inspect the parser by itself, pass a template path relative to `src/` to `./bin/parse-twig`. [Parser command](../README.md#parse-a-twig-template)

<details>
<summary>See the combined Twig report overview</summary>

![Combined Twig coverage overview with totals and links to the original templates](images/shopware-twig-coverage/twig-expanded-overview.png)

</details>

The recorded demo passed **6/6 Cypress scenarios** on Shopware 6.7.13.1 with Twig 3.28.0 and published **55/125 lines** and **4/7 block definitions** across 11 eligible templates. The test plugin accounted for **55/59 lines**. The report includes the local shop's unvisited eligible templates. `npm run test:shopware` passed **63/63** checks. The matching Playwright cases are wired into CI. Cross-runner and release qualification are pending for the final candidate. [Playwright spec](../tests/fixtures/shopware/e2e/playwright/twig-products.spec.js) · [Shopware coverage workflow](../.github/workflows/shopware-coverage.yml)
