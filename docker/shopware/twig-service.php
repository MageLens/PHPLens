<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;

require_once '/tools/twig-visitor.php';

return static function (ContainerConfigurator $container): void {
    $container->services()
        ->set('phplens.twig_coverage', PhplensTwigExtension::class)
        ->file('/tools/twig-visitor.php')
        ->tag('twig.extension');
};
