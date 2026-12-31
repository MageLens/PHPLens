/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const fs = require('node:fs');
const {spawnSync} = require('node:child_process');

const publishJob = 'Publish release';
// GitHub reports the jobs of a called workflow as "calling job / job".
const expectedJobs = [
    'Validate candidate',
    'Checks / Static syntax and workflow checks',
    'Checks / Integration and PHP unit checks',
    'Checks / Compose project isolation',
    'Checks / Copyright and license notices',
    'Shopware installer / install',
    'Shopware coverage / coverage (cypress)',
    'Shopware coverage / coverage (playwright)',
    'Shopware coverage / compare',
];

function releaseNotes(changelog, version) {
    const sections = changelog.replaceAll('\r\n', '\n').split(/^## /m).slice(1).map(section => {
        const [title, ...lines] = section.split('\n');
        return {title, body: lines.join('\n').trim()};
    });
    if (sections.some(({title, body}) => title === 'Unreleased' && body)) {
        throw new Error('CHANGELOG.md still has Unreleased entries. Move them to the section of this version.');
    }
    const section = sections.find(({title}) => title !== 'Unreleased');
    const heading = section?.title.match(/^(\S+) - (\d{4}-\d{2}-\d{2})$/);
    if (!heading || heading[1] !== version) {
        throw new Error(`The newest release in CHANGELOG.md must be headed "## ${version} - YYYY-MM-DD".`);
    }
    // Date normalizes some impossible days into the next month.
    const date = new Date(heading[2]);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== heading[2]) {
        throw new Error(`The CHANGELOG.md section for ${version} has an invalid date: ${heading[2]}.`);
    }
    if (!section.body) throw new Error(`The CHANGELOG.md section for ${version} is empty.`);
    return `${section.body}\n`;
}

function verifyJobs({total_count: total, jobs}, sha) {
    if (total !== jobs.length) throw new Error(`The job list is incomplete: ${jobs.length} of ${total} jobs.`);
    const missing = new Set(expectedJobs);
    const verified = jobs.filter(({name}) => name !== publishJob).map(({name, conclusion, head_sha: commit}) => {
        if (!missing.delete(name)) throw new Error(`Unexpected job: ${name}`);
        if (commit !== sha) throw new Error(`${name} ran on another commit: ${commit}`);
        if (conclusion !== 'success') throw new Error(`${name} did not succeed: ${conclusion ?? 'unfinished'}`);
        return {name, conclusion};
    });
    if (missing.size) throw new Error(`Missing job: ${[...missing].join(', ')}`);
    return verified;
}

const git = (...args) => spawnSync('git', args, {encoding: 'utf8'});
const revision = name => {
    const {status, stdout, stderr} = git('rev-parse', '--verify', name);
    if (status !== 0) throw new Error(stderr.trim());
    return stdout.trim();
};

function prepare(notesFile) {
    if (process.env.GITHUB_REF !== 'refs/heads/main') throw new Error('Start the release from main.');
    // actions/checkout points origin/main at the commit of the run, so ask the remote for the current main.
    const fetched = git('fetch', '--quiet', 'origin', 'refs/heads/main');
    if (fetched.status !== 0) throw new Error(`Could not fetch main: ${fetched.stderr.trim()}`);
    if (git('merge-base', '--is-ancestor', 'HEAD', 'FETCH_HEAD').status !== 0) {
        throw new Error('The release commit is not part of main.');
    }
    // GITHUB_TOKEN cannot create a release for a commit whose workflow files differ from the default branch.
    if (git('diff', '--quiet', 'HEAD', 'FETCH_HEAD', '--', '.github/workflows').status !== 0) {
        throw new Error('Workflow files changed on main after this commit. Start a new release from the current main.');
    }
    const {version} = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)) {
        throw new Error(`The package.json version must be X.Y.Z, got ${version}.`);
    }
    const notes = releaseNotes(fs.readFileSync('CHANGELOG.md', 'utf8'), version);
    const tag = `v${version}`;
    const lookup = git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`);
    if (lookup.status !== 0) throw new Error(`Could not look up tag ${tag}: ${lookup.stderr.trim()}`);
    if (lookup.stdout) throw new Error(`Tag ${tag} already exists.`);
    fs.writeFileSync(notesFile, notes);
    console.log(`tag=${tag}`);
}

function qualify(jobsFile, recordFile) {
    const {readJson} = require('@magelens/core/shared-coverage/v1/data');
    const {GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT} = process.env;
    const commit = revision('HEAD');
    fs.writeFileSync(recordFile, JSON.stringify({
        commit,
        tree: revision('HEAD^{tree}'),
        run: `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`,
        attempt: Number(GITHUB_RUN_ATTEMPT),
        jobs: verifyJobs(readJson(jobsFile), commit),
    }, null, 2) + '\n');
}

module.exports = {expectedJobs, publishJob, releaseNotes, verifyJobs};

if (require.main === module) {
    const [command, ...files] = process.argv.slice(2);
    try {
        if (command === 'prepare' && files.length === 1) prepare(...files);
        else if (command === 'qualify' && files.length === 2) qualify(...files);
        else throw new Error('Usage: release.cjs prepare NOTES | qualify JOBS RECORD');
    } catch (error) {
        console.error(`Release: ${error.message}`);
        process.exitCode = 1;
    }
}
