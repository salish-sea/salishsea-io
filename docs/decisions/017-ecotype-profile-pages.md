# 017 — Ecotype profile pages

**Status:** accepted (2026-07-07)
**Context:** bd `salish-zw6`; builds on matriline pages (decision 016).
The ecotype is the root of the social-group hierarchy — one `social_groups`
row (`kind='ecotype'`, `designation='Biggs'`, no anchor, no parent), parent of
all 65 top-level → 132 total matrilines, and every cataloged Bigg's
individual descends from it.

**Amended 2026-10-12 ([057](057-profile-pages-are-prerendered.md), [061](061-ingest-and-derivation-move-into-the-build.md)):** a population's page is rendered by the read-path build and served by the Fly app; the edge route table is gone. `ecotype_occurrences` is DuckDB SQL in the build ([`derive/profile-links.sql`](../../scripts/read-path/derive/profile-links.sql)) and still pools every descendant's reports. The query-plan, timeout and row-cap problems below belonged to PostgREST and went with it. The pages are in the sitemap since 057.

**Amended 2026-12-29 (`salish-ho99`):** a population's page also counts the reports filed as the population itself, such as an iNaturalist observation of *Orcinus orca rectipinnus* or a Maplify report tagged Southern Resident, whether or not they name an animal or a group. When a report's text names animals or groups and none of them is of the population it is filed as, the text is believed and the filing doesn't count: "Biggs westbound", tagged Southern Resident, is on the Bigg's page only. Four reports were like that on 2026-12-29, and they read as tagging mistakes. A report whose text names both kinds, such as J pod chasing Bigg's, is on both pages.

**Amended by [070](070-southern-residents-are-generated-from-the-register.md) (2026-10-07):** an ecotype's page is now one kind of population page, at `/populations/<identifier>/<slug>`; every `/ecotypes/` path `301`s there.

**Amended by [067](067-the-ecotype-page-compares-matrilines-with-small-maps.md) (2026-10-06):** the matriline directory below is now a small map per reported matriline, most-reported first, with the unreported ones listed after.

**Amended by [034](034-profile-urls-key-on-the-register-identifier.md) (2026-08-30, implemented 2026-09-11):** the route below keyed on the designation. Since 2026-09-11 the canonical address is `/ecotypes/<seven-digit register identifier>/<slug>` — `/ecotypes/0000002/Biggs` — and `/ecotypes/Biggs` `301`s to it.

## Decision

Give the ecotype a page at **`/ecotypes/Biggs`**, mirroring decision 016's
shell/edge/read-view pattern (third entry in the edge `PROFILE_ROUTES` table
and the Vite rewrite list). The page is the root of the hierarchy: no anchor
matriarch, no lineage chain above it.

### Content: a directory and a pooled sighting record

The page's core is a **flat A–Z directory** of all descendant matrilines, each
linking to its matriline page. Below it, a sightings section with the same
presence grid + static map as the other profile pages.

### Read path: `ecotype_occurrences`, a deliberate fan-out

An ecotype's sightings are the reports filed as the ecotype itself and the
**union of every descendant's reports**. *Until 2026-12-29:* ~~An ecotype's
sightings are the union of every descendant's reports — member individuals
(resolved through their current maternal matriline up the tree) and descendant
matrilines named directly.~~ This **deliberately fans out**, which is
the opposite of the matriline page's rule (decision 016):

- A **matriline** page shows reports naming the group *as a unit* ("T65As") —
  no fan-out, because a text mention of the matriline is a distinct claim from a
  mention of one member.
- An **ecotype**'s membership is instead *structural and complete*: every T-whale
  is a Bigg's whether or not the word "Bigg's" appears in the report. So pooling
  all members' reports isn't double-counting — it is the honest, fullest
  presence record the catalog can produce. (Locally, 17 distinct occurrences
  resolve to Bigg's, a real subset of the 56 raw orca occurrences.)

The `public.ecotype_occurrences` view computes this with a recursive CTE that
walks `social_groups.parent_group_id` to each subject's `kind='ecotype'` root.
It is **tree-scoped, not "all individuals"**, so when SRKW lands as a second
ecotype each subject partitions cleanly by `ecotype_id`. Branch A maps
group-named reports (via `group_to_ecotype`); branch B maps individual-named
reports (via `individual_to_ecotype`, an individual's maternal matriline — a
birthright, so `is_current` is deliberately not required). One PostgREST filter
(`ecotype_id`) powers the page.

**Read path — candidates only (perf, migration `20260708040216`).** The first
cut (`20260708031133`) reached the data through `group_occurrences` /
`individual_occurrences`, both of which join the `public.occurrences` view (a
4-way UNION with no usable index on its computed id) in their stored-claims
branch. Filtered by one subject that branch's outer is empty and never built;
but an ecotype-wide aggregate is *unfiltered*, so the planner materialized the
whole occurrences union — ~62s on prod, past PostgREST's statement timeout, a
production 500. The fix reads **only** the cached
`occurrence_identifier_candidates` matview (which already carries
`observed_at`/`location`) plus the small group tables, never touching
`occurrences`: ~25ms. Consequences: (1) stored curator claims are not reflected
in the ecotype aggregate yet — a no-op while curation volume is zero; the
durable fix is a cheap indexed occurrence-timestamp source for the stored branch
(bd `salish-8uz`, a prerequisite for the curation UI `salish-ek3`),
which the per-subject views will also need before curation makes *their* stored
branch non-empty. **Resolved** (migration `20260708052333`; *since 2026-09-28 the table `derived.occurrences` serves this, decision [055](055-occurrences-are-stored-not-assembled.md)*): the
`occurrence_index` matview (id, observed_at, location; unique-indexed on id;
refreshed on the same cron tick as the candidates cache) is that source. The
per-subject views' stored branches join it instead of `occurrences`, and
`ecotype_occurrences` regained stored-claims branches through it — curator
verdicts (validated/rejected/absence) now reach the ecotype aggregate, shadowing
the cached candidate for the same (occurrence, subject).
(2) `UNION` (not `UNION ALL`) collapses to one row per
(ecotype, occurrence) at the database, so the unpaginated fetch stays under
PostgREST's `max_rows`; the deduped count (869 on prod) is approaching that cap,
tracked for pagination (bd `salish-236`).

### Invariants carried over

- **D-21:** the "Bigg's (transient) killer whales" descriptor is set in code,
  not rendered from `social_groups.notes` (notes/story prose are never shown).
- **Honesty invariant (015):** the sightings copy states the grid pools all
  members' reports, mostly unverified mentions.
- Not in `sitemap.xml`. Inbound links: the ecotype labels in the individual and
  matriline lineage chains, plus ecotype names written out in sighting prose
  ("Biggs", "Bigg's", "transients") — `injectIndividualLinks` links these
  fixed terms in code (there is no catalog designation for a prose word),
  alongside the codes it already links.

## Consequences / follow-ups

- Pod, clan, and named-group pages remain follow-ups: one `PROFILE_ROUTES`
  entry + one shell each, as before.
- `ecotype_occurrences` is the first read view that fans out through the group
  tree; a future pod page (an intermediate node) would reuse the same recursive
  descendants shape scoped to the pod rather than the ecotype root.
- Individuals mentioned in sightings but lacking any maternal `group_memberships`
  row are invisible to the ecotype aggregate (23 occurrences on prod at launch).
  This is a catalog data gap, not a query bug — tracked separately. *(Resolved
  2026-09-22 by [050](050-matriline-membership-is-the-registers.md): an animal now
  reaches its ecotype through the register, which places all 510 under Bigg's.)*
