# 152 — The review of a day is a page of the site, and an approval keeps the report as the curator approved it

**Status:** accepted, amended by [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md) and [159](159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md) (a day is grouped by the join rule, not by post), and by [160](160-curators-correct-published-reports-in-the-review-before-they-can-withhold-one.md) (curators can correct, move and annotate other channels' published reports too) · **Decided:** 2026-12-25, by Peter, after the prototype of the review (bd `salish-i1a.3.17.1`) and a review of the plan · **Work:** bd `salish-i1a.3.17` and its children, `salish-i1a.3.30` · **Builds on:** [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md) (curators review a day's reports, and Facebook's wait for them), [130](130-the-demo-grows-into-the-place-orca-networks-staff-record-sightings.md) (the demo grows into the staff's tool), [150](150-a-report-the-staff-enter-is-approved-by-entering-it.md) (a report the staff enter is approved by entering it), [062](062-segment-edits-are-claims-about-sightings.md) (edits to tracks are claims about pairs of reports)

## Context

A throwaway prototype of the review of a day settled how it looks and works: a table like the staff's spreadsheet beside a map, the distance and time from each report to the one before, a reason for every moved point, and corrections of a report's place, time, animals and group. Its notes on bd `salish-i1a.3.17.1` record each of Peter's answers. Peter accepted it on 2026-12-25 and asked for the real thing.

The prototype read one past day from a file made by hand. The real one reads live posts from the store of Facebook posts, which keeps every comment and lets no one see them (decision 117), and it keeps what curators decide.

## Decision

**The review is a page of the site, `/review`, for curators only.** A curator is a contributor with the `curator` flag. The flag lets its holder read every stored comment, so it is granted by hand, as permission to send posts is under decision 117. The first curators are Peter and Scott; Serena of Orca Network after them.

**The browser reads the posts.** The API gives curators a day's posts as the store merged them, and the page reads them into reports with the site's shared code (the reader of sighting text, the place finder, and the demo's reading of posts, moved into `src/`). The page measures distance in straight lines, where the build goes round land.

**A day is grouped by the rule that joins reports into tracks,** run in the page over every source's reports together (since [159](159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md)). Moving a report to another group is a correction naming the reports it belongs with. ~~**A Facebook report's group is its post.** Orca Network keeps one post for each group of animals. The other sources' reports join a group by the rule that joins reports into tracks, run in the page. Moving a report to another group is a correction naming the post it belongs with, or none (since [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md)).~~ ~~Moving a report to another group is kept as a claim that two reports are, or are not, the same animals (decision 062), not as a group's membership.~~

**An approval keeps the report as the curator approved it:** the words read, the time, the place itself, the area, the animals, the credit, and the version of the reader that read it. It keeps what the curator saw and decided; whether that is exactly what publishes, with credit, collection and area, is settled with publishing, and the build never reads a member's comment (since [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md)). If a later reading of the same report differs (the reader changed, or the post's title gave it new animals), the page marks it as changed since it was approved, and the approval stands until a curator decides again (since [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md)). ~~What the build later publishes is that record; it never reads a member's comment. If a later reading of the same report differs (the reader changed, or the post's title gave it new animals), the report returns to waiting, marked as changed since it was approved.~~

**When an observer edits an approved comment, the new wording replaces the report.** It counts as waiting with the new wording, which the page and the store work out from the wordings the approval names; nothing rewrites the stored approval, and it never publishes until a curator decides again. The same holds for every wording the approval rests on: folded replies, a reply that gave its place or time, the staff's time and the title (since [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md)). ~~It returns to waiting with the new wording.~~

**Each report keeps one current state, with a version, and every change is kept beside it.** A change names the version it was made on and is refused if another curator changed the report first, so no one approves a place they didn't see. An approval also names every wording it rests on, and it is refused if any of them is no longer the current wording, compared by its text, so no one approves words they didn't see (since [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md)). ~~An approval also names the wording it approved, and it is refused if the store has since received a newer wording of that comment, so no one approves words they didn't see.~~ The API refuses an approval without a place, a time, or a reason for a moved point, as the page does. The history of changes, with what the reader said each time, is the labelled data of [decision 124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) (bd `salish-quqf.3`).

**Each report gets an id of our own when it is first decided.** The post's lines are known by their text, which Orca Network's staff edit during the day, so Facebook's keys can't carry a decision.

**Reports the staff add have a table of their own,** with the phone number or email in a column the build never reads.

**Corrected animals are kept with the review's decisions for now.** When publishing starts, an approved report's animals are written to `identifications` as validated, so that table stays the one record of which animals a report names.

**Nothing publishes yet,** including reports the staff add. Publishing waits for the policy on republishing the group's comments (bd `salish-i1a.3.9`) and for a way not to show a sighting twice when Orca Network also places it on the Cascadia Web Map (bd `salish-i1a.3.7`). Until then the staff still place each report on the Cascadia Web Map, so the review is for Peter and Scott.

**Other sources' reports are shown for context only** in the first release; curators can't withhold them.

**A second tab lists the posts themselves** (added 2026-12-31, bd `salish-i1a.3.35`). Peter wants every post sent at the end of its day or the day after, because people comment on it all day. So `/review?view=posts`, the ONCG Posts tab beside Curate, lists every post anyone has sent, by day, with a link to it on Facebook, when it was last sent and by whom. A post is complete once a send with every comment open took it after its day ended, at midnight in Washington; any other says “Send again” and why. The tab doesn't count them: thousands of the group's posts will never enter the archive. The site learns of a post only when someone sends it ([117](117-sightings-from-a-facebook-group-arrive-when-a-signed-in-person-sends-the-days-post.md)), so the tab can only point out days with no post and numbers skipped among a day's groups. It is for curators, like the rest of the page: Peter decided on 2026-12-31 that people who send posts but aren't curators don't see it for now.

**The list doesn't show Facebook's own count of a post's comments** (Peter, 2026-12-31, bd `salish-i1a.3.45`). The count is on the post's page, but it isn't the true number: on one post it says 39, and opening every thread by hand gives 28. We know only how many comments we have kept, and whether anything was left to open when the post was sent. The list shows both. Beside our number, Facebook's would read as the number we ought to have.

## Order of work

1. The demo's reading of posts moves into the shared code (`salish-i1a.3.30`).
2. The curator flag, and a route giving curators a day's posts (`salish-i1a.3.17.2`).
3. A read-only page on live days, to try the grouping and the reading (`salish-i1a.3.17.3`).
4. Not showing the same sighting twice (`salish-i1a.3.7`).
5. The store of decisions and of reports the staff add, and the full page.
6. Distance by sea in the page.
7. Publishing.

## Open

**How a reworded line of the post keeps its decision.** A line is known by its text, so a line Orca Network's staff reword looks like a new line. Settled by [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md): a reworded line is a new report, which can copy the old one's corrections and note, and the report on the old line is listed as gone from the post. ~~It should return the report it carried to waiting, with the new wording, not leave the approval behind and start a second report. How the page tells a reworded line from a new one is settled with the store of decisions (step 5).~~

## Not now

Who added a report deciding which collection it publishes under is undecided; it waits for publishing. Live presence of other curators (`salish-i1a.3.26`), must-link and cannot-link actions (`salish-2rki.13`), and anonymous reports come later.

## Rejected

**Publishing from the reader's output with the curators' changes applied on top.** Most reports are approved unchanged, so the build would have to read members' comments again, and a change to the reader or to the comment would change a published sighting that no curator saw.

**Keeping only a log of changes, with a report's state as the latest change of each kind.** Two curators working at once could then approve a place one of them never saw.

**Storing reports the staff add as native sightings.** A sighting needs a place, and a phoned-in report may not have one yet.
