# Forecast scoring

Scores candidate forecasts of where a group of whales will be, so that a change to a forecast is judged by one number named beforehand (bd `salish-2adm`, step 0; decision 147 says why the forecast is scored this way and what the scores cannot say). Nothing here changes what the site or the build publishes.

The model to be published is not here. It is in `src/`, where the build can run it and this scoring imports it: [`forecast-model.ts`](../../src/forecast-model.ts) (the model and the fixed grid it is published on), [`forecast-filter.ts`](../../src/forecast-filter.ts) (the filter, which was `filter.ts` here) and [`forecast-head.ts`](../../src/forecast-head.ts) (what a forecast is made from). [`forecast.ts`](../../src/forecast.ts) writes and reads the forecasts file, and is the only one of them for the browser. Its settings are the ones [`tune.ts`](tune.ts) chooses for the filter tuned to hold, in `tuned.json`.

## What is scored

A **case** is a group's earlier reports and its next report: the forecast is asked for the time of the next report, from the earlier ones alone. Groups are the published tracks, a forked track one chain at a time ([`cases.ts`](cases.ts) says which cases are left out, and why). A **model** gives a chance to each 500 m cell around the last report ([`models.ts`](models.ts)).

The **deciding score** is the logarithm of the chance the model gave to the water within the next report's own radius, after a small even share over everything within reach is mixed in, so that a miss is costly and not infinitely so. Averaged over cases 10 to 90 minutes on, it rewards a forecast for being right and narrow together. The other figures (how often the water said to hold the group did, how much water that is, how much chance fell on land) are read beside it ([`score.ts`](score.ts)).

The measured distances and the settings are chosen on one year and every model is scored on the next; the hand-labelled days are a second, small set whose parties no joining rule made. A model is **kept** if it scores higher than the best kept before it by more than chance and its nine-in-ten water holds the next report 85 to 95 times in 100; the tables say which are.

## One and two earlier reports

The site forecasts every group, and most have only one or two reports, so those are scored too, each count apart from three or more ([`cases.ts`](cases.ts)). The settings, the measured distances and the models kept for three or more were chosen on those cases alone, and every other table is still of them. For one and for two earlier reports the filter has settings of its own, chosen on the tuning year's cases of that count by the rule for tuned to hold, and a table of measured distances read from them ([`short.ts`](short.ts)). Nothing publishes either. [`shares.ts`](shares.ts) replays the day files to say how many of the forecasts in the published file are of each count.

## The models that use heading

**The filter** ([`forecast-filter.ts`](../../src/forecast-filter.ts)) is the research note's smoother with persisting velocity, run forward only. It gives a predicted centre and how sure it is, and the forecast is a bell curve round that centre, by straight line, on the water within reach.

**The spreading** ([`spread.ts`](spread.ts)) starts from the chance at the moment of the last report: the finer measured shape at a horizon of zero, or, after a bout, even chance over the water in hearing range, falling off beyond it. Time then goes in steps of at most three minutes, shorter where the chance spreads fast. In each step the chance first drifts with the filter's velocity, of which only a part may be trusted and which fades over the persistence time. The drift is added up and the chance moves a whole cell each time it comes to half of one, so that drifting does not itself spread it. Then every cell passes a little of its chance to the eight cells round it, four times as much to the four that share a side as to the four at its corners, in amounts that make the variance grow steadily, as a random walk's does. Chance passes only between cells joined by water (a straight line in water, or a way by water no longer than twice that) and only among the cells within reach; what would have gone elsewhere stays where it was. So the chance always totals one, none crosses land, and the same inputs give the same answer. A channel so narrow that no cell's middle falls in it is closed to the spreading. One forecast, with its search for distance by water, took 17 ms at the median and 61 ms at the 95th percentile on a desktop computer, little more than the measured distances take.

The one without drift is the same with no velocity trusted, its rate of spreading chosen for itself, and shows what heading adds.

**Tuned to hold.** The settings with the highest score can claim more than they hold. The filter and the spreading with drift are therefore each listed a second time, with the best-scoring setting among those whose nine-in-ten water held the tuning year's next reports between 85 and 95 times in 100. The filter has one more setting to widen with there, a multiple of its circle's radius.

## The grid the file holds

The published model is scored a second time on the fixed grid the forecasts file holds (decision 149), beside the finer measured distances as a second witness ([`fixed.ts`](fixed.ts)). There the model is worked out on the water mask's own cells and summed into the grid's, and a cell's chance is taken to lie evenly over its water. The same script scores two things the file adds: blending between the set times it holds, and the whole file written and read back as the browser reads it, which is a cut and rounded picture of the model. It also measures the size of a group's forecast and the time and memory to make one ([`memory.ts`](memory.ts)).

## A channel the mask closes

The water mask has about 1.1 km of land across the Swinomish Channel near its north end (48.439° to 48.449° N), so the way by water from La Conner to Padilla Bay is 46 km against 6.4 km straight, and no forecast gets through the channel (bd `salish-2adm.5`). [`forecast-model.test.ts`](../../src/forecast-model.test.ts) records it, and fails once the mask is fixed.

## Running it

```bash
node scripts/forecast/run.ts
```

It fetches the day files and the basemap's water mask once, into `node_modules/.cache/forecast/`, chooses the settings ([`tune.ts`](tune.ts)), and writes [the tables](../../docs/research/forecast-scores.md) and `tuned.json`. It takes about forty minutes on a desktop computer. The years are at the head of [`run.ts`](run.ts). [`score.test.ts`](score.test.ts) records the figures on the labelled days without the network, so run the script first when a change should move the measured distances or the settings.
