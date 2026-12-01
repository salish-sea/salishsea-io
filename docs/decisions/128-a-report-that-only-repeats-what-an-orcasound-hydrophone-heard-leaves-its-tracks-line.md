# 128 — A report that only repeats what an Orcasound hydrophone heard is left out of its track's line

**Status:** proposed, built (the plan of `salish-2rki.7`, which a review cut back to what the evidence supports; the pictures and the labels are for Peter to review) · **Written:** 2026-12-01 · **Work:** bd `salish-2rki.7` (epic `salish-2rki`) · **Amends:** [126](126-a-bout-is-an-area-the-animals-were-in-not-a-point-a-tracks-line-runs-to.md) (what is a vertex of a track's line), [102](102-reading-sighting-text-is-measured-against-a-gold-set.md) (the gold set's second file and three new labels), [111](111-the-build-decides-a-days-travel-segments-and-the-day-file-carries-them.md) (a row may carry `relays`) · **Relates:** [105](105-the-build-and-the-browser-read-sighting-text-with-one-reader.md) (one reader of text for the build and the browser), [077](077-a-ring-shows-where-the-animal-may-have-been.md) (the hearing range), [125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md) (a hydrophone's stretches)

## What is in force

A report whose text says the animals were heard on one of Orcasound's hydrophones, not seen, and gives no position or direction of its own, only repeats what that hydrophone already shows. The build marks it in the day file with `relays`, the slug of the hydrophone. It stays in its track, which still joins it and counts it, and keeps its dot, its card, its position, its accuracy and its archive row. The track's line runs through the other sightings as if it were absent. It is not an area: it has no ring, no tie and no gap of its own, and the track's label and half-hour ring follow the reports that remain.

## Context

Orca Network's staff and our contributors enter reports such as *Faint calls on Sunset Bay hydrophone, location approximate, likely K pod*. The text says where the sound was heard, not where the animals were. The report still has a point and the radius of a sighting (1.5 km for a staff-placed Maplify report), so a track's line ran to it. On 2026-11-19 the humpback at Andrews Bay and Lime Kiln was drawn zigzagging between four such points and its real sightings.

Where staff put these points is a guess. Of the 66 acoustic Maplify reports of the past year, 54 name an Orcasound hydrophone, and their points are a median 4.1 km from it (quartiles 2.4 and 5.6 km), none within 500 m. Most repeat what we already show: 54 of the 66 fall within ten minutes of a bout or a stretch of detections at an Orcasound hydrophone within 9 km (decisions 013, 125), against 4 to 7 when the times are shifted by a day or a week. Reading the reports was not enough on its own: about 13 of the 66 are reports of where the animals are that happen to mention audibility, and one of our own states an accuracy of 290 m.

The reader of sighting text (decision 105) did not say how the animals were known. This record adds that to what it reads, scores it against hand-read labels (decision 102), and acts only on the reading that the labels show to be safe.

I call a report that only repeats what a hydrophone heard a *relayed report* here; the code writes `relays`.

## Decision

**1. The reader says three more things about a text** (`src/heard.ts`, read by `src/sighting-text.ts`, so that the build and the browser agree). *How the animals were known:* `heard`, `seen-and-heard` or `not-heard` (the labels have a fourth value, `unclear`, a reader's verdict that the text cannot be decided; the rule does not give it). *The hydrophones the text names*, in text order: an Orcasound hydrophone by its slug in [`data/reference/hydrophones.tsv`](../../data/reference/hydrophones.tsv), any other as `other:` and its name. *Whether the text gives a position or a direction of its own*, apart from the hydrophone that heard the animals. The collection tag at the front (`[Orcasound]`, `[WSSJI]`, `[OBI]`, `[MBARI]`, `[Malahat]`) is evidence: it tells a hearing verb that a source which listens said it, so that *heard 10:15-12:00* under `[Orcasound]` is heard on a device and the same words alone are a person on the shore. `reportText` still cuts the tag, and what the other fields read does not change.

**2. The names of hydrophones are data**, [`data/reference/hydrophone-names.json`](../../data/reference/hydrophone-names.json), beside the reference table it extends: each hydrophone's slug and the forms reporters write, matched as whole words ignoring case, a few matched exactly (*LK*, *DAS*). The forms are the names in `hydrophones.tsv` and the ones the labels showed: *Sunset Bay hydrophones*, *OS Lab*, *PT hydrophone*, *Orcasound hydrophone* (read as Orcasound Lab, as the gold set's row 222 does), *Beach Camp*, *Monarch Head* and *SNEUES* (SIMRES's sites), *LK*. A place name counts only in a text that talks of hearing or of a hydrophone, since *Bush Point* and *Lime Kiln* are also places the animals are seen. A test requires every Orcasound hydrophone of the table to have forms.

**3. A relayed report** is one the reading calls `heard`, that names at least one of Orcasound's hydrophones, and that gives no position or direction of its own (`relayedHydrophone`, `src/heard.ts`). `relaysHydrophone` (`src/relayed.ts`) applies it to a report: only to Maplify's and to our own (`provider_slug` `direct`), and not to one of our own that states an accuracy, since its author placed it on the animals. iNaturalist's descriptions are not read, and an Orcasound bout is an area already. Where the text names several Orcasound hydrophones, the first. The rule leans toward "gives a position of its own" wherever it is unsure, because a report wrongly taken to have none loses its place on the line, while a relayed report missed stays where it was.

**4. What the build does with one.** `withSegments` (`scripts/read-path/occurrence-days.ts`) writes `relays` on the row, after `segment`, from `relaysHydrophone`. The join is not touched, so every segment id is as it was, and the track's label and the cards' counts are unchanged ("Seen 10× over 13h" still counts it). In the line the report is skipped as a bout is (decision 126): the next sighting's `leg` is the route from the previous sighting, and the report makes no gap and is no area the line must pass through. `isRelayed` (`src/segments.ts`) is the browser's word for it, as `isArea` is. A relayed report is neither a sighting nor an area:

- not a vertex of the line, and no arrow to or from it (`travelParts`);
- no tie, and not "the track's last report" for where a bout ends the track (`tieAreas`, `endAreaOf`);
- the label sits at the end of what is drawn, so on the last sighting (or the end of the bout's tie) and not on a relayed report after it; a track with no other report is labelled on its latest;
- the half-hour ring is the one for the last sighting, aged from that sighting's own time, and a track whose only reports apart from relayed ones is one sighting has none, as a one-report track has none.

**5. Its dot, card, position, `accuracy` and archive row are as they were.** Nothing in the derivation or the Darwin Core archive reads `relays`, so they are the same bytes.

**6. A tab's own sighting** that the build has not published yet is read in the browser by the same function (`ownOccurrence`, `src/own-occurrence.ts`) and gets `relays` there, so it behaves the same before the build sees it.

**7. The preview cards draw as the map does** (`infra/lib/card-renderer/caption.ts`, `data.ts`): a relayed report is neither a sighting nor an area there either. The shared cases in [`test/track-drawing.json`](../../test/track-drawing.json) gained six (a relayed report mid-track, with a leg past it, after the last sighting, between the last sighting and a bout with a tie, one sighting and a relayed report, and a track of relayed reports only), which both `src/areas.test.ts` and `caption.test.ts` run.

## What it was measured against

The labels (`known_by`, `hydrophones`, `own_position`) are on all 353 rows of the gold set: the 202 of `sighting-text.json` and 151 new rows of [`heard.json`](../../scripts/read-path/fixtures/gold/heard.json), a stratum drawn on 2026-12-01 from every Maplify report that mentions listening (README there). They are Claude's draft; Peter has reviewed five rows, and eleven he is still reviewing (206, 207, 224, 242, 288, 309, 329, 337, 346, 348, 350, whether each is `heard` or `seen-and-heard`) give a direction of their own, so none of them can be a relayed report whichever he decides. The rule was not tuned to them: it reads each as `seen-and-heard` with a position of its own, as the labels say.

The rule was built on the even-numbered rows and scored apart on the odd-numbered ones; [`src/sighting-text.test.ts`](../../src/sighting-text.test.ts) records the rows each field gets wrong today in two lists, the second being the measure. Of 351 scored rows (two are `unclear`):

| field | even rows (174), the fit | odd rows (177), the measure |
|---|---|---|
| `known_by` | 2 wrong (212, 312) | 3 wrong (231, 237, 349) |
| `hydrophones` | 0 wrong | 3 wrong (231, 325, 347) |
| `own_position` | 8 wrong | 5 wrong (77, 91, 117, 291, 325) |

**The reading that matters, a relayed report:** 48 rows are labelled so (`known_by` is `heard`, an Orcasound slug, `own_position` false), 18 even and 30 odd. The rule takes none of the 303 others for one, and misses none of the 48, on the even rows and on the odd ones. The four rows the plan named as placed reports at Sunset Bay that mention audibility (260, 262, 264, 265) are not taken. That is a reason for doubt as much as for comfort: the labels were drafted with the plan's examples in view, and 48 rows are few. The costly mistake is the one to watch for in production, and the section on known limits says what could make it.

## Measured on a year of day files

The published day files from 2025-12-01 to 2026-11-30 (364 files, 15,319 reports), rewritten by this branch's build step on the fixture water mask (the way decision 126's 60 days were) against the same files rewritten with the reports left unread:

- **Marked: 63 reports**, 44 Maplify's and 19 of our own (a twentieth, which states an accuracy of 820 m, is left alone). By hydrophone: Orcasound Lab 23, Andrews Bay 21, Sunset Bay 12, Bush Point 4, North San Juan Channel 2, MaST Center 1.
- **38 of 9,656 tracks change their line**: 12 lose it altogether (a track of a sighting and a relayed report), the rest by a median 2.4 km of line (quartiles 0.7 and 4.4 km; 164.6 km of 1,014.3 km in all). The largest, 2026-09-21, goes from 45.3 km to 22.6 km.
- **Every segment id equals production's**, except one report at 50.68 N, north of the fixture mask's edge at 50.5 N, which the unread rewrite also gets wrong, so it is not this change.
- **The day files are 11,085 bytes smaller in all** (20,753,547 bytes against 20,764,632): 39 of the 364 files change, by at most 4,225 bytes smaller (2026-09-04, where the hops through relayed reports carried legs) and 1,419 larger (2026-08-27), because a leg through a relayed report is no longer written and `relays` is about 25 bytes.
- **How far each is from the hydrophone it relays:** median 3.1 km, quartiles 1.6 and 5.0 km, from 0.5 km to 93.7 km. The 93.7 km one is the report of 2026-03-15 under *Known limits*.
- **48 of the 63 fall within ten minutes of a bout or a stretch at that hydrophone** (21 of a bout, 47 of a stretch), against 7 of 126 when the times are shifted by a day and 4 of 126 by a week: most repeat what the hydrophone's own mark already shows, which is why they leave the line and not the map.
- Nothing else in the files differs: for every report the id, the position, the accuracy, the body and the identifiers are the same as before, and `area_m` is.

Examples of marked reports (reporters' names removed): *Clear calls on Sunset Bay hydrophone, location approximate, likely K pod but IDs unconfirmed*; *Sounds like K pod on Sunset Bay hydrophone*; *Orcas audible on Orcasound Lab hydrophone, location and numbers approximate, direction of travel and ecotype unknown*; *J pod calls detected by AI and one human listener on the Andrews Bay hydrophones 18:12-19:41*; *13:12 - calls audible on Andrews Bay hydrophone*; *Biggs KW calls on Orcasound Lab hydrophone*; *J pod calls detected on Andrews Bay hydrophone*; *Likely humpback calls audible on Andrews Bay hydrophone, location approximate*; *K Pod at least audible on Andrews Bay Hydrophone, location approximate*; *Loud and clear humpback calls still audible on Orcasound Lab hydrophone, sounds like multiple whales*.

Reports that mention a hydrophone and were left alone (53 in the year), with the reason: *K pod northbound, still audible on Sunset Bay hydrophone* (a direction of its own: a placed report, as 206 is); *At least J pod northbound, calls audible on Sunset Bay hydrophone* (the same); *Bigg's calls on Lime Kiln hydrophone & then sightings on webcam* (says seen, and Lime Kiln's is not an Orcasound hydrophone); *J pod audible on Andrews Bay hydrophone, location approximate, last heard on Lime Kiln webcam so likely northbound* (a direction of its own, though hedged); *Biggs calls on Andrews Bay hydrophone, location and numbers approximate, appear to be trending southbound* (the same); *Calls on Raincoast hydrophone* (not Orcasound's); *Bigg's calls on the LK hydrophone* (Lime Kiln); *Calls can be heard on the Raincoast Conservation hydrophone / livestream* (not Orcasound's); *Calls on https://simres.ca hydrophones* (not Orcasound's, and our own with an accuracy of 4,000 m); *K pod, clicks audible on Orcasound Lab hydrophone* (our own with a stated accuracy of 820 m). Of the 53, 22 say the animals were seen too, 24 name no Orcasound hydrophone, 5 give a position or direction and 2 state their own accuracy.

Our own sightings are read by the same rule: of the past year's 391, 20 would be relayed reports and 19 are, one stating an accuracy.

## What it looks like

The live page from this branch's build, with the days' files read from production (before) and the rewritten ones (after), at twice the resolution.

**The humpback at Andrews Bay and Lime Kiln, 2026-11-19** (`salish-2rki.6`). Four of the humpback's reports are *calls audible on Orcasound Lab hydrophone*, placed by staff a few kilometres from it. The line, which zigzagged through them, now runs through the four sightings, and the J pod's label moves from the end of a line that ran to the hydrophone to its last real sighting. The relayed reports stay as dots.

| before | after |
|---|---|
| ![](images/128-1119-humpback-andrews-bay-before.png) | ![](images/128-1119-humpback-andrews-bay-after.png) |

**J pod through Haro Strait, 2026-09-21.** Two reports of calls on the Orcasound Lab and Andrews Bay hydrophones had pulled the line 23 km south to the hydrophones. It now stops at the last sighting, and a dotted tie (decision 126) runs on to the edge of the Andrews Bay bout's range, where the label sits.

| before | after |
|---|---|
| ![](images/128-0921-j-pod-haro-strait-before.png) | ![](images/128-0921-j-pod-haro-strait-after.png) |

**Calls at Orcasound Lab and a Biggs sighting off Victoria, 2026-09-04.** A track of two reports: a Biggs whale seen off Sea Bird Point and, hours earlier, *Bigg's calls detected by AI on Orcasound Lab hydrophones*. The line between them, 19.5 km long, is gone; the track keeps both dots and its label ("Seen 2× over 4h").

| before | after |
|---|---|
| ![](images/128-0904-calls-and-a-biggs-sighting-before.png) | ![](images/128-0904-calls-and-a-biggs-sighting-after.png) |

An old tab reading a new file draws the relayed reports as vertices, as before (checked on 2026-11-19: the picture is the same as the before above), because it ignores `relays`; a hop that follows a relayed report may be straight where the new `leg` (which starts at the sighting before the relayed report) does not start where the old tab expects. A new tab reading an old file finds no `relays` and draws every report as a vertex, as before: the before pictures above are exactly that.

## Rejected

- **A hearing range round the report's own point**, treating it as an area (the first plan). The points are not at the hydrophone: a median 4 km from it, so a 6 km circle round the guess would reach 10 km from the hydrophone, a larger claim than the report makes. The hydrophone's own mark, its bouts and its stretches already say where the sound was heard.
- **An area with a tie and a ring of its own.** It would draw a second ring where the bout's ring or the stretch's is, centred on a point staff guessed, and a tie to the edge of a range nobody states.
- **Changing its accuracy, or its row in the archive.** Staff state the accuracy of the point; it is their guess, our estimate of how good it is stands (decision 124), and overriding it with 6 km would be the costly mistake for the one that is a tracking report that mentions audibility.
- **Reading anything for hydrophones that are not Orcasound's yet.** Lime Kiln, SIMRES, Raincoast and the rest are named in `hydrophones` (as `other:`) so that the labels are scored, but a report naming only them is left alone: we hold no position or range for them, and nothing on the map shows where their sound was heard.
- **A boolean ("acoustic").** Heard only, seen and heard, heard with no hydrophone named and which hydrophone are four different cases; the plan's first draft treated all as one and moved placed sightings.
- **Treating "no word of seeing" as "not seen".** About a fifth of the reports that mention hearing are tracking reports.

## Consequences

- The day file's rows may carry `relays` (decision 111). It is written by the build alone; the browser decides nothing from a text but a tab's own unpublished sighting.
- Every day file is rewritten once when this ships (as when 111, 113 and 126 shipped).
- `src/sighting-text.ts`'s `Reading` has `knownBy`, `hydrophones` and `ownPosition` (nothing in the build reads them but `relaysHydrophone`), and `readText` takes the collection tag as an optional second argument. The `reading` table the derivation writes is unchanged.
- The labels' `known_by`, `hydrophones` and `own_position` are scored in `src/sighting-text.test.ts`; a change to the rule changes a list there, reviewed as the other fields' are.
- A relayed report's track card and its count are unchanged, and the segment's path length and net distance (`segmentMovement`) still sum every report, as decision 126 left them.

## Known limits

- **A text that mentions a past detection** can be marked. The report of 2026-03-15, *[Orcasound] Bigg's KW calls detected by AI … similarity to 3/11 calls at MaST Center and 3/14 sightings by Orca Network suggest these calls came from Bigg's KW T419, T420, and T421*, names MaST Center, is marked as relaying it, and is placed 93.7 km from it. It stays a dot with its card; only its place on a line is lost. One in 63.
- **The rule's words for a position of its own are a list**, from the labels. A new form (*in the channel off Kingston*) would be read as having none, and the report would lose its place on the line. The labels contain none such, and the costly mistake is the one watched for: any placed report found marked is added to the gold set and to the list of place words.
- **"Orcasound hydrophones" with no site is read as Orcasound Lab**, and the first of several Orcasound hydrophones is the one a report relays. Neither changes whether the report leaves the line.
- **Forms missed.** *Ocasound Lab* (a typo), *limekiln*, *Edmonds hydrophone* are not read; a report that names only one is not a relayed report, so the harm is a vertex kept.
- **The labels are a draft** that Peter has partly reviewed (see above), and 48 relayed rows are few: the odd rows' score is a measure with wide margins.
- **Where a source writes the same words as a sighting** (a Maplify report placed by a person's phone, Whale Alert) is read by the same rule, and the report is marked if it says it was heard on a hydrophone and gives no position; none of the 63 is one.
- The profile maps still draw a straight line through every report, a relayed one included, as they do for a bout (126).
