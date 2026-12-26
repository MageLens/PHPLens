/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {test} = require('node:test');

const repo = path.resolve(__dirname, '../..');
const mountDirectory = 'config/packages/dev/zz-phplens';

function workspace(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-redis-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    for (const file of ['bin', 'dependencies.yaml', 'compose.yaml', 'compose.coverage.yaml']) {
        fs.cpSync(path.join(repo, file), path.join(root, file), {recursive: true});
    }
    return root;
}

function render(root, compose) {
    const result = spawnSync('bash', ['-c', `source bin/common; ${compose} config --format json`], {cwd: root, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout).services;
}

test('the shop and its coverage copy use separate databases of an internal Redis', t => {
    if (spawnSync('docker', ['compose', 'version'], {stdio: 'ignore'}).status !== 0) return t.skip('Docker Compose CLI unavailable');
    const root = workspace(t);
    const shop = render(root, 'dc');
    const coverage = render(root, 'coverage_dc');
    const image = fs.readFileSync(path.join(root, 'dependencies.yaml'), 'utf8').match(/^REDIS_IMAGE: "([^"]+)"$/m)[1];
    for (const [services, database] of [[shop, 0], [coverage, 1]]) {
        assert.equal(services.redis.image, image);
        assert.equal(services.redis.ports, undefined);
        assert.ok(services.redis.healthcheck);
        assert.equal(services.app.depends_on.redis.condition, 'service_healthy');
        assert.equal(services.app.environment.PHPLENS_REDIS_URL, `redis://redis:6379/${database}`);
        const mount = services.app.volumes.find(volume => volume.target === `/var/www/html/${mountDirectory}`);
        assert.ok(mount.source.endsWith('/docker/shopware/config'));
        assert.equal(mount.read_only, true);
    }
});

test('starting a shop creates the configuration mount point as the checkout owner', t => {
    const root = workspace(t);
    fs.mkdirSync(path.join(root, 'commands'));
    fs.writeFileSync(path.join(root, 'commands/docker'), `#!/usr/bin/env bash
case "$1 $2" in
    'volume inspect') echo "$SHOPWARE_CHECKOUT" ;;
    compose*) test -d src/${mountDirectory} ;;
esac
`, {mode: 0o755});
    const start = () => spawnSync('bash', ['bin/start'], {cwd: root, encoding: 'utf8',
        env: {...process.env, COMPOSE_PROJECT_NAME: 'redis-test', PATH: path.join(root, 'commands') + ':' + process.env.PATH}});
    const missing = start();
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Run \.\/install\.sh/);
    assert.ok(!fs.existsSync(path.join(root, 'src')));
    fs.mkdirSync(path.join(root, 'src/bin'), {recursive: true});
    fs.writeFileSync(path.join(root, 'src/bin/console'), '');
    const started = start();
    assert.equal(started.status, 0, started.stderr);
    fs.writeFileSync(path.join(root, 'src', mountDirectory, 'local.yaml'), 'framework: {}');
    const conflict = start();
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /zz-phplens must be empty/);
});

test('other Redis servers are reported by location without their addresses or passwords', t => {
    if (spawnSync('php', ['--version'], {stdio: 'ignore'}).status !== 0) return t.skip('PHP CLI unavailable');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-redis-settings-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    for (const [file, content] of Object.entries({
        '.env': '# REDIS_URL=redis://localhost\nAPP_ENV=prod\n',
        '.env.local': 'APP_ENV=prod\nREDIS_URL=redis://user:s3cret@cache.example.com:6379\n',
        'config/packages/cache.yaml': 'framework:\n    cache:\n        # default_redis_provider: redis://localhost\n        app: cache.adapter.redis\n',
        'config/packages/prod/shopware.php': "<?php\n// 'redis://localhost'\nreturn ['dsn' => 'redis:?host[cache.example.com]'];\n",
        'config/packages/shopware.yaml': "shopware:\n    redis:\n        connections:\n            carts: {dsn: 'rediss://:s3cret@cache.example.com'}\n",
        [`${mountDirectory}/cache.yaml`]: 'url: redis://redis:6379/0\n',
    })) {
        fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
        fs.writeFileSync(path.join(root, file), content);
    }
    const result = spawnSync('php', [path.join(repo, 'docker/shopware/redis-settings.php'), root], {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '.env.local:2\nconfig/packages/prod/shopware.php:3\nconfig/packages/shopware.yaml:4\n');
    assert.doesNotMatch(result.stdout + result.stderr, /s3cret|example\.com/);
});

test('a project without a config directory or environment files reports nothing', t => {
    if (spawnSync('php', ['--version'], {stdio: 'ignore'}).status !== 0) return t.skip('PHP CLI unavailable');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shopware-redis-settings-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const result = spawnSync('php', [path.join(repo, 'docker/shopware/redis-settings.php'), root], {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
});
