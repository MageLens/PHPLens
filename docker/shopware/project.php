<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Shopware\Core\Defaults;
use Shopware\Core\Framework\Adapter\Kernel\KernelFactory;
use Shopware\Storefront\Framework\ThemeInterface;
use Shopware\Storefront\Theme\DatabaseSalesChannelThemeLoader;
use Shopware\Storefront\Theme\ThemeRuntimeConfigStorage;
use Symfony\Component\Dotenv\Dotenv;

require_once __DIR__ . '/deployment.php';
require_once __DIR__ . '/twig-project.php';
$root = '/var/www/html';
$loader = require "$root/vendor/autoload.php";
(new Dotenv())->bootEnv("$root/.env");
$kernel = KernelFactory::create(environment: 'dev', debug: false, classLoader: $loader);
$kernel->boot();
$config = json_decode(file_get_contents('/coverage-config.json'), true, flags: JSON_THROW_ON_ERROR);
$roots = [];
$modules = [];
foreach (['src', 'assets', 'templates'] as $path) if (is_dir("$root/$path")) $roots[] = $path;
$twigRoots = [...$roots, ...applicationTwigPaths($kernel->getContainer()->get('twig')->getLoader(), $root)];
$extensions = [];
$themes = [];
$themeFiles = [];
foreach ($kernel->getBundles() as $name => $bundle) {
    $directory = $bundle->getPath();
    if ($bundle instanceof ThemeInterface && str_starts_with($directory, "$root/")) {
        $themeFiles[$name] = "$directory/Resources/theme.json";
    }
    while (str_starts_with($directory, "$root/") && !is_file("$directory/composer.json")) $directory = dirname($directory);
    if (!str_starts_with($directory, "$root/")) {
        continue;
    }
    $relative = substr($directory, strlen($root) + 1);
    if (preg_match('~^custom/(?:plugins|static-plugins)/[^/]+$~D', $relative)) {
        $roots[] = $relative;
        $modules[] = ['name' => $name, 'root' => $relative];
        $extensions[$name] = $relative;
        if ($bundle instanceof ThemeInterface) {
            $themes[$name] = $relative;
        }
    }
}
// Apps do not provide Symfony bundles. Only enabled, locally installed apps are scoped.
$connection = $kernel->getContainer()->get(\Doctrine\DBAL\Connection::class);
foreach ($connection->fetchAllAssociative('SELECT name, path FROM app WHERE active = 1') as $app) {
    $name = $app['name'];
    if (preg_match('/^[A-Za-z0-9_-]+$/D', $name) && is_dir("$root/custom/apps/$name")) $roots[] = "custom/apps/$name";
    $relative = rtrim($app['path'] ?? '', '/');
    if (preg_match('~^custom/apps/[^/]+$~D', $relative) && is_dir("$root/$relative")) {
        $extensions[$name] = $relative;
        $themeFile = "$root/$relative/Resources/theme.json";
        if (is_file($themeFile)) {
            $themes[$name] = $relative;
            $themeFiles[$name] = $themeFile;
        }
    }
}

if ($themes === []) {
    array_push($twigRoots, ...array_values($extensions));
} else {
    $themeLoader = new DatabaseSalesChannelThemeLoader($connection);
    // Early Shopware 6.7 releases read view inheritance directly from theme.json.
    $themeStorage = class_exists(ThemeRuntimeConfigStorage::class) ? new ThemeRuntimeConfigStorage($connection) : null;
    $assignedThemes = [];
    $channels = $connection->fetchFirstColumn(
        'SELECT LOWER(HEX(id)) FROM sales_channel WHERE active = 1 AND type_id = UNHEX(?)',
        [Defaults::SALES_CHANNEL_TYPE_STOREFRONT],
    );
    foreach ($channels as $channel) {
        array_push($assignedThemes, ...$themeLoader->load($channel));
    }
    $themeViews = static function (string $name) use ($themeStorage, $themeFiles): array {
        $config = $themeStorage?->getByName($name);
        if ($config !== null) {
            return $config->viewInheritance;
        }
        if (!isset($themeFiles[$name]) || !is_file($themeFiles[$name])) {
            return [];
        }

        return json_decode(file_get_contents($themeFiles[$name]), true, flags: JSON_THROW_ON_ERROR)['views'] ?? [];
    };
    array_push($twigRoots, ...scopedTwigExtensions($extensions, $themes, $assignedThemes, $themeViews));
}
foreach ($config['vendorRoots'] ?? [] as $relative) {
    if (!is_string($relative) || !preg_match('~^vendor/[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_-]+)*$~D', $relative)
        || in_array('..', explode('/', $relative), true) || !is_dir("$root/$relative")) throw new RuntimeException('Invalid or missing vendor coverage root');
    $roots[] = $relative;
    $twigRoots[] = $relative;
}
$roots = array_values(array_unique($roots));
sort($roots);
$hooks = [];
foreach (array_merge(['tests'], array_map(static fn(array $module): string => $module['root'] . '/tests', $modules)) as $tests) {
    if (is_file("$root/$tests/coverage/hooks.php")) $hooks[] = "$tests/coverage/hooks.php";
}
echo json_encode(['platform' => 'shopware', 'roots' => $roots, 'twigRoots' => $twigRoots, 'modules' => $modules, 'hooks' => $hooks,
    'deploymentId' => shopwareDeploymentState()], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR), "\n";
