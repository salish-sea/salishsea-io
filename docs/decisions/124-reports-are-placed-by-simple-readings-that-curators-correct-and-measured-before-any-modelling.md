# 124 — Reports are placed by simple readings that curators correct, and measured against independent positions before any modelling

**Status:** accepted · **Decided:** 2026-11-29, by Peter · **Work:** bd `salish-quqf` · **Builds on:** [077](077-a-ring-shows-where-the-animal-may-have-been.md) (a ring only where the uncertainty describes the animal), [117](117-sightings-from-a-facebook-group-arrive-when-a-signed-in-person-sends-the-days-post.md) (sightings from a Facebook group), [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md) (curators review a day's reports) · **Background:** [placing reports from their text](../research/placing-reports-from-their-text.md)

## Context

Peter's notes on the demo's Facebook sends show how much a report's position depends on things a place name doesn't carry. Reports place the animals relative to where the observer stood ("looking due east from Point No Point lighthouse"), between two places ("south of Salmon Beach but north of the bridge"), on one side of a channel or a shipping lane ("closer to the Kitsap side"), or off part of a feature ("off the north end of Vashon"). The places are themselves areas: Point No Point is small, but the north end of Vashon is a stretch of shore facing west, north and east, and "off" says neither how far nor which way. Much of the rest depends on earlier messages: "still SB", "same area?".

There are clever ways to read such reports: a language model that reads each report with its post and thread, possibly trained on our own data; relations such as "east of" turned into areas on the water; and positions estimated across a party's linked reports with a movement model, so each report is placed partly by its neighbours. The reading behind this decision found published work for each. Each is also a way to spend months building something nobody can yet judge, because we have no positions known independently of the reports to judge it against.

Meanwhile the positions we already publish overstate how precise they are. Maplify occurrences, most of the map, state no uncertainty, and the archive publishes none for them. iNaturalist's values are mostly the phone's own GPS error, the camera's position rather than the animal's: 23% of the 92,028 observations in the mirror state 10 m or less.

## Decision

**Reports are placed in three phases, and each phase starts only when the one before has shown it is needed.**

1. **Say honestly how uncertain each position is, and let curators correct it.** A reading stays simple: a report that names a place gives a point and a radius from the place's kind and extent, and words such as "off" or "the north end of" widen the radius rather than move the point (`salish-i1a.3.18`). Maplify occurrences state an uncertainty we choose and write down, per collection (`salish-quqf.1`). An iNaturalist point is taken as the observer's unless something says otherwise, and the animals' uncertainty is at least a viewing distance (`salish-quqf.2`). Curators correct placements in the review interface of 120, by choosing among the reader's alternatives or placing a point and radius themselves, and each correction is kept with the reading it corrected (`salish-quqf.3`).
2. **Gather positions that don't come from the reports, and score the readings against them.** AIS from the Marine Exchange of Puget Sound: a whale-watch boat standing by animals gives a position near them, on a ring the approach rules set (`salish-quqf.5`). Ferry positions, for a report made aboard a ferry (whether to resume recording them is `salish-quqf.6`). Whale-watch companies' logged positions, if they share them. A checked-in test set scores the readings by distance by sea, the share within 1 km and 5 km, and how often the reference position falls inside the stated uncertainty (`salish-quqf.4`). **A reference position has an uncertainty of its own, and the scores count it:** a ferry's position is the observer's, not the animals', and a whale-watch boat stands off them, so neither is where the animals were. **Curators' corrections are scored apart:** a curator choosing among the reader's alternatives from the same report establishes nothing independent of it, and scoring the reader against that choice would reward it for repeating its own assumption.
3. **Only if those scores show the simple readings fall short:** a reader that turns a report into an area with a soft edge, by rules or a language model, and positions estimated along a track (`salish-quqf.7`, which takes in the bearing idea of `salish-i1a.3.24`). Each piece is judged by phase 2's scores.

**Where a model reads reports, it names places and relations, and code does the geography.** Looking up names, turning relations into areas, and keeping to water stay in data and code that can be read and tested. Models asked for coordinates invent them for little-known places, and are unreliable about compass directions; our places are nearly all little known.

## Undecided

- **The value Maplify occurrences state,** per collection, until phase 2 can measure it.
- **Whether to resume recording ferry positions.** About 2% of the group's reports in the demo were made aboard a ferry or credited to one (`salish-quqf.6`). Peter decides.
- **Whether whale-watch companies share their logs, and on what terms.** That conversation is outside the tracker. Using logs to measure is a different question from republishing them.

## Rejected

- **Build the model reader now.** It reads context a rule can't, but without independent positions nobody can tell whether its placements are better, and a wrong placement looks as confident as a right one. It waits for phase 2's scores.
- **Estimate positions along tracks now.** The right shape for vague reports such as "off the north end of Vashon", but it makes each report's position depend on which reports are the same animals, which is itself decided from positions, and it is the most complex piece. It waits too.
- **A fixed rule for vague relations,** such as "off" meaning 1 km seaward. It would be precise and wrong; a wider radius says what the report actually says.
- **Keep publishing the uncertainty sources give.** iNaturalist's values describe the observer's phone, and Maplify's are absent; publishing either as the animal's uncertainty is a confident wrong claim, the objection 077 already made about drawing them.

## Consequences

- The work is the epic `salish-quqf`: phase 1 is `salish-quqf.1`, `.2`, `.3` and `salish-i1a.3.18`; phase 2 is `salish-quqf.4`, `.5` and `.6`; phase 3 is `salish-quqf.7`.
- The archive starts stating `coordinateUncertaintyInMeters` for Maplify records, with `georeferenceRemarks` saying how it was set; [the rights policy](../rights-policy.md)'s mapping of Maplify's fields is amended to match, since it said to omit the field rather than state an estimate.
- The review interface (`salish-i1a.3.17`) records each correction as data, not only as a change to the point.
- [CONTEXT.md](../../CONTEXT.md)'s **Accuracy** notes that Maplify states none.
