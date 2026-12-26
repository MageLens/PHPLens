/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const {load: parseYaml} = require('js-yaml');
const {expectedJobs, publishJob, releaseNotes, verifyJobs} = require('./ci/release.cjs');

const script = path.join(__dirname, 'ci/release.cjs');
const sha = 'a'.repeat(40);
const changelog = (unreleased = '', notes = '- Add releases.\n') =>
    `# Release notes\n\n## Unreleased\n${unreleased}\n## 2.0.0 - 2026-12-30\n\n${notes}\n## 1.9.4 - 2026-11-14\n\n- Older.\n`;
const jobList = change => {
    const jobs = expectedJobs.map(name => ({name, status: 'completed', conclusion: 'success', head_sha: sha}));
    jobs.push({name: publishJob, status: 'in_progress', conclusion: null, head_sha: sha});
    change?.(jobs);
    return {total_count: jobs.length, jobs};
};

function repository(t, files = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const directory = path.join(root, 'checkout');
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test',
        '-c', 'commit.gpgsign=false', ...args], {cwd: directory, encoding: 'utf8', stdio: 'pipe'}).trim();
    execFileSync('git', ['init', '-q', '--bare', path.join(root, 'origin')]);
    execFileSync('git', ['init', '-q', '-b', 'main', directory]);
    for (const [name, content] of Object.entries({'package.json': '{"version": "2.0.0"}', 'CHANGELOG.md': changelog(), ...files})) {
        fs.writeFileSync(path.join(directory, name), content);
    }
    git('add', '.');
    git('commit', '-qm', 'Candidate');
    git('remote', 'add', 'origin', path.join(root, 'origin'));
    git('push', '-q', 'origin', 'main');
    const run = (args, env = {}) => spawnSync(process.execPath, [script, ...args], {cwd: directory, encoding: 'utf8',
        env: {...process.env, GITHUB_REF: 'refs/heads/main', ...env}});
    // Like actions/checkout, which points origin/main at the commit of the run even when main has moved.
    const checkout = commit => {
        git('checkout', '-q', '--detach', commit);
        git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    };
    return {root, directory, git, run, checkout, read: name => fs.readFileSync(path.join(directory, name), 'utf8')};
}

test('release notes come only from the newest section, with or without an empty Unreleased heading', () => {
    assert.equal(releaseNotes(changelog(), '2.0.0'), '- Add releases.\n');
    assert.equal(releaseNotes(changelog().replaceAll('\n', '\r\n'), '2.0.0'), '- Add releases.\n');
    assert.equal(releaseNotes(changelog().replace('## Unreleased\n', ''), '2.0.0'), '- Add releases.\n');
    assert.throws(() => releaseNotes(changelog(), '1.9.4'), /newest.*1\.9\.4/);
    assert.throws(() => releaseNotes(changelog().replace('2026-12-30', 'TBD'), '1.9.4'), /newest.*1\.9\.4/);
});

test('release dates must be real calendar dates', () => {
    const notes = date => releaseNotes(changelog().replace('2026-12-30', date), '2.0.0');
    assert.equal(notes('2028-02-29'), '- Add releases.\n');
    for (const date of ['2026-02-31', '2026-02-29', '2026-04-31', '2026-13-01', '2026-01-00']) {
        assert.throws(() => notes(date), /invalid date/, date);
    }
});

test('release notes are refused when the section is missing, undated or empty, or entries are unreleased', () => {
    assert.throws(() => releaseNotes(changelog(), '2.0.1'), /newest.*2\.0\.1/);
    assert.throws(() => releaseNotes(changelog(), '2.0'), /newest.*2\.0/);
    assert.throws(() => releaseNotes(changelog().replace(' - 2026-12-30', ''), '2.0.0'), /newest.*2\.0\.0/);
    assert.throws(() => releaseNotes(changelog().replace('2026-12-30', 'TBD'), '2.0.0'), /newest.*2\.0\.0/);
    assert.throws(() => releaseNotes(changelog('', ''), '2.0.0'), /section for 2\.0\.0 is empty/);
    assert.throws(() => releaseNotes(changelog('\n- Pending.\n'), '2.0.0'), /Unreleased/);
});

test('a candidate on main with a new version is accepted', t => {
    const f = repository(t);
    const result = f.run(['prepare', 'notes.md']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'tag=v2.0.0\n');
    assert.equal(f.read('notes.md'), '- Add releases.\n');
});

test('an approved candidate stays valid after main moved on', t => {
    const f = repository(t);
    f.git('commit', '-q', '--allow-empty', '-m', 'Next');
    f.git('push', '-q', 'origin', 'main');
    f.checkout('HEAD~1');
    assert.equal(f.run(['prepare', 'notes.md']).status, 0);
});

test('an unsuitable candidate is refused before the long checks', async t => {
    const refused = (f, message, env) => {
        const result = f.run(['prepare', 'notes.md'], env);
        assert.equal(result.status, 1);
        assert.match(result.stderr, message);
        assert.equal(result.stdout, '');
    };
    await t.test('another branch', t => refused(repository(t), /Start the release from main/, {GITHUB_REF: 'refs/heads/topic'}));
    await t.test('a package version matching only historical notes', t =>
        refused(repository(t, {'package.json': '{"version": "1.9.4"}'}), /newest.*1\.9\.4/));
    await t.test('a commit that is not on main', t => {
        const f = repository(t);
        f.git('commit', '-q', '--allow-empty', '-m', 'Dropped from main');
        f.checkout('HEAD');
        refused(f, /not part of main/);
    });
    await t.test('a commit with older workflow files than main', t => {
        const f = repository(t);
        fs.mkdirSync(path.join(f.directory, '.github/workflows'), {recursive: true});
        fs.writeFileSync(path.join(f.directory, '.github/workflows/checks.yml'), 'name: Checks\n');
        f.git('add', '.');
        f.git('commit', '-qm', 'Change a workflow');
        f.git('push', '-q', 'origin', 'main');
        f.checkout('HEAD~1');
        refused(f, /Workflow files changed on main/);
    });
    await t.test('an unreachable main', t => {
        const f = repository(t);
        f.git('remote', 'set-url', 'origin', path.join(f.root, 'missing'));
        refused(f, /Could not fetch main/);
    });
    for (const version of ['2.0', '2.0.0-rc1', 'v2.0.0', '02.0.0']) {
        await t.test(`version ${version}`, t => refused(repository(t, {'package.json': JSON.stringify({version})}), /version must be X\.Y\.Z/));
    }
    await t.test('an existing tag', t => {
        const f = repository(t);
        f.git('push', '-q', 'origin', 'HEAD:refs/tags/v2.0.0');
        refused(f, /v2\.0\.0 already exists/);
    });
    await t.test('a failed tag lookup', t => {
        const f = repository(t);
        const commands = path.join(f.root, 'commands');
        const git = execFileSync('bash', ['-c', 'command -v git'], {encoding: 'utf8'}).trim();
        fs.mkdirSync(commands);
        fs.writeFileSync(path.join(commands, 'git'), `#!/usr/bin/env bash\n[[ $1 != ls-remote ]] || exit 128\nexec '${git}' "$@"\n`, {mode: 0o755});
        refused(f, /Could not look up/, {PATH: `${commands}:${process.env.PATH}`});
    });
});

test('a complete successful run is qualified and recorded', t => {
    const f = repository(t);
    const head = f.git('rev-parse', 'HEAD');
    const list = jobList(jobs => jobs.forEach(job => { job.head_sha = head; }));
    fs.writeFileSync(path.join(f.directory, 'jobs.json'), JSON.stringify(list));
    const result = f.run(['qualify', 'jobs.json', 'qualification.json'], {GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_REPOSITORY: 'MageLens/PHPLens', GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: '2'});
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(f.read('qualification.json')), {
        commit: head, tree: f.git('rev-parse', 'HEAD^{tree}'),
        run: 'https://github.com/MageLens/PHPLens/actions/runs/42', attempt: 2,
        jobs: expectedJobs.map(name => ({name, conclusion: 'success'})),
    });
});

test('an incomplete or unsuccessful run is refused', async t => {
    assert.equal(verifyJobs(jobList(), sha).length, expectedJobs.length);
    const refused = (name, message, change) => t.test(name, () =>
        assert.throws(() => verifyJobs(jobList(change), sha), message));
    for (const conclusion of ['skipped', 'cancelled', 'failure', 'timed_out', 'neutral', null]) {
        await refused(`a ${conclusion ?? 'running'} job`, /did not succeed/, jobs => { jobs[1].conclusion = conclusion; });
    }
    await refused('a missing job', /Missing job/, jobs => { jobs.splice(1, 1); });
    await refused('an unknown job', /Unexpected job/, jobs => { jobs.push({...jobs[0], name: 'Other'}); });
    await refused('a repeated job', /Unexpected job/, jobs => { jobs.push({...jobs[0]}); });
    await refused('a job of another commit', /another commit/, jobs => { jobs[1].head_sha = 'b'.repeat(40); });
    await t.test('a job list cut by paging', () =>
        assert.throws(() => verifyJobs({...jobList(), total_count: 101}, sha), /incomplete/));
});

function workflow(name) {
    const text = fs.readFileSync(path.join(__dirname, '../.github/workflows', name), 'utf8');
    const [head, body] = text.split(/^jobs:\n/m);
    const jobs = body.split(/^  (?=[\w-]+:\n)/m).slice(1).map(source => {
        const id = source.slice(0, source.indexOf(':'));
        const field = key => source.match(new RegExp(`^    ${key}: (.+)$`, 'm'))?.[1];
        const matrix = source.match(/^        \w+: \[(.+)\]$/m)?.[1].split(', ');
        const names = matrix && !field('name') ? matrix.map(value => `${id} (${value})`) : [field('name') ?? id];
        return {id, source, field, names};
    });
    return {head, jobs};
}

test('the release workflow runs every expected job before it publishes', () => {
    const {head, jobs} = workflow('release.yml');
    const names = jobs.flatMap(job => {
        const called = job.field('uses');
        if (!called) return job.names;
        const {head: triggers, jobs: inner} = workflow(path.basename(called));
        assert.match(triggers, /^  workflow_call:$/m, `${called} cannot be called`);
        return inner.flatMap(({names}) => names.map(name => `${job.names[0]} / ${name}`));
    });
    assert.deepEqual(names, [...expectedJobs, publishJob]);

    const publish = jobs.at(-1);
    assert.equal(publish.field('needs'), `[${jobs.slice(0, -1).map(({id}) => id).join(', ')}]`);
    assert.equal(publish.field('environment'), 'release');
    assert.match(head, /^on:\n  workflow_dispatch:\npermissions:\n  contents: read\n/m);
    assert.deepEqual(jobs.filter(({source}) => /: write/.test(source)).map(({id}) => id), [publish.id]);

    // A condition or tolerated error could publish after an unsuccessful check.
    assert.doesNotMatch(publish.source, /\bif:|continue-on-error/);
    const steps = ['release.cjs qualify ', 'release.cjs prepare ', 'gh release create '].map(step => publish.source.indexOf(step));
    assert.ok(steps[0] > 0 && steps[0] < steps[1] && steps[1] < steps[2], 'publish must qualify and validate first');
});

test('publication creates the qualified tag first and stops if another writer created it', () => {
    const release = parseYaml(fs.readFileSync(path.join(__dirname, '../.github/workflows/release.yml'), 'utf8'));
    const step = release.jobs.publish.steps.at(-1);
    assert.equal(step.env.TAG, '${{ steps.candidate.outputs.tag }}');
    // Run the actual step with the default Actions shell and record each GitHub CLI call.
    const run = status => spawnSync('bash', ['-e', '-c', `
        gh() {
            echo "$@"
            if [[ $1 == api ]]; then return ${status}; fi
        }
        ${step.run}
    `], {encoding: 'utf8', env: {GITHUB_REPOSITORY: 'owner/repo', GITHUB_SHA: sha, TAG: 'v2.0.0', RUNNER_TEMP: '/tmp'}});
    const tag = `api --method POST repos/owner/repo/git/refs -f ref=refs/tags/v2.0.0 -f sha=${sha}\n`;
    const conflict = run(1);
    assert.equal(conflict.status, 1);
    assert.equal(conflict.stdout, tag);
    const success = run(0);
    assert.equal(success.status, 0, success.stderr);
    assert.equal(success.stdout, tag + 'release create v2.0.0 /tmp/qualification.json --repo owner/repo ' +
        '--verify-tag --title v2.0.0 --notes-file /tmp/notes.md\n');
});

test('called jobs run for a release and keep their pull request conditions', () => {
    const release = {event_name: 'workflow_dispatch', event: {}};
    const pullRequest = (action, label) => ({event_name: 'pull_request', event: {action, label: {name: label}}});
    const runs = (job, github) => !job.field('if') || new Function('github', `return ${job.field('if')}`)(github);
    for (const name of ['checks.yml', 'shopware-install.yml', 'shopware-coverage.yml']) {
        for (const job of workflow(name).jobs) {
            assert.ok(runs(job, release), `${name}: ${job.id} is skipped in a release`);
            assert.ok(runs(job, pullRequest('labeled', 'run-ci')), `${name}: ${job.id} ignores run-ci`);
            if (job.field('if')) assert.ok(!runs(job, pullRequest('labeled', 'other')), `${name}: ${job.id} runs for any label`);
        }
    }
});
