<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Composer\Autoload\ClassLoader;
use MageLens\TwigCodeCoverage\TemplateParser;
use Twig\Environment;
use Twig\Loader\FilesystemLoader;
use Twig\Source;

require 'vendor/autoload.php';
require '/tools/twig-parser-bootstrap.php';
$parserLoader = new ClassLoader();
$namespace = 'MageLens\TwigCodeCoverage\\';
$composerDirectory = '/cache/phplens-twig-parser/vendor/composer';
$lockFile = '/tools/twig-parser/composer.lock';
$parserLoader->setPsr4($namespace, phplensTwigParserPaths($composerDirectory, $lockFile));
$parserLoader->register(prepend: true);
require '/tools/twig-visitor.php';

function expectSame(mixed $expected, mixed $actual, string $message): void
{
    if ($expected !== $actual) {
        throw new RuntimeException($message . "\n" . json_encode(compact('expected', 'actual'), JSON_THROW_ON_ERROR));
    }
}

$directory = sys_get_temp_dir() . '/phplens-twig-runtime-' . bin2hex(random_bytes(8));
mkdir($directory);
try {
    copy("$composerDirectory/autoload_psr4.php", "$directory/autoload_psr4.php");
    file_put_contents("$directory/installed.php", "<?php return ['versions' => ['magelens/twig-code-coverage' => ['reference' => 'stale']]];");
    try {
        phplensTwigParserPaths($directory, $lockFile);
        throw new LogicException('A stale Twig parser was accepted');
    } catch (RuntimeException $error) {
        expectSame('The installed Twig template parser does not match the PHPLens lockfile. Run ./install.sh to update it.',
            $error->getMessage(), 'Wrong stale parser diagnostic');
    }

    $sources = [
        'base.twig' => '{% block item %}base{% endblock %}',
        'probe.twig' => "{% if first %}{% embed 'base.twig' %}{% block item %}{{ parent() }}{{ value }}{% endblock %}{% endembed %}{% else %}{% embed 'base.twig' %}{% block item %}second{% endblock %}{% endembed %}{% endif %}",
    ];
    foreach ($sources as $name => $source) {
        file_put_contents("$directory/$name", $source);
    }
    $loader = new class($directory) extends FilesystemLoader {
        public function getSourceContext(string $name): Source
        {
            $source = parent::getSourceContext($name);

            return new Source($source->getCode(), $name, '/var/www/html/' . $name);
        }
    };
    $normal = new Environment($loader, ['use_yield' => true]);
    $ambiguous = new Source("{% if first %}{% endif %}{% if second %}\n{% else %}\n{% endif %}", 'branches.twig');
    expectSame([['line' => 2, 'kind' => 'else', 'reason' => 'Multiple if tags start on line 1, so this branch cannot be attributed.']],
        PhplensTwigControls::diagnostics(PhplensTwigControls::scan($normal->tokenize($ambiguous))),
        'An ambiguous branch must have a source diagnostic');
    $instrumented = new Environment($loader, ['use_yield' => true]);
    $runFile = "$directory/run.json";
    $baselineFile = "$directory/baseline.json";
    file_put_contents($runFile, json_encode(['twigSources' => array_keys($sources)], JSON_THROW_ON_ERROR));
    $instrumented->addExtension(new PhplensTwigExtension($runFile));

    $context = ['first' => true, 'value' => '<partial> & text'];
    $expected = $normal->render('probe.twig', $context);
    expectSame('base&lt;partial&gt; &amp; text', $expected, 'Normal rendering must escape the output');
    expectSame($expected, $instrumented->render('probe.twig', $context), 'Warm-up must preserve output');
    expectSame([], PhplensTwigHits::blockRecords($baselineFile, 'test'), 'Warm-up must leave no block hits');

    $parser = new TemplateParser($normal);
    $base = $parser->parse(new Source($sources['base.twig'], 'base.twig'));
    $probe = $parser->parse(new Source($sources['probe.twig'], 'probe.twig'));
    [$first, $second] = $probe['blocks'];
    expectSame($first['line'], $second['line'], 'Fixture blocks should share a line');
    if ($first['id'] === $second['id']) {
        throw new RuntimeException('Each definition must have a distinct parser ID');
    }
    file_put_contents($baselineFile, json_encode(['run' => 'test', 'files' => [$base, $probe]], JSON_THROW_ON_ERROR));

    PhplensTwigHits::start();
    expectSame($expected, $instrumented->render('probe.twig', $context), 'Collection must preserve escaping and parent output');
    expectSame($expected, $instrumented->render('probe.twig', $context), 'Repeated rendering must preserve output');
    expectSame(['base.twig' => [$base['blocks'][0]['id']], 'probe.twig' => [$first['id']]],
        PhplensTwigHits::blockRecords($baselineFile, 'test'), 'Cached blocks must record the exact first override and parent once');

    PhplensTwigHits::start();
    $context['first'] = false;
    expectSame($normal->render('probe.twig', $context), $instrumented->render('probe.twig', $context), 'Second override must preserve output');
    expectSame(['probe.twig' => [$second['id']]], PhplensTwigHits::blockRecords($baselineFile, 'test'),
        'The second override must record its own ID without the parent');

    PhplensTwigHits::block('probe.twig', 1, 999, 'item');
    try {
        PhplensTwigHits::blockRecords($baselineFile, 'test');
        throw new LogicException('An unresolved block was accepted');
    } catch (RuntimeException $error) {
        expectSame('Twig block is missing from the baseline: probe.twig:1:999:item', $error->getMessage(), 'Wrong block diagnostic');
    }
} finally {
    foreach (glob("$directory/*") as $file) {
        unlink($file);
    }
    rmdir($directory);
}
echo "Twig runtime attribution, warm-up, cached compilation and escaped output verified.\n";
