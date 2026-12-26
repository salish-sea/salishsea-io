/**
 * The measured distances: from the tuning year's cases, how far the next report was from the
 * last, by species and by how long after. For each band, the distance that held it 10, 20 and
 * so on to 90 times in 100, and 95 and 99.
 */
import { BANDS_MIN, distancesAt, QUANTILES, type WaterDistanceTable } from '../../src/forecast-measured.ts';
import { SNAP_RADIUS_M, type WaterGrid } from '../../src/sea-distance.ts';
import { isArea } from '../../src/segments.ts';
import { metresBetween, sameSource, type Case } from './cases.ts';
import { waterDistances } from './grid.ts';

export { BANDS_MIN, QUANTILES };
/** The five the coarser shape and most tables use. */
export const COARSE = [0.5, 0.8, 0.9, 0.95, 0.99] as const;
/** A species with fewer cases than this in a band takes every species' distances there. */
const FEWEST_CASES = 20;
/** The same for the distances read only from next reports of another source, of which there are few. */
export const FEWEST_OTHER_SOURCE = 30;
/** How far the search for a route from the last report to the next goes; a next report past it is read as this far. */
export const SEARCH_M = 45_000;

export type Metric = 'water' | 'line';
/** For each band, the distance in metres at each of QUANTILES. */
export type DistanceTable = {
    [species: string]: {cases: number[], water: number[][], line: number[][]},
};

/** A horizon in minutes, to the millisecond, so that one on a band's edge is read as on it. */
export const minutesOf = (horizonH: number) => Math.round(horizonH * 3_600_000) / 60_000;

export function bandOf(horizonH: number): number {
    const i = BANDS_MIN.findIndex(edge => minutesOf(horizonH) < edge);
    return i < 0 ? BANDS_MIN.length - 1 : i;
}

export const bandName = (i: number) => `${i === 0 ? 0 : BANDS_MIN[i - 1]}-${BANDS_MIN[i]} min`;

/** The smallest of the sorted values that at least the share `q` of them are no greater than. */
export const quantile = (sorted: readonly number[], q: number) => sorted[Math.max(0, Math.ceil(q * sorted.length - 1e-9) - 1)]!;

type Pair = {species: string, band: number, water: number, line: number, sameSource?: boolean};

/** How far the next report of each case was, by water and in a line. */
export function pairsOf(grid: WaterGrid, cases: readonly Case[]): Pair[] {
    return cases.map(c => {
        const line = metresBetween(c.lastPoint, c.nextPoint);
        let water = waterDistances(grid, c.lastPoint, Math.min(SEARCH_M, 2 * line + SNAP_RADIUS_M + 3000)).at(c.nextPoint);
        if (water === Infinity) water = waterDistances(grid, c.lastPoint, SEARCH_M).at(c.nextPoint);
        const same = sameSource(c.earlier[c.earlier.length - 1]!, c.next);
        return {species: c.species, band: bandOf(c.horizonH), water: Math.min(water, SEARCH_M), line, sameSource: same};
    });
}

/**
 * Every species' pairs for a band, taken together with the bands either side, one further each
 * way at a time, until there are `fewest` of them or no band is left to add.
 */
export function pooled(pairs: readonly Pair[], band: number, fewest: number): {from: number, to: number, pairs: Pair[]} {
    for (let width = 0; ; width++) {
        const from = Math.max(0, band - width), to = Math.min(BANDS_MIN.length - 1, band + width);
        const used = pairs.filter(p => p.band >= from && p.band <= to);
        if (used.length >= fewest || (from === 0 && to === BANDS_MIN.length - 1)) return {from, to, pairs: used};
    }
}

/**
 * A species with fewer than `fewest` cases in a band takes every species' distances there, and
 * where every species together has fewer, those of the neighbouring bands too (`pooled`).
 */
export function tableOf(pairs: readonly Pair[], fewest = FEWEST_CASES): DistanceTable {
    // With nothing to measure, every distance would be the search's limit.
    if (pairs.length === 0) throw new Error("no tuning cases to measure distances from: were the tuning year's day files read?");
    const table: DistanceTable = {};
    const bands = BANDS_MIN.map((_, i) => i);
    for (const species of ['all', ...[...new Set(pairs.map(p => p.species))].sort()]) {
        const mine = bands.map(band => pairs.filter(p => p.band === band && (species === 'all' || p.species === species)));
        const at = (metric: Metric) => mine.map((list, band) => {
            const used = list.length >= fewest ? list : pooled(pairs, band, fewest).pairs;
            const sorted = used.map(p => p[metric]).sort((a, b) => a - b);
            return QUANTILES.map(q => sorted.length ? Math.round(quantile(sorted, q)) : SEARCH_M);
        });
        table[species] = {cases: mine.map(l => l.length), water: at('water'), line: at('line')};
    }
    return table;
}

/**
 * Values that never decrease, as near those given as their weights allow (pool adjacent
 * violators): a run that falls is replaced by its weighted mean, until none does.
 */
export function pooledUpward(values: readonly number[], weights: readonly number[]): number[] {
    const runs: {sum: number, weight: number, n: number}[] = [];
    values.forEach((value, i) => {
        let run = {sum: value * weights[i]!, weight: weights[i]!, n: 1};
        while (runs.length && runs.at(-1)!.sum / runs.at(-1)!.weight > run.sum / run.weight) {
            const before = runs.pop()!;
            run = {sum: before.sum + run.sum, weight: before.weight + run.weight, n: before.n + run.n};
        }
        runs.push(run);
    });
    return runs.flatMap(({sum, weight, n}) => Array<number>(n).fill(sum / weight));
}

/**
 * The table with no share's distance decreasing from one band of horizon to the next: a group is
 * not nearer its last report for having had longer to travel, and where the tuning year's cases
 * say so it is for there being few of them. Each band weighs as many cases as the species has
 * there, and one with none, whose distances are every species', as one.
 */
export function neverShrinking(table: DistanceTable): DistanceTable {
    return Object.fromEntries(Object.entries(table).map(([species, {cases, water, line}]) => {
        const weights = cases.map(n => Math.max(n, 1));
        const upward = (rows: number[][]) => {
            const columns = QUANTILES.map((_, q) => pooledUpward(rows.map(row => row[q]!), weights));
            return rows.map((_, band) => columns.map(column => Math.round(column[band]!)));
        };
        return [species, {cases, water: upward(water), line: upward(line)}];
    }));
}

/**
 * The table of the measured distances as the build would use one: from the cases whose last report
 * is not an area, to which alone the build applies it, and never shrinking with the horizon.
 */
export const builtTableOf = (grid: WaterGrid, cases: readonly Case[]): DistanceTable =>
    neverShrinking(tableOf(pairsOf(grid, cases.filter(c => !isArea(c.earlier[c.earlier.length - 1]!)))));

/** A species' distances at a horizon, or every species' where the table has none of its own. */
export const speciesDistancesAt = (table: DistanceTable, metric: Metric, species: string, horizonH: number): number[] =>
    distancesAt((table[species] ?? table['all']!)[metric], horizonH);

/** The table as the build reads it (src/forecast-distances.json): by water alone. */
export const waterOnly = (table: DistanceTable): WaterDistanceTable =>
    Object.fromEntries(Object.entries(table).map(([species, {cases, water}]) => [species, {cases, water}]));
