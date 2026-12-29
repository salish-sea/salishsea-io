/** The Markdown of the scoring's tables. */
import { bandName, bandOf, BANDS_MIN, COARSE, FEWEST_OTHER_SOURCE, pooled, QUANTILES, type DistanceTable } from './measured.ts';
import { MODELS, SHARES, type Model, type SpreadSettings } from './models.ts';
import { difference, inHeadline, KINDS, summarise, verdicts, type Scored } from './score.ts';
import type { FilterSettings } from '../../src/forecast-filter.ts';
import { PERSIST_MIN, SPREAD_WANDERS, TRUSTS, WIDENS, type Trial } from './tune.ts';

export const table = (head: string[], rows: string[][]) =>
    [head, head.map((_, i) => i === 0 ? '---' : '--:'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n');

export const score = (x: number) => x.toFixed(3);
const percent = (x: number | undefined) => x === undefined ? '' : `${Math.round(x * 100)}%`;
export const km = (x: number) => x >= 100 ? `${Math.round(x)}` : x.toFixed(1);
const labelIn = (models: readonly Model[], name: string) => models.find(m => m.name === name)!.label;
const labelOf = (name: string) => labelIn(MODELS, name);
const signed = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(3)}`;
export const interval = ({by, low, high}: {by: number, low?: number, high?: number}) =>
    low === undefined ? `${signed(by)}` : `${signed(by)} (${signed(low)} to ${signed(high!)})`;

const COLUMNS = ['score', 'against the map\'s ring (95%)', ...SHARES.map(s => `held ${s}`), 'inside the ring', 'water km²', 'no water', 'centre to next, km', 'no chance'];

function cells(cases: readonly Scored[], model: string): string[] {
    const s = summarise(cases, model);
    return [
        score(s.score), model === 'ring' ? '' : interval(difference(cases, model, 'ring')),
        ...SHARES.map(l => percent(s.held[l])), percent(s.held.ring), km(s.waterKm2), percent(s.noWater), km(s.fromCentreKm), `${s.floored}`,
    ];
}

/** Said in place of a table over a set with nothing in it. */
const NO_CASES = 'No cases.';

/** Every model over the same cases. */
export const overall = (cases: readonly Scored[], models: readonly Model[] = MODELS) =>
    cases.length === 0 ? NO_CASES : table(['model', ...COLUMNS], models.map(m => [m.label, ...cells(cases, m.name)]));

/** Differences between pairs of models that the map's ring column doesn't show. */
export function otherDifferences(cases: readonly Scored[]): string {
    const pairs: [string, string][] = [['measuredWater', 'measuredLine'], ['measuredWater', 'waterRing'], ['measuredWater', 'bell'], ['bell', 'mockup'], ['bell', 'stay'], ['waterRing', 'stay'],
        ['filterHeld', 'measuredFine'], ['spreadHeld', 'measuredFine'], ['spreadHeld', 'filterHeld'],
        ['measuredFine', 'measuredWater'], ['measuredOther', 'measuredWater'], ['filter', 'measuredFine'], ['spread', 'spreadNoDrift'], ['spread', 'measuredFine'], ['spread', 'filter']];
    return table(['difference in score', 'by (95%)'], pairs.map(([a, b]) => [`${labelOf(a)} less ${labelOf(b)}`, interval(difference(cases, a, b))]));
}

function grouped(cases: readonly Scored[], name: string, keys: readonly string[], keyOf: (c: Scored) => string): string {
    const rows = keys.flatMap(key => {
        const mine = cases.filter(c => keyOf(c) === key);
        return mine.length === 0 ? [] : MODELS.map((m, i) => [i === 0 ? `${key} (${mine.length})` : '', m.label, ...cells(mine, m.name)]);
    });
    return table([name, 'model', ...COLUMNS], rows);
}

export function breakdowns(all: readonly Scored[]): string {
    const headline = all.filter(inHeadline);
    const species = [...new Set(headline.map(c => c.species))].sort();
    const bands = BANDS_MIN.map((_, i) => bandName(i));
    return [
        `### By horizon (every case out to ${BANDS_MIN.at(-1)} minutes)`, grouped(all, 'horizon', bands, c => bandName(bandOf(c.horizonH))),
        '### By species (10 to 90 minutes)', grouped(headline, 'species', species, c => c.species),
        '### By area of the last report (10 to 90 minutes)', grouped(headline, 'area', ['San Juans and Haro Strait', 'Admiralty Inlet and Whidbey', 'Puget Sound', 'elsewhere'], c => c.area),
        '### By kind of last report (10 to 90 minutes)', grouped(headline, 'last report', KINDS, c => c.kind),
        '### Whether the next report is from the last one\'s source, its provider and collection (10 to 90 minutes)',
        grouped(headline, 'next report', ['the same source', 'another source'], c => c.sameSource ? 'the same source' : 'another source'),
        '### Whether the straight line from the last report to the next crosses land (10 to 90 minutes)',
        grouped(headline, 'the line', ['crosses land', 'stays in water'], c => c.crossesLand ? 'crosses land' : 'stays in water'),
    ].join('\n\n');
}

const speciesName = (species: string) => `**${species === 'all' ? 'Every species' : species}**`;
const kmOf = (metres: readonly number[], shares: readonly number[]) =>
    shares.map(q => km(metres[QUANTILES.indexOf(q as typeof QUANTILES[number])]! / 1000));

export function distanceTables(distances: DistanceTable, shares: readonly number[] = COARSE, metrics: readonly ('water' | 'line')[] = ['water', 'line']): string {
    return Object.entries(distances).map(([species, t]) => [
        speciesName(species),
        table(['horizon', 'cases', ...metrics.flatMap(m => shares.map(q => `${m} ${Math.round(q * 100)}%`))],
            BANDS_MIN.map((_, i) => [bandName(i), `${t.cases[i]}`, ...metrics.flatMap(m => kmOf(t[m][i]!, shares))])),
    ].join('\n\n')).join('\n\n');
}

/** Which bands of the other-source distances are read from more than their own cases, and from which. */
export function poolingOf(distances: DistanceTable): string {
    const all = distances['all']!.cases;
    const pairs = all.flatMap((n, band) => Array.from({length: n}, () => ({species: 'all', band, water: 0, line: 0})));
    const widened = BANDS_MIN.flatMap((_, band) => {
        const {from, to, pairs: used} = pooled(pairs, band, FEWEST_OTHER_SOURCE);
        return from === to ? [] : [`${bandName(band)} takes every species' cases of ${bandName(from)} to ${bandName(to)} (${used.length} of them)`];
    });
    const borrowed = Object.entries(distances).flatMap(([species, t]) => {
        if (species === 'all') return [];
        const bands = t.cases.flatMap((n, i) => n < FEWEST_OTHER_SOURCE ? [bandName(i)] : []);
        return bands.length === 0 ? [] : [`${species} takes every species' distances at ${bands.join(', ')}`];
    });
    return [...borrowed, ...widened].map(line => `- ${line}.`).join('\n') || 'No band or species needed pooling.';
}

/** The rule for keeping a model, applied over some cases. */
export function keptTable(cases: readonly Scored[], models: readonly Model[] = MODELS): string {
    if (cases.length === 0) return NO_CASES;
    return table(['model', 'against the best kept above it', 'by (95%)', 'nine-in-ten holds', 'kept'],
        verdicts(cases, models.map(m => m.name)).map(v => [
            labelIn(models, v.model), labelIn(models, v.against), interval(v.difference), `${(v.heldNine * 100).toFixed(1)}%`, v.kept ? 'yes' : 'no',
        ]));
}

/** A setting's score, and how often its nine-in-ten water held, as a grid's cell has them. */
const trialCell = (t: Trial<unknown>) => `${score(t.score)} (${percent(t.held)})`;

/** A grid for each multiple of the filter's radius. */
export function filterGrid(trials: readonly Trial<FilterSettings>[]): string {
    const persists = [...new Set(trials.map(t => t.settings.persistMin))], wanders = [...new Set(trials.map(t => t.settings.wander))];
    return WIDENS.map(widen => [
        `Radius times ${widen}:`,
        table(['wander', ...persists.map(p => `${p} min`)], wanders.map(wander => [
            `${wander}`,
            ...persists.map(p => trialCell(trials.find(t => t.settings.widen === widen && t.settings.wander === wander && t.settings.persistMin === p)!)),
        ])),
    ].join('\n\n')).join('\n\n');
}

export function spreadGrid(trials: readonly Trial<SpreadSettings>[]): string {
    const at = (wander: number, trust: number, persistMin: number) =>
        trialCell(trials.find(t => t.settings.wander === wander && t.settings.trust === trust && t.settings.persistMin === persistMin)!);
    return table(['wander', 'no drift', ...TRUSTS.flatMap(t => PERSIST_MIN.map(p => `trust ${t}, ${p} min`))],
        SPREAD_WANDERS.map(w => [`${w}`, at(w, 0, PERSIST_MIN[0]), ...TRUSTS.flatMap(t => PERSIST_MIN.map(p => at(w, t, p)))]));
}
