<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use MageLens\Core\PhpCoverage\V1 as Php;
use MageLens\TwigCodeCoverage\TemplateParser;
use Twig\Error\Error;
use Twig\Source;

require_once '/opt/php-coverage/index.php';
require __DIR__ . '/twig-parser-bootstrap.php';
require_once __DIR__ . '/twig-controls.php';

$run = Php\readJson('/coverage/run.json');
$files = [];
if ($run['twigSources'] !== []) {
    $twig = phplensTwigEnvironment();
    $parser = new TemplateParser($twig);
    foreach ($run['twigSources'] as $path) {
        $contents = file_get_contents($path);
        if ($contents === false || hash('sha256', $contents) !== $run['sources']["src/$path"]) {
            throw new RuntimeException("Twig source changed before collection: $path");
        }

        try {
            $source = new Source($contents, $path, $path);
            $file = $parser->parse($source);
            $file['diagnostics'] = PhplensTwigControls::diagnostics(PhplensTwigControls::scan($twig->tokenize($source)));
            $files[] = $file;
        } catch (Error $error) {
            fwrite(STDERR, sprintf("%s:%d: %s\n", $path, $error->getTemplateLine(), $error->getRawMessage()));
            exit(1);
        }
    }
}

if (file_put_contents('/coverage/twig-baseline.json', json_encode(
    ['run' => $run['id'], 'files' => $files],
    JSON_THROW_ON_ERROR,
)) === false) {
    throw new RuntimeException('Cannot write the Twig coverage baseline.');
}
