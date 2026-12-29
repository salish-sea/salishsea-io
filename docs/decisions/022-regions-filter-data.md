# 022 — Regions filter the data, and the map outside them is shaded

**Status:** accepted (amended by [134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md): a region selects whole groups, sections 2 and 4; and 2026-12-29: the Salish Sea is an outline, sections 2 and 5)
**Date:** 2026-07-31
**Issue:** bd `salish-yfd`, GitHub [#16](https://github.com/salish-sea/salishsea-io/issues/16)
**Follows:** [021](021-calendar-date-picker.md) (which added the calendar and the `occurrence_days` view this amends)

*Amended 2026-10-12 ([056](056-the-logged-out-read-path-is-built-as-static-files.md), [061](061-ingest-and-derivation-move-into-the-build.md)):* the rule stands: a region filters the map, the list and the calendar alike. Postgres no longer does the filtering. The read-path build writes each month's day counts once per region, from the boxes in `src/constants.ts`, and the map and the list filter a day's file by the active region's box in the browser. The `occurrence_days` function, the PostgREST filter and the query timings below describe the arrangement as it was.

## Problem

The region bubbles added in #352 were pure navigation: clicking one moved the map and changed nothing else. Two things followed.

**Absence read as absence.** Pan past the edge of our ingest coverage and you see empty water. Nothing distinguishes "no whales were reported here" from "we carry no data here at all". For a site whose whole claim is to show how whales use these waters, that is a factual misrepresentation by omission — GitHub #16.

**A region was not a thing you could hold.** Pan away and the framing was gone. There was nothing to share, nothing in the URL, and no way to ask "what happened in Puget Sound" as a question about the data rather than about the viewport.

## Decision

A region is the **scope of the query**. Selecting one filters the occurrences the map draws, the sidebar lists, and the calendar counts; it persists across pan, zoom, day changes and reload; it lives in the URL as `?r=<slug>`; and the map outside it is shaded.

Six choices, in the order they were made.

### 1. The mask means "the region you selected", not "where coverage ends"

One concept, one mask. Picking a region both filters and shades.

*Rejected:* a permanent coverage mask derived from source/taxon extents, with a lighter region outline over it. Truer to #16's framing — coverage really is a property of ingest, not of user choice — but it means two overlapping shaded areas to design, caption and explain. *Also rejected:* shading the intersection of region and coverage, whose meaning shifts depending on which constraint binds, and so can't be captioned at all.

The accepted option has a real cost: with Salish Sea as the default we shade water where we do hold data. That is a lie of a different shape, and the "Everywhere" bubble (6) is what keeps it honest.

### 2. The Salish Sea is an outline; the other regions are lon/lat rectangles

*Amended 2026-12-29, by Peter (bd `salish-7kxr`):* **the Salish Sea region is the outline of the sea and the land that drains to it**, both the filter and the shade. The other regions are still rectangles. What stood in the way in July, "sourcing, licensing, simplification, and a home", is done in the basemap, which publishes the outline with each version from government watersheds ([its decision 036](https://github.com/salish-sea/basemap/blob/87ad6c4da411f0358c2f54955f9898b83cf70cc2/decisions/036-the-salish-seas-basin-is-published-as-one-outline.md)). `scripts/update-basemap.ts` copies it into `src/salish-sea-basin.json`, so the browser and the build read one committed file. Why: the rectangle's edges meant nothing to a reader. It took in Barkley Sound and the open Pacific, and its east side cut through the foothills of the Cascades.

- **What a reader loses from the default view.** Of the 27,371 reports the rectangle held for 2025 and 2026, 1,236 (4.5%) are outside the outline: 713 on outer Vancouver Island (Tofino, Ucluelet, Barkley Sound), 267 around the mouth of the Strait of Juan de Fuca, 241 in outer Washington and 15 at the north end. They show under "Everywhere", and here only when their group has a report inside (section 4). Peter chose the outline knowing this.
- **One test decides who is in** (`areaContains` in `src/extents.ts`): for the map, the list, the hydrophones, the calendar's counts and the day in brief's gaps. The build's steps call it too, rather than repeat it in SQL, so the two can't disagree at the edge.
- **The edge is drawn at every zoom, for every region;** the shade still stops past zoom 9. The rectangle's edges were mostly in open water, but the outline passes places people zoom in on, such as Cape Flattery, where one report is shown and the next is not.
- **Collecting is not changed.** Records other than killer whales are still kept from the rectangle ([036](036-ingest-scope-killer-whales-range-wide.md)), so "Everywhere" holds what this region leaves out. The reverse is a gap: about a third of the outline is outside the rectangle (the Fraser and its lakes east of 122°W, the Cascades' rivers, upper Bute Inlet). It is unshaded, yet only killer whales are kept there, so a seal in Harrison Lake is missing with nothing to say why. Whether to collect there is undecided (bd `salish-5it4`).
- **A tab left open across the release** keeps the rectangle for its map and list while it reads calendar counts made with the outline, until it is reloaded. A circle may be slightly too small; nothing is built for that. The other way round, the first build after the release works everything out again, and until it finishes the new page reads counts made with the rectangle, so a circle may be slightly too big.

~~Every region is a rectangle: reuse the `Extent` constants already in `src/constants.ts`. Exact, predictable, and ships without sourcing geodata.~~

~~*Cost, accepted:* a rectangle shaded over the Salish Sea is crude. It clips Puget Sound's southern end and includes Vancouver Island's interior.~~

*Rejected in July, and since chosen for the Salish Sea:* real polygons (Salish Sea water body, NOAA SRKW critical habitat) — better looking and semantically real, but needs sourcing, licensing, simplification, and a home. *Also rejected:* bbox filter with a polygon mask, which makes the shading and the filter disagree at the edges~~, so points appear inside shaded water~~.

*Amended 2026-12-13, by Peter ([134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md), bd `salish-2rki.12`):* dots in the shaded water are no longer an objection in themselves, since a region now shows a group whole (section 4), and so draws its reports outside the box under the shade. Why: the build works a day's tracks out over the whole day, and a track that branches, cut at the box's edge, would lose reports its links lead to and be drawn as a zigzag. The polygon mask stays rejected for the reason that remains: a filter and a shade that disagree at the edges.

### 3. The filter reaches the calendar, not just the map

Everything the sidebar shows must agree. A calendar counting sightings the map won't draw makes a day read "busy" and then click through to empty water — precisely the confusion this work exists to remove.

This forced the only schema change. `occurrence_days` (added in 021) was a view exposing `day` and `occurrence_count`; the bbox has to apply *before* the `GROUP BY`, so there was nothing for a client-side predicate to bite on. It is now a function taking a required date range and optional bounds. Null bounds `COALESCE` to whole-world limits so the planner sees one shape for every region.

The map and the observation list needed **no** migration. PostgREST addresses the `location` composite's fields with `->`, so a four-sided bbox is an ordinary filter on the occurrences view.

> `->` and not `->>`. The text form compares lexically, so numeric bounds silently match **nothing** — zero rows, no error. Verified against production data: `->` returned exactly the 38,275 rows `SELECT count(*)` gives for the same box; `->>` returned 0.

### 4. Every bubble filters

One control, one meaning. Picking San Juans hides a sighting off Victoria twenty miles away; acceptable because the mask makes the hiding visible.

*Amended 2026-12-13, by Peter ([134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md), bd `salish-2rki.12`):* a region selects groups, not reports. A group with any report inside the box is shown whole: its dots, its line, its ties, and its label and ring at its head, even where they lie under the shade; its card counts and names all of its reports. A group with no report inside is hidden, as a sighting off Victoria still is under San Juans. Why: tracks are worked out over the whole day and only then filtered for display, so a group cut by the box's edge is drawn as the whole day draws it, not as a zigzag through the reports left inside. On the days cached since 2022, Puget Sound had 266 days with a group of two reports or more crossing its edge, and on 18 of them such a group forks or meets under the rule of 134. The calendar still counts the reports inside the box (section 3), so at an edge its count can be lower than the list's; in a built day it never shows zero for a day the region shows a group for, because such a group has a report inside. A sighting saved since the last build can add a group to a signed-in tab's list while the count stays at zero until the next build. The cost is dots outside the region that nothing marks as outside it. Over the year to 13 December 2026, Puget Sound showed reports outside its box on 44 days (123 reports) and the San Juans on 45 (134 reports); the farthest was 63 km outside the San Juans' box on 4 September 2026, when 26 of a group's 36 reports were outside it. The shade outside a region is drawn only at MapLibre zoom 8 and further out ([`MASK_MAX_ZOOM`](../../src/style.ts)), so at a region's own zoom those dots look like any others. Section 4's reason, that the mask makes the hiding visible, holds for the groups hidden, not for the reports shown outside. Rejected: showing only the dots inside, with the line, label and ring from the whole group, which leaves a card counting reports the map does not draw. Built in [`withinRegion`](../../src/read-path.ts), which a tab's own sightings go through too, after they are laid over the day's file.

*Rejected:* coarse regions filter while fine ones only navigate — two visually identical bubbles doing different things.

### 5. "Salish Sea" means the whole sea, not the SRKW-clipped box

*Amended 2026-12-29:* the filter is now the outline in section 2's amendment. The reason below still holds against `salishSRKWExtent`: the outline keeps the Strait of Georgia to its north end and the Strait of Juan de Fuca to its mouth.

The bubble previously used `salishSRKWExtent` = `[-124, 47, -122, 49.5]`, chosen in #352 to frame "the water the sightings are actually in". Right for a viewport, wrong for a filter: as the **default** it silently drops the Strait of Georgia north of 49.5 and the whole western Strait of Juan de Fuca. A default that hides real data without saying so is the bug this feature exists to fix. ~~The filter uses `salishSeaExtent` = `[-126, 47, -122, 50.5]`.~~

Filter bounds and zoom bounds are the same value for every region, and a test enforces it. If they diverged, a sighting could pass the filter and be counted by the calendar while sitting outside the viewport its own bubble moves you to.

> **The paragraph above is superseded by [023](023-region-framing-vs-filtering.md).** Collapsing the two values is what widened every Salish Sea framing by half a zoom level. The rest of decision 5 — that the *filter* uses `salishSeaExtent` — still stands; only the claim that framing must equal it does not.

### 6. There is an "Everywhere" escape hatch

Without it the widest region is the SRKW range `[-125.5, 36, -122, 54]` while ingest reaches `acartiaExtent` `[-136, 36, -120, 54]`, leaving real data permanently unreachable. "Everywhere" drops the filter and draws no mask. This is not hypothetical: on a single July day it surfaces 52 occurrences against the Salish Sea default's 28, from Haida Gwaii to San Francisco.

## Consequences

**Query cost went down.** Measured on production (61k occurrences):

| query | time |
|---|---|
| a month, no region | 169 ms |
| a month + Salish Sea bbox | 75 ms |
| Salish Sea bbox, **no day bound** | 3,448 ms |

The bbox cuts rows before they reach the occurrences view's nested-loop joins against taxa/providers/collections/organizations, which is where the time actually goes.

**No spatial index, deliberately.** `location` on the view is a computed composite — `row(ST_X(…), ST_Y(…))::lon_lat` — not a geography, so no index could apply to a predicate against it. And the Salish Sea box matches 62% of the corpus, where a seq scan wins anyway. Revisit if the corpus grows an order of magnitude, or if regions become polygons.

**The date bound is load-bearing.** Row three above is what a region query costs without one. `from_day`/`to_day` are required arguments precisely so there is no way to call the function without a range.

**Narrow regions read as quiet, permanently.** Day circles keep 021's fixed 120/day domain, so San Juans (79 sightings over the July grid) will always look sparse next to the Salish Sea (932). That is consistent with 021's reasoning — ink proportional to volume, not renormalised per view — and it is a true statement: the San Juans *are* quieter. Noted because it looks like a bug the first time you see it.

**Still open.** The `?o=` permalink can name an occurrence the active region excludes; today it is fetched and focused, and the mask shows it sitting outside. Whether that should widen the region, clear it, or stay as-is is not settled. ~~Likewise, saving a sighting outside the active region leaves it invisible in the list — the contributor sees the map move to it, then loses it.~~

*Amended 2026-12-29 (bd `salish-36tc`):* **a contributor's own sighting is shown while it is selected, whatever the region**, with its group if it has one ([`signedInDay`](../../src/write-api.ts)). So one just saved outside the region stays in the list, as decision [055](055-occurrences-are-stored-not-assembled.md) asks, and so does the one "My last observation" goes to. The region doesn't change, and the calendar doesn't count the sighting there. Once something else is selected, it leaves with the next reading of the day.
