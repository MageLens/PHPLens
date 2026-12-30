#!/usr/bin/env bash
# Copyright (c)  PHPLens
# SPDX-License-Identifier: Elastic-2.0
# License: see LICENSE in the repository root.

set -euo pipefail
source "$(dirname "$0")/../bin/common"
preflight
source_core compose-project/v1/isolation.sh
core_compose_isolation "$ROOT" phplens "${PHPLENS_TEST_TMPDIR:-/tmp}" io.shopwarelens.checkout SHOPWARE_CHECKOUT
