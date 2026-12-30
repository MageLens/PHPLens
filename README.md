<!--
Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
-->

# Shopware local development

Docker with Compose 2.24.4 or newer, Bash, curl, OpenSSL and tar are required. PHP, Shopware CLI, Composer and Node run in the application container. The first Compose command downloads Core. Later runs verify and reuse the archive in `${XDG_CACHE_HOME:-$HOME/.cache}/magelens/core`.

## Quick start

### Docker Compose

Run one of these commands in an empty directory. It downloads PHPLens and creates a Storefront and Administration using the latest stable Shopware 6.7 release. When it finishes, it shows the installed PHPLens version and the shop URLs.

**Development** installs the latest code from `main`:

```bash
bootstrap=$(curl -fsSL https://raw.githubusercontent.com/MageLens/PHPLens/main/bootstrap.sh) && bash -c "$bootstrap" -- --dev shopware.test
```

**Stable** installs the latest stable PHPLens release. Pending: no release is published yet, so the command only points to the development version.

```bash
bootstrap=$(curl -fsSL https://raw.githubusercontent.com/MageLens/PHPLens/main/bootstrap.sh) && bash -c "$bootstrap" -- shopware.test
```

### Run the coverage demo

To **install the demo** in an empty directory, add `--demo` to the development command.

```bash
bootstrap=$(curl -fsSL https://raw.githubusercontent.com/MageLens/PHPLens/main/bootstrap.sh) && bash -c "$bootstrap" -- --dev --demo
```

From a checkout or an existing installation, run the following command in the directory containing `install.sh`.

```bash
./install.sh --demo
```

Use a disposable local shop with the default Shopware administrator login. The installer adds CoverageProbe, runs the sample tests and prints the coverage report URL. Cypress is the default. For Playwright, use `./install.sh --playwright --demo` or add `--playwright` before `--demo` in the bootstrap command.

To rerun the demo, use `./bin/run-coverage` or `./bin/run-coverage --start` if services are stopped.

Open the printed URL or `coverage/index.html`. Under **Coverage by report**, select **Twig lines** and open `probe-products.html.twig`. All three headings on lines 8, 10 and 12 should be covered. [See the Twig demo](docs/shopware-twig-coverage.md).

### Installation options

The bootstrap commands accept the `./install.sh` options below. Use `--version` to select the Shopware version. If the installer stops, fix the reported problem and rerun `./install.sh` in the same directory with the same domain and all original installer options, including `--version` and `--container-only` if used. Omit `--dev`, which only selects the PHPLens download.

From an existing checkout, run the installer directly.

```bash
./install.sh shopware.test
```

To install an exact Shopware 6.7 release in a fresh checkout, pass `--version`.

```bash
./install.sh shopware.test --version 6.7.16.1
```

If `src/composer.lock` already exists, the installer uses its Shopware version. Any supplied `--version` must match the lockfile.

Open `https://shopware.test/` or `https://shopware.test/admin`. The fresh-install administrator is `admin` with password `shopware`. Restored shops keep their own users. The installer binds HTTP and HTTPS to loopback, adds the selected hostname to the hosts file, and trusts the checkout's Caddy CA on macOS or Debian/Ubuntu. Keep the private CA files under `.runtime/caddy/` local. Under WSL these host steps apply to the Linux distribution.

For automation, use `--container-only` to perform all HTTPS checks on the Compose network. To run beside Magento or another shop, select a different project, domain and free ports. The installer saves those settings for daily commands.

```bash
APPLICATION_PORT=18080 APPLICATION_HTTPS_PORT=18443 RUNNER_VIEW_PORT=16080 \
  ./install.sh --container-only --project-name client-shop client-shop.test
```

Commands check every Compose service and the database volume against the checkout path. Removing the containers leaves the volume protected. Run commands from the owning checkout or choose a separate project for another shop.

## Work on the shop

Shopware lives in `src/`. Put plugins and themes under `src/custom/plugins/`, and apps under `src/custom/apps/`. Version application source and Composer lockfiles. Keep local environment files, keys, vendor packages, caches, uploads and compiled assets out of Git.

| Command | Purpose |
| --- | --- |
| `./bin/console plugin:refresh` | Discover Shopware plugins |
| `./bin/shopware-cli --version` | Run the pinned Shopware CLI |
| `./bin/composer install` | Install the application's locked dependencies |
| `./bin/application-compose logs app` | Inspect web and PHP logs |
| `./bin/application-compose exec redis redis-cli flushdb` | Clear the Shopware caches in Redis |
| `./bin/application-compose logs redis` | Inspect the cache service |
| `./bin/application-compose stop` | Stop this shop and keep its database |
| `./bin/start` | Start the saved project |
| `./install.sh` | Recheck the installation and recompile assets |

Installation starts Redis and stores the Shopware object and HTTP caches there. Redis is available only on the Compose network and keeps nothing on disk, so stopping the shop empties the cache. `cache:clear` rebuilds the application container but does not clear Redis. Existing shops rerun `./install.sh` to switch to Redis.

## Use an existing project

Copy a complete Shopware 6.7 project into `src/` before installing. Include its `composer.json`, `composer.lock`, `bin/console`, `public/index.php`, project configuration, extensions and any required media and application secrets. The lock must include `shopware/core`, `shopware/storefront` and `shopware/administration`. Supply private package credentials via `COMPOSER_AUTH`. The effective database and application URL for setup and web requests come from this checkout's Compose services.

The installer reserves `src/config/packages/dev/zz-phplens/` for a read-only mount. Leave it empty. Use regular directories for the mount path and `src/var/cache/` because setup clears compiled development caches.

Shopware's built-in pools and pools that inherit the default Redis provider use local Redis. Explicit providers for custom pools, carts, number ranges and sessions can still point to shared servers. Check these settings and any later overrides in `config/services*` before installation. The installer reports Redis addresses by file and line without printing credentials.

An empty local database receives the standard Shopware installation. To use a backup, start only the project database and restore the dump into its empty schema **before** installation. Use the same project name for both commands.

```bash
COMPOSE_PROJECT_NAME=client-shop ./bin/application-compose up -d --wait db
COMPOSE_PROJECT_NAME=client-shop ./bin/application-compose exec -T db \
  mariadb -ushopware -pshopware shopware < /path/to/local-shop.sql
./install.sh --project-name client-shop client-shop.test
```

For a restored Storefront the installer adds a local URL while preserving its existing domains. If it lists multiple candidates, repeat the command with `--domain-id ID` to select the source language, currency and sales channel. The database must match the project's locked core migrations. For an interrupted database initialization, restore a complete backup or start a separate checkout with a new project and empty volume. After an interrupted download, reuse the same checkout and command. If a hard interruption left `.runtime/workflow.lock`, check for a running installer and setup container before removing that empty lock directory.

Container and tooling versions are pinned in `dependencies.yaml`. The Shopware coverage path is under qualification; release readiness requires the Shopware coverage workflow to pass for both runners.

## Parse a Twig template

`./install.sh` installs the Twig parser from GitHub with Composer. The parser uses the local Shopware application's Twig environment. Existing shops can rerun `./install.sh` to install it.

Pass a file path relative to `src/`. The command prints source units, block definitions, and template references as JSON. Computed targets are marked unresolved.

```bash
./bin/parse-twig custom/plugins/CustomBlog/src/Resources/views/storefront/page/blog/index.html.twig
```

## Run browser tests with coverage

Installation provisions Cypress by default. Select Playwright with `./install.sh --playwright`; reinstalling preserves the saved runner. To select the runner through the environment, for example in CI, set `PHPLENS_RUNNER=cypress` or `PHPLENS_RUNNER=playwright`. The former `MAGELENS_RUNNER` is still read when `PHPLENS_RUNNER` is unset and prints a deprecation notice. After upgrading tooling, rerun installation before collecting coverage.

To change or repair the saved runner, run `./install.sh --runner=cypress` or `./install.sh --runner=playwright` with your original installation options. Installer options take precedence over `PHPLENS_RUNNER`, which takes precedence over the saved runner. During coverage the runner is an assertion. If the saved installation kind or checkout cannot be verified, restore this checkout's verified profile backup first.

```bash
./bin/run-coverage
./bin/run-coverage --start
```

The command runs all configured browser scenarios, collecting HTTP PHP coverage, original-source JavaScript/TypeScript coverage, and server-rendered Twig coverage. It builds a disposable application copy with its own cache and restores the normal application afterward. Inline scripts, Vue/JSX component sources, CLI commands and background workers are not measured. Unsupported JavaScript component sources are listed in `coverage/javascript-scope.json`.

The coverage overview and the PHP, JavaScript/TypeScript, and Twig reports use the shared MageLens Core theme. Keep the report directory together when copying it for offline viewing.

The Twig report links each eligible template to its original source, with line and block coverage shown separately. Line coverage counts rendered text and output, block entry, condition and loop evaluation, and identifiable branch clauses. A covered condition line means the expression was evaluated. Multiple measured units on one line share a line result. Branch clauses that cannot be attributed when control tags share an opening line are identified in the template's diagnostics. Comments, whitespace, and tags without a probe appear as unmeasured. Warm-up requests and client-side Administration templates are excluded. A parse error reports its source location and prevents report publication.

See the [Twig coverage demo](docs/shopware-twig-coverage.md) for the code, browser checks, and recorded line and block hits for each case.

Application tests default to:

| Runner | Default locations |
| --- | --- |
| Cypress | `cypress/e2e/**/*.cy.js`, `src/tests/e2e/cypress/**/*.cy.{js,ts}`, `src/custom/plugins/*/tests/e2e/cypress/**/*.cy.{js,ts}` |
| Playwright | `playwright/e2e/**/*.spec.{js,ts}`, `src/tests/e2e/playwright/**/*.spec.{js,ts}`, `src/custom/plugins/*/tests/e2e/playwright/**/*.spec.{js,ts}` |

`./bin/run-coverage` and both browser configurations use these defaults when `coverage.config.json`, its `tests` section or the selected runner's entry is missing. A runner's entry replaces its defaults. The root `tests/` directory is reserved for PHPLens tooling and is excluded from discovery.

Use checkout-relative paths that stay inside the checkout. Empty lists and invalid patterns are configuration errors. If no specs match, coverage lists the patterns it searched and exits with status 3. Services, Redis, fixtures and the last published report stay unchanged, even with `--start`.

Coverage excludes the specs discovered for both runners. Narrowing a glob from `src/**/*.e2e.js` to `src/assets/**/*.e2e.js` leaves neighboring application files in scope.

Keep helpers and fixtures in `tests/` or a dedicated test folder. Folders named `__tests__`, `cypress`, `playwright`, `e2e`, `scenarios`, `specs`, `acceptance`, `fixtures` or `*-fixtures` within a source root are treated as test-only when they contain a matching spec. You can list helpers under `javascript.exclude` to document the reason for an exclusion. The configured files must exist within the selected JavaScript roots.

For your own shop, create at least one application spec before running coverage. For a storefront smoke test on a stock Shopware install, visit `/`, check that the main content is visible, and include `vendor/shopware/storefront/Controller` in `vendorRoots` to measure the PHP that handled the request.

```json
{
  "tests": {
    "playwright": [
      "src/tests/acceptance/**/*.spec.{js,ts}",
      "src/custom/plugins/*/tests/acceptance/**/*.spec.{js,ts}"
    ]
  }
}
```

In this example Playwright uses the configured paths and Cypress keeps its defaults. Playwright scenarios import `test` and `expect` from the checkout's `playwright/support.cjs`, for example `../../../../playwright/support.cjs` from `src/tests/e2e/playwright/` and `../../../../../../../playwright/support.cjs` from `src/custom/plugins/<Plugin>/tests/e2e/playwright/`. Existing custom test fixtures can be wrapped with the exported `withCoverage(baseTest)`. Cypress scenarios use the configured root support file automatically. Retain application-specific helpers when integrating an existing suite.

Coverage includes project PHP and active local extensions. Third-party source requires `vendorRoots`. Twig also includes application views, enabled local plugins and apps, and themes used or inherited by active storefronts. A parent or partial outside that scope can still render.

JavaScript and TypeScript coverage includes standalone source files under extension `Resources/app/storefront/src` and `Resources/app/administration/src`, plus project `assets/`. This includes files in `Setup/` and `tailwind/` subdirectories. Tests and generated assets are excluded. Eligible files that never execute remain uncovered. Configure exclusions and required JavaScript execution through the `javascript` settings in `coverage.config.json`.

Open `https://<domain>:6080/` to watch the browser; set `RUNNER_VIEW_PORT` to choose a different free port. Reports are available at `https://<domain>/coverage/index.html` after successful collection, source verification and cleanup, and locally in `coverage/`. Nondefault HTTPS ports are included in the printed URL. Failed, skipped or interrupted suites do not publish a success report.

`--refresh-cache` clears Shopware caches in the disposable application. `--refresh-assets` forces dependency installation during its asset builds. `--restart-php` restarts the disposable application before collection. Use `./bin/runner COMMAND` to work in the selected browser container.

Optional fixture hooks live in `src/tests/coverage/hooks.php` or an active extension’s `tests/coverage/hooks.php`. Hooks receive `before`, `prepare` or `cleanup`; `prepare` writes one JSON value to stdout, optionally containing `warmupPaths`. Other diagnostics belong on stderr. Hooks and browser scenarios operate on this checkout’s local database. Cleanup runs after failures and interruptions; do not remove the workflow lock while a run remains active.
