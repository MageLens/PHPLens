/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const path = require('node:path');

function testSource(file) {
    return /(?:^|\/)(?:tests?|Test|Tests)\//.test(file);
}

function excludedSource(file, {includeTests = false} = {}) {
    return (!includeTests && testSource(file)) || /(?:^|\/)(?:node_modules|\.git|dist|build|coverage|var)\//.test(file)
        || /(?:^|\/)Resources\/public\/(?:administration|storefront)(?:\/|$)/.test(file)
        || /\.(?:cy|spec|test)\.[cm]?[jt]sx?$/.test(file);
}

function validateRoots(roots, source, allowed, label) {
    if (!Array.isArray(roots)) throw new Error('Missing Shopware ' + label + ' metadata');
    const unique = [...new Set(roots)].sort();
    for (const root of unique) {
        if (typeof root !== 'string' || !allowed(root)
            || root.split('/').some(part => !part || part === '.' || part === '..')
            || !fs.existsSync(path.join(source, root)) || !fs.statSync(path.join(source, root)).isDirectory()
            || fs.realpathSync(path.join(source, root)) !== path.resolve(source, root)) {
            throw new Error('Invalid Shopware ' + label + ': ' + root);
        }
    }
    return unique.filter(root => !unique.some(other => other !== root && root.startsWith(other + '/')));
}

function project(metadata, source = 'src') {
    if (metadata.platform !== 'shopware') throw new Error('Missing Shopware project metadata');
    const supportedRoot = root => /^(?:src|assets|templates|custom\/(?:plugins|static-plugins|apps)\/[^/]+|vendor\/[^/]+\/[^/]+)(?:\/[^/]+)*$/.test(root);
    const roots = validateRoots(metadata.roots, source, supportedRoot, 'source root');
    const allowedTwigRoot = root => !/^[/.]|[\\:\x00-\x1f]/.test(root)
        && (supportedRoot(root) || !/^(?:custom|vendor|public)(?:\/|$)/.test(root));
    const twigRoots = validateRoots(metadata.twigRoots, source, allowedTwigRoot, 'Twig source root');
    return {...metadata, roots, twigRoots};
}

function javascript(file, options) {
    return !excludedSource(file, options) && !/\.d\.[cm]?ts$/.test(file) && /\.[cm]?[jt]s$/.test(file)
        && (file.startsWith('assets/') || /\/Resources\/app\/(?:storefront|administration)\/src\//.test('/' + file));
}

module.exports = {project, testSource, excludedSource, javascript};
