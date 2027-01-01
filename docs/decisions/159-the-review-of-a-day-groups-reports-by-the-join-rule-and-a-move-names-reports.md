# 159 — The review of a day groups reports by the rule that joins them into tracks, not by Facebook post, and moving a report names the reports it belongs with

**Status:** accepted, amended by [160](160-curators-correct-published-reports-in-the-review-before-they-can-withhold-one.md) (curators can correct, move and annotate other channels' reports; withholding one waits) · **Decided:** 2026-12-31, by Peter, after trying a prototype on the posts of ten real days · **Work:** bd `salish-i1a.3.17.16` · **Amends:** [152](152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md) (a Facebook report's group is its post), [154](154-a-curators-decision-pins-every-wording-it-rests-on-and-a-group-move-is-a-correction.md) (moving a report names a post) · **Builds on:** [062](062-segment-edits-are-claims-about-sightings.md) and [133](133-where-a-group-divides-its-track-forks-and-curators-can-link-or-separate-reports.md) (claims that two reports are, or are not, the same animals), [134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md) (the join rule)

## Context

The Curate tab lists a day's reports under Orca Network's Facebook posts, because its staff keep one post for each group of animals (152). People often comment on the wrong post. On 31 December 2026 a report of one group sat under another group's post, and the published report of the same sighting was listed there with it. The layout also gives Facebook a place no other source has: a published report appears under a post it happens to fit, or in a list of leftovers.

Peter's view: there is no reason to organise the tab around the posts rather than our own groups, and doing so keeps curators from judging Facebook's reports beside the other channels'. He tried the new grouping on real posts, asked that it show only whales, and asked for it to be built.

## Decision

**A day is grouped by the rule that joins reports into tracks, over every source's reports together.** The page runs that rule (134) on the day's published reports and the day's Facebook reports. The map runs it on published reports alone, round land rather than in straight lines, with the curators' other corrections, and knowing which registered animals each report names, which it uses to choose between branches (the browser has no list of a matriline's members; bd `salish-i1a.3.17.21`). So the two can differ: over ten December days, 6 of 154 published tracks changed once Facebook's reports were joined in.

- **Only a report with a place, a species and a time of its own is joined.** A time a curator gives counts as its own, even one they mark “about”. A report whose only time is when it was posted could link two groups that were never together, so it is left out of the join and placed afterwards, as a report with no place or no species is.
- **A report left out of the join is listed where it probably belongs, and its row says why.** With a place, a species and a posted time, it goes to the group the rule would put it in if that time were right. Otherwise it goes to the group of the nearest report in time of its own thread, and failing that of its post, if that report is within three hours, isn't of another species, and isn't more than 20 km away. The rest are under “Not in a group yet”. A report placed by when it was posted counts in this as the others do, and in what its post lends below: it has a place and a species that fit the group. No such guess is kept as if a curator had made it.
- **Groups hold still while a day is open.** The rule runs when the day opens, or when its new reports are shown, on the reports as they are then corrected: a corrected place, time or animal puts a report in the right group without a move. After that a correction changes its own row and the speeds beside it, and a curator's own saved move moves its row. Nothing else changes group until the day is opened again.

**Only whales are listed:** whales, dolphins and porpoises, as the Whales page has them, and any report that names no animal. A Facebook report read as another animal is listed with what its post left out. A report a curator has decided on is always listed.

**A post lends its animals only to the group most of its reports are in.** A report that names no animals, or no individuals, takes them from its post's title and ID lines (152). If one comment about other whales sits under a post about T65A, the rule puts it in another group, and it no longer shows T65A's name. It keeps the kind of animal the title gives, because people who use the wrong post still mostly mean the same kind, and without one it could be in no group. A post whose reports are split evenly between groups lends names to none of them. What a post lends is settled when the groups are.

**Moving a report says it is of the same animals as the reports in the group chosen, and not of those it was listed with.** The correction keeps both lists, by the reports' ids: `{with: […], not_with: […]}`, and when it was made. “A group of its own” has an empty `with`. Neither list holds a report that is only guessed to be in the group. This replaces 154's correction, which named a post. 154 refused a claim about two reports because it would have to invent which pair the curator meant, and would lose its meaning if one were withheld. Naming every report in the group answers both: nothing is invented, and the move holds while any of them is still listed. These are 062's claims, by a named curator at a known time, in the form they are made. Single pairs can be read from them when the build's join honours them (bd `salish-2rki.11`, `salish-2rki.13`); the page itself goes by `with` alone.

- **Moves are replayed in the order they were made.** A moved report takes no part in the rule, so it can't draw other reports with it or join two groups. It is listed with most of the reports its `with` names, wherever earlier moves have put them. A report it names that has been moved again since isn't counted, because where that report was when it was named isn't kept. If none of them is left to go with, the move does nothing: the rule takes the report as if it had never been moved, and its row says so.
- **The later of two moves wins where they disagree.** If A is moved away from B, and B is then moved to A's group, they are together. This departs from 062, where a claim that two reports are different animals always wins: there the two claims may be anyone's, and here both are curators', made in an order we know.
- **A moved report takes what its post lends only if the post is the chosen group's own.** Otherwise it takes the title's kind of animal if the group is of that kind, and no individual's name. In a group of its own it takes neither. Individuals belong to the report that names them, and the group's heading already names the group.
- **Moving an approved report returns it to waiting,** because its animals may have changed with its group, and nobody has approved those.
- **A line of a post is named by a hash, never by its words,** because the words of a line must not outlive it in someone else's decision.

**A report whose group changes by itself keeps its approval.** An approval is of what the curator saw. If a later comment changes which group most of a post's reports are in, an approved report still shows the animals it was approved with, and keeps them when its time or place is corrected. It is marked as read differently only if the reader now gives it a reading the post's lending can't explain.

**A report's thread is in its panel.** Since its post no longer surrounds it, the selected report shows the whole thread it is from, with the reports other rows were made from linked, and each row links to its post. What each post left out, its reports of other days and decisions about what is no longer a report are folded at the end of the page, a fold for each post.

**Deciding on other channels' reports comes second** (bd `salish-i1a.3.17.19`). They are now listed beside Facebook's. A curator can correct, move and annotate them, but not yet approve or withhold them, which needs a rule for what withholding a published report does ([160](160-curators-correct-published-reports-in-the-review-before-they-can-withhold-one.md)). ~~A curator still can't approve, withhold or move them: that needs decisions kept by something other than a Facebook post (152's table does not) and a rule for what withholding a published report does.~~ (Amended 2027-01-01: the store now keeps decisions about them.)

Production had no stored decisions when this was decided, so no move names a post and nothing is migrated. The API refuses the old form.

## Rejected

- **Keeping the posts as groups and moving reports out of them.** It is the work the join rule already does, repeated by hand every day for the commonest mistake.
- **A claim between the moved report and one other,** the nearest in time in the chosen group. The choice of the other is ours, not the curator's, and the move is lost if that one is withheld or deleted.
- **Keeping a group's id.** Groups are worked out afresh, and their ids change with their first report; a segment is never stored (062).
- **A moved report taking its animals from the chosen group's own post,** as 154 had it. A group may have several posts or none.
- **Joining again after every correction.** A corrected time could regroup a screenful of rows while the curator reads them.
- **A moved report taking its animals from the reports it was moved to.** Most of a group being one species is no evidence of what this observer saw, and the approval would then rest on words of reports it doesn't name.
- **Lending a post's names to every group one of its reports is in.** That is the case this decision started from: one comment on the wrong post would keep the wrong whales' names.

## Limits

- The rule reads a report with everything its post could lend, because what a post lends isn't settled until the groups are. So a comment on the wrong post that names no ecotype is joined as its post's ecotype, and may not join the right group until a curator moves it.
- A withheld report is still joined with the others, so it can link two groups the map would keep apart. It matters once something publishes.
- A report that arrives after a move can't join the group through the moved report, only through the others in it.
- If a report is moved again, earlier moves that named it don't follow it. One that named no other does nothing from then on, and the curator has to move that report again.
- A report that is only likely in a group can't be confirmed there once every other report in the group has been moved away, because there is none to name.
- ~~Two published reports wrongly joined stay joined until other channels' reports can be decided on.~~ (Amended 2027-01-01: a curator can move one in the review ([160](160-curators-correct-published-reports-in-the-review-before-they-can-withhold-one.md)), though the map still joins them.)
