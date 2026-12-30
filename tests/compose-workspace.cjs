/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createWorkspace, installedProject} = require('@magelens/core/compose-project/v1/contract');

// Stop at the scaffold after the installer has persisted its settings.
function dockerRun(args) {
    if (args.at(-1) === '/tools/latest-version.php') console.log('6.7.16.1');
    else if (args.at(-1) === '--version') console.log('shopware-cli version 0.20.0');
    else process.exit(29);
    process.exit(0);
}

const workspace = createWorkspace({
    source: path.resolve(__dirname, '..'), adapter: __filename, runnerVariable: 'PHPLENS_RUNNER',
    environment: {MAGELENS_RUNNER: ''},
    // Include all coverage_fingerprint inputs so the command reaches Compose.
    files: ['bin/start', 'bin/install-coverage', 'package.json', 'package-lock.json', 'compose.coverage.yaml', 'docker/shopware'],
    configure(f) {
        f.coverageFingerprint = () => {
            const result = f.run('-c', ['source bin/common; coverage_fingerprint']);
            assert.equal(result.status, 0, result.stderr);
            return result.stdout.trim();
        };
        f.installed = (runner = 'cypress', probe = false) => {
            for (const file of ['composer.json', 'composer.lock', 'bin/console', 'public/index.php']) {
                fs.mkdirSync(path.dirname(path.join(f.root, 'src', file)), {recursive: true});
                f.write(`src/${file}`, '');
            }
            installedProject(f, '6.7.16.1', runner);
            if (probe) f.write('.runtime/runner', runner + '\n');
            f.write('.runtime/coverage-build', `${runner} ${f.coverageFingerprint()}\n`);
        };
    }
});

module.exports = {workspace, dockerRun};
