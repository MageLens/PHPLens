<!--
Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
-->

# Work on PHPLens

PHPLens provides a local Shopware 6.7 environment with Cypress or Playwright and PHP, JavaScript/TypeScript and Twig coverage. Use [README.md](README.md) for installation and daily commands, [docs/coverage.md](docs/coverage.md) for scenarios and coverage configuration, and [tests/README.md](tests/README.md) for isolated validation.

The installer owns the root Compose project and runs Shopware CLI in the application container. Keep source in `src/`, operational files in `.runtime/`, and database writes on this checkout's local `db` service. Use `npm run test:shopware` for focused installer, test-discovery, instrumentation and reporting checks. Shopware browser coverage collects PHP, standalone JavaScript/TypeScript and server-rendered Twig lines through Cypress or Playwright. Application test paths are configured in `coverage.config.json`. The Shopware installer workflow verifies the Storefront, authenticated Administration, source adoption and restored databases with pinned Chrome.

Follow the [engineering-discipline skill](.agents/skills/engineering-discipline/SKILL.md) for implementation, documentation updates, testing and releases.

## Principle of least astonishment

[MageLens/MageLens](https://github.com/MageLens/MageLens) is the source of truth for shared behavior. A developer moving from MageLens should be able to predict which application and tests a command will run, what changes it will make, how it signals failure and where to find the results.

Before changing a shared workflow, check the equivalent `compose/` code, documentation and tests in MageLens. Match its command names, flags, defaults, test selection, exit codes, report paths, navigation and metric units. For example, a JavaScript line with two statements and one hit counts as one line reached and one of two statements covered. Keep those units distinct.

Use the versioned [MageLens/Core](https://github.com/MageLens/Core) implementation for shared behavior. If a capability is missing, establish the expected behavior in MageLens and extract it into Core. Keep framework-specific setup and probes in this adapter.

Keep Shopware’s application and plugin test paths, disposable builds, Twig probes and application restoration in PHPLens. Distinguish the test outcome from permission to publish. For example, honor Playwright’s expected failures when counting results and retain the publication checks below.

For each change, test the same input and expected result as MageLens, including a failure case. If the framework requires a difference, explain it in the command help or documentation and cover it with a regression test. Preserve existing installations and report readers when aligning behavior.

## Shared tools

Load shared tools from the pinned Core package. When adopting a tool, delete the local implementation and any tracked copies or fallbacks. Keep only verified loading, project configuration and calls to the public API. Test the integration against the pinned release.

## Copyright notices

For new and content-modified first-party files owned by Vitalii Boiko, use `Copyright (c)  PHPLens` (two spaces before `PHPLens`, no years). Keep the existing license identifier and license reference. Use a `/* ... */` block in PHP, JavaScript, TypeScript and stylesheets, and the file format's comment syntax or a `.license` sidecar elsewhere. Untouched MageLens and original SPDX copyright notices remain valid. Preserve third-party copyright notices, contributor credits, author metadata and license text.

`npm run check:copyright` accepts legacy notices in untouched files and requires the new format for added or content-modified first-party files, including their notice sidecars. Local checks inspect staged and working-tree changes to tracked files; add new files to Git before checking. PR checks compare the full candidate against the target branch's merge base. If change detection fails, restore the required Git history or base reference; never replace notices repository-wide to pass a check.

## Choose an installation

Run commands from the repository root. Docker with Compose 2.24.4+, Bash, curl, OpenSSL and tar are required. PHP, Composer, Node and browsers run in containers.

| Selection | Installer option |
| --- | --- |
| Latest stable Shopware 6.7 release | Default |
| Exact Shopware 6.7 release | `--version 6.7.x.y` |
| Cypress | Default |
| Playwright | `--playwright` |
| Coverage demo | `--demo` |
| Automated setup without host DNS or certificate changes | `--container-only [domain]` |
| Separate Compose project | `--project-name NAME` |

This command installs a fresh shop and runs the coverage demo with Playwright.

```bash
./install.sh --container-only --playwright --demo
```

Reinstalling keeps the saved domain, ports, Compose project and runner. Repeat `--container-only` if the environment was installed with it. Coverage and service commands use the saved selection. Keep an existing `COMPOSE_PROJECT_NAME` unchanged when reusing its database.

Installation updates application setup, dependencies, configuration and services. Normal installation also configures host DNS and local certificate trust. Use isolated E2E checks when validating the tooling without changing the user's environment.

## Work on an application

Plugins and themes belong in `src/custom/plugins/`; apps belong in `src/custom/apps/`. Read any scoped `AGENTS.md` before changing an extension.

To use a complete existing project, copy its `composer.json`, `composer.lock`, `bin/console`, `public/index.php` and other application files into `src/` before installation. The copied project's Composer lock controls the Shopware version and dependencies. Supply credentials for its private packages through `COMPOSER_AUTH`, without printing or committing them.

The installer supplies the application URL and the connection to this checkout's local `db` service. For an imported database, restore the dump into the empty local schema before installation. Do not connect setup or test fixtures to a remote shop.

Tooling and image versions are pinned in [dependencies.yaml](dependencies.yaml). Back up application data before upgrades. Use a separate checkout and database for another Shopware version.

Edit original application files in `src/`, rather than generated files in `.runtime/`. Core and third-party dependencies under `src/vendor/` are installed locally and ignored by Git. Inspect Git status before changing generated or vendor content.

## Run scenarios and inspect coverage

Add Cypress scenarios in `src/tests/e2e/cypress/` or `src/custom/plugins/*/tests/e2e/cypress/`. Add Playwright scenarios in `src/tests/e2e/playwright/` or `src/custom/plugins/*/tests/e2e/playwright/`, importing `test` and `expect` from `playwright/support.cjs` to enable coverage collection.

| Command | Purpose |
| --- | --- |
| `./bin/run-coverage` | Run the installed browser suite and generate fresh reports |
| `./bin/run-coverage --start` | Start stopped services, then run coverage |
| `./bin/run-coverage --refresh-cache` | Clear Shopware caches in the disposable application |
| `./bin/run-coverage --refresh-assets` | Force dependency installation during the disposable asset build |
| `./bin/run-coverage --restart-php` | Restart the disposable application before collection |
| `./bin/runner COMMAND` | Run Node, npm or a shell in the selected runner container |
| `./bin/console`, `./bin/composer`, `./bin/shopware-cli` | Work in the application container |
| `./bin/application-compose logs app runner` | Inspect application and browser services |
| `./bin/application-compose stop` | Stop this project's services |
| `./bin/start` | Start the installed environment |

Both browser runners and their warm-up browsers are visible through the same read-only viewer at `https://<domain>:6080/` by default. `RUNNER_VIEW_PORT` overrides the port. Host Node, browsers and a graphical desktop are not required.

Use the pinned Chrome for Testing build for every Cypress and Playwright journey, warm-up and browser recovery check. Do not substitute Electron or bundled Chromium. Record the actual browser name and version in reports; changing the browser requires fresh CI qualification.

Automated browser scenarios disable page-change animations. Uncaught application errors still fail the run.

Open `coverage/index.html` after a successful run. PHP executable lines appear in `coverage/php/`, JavaScript and TypeScript statements in `coverage/js/`, and server-rendered Twig lines and blocks in `coverage/twig/`. Inline scripts and Vue/JSX component sources are not measured. Read the template diagnostics before interpreting Twig percentages.

Coverage includes project PHP and active local extensions. Third-party packages require an explicit `vendorRoots` entry in `coverage.config.json`. Tests, `node_modules` and generated assets are excluded. Eligible unvisited files remain uncovered.

Run installation and coverage one at a time. Do not bypass `.runtime/workflow.lock` or remove it before checking for an active run. Coverage builds a disposable application copy and restores the normal application afterward. It does not start stopped services unless `--start` is passed.

## Validate changes

CI exists to expose real gaps and problems in the user journey: installation, daily commands, Storefront and Administration flows, coverage collection, and recovery. Investigate failures and fix their root causes in the product or test harness. Do not add CI-only workarounds that hide defects, bypass real user paths, weaken assertions or coverage, skip required cases, suppress application errors, or retry away functional failures. Runner setup and resource adaptations must preserve those journeys and acceptance checks. If a supported journey cannot run under the allowed infrastructure constraints, report incomplete coverage and the demonstrated blocker.

For host-side integration checks, install the locked dependencies with `npm ci --ignore-scripts`, then run `npm run test:integration`. Target an existing relevant test first; use the full integration suite for shared orchestration changes. PHP checks live in `tests/*.test.php`; inspect their prerequisites before selecting host or container execution. Use `bash -n`, `node --check` and `php -l` for changed scripts.

Run the full E2E matrix and release qualification in GitHub Actions. Focused local browser reproductions, development and debugging are allowed; use isolated resources, bound RAM/disk use and preserve existing applications. Do not run the full CI suite or E2E matrix locally unless explicitly requested. Static and unit/integration checks remain available locally; `npm run test:integration` limits concurrency to two workers to bound memory use.

Pull requests run three workflows: `Checks` (`checks.yml`: static syntax and actionlint, `npm run test:integration` with no failed or skipped tests, PHP unit checks, Compose project isolation, copyright notices), `Shopware installer` and `Shopware coverage`. The manually started `Release` workflow (`release.yml`) runs all three on a commit of `main` before publishing it. Shopware on Windows is tracked in #18. Actual host feasibility is required; a Linux job cannot stand in for Windows. Missing, skipped, canceled and incomplete required checks block qualification.

Compare complete coverage outcomes between Cypress and Playwright for the same application. Include every measured application, extension and vendor file, PHP lines, JavaScript statements/functions/branches, Twig lines and blocks, source fingerprints and measurement warnings. Equal headline percentages are insufficient. Normalize only host paths, line endings, ordering, run metadata and repeated-hit frequencies; covered/uncovered outcomes, inventories and totals must match. Investigate discrepancies rather than excluding files or allowing a tolerance. The `compare` job of `Shopware coverage` runs this comparison; inspect its result before declaring CI complete.

Local development and CI use the same runner Dockerfile and harness. The pinned Core browser runner pins both Cypress and Playwright and owns the Cypress source patch and regression suite in `@magelens/core/browser-runner/v1`; do not duplicate it in CI scripts or application code. Each Cypress case must pass the eleven runner regressions (nine cookie/authorization journeys, document initialization and a delayed-response check) and record matching source/patch provenance. Review the patch when updating Cypress; remove the source build after an upstream release passes the retained regressions. Existing installations must rerun installation with their saved selections to rebuild the runner.

CI runs on pull requests, including forks, against the exact merge candidate when a maintainer applies the `run-ci` label. `Shopware coverage` also runs when a pull request opens, reopens or receives a new commit. Remove and reapply the label to request a new run of the other workflows after changes. CI is optional for merging. Merges and release tags do not rerun the workflows; the `Release` workflow runs them all. See [tests/README.md](tests/README.md) for the checks each workflow runs.

Fix failures, push a new candidate and request CI again. Rerun all jobs on the final candidate. Publish only through the `Release` workflow; see [Publish a release](tests/README.md#publish-a-release). Do not merge or publish unless requested.

## Preserve application data and report integrity

- Keep original source bytes and PHP line numbers unchanged during coverage. Instrument disposable copies and retain source-hash and symlink checks.
- Keep warm-up separate from collection. Fresh run IDs and zero-hit baselines must exclude stale and warm-up execution.
- Preserve fixture and collection cleanup and restore the normal application after failures or interruptions.
- Retain checks for matching run IDs, unchanged source and all tests passing before reports and badges are published. Skipped or pending tests are not a successful run.
- Never print or commit Composer auth, `.env` files, certificates or credential volumes. Do not prune unrelated Docker resources or remove an existing application's volumes.
- Preserve dependency pins and lockfiles together. Do not publish a release unless requested.
- Exclude generated runtime files, coverage reports and incidental badge changes from unrelated work. Report which validation actually passed and any checks blocked by unavailable services, images, repositories or credentials.
