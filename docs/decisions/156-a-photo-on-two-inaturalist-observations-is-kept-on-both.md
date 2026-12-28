# 156 — A photo on two iNaturalist observations is kept on both, and a list pooled from several reports shows it once

**Status:** accepted; built · **Decided:** 2026-12-28 · **Work:** bd `salish-i714` · **Amends:** [061](061-ingest-and-derivation-move-into-the-build.md) (what the iNaturalist mirror keys a photo on) · **Relates:** [081](081-what-inaturalist-takes-down-we-take-down.md), [112](112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md)

## Context

iNaturalist lets one photo be attached to two observations. Observations 397307218 and 397307220, made by one observer in the same minute and identified as different taxa, share photo 728689697.

The mirror kept one row for each photo, keyed on the photo's id, and replaced an observation's photos with `INSERT OR REPLACE`. A shared photo's row therefore moved to whichever of the two observations was written last. The next fetch that returned the other one found it short of a photo, rewrote it and moved the row back. It never settled, with two results:

- At any moment one of the two observations had lost the photo in the mirror, and so on the site.
- Each move changed `observation_photos` and nothing else, which reruns the derivation of the iNaturalist occurrences, 16 to 17 s on the Fly machine. In the two days to 2026-12-28 that table was the only changed input in 57 builds.

On a copy of production's mirror (183,531 photo rows), 113 pairs of observations shared a photo, 38 of them with the same taxon on both.

## Decision

**The mirror's `observation_photos` is keyed on (observation_id, id).** `id` stays the photo's id, which the field guide reads to check the photos it lists. The key serves the lookups by observation, so the separate index on `observation_id` is gone. An observation that carries one photo twice keeps it once, at its first position, so that it is not rewritten on every fetch.

**The ingest updates a photo's row where it is, so that its rowid stays the same**, which protects a build that reads the mirror while an ingest run writes it, as the two builds can. DuckDB can read a SQLite table in several queries over ranges of rowids, each of which sees the latest commit. Under the old key the rowid was the photo's id, so deleting an observation's photos and inserting them again put them back where they were. Under a key of two columns the inserted rows get new rowids at the end of the table, and a read that overlapped a commit came back short of rows: 79 of 80 reads of a copy of production's mirror did with DuckDB's default number of threads, as the build system reads it, and none of 80 with one thread, as the build's own scripts do. So the ingest deletes only the photos an observation no longer carries and updates the others.

**What describes the photo itself is the same on every observation that carries it.** When the ingest writes an observation's photos, it also writes each one's address, license, attribution, hidden flag, height and width to the rows other observations hold for it. Its position (`seq`) belongs to the observation and is left alone. So a relicensing or a takedown reaches both observations as soon as either is fetched. In iNaturalist's API the photo is the same object on both observations of the pair above; only the attachment's id and position differ.

**A mirror keyed on the photo's id alone is rebuilt the first time the ingest opens it** ([`ingest-inaturalist.ts`](../../scripts/read-path/ingest-inaturalist.ts)), as [112](112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md) did for Maplify's: in one transaction, carrying every row over, and doing nothing on a mirror already in the new shape. The run logs how many rows it carried. No row can be lost, because the old table held at most one row for each photo. On a copy of production's mirror it took under a second. A read that is under way while the mirror is rebuilt can come back short once, with DuckDB's default number of threads.

**A list that pools photos from several reports shows each picture once**, with the first report in the list that carries it, and a count beside such a list counts distinct pictures ([`pictures.ts`](../../src/pictures.ts)). Two pictures are the same when their address is the same. This covers the strip on a segment's card, an encounter's photos and their count, the strip and count on a span of encounters, and the strip on a haul-out's page, where each report gives its first photo that the strip does not already show. A single report's own card still shows all of its photos. A contributor's page needs no such rule: its photos are our own uploads, whose addresses include the sighting's folder, so two sightings cannot share one.

**No backfill is run.** A photo already missing from an observation returns when that observation is next fetched. The sampled older months reach all 39 months known to hold a shared photo in a median of about 11 days.

## Rejected

- **Keying on iNaturalist's id for the attachment** (`observation_photos[].id` in its API), as a single column. It would change what the `id` column means, and during the changeover an attachment's id could equal another observation's stored photo id and replace that row.
- **Declaring the table `WITHOUT ROWID`.** It also keeps reads complete, but DuckDB 2.0.1 fails to count the rows of such a table (`no such column: rowid`), and the build system, Stelis, counts them to see whether the mirror changed.
- **Running a backfill so that every photo returns at once.** It would be many requests to iNaturalist to gain a few days.
- **Showing a shared picture once for each report that carries it.** A pooled strip holds a few pictures, and a count would say there are more of them than there are.

## Consequences

- A photo that iNaturalist replaces as a copyright infringement or as AI-generated content now takes out both observations that carry it ([081](081-what-inaturalist-takes-down-we-take-down.md)), as soon as either is fetched. Under the old key it took out only the one that held the row at the time.
- A photo that returns changes `observation_photos` alone, so for about the first week after the deploy some builds will still have that as their only change.
