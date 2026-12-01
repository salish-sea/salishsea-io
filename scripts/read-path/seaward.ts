/**
 * Where the animals most likely were, for a point that is most likely the observer's, on or
 * near the shore (decision 124, salish-quqf.12): in the water about 900 m seaward of it.
 *
 * "Seaward" is not a direction. Taking the direction away from the nearest land, as the
 * research note's measurements did, points the wrong way in a narrow channel, a cove and at
 * the tip of a peninsula, where the nearest land is on both sides or all round. Instead the
 * rule picks a place from the water itself:
 *
 *   1. Take the water cells whose centres are 700 to 1,100 m from the reported point (900 m
 *      is the median distance in our own sightings between an observer and the animals; the
 *      band is a cell or two each side of it, so the choice does not hang on which single
 *      ring of cells happens to hold water).
 *   2. Keep only the cells the point's own water reaches by swimming: a path through water of at
 *      most REACH_M. The swim starts from the water nearest the point and the water cells within
 *      two cells of it (a point on land beside a small pocket of sea is next to open water too).
 *      A straight-line limit is not enough: it goes round a headland and puts the animals in the
 *      water on its far side (Echo Bay on Sucia Island, a bay that opens east, was placed north
 *      of the island across 500 m of land). A diagonal step needs both cells beside it to be
 *      water, so the path never squeezes through a corner where two land cells touch.
 *   3. Keep only the cells with no unbroken stretch of land longer than MAX_LAND_ON_LINE_M on the
 *      straight line from the water the swim started in (and from the point itself): not behind an islet or a spit (and not Port Townsend's cell
 *      the sea joins only at a corner).
 *   4. Of those, take the cell farthest from land, comparing in steps of LAND_STEP_M, then the one
 *      nearer 900 m, then the more northern, then the more western, so the same point always gives
 *      the same place. Open water is "seaward"; the middle of a channel is the best a narrow place offers.
 *
 * There is no second rule for a place with nothing in the band: a point is not placed, and the
 * caller keeps it where it is with 6,000 m, when it is outside the mask; it is on land with no
 * water within SNAP_M; no cell is in the band; or the best cell is less than MIN_LAND_M from land
 * (a creek has no open water, only its inland end: False Creek). The mask counts some rivers as
 * sea (the Columbia up to its east edge), and nothing here tells a river from the sea. A cell
 * beyond the mask's edge is neither water nor land here, as in onLandOrWithin.
 */
import { WaterGrid, type LonLat } from '../../src/sea-distance.ts';

/** About how far from the observer the animals are placed: the median in our own sightings (decision 124). */
export const SEAWARD_M = 900;
/** The longest unbroken stretch of land the straight line from the water the swim started in to a cell may cross (two strips of 93 m are allowed, one of 190 m is not): an islet or a spit between them. */
export const MAX_LAND_ON_LINE_M = 150;
/** The swim starts from the nearest water and the water this many cells (about 90 m each) round it. */
export const START_CELLS = 2;
/** A place whose best cell is nearer land than this has no open water: the point is not placed. */
export const MIN_LAND_M = 200;
/** The band the first choice is made in: 200 m either side of SEAWARD_M, a couple of 90 m cells. */
export const BAND_M: readonly [number, number] = [700, 1100];
/** How far a cell may be by a path through water from the point's own water, and so how far in a straight line. */
export const REACH_M = 1500;
/**
 * How far from the point a point on land looks for the water it connects through. A point with
 * none that near is too far inland to be an observer on the shore (the band reaches 1,100 m), and
 * is not placed; Peter's decision, 2026-11-30: twelve months held 20 such points, in Seattle,
 * Tacoma and Everett.
 */
export const SNAP_M = 1100;
/** Distance from land is measured to here; farther is "open", all alike. */
const LAND_CAP_M = 1500;
/**
 * Distances from land are compared in steps this wide. The mask is good to about a cell (90 m),
 * and comparing to the metre sent most placements to the far edge of the band (median 1,076 m
 * from the point, against the 900 m asked for); at 200 m the median is 971 m and the cell
 * is still far from land (measured on twelve months of production, 2,239 points).
 */
export const LAND_STEP_M = 200;

export type Seaward = {
    /** The animals' position: the centre of a water cell. */
    at: LonLat,
    /** Metres from the reported point to `at`. */
    distanceM: number,
    /** Metres from `at` to the nearest land cell, up to LAND_CAP_M. */
    landM: number,
};

/**
 * Squared distance (cells squared, in metres) from each cell of a w by h window to the
 * nearest land cell, by Felzenszwalb and Huttenlocher's exact transform, one axis at a
 * time. `isLand` is true for a cell that is land; the rest of the window, including
 * beyond the mask's edge, is not.
 */
function landDistancesSquared(w: number, h: number, mx: number, my: number, isLand: Uint8Array): Float64Array {
    const INF = 1e20;
    const d = new Float64Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = isLand[i] ? 0 : INF;
    const v = new Int32Array(Math.max(w, h)), z = new Float64Array(Math.max(w, h) + 1), f = new Float64Array(Math.max(w, h));
    const pass = (n: number, step: number, at: (i: number) => number, set: (i: number, value: number) => void) => {
        for (let i = 0; i < n; i++) f[i] = d[at(i)]!;
        let k = 0;
        v[0] = 0; z[0] = -INF; z[1] = INF;
        for (let q = 1; q < n; q++) {
            let s: number;
            for (;;) {
                const p = v[k]!;
                s = ((f[q]! + (q * step) ** 2) - (f[p]! + (p * step) ** 2)) / (2 * q * step - 2 * p * step);
                if (s <= z[k]! && k > 0) k--; else break;
            }
            k++;
            v[k] = q; z[k] = s; z[k + 1] = INF;
        }
        k = 0;
        for (let q = 0; q < n; q++) {
            while (z[k + 1]! < q * step) k++;
            const p = v[k]!;
            set(q, (q * step - p * step) ** 2 + f[p]!);
        }
    };
    for (let x = 0; x < w; x++) pass(h, my, i => i * w + x, (i, value) => { d[i * w + x] = value; });
    for (let y = 0; y < h; y++) pass(w, mx, i => y * w + i, (i, value) => { d[y * w + i] = value; });
    return d;
}

/**
 * The longest unbroken run of land, in metres, on the straight line between two points given in fractional
 * cells, sampled twice a cell. Separate strips of land are not added up: a line across two strips of 93 m
 * each has a longest run of 93 m, and one across a single strip of 190 m has 190. With `fromPoint`, the walk
 * across land from a point on land to the first water does not count.
 */
export function longestLandRunM(isWater: (col: number, row: number) => boolean, c1: number, r1: number, c2: number, r2: number,
    mx: number, my: number, fromPoint = false): number {
    const steps = Math.max(1, Math.ceil(Math.hypot(c2 - c1, r2 - r1) * 2)); let run = 0, best = 0, wet = !fromPoint;
    const stepM = Math.hypot((c2 - c1) * mx, (r2 - r1) * my) / steps;
    for (let i = 0; i <= steps; i++) {
        const c = Math.floor(c1 + (c2 - c1) * i / steps), r = Math.floor(r1 + (r2 - r1) * i / steps);
        if (isWater(c, r)) { run = 0; wet = true; } else if (wet) { run += stepM; best = Math.max(best, run); }
    }
    return best;
}

/** Where the animals are placed for a reported point, or null when they cannot be (see the file's comment). */
export function seawardOf(grid: WaterGrid, lon: number, lat: number): Seaward | null {
    if (!grid.contains(lon, lat)) return null;
    const col0 = grid.colAt(lon), row0 = grid.rowAt(lat);
    const rowP = Math.floor(row0), colP = Math.floor(col0);
    const [mx, my] = grid.metresPerCell(rowP);
    // The window holds every cell a search can touch, and the land the distance from a chosen cell looks at.
    const windowM = REACH_M + LAND_CAP_M;
    const reachC = Math.ceil(windowM / mx), reachR = Math.ceil(windowM / my);
    const c0 = colP - reachC, r0 = rowP - reachR;
    const w = 2 * reachC + 1, h = 2 * reachR + 1;
    const water = new Uint8Array(w * h), land = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
        const col = c0 + c, row = r0 + r;
        if (col < 0 || row < 0 || col >= grid.width || row >= grid.height) continue; // off the mask: neither
        if (grid.isWaterCell(col, row)) water[r * w + c] = 1; else land[r * w + c] = 1;
    }
    const metresFrom = (c: number, r: number) => {
        // from the point to the cell's centre
        return Math.hypot((c0 + c + 0.5 - col0) * mx, (r0 + r + 0.5 - row0) * my);
    };

    // The water the point stands in, or the nearest within SNAP_M when it is on land, and the water within
    // two cells of it: the swim starts from all of them.
    const pc = colP - c0, pr = rowP - r0;
    let anchor = -1;
    if (water[pr * w + pc]) anchor = pr * w + pc;
    else {
        let best = SNAP_M;
        const snapC = Math.ceil(SNAP_M / mx), snapR = Math.ceil(SNAP_M / my);
        for (let r = pr - snapR; r <= pr + snapR; r++) for (let c = pc - snapC; c <= pc + snapC; c++) {
            if (r < 0 || c < 0 || r >= h || c >= w || !water[r * w + c]) continue;
            // the cell's nearest point to the position, as sea-distance.ts measures a snap
            const nearC = Math.min(Math.max(col0, c0 + c), c0 + c + 1), nearR = Math.min(Math.max(row0, r0 + r), r0 + r + 1);
            const metres = Math.hypot((nearC - col0) * mx, (nearR - row0) * my);
            if (metres < best) { best = metres; anchor = r * w + c; }
        }
        if (anchor < 0) return null;
    }
    const swum = new Float64Array(w * h).fill(Infinity);
    const origin = new Int32Array(w * h).fill(-1); // the starting cell each cell was reached from
    const heap: [number, number][] = [];
    const ac = anchor % w, ar = (anchor - ac) / w;
    for (let r = Math.max(0, ar - START_CELLS); r <= Math.min(h - 1, ar + START_CELLS); r++) for (let c = Math.max(0, ac - START_CELLS); c <= Math.min(w - 1, ac + START_CELLS); c++)
        if (water[r * w + c]) { swum[r * w + c] = 0; origin[r * w + c] = r * w + c; heap.push([0, r * w + c]); }
    const settle = () => { // pop the smallest, by a binary heap
        const top = heap[0]!, last = heap.pop()!;
        if (heap.length > 0) {
            heap[0] = last;
            for (let i = 0;;) {
                let c = 2 * i + 1;
                if (c >= heap.length) break;
                if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++;
                if (heap[c]![0] >= heap[i]![0]) break;
                [heap[i], heap[c]] = [heap[c]!, heap[i]!]; i = c;
            }
        }
        return top;
    };
    // Swim: moves to the eight neighbours, a diagonal one only where both cells beside it are water too.
    while (heap.length > 0) {
        const [dist, id] = settle();
        if (dist > swum[id]!) continue;
        const c = id % w, r = (id - c) / w;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
            if (dc === 0 && dr === 0) continue;
            const nc = c + dc, nr = r + dr;
            if (nc < 0 || nr < 0 || nc >= w || nr >= h || !water[nr * w + nc]) continue;
            if (dc !== 0 && dr !== 0 && (!water[r * w + nc] || !water[nr * w + c])) continue;
            const through = dist + Math.hypot(dc * mx, dr * my);
            const nid = nr * w + nc;
            if (through > REACH_M || through >= swum[nid]!) continue;
            swum[nid] = through;
            origin[nid] = origin[id]!;
            heap.push([through, nid]);
            for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; }
        }
    }

    const landOnLine = (c1: number, r1: number, c2: number, r2: number, fromPoint = false) =>
        longestLandRunM((c, r) => water[r * w + c] === 1, c1, r1, c2, r2, mx, my, fromPoint);
    const toLand = landDistancesSquared(w, h, mx, my, land);
    type Cell = {id: number, metres: number, landM: number};
    const cells: Cell[] = [];
    for (let id = 0; id < w * h; id++) {
        if (swum[id] === Infinity) continue;
        const c = id % w, r = (id - c) / w;
        const metres = metresFrom(c, r);
        if (metres < BAND_M[0] || metres > BAND_M[1]) continue;
        const o = origin[id]!;
        if (landOnLine(o % w + 0.5, (o - o % w) / w + 0.5, c + 0.5, r + 0.5) > MAX_LAND_ON_LINE_M) continue;
        // nor land between the point itself and the cell, whichever start the swim came from
        if (landOnLine(col0 - c0, row0 - r0, c + 0.5, r + 0.5, true) > MAX_LAND_ON_LINE_M) continue;
        cells.push({id, metres, landM: Math.min(Math.sqrt(toLand[id]!), LAND_CAP_M)});
    }
    if (cells.length === 0) return null;
    // Farthest from land; then nearer 900 m; then the northern (smaller id, since rows run north to south), then the western.
    const farness = (cell: Cell) => Math.floor(cell.landM / LAND_STEP_M);
    const better = (a: Cell, b: Cell) =>
        farness(a) !== farness(b) ? farness(a) > farness(b)
        : Math.abs(a.metres - SEAWARD_M) !== Math.abs(b.metres - SEAWARD_M) ? Math.abs(a.metres - SEAWARD_M) < Math.abs(b.metres - SEAWARD_M)
        : a.id < b.id;
    const chosen = cells.reduce((best, cell) => better(cell, best) ? cell : best);
    // A channel or creek whose every cell is within MIN_LAND_M of a bank has no open water to put the animals in, only its inland end.
    if (chosen.landM < MIN_LAND_M) return null;
    const c = chosen.id % w, r = (chosen.id - c) / w;
    return {at: [grid.lonOf(c0 + c), grid.latOf(r0 + r)], distanceM: chosen.metres, landM: chosen.landM};
}
