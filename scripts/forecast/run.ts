/**
 * Scores the candidate forecasts over two years of published day files and writes the tables:
 *
 *   node scripts/forecast/run.ts
 *
 * The first year tunes the measured distances and the settings (written to tuned.json, which
 * the test reads, and the parts the build runs with to src/); the second scores every model.
 * Cases of one and of two earlier reports are tuned and scored apart from those of three or more
 * (short.ts), and then all together by the rule the build publishes by (rule.ts). See README.md.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { MOST_ACCURACY_M } from '../../src/forecast-head.ts';
import { forecastsFileText, latestEndOf, makeForecast, publishedReachM, type PublishedModel } from '../../src/forecast-model.ts';
import { countOf, noneDroppedByCount, publishedCases, SCORING, TUNING, type Case } from './cases.ts';
import { datesBetween, fetchDays, readDay, speciesNames, wholeWaterGrid } from './fetch.ts';
import { fixedSection } from './fixed-tables.ts';
import { fetchHeard, heardSection, heardYear } from './hydrophones.ts';
import { scoreFixed, type Size } from './fixed.ts';
import { scoreLabelledDays } from './labelled.ts';
import { builtTableOf, FEWEST_OTHER_SOURCE, pairsOf, QUANTILES, SEARCH_M, tableOf, waterOnly } from './measured.ts';
import { ruleSection, scoreRule, type RuleScored } from './rule.ts';
import { inHeadline, median, scoreCase, summarise } from './score.ts';
import { breakdowns, distanceTables, filterGrid, keptTable, otherDifferences, overall, poolingOf, spreadGrid } from './tables.ts';
import { replayShares } from './shares.ts';
import { repeatedPairs, scoreShort, SHORT, sharesSentence, shortSection, tuneShort, type ByCount } from './short.ts';
import { best, tune, writeTuned } from './tune.ts';

const root = path.join(import.meta.dirname, '../..');
const OUT = path.join(root, 'docs/research/forecast-scores.md');

const began = Date.now();
const failed = await fetchDays([...datesBetween(...TUNING), ...datesBetween(...SCORING)]);
const grid = await wholeWaterGrid();
await fetchHeard();
const names = await speciesNames();

/** A year's cases, told apart by how many earlier reports each has; `cases` is those of three or more. */
function casesIn([first, last]: readonly [string, string]) {
    const byDrop = noneDroppedByCount(), missing: string[] = [];
    const all = datesBetween(first, last).flatMap(date => {
        const file = readDay(date);
        if (!file) { missing.push(failed.has(date) ? `${date} (could not be fetched: ${failed.get(date)})` : `${date} (not fetched: the site answered 404)`); return []; }
        return publishedCases(grid, date, file, byDrop);
    });
    const byCount: ByCount = {one: [], two: [], 'three or more': []};
    for (const c of all) byCount[countOf(c)].push(c);
    return {cases: byCount['three or more'], dropped: byDrop['three or more'], byCount, byDrop, missing};
}

const tuning = casesIn(TUNING);
console.log(`tuning: ${tuning.cases.length} cases`);
const pairs = pairsOf(grid, tuning.cases);
const distances = tableOf(pairs);
const otherSource = tableOf(pairs.filter(p => !p.sameSource), FEWEST_OTHER_SOURCE);
const {tuned, filterTrials, spreadTrials, filterHeld, spreadHeld} = tune(grid, {distances, otherSource}, tuning.cases);
const short = tuneShort(grid, tuned, tuning.byCount);
tuned.filterShort = {one: short.one.chosen.settings, two: short.two.chosen.settings};
/** What the build will run with: written to src/ here, and scored below. */
const model: PublishedModel = {settings: tuned.filterHeld, distances: {one: waterOnly(short.one.own), two: waterOnly(short.two.own)}};
writeTuned(tuned, model.distances);
console.log(`chosen: ${JSON.stringify({filter: tuned.filter, spread: tuned.spread, noDrift: tuned.noDrift, filterHeld, spreadHeld, filterShort: tuned.filterShort})}, ${Math.round((Date.now() - began) / 1000)} s in`);

const scoring = casesIn(SCORING);
console.log(`scoring: ${scoring.cases.length} cases`);
const started = Date.now();
const sizes: Size[][] = [], times: number[] = [];
/** Each case's scores by the rule as published, and the milliseconds its forecast took to make. */
const ruled: RuleScored[] = [], ruleTimes: number[] = [];
/** The measured distances of groups of three reports, scored beside the filter and published nowhere. */
const ofThree = waterOnly(builtTableOf(grid, tuning.cases.filter(c => c.earlier.length === 3)));
/** Scores a headline case by the rule; `fixed` is its scores on the grid already made. */
function addRuled(c: Case, fixed?: Parameters<typeof scoreRule>[3]) {
    ruled.push(scoreRule(grid, model, c, fixed, ofThree));
    const began = performance.now();
    forecastsFileText(grid, [makeForecast(grid, c, model)]);
    ruleTimes.push(performance.now() - began);
}
const scored = scoring.cases.map((c, i) => {
    if (i % 250 === 0) console.log(`${i} scored, ${Math.round((Date.now() - started) / 1000)} s`);
    const s = scoreCase(grid, tuned, c);
    // The grid the file holds is scored on the headline cases alone, being much the slower.
    if (inHeadline(s)) {
        const fixed = scoreFixed(grid, tuned, c);
        Object.assign(s.models, fixed.models);
        sizes.push(fixed.sizes);
        const began = performance.now();
        forecastsFileText(grid, [makeForecast(grid, c, model)]);
        times.push(performance.now() - began);
        addRuled(c, fixed);
    }
    return s;
});
const [scoredOne, scoredTwo] = SHORT.map(count => {
    console.log(`scoring ${scoring.byCount[count].length} cases of ${count}, ${Math.round((Date.now() - started) / 1000)} s`);
    return scoreShort(grid, tuned, short, count, scoring.byCount[count]);
});
for (const c of [...scoring.byCount.one, ...scoring.byCount.two]) if (inHeadline(c)) addRuled(c);
console.log(`scored ${ruled.length} cases by the rule, ${Math.round((Date.now() - started) / 1000)} s`);
const shares = ([['tuning', TUNING], ['scoring', SCORING]] as const)
    .map(([name, dates]) => ({name, shares: replayShares(grid, dates[0], dates[1], readDay)}));
const headline = scored.filter(inHeadline);
const farthest = (c: Case) => publishedReachM(c, latestEndOf(c) + 90 * 60_000, model);
const everyCase = Object.values(scoring.byCount).flat();
const widest = everyCase.reduce((a, b) => farthest(b) > farthest(a) ? b : a);
const memory = JSON.parse(execFileSync(process.execPath, [path.join(import.meta.dirname, 'memory.ts')], {
    input: JSON.stringify({c: {...widest, notEnd: undefined}}),
    encoding: 'utf8',
})) as {loadedMb: number, peakMb: number};
const onFileGrid = fixedSection(headline, sizes, times, memory);
const asPublished = ruleSection(ruled, ruleTimes);
const percent = (x: number) => `${Math.round(x * 100)}%`;
const heard = heardSection([heardYear(grid, model, names, 'tuning', TUNING), heardYear(grid, model, names, 'scoring', SCORING)], names);
console.log(`scored the hydrophones' forecasts, ${Math.round((Date.now() - started) / 1000)} s`);
const nominalShare = median(headline.map(s => s.models['bell']!.nominalShare!));
const sameSourceShare = headline.filter(s => s.sameSource).length / headline.length;
const labelled = scoreLabelledDays(grid, tuned);
const otherCases = headline.filter(s => !s.sameSource);
const foundNoCell = summarise(headline, 'filter').foundNoCell!;
const settingsOf = (s: typeof tuned.spread) => s.trust === 0
    ? `wander ${s.wander}` : `wander ${s.wander}, trust ${s.trust}, persistence ${s.persistMin} min`;
const labelledIn = ([first, last]: readonly [string, string]) => labelled.dates.filter(d => d >= first && d <= last).length;
const inScoringYear = labelledIn(SCORING), inTuningYear = labelledIn(TUNING);

/** Cases whose last or next report states a radius wider than any is read as. */
const wide = (cases: readonly Case[]) => cases.filter(c =>
    [c.earlier[c.earlier.length - 1]!, c.next].some(r => (r.accuracy ?? 0) > MOST_ACCURACY_M)).length;

const counts = (name: string, dates: readonly [string, string], {cases, dropped, missing}: ReturnType<typeof casesIn>) =>
    `| ${name} | ${dates.join(' to ')} | ${missing.join(', ') || 'none'} | ${cases.length} | ${dropped.nextRelayed} | ${dropped.repeat} | ${dropped.tooLate} | ${dropped.outsideMask} | ${dropped.lastOnLand} | ${dropped.nextOnLand} | ${wide(cases)} |`;
const beyondSearch = pairs.filter(p => p.water >= SEARCH_M).length;

const score3 = (x: number) => x.toFixed(3);
const heldOn = ({held, score, met}: {held: number, score: number, met: boolean}) => met
    ? `On the tuning year it held ${(held * 100).toFixed(1)}% and scored ${score3(score)}.`
    : `No setting held 85 to 95 times in 100; this one came nearest to 90, at ${(held * 100).toFixed(1)}%, and scored ${score3(score)}.`;

writeFileSync(OUT, `<!-- Generated by scripts/forecast/run.ts; do not edit. -->

# Scores of candidate forecasts

*Generated by \`node scripts/forecast/run.ts\`, from the day files the site had published. Do not edit this file; change the script and run it again. What is scored and why is in [scripts/forecast/README.md](../../scripts/forecast/README.md).*

The score is the natural logarithm of the chance a forecast gave to the water within the next report's radius (its accuracy, or 1,500 m, and at most 20 km), after one part in a hundred of the forecast is made even over the water within reach. Higher is better. "Held 90" is how often the water said to hold the group 90 times in 100 held the next report's point; a ring states only its inside. "Water km²" is the median water in the nine-in-ten area, or in the ring. "No water" is the mean share of the chance on land or otherwise on no water. "No chance" counts cases where even the mixed forecast gave the next report nothing, scored as one cell of the even part.

${sharesSentence(shares[1]!.shares)}

## Cases

| year | dates | days not read | cases | next report relayed | dropped as repeats | dropped, more than 120 min | outside the water mask | last report on land | next report on land | kept, with a radius read as 20 km |
|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|
${counts('tuning', TUNING, tuning)}
${counts('scoring', SCORING, scoring)}

A band of horizons, the headline's 10 to 90 minutes among them, runs from its lower edge up to, but not including, its upper edge; cases 120 minutes on or later are dropped. A relayed report, one that only repeats what a hydrophone heard, is at a place someone guessed (decision 128): it is not among a case's earlier reports, and a case whose next report is one is dropped. ${headline.length} cases of the scoring year are the headline. ${scored.filter(s => s.horizonH < 0).length} of its cases have a next report that starts before the latest end of the earlier ones (a bout still being heard); they are in the 0-10 band. In the tuning year, ${beyondSearch} next reports had no route within ${SEARCH_M / 1000} km and are read as that far.

## Kept or not

The rule, from the plan (bd \`salish-2adm\`): a model is kept if it scores higher than the best model so far by more than chance (the 95% interval from redrawing whole tracks lies above zero) and its nine-in-ten water holds the next report between 85 and 95 times in 100. Each model is set against the best of those listed above it that was itself kept, and against the map\'s ring while none is: a model that claims more than it holds is not one to beat. A ring states only its inside, which is read as its nine-in-ten water.

All ${headline.length} headline cases of the scoring year:

${keptTable(headline)}

The ${otherCases.length} of them whose next report is from another source than the last:

${keptTable(otherCases)}

${asPublished}

${shortSection({
    tuning: short,
    scored: {one: scoredOne!, two: scoredTwo!, 'three or more': scored},
    distances,
    published: tuned.filterHeld,
    years: [['tuning', tuning] as const, ['scoring', scoring] as const].map(([name, {byCount, byDrop}]) => ({name, cases: byCount, dropped: byDrop})),
    shares,
    repeatedPairs: repeatedPairs(scoring.byCount.two),
})}

## The scoring year, 10 to 90 minutes

${overall(headline)}

Of the filter's bell curve, a mean ${percent(foundNoCell)} lay on no water within reach, and was shared out over the water that is.

The bell curve's "held 90" is measured on its own nine-in-ten water over the cells: the nearest water by distance that sums to nine tenths of its chance. That is not its nominal radius, the last report's radius plus the travel since, which holds a median ${percent(nominalShare)} of its chance. In ${percent(sameSourceShare)} of these cases the next report is from the last one's source.

${otherDifferences(headline)}

${onFileGrid}

${heard}

## The twelve hand-labelled days, 10 to 90 minutes

The parties of [the labelled days](../../scripts/read-path/fixtures/tracks/README.md), grouped by label, which no joining rule made. A part of a party (a label with a slash) takes the whole party's earlier reports as its history. **These are not an independent check:** ${inScoringYear} of the ${labelled.days} days lie inside the scoring year, so they score the same reports again under another grouping; eight days were chosen because the join rule went wrong on them; and the labels are an unreviewed draft. ${labelled.days} days, ${labelled.scored.filter(inHeadline).length} headline cases of ${labelled.scored.length}; ${labelled.dropped.repeat} dropped as repeats and ${labelled.dropped.nextRelayed} for a relayed next report. ${inTuningYear} of the days fall in the tuning year, so the measured distances have seen them. The labelled rows name no collection, so a repeat is judged on the provider alone.

${overall(labelled.scored.filter(inHeadline))}

${otherDifferences(labelled.scored.filter(inHeadline))}

## The scoring year, broken down

${breakdowns(scored)}

## The settings, chosen on the tuning year

Each setting of a grid was scored on the tuning year's ${tuning.cases.filter(inHeadline).length} headline cases, and the highest deciding score taken. The scoring year was not read to choose anything.

- **The filter:** wander ${tuned.filter.wander}, persistence ${tuned.filter.persistMin} min.
- **Spread with drift:** ${settingsOf(tuned.spread)}. The drift is the velocity of the filter with its settings above.
- **Spread with no drift:** ${settingsOf(tuned.noDrift)}. It is chosen apart, so that it is the best that can be done without heading.

Two more are chosen among only the settings whose nine-in-ten water held the tuning year's next reports between 85 and 95 times in 100:

- **The filter, tuned to hold:** wander ${tuned.filterHeld.wander}, persistence ${tuned.filterHeld.persistMin} min, radius times ${tuned.filterHeld.widen}. ${heldOn(filterHeld)}
- **Spread with drift, tuned to hold:** ${settingsOf(tuned.spreadHeld)}. ${heldOn(spreadHeld)}

The filter's scores on the tuning year, with in brackets how often the nine-in-ten water held, by wander multiple (rows), persistence time (the research note's grid) and multiple of the forecast's radius:

${filterGrid(filterTrials)}

The spreading's scores on the tuning year, likewise. The best score of all of them is ${score3(best(spreadTrials).score)}.

${spreadGrid(spreadTrials)}

## The measured distances (tuning year), km

A band with fewer than 20 cases of a species takes every species' distances. The forecast reads between the middles of the bands.

${distanceTables(distances)}

The finer shape's distances, by water:

${distanceTables(distances, QUANTILES, ['water'])}

## The distances from next reports of another source (tuning year), km

The same, from only the tuning year's cases whose next report is from another source than the last. The count is of those cases. A species or band with fewer than ${FEWEST_OTHER_SOURCE} is pooled:

${poolingOf(otherSource)}

${distanceTables(otherSource, undefined, ['water'])}
`);
console.log(`wrote ${path.relative(root, OUT)}`);
console.log(keptTable(headline));
console.log(keptTable(otherCases));
console.log(overall(headline));
console.log(overall(otherCases));
console.log(onFileGrid);
console.log(asPublished);
console.log(heard);
console.log(JSON.stringify(shares));
console.log(`the whole run took ${Math.round((Date.now() - began) / 1000)} s`);
