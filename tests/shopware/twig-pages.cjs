/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');
const {digest} = require('@magelens/core/istanbul-coverage/v1/artifacts');
const {directoryData} = require('@magelens/core/shared-coverage/v1/data');
const assert = require('node:assert/strict');

module.exports = directory => {
    const twig = path.join(directory, 'twig');
    const data = directoryData(fs.readFileSync(path.join(twig, 'index.html'), 'utf8'));
    return file => {
        const name = 'template-' + digest(file) + '.html';
        assert.ok(data.files.some(entry => entry.path === file && entry.href === name),
            'Twig overview is missing the source link for ' + file);
        return fs.readFileSync(path.join(twig, name), 'utf8');
    };
};
