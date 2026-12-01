<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\TwigCodeCoverage\TemplateParser;
use Shopware\Core\Framework\Adapter\Kernel\KernelFactory;
use Symfony\Component\Dotenv\Dotenv;
use Twig\Error\SyntaxError;
use Twig\Source;

if ($argc !== 2) {
    fwrite(STDERR, "Usage: ./bin/parse-twig TEMPLATE (path relative to src/)\n");
    exit(2);
}

$path = $argv[1];
$content = is_file($path) && is_readable($path) ? file_get_contents($path) : false;
if ($content === false) {
    fwrite(STDERR, "Cannot read Twig template: $path\n");
    exit(1);
}

$loader = require 'vendor/autoload.php';
if (!class_exists(TemplateParser::class)) {
    fwrite(STDERR, "Install magelens/twig-code-coverage in the Shopware application with Composer.\n");
    exit(1);
}

$environment = $_SERVER['APP_ENV'] ?? 'dev';
(new Dotenv())->bootEnv('.env', $environment);
$kernel = KernelFactory::create(
    environment: $_SERVER['APP_ENV'] ?? $environment,
    debug: false,
    classLoader: $loader,
);
$kernel->boot();

try {
    $parser = new TemplateParser($kernel->getContainer()->get('twig'));
    $result = $parser->parse(new Source($content, $path, $path));
    echo json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), "\n";
} catch (SyntaxError $error) {
    fprintf(STDERR, "%s:%d: %s\n", $path, $error->getTemplateLine(), $error->getRawMessage());
    exit(1);
}
