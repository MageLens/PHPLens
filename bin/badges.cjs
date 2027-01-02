/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {createBadges} = require('@magelens/core/shared-coverage/v1');
const path = require('node:path');
const icons = {
    php: {file: 'php', color: '#a3a7d5', label: 'PHP lines'},
    js: {file: 'javascript', color: '#f7df1e', label: 'JavaScript statements'},
    templates: {file: 'html5', color: '#e34f26', label: 'Template executable lines'},
    twig: {file: 'html5', color: '#e34f26', label: 'Twig lines'},
    cypress: {file: 'cypress', color: '#69d3a7', label: 'Cypress'},
    playwright: {text: 'PW', color: '#69d3a7', label: 'Playwright'}
};

const badges = createBadges({icons, directory: path.join(__dirname, '../assets/badge-icons'), denominator: 'all'});
module.exports = {...badges, cypressBadge: badges.suiteBadge};
