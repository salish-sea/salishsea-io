# Forecast scoring

Scores candidate forecasts of where a group of whales will be, so that a change to a forecast is judged by one number named beforehand (bd `salish-2adm`, step 0; decision 147 says why the forecast is scored this way and what the scores cannot say). Running it also writes what the build forecasts with, into `src/`.

The published model is not here. It is in `src/`, where the build runs it and this scoring imports it: [`forecast-model.ts`](../../src/forecast-model.ts) (which model a group gets, and the fixed grid it is published on), [`forecast-measured.ts`](../../src/forecast-measured.ts) (the measured distances), [`forecast-filter.ts`](../../src/forecast-filter.ts) (the filter, which was `filter.ts` here) and [`forecast-head.ts`](../../src/forecast-head.ts) (what a forecast is made from). [`forecast.ts`](../../src/forecast.ts) writes and reads the forecasts file, and is the only one of them for the browser.

**The rule published** goes by the reports a forecast is made from, leaving out those that only repeat a hydrophone: the measured distances by water read from groups of that number where there are one or two and the last is not an area (a bout, or a report naming an area), and otherwise the filter, tuned to hold. The measured distances spread what they put within the last report's radius (1,500 m at least) evenly over that water, so that they claim nothing finer than the report does. The tables are read from the tuning year's cases whose last report is not an area, those they are applied to, and no share's distance in them decreases from one band of horizon to the next: a group is not nearer its last report for having had longer to travel, and the dips the cases show are small samples (some bands of a species have no more than 20). Adjacent bands that fall are pooled to their mean, weighted by their cases ([`measured.ts`](measured.ts)). A last report that is an area keeps the filter, a hydrophone's forecast among them, because nothing has been measured for it: the distances are from where a group was reported, and do not say how far the animals are from the middle of a hearing range. [`tune.ts`](tune.ts) writes both parts where the build reads them, `src/forecast-settings.json` and `src/forecast-distances.json`, and the rest of what it chooses into `tuned.json`. [`rule.ts`](rule.ts) scores the rule as a whole, over the cases of every number of reports.

## What is scored

A **case** is a group's earlier reports and its next report: the forecast is asked for the time of the next report, from the earlier ones alone. Groups are the published tracks, a forked track one chain at a time ([`cases.ts`](cases.ts) says which cases are left out, and why). The earlier reports are those the build would make a forecast from (`isPosition`, [`forecast-head.ts`](../../src/forecast-head.ts)). A relayed report, one that only repeats what a hydrophone heard, is at a place someone guessed (decision 128), so it is left out of them: it is not the report a forecast is made from and does not count towards how many there are. Nor is it scored against as a next report: a case whose next report is relayed is dropped, and the tables count those. A **model** gives a chance to each 500 m cell around the last report ([`models.ts`](models.ts)).

The **deciding score** is the logarithm of the chance the model gave to the water within the next report's own radius, after a small even share over everything within reach is mixed in, so that a miss is costly and not infinitely so. Averaged over cases 10 to 90 minutes on, it rewards a forecast for being right and narrow together. The other figures (how often the water said to hold the group did, how much water that is, how much chance fell on land) are read beside it ([`score.ts`](score.ts)).

The measured distances and the settings are chosen on one year and every model is scored on the next; the hand-labelled days are a second, small set whose parties no joining rule made. A model is **kept** if it scores higher than the best kept before it by more than chance and its nine-in-ten water holds the next report 85 to 95 times in 100; the tables say which are.

## One and two earlier reports

The site forecasts every group, and most have only one or two reports, so those are scored too, each count apart from three or more ([`cases.ts`](cases.ts)). The settings, the measured distances and the models kept for three or more were chosen on those cases alone, and every other table is still of them. For one and for two earlier reports the filter has settings of its own, chosen on the tuning year's cases of that count by the rule for tuned to hold, and a table of measured distances read from them ([`short.ts`](short.ts)). The build publishes the distances and not those settings. [`shares.ts`](shares.ts) replays the day files to say how many of the forecasts in the published file are of each count.

## The models that use heading

**The filter** ([`forecast-filter.ts`](../../src/forecast-filter.ts)) is the research note's smoother with persisting velocity, run forward only. It gives a predicted centre and how sure it is, and the forecast is a bell curve round that centre, by straight line, on the water within reach.

**The spreading** ([`spread.ts`](spread.ts)) starts from the chance at the moment of the last report: the finer measured shape at a horizon of zero, or, after a bout, even chance over the water in hearing range, falling off beyond it. Time then goes in steps of at most three minutes, shorter where the chance spreads fast. In each step the chance first drifts with the filter's velocity, of which only a part may be trusted and which fades over the persistence time. The drift is added up and the chance moves a whole cell each time it comes to half of one, so that drifting does not itself spread it. Then every cell passes a little of its chance to the eight cells round it, four times as much to the four that share a side as to the four at its corners, in amounts that make the variance grow steadily, as a random walk's does. Chance passes only between cells joined by water (a straight line in water, or a way by water no longer than twice that) and only among the cells within reach; what would have gone elsewhere stays where it was. So the chance always totals one, none crosses land, and the same inputs give the same answer. A channel so narrow that no cell's middle falls in it is closed to the spreading. One forecast, with its search for distance by water, took 17 ms at the median and 61 ms at the 95th percentile on a desktop computer, little more than the measured distances take.

The one without drift is the same with no velocity trusted, its rate of spreading chosen for itself, and shows what heading adds.

**Tuned to hold.** The settings with the highest score can claim more than they hold. The filter and the spreading with drift are therefore each listed a second time, with the best-scoring setting among those whose nine-in-ten water held the tuning year's next reports between 85 and 95 times in 100. The filter has one more setting to widen with there, a multiple of its circle's radius.

## The grid the file holds

The filter is scored a second time on the fixed grid the forecasts file holds (decision 149), beside the finer measured distances as a second witness ([`fixed.ts`](fixed.ts)). There each model is worked out on the water mask's own cells and summed into the grid's, and a cell's chance is taken to lie evenly over its water. The water said to hold the group 50, 80, 90 or 95 times in 100 is the densest cells that together hold that share. Where the share is reached among cells that are equally dense, as they all are within the last report's radius in the measured distances, all of those cells are counted. That water can then hold more than its share, so a "held 50" somewhat above 50 is not by itself a fault. The same script, and `rule.ts` for the rule, score two things the file adds: blending between the set times it holds, and the whole file written and read back as the browser reads it, which is a cut and rounded picture of the model. It also measures the size of a group's forecast and the time and memory to make one ([`memory.ts`](memory.ts)).

## Hydrophones' forecasts

A hydrophone's detections are on no track, so its forecast has no next report of a track to be scored against. It is scored against the next sighting of the species within 20 km by water, within two hours of the detection, and only where the build would still have had a forecast from it: from 01:00 Pacific it no longer reads the day before's detections ([`hydrophone-cases.ts`](hydrophone-cases.ts) says which pairs are cases; decision 149). The build's own functions make the forecast from the last detection ([`forecasts.ts`](../read-path/forecasts.ts)). [`hydrophones.ts`](hydrophones.ts) scores it beside three other shapes on the file's grid and writes a section of [the tables](../../docs/research/forecast-scores.md#hydrophones-forecasts). It also breaks the published forecast's cases down by hydrophone, by how far the sighting was from it, by whether the detection named a species, and by whether the nine-in-ten water held the sighting, to show where that water holds too seldom. It chooses no model and writes nothing the build reads.

A case exists only where somebody was watching and reported, so animals heard and never seen are not counted. Many next sightings are themselves reports of what was heard, which the section scores both with and without.

```bash
node scripts/forecast/hydrophones.ts
```

prints the section alone, from the published model, in a few minutes. It fetches the stretch files once, beside the day files.

## A channel the mask closes

The water mask has about 1.1 km of land across the Swinomish Channel near its north end (48.439° to 48.449° N), so the way by water from La Conner to Padilla Bay is 46 km against 6.4 km straight, and no forecast gets through the channel (bd `salish-2adm.5`). [`forecast-model.test.ts`](../../src/forecast-model.test.ts) records it, and fails once the mask is fixed.

## Running it

```bash
node scripts/forecast/run.ts
```

It fetches the day files, the hydrophones' stretch files, the animals' names and the basemap's water mask once, into `node_modules/.cache/forecast/`, chooses the settings and measures the distances ([`tune.ts`](tune.ts)), and writes [the tables](../../docs/research/forecast-scores.md), `tuned.json` and the two files in `src/` that the build reads. It takes about an hour on a desktop computer. The years are at the head of [`run.ts`](run.ts). [`score.test.ts`](score.test.ts) records the figures on the labelled days without the network, so run the script first when a change should move the measured distances or the settings.

[`replay.ts`](replay.ts) replays a day as the build would have forecast it, every five minutes, for the size and time figures in [the runbook](../../docs/runbook/read-path-build.md):

```
node scripts/forecast/replay.ts 2026-09-27 2026-12-12
```

It takes from the published site the day files and the hydrophones' stretch files of each date and the day before, the animals' names and the water mask. `--without-hydrophones` leaves the stretch files out, to see what the track reports alone come to.
