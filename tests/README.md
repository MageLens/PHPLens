<!--
Copyright (c)  PHPLens
SPDX-License-Identifier: Elastic-2.0
License: see LICENSE in the repository root.
-->

# Test your installation

Run `npm run test:shopware` for installer, test-discovery, instrumentation, reporting and coverage orchestration checks. The **Shopware installer** Actions workflow installs an isolated fresh shop, logs in through Chrome for Testing, exercises copied source and a restored local database, and checks persistence after restarting. Dispatch this workflow directly or apply the `run-ci` label to its pull request.

The **Shopware coverage** Actions workflow qualifies both Cypress and Playwright against an exact Shopware 6.7 reference version. It verifies fresh, adopted and restored projects, authenticated Administration, Storefront lazy loading, original-source PHP, JavaScript and Twig reports and complete covered/uncovered equivalence between runners. It runs when a pull request opens, reopens, or receives a new commit. You can also dispatch it or apply `run-ci`. Twig coverage verifies that warm-up-only output stays uncovered. Local checks and image builds do not replace this qualification.

## Shared and platform checks

`npm run test:integration` runs the shared checks in `tests/*.test.cjs`: behaviour every supported platform relies on, such as domain and Compose project handling, the runner helper, warm-up paths, coverage exclusions, dependency pins and report rules. Each platform keeps its own defaults and setup in its own suite; for Shopware that is `tests/shopware/`, run with `npm run test:shopware`. Install the locked dependencies with `npm ci --ignore-scripts` first. Both commands limit concurrency to two workers to bound RAM use.

Focused local browser reproductions, development and debugging are allowed with isolated resources and bounded RAM/disk use. Local results do not replace the GitHub Actions workflows.

## Run CI

All workflows run on a pull request when a maintainer applies the `run-ci` label; **Shopware coverage** also runs when a pull request opens, reopens or receives a new commit. Remove and reapply the label to run the others again for an updated candidate. CI is optional for merging.

| Workflow | Checks |
| --- | --- |
| **Checks** | Static syntax of every tracked script and actionlint; `npm run test:integration` with zero failed, cancelled, skipped and todo tests; PHP unit checks (`collection.test.php`); Compose project isolation; copyright and license notices |
| **Shopware installer** | Fresh, adopted and restored shops, Storefront and authenticated Administration through Chrome for Testing, persistence after restart |
| **Shopware coverage** | Both runners, coverage reports and their comparison, PHP report rules in the coverage image, runner recovery and the Cypress runner regressions |

Inspect a run with:

```bash
gh run list --workflow checks.yml --branch BRANCH
gh run view RUN_ID
```

## Publish a release

The **Release** workflow qualifies a commit of `main` and publishes it. It creates the tag and the GitHub release that the stable installation command downloads. No images are published; installation builds them locally.

1. In a pull request, set the new `X.Y.Z` version in `package.json` and `package-lock.json`. Move the Unreleased entries to a new `## X.Y.Z - YYYY-MM-DD` section above all earlier releases. Use the same version and a valid calendar date. Merge the pull request.
2. Start the workflow with `gh workflow run release.yml --ref main`. It stops early if the version, changelog or tag is not ready, then runs all three workflows above on that commit.
3. Approve the `release` environment when the checks have passed. A repository administrator must add required reviewers to this environment; without them the release is published without a pause.

Publication requires every job of the run to succeed. A missing, skipped, cancelled or failed job blocks it. After an infrastructure failure, rerun the failed jobs of the same run. If a coverage job failed, rerun all jobs, because the comparison needs both reports from the same attempt. After a code change, put its changelog entry in the section of the version being released and start again from step 2; first cancel a run that still waits for approval, because only one release runs at a time.

Do not merge changes to `.github/workflows/` until the release is published. GitHub refuses to publish a commit whose workflow files differ from `main`, so the run stops and a new one is needed.

The workflow creates the tag at the qualified commit before publishing. If the tag already exists, publication stops. If publication fails after tag creation, inspect the tag and any draft release before retrying. The workflow refuses to reuse an existing tag.

The release contains `qualification.json` with the commit, Git tree, run and job results.

## Focused checks

`bash tests/project-isolation.sh` starts two lightweight checkouts with distinct project names, domains and dynamically assigned ports. Stopping and removing one project's services and volumes must leave the other project's service and data available. It removes both projects when it finishes.

The pinned Core browser runner pins both Cypress and Playwright and owns the Cypress source patch and regression suite in `@magelens/core/browser-runner/v1`. `coverage/cypress-runner-results.json` records its upstream commit and patch digest. Shopware coverage runs the eleven isolated runner regressions (nine cookie/authorization journeys, document initialization and a delayed-response check) for Cypress. For focused local investigation in an installed runner, use `./bin/runner node /opt/magelens/regressions/run.cjs`. To run only the restart checks against a built runner image, use `bash tests/runner-container.sh IMAGE`.
