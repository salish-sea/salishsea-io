#!/usr/bin/env bash
# The machine's one process: Caddy, the five-minute schedule, the write API, the
# redirect server and the preview handler side by side, plus a build at boot so a fresh
# volume has files before the first scheduled run.
#
# Everything here, and every build step Stelis runs, is plain node: it strips
# the scripts' TypeScript types itself (the tsconfig keeps them erasable), and
# tsx would add a wrapper process and an esbuild service, ~30 MB, beside each
# one, and the machine's memory is budgeted (decision 091).
#
# If Caddy, the schedule or the redirect server exits, so does this, with a failure, and
# Fly restarts the machine. The write API and the preview handler are restarted here
# instead, each in a loop of its own, so a fault in either leaves the site up. The boot build is not watched: a failed build leaves the last good
# files in place and the next hour tries again.
set -euo pipefail

# Fly mounts the volume owned by root. Take ownership once, as root, then run
# everything as `app`: nothing here needs root, and the database credential
# lives in this process's environment.
if [ "$(id -u)" = 0 ]; then
    mkdir -p "$STELIS_STATE_DIR" "$READ_PATH_EXPORT_DIR" ${READ_PATH_PRIVATE_DIR:+"$READ_PATH_PRIVATE_DIR"}
    chown -R app:app /data
    exec setpriv --reuid=app --regid=app --init-groups "$0" "$@"
fi

# The write API's secrets (decision 065) are taken out of the environment here, before
# anything starts, so that only the API is handed them (below): the session signing key,
# the edge secret that marks a request as having come through CloudFront, the AWS key
# that may add photos and keep the store's replica, and the GitHub token the feedback
# notifier files issues with. Hygiene rather than a boundary: every process runs as `app`.
session_key="${SESSION_SIGNING_KEY:-}"
edge_secret="${EDGE_SECRET:-}"
aws_key_id="${AWS_ACCESS_KEY_ID:-}"
aws_secret="${AWS_SECRET_ACCESS_KEY:-}"
github_token="${FEEDBACK_GITHUB_TOKEN:-}"
unset SESSION_SIGNING_KEY EDGE_SECRET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY FEEDBACK_GITHUB_TOKEN

# Stopping (decision 066). Fly sends SIGTERM (fly.toml's kill_signal; SIGINT, its default,
# is trapped too, in case that setting is lost) to this process alone, and the processes
# started below with & ignore SIGINT, so without this every stop ended at Fly's SIGKILL.
# The write API goes first, and is waited for: Litestream passes the signal on, the API
# finishes the requests in flight, and Litestream's final sync carries their writes to
# the replica. Then Caddy and the redirect server. A build isn't waited for: Fly has
# stopped routing to the machine by now, so waiting would be downtime. A deploy takes the
# build lock before it stops the machine (fly/deploy.sh); any other stop kills a running
# build, which the next one repairs.
caddy_pid='' redirect_pid='' api_pid='' cron_pid='' preview_pid=''
# shellcheck disable=SC2329 # invoked by the trap below
stop() {
    echo "stopping: the write API and Litestream's final sync, then Caddy" >&2
    # shellcheck disable=SC2086 # an empty pid is no argument
    kill -TERM $cron_pid $preview_pid 2>/dev/null || true
    if [ -n "$api_pid" ]; then
        kill -TERM "$api_pid" 2>/dev/null || true
        wait "$api_pid" || true
    fi
    # shellcheck disable=SC2086
    kill -TERM $caddy_pid $redirect_pid 2>/dev/null || true
    # shellcheck disable=SC2086
    wait $caddy_pid $redirect_pid || true
    exit 0
}
trap stop TERM INT

# The volume outlives the machine's processes, so the record of the last full build is
# removed at boot: it then says that one has finished since (fly/build.sh), even when the
# same commit is deployed again. The smoke test after a deploy waits for it.
MIRRORS_DIR="$(dirname "$READ_PATH_EXPORT_DIR")/mirrors"
rm -f "$MIRRORS_DIR/last-full-build.json"

caddy run --config /app/fly/Caddyfile --adapter caddyfile &
caddy_pid=$!
# Redirects designation-shaped profile paths from the build's map; Caddy proxies
# them here (decision 057, step 5).
(cd /app && exec node scripts/read-path/redirect.ts "$READ_PATH_EXPORT_DIR/redirects.json" 8081) &
redirect_pid=$!

# The preview handler for links to the map (decision 129, scripts/read-path/preview.ts): the
# map page with a sighting's or a day's link-preview tags, for Caddy's route on / and
# /index.html when the address has o or d. A process of its own, restarted here after a
# pause when it exits, and not in the `wait -n` below or the maintenance one: a fault in
# preview code must cost a link its preview, never the site, and Caddy serves the static
# page while it is down. Started before the maintenance branch so that it runs in that mode
# too; there the write API is down, which it takes to mean "no such sighting". The heap
# limit is above what normal traffic uses (measured: a 2 MB day file, 1500 requests) and
# keeps a runaway to a restart by this loop, since the machine's memory is shared with the
# build (decision 091).
(
    # this script runs with -e, which would end the loop at the handler's first exit
    set +e
    cd /app
    stopping='' node_pid=''
    trap 'stopping=1; [ -z "$node_pid" ] || kill -TERM "$node_pid"' TERM
    while [ -z "$stopping" ]; do
        node --max-old-space-size=96 scripts/read-path/preview.ts /app/dist/index.html "$READ_PATH_EXPORT_DIR" 8083 8082 &
        node_pid=$!
        # A signal before there was a pid to pass it to ran the trap with nothing to kill.
        [ -z "$stopping" ] || kill -TERM "$node_pid"
        wait "$node_pid"
        status=$?
        # The trap interrupted the wait; this one lasts until the handler has stopped.
        [ -z "$stopping" ] || { wait "$node_pid"; exit 0; }
        echo "preview handler exited ($status); restarting in 5 s" >&2
        sleep 5 &
        node_pid=$!
        wait "$node_pid"
        node_pid=
    done
) &
preview_pid=$!

# Maintenance mode (salish-xv35.24, after beeline's #132): READ_PATH_MAINTENANCE set
# and not 0 in the machine's environment (`fly machine update --env`) keeps the site
# up — every published file still serves, and Fly's check on / still passes, so the
# update finishes in one boot — and leaves the builds off: no schedule, no boot
# build. The snapshot, the mirrors and the build lock are then free
# for a backfill or a repair run by hand. /status/maintenance.json says so, with the
# moment it began, for the heartbeat; leaving the mode boots normally, build included.
MAINTENANCE_FLAG="$MIRRORS_DIR/maintenance.json"
if [ -n "${READ_PATH_MAINTENANCE:-}" ] && [ "${READ_PATH_MAINTENANCE}" != 0 ]; then
    mkdir -p "$(dirname "$MAINTENANCE_FLAG")"
    printf '{"since":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$MAINTENANCE_FLAG"
    echo "maintenance mode: serving the last published files; no builds until READ_PATH_MAINTENANCE is cleared" >&2
    wait -n "$caddy_pid" "$redirect_pid" || true
    echo "caddy or the redirect server exited; stopping so Fly restarts the machine" >&2
    exit 1
fi
rm -f "$MAINTENANCE_FLAG"

# The write API (decision 065), only when API_ENABLED is set, as fly.toml sets it. It
# holds the session signing key, which only it reads.
#
# Supervised on its own, not by the `wait -n` below: an API that can't start (a missing
# key, a migration that fails) must not take the published site down with it, so it is
# restarted here, after a pause, while Caddy keeps serving.
#
# Its secrets are taken out of the environment before anything starts (see above).
if [ -n "${API_ENABLED:-}" ] && [ "${API_ENABLED}" != 0 ]; then
    mkdir -p /data/store
    (
        # this script runs with -e, which would end the loop at the API's first exit
        set +e
        cd /app
        # Stopping (above): pass SIGTERM to Litestream, wait while it stops the API and
        # makes its final sync, and don't restart. Litestream runs in the background so
        # the signal can interrupt the wait; a foreground command would defer it.
        stopping='' litestream_pid=''
        trap 'stopping=1; [ -z "$litestream_pid" ] || kill -TERM "$litestream_pid"' TERM
        while [ -z "$stopping" ]; do
            # A fresh volume gets the store back from its replica before anything can
            # write it; with a store present this does nothing. With neither a store nor
            # a replica it fails, and the API stays down rather than start an empty store
            # that would publish a map without anyone's sightings: putting a store in
            # place is a deliberate act (the cutover, or a restore by hand).
            AWS_ACCESS_KEY_ID="$aws_key_id" AWS_SECRET_ACCESS_KEY="$aws_secret" \
                litestream restore -config /app/fly/litestream.yml -if-db-not-exists \
                /data/store/salishsea.db \
            || { echo "restoring the store from its replica failed; retrying in 10 s" >&2; sleep 10; continue; }
            # The API runs under Litestream, so the store is replicated exactly while
            # the API can write it, and the two stop and restart together.
            STORE_PATH=/data/store/salishsea.db SESSION_SIGNING_KEY="$session_key" EDGE_SECRET="$edge_secret" \
                AWS_ACCESS_KEY_ID="$aws_key_id" AWS_SECRET_ACCESS_KEY="$aws_secret" \
                FEEDBACK_GITHUB_TOKEN="$github_token" \
                BUILD_COMMAND="/app/fly/build.sh --downstream snapshot" \
                litestream replicate -config /app/fly/litestream.yml -exec "node api/server.ts" &
            litestream_pid=$!
            # A signal during the restore ran the trap before there was a pid to pass it to.
            [ -z "$stopping" ] || kill -TERM "$litestream_pid"
            wait "$litestream_pid"
            status=$?
            # The trap interrupted the wait; this one lasts until Litestream has synced.
            [ -z "$stopping" ] || { wait "$litestream_pid"; exit 0; }
            litestream_pid=
            echo "write API or Litestream exited ($status); restarting in 10 s" >&2
            sleep 10
        done
    ) &
    api_pid=$!
fi

supercronic /app/fly/crontab &
cron_pid=$!
# Besides the schedule, the write API wakes the build after each write (decision 065).
(/app/fly/build.sh || echo "read-path build at boot failed; the schedule will retry") &

# Either one stopping is a failure, whatever its exit status: a clean exit would
# otherwise read to Fly as a finished machine, not one to restart.
wait -n "$caddy_pid" "$cron_pid" "$redirect_pid" || true
echo "caddy, supercronic or the redirect server exited; stopping so Fly restarts the machine" >&2
exit 1
