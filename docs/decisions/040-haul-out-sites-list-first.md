# 040 — Haul-out sites are a list we hold, not clusters we compute; each gets a page

**Status:** accepted · **Decided:** 2026-09-11 · **Context:** GitHub [#385](https://github.com/salish-sea/salishsea-io/issues/385) (haul-out clustering), [#453](https://github.com/salish-sea/salishsea-io/issues/453) (map layer toggle) · **Extends:** [027](027-marine-mammal-scope-whale-centric-identity.md) (haul-out clustering filed as the pinniped-shaped analogue of a segment)

*Amended 2026-10-12:* the list is still ours, but where it lives changed. Since 2026-10-04 the sites are checked-in data in [`data/catalogue/haulouts.tsv`](../../data/catalogue/haulouts.tsv) ([064](064-what-users-do-not-write-leaves-postgres-first.md), #591), so a new site or a `story` is edited there, not by a migration. The read-path build matches reports to sites ([`derive/haulout-nearby.sql`](../../scripts/read-path/derive/haulout-nearby.sql), [061](061-ingest-and-derivation-move-into-the-build.md)) and prerenders each site's page, which the Fly app serves ([057](057-profile-pages-are-prerendered.md)); the edge no longer rewrites these paths.

*Amended 2026-12-29 (`salish-4pr.5`):* **a site that is a charted buoy is mapped where NOAA's charts put the buoy, not at the atlas's coordinates.** The basemap has drawn the charts' buoys since its version 2026.12.5 ([its decision 034](https://github.com/salish-sea/basemap/blob/main/decisions/034-the-charts-buoys-are-drawn-because-reports-name-them.md)), so with Habitat on, each of these buoys appeared twice, 70 to 330 m apart. Eighteen sites moved (345 to 362); each one's `story` names the charted buoy and gives the atlas's coordinates. The charts' buoys are the ones the basemap's `scripts/buoys.py` fetched on 2026-12-29. Seven more sites are described as buoys but match none on the charts, and stay where the atlas has them: 309, 310, 318, 320, 342, 343 and 344. A buoy that is moved later is a new edit here. The other sites' positions are the next amendment. The same day, 24 sites' names were corrected from the atlas's spelling, "Bouy", so that a search for "buoy" finds them; `atlas_description`, which the pages quote, and the transcription in [`docs/reference/`](../reference/jeffries-2000-haulout-sites.csv) keep it.

*Amended 2026-12-29 (`salish-4pr.6`):* **the atlas's coordinates are converted from its 1927 datum, NAD27, to the one modern maps use.** This record had left them unconverted, on the ground that no site was precise enough for it to matter. It does matter: unconverted, every site was drawn 95 to 103 m too far east. Measured against OpenStreetMap's shorelines and rocks, the 255 Washington sites within 300 m of one were a median 71 m from it before and are 28 m after, and of the shifts tried, on a grid of 20 m by 40 m, the best fit was 100 m west and 40 m south, close to the conversion's 95 m west and 20 m south. For the 36 sites in British Columbia and off Vancouver Island the same test shows nothing either way (a median of 82 m before and 86 m after, from 23 sites), because the atlas traced most of them from a chart at 1:200,000; they are converted because the atlas says that all its coordinates are NAD27, and seal and sea lion reports bear that out: of those on iNaturalist on 2026-12-29 with an exact position, 898 were within 500 m of one of the 36 before and 998 are after (Washington's went from 1,529 to 1,535). The 344 sites that aren't charted buoys moved, by PROJ's NADCON grids (EPSG:4267 to EPSG:4269; NAD83 and WGS84 are taken as the same, a difference of a metre or two). The transcription in [`docs/reference/`](../reference/jeffries-2000-haulout-sites.csv) keeps the atlas's own numbers, so **a coordinate copied from the atlas or the transcription must be converted before it goes into `haulouts.tsv`**.

*Amended 2026-12-29 (`salish-4pr.3`):* **all 362 sites have been checked against the atlas, by a second reading by machine rather than by a person, and `verified` is now true for each.** This record had asked for a person. The atlas prints most sites three times, in a summary table, a list of descriptions and the table beside each map, so Claude read all three out of the PDF afresh, without using our transcription, compared them with one another and with our rows, and settled what disagreed from the drawn maps. Three rows were wrong, because the summary table for Hood Canal numbers its last sites one too low: it gives Long Spit as 253 and Broad Spit as 254, where the maps, the map tables and the descriptions have 254 and 255. Site 253 is Rocks off Tala Point, and had been mapped 15 km away in Dabob Bay under Long Spit's name; 254 had Broad Spit's name and position; 255 lacked its count and tide. All three are corrected here and in the transcription. The two tables give 18 sites different whole degrees, a misprint each time, and our rows already had the right ones. The descriptions of 231 and 232, off Marrowstone Island, appear to be swapped in the atlas itself; the pages quote them as printed and say so. The atlas gives no count or tide for 310. The check covers what the atlas says, not whether a site is still used. The transcription's rows 1 to 169, for the coast outside our coverage, have not been checked.

## Decision

A **haul-out site** is a first-class row in our own database (`public.haulouts`): a name, a point, a radius, and what the reference literature says about it. The list is seeded from the WDFW atlas ([Jeffries et al. 2000](https://github.com/user-attachments/files/31973228/Jeffries%2B2000.pdf)) and extended by hand. A pinniped report belongs to a site when it falls within the site's radius (`public.haulout_occurrences`). Each site gets a page at `/haulouts/<id>/<slug>`, shaped like the individual and matriline pages.

Unsupervised clustering, which #385 opened with, is deferred. When it comes, its job is to *propose* sites the list lacks, and to flag listed sites the reports never touch. It does not replace the list.

Otters are out. A river otter's latrine or den is not a haul-out, and sea otters number in the dozens here. Both wait for their own treatment.

## Why

**Building pages first answers the clustering question by default.** A page needs a name, a stable identifier, and a footprint, and a cluster has none of those until a person gives it them. The atlas already has them for 370 sites across Washington and the southern Strait of Georgia: names, coordinates, species, a peak-count class, tidal use, a sentence of description. Starting from it costs a spreadsheet import. Starting from clustering costs an algorithm, a naming pass, and a reconciliation against the same atlas afterwards, which is what #385's first open question asked for anyway.

**Attribution by radius is a view, not an algorithm.** With a site list, "which reports belong here" is a spatial join. That is honest about what it claims: this report was made within a few hundred metres of a known site. It makes no claim about which animals, or how many, which is exactly the claim [027](027-marine-mammal-scope-whale-centric-identity.md) says we cannot make for pinnipeds.

**What the data supports, re-measured in production 2026-09-18.** The iNaturalist mirror holds **17,376 pinniped reports reaching back to 1978**. Only 12% of reports carry any text and 2% mention a count, so animal counts cannot be derived and are not shown. Nearly every report (94%) carries an openly licensed photo, so photos are the content. About 53% of reports state a positional accuracy of 100 m or better and **14% state none**, which is why a page separates reports it is confident about from ones it is not.

*Amended 2026-09-18 (bd `salish-4pr`).* That paragraph previously read:

> ~~**What the data supports, measured in production 2026-09-11.** The iNaturalist mirror holds about 14,500 pinniped reports since 2025-01-01, so a page has roughly twenty months of history and the four-year presence grid the other profile pages draw would be mostly blank. Only 10% of reports carry any text and 2% mention a count, so animal counts cannot be derived and are not shown. Nearly every report (97%) carries an openly licensed photo, so photos are the content. About 60% of reports state a positional accuracy of 100 m or better and 5% state none, which is why a page separates reports it is confident about from ones it is not.~~

Every design conclusion survives; one premise did not. [041](041-inaturalist-history-backfilled.md) backfilled the mirror to the 1970s on 2026-09-18 and [044](044-inat-ingest-scope.md) purged what was out of scope, which between them turned "about 14,500 reports since 2025" into 17,376 reaching back to 1978 — **11,438 of them, two thirds, below the line this record drew.** The page had a `MIRROR_SINCE_YEAR = 2025` constant and would have drawn every presence grid over two years while the report list beneath it showed reports the grid did not. The grid window is now derived per site from the reports that site actually has, capped at twelve years, which is the right shape regardless of where the mirror happens to begin.

The proportions moved in the direction the extra history predicts: older reports are less likely to carry a licensed photo (94% against 97%) or a stated accuracy (14% state none, against 5%). That strengthens rather than weakens the confident/approximate split — there is now more to be honest about.

```text
Shilshole Bay (site 340), within 500 m, from public.haulout_occurrences
in production 2026-09-19:
  97 reports from 52 observers, 2014-02-05 to 2026-09-05
  California sea lion 51, harbor seal 40, Steller sea lion 3,
    and 3 filed at genus or family rank
  92 from iNaturalist, 5 contributed directly
  California sea lion: a spike each April and May, one or two a month otherwise
```

That seasonal spike is what a page makes legible and the map does not.

**The atlas is a 1999 survey, and that is a feature.** Comparing what it recorded against what people report now is the page's most interesting content: a site the atlas lists that nobody has reported at in twenty months is a finding. The Shilshole north jetty, listed in the atlas, has not held a sea lion in five years of weekly observation (Scott Veirs, #385).

## Shape

**Site.** `name`, `location` (a point; the atlas gives NAD27 coordinates, which are converted: see the amendment of 2026-12-29), `radius_m` (500 by default, tuned per site), `region` (the atlas's fourteen), and the atlas fields verbatim: `atlas_code`, `atlas_species`, `atlas_count`, `atlas_tidal_use`, `atlas_description`. The atlas lists some sites at more than one point (Desdemona Sands has three); each point is a row, and rows sharing an `atlas_code` are shown as one another's neighbours. `verified` is false until the row has been checked against the atlas (see the amendment of 2026-12-29 for how); the spreadsheet the seed comes from was machine-extracted from the PDF. `story` holds our own curated prose in Markdown, for the narrative, viewing access and links to survey reports that #385 asks for.

**Attribution.** `public.haulout_occurrences` joins `public.occurrences` to sites: pinniped taxa only, within `radius_m` of the point. It exposes the report's stated accuracy so the page can label a report whose accuracy exceeds the radius as approximately located. Reports with obscured coordinates never reach the mirror at their true position and are simply absent.

**Seed.** The atlas regions inside the site's coverage (regions 6 to 14: the Strait of Juan de Fuca, Hood Canal, the eastern bays, Puget Sound, the San Juans, and the Canadian side to Race Rocks). The Pacific coast and the Columbia are out of scope per [036](036-ingest-scope-killer-whales-range-wide.md).

**URL.** `/haulouts/<id>/<slug>`, the id-plus-slug shape of [034](034-profile-urls-key-on-the-register-identifier.md), except the key is our own integer rather than a register identifier: haul-out sites are not animals and the register does not hold them. Only the id is read; the slug is composed from the name. Resolved at the edge and rewritten to `haulout.html`, fail-open, as [015](015-individual-profile-pages.md) describes.

**Page.** Masthead (name, region, species seen, report and observer counts, first and last report), a map centred on the site, an "In the atlas" section with the 1999 record, one presence grid per species trimmed to the years we cover, a photo strip and report list, a coverage note, the story when there is one, and neighbouring sites.

## Rejected

- **Clustering first.** See above: it produces the same list, later, with more work.
- **A static GeoJSON asset, like the Orca Network viewing locations.** Attribution needs a spatial join against 14,500 reports, which is a database job. The map layer (#453) can still be fed from the table.
- **A polygon footprint.** Nothing we hold is precise enough to draw one, and a point plus radius is what the atlas gives. Revisit when WDFW's drone surveys publish outlines.
- **Widening the radius by each report's stated accuracy.** A report with 5 km accuracy would then attach to every site along a shoreline. Strict radius, accuracy shown.
- **Counting animals from report text.** 2% of reports mention a count; the rest would be silence presented as zero.

## Consequences

- A new table and view with SELECT grants in the same migration; the pinned set in `supabase/read-grants.test.ts` grows by two.
- The edge handler gains a fourth profile family whose key pattern differs from the register's.
- Curated `story` text is the first prose we hold that is neither a nickname fact nor a sighting; it is ours, so no rights question arises, but it needs an editing path that does not yet exist (a migration, for now).
- #385 stays open for the clustering that proposes new sites; #453 carries the map layer.
