# 142 — The day's loading is one `@lit/task` Task, and only its newest run draws

**Status:** accepted · **Decided:** 2026-12-19, by Peter · **Work:** bd `salish-7qce` · **Builds on:** [125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md) (amended 2026-11-30), [141](141-the-map-page-keeps-day-files-in-memory-and-checks-them-after-each-build.md)

## Context

The map page (`src/salish-sea.ts`) loads a day's reports and its hydrophone stretches whenever the day, the region or who is signed in changes, after a save or a delete, and when a new build lands. Several loads can be under way at once, and they can answer in any order. Until now four hand-written counters decided whether an answer that came late still applied: one for the requests, one for the request on screen, one for the stretches, and a revision that a delete or a sign-in bumped. Each new feature that drew the day a second way had to be checked against all of them. Twice that failed after several review rounds: the link to a stretch (decision 125, amended) and drawing a kept day at once after a new build (decision 141, rejected alternatives). Both times a load that finished late was applied to a state the visitor had left.

## Decision

**One Task loads the day, and only its newest run draws anything or says anything.** Every place that loaded the day starts a run of the Task (`#day`, `#loadDay`). A new run aborts the one before it, and the page aborts the run under way when it leaves the document: `@lit/task` 1.0.3 doesn't, and a run it has aborted would still have its result applied if the run's code ignored the abort.

- **A run draws as it goes, not through the Task's value.** The page draws imperatively (the map's `setOccurrences`, the slide of a new day's list, the Sentry timing of a change of day), and the old day's list must stay on screen while the new one loads. So a run draws the reports when they arrive, then the stretches when they do, as today.
- **Every wait in a run goes through one helper (`step`), which ends the run if it has been aborted,** whatever the wait brought, a value or an error, and the run checks again on the line after the wait, because it resumes a tick later and a run started in that tick aborts it. Nothing is drawn or said after an abort. The reads themselves (`#readReports`, `#readStretches`) draw and say nothing: the run says what they found, after its check.
- **A page taken off the document loads nothing; put back, it loads its day again,** since the load it left behind was aborted: through the answer to who is signed in, as on first load, or, if that fails, for whoever was signed in before. Before, a load under way when the page left finished and drew on the detached page.
- **The stretches are read beside the reports, settled to a value as soon as they land,** so a run aborted before it waits for them leaves no rejection unhandled. If they come first, they are drawn with the reports. Otherwise they follow. A day whose reports failed still shows its stretches under the message; if both failed, one lasting message says so, rather than the stretches' passing one replacing the reports' lasting one.
- **`fetchOccurrences` stays the way to load the day and know how it went.** It resolves once the newest run's reports are drawn (true) or have failed (false), without waiting for the stretches, so a link (`?o=`) centres as soon as its day is drawn, and a stretches request that stalls doesn't stop the manifest watch. A run that a newer one aborts resolves as the newer one does.
- **What changes for a visitor:** when a day is pressed, left and pressed again, an older run's reports for it are no longer drawn while the newer run is still loading. The newer run's read of the file shares the older run's request, which decision 141 keeps on its way, so this costs no wait.

## Rejected

- **Drawing from the Task's value in `render()`,** as `@lit/task` is meant to be used: the old day's list has to stay on screen while the new day loads, and the map, the slide and the timing are not drawn by `render()`.
- **Two Tasks, one for the reports and one for the stretches:** the stretches wait for their day's reports to be drawn, so the two would need to pass a day's stretches between them, which was one of the counters this replaces.
- **Keeping the counters and adding the abort beside them:** the counters are what three review rounds kept finding gaps in.
