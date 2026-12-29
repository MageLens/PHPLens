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
# Export only the installer, coverage tooling and demo. Checkout-relative test
# patterns must not pick up a developer's application or external scenarios.
tooling=(
    install.sh bin docker assets examples/shopware/CoverageProbe examples/shopware/e2e
    cypress/support cypress/warmup playwright/support.cjs playwright/reporter.cjs
    cypress.config.cjs playwright.config.cjs coverage.config.json
    compose.yaml compose.coverage.yaml dependencies.yaml package.json package-lock.json .dockerignore
)
for shop in fresh restored; do
    mkdir "$work/$shop"
    git -C "$root" archive HEAD -- "${tooling[@]}" | (umask 077; tar -xf - -C "$work/$shop")
    [[ ! -e "$work/$shop/tests" && ! -e "$work/$shop/src" ]]
done
sql() { ./bin/application-compose exec -T db mariadb -ushopware -pshopware --batch --skip-column-names shopware "$@"; }

verify_cache() { ./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/cache-pools.php"; }
redis_keys() { ./bin/application-compose exec -T redis redis-cli -e -n "$1" --scan | sort; }

configure_asset_specs() {
    node -e '
        const config = require("./coverage.config.json");
        const root = process.argv[1];
        config.tests = {cypress: [root + "/**/*.cypress.e2e.js"], playwright: [root + "/**/*.playwright.e2e.js"]};
        config.javascript.exclude = [{path: "assets/Setup/e2e/helper.ts", reason: "Browser helper"}];
        require("node:fs").writeFileSync("coverage.config.json", JSON.stringify(config, null, 2));
    ' "$1"
}

qualify_coverage() {
    local label=$1
    shift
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
    ./bin/run-coverage "$@"
    redis_keys 0 | sed -n 's/:phplens-marker$//p' | sort | diff "$work/cache-prefixes" - ||
        { echo 'Coverage cleared the regular shop cache' >&2; return 1; }
    [[ -n $(redis_keys 1) ]]
    [[ $(./bin/application-compose exec -T app php /tools/theme-state.php fingerprint) == "$theme_state" ]]
    verify_report "$label"
}
verify_report() {
    local label=$1
    node "$root/tests/shopware/verify-coverage.cjs" coverage "$label"
    node "$root/tests/shopware/verify-twig-products.cjs"
    mkdir -p "$root/shopware-reports/$PHPLENS_RUNNER/$label"
    cp -R coverage/. "$root/shopware-reports/$PHPLENS_RUNNER/$label/"
    [[ ! -f .runtime/coverage-override-active && ! -f .runtime/hooks-active ]]
    # The normal application must still work after coverage restores its mounts.
    ./bin/application-compose exec -T app php /tools/ready.php
    ./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/report-url.php"
    ./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/viewer-url.php"
}
verify_blog_report() {
    local label=${1:-}
    node "$root/tests/shopware/verify-openblogware.cjs" coverage
    if [[ -n "$label" ]]; then
        mkdir -p "$root/shopware-reports/$PHPLENS_RUNNER/$label"
        cp -R coverage/. "$root/shopware-reports/$PHPLENS_RUNNER/$label/"
    fi
    ./bin/application-compose exec -T -e REPORT_FIXTURE=openblogware app php -d display_errors=stderr < "$root/tests/shopware/report-url.php"
}

install_probe_regressions() {
    # This application is disposable. Switch it to the retained tooling fixture
    # after checking the public OpenBlogware install and report.
    ./bin/console plugin:uninstall WerklOpenBlogware --no-interaction
    rm -rf src/custom/plugins/WerklOpenBlogware
    rm -f ".runtime/openblogware-demo"
    local suffix
    [[ "$PHPLENS_RUNNER" == cypress ]] && suffix=cy.js || suffix=spec.js
    local suite="src/tests/e2e/$PHPLENS_RUNNER"
    rm -f "$suite/blog-baseline.$suffix" "$suite/blog-pagination.$suffix"
    cp -R "$root/examples/shopware/CoverageProbe" src/custom/plugins/
    for spec in shopware twig-products; do
        cp "$root/examples/shopware/e2e/$PHPLENS_RUNNER/$spec.js" "$suite/$spec.$suffix"
    done
    ./bin/console plugin:refresh --no-interaction
    ./bin/console plugin:install --activate CoverageProbe --no-interaction
}
verify_twig_parser() {
    local template
    template=$(mktemp src/var/phplens-twig.XXXXXX)
    cp "$root/examples/shopware/CoverageProbe/src/Resources/views/storefront/probe-parent.html.twig" "$template"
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
install_without_runner_override() {
    env -u PHPLENS_RUNNER -u MAGELENS_RUNNER ./install.sh "$@"
}

version=()
[[ -z ${SHOPWARE_TEST_VERSION:-} ]] || version=(--version "$SHOPWARE_TEST_VERSION")
cd "$work/fresh"
# Exercise installation and the first coverage run with no configuration file.
demo=()
if [[ ${SHOPWARE_COVERAGE_ACCEPTANCE:-0} == 1 ]]; then
    # Resolve runner overrides in the disposable checkout, away from any local selection.
    source ./bin/common
    rm coverage.config.json
    demo=(--demo)
    if [[ $PHPLENS_RUNNER == playwright ]]; then demo=(--playwright --demo); fi
fi
APPLICATION_PORT=18080 APPLICATION_HTTPS_PORT=18443 RUNNER_VIEW_PORT=16080 \
    install_without_runner_override ${demo[@]+"${demo[@]}"} --container-only --project-name "$suffix-fresh" ${version[@]+"${version[@]}"} ci-shop.test \
    | tee "$work/fresh-install.log"
verify_cache
verify_twig_parser
./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/twig-project.php"
./bin/application-compose exec -T app php -d display_errors=stderr < "$root/tests/shopware/twig-runtime.php"
verify_invalid_twig
if (( ${#demo[@]} )); then
    grep -Fx 'Open the combined coverage report: https://ci-shop.test:18443/coverage/index.html' "$work/fresh-install.log"
    [[ $(cat .runtime/runner) == "$PHPLENS_RUNNER" ]]
    grep -Fx 'Administration  https://ci-shop.test:18443/admin' "$work/fresh-install.log"
    grep -Fx 'Username  admin' "$work/fresh-install.log"
    grep -Fx 'Password  shopware' "$work/fresh-install.log"
    verify_blog_report demo
else
    [[ $(tail -n 3 "$work/fresh-install.log") == $'Administration  https://ci-shop.test:18443/admin\nUsername  admin\nPassword  shopware' ]]
    [[ ! -e src/custom/plugins/WerklOpenBlogware && ! -e coverage/.published ]]
fi
SHOPWARE_ORIGIN=https://ci-shop.test:18443 LOCAL_BROWSER_HOST=127.0.0.1 node "$root/tests/shopware/browser.cjs"
if [[ ${SHOPWARE_COVERAGE_ACCEPTANCE:-0} == 1 ]]; then
    runner_image=$(./bin/application-compose images -q runner)
    [[ -n "$runner_image" ]]
    bash "$root/tests/runner-container.sh" "$runner_image"
    if [[ "$PHPLENS_RUNNER" == cypress ]]; then
        ./bin/runner node /opt/magelens/regressions/run.cjs
        mkdir -p "$root/shopware-reports/$PHPLENS_RUNNER"
        cp coverage/cypress-runner-results.json "$root/shopware-reports/$PHPLENS_RUNNER/"
    fi
    initial_run=$(cat coverage/.published)
    [[ ! -e coverage.config.json ]]
    # Both globs select the installed specs. Only the broad one reaches bundled examples.
    printf '{"tests":{"%s":["**/e2e/%s/**/*.js","src/tests/e2e/%s/*.js"]}}\n' \
        "$PHPLENS_RUNNER" "$PHPLENS_RUNNER" "$PHPLENS_RUNNER" > coverage.config.json
    config_hash=$(sha256sum coverage.config.json)
    [[ "$PHPLENS_RUNNER" == cypress ]] && demo_suffix=cy.js || demo_suffix=spec.js
    user_spec="src/tests/e2e/$PHPLENS_RUNNER/user-preserved.$demo_suffix"
    if [[ "$PHPLENS_RUNNER" == cypress ]]; then
        printf "it('preserves user spec', () => { expect(true).to.equal(true); });\n" > "$user_spec"
    else
        printf "const {test, expect} = require('../../../../playwright/support.cjs'); test('preserves user spec', async () => { expect(true).toBe(true); });\n" > "$user_spec"
    fi
    user_spec_hash=$(sha256sum "$user_spec")
    install_without_runner_override --container-only --demo
    [[ $(cat coverage/.published) != "$initial_run" && $(cat .runtime/runner) == "$PHPLENS_RUNNER" ]]
    [[ $(sha256sum "$user_spec") == "$user_spec_hash" ]]
    node -e 'const assert = require("node:assert/strict"); assert.ok(require("./coverage/run.json").specs.includes(process.argv[1]));' "$user_spec"
    verify_blog_report reinstall
    baseline_report=
    pagination_report=
    for scenario in baseline pagination; do
        ./bin/run-coverage --demo-scenario="$scenario"
        run_id=$(cat coverage/.published)
        report=".runtime/demo-reports/$scenario-$run_id"
        [[ "$scenario" == baseline ]] && baseline_report=$report || pagination_report=$report
        node -e '
            const assert = require("node:assert/strict");
            const run = require("./" + process.argv[1] + "/run.json");
            assert.deepEqual(run.specs, [process.argv[2]]);
            assert.ok(run.testFiles.includes(process.argv[3]));
        ' "$report" "src/tests/e2e/$PHPLENS_RUNNER/blog-$scenario.$demo_suffix" "$user_spec"
        node "$root/tests/shopware/verify-openblogware.cjs" "$report" "$scenario"
        mkdir -p "$root/shopware-reports/$PHPLENS_RUNNER/$scenario"
        cp -R "$report/." "$root/shopware-reports/$PHPLENS_RUNNER/$scenario/"
    done
    [[ -n "$baseline_report" && -n "$pagination_report" && "$baseline_report" != "$pagination_report" ]]
    [[ -f "$baseline_report/index.html" && -f "$pagination_report/index.html" ]]
    # Editing a demo spec must fail reinstall without overwriting the local edit.
    blog_spec="src/tests/e2e/$PHPLENS_RUNNER/blog-baseline.$demo_suffix"
    cp "$blog_spec" "$work/blog-baseline.orig"
    published_before=$(cat coverage/.published)
    printf '// local user edit\n' >> "$blog_spec"
    if install_without_runner_override --container-only --demo > "$work/demo-conflict.log" 2>&1; then
        echo 'Accepted an edited demo spec on reinstall' >&2
        exit 1
    fi
    grep -F "$blog_spec differs from the demo." "$work/demo-conflict.log"
    grep -Fx '// local user edit' "$blog_spec"
    [[ $(cat coverage/.published) == "$published_before" && ! -e .runtime/workflow.lock ]]
    cp "$work/blog-baseline.orig" "$blog_spec"
    rm -f "$user_spec"
    before_demo_rerun=$(cat coverage/.published)
    ./bin/run-coverage
    [[ $(cat coverage/.published) != "$before_demo_rerun" ]]
    node -e '
        const assert = require("node:assert/strict");
        const run = require("./coverage/run.json");
        assert.equal(run.scenario, undefined);
        assert.deepEqual(run.specs, process.argv.slice(1).sort());
    ' "src/tests/e2e/$PHPLENS_RUNNER/blog-baseline.$demo_suffix" "src/tests/e2e/$PHPLENS_RUNNER/blog-pagination.$demo_suffix"
    verify_blog_report
    install_probe_regressions
    qualify_coverage rerun
    [[ $(cat coverage/.published) != "$(cat "$root/shopware-reports/$PHPLENS_RUNNER/reinstall/.published")" ]]
    [[ $(sha256sum coverage.config.json) == "$config_hash" ]]
    [[ $(node -p "JSON.stringify(require('./coverage/run.json').specs)") == "$(node -p 'JSON.stringify(process.argv.slice(1).sort())' src/tests/e2e/"$PHPLENS_RUNNER"/*)" ]]
    cp "$root/coverage.config.json" .
    first_run=$(node -p "require('./coverage/run.json').id")
    # PHP report rules with real PCOV hits, in the coverage image the run just built.
    docker run --rm -v "$root/tests:/tests:ro" \
        "$suffix-fresh-coverage-app" \
        php -d pcov.directory=/tmp -d pcov.exclude= /tests/php-report.test.php
    if [[ "$PHPLENS_RUNNER" == cypress ]]; then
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
    # The selected runner falls back to its default plugin location while only the other runner has a
    # configured path; the configured runner's path matches nothing in this checkout. The repeated run
    # therefore executes only the moved specs, which exercise the same probe pages as before.
    [[ "$PHPLENS_RUNNER" == cypress ]] && other=playwright || other=cypress
    default_specs=src/custom/plugins/CoverageProbe/tests/e2e/$PHPLENS_RUNNER
    mkdir -p "$(dirname "$default_specs")"
    mv "src/tests/e2e/$PHPLENS_RUNNER" "$default_specs"
    node -e '
        const fs = require("node:fs");
        const [other, directory] = process.argv.slice(1);
        for (const spec of fs.globSync(directory + "/**/*.spec.{js,ts}")) {
            const source = fs.readFileSync(spec, "utf8");
            fs.writeFileSync(spec, source.replace("playwright/support.cjs", "../../../playwright/support.cjs"));
        }
        const config = JSON.parse(fs.readFileSync("coverage.config.json", "utf8"));
        config.tests = {[other]: ["src/tests/acceptance/**/*.js"]};
        fs.writeFileSync("coverage.config.json", JSON.stringify(config, null, 2));
    ' "$other" "$default_specs"
    # A real source edit must produce fresh instrumentation and evidence.
    storefront=src/custom/plugins/CoverageProbe/src/Resources/app/storefront/src
    for directory in Setup tailwind; do
        mkdir "$storefront/$directory"
        printf "document.documentElement.setAttribute('data-probe-%s', 'loaded');\n" "$directory" > "$storefront/$directory/feature.ts"
        cp "$storefront/unvisited.js" "$storefront/$directory/unvisited.js"
        printf "\nimport './%s/feature';\n" "$directory" >> "$storefront/lazy.ts"
    done
    before_restart=$(./bin/application-compose exec -T app php /tools/theme-state.php fingerprint)
    ./bin/application-compose stop
    ./bin/run-coverage --start
    [[ $(./bin/application-compose exec -T app php /tools/theme-state.php fingerprint) == "$before_restart" ]]
    verify_report fresh
    [[ $(node -p "require('./coverage/run.json').id") != "$first_run" ]]
    [[ $(node -p "JSON.stringify(require('./coverage/run.json').specs)") == "$(node -p 'JSON.stringify(process.argv.slice(1).sort())' "$default_specs"/*)" ]]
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
            cache.double_submit: {adapter: cache.adapter.redis, provider: 'redis://fixture:fixture@remote.invalid'}
            cache.app_url_verification: {adapter: cache.adapter.redis, provider: 'redis://fixture:fixture@remote.invalid'}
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
    # Both suites live alongside application assets. Each runner executes only its own specs.
    mkdir -p src/assets/Setup/e2e src/assets/tailwind/__tests__
    cp "$storefront/unvisited.js" src/assets/Setup/unvisited.js
    cp "$storefront/unvisited.js" src/assets/tailwind/unvisited.ts
    printf 'export const page = "/coverage-probe";\n' > src/assets/Setup/e2e/helper.ts
    printf 'export const data = [1, 2];\n' > src/assets/tailwind/__tests__/fixture.js
    printf '<?php return [];\n' > src/assets/tailwind/__tests__/fixture.php
    printf '{{ title }}\n' > src/assets/tailwind/__tests__/fixture.twig
    for suite in cypress playwright; do
        cp "examples/shopware/e2e/$suite/shopware.js" "src/assets/Setup/e2e/shopware.$suite.e2e.js"
        cp "examples/shopware/e2e/$suite/twig-products.js" "src/assets/tailwind/__tests__/twig-products.$suite.e2e.js"
    done
    configure_asset_specs src
    qualify_coverage adopted --refresh-assets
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
if [[ ${SHOPWARE_COVERAGE_ACCEPTANCE:-0} == 1 ]]; then
    configure_asset_specs src/assets
    qualify_coverage restored --refresh-assets
else
    # Give the disposable fixture's other administrator the default username.
    # Both accounts keep their existing passwords.
    sql -e "UPDATE user SET username='original-admin' WHERE username='admin';
            UPDATE user SET username='admin' WHERE username='local-fixture'"
    before=$(sql -e 'CHECKSUM TABLE user, sales_channel_domain, product')
    settings=$(sha256sum .env .runtime/installed .runtime/runner src/composer.lock)
    if ./install.sh --container-only --playwright --demo > "$work/incompatible.log" 2>&1; then
        echo 'Accepted incompatible administrator credentials' >&2
        exit 1
    fi
    grep -F 'Use a fresh shop for --demo or reinstall without --demo.' "$work/incompatible.log"
    [[ $(sql -e 'CHECKSUM TABLE user, sales_channel_domain, product') == "$before" ]]
    [[ $(sha256sum .env .runtime/installed .runtime/runner src/composer.lock) == "$settings" ]]
    [[ ! -e src/custom/plugins/WerklOpenBlogware && ! -e .runtime/openblogware-demo && ! -e .runtime/workflow.lock ]]
fi
echo 'Copied source, restored data, local domains and administrator login verified.'
