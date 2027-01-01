# 161 — The page places a just-saved sighting by the build's own rule, in straight lines

**Status:** proposed by Claude, built; Peter accepts it by merging · **Date:** 2027-01-01 · **Work:** bd `salish-ee8v` · **Amends:** [111](111-the-build-decides-a-days-travel-segments-and-the-day-file-carries-them.md) (how the browser joins a sighting the day file doesn't have) · **Relates:** [134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md) (the build's rule), [158](158-the-map-page-lays-the-stores-sightings-of-the-day-over-the-day-file.md) (every visitor sees a sighting before the build has placed it)

## Context

Until the build publishes a newly saved sighting, the page decides which track to draw it on. Since [158](158-the-map-page-lays-the-stores-sightings-of-the-day-over-the-day-file.md) every visitor sees that guess, for the 10 to 20 seconds the build takes, and sees the sighting move if the build disagrees.

On 2027-01-01 a test sighting west of the Kitsap Peninsula was drawn joined to killer whales off Edmonds, by a line across the peninsula and back, until the build gave it a track of its own. The page measures in straight lines, since it has no water mask.

The page also still used the join rule of [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md), where the build has used the branching rule of [134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md) since December. To see how often each matters, every whale sighting reported here in the two years to 2026-12-16 was taken out of its day, placed as the page would place it among the reports there when it was saved, and compared with where the build puts it ([`scripts/segments/unpublished.ts`](../../scripts/segments/unpublished.ts)). Of 692 such sightings:

| | as before | now |
|---|---|---|
| placed and linked as the build does | 586 | 675 |
| left alone, where the build joins it | 86 | 2 |
| right track, line drawn from another report | 14 | 6 |
| joined, where the build leaves it alone | 3 | 6 |
| joined to another track | 3 | 3 |

So the fault that was noticed was the rare one. The common one was a sighting shown alone that the build then joined to a track.

## Decision

**The page places a just-saved sighting by the build's rule** (`branchingTracks`), run over the whole day with straight-line distances. The sighting takes the track of the report it follows, or else of the first report that follows it, and its line is drawn from the report it follows. Published reports stay on the tracks the build gave them (`placeUnpublished` in [`src/segments.ts`](../../src/segments.ts)).

**A long join that would break a published track is refused.** Where the sighting is more than 8 km from the report it would follow, and joining it there would put a published report that followed the same one out of the track, the sighting stands alone until the build places it. That is the Kitsap case: the whales were reported back off Edmonds 15 minutes later. 8 km is the distance the rule already allows a fork. Below it, none of the sightings measured was joined wrongly.

**A day that holds nothing but just-saved sightings** is joined whole by the same rule.

## Rejected

- **Keep the old rule, and also count a track's later reports** (the first option in the issue). It left 97 of the 692 alone that the build joins, up from 86, and prevented none of the old rule's 3 wrong joins.
- **Never join a sighting the build hasn't placed** (the second). It would be wrong for 574 of the 692.
- **Refuse every join that breaks a published track, at any distance.** It refused 12 joins the build makes and prevented no wrong one.
- **Load the water mask when a day holds a just-saved sighting.** It would settle the 9 sightings still put on a wrong track, for a download, and a second drawing once the mask arrives, to correct something that lasts seconds.

## Consequences

- A wrong join across land is still possible where no later report contradicts it: 6 of 692 sightings were joined where the build leaves them alone. Each was a hop of more than 10 km, and lasts until the build.
- Where two branches of a track meet at a just-saved sighting, the page draws only the line from the report it follows, and not the second, until the build publishes it. The build waits until a branch has been quiet for an hour before it draws that second line. 5 of the 736 published sightings reported here have one.
- The page cannot read the registered animals each report names, which the build uses to choose between links. The measurement leaves them out of the build too. Without them it still gave every one of the 4,361 whale reports, on the days that hold a sighting reported here, the segment that was published.
- Over all 16,842 whale reports from every source, each taken out of its whole day in turn, 16,429 are placed and linked as the build does, where 13,822 were. Reports the build leaves alone are joined somewhat more often than before (135, up from 78).
