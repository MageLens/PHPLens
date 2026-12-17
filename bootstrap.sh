#!/usr/bin/env bash
# Copyright (c)  PHPLens
# SPDX-License-Identifier: Elastic-2.0
# License: see LICENSE in the repository root.

set -euo pipefail

fail() {
    printf 'PHPLens: %s\n' "$*" >&2
    exit 1
}

repository=https://github.com/MageLens/PHPLens
api=https://api.github.com/repos/MageLens/PHPLens

is_empty() {
    local entries=("$1"/*)
    (( ${#entries[@]} == 0 ))
}

shopt -s nullglob dotglob
is_empty . || fail 'Run this command in an empty directory. For an existing checkout, use ./install.sh.'

for command in curl tar; do
    command -v "$command" >/dev/null || fail "Install $command, then rerun this command."
done

# macOS ignores TMPDIR without an explicit template.
temporary=$(mktemp -d "${TMPDIR:-/tmp}/phplens.XXXXXX")
trap 'rm -rf -- "$temporary"' EXIT

if [[ "${1:-}" == --dev ]]; then
    shift
    # Download the resolved commit, so the reported version is the installed one.
    commit=$(curl -fsSL -H 'Accept: application/vnd.github.sha' "$api/commits/main") || commit=''
    [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail 'Could not look up the latest commit of main. Check access to api.github.com, then retry.'
    version="main ($commit)"
    archive="$repository/archive/$commit.tar.gz"
else
    # GitHub excludes drafts and prereleases here. Only its 404 means that no
    # stable release exists; rate limits and outages must not look the same.
    status=$(curl -sSL -o "$temporary/release.json" -w '%{http_code}' "$api/releases/latest") || status=''
    if [[ "$status" == 404 ]]; then
        fail 'There is no stable PHPLens release yet. To install the development version from main, run:
bootstrap=$(curl -fsSL https://raw.githubusercontent.com/MageLens/PHPLens/main/bootstrap.sh) && bash -c "$bootstrap" -- --dev shopware.test'
    fi
    [[ "$status" == 200 ]] || fail 'Could not look up the latest release. Check access to api.github.com, then retry.'
    # Match the field across the full response, regardless of GitHub's line wrapping.
    tag_pattern='[,{][[:space:]]*"tag_name"[[:space:]]*:[[:space:]]*"([a-zA-Z0-9][a-zA-Z0-9._-]*)"'
    [[ $(<"$temporary/release.json") =~ $tag_pattern ]] || fail 'The latest release has no valid release tag.'
    version=${BASH_REMATCH[1]}
    archive="$repository/archive/refs/tags/$version.tar.gz"
fi

printf 'Downloading PHPLens %s...\n' "$version"
curl -fsSL -o "$temporary/phplens.tar.gz" "$archive" || fail "Could not download PHPLens $version."
mkdir "$temporary/source"
tar -xzf "$temporary/phplens.tar.gz" --strip-components=1 --no-same-owner -C "$temporary/source" \
    || fail "Could not extract PHPLens $version."
[[ -x "$temporary/source/install.sh" ]] || fail 'The archive does not contain an executable install.sh.'
mkdir -p "$temporary/source/.runtime"
printf '%s\n' "$version" > "$temporary/source/.runtime/phplens-version"
is_empty . || fail 'Files appeared during the download. Retry in an empty directory.'
# Move only the entries to preserve directory permissions. Some versions of
# mv -n report success for skipped files, so check the staging directory too.
if ! mv -n "$temporary/source"/* . || ! is_empty "$temporary/source"; then
    fail 'Could not move all PHPLens files into place. Check the directory before retrying.'
fi
rm -rf -- "$temporary"
trap - EXIT

exec ./install.sh "$@"
