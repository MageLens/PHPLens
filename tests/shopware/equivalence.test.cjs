/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {writeEquivalence} = require('./equivalence.cjs');

const verifyOpenBlogware = path.join(__dirname, 'verify-openblogware.cjs');
const compareCoverage = path.join(__dirname, 'compare-coverage.cjs');

const prefix = 'custom/plugins/WerklOpenBlogware/src/Resources/views/storefront/';
const listing = prefix + 'component/blog/listing.html.twig';
const card = prefix + 'component/blog/card/box.html.twig';
const detail = prefix + 'element/cms-element-blog-detail.html.twig';

function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function createOpenBlogwareReport(directory, {runner, scenario, pathPrefix, hitMultiplier = 1, hitsOverride}) {
    const runId = `${runner}-${scenario || 'combined'}`;
    const cardHits = scenario === 'baseline' ? [50] : [50, 60];
    const detailHits = scenario === 'pagination' ? [] : [42, 73];
    const twigHits = hitsOverride || {
        [listing]: [39],
        [card]: cardHits,
        [detail]: detailHits,
    };
    fs.mkdirSync(directory, {recursive: true});
    fs.writeFileSync(path.join(directory, '.published'), `${runId}\n`);
    writeJson(path.join(directory, 'run.json'), {
        id: runId,
        runner,
        ...(scenario ? {scenario} : {}),
        twigSources: [listing, card, detail],
        sources: {
            [`src/${detail}`]: 'hash-detail',
            [`src/${listing}`]: 'hash-listing',
            [`src/${card}`]: 'hash-card',
        },
    });
    writeJson(path.join(directory, 'raw/php', runId, 'request-1.twig.json'), {
        run: runId,
        hits: twigHits,
    });
    writeJson(path.join(directory, 'twig/coverage-summary.json'), {
        run: runId,
        files: {
            [listing]: {39: 1},
            [card]: {50: 1, 60: Number(scenario !== 'baseline')},
            [detail]: {42: Number(scenario !== 'pagination'), 73: Number(scenario !== 'pagination')},
        },
        blocks: {
            [listing]: {'b1': {name: 'blog_listing', line: 1, column: 1, covered: 1}},
        },
        diagnostics: [],
    });
    writeJson(path.join(directory, 'php/line-coverage.json'), {
        [`${pathPrefix}custom/plugins/WerklOpenBlogware/src/Blog.php`]: {10: 1, 11: 0},
    });
    writeJson(path.join(directory, 'js/coverage-final.json'), {
        [`${pathPrefix}custom/plugins/WerklOpenBlogware/src/Resources/app/storefront/src/main.js`]: {
            statementMap: {0: {start: {line: 1, column: 0}, end: {line: 1, column: 10}}},
            fnMap: {0: {name: 'init', line: 1}},
            branchMap: {0: {type: 'if', line: 1}},
            s: {0: 2 * hitMultiplier, 1: 0},
            f: {0: 3 * hitMultiplier},
            b: {0: [4 * hitMultiplier, 0]},
        },
    });
}

test('verify-openblogware writes equivalence.json and satisfies compare-coverage across all installations', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-equivalence-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));

    const runners = [
        {runner: 'cypress', pathPrefix: '/workspace/src/', hitMultiplier: 1},
        {runner: 'playwright', pathPrefix: '/var/www/html/', hitMultiplier: 5},
    ];
    const openBlogwareCases = [
        ['demo', undefined],
        ['reinstall', undefined],
        ['baseline', 'baseline'],
        ['pagination', 'pagination'],
    ];

    for (const {runner, pathPrefix, hitMultiplier} of runners) {
        for (const [installation, scenario] of openBlogwareCases) {
            const dir = path.join(root, runner, installation);
            createOpenBlogwareReport(dir, {runner, scenario, pathPrefix, hitMultiplier});
            const args = [verifyOpenBlogware, dir, ...(scenario ? [scenario] : [])];
            const result = spawnSync(process.execPath, args, {encoding: 'utf8'});
            assert.equal(result.status, 0, result.stderr);
            const equivalence = JSON.parse(fs.readFileSync(path.join(dir, 'equivalence.json'), 'utf8'));
            assert.deepEqual(Object.keys(equivalence.php), ['custom/plugins/WerklOpenBlogware/src/Blog.php']);
            assert.deepEqual(equivalence.js['custom/plugins/WerklOpenBlogware/src/Resources/app/storefront/src/main.js'].s, {0: 1, 1: 0});
            assert.deepEqual(equivalence.js['custom/plugins/WerklOpenBlogware/src/Resources/app/storefront/src/main.js'].f, {0: 1});
            assert.deepEqual(equivalence.js['custom/plugins/WerklOpenBlogware/src/Resources/app/storefront/src/main.js'].b, {0: [1, 0]});
            assert.deepEqual(Object.keys(equivalence.sources), [card, listing, detail].sort());
        }
        for (const installation of ['rerun', 'fresh', 'adopted', 'restored']) {
            const dir = path.join(root, runner, installation);
            createOpenBlogwareReport(dir, {runner, pathPrefix, hitMultiplier});
            writeEquivalence(dir);
        }
    }

    const compare = spawnSync(process.execPath, [compareCoverage, root], {encoding: 'utf8'});
    assert.equal(compare.status, 0, compare.stderr);

    // Semantic mismatch in a demo scenario must still fail compare-coverage.
    const paginationEqPath = path.join(root, 'playwright', 'pagination', 'equivalence.json');
    const mismatched = JSON.parse(fs.readFileSync(paginationEqPath, 'utf8'));
    mismatched.twig[detail][42] = 1;
    fs.writeFileSync(paginationEqPath, JSON.stringify(mismatched, null, 2));
    const failedCompare = spawnSync(process.execPath, [compareCoverage, root], {encoding: 'utf8'});
    assert.notEqual(failedCompare.status, 0);
    assert.match(failedCompare.stderr, /pagination/);
});

test('verify-openblogware preserves fixture-specific scenario assertions before writing equivalence.json', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-openblogware-assert-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));

    const dir = path.join(root, 'baseline');
    createOpenBlogwareReport(dir, {
        runner: 'cypress',
        scenario: 'baseline',
        pathPrefix: '/source/',
        hitsOverride: {[listing]: [39], [card]: [50, 60], [detail]: [42, 73]},
    });
    const result = spawnSync(process.execPath, [verifyOpenBlogware, dir, 'baseline'], {encoding: 'utf8'});
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Unexpected page-two teaser coverage/);
    assert.equal(fs.existsSync(path.join(dir, 'equivalence.json')), false);

    const paginationDir = path.join(root, 'pagination');
    createOpenBlogwareReport(paginationDir, {
        runner: 'playwright',
        scenario: 'pagination',
        pathPrefix: '/source/',
        hitsOverride: {[listing]: [39], [card]: [50, 60], [detail]: [42]},
    });
    const paginationResult = spawnSync(process.execPath, [verifyOpenBlogware, paginationDir, 'pagination'], {encoding: 'utf8'});
    assert.notEqual(paginationResult.status, 0);
    assert.match(paginationResult.stderr, /Unexpected post title coverage/);
    assert.equal(fs.existsSync(path.join(paginationDir, 'equivalence.json')), false);
});
