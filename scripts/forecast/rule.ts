/**
 * Scores the rule the build publishes by (src/forecast-model.ts): measured distances for a group
 * of one or two reports whose last is not an area, and otherwise the filter, on the grid the forecasts file holds,
 * over the scoring year's cases of every number of reports. Each case's forecast is made from the
 * reports the build would make it from, and set beside the filter alone over the same cases.
 */
import { coordOf, forecastSpeedKmph, speciesOf } from '../../src/forecast-head.ts';
import {
    FILE_HORIZONS_MIN, forecastCells, FULL_STRENGTH_PER_KM2, latestEndOf, measuredCells, measuredReachM, measuredTableFor,
    publishedCells, publishedReachM, toWater, withinReachM, type PublishedModel,
} from '../../src/forecast-model.ts';
import type { WaterDistanceTable } from '../../src/forecast-measured.ts';
import { shadeOf, UNIT, writeMoment, type CellChance } from '../../src/forecast.ts';
import { isArea } from '../../src/segments.ts';
import type { WaterGrid } from '../../src/sea-distance.ts';
import { isPosition } from '../read-path/forecasts.ts';
import { countOf, COUNTS, type Case, type Count } from './cases.ts';
import { blendKey, fileKey, FIXED, HORIZON_SETS, horizonsScored, PEAK_MIN, scaledKey, scoringOf, type FixedScores } from './fixed.ts';
import { bandName, bandOf, BANDS_MIN, quantile } from './measured.ts';
import { SHARES } from './models.ts';
import { difference, HONEST, inHeadline, mean, summarise, type ModelScore, type Scored } from './score.ts';
import { interval, km, score, table } from './tables.ts';

/** The `models` keys of a case scored by the rule; FILTER is the filter alone, at its own time. */
const RULE = 'rule', FILTER = 'filterAlone';
/** The rule with the measured distances read from a point, with nothing spread evenly about the report. */
const FROM_POINT = 'ruleFromPoint';
const ruleBlend = (n: number) => `ruleBlend${n}`, ruleFile = (n: number) => `ruleFile${n}`, ruleScaled = (n: number) => `ruleScaled${n}`;

/** The measured distances read from groups of three reports, for a case of exactly three. */
const OF_THREE = 'ofThree';
/** The band of horizons whose blend the section states, where it differs most. */
const BENT_BAND = BANDS_MIN.indexOf(45);
/** Blending may cost this much in the score, either way, before the file needs more horizons. */
const MOST_BLEND_COST = 0.01;

/**
 * A case with its earlier reports as the build would have them: those that are not positions, as
 * one that only repeats a hydrophone is not, are left out. The same case where none is, and null
 * where the build would forecast nothing.
 */
export function caseAsBuilt(grid: WaterGrid, c: Case): Case | null {
    const earlier = c.earlier.filter(isPosition);
    if (earlier.length === c.earlier.length) return c;
    if (earlier.length === 0) return null;
    const point = coordOf(earlier[earlier.length - 1]!);
    const lastPoint = grid.contains(...point) ? toWater(grid, point) : null;
    if (!lastPoint) return null;
    const name = earlier[0]!.taxon.scientific_name;
    // The species is the first report's, as in the build (scripts/read-path/forecasts.ts).
    return {
        ...c, earlier, lastPoint, species: speciesOf(name), speedKmph: forecastSpeedKmph(name),
        horizonH: (c.next.observed_at_ms - latestEndOf({earlier})) / 3_600_000,
    };
}

export type RuleScored = Pick<Scored, 'track' | 'horizonH' | 'models'> & Pick<FixedScores, 'sizes' | 'peaks'> & {
    count: Count,
    /** Whether the measured distances make the forecast. */
    measured: boolean,
    /** Whether the last report the forecast is made from is an area. */
    area: boolean,
    /** As `peaks`, of the measured distances read from a point, where they make the forecast. */
    pointPeaks?: number[],
};

/**
 * A case's scores under the rule, from the reports the build would make its forecast from
 * (`caseAsBuilt`), which `head` gives back. Null where the case is left out: the build would
 * forecast nothing, or without the reports it would not use the next one falls past the horizons
 * scored, where the file shades nothing. Where the rule is the filter and the case as it stands
 * was scored by it already (`fixed`, from `scoreFixed` with every list of horizons), those scores
 * are taken. `ofThree` is a table of measured distances to score beside a case of three reports.
 */
export function scoreRule(
    grid: WaterGrid, model: PublishedModel, asGiven: Case, fixed?: FixedScores, ofThree?: WaterDistanceTable, lists = HORIZON_SETS,
): {scored: RuleScored, head: Case} | null {
    const c = caseAsBuilt(grid, asGiven);
    if (!c || !inHeadline(c)) return null;
    const count = countOf(c), {track, horizonH} = c;
    const table = measuredTableFor(c, model), area = isArea(c.earlier[c.earlier.length - 1]!);
    const of = {track, horizonH, count, measured: table !== undefined, area};
    const at = c.next.observed_at_ms, end = latestEndOf(c);
    const shaded = (cells: readonly CellChance[]) => shadeOf(cells.map(({col, row, chance, waterKm2}) => ({col, row, perKm2: chance / waterKm2})));
    const three = c.earlier.length === 3 && !area ? ofThree : undefined;
    const scoreOfThree = (scoring: ReturnType<typeof scoringOf>): Record<string, ModelScore> => {
        if (!three) return {};
        const {cells, centre} = measuredCells(grid, c, at, three, scoring.field);
        return {[OF_THREE]: scoring.score(shaded(cells), centre, cells)};
    };
    if (count === 'three or more' && fixed && c === asGiven) {
        const taken: [string, string][] = [[RULE, FIXED], [FILTER, FIXED], [FROM_POINT, FIXED], ...lists.flatMap((_, n): [string, string][] =>
            [[ruleBlend(n), blendKey(n)], [ruleFile(n), fileKey(n)], [ruleScaled(n), scaledKey(n)]])];
        const models = Object.fromEntries(taken.map(([to, from]) => [to, fixed.models[from]!]));
        if (three) Object.assign(models, scoreOfThree(scoringOf(grid, c, measuredReachM(c, at, three))));
        return {scored: {...of, sizes: fixed.sizes, peaks: fixed.peaks, models}, head: c};
    }
    // As far as any model scored here asks at any time.
    const times = [at, ...lists.flat().map(h => end + h * 60_000)];
    const scoring = scoringOf(grid, c, Math.max(
        ...times.map(t => Math.max(publishedReachM(c, t, model), withinReachM(c, t))), three ? measuredReachM(c, at, three) : 0));
    const {exact, bySet, sizes, peaks} = horizonsScored(grid, c, scoring, (t, field) => publishedCells(grid, c, t, model, field), lists);
    const alone = forecastCells(grid, c, at, model.settings, scoring.field);
    const models: Record<string, ModelScore> = {
        [RULE]: exact, [FILTER]: scoring.score(shaded(alone.cells), alone.centre, alone.cells), [FROM_POINT]: exact, ...scoreOfThree(scoring),
    };
    bySet.forEach((s, n) => {
        models[ruleBlend(n)] = s.blend;
        models[ruleFile(n)] = s.file;
        models[ruleScaled(n)] = s.scaled;
    });
    let pointPeaks: number[] | undefined;
    if (table) {
        const point = measuredCells(grid, c, at, table, scoring.field, 0);
        models[FROM_POINT] = scoring.score(shaded(point.cells), point.centre, point.cells);
        pointPeaks = PEAK_MIN.map(h => {
            const {cells} = writeMoment(measuredCells(grid, c, end + h * 60_000, table, scoring.field, 0).cells);
            return cells.reduce((most, n) => Math.max(most, n), 0) * UNIT;
        });
    }
    return {scored: {...of, sizes, peaks, models, ...(pointPeaks && {pointPeaks})}, head: c};
}

const percent = (x: number) => `${(x * 100).toFixed(1)}%`;
const named = (horizons: readonly number[]) => `${horizons.length}: ${horizons.join(', ')}`;
const medianAnd95th = (values: number[]) => {
    const sorted = values.sort((a, b) => a - b);
    return [quantile(sorted, 0.5), quantile(sorted, 0.95)];
};
/** The list of horizons the build writes, among those tried. */
const built = () => HORIZON_SETS.findIndex(list => list.join() === FILE_HORIZONS_MIN.join());

/** The blend less the exact model, over all the cases and by the time asked about, for each list of horizons. */
function blending(cases: readonly RuleScored[]): {text: string, verdict: string} {
    const bands = BANDS_MIN.map((_, i) => i).filter(i => cases.some(c => bandOf(c.horizonH) === i));
    const inBand = (b: number) => cases.filter(c => bandOf(c.horizonH) === b);
    const costly = (some: readonly RuleScored[]) => Math.abs(difference(some, ruleBlend(built()), RULE).by) >= MOST_BLEND_COST;
    const over = [...(costly(cases) ? ['all the cases'] : []), ...bands.filter(b => costly(inBand(b))).map(bandName)];
    const text = table(['horizons (minutes)', 'all', ...bands.map(bandName)], HORIZON_SETS.map((list, n) => [
        named(list), interval(difference(cases, ruleBlend(n), RULE)), ...bands.map(b => interval(difference(inBand(b), ruleBlend(n), RULE))),
    ]));
    const verdict = over.length === 0
        ? `At the build's ${FILE_HORIZONS_MIN.length} horizons blending costs less than ${MOST_BLEND_COST} either way, over all these cases and in every band.`
        : `**At the build's ${FILE_HORIZONS_MIN.length} horizons blending costs ${MOST_BLEND_COST} or more either way in: ${over.join(', ')}.**`;
    return {text, verdict};
}

/** The section, over the headline cases; `times` are the milliseconds each of their forecasts took to make. */
export function ruleSection(cases: readonly RuleScored[], times: number[], leftOut: number): string {
    const splits: [string, readonly RuleScored[]][] = [
        ['any number', cases], ...COUNTS.map((count): [string, readonly RuleScored[]] => [count, cases.filter(c => c.count === count)]),
    ];
    const row = (label: string, model: string, key: string, some: readonly RuleScored[]) => {
        const s = summarise(some, key);
        return [label, model, `${some.length}`, score(s.score), ...SHARES.map(l => percent(s.held[l]!)), km(s.waterKm2)];
    };
    const rows = table(['reports', 'forecast', 'cases', 'score', ...SHARES.map(s => `held ${s}`), 'water km²'], splits.flatMap(([label, some]) => [
        row(label, 'the rule as published', RULE, some), row(label, 'the filter alone', FILTER, some),
    ]));
    const against = table(['reports', 'the rule less the filter alone, in score (95%)'],
        splits.map(([label, some]) => [label, interval(difference(some, RULE, FILTER))]));
    // Against the measured distances from a point, over the cases they make: not those that end in an area.
    const fromPoint = splits.filter(([label]) => label === 'one' || label === 'two')
        .map(([label, some]): [string, readonly RuleScored[]] => [label, some.filter(c => c.measured)]);
    const holds = (some: readonly RuleScored[], key: string) => summarise(some, key).held[90]!;
    const floorRows = table(['reports', 'measured distances', 'cases', 'score', 'held 90', 'water km²'], fromPoint.flatMap(([label, some]) =>
        ([['even about the report', RULE], ['from a point', FROM_POINT]] as const).map(([name, key]) => {
            const s = summarise(some, key);
            return [label, name, `${some.length}`, score(s.score), percent(s.held[90]!), km(s.waterKm2)];
        })));
    const floorDifference = table(['reports', 'even about the report less from a point, in score (95%)'],
        fromPoint.map(([label, some]) => [label, interval(difference(some, RULE, FROM_POINT))]));
    const faults = fromPoint.flatMap(([label, some]) => {
        const nine = holds(some, RULE), {high} = difference(some, RULE, FROM_POINT);
        return [
            ...(nine < HONEST[0] || nine > HONEST[1] ? [`**For ${label}, the nine-in-ten water held ${percent(nine)}, outside 85 to 95.**`] : []),
            ...(high !== undefined && high < 0 ? [`**For ${label}, it scores lower than from a point by more than chance.**`] : []),
        ];
    });
    const floorVerdict = faults.length ? faults.join(' ') : 'For one and for two, the nine-in-ten water holds between 85 and 95 times in 100, and the score is not lower than from a point by more than chance.';
    const held = summarise(cases, RULE).held[90]!;
    const honest = held >= HONEST[0] && held <= HONEST[1];

    const few = cases.filter(c => c.measured);
    const keptByArea = cases.filter(c => c.count !== 'three or more' && c.area);
    const all = blending(cases), measured = blending(few);

    // Which way blending goes where it differs most.
    const inBent = (some: readonly RuleScored[]) => some.filter(c => bandOf(c.horizonH) === BENT_BAND);
    const bent = inBent(cases), bentFew = inBent(few);
    const off = (some: readonly RuleScored[]) => difference(some, ruleBlend(built()), RULE).by;
    const by = (x: number) => `${x >= 0 ? 'higher' : 'lower'} by ${Math.abs(x).toFixed(3)}`;
    const bentText = `At ${BANDS_MIN[BENT_BAND - 1]} to ${BANDS_MIN[BENT_BAND]} minutes the blend scores ${by(off(bent))} than the forecast made at the exact time over all ${bent.length} cases there, and ${by(off(bentFew))} over the ${bentFew.length} the measured distances make. A higher score means the blend gave the next report more chance than the forecast at its time did.`;

    // What the choice for one and for two rests on: which of the two held each next report.
    const paired = table(['reports', 'cases', 'inside both', 'inside the measured distances’ only', 'inside the filter’s only', 'inside neither'],
        (['one', 'two'] as const).map(count => {
            const some = few.filter(c => c.count === count);
            const among = (measuredHeld: boolean, filterHeld: boolean) =>
                `${some.filter(c => c.models[RULE]!.held[90] === measuredHeld && c.models[FILTER]!.held[90] === filterHeld).length}`;
            return [count, `${some.length}`, among(true, true), among(true, false), among(false, true), among(false, false)];
        }));
    const threes = cases.filter(c => c.models[OF_THREE]);
    const ofThree = table(['forecast', 'cases', 'score', 'held 90', 'water km²'],
        ([['the filter, as published', RULE], ['measured distances from groups of three reports', OF_THREE]] as const).map(([name, key]) => {
            const s = summarise(threes, key);
            return [name, `${threes.length}`, score(s.score), percent(s.held[90]!), km(s.waterKm2)];
        }));
    const missed = (some: readonly RuleScored[], key: string) => percent(mean(some.map(c => c.models[key]!.missed ? 1 : 0)));
    const readBack = table(['horizons (minutes)', 'score', 'against the exact forecast (95%)', 'the same, scaled to sum to one', 'next report given no chance'], [
        ['the exact forecast', score(summarise(cases, RULE).score), '', '', missed(cases, RULE)],
        ...HORIZON_SETS.map((list, n) => [
            named(list), score(summarise(cases, ruleFile(n)).score),
            interval(difference(cases, ruleFile(n), RULE)), interval(difference(cases, ruleScaled(n), RULE)), missed(cases, ruleFile(n)),
        ]),
    ]);
    const readByCount = table(['reports', 'exact: score', 'file: score', 'exact: held 90', 'next report given no chance by the file'], splits.map(([label, some]) =>
        [label, score(summarise(some, RULE).score), score(summarise(some, ruleFile(built())).score), percent(summarise(some, RULE).held[90]!), missed(some, ruleFile(built()))]));
    const sizes = table(['reports', 'raw KB, median', 'raw KB, 95th', 'zstd KB, median', 'zstd KB, 95th'], splits.map(([label, some]) => [
        label,
        ...medianAnd95th(some.map(c => c.sizes[built()]!.bytes)).map(b => (b / 1000).toFixed(1)),
        ...medianAnd95th(some.map(c => c.sizes[built()]!.zstdBytes)).map(b => (b / 1000).toFixed(1)),
    ]));
    const [medianMs, mostMs] = medianAnd95th([...times]).map(ms => Math.round(ms!));
    const densest: [string, readonly RuleScored[]][] = [
        ['measured distances, one report', few.filter(c => c.count === 'one')],
        ['filter, three or more reports', cases.filter(c => c.count === 'three or more')],
    ];
    const fromPointOne = few.filter(c => c.count === 'one');
    const peaks = table(['forecast', 'cases', ...PEAK_MIN.flatMap(m => [`${m} min: median`, `${m} min: 95th`])], densest.map(([label, some]) => [
        label, `${some.length}`, ...PEAK_MIN.flatMap((_, i) => medianAnd95th(some.map(c => c.peaks[i]!)).map(x => x!.toFixed(3))),
    ]).concat([[
        'measured distances from a point, one report', `${fromPointOne.length}`,
        ...PEAK_MIN.flatMap((_, i) => medianAnd95th(fromPointOne.map(c => c.pointPeaks![i]!)).map(x => x!.toFixed(3))),
    ]]));

    return `## The rule as published

The build picks a group's model by the reports its forecast is made from: the measured distances by water read from groups of that number where there are one or two and the last is not an area, and otherwise the filter, tuned to hold. The measured distances claim nothing finer than the last report's own radius, or 1,500 m where that is more: what they put within it by water is spread evenly over that water. A report that only repeats a hydrophone is not one of them. Of the cases below with one or two reports, ${keptByArea.length} end in an area and so are forecast by the filter. Here that rule makes the forecast of each of the scoring year's headline cases of every number of reports, on the grid the file holds, from the reports the build would use, and the filter alone is set beside it. ${leftOut === 0 ? 'The build would forecast every one of them.' : `${leftOut} cases are left out: the build would use none of their earlier reports, or the next report comes 90 minutes or more after the ones it would use, past what the file shades.`}

${rows}

${against}

Over every case, the rule's nine-in-ten water held the next report ${percent(held)} of the time, ${honest ? 'between' : 'outside'} 85 and 95.

### About the last report

The measured distances spread evenly about the last report, as published, beside the same read from a point, over the cases of one and of two reports that they make:

${floorRows}

${floorDifference}

${floorVerdict}

### What the choice for one and for two rests on

Of the cases the measured distances make, how many had the next report inside the nine-in-ten water of each:

${paired}

The cases of exactly three reports, which the filter makes, beside measured distances read from the tuning year's groups of three reports as those of one and of two are:

${ofThree}

The measured distances less the filter, in score (95%): ${interval(difference(threes, OF_THREE, RULE))}.

### Blending between horizons, by the rule

The exact forecast blended between set times less the exact forecast at the time itself, over every case:

${all.text}

${all.verdict}

The same over the ${few.length} cases that the measured distances make:

${measured.text}

${measured.verdict}

${bentText}

### The rule's file as read back

${readBack}

At the build's ${FILE_HORIZONS_MIN.length} horizons, by number of reports:

${readByCount}

### The size and cost of one group's forecast, by the rule

The group's entry in the file at the build's ${FILE_HORIZONS_MIN.length} horizons.

${sizes}

Making one group's forecast (\`makeForecast\` and writing the file) took ${medianMs} ms at the median and ${mostMs} ms at the 95th percentile on a desktop computer.

### The densest water of a forecast

The greatest value the file holds for a forecast, in chance per square kilometre of water, at three times after the last report. The map draws ${FULL_STRENGTH_PER_KM2} at full strength.

${peaks}`;
}
