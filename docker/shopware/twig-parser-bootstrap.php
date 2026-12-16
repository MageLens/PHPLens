<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Composer\Autoload\ClassLoader;
use MageLens\TwigCodeCoverage\TemplateParser;
use Shopware\Core\Framework\Adapter\Kernel\KernelFactory;
use Symfony\Component\Dotenv\Dotenv;
use Twig\Environment;

function phplensTwigParserPaths(string $composerDirectory, string $lockFile): array
{
    $package = 'magelens/twig-code-coverage';
    $namespace = 'MageLens\\TwigCodeCoverage\\';
    $autoloadMap = "$composerDirectory/autoload_psr4.php";
    $paths = is_file($autoloadMap) ? (require $autoloadMap)[$namespace] ?? [] : [];
    if ($paths === []) {
        throw new RuntimeException('Run ./install.sh to install the Twig template parser.');
    }

    $lock = json_decode(file_get_contents($lockFile), true, flags: JSON_THROW_ON_ERROR);
    $packages = array_column($lock['packages'], 'source', 'name');
    $expected = $packages[$package]['reference'] ?? null;
    $installedFile = "$composerDirectory/installed.php";
    $installed = is_file($installedFile) ? (require $installedFile)['versions'][$package]['reference'] ?? null : null;
    if ($expected === null || $installed !== $expected) {
        throw new RuntimeException('The installed Twig template parser does not match the PHPLens lockfile. Run ./install.sh to update it.');
    }

    return $paths;
}

function phplensTwigParser(): TemplateParser
{
    $twig = phplensTwigEnvironment();

    return new TemplateParser($twig);
}

function phplensTwigEnvironment(): Environment
{
    $paths = phplensTwigParserPaths('/cache/phplens-twig-parser/vendor/composer', __DIR__ . '/twig-parser/composer.lock');

    // Use the tooling loader for the parser and the application loader for Twig and its extensions.
    $loader = require 'vendor/autoload.php';
    $parserLoader = new ClassLoader();
    $parserLoader->setPsr4('MageLens\\TwigCodeCoverage\\', $paths);
    $parserLoader->register(prepend: true);

    $environment = $_SERVER['APP_ENV'] ?? 'dev';
    (new Dotenv())->bootEnv('.env', $environment);
    $kernel = KernelFactory::create(
        environment: $_SERVER['APP_ENV'] ?? $environment,
        debug: false,
        classLoader: $loader,
    );
    $kernel->boot();

    return $kernel->getContainer()->get('twig');
}
