# 141 — The map page keeps the files a change of day waits for in memory, and checks them with the server after each build

**Status:** accepted · **Decided:** 2026-12-18, by Peter · **Work:** bd `salish-h4uf` · **Builds on:** [056](056-the-logged-out-read-path-is-built-as-static-files.md) (the site reads the read-path build's files)

## Context

Every change of day on the map asks the server again for the day's reports (`days/<date>.json`), its hydrophone detections (`stretches/<date>.json`), the month's file of the day in brief (`brief/<YYYY-MM>.json`, even when the month hasn't changed) and, on many days, the animal names (`animal-names.json`, about 200 KB). The server sends the build's files with `Cache-Control: no-cache` and an `ETag` (`fly/Caddyfile`): a browser that kept a copy without checking it would go on showing a sighting the build has since deleted. So each file costs a round trip even when the answer is "not modified": about 40 ms, measured from Hostess on 2026-12-18. The requests go out side by side, so a change of day waits about one round trip, or two when the names follow the detections; on a phone's connection a round trip can take several times as long. Going back and forth between days, the new day's list waits for them every time.

## Decision

**The page keeps the text of the day's reports, its detections and the animal names in memory. A file kept in the current build is read from memory; one kept from an older build is checked with the server before it is used** (`readKept` in `src/read-path.ts`).

- Each kept file is marked with the build that was current when it was read. Every read of the manifest (`manifest.json`, which the page reads every minute while it is visible, and at once when it becomes visible again) says which build is current, by its `snapshot_taken_at`. Only a later one counts, so a manifest answer that arrives after a newer one changes nothing.
- That moment changes on every build, every five minutes and after each save, though most builds change few files. So a file from an older build is not dropped but checked: the server is asked again, with the browser's ETag, and an unchanged file answers "not modified". Going back to a day draws it from memory within a build, and after a quick round trip on the first return after a build. Until a manifest has come back at all, every read of a kept file checks it.
- The build writes the manifest after the day files and the animal names (`stelis/salishsea.rkt`), so a check made after a new manifest gets that build's copy or a newer one, and a deleted sighting never comes back from memory.
- The detections are written beside the manifest, not before it: the manifest doesn't wait for them, so that a failure there doesn't stop the map receiving new reports. A check just after a new manifest can therefore get the build before's, and a detection can reach a day gone back to one build late, about five minutes.
- The month's file of the day in brief is not kept here: keeping it would save no wait, because the page already keeps the last few months it read and doesn't wait for a month it has.
- The text is kept, not the parsed rows, so no caller can change what another reads. At most 200 files are kept, and the one read least recently goes first.
- A failed request, or a file that doesn't parse, is not kept. A check that fails, or gets a file that doesn't parse, fails the read as a first request would, and the next read checks again. A check made for one build is shared only by reads for that build.
- A day the current build covers and has no file for is quiet, and is answered from memory too; a missing day is told apart from one not built yet by the manifest of the build that answered.
- A shared link (`?o=`) reads its day afresh, as it reads the id index (`ids/`), not from memory: the build writes both a few seconds before the manifest, so in between a kept copy would pass as current and lack the sighting the index names.
- A signed-in contributor's own sightings come from the write API on every change of day, as before ([decision 065](065-the-store-and-write-api.md)), so one they just saved shows at once.

## Rejected

- **Naming each file by its content** (`days/<date>.<hash>.json`) and publishing the current names, so the files could be served as unchanging for a year and kept by the browser and CloudFront across visits, not only within one. It would need the build graph in Stelis to name the files, publish their names month by month (there are thousands of days) and keep serving old names to tabs still on the previous build. It doesn't help the first visit to a day, which is the slow case on a weak connection. Worth weighing again if returning visitors' first loads turn out to matter.
- **Letting the browser keep the files** with a short `max-age` instead of `no-cache`: a tab would show a deleted sighting for as long as the copy lasted, and a new build would not end that.
- **`stale-while-revalidate` in the server's `Cache-Control`,** which asks the browser to do the same: the page could not tell that a copy had turned out stale, so it could not draw the day again, and Safari's support for it is uncertain.
- **Drawing a kept copy from an older build at once and drawing the day again if its check finds it changed** (stale-while-revalidate in the page), which would make the first return after a build instant too. It was built on this record's branch and taken out: on the page's hand-written request counters, three review rounds kept finding a late answer applied to a state the visitor had left (a check answering after the map was taken off the page, a brief line restored from history dropped because the unchecked list lacked it), the problem that stopped the link to a stretch (decision 125, amended). It waits for the day's loading to become one `@lit/task` Task (bd `salish-7qce`), on which it is filed as `salish-j8bg`.
- **Dropping every kept file when the manifest names a new build,** this record's first version: no file would be shown from an older build, but since every build is new, nothing would stay kept for more than five minutes.
- **Having the manifest list the days a build changed,** so the page could drop only those: the build knows them (`STELIS_REBUILD_KEYS`), but it would change the build graph in Stelis and the manifest, and a tab that missed a build while hidden would need every list it missed.

## Amended 2026-12-19 — the days either side are read ahead (bd `salish-aa55`)

**Once a new day's list is drawn, while the page is idle, the page reads the day before and the day after into the kept files: their reports and their stretches** (`prefetchDay` in `src/read-path.ts`, `#fetchNeighbours` in `src/salish-sea.ts`). Stepping with Previous day and Next day is the commonest way to move, and always lands on a neighbour, so a step either way now draws at once, as going back to a day already does. The animal names are one file, kept already.

- **Both neighbours, one day each.** On a busy summer day the reports file is about 10 KB compressed, and in winter about 3 KB; the stretches file is small or missing. Four files for each day drawn is far under the 200 kept.
- **Not past today**, where no file can be. A day before the record begins answers "not found", which is kept and costs nothing again.
- **Not for a signed-in contributor,** whose list waits for their own sightings from the write API whatever is kept; **not in a tab in the background; not when the browser asks to save data** (`navigator.connection.saveData`). The first requests go at low priority, behind the map's tiles.
- **Not on the redraw after a new build,** only after a change of day or region: otherwise a tab left open would ask for four more files every five minutes, all day. After a build, a step to a neighbour checks it first, as for any day kept from an older build.
- **The requests are not marked.** A query string would be a second address for the same file, kept apart from the first and without its ETag, and CloudFront's standard logs don't record request headers. So the browser requests for day files in CloudFront's logs no longer count the days people looked at ([`docs/site-usage.md`](../site-usage.md)); the Sentry `day change` spans do.

