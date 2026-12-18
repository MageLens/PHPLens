<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Shopware\Core\Framework\Adapter\Kernel\KernelFactory;
use Symfony\Component\Cache\Adapter\RedisAdapter;
use Symfony\Component\Dotenv\Dotenv;

$root = '/var/www/html';
$loader = require "$root/vendor/autoload.php";
(new Dotenv())->bootEnv("$root/.env");
$kernel = KernelFactory::create(environment: 'dev', debug: false, classLoader: $loader);
$kernel->boot();
$cache = $kernel->getContainer()->get('cache.app');
$key = 'phplens-check-' . bin2hex(random_bytes(16));
$stored = $cache->save($cache->getItem($key)->set($key)->expiresAfter(60));
try {
    if (!$stored || $cache->getItem($key)->get() !== $key) {
        throw new RuntimeException('Shopware could not write and read its application cache.');
    }
    // A project can replace the cache in configuration loaded after PHPLens's file.
    if (RedisAdapter::createConnection(getenv('PHPLENS_REDIS_URL'))->keys("*$key*") === []) {
        throw new RuntimeException('Shopware does not use the local Redis cache. Remove framework.cache settings from config/services*.');
    }
} finally {
    $cache->deleteItem($key);
}
echo "Shopware cache verified in the local Redis.\n";
