# Project Instructions for AI Agents

This file provides instructions and context for AI coding agents working on this project.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:7510c1e2 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Don't use `bd remember`: this repo is public, so everything in beads, memories included, can be read by anyone from `refs/dolt/data`. Keep persistent knowledge in Claude's file memory.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote (`bd sync` — `git push` does not carry issues); nothing under `.beads/` is committed when an issue changes, and `.beads/*.jsonl` is ignored. See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md). See https://github.com/gastownhall/beads/blob/main/docs/SYNC_CONCEPTS.md for details and anti-patterns.

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - All changes committed AND pushed
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->


## Product Memory

Durable knowledge lives in three places. Keep them current — this is not optional bookkeeping; it is the product's memory.

- **[PRODUCT.md](PRODUCT.md)** — what this is, for whom, requirements and their rationale, constraints, out-of-scope. Update when scope or requirements change.
- **[CONTEXT.md](CONTEXT.md)** — the domain glossary. Use its terms exactly (provider ≠ collection; occurrence, segment, aggregator pattern, SRC-01…). Update when a term is coined or sharpened.
- **[docs/decisions/](docs/decisions/)** — numbered decision records with rationale and rejected alternatives. **When a product or technical decision is made in conversation, write the record before moving on.** Mark superseded records; don't delete them. Rights/licensing questions: [docs/rights-policy.md](docs/rights-policy.md) is authoritative.

Division of labor with beads: decisions and their *why* go in docs (permanent, searchable); bd issues track work in flight and *reference* decisions by filename. Don't bury rationale in issue notes.

## Agent skills

Config the engineering skills (`triage`, `to-issues`, `to-prd`, `grill-with-docs`, `improve-codebase-architecture`, …) read from.

### Issue tracker

GitHub Issues (`gh`) for customer-facing feature communication; beads (`bd`) for implementation and in-flight work. See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

Five canonical triage roles mapped to GitHub labels (`needs-info` → `question`, the rest 1:1). See [docs/agents/triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Single-context: `CONTEXT.md` + `docs/decisions/` at the repo root. See [docs/agents/domain.md](docs/agents/domain.md).

## Build & Test

```bash
pnpm install         # install deps (NOT npm — see decision 025)
pnpm dev             # vite dev server
pnpm test            # vitest; needs no database
pnpm build           # tsc + vite build + check the preview tags sit near the top of index.html + html-validate
pnpm exec playwright test  # e2e
READ_PATH_DIR=/path/to/export pnpm dev  # the site reads a read-path build's files (decision 056); without it the map has nothing to show
```

Node version is pinned in `.nvmrc`. The derivations are tested against expected rows in [`scripts/read-path/fixtures/twins/`](scripts/read-path/fixtures/twins/README.md), which began as Postgres's answers; when a derivation changes on purpose, the expected rows change with it, as a reviewed edit. The reader of sighting text, [`src/sighting-text.ts`](src/sighting-text.ts), which the build and the browser share (decision 105), is also scored against a hand-read gold set in [`scripts/read-path/fixtures/gold/`](scripts/read-path/fixtures/gold/README.md) (decision 102); `src/sighting-text.test.ts` records which rows it gets wrong today, and a change to it changes that list, reviewed the same way. The rule that joins a day's reports into travel segments (`src/segments.ts`) is scored against hand-labelled days in [`scripts/read-path/fixtures/tracks/`](scripts/read-path/fixtures/tracks/README.md) (decision 118); `src/track-labels.test.ts` records which parties it splits or mixes today. The place finder ([`src/place-finder.ts`](src/place-finder.ts)) is scored against the gold set's places and against the points Orca Network's staff placed their reports at, in [`scripts/read-path/fixtures/staff-points/`](scripts/read-path/fixtures/staff-points/README.md) (`salish-quqf.8`); it also gives each place a role (where the animals were, where they were heading, where the observer stood), scored against hand-labelled mentions in [`scripts/read-path/fixtures/place-roles/`](scripts/read-path/fixtures/place-roles/README.md); `src/place-finder.test.ts` records all three, and fetches the basemap's lists once into `node_modules/.cache`. A forecast of where a group may be next is made by [`src/forecast-model.ts`](src/forecast-model.ts), which the browser never imports, and written and read as a file by [`src/forecast.ts`](src/forecast.ts) (decision 149). It is scored against each track's next report by [`scripts/forecast/`](scripts/forecast/README.md) (decision 147): `node scripts/forecast/run.ts` fetches two years of day files once into `node_modules/.cache` and writes the tables in [`docs/research/forecast-scores.md`](docs/research/forecast-scores.md), and `scripts/forecast/score.test.ts` records each model's figures on the hand-labelled days.

## Parallel agents

**More than one agent at a time means one worktree each.** Sharing a working directory is how uncommitted work gets swept into someone else's commit — on 2026-08-13 a decision record's index row and forward pointer landed in an unrelated PR while the record itself, being untracked, stayed behind, leaving two dangling links on `main`.

Create the worktree beside the checkout, not inside it: `bd worktree create ../salishsea-io-<name>`. (`git worktree add ../salishsea-io-<name>` works as well: either way the worktree shares the main repo's beads database through git's common directory, so the issue tracker stays single.) For a worktree inside the checkout, bd adds a line to `.gitignore` that then sits uncommitted, and a bare `pnpm test` in the main checkout runs the worktree's tests too. Then, before working:

- **`pnpm install` in the worktree, and again in `infra/`** — a separate pnpm project with its own lockfile. Cheap: pnpm's global store hardlinks rather than copies.

One rule survives the isolation, because worktrees separate files and nothing else:

- **Commit a new file as soon as it exists**, even as a stub. In a shared directory, a tracked file's edits get swept up by another agent's `git add -A` while an untracked file doesn't, which is precisely how the two halves of a change separate. In a worktree the risk inverts rather than disappears: nothing else can touch your files, and uncommitted work is discarded outright when the worktree is cleaned up.

## Architecture Overview

Static SPA (Lit web components + Vite + TypeScript, MapLibre GL maps; the profile pages' map is a prerendered SVG picture, decision 076). Since 2026-10-03 the site people see is served by the `salishsea-io` Fly app (Caddy + a small redirect server, `fly/`), behind CloudFront, which keeps only `/cards/*` (the preview-card renderer Lambda) (decision 061, `salish-xv35.16`). On that machine the read-path build — Stelis, a build system Peter maintains ([github.com/rainhead/stelis](https://github.com/rainhead/stelis); the graph is [`stelis/salishsea.rkt`](stelis/salishsea.rkt) here, with the ingests' as `stelis/salishsea-ingest.rkt`, decision 092) — runs every five minutes: it fetches Maplify, iNaturalist and Orcasound itself into SQLite mirrors on the volume, fetches the register's newest release, snapshots the write API's store, derives the occurrences, identifier candidates and profile links in DuckDB, and writes the day files, calendar, id index, prerendered profile pages, organisation pages (decision 153) and the Darwin Core archive (decisions 056, 057, 061, 064), each contributor's figures, into a directory nothing serves (`/data/private`, decision 153), and the forecasts of where each group reported in the last 90 minutes may be (`/read-path/forecasts.json`, decision 149). What users write — native sightings, feedback, the Google sign-in that owns them — goes to a small write API on the same machine (`api/`), kept in a SQLite store on the volume and replicated by Litestream; photos go to S3 (decision 065). A contributor's page is private until they publish it, so the build writes everyone's figures where Caddy serves nothing from, and the write API decides who is answered with them (`api/contributor-page.ts`, decision 153). The catalogue is checked-in data under `data/` (decision 064), as is each organisation page's content (`data/organizations/`). Every map page reads the files and lays the API's read of the store's sightings for the day over them, asking again every two seconds, so that a save, an edit or a delete shows before its build (decision 158). A contributor's page is a shell at `/contributors/*` that asks the API who may see it ([src/contributor-page.ts](src/contributor-page.ts), decision 153), loads no Sentry, and is linked from nowhere yet. Curators check a day at `/review?d=` ([src/review-page.ts](src/review-page.ts), decision 152): it reads the day's Facebook posts from the API into reports in the browser, beside the published ones, loads no Sentry, and keeps what curators decide on either in the store, which for now changes nothing outside that page (decision 160). Supabase is retired (`salish-9uu`): nothing reads or writes it, and its final dump is in the backups bucket. AWS CDK infra in `infra/` and the Fly app (`fly/deploy.sh`, Stelis pinned in `fly/stelis-commit`) are both deployed by GitHub Actions on push to `main` ([runbook](docs/runbook/deploys.md)); what runs there, where its state lives and how to operate it: [docs/runbook/read-path-build.md](docs/runbook/read-path-build.md). A map link's preview tags are written into the map page by a preview handler on the Fly machine (`scripts/read-path/preview.ts`, decision 129): Caddy routes `/?o=` and `/?d=` to it and falls back to the static page, and CloudFront's `/index.html` behaviour (which answers `/` too) keys its cache on `o`, `d`, `x`, `y` and `z` and passes them on, so map links reach it. Crawlers get the same page as people: no code runs at CloudFront's edge (the Lambda@Edge function was deleted in December 2026; decision 015's rewrite of profile paths retired with the move to Fly, which prerenders them and answers designation `301`s itself). The Darwin Core archive is written by that build and served by the Fly app too; the nightly workflow that built it from Postgres is retired (decision 003, amended). Details: [docs/decisions/](docs/decisions/), [docs/data-provenance.md](docs/data-provenance.md).

## Conventions & Patterns

- Before changing anything a visitor sees, read [docs/style-guide.md](docs/style-guide.md): type, sizes, links, colour and space, each rule with its reason; `src/style-guide.test.ts` enforces what it can.
- Coordinates: decimal lon/lat WGS84, map projection EPSG:3857. Time: UNIX epoch seconds.
- URL state: `d` (date), `x/y/z` (map: EPSG:3857 metres, and `z` in OpenLayers' numbering, one above MapLibre's — `src/map-view.ts` converts, decision 076), `o` (occurrence), `s` (the subject the sidebar shows in place of the day's list, as `individuals/<7-digit register id>` or `matrilines/…`, decision 093); profile pages at `/individuals/<7-digit register id>/<designation slug>`, `/matrilines/<id>/<slug>`, `/populations/<id>/<slug>` (a population's top page, an ecotype's or a community's; `/ecotypes/…` `301`s there, decision 070) and `/pods/<id>/<slug>` (a Southern Resident pod, 070) — the slug is never read; a legacy `/<family>/<designation>` path is looked up once and `301`s to that form (decision 034). An organisation's page is at `/organizations/<slug>` (decision 153). A contributor's page is at `/contributors/<id>/<slug>` (`<id>` the contributor's number in the store; the slug is never read), and `/contributors/me` leads a signed-in person to their own. Nothing on the site links to either kind yet.
- Postgres is retired (`salish-9uu.14`): its migrations were deleted with it. A comment citing `supabase/migrations/<file>@6898775` means `git show 6898775:supabase/migrations/<file>`; its final dump is `s3://salishsea-io-backups/final/postgres-2026-10-09/`.
- `maplify.sightings.comments` is immutable — parse at read time, never UPDATE it.
- Keep the project "light, nimble, and maintainable, minimizing abstractions and volatile dependencies" (README).
- Engineering lessons from past milestones: [docs/engineering-lessons.md](docs/engineering-lessons.md).
