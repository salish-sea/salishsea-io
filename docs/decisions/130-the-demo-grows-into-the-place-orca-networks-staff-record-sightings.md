# 130 — The Facebook demo grows into the place Orca Network's staff record sightings, and shows how each report was read

**Status:** accepted · **Decided:** 2026-12-02, by Peter · **Amended:** 2026-12-22, the demo's server is switched off before the staff's tool exists, under *Consequences* (bd `salish-i1a.3.31`), and 2026-12-29, the demo's code is removed and the staff's tool is built on salishsea.io alone · **Work:** bd `salish-i1a.3` (the Facebook route), `salish-i1a.3.17` (the review of a day), `salish-i1a.3.18`, `salish-i1a.3.25`, `salish-i1a.3.26`, `salish-quqf.13` · **Amends:** [117](117-sightings-from-a-facebook-group-arrive-when-a-signed-in-person-sends-the-days-post.md) (sightings from a Facebook group), [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md) (curators review a day), [124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) (simple readings that curators correct)

## Context

Today Orca Network's staff turn the reports in their Facebook group into positions by hand. They keep a day's reports in a spreadsheet, and they place each one as a point on the Cascadia Web Map (Maplify), which is where most of SalishSea.io's map comes from. The Facebook demo (`tools/facebook-demo`, decision 117) reads the same reports with rules: their time, heading, animals and places. Its readings have been checked against hand-read reports (the gold set, decision 102) and against the points Orca Network's staff placed for the same reports (`scripts/read-path/fixtures/staff-points/`).

Decision 120 set out a review of a day's data for curators: every source on one map and a timeline, the speed each point implies, and controls to approve, withhold and correct. It treated the review as checking a reading before it shows. It did not say whether the staff's own work moves into it, who uses it first, or how several people work in it at once.

The demo was also described as due to retire once the reader moved into the shared code (bd `salish-quqf.8`). Peter decided otherwise.

## Decision

**A tool on salishsea.io replaces Orca Network's spreadsheet.** ~~The Facebook demo is developed into a replacement for Orca Network's spreadsheet.~~ (Amended 2026-12-29: the demo is retired and its code removed; what it taught carries on in the site's own code.) It gains what a spreadsheet can't give: a timeline and a map of the day, the travel speed each report implies, and checks that catch a report that doesn't fit, such as one that would need the animals to swim too fast. It is the review of decision 120, grown into the staff's working tool.

**A reading replaces the hand-placed point, and the staff adjust only what needs adjusting.** The reader places each report from its text. The staff move a point, or correct what was read, where the reading is wrong. This is decision 124's "simple readings that curators correct", applied to Orca Network's own daily work.

**When Orca Network is ready, its staff stop writing to the Cascadia Web Map and record their sightings here.** When that happens is theirs to decide.

**Several people work in it at once, and each sees the others' changes as they happen.** A day's reports come in over hours from many observers, and more than one person may be judging them. So the interface is designed for working together: who is looking at what, and who changed what.

**It is used in stages.** Peter and Claude use it first, until it is something Orca Network's staff would want to use. Then the staff use it. Later it may be opened to members of the public, so that reports come in at hours the staff aren't working.

**It shows how each report was read, and lets a person correct or flag the reading.** For each report:

- what sort of report it is: a sighting, a question, a correction of an earlier report, or something else
- what it says: time, animals, heading, behaviour
- what it says about place, drawn on a map: where the observer stood, the place it is reckoned from, the bearing or offset, and where that puts the animals ("looking due east from Point No Point lighthouse")
- a way to correct each of these, or at least to flag it as wrong

This is the view Peter and Claude have built piece by piece in the demo to judge the reader, made into something staff can use.

## Undecided

- **What a moved point publishes.** A reading the staff accept carries the area the reading claims: the place's extent and a margin for its kind (bd `salish-i1a.3.18`). A point the staff move by hand is a hand placement again. Whether it then gets the 1,500 m a point placed by a collection's staff gets today (124), or something else, is open.
- **What the spreadsheet holds,** and so what the tool must hold to replace it. This needs a look at the staff's spreadsheet.
- **What happens to the Cascadia Web Map when Orca Network stops writing to it.** Other services read it too. Whether this tool passes its sightings on to it, and how, is open.
- **Who may use it once it is open to the public,** and how their reports are trusted. Decision 117's rules on who may send, and decision 014's curator role, are the starting point.
- **How live updates work.** The write API (decision 065) has no live channel today; the choice is a design question for when the second person starts using it.

## Rejected

- ~~**Retiring the demo once the reader moved into the shared code.** It is where the reader's results are seen and corrected, and it is the start of the staff's tool.~~ (Amended 2026-12-29: this is what happened. The server it ran on was retired, and the review of a day, bd `salish-i1a.3.17`, is where results are to be seen and corrected.)
- **Keeping the review as a check that runs beside the staff's existing work.** The staff would place every report twice, once on the Cascadia Web Map and once here.

## Consequences

- The reader's scores against the staff's points stay fair only for reports the staff placed without seeing our reading. Once they work from our readings, a report they accept unchanged agrees with "their" point by construction. The staff-points set (`scripts/read-path/fixtures/staff-points/`) is fixed by Maplify id and must not take reports placed after that change.
- Reports sent through the demo can be paired with the Maplify reports the staff placed from them, by the observer the report credits and a time within a few hours (on 2026-12-02, about 80 pairs from 8 November on). Such pairs test the reader on the raw Facebook text it will actually get. They hold members' names, so the pairing stays in private storage beside the saved copy of the demo's store (~~on Maderas with the demo's store~~, amended 2026-12-22) and only its scores are checked in here (bd `salish-quqf.13`).
- The area a reading claims (bd `salish-i1a.3.18`) now has a user: the staff, who see it drawn on the map and judge it. It no longer waits for another route.
- Decision 120's undecided question, how correcting a reading relates to confirming a report, becomes part of designing the view of how a report was read.
- *Amended 2026-12-22:* the tool is built on salishsea.io, not on the demo's server. The demo on Maderas is switched off once salishsea.io takes the posts and has a copy of what the demo collected (bd `salish-i1a.3.31`), so that Maderas can be retired. The demo's code for reading a post moves into the shared code (bd `salish-i1a.3.30`). Until the review of a day is built (bd `salish-i1a.3.17`), no page shows what was sent.
- *Amended 2026-12-29:* the demo was switched off on 2026-12-22 and its posts were imported into the site's own store the next day, when Maderas was deleted. Its code, `tools/facebook-demo`, is removed from the repository; [the last version](https://github.com/salish-sea/salishsea-io/blob/b27e9d9490c9560a9dc44d79ac34c70679a67e3d/tools/facebook-demo/README.md) is in the history.
- New work: the view of how a report was read (bd `salish-i1a.3.25`), and live work by several people at once (bd `salish-i1a.3.26`).
