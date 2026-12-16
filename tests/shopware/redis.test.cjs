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
});
