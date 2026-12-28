# Runbook: the read-path build on the Fly machine

What runs on the `salishsea-io` Fly app, where its state lives, and how to look at or repair it without hurting it. Audience: anyone operating the machine. The design is [decision 056](../decisions/056-the-logged-out-read-path-is-built-as-static-files.md) and [decision 061](../decisions/061-ingest-and-derivation-move-into-the-build.md); deploys and rollback are in [deploys.md](deploys.md).

## What runs

Every five minutes (`fly/crontab`) `fly/build.sh` runs two Stelis builds, from `/opt/stelis`, one after the other: `--project /app/stelis/salishsea-ingest.rkt`, the six source ingests, with its state in `/data/stelis-ingest`, under `/data/ingest.lock`; then `--project /app/stelis/salishsea.rkt`, everything from the snapshot on, with its state in `/data/stelis`, under `/data/build.lock` as well ([decisions 090](../decisions/090-the-read-path-build-is-two-stelis-projects.md) and [091](../decisions/091-a-save-never-waits-for-an-ingest.md)). The ingests write only their own mirrors and the register's file, which a build can read while they are written, so the ingests don't take the build lock and a save's build runs beside them. An ingest that fails doesn't stop the second build, which reads each mirror as the last good fetch left it. And right after a native sighting is saved, the write API runs the same script, building `salishsea` only and scoped to the store and what derives from it (`--downstream snapshot`: the snapshot task and every task that transitively consumes its outputs, about five seconds; `racket src/main.rkt --project /app/stelis/salishsea.rkt --commands --all --downstream snapshot --first days` lists them, in the build's order, from the graph in this repo's `stelis/salishsea.rkt`, decision 092), so the six ingests, which have their schedule, are not part of a save's build. And a save doesn't wait for the scheduled `salishsea` build: it asks that build to yield by creating `yield` in its state dir and waits for the build lock, and the scheduled build finishes the task it is on, records the rest as yielded, exits 3, and reruns once the save's build has finished, its completed tasks skipping ([Stelis ADR 0018](https://github.com/rainhead/stelis/blob/144c99f04980f6fa5d19e247b46b471668a87eee/docs/adr/0018-a-build-yields-to-a-waiting-one.md)). So a save waits at most for the task the scheduled `salishsea` build is on: under two seconds for most, about nine for the Darwin Core archive. A save's build that doesn't have the lock within two minutes gives up and is retried half a minute later. The log of a build that yielded says `yielded to another build`, and `--explain --last` marks its tasks `⏸`. A second save follows once the first one's build has finished and five seconds have passed since it started. Within that build, the occurrences derivation is told which inputs changed (Stelis ADR 0015) and re-derives only the sources that read them: a save re-derives the native arm's few hundred rows, not all ~64,000 (the run log says `native re-derived; the rest as they were`). The scheduled build is told too, and re-derives the arms whose mirrors moved — typically Maplify's and iNaturalist's, or iNaturalist's alone (observed 2026-10-06: 4 s against 8 s for all five) — and every arm when an input every arm reads moved, such as iNaturalist's taxa, saying which input made it so. The day files follow the same idea at the next step: the build observes the occurrences by Pacific day (Stelis ADR 0016), so `occurrence-days` is told which days moved (`STELIS_REBUILD_KEYS`) and rewrites those files in place, the build deleting the days that emptied; the run log says `N of K named day(s) rewritten in place`. A build with no such basis (the first after a deploy, a day map it cannot read) rewrites the directory whole as before. The join reads two more inputs keyed by day ([decision 134](../decisions/134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md)): each report's registered animals, `build.occurrence_animals`, which `derive-occurrence-animals` writes from the individuals' profile links, and the build's clock, `snapshot.day_clock`, which the snapshot writes with a row for today and, until 01:00, yesterday. A change to either names its days as the occurrences do. Today's clock moves every build, so `occurrence-days` runs in every build and rewrites today's file at least; on 2026-12-13 a one-day rewrite took 0.7 s on the machine, and 0.4 s more for Stelis to observe the directory. Because the animals come from the profile links, the day files now wait on `derive-identifier-candidates`, `derive-profile-links` and `derive-occurrence-animals` (and on `catalogue` and `derive-catalogue`, which usually skip): **a failure in any of them stops the map receiving new reports**, as a failure in `derive-occurrences` always has. They also come later in a build, scheduled or a save's, by more than those tasks take. Stelis runs one task at a time, ordered by depth in the graph and then by name, which would put `occurrence-days` 25th of 27 tasks, behind every profile page task, `search-index` and `whales-page`: about 8 s later in an ordinary build, and about 20 s later when a report names an animal and the pages rerun. So `fly/build.sh` passes `--first days` (Stelis issue `st-8it`), which runs the tasks the day files need before the rest, each part in the usual order; it changes only the order, never which tasks run. The day files then wait only on the tasks they read, about 3 s later than before, what `derive-profile-links` took on the machine on 2026-12-13 (2.2 s running and 0.8 s observing). Pass `--first days` to `--commands` and `--why` as well when you look at a build's plan, or the order they show is not the build's. What to do when one of these tasks fails is in [When the map stops receiving new reports](#when-the-map-stops-receiving-new-reports). The encounter timelines (`encounters`) read the day files and group each day by its `segment`, as the map does, so they match the map by construction; they no longer join each day again or read the water mask, and on Hostess they took 1.6 s on production's snapshot of 2026-12-13, against 14.9 s before. One build: five ingest tasks fetch Maplify, iNaturalist, Orcasound's bouts, Orcasound's detections and OrcaHello's answers into SQLite mirrors; a sixth fetches the newest release of the animals register into its own DuckDB file beside the mirrors, which every task that reads the register attaches as `register` ([decision 064](../decisions/064-what-users-do-not-write-leaves-postgres-first.md), amended); the snapshot task reads what users write from the store into `/data/read-path.duckdb`; the Maplify name guard runs; the derivations write `build.*` into the snapshot file; the day files, calendar, id index, profile pages, redirects and the Darwin Core archive are written under `/data/export`, which Caddy serves. The `stretches` task writes a day's Orcasound detections, grouped into stretches ([decision 125](../decisions/125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md)), to `/data/export/stretches/<date>.json`, one file for each Pacific day that has any, from `build.detections` (written by `derive-occurrences` with the Orcasound arm, so a Maplify or iNaturalist change or a save does not rerun it; the day files are not changed). It computes every day each run, because `build.detections` is replaced whole and not observed by day, and writes only the files whose bytes differ, so a browser's cached day stays valid; it removes only a day that has gone. It also writes `stretches/built.json` every run, and it reads `snapshot-day`, so it runs at least daily. The Fly app's Caddy answers a day with no file with an empty document. On production's snapshot of 2026-11-30 a run took about 0.6 s and peaked at about 230 MB (the same script with no query peaks at about 140 MB), making 686 files, 2.0 MB. It is not a manifest input (Stelis cannot order a task before the manifest without the manifest waiting for its success), so a failure holds nothing else back, and the heartbeat is what reports it: `scripts/ingest/heartbeat.ts` raises `stretches_stale` when `/read-path/stretches/built.json` is more than 26 hours old or missing, as `archive_stale` does for the archive. The `brief` task is built the same way for the day in brief ([decision 138](../decisions/138-the-sidebar-opens-with-the-day-in-brief.md)): it writes `/data/export/brief/<YYYY-MM>.json`, one file for each Pacific month with reports, saying for each day which species, populations, pods and matrilines its reports name and, in each region, how many days since each was last reported there, from the occurrences, the two link tables and the register. It reads the whole history each run, because a report arriving late changes later days' gaps, writes only the files that differ and `brief/built.json` every run, reads `snapshot-day`, is not a manifest input, and is watched by the heartbeat's `brief_stale`; Caddy answers a month with no file with an empty document. On production's snapshot of 2026-12-17 a run took about 2 s and peaked at about 365 MB, making 290 files, 6.1 MB, the largest 162 KB (18 KB compressed). A no-op build takes about half a minute; one that rebuilds the occurrences, a few minutes.

The `forecasts` task writes `/data/export/forecasts.json`, served at `/read-path/forecasts.json`: where each group reported or heard lately may be ([decision 149](../decisions/149-the-forecast-is-a-file-of-its-own-holding-chance-per-square-kilometre-at-set-times-after-the-last-report.md)). It has a forecast for each head of a track, one for each branch of a forked track, and one for each hydrophone and species with a detection. How a forecast is made goes by its reports, leaving out those that only repeat a hydrophone: distances by water measured from past reports where there are one or two and the last is not an area (even within that report's radius, 1,500 m at least), and otherwise a filter that follows the group's heading, a hydrophone's among them. Both are chosen by [the forecast scoring](../../scripts/forecast/README.md), which writes `src/forecast-distances.json` and `src/forecast-settings.json` ([scores](../research/forecast-scores.md)). It reads the day files and stretch files of the days in `snapshot.day_clock` (today in Pacific time, and yesterday until 01:00). The clock's moment chooses what the file holds: reports and detections dated after it are ignored, and a group last reported more than 90 minutes before it is left out. The moment is not written, so the file is rewritten only when the groups or their reports differ, and its age says nothing about the task. The task also writes `/data/export/forecasts-built.json`, served at `/read-path/forecasts-built.json`, on every run that succeeds, last, with the time it finished. The clock moves every build, so the task runs in every build; it loads the water mask only when there is a group to forecast. To see that it ran, look in the build's log for its line, `forecasts.json: N forecasts (M of hydrophones) for <days>, written` or `unchanged`.

The manifest does not take the file as an input, so a failure of `forecasts` doesn't stop the manifest: the engine skips only the tasks that read a failed task's outputs. The build then exits 1, the last file stays, and the browser lets its forecasts go 90 minutes after their reports. A failure of `stretches` skips `forecasts` in the same way. The heartbeat is what reports either: `scripts/ingest/heartbeat.ts` raises `forecasts_stale` when the time in `/read-path/forecasts-built.json` is more than 30 minutes old or the file is missing, and files a GitHub issue the next time it runs, which GitHub's scheduler can make hours later. Read the failing task's lines in the build log (`flyctl logs -a salishsea-io --no-tail`, or `--explain --last`, below): if `forecasts` is marked `⊘`, fix the task it was blocked by, which may be `stretches`, seen here a day before `stretches_stale` would report it. Fix the cause in a pull request; nothing needs undoing, since the next build that succeeds writes the file and the marker.

On Hostess on 2026-12-25, replaying four busy days at five-minute steps of the clock, a run took 0.2 s with nothing to forecast and peaked at about 370 MB. Two of those days, 27 September and 12 December, replayed again with [`scripts/forecast/replay.ts`](../../scripts/forecast/replay.ts) after groups of one or two reports moved to the measured distances, took a median of under 1 s and at most 4.8 s, and the file held at most 11 forecasts, 433 KB, 71 KB under zstd. The Fly machine has not been measured. Stelis runs one task at a time and puts this one just before `manifest`, so every build, a save's included, publishes its manifest that much later.


The `field-guide-pages` task writes the animals pages, `/data/export/animals.html`, `whales.html` and `pinnipeds.html` ([decision 136](../decisions/136-an-animals-page-and-a-page-for-each-group.md), [`scripts/read-path/field-guide.ts`](../../scripts/read-path/field-guide.ts)), from every occurrence and the checked-in field guide in `data/field-guide/`, so it reruns whenever the occurrences change or the guide is edited. On production's snapshot of 2026-12-12 a run took about 1.5 s and peaked at about 350 MB. Until it has run once after a deploy, Caddy serves the pages' shell, which says they aren't ready. When a guide photo has been taken down or relicensed on iNaturalist, the page goes on without it and the task's log says `photos no longer shown (observation/photo): …`; replace it in `data/field-guide/entries.json`.

The `organization-pages` task writes each organisation's page, `/data/export/profiles/organizations/<slug>.html`, served at `/organizations/<slug>` ([decision 153](../decisions/153-a-contributors-page-says-which-animals-and-photos-never-which-days-and-stays-private-until-they-publish-it.md), [`scripts/read-path/organizations.ts`](../../scripts/read-path/organizations.ts)). Its content is the organisation's file in [`data/organizations/`](../../data/README.md); its figures and the names it lists are counted from the Parquet copy of the Darwin Core archive in `/data/export/dwca/`, so it reruns when the archive does, or when its file or `data/credit-corrections.json` is edited. It fails, leaving the last page in place, if the download holds no report of the organisation's collections, as after a collection is renamed. It is not a manifest input, so a failure holds nothing else back. Nothing on the site links to these pages yet.

The `contributor-figures` task writes `/data/private/contributor-figures.json` ([decision 153](../decisions/153-a-contributors-page-says-which-animals-and-photos-never-which-days-and-stays-private-until-they-publish-it.md), [`scripts/read-path/contributor-figures.ts`](../../scripts/read-path/contributor-figures.ts)): for each person with a sighting entered here that is on the map, the counts by year and water region, the animals reported, and their photos. A contributor's page is private until they publish it, so the file is outside `/data/export`, which is public (`READ_PATH_PRIVATE_DIR` in [`fly.toml`](../../fly.toml)); [`fly/check-caddy.sh`](../../fly/check-caddy.sh) checks that no address reaches it. Nothing reads the file yet. It reruns when the occurrences, their identifier candidates or ecotype links, the contributors or the register change, so in most builds, and rewrites the file only when its figures differ. It is not a manifest input: if it fails, the map is unaffected and the last file stays. Its log line gives only the number of contributors.

## The write API

[Decision 065](../decisions/065-the-store-and-write-api.md)'s service, `api/server.ts`, has taken what users write since the cutover (2026-10-05): sign-in, sightings, photos and feedback, in the store at `/data/store/salishsea.db`. It also keeps a record of each search made in the site's search field, in the `searches` table ([decision 078](../decisions/078-searches-are-recorded-in-our-own-store.md), which says how to read it). `fly/start.sh` starts it when the machine's environment sets `API_ENABLED` (`fly.toml` does), under Litestream (below), and restarts it after a pause if it exits, while Caddy keeps serving. Caddy routes `/api/*` to it, on the Fly app's own address and through salishsea.io's `/api/*` CloudFront behavior alike.

**Posts sent from Facebook** ([decision 117](../decisions/117-sightings-from-a-facebook-group-arrive-when-a-signed-in-person-sends-the-days-post.md)) arrive at `POST /api/facebook-posts` from accounts whose contributor is marked `facebook_sender`. The window sends the post gzipped; the API takes at most 2 MB as sent and 16 MB unzipped (`api/facebook-sends.ts`). People install the bookmarklet that sends them from <https://salishsea.io/bookmarklet>, which no page links to; the window it opens is that page too. That address, and what the installed bookmarklet sends to it (`src/bookmarklet.ts`), must keep working, since an installed bookmarklet can't be updated; when people must replace theirs, raise `OLDEST_GOOD_BUTTON` there and the window tells them. Each send is a row in the store's `facebook_sends`, and its HTML a gzipped file in `FACEBOOK_SENDS_DIR` (`/data/facebook-sends`, set in `fly.toml`), which the API sweeps hourly: a week for a send that was read, a month for one that wasn't, 200 MB at most (`api/facebook-sends.ts`). An unreadable send files a feedback issue, at most one a day; its file is the one to run a fixed `api/facebook-post.ts` over. What each post says is kept in the store's `facebook_posts`, `facebook_lines`, `facebook_comments` and `facebook_comment_texts`, merged over its sends (`api/facebook-merge.ts`), and only curators can read it (below). If a mistake in the reader stored wrong text, delete the post's `facebook_posts` row, which deletes the rest with it, and merge its kept sends again, but only while the HTML of every one of its sends is still kept. `fly ssh console -a salishsea-io -C "node /app/api/merge-kept-facebook-sends.ts"` merges every kept send again; it is safe to repeat, and on its own is enough when a fix only adds something the reader missed. To mark a sender, by the email they sign in with, after they have signed in once:

```sh
fly ssh console -a salishsea-io -C "node -e \"const db = new (require('node:sqlite').DatabaseSync)('/data/store/salishsea.db'); console.log(db.prepare('UPDATE contributors SET facebook_sender = 1 WHERE id = (SELECT contributor_id FROM contributor_email_addresses WHERE email_address = ?)').run(process.argv[1]))\" someone@example.org"
```

`changes: 1` means it worked; `0` means no one has signed in with that address verified by Google. It matches `contributor_email_addresses`, whose addresses Google has verified, not `users.email`, which may hold one it hasn't. Set it back to `0` to stop someone sending.

**What curators decide** ([decisions 152](../decisions/152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md) and [154](../decisions/154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md)) is kept in the same store's `review_reports`, one row per decided report, and `review_changes`, every change to them (`api/review-store.ts`, migration 009). They have no foreign key to the posts' tables, so deleting a post's `facebook_posts` row to repair it keeps the decisions. A comment missing from the latest send with every comment open shows as gone, and comes back with its approval if a later send has it; once it has been missing for seven days, the write API's hourly sweep erases its words from the approvals. The build's snapshot takes neither table: nothing publishes yet.

**Curators** ([decision 120](../decisions/120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md)) are contributors marked `curator`. `GET /api/review/posts?day=YYYY-MM-DD` answers them, and nobody else, with every line and comment of the posts that had one first seen on that Pacific day, members' names included. The mark therefore opens everything kept from the group, so give it only to people chosen to review reports: it doesn't follow from being a sender or an editor. To mark a curator, after they have signed in once:

```sh
fly ssh console -a salishsea-io -C "node -e \"const db = new (require('node:sqlite').DatabaseSync)('/data/store/salishsea.db'); console.log(db.prepare('UPDATE contributors SET curator = 1 WHERE id = (SELECT contributor_id FROM contributor_email_addresses WHERE email_address = ?)').run(process.argv[1]))\" someone@example.org"
```

It matches the addresses Google has verified, each of which belongs to one contributor; unlike `users.email`, it can't pick up someone who signed in with an unverified copy of the address. `changes: 0` means no contributor has that verified address. The same command with `curator = 0` takes the mark away, from their next request on. The mark is the contributor's, so every account that shares the contributor has it.

**What the build reads users' writes from.** The snapshot reads the native sightings, their photos, contributors and identifications from a consistent copy of the store (`scripts/read-path/snapshot.ts`, typed as Postgres's arrived, so nothing downstream changed at the cutover), named by `READ_PATH_STORE=/data/store/salishsea.db` in `fly.toml`. The API wakes the build after each write. There is no way back to Postgres: it was kept read-only from the cutover and given up on 2026-10-09 (`salish-9uu.3.9`), and the snapshot refuses to run without `READ_PATH_STORE`.

Set it only with `API_ENABLED`: without the API nothing writes the store, and a missing store fails the snapshot, so the build stops (loudly) rather than publish a map without native sightings.

Its secrets are Fly secrets. `fly/start.sh` takes them out of the environment before it starts anything and hands them to the API alone:

- **`SESSION_SIGNING_KEY`**: at least 32 random bytes, base64. Changing it signs everyone out.
- **`EDGE_SECRET`**: the value CloudFront sends on `/api/*` requests as `x-origin-verify`, so the API can tell them from requests made to the Fly app directly. It must equal the production environment's `EDGE_SECRET` GitHub secret, which the deploy passes to `cdk deploy`. A mismatch fails nothing visibly: the feedback rate limit falls back to keying senders by the CloudFront edge that carried them. CloudFormation holds it in the stack's template, so anyone who can read the template or the distribution in the AWS account can read it. To rotate it, set both:

  ```sh
  (
    set -e
    secret=$(openssl rand -hex 32)
    printf %s "$secret" | gh secret set EDGE_SECRET --env production
    fly secrets set -a salishsea-io --stage EDGE_SECRET="$secret"
  )
  ```

  CloudFront takes the new value at the next run of the deploy workflow, the Fly app at its next `fly/deploy.sh`; until both have, they disagree.
- **`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`**, for photo uploads (`POST /api/photos`, which answers 503 without them) and, once it ships, Litestream (`salish-9uu.3.6`): the IAM user `salishsea-io-store-writer` (`infra/`), which may add photos under `media/` in `salishsea-io-media` and keep Litestream's replica under `store/` in `salishsea-io-store-replica`, and nothing else. CDK makes the user but not its key, so the key's secret never passes through CloudFormation. Make one:

  ```sh
  (
    set -e
    creds=$(aws iam create-access-key --profile orcasound --user-name salishsea-io-store-writer \
      --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text)
    read -r id secret <<< "$creds"
    [ -n "$id" ] && [ -n "$secret" ]
    fly secrets set -a salishsea-io --stage AWS_ACCESS_KEY_ID="$id" AWS_SECRET_ACCESS_KEY="$secret"
  )
  ```

  To rotate, make a second the same way (a user may hold two), deploy the Fly app, and check that a photo upload and Litestream's replication both still work. Only then delete the old key, which `aws iam list-access-keys --profile orcasound --user-name salishsea-io-store-writer` names:

  ```sh
  aws iam delete-access-key --profile orcasound --user-name salishsea-io-store-writer --access-key-id <old key id>
  ```

- **`FEEDBACK_GITHUB_TOKEN`**, with **`FEEDBACK_ISSUE_AUTHOR`**, for the feedback notifier (`api/notifier.ts`), which files each new piece of feedback in the store as a GitHub issue every fifteen minutes, as [039](../decisions/039-feedback-goes-to-our-own-database.md)'s workflow does for Postgres's until the cutover. The token may create issues in `salish-sea/salishsea-io` and nothing else (a fine-grained token with Issues: read and write on that repository alone); `FEEDBACK_ISSUE_AUTHOR` is the login the issues are posted as, which the notifier needs to recognise its own work after a crash. Without either, feedback is kept and no issue is filed; the API says so when it starts. A wrong author files a report twice at worst, never loses one.

  ```sh
  fly secrets set -a salishsea-io --stage FEEDBACK_GITHUB_TOKEN=<token> FEEDBACK_ISSUE_AUTHOR=<its login>
  ```

### The cutover, once (salish-9uu.3.8)

Done on 2026-10-05: Supabase's writes frozen, the store copied from Postgres, the photos moved to S3, the site switched. The procedure is in this runbook's [last version that carried it](https://github.com/salish-sea/salishsea-io/blob/37564ef580f84996b42c57b907fcb85029c6f984/docs/runbook/read-path-build.md#the-cutover-once-salish-9uu38), and what happened in bd `salish-9uu.3.8`.

## The store's replica: Litestream

The write API runs under `litestream replicate -exec` ([`fly/litestream.yml`](../../fly/litestream.yml), started by `fly/start.sh`), so the store is replicated to `s3://salishsea-io-store-replica/store/salishsea.db` (Orcasound account, us-west-2) for exactly as long as the API can write it, about a second behind each write. A full snapshot is taken daily and kept thirty days, which is how far back a point-in-time restore reaches. If the API or Litestream exits, both are restarted together.

**On a fresh volume the store comes back by itself.** Before each start, `start.sh` runs `litestream restore -if-db-not-exists`. With the store present, that does nothing. With the store gone, it restores the replica's latest state before the API can write. With neither, it fails, and the API stays down, retrying every ten seconds, rather than start an empty store and publish a map without anyone's sightings.

**A restore drill**, to run before the cutover and after any change to the replication. [`fly/restore-drill.sh`](../../fly/restore-drill.sh) restores the latest replicated state into a scratch file, never over the live store, and compares each table with the store's, by its row count and a hash of every row, so a changed row shows as well as a missing one. It exits non-zero if any differ:

```sh
fly ssh console -a salishsea-io -C "setpriv --reuid=app --regid=app --init-groups env HOME=/home/app /app/fly/restore-drill.sh"
```

A write in the second between the two reads can show as a difference, so run it again before believing one. To restore a moment rather than the latest state, call Litestream directly, into a scratch file:

```sh
litestream restore -config /app/fly/litestream.yml -timestamp 2026-10-20T17:00:00Z -o /tmp/restored.db /data/store/salishsea.db
```

To put a restored store into service, first stop the API (maintenance mode), move the live file and its `-wal` and `-shm` aside, put the restored file at `/data/store/salishsea.db`, then leave maintenance. Litestream then replicates it as a new generation.

Rehearsed on 2026-10-05 against the bucket, with a copy of production's rows under a scratch prefix (since deleted): a one-off replication, then a restore, gave a byte-identical SQL dump, and a write made while replication ran was in the next restore. The drill above, against the live store, runs once the cutover has made one.

## The preview handler for map links

[Decision 129](../decisions/129-a-map-links-preview-is-in-the-page-itself-and-the-edge-function-goes.md)'s service, `scripts/read-path/preview.ts`, answers a link to the map that names a sighting (`?o=`) or a day (`?d=`). It returns the built `/app/dist/index.html` with its generic title, description and link-preview tags replaced by that sighting's or day's, and `<meta name="robots" content="noindex">` for a sighting link. (`fb:app_id` is in `index.html` itself.) It reads the id index, the aliases and the day files from `/data/export` on local disk, with the same lookup the browser uses (`findOccurrenceWith`, `src/read-path-shard.ts`), and asks the write API (`127.0.0.1:8082`) for a native sighting no file holds yet; a write API that is down or slow, as in maintenance mode, means "no such sighting". Times are worded with `observedClock` and `observedClockRange` and places with `placeLine`, the functions the site's cards use, so a preview and a card say the same thing. An unknown or malformed address gets the generic tags with status 200.

It listens on `127.0.0.1:8083`. `fly/start.sh` runs it as a process of its own with its own restart loop (a five-second pause), started before the maintenance branch, so it also runs in maintenance mode, and its exit never stops the machine. Caddy sends it a GET or HEAD for `/` or `/index.html` only when the address has an `o` or a `d`, with a two-second limit on its response headers; a plain `/` is the precompressed static file, as before. When the handler is not running, is too slow, or answers an error (including its own 503, below), Caddy serves the static `index.html` with status 200 and the whole file. The fallback removes the request's `If-None-Match`, `If-Modified-Since`, `Range` and `If-Range` first, because `file_server` would otherwise answer a matching validator with an empty body that `status 200` passes off as the page. A fallback for a sighting link carries `X-Robots-Tag: noindex`. The handler compresses its own answer (Brotli, else gzip, honouring `q=0`) and sends a weak `ETag`, so a revalidation costs a `304`.

**Memory.** The machine's memory is shared with the build ([decision 091](../decisions/091-a-save-never-waits-for-an-ingest.md)). The handler is a second node process: about 98 MB resident when idle, which counts against the services' idle share, and about 190 MB at most in the measured worst case (a 2 MB day file, 1,500 requests three at a time; with 50 at a time most are answered 503 and it peaks near 140 MB). Three things bound it. It answers at most four requests at once, and a fifth gets `503`, which Caddy turns into the static page. It keeps only the last three parsed day files. And `fly/start.sh` starts node with `--max-old-space-size=96`, so a runaway ends in a restart by its loop instead of taking memory from the build. Measure again, on a day file of the largest real size, before raising any of these.

Since step 2 of decision 129, CloudFront has a behaviour for `/index.html` (which answers `/` as well) that passes `o`, `d`, `x`, `y` and `z` to the Fly app, so map links reach the handler through salishsea.io, [see below](#map-links-through-cloudfront). No edge function stands in front of it, so a crawler gets the same page as a person. To check the handler alone, ask the app's own address:

```sh
curl -s 'https://salishsea-io.fly.dev/?o=<an id from a day file>' | grep -E '<title>|og:|robots'
curl -sI 'https://salishsea-io.fly.dev/?d=2026-11-29'
```

**Before any change to `fly/Caddyfile`, or to what the handler answers, run `fly/check-caddy.sh`.** It needs Docker. It runs the Caddyfile with the Caddy version `fly/downloads.tsv` pins (cached under `node_modules/.cache/caddy`) over a small fixture, with the handler up, killed, stopped and answering 500. For each state it asks for a link plain, with a matching `If-None-Match`, with a future `If-Modified-Since` and with `Range`, and expects the whole page with status 200 every time. It also compares `/`, `/api/x`, a missing asset, a profile path and other requests with the Caddyfile this work started from, and exits non-zero on any difference. It takes about a minute. A CI job could run it as it is, on a runner with Docker, as one more step beside the tests; it is not wired in.

### Map links through CloudFront

The behaviour for the path `/index.html` is in [`infra/lib/infra-stack.ts`](../../infra/lib/infra-stack.ts) (`sitePages` and `mapPageCachePolicy`). CloudFront applies the default root object before it matches a behaviour, so this one answers `/`, `/?o=…` and `/index.html?…`; a behaviour for `/` would match nothing. It is the default behaviour's twin (same origin, security headers and compression) with a cache policy whose key holds `o`, `d`, `x`, `y` and `z`, so every distinct view is its own cache entry. The origin sends `Cache-Control: no-cache` with a weak `ETag`; because the policy's minimum lifetime is one second, CloudFront keeps a page for one second and then revalidates it with that `ETag`. A page the fallback served (the handler was down) is therefore kept for one second at most, and the next request after the handler is back gets the real page. Query strings other than the five are not passed on.

**If map links misbehave** (a wrong or generic title, a missing `noindex`, slow or failing links), look in this order. First, ask the Fly app's own address as above: if that is right, the handler is fine and the fault is at CloudFront. Then `fly logs -a salishsea-io` for lines starting `preview:` (the address and the error), which show a handler that is failing, and Caddy's access log for `502` or `504` answered from the fallback, which show one that is down or slow. Then the distribution: `aws cloudfront get-distribution-config` should show a cache behaviour with `PathPattern` `/index.html` carrying the `salishsea-map-page` policy, and every behaviour's `LambdaFunctionAssociations` with `Quantity` 0. The static page is the fallback for every failure, so a broken handler costs previews, not the map.

**To bring the edge function back,** revert the pull requests of steps 4 and 3, in that order, and let the deploy run: it creates the function again in a new us-east-1 stack, attaches it, and the function answers the listed crawlers once CloudFront has copied it to the edge, a few minutes. Only after that can step 2 be rolled back.

**To roll step 2 back,** revert the pull request that added the behaviour and let the deploy run. The distribution goes back to dropping the query string, and the handler keeps running, unused. Do not revert step 1 first: reverts go in the reverse order of the steps. The deploy runs CDK, then switches the Fly image, then smoke. Step 1 is already in the running image, so between CDK and the switch nothing is broken: the new behaviour reaches a handler that is there, and were it absent, Caddy would serve the static page.

When a preview is wrong, find which side it is. A link that shows the generic tags either names a sighting the files do not hold (look it up: its shard is `ids/<idShard(id)>.json`, `src/read-path-shard.ts`), or the handler is down or failing and Caddy is serving the static page; the machine's logs say `preview:` with the address and the error. A page whose tags are right but whose picture is wrong is the card renderer (`/cards/*`, a Lambda) or the photo's licence, not this handler. The handler rewrites the built `index.html`, which Vite reformats, so `pnpm build` runs `scripts/check-preview-tags.ts` on `dist/index.html`. It fails if a tag the handler replaces has moved below the stylesheet or past the first 4 KB, or if the handler can no longer write its tags into the built page. If a tag it replaces has gone anyway, the handler answers `500` and Caddy serves the static page.

## Where state lives

| Path | What | Provenance |
|---|---|---|
| `/data/mirrors/{maplify,inaturalist,orcasound,orcasound-detections,orcahello}.sqlite` | the upstream mirrors, holding only what each source said | derived: a lost one is rebuilt by a backfill (below) |
| `/data/mirrors/runs.sqlite` → `/status/ingest-runs.json` | each ingest run's outcome; what the heartbeat reads | log |
| `/data/mirrors/arrivals.sqlite` | when the site first showed each report, and when Acartia first listed it ([decision 145](../decisions/145-we-record-when-each-report-reached-us.md)); written by `fly/build.sh` after each build | log: it can't be rebuilt, and a lost one starts again from the next build |
| `/data/mirrors/maplify-names.json` → `/status/maplify-names.json` | the name guard's report: what its checked-in baseline (`data/maplify-names.json`, decision 083) should become, every Maplify (name, scientific name) pair the last passing build resolved and what it resolved to | derived: rewritten by each passing build; `node scripts/read-path/refresh-maplify-names.ts` copies it into the checkout for a pull request |
| `/data/mirrors/water-regions.json` | the basemap's water regions, which name each sighting's place (decision 099), fetched by `water-regions` from the URL `src/basemap-style.json` names | derived: a lost one is fetched again by the next build |
| `/data/mirrors/places-osm.json` | the basemap's OpenStreetMap place list, which places the landmarks named from OpenStreetMap (decision 100), fetched by `water-regions` beside the regions | derived: a lost one is fetched again by the next build |
| `/data/mirrors/places-parks.json` | the basemap's list of shore parks, which places the park landmarks (decision 119), fetched by `water-regions` beside the OpenStreetMap list; the site's search never loads it | derived: fetched again from the URL the style names |
| `/data/mirrors/water-mask.png`, `water-mask.json` | the basemap's water mask (basemap decision 028), the sea as a 1-bit picture of 90 m cells with its georeference, which the distance by sea is measured on (`src/sea-distance.ts`). Fetched by `scripts/read-path/fetch-water-mask.ts` from the URLs `src/basemap-style.json` names under `salishsea:water`. Run by the `water-mask` task of the build graph, and read by `occurrence-days`, which joins each day's reports by sea (decision 063, amended; the encounter timelines read its day files), and by `derive-occurrences`, which sets the floor on an iNaturalist cetacean's accuracy by its distance from land (decision 124, `salish-quqf.2`). A style that names none makes the fetch exit 1 (it prints `absent` and writes nothing), so the build stops at that task and the days are not joined without the mask; the site's style must name a basemap version that publishes one | derived: a lost one is fetched again |
| `/data/mirrors/register.duckdb` | the register release the build holds (`register.edition` says which), written whole by `ingest-register` and renamed into place | derived: a lost one is fetched again by the next build |
| `/data/read-path.duckdb` | the store's snapshot of what users write, the reference tables from `data/reference/`, the catalogue (every individual and social group generated from the register, the Southern Residents' and the Bigg's, decisions 070 and 123; the other designations, the nicknames' status, the parties and the haul-out sites from `data/catalogue/`), and the build's own derived relations | derived |
| `/data/store/salishsea.db` | what users write (decision 065): sightings, photos' URLs, contributors, sign-ins, feedback, a row for each post sent from Facebook, and what those posts say (members' names and comments, shown to nobody) | **authoritative** — the write API's alone; replicated by Litestream (above) |
| `/data/facebook-sends/` | the HTML of posts sent from Facebook, gzipped, one file a send; holds group members' names and comments | log: a week, or a month for a send that couldn't be read, then deleted by the API |
| `/data/stelis/` | Stelis's build history (30 days) and content-addressed blocks for `salishsea`, the build from the snapshot on | log |
| `/data/stelis-ingest/` | the same for `salishsea-ingest`, the four source ingests | log |
| `/data/export/` | every published file | derived |
| `/data/private/contributor-figures.json` | every contributor's figures, for their page ([decision 153](../decisions/153-a-contributors-page-says-which-animals-and-photos-never-which-days-and-stays-private-until-they-publish-it.md)); Caddy serves nothing from `/data/private` | derived; it names people and counts their sightings, so it stays private |
| `/app/data/maplify-unnamed.tsv` | the curator's allow-list of accepted un-namings | from git, in the image |

## Stopping and restarting

On `SIGTERM` (`fly.toml`'s `kill_signal`; a deploy, `fly machine restart`, `fly machine stop`), `fly/start.sh` stops the schedule, then the preview handler and the write API, waiting while Litestream makes its final sync, then Caddy. All of that fits in a few seconds of `kill_timeout`'s sixty. A running build is not waited for: Fly has stopped routing to the machine by then, so waiting would be downtime. `fly/deploy.sh` takes `/data/ingest.lock` and then `/data/build.lock` before it switches, so no ingest or build is running when a deploy stops the machine. Any other stop may kill one, and the next build repairs it ([decision 066](../decisions/066-a-deploy-takes-the-build-lock-and-the-machine-stops-its-writers.md)). While a deploy holds the locks, an operator command run under either waits for it, as it would for a build.

## Maintenance mode: for anything longer than a query

For a backfill, a repair of the snapshot or a measurement — anything that would hold a lock for more than a minute or two — put the machine in maintenance mode rather than racing the schedule for it:

```sh
fly machine update 82973dc7675348 -a salishsea-io --env READ_PATH_MAINTENANCE=1 -y   # in
fly machine update 82973dc7675348 -a salishsea-io --env READ_PATH_MAINTENANCE=0 -y   # out
```

A deploy replaces the machine's environment with `fly.toml`'s `[env]` table, so a merge to `main` ends maintenance mode. Don't merge while the machine is in it.

Each is one reboot of the machine (about ten seconds). In maintenance, Caddy, the redirect server and the preview handler run and nothing else: every published file keeps serving, Fly's health check keeps passing, and the schedule and the boot build stay off, so `/data` is yours. `/status/maintenance.json` says since when; the heartbeat reads it and reports a planned window instead of filing a stale-build issue (it still files one if a window runs past a day). The Sentry cron monitor can't read it: **mute `read-path-build` in Sentry before entering maintenance, and unmute it after**, or it opens an issue half an hour in ([below](#is-the-build-publishing-the-sentry-cron-monitor)). Visitors notice nothing except that the files stop advancing; a signed-in contributor sees their own sightings live as always. Leaving the mode boots normally, build included. (Beeline's PR #132 is the same idea for an app with a store to keep closed; here the site is static, so it can simply keep serving.)

## Is the build publishing? The Sentry cron monitor

Each scheduled build checks in to the Sentry cron monitor [`read-path-build`](https://beam-reach.sentry.io/crons/salishsea-io/read-path-build/) ([`fly/build.sh`](../../fly/build.sh), decision 012 as amended): `ok` when it rewrote `manifest.json`, which waits on every other file, `error` when it didn't. A build that doesn't run at all, because the machine is down or the schedule stopped, checks in nothing, which Sentry counts as missed. Six in a row without an `ok`, half an hour, open a Sentry issue, and the first `ok` resolves it. The monitor's settings travel with each check-in, so change them in `build.sh`, not in Sentry. A save's build doesn't check in.

What it doesn't tell you is *why*. For that, read the build's log (`flyctl logs -a salishsea-io --no-tail`, a failing task prints `✗ <task> — exit 1` and the tasks it blocked `⊘`), or ask Stelis, below.

## Looking at the machine: take a lock first

The machine has 2 GB and no swap ([decision 091](../decisions/091-a-save-never-waits-for-an-ingest.md)). The services and the kernel take about 350 MB. Over the builds from 2026-11-04 to 2026-11-07, the ingest build's largest task peaked at 240 MB (`ingest-inaturalist`), and the derive build's largest at about 475 MB (`encounters`, with `derive-occurrences` close behind at about 460 MB). These are each task's own peaks: the two Stelis engine processes come on top of them, and a figure marked `(sampled)` is a lower bound. Moving to DuckDB 2.0 ([decision 108](../decisions/108-the-build-moves-to-duckdb-2.md)) brought `derive-occurrences` down from about 720 MB. For a later figure, read the `⏱ memory` line at the end of a build's log. The two builds can run at once. Anything you run beside them competes with them; a Stelis query run during a build was killed at 137 on 2026-10-04, when the machine had 1 GB. So run operator commands under a lock: `/data/build.lock` for anything about `salishsea` or the snapshot, `/data/ingest.lock` for anything about an ingest or a mirror. The ingests and a save's build can run beside each other, so a measurement that must have the machine to itself takes both. A scheduled build that finds the ingest lock held skips that tick, and one that finds the build lock held waits up to two minutes:

```sh
fly ssh console -a salishsea-io -C "sh -c 'cd /opt/stelis && flock /data/build.lock racket src/main.rkt --project /app/stelis/salishsea.rkt --explain --last'"
```

Useful questions, under the lock of the project asked:

- `--explain --last` — what the last build decided and did, task by task; asked of `salishsea-ingest`, each ingest's receipt (unchanged / changed / **unreachable**).
- `--history build.occurrences` — the occurrences' digest timeline; `--history build.occurrences:<id>` why one moved.
- `--why <task>` — what would make a task run now.
- `--commands <artifact>` — the exact hermetic command for each task that would run.

These ask `salishsea`, whose state is in `/data/stelis`, the image's `STELIS_STATE_DIR`. For an ingest, ask its own project with its own state dir:

```sh
fly ssh console -a salishsea-io -C "sh -c 'cd /opt/stelis && flock /data/ingest.lock env STELIS_STATE_DIR=/data/stelis-ingest racket src/main.rkt --project /app/stelis/salishsea-ingest.rkt --explain --last'"
```

The operator build log shows the last 30 builds on one page. Neither project writes it after a build, because drawing it took about six seconds of every build ([Stelis `7f8fef4`](https://github.com/rainhead/stelis/commit/7f8fef43f4e14331457267f33f9e641b2fc0d93e); `#:build-log-after-build? #f` in [`stelis/salishsea.rkt`](../../stelis/salishsea.rkt)). The `build-log.html` in `/data/stelis` is from 2026-10-05. To read the current one, draw it into the state dir, then fetch it:

```sh
fly ssh console -a salishsea-io -C "sh -c 'cd /opt/stelis && flock /data/build.lock racket src/main.rkt --project /app/stelis/salishsea.rkt --render-log'"
fly ssh sftp get -a salishsea-io /data/stelis/build-log.html build-log.html
```

## How long reports take to reach the site

[`scripts/publication-delay.ts`](../../scripts/publication-delay.ts) prints the delay from sighting to site, by source and collection, from a copy of the log of arrivals. `VACUUM INTO` makes a whole copy without holding up a build. If it says the database is locked, a build was writing the log; run it again. The commands are chained so that a step that fails can't leave an old copy to be read as a new one:

```sh
rm -f arrivals.sqlite &&
fly ssh console -a salishsea-io -C "rm -f /tmp/arrivals-copy.sqlite" &&
fly ssh console -a salishsea-io -C "node -e \"new (require('node:sqlite').DatabaseSync)('/data/mirrors/arrivals.sqlite').exec('VACUUM INTO \'/tmp/arrivals-copy.sqlite\'')\"" &&
fly ssh sftp get -a salishsea-io /tmp/arrivals-copy.sqlite arrivals.sqlite &&
node scripts/publication-delay.ts arrivals.sqlite 7
```

"Counted: 40 of 52" on the row for Acartia means Acartia's feed had 40 of the 52 reports. Reports sent straight from a phone app aren't in the feed. For `maplify:whale_alert` nearly all should be; if few are, look in the build's log for `couldn't save Acartia's arrival times`.

## Refreshing the landmarks

The landmarks a card names (decision 100) are `data/reference/landmarks.tsv`, which [scripts/propose-landmarks.ts](../../scripts/propose-landmarks.ts) proposes from the reports in the Maplify mirror. To refresh it, copy the mirror under the ingest lock, so no ingest writes it mid-copy (at worst one scheduled ingest skips a tick), then run the script on the copy and review the diff in a pull request:

```sh
fly ssh console -a salishsea-io -C "flock -w 60 /data/ingest.lock cp /data/mirrors/maplify.sqlite /tmp/maplify-copy.sqlite"
fly ssh sftp get -a salishsea-io /tmp/maplify-copy.sqlite maplify.sqlite
fly ssh console -a salishsea-io -C "rm /tmp/maplify-copy.sqlite"
curl -sSfL https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/DomesticNames/DomesticNames_WA_Text.zip | bsdtar -xOf - Text/DomesticNames_WA.txt > gnis_WA.txt
node scripts/propose-landmarks.ts maplify.sqlite gnis_WA.txt
```

The GNIS file of Washington's names, the one the basemap's build uses (on Hostess it is cached in `~/basemap-data/cache/gnis_WA.txt`), lets the script propose small communities the place lists lack, such as Richmond Beach, at their GNIS positions ([decision 119](../decisions/119-the-parks-and-small-communities-reporters-watch-from-are-landmarks.md)). The script also proposes the shore parks reporters name, from the basemap's list of them, by full name or by a short form after a word that places something (*from Stamm* for Stamm Overlook Park); check each new park's reports, and give a park the name reporters use as its `says` where it differs (Constellation Park). Without the GNIS file the script proposes no small communities. A community whose name is a listed place's without its last word (Camano, for Camano Island) is not proposed, and a review should strike any that a report names in another sense (Waldron for Waldron Island). The script adds the places reports newly name and updates each row's count, and keeps every row the file had, with its `says`. To strike a name out, empty its `says`; a refresh leaves it so.

## Backfilling a mirror

The ingests fetch a window each run (Maplify: 30 days plus one sampled older month; iNaturalist: what changed since the last run, the last ten days, and one older month). A mirror lost or newly created gets the rest by running the same script by hand with a window, under `/data/ingest.lock` so no scheduled ingest writes beside it. It runs as `app`, as the build does (`fly/start.sh`): `fly ssh console` is root, and a file a root run creates, such as a mirror recreated from nothing, belongs to root, so the build can't write it afterwards. A manual run fails loudly rather than keeping the last good copy, and records itself in the run log as `manual`:

```sh
# Maplify, one month; serves history, so any window works
fly ssh console -a salishsea-io -C "sh -c 'cd /app && flock /data/ingest.lock setpriv --reuid=app --regid=app --init-groups env HOME=/home/app node scripts/read-path/ingest-maplify.ts /data/mirrors/maplify.sqlite 2026-01-01 2026-01-31'"
# iNaturalist, likewise — but it asks for at most 60 requests a minute (decision 041), so a year takes hours; do it a month at a time
fly ssh console -a salishsea-io -C "sh -c 'cd /app && flock /data/ingest.lock setpriv --reuid=app --regid=app --init-groups env HOME=/home/app node scripts/read-path/ingest-inaturalist.ts /data/mirrors/inaturalist.sqlite 2026-01-01 2026-01-31'"
```

Orcasound's bouts are read whole every run, so their mirror needs no backfill. Nor do its detections (decision 122, `salish-fizm.5.4`). Each run reads from orcasite's `/api/json/detections/changes` what changed since the newest change the mirror holds. Once a day, and when the mirror is new, it reads every detection (about 41 pages) and deletes those orcasite no longer has, because an admin's deletion is never reported. A scheduled full read may delete at most a tenth of the mirror: when it would delete more, it writes what it read, keeps the rest and records the run as refused. A full read that returns nothing is refused and writes nothing. To apply such deletions, or to read in full at once, run the script by hand with `--full`, which has no limit on deletions:

```sh
fly ssh console -a salishsea-io -C "sh -c 'cd /app && flock /data/ingest.lock setpriv --reuid=app --regid=app --init-groups env HOME=/home/app node scripts/read-path/ingest-orcasound-detections.ts /data/mirrors/orcasound-detections.sqlite --full'"
```

OrcaHello's answers to the detections do need a backfill. Its API reloads and sorts a whole query's rows for every page and fell over on 2026-11-24 when asked for all of time, so its mirror is asked for one UTC day at a time, two seconds between pages, and never in a range longer than a day: the schedule (`plan` in [`scripts/ingest/orcahello.ts`](../../scripts/ingest/orcahello.ts)) reads its state from the mirror's `state` and `windows` tables, and fetches today and yesterday at most every 20 minutes, the one of the last thirty days fetched longest ago at most every four, and one older day at random at most every hour, whatever the build's tick. On a 5xx, a 403, a 429 or a timeout a run stops, keeps what it has and the next one tries again. The mirror never deletes. Its backfill takes at most 31 days a command, a day at a time with a pause between, and will be slow; run one command at a time and never a loop:

```sh
fly ssh console -a salishsea-io -C "sh -c 'cd /app && flock /data/ingest.lock setpriv --reuid=app --regid=app --init-groups env HOME=/home/app node scripts/read-path/ingest-orcahello.ts /data/mirrors/orcahello.sqlite 2026-01-01 2026-01-31'"
```

A scheduled Maplify run refuses to delete more than a tenth of a window's stored sightings in one go (a response cut short would otherwise read as a month of retractions) and fails instead; the run log's error names the window. If Maplify really did retract them, a backfill of that window by hand applies the deletes — the manual run has no floor. The iNaturalist mirror's taxa refresh themselves (thirty a run) and pick up what the register names on the next scheduled run. Its observations' identifications and comments (decision 075) backfill themselves too: each scheduled run asks about the next 200 observations that have no identification, by ascending id past a cursor in the mirror's `sync` table (`identifications_backfilled_through`). A whole mirror takes about a day and a half of builds, and the run log names each batch. A comment added to an old observation doesn't move its `updated_at`, so the mirror has it only once that observation is fetched again. Each scheduled run also fetches any taxon an identification names that the mirror doesn't hold yet, such as a gull someone suggested for a seal, so the derivation can tell an identification that agrees from one that disputes (decision 080); until it arrives, that identification counts for neither. An observation's annotations, such as Alive or Dead (`salish-1y8`), arrive whenever it is next fetched, as its votes did (decision 081); one mirrored before then shows no vitality until the anti-entropy window reaches it or a backfill by hand covers its dates.

### After decision 112: restoring what the old key lost

Until 2026-11-05 the Maplify mirror was keyed on the sighting's number alone, and 657 sightings were overwritten by another source's sighting with the same number ([decision 112](../decisions/112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md)). The mirror is rebuilt keyed on (source, id) by itself, in the first Maplify ingest run after the deploy that carries the change (a fraction of a second; the run's log is unchanged). That keeps every row it had. The overwritten sightings return only when their months are fetched again, so after that deploy, run every month once, from the first one the mirror covers to last month. The current month needs none; the regular run's thirty days cover it. Each run takes the lock for one month, so scheduled ingests interleave. The manual run has no delete floor, and it stops and says so if a month fails to fetch or parse, which ends the loop; rerun from that month.

```sh
# from a machine with fly and GNU date
m=2014-04-01
while [[ "$m" < "2026-11-01" ]]; do
  end=$(date -d "$m +1 month -1 day" +%F)
  echo "maplify $m..$end"
  fly ssh console -a salishsea-io -C "sh -c 'cd /app && flock /data/ingest.lock setpriv --reuid=app --regid=app --init-groups env HOME=/home/app node scripts/read-path/ingest-maplify.ts /data/mirrors/maplify.sqlite $m $end'" || break
  m=$(date -d "$m +1 month" +%F)
done
```

Each month's log line says how many sightings it changed (the restored ones count as added) and, for a month with Whale Alert's legacy duplicates (2019 to 2021), `N repeated within the response, the earlier copy kept`. When it ends, the next build puts the restored sightings on the site, and a month fetched again changes nothing, which is the check that a month is whole.

## When the build refuses a register edition

Unless `REGISTER_TAG` holds it at one release (below), every build asks which release of the animals register is newest and adopts it if it is new — unless it would stop naming a (name, scientific name) pair from the Maplify mirror that the edition the build holds names. Then the build keeps the edition it holds, the `register` run in `/status/ingest-runs.json` fails with the pairs named, and the heartbeat files a `stale` finding for `register` the next time it runs, which GitHub's scheduler makes hours rather than minutes. Everything else keeps publishing. The fix is the same as for the name guard below: name the pair again in the register, or accept the un-naming with a row in `data/maplify-unnamed.tsv`. To hold the build at one edition meanwhile (or roll it back), set `REGISTER_TAG` in the `[env]` table of [`fly.toml`](../../fly.toml), and remove it to follow the newest release again; the deploy that the change's merge starts applies it. Every deploy replaces the machine's environment with that table, so a `REGISTER_TAG` set with `fly machine update --env` lasts only until the next merge to `main`. That command, which reboots the machine once, is still the quick way in an emergency, as long as the same value goes into `fly.toml` before anything else merges:

```sh
fly machine update 82973dc7675348 -a salishsea-io --env REGISTER_TAG=2026.09.6 -y   # hold until the next deploy
```

## When the map stops receiving new reports

The day files wait on `derive-occurrences`, `derive-identifier-candidates`, `derive-profile-links` and `derive-occurrence-animals` ([decision 134](../decisions/134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md)). When one of the last three fails, the build log shows `✗` on it and `⊘` on `occurrence-days`, and the map keeps the day files the last good build wrote. `manifest.json` waits on the day files, so it stops too and the Sentry cron monitor alarms after half an hour. Two things that people see go on updating, because they read `build.occurrences` alone: the calendar and the id index. So meanwhile the calendar counts reports that the day lists lack, and a link to a new report finds its day but not the report on it. Nothing needs undoing when the cause is fixed: the next good build rewrites every day the occurrences moved on since the last one.

- **The register.** Unless `REGISTER_TAG` holds it, the build adopts each new release of the animals register by itself (above), and the profile links are made from it, so a bad release can now stop the map, where before it stopped only the profile pages. Check `/status/ingest-runs.json` for a register tag adopted just before the failures began. If there is one, hold the build at the edition before it with `REGISTER_TAG` as above, which brings the map back at the next build, and tell whoever maintains the register what failed.
- **Anything else.** Read the failing task's lines in the build log, or `--explain --last` ([Looking at the machine](#looking-at-the-machine-take-a-lock-first)), and fix the cause in a pull request; a push to `main` deploys it. If the fix will take long, reverting the change that broke the task is the faster way back.

## Going back to today's join rule

Since `salish-2rki.12` the build joins each day by the branching rule ([decision 134](../decisions/134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md)): one line in [`src/day-tracks.ts`](../../src/day-tracks.ts) calls `branchingTracks` where it called `todaysPlaces`.

**After the pull request that switched it on merges,** do the third step below once: when the first build after the deploy has rewritten every day file, invalidate `/cards/*`, or a day's cached preview card goes on drawing today's rule for up to 30 days.

If the new tracks turn out wrong in a way a fix can't wait for, go back like this:

1. **Revert two commits, through a pull request.** On a branch from `main`, `git revert` the commit that switched the rule ("The build joins each day by the branching rule…") and the one that marked the decision records built ("Decision 134 and the records it amends… say the branching rule is built"); `git log --oneline -- src/day-tracks.ts docs/decisions/134-*.md` finds them. The first carries the tests that assert the rule the build runs, so the suite passes after the revert; the second keeps the records true. In the same pull request, amend [022](../decisions/022-regions-filter-data.md)'s amendment of 2026-12-13, which the revert leaves standing: its reason is the branching rule, so add that the rule was taken back and why whole groups stay. `main` takes only pull requests, so open one, and merge it when the build check passes.
2. **Wait for the full rewrite.** Changing `src/day-tracks.ts` changes `occurrence-days`'s address, so the first build after the deploy rewrites every day file under today's rule, and the encounter timelines follow, since they read the day files. It is done when that build's `occurrence-days` line in the log (`--explain --last`, [above](#looking-at-the-machine-take-a-lock-first)) says `days/: N files`, not `of K named day(s)`.
3. **Then clear the cached cards.** A day's preview card is cached by CloudFront for up to 30 days, and it draws the day's tracks, so invalidate `/cards/*` once, with the command in [deploys.md](deploys.md#cached-cards-after-a-rendering-change). Invalidating before the rewrite has finished lets a card be drawn again from a file of the old rule.

The rest of the change works under either rule and stays: a region shows whole groups ([022](../decisions/022-regions-filter-data.md), amended, as step 1 says), and the way a card measures its path after a meet. A tab still open on the branching rule's code draws today's files correctly.

## When the name guard holds

`maplify-names` fails when a register edition stops naming a pair the last passing build named; every published file then stays as it was, and the Sentry cron monitor opens an issue within half an hour (the heartbeat's `unpublished` check too, whenever it next runs). This should not happen: the build's register fetch refuses such an edition before adopting it. The guard still catches a pair the Maplify mirror didn't hold when the edition was judged. The fix is in the register (name the pair again) or, for an un-naming meant on purpose, a row in `data/maplify-unnamed.tsv` in a pull request — never an edit to `maplify-names.json` on the volume, which is only the last pass's report. The baseline the guard judges against is `data/maplify-names.json` in git (decision 083): a pair is guarded once it is there, and `node scripts/read-path/refresh-maplify-names.ts` copies the served report over it for a pull request whenever new pairs have appeared.

## Measuring a task

Every build measures each task it runs: the `⏱` line under each task in the build log ends with its peak memory (`peak 412 MB`, or `peak ≥ 412 MB (sampled)` when it is a lower bound), and the build ends with a `⏱ memory:` line naming its largest task. The figures are kept with each build's record, and the operator build log (above) shows them beside each task. How Stelis measures, and what each kind of figure means, is in Stelis's [`src/peak-memory.rkt`](https://github.com/rainhead/stelis/blob/9d407d01dbd8c02a9cbb243dbae007a5c78386bd/src/peak-memory.rkt). To measure one task outside a build, there is no `time` on the image. Peak RSS of one task, run alone into a scratch export dir:

```sh
# from /app, under the lock; EXPORT_DIR somewhere disposable
EXPORT_DIR=/tmp/measure node scripts/read-path/occurrence-ids.ts /data/read-path.duckdb & pid=$!
peak=0; while kill -0 $pid 2>/dev/null; do h=$(awk '/VmHWM/{print $2}' /proc/$pid/status 2>/dev/null); [ -n "$h" ] && peak=$h; sleep 0.2; done; wait $pid; echo "$((peak/1024)) MB"
```

Measured peaks are recorded on the bead that changed the task (`salish-xv35.10`, `.17`, `.19`).
