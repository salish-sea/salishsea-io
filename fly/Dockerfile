# syntax=docker/dockerfile:1
#
# The salishsea-io Fly app (decision 056, salish-t3g.3): one machine that serves
# the site built to read static files, and rebuilds those files every five minutes with
# Stelis. The shape is beeatlas's ADR 0042: one machine, one volume.
#
# Build args (fly/deploy.sh passes them):
#   GITHUB_SHA         the commit, for the release a feedback report names (039) and
#       the one Sentry's source maps are uploaded under
#
# Build secret: SENTRY_AUTH_TOKEN, optional (see the site stage).
#   SOURCE_DATE_EPOCH  that commit's time: Stelis's build clock (its ADR 0004),
#       which it would otherwise read from git, and the image carries no .git
#   STELIS_SHA         the Stelis commit this image pins, from fly/stelis-commit
#   STELIS_IMAGE       the Stelis image built from that commit, by digest, from
#       fly/stelis-digest (fly/pin-stelis.sh writes both files)

# The node image, pinned by digest the way the workflow actions are pinned by commit, so
# a rebuild from the same source is the same toolchain: a tag can move under it, a digest
# cannot. This is what node:26.14-trixie-slim named on 2026-12-13 (Node 26.14.0). To move
# it, run `docker buildx imagetools inspect <tag>` and replace the digest and the date.
# The version is the one in .nvmrc, and the Debian release the same as the machine's below.
ARG NODE_IMAGE=node:26.14-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389

# --- Stelis, the image its own CI built from the pinned commit ----------------
# Racket at /opt/racket and the engine compiled at /opt/stelis, with its test suite
# run inside the image before it was published (Stelis ADR 0017, decision 085). The
# machine stage copies those two trees out; nothing Stelis needs is downloaded or
# compiled here any more.
# The default is a tag that does not exist, so a build that forgot the arg fails
# naming it rather than pulling some other Stelis.
ARG STELIS_IMAGE=ghcr.io/rainhead/stelis:set-STELIS_IMAGE-from-fly-stelis-digest
FROM ${STELIS_IMAGE} AS stelis

# --- the site, built to read the read-path files -----------------------------
FROM ${NODE_IMAGE} AS site
# The slim image has no CA store. Node carries its own, so installs work without one,
# but sentry-cli, which uploads the source maps, is a native binary that reads the
# system's, and without it every upload fails its TLS handshake.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# pnpm, at the version package.json's packageManager field names, installed by the image's
# own npm: Node 25 and later ship no corepack. Keep the two versions the same.
RUN npm install -g pnpm@11.20.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG GITHUB_SHA
# Sentry's token, if fly/deploy.sh was given one, as a build secret: the Sentry plugin
# uploads this bundle's source maps, the bundle production runs. Without it, no upload.
RUN --mount=type=secret,id=SENTRY_AUTH_TOKEN \
    if [ -s /run/secrets/SENTRY_AUTH_TOKEN ]; then SENTRY_AUTH_TOKEN="$(cat /run/secrets/SENTRY_AUTH_TOKEN)"; export SENTRY_AUTH_TOKEN; fi \
 && GITHUB_SHA="$GITHUB_SHA" pnpm build

# --- the machine --------------------------------------------------------------
# Debian 13, pinned by digest like the node image: this is what debian:trixie-slim named
# on 2026-12-13. Move the two together, so the node binary copied below runs on the
# release it was built for.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
# libssl3t64 is what the Stelis trees ask of this base: the engine's sha package opens
# libcrypto (libcrypto.so.3) through Racket's FFI (Stelis ADR 0017). On trixie the package
# is named libssl3t64; libssl3 is only a virtual name, which apt-get install refuses. The
# CA store pulls it in anyway; naming it keeps that from being an accident. procps gives an operator ps and pgrep on
# the machine, which a slim base lacks (salish-6x65); fly/deploy.sh doesn't rely on it.
# libatomic1: the node binary copied in below links against it from Node 26 on, and the
# node image has it where this base does not.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl libatomic1 libssl3t64 procps util-linux \
 && rm -rf /var/lib/apt/lists/*

# node, the same version the site was built with; the read-path scripts run on it.
COPY --from=site /usr/local/bin/node /usr/local/bin/node

# Stelis, pinned: the two trees out of the image its own CI built from the commit in
# fly/stelis-commit, named by digest (fly/stelis-digest). A change spanning both
# repos ships only when the pin moves, which makes it atomic rather than
# coincidental (beeatlas ADR 0042). The pin is checked both ways: fly/pin-stelis.sh
# refused a digest whose image is not labelled with the commit, and here the image
# must carry the commit it was pinned as, so a digest pasted from the wrong commit
# fails the build rather than running the wrong engine. preflight.sh proves the
# copied Racket loads the engine on this base, and the last step checks the pin
# carries --downstream (Stelis f364281, st-wzk), which the save-triggered build
# passes (fly/start.sh, salish-9uu.6): an older pin would refuse it on every save,
# and the coalescer only logs that, so the image fails instead.
ARG STELIS_SHA
COPY --from=stelis /opt/racket /opt/racket
COPY --from=stelis /opt/stelis /opt/stelis
ENV PATH=/opt/racket/bin:$PATH
RUN test -n "$STELIS_SHA" \
 && { test "$(cat /opt/stelis/commit)" = "$STELIS_SHA" \
      || { echo "fly/stelis-digest names a Stelis image built from $(cat /opt/stelis/commit), not fly/stelis-commit's $STELIS_SHA; run fly/pin-stelis.sh" >&2; exit 1; }; } \
 && bash /opt/stelis/scripts/preflight.sh \
 && (racket /opt/stelis/src/main.rkt --help 2>&1 | grep -q -- '--downstream' \
     || { echo "Stelis ${STELIS_SHA} predates --downstream, which the save-triggered build needs (salish-9uu.6)" >&2; exit 1; }) \
 && (racket /opt/stelis/src/main.rkt --help 2>&1 | grep -q -- '--first' \
     || { echo "Stelis ${STELIS_SHA} predates --first, which fly/build.sh passes so the day files are built first (st-8it)" >&2; exit 1; }) \
 && (racket -l racket/base -e '(require stelis/project)' \
     || { echo "Stelis ${STELIS_SHA} predates the stelis collection, which the graphs in stelis/ require (decision 092)" >&2; exit 1; })

# Every binary below is pinned by sha256 in fly/downloads.tsv and fetched by
# fly/fetch.sh from our own mirror first (salishsea.io/downloads/<sha256>, decision
# 084), then upstream, and only a file matching the checksum counts. So an upstream
# host being down or distrusted (#727: Racket's host redirected to a mirror whose
# certificate Debian doesn't trust) is not a failed deploy, and no host can change
# what is installed.
COPY fly/fetch.sh fly/downloads.tsv /tmp/fetch/

# The DuckDB CLI Stelis content-addresses relations with, pinned as in its CI.
RUN /tmp/fetch/fetch.sh duckdb /tmp/duckdb.tar.gz \
 && tar -xzf /tmp/duckdb.tar.gz -C /usr/local/bin duckdb && rm /tmp/duckdb.tar.gz

# Caddy serves the site and the files; supercronic runs the build every five minutes;
# Litestream replicates the write API's store to S3 (decision 065).
RUN /tmp/fetch/fetch.sh caddy /tmp/caddy.tgz \
 && tar -xzf /tmp/caddy.tgz -C /usr/local/bin caddy && rm /tmp/caddy.tgz
RUN /tmp/fetch/fetch.sh litestream /tmp/litestream.tgz \
 && tar -xzf /tmp/litestream.tgz -C /usr/local/bin litestream && rm /tmp/litestream.tgz
RUN /tmp/fetch/fetch.sh supercronic /usr/local/bin/supercronic \
 && chmod +x /usr/local/bin/supercronic

# Everything runs as `app`; start.sh drops to it after taking ownership of the
# volume, which Fly mounts owned by root.
RUN useradd --create-home --uid 1000 app
ENV HOME=/home/app

# The salishsea checkout the Stelis graph points at: its scripts, pins and
# dependencies, and the built site. The graphs themselves are in it, stelis/ (decision
# 092): compiled here against the engine, as the engine was, and loaded by path
# (fly/build.sh). Dry-running each is the check that the pin and the graphs agree
# before anything is published: a graph requiring what this engine does not provide,
# or a script a recipe names that the checkout lacks, fails the image build. The
# derive graph's dry run takes the --first flags fly/build.sh passes and checks the
# order it prints: a Stelis that merges repeated --first names into one set, as older
# ones did, puts the profile pages ahead of the day files.
COPY --from=site /app /app
RUN raco make /app/stelis/salishsea.rkt /app/stelis/salishsea-ingest.rkt \
 && cd /opt/stelis \
 && racket src/main.rkt --project /app/stelis/salishsea.rkt --commands --all --first days --first stretches --first manifest.json > /tmp/plan \
 && { awk '$1 ~ /^[0-9]+\.$/ { at[$2] = $1 + 0 } \
           END { exit !(at["occurrence-days"] && at["occurrence-days"] < at["individual-pages"] \
                        && at["manifest"] && at["manifest"] < at["dwca"]) }' /tmp/plan \
      || { echo "Stelis ${STELIS_SHA} doesn't run repeated --first names in the order given, which fly/build.sh needs (st-mxr.3)" >&2; exit 1; }; } \
 && rm /tmp/plan \
 && racket src/main.rkt --project /app/stelis/salishsea-ingest.rkt --commands --all > /dev/null
# The DuckDB extensions the build loads, fetched now (into app's home, where DuckDB
# looks) rather than on the first build after every restart.
USER app
RUN cd /app && node --input-type=module -e "import {DuckDBInstance} from '@duckdb/node-api'; const c = await (await DuckDBInstance.create(':memory:')).connect(); for (const e of ['sqlite', 'icu', 'spatial']) await c.run('INSTALL ' + e);"
USER root

ARG SOURCE_DATE_EPOCH
# SENTRY_CRONS: the scheduled build's check-in (fly/build.sh), under the site's own Sentry
# project. Its key is the DSN's public one, in every browser already (src/sentry.ts), so a
# check-in proves nothing about who sent it: anyone could post an ok and mask a stall, as
# anyone can post an error event. Accepted (decision 012, amended): it guards against the
# build failing, not against someone hiding that it has.
ENV SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH} \
    SALISHSEA_DIR=/app \
    STELIS_STATE_DIR=/data/stelis \
    SALISHSEA_SNAPSHOT_DB=/data/read-path.duckdb \
    READ_PATH_EXPORT_DIR=/data/export \
    SENTRY_CRONS=https://o4509634382331904.ingest.us.sentry.io/api/4509634387509248/cron/read-path-build/56ce99ce80994bab79dab62d06078c97/

EXPOSE 8080
CMD ["/app/fly/start.sh"]
