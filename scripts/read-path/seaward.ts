/**
 * Where the animals most likely were, for a point that is most likely the observer's, on or
 * near the shore (decision 124, salish-quqf.12): in the water about 900 m seaward of it.
 *
 * "Seaward" is not a direction. Taking the direction away from the nearest land, as the
 * research note's measurements did, points the wrong way in a narrow channel, a cove and at
 * the tip of a peninsula, where the nearest land is on both sides or all round. Instead of a
 * direction, the rule picks a place from the water itself:
 *
 *   1. Take the water cells whose centres are 700 to 1,100 m from the reported point (900 m
 *      is the median distance in our own sightings between an observer and the animals;
 *      the band is a cell or two on each side of it, so the choice is not made by which
 *      single ring of cells happens to hold water).
 *   2. Keep only the cells connected by water to the point's own water, within REACH_M of
 *      the point: a point on one side of a peninsula must not be placed in the water on the
 *      other side. Water counts as connected across cells that share an edge, not a corner,
 *      since two land cells touching at a corner would otherwise let the search through a
 *      neck of land one cell wide. (The one narrow pass the join rule crosses corner to
 *      corner, Dodd Narrows, is therefore not crossed here: a point beside it is placed
 *      on its own side.)
 *   3. Of those, take the cell farthest from land, comparing in steps of LAND_STEP_M. Open water is "seaward"; the inside of a
 *      bay mouth or a channel's middle is the best a narrow place offers.
 *   4. If the band holds no such cell (a small cove, a narrow channel, a point at the head
 *      of an inlet), take instead the connected cells within REACH_M whose distance from the
 *      point is nearest to 900 m (within FALLBACK_SLACK_M of the nearest), and of those the
 *      one farthest from land. The reason is the same: in a cove the open water is the
 *      way out, and it is as near 900 m as the cove allows.
 *   5. Cells in the same step go to the one nearer 900 m, then to the more northern one,
 *      then the more western, so the same point always gives the same place.
 *
 * A point on land is connected through the nearest water within SNAP_M of it; one with no water that near, or outside the
 * mask, or whose water holds no cell to take, is not placed: null, and the caller keeps the
 * reported point. A cell beyond the mask's edge is neither water nor land here, as in
 * onLandOrWithin.
 */
import { WaterGrid, type LonLat } from '../../src/sea-distance.ts';

/** About how far from the observer the animals are placed: the median in our own sightings (decision 124). */
export const SEAWARD_M = 900;
/** The band the first choice is made in: 200 m either side of SEAWARD_M, a couple of 90 m cells. */
export const BAND_M: readonly [number, number] = [700, 1100];
/** How far from the point a cell may be and still be reached by water: the search's window. */
export const REACH_M = 1500;
/** How near to 900 m the fallback's cells must be, beyond the nearest one's distance. */
export const FALLBACK_SLACK_M = 150;
/**
 * How far from the point a point on land looks for the water it connects through. A point with
 * none that near is too far inland to be an observer on the shore (the band reaches 1,100 m), and
 * is not placed; Peter's decision, 2026-11-30: twelve months held 20 such points, in Seattle,
 * Tacoma and Everett, which the second rule had put at the nearest shore 1.2 to 2 km off.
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
    /** 'band': chosen among the cells 700 to 1,100 m out. 'fallback': none was there. */
    how: 'band' | 'fallback',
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

    // The water the point stands in, or the nearest within SNAP_M when it is on land.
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
            // ties go to the more northern, then the more western cell, by scan order
            if (metres < best) { best = metres; anchor = r * w + c; }
        }
        if (anchor < 0) return null;
    }

    // Flood the water within REACH_M of the point from the anchor, across shared edges.
    const reached = new Uint8Array(w * h);
    const stack = [anchor];
    reached[anchor] = 1;
    while (stack.length > 0) {
        const id = stack.pop()!;
        const c = id % w, r = (id - c) / w;
        for (const [dc, dr] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
            const nc = c + dc, nr = r + dr;
            if (nc < 0 || nr < 0 || nc >= w || nr >= h) continue;
            const nid = nr * w + nc;
            if (!water[nid] || reached[nid] || metresFrom(nc, nr) > REACH_M) continue;
            reached[nid] = 1;
            stack.push(nid);
        }
    }

    const toLand = landDistancesSquared(w, h, mx, my, land);
    type Cell = {id: number, metres: number, landM: number};
    const cells: Cell[] = [];
    for (let id = 0; id < w * h; id++) {
        if (!reached[id]) continue;
        const c = id % w, r = (id - c) / w;
        cells.push({id, metres: metresFrom(c, r), landM: Math.min(Math.sqrt(toLand[id]!), LAND_CAP_M)});
    }
    // Farthest from land; then nearer 900 m; then the northern (smaller id, since rows run north to south), then the western.
    const farness = (cell: Cell) => Math.floor(cell.landM / LAND_STEP_M);
    const better = (a: Cell, b: Cell) =>
        farness(a) !== farness(b) ? farness(a) > farness(b)
        : Math.abs(a.metres - SEAWARD_M) !== Math.abs(b.metres - SEAWARD_M) ? Math.abs(a.metres - SEAWARD_M) < Math.abs(b.metres - SEAWARD_M)
        : a.id < b.id;
    const pick = (pool: Cell[]) => pool.reduce((best, cell) => better(cell, best) ? cell : best);

    let how: 'band' | 'fallback' = 'band';
    let pool = cells.filter(cell => cell.metres >= BAND_M[0] && cell.metres <= BAND_M[1]);
    if (pool.length === 0) {
        how = 'fallback';
        if (cells.length === 0) return null;
        const nearest = Math.min(...cells.map(cell => Math.abs(cell.metres - SEAWARD_M)));
        pool = cells.filter(cell => Math.abs(cell.metres - SEAWARD_M) <= nearest + FALLBACK_SLACK_M);
    }
    const chosen = pick(pool);
    const c = chosen.id % w, r = (chosen.id - c) / w;
    return {at: [grid.lonOf(c0 + c), grid.latOf(r0 + r)], how, distanceM: chosen.metres, landM: chosen.landM};
}
