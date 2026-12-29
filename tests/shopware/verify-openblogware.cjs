/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {writeEquivalence} = require('./equivalence.cjs');

const directory = process.argv[2] || 'coverage';
const read = file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
const run = read('run.json');
assert.equal(fs.readFileSync(path.join(directory, '.published'), 'utf8').trim(), run.id);

const scenario = process.argv[3];
assert.equal(run.scenario, scenario, 'Unexpected demo scenario');
const prefix = 'custom/plugins/WerklOpenBlogware/src/Resources/views/storefront/';
const listing = prefix + 'component/blog/listing.html.twig';
const card = prefix + 'component/blog/card/box.html.twig';
const detail = prefix + 'element/cms-element-blog-detail.html.twig';
const raw = path.join('raw/php', run.id);
const evidence = fs.readdirSync(path.join(directory, raw))
    .filter(file => file.endsWith('.twig.json'))
    .map(file => read(path.join(raw, file)));
const hit = (file, line) => evidence.some(entry => entry.run === run.id && entry.hits[file]?.includes(line));

for (const file of [listing, card, detail]) {
    assert.ok(run.twigSources.includes(file), file + ' is missing from Twig scope');
}
assert.ok(hit(listing, 39), 'Blog listing did not render its post cards');
assert.ok(hit(card, 50), 'Blog card title was not rendered');
assert.equal(hit(card, 60), scenario !== 'baseline', 'Unexpected page-two teaser coverage');
assert.equal(hit(detail, 42), scenario !== 'pagination', 'Unexpected post title coverage');
assert.equal(hit(detail, 73), scenario !== 'pagination', 'Unexpected post body coverage');
writeEquivalence(directory);
console.log(`${run.runner} ${scenario || 'combined'} report verified (${run.id}).`);
