<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Twig\Error\SyntaxError;
use Twig\Source;

require __DIR__ . '/twig-parser-bootstrap.php';

$run = json_decode(file_get_contents('/coverage/run.json'), true, flags: JSON_THROW_ON_ERROR);
$files = [];
if ($run['twigSources'] !== []) {
    $parser = phplensTwigParser();
    foreach ($run['twigSources'] as $path) {
        $contents = file_get_contents($path);
        if ($contents === false || hash('sha256', $contents) !== $run['sources']["src/$path"]) {
            throw new RuntimeException("Twig source changed before collection: $path");
        }

        try {
            $files[] = $parser->parse(new Source($contents, $path, $path));
        } catch (SyntaxError $error) {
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
