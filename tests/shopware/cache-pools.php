<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

// Boot the acceptance shop and verify cache.app using the installer's own probe.
require '/tools/cache.php';

// Only the disposable fixture has known custom providers. Never clear all project pools.
$pools = $kernel->getContainer()->get('cache.app_clearer');
foreach (['cache.object', 'cache.http', 'cache.tags', 'cache.rate_limiter', 'cache.double_submit', 'cache.app_url_verification'] as $name) {
    $pool = $pools->getPool($name);
    $key = 'phplens-' . bin2hex(random_bytes(16));
    try {
        if (!$pool->save($pool->getItem($key)->set($key)->expiresAfter(60))
            || $pool->getItem($key)->get() !== $key || !$redis->keys("*$key*")) {
            throw new RuntimeException("Shopware pool $name did not use the local Redis cache.");
        }
    } finally {
        $pool->deleteItem($key);
    }
}
