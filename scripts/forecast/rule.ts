/**
 * Scores the rule the build publishes by (src/forecast-model.ts): measured distances for a group
 * of one or two reports and the filter for three or more, on the grid the forecasts file holds,
 * over the scoring year's cases of every number of reports. Each case's forecast is made from the
 * reports the build would make it from, and set beside the filter alone over the same cases.
 */
import { coordOf, forecastSpeedKmph, speciesOf } from '../../src/forecast-head.ts';
import {
    FILE_HORIZONS_MIN, forecastCells, latestEndOf, publishedCells, publishedReachM, toWater, withinReachM, type PublishedModel,
} from '../../src/forecast-model.ts';
import { shadeOf } from '../../src/forecast.ts';
import type { WaterGrid } from '../../src/sea-distance.ts';
import { isPosition } from '../read-path/forecasts.ts';
import { countOf, COUNTS, type Case, type Count } from './cases.ts';
import { blendKey, fileKey, FIXED, HORIZON_SETS, horizonsScored, scaledKey, scoringOf, type Size } from './fixed.ts';
import { bandName, bandOf, BANDS_MIN, quantile } from './measured.ts';
import { SHARES } from './models.ts';
import { difference, HONEST, mean, summarise, type ModelScore, type Scored } from './score.ts';
import { interval, km, score, table } from './tables.ts';

/** The `models` keys of a case scored by the rule; FILTER is the filter alone, at its own time. */
const RULE = 'rule', FILTER = 'filterAlone';
const ruleBlend = (n: number) => `ruleBlend${n}`, ruleFile = (n: number) => `ruleFile${n}`, ruleScaled = (n: number) => `ruleScaled${n}`;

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
    return {
        ...c, earlier, lastPoint, species: speciesOf(name), speedKmph: forecastSpeedKmph(name),
        horizonH: (c.next.observed_at_ms - latestEndOf({earlier})) / 3_600_000,
    };
}

export type RuleScored = Pick<Scored, 'track' | 'horizonH' | 'models'> & {count: Count, sizes: Size[]};

/**
 * A case's scores under the rule. Where the rule is the filter and the case was scored by it
 * already (`fixed`, from `scoreFixed` with every list of horizons), those scores are taken.
 */
export function scoreRule(grid: WaterGrid, model: PublishedModel, c: Case, fixed?: {models: Record<string, ModelScore>, sizes: Size[]}, lists = HORIZON_SETS): RuleScored {
    const count = countOf(c), {track, horizonH} = c;
    if (count === 'three or more' && fixed) {
        const taken: [string, string][] = [[RULE, FIXED], [FILTER, FIXED], ...lists.flatMap((_, n): [string, string][] =>
            [[ruleBlend(n), blendKey(n)], [ruleFile(n), fileKey(n)], [ruleScaled(n), scaledKey(n)]])];
        return {track, horizonH, count, sizes: fixed.sizes, models: Object.fromEntries(taken.map(([to, from]) => [to, fixed.models[from]!]))};
    }
    const at = c.next.observed_at_ms, end = latestEndOf(c);
    // As far as either model asks at any time scored.
    const times = [at, ...lists.flat().map(h => end + h * 60_000)];
    const scoring = scoringOf(grid, c, Math.max(...times.map(t => Math.max(publishedReachM(c, t, model), withinReachM(c, t)))));
    const {exact, bySet, sizes} = horizonsScored(grid, c, scoring, (t, field) => publishedCells(grid, c, t, model, field), lists);
    const alone = forecastCells(grid, c, at, model.settings, scoring.field);
    const shade = shadeOf(alone.cells.map(({col, row, chance, waterKm2}) => ({col, row, perKm2: chance / waterKm2})));
    const models: Record<string, ModelScore> = {[RULE]: exact, [FILTER]: scoring.score(shade, alone.centre, alone.cells)};
    bySet.forEach((s, n) => {
        models[ruleBlend(n)] = s.blend;
        models[ruleFile(n)] = s.file;
        models[ruleScaled(n)] = s.scaled;
    });
    return {track, horizonH, count, sizes, models};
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
    const held = summarise(cases, RULE).held[90]!;
    const honest = held >= HONEST[0] && held <= HONEST[1];

    const few = cases.filter(c => c.count !== 'three or more');
    const all = blending(cases), measured = blending(few);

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

    return `## The rule as published

The build picks a group's model by how many reports its forecast is made from: the measured distances by water read from groups of that number for one or two, and the filter, tuned to hold, for three or more. A report that only repeats a hydrophone is not one of them. Here that rule makes the forecast of each of the scoring year's headline cases of every number of reports, on the grid the file holds, from the reports the build would use, and the filter alone is set beside it. ${leftOut === 0 ? 'The build would forecast every one of them.' : `${leftOut} cases are left out, where none of the earlier reports is one the build would use, or where without those it would not use the next report comes 90 minutes or more after the rest, past what the file shades.`}

${rows}

${against}

Over every case, the rule's nine-in-ten water held the next report ${percent(held)} of the time, ${honest ? 'between' : 'outside'} 85 and 95.

### Blending between horizons, by the rule

The exact forecast blended between set times less the exact forecast at the time itself, over every case:

${all.text}

${all.verdict}

The same over the ${few.length} cases of one and two reports alone, which the measured distances make:

${measured.text}

${measured.verdict}

### The rule's file as read back

${readBack}

At the build's ${FILE_HORIZONS_MIN.length} horizons, by number of reports:

${readByCount}

### The size and cost of one group's forecast, by the rule

The group's entry in the file at the build's ${FILE_HORIZONS_MIN.length} horizons.

${sizes}

Making one group's forecast (\`makeForecast\` and writing the file) took ${medianMs} ms at the median and ${mostMs} ms at the 95th percentile on a desktop computer.`;
}
