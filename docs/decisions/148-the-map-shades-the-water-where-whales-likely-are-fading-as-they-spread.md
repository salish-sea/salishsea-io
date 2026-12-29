# 148 — The map shades the water where whales likely are, fading as the chance spreads out

**Status:** accepted, amended 2026-12-26 (the shade as first built; see "Amended" below) · **Decided:** 2026-12-24, by Peter, from a mockup on the real map · **Work:** bd `salish-zwdo` (the design pass), the forecast in `salish-2adm` · **Builds on:** [146](146-the-sidebar-opens-with-what-is-happening-now.md) (the "Now" list, which left the shading open), [147](147-a-forecast-of-where-a-group-may-be-next-is-built-now-and-scored-against-the-next-report.md) (the forecast it draws) · **Replaces, once built:** the "now" and "in 30min" rings of [077](077-a-ring-shows-where-the-animal-may-have-been.md) and [126](126-a-bout-is-an-area-the-animals-were-in-not-a-point-a-tracks-line-runs-to.md)

## Context

The "Now" list says in words where whales likely still are. The map said it with two rings around a track's latest report: where the group may be now, and in half an hour. Scored against where each track's next report was, 10 to 90 minutes later, the "now" ring held it 57% of the time, and 29% under 10 minutes ([forecast scores](../research/forecast-scores.md), PR [#1085](https://github.com/salish-sea/salishsea-io/pull/1085)). The ring starts at the report's point with no width, though a report is good only to about 1.5 km ([124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md)), and it is drawn across land.

A mockup on 22 December's real reports drew the water shaded in two ways:

- **Fading:** red on the water, strongest where the chance of the whales being there is most concentrated, paling as the group may have spread.
- **Outlines:** lines around the water that holds the group half the time, 8 times in 10 and 9 times in 10, lightly filled.

![Puget Sound at 3:30, 3:50, 4:15 and 4:40 PM on 22 December: the shade around J pod and the Admiralty Inlet group spreads and pales](../images/shaded-water-fading.png)

## Decision

**The map shades the water where whales likely are, fading as the chance spreads out** (Peter: "fading"). The shading follows the water, not a circle, so it wraps around islands and doesn't cross land.

**How strong it is at a place is the chance of the whales being there per square kilometre,** not which share of the chance the place falls in. A group last reported long ago has spread over more water, so its shade is paler. Shading by share would get time backwards: the middle of an old group's water is still the likeliest part of it, so it would look as strong as a fresh report. Where the chance is spread evenly, as over a hydrophone's hearing range, a share gives every cell the same value, which says nothing.

**The numbers come from the forecast of [147](147-a-forecast-of-where-a-group-may-be-next-is-built-now-and-scored-against-the-next-report.md).** Peter agreed the same day that the forecast is a file of its own, which the build rewrites, holding the chance per square kilometre in each 500 m cell of water, with one forecast for each branch of a track that splits; the browser only draws it. The file's shape is recorded separately, from `salish-2adm`. Until the forecast exists, the map keeps its rings.

**The shade fades to nothing at its edge,** with no line around it, and the map smooths the cells as it draws them. The land is drawn over the shade, so the coastline stays crisp whatever the size of the cells.

**Groups the "Now" list names are the groups shaded, and they fade together,** so the map and the list can't disagree.

**Where two shades overlap, the stronger is drawn, not their sum.** Two lines that overlap are often the same animals reported twice, such as a group heard at both Andrews Bay and Orcasound Lab, and a sum would count them twice. The two branches of a track that splits are each shaded by their own latest report, so a branch not reported for an hour isn't kept strong by a fresh one.

## Amended (2026-12-26): the shade as first built, with the rings kept for now

The shade is built (bd `salish-zwdo.1`) in two changes. The first adds it and keeps the rings; the second removes the rings, once the shade has been looked at against production's real forecasts and a failed forecasts task raises an alert (bd `salish-2adm.10`), because after that a failed task leaves nothing on the map. Four of the items left open under "Not decided" are settled by the first change, and one is settled only for now.

- **A link to a past moment has no shade.** The forecasts file says where groups may be now ([149](149-the-forecast-is-a-file-of-its-own-holding-chance-per-square-kilometre-at-set-times-after-the-last-report.md)).
- **A group is shaded for as long as the "Now" list names it, and its shade weakens to nothing over the line's last ten minutes.** The list drops a line 15 to 75 minutes after its last report and the forecast runs to 90, so without that the shade would blink out at whatever strength it had. Where a group's line is shared with a hydrophone's detections, the forecast drawn is that of whichever was reported later, as 149 says.
- **A hydrophone's detections are shaded,** from the forecast 149 makes for each hydrophone and species.
- **A sighting the build has not yet published gets no shade, and a group it joins loses its shade until the forecasts catch up,** a few minutes at most. ~~The plan keeps a circle for it.~~ A forecast made before that sighting would be drawn around the group's earlier position, away from the new dot, and a circle kept for this one case would be a second way of saying where a group may be that nothing scores. While the rings stay, a track's ring is still drawn.
- **For now: the colour, the greatest strength, the curve and the ten minutes are the first values tried, not yet agreed by Peter.** The colour is the mockup's red at an opacity of at most 0.55; a cell's strength is the square root of its chance per square kilometre over the value the file names as full (0.13). In straight proportion the shade was much fainter than the mockup. They are named constants in `src/shade.ts`.

How it is drawn, which the decision left to the building:

- **The browser makes one picture of all the groups, a pixel for each cell of the forecast's grid, and the map draws it below the basemap's tidal flats and land.** Below the flats, because red over their tan made a rust-coloured rim round every shore.
- **The picture's rows are spaced by the map's projection, not by latitude,** since the map stretches a picture evenly between its corners; over two degrees of latitude the difference is about a kilometre.
- **The lines the list shows and the lines the map shades are the same, made once a minute,** so the two cannot disagree for the length of a timer.

What the first pictures of real days showed, for Peter to judge ([the style guide's section](../style-guide.md#the-shade-on-the-water-decision-148)): a fresh group reads clearly as red; a group reported half an hour or more ago, and a hydrophone's wide shade, are a pale mauve-grey over deep water that is hard to read as red; at the scale of the whole Salish Sea the shade is barely visible.

## Rejected

- **Outlines at fixed shares (50, 80 and 90 in 100).** They are busier, most of all where two hydrophones' ranges overlap, and a line labelled nine in ten claims more than the forecasts measured: the mockup's own model, whose line was meant to hold the next report nine times in ten, held it 78% of the time.

## Not decided

- **The colour and the greatest strength.** The mockup used red; red was found acceptable earlier in the design pass. A shade over the water must not hide the depth bands or the tracks.
- **How long after the last report a group is shaded,** which follows from the forecast's scores (147).
- **What a hydrophone's line in the "Now" list shows when its detections belong to no track.** The forecast is made for tracks, and detections don't join tracks yet ([125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md)). The mockup shaded the hearing range grown at swimming speed; whether the forecast covers such detections too is for its file's design.
- **What a link to a past moment (`?d=…&t=…`) shows.** The file holds the forecast as of the latest build, so it says nothing about an earlier moment. Showing no shade there is the simple answer.
- **What a signed-in visitor's own sighting shows before the build publishes it.** It has no forecast yet. The plan keeps a circle for it.

## Consequences

- **Amended 2026-12-26: the rings go in a second change, after the shade** (above). When the shading is built, the rings' code in `imputedPositions` (`src/segments.ts`) and their labels ("now at 6.8km/h", "in 30min") go, and the style guide gets a section for the shade.
- The mockup's scripts are on the local branch `shade-mockup`, in `prototype/`; its model (a bell over distance by water, whose nine-in-ten radius is the report's own radius plus swimming speed times the time since) is one of those 147's scoring measures.
