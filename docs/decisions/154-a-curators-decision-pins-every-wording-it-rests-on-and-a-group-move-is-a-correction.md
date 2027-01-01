# 154 — A curator's decision pins every wording it rests on, and moving a report to another group is a correction

**Status:** accepted, amended by [159](159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md) (a move names reports, not a post) · **Decided:** 2026-12-27, by Peter, after a review of the plan for the store of decisions · **Work:** bd `salish-i1a.3.17` · **Amends:** [152](152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md) (the review of a day) · **Builds on:** [062](062-segment-edits-are-claims-about-sightings.md) (edits to tracks are claims about pairs of reports)

## Context

Decision 152 set out what the review's store of decisions must do and put it after the work on duplicate sightings. Peter, using the read-only page, asked for the editing controls first, since nothing publishes yet and duplicates matter only once something does. A plan for the store was reviewed before any code. The review found that 152 leaves some things undefined, and that one of its rules doesn't fit a group that the staff define.

## Decision

**The store of decisions comes before the work on duplicates.** It is step 5 of 152's order, now taken before step 4.

**An approval names every wording it rests on.** A report's reading can come from more than the comment it heads: the observer's replies folded into it, a reply that gave its place or time, the staff's reply giving the time, and the post's title. An approval lists each of these by its id and its text, and the API refuses it when any of them is no longer the current wording. Wordings are compared by their text, not by when they were seen, because an edit that is later reverted leaves the old wording current again. Because the wordings are named, the store can tell which approvals rest on wording that has since changed, without the page. Such a report counts as waiting: the page shows it with the new wording, beside the wording that was approved, and it never publishes until a curator decides again. Nothing rewrites the stored approval by itself.

**An approval stands until a curator decides again when only the reading changes.** If the reader changes and reads the report differently from the same words, the page shows the report as changed since it was approved, beside the reading that was approved. The page doesn't change the stored state by itself.

**A correction made to an approved report keeps it approved.** The curator made it while looking at the report, so the approval is recorded again with the correction. A note changes nothing about the approval.

**Corrections that can't keep an approval** (2026-12-27). “No place”, and putting back a report the reader found no place for, returns an approved report to waiting, since an approval needs a place. Correcting an approval whose words have changed drops it. A point moved on an approved report isn't saved until it has a reason, because [152](152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md) requires one and this record keeps the approval.

**What a corrected time, corrected animals and a move to another group mean** (2026-12-27). A corrected time is recorded as the curator's, rough or exact, and stays on the day the report is shown on: another day isn't offered, and the API refuses one. Corrected animals replace the reading's. The curator types them and the site's reader reads them; where only codes are given that say no species, the report keeps its species. A moved report takes its own post's animals only if that post is the group's own, and returns to waiting if it was approved (since [159](159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md)). ~~A report moved to another post borrows that post's animals, from its title and ID lines, and its approval rests on their wordings; in a group of its own it borrows none.~~ A page sends the reader's reading and the API alone applies the corrections it stores, so an approval can't keep a correction that was undone while it was on its way. Another curator's change of a time or a group shows in the row where it is, and moves the row only when the curator next opens the day or shows its new reports.

**A decision is kept with its post, not with a day.** A report's day comes from its time, which a reading or a correction can change, so the page finds decisions by the posts it shows. A decided report that the reader no longer makes is listed as "decided, no longer a report" and never publishes. This happens when a reply is now folded into another report, the row is no longer read as a report, or the line is gone from the post.

**When a member deletes a comment, its words are erased from any approval and the report is marked as gone from Facebook.** It never publishes. Its history of changes is kept, without the words. A comment missing from one send isn't yet known to be deleted: Facebook hides a member's comments from a sender that member has blocked, and a send can be read wrongly. So a report whose comment is missing from the latest complete send shows as gone at once and doesn't publish, but it comes back, with its approval, if a later send has the comment again. Its words are erased only once the comment has been missing from every complete send for seven days, when the kept copies of the sends that had it are swept as well (decision 117).

**A chosen place is kept whole**, with its name, point, area, kind and role, not as a position in the reader's list of places, which a new release of the basemap can reorder.

**Choosing a place asks no reason, and a curator can set an area** (2026-12-31, Peter). No reason is asked when a curator chooses another of the reader's places, or “No place”; only a point moved by hand has one. A curator sets the area round a place from a menu of four sizes, 0.5, 1.5, 3 and 5 km, for a moved point (1.5 km until set) or to widen or narrow a chosen place, the reader's own included; the place is still kept whole, with the curator's area beside it. A menu was chosen over a circle to drag. Each change keeps what the reader said completely enough to score against ([124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md)): every place it offered with its area and kind (a ferry route with its line), which one it chose, and which wordings the reading rests on, each named without its words. `api/export-corrections.ts` writes the corrections and the approvals out with those wordings' words for that scoring, and what it writes is kept private. It says for each field whether what was decided still stands for the words the curator saw: a change made after the observer edits the report leaves the earlier one standing, so an approval of words since edited can be scored, though the report counts as waiting.

**Moving a report to another group is a correction that says which reports it belongs with, and which it doesn't** (since [159](159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md)). ~~Moving a report to another group is a correction that says which post the report belongs with, or that it belongs with none. This replaces 152's rule that a move is kept as a claim about a pair of reports. A post is a group that Orca Network's staff define and keep, unlike the tracks that decision 062 refused to store. A claim between two reports would have to invent which pair the curator meant, and would lose its meaning if that report were withheld. Claims between pairs will be derived from these corrections when they are built (bd `salish-2rki.13`).~~

**A curator can undo only their own change, and only while it is still the latest.** Undoing is a new change that puts the earlier state back. The history is never rewritten.

**Decisions outlive the repair of a post.** The documented fix for a wrongly read send deletes the post's row and merges its sends again (`api/facebook-merge.ts`). The decisions' tables don't cascade from the posts' tables, so that repair doesn't erase them.

**A reworded line of the post is a new report.** The report on the old line is listed as gone from the post. The new line offers to copy the old line's corrections and note, and records which line it replaces. Nothing is matched without a curator. This settles the question 152 left open.

## Not now

**When publishing starts, it needs a start date.** Otherwise weeks of practice approvals would publish at once, beside the points the staff placed themselves. What an approval keeps is what the curator saw and decided. Whether that is exactly what publishes, with credit (decision 153 lets a person ask not to be credited), collection and area, is settled with publishing.

## Rejected

**Putting a report back to waiting when an approved report is corrected.** The curator is looking at the report when they correct it, so asking them to approve it again adds a step and protects nothing.

**Erasing a deleted comment's words from the first send that lacks it.** A sender the member has blocked doesn't see their comments, so two senders taking turns would erase an approval each time, and the repair of a post couldn't bring it back.

**Pinning only the head comment's wording.** A reply that gave the report's place could be edited between loading the page and approving, and the approval would stand on words the curator never saw.

**Keeping each decision under a day.** The day moves when a time is read or corrected differently, and the report then looks undecided on both days.

**Moving a report's decision onto a reworded line by itself.** A line inserted above the old one shifts its position, and a reverted wording would collide with the moved decision.
