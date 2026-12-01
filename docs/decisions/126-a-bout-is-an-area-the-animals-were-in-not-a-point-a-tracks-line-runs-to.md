# 126 — A bout is an area the animals were in, not a point a track's line runs to

**Status:** accepted · **Decided:** 2026-11-30, by Peter, from mockups on the live site · **Work:** bd `salish-2rki.8` (epic `salish-2rki`; the bug it settles is `salish-2rki.6`) · **Amends:** [113](113-a-leg-that-crosses-land-is-drawn-along-the-water.md) (what a `leg` joins), [111](111-the-build-decides-a-days-travel-segments-and-the-day-file-carries-them.md) (the day file's rows may carry `area_m` and `tie`), [029](029-map-symbology.md) (where a track's label sits, and the tie) · **Relates:** [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md) (the join rule, unchanged), [077](077-a-ring-shows-where-the-animal-may-have-been.md) (the ring), [114](114-a-routed-leg-is-drawn-as-a-smooth-curve-off-the-shore.md) (a routed leg is smooth), [125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md) (a hydrophone's day is one mark) · **Research:** [joining and drawing tracks when reports are areas](../research/joining-and-drawing-tracks-when-reports-are-areas.md)

## Context

A track's line ran through every report's point, an Orcasound bout's included. A bout is placed at its hydrophone, but what it says is that the animals were somewhere within the hydrophone's hearing range, 6 km (077). The line therefore ran out to the hydrophone and back (`salish-2rki.6`, 2026-11-19 at Andrews Bay), and between two bouts that overlap it drew an arrow along a line that says nothing about where anything went (2026-11-27). The research measured that near a bout the animals are spread through the range, not gathered at the hydrophone, and that leaving areas out of the line's vertices costs nothing in how well the line fills in between sightings.

A second kind of report is coming whose text says the animals were heard on a hydrophone (`salish-2rki.7`): it is placed at the hydrophone and means the same.

## Decision

**A report is a point or an area.** An area is a report whose position is a range the animals were somewhere in. Today the only areas are Orcasound bouts, whose range is their hydrophone's hearing range, which is the bout's `accuracy`. The build marks each area on the day file's row as `area_m`, the range's radius in metres, from one function, `areaRadiusM` in [`src/segments.ts`](../../src/segments.ts); the report kind of `salish-2rki.7` is added there, and nothing else changes. The browser reads `area_m`; it does not decide what an area is. A report without it, and any report in a file written before this, is a point.

**1. A track's line runs through its sightings only, in time order.** A sighting is a report that is not an area. A bout stays in its track: the join rule uses it as before (segment ids and which reports join do not change), and the track's label and cards count it ("Seen 7× over 6h" is unchanged). It is drawn as its dot and the hydrophone's ring, as any bout is.

**2. A tie runs on from the last sighting to the edge of the latest bout's range.** Where the track's last report is a bout and its last sighting is outside that bout's range, a dotted tie runs from the sighting to the nearest point of the range's edge. The same at the start: where the first report is a bout and the first sighting is outside its range, a tie runs from the nearest point of the range's edge to the sighting. If the sighting is inside the range, there is no tie. Only the track's first and last report matter: a track ending in two bouts at different hydrophones is tied to the later one's range.

**3. The label, and the head dot, sit at the end of what is drawn.** At the tie's end if there is one, otherwise at the last sighting, though the latest report is a bout. The head dot there is the one report's, the latest bout's, so a click opens its card; the bout's own dot stays on the hydrophone.

**4. A track with fewer than two sightings has no line and no tie.** It shows as its dots and rings, and its label sits on its last sighting, or on its latest bout if it has no sighting.

**5. A tie is routed by sea, as a leg is (113, 114), so it never crosses land, and its end is on water.** The build looks among the range's nearest point and 72 more around its edge, in water, and takes the one with the shortest route by sea from the sighting, within the join's 20 km. It writes the route, smoothed as a leg is, on the bout as `tie`, `[[lon, lat], …]` in the direction it is drawn at the end of a track and from the edge to the sighting at the start. Where no point of the edge is within reach by sea, or the sighting is outside the water mask, there is no tie and the label sits on the last sighting.

**6. The tie's look:** round dots, 1.75 px, in the track's slate at 60% where the line is 85%, no casing and no arrowhead. The tie is quieter than the line it extends, which is what a hedge must be ([style guide](../style-guide.md)).

**`leg` now joins sightings.** A sighting's `leg` is the route from the sighting before it, skipping any bout between them. A bout has no `leg`. Where a bout sits between two sightings, the leg is the route from the one before to the one after.

**The half-hour ring is not redesigned.** It is still drawn for a track of at least two sightings, still from the latest report's time, and now centred on the end of what is drawn (the tie's end, else the last sighting). For a track whose last report is a bout, that makes the ring older than the sighting it is centred on would make it, which says the animals have had longer to move from that sighting; it reads as it should when there is a tie (the ring grows from where the label is) and as a wider and fainter one when there is not.

**A tab's own sighting.** A signed-in tab's sighting that the build has not yet published joins a track as it does today (111). If it falls after the bout, or between the last sighting and the bout, the bout's published tie no longer starts at the track's last sighting or is no longer the last report, so the tie is dropped, not redrawn straight, since a straight line would cross land the browser cannot see; the line runs from the previous sighting to it, straight. The next build, at most five minutes later, publishes the new tie.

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
- A kind of report that is heard, not seen, joins by adding to `areaRadiusM`.
- Every day file is rewritten once when this ships, as when 111 and 113 shipped.
- The profile maps still draw a straight line through every report; they are not changed here.
