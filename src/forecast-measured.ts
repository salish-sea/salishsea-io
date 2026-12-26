/**
 * The measured distances: how far a group's next report was from its last, read from past
 * reports by species and by how long after. A forecast made from them puts each share of its
 * chance within its distance by water of the last report (forecast-model.ts). The build makes a
 * group of one or two reports' forecast so, from tables the tuning writes
 * (forecast-distances.json), and scripts/forecast/ scores them with these functions.
 */

/**
 * The upper edge of each band of horizons, in minutes. A band runs from the edge before it up to,
 * but not including, its own; the first takes everything before its edge and the last anything later.
 */
export const BANDS_MIN = [10, 20, 30, 45, 60, 90, 120] as const;
/** The shares of next reports each band's distances held. */
export const QUANTILES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99] as const;

/**
 * For each species, and `all` for every species together: the cases each band was read from, and
 * for each band the distance by water in metres at each of QUANTILES.
 */
export type WaterDistanceTable = {
    [species: string]: {cases: number[], water: number[][]},
};

/**
 * The distances at a horizon, from one species' rows of a band each: read between the middles of
 * the bands, and held level past the first and last.
 */
export function distancesAt(rows: readonly (readonly number[])[], horizonH: number): number[] {
    const middles = BANDS_MIN.map((edge, i) => ((i === 0 ? 0 : BANDS_MIN[i - 1]!) + edge) / 2);
    const minutes = horizonH * 60;
    let i = 0;
    while (i < middles.length - 2 && minutes > middles[i + 1]!) i++;
    const w = Math.min(1, Math.max(0, (minutes - middles[i]!) / (middles[i + 1]! - middles[i]!)));
    return rows[i]!.map((d, q) => d + w * (rows[i + 1]![q]! - d));
}

/**
 * Cumulative shares of the chance within growing distances: `{radiusM: 1200, upTo: 0.5}` says half
 * the chance is within 1,200 m.
 */
export type Shell = {radiusM: number, upTo: number};

/**
 * The distances of QUANTILES that shape a forecast, named in `shares`, and how far the chance
 * beyond the outermost is spread: as far as the group could be (`reachM`), or the widest of the
 * distances where that is farther.
 */
export function measuredShells(rows: readonly (readonly number[])[], shares: readonly number[], horizonH: number, reachM: number) {
    const distances = distancesAt(rows, horizonH);
    const shells: Shell[] = shares.map(upTo => ({radiusM: distances[QUANTILES.indexOf(upTo as typeof QUANTILES[number])]!, upTo}));
    return {shells, outerM: Math.max(reachM, distances[distances.length - 1]!)};
}

/**
 * The chance on each open cell: each shell's share even over the cells in it, by area. Also
 * gives the open cell nearest the centre, which is inside even a distance smaller than a cell.
 */
export function shellChances(metres: ArrayLike<number>, open: (k: number) => boolean, all: readonly Shell[], areaOf: (k: number) => number = () => 1) {
    let nearest = -1;
    for (let k = 0; k < metres.length; k++) if (open(k) && (nearest < 0 || metres[k]! < metres[nearest]!)) nearest = k;
    const shellOf = new Int8Array(metres.length).fill(-1);
    const area = all.map(() => 0);
    for (let k = 0; k < metres.length; k++) {
        if (!open(k)) continue;
        const i = k === nearest ? 0 : all.findIndex(s => metres[k]! <= s.radiusM);
        if (i < 0) continue;
        shellOf[k] = i;
        area[i]! += areaOf(k);
    }
    // A shell no cell's centre falls in gives its share to the one inside it.
    const share = all.map((s, i) => s.upTo - (i > 0 ? all[i - 1]!.upTo : 0));
    for (let i = share.length - 1; i > 0; i--) if (area[i] === 0) { share[i - 1]! += share[i]!; share[i] = 0; }
    const chance = new Float64Array(metres.length);
    for (let k = 0; k < metres.length; k++) if (shellOf[k]! >= 0) chance[k] = share[shellOf[k]!]! * areaOf(k) / area[shellOf[k]!]!;
    return {chance, nearest};
}
