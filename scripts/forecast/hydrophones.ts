/**
 * Scores forecasts of where the whales a hydrophone heard are, against the next sighting of the
 * species nearby (hydrophone-cases.ts), and writes the section of docs/research/forecast-scores.md
 * that says how (bd `salish-2adm.7`). run.ts writes the section; run by itself this prints it,
 * from the model the build publishes, in a few minutes:
 *
 *     node scripts/forecast/hydrophones.ts
 *
 * It measures and chooses nothing: no setting or table is read from these cases.
 */
import { radiusOf, speciesOf } from '../../src/forecast-head.ts';
import {
    maskCellKm2, measuredCells, measuredReachM, publishedCells, PUBLISHED, publishedReachM, toGridCells, type Field, type PublishedModel,
} from '../../src/forecast-model.ts';
import { shadeOf, type CellChance } from '../../src/forecast.ts';
import type { LonLat, WaterGrid } from '../../src/sea-distance.ts';
import { CETACEA } from '../../src/stretches.ts';
import type { ScientificNames } from '../read-path/forecasts.ts';
import { SCORING, TUNING } from './cases.ts';
import { datesBetween, fetchDays, readDay, readStretches, speciesNames, wholeWaterGrid } from './fetch.ts';
import { scoringOf } from './fixed.ts';
import { byWater, dayBefore, hydrophoneCases, inStraightLine, NEAR_M, saysOnlyHeard, type HeardCase, type HeardDropped } from './hydrophone-cases.ts';
import { bandName, bandOf, BANDS_MIN, quantile } from './measured.ts';
import { BEYOND_RANGE_M, SHARES } from './models.ts';
import { difference, HONEST, inHeadline, redrawn, summarise, type ModelScore } from './score.ts';
import { interval, km, score, table } from './tables.ts';

/** Fewer headline cases than this in either year and no interval is given. */
const FEWEST_HEADLINE = 50;

/** The models compared, the first being what the build publishes. */
export const HEARD_MODELS = [
    ['published', 'as published: the filter from one bout'],
    ['measured', 'measured distances of a one-report group'],
    ['falloff', 'even over the hearing range, falling off beyond'],
    ['stay', 'staying put: even over the hearing range'],
] as const;

export type HeardScored = {
    track: string,
    horizonH: number,
    hydrophone: string,
    heard: string,
    sighting: string,
    /** The sighting's species. */
    seen: string,
    /** From the hydrophone to the sighting by water, and the hearing range. */
    metres: number,
    rangeM: number,
    /** Whether the sighting's text reads as of animals only heard. */
    onlyHeard: boolean,
    models: Record<string, ModelScore>,
};

/** The chance on each grid cell where a mask cell's weight goes by its distance by water from the hydrophone, out to `farM`, and by its area. */
function shapeCells(grid: WaterGrid, field: Field, farM: number, weight: (metres: number) => number): CellChance[] {
    const indices: number[] = [], weights: number[] = [];
    let total = 0;
    field.metres.forEach((metres, k) => {
        if (!(metres <= farM)) return;
        const w = weight(metres) * maskCellKm2(grid, field.r0 + Math.floor(k / field.w));
        if (!(w > 0)) return;
        indices.push(k);
        weights.push(w);
        total += w;
    });
    return toGridCells(grid, field, indices, weights.map(w => w / total));
}

/** How far beyond the hearing range the chance that falls off is taken; past it there is under a millionth. */
const FALLOFF_M = 3000;

/** A case's score by each of HEARD_MODELS, at the time of the sighting, on the grid the forecasts file holds. */
export function scoreHeard(grid: WaterGrid, model: PublishedModel, c: HeardCase): HeardScored {
    const at = c.next.observed_at_ms, rangeM = radiusOf(c.earlier[0]!), table = model.distances.one;
    // An even spread's cells count as equally dense (`heldBy` in fixed.ts).
    const scoring = scoringOf(grid, c, Math.max(publishedReachM(c, at, model), measuredReachM(c, at, table), rangeM + FALLOFF_M), 1e-9);
    const scored = (cells: CellChance[], centre: LonLat) =>
        scoring.score(shadeOf(cells.map(({col, row, chance, waterKm2}) => ({col, row, perKm2: chance / waterKm2}))), centre, cells);
    const published = publishedCells(grid, c, at, model, scoring.field), measured = measuredCells(grid, c, at, table, scoring.field);
    const falloff = shapeCells(grid, scoring.field, rangeM + FALLOFF_M, m => Math.exp(-(Math.max(0, m - rangeM) ** 2) / (2 * BEYOND_RANGE_M ** 2)));
    const stay = shapeCells(grid, scoring.field, rangeM, () => 1);
    return {
        track: c.track, horizonH: c.horizonH, hydrophone: c.hydrophone, heard: c.heard, sighting: c.next.id,
        seen: speciesOf(c.next.taxon.scientific_name), metres: c.metres, rangeM, onlyHeard: saysOnlyHeard(c.next),
        models: {
            published: scored(published.cells, published.centre),
            measured: scored(measured.cells, measured.centre),
            falloff: scored(falloff, c.lastPoint),
            stay: scored(stay, c.lastPoint),
        },
    };
}

type Year = {
    name: string,
    dates: readonly [string, string],
    scored: HeardScored[],
    dropped: HeardDropped,
    /** The cases there would be with nearness judged in a straight line. */
    inLine: {cases: number, headline: number},
    /** The headline cases whose sighting's text reads as of animals only heard. */
    onlyHeard: number,
    /** The cases there would be, scored, were such reports taken for no sighting. */
    seen: HeardScored[],
    /** Dates with no day file read, and with no stretch file. */
    noReports: number,
    noStretches: number,
};

/** A year's cases, scored; `fetchHeard` comes first. */
export function heardYear(grid: WaterGrid, model: PublishedModel, names: ScientificNames, name: string, [first, last]: readonly [string, string]): Year {
    const dates = datesBetween(first, last), days = {reports: readDay, stretches: memoized(readStretches)};
    const near = byWater(grid);
    const {cases, dropped} = hydrophoneCases(grid, dates, days, names, near);
    const line = hydrophoneCases(grid, dates, days, names, inStraightLine).cases;
    const scored = cases.map(c => scoreHeard(grid, model, c));
    const known = new Map(scored.map(c => [`${c.track} ${c.heard} ${c.sighting}`, c]));
    const seen = hydrophoneCases(grid, dates, days, names, near, saysOnlyHeard).cases
        .map(c => known.get(`${c.track} ${c.heard} ${c.next.id}`) ?? scoreHeard(grid, model, c));
    return {
        name, dates: [first, last], scored, dropped, seen,
        onlyHeard: cases.filter(c => inHeadline(c) && saysOnlyHeard(c.next)).length,
        inLine: {cases: line.length, headline: line.filter(inHeadline).length},
        noReports: dates.filter(d => days.reports(d) === null).length,
        noStretches: dates.filter(d => days.stretches(d) === null).length,
    };
}

function memoized<T>(read: (date: string) => T): (date: string) => T {
    const known = new Map<string, T>();
    return date => {
        if (!known.has(date)) known.set(date, read(date));
        return known.get(date)!;
    };
}

/**
 * Fetches what the hydrophones' cases read. A day file that could not be had is left to the
 * tables, which count the dates not read; a stretch file is not, since a date without one reads
 * as a date with no detections.
 */
export async function fetchHeard(): Promise<void> {
    const dates = [dayBefore(TUNING[0]), ...datesBetween(...TUNING), ...datesBetween(...SCORING)];
    await fetchDays(dates);
    const failed = await fetchDays(dates, 'stretches');
    if (failed.size) throw new Error(`could not fetch the stretch files of ${[...failed.keys()].join(', ')}; run again for those`);
}

const percent = (x: number) => `${(x * 100).toFixed(1)}%`;
const count = <T>(items: readonly T[], of: (item: T) => boolean) => `${items.filter(of).length}`;

/** The headline table of one year: each model's figures, and the published one set against the others. */
function headlineTable(scored: readonly HeardScored[], intervals: boolean): string {
    const headline = scored.filter(inHeadline);
    if (headline.length === 0) return 'No cases.';
    const rows = HEARD_MODELS.map(([key, label]) => {
        const s = summarise(headline, key), own = redrawn(headline, c => c.models[key]!.score);
        const against = key === 'published' ? '' : interval(intervals ? difference(headline, 'published', key) : {by: summarise(headline, 'published').score - s.score});
        return [label, intervals && own.low !== undefined ? `${score(s.score)} (${score(own.low)} to ${score(own.high!)})` : score(s.score),
            against, ...SHARES.map(l => percent(s.held[l]!)), km(s.waterKm2)];
    });
    return table(['forecast', intervals ? 'score (95%)' : 'score', intervals ? 'published less this (95%)' : 'published less this', ...SHARES.map(l => `held ${l}`), 'water km²'], rows);
}

/** Every band's score by each model, and how often the published one's nine-in-ten water held. */
function bandTable({scored}: Year): string {
    return table(['horizon', 'cases', ...HEARD_MODELS.map(([, label]) => `score: ${label}`), 'held 90: as published'], BANDS_MIN.flatMap((_, i) => {
        const some = scored.filter(c => bandOf(c.horizonH) === i);
        return some.length === 0 ? [] : [[
            bandName(i), `${some.length}`, ...HEARD_MODELS.map(([key]) => score(summarise(some, key).score)),
            percent(summarise(some, 'published').held[90]!),
        ]];
    }));
}

/** Whether any other model scored higher than the published one on the tuning year, and what the scoring year then shows. */
function verdictText(tuning: Year, scoring: Year, intervals: boolean): string {
    const [t, s] = [tuning, scoring].map(y => y.scored.filter(inHeadline));
    if (!t!.length || !s!.length) return '';
    const higher = HEARD_MODELS.slice(1).filter(([key]) => difference(t!, key, 'published').by > 0);
    if (higher.length === 0) return `On the tuning year none of the other three scored higher than the published forecast.`;
    return higher.map(([key, label]) => {
        const shown = difference(s!, key, 'published'), held = summarise(s!, key).held[90]!;
        const chance = !intervals || shown.low === undefined ? '' : shown.low > 0 ? ', by more than chance' : shown.high! < 0 ? ', lower by more than chance' : ', which is not more than chance';
        return `On the tuning year "${label}" scored higher than the published forecast. On the scoring year it scored ${shown.by >= 0 ? 'higher' : 'lower'} by ${Math.abs(shown.by).toFixed(3)}${chance}, and its nine-in-ten water held ${percent(held)}, ${held >= HONEST[0] && held <= HONEST[1] ? 'within' : 'outside'} 85 to 95 times in 100.`;
    }).join(' ');
}

/** A table of the cases of each year by some property of a case. */
function casesBy(head: string, years: readonly Year[], keyOf: (c: HeardScored) => string, label: (key: string) => string = k => k): string {
    const keys = [...new Set(years.flatMap(y => y.scored.map(keyOf)))].sort();
    return table([head, ...years.flatMap(y => [`${y.name}: cases`, `${y.name}: headline`])], keys.map(key => [
        label(key),
        ...years.flatMap(y => [count(y.scored, c => keyOf(c) === key), count(y.scored, c => keyOf(c) === key && inHeadline(c))]),
    ]));
}

/** The cases asked about so soon after the detection that the animals can have travelled little. */
const inFirstBand = (c: {horizonH: number}) => bandOf(c.horizonH) === 0;

/** The two sets of cases each breakdown is made over. */
const SETS = [
    ['10 to 90 minutes', inHeadline],
    [bandName(0).replace('-', ' to ').replace('min', 'minutes'), inFirstBand],
] as const;

/** The cases of each value of some property, in order of the value; a value with no case has no entry. */
export function groupedBy<T>(items: readonly T[], keyOf: (item: T) => string): [string, T[]][] {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const key = keyOf(item), group = groups.get(key);
        if (group) group.push(item); else groups.set(key, [item]);
    }
    return [...groups].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}

const quantiles = (values: readonly number[], shares: readonly number[]) => {
    const sorted = values.toSorted((a, b) => a - b);
    return shares.map(q => quantile(sorted, q));
};

/** How far the sightings of these cases, at least one, were from their hydrophones. */
export function distancesOf(cases: readonly Pick<HeardScored, 'metres' | 'rangeM'>[]) {
    return {
        cases: cases.length,
        /** The smallest and largest hearing range among them. */
        rangeM: [Math.min(...cases.map(c => c.rangeM)), Math.max(...cases.map(c => c.rangeM))] as const,
        inside: cases.filter(c => c.metres <= c.rangeM).length / cases.length,
        /** The median and the 80th, 90th and 95th percentiles. */
        atM: quantiles(cases.map(c => c.metres), [0.5, 0.8, 0.9, 0.95]),
    };
}

/** The cases whose sighting the published nine-in-ten water held, and those it did not: each set's count and quartiles of distance. */
export function heldAndMissed<C extends Pick<HeardScored, 'metres' | 'models'>>(cases: readonly C[]) {
    return ([['held', true], ['missed', false]] as const).map(([name, held]) => {
        const some = cases.filter(c => !!c.models['published']!.held[90] === held);
        return {name, cases: some, quartilesM: some.length === 0 ? null : quantiles(some.map(c => c.metres), [0.25, 0.5, 0.75])};
    });
}

const heldHead = SHARES.map(l => `held ${l}`);
const heldCells = (cases: readonly HeardScored[]) => SHARES.map(l => percent(summarise(cases, 'published').held[l]!));

function byHydrophoneTable(cases: readonly HeardScored[]): string {
    if (cases.length === 0) return 'No cases.';
    const rows = [...groupedBy(cases, c => c.hydrophone), ['every hydrophone', cases] as const].map(([name, some]) => [
        name, `${some.length}`, score(summarise(some, 'published').score), score(summarise(some, 'measured').score), ...heldCells(some),
    ]);
    return table(['hydrophone', 'cases', 'score: as published', 'score: measured distances', ...heldHead], rows);
}

function distanceFromTable(cases: readonly HeardScored[]): string {
    if (cases.length === 0) return 'No cases.';
    const rows = [...groupedBy(cases, c => c.hydrophone), ['every hydrophone', cases] as const].map(([name, some]) => {
        const d = distancesOf(some), [low, high] = d.rangeM.map(m => km(m / 1000));
        return [name, low === high ? low! : `${low} to ${high}`, `${d.cases}`, percent(d.inside), ...d.atM.map(m => km(m / 1000))];
    });
    return table(['hydrophone', 'hearing range, km', 'cases', 'inside the hearing range', 'median km', '80th, km', '90th, km', '95th, km'], rows);
}

/** Each year and set of cases, the scoring year first. */
const yearsAndSets = ([tuning, scoring]: readonly [Year, Year]) =>
    [scoring, tuning].flatMap(y => SETS.map(([minutes, of]) => ({year: y.name, minutes, cases: y.scored.filter(of)})));

function namedOrNotTable(years: readonly [Year, Year]): string {
    const rows = yearsAndSets(years).flatMap(({year, minutes, cases}) =>
        ([['a species', false], ['only a whale', true]] as const).flatMap(([label, whale]) => {
            const some = cases.filter(c => (c.heard === CETACEA) === whale);
            return some.length === 0 ? [] : [[year, minutes, label, `${some.length}`, score(summarise(some, 'published').score), ...heldCells(some)]];
        }));
    return table(['year', 'after the detection', 'the detection names', 'cases', 'score: as published', ...heldHead], rows);
}

function matchedToWhaleTable(years: readonly [Year, Year]): string {
    const sets = yearsAndSets(years).map(s => ({...s, cases: s.cases.filter(c => c.heard === CETACEA)}));
    const species = groupedBy(sets.flatMap(s => s.cases), c => c.seen).map(([name]) => name);
    return table(['species sighted', ...sets.map(s => `${s.year}, ${s.minutes}`)],
        species.map(name => [name, ...sets.map(s => count(s.cases, c => c.seen === name))]));
}

function missesTable(years: readonly [Year, Year]): string {
    const rows = yearsAndSets(years).flatMap(({year, minutes, cases}) => heldAndMissed(cases).map(({name, cases: some, quartilesM}) => [
        year, minutes, name, `${some.length}`, ...(quartilesM?.map(m => km(m / 1000)) ?? ['', '', '']),
        count(some, c => c.heard === CETACEA), count(some, c => c.onlyHeard),
    ]));
    return table(['year', 'after the detection', 'the sighting was', 'cases', '25th, km', 'median km', '75th, km', 'detection names only a whale', 'text reads as only heard'], rows);
}

/** The published forecast's cases broken down, to tell why its nine-in-ten water holds too seldom. */
function breakdownText(years: readonly [Year, Year]): string {
    const eachSet = (make: (cases: readonly HeardScored[]) => string) => yearsAndSets(years)
        .map(({year, minutes, cases}) => `The ${year} year, ${minutes} after the detection:\n\n${make(cases)}`).join('\n\n');
    return `### The published forecast broken down

The tables below break the published forecast's cases down, to show where its water holds the next sighting less often than it says. Each is given for the headline cases and for those ${SETS[1][0]} after the detection, when the animals can have travelled little.

#### By hydrophone

This table shows whether the shortfall is at one or two hydrophones. The counts are small, so no intervals are given.

${eachSet(byHydrophoneTable)}

#### How far the sighting was from the hydrophone

This table tests the hearing range directly, with the distance by water that decides whether a sighting is near. A percentile is the smallest distance that that share of the cases do not pass.

${eachSet(distanceFromTable)}

#### Detections that name a species, and those that name only a whale

This table shows whether the shortfall is where any whale's sighting is taken to be of what was heard.

${namedOrNotTable(years)}

The next table gives the species sighted in the cases whose detection names only a whale.

${matchedToWhaleTable(years)}

#### The sightings the nine-in-ten water held and missed

This table sets the sightings the published nine-in-ten water missed beside those it held, to show how much farther off they were and what else differs.

${missesTable(years)}`;
}

export function heardSection(years: readonly [Year, Year], names: ScientificNames): string {
    const [tuning, scoring] = years;
    const headlines = years.map(y => y.scored.filter(inHeadline));
    const intervals = headlines.every(h => h.length >= FEWEST_HEADLINE);
    const counted = years.map((y, i) => `${headlines[i]!.length} in the ${y.name} year`).join(' and ');
    const species = (id: string) => id === CETACEA ? 'only a whale (Cetacea)' : names.get(id) ?? id;
    const counts = table(['year', 'dates', 'dates with no day file', 'dates with no stretch file', 'cases', 'headline', 'hydrophone-days in the headline', 'sightings in the headline', 'cases in a straight line', 'headline in a straight line'],
        years.map((y, i) => [y.name, y.dates.join(' to '), `${y.noReports}`, `${y.noStretches}`, `${y.scored.length}`, `${headlines[i]!.length}`,
            `${new Set(headlines[i]!.map(c => c.track)).size}`, `${new Set(headlines[i]!.map(c => c.sighting)).size}`, `${y.inLine.cases}`, `${y.inLine.headline}`]));
    const left = table(['year', 'not the first sighting after its detection', 'detection two hours or more before', 'detection the day before, sighting from 01:00', 'outside the water mask', 'hydrophone with no water near', 'sighting on land', 'relayed report', 'a bout'],
        years.map(({name, dropped: d}) => [name, ...[d.alreadyUsed, d.tooLate, d.notPublished, d.outsideMask, d.lastOnLand, d.nextOnLand, d.relayed, d.bout].map(String)]));
    // The second pair of tables has fewer cases, so whether to give intervals is asked again of those.
    const seenIntervals = years.every(y => y.seen.filter(inHeadline).length >= FEWEST_HEADLINE);
    return `## Hydrophones' forecasts

${intervals ? '' : `**There are too few cases to choose by: ${counted} in the headline, fewer than ${FEWEST_HEADLINE} in one of them.** The figures below are given without intervals.\n\n`}The headline has ${counted}.

A hydrophone's detections are on no track, so its forecast has no track's next report to be scored against. It is scored against the next sighting of the species within ${NEAR_M / 1000} km (decision 149). **A case exists only where somebody was watching and reported within two hours.** Animals that were heard and never seen are not counted, and a hydrophone with many watchers near it has many more cases than one with few, as the table by hydrophone shows. These figures say where whales were next reported, which is not the same as where the whales were.

A **case** is a sighting that is a position and not a bout, of what a hydrophone heard, within ${NEAR_M / 1000} km of it by water, and less than two hours after its latest detection of that at or before the sighting. Only the first such sighting after a detection makes a case with it. The ${NEAR_M / 1000} km is by water because whales travel by water, and a sighting across a neck of land is much farther for them than it looks; the counts in a straight line are beside them. "Of what was heard" is read as the "Now" list reads it: the same species (a killer whale detection matches a sighting of any ecotype), and any whale where the detections name only a whale. The forecast is made by the build's own code, from a bout at the hydrophone at that detection with the hearing range as its radius, asked about at the sighting's time, and scored as [the rule's](#the-rule-as-published) is, on the grid the forecasts file holds. The stretch files are read as the site serves them now, so a detection that was rejected or settled as another species later is read as it stands today. The intervals redraw whole hydrophone-days. One sighting near two hydrophones, or matching both a species and the detections of only a whale, is in two cases, which the intervals do not allow for.

${counts}

What made no case, counted once for each sighting, hydrophone and species heard. All but the last two columns count sightings; the last two count reports that are not sightings and came within the two hours. From 01:00 Pacific the build no longer reads the day before's stretches, so a sighting from then on whose latest detection was that day has no published forecast to score.

${left}

### By hydrophone

${casesBy('hydrophone', years, c => c.hydrophone)}

### By what was heard

${casesBy('heard', years, c => c.heard, species)}

### The scoring year, 10 to 90 minutes

${headlineTable(scoring.scored, intervals)}

### The tuning year, 10 to 90 minutes

No setting or table of any of these forecasts was chosen from these cases. The measured distances and the filter's settings were chosen from the tuning year's track cases.

${headlineTable(tuning.scored, intervals)}

${verdictText(tuning, scoring, intervals)} Nothing the build publishes is changed by these figures.

### Without the reports that only speak of hearing

A next sighting is a report the build forecasts from, and many of those are of what was heard: ${years.map((y, i) => `${y.onlyHeard} of the ${headlines[i]!.length} headline cases of the ${y.name} year`).join(' and ')} have one whose text reads as of animals only heard ([src/heard.ts](../../src/heard.ts)). Their points are a person's guess, and some repeat what the hydrophone itself heard, but the whole text is not understood well enough to call them relayed. The tables here take such a report for no sighting at all, so that a detection's case is with the next sighting after it that does not read so.

The scoring year, ${scoring.seen.filter(inHeadline).length} headline cases:

${headlineTable(scoring.seen, seenIntervals)}

The tuning year, ${tuning.seen.filter(inHeadline).length} headline cases:

${headlineTable(tuning.seen, seenIntervals)}

### The other horizons

The scoring year:

${bandTable(scoring)}

The tuning year:

${bandTable(tuning)}

The forecast that falls off beyond the hearing range has the standard deviation the spreading starts a bout with (\`BEYOND_RANGE_M\` in [models.ts](../../scripts/forecast/models.ts)); it and staying put do not widen with time.

${breakdownText(years)}`;
}

async function main() {
    await fetchHeard();
    const grid = await wholeWaterGrid(), names = await speciesNames();
    const years = [heardYear(grid, PUBLISHED, names, 'tuning', TUNING), heardYear(grid, PUBLISHED, names, 'scoring', SCORING)] as const;
    console.log(heardSection(years, names));
}

if (import.meta.main) await main();
