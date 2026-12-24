# Forecast scoring

Scores candidate forecasts of where a group of whales will be, so that a change to a forecast is judged by one number named beforehand (bd `salish-2adm`, step 0; decision 147 says why the forecast is scored this way and what the scores cannot say). Nothing here changes what the site or the build publishes.

## What is scored

A **case** is a group's earlier reports and its next report: the forecast is asked for the time of the next report, from the earlier ones alone. Groups are the published tracks, a forked track one chain at a time ([`cases.ts`](cases.ts) says which cases are left out, and why). A **model** gives a chance to each 500 m cell of water around the last report ([`models.ts`](models.ts)).

The **deciding score** is the logarithm of the chance the model gave to the water within the next report's own radius, after a small even share over everything within reach is mixed in, so that a miss is costly and not infinitely so. Averaged over cases 10 to 90 minutes on, it rewards a forecast for being right and narrow together. The other figures (how often the water said to hold the group did, how much water that is, how much chance fell on land) are read beside it ([`score.ts`](score.ts)).

The measured distances are tuned on one year and every model is scored on the next; the hand-labelled days are a second, small set whose parties no joining rule made.

## Running it

```bash
run-tests node scripts/forecast/run.ts
```

It fetches the day files and the basemap's water mask once, into `node_modules/.cache/forecast/`, and writes [the tables](../../docs/research/forecast-scores.md) and `measured-distances.json`. The years are at the head of [`run.ts`](run.ts). [`score.test.ts`](score.test.ts) records the figures on the labelled days without the network, so run the script first when a change should move the measured distances.
