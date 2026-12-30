# Runbook: Deploys & CloudFront gotchas

How production deploys work, and the recurring surprises they produce. Audience: anyone (human or agent) running or debugging a deploy.

## How it deploys

Push to `main` → GitHub Actions [`deploy.yml`](../../.github/workflows/deploy.yml) → CDK (`infra/`, whose app Node runs from its TypeScript source, decision 144) updates the stack. A map link's preview is made by the preview handler on the Fly machine, which CloudFront reaches through its `/index.html` behaviour ([read-path-build.md](read-path-build.md#map-links-through-cloudfront), decision 129). Crawlers get the same page as people. The Lambda@Edge function that used to answer a list of preview crawlers ([decision 002](../decisions/002-static-spa-edge-architecture.md)) was deleted in December 2026, so no code runs at CloudFront's edge.

A pull request merges into `main` only once the **build** and **image** checks have passed on it. The build check is the [Build workflow](../../.github/workflows/build.yml), which builds the site and runs the site's, the read-path graphs' and `infra/`'s tests on the pull request. A repository ruleset requires both ("main: tests pass before merge", under Settings → Rules), with no one allowed to bypass it. So `gh pr merge --auto` waits for the checks, and a commit pushed straight to `main` is refused, since nothing has checked it; even a one-line bookkeeping change goes through a pull request. After the merge, the Deploy workflow runs the same tests again on the commit that landed on `main` (its *Test* job) before it changes production. Before 2026-11-25 nothing was required, and an automatic merge happened at once, before the tests had finished.

The image check is [`image.yml`](../../.github/workflows/image.yml): `fly/deploy.sh check` builds the production image and pushes nothing. The build check can't see a fault in the image, because it runs on a full checkout and the image is built without what `.dockerignore` names. It has been required since 2026-12-29. The image downloads from outside servers (Debian's, npm's, GitHub's), so when one of them is down the check fails and nothing can merge: rerun it once the server is back, or, for an urgent fix, take **image** out of the ruleset and put it back afterwards. A pull request last pushed before that date has no image check to pass, and needs a new push to get one.

### The site people see is the Fly app, and the same workflow deploys it

CloudFront's default origin is the `salishsea-io` Fly app ([decision 061](../decisions/061-ingest-and-derivation-move-into-the-build.md), `salish-xv35.16`). It serves the site, runs the read-path build and holds the write API. The workflow's **Fly app** job deploys it on every push to `main`, after the deploy job has updated AWS (`salish-t3g.5`). It runs [`fly/deploy.sh`](../../fly/deploy.sh), and the same script redeploys by hand from a clean checkout:

```sh
fly/deploy.sh      # build, then switch; `build` or `switch` alone, `check` to build and push nothing. See its header.
```

The job authenticates with `FLY_API_TOKEN`, a secret in the `production` environment holding an app-scoped deploy token. That token can also `fly ssh` to the machine, which is how the machine's locks are taken. The **Fly image** job uses it first, so a missing or broken token fails the run there, before anything changes. To rotate it:

```sh
fly tokens create deploy -a salishsea-io --name "GitHub Actions deploy" \
  | gh secret set FLY_API_TOKEN --env production -R salish-sea/salishsea-io
fly tokens list -a salishsea-io       # then revoke the old one: fly tokens revoke <id>
```

The Stelis commit the image runs is [`fly/stelis-commit`](../../fly/stelis-commit), and the Stelis image built from it, by digest, is [`fly/stelis-digest`](../../fly/stelis-digest) ([decision 085](../decisions/085-stelis-arrives-as-an-image-pinned-by-digest.md)). To move Stelis, merge the Stelis commit to its main first and wait for its image workflow to publish `ghcr.io/rainhead/stelis:<commit>` (a few minutes), then run `fly/pin-stelis.sh <full commit>` (`git -C ~/dev/stelis rev-parse <ref>`), which writes both files after checking the image is labelled with that commit, and commit them in a PR here. That PR deploys the graph change and whatever here depends on it together; the Dockerfile refuses a digest whose image was not built from the pinned commit. Because the pin is committed, the commit `salishsea.io/release.json` names also says which Stelis production runs.

The binaries the image downloads (the DuckDB CLI, Caddy, Litestream, supercronic) are pinned by sha256 in [`fly/downloads.tsv`](../../fly/downloads.tsv) and fetched by [`fly/fetch.sh`](../../fly/fetch.sh) from our own mirror first, `salishsea.io/downloads/<sha256>` (the `salishsea-io-downloads` bucket, [decision 084](../decisions/084-the-image-builds-downloads-come-from-our-own-mirror-first.md)), then from the upstream URLs the TSV lists; only a file matching the checksum counts. To move a pin, change the sha256 and URL in the TSV, run `scripts/downloads/mirror.sh` with the `orcasound` AWS profile (it uploads what the bucket lacks and skips the rest), and deploy. A pin the bucket doesn't hold yet falls back to upstream, so a forgotten mirror step costs nothing until that upstream fails. Racket, its packages and the engine are not downloaded by the image build at all: they come out of the Stelis image by digest (above), so the hosts that build depends on for Stelis are ghcr.io and nothing else.

The script builds and pushes the image first, tagged with the commit and the Stelis pin, while the machine goes on serving and building. It then takes the machine's locks, the ingests' and then the build's, waiting out a running ingest and a running build so the switch doesn't kill one, and deploys that image ([decision 066](../decisions/066-a-deploy-takes-the-build-lock-and-the-machine-stops-its-writers.md)). On the stop signal the old machine stops the write API and lets Litestream make its final sync before it goes. If the lock can't be had within five minutes, a build is probably stuck. The deploy then fails with production untouched, and the image is already pushed for a rerun. If `fly ssh` can't reach the machine at all ("tunnel unavailable … timed out", which Fly's API does now and then), the script restarts the local Fly agent and tries again, three tries in all, before failing the same way. A failed deploy lets go of its hold on the locks at once, by the process id the hold wrote, rather than after its ten minutes.

A green Deploy run therefore means the merged commit is what salishsea.io serves, and its smoke job tested that image. Check with `curl -s https://salishsea.io/release.json`.

**Rollback is a Fly image.** Every Fly deploy is a release with a retained image:

```sh
fly releases -a salishsea-io --image                      # pick the last good one
fly deploy -a salishsea-io --image <the image reference from that list>
```

Images deployed since decision 066 are tagged with their commit and Stelis's. Earlier ones carry `deployment-<id>`. `fly deploy --image` by hand skips `fly/deploy.sh`'s locks, so a running ingest or build may be killed. The next build repairs that.

The image carries the site bundle, the read-path scripts and the pinned Stelis together, so rolling it back rolls all three back; the data on the volume (`/data`: the snapshot, the mirrors, the build history) stays as it is, and the next build at the old pin runs over it. Two things a release does not carry: `fly deploy --image` applies the `fly.toml` of the checkout you run it from, so check out the release's commit first (the `GITHUB_SHA` build arg in `fly/deploy.sh` is how an image names its commit); and Fly secrets, which are set on the app, not in a release.

### dev.salishsea.io is deployed by hand

[Decision 072](../decisions/072-dev-salishsea-io-is-a-branch-build-over-production-data.md): dev.salishsea.io serves whatever was last deployed to it, built from any checkout, over production's data. It is read-only, has no profile pages, and nothing deploys it on push:

```sh
scripts/deploy-dev.sh   # builds this checkout, syncs it to the dev bucket, invalidates
curl -s https://dev.salishsea.io/release.json   # which commit it shows
```

The script needs AWS credentials (`AWS_PROFILE`, default `orcasound`). Its distribution and DNS are in the CDK stack, so a push to `main` deploys changes to them like any other infrastructure.

The run is these jobs ([decision 024](../decisions/024-deploy-gating-and-alerting.md)):

| Job | What it does |
|---|---|
| **Test** | Calls [`build.yml`](../../.github/workflows/build.yml) — the same suite PRs run (type drift, build, unit tests, infra tests) against the commit being deployed. Nothing reaches production without it. |
| **Fly image** | `fly/deploy.sh build`: builds the image on Fly's remote builder and pushes it, tagged with the commit and the Stelis pin, alongside Test (`salish-t3g.10`). Nothing in production changes. The build uploads the bundle's source maps to Sentry. An image that won't build, or a `FLY_API_TOKEN` that can't, stops the run here, before anything changes. |
| **Deploy** | `cdk deploy`. Waits for both Test and Fly image. |
| **Fly app** | `fly/deploy.sh switch` after the deploy job: takes the machine's locks, then deploys the pushed image (decisions 066 and 091). A failure here leaves the previous image serving behind the newly deployed stacks; `fly/deploy.sh switch` from that commit retries it. |
| **Smoke** | Calls [`smoke.yml`](../../.github/workflows/smoke.yml) against `https://salishsea.io`, after the Fly app job, or after the deploy job alone if the Fly job failed: the previous image behind new infrastructure is what most needs checking. After a switch, the tests first wait, up to ten minutes, for the new machine to finish a full build of the deployed commit, as `/status/last-full-build.json` says ([`scripts/wait-for-build.ts`](../../scripts/wait-for-build.ts)); until then moved pages answer 404 and map links get the generic preview. If it never does, the step warns and the tests run anyway. The daily and manual runs don't wait. A production that doesn't answer correctly fails the deploy run. The map-link specs ask for a sighting link both as a preview crawler and as an ordinary browser, and expect the same page (decision 129). |
| **Watch** | Watches the jobs that bind the `production` environment (Deploy, Fly app). When one waits fifteen minutes with no runner, GitHub has lost it: see [gotcha 4](#gotcha-4--a-deploy-stuck-waiting-holds-every-later-one). |
| **Alert / Resolve** | On failure, opens or updates the single `deploy-failed` issue; on a fully green run, closes it. |

**Mobile Safari** is checked separately, not in the deploy run: [`ios-safari-smoke.yml`](../../.github/workflows/ios-safari-smoke.yml) runs daily on a macOS runner, opening the map and a profile page in Safari in Apple's iOS Simulator and failing when a screenshot doesn't show the site's own teal. If it fails because Safari didn't show the test's own page, a plain magenta one opened before each check, the simulator is at fault, not the site. It exists because Safari on iOS 27 refused a time-zone name Chromium accepts, and the page was white on iPhones for eleven days while the smoke test above passed (`SALISHSEA-IO-44`). The simulator has to be as new as the phones (iOS 26.5's accepted the same name), so move the job's `runs-on` to GitHub's newest Xcode image when Apple ships an iOS. A Sentry alert covers what it can't: any unhandled error reaching three visitors in a week emails, once a day per issue.

Two things to know when reading a red run:

- **A red Deploy does not imply production changed.** If *Test* or *Fly image* failed, the deploy job never ran and production was untouched — that is the gate working. The failure issue says which case it is.
- **There is no automatic rollback.** If the deploy job or the switch failed, everything before the failing step already landed; read the log to see how far it got, and fix forward, or switch the Fly app back to an earlier image (above).

An open `deploy-failed` issue means a run failed and has not been followed by a green one. **Read its first bold line before assuming production is broken** — the issue states whether the run got past the deploy job's point of no return (`Production may be partially updated`) or failed before it (`Production was not touched`). Either way the next green deploy closes it, so it should not need manual triage-and-close.

## Gotcha 1 — `DELETE_FAILED` on an old Lambda@Edge version (retired)

This was about the Lambda@Edge function that answered preview crawlers. Each change to it published a version that CloudFront copied to its edge locations, and CloudFormation's delete of the old version failed until those copies drained, hours later (`salish-v6xq`). The function was deleted in decision 129's step 4. The heading stays so later gotchas keep their numbers.

## Gotcha 2 — "Cannot update bucket policy of an imported bucket" (retired)

This was about the `salishsea-io` site bucket as a CloudFront origin. Since 2026-10-03 the default origin is the Fly app and the bucket is no origin at all, and since `salish-t3g.10` the deploy no longer syncs a site into it. Its `site/` prefix holds the last Supabase-mode build, frozen on 2026-10-06. The heading stays so later gotchas keep their numbers.

## Gotcha 3 — re-running an old deploy rolls production back

**Symptom.** A Deploy run fails on something transient (`Configure AWS Credentials` is the one we've seen). You hit *Re-run jobs*. Production silently reverts to whatever the tree looked like at that run's commit.

**Why.** A re-run checks out its **original** `head_sha`, not the current tip. Deploys are also serialized (`concurrency: deploy-production`, `cancel-in-progress: false`), so the re-run waits its turn and can land *after* a newer commit has already deployed — overwriting it. This happened on 2026-07-27: a re-run of `007b738` finished ten minutes after `7a66891` and reverted it (bd `salish-i74`).

**What now happens.** The Deploy job compares `github.sha` against the current tip of `main` ([`require-current-tip`](../../.github/actions/require-current-tip/action.yml)). It runs twice: after checkout, and again immediately before the first remote change. If they differ, the run ships nothing, and how it ends says why:

- **Cancelled (grey):** a first attempt that a newer merge overtook while it waited or tested, with a Deploy of the newer commit queued behind it or already run. That run deploys both, so what to watch is its result, not this one's. This is the usual case, two merges in quick succession ([decision 024, amended 2026-10-31](../decisions/024-deploy-gating-and-alerting.md#amendment-2026-10-31--an-overtaken-run-ends-cancelled)). GitHub can take minutes to create the newer commit's run, so each of the two checks waits up to five minutes for it, logging `No Deploy run of <sha> after <n> s` while it does ([amended 2026-11-04](../decisions/024-deploy-gating-and-alerting.md#amendment-2026-11-04--the-guard-waits-for-the-newer-commits-run)).
- **Failed (red), `Refusing to deploy <sha> …: main is now <sha>`:** a re-run of an old commit, which this check exists to stop; or a moved tip that got no Deploy run of its own within those five minutes, so nothing is set to deploy it.

**Is a red one fatal?** No — it means *this* run shipped nothing. If a newer Deploy is green, production is already correct and the red run is safe to ignore. If the run's summary says no run of the tip was found, production may be behind: dispatch one (`gh workflow run deploy.yml --ref main`).

**If production really is behind**, re-running the run that just failed the check won't help: it holds the same commit and will stop at the same place. Either re-run the Deploy **whose commit is the current tip of `main`** (this is the recovery that worked on 2026-07-27, when the tip's own deploy had been overwritten), or push a commit to trigger a fresh run.

**What it does not cover.** It is a check, not a lease, and it has two known holes:

- **`main` can advance during the deploy itself.** The second check narrows this to the window between it and `cdk deploy`, but a merge landing inside that window still ships stale content. The serialized queue means the newer run deploys right after and corrects it — *provided that run succeeds*. Watch it if you merge twice in quick succession.
- **Runs created before this guard existed are not protected.** A re-run replays the workflow file *as of its own commit*, so re-running any Deploy from before this merged skips the check entirely. Don't re-run old deploys; push instead. (Deliberately not fixed by deleting run history — that history is the audit trail.)

The smoke job is a partial backstop for both. It now runs inside the deploy run and checks out **the commit being deployed**, so it verifies that what this run shipped works — it will not notice that what this run shipped was already stale. What covers that is the queued newer run deploying right behind it, plus the daily scheduled smoke run, which checks out `main` and so does compare production against the current tree.

## Gotcha 4 — a deploy stuck "waiting" holds every later one

**Symptom.** A Deploy run's Deploy or Fly app job shows *Waiting* on the `production` environment for hours. The environment has no reviewers and no wait timer, and `gh api repos/salish-sea/salishsea-io/actions/runs/<id>/pending_deployments` lists no reviewers, so there is nothing to approve. GitHub has lost the deployment. Because deploys queue rather than cancel (`cancel-in-progress: false`), every later run waits behind it, and GitHub keeps only the newest of those. This happened twice on 2026-10-06, about three hours each time (`salish-t3g.11`).

**What now happens.** The **Watch** job notices a job that has waited fifteen minutes without a runner. It waits for anything else in the run to finish, so the cancel interrupts nothing. Then:

- it opens or updates the `deploy-failed` issue, unless the run's commit is superseded and the lost job was Deploy, which means nothing changed and the queued run deploys the tip;
- if the run holds the tip of `main` and was started by a push, it dispatches one fresh Deploy of `main`, so the commit still ships;
- it cancels the run, and whatever was queued behind it starts.

A dispatched run doesn't dispatch another if it is lost too. That case, and a cancel that doesn't take, need a person. Cancel the stuck run (`gh run cancel <id>`), then `gh workflow run deploy.yml --ref main`. A dispatch checks out the current tip, which a re-run does not ([gotcha 3](#gotcha-3--re-running-an-old-deploy-rolls-production-back)).

**Why not a timeout or `cancel-in-progress`.** `timeout-minutes` counts from when a runner takes the job, and a lost job never gets one. `cancel-in-progress: true` would also cancel a healthy deploy mid `cdk deploy` whenever a newer commit merged.

**What it does not cover.** The scheduled workflows that bind `production` (the ingest heartbeat) have no watcher. A lost heartbeat run holds later heartbeats behind it, and nothing alerts while it does.

## `/cards/*` is not S3

Preview card images come from a **regional Lambda behind a Function URL**, not from the site bucket ([decision 020](../decisions/020-map-preview-cards.md)). A 5xx there is a Lambda problem: logs are in `/salishsea/card-renderer` in **us-west-2**, not in S3 access logs. The function is reachable only through CloudFront (IAM auth + OAC), so it cannot be curled directly to test — go through `https://salishsea.io/cards/...`.

To render a card locally without deploying: `cd infra && pnpm install && pnpm build && node lib/card-renderer/cli.js point <lon> <lat> out.jpg` (no credentials needed), or `occurrence <id>` / `day <YYYY-MM-DD>`, which read the published files from salishsea.io.

**After changing the renderer, look at a card — do not just check the response.** A card whose text is entirely missing-glyph boxes is still a valid JPEG of normal size, so status, `content-type` and byte-count assertions all pass. That is how a fontless build reached production on 2026-07-27. A local render proves nothing here either: macOS supplies system fonts the Lambda does not have. To reproduce the Lambda's environment, render from the built bundle in a bare Linux container:

```sh
docker run --rm --platform linux/amd64 \
  -v "$PWD/lib/card-renderer/bundle:/bundle:ro" -v /tmp:/out \
  -e FONTCONFIG_PATH=/bundle/fonts -w /bundle node:24-slim \
  node -e 'import("/bundle/cards.js").then(async m => require("fs").writeFileSync("/out/card.jpg",
    await m.renderOccurrenceCard({id:"t",location:{lon:-123.09,lat:48.61},observedAt:"2026-07-26T18:00:00Z",species:"Orca",count:3})))'
```

Dropping `-e FONTCONFIG_PATH` reproduces the boxes, which is the check that the check works.

### Cached cards after a rendering change

Cards are cached by how recent their subject is ([decision 020](../decisions/020-map-preview-cards.md)): a sighting or day within four days revalidates every five minutes, anything older is cached for 30 days. A card drawn while some of its basemap tiles failed to arrive from tiles.salishsea.io, so that it has sea-coloured holes, is kept for only five minutes, whatever its subject. So a change to how cards *look* reaches recent cards within minutes and older ones over a month.

**A deploy does not clear them** — the deploy step invalidates only `/` and `/index.html`. If a rendering change needs to take effect everywhere at once (or a bad card shipped), invalidate explicitly:

```sh
aws cloudfront create-invalidation --profile <profile> \
  --distribution-id "$(aws cloudfront list-distributions --profile <profile> \
    --query "DistributionList.Items[?contains(Aliases.Items,'salishsea.io')].Id" --output text)" \
  --paths '/cards/*'
```

This is not in the deploy workflow on purpose: most deploys don't touch the renderer, and invalidating every card on every deploy would discard the cache for no reason. The first 1,000 invalidation paths a month are free.

## Caching notes

- **Viewer-request Lambda responses are never cached by CloudFront** — each request re-runs the current function version, so once the distribution shows `Deployed`, the new behaviour is live everywhere. (Contrast: static assets passed through to S3 *are* cached per-POP; `aws cloudfront create-invalidation --paths '/some-asset.jpg'` clears them.)
- **Facebook caches `og:image` verdicts separately and stickily.** After changing a card's image, "Scrape Again" in the [Sharing Debugger](https://developers.facebook.com/tools/debug/) refreshes the page scrape but may keep an old image verdict for hours — including a since-removed image on cards that no longer declare one (see [decision 019](../decisions/019-no-fallback-preview-image.md)). If it won't clear, cache-bust the image URL (e.g. `photo.jpg?v=2`).

## Post-deploy verification

```sh
# distribution finished propagating
aws cloudfront list-distributions --profile <profile> \
  --query "DistributionList.Items[?contains(Aliases.Items,'salishsea.io')].[Id,Status]" --output text
# on-origin image assets serve bytes to crawlers, not OG HTML
# (hashed path — read the current one out of the deployed index.html)
curl -sS -A "facebookexternalhit/1.1" -o /dev/null -w "%{content_type}\n" \
  "https://salishsea.io$(curl -sS https://salishsea.io/ | grep -o '/assets/favicon-[^"]*\.ico')"
# occurrence page still gets OG tags
curl -sS -A "facebookexternalhit/1.1" "https://salishsea.io/?o=<id>" | grep -o '<title>[^<]*</title>'
```

## Worked example — 2026-07-02 preview-image fix (PR #299)

Deploy hit both gotchas. `edge-lambda-stack` logged `DELETE_FAILED` on version 8 but still reached `UPDATE_COMPLETE`; the imported-bucket warning printed as usual. The fix (crawlers now get `image/jpeg` for `/preview.jpg`) was live once the distribution showed `Deployed`. A CloudFront invalidation was run but was a no-op for the HTML path (viewer-request → nothing cached); the residual broken Facebook preview was FB's own image cache. See closed bd `salish-i5u` and follow-up `salish-gnh`.
