# 141 — The map page keeps the files a change of day waits for in memory, and checks them after each build while it shows them

**Status:** accepted · **Decided:** 2026-12-18, by Peter · **Work:** bd `salish-h4uf` · **Builds on:** [056](056-the-logged-out-read-path-is-built-as-static-files.md) (the site reads the read-path build's files)

## Context

Every change of day on the map asks the server again for the day's reports (`days/<date>.json`), its hydrophone detections (`stretches/<date>.json`), the month's file of the day in brief (`brief/<YYYY-MM>.json`, even when the month hasn't changed) and, on many days, the animal names (`animal-names.json`, about 200 KB). The server sends the build's files with `Cache-Control: no-cache` and an `ETag` (`fly/Caddyfile`): a browser that kept a copy without checking it would go on showing a sighting the build has since deleted. So each file costs a round trip even when the answer is "not modified": about 40 ms, measured from Hostess on 2026-12-18. The requests go out side by side, so a change of day waits about one round trip, or two when the names follow the detections; on a phone's connection a round trip can take several times as long. Going back and forth between days, the new day's list waits for them every time.

## Decision

**The page keeps the text of the day's reports, its detections and the animal names in memory, and after a new build shows a kept copy at once while it asks the server whether the file has changed** (stale-while-revalidate; `readKept` in `src/read-path.ts`).

- Each kept file is marked with the build that was current when it was read. Every read of the manifest (`manifest.json`, which the page already reads within a minute to notice a new build) says which build is current, by its `snapshot_taken_at`.
- That moment changes on every build, every five minutes and after each save, though most builds change few files. So a file from an older build is not dropped but checked: the server is asked again, with the browser's ETag, and an unchanged file answers "not modified". Dropping every kept file on each new build, as this record first said, would have kept nothing for more than five minutes.
- A change of day, a change of region, a sign-in, a save and a delete draw a kept copy at once, and draw the day again if the check finds it changed. If the check fails, the copy stays on screen and the page says the list may be out of date; the next read checks again. The redraw after a new build and opening a shared link wait for the check, so the page knows it shows the current build. So does a kept "no such file": a day that wasn't built yet then never shows as quiet or as an error.
- A tab coming back from the background reads the manifest at once, rather than at its next minute, because while hidden it reads none, and its kept files would pass as current. Until a manifest has come back at all, every read of a kept file checks it.
- The build writes the manifest after the day files and the animal names (`stelis/salishsea.rkt`), so a check made after a new manifest gets that build's copy or a newer one, and a deleted sighting goes from the list as soon as the check comes back.
- The detections are written beside the manifest, not before it: the manifest doesn't wait for them, so that a failure there doesn't stop the map receiving new reports. A check just after a new manifest can therefore get the build before's, and a detection can reach a day gone back to one build late, about five minutes.
- The month's file of the day in brief is not kept here: keeping it would save no wait, because the page already keeps the last few months it read and doesn't wait for a month it has.
- The text is kept, not the parsed rows, so no caller can change what another reads. At most 200 files are kept, and the one read least recently goes first.
- A failed request, or a file that doesn't parse, is not kept. A check that fails, or gets a file that doesn't parse, leaves the kept copy as it was.
- A signed-in contributor's own sightings come from the write API on every change of day, as before ([decision 065](065-the-store-and-write-api.md)), so one they just saved shows at once.

## Rejected

- **Naming each file by its content** (`days/<date>.<hash>.json`) and publishing the current names, so the files could be served as unchanging for a year and kept by the browser and CloudFront across visits, not only within one. It would need the build graph in Stelis to name the files, publish their names month by month (there are thousands of days) and keep serving old names to tabs still on the previous build. It doesn't help the first visit to a day, which is the slow case on a weak connection. Worth weighing again if returning visitors' first loads turn out to matter.
- **Letting the browser keep the files** with a short `max-age` instead of `no-cache`: a tab would show a deleted sighting for as long as the copy lasted, and a new build would not end that.
- **`stale-while-revalidate` in the server's `Cache-Control`,** which asks the browser to do the same: the page could not tell that a copy had turned out stale, so it could not draw the day again, and Safari's support for it is uncertain.
- **Dropping every kept file when the manifest names a new build,** this record's first version: no file would be shown from an older build, but since every build is new, nothing would stay kept for more than five minutes.
- **Having the manifest list the days a build changed,** so the page could drop only those: the build knows them (`STELIS_REBUILD_KEYS`), but it would change the build graph in Stelis and the manifest, and a tab that missed a build while hidden would need every list it missed.
