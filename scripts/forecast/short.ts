/**
 * The scores of forecasts from one and from two earlier reports, which are most of what the site
 * publishes (shares.ts), set beside those from three or more. For each of the two counts, the
 * filter's settings and a table of measured distances are made from the tuning year's cases of
 * that count, and every model is scored on the scoring year's.
 */
import type { FilterSettings } from '../../src/forecast-filter.ts';
import type { WaterGrid } from '../../src/sea-distance.ts';
import { COUNTS, isRepeat, type Case, type Count, type DroppedByCount } from './cases.ts';
import { bandName, BANDS_MIN, builtTableOf, QUANTILES, type DistanceTable } from './measured.ts';
import { filterModel, MODELS, type Model, type Tuned } from './models.ts';
import { difference, inHeadline, scoreCase, summarise, verdicts, type Scored } from './score.ts';
import { shareOf, type Shares } from './shares.ts';
import { filterGrid, interval, keptTable, km, overall, score, table } from './tables.ts';
import { FILTER_GRID, tuneFilterHeld, WIDENS, type Trial } from './tune.ts';

export const SHORT = ['one', 'two'] as const;
export type Short = typeof SHORT[number];
export type ByCount = Record<Count, Case[]>;

const reportsOf = (count: Count) => `${count} earlier report${count === 'one' ? '' : 's'}`;
const fineModel = MODELS.find(m => m.name === 'measuredFine')!;

/** Every model, then the two made from the tuning year's cases of this count alone. */
export const modelsFor = (count: Short, own: DistanceTable, settings: FilterSettings): Model[] => [
    ...MODELS,
    {name: 'measuredOwn', label: `Measured distances from cases of ${reportsOf(count)}, finer shape`, plan: (c, tuned) => fineModel.plan(c, {...tuned, distances: own})},
    {name: 'filterOwn', label: `Filter, tuned to hold on cases of ${reportsOf(count)}`, plan: filterModel(() => settings)},
];

export type ShortTuning = Record<Short, {own: DistanceTable, trials: Trial<FilterSettings>[], chosen: Trial<FilterSettings> & {met: boolean}, cases: number}>;

/** What the tuning year gives each of the two counts. */
export function tuneShort(grid: WaterGrid, tuned: Tuned, tuning: ByCount): ShortTuning {
    return Object.fromEntries(SHORT.map(count => {
        const cases = tuning[count];
        const {trials, chosen} = tuneFilterHeld(grid, tuned, cases);
        return [count, {own: builtTableOf(grid, cases), trials, chosen, cases: cases.filter(inHeadline).length}];
    })) as ShortTuning;
}

const percent = (x: number) => `${(x * 100).toFixed(1)}%`;
const holds = (cases: readonly Scored[], model: string) => {
    const {held} = summarise(cases, model);
    return percent(held.ring ?? held[90]!);
};

/** Each model less the measured distances, finer shape, and what its nine-in-ten water holds. */
function againstMeasured(cases: readonly Scored[], models: readonly Model[]): string {
    const labelOf = (name: string) => models.find(m => m.name === name)!.label;
    const pairs: [string, string][] = models.filter(m => m.name !== fineModel.name).map(m => [m.name, fineModel.name]);
    if (models.some(m => m.name === 'filterOwn')) pairs.push(['filterOwn', 'filterHeld'], ['filterOwn', 'measuredOwn'], ['filterHeld', 'measuredOwn']);
    return table(['difference in score', 'by (95%)', 'nine-in-ten of the first holds'],
        pairs.map(([a, b]) => [`${labelOf(a)} less ${labelOf(b)}`, interval(difference(cases, a, b)), holds(cases, a)]));
}

/** The values of the chosen settings that are the first or last of those tried. */
function atEdge({wander, persistMin, widen}: FilterSettings): string {
    const ends = <T>(values: readonly T[], value: T) => value === values[0] || value === values[values.length - 1];
    const edges = [
        ends([...new Set(FILTER_GRID.map(s => s.wander))], wander) && 'wander',
        ends([...new Set(FILTER_GRID.map(s => s.persistMin))], persistMin) && 'persistence time',
        ends(WIDENS, widen as typeof WIDENS[number]) && 'radius multiple',
    ].filter(Boolean);
    return edges.length ? `At the edge of the grid: ${edges.join(', ')}.` : 'Inside the grid on all three.';
}

const settingsText = ({wander, persistMin, widen}: FilterSettings) => `wander ${wander}, persistence ${persistMin} min, radius times ${widen}`;

/** The measured distances by water read from each count's tuning cases, every species together. */
function distancesByCount(tables: Record<Count, DistanceTable>): string {
    const shares = [0.5, 0.9, 0.95] as const;
    return table(['horizon', ...COUNTS.flatMap(c => [`${c}: cases`, ...shares.map(q => `${c}: ${q * 100}%`)])],
        BANDS_MIN.map((_, band) => [bandName(band), ...COUNTS.flatMap(c => {
            const all = tables[c]['all']!;
            return [`${all.cases[band]}`, ...shares.map(q => km(all.water[band]![QUANTILES.indexOf(q)]! / 1000))];
        })]));
}

export type Year = {name: string, cases: ByCount, dropped: DroppedByCount};

/** The cases each count has in each year. */
function counts(years: readonly Year[]): string {
    return table(['earlier reports', 'year', 'cases', 'of them 10 to 90 minutes', 'next report relayed', 'dropped as repeats', 'dropped, more than 120 min', 'outside the water mask', 'last report on land', 'next report on land'],
        COUNTS.flatMap(count => years.map(({name, cases, dropped: {[count]: d}}) =>
            [count, name, `${cases[count].length}`, `${cases[count].filter(inHeadline).length}`, `${d.nextRelayed}`, `${d.repeat}`, `${d.tooLate}`, `${d.outsideMask}`, `${d.lastOnLand}`, `${d.nextOnLand}`])));
}

/** What the doc's opening says of the shares. */
export function sharesSentence(shares: Shares): string {
    const share = shareOf(shares);
    const whole = (x: number) => `${Math.round(x * 100)}%`;
    return `Of the forecasts of reported whales the site would have published in the scoring year, ${whole(share.one)} were made from one earlier report, ${whole(share.two)} from two and ${whole(share['three or more'])} from three or more ([how that is counted](#how-many-reports-a-published-forecast-is-made-from)). [The rule as published](#the-rule-as-published) scores what the build does with each, and the section [by how many reports came before](#by-how-many-reports-came-before) scores each apart; every other section is of cases with three or more.`;
}

function sharesTable(years: readonly {name: string, shares: Shares}[]): string {
    return table(['year', 'one', 'two', 'three or more', 'of a species no case scores'], years.map(({name, shares}) => {
        const share = shareOf(shares);
        return [name, percent(share.one), percent(share.two), percent(share['three or more']), percent(shares.total ? shares.unmeasured / shares.total : 0)];
    }));
}

export type ShortResults = {
    tuning: ShortTuning,
    /** The scoring year's cases of each count, scored: three or more by MODELS alone. */
    scored: Record<Count, Scored[]>,
    /** The measured distances of three or more, which are the ones every other table uses. */
    distances: DistanceTable,
    published: FilterSettings,
    years: readonly Year[],
    shares: readonly {name: string, shares: Shares}[],
    /** The scoring year's cases of two earlier reports whose second report repeats the first. */
    repeatedPairs: number,
};

export const repeatedPairs = (cases: readonly Case[]) => cases.filter(c => isRepeat(c.earlier[0]!, c.earlier[1]!)).length;

function countSection(count: Short, {tuning, scored, published}: ShortResults): string {
    const {own, chosen, trials, cases} = tuning[count];
    const models = modelsFor(count, own, chosen.settings);
    const headline = scored[count].filter(inHeadline);
    const other = headline.filter(s => !s.sameSource);
    const same = trials.find(t => t.settings.wander === published.wander && t.settings.persistMin === published.persistMin && t.settings.widen === published.widen);
    return `### From ${reportsOf(count)}

The filter's settings, chosen on the tuning year's ${cases} headline cases of ${reportsOf(count)}: ${settingsText(chosen.settings)}. ${chosen.met
        ? `On those cases it held ${percent(chosen.held)} and scored ${score(chosen.score)}.`
        : `No setting held 85 to 95 times in 100; this one came nearest to 90, at ${percent(chosen.held)}, and scored ${score(chosen.score)}.`} ${atEdge(chosen.settings)}${same ? ` The published settings held ${percent(same.held)} and scored ${score(same.score)} on the same cases.` : ''}

All ${headline.length} headline cases of the scoring year:

${overall(headline, models)}

${againstMeasured(headline, models)}

The plan's rule, on all of them:

${keptTable(headline, models)}

And on the ${other.length} of them whose next report is from another source than the last:

${keptTable(other, models)}`;
}

/** The tuning year's scores of every setting tried for a count. */
const gridOf = (count: Short, {tuning}: ShortResults) => `#### From ${reportsOf(count)}

${filterGrid(tuning[count].trials)}`;

/** The model each count's rule ends on: the last one kept, over all its headline cases. */
function keptByCount({tuning, scored}: ShortResults): string {
    return table(['earlier reports', 'the model the rule keeps', 'score', 'nine-in-ten holds'], COUNTS.map(count => {
        const models = count === 'three or more' ? MODELS : modelsFor(count, tuning[count].own, tuning[count].chosen.settings);
        const headline = scored[count].filter(inHeadline);
        const kept = verdicts(headline, models.map(m => m.name)).findLast(v => v.kept);
        const model = models.find(m => m.name === kept?.model) ?? models[0]!;
        return [count, model.label, score(summarise(headline, model.name).score), holds(headline, model.name)];
    }));
}

/** What a count's own measured distances change, against those of three or more on its cases. */
function ownDistances(count: Short, {scored}: ShortResults): string {
    const headline = scored[count].filter(inHeadline);
    const water = (model: string) => km(summarise(headline, model).waterKm2);
    return `- From ${reportsOf(count)}, the distances read from that count's cases score ${interval(difference(headline, 'measuredOwn', fineModel.name))} against those of three or more, and their nine-in-ten water holds ${holds(headline, 'measuredOwn')} (median ${water('measuredOwn')} km²) where the others' holds ${holds(headline, fineModel.name)} (${water(fineModel.name)} km²).`;
}

export function shortSection(results: ShortResults): string {
    const {scored, distances, tuning, years, shares, repeatedPairs} = results;
    const three = scored['three or more'].filter(inHeadline);
    return `## By how many reports came before

Cases are made from one and from two earlier reports by the same rules as from three or more: a next report that is relayed or that repeats the last is left out, and one 120 minutes on or later is dropped. A repeat among the earlier reports counts with them, as the build counts it: ${repeatedPairs} of the scoring year's ${scored.two.length} cases of two have a second report that repeats the first.

${counts(years)}

The plan's rule, applied to each count apart (the tables of each are below), ends on these. Each model is set against the best kept above it in the list, so which is kept can turn on the order; the two made from a count's own cases are listed last.

${keptByCount(results)}

### How many reports a published forecast is made from

The day files replayed every five minutes through the build's rule for which groups the forecasts file holds (decision 149): the groups reported today, and until 01:00 yesterday, whose latest report ended no more than 90 minutes before. Each group counts once at each of those moments. The day files are as they are now, so a report that reached the site late counts from its own time. Hydrophones' forecasts are not counted.

${sharesTable(shares)}

${SHORT.map(count => countSection(count, results)).join('\n\n')}

### From three or more earlier reports

These are the cases of every other section, with their figures in [the scoring year](#the-scoring-year-10-to-90-minutes) and the rule applied under [Kept or not](#kept-or-not). Against the measured distances, finer shape:

${againstMeasured(three, MODELS)}

### The measured distances by count

The distance by water, in km, that held the next report 50, 90 and 95 times in 100, read from the tuning year's cases of each count, every species together. Those of one and of two leave out the cases whose last report is an area, and no distance in them decreases from one band to the next; the count of cases is of those kept. The build publishes those of one and of two. The sections of cases with three or more use those of three or more, and those are what the measured distances in the tables above are too, save the row that says otherwise.

${distancesByCount({one: tuning.one.own, two: tuning.two.own, 'three or more': distances})}

What that does to the comparison, on the scoring year's headline cases:

${SHORT.map(count => ownDistances(count, results)).join('\n')}

### The settings tried for one and for two

The filter's scores on the tuning year, with in brackets how often the nine-in-ten water held, as under [the settings](#the-settings-chosen-on-the-tuning-year).

${SHORT.map(count => gridOf(count, results)).join('\n\n')}`;
}

export const scoreShort = (grid: WaterGrid, tuned: Tuned, tuning: ShortTuning, count: Short, cases: readonly Case[]): Scored[] => {
    const models = modelsFor(count, tuning[count].own, tuning[count].chosen.settings);
    return cases.map(c => scoreCase(grid, tuned, c, models));
};
