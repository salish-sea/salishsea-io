# 149 — The forecast is a file of its own, holding the chance per square kilometre at set times after a group's last report

**Status:** accepted, amended twice on 2026-12-25 (which groups the file holds, and which model makes a forecast) and twice on 2026-12-26 (the task says when it last ran, and how a hydrophone's forecast is scored); see the four "Amended" sections below; amended 2026-12-27 under "As built" (the forecasts are written after the manifest); amended 2026-12-28 (equally dense cells are kept or left out together) · **Decided:** 2026-12-24, by Peter (a file of its own, lightly held; a forecast for each branch), the rest designed from those and reviewed · **Work:** bd `salish-2adm.3` (the full design and what is measured before it merges), under the plan in `salish-2adm` · **Builds on:** [147](147-a-forecast-of-where-a-group-may-be-next-is-built-now-and-scored-against-the-next-report.md) (the forecast and its scoring) · **Relates:** [148](148-the-map-shades-the-water-where-whales-likely-are-fading-as-they-spread.md) (how the map draws it), [146](146-the-sidebar-opens-with-what-is-happening-now.md) (the "Now" list, whose groups are the ones shaded)

## Context

[147](147-a-forecast-of-where-a-group-may-be-next-is-built-now-and-scored-against-the-next-report.md) decided that a forecast of where a group may be next is built now and scored against each track's next report. The scoring exists ([forecast scores](../research/forecast-scores.md)): the rings the map draws hold the next report 57% of the time, and water within the distance that held it nine times in ten the year before holds it 89% of the time. The map will shade the water by the forecast in place of the rings.

That left where the forecast is worked out and in what form the browser gets it. Three facts shaped the answer:

- **The browser has no water mask and should not get one.** The forecast follows the water, and the mask is 8 MB.
- **The build runs every five minutes and reruns a task only when its inputs change.** A forecast that depends on the present time would have to be rewritten on every run.
- **The map moves the shade as time passes,** and a build can stall.

## Decision

**The build writes the forecast as one file, `/read-path/forecasts.json`, and the browser only draws it** (Peter, 2026-12-24: "yes?"). The model, the water mask and the search for distance by water stay in the build.

**Each branch of a forked track gets a forecast** (Peter). A forecast is made for every report of a track that no later report follows or meets, from that branch's own reports. A report that only repeats what a hydrophone heard is not a position ([128](128-a-report-that-only-repeats-what-an-orcasound-hydrophone-heard-leaves-its-tracks-line.md)) and is left out of them.

**A forecast gives the chance per square kilometre at set times after the group's last report,** 0, 10, 20, 30, 45, 60, 75 and 90 minutes, and not at clock times. The browser works out how long ago the last report was by its own clock and blends between the two nearest. So:

- A forecast's values are a plain function of the reports, the detections and the water mask, and no time of the build is written. Which groups the file holds depends on the build's clock, and the task runs on every build (amended 2026-12-25, below, when every group of the day proved too much to write and to fetch). ~~The file is a plain function of the reports, the detections and the water mask. Nothing written in it depends on when the build ran, and the task reruns only when those change.~~
- A stalled build leaves a file that is still right for the reports it knew of.
- The shade moves between builds.
- It is how the scoring measures a forecast: by the minutes since the latest end of the earlier reports.

**The cells are a fixed grid for the whole Salish Sea,** the water mask's grid with every block of five by five cells made one (about 450 m). A cell's value is the chance that the group is on that cell's water, divided by the area of that water. The model is worked out on the mask's own cells and summed, so the chance lies only on water the mask has, and a pass narrower than a cell still has cells. The map draws its land over the shade, so only a cell's water shows; dividing by the whole cell would make every cell along a shore pale, where many reports are, and a narrow pass nearly invisible. The browser has no mask, so it can't turn a cell's value back into a chance; nothing in it needs to.

**Each moment keeps the densest cells holding 95 in 100 of the chance,** as whole numbers of a unit the file names. Cells that are equally dense are kept or left out together, so a moment can hold a little more than that (amended 2026-12-28, bd `salish-2adm.14`: the measured distances give many cells the same density, and comparing them exactly let rounding decide which were kept, which left bands of unshaded water on the map). The file also names the chance per square kilometre that the map draws at full strength, so the browser holds no figure that belongs to the model.

**A hydrophone's detections get a forecast too,** one for each hydrophone and species from its last detection, made as a track's is from a bout at the hydrophone with the hearing range as its radius (so under the filter published it is a bell curve around the hydrophone; as built, 2026-12-25, to keep one implementation of the model), ~~starting as even chance over the hearing range~~ and keyed exactly as the "Now" list keys that hydrophone's line. On some evenings every line of the list is of this kind. It is written whether or not a group was reported inside the range; the list joins the two lines, and the map draws whichever report is later.

**90 minutes is the longest a forecast runs.** The "Now" list drops a group at 75 minutes or sooner, the groups it names are the groups shaded, and the scoring covers horizons to two hours.

**The model the build runs is the function the scoring scores.** It moves from `scripts/forecast/` into `src/`, and the scoring imports it from there. **Which model makes a forecast goes by how many reports the group has** (amended 2026-12-25, [below](#amended-2026-12-25-which-model-makes-a-forecast-goes-by-the-number-of-reports)): distances measured from past reports for one or two, the filter that follows a heading for three or more. ~~Which model is published first is chosen by the plan's rule from the scores, and a better one later replaces the function without changing the file's shape or the browser.~~ That sentence read as if one model served every group; the scores of groups with one and two reports showed it does not. A better model still replaces the function without changing the file's shape or the browser.

**The manifest does not wait for the forecasts.** The build already keeps the hydrophones' stretches out of what the manifest waits for, so that their failure can't hold back the map's reports; a shade is less important than a report. The browser asks for the file each minute, on the poll that checks the manifest. After a new report the shade can be a minute or so behind the dot, drawn from the track's previous report.

## What the file is not

- **It is not the scored model exactly.** It is the model cut at 95 in 100, rounded and blended between the set times. In a first trial the file read back scored 0.115 below the exact model and gave the next report no chance in 4.4% of cases, nearly all from the cut. The scores get a row for the file as the browser reads it, so the cost stays in view.
- **Groups with one and two reports are now scored, and are forecast by a model of their own** ([below](#amended-2026-12-25-which-model-makes-a-forecast-goes-by-the-number-of-reports)). ~~Most of what it holds is of a kind the scores do not yet cover (found 2026-12-25, in review of the task that writes it). The scoring makes a case only when a group has at least three earlier reports. Replaying 2026 at five-minute steps, 65% of the groups the file would hold had fewer than three reports and 48% had one. With one report the filter has no heading and is a bell around the report that widens with time; whether its width is right is not measured. Scoring groups with one and two reports is bd `salish-2adm.9`, and the shading should not ship before it.~~ That was true for one day: the scoring was widened (`salish-2adm.9`) and found the filter claims too much for those groups. A group reported once and never again within two hours is still not scored by anything, because there is no next report to check against.
- **A hydrophone's forecast is not scored against a track's next report,** because detections are on no track, and a bout that ends a track is 5 of the 2,185 cases scored. It will be scored against the next sighting of the species within 20 km, which counts only where people were watching.
- **It says nothing about a past moment.** The file holds a forecast for each group's latest report, so a link to an earlier time of day gets no shade.
- **It does not combine groups.** Two branches of one track are two subgroups, each with a whole chance. Where shades overlap the map draws the stronger, not the sum ([148](148-the-map-shades-the-water-where-whales-likely-are-fading-as-they-spread.md)).

## Rejected

- **The browser working the forecast out from the day file.** It would need the water mask and the search for distance by water on every phone, and the model would exist twice or ship to the browser. This is the alternative to return to if a file of its own proves the wrong call: it would suit a visitor's own unpublished sighting and a past moment, which the file can't serve.
- **Putting the forecast in the day file.** The day file is fetched by every visitor to that day for years; the forecast matters for 90 minutes.
- **A file of clock times, rewritten every build.** It goes stale when a build stalls, and makes the task depend on the present time, which no other task does.
- **A cell is water if any of its mask cells is, at the least distance among them.** Measured over 340 reports, that claimed a median 33% more water within 1.7 km than the mask has, which would thin the forecast by about a quarter where it matters most.
- **Leaving out groups older than 90 minutes before the newest report,** to keep the file small without a clock. One report dated in the future would have emptied the file. With every group of the busiest evening of summer 2026 the file is about 415 KB, 37 KB compressed.
- **The chance divided by the whole cell's area.** It keeps the sums simple and draws the shore pale, as above.
- **Holding the bounds of the 50, 80 and 90 in 100 water in the file.** Nothing draws them, and the build can work them out if something comes to.

## Undecided

- ~~**Which model is published first.**~~ Settled by the scores on 2026-12-25: a filter that moves the group ahead along its heading, kept to the water it could have reached, with its settings chosen so that its nine-in-ten water holds what it claims. It beats the measured distances by 0.14 of the score in about a quarter less water ([forecast scores](../research/forecast-scores.md)). When this record was written the measured distances led, because the filter had been tuned on the score alone and claimed more than it held.
- ~~**What a report dated after it arrived does.**~~ Settled on 2026-12-25 (see "Amended"): the build ignores a report dated after its clock until that time comes, as the "Now" list does, so its track is forecast from the report before it.
- **How a forecast reaches a port system,** which [103](103-what-a-port-needs-is-where-whales-may-be-next.md) left open. The file is a start: it is public and says where and when.

## Consequences

- A new task in the build's graph, `forecasts`, reading the day files, the stretches, the build's clock (`snapshot.day_clock`), the species' names and the water mask.
- A module shared by the build and the browser, `src/forecast.ts`, holds the file's types and gives the map a group's forecasts and the cells for a moment. It accepts only the version it knows, so a tab running older code shows no shade and not a wrong one.
- The scoring moves to the fixed grid, and reports each model on both grids.
- [`CONTEXT.md`](../../CONTEXT.md) gains "forecast".

## Amended (2026-12-25): the file holds only groups that can still be shaded

The first build of the task wrote a forecast for every head of the current days, as decided above, and was measured on real days. On 27 September 2026, the busiest day of that summer, the file held 31 forecasts and was 1.0 MB, 200 KB compressed; the task took 10 seconds, and 17 when yesterday was still current. Most of those groups had last been reported hours before, and the "Now" list drops a group at 75 minutes, so nothing would have drawn them. An open tab would have fetched 200 KB each time any report of the day changed, and the build runs one task at a time, so those seconds would have delayed the map's reports. The figure of 37 KB above was for the measured distances, whose even bands compress far better than the filter's bell.

**So the file holds only groups whose last report is no more than 90 minutes before the build's clock,** and the task takes the clock and runs on every build.

- **Reports and detections dated after the clock are ignored until their time comes,** as the "Now" list ignores them. A track with such a report is forecast from the report before it. This settles what was undecided above, and it is why leaving groups out by the clock is safe where leaving them out by the newest report's time was not.
- **Nothing of the clock is written.** The times still count from each group's last report, the browser still moves the shade by its own clock, and a stalled build's file is still right for the groups it holds. When the groups and their reports are the same from one build to the next, the bytes are the same and the file is not rewritten.
- **What is given up:** the task is no longer a plain function of the reports, and "nothing written in it depends on when the build ran" is now true of the values and not of which groups are there.
- **With nothing to forecast the task loads no water mask** and takes about 0.2 seconds.

Replayed at five-minute steps through four busy days:

| Day | Forecasts, greatest and median | Compressed size, greatest and median | Task time, greatest and median | Fetched by a tab open all day |
|---|--:|--:|--:|--:|
| 27 September 2026 | 11 and 1 | 74 KB and 9 KB | 4.4 s and 0.6 s | 3.6 MB |
| 12 December 2026 | 6 and 2 | 55 KB and 16 KB | 3.1 s and 0.8 s | 3.4 MB |
| 11 August 2026 | 8 and 0 | 51 KB and 0.2 KB | 2.6 s and 0.2 s | 1.8 MB |
| 5 September 2026 | 8 and 2 | 60 KB and 13 KB | 3.4 s and 0.9 s | 1.3 MB |

The replays used each day's file as it stood at the day's end, so reports that arrived late or were edited are not simulated. The task's peak memory was 367 MB, on a desktop computer.

## Amended (2026-12-25): which model makes a forecast goes by the number of reports

The scoring first covered only groups with three or more reports. Widened to groups with one and two ([scores](../research/forecast-scores.md#by-how-many-reports-came-before)), it found that the filter, which every forecast was made by, claims more than it holds for them: the water it said would hold the group nine times in ten held the next report 81 to 82 times in 100. Replaying the scoring year, 47% of the forecasts the file would hold were made from one report and 18% from two.

**So a forecast is made by distances measured from past reports where the group has one or two reports, and by the filter where it has three or more** (bd `salish-2adm.11`). Reports that only repeat a hydrophone are not counted, as the build already leaves them out. The measured distances are read, by water, from the tuning year's groups with that many reports, apart for each species that has enough of them.

Over the scoring year's cases, 10 to 90 minutes after the last report, on the file's grid ([the tables](../research/forecast-scores.md#the-rule-as-published)):

| Reports | The rule: score, nine-in-ten held, that water | The filter alone | The rule less the filter, in score (95%) |
|---|--:|--:|--:|
| Any number (3,283) | −2.161, 86.5%, 46 km² | −2.188, 84.5%, 41 km² | +0.027 (+0.013 to +0.041) |
| One (652) | −2.555, 87.6%, 104 km² | −2.685, 81.3%, 73 km² | +0.130 (+0.084 to +0.193) |
| Two (451) | −2.436, 87.1%, 64 km² | −2.442, 81.8%, 52 km² | +0.006 (−0.065 to +0.075) |
| Three or more (2,180) | −1.986, 86.1%, 33 km² | the same | none |

**How strong the evidence is differs by the number of reports,** and the plan's rule (a model is kept if it scores higher than the best kept by more than chance and its nine-in-ten water holds the next report 85 to 95 times in 100) settles only the first of these alone.

- **One report: the measured distances score higher by more than chance and hold what they claim.** This is the plan's rule.
- **Two reports: the two score the same, and the choice rests on holding alone.** Of the 450 cases, the next report was inside the measured distances' nine-in-ten water and outside the filter's in 33, and the other way round in 9.
- **Three: the cut is where the first scoring began, and the evidence at exactly three is mixed.** Over the 333 cases with exactly three reports the filter scores higher than distances measured from groups of three, by 0.089 (0.012 to 0.160), and its nine-in-ten water holds 84.1%, just under the line; the distances hold 88.0%. The filter is kept there for its score. Over all cases of three or more it holds 86.1%.
- **The rule's own row is reported on the year that chose it.** The distances and the filter's settings come from the tuning year alone (a reviewer recomputed the tables from it and got the checked-in file), but which model each number of reports gets was chosen from the scoring year's tables, as the plan allows. The figure for "any number" is therefore a little flattering, by an amount nothing here measures.

Three things about the measured distances are not what the plan's rule alone would give.

- **A group whose last report is an area keeps the filter, and so does every hydrophone's forecast, because nothing has been measured for them.** The distances are read from sightings placed at a point, and the cases that end in an area are left out of the tables. 15 of the scoring year's cases end in an area: too few to choose a model by. So the forecasts of hydrophones and of tracks ending in a bout are the same, cell for cell, as before this amendment (checked in review on 1,086 forecasts of real days and 18 of hydrophones). ~~Given a hydrophone with a 5 km hearing range the measured distances put nine tenths of the chance within 3.4 km at the moment of detection, tighter than the hearing range itself.~~ That was the reason first given, and it stopped being true when the distances were made even within the last report's radius (next): they would now be even over the hearing range, which is what this record first asked of a hydrophone's forecast. Whether they would be better there is for the scoring of hydrophones' forecasts to say (bd `salish-2adm.7`).
- **The measured distances claim nothing finer than the last report's own radius, and no finer than 1,500 m,** the radius a report that states none is read as. What the table puts within that radius is spread evenly over the water there. **This costs a little score, for one report by more than chance, and is kept all the same**: against the same distances read from a point over the cases the distances make it scores 0.012 lower for one report (0.004 to 0.020) and 0.008 lower for two (−0.003 to 0.019), and holds the same. It is a departure from the plan's rule, made by Claude in design and for Peter to overrule, for two reasons the score does not weigh.
  - Read from a point, the distances drew a group reported once, moments ago, as a dot: the densest cell of its forecast held 0.95 chance per km² at the median, where the filter's holds 0.27 for a group of three or more ([the table](../research/forecast-scores.md#the-densest-water-of-a-forecast)). The model the scores say is least sure looked the surest thing on the map. The dot comes from the tables: of killer whales' next reports within the first band of time, one in ten sits at exactly the last report's coordinates. That is two reports placed at one named spot, and what the score rewards there is guessing where a report will be placed, not where the whales are. About a quarter of reports state an accuracy finer than 1,500 m, and the scoring uses it, which is where the lost score comes from.
  - Read from a point, a report stating an accuracy of 17 km was drawn peaking at its centre.
- **A distance never shrinks as time passes.** The tables are read from as few as 20 cases for a species and a band of time, and some had a later band's distance below an earlier one's, so that a forecast grew stronger as it aged: a humpback's with two reports was denser at 60 minutes than at 45 (found in review). Where a later band's distance is less than an earlier one's the bands are pooled, weighted by their cases. That changed 136 of the tables' entries, by 2.8 km at most, and a test holds every forecast made from the checked-in tables to it.

**What was measured for it,** as for the filter before:

- **The file as read back** scores −2.240 over the same cases, 0.079 below the model itself; 1.9% of cases get no chance.
- **Blending between the set times** scores higher than the model made at the exact time, by 0.013 at 30 to 45 minutes over all cases there and by 0.022 over those the measured distances make; elsewhere the difference is under 0.01 over all cases. Why the blend does better there is not known. The list of times stays.
- **The densest water of a forecast from one report is paler.** At the moment of the last report its densest cell holds 0.099 chance per km² at the median (0.162 at the 95th percentile), where a group of three or more holds 0.268 (0.467). The file's `full` stays 0.13, so a group reported once is seldom drawn at full strength. At 30 and 60 minutes the two are about alike (0.031 and 0.016 against 0.039 and 0.015).
- **Size and time are as before.** Replayed at five-minute steps by `scripts/forecast/replay.ts`: on 27 September 2026 the compressed file was 71 KB at most and 9.5 KB at the median, and the task took 4.8 s at most and 0.7 s at the median; on 12 December, 55 KB and 16 KB, 3.1 s and 1.0 s. Peak memory 375 MB.

**The file's shape does not change,** and nothing the browser calls. `model` now names the rule (`measured-distances-for-one-or-two-sightings-else-filter`), not one model.

**What is given up, and what is not right yet.**

- **The forecast of a group reported once is wide:** its nine-in-ten water is about 100 km², three times that of a group with three or more reports. That is what the reports support.
- **The two models meet at a seam.** A group's third report changes its forecast from distances that ignore heading to a filter that follows one, and the shade may visibly narrow and lean when it arrives.
- **The measured distances fall away in steps,** one for each tenth of the chance, and drawn on the map the steps show as faint rings, as does the edge of the even part (seen in pictures of real days drawn for this change, which are not kept). Smoothing them is for the map layer (bd `salish-zwdo.1`).
- **A report stating a wide accuracy is close to invisible,** as it is under the filter: two humpbacks each reported once somewhere in the Strait of Georgia drew as a wash almost too faint to see.
- **A group reported once and never again within two hours is scored by nothing,** as before.

## As built (2026-12-25)

- **A hydrophone's forecast does not start as even chance over the hearing range.** It is made as a track's is, from a bout at the hydrophone with the hearing range as its radius, so under the filter published it is a bell curve around the hydrophone.
- **A species with no measured travel speed,** such as a fin whale or a report of only a whale, is forecast at the killer whale's, the fastest there is.
- **The manifest does not depend on the forecasts, and is written before them** (amended 2026-12-27, bd `salish-1xod`: `fly/build.sh` now passes `--first manifest.json`, so the forecasts no longer delay the manifest). ~~The manifest does not depend on the forecasts but does come after them in time, because Stelis runs one task at a time.~~ If the task fails, the manifest is still written ([runbook](../runbook/read-path-build.md)).

## Amended (2026-12-26): the task says when it last ran

The manifest does not wait for the forecasts, so a task that failed on every build would leave the site publishing as usual with no forecasts (bd `salish-2adm.10`). `forecasts.json` can't show it, since it is left unchanged while its groups are the same. So the task also writes `/read-path/forecasts-built.json`, last and on every run that succeeds, as the stretches' task ([125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md)) and the day in brief's ([138](138-the-sidebar-opens-with-the-day-in-brief.md)) write their `built.json`. The heartbeat (`scripts/ingest/heartbeat.ts`) raises `forecasts_stale` when that time is more than 30 minutes old or the file is missing: the threshold for the manifest, since the task runs in every build.

## Amended (2026-12-26): how a hydrophone's forecast is scored

This record said a hydrophone's forecast would be scored against the next sighting of the species within 20 km. That is built (bd `salish-2adm.7`, [`scripts/forecast/`](../../scripts/forecast/README.md), [scores](../research/forecast-scores.md#hydrophones-forecasts)), with these readings of what it left open:

- **A sighting is a position that is neither a bout nor a relayed report,** so a hydrophone's own bout is not its next sighting.
- **"Of the species" is read as the "Now" list reads it:** the same species, and any whale where the detections name only a whale.
- **The 20 km is by water.**
- **Only the first sighting after a detection makes a case with it,** less than two hours after, and only where the build would have published a forecast.

What the scores say: of the four forecasts compared, the one published (the filter, from a bout at the hydrophone with the hearing range as its radius) scores highest in both years, ahead of the measured distances of a one-report group. So the published model for hydrophones stays. It claims more than it holds: its nine-in-ten water held the next sighting 80 times in 100 in the tuning year and 72 in the scoring year. Nothing was chosen from these figures. They count only where somebody was watching and reported within two hours, and between one case in ten and one in five is scored against a report of what was heard that is not marked as relayed (22 of 108 in the tuning year, 15 of 144 in the scoring year); the tables are given with and without those.
