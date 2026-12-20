#!/usr/bin/env bash
# Copyright (c)  PHPLens
# SPDX-License-Identifier: Elastic-2.0
# License: see LICENSE in the repository root.

set -euo pipefail
cd "$(dirname "$0")/.."
exec bash node_modules/@magelens/core/browser-runner/v1/check-container.sh "$@"
