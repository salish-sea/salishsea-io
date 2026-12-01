# Orca Network reports with their staff's points

[`reports.json`](reports.json) holds 3,265 Orca Network reports from Maplify, each with the point Orca Network's staff placed it at on the Cascadia Web Map. The place finder ([`src/place-finder.ts`](../../../../src/place-finder.ts)) is scored by how far the places it reads in a report's text are from that point (`salish-quqf.8`). [`src/place-finder.test.ts`](../../../../src/place-finder.test.ts) records the finder's score as it is today, so a change to the finder shows up as a change to that record; [`scripts/gold/staff-points-score.ts`](../../../gold/staff-points-score.ts) prints the same summary and then every report more than 20 km off.

**These points are not independent of the reports.** The staff read the same text, often with the Facebook thread and their knowledge of where observers watch from, and placed the point by hand. So the scores show gross misreadings (a place 100 km away) and which of several places the staff took. A median distance by kind of place is mostly the staff's offset from the place, not the finder's error. Orca Network's staff write these texts, so the finder will agree with them more often here than on raw Facebook comments. This set is never used as the independent positions of `salish-quqf.4`, and it sets no uncertainty the site or the archive publishes (decision [124](../../../../docs/decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md)).

## How the rows were drawn

From a copy of the Maplify mirror taken on 2026-11-30, by [`scripts/gold/staff-points.ts`](../../../gold/staff-points.ts). Of the reports the build files under Orca Network by their leading bracket tag ([`maplify-collection-rules.tsv`](../../../../data/reference/maplify-collection-rules.tsv)), 18,349 have text. A report is in the set when either:

- the place finder as it was then, the Facebook demo's ([`tools/facebook-demo/places.mjs`](https://github.com/salish-sea/salishsea-io/blob/5342d29b99505244fd3509fc0d3929ad7a724c05/tools/facebook-demo/places.mjs)), finds anything in its `text`, observers' names in parentheses included, even a name it can't place: 3,098 reports. The *Submitted by* line Maplify adds is not part of `text`; no finder under test reads it. That rule is looser than any finder to be tested, so the set also holds the reports a later finder gets right by finding less, such as those where the finder read a surname as an island; or
- it is in a seeded draw of 200 from all 18,349 (seed 20261130): 167 of them aren't in the first group. These carry a `places` field: the places and position phrases the text names, as the gold set's `places` label has them, so that the places the finder misses can be counted. Claude read them first and Peter checked them in a Google Sheet on 2026-11-30, changing none; 41 of the 200 name something.

The rows are never redrawn. Every comment is public Maplify data as the mirror holds it, reporters' names included, as in the [gold set](../gold/README.md).

## The columns

`maplify_source` and `maplify_id` identify the report in Maplify. `created_at` is when Maplify received it, not when the animals were seen. `lon` and `lat` are the staff's point. `comment` is the comment as Maplify sent it; `text` is that comment as the reader of sighting text reads it (`reportText` in [`src/sighting-text.ts`](../../../../src/sighting-text.ts): the tag, the *Submitted by* line and HTML removed). `matched` says the finder found something; `drawn` says the report is in the draw of 200.

## How a reading is scored

For each report the finder places, the distance from the staff's point to the first place it read: to the edge of a water whose outline the basemap's water regions hold (0 inside it), and to the listed point of anything else, since islands, headlands and towns have no outline yet. The record gives, by the kind of that place, how many reports, the median distance, and the share within 1 km and 5 km, and how many reports are more than 20 km off. The basemap's lists are the ones the style names in [`src/basemap-style.json`](../../../../src/basemap-style.json); a new basemap version changes the record.

## The finder when the set was drawn

The test records the finder's score as it is now. When the set was drawn, before any change to the finder, of the 2,822 reports it placed, 1,152 were more than 20 km from the staff's point. Of those, 991 were an observer's name in the credits read as a place: Smith Island for *(Marla Smith)*, Young Passage for *(Kayla Young)*. Most of the other 161 are a namesake far away (*Sandy Point* read as a Sandy Point 106 km from the staff's point), an ordinary word read as a place (*Young humpback*, *Current direction of travel*, *Captain reports*, *Pacific white-sided dolphins*), or a credit outside parentheses (*video by fisherman Aaron Vargas*).
