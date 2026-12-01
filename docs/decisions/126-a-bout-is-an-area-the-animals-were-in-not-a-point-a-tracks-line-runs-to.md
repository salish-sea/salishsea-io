# 126 — A bout is an area the animals were in, not a point a track's line runs to

**Status:** accepted · **Decided:** 2026-11-30, by Peter, from mockups on the live site · **Work:** bd `salish-2rki.8` (epic `salish-2rki`; the bug it settles is `salish-2rki.6`) · **Amends:** [113](113-a-leg-that-crosses-land-is-drawn-along-the-water.md) (what a `leg` joins), [111](111-the-build-decides-a-days-travel-segments-and-the-day-file-carries-them.md) (the day file's rows may carry `area_m` and `tie`), [029](029-map-symbology.md) (where a track's label sits, and the tie) · **Relates:** [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md) (the join rule, unchanged), [077](077-a-ring-shows-where-the-animal-may-have-been.md) (the ring), [114](114-a-routed-leg-is-drawn-as-a-smooth-curve-off-the-shore.md) (a routed leg is smooth), [125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md) (a hydrophone's day is one mark) · **Research:** [joining and drawing tracks when reports are areas](../research/joining-and-drawing-tracks-when-reports-are-areas.md)

## Context

A track's line ran through every report's point, an Orcasound bout's included. A bout is placed at its hydrophone, but what it says is that the animals were somewhere within the hydrophone's hearing range, 6 km (077). The line therefore ran out to the hydrophone and back (`salish-2rki.6`, 2026-11-19 at Andrews Bay), and between two bouts that overlap it drew an arrow along a line that says nothing about where anything went (2026-11-27). The research measured that near a bout the animals are spread through the range, not gathered at the hydrophone, and that leaving areas out of the line's vertices costs nothing in how well the line fills in between sightings.

A second kind of report is coming whose text says the animals were heard on a hydrophone (`salish-2rki.7`): it is placed at the hydrophone and means the same.

## Decision

**A report is a point or an area.** An area is a report whose position is a range the animals were somewhere in. Today the only areas are Orcasound bouts, whose range is their hydrophone's hearing range, which is the bout's `accuracy`. The build marks each area on the day file's row as `area_m`, the range's radius in metres, from one function, `areaRadiusM` in [`src/segments.ts`](../../src/segments.ts); the report kind of `salish-2rki.7` is added there, and nothing else changes. The browser reads `area_m`; it does not decide what an area is. A report without it, and any report in a file written before this, is a point.

**1. A track's line runs through its sightings only, in time order.** A sighting is a report that is not an area. A bout stays in its track: the join rule uses it as before (segment ids and which reports join do not change), and the track's label and cards count it ("Seen 7× over 6h" is unchanged). It is drawn as its dot and the hydrophone's ring, as any bout is.

**2. A tie runs on from the last sighting to the edge of the latest bout's range.** Which bout is at which end follows from when bouts begin and end (`tieAreas` in [`src/segments.ts`](../../src/segments.ts), which the build and the browser both ask). A bout's `observed_at` is its start and `observed_until` its end. A bout is at the track's end if it ends after the last sighting starts, and at its start if it starts before the first sighting does; one long bout can be both (a bout from 18:00 to 22:00, with sightings at 18:30, 20:00 and 21:20, is at both ends). Among several at the end, the one that ends latest has the tie; among several at the start, the one that starts earliest. Where the last sighting is outside the end bout's range, a dotted tie runs from it to the nearest point of the range's edge, written on the bout as `tie`. At the start, a tie runs from the nearest point of the range's edge to the first sighting, written as `tie_start`. If the sighting is inside the range, there is no tie. A track ending in two bouts at different hydrophones is tied to the range of the one that ends later.

**3. The label, and the head dot, sit at the end of what is drawn.** At the tie's end if there is one, otherwise at the last sighting, though the latest report is a bout. The head dot there is the one report's, the latest bout's, so a click opens its card; the bout's own dot stays on the hydrophone.

**4. A track with fewer than two sightings has no line and no tie.** It shows as its dots and rings, and its label sits on its last sighting, or on its latest bout if it has no sighting. The head and the label move to a tie's end only for a tie at the track's end; a tie at its start ends at the first sighting and moves nothing.

**5. A tie is routed by sea as a leg is (113, 114), with a leg's limits, and its end is on water.** The build rounds the points it tries to the 5 decimals the day file holds, keeps those in water, and for each draws the route as a leg is drawn (smooth and off the shore, in the same mask the route was chosen in). It keeps a route only if it does not go inside the range before its end and is no more than a quarter and 200 m longer than the plain route by sea to that point; the shortest of those is written. The points tried are the range's nearest and 72 more at every 5 degrees. Where none qualifies, or the sighting is outside the water mask, there is no tie and the label sits on the last sighting. A leg is not proved never to cross land: the check that routes it can clip a shore cell (see the consequences for how often).

**6. The tie's look:** round dots, 1.75 px, in the track's slate at 60% where the line is 85%, no casing and no arrowhead. The tie is quieter than the line it extends, which is what a hedge must be ([style guide](../style-guide.md)).

**`leg` now joins sightings.** A sighting's `leg` is the route from the sighting before it, skipping any bout between them. A bout has no `leg`. Where a bout sits between two sightings, the leg is the route from the one before to the one after. Each of those two sightings joined the track within 20 km by sea of the bout, so the route between them is searched out to the sum of the limits of the hops it replaces (20 km for each skipped report), not to 20 km: otherwise a pair either side of San Juan Island that both join through Orcasound Lab's bout gets no route and a straight line over the island. Routing the line through the bout's water was the alternative; it would draw a line the animals are not claimed to have followed.

**The half-hour ring: what the code does, not a decision.** It is drawn for a track of at least two sightings, from the latest report's time, centred on the end of what is drawn (the tie's end, else the last sighting). A track whose last report is a bout therefore gets a ring sized by the bout's age but centred on a sighting that may be hours older, and where there is no tie that ring is smaller than what is known (the Andrews Bay caption below shows it). How the ring should look for a track ending in a bout is undecided; Peter is deciding it, and `imputedPositions` and its tests were left as they were.

**A tab's own sighting.** A signed-in tab's sighting that the build has not yet published joins a track as it does today (111). If it falls after the last sighting, the bout's published tie no longer starts at the track's last sighting (or the bout is no longer at its end), so the tie is dropped, not redrawn straight, since a straight line would cross land the browser cannot see; the line runs from the previous sighting to it, straight. The next build, at most five minutes later, publishes the new tie.

## What it looks like

Each pair is the live page (before) and this branch's build on the same day's reports re-derived (after), at twice the resolution.

**A bout in the middle of a track, 2026-11-20** (J and K pods in Possession Sound). The spoke out to the Beach Camp at Sunset Bay hydrophone and back is gone; the line goes from the sighting before the bout to the one after.

| before | after |
|---|---|
| ![](images/126-1120-bout-mid-track-before.png) | ![](images/126-1120-bout-mid-track-after.png) |

**A tie at the end, 2026-11-08** (J pod, Possession Sound). The last sighting is 7.5 km from the hydrophone, 1.5 km outside its 6 km range; a dotted tie of 1.5 km runs to the range's edge and the label sits at its end. Before, the line ran the whole 7.5 km on to the hydrophone.

| before | after |
|---|---|
| ![](images/126-1108-tie-before.png) | ![](images/126-1108-tie-after.png) |

**The half-hour ring, same track, 29 minutes after the bout** (`?d=2026-11-08&t=14:15`). It is centred on the tie's end, where the label is, and its age is the bout's, so the "now" ring has had 29 minutes to grow from the label. Before, it was centred on the hydrophone.

| before | after |
|---|---|
| ![](images/126-1108-ring-before.png) | ![](images/126-1108-ring-after.png) |

**The humpback at Andrews Bay, 2026-11-19** (`salish-2rki.6`). Two bouts and the zig-zag to the hydrophone are gone from the line, which now runs through the ten sightings. The last sighting is inside the range, so there is no tie and the label sits on it (at this zoom the J pod's label has the room; the humpback's shows when zoomed in a level). Where the ring is drawn for it (`?t=22:50`, 14 minutes after the last bout), it is centred on the last sighting, six hours old, and sized by the bout's age, so it is smaller than what is known about where the animals may be; it was not redesigned here.

| before | after |
|---|---|
| ![](images/126-1119-andrews-bay-before.png) | ![](images/126-1119-andrews-bay-after.png) |

![the ring on the same track at 22:50](images/126-1119-ring-after.png)

**Overlapping bouts, and a humpback seen once, 2026-11-27.** The four bouts at Orcasound Lab and Andrews Bay are four dots and their rings, with no arrow between them; the single sighting off Oak Bay, which had a line to the bout 16 km north, has none.

| before | after |
|---|---|
| ![](images/126-1127-overlapping-bouts-before.png) | ![](images/126-1127-overlapping-bouts-after.png) |

## Rejected

- **The line runs to the hydrophone at the track's ends only.** It fixes the spokes mid-track and keeps the one at the end, and puts the label where the animals are least likely to be.
- **The label moves to the last sighting with no tie.** The track then ends at the sighting and the bout's ring floats beside it with nothing to say how the two relate. The tie says that the animals were last heard further on.
- **Bending the line mid-track to touch a range it would miss.** It applied to 14 cases in a year, across all kinds of area, and a line that bends toward a hydrophone says the animals went there.
- **A dashed tie.** A dash reads as the edge of a ring or a boundary, which the rings already are; dots read as a path without being the line.
- **The browser draws the tie straight.** It has no water mask (111), and a straight tie would cross land.

## Consequences

- Segments' ids and which reports join do not change. The labelled days (`src/track-labels.test.ts`) score exactly as before, and a build's segments on 2026-11-08, 2026-11-19, 2026-11-20 and 2026-11-27, re-derived from production's rows, are the same ids as production's. The twins fixtures hold no `segment`, `area_m` or `tie`, since the day writer adds them, so they are unchanged.
- The day file grows by `area_m` on each bout (about 14 bytes) and `tie` on a bout that ends or begins a track with a sighting outside its range (about 100 bytes), and shrinks where a `leg` to or from a bout is no longer written.
- Measured on the 60 days from 2 October to 29 November 2026 (production's day files, with each day's `segment`, `leg` and the new fields rewritten by this branch's build step on the fixture water mask): 30 of the days have a bout, 76 bouts in all, and 8 ties. Against the same days drawn as before (every bout a point) the files are 0.35% smaller in all, 3,301,631 bytes against 3,313,120, because a bout's own `leg` is no longer written. A day with a bout and no tie grows by about 25 to 35 bytes (`area_m`, 14 bytes a bout, less the legs not written), a day with a tie by about 75 (2026-11-17 by 77, 2026-11-10 by 72); the largest change is a shrinking, 4,309 bytes on 2026-11-04, where hops to and from bouts each carried a routed leg of a few kilometres. The heaviest day for bouts, 2026-11-27 (eight, in four tracks), shrinks by 1,166.
- An old tab reading a new file draws the old line through bouts; a hop from a bout to the sighting that followed it, whose `leg` now starts at the sighting before the bout, is straight, and a bout's own leg is gone, so those hops may cross land until the tab reloads. A new tab reading an old file finds no `area_m`, so draws every report as a point, as before.
- Checked on 3,300 water points 6.5 to 15 km from the eleven hydrophones' centres (300 each, seeded; `src/sea-distance.test.ts` runs 30 each): 3,242 get a tie and 58 (1.8%) none; none enters its range before its end and none ends on land. 86 of the 3,242 ties (2.7%; 112 of 84,115 hops) have a hop that the plain mask's own check (`straightLineInWater`) says crosses a land cell. On the 60 days' real files, 2 of 6,192 hops of the 84 legs do, each by less than the 20 m the check was sampled at (a clipped corner of a shore cell), and none of the 127 hops of the 6 ties and 2 start ties, so what a leg or a tie can do is clip a shore cell, as legs always could, not cross land.
- Reading "the last report" as a bout's start and end (`tieAreas`) changed no tie on the 60 days: of 8 ties, 6 are at a track's end and 2 at its start, as before, the start ones now written as `tie_start`.
- A kind of report that is heard, not seen (`salish-2rki.7`), joins by adding to `areaRadiusM`, and must also be given a ring: a tie ends at the edge of the circle of `area_m`, but the ring the map draws comes from `uncertaintyRadius` in `src/style.ts` and the stretch file's `hearing_range_m`, and a new kind of area would otherwise get a tie ending at a ring nobody draws. The two were left apart here; write them together there.
- The preview cards (`infra/lib/card-renderer/caption.ts`) draw a track as the map does: through the sightings only, along the published legs, with the tie dotted and quieter than the line, and the head mark at the tie's end. The renderer's bundle cannot import `src/segments.ts` (it needs turf and the map's modules), so `caption.ts` repeats the few rules (which report is a sighting, which bout is at which end, when a published tie still joins), and [`test/track-drawing.json`](../../test/track-drawing.json) holds the cases both `src/areas.test.ts` and `caption.test.ts` run so that the two cannot part unnoticed. Before, a card drew through every bout and straight to and from it.
- A report's card focusing the track's head (the day list's segment card) selects the head as the map draws it: the head mark at the tie's end, or the last sighting, not the bout at the hydrophone.
- Every day file is rewritten once when this ships, as when 111 and 113 shipped.
- The profile maps still draw a straight line through every report; they are not changed here.
