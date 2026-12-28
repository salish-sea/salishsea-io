# 156 — A photo on two iNaturalist observations is kept on both, and a list pooled from several reports shows it once

**Status:** accepted; built · **Decided:** 2026-12-28 · **Work:** bd `salish-i714` · **Amends:** [061](061-ingest-and-derivation-move-into-the-build.md) (what the iNaturalist mirror keys a photo on) · **Relates:** [081](081-what-inaturalist-takes-down-we-take-down.md), [112](112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md)

## Context

iNaturalist lets one photo be attached to two observations. Observations 397307218 and 397307220, made by one observer in the same minute and identified as different taxa, share photo 728689697.

The mirror kept one row for each photo, keyed on the photo's id, and replaced an observation's photos with `INSERT OR REPLACE`. A shared photo's row therefore moved to whichever of the two observations was written last. The next fetch that returned the other one found it short of a photo, rewrote it and moved the row back. It never settled, with two results:

- At any moment one of the two observations had lost the photo in the mirror, and so on the site.
- Each move changed `observation_photos` and nothing else, which reruns the derivation of the iNaturalist occurrences, 16 to 17 s on the Fly machine. In the two days to 2026-12-28 that table was the only changed input in 57 builds.

On a copy of production's mirror (183,531 photo rows), 113 pairs of observations shared a photo, 38 of them with the same taxon on both.

## Decision

**The mirror's `observation_photos` is keyed on (observation_id, id).** `id` stays the photo's id, which the field guide reads to check the photos it lists. The key's own index serves the lookups by observation, so the separate index on `observation_id` is gone. An observation that carries one photo twice keeps it once, at its first position, so that it is not rewritten on every fetch.

**A mirror keyed on the photo's id alone is rebuilt the first time the ingest opens it** ([`ingest-inaturalist.ts`](../../scripts/read-path/ingest-inaturalist.ts)), as [112](112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md) did for Maplify's: in one transaction, carrying every row over, and doing nothing on a mirror already in the new shape. The run logs how many rows it carried. No row can be lost, because the old table held at most one row for each photo. On a copy of production's mirror it took under a second.

**A list that pools photos from several reports shows each picture once**, with the first report in the list that carries it, and a count beside such a list counts distinct pictures ([`pictures.ts`](../../src/pictures.ts)). Two pictures are the same when their address is the same. This covers the strip on a segment's card, an encounter's photos and their count, the strip and count on a span of encounters, the strip on a haul-out's page, and the photos on a contributor's page. A single report's own card still shows all of its photos.

**No backfill is run.** A photo already missing from an observation returns when that observation is next fetched. The sampled older months reach all 39 months known to hold a shared photo in a median of about 11 days.

## Rejected

- **Keying on iNaturalist's id for the attachment** (`observation_photos[].id` in its API), as a single column. It would change what the `id` column means, and during the changeover an attachment's id could equal another observation's stored photo id and replace that row.
- **Running a backfill so that every photo returns at once.** It would be many requests to iNaturalist to gain a few days.
- **Showing a shared picture once for each report that carries it.** A pooled strip holds a few pictures, and a count would say there are more of them than there are.

## Consequences

- A photo that iNaturalist replaces as a copyright infringement or as AI-generated content now takes out both observations that carry it ([081](081-what-inaturalist-takes-down-we-take-down.md)). Under the old key it took out only the one that held the row at the time.
- A photo that returns changes `observation_photos` alone, so for about the first week after the deploy some builds will still have that as their only change.
