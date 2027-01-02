/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {defaultProject} = require('@magelens/core/compose-project/v1/contract');
const {workspace} = require('../compose-workspace.cjs');

defaultProject(workspace, 'shopware');
