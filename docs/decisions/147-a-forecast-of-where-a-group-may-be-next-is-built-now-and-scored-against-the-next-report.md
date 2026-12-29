# 147 — A forecast of where a group may be next is built now, scored against the next report, and improved when better positions exist

**Status:** accepted, amended on 2026-12-26 (a relayed report is neither an earlier report nor a next report; see "Amended" below) · **Decided:** 2026-12-24, by Peter · **Work:** bd `salish-2adm` (its design section holds the plan, which this record does not decide) · **Amends:** [103](103-what-a-port-needs-is-where-whales-may-be-next.md) (when to start), [124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) (what waits for independent positions) · **Relates:** [146](146-the-sidebar-opens-with-what-is-happening-now.md) (the "Now" list, and the shading it left open)

## Context

[103](103-what-a-port-needs-is-where-whales-may-be-next.md) decided that what a port needs is our best judgement of where whales may be in the next half hour, and that the basic version is the pair of rings the map draws around a track's last report. It scheduled nothing. Since then the design pass on what is happening now (bd `salish-zwdo`) has asked for the same thing from the other side: water shaded where whales likely still are, in place of the rings.

[124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) decided that reports are placed by simple readings, and that cleverer methods wait until the simple ones have been scored against positions that do not come from the reports. One of the methods it names as waiting is estimating positions along a track with a movement model. A forecast uses the same kind of model, so it was unclear whether a forecast waits too.

Two measurements bear on the answer.

- **A movement model forecasts the next report better than staying put.** On a year of tracks, a filter in which the group keeps its velocity for a while was 259 m closer (median) at 10 to 30 minutes after the last report and 732 m closer at 30 to 60; under 10 minutes it was no better, and past an hour it was not shown to be. The water it said would hold the group nine times in ten held the next report 92% of the time. A ring like the map's, but starting at the last report's own radius where the map's starts at nothing, held it 86%; the map's own ring was not measured ([the research note](../research/joining-and-drawing-tracks-when-reports-are-areas.md), section 4). Those figures are for a circle on a flat map that takes no account of land, and the scripts behind them were not kept.
- **Independent positions cover little of the sea.** In NOAA's AIS for 2025, a confirmed whale-watch boat was within 2 km and 15 minutes of 33% of the reports in the San Juans and Haro Strait and 12% of those in Puget Sound, and of under 5% anywhere from November to February (bd `salish-quqf.5`). Puget Sound in winter is where the Southern Residents, most of the reports and the ships are.

## Decision

**The forecast is built now.** Peter: "forecast now. we can improve the model if/when we get better ground truth."

**124's wait does not cover it.** That wait is on changing where a report is shown to have been. A forecast changes no report: it says where the group may be next. Estimating better positions for past reports from their neighbours on a track still waits, as 124 has it.

**The scoring is built first, and checked in.** A forecast made from a track's earlier reports is scored against where the track's next report was: how often the water said to hold the group so many times in a hundred did hold it, how much water that is, and how far the likeliest place was from the report. Each step of the model is kept only if it scores better on reports it was not tuned on. This is 124's reason applied to a forecast: nobody can judge a method without something to score it against.

**Better positions change the model, not the decision to have one.** When boats' positions or anything else independent of the reports can be scored against, the forecast is scored against them too, and revised by what they show.

**What the forecast needs from draft [PR #858](https://github.com/salish-sea/salishsea-io/pull/858) comes onto `main` with it.** That pull request, never merged, has the build work out how far each cell of water is from a track's last report by water, write that onto the report, and have the map draw the ring as a contour of it. The forecast needs at least the search for distance by water. The ring drawing is left behind if the shading replaces the rings.

## Rejected

- **Waiting for independent positions.** They exist for the San Juans in summer and hardly at all for Puget Sound in winter, so the wait would have no end where the forecast matters most. A forecast can be judged now against the next report, with that score's limits stated.
- **Building it without the scoring.** November's figures cannot be reproduced, so a new forecast could not be compared with the ring or with staying put.

## What the score can't say

- The next report is a reading good to about 1.5 km, and it exists only where someone was watching. The score says how well a forecast predicts reports, which is not quite where the animals were.
- A track is made by a rule that joins reports the animals could have swum between, so a group that moved faster than the rule allows is on another track and is never scored.

## Undecided

- **The design.** The plan in `salish-2adm` proposes a probability for each cell of water, built in steps. A record follows when the first step's scores are in.
- **How long after the last report a forecast is shown,** and what it costs in the day file. Both are to be chosen from the scores.
- **How a forecast reaches a port system,** which 103 left open.

## Consequences

- [103](103-what-a-port-needs-is-where-whales-may-be-next.md) is amended: its "when to start" is now.
- [124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) is amended: a forecast is not one of the methods that wait.
- The steps are filed as children of `salish-2adm`, the scoring first.

## Amended (2026-12-26): a relayed report is neither an earlier report nor a next report

A report that only relays what a hydrophone heard is at a place someone guessed ([128](128-a-report-that-only-repeats-what-an-orcasound-hydrophone-heard-leaves-its-tracks-line.md)), and the build makes no forecast from one. The scoring's cases took a track's reports as they were, so such a report could be among a case's earlier reports, could be the report a forecast was made from, and could be the next report a forecast was scored against (bd `salish-2adm.8`). What was scored was then not what is published.

- **The earlier reports of a case are those the build would make a forecast from,** by the build's own test (`isPosition` in `src/forecast-head.ts`, which the build and the scoring now both import). A relayed report is not among them, is not the report a forecast is made from, and does not count towards how many there are.
- **A case whose next report is relayed is dropped,** and the tables count those. This goes beyond what the build does and rests on 128 alone: a relayed report does not say where the animals were, so it is not evidence for or against a forecast. It was proposed by the assistant while building `salish-2adm.8` and is in a commit of its own.

Neither was chosen by its effect on the scores. The settings chosen on the tuning year did not change. The measured distances for groups of one and two reports, which the build publishes, did: among the distances that hold a group nine times in ten or more, by at most 196 m at horizons under 90 minutes.
