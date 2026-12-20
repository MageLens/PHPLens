<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

use Shopware\Core\Framework\Adapter\Kernel\KernelFactory;
use Symfony\Component\Dotenv\Dotenv;

if (!extension_loaded('redis')) {
    throw new RuntimeException('Shopware requires the Redis PHP extension in the application image.');
}
$database = getenv('COVERAGE_PROJECT_FILE') ? 1 : 0;
if (getenv('PHPLENS_REDIS_URL') !== "redis://redis:6379/$database") {
    throw new RuntimeException("Expected local Redis database $database for the Shopware cache.");
}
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
    $redis = new Redis();
    $redis->connect('redis', 6379);
    if (!$redis->select($database) || !$redis->keys("*$key*")) {
        throw new RuntimeException("Shopware does not use local Redis database $database. Check for later framework.cache overrides.");
    }
} finally {
    $cache->deleteItem($key);
}
echo "Shopware cache verified in the local Redis.\n";
