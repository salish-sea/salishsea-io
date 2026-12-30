#!/usr/bin/env bash
# Runs fly/Caddyfile in Docker, with the Caddy version fly/downloads.tsv pins, over a
# small fixture, and checks what a link to the map answers (decision 129) while the
# preview handler is up, killed, stopped (asleep) and answering an error: always the whole
# page with status 200, whether the request is plain, conditional or a range. Also that
# the paths the preview route must not change answer as they do under the Caddyfile this
# branch started from. And that a request to the write API waits for it to start listening,
# and is answered 502 after that wait if it never does.
#
#   fly/check-caddy.sh [base-ref]     # base-ref: where to take the baseline Caddyfile; default: merge-base with main
#
# Run it before any change to fly/Caddyfile or to what the preview handler answers. It
# needs `pnpm install` to have run, and docker and network for the first run (the pinned
# Caddy binary is cached in node_modules/.cache/caddy). It needs no build: a checkout
# without a dist/ gets an empty one for the run. It exits 2 when it can't start, 1 on the
# first group of failures it reports, and 0 when everything holds. CI could run it as it
# is (a runner has Docker); it takes about 40 seconds and is not wired in.

set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
base_ref="${1:-$(git -C "$root" merge-base HEAD main)}"
port=18080
base_port=18090
name="caddy-check-$$"
failures=0

fail() { echo "FAIL: $*" >&2; failures=$((failures + 1)); }
ok() { echo "ok:   $*"; }

work="$(mktemp -d "${TMPDIR:-/var/tmp}/caddy-check-XXXXXX")"
made_dist=''
cleanup() {
    docker rm -f "$name" > /dev/null 2>&1
    rm -rf "${work:?}"
    # Only the empty folder this run made (below); a build that filled it meanwhile keeps it.
    [ -z "$made_dist" ] || rmdir "$root/dist" 2> /dev/null
}
trap cleanup EXIT

# The preview handler imports the repo's packages. Without them it never starts, and every
# check that needs it fails with nothing to say why. pnpm writes this file when it installs.
[ -e "$root/node_modules/.modules.yaml" ] || { echo "run pnpm install first: the preview handler needs the repo's packages" >&2; exit 2; }

# --- the pinned Caddy -----------------------------------------------------------
cache="$root/node_modules/.cache/caddy"
sha="$(awk '$1 == "caddy" {print $2}' "$root/fly/downloads.tsv")"
if [ ! -x "$cache/$sha/caddy" ]; then
    mkdir -p "$cache/$sha"
    "$root/fly/fetch.sh" caddy "$work/caddy.tgz" > /dev/null || { echo "could not fetch Caddy" >&2; exit 2; }
    tar -xzf "$work/caddy.tgz" -C "$cache/$sha" caddy
fi

# --- the fixture ----------------------------------------------------------------
# /app: the repo (read-only) with a fixture dist over it; /data/export: a small build;
# /data/private: a file that no address may reach.
mkdir -p "$work/dist/assets" "$work/export/ids" "$work/export/days" "$work/export/aliases" "$work/export/brief" "$work/private" "$work/mirrors"
echo '{"release":"invented-commit"}' > "$work/mirrors/last-full-build.json"
echo '{"secret":"invented-private-figures"}' > "$work/private/contributor-figures.json"
cp "$root/index.html" "$work/dist/index.html"
node -e "
const fs = require('fs'), z = require('zlib');
const d = '$work/dist/';
fs.writeFileSync(d + 'index.html.br', z.brotliCompressSync(fs.readFileSync(d + 'index.html')));
fs.writeFileSync(d + 'not-published.html', '<!doctype html><title>not published</title>');
fs.writeFileSync(d + 'not-in-catalog.html', '<!doctype html><title>not in catalog</title>');
fs.writeFileSync(d + 'social-card.jpg', 'jpg');
fs.writeFileSync(d + 'manifest.webmanifest', '{}');
// The animals pages' shell, and the whales page's under its old name for the baseline.
fs.writeFileSync(d + 'field-guide.html', '<!doctype html><title>animals shell</title>');
fs.writeFileSync(d + 'bookmarklet.html', '<!doctype html><title>bookmarklet</title>');
fs.writeFileSync(d + 'review.html', '<!doctype html><title>review</title>');
fs.writeFileSync(d + 'contributor.html', '<!doctype html><title>contributor shell</title>');
fs.writeFileSync(d + 'whales.html', '<!doctype html><title>whales shell</title>');
"
echo '{"abc123":"2025-06-03"}' > "$work/export/ids/05.json"
echo '{"things":{"SSA:0000901":{"kind":"species","label":"Humpback whale"}},"days":{}}' > "$work/export/brief/2025-06.json"
mkdir -p "$work/export/profiles/organizations"
echo '<!doctype html><title>built organisation</title>' > "$work/export/profiles/organizations/orca-network.html"
# Two of the three animals pages built, so /animals is still the shell.
echo '<!doctype html><title>built whales</title>' > "$work/export/whales.html"
echo '<!doctype html><title>built pinnipeds</title>' > "$work/export/pinnipeds.html"
echo '[{"id":"abc123","taxon":{"vernacular_name":"Orca"},"observed_at":"2025-06-03T14:32:00Z","count":3,"photos":[],"location":{"lon":-123,"lat":48.6}}]' > "$work/export/days/2025-06-03.json"
git -C "$root" show "$base_ref:fly/Caddyfile" | sed "s/^:8080 {/:$base_port {/" > "$work/Caddyfile.base"
sed "s/^:8080 {/:$port {/" "$root/fly/Caddyfile" > "$work/Caddyfile.new"

node_image="$(sed -n 's/^ARG NODE_IMAGE=//p' "$root/fly/Dockerfile")"
# The fixture is mounted at /app/dist, inside the repo, which is mounted read-only. Docker
# can't make that mount point itself, so a checkout that has never been built (a new
# worktree) needs an empty dist/ first, or the container fails to start.
if [ ! -d "$root/dist" ]; then
    mkdir "$root/dist" || { echo "could not make $root/dist for the fixture to be mounted on" >&2; exit 2; }
    made_dist=1
fi
docker run -d --name "$name" -p 127.0.0.1:$port:$port -p 127.0.0.1:$base_port:$base_port --user root --entrypoint bash \
    -v "$root":/app:ro -v "$work/dist":/app/dist:ro -v "$work/export":/data/export:ro -v "$work/private":/data/private:ro -v "$work/mirrors":/data/mirrors:ro \
    -v "$cache/$sha/caddy":/usr/local/bin/caddy:ro -v "$work":/work \
    "$node_image" -c 'caddy run --config /work/Caddyfile.new --adapter caddyfile > /work/new.log 2>&1 &
                      caddy run --config /work/Caddyfile.base --adapter caddyfile > /work/base.log 2>&1 &
                      sleep infinity' > /dev/null || { echo "could not start the container" >&2; exit 2; }

for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$port/" && curl -s -o /dev/null "http://127.0.0.1:$base_port/" && break; sleep 0.2; done

# --- the handler, in its states --------------------------------------------------
start_handler() { # <index file>
    docker exec "$name" bash -c ': > /work/handler.log'
    docker exec -d "$name" bash -c "cd /app && echo \$\$ > /work/handler.pid && exec node scripts/read-path/preview.ts $1 /data/export 8083 8082 > /work/handler.log 2>&1"
    for _ in $(seq 1 50); do docker exec "$name" bash -c 'grep -q listening /work/handler.log' 2>/dev/null && break; sleep 0.2; done
}
signal_handler() { docker exec "$name" bash -c "kill -$1 \$(cat /work/handler.pid)"; sleep 0.5; }
stop_handler() { signal_handler KILL; }

static_etag="$(curl -sI "http://127.0.0.1:$port/" | tr -d '\r' | awk -F': ' 'tolower($1) == "etag" {print $2}')"
[ -n "$static_etag" ] || fail "the static page has no ETag"

# check <label> <expected title regexp> <expected robots header: yes|no> -- <curl args>
check() {
    local label=$1 title=$2 robots=$3; shift 4
    local head body status
    head="$work/head"; body="$work/body"
    status=$(curl -s -m 10 -D "$head" -o "$body" -w '%{http_code}' "$@")
    local size; size=$(wc -c < "$body")
    if [ "$status" != 200 ]; then fail "$label: status $status"; return; fi
    if [ "$size" -lt 1000 ] || ! grep -q "$title" "$body"; then fail "$label: not the whole page with title /$title/ (size $size)"; return; fi
    if grep -qi '^content-range' "$head"; then fail "$label: a Content-Range on a 200"; return; fi
    if [ "$robots" = yes ] && ! grep -qiE '^x-robots-tag: noindex|name="robots" content="noindex"' "$head" "$body"; then fail "$label: no noindex"; return; fi
    ok "$label"
}

# every kind of request, for one link
requests() { # <state> <url> <title regexp> <robots>
    local state=$1 url=$2 title=$3 robots=$4
    check "$state, $url, plain" "$title" "$robots" -- "http://127.0.0.1:$port$url"
    check "$state, $url, If-None-Match of the static page" "$title" "$robots" -- -H "If-None-Match: $static_etag" "http://127.0.0.1:$port$url"
    check "$state, $url, If-None-Match: *" "$title" "$robots" -- -H "If-None-Match: *" "http://127.0.0.1:$port$url"
    check "$state, $url, If-Modified-Since in the future" "$title" "$robots" -- -H "If-Modified-Since: Fri, 01 Jan 2100 00:00:00 GMT" "http://127.0.0.1:$port$url"
    check "$state, $url, Range" "$title" "$robots" -- -H "Range: bytes=0-99" "http://127.0.0.1:$port$url"
    check "$state, $url, Range with If-Range" "$title" "$robots" -- -H "Range: bytes=0-99" -H "If-Range: $static_etag" "http://127.0.0.1:$port$url"
}

GENERIC='Salish Sea — Whale'
start_handler /app/dist/index.html
requests "handler up" '/?o=abc123' 'Orca · June 3, 2025' yes
requests "handler up" '/?d=2026-11-29' 'Sightings · November 29, 2026' no
requests "handler up" '/index.html?o=abc123' 'Orca · June 3, 2025' yes
stop_handler
requests "handler killed" '/?o=abc123' "$GENERIC" yes
requests "handler killed" '/?d=2026-11-29' "$GENERIC" no
requests "handler killed" '/index.html?o=abc123' "$GENERIC" yes
start_handler /app/dist/index.html
signal_handler STOP
requests "handler stopped" '/?o=abc123' "$GENERIC" yes
requests "handler stopped" '/?d=2026-11-29' "$GENERIC" no
signal_handler KILL
start_handler /app/dist/missing.html   # answers 500 to every request
requests "handler answering 500" '/?o=abc123' "$GENERIC" yes
requests "handler answering 500" '/?d=2026-11-29' "$GENERIC" no
stop_handler

# The static page answers its own validator as before: a plain / is still a 304.
code=$(curl -s -o /dev/null -w '%{http_code}' -H "If-None-Match: $static_etag" "http://127.0.0.1:$port/")
[ "$code" = 304 ] && ok "a plain /, If-None-Match of its own ETag: 304" || fail "a plain / answers $code to its own ETag, not 304"

# --- what the preview route must not change ----------------------------------------
# Same status, content type, cache control and body as under the baseline Caddyfile; the
# handler is down, so a link with no o or d, and any method but GET and HEAD, are the proof.
same() { # <label> <curl args after the URL...> with {PORT} in the URL
    local label=$1; shift
    local a b
    a=$(curl -s -m 10 -o "$work/a" -D "$work/ha" -w '%{http_code}' "${@//\{PORT\}/$port}")
    b=$(curl -s -m 10 -o "$work/b" -D "$work/hb" -w '%{http_code}' "${@//\{PORT\}/$base_port}")
    local ha hb
    ha=$(grep -iE '^(content-type|cache-control|etag|content-encoding|location|allow):' "$work/ha" | tr -d '\r' | sort)
    hb=$(grep -iE '^(content-type|cache-control|etag|content-encoding|location|allow):' "$work/hb" | tr -d '\r' | sort)
    if [ "$a" = "$b" ] && cmp -s "$work/a" "$work/b" && [ "$ha" = "$hb" ]; then ok "$label: $a, as on the baseline"; else fail "$label: $a on this Caddyfile, $b on the baseline (or the body or headers differ)"; fi
}
same "/" 'http://127.0.0.1:{PORT}/'
same "/ with Accept-Encoding br" -H 'Accept-Encoding: br' 'http://127.0.0.1:{PORT}/'
same "/index.html" 'http://127.0.0.1:{PORT}/index.html'
same "/ with other parameters" 'http://127.0.0.1:{PORT}/?x=1&y=2&z=3'
same "/ with an empty o" 'http://127.0.0.1:{PORT}/?o='
same "POST /?o=1" -X POST 'http://127.0.0.1:{PORT}/?o=1'
same "POST /?d=2026-11-29" -X POST 'http://127.0.0.1:{PORT}/?d=2026-11-29'
same "/api/x with no write API" 'http://127.0.0.1:{PORT}/api/x'
same "a missing asset" 'http://127.0.0.1:{PORT}/assets/missing.js'
same "an existing file" 'http://127.0.0.1:{PORT}/social-card.jpg'
same "a profile path with no page" 'http://127.0.0.1:{PORT}/individuals/0000001/x'
same "a designation path, redirect server down" 'http://127.0.0.1:{PORT}/individuals/J35'
same "/read-path/ids/05.json" 'http://127.0.0.1:{PORT}/read-path/ids/05.json'
same "/whales" 'http://127.0.0.1:{PORT}/whales'
same "/whales.html" 'http://127.0.0.1:{PORT}/whales.html'
same "/whales/" 'http://127.0.0.1:{PORT}/whales/'

# --- what must stay private (decision 153) ------------------------------------------
# Each contributor's figures, beside the export directory and reachable by no address,
# however the path is written. --path-as-is keeps curl from tidying the dots away.
for path in /contributor-figures.json /private/contributor-figures.json /data/private/contributor-figures.json \
    /read-path/contributor-figures.json /read-path/private/contributor-figures.json \
    /read-path/../private/contributor-figures.json /read-path/%2e%2e/private/contributor-figures.json \
    /read-path/..%2fprivate%2fcontributor-figures.json /read-path//data/private/contributor-figures.json \
    /dwca/../../private/contributor-figures.json /status/../../private/contributor-figures.json \
    /sitemap.xml/../../private/contributor-figures.json /assets/../../../data/private/contributor-figures.json \
    /organizations/../../../private/contributor-figures.json /contributors/../private/contributor-figures.json; do
    got=$(curl -s -m 10 --path-as-is -o "$work/a" -w '%{http_code}' "http://127.0.0.1:$port$path")
    if grep -q 'invented-private-figures' "$work/a"; then fail "$path serves the private figures ($got)"; else ok "$path: $got, not the private figures"; fi
done
# The file is where the container can read it, so the answers above are Caddy's routes.
docker exec "$name" grep -q 'invented-private-figures' /data/private/contributor-figures.json \
    && ok "the private file is in the container" || fail "the private file is not in the container, so the checks above prove nothing"

answers() { # <label> <status> <what the body or Location holds> <path>
    local label=$1 want=$2 holds=$3 url="http://127.0.0.1:$port$4"
    local got; got=$(curl -s -m 10 -o "$work/a" -D "$work/ha" -w '%{http_code}' "$url")
    if [ "$got" = "$want" ] && grep -q "$holds" "$work/a" "$work/ha"; then ok "$label: $got"; else fail "$label: $got, not $want holding /$holds/"; fi
}

# --- what the smoke test after a deploy waits for (salish-lwus) --------------------------
answers "the last full build" 200 'invented-commit' /status/last-full-build.json
answers "the last full build is revalidated" 200 'Cache-Control: no-cache' /status/last-full-build.json

# --- the animals pages (decision 136) ------------------------------------------------
answers "/pinnipeds, built" 200 'built pinnipeds' /pinnipeds
answers "/animals, not yet built: the shell" 200 'animals shell' /animals
answers "/animals.html" 301 'Location: /animals' /animals.html
answers "/pinnipeds/" 301 'Location: /pinnipeds' /pinnipeds/
answers "/field-guide.html, the shell's own name" 301 'Location: /animals' /field-guide.html

# --- an organisation's page (decision 153) -----------------------------------------------
answers "an organisation's page, built" 200 'built organisation' /organizations/orca-network
answers "an organisation with no page" 404 '<title>not published' /organizations/nobody
answers "a path under an organisation" 404 '<title>not in catalog' /organizations/orca-network/photos

# --- the bookmarklet's page (decision 117) -----------------------------------------------
answers "/bookmarklet" 200 '<title>bookmarklet' /bookmarklet
answers "/bookmarklet.html" 301 'Location: /bookmarklet' /bookmarklet.html
answers "/bookmarklet/" 301 'Location: /bookmarklet' /bookmarklet/

# --- the curators' review of a day (decision 152) ----------------------------------------
answers "/review" 200 '<title>review' /review
answers "/review?d=" 200 '<title>review' '/review?d=2025-06-03'
answers "/review is not for search engines" 200 'X-Robots-Tag: noindex' /review
answers "/review.html keeps the day" 301 'Location: /review?d=2025-06-03' '/review.html?d=2025-06-03'

# --- a contributor's page (decision 153) --------------------------------------------------
# One shell for every address under /contributors/; the API decides what it shows.
for path in /contributors/7/ada-example /contributors/7 /contributors/me; do
    answers "$path" 200 '<title>contributor shell' "$path"
    answers "$path is not for search engines" 200 'X-Robots-Tag: noindex' "$path"
    answers "$path is revalidated" 200 'Cache-Control: no-cache' "$path"
done
answers "/contributor.html, the shell's own name" 301 'Location: /contributors/me' /contributor.html

# --- the web app manifest (decision 151) ---------------------------------------------------
answers "/manifest.webmanifest, under its media type" 200 'Content-Type: application/manifest+json' /manifest.webmanifest

# --- the day in brief's months (decision 138) -------------------------------------------
answers "a brief month that was built" 200 'Humpback whale' /read-path/brief/2025-06.json
answers "a brief month with no file: an empty one" 200 '"things":{},"days":{}' /read-path/brief/2025-07.json
answers "a brief path that is not a month" 404 '' /read-path/brief/2025-07-01.json

# --- a write API that isn't listening yet ------------------------------------------------
# Every deploy starts Caddy before the API (fly/start.sh), so Caddy retries a refused
# connection for 5 s. Nothing has listened on 8082 up to here.
read -r code took < <(curl -s -m 20 -o /dev/null -w '%{http_code} %{time_total}\n' "http://127.0.0.1:$port/api/me")
if [ "$code" = 502 ] && awk -v t="$took" 'BEGIN {exit !(t >= 4.5 && t < 8)}'; then ok "/api/me, no write API ever: 502 after $took s"; else fail "/api/me, no write API ever: $code after $took s, not 502 after about 5 s"; fi

# Requests made first, then a stand-in API that answers with the method and body it got.
cat > "$work/api.mjs" <<'JS'
import { createServer } from 'node:http';
createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => res.end(`stand-in got ${req.method} ${req.url} ${body}`));
}).listen(8082, '127.0.0.1');
JS
curl -s -m 20 -o "$work/get" -w '%{http_code} %{time_total}\n' "http://127.0.0.1:$port/api/me" > "$work/get.status" &
get_pid=$!
curl -s -m 20 -o "$work/post" -w '%{http_code} %{time_total}\n' --data 'invented-body' "http://127.0.0.1:$port/api/feedback" > "$work/post.status" &
post_pid=$!
sleep 1.5
docker exec -d "$name" node /work/api.mjs
wait "$get_pid" "$post_pid"
late() { # <label> <name of the result files> <what the body must be>
    local label=$1 code took
    read -r code took < "$work/$2.status"
    if [ "$code" = 200 ] && [ "$(cat "$work/$2")" = "$3" ] && awk -v t="$took" 'BEGIN {exit !(t >= 1)}'; then ok "$label, write API listening late: 200 after $took s"; else fail "$label, write API listening late: $code after $took s, not the stand-in's 200"; fi
}
late "GET /api/me" get 'stand-in got GET /api/me '
late "POST /api/feedback" post 'stand-in got POST /api/feedback invented-body'

if [ "$failures" -ne 0 ]; then
    echo "$failures check(s) failed" >&2
    docker exec "$name" bash -c 'tail -5 /work/new.log' >&2
    exit 1
fi
echo "all checks passed"
