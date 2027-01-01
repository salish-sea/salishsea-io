# 160 — Curators correct, move and annotate published reports in the review; withholding one waits for a rule on what that does publicly

**Status:** accepted for what is built; what a withheld report does publicly is open · **Decided:** 2027-01-01, in building the second step of [159](159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md), after a review of the plan · **Work:** bd `salish-i1a.3.17.19` · **Amends:** [152](152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md) and [159](159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md) (other channels' reports are no longer for context only)

## Context

The Curate tab lists a day's published reports (from Maplify and iNaturalist, those reported here, and Orcasound's bouts) in the same groups as its Facebook reports, but a curator could act only on Facebook's. Two published reports wrongly joined stayed joined, and a published report with a wrong time or place threw off the speeds of every report after it.

159 said this step needed two things: decisions kept by something other than a Facebook post, and a rule for what withholding a published report does. The first is settled here. The second is Peter's to decide, since it changes what visitors and users of the data see.

## Decision

**A curator can correct a published report's place, time and animals, move it to another group, and add a note.** The corrections show in the review, and its groups are worked out from them, as with Facebook's. Nothing outside the review changes: the map, the day files and the archive show the report as its source gave it, and the source's own record is never touched.

**A curator can't yet approve or withhold one, or mark it not a sighting.** A report that says "withheld" on this page while the map still shows it would mislead the person who withheld it, and every such decision would take effect at once on the day the rule was built. The API refuses these for a published report.

**A published report isn't "waiting".** It is on the map already, so it is not counted among the reports waiting, not listed by "Only waiting", and not selected after a decision. Its row in the store has the status `waiting`, which for a published report means only that no one has decided anything about its status.

**A decision is kept under the report's id on the site**, such as `maplify:whale_alert:264558`, in the same table as Facebook's, so that versions, undo and history are one implementation. The page asks the API for the decisions on the reports in the day's file. The store also keeps the day the report was last shown on, so that the page can list a decision whose report has left that day.

**What the source said is kept with each change**: its time, its place, the animals and a hash of its text, and never the text, which the source may take down. Where the report is published differently now, the row says so and says which of these changed, because Orca Network's staff may fix their own entry after a curator has corrected it. Each corrected thing is compared with what the source said when it was corrected, so a later note doesn't hide the change. The correction stands until a curator puts it back. A change in the radius of its place isn't mentioned, since for most sources the radius is our own estimate.

**A hydrophone bout's place and time can't be corrected.** Its place is the hydrophone's and its time is the span its moderators gave. It can be moved, and its animals corrected.

## Rejected

- **A table of its own for published reports.** It would repeat the version check, undo, history and conflict handling.
- **Shipping "Withhold" now and giving it an effect later.** See above.
- **Asking for decisions by day alone.** The source can move a report to another day, and the decision would not follow it.
- **Dropping a correction when the source changes the report.** The source may have changed something else, such as a photo credit in the text.

## Limits

- **An id can change.** Maplify gives a sighting a new id when it moves it to another source, and a bout's id includes its species. The report then has no decisions, and the old one is listed at the end of its day as no longer published.
- **A sighting reported here can be deleted and saved again under its id.** A correction would then be on the new one, whose row then says what is published differently.
- The store's table can't tell whether a published report exists, since the published files are the build's. It takes a curator's page at its word.
- Most of a track is usually published reports, so moving one more often changes how the rest of the track is joined when the day is next opened.
- `api/export-corrections.ts` leaves published reports out: it scores the reading of Facebook's posts.

## Open

- **What a withheld report, or one marked not a sighting, does publicly.** If it is to disappear, it must leave the build's files, the archive and the API's read of the day ([158](158-the-map-page-lays-the-stores-sightings-of-the-day-over-the-day-file.md)).
- **Whether a curator's corrections and moves change what the site publishes.** Moves would be the claims of [062](062-segment-edits-are-claims-about-sightings.md) that the build honours (bd `salish-2rki.13`).
