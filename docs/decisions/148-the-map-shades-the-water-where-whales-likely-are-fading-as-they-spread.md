# 148 — The map shades the water where whales likely are, fading as the chance spreads out

**Status:** accepted · **Decided:** 2026-12-24, by Peter, from a mockup on the real map · **Work:** bd `salish-zwdo` (the design pass), the forecast in `salish-2adm` · **Builds on:** [146](146-the-sidebar-opens-with-what-is-happening-now.md) (the "Now" list, which left the shading open), [147](147-a-forecast-of-where-a-group-may-be-next-is-built-now-and-scored-against-the-next-report.md) (the forecast it draws) · **Replaces, once built:** the "now" and "in 30min" rings of [077](077-a-ring-shows-where-the-animal-may-have-been.md) and [126](126-a-bout-is-an-area-the-animals-were-in-not-a-point-a-tracks-line-runs-to.md)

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

## Rejected

- **Outlines at fixed shares (50, 80 and 90 in 100).** They are busier, most of all where two hydrophones' ranges overlap, and a line labelled nine in ten claims more than the forecasts measured: the mockup's own model, whose line was meant to hold the next report nine times in ten, held it 78% of the time.

## Not decided

- **The colour and the greatest strength.** The mockup used red; red was found acceptable earlier in the design pass. A shade over the water must not hide the depth bands or the tracks.
- **How long after the last report a group is shaded,** which follows from the forecast's scores (147).
- **What a hydrophone's line in the "Now" list shows when its detections belong to no track.** The forecast is made for tracks, and detections don't join tracks yet ([125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md)). The mockup shaded the hearing range grown at swimming speed; whether the forecast covers such detections too is for its file's design.
- **What a link to a past moment (`?d=…&t=…`) shows.** The file holds the forecast as of the latest build, so it says nothing about an earlier moment. Showing no shade there is the simple answer.
- **What a signed-in visitor's own sighting shows before the build publishes it.** It has no forecast yet. The plan keeps a circle for it.

## Consequences

- When the shading is built, the rings' code in `imputedPositions` (`src/segments.ts`) and their labels ("now at 6.8km/h", "in 30min") go, and the style guide gets a section for the shade.
- The mockup's scripts are on the local branch `shade-mockup`, in `prototype/`; its model (a bell over distance by water, whose nine-in-ten radius is the report's own radius plus swimming speed times the time since) is one of those 147's scoring measures.
