#!/usr/bin/env bash
# Copyright (c)  PHPLens
# SPDX-License-Identifier: Elastic-2.0
# License: see LICENSE in the repository root.

# CI runs this in disposable project directories with their own ports and volumes.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
suffix="sw-accept-$(date +%s)-$$"
cleanup() {
    local shop
    for shop in fresh restored; do
        if [[ -d "$work/$shop" ]]; then
            (cd "$work/$shop" && COMPOSE_PROJECT_NAME="$suffix-$shop" ./bin/application-compose --profile coverage down -v) || return 1
        fi
    done
    rm -rf -- "$work"
}
trap cleanup EXIT
for shop in fresh restored; do
    mkdir "$work/$shop"
    cp -R "$root/bin" "$root/docker" "$root/assets" "$root/cypress" "$root/playwright" "$root/cypress.config.cjs" "$root/playwright.config.cjs" "$root/compose.yaml" "$root/compose.coverage.yaml" "$root/dependencies.yaml" "$root/install.sh" "$root/package.json" "$root/package-lock.json" "$root/coverage.config.json" "$root/.dockerignore" "$work/$shop/"
done
sql() { ./bin/application-compose exec -T db mariadb -ushopware -pshopware --batch --skip-column-names shopware "$@"; }

verify_cache() { ./bin/application-compose exec -T app php -d display_errors=stderr /tools/cache.php; }
redis_keys() { ./bin/application-compose exec -T redis redis-cli -e -n "$1" --scan | sort; }

qualify_coverage() {
    local label=$1
    local theme_state
    local prefix
    theme_state=$(./bin/application-compose exec -T app php /tools/theme-state.php fingerprint)
    # Mark every key prefix of the regular shop's cache. Clearing a pool removes its marker.
    ./bin/application-compose exec -T app php /tools/ready.php
    redis_keys 0 | cut -d: -f1 | sort -u > "$work/cache-prefixes"
    [[ -s "$work/cache-prefixes" ]]
    while read -r prefix; do
        ./bin/application-compose exec -T redis redis-cli -e set "$prefix:phplens-marker" 1 < /dev/null > /dev/null
    done < "$work/cache-prefixes"
    ./bin/run-coverage --refresh-assets
    redis_keys 0 | sed -n 's/:phplens-marker$//p' | sort | diff "$work/cache-prefixes" - ||
        { echo 'Coverage cleared the regular shop cache' >&2; return 1; }
    [[ -n $(redis_keys 1) ]]
    [[ $(./bin/application-compose exec -T app php /tools/theme-state.php fingerprint) == "$theme_state" ]]
    node "$root/tests/shopware/verify-coverage.cjs"
    node "$root/tests/shopware/verify-twig-products.cjs"
    mkdir -p "$root/shopware-reports/$MAGELENS_RUNNER/$label"
    cp -R coverage/. "$root/shopware-reports/$MAGELENS_RUNNER/$label/"
    [[ ! -f .runtime/coverage-override-active && ! -f .runtime/hooks-active ]]
    # The normal application must still work after coverage restores its mounts.
    ./bin/application-compose exec -T app php /tools/ready.php
    ./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/report-url.php"
    ./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/viewer-url.php"
}
verify_twig_parser() {
    local template
    template=$(mktemp src/var/phplens-twig.XXXXXX)
    cp "$root/tests/fixtures/shopware/coverage-probe/src/Resources/views/storefront/probe-parent.html.twig" "$template"
    ./bin/parse-twig "${template#src/}" | node -e '
        const assert = require("node:assert/strict");
        const fs = require("node:fs");
        const {createHash} = require("node:crypto");
        const path = process.argv[1];
        const result = JSON.parse(fs.readFileSync(0, "utf8"));
        assert.equal(result.path, path);
        assert.equal(result.fingerprint, createHash("sha256").update(fs.readFileSync("src/" + path)).digest("hex"));
        assert(result.units.some(unit => unit.kind === "block" && unit.line === 5));
        assert(result.units.some(unit => unit.kind === "text" && unit.line === 6));
        assert.deepEqual(result.references[0].target, {kind: "literal", values: ["@Storefront/storefront/base.html.twig"]});
        assert.equal(result.references[0].syntax, "sw_extends");
        assert.equal(result.blocks[0].name, "base_main_inner");
        assert.equal(result.blocks[0].line, 5);
    ' "${template#src/}"
    cp "$root/tests/fixtures/shopware/twig-references.html.twig" "$template"
    ./bin/parse-twig "${template#src/}" | node -e '
        const assert = require("node:assert/strict");
        const fs = require("node:fs");
        const {references, blocks} = JSON.parse(fs.readFileSync(0, "utf8"));
        assert.deepEqual(references.map(ref => ref.syntax), [
            "sw_extends", "sw_use", "sw_import", "sw_from", "parent",
            "sw_include", "sw_include", "sw_include", "sw_embed", "parent", "sw_block",
        ]);
        assert.deepEqual(references.slice(0, 4).map(ref => ref.target.values[0]),
            Array(4).fill("@Storefront/storefront/base.html.twig"));
        assert.deepEqual(references.slice(5, 8).map(ref => [ref.form, ref.target.kind]),
            [["tag", "literal"], ["function", "literal"], ["tag", "unresolved"]]);
        assert.equal(references[8].target.values[0], "@Storefront/storefront/base.html.twig");
        assert.deepEqual(blocks.map(block => block.name), ["base_main_inner", "base_main_inner"]);
        assert.notEqual(blocks[0].id, blocks[1].id);
        assert.equal(references[4].ownerBlockId, blocks[0].id);
        assert.equal(references[9].ownerBlockId, blocks[1].id);
        assert.equal(references[10].blockName, "base_main_inner");
        assert.deepEqual(references[10].target.values, ["@Storefront/storefront/base.html.twig"]);
    '
    rm -f -- "$template"
}
verify_invalid_twig() {
    local state="$work/invalid-twig"
    local fixture template
    mkdir -p "$state" src/src
    fixture=$(mktemp -d src/src/phplens-invalid-twig.XXXXXX)
    template="$fixture/invalid.html.twig"
    printf '{# fixture #}\n{{ value + }}\n' > "$template"
    node -e '
        const fs = require("node:fs");
        const {createHash} = require("node:crypto");
        const path = process.argv[1];
        const hash = createHash("sha256").update(fs.readFileSync("src/" + path)).digest("hex");
        console.log(JSON.stringify({id: "invalid-twig", twigSources: [path], sources: {["src/" + path]: hash}}));
    ' "${template#src/}" > "$state/run.json"
    if ./bin/application-compose run --rm -T --no-deps -v "$state:/coverage" app \
        php -d display_errors=stderr /tools/twig-baseline.php > "$state/log" 2>&1; then
        echo 'The baseline accepted malformed Twig' >&2
        return 1
    fi
    grep -F "${template#src/}:2:" "$state/log"
    [[ ! -f "$state/twig-baseline.json" ]]
    rm -f -- "$template"
    rmdir "$fixture"
}
version=()
[[ -z ${SHOPWARE_TEST_VERSION:-} ]] || version=(--version "$SHOPWARE_TEST_VERSION")
cd "$work/fresh"
APPLICATION_PORT=18080 APPLICATION_HTTPS_PORT=18443 RUNNER_VIEW_PORT=16080 ./install.sh --container-only --project-name "$suffix-fresh" ${version[@]+"${version[@]}"} ci-shop.test \
    | tee "$work/fresh-install.log"
verify_cache
verify_twig_parser
./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/twig-project.php"
./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/twig-runtime.php"
verify_invalid_twig
[[ $(tail -n 3 "$work/fresh-install.log") == $'Administration  https://ci-shop.test:18443/admin\nUsername  admin\nPassword  shopware' ]]
SHOPWARE_ORIGIN=https://ci-shop.test:18443 LOCAL_BROWSER_HOST=127.0.0.1 node "$root/tests/shopware/browser.cjs"
if [[ ${SHOPWARE_COVERAGE_ACCEPTANCE:-0} == 1 ]]; then
    runner_image=$(./bin/application-compose images -q runner)
    [[ -n "$runner_image" ]]
    bash "$root/tests/runner-container.sh" "$runner_image"
    if [[ "$MAGELENS_RUNNER" == cypress ]]; then
        mkdir -p tests/fixtures
        cp "$root/tests/cypress-regressions.cjs" tests/
        cp -R "$root/tests/fixtures/cypress-runner" tests/fixtures/
        ./bin/runner node tests/cypress-regressions.cjs
        mkdir -p "$root/shopware-reports/$MAGELENS_RUNNER"
        cp coverage/cypress-runner-results.json "$root/shopware-reports/$MAGELENS_RUNNER/"
    fi
    mkdir -p src/custom/plugins src/tests/e2e src/tests/coverage
    cp -R "$root/tests/fixtures/shopware/coverage-probe" src/custom/plugins/CoverageProbe
    cp -R "$root/tests/fixtures/shopware/e2e/." src/tests/e2e/
    cp "$root/tests/fixtures/shopware/hooks.php" src/tests/coverage/hooks.php
    ./bin/console plugin:refresh --no-interaction
    ./bin/console plugin:install --activate CoverageProbe --no-interaction
    ./bin/shopware-cli project storefront-build --no-interaction
    ./bin/shopware-cli project admin-build --no-interaction
    qualify_coverage fresh
    first_run=$(node -p "require('./coverage/run.json').id")
    # PHP report rules with real PCOV hits, in the coverage image the run just built.
    docker run --rm -v "$root/tests:/tests:ro" -v "$PWD/docker/php:/report-source:ro" \
        -e MAGELENS_REPORT_DATA=/report-source/report-data.php "$suffix-fresh-coverage-app" \
        php -d pcov.directory=/tmp -d pcov.exclude= /tests/php-report.test.php
    if [[ "$MAGELENS_RUNNER" == cypress ]]; then
        failing_spec=src/tests/e2e/cypress/failure.cy.js
        printf "it('deliberate acceptance failure', () => { throw new Error('controlled failure'); });\n" > "$failing_spec"
    else
        failing_spec=src/tests/e2e/playwright/failure.spec.js
        printf "const {test} = require('../../../../playwright/support.cjs'); test('deliberate acceptance failure', () => { throw new Error('controlled failure'); });\n" > "$failing_spec"
    fi
    if ./bin/run-coverage; then
        echo 'A failing browser suite published success' >&2
        exit 1
    fi
    [[ ! -f coverage/.published && ! -f coverage/.active-run && ! -f .runtime/coverage-override-active && ! -f .runtime/hooks-active ]]
    ./bin/application-compose exec -T -e EXPECTED_REPORT_STATUS=404 app php -d display_errors=stderr < "$root/tests/shopware/report-url.php"
    rm "$failing_spec"
    # A real source edit must produce fresh instrumentation and evidence.
    printf '\n// Repeated-run acceptance source edit.\n' >> src/custom/plugins/CoverageProbe/src/Resources/app/storefront/src/lazy.ts
    qualify_coverage fresh
    [[ $(node -p "require('./coverage/run.json').id") != "$first_run" ]]
fi
./bin/application-compose exec -T app php -d error_reporting=-1 -d display_errors=stderr < "$root/tests/shopware/product.php"
./bin/console user:create local-fixture --email fixture@shopware.test --admin --password="test-fixture-password" --no-interaction
./bin/application-compose exec -T db mariadb-dump --single-transaction -ushopware -pshopware shopware > "$work/backup.sql"
lock=$(sha256sum src/composer.lock | cut -d' ' -f1)
# Copy application source and secrets as a developer would. Generated dependencies are reinstalled.
(cd src && tar --exclude=vendor --exclude=var --exclude=public/bundles --exclude=public/theme -cf "$work/source.tar" .)
cd "$work/restored"
mkdir src
tar -xf "$work/source.tar" -C src
mkdir -p src/custom/plugins/LocalFixture
printf 'local fixture\n' > src/custom/plugins/LocalFixture/README.md
# This unreachable host must never win over the local DB for Composer, console or web.
printf '\nDATABASE_URL=mysql://fixture:fixture@remote.invalid/shop\n' >> src/.env.local
# The same applies to the cache server of a copied project.
cat > src/config/packages/cache.yaml <<'EOF'
framework:
    cache:
        app: cache.adapter.redis_tag_aware
        default_redis_provider: redis://fixture:fixture@remote.invalid
        pools:
            cache.object: {adapter: cache.adapter.redis_tag_aware, provider: 'redis://fixture:fixture@remote.invalid'}
            cache.http: {adapter: cache.adapter.redis_tag_aware, provider: 'redis://fixture:fixture@remote.invalid'}
            # Setup must not clear a project's own pool on its server.
            fixture.custom: {adapter: cache.adapter.redis, provider: 'redis://fixture:fixture@remote.invalid'}
EOF
export COMPOSE_PROJECT_NAME="$suffix-restored" APPLICATION_PORT=18081 APPLICATION_HTTPS_PORT=18444 RUNNER_VIEW_PORT=16081
./bin/application-compose up -d --wait db
sql -e 'CREATE TABLE incomplete_fixture(id INT)'
if ./install.sh --container-only restore-shop.test > "$work/partial.log" 2>&1; then
    echo 'Accepted a partial database' >&2
    exit 1
fi
grep -F 'Incomplete local Shopware database' "$work/partial.log"
[[ ! -f .runtime/installed && $(sql -e 'SHOW TABLES') == incomplete_fixture ]]
sql -e 'DROP TABLE incomplete_fixture'
# Prove the copied code can independently install against an empty database.
./install.sh --container-only restore-shop.test 2>&1 | tee "$work/adopted-install.log"
grep -Fx 'config/packages/cache.yaml:4' "$work/adopted-install.log"
[[ $(sql -e "SELECT COUNT(*) FROM product WHERE product_number='SW-LOCAL-FIXTURE'") == 0 ]]
if [[ ${SHOPWARE_COVERAGE_ACCEPTANCE:-0} == 1 ]]; then
    ./bin/console plugin:refresh --no-interaction
    ./bin/console plugin:install --activate CoverageProbe --no-interaction
    ./bin/shopware-cli project storefront-build --no-interaction
    ./bin/shopware-cli project admin-build --no-interaction
    qualify_coverage adopted
fi
./bin/application-compose stop app
# This dump comes from the disposable test shop and replaces the test schema's tables.
sql < "$work/backup.sql"
rm .runtime/installed
./install.sh --container-only restore-shop.test | tee "$work/restored-install.log"
[[ $(tail -n 1 "$work/restored-install.log") == 'Administration  https://restore-shop.test:18444/admin' ]]
./bin/application-compose stop
./bin/start
verify_cache
./install.sh --container-only
verify_cache
[[ $(sha256sum src/composer.lock | cut -d' ' -f1) == "$lock" ]]
verify_twig_parser
[[ $(cat src/custom/plugins/LocalFixture/README.md) == 'local fixture' ]]
[[ $(sql -e "SELECT COUNT(*) FROM product WHERE product_number='SW-LOCAL-FIXTURE'") == 1 ]]
[[ $(sql -e "SELECT COUNT(*) FROM user WHERE username='local-fixture' AND admin=1") == 1 ]]
[[ $(sql -e "SELECT COUNT(*) FROM sales_channel_domain WHERE url IN ('https://ci-shop.test:18443','https://restore-shop.test:18444')") == 2 ]]
SHOPWARE_ORIGIN=https://restore-shop.test:18444 LOCAL_BROWSER_HOST=127.0.0.1 node "$root/tests/shopware/browser.cjs"
if [[ ${SHOPWARE_COVERAGE_ACCEPTANCE:-0} == 1 ]]; then qualify_coverage restored; fi
echo 'Copied source, restored data, local domains and administrator login verified.'
