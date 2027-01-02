/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {domainContract} = require('@magelens/core/compose-project/v1/contract');
const path = require('node:path');

domainContract(path.resolve(__dirname, '../bin/compose-project'), 'shopware.test');
