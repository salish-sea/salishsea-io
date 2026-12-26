# 149 — The forecast is a file of its own, holding the chance per square kilometre at set times after a group's last report

**Status:** accepted, amended 2026-12-25 (which groups the file holds; see "Amended" below) · **Decided:** 2026-12-24, by Peter (a file of its own, lightly held; a forecast for each branch), the rest designed from those and reviewed · **Work:** bd `salish-2adm.3` (the full design and what is measured before it merges), under the plan in `salish-2adm` · **Builds on:** [147](147-a-forecast-of-where-a-group-may-be-next-is-built-now-and-scored-against-the-next-report.md) (the forecast and its scoring) · **Relates:** [148](148-the-map-shades-the-water-where-whales-likely-are-fading-as-they-spread.md) (how the map draws it), [146](146-the-sidebar-opens-with-what-is-happening-now.md) (the "Now" list, whose groups are the ones shaded)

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

**Each moment keeps the densest cells holding 95 in 100 of the chance,** as whole numbers of a unit the file names. The file also names the chance per square kilometre that the map draws at full strength, so the browser holds no figure that belongs to the model.

**A hydrophone's detections get a forecast too,** one for each hydrophone and species from its last detection, made as a track's is from a bout at the hydrophone with the hearing range as its radius (so under the filter published it is a bell curve around the hydrophone; as built, 2026-12-25, to keep one implementation of the model), ~~starting as even chance over the hearing range~~ and keyed exactly as the "Now" list keys that hydrophone's line. On some evenings every line of the list is of this kind. It is written whether or not a group was reported inside the range; the list joins the two lines, and the map draws whichever report is later.

**90 minutes is the longest a forecast runs.** The "Now" list drops a group at 75 minutes or sooner, the groups it names are the groups shaded, and the scoring covers horizons to two hours.

**The model the build runs is the function the scoring scores.** It moves from `scripts/forecast/` into `src/`, and the scoring imports it from there. Which model is published first is chosen by the plan's rule from the scores, and a better one later replaces the function without changing the file's shape or the browser.

**The manifest does not wait for the forecasts.** The build already keeps the hydrophones' stretches out of what the manifest waits for, so that their failure can't hold back the map's reports; a shade is less important than a report. The browser asks for the file each minute, on the poll that checks the manifest. After a new report the shade can be a minute or so behind the dot, drawn from the track's previous report.

## What the file is not

- **It is not the scored model exactly.** It is the model cut at 95 in 100, rounded and blended between the set times. In a first trial the file read back scored 0.115 below the exact model and gave the next report no chance in 4.4% of cases, nearly all from the cut. The scores get a row for the file as the browser reads it, so the cost stays in view.
- **Most of what it holds is of a kind the scores do not yet cover** (found 2026-12-25, in review of the task that writes it). The scoring makes a case only when a group has at least three earlier reports. Replaying 2026 at five-minute steps, 65% of the groups the file would hold had fewer than three reports and 48% had one. With one report the filter has no heading and is a bell around the report that widens with time; whether its width is right is not measured. Scoring groups with one and two reports is bd `salish-2adm.9`, and the shading should not ship before it.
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

## As built (2026-12-25)

- **A hydrophone's forecast does not start as even chance over the hearing range.** It is made as a track's is, from a bout at the hydrophone with the hearing range as its radius, so under the filter published it is a bell curve around the hydrophone.
- **A species with no measured travel speed,** such as a fin whale or a report of only a whale, is forecast at the killer whale's, the fastest there is.
- **The manifest does not depend on the forecasts but does come after them in time,** because Stelis runs one task at a time ([runbook](../runbook/read-path-build.md)). If the task fails, the manifest is still written.
