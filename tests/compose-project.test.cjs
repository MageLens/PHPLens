/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {projectContract, runnerContract} = require('@magelens/core/compose-project/v1/contract');
const {workspace} = require('./compose-workspace.cjs');

projectContract(workspace, {
    defaultName: 'shopware', missingValue: '--runner=playwright', invalidName: /Usage: \.\/install\.sh|Invalid Compose project name/,
    legacy: {'.runtime/installed': '6.7.16.1\n'}, extraForeign: [['bin/start', []]], probe: 'bin/test-suites.cjs'
});
runnerContract(workspace, (f, runner) => f.write('.runtime/runner', runner + '\n'));
