# 141 — The map page keeps the files a change of day reads in memory until the manifest names a new build

**Status:** accepted · **Decided:** 2026-12-18, by Peter · **Work:** bd `salish-h4uf` · **Builds on:** [056](056-the-logged-out-read-path-is-built-as-static-files.md) (the site reads the read-path build's files)

## Context

Every change of day on the map asks the server again for the day's reports (`days/<date>.json`), its hydrophone detections (`stretches/<date>.json`), the month's file of the day in brief (`brief/<YYYY-MM>.json`, even when the month hasn't changed) and, on many days, the animal names (`animal-names.json`, about 200 KB). The server sends the build's files with `Cache-Control: no-cache` and an `ETag` (`fly/Caddyfile`): a browser that kept a copy without checking it would go on showing a sighting the build has since deleted. So each file costs a round trip even when the answer is "not modified": about 40 ms each, measured from Hostess on 2026-12-18. Going back and forth between days, the new day's list waits for those round trips every time.

## Decision

**The page keeps the text of those four kinds of file in memory, for the build that wrote them** (`readKept` in `src/read-path.ts`). Every read of the manifest (`manifest.json`, which the page already reads within a minute to notice a new build) says which build is current, by its `snapshot_taken_at`; when that changes, every kept file is let go, before the page fetches the day on screen again. A file is never kept from one build to the next, so a deleted sighting doesn't come back from memory.

- The text is kept, not the parsed rows, so no caller can change what another reads. At most 200 files are kept, and the one read least recently goes first.
- A failed request, or a file that doesn't parse, is not kept.
- Files read before the page's first manifest has come back are let go when it does, because which build they came from is unknown. So going back to the day the page opened on asks once more; every later return is free.
- A signed-in contributor's own sightings come from the write API on every change of day, as before ([decision 065](065-the-store-and-write-api.md)), so one they just saved shows at once.

## Rejected

- **Naming each file by its content** (`days/<date>.<hash>.json`) and publishing the current names, so the files could be served as unchanging for a year and kept by the browser and CloudFront across visits, not only within one. It would need the build graph in Stelis to name the files, publish their names month by month (there are thousands of days) and keep serving old names to tabs still on the previous build. It doesn't help the first visit to a day, which is the slow case on a weak connection. Worth weighing again if returning visitors' first loads turn out to matter.
- **Letting the browser keep the files** with a short `max-age` instead of `no-cache`: a tab would show a deleted sighting for as long as the copy lasted, and a new build would not end that.
