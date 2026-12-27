<!--
Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
-->

# PHPLens coverage

PHPLens currently collects PHP, JavaScript/TypeScript, and server-rendered Twig coverage for Shopware 6. See the [browser test setup](../README.md#run-browser-tests-with-coverage) and [Twig coverage demo](shopware-twig-coverage.md).

## Shopware 6 coverage dependencies

| Dependency | Role | Version source |
| --- | --- | --- |
| [PCOV](https://github.com/MageLens/PCOV) | Collects PHP line coverage from HTTP requests and exports native coverage records | [Core tag](../package.json) |
| `phpunit/php-code-coverage` | Processes PHP line coverage and generates Clover output | [Core tag](../package.json) |
| Cypress and `@cypress/code-coverage`, or Playwright (`@playwright/test`) | Run browser scenarios and collect Istanbul counters through the selected runner | `CORE_VERSION` in [dependencies.yaml](../dependencies.yaml) |
| Istanbul (`istanbul-lib-instrument`, `istanbul-lib-coverage`, `istanbul-lib-report`, `istanbul-reports`) | Instruments standalone JavaScript and TypeScript, merges counters, and generates coverage data | [npm lockfile](../package-lock.json) |
| `magelens/twig-code-coverage` | Parses templates using the application's Twig environment. PHPLens records server-side execution with its Twig extension. | [Twig parser Composer lockfile](../docker/shopware/twig-parser/composer.lock) |
| MageLens Core (`@magelens/core`) | Provides the shared HTML theme for the overview and coverage reports | [npm lockfile](../package-lock.json) |

[`dependencies.yaml`](../dependencies.yaml) also pins the Shopware CLI, Chrome for Testing, and container images. Use [`coverage.config.json`](../coverage.config.json) to select test paths and coverage scope.

## Twig coverage

The Twig report shows executed source lines and block definitions separately. Eligible templates that never render remain in the report. Coverage measures server-rendered Twig, including Storefront templates. Client-side Administration templates and inline JavaScript are outside its scope.

Open `coverage/twig/index.html` after a successful run. See the [Twig coverage demo](shopware-twig-coverage.md) for examples of what the report measures.

## Run coverage

Install from the repository root with `./install.sh`. Cypress is the default. To use Playwright, run `./install.sh --playwright`. Reinstallation preserves the saved runner unless you select another one.

The defaults now include `cypress/e2e/**/*.cy.js` and `playwright/e2e/**/*.spec.{js,ts}` at the checkout root. Rerun `./install.sh` after upgrading to rebuild the runner and save the checkout profile. An empty selection exits 3 before services, caches or reports change.

Add Cypress specs under `src/tests/e2e/cypress/` using `*.cy.js` or `*.cy.ts`, or Playwright specs under `src/tests/e2e/playwright/` using `*.spec.js` or `*.spec.ts`. Plugin specs under `src/custom/plugins/*/tests/e2e/cypress/` and `src/custom/plugins/*/tests/e2e/playwright/` also run by default. Set `tests.cypress` or `tests.playwright` in `coverage.config.json` to replace the corresponding default globs. Playwright specs directly in `src/tests/e2e/playwright/` can import `test` and `expect` from `../../../../playwright/support.cjs`. For an existing fixture, wrap its test object with `withCoverage(baseTest)` from the same support file.

Run `./bin/run-coverage` from the repository root. The command builds a disposable application copy, warms the configured pages before starting collection, and restores the normal application afterward. All configured tests must pass before the report is published.

Playwright honors expected failures and successful retries. A skipped final attempt blocks publication. Every executed attempt must complete coverage collection without uncaught application errors, even with `test.fail()`.

| Option | Effect |
| --- | --- |
| `--start` | Starts stopped application and runner services |
| `--refresh-cache` | Clears Shopware caches in the disposable application |
| `--refresh-assets` | Forces dependency installation during the disposable asset build |
| `--restart-php` | Restarts the disposable application before collection |

Watch the browser at `https://<domain>:6080/`. Set `RUNNER_VIEW_PORT` to use another port. Run `./bin/runner COMMAND` to execute a command in the selected runner container.

## Configure coverage scope

PHP coverage measures executable lines in HTTP requests. CLI commands and background workers are outside the collection scope. Coverage includes project PHP and active local extensions. Add third-party source directories to `vendorRoots` in `coverage.config.json` using paths relative to `src/`. For a stock Shopware Storefront smoke test, add `vendor/shopware/storefront/Controller` to include eligible controller code.

JavaScript and TypeScript coverage instruments standalone source files under project `assets/` and extension `Resources/app/storefront/src/` and `Resources/app/administration/src/` directories. The headline metric counts statements. Eligible files that never execute remain uncovered. Configure library grouping, exclusions, and required execution through `javascript.libraries`, `javascript.exclude`, and `javascript.requiredExecuted`. The inventory and unsupported component sources are listed in `coverage/javascript-scope.json`.

## Reports and artifacts

Open the URL printed by `./bin/run-coverage` or open `coverage/index.html` locally. Keep the whole directory together when sharing a report so its relative links work.

| Path | Contents |
| --- | --- |
| `coverage/php/index.html` | PHP executable lines |
| `coverage/php/clover.xml` | PHP Clover report |
| `coverage/js/index.html` | JavaScript and TypeScript coverage |
| `coverage/twig/index.html` | Twig line and block coverage |
| `coverage/summary.json` | Run ID and headline coverage metrics |
| `coverage/raw/php/<run-id>/` | Raw PHP request records |
| `.nyc_output/out.json` | Merged Istanbul counters |
| `cypress/screenshots/` | Cypress failure screenshots |
| `coverage/playwright-artifacts/` | Playwright failure screenshots and traces |
