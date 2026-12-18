/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
// Documentation and release history may still describe the MageLens origin.
const history = /^(?:docs\/|LICENSES\/)|\.md$|\.license$/;
const magentoRuntime = /Magento\\|app\/bootstrap\.php|app\/etc\/(?:config|env)\.php|bin\/magento\b|vendor\/(?:magento|mage-os)\/|docker-magento|markshust|hyva|data-mage-init|x-magento-init/i;

test('maintained code and configuration no longer depend on Magento packages, images or bootstrap', () => {
    const files = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'}).split('\0')
        .filter(file => file && !history.test(file) && file !== 'tests/magento-runtime.test.cjs'
            && fs.existsSync(path.join(root, file)));
    const offenders = files.flatMap(file => fs.readFileSync(path.join(root, file), 'utf8').split('\n')
        .flatMap((line, index) => magentoRuntime.test(line) ? [`${file}:${index + 1}: ${line.trim().slice(0, 120)}`] : []));
    assert.deepEqual(offenders, []);
});
