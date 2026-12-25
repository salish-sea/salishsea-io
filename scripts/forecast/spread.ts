/**
 * Chance moved and spread over the water cells, step by step in time. Each step, the chance in
 * every cell first drifts, by whole cells, and then passes a little of itself to each of the
 * eight cells round it. It only ever passes between cells joined by water: what would have
 * gone to land, or to a cell the forecast may not sit on, stays where it was. So the total
 * stays one, and no random numbers are used.
 */
import { seaDistance, straightLineInWater, type LonLat, type WaterGrid } from '../../src/sea-distance.ts';
import { CELL_M, pointOf, type Cells } from './grid.ts';

/** The eight neighbours, in columns east and rows north; each four is the other turned about. */
const DIRECTIONS: readonly (readonly [number, number])[] = [
    [1, 0], [0, 1], [1, 1], [-1, 1],
    [-1, 0], [0, -1], [-1, -1], [1, -1],
];
const HALF = DIRECTIONS.length / 2;
/** Two neighbouring cells are joined where the way between them by water is no more than this many times the straight one. */
const JOINED_WITHIN = 2;

/**
 * For each cell and each direction, the cell joined to it that way, or the cell itself where
 * there is none. Only cells in `open` are joined to anything.
 */
export function linksOf(grid: WaterGrid, cells: Cells, open: readonly number[]): Int32Array {
    const {size} = cells, links = new Int32Array(size * size * DIRECTIONS.length);
    for (let k = 0; k < size * size; k++) links.fill(k, k * DIRECTIONS.length, (k + 1) * DIRECTIONS.length);
    const within = new Uint8Array(size * size);
    for (const k of open) within[k] = 1;
    const joined = (a: LonLat, b: LonLat, straightM: number) =>
        straightLineInWater(grid, a, b) ||
        ['straight', 'routed'].includes(seaDistance(grid, a, b, {limitM: JOINED_WITHIN * straightM}).kind);
    for (const k of open) {
        for (let d = 0; d < HALF; d++) {
            const [dx, dy] = DIRECTIONS[d]!;
            const i = k % size + dx, row = Math.floor(k / size) + dy, j = row * size + i;
            if (i < 0 || i >= size || row >= size || !within[j]) continue;
            if (!joined(pointOf(cells, k), pointOf(cells, j), CELL_M * Math.hypot(dx, dy))) continue;
            links[k * DIRECTIONS.length + d] = j;
            links[j * DIRECTIONS.length + d + HALF] = k;
        }
    }
    return links;
}

/** A step is at most this long, so that the drift is followed closely. */
const STEP_S = 180;
/**
 * The most a step may add to the variance along each axis, in cells squared: a cell then
 * passes 0.04 of its chance to each diagonal neighbour and 0.16 to each of the four others,
 * and keeps a fifth.
 */
const MOST_PER_STEP = 0.48;

export type Spreading = {
    seconds: number,
    /** How fast the chance spreads: the variance added along each axis, in m² a second. */
    rate: number,
    /** Metres east and north the chance drifts between two times, in seconds from the start. */
    drift: (from: number, to: number) => readonly [number, number],
};

export function spread(start: Float64Array, links: Int32Array, open: readonly number[], {seconds, rate, drift}: Spreading): Float64Array {
    if (!(seconds > 0)) return start.slice();
    const variance = rate * seconds / CELL_M ** 2;
    const steps = Math.max(Math.ceil(seconds / STEP_S), Math.ceil(variance / MOST_PER_STEP));
    // The share to a diagonal neighbour; four times it goes to each of the other four.
    const share = variance / steps / 12;
    let chance = start.slice(), next = new Float64Array(start.length);
    const pass = () => { [chance, next] = [next, chance]; next.fill(0); };
    let east = 0, north = 0;
    for (let step = 0; step < steps; step++) {
        const [x, y] = drift(seconds * step / steps, seconds * (step + 1) / steps);
        east += x / CELL_M;
        north += y / CELL_M;
        // The drift is added up, and each time it comes to more than half a cell the chance moves
        // one, whole, so that drifting does not itself spread it. At exactly half it stays: moving
        // would leave it half a cell the other way, to be moved back, without end.
        while (Math.abs(east) > 0.5 || Math.abs(north) > 0.5) {
            const dx = Math.abs(east) > 0.5 ? Math.sign(east) : 0, dy = Math.abs(north) > 0.5 ? Math.sign(north) : 0;
            east -= dx;
            north -= dy;
            const d = DIRECTIONS.findIndex(([a, b]) => a === dx && b === dy);
            for (const k of open) next[links[k * DIRECTIONS.length + d]!]! += chance[k]!;
            pass();
        }
        if (share > 0) {
            for (const k of open) {
                const p = chance[k]!;
                if (p === 0) continue;
                for (let d = 0; d < DIRECTIONS.length; d++) {
                    const [dx, dy] = DIRECTIONS[d]!;
                    next[links[k * DIRECTIONS.length + d]!]! += p * (dx !== 0 && dy !== 0 ? share : 4 * share);
                }
                next[k]! += p * (1 - 20 * share);
            }
            pass();
        }
    }
    return chance;
}
