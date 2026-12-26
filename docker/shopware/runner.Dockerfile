# Copyright (c)  PHPLens
# SPDX-License-Identifier: Elastic-2.0
# License: see LICENSE in the repository root.

# Obtain the runner recipe from the locked archive before building either target.
ARG RUNNER_IMAGE
FROM ${RUNNER_IMAGE} AS tools
WORKDIR /tools
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM scratch
COPY --from=tools /tools/node_modules/@magelens/core/ /
