# 126 — A bout is an area the animals were in, not a point a track's line runs to

**Status:** accepted · **Amended by:** [134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md) (no fork or meet starts or ends at a bout; ties per branch; not yet built) · **Decided:** 2026-11-30, by Peter, from mockups on the live site; amended 2026-12-01, by Peter (a gap in the line, which mark an action means, the half-hour ring) · **Work:** bd `salish-2rki.8` (epic `salish-2rki`; the bug it settles is `salish-2rki.6`) · **Amends:** [113](113-a-leg-that-crosses-land-is-drawn-along-the-water.md) (what a `leg` joins), [111](111-the-build-decides-a-days-travel-segments-and-the-day-file-carries-them.md) (the day file's rows may carry `area_m`, `tie`, `tie_start` and `gap`), [029](029-map-symbology.md) (where a track's label sits, and the tie) · **Relates:** [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md) (the join rule, unchanged), [077](077-a-ring-shows-where-the-animal-may-have-been.md) (the ring), [114](114-a-routed-leg-is-drawn-as-a-smooth-curve-off-the-shore.md) (a routed leg is smooth), [125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md) (a hydrophone's day is one mark) · **Research:** [joining and drawing tracks when reports are areas](../research/joining-and-drawing-tracks-when-reports-are-areas.md)

*Amended 2026-12-01 ([128](128-a-report-that-only-repeats-what-an-orcasound-hydrophone-heard-leaves-its-tracks-line.md)):* a track's line runs through its sightings, and a sighting is now a report that is neither an area nor a *relayed report*, one whose text says the animals were heard on one of Orcasound's hydrophones and gives no position of its own (the build marks it `relays`). A relayed report is not a vertex of the line and no arrow runs to or from it, and it is not an area either: it has no range, no tie and no gap, it is not the track's last report for where a bout ends it, and the label and the half-hour ring follow the reports that remain. It stays in the track for the join, the label and the cards. Where this record says the report kind of `salish-2rki.7` is added to `areaRadiusM`, it is not: that report is no area, because its point is a guess a median 4 km from the hydrophone and a range round it would claim too much.

## What is in force

A report is a point or an area; a bout is an area. A track's line runs through its sightings only, and a bout stays in the track for the join, the label and the cards. A dotted tie runs on from the last sighting to the edge of the range of the bout at the track's end (and from the edge of the range of the bout at its start to the first sighting) where the sighting is outside the range; the track's label sits at the end of the tie at the end. Where a bout between two sightings contradicts the route between them, the line has a gap. The half-hour ring of a track whose latest report is a bout is the range grown by the swim since, labelled "heard here, now within 8 km". One rule says which mark of a report an action means. The details follow; the pictures show them.

## Context

A track's line ran through every report's point, an Orcasound bout's included. A bout is placed at its hydrophone, but what it says is that the animals were somewhere within the hydrophone's hearing range, 6 km (077). The line therefore ran out to the hydrophone and back (`salish-2rki.6`, 2026-11-19 at Andrews Bay), and between two bouts that overlap it drew an arrow along a line that says nothing about where anything went (2026-11-27). The research measured that near a bout the animals are spread through the range, not gathered at the hydrophone, and that leaving areas out of the line's vertices costs nothing in how well the line fills in between sightings.

~~A second kind of report is coming whose text says the animals were heard on a hydrophone (`salish-2rki.7`): it is placed at the hydrophone and means the same.~~ (Decision 128 found that such a report is not placed at the hydrophone, a median 4 km from it, and is not an area.)

## Decision

Agreed 2026-11-30 unless marked 2026-12-01.

**A report is a point or an area.** An area is a report whose position is a range the animals were somewhere in. Today the only areas are Orcasound bouts, whose range is their hydrophone's hearing range, which is the bout's `accuracy`. The build marks each area on the day file's row as `area_m`, the range's radius in metres, from one function, `areaRadiusM` in [`src/segments.ts`](../../src/segments.ts); the report kind of `salish-2rki.7` is added there. The browser reads `area_m`; it does not decide what an area is. A report without it, and any report in a file written before this, is a point.

**1. A track's line runs through its sightings only, in time order.** A sighting is a report that is not an area. A bout stays in its track: the join rule uses it as before (segment ids and which reports join do not change), and the track's label and cards count it ("Seen 7× over 6h" is unchanged). It is drawn as its dot and the hydrophone's ring, as any bout is. A track with fewer than two sightings has no line and no tie; it shows as its dots and rings.

**2. A tie runs on from the last sighting to the edge of the range of the bout at the track's end.** Which bout is at which end follows from when bouts begin and end (`tieAreas` in [`src/segments.ts`](../../src/segments.ts), which the build and the browser both ask). A bout's `observed_at` is its start and `observed_until` its end. A bout is at the track's end if it ends after the last sighting starts, and at its start if it starts before the first sighting does; one long bout can be both (18:00 to 22:00, with sightings at 18:30, 20:00 and 21:20, is at both ends). Among several at the end, the one that ends latest has the tie (the later id deciding a tie); at the start, the one that starts earliest. Where the last sighting is outside the end bout's range, a tie runs from it to the nearest point of the range's edge, written on the bout as `tie`; at the start, from the edge to the first sighting, written as `tie_start`. If the sighting is inside the range, there is no tie.

**3. The label, and the head dot, sit at the end of what is drawn** (2026-12-01: the label stays at a tie's end). At the end of the tie at the track's end if there is one, otherwise at the last sighting, though the latest report is a bout. A tie at the start moves nothing. The head dot at a tie's end stands for the bout that ends the track, so a click opens that bout's card; the bout's own dot stays on the hydrophone.

**4. A tie is routed by sea as a leg is (113, 114), with a leg's limits, and its end is on water.** The build rounds the points it tries to the 5 decimals the day file holds, keeps those in water, and for each draws the route as a leg is drawn (smooth and off the shore, in the mask it was chosen in). It keeps a route only if it does not go inside the range before its end and is no more than a quarter and 200 m longer than the plain route by sea to that point; where the drawn route is refused, the plain route by sea is tried, and kept if it stays outside the range, in water, with its rounded hops clear. The shortest wins. The points tried are the range's nearest and 72 more at every 5 degrees. Where none qualifies, or the sighting is outside the water mask, there is no tie and the label sits on the last sighting. A leg or a tie is not proved never to cross land: the check that routes it can clip a shore cell (see the consequences for how often).

**5. The tie's look:** round dots, 1.75 px, in the track's slate at 60% where the line is 85%, no casing and no arrowhead. The tie is quieter than the line it extends, which is what a hedge must be ([style guide](../style-guide.md)).

**6. `leg` now joins sightings, and a line that contradicts a bout is a gap** (2026-12-01). A sighting's `leg` is the route from the sighting before it, skipping any bout between them; a bout has none. Each of two sightings either side of a bout joined the track within 20 km by sea of it, so the route between them is searched out to the sum of the limits of the hops it replaces (20 km for each report it stands for): otherwise a pair either side of San Juan Island that both join through Orcasound Lab's bout would get no route and a straight line over the island. That line is drawn only if its route (the leg, or the straight line where there is none) passes through the hearing range of each bout it skips; otherwise there is no line between the two sightings. The day file says so on the later sighting as `gap: true`, because an absent `leg` already means a straight hop and a gap needs a mark of its own. The track's line is then in two pieces; a sighting left alone between two gaps is a dot; a track of gaps only has no line at all (no empty feature is published); there is no arrow on a gap; the card draws the same pieces; the label, the counts and the join are unaffected. Why: a bout says the animals were within its range at that time, and a line that never comes within the range says they were somewhere else. An example, 2026-11-10: the sightings at 16:59 (-122.4217, 47.8686) and 17:48 (-122.4317, 47.8101) with a Sunset Bay bout at 17:09 between them, the line passing 6.5 km from the hydrophone, 0.5 km beyond its range. The line's pieces and the arrows are worked out together from one list of hops (`travelParts` in `src/segments.ts`), so that they cannot index different lists; they once did, and a gap that left one sighting alone made the arrows throw.

**7. The half-hour ring where the latest report is an area** (2026-12-01). The animals were somewhere in the range when the bout ended, so each of the two rings (now, and half an hour on) is the range grown by how far they could have swum since: centred on the area's centre (the hydrophone), its radius the range's plus the species' speed times the time since the bout ended (`observed_until`, else `observed_at`; a bout still being heard has no age yet, and the ring is the range as it is). "Latest" is the area at the track's end, by the rule of 2. This holds with a tie, without one, and for a track of fewer than two sightings. The six-hour cutoff and the fading are counted from the bout's end. The inner ring is labelled "heard here, now within 8 km", the radius in whole kilometres rounded up, so that "within" stays true (6.4 km reads 7, exactly 8.0 reads 8); a ring's radius is an estimate to a kilometre at best, so a decimal would claim more than is known. The outer keeps "in 30min". A track whose latest report is a sighting is exactly as before: its ring is round the last sighting, labelled "now at 6.6km/h", for a track of two or more reports, a bout and one sighting included (a one-report track has none), and it is not clamped: for a time before its last sighting the rings have no size, as they always had.

**8. Which mark an action means** (2026-12-01). A report that is the head of a track tied to a bout's range has two marks, its own dot at the hydrophone and the head at the tie's end. The rule, in one place (`selectsHead` and `markFor` in [`src/obs-map.ts`](../../src/obs-map.ts)): an action on the track or its label means the head, an action on the report itself, its dot or its own card in the list, means its dot. So a press on the head mark, and the day list's track card, select the head and bring the map to the tie's end; a press on the bout's own dot, and focusing the bout from its own card, select that dot and bring the map to the hydrophone. A link, Back and Forward, a reload and a change of day name a report and no mark, so they mean the head, whether the data arrives before or after they are read; a press that named a mark means it only until the focused report changes. A report focused by name is resolved again whenever the data changes where its head is, so a tie that arrives after the focus moves the selection to the head. The mark is not kept in the address: a reload after a press on the bout's own dot comes back on the head.

**9. A tab's own sighting.** A signed-in tab's sighting that the build has not yet published joins a track as it does today (111). If it falls after the last sighting, the bout's published tie no longer starts at the track's last sighting (or the bout is no longer at its end), so the tie is dropped, not redrawn straight, since a straight line would cross land the browser cannot see; the line runs from the previous sighting to it, straight. The next build, at most five minutes later, publishes the new tie.

**10. One track that cannot be drawn does not stop the day.** The map draws each track's dots, line, tie, arrows and rings apart; one that throws is reported once (the repo's error report) and left out, and the rest of the day's map still updates. A given track is reported once until new data arrives, however many of its draws fail, the minute clock's redraws of the rings included.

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

**The half-hour ring, same track, 18 minutes after the bout ended** (`?d=2026-11-08&t=14:15`), labelled "heard here, now within 8 km" (the inner ring) and "in 30min". The range grown by the swim since: an 8.0 km "now" ring (6 km plus 18 minutes at 6.6 km/h) and an 11.3 km one half an hour on, centred on the hydrophone. Before, the rings were centred on the tie's end, which was as far as the last drawn point.

| before | after |
|---|---|
| ![](images/126-1108-ring-before.png) | ![](images/126-1108-ring-after.png) |

**The humpback at Andrews Bay, 2026-11-19** (`salish-2rki.6`). Two bouts and the zig-zag to the hydrophone are gone from the line, which now runs through the ten sightings. The last sighting is inside the range, so there is no tie and the label sits on it (at this zoom the J pod's label has the room; the humpback's shows when zoomed in a level). Its ring (`?t=23:15`, 5 minutes after the last bout ended) is the range, 6.4 km "now" and 8.9 km half an hour on, centred on the hydrophone; before it was centred on the last sighting, six hours old, and sized by the bout's age alone.

| before | after |
|---|---|
| ![](images/126-1119-andrews-bay-before.png) | ![](images/126-1119-andrews-bay-after.png) |

| before | after |
|---|---|
| ![](images/126-1119-ring-before.png) | ![](images/126-1119-ring-after.png) |

**A track of bouts only, 2026-11-27** (Orcasound Lab, four bouts; `?t=08:30`, 23 minutes after the last ended). It had no ring before; it has the range grown to 8.6 km and, half an hour on, 12.0 km.

| before | after |
|---|---|
| ![](images/126-1127-bouts-only-ring-before.png) | ![](images/126-1127-bouts-only-ring-after.png) |

**Overlapping bouts, and a humpback seen once, 2026-11-27.** The four bouts at Orcasound Lab and Andrews Bay are four dots and their rings, with no arrow between them; the single sighting off Oak Bay, which had a line to the bout 16 km north, has none.

| before | after |
|---|---|
| ![](images/126-1127-overlapping-bouts-before.png) | ![](images/126-1127-overlapping-bouts-after.png) |

## Rejected

- **The line runs to the hydrophone at the track's ends only.** It fixes the spokes mid-track and keeps the one at the end, and puts the label where the animals are least likely to be.
- **The label moves to the last sighting with the tie running on from it** (2026-12-01). It puts the label where the animals were last seen, not where the latest report says they were heard, and leaves a tie that points at nothing.
- **Bending the line mid-track to touch a range it would miss.** It applied to 14 cases in a year, across all kinds of area, and a line that bends toward a hydrophone says the animals went there.
- **For a gap (2026-12-01): routing the line through the range**, which would draw a path nobody claimed the animals took (it can be 10 km longer than any route); **and leaving the line that contradicts the bout**, which is the picture this record exists to remove.
- **For the ring (2026-12-01): leaving it centred on the last drawn point**, which can be a sighting hours older than the bout and gives a ring smaller than what is known; **and drawing none**, which hides what is most useful about a track heard a few minutes ago.
- **A dashed tie.** A dash reads as the edge of a ring or a boundary, which the rings already are; dots read as a path without being the line.
- **The browser draws the tie straight.** It has no water mask (111), and a straight tie would cross land.
- **A mark in the address** (`?o=<id>~head` or a second parameter) to keep which mark was pressed, for a distinction that matters only to a bout that is a tied head.

## Consequences

- Segments' ids and which reports join do not change. The labelled days (`src/track-labels.test.ts`) score exactly as before, and a build's segments on 2026-11-08, 2026-11-19, 2026-11-20 and 2026-11-27, re-derived from production's rows, are the same ids as production's. The twins fixtures hold no `segment`, `area_m` or `tie`, since the day writer adds them, so they are unchanged.
- The day file grows by `area_m` on each bout (about 14 bytes), `tie` or `tie_start` on a bout that ends or begins a track with a sighting outside its range (about 100 bytes), and `gap: true` on a sighting after a gap (12 bytes), and shrinks where a `leg` to or from a bout is no longer written.
- Measured on the 60 days from 2 October to 29 November 2026 (production's day files, with each day's `segment`, `leg` and the new fields rewritten by this branch's build step on the fixture water mask): 30 of the days have a bout, 76 bouts in all; 6 ties at a track's end, 2 at its start, and 1 gap (above). Against the same days drawn as before (every bout a point) the files are 0.35% smaller in all, 3,301,655 bytes against 3,313,120, because a bout's own `leg` is no longer written. The change in a day is 0 for the median, at most 83 bytes larger and at most 4,308 smaller (2026-11-04, where hops to and from bouts each carried a routed leg of a few kilometres); the heaviest day for bouts, 2026-11-27 (eight, in four tracks), shrinks by 1,166.
- An old tab reading a new file draws the old line through bouts; a hop from a bout to the sighting that followed it, whose `leg` now starts at the sighting before the bout, is straight, and a bout's own leg is gone, so those hops may cross land until the tab reloads. It knows nothing of `gap` either, so where there is a gap it draws a straight hop, which can contradict the bout, until it reloads. A new tab reading an old file draws a straight hop where an old file's `leg` did not start at the sighting before. A new tab reading an old file finds no `area_m`, so draws every report as a point, as before; its rings are then centred on the last sighting as before.
- Checked on 3,300 water points 6.5 to 15 km from the eleven hydrophones' centres (300 each, seeded; `src/sea-distance.test.ts` runs 30 each): 3,243 get a tie and 57 (1.7%) none (before the plain-route fallback, 3,242 and 58); none enters its range before its end and none ends on land. 86 of the 3,243 ties (2.7%; 112 of 82,664 hops) have a hop that the plain mask's own check (`straightLineInWater`) says crosses a land cell. On the 60 days' real files, 2 of 6,192 hops of the 84 legs do, each by less than the 20 m the check was sampled at (a clipped corner of a shore cell), and none of the 127 hops of the 6 ties and 2 start ties, so what a leg or a tie can do is clip a shore cell, as legs always could, not cross land.
- Reading "the last report" as a bout's start and end (`tieAreas`) changed no tie on the 60 days: of 8 ties, 6 are at a track's end and 2 at its start, as before, the start ones now written as `tie_start`.
- *(Superseded by 128: a relayed report, one that only repeats what an Orcasound hydrophone heard, is not an area. A bout is heard and is.)* A kind of report that is heard, not seen (`salish-2rki.7`), was to join by adding to `areaRadiusM`, and would also need a ring: a tie ends at the edge of the circle of `area_m`, but the ring the map draws comes from `uncertaintyRadius` in `src/style.ts` and the stretch file's `hearing_range_m`, and a new kind of area would otherwise get a tie ending at a ring nobody draws. The two were left apart here; write them together there.
- The preview cards (`infra/lib/card-renderer/caption.ts`) draw a track as the map does: through the sightings only, along the published legs, with the tie dotted and quieter than the line, the same gap, and the head mark at the tie's end, kept or dropped by its own position and not its bout's; the caption counts reports, not marks. The renderer's bundle cannot import `src/segments.ts` (it needs turf and the map's modules), so `caption.ts` repeats the few rules (which report is a sighting, which bout is at which end, when a published tie still joins), and [`test/track-drawing.json`](../../test/track-drawing.json) holds the cases both `src/areas.test.ts` and `caption.test.ts` run so that the two cannot part unnoticed. Before, a card drew through every bout and straight to and from it.
- Every day file is rewritten once when this ships, as when 111 and 113 shipped.
- The profile maps still draw a straight line through every report; they are not changed here.

## Known limits

- A card's path length and net distance (`segmentMovement` in `src/segments.ts`) still sum every report: the hop across a gap and the hops to and from bouts are counted, though the map draws no line there. It is not agreed behaviour and was left as it was.
- A tie or a leg can clip a shore cell (above), and the label of the half-hour ring wraps over two lines at the map's label width.
