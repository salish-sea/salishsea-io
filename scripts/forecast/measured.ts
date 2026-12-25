/**
 * The measured distances: from the tuning year's cases, how far the next report was from the
 * last, by species and by how long after. For each band, the distance that held it 50, 80, 90,
 * 95 and 99 times in 100.
 */
import { SNAP_RADIUS_M, type WaterGrid } from '../../src/sea-distance.ts';
import { metresBetween, type Case } from './cases.ts';
import { waterDistances } from './grid.ts';

/**
 * The upper edge of each band of horizons, in minutes. A band runs from the edge before it up to,
 * but not including, its own; the first takes everything before its edge and the last anything later.
 */
export const BANDS_MIN = [10, 20, 30, 45, 60, 90, 120] as const;
export const QUANTILES = [0.5, 0.8, 0.9, 0.95, 0.99] as const;
/** A species with fewer cases than this in a band takes every species' distances there. */
const FEWEST_CASES = 20;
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

type Pair = {species: string, band: number, water: number, line: number};

/** How far the next report of each case was, by water and in a line. */
export function pairsOf(grid: WaterGrid, cases: readonly Case[]): Pair[] {
    return cases.map(c => {
        const line = metresBetween(c.lastPoint, c.nextPoint);
        let water = waterDistances(grid, c.lastPoint, Math.min(SEARCH_M, 2 * line + SNAP_RADIUS_M + 3000)).at(c.nextPoint);
        if (water === Infinity) water = waterDistances(grid, c.lastPoint, SEARCH_M).at(c.nextPoint);
        return {species: c.species, band: bandOf(c.horizonH), water: Math.min(water, SEARCH_M), line};
    });
}

export function tableOf(pairs: readonly Pair[]): DistanceTable {
    // With nothing to measure, every distance would be the search's limit.
    if (pairs.length === 0) throw new Error("no tuning cases to measure distances from: were the tuning year's day files read?");
    const table: DistanceTable = {};
    const bands = BANDS_MIN.map((_, i) => i);
    for (const species of ['all', ...[...new Set(pairs.map(p => p.species))].sort()]) {
        const mine = bands.map(band => pairs.filter(p => p.band === band && (species === 'all' || p.species === species)));
        const at = (metric: Metric) => mine.map((list, band) => {
            const used = list.length >= FEWEST_CASES ? list : pairs.filter(p => p.band === band);
            const sorted = used.map(p => p[metric]).sort((a, b) => a - b);
            return QUANTILES.map(q => sorted.length ? Math.round(quantile(sorted, q)) : SEARCH_M);
        });
        table[species] = {cases: mine.map(l => l.length), water: at('water'), line: at('line')};
    }
    return table;
}

/** The distances at a horizon, read between the middles of the bands and held level past the first and last. */
export function distancesAt(table: DistanceTable, metric: Metric, species: string, horizonH: number): number[] {
    const rows = (table[species] ?? table['all']!)[metric];
    const middles = BANDS_MIN.map((edge, i) => ((i === 0 ? 0 : BANDS_MIN[i - 1]!) + edge) / 2);
    const minutes = horizonH * 60;
    let i = 0;
    while (i < middles.length - 2 && minutes > middles[i + 1]!) i++;
    const w = Math.min(1, Math.max(0, (minutes - middles[i]!) / (middles[i + 1]! - middles[i]!)));
    return rows[i]!.map((d, q) => d + w * (rows[i + 1]![q]! - d));
}
