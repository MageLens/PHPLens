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

function phplensTwigParser(): TemplateParser
{
    $namespace = 'MageLens\\TwigCodeCoverage\\';
    $autoloadMap = '/cache/phplens-twig-parser/vendor/composer/autoload_psr4.php';
    $paths = is_file($autoloadMap) ? (require $autoloadMap)[$namespace] ?? [] : [];
    if ($paths === []) {
        throw new RuntimeException('Run ./install.sh to install the Twig template parser.');
    }

    // Use the tooling loader for the parser and the application loader for Twig and its extensions.
    $loader = require 'vendor/autoload.php';
    $parserLoader = new ClassLoader();
    $parserLoader->setPsr4($namespace, $paths);
    $parserLoader->register(prepend: true);

    $environment = $_SERVER['APP_ENV'] ?? 'dev';
    (new Dotenv())->bootEnv('.env', $environment);
    $kernel = KernelFactory::create(
        environment: $_SERVER['APP_ENV'] ?? $environment,
        debug: false,
        classLoader: $loader,
    );
    $kernel->boot();

    return new TemplateParser($kernel->getContainer()->get('twig'));
}
