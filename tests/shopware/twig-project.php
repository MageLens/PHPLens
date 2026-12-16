<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Twig\Loader\ArrayLoader;
use Twig\Loader\ChainLoader;
use Twig\Loader\FilesystemLoader;

require 'vendor/autoload.php';
require '/tools/twig-project.php';

$root = getcwd();
$loader = new FilesystemLoader([], $root);
$loader->addPath('./config', 'AppViews');
$loader->addPath("$root/vendor", 'VendorViews');
$loader->addPath('/tools', 'ExternalViews');
$paths = applicationTwigPaths(new ChainLoader([new ArrayLoader(), $loader]), $root);
if ($paths !== ['config']) {
    throw new RuntimeException('Unexpected application Twig paths: ' . json_encode($paths, JSON_THROW_ON_ERROR));
}

$extensions = [
    'Assigned' => 'custom/plugins/Assigned',
    'Parent' => 'custom/plugins/Parent',
    'Inherited' => 'custom/apps/Inherited',
    'Unused' => 'custom/plugins/Unused',
    'Plugin' => 'custom/plugins/Plugin',
    'App' => 'custom/apps/App',
];
$themes = array_intersect_key($extensions, array_fill_keys(['Assigned', 'Parent', 'Inherited', 'Unused'], true));
$views = [
    'Assigned' => ['@Storefront', '@Plugins', '@Inherited'],
    'Inherited' => ['@Assigned'],
    'Parent' => [],
];
$scope = scopedTwigExtensions($extensions, $themes, ['Assigned', 'Parent'], static fn(string $name) => $views[$name] ?? []);
sort($scope);
$expected = ['custom/apps/App', 'custom/apps/Inherited', 'custom/plugins/Assigned', 'custom/plugins/Parent', 'custom/plugins/Plugin'];
if ($scope !== $expected) {
    throw new RuntimeException('Unexpected Twig extension scope: ' . json_encode($scope, JSON_THROW_ON_ERROR));
}

echo "Shopware Twig roots and theme selection verified.\n";
