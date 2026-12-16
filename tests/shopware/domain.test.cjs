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
const helper = path.resolve(__dirname, '../../bin/application-domain');

test('Shopware installations default to shopware.test', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-domain-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    const file = path.join(directory, '.env');
    fs.writeFileSync(file, '');
    const result = spawnSync('bash', ['-eu', '-c', 'source "$1"; configure_application_domain "$2" ""; printf "%s" "$APPLICATION_DOMAIN"',
        'test', helper, file], {encoding: 'utf8', env: {...process.env, APPLICATION_DOMAIN: ''}});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'shopware.test');
    assert.match(fs.readFileSync(file, 'utf8'), /^APPLICATION_DOMAIN=shopware\.test$/m);
});
