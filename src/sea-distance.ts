/**
 * Distance by sea between two points, and the path a swimmer would take (salish-20u7.2),
 * from the basemap's water mask: the sea as a grid of about 90 m cells, each water or land
 * (basemap decision 028, scripts/read-path/water-mask.ts reads it). Pure TypeScript with
 * no Node APIs, so the browser could load the mask and use it too.
 *
 * When the straight line between the points stays in water, that is the distance, as
 * before. Otherwise the search is A* over the cells with eight-way moves (Dodd Narrows is
 * joined only corner to corner), stopping once every route would cost more than the limit
 * (decision 063's 20 km), so each search covers only the patch of sea that could hold a
 * route within it. The path comes back as cell centres, then straightened: from each
 * vertex it skips to the farthest later vertex that can still be seen across water, so a
 * drawn leg bends at headlands rather than stepping along the grid.
 */
import { distance } from '@turf/distance';

export type LonLat = [lon: number, lat: number];

/** How the mask is laid over the earth, as the JSON beside the picture gives it. */
export type WaterGridSpec = {
    /** West, south, east, north, in degrees. */
    bbox: [number, number, number, number],
    width: number,
    height: number,
    /** A cell's width and height, in degrees of longitude and latitude. */
    cell: [number, number],
};

const METRES_PER_DEGREE_LAT = 110_574;
const METRES_PER_DEGREE_LON_AT_EQUATOR = 111_320;
const rad = (degrees: number) => degrees * Math.PI / 180;

/**
 * The mask, one bit a cell (8 MB for the whole Salish Sea rather than 64): rows run north
 * to south, columns west to east, and each row is padded to a whole byte, the first cell
 * in the byte's high bit, which is how a 1-bit PNG lays its rows out.
 */
export class WaterGrid {
    readonly bits: Uint8Array;
    readonly spec: WaterGridSpec;
    readonly stride: number;
    constructor(bits: Uint8Array, spec: WaterGridSpec) {
        this.bits = bits;
        this.spec = spec;
        this.stride = Math.ceil(spec.width / 8);
        if (bits.length !== this.stride * spec.height) {
            throw new Error(`a ${spec.width} by ${spec.height} mask takes ${this.stride * spec.height} bytes, not ${bits.length}`);
        }
    }

    get width() { return this.spec.width; }
    get height() { return this.spec.height; }

    /** Whether the cell is water; a cell outside the grid is not. */
    isWaterCell(col: number, row: number): boolean {
        if (col < 0 || row < 0 || col >= this.spec.width || row >= this.spec.height) return false;
        return (this.bits[row * this.stride + (col >> 3)]! >> (7 - (col & 7)) & 1) === 1;
    }

    /** The column holding the longitude, fractional: 2.5 is the middle of column 2. */
    colAt(lon: number): number { return (lon - this.spec.bbox[0]) / this.spec.cell[0]; }
    rowAt(lat: number): number { return (this.spec.bbox[3] - lat) / this.spec.cell[1]; }
    /** The longitude and latitude of a cell's centre. */
    lonOf(col: number): number { return this.spec.bbox[0] + (col + 0.5) * this.spec.cell[0]; }
    latOf(row: number): number { return this.spec.bbox[3] - (row + 0.5) * this.spec.cell[1]; }

    contains(lon: number, lat: number): boolean {
        const col = this.colAt(lon), row = this.rowAt(lat);
        return col >= 0 && row >= 0 && col < this.spec.width && row < this.spec.height;
    }

    isWater(lon: number, lat: number): boolean {
        return this.isWaterCell(Math.floor(this.colAt(lon)), Math.floor(this.rowAt(lat)));
    }

    /** How many metres a cell spans east to west and north to south in the row; longitude cells narrow toward the pole. */
    metresPerCell(row: number): [number, number] {
        return [
            this.spec.cell[0] * METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(rad(this.latOf(row))),
            this.spec.cell[1] * METRES_PER_DEGREE_LAT,
        ];
    }
}

/**
 * Whether the line between two points, in fractional column and row, stays in water: it
 * visits each cell the line crosses, and passes from one cell to the next across a shared
 * corner without testing the two cells beside it, which is how the search moves.
 */
function seesAcross(grid: WaterGrid, c0: number, r0: number, c1: number, r1: number): boolean {
    let col = Math.floor(c0), row = Math.floor(r0);
    const endCol = Math.floor(c1), endRow = Math.floor(r1);
    if (!grid.isWaterCell(col, row)) return false;
    const dc = c1 - c0, dr = r1 - r0;
    const stepC = dc > 0 ? 1 : -1, stepR = dr > 0 ? 1 : -1;
    // How far along the line (0 to 1) the next vertical and horizontal cell edges are.
    let tC = dc === 0 ? Infinity : ((dc > 0 ? col + 1 : col) - c0) / dc;
    let tR = dr === 0 ? Infinity : ((dr > 0 ? row + 1 : row) - r0) / dr;
    const deltaC = dc === 0 ? Infinity : Math.abs(1 / dc), deltaR = dr === 0 ? Infinity : Math.abs(1 / dr);
    for (let guard = Math.abs(endCol - col) + Math.abs(endRow - row) + 2; (col !== endCol || row !== endRow) && guard > 0; guard--) {
        if (Math.abs(tC - tR) < 1e-12) { col += stepC; row += stepR; tC += deltaC; tR += deltaR; }
        else if (tC < tR) { col += stepC; tC += deltaC; }
        else { row += stepR; tR += deltaR; }
        if (!grid.isWaterCell(col, row)) return false;
    }
    return true;
}

/** Whether the straight line between two points stays in water. */
export function straightLineInWater(grid: WaterGrid, a: LonLat, b: LonLat): boolean {
    return seesAcross(grid, grid.colAt(a[0]), grid.rowAt(a[1]), grid.colAt(b[0]), grid.rowAt(b[1]));
}

/** How far from the grid's water a point on land may be and still be moved to it. */
export const SNAP_RADIUS_M = 2000;

/** The nearest water cell within the radius, by metres from the point, or null. */
export function nearestWaterCell(grid: WaterGrid, lon: number, lat: number, radiusM: number): [col: number, row: number] | null {
    const col0 = grid.colAt(lon), row0 = grid.rowAt(lat);
    const [mx, my] = grid.metresPerCell(Math.floor(row0));
    const reachC = Math.ceil(radiusM / mx), reachR = Math.ceil(radiusM / my);
    let best: [number, number] | null = null, bestM = radiusM;
    for (let row = Math.floor(row0) - reachR; row <= Math.floor(row0) + reachR; row++) {
        for (let col = Math.floor(col0) - reachC; col <= Math.floor(col0) + reachC; col++) {
            if (!grid.isWaterCell(col, row)) continue;
            // The cell's nearest point to the position, so a point at a cell's edge is next to the cell beyond it.
            const nearC = Math.min(Math.max(col0, col), col + 1), nearR = Math.min(Math.max(row0, row), row + 1);
            const metres = Math.hypot((nearC - col0) * mx, (nearR - row0) * my);
            if (metres <= bestM) { bestM = metres; best = [col, row]; }
        }
    }
    return best;
}

/**
 * Whether a point inside the mask's box is on land or in water with land within the
 * radius, measured to the nearest point of the nearest land cell; null for a point
 * outside the box. A cell beyond the box's edge is not counted as land, since the mask
 * says nothing there. The mask counts ground that dries at low tide as water, and its
 * cells are about 90 m, so the answer is good to about a cell.
 */
export function onLandOrWithin(grid: WaterGrid, lon: number, lat: number, radiusM: number): boolean | null {
    if (!grid.contains(lon, lat)) return null;
    const col0 = grid.colAt(lon), row0 = grid.rowAt(lat);
    if (!grid.isWaterCell(Math.floor(col0), Math.floor(row0))) return true;
    const [mx, my] = grid.metresPerCell(Math.floor(row0));
    const reachC = Math.ceil(radiusM / mx), reachR = Math.ceil(radiusM / my);
    for (let row = Math.max(0, Math.floor(row0) - reachR); row <= Math.min(grid.height - 1, Math.floor(row0) + reachR); row++) {
        for (let col = Math.max(0, Math.floor(col0) - reachC); col <= Math.min(grid.width - 1, Math.floor(col0) + reachC); col++) {
            if (grid.isWaterCell(col, row)) continue;
            const nearC = Math.min(Math.max(col0, col), col + 1), nearR = Math.min(Math.max(row0, row), row + 1);
            if (Math.hypot((nearC - col0) * mx, (nearR - row0) * my) <= radiusM) return true;
        }
    }
    return false;
}

export type SeaDistance =
    /** The straight line stays in water: its length, and the two points. */
    | {kind: 'straight', distanceM: number, path: [LonLat, LonLat]}
    /** Around land: the length of the path, which starts and ends at the two points. */
    | {kind: 'routed', distanceM: number, path: LonLat[]}
    /** Every route by sea is longer than the limit (or the points are farther apart than it). */
    | {kind: 'beyond-limit'}
    /** A point is outside the mask's box. */
    | {kind: 'out-of-range', which: 'a' | 'b'}
    /** A point is on land with no water within SNAP_RADIUS_M, or in water the sea doesn't reach. */
    | {kind: 'no-water', which: 'a' | 'b'};

type Heap = {f: number[], id: number[]};
function push(h: Heap, f: number, id: number) {
    let i = h.f.length;
    h.f.push(f); h.id.push(id);
    while (i > 0) {
        const p = (i - 1) >> 1;
        if (h.f[p]! <= f) break;
        h.f[i] = h.f[p]!; h.id[i] = h.id[p]!; i = p;
    }
    h.f[i] = f; h.id[i] = id;
}
function pop(h: Heap): number {
    const top = h.id[0]!;
    const f = h.f.pop()!, id = h.id.pop()!;
    const n = h.f.length;
    if (n > 0) {
        let i = 0;
        for (;;) {
            let c = 2 * i + 1;
            if (c >= n) break;
            if (c + 1 < n && h.f[c + 1]! < h.f[c]!) c++;
            if (h.f[c]! >= f) break;
            h.f[i] = h.f[c]!; h.id[i] = h.id[c]!; i = c;
        }
        h.f[i] = f; h.id[i] = id;
    }
    return top;
}

const NEIGHBOURS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

/**
 * A* from one cell to another, over the window of cells that could be on a route no longer
 * than the limit: a cell on one is no farther from both points together than the limit, so
 * along each axis the window reaches (limit - the points' own separation) / 2 beyond them.
 * Returns the cells from start to goal, or null when none is reachable within the limit.
 */
function searchCells(grid: WaterGrid, start: [number, number], goal: [number, number], limitM: number): [number, number][] | null {
    const [mxStart, myM] = grid.metresPerCell(start[1]);
    const mxMin = Math.min(mxStart, grid.metresPerCell(goal[1])[0]);
    const reachC = Math.max(1, Math.ceil((limitM - Math.abs(goal[0] - start[0]) * mxMin) / 2 / mxMin) + 1);
    const reachR = Math.max(1, Math.ceil((limitM - Math.abs(goal[1] - start[1]) * myM) / 2 / myM) + 1);
    const c0 = Math.max(0, Math.min(start[0], goal[0]) - reachC), c1 = Math.min(grid.width - 1, Math.max(start[0], goal[0]) + reachC);
    const r0 = Math.max(0, Math.min(start[1], goal[1]) - reachR), r1 = Math.min(grid.height - 1, Math.max(start[1], goal[1]) + reachR);
    const w = c1 - c0 + 1, h = r1 - r0 + 1;

    // Metres east to west a column step costs, row by row; the heuristic uses the smallest, so it never overestimates.
    const mx = new Float64Array(h);
    let mxSmallest = Infinity;
    for (let r = 0; r < h; r++) { mx[r] = grid.metresPerCell(r0 + r)[0]; mxSmallest = Math.min(mxSmallest, mx[r]!); }
    const my = grid.metresPerCell(r0)[1];

    const cost = new Float64Array(w * h).fill(Infinity);
    const from = new Int32Array(w * h).fill(-1);
    const idOf = (c: number, r: number) => (r - r0) * w + (c - c0);
    const heuristic = (c: number, r: number) => Math.hypot((c - goal[0]) * mxSmallest, (r - goal[1]) * my);

    const open: Heap = {f: [], id: []};
    const startId = idOf(start[0], start[1]), goalId = idOf(goal[0], goal[1]);
    cost[startId] = 0;
    push(open, heuristic(start[0], start[1]), startId);
    while (open.f.length > 0) {
        const f = open.f[0]!;
        const id = pop(open);
        const c = c0 + id % w, r = r0 + Math.floor(id / w);
        const g = cost[id]!;
        if (f > g + heuristic(c, r) + 1e-3) continue; // a stale entry: a cheaper way to this cell was found since
        if (id === goalId) {
            const cells: [number, number][] = [];
            for (let at = id; at !== -1; at = from[at]!) cells.push([c0 + at % w, r0 + Math.floor(at / w)]);
            return cells.reverse();
        }
        for (const [dc, dr] of NEIGHBOURS) {
            const nc = c + dc, nr = r + dr;
            if (nc < c0 || nc > c1 || nr < r0 || nr > r1 || !grid.isWaterCell(nc, nr)) continue;
            const step = Math.hypot(dc * (mx[r - r0]! + mx[nr - r0]!) / 2, dr * my);
            const ng = g + step;
            const nid = idOf(nc, nr);
            if (ng >= cost[nid]!) continue;
            const nf = ng + heuristic(nc, nr);
            if (nf > limitM) continue;
            cost[nid] = ng;
            from[nid] = id;
            push(open, nf, nid);
        }
    }
    return null;
}

/** Skips each run of vertices the next one can be seen across water from, keeping the farthest that can. */
function straighten(grid: WaterGrid, points: LonLat[]): LonLat[] {
    const cr = points.map(([lon, lat]) => [grid.colAt(lon), grid.rowAt(lat)] as const);
    const kept: LonLat[] = [points[0]!];
    let i = 0;
    while (i < points.length - 1) {
        let j = points.length - 1;
        while (j > i + 1 && !seesAcross(grid, cr[i]![0], cr[i]![1], cr[j]![0], cr[j]![1])) j--;
        kept.push(points[j]!);
        i = j;
    }
    return kept;
}

const lengthM = (path: readonly LonLat[]) => {
    let km = 0;
    for (let i = 1; i < path.length; i++) km += distance(path[i - 1]!, path[i]!);
    return km * 1000;
};

/**
 * The distance by sea from a to b, no longer than limitM unless the straight line is
 * clear (which is returned however long it is: nothing is searched). A point on land,
 * as an observer on shore is, is first moved to the nearest water within SNAP_RADIUS_M,
 * and the path then begins or ends at the point as given.
 */
export function seaDistance(grid: WaterGrid, a: LonLat, b: LonLat, options: {limitM: number}): SeaDistance {
    const {limitM} = options;
    if (!grid.contains(a[0], a[1])) return {kind: 'out-of-range', which: 'a'};
    if (!grid.contains(b[0], b[1])) return {kind: 'out-of-range', which: 'b'};

    const cellA = grid.isWater(a[0], a[1]) ? [Math.floor(grid.colAt(a[0])), Math.floor(grid.rowAt(a[1]))] as [number, number] : nearestWaterCell(grid, a[0], a[1], SNAP_RADIUS_M);
    if (!cellA) return {kind: 'no-water', which: 'a'};
    const cellB = grid.isWater(b[0], b[1]) ? [Math.floor(grid.colAt(b[0])), Math.floor(grid.rowAt(b[1]))] as [number, number] : nearestWaterCell(grid, b[0], b[1], SNAP_RADIUS_M);
    if (!cellB) return {kind: 'no-water', which: 'b'};

    // Where each point stands in water: itself, or the centre of the cell it was moved to.
    const onWaterA: LonLat = grid.isWater(a[0], a[1]) ? a : [grid.lonOf(cellA[0]), grid.latOf(cellA[1])];
    const onWaterB: LonLat = grid.isWater(b[0], b[1]) ? b : [grid.lonOf(cellB[0]), grid.latOf(cellB[1])];

    const straightM = distance(a, b) * 1000;
    if (straightLineInWater(grid, onWaterA, onWaterB)) return {kind: 'straight', distanceM: straightM, path: [a, b]};
    if (straightM > limitM) return {kind: 'beyond-limit'};

    const cells = searchCells(grid, cellA, cellB, limitM);
    if (!cells) return {kind: 'beyond-limit'};

    const centres = cells.slice(1, -1).map(([col, row]): LonLat => [grid.lonOf(col), grid.latOf(row)]);
    const path = straighten(grid, [onWaterA, ...centres, onWaterB]);
    if (onWaterA !== a) path.unshift(a);
    if (onWaterB !== b) path.push(b);
    return {kind: 'routed', distanceM: lengthM(path), path};
}

/** The join rule's limit (decision 063). */
const JOIN_LIMIT_M = 20_000;
/**
 * How far the search looks: the search measures the route along grid cells, which runs up
 * to about 8% longer than the same route once straightened, so a search stopped at exactly
 * 20 km refuses a route that is 19.6 km straightened. It looks a little farther and the
 * straightened length is held to the limit.
 */
const JOIN_SEARCH_M = 22_000;

/**
 * The mask with the land grown by one cell: a cell stays water only if all eight of its
 * neighbours are water too (a cell off the grid is land). A route found in it keeps a cell,
 * about 90 m, off the shore, and a pass only one or two cells wide closes. Done a byte at a
 * time, and only once for a grid.
 */
const erodedGrids = new WeakMap<WaterGrid, WaterGrid>();
export function erodedByOneCell(grid: WaterGrid): WaterGrid {
    const cached = erodedGrids.get(grid);
    if (cached) return cached;
    const {stride, height, width, bits} = grid;
    const out = new Uint8Array(bits.length);
    // The bits past the last column of a row are not cells: they must not count as water.
    const padMask = width % 8 === 0 ? 0xff : (0xff << (8 - width % 8)) & 0xff;
    const v = new Uint8Array(stride);
    for (let row = 0; row < height; row++) {
        for (let x = 0; x < stride; x++) {
            const up = row > 0 ? bits[(row - 1) * stride + x]! : 0;
            const down = row < height - 1 ? bits[(row + 1) * stride + x]! : 0;
            v[x] = bits[row * stride + x]! & up & down & (x === stride - 1 ? padMask : 0xff);
        }
        for (let x = 0; x < stride; x++) {
            const b = v[x]!, before = x > 0 ? v[x - 1]! : 0, after = x < stride - 1 ? v[x + 1]! : 0;
            // The cell to the east of each bit is the next lower bit; to the west, the next higher.
            const east = ((b << 1) | (after >> 7)) & 0xff, west = ((b >> 1) | (before << 7)) & 0xff;
            out[row * stride + x] = b & east & west;
        }
    }
    const eroded = new WaterGrid(out, grid.spec);
    erodedGrids.set(grid, eroded);
    return eroded;
}

/** About how far apart the smoothed route's points are, in metres. */
const SAMPLE_M = 100;

/**
 * A smooth line through the route's vertices (salish-84y0): a centripetal Catmull-Rom
 * spline (alpha 0.5, which does not loop at a sharp bend), sampled about every SAMPLE_M
 * metres. The curve can swing toward land at a headland, so each stretch between two
 * vertices is checked, piece by piece, against the plain mask, and a stretch with a piece
 * in land is left as the straight line between its two vertices, which the straightening
 * saw across water. Both ends are included.
 */
export function smoothRoute(grid: WaterGrid, route: readonly LonLat[]): LonLat[] {
    if (route.length < 3) return [...route];
    const lat0 = route[0]![1], lon0 = route[0]![0];
    const kx = METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(rad(lat0));
    const plane = route.map(([lon, lat]): [number, number] => [(lon - lon0) * kx, (lat - lat0) * METRES_PER_DEGREE_LAT]);
    const back = ([x, y]: readonly [number, number]): LonLat => [lon0 + x / kx, lat0 + y / METRES_PER_DEGREE_LAT];
    const reflect = (p: readonly [number, number], q: readonly [number, number]): [number, number] => [2 * p[0] - q[0], 2 * p[1] - q[1]];
    const out: LonLat[] = [route[0]!];
    for (let i = 0; i < route.length - 1; i++) {
        const p1 = plane[i]!, p2 = plane[i + 1]!;
        const p0 = i > 0 ? plane[i - 1]! : reflect(p1, p2);
        const p3 = i + 2 < plane.length ? plane[i + 2]! : reflect(p2, p1);
        const knot = (a: readonly [number, number], b: readonly [number, number]) => Math.max(Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])), 1e-6);
        const t0 = 0, t1 = t0 + knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
        const mix = (a: readonly [number, number], b: readonly [number, number], ta: number, tb: number, t: number): [number, number] => {
            const wa = (tb - t) / (tb - ta), wb = (t - ta) / (tb - ta);
            return [wa * a[0] + wb * b[0], wa * a[1] + wb * b[1]];
        };
        const pieces = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / SAMPLE_M));
        const sampled: LonLat[] = [];
        for (let k = 1; k < pieces; k++) {
            const t = t1 + (t2 - t1) * k / pieces;
            const a1 = mix(p0, p1, t0, t1, t), a2 = mix(p1, p2, t1, t2, t), a3 = mix(p2, p3, t2, t3, t);
            const b1 = mix(a1, a2, t0, t2, t), b2 = mix(a2, a3, t1, t3, t);
            sampled.push(back(mix(b1, b2, t1, t2, t)));
        }
        const chain = [route[i]!, ...sampled, route[i + 1]!];
        let clear = true;
        for (let k = 1; clear && k < chain.length; k++) clear = straightLineInWater(grid, chain[k - 1]!, chain[k]!);
        if (clear) out.push(...sampled);
        out.push(route[i + 1]!);
    }
    return out;
}

/** Whether a goes before b, by longitude and then latitude: a pair is routed from its smaller end. */
const comesFirst = (a: LonLat, b: LonLat) => a[0] !== b[0] ? a[0] < b[0] : a[1] <= b[1];

/**
 * Whether every hop of a route is clear across water in the plain mask. A hop to a given
 * point that is itself on land (an observer on shore) is let through, as the plain route's is.
 */
function hopsClear(grid: WaterGrid, path: readonly LonLat[], from: LonLat, to: LonLat): boolean {
    for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!, b = path[i]!;
        const onShore = (a === from && !grid.isWater(a[0], a[1])) || (b === to && !grid.isWater(b[0], b[1]));
        if (!onShore && !straightLineInWater(grid, a, b)) return false;
    }
    return true;
}

/**
 * The path a leg is drawn along (decision 113): the coordinates from `a` to `b`, rounded to
 * 5 decimals (about a metre), when the straight line between them crosses land and a route
 * by sea within the join's search limit goes around; null when the straight line is in
 * water already, or no route is found, or a point is outside the mask or beyond reach of
 * water, so the leg is drawn straight as before.
 *
 * Since salish-84y0 the path is drawn smooth and off the shore, not only around it: the
 * route is searched in the mask with the land grown by a cell (and in the plain mask when
 * that finds none within the limit, as at a pass a cell or two wide), then run through
 * `smoothRoute`. The pair is routed from its smaller end, so a track going out and back
 * along one route draws the one line twice. The join's own distance is unchanged.
 */
export type LegOf = (a: LonLat, b: LonLat, hops?: number) => LonLat[] | null;

export function seaLegFor(grid: WaterGrid): LegOf {
    // `hops` is how many of the join's hops the leg stands for: a line that skips a bout joins two
    // sightings that were each within 20 km by sea of the bout, so it is searched out to the sum of
    // the limits it replaces, and a leg exists whenever the join did. (Routing it through the
    // bout's water instead would draw a line the animals are not claimed to have followed.)
    return (a, b, hops = 1) => {
        const forward = comesFirst(a, b);
        const [from, to] = forward ? [a, b] : [b, a];
        const limit = hops * JOIN_LIMIT_M, search = hops * JOIN_SEARCH_M;
        const found = seaDistance(grid, from, to, {limitM: search});
        if (found.kind !== 'routed' || found.distanceM > limit) return null;
        const leg = drawnRoute(grid, found, from, to, limit, search);
        return forward ? leg : leg.reverse();
    };
}

/**
 * How much longer than the plain route the route off the shore may be and still be drawn
 * (salish-upua): five cells (about 460 m in the basemap's mask), or a tenth of the plain route
 * if that is more. Keeping a cell off the shore adds a few cells' length at most; a route much
 * longer than that goes another way,
 * because the margin closed a narrow pass, and would draw the animals going round an island
 * they went through, as on 2026-11-29, when orcas took Mosquito Pass and the line went round
 * Henry Island, 16.4 km against 10.1. Of the 289 legs of 2026-08-03 to 2026-12-01 with a route
 * off the shore, half add 100 m or less and nine in ten under 540 m; the rule draws 9 of them
 * along the plain route instead, 4 of those through Mosquito Pass.
 */
const MARGIN_EXTRA_CELLS = 5, MARGIN_EXTRA_SHARE = 0.1;
const marginWorthIt = (grid: WaterGrid, plainM: number, marginM: number) =>
    marginM - plainM <= Math.max(MARGIN_EXTRA_CELLS * grid.spec.cell[1] * METRES_PER_DEGREE_LAT, plainM * MARGIN_EXTRA_SHARE);

/**
 * A found route, off the shore where there is room and it is not much longer
 * (`marginWorthIt`), smoothed, rounded to 5 decimals, with repeated points dropped.
 */
function drawnRoute(grid: WaterGrid, found: Extract<SeaDistance, {kind: 'routed'}>, from: LonLat, to: LonLat, limit = JOIN_LIMIT_M, search = JOIN_SEARCH_M): LonLat[] {
    let route = found.path;
    const margin = seaDistance(erodedByOneCell(grid), from, to, {limitM: search});
    if (margin.kind === 'routed' && margin.distanceM <= limit && marginWorthIt(grid, found.distanceM, margin.distanceM) && hopsClear(grid, margin.path, from, to)) route = margin.path;
    const smooth = smoothRoute(grid, route).map(([lon, lat]): LonLat => [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5]);
    return smooth.filter((p, i) => i === 0 || p[0] !== smooth[i - 1]![0] || p[1] !== smooth[i - 1]![1]);
}

/**
 * The point of a circle's edge nearest a point outside it, in a straight line: the
 * point where the line from the circle's centre to the point crosses the edge. Null when
 * the point is on or inside the circle.
 */
export function nearestEdgePoint(from: LonLat, centre: LonLat, radiusM: number): LonLat | null {
    const east = (from[0] - centre[0]) * Math.cos(rad(centre[1])) * METRES_PER_DEGREE_OF_ARC;
    const north = (from[1] - centre[1]) * METRES_PER_DEGREE_OF_ARC;
    const away = Math.hypot(east, north);
    if (away <= radiusM) return null;
    return pointAtEdge(centre, radiusM, east / away, north / away);
}

/**
 * The metres in a degree of a great circle on the sphere the map's rings are drawn on
 * (turf's circle and distance), which the range's edge is, as against the grid's own
 * constants above, which are the ground's at the equator.
 */
const METRES_PER_DEGREE_OF_ARC = 6371008.8 * Math.PI / 180;

/** The point `radiusM` from the centre, in the direction (east, north) given as a unit vector on the local plane. */
function pointAtEdge(centre: LonLat, radiusM: number, east: number, north: number): LonLat {
    return [centre[0] + east * radiusM / METRES_PER_DEGREE_OF_ARC / Math.cos(rad(centre[1])), centre[1] + north * radiusM / METRES_PER_DEGREE_OF_ARC];
}

/**
 * Where a report that is an area ties to a sighting outside it, and the way there by sea
 * (decision 126): the path from the sighting to a point of the area's edge, `radiusM` from
 * `centre`, as the day file holds it (5 decimals), whose last point is in water. The points
 * tried are the edge's nearest and 72 more at every 5 degrees, rounded first and then checked
 * for water, nearest first. For each, the route is drawn as a leg is (smooth, off the shore),
 * and kept only if it does not go inside the range before its end and is no more than a
 * quarter (and 200 m) longer than the plain route by sea to that point; otherwise the plain
 * route is tried, if it stays outside the range. The shortest of those wins, and the search stops when the next point is no nearer in a straight
 * line than the best. Null when the sighting is inside the range, or no point qualifies, or
 * the sighting is outside the mask.
 */
export type TieOf = (sighting: LonLat, centre: LonLat, radiusM: number) => LonLat[] | null;

const round5 = (p: LonLat): LonLat => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];

/** Whether any point of a path, sampled about every 50 m, but the last, is inside the circle (by more than a metre). */
export function entersRange(path: readonly LonLat[], centre: LonLat, radiusM: number): boolean {
    const inside = (p: LonLat) => distance(centre, p) * 1000 < radiusM - 1;
    for (let i = 0; i < path.length - 1; i++) {
        const a = path[i]!, b = path[i + 1]!;
        const pieces = Math.max(1, Math.ceil(distance(a, b) * 1000 / 50));
        for (let k = 0; k < pieces; k++) {
            if (inside([a[0] + (b[0] - a[0]) * k / pieces, a[1] + (b[1] - a[1]) * k / pieces])) return true;
        }
    }
    return false;
}

/** Whether a path, sampled about every 50 m, comes within `radiusM` of the centre at any point, its ends included. */
export function reachesRange(path: readonly LonLat[], centre: LonLat, radiusM: number): boolean {
    for (let i = 0; i < path.length; i++) {
        const a = path[i]!, b = path[Math.min(i + 1, path.length - 1)]!;
        const pieces = Math.max(1, Math.ceil(distance(a, b) * 1000 / 50));
        for (let k = 0; k <= pieces; k++) {
            if (distance(centre, [a[0] + (b[0] - a[0]) * k / pieces, a[1] + (b[1] - a[1]) * k / pieces]) * 1000 <= radiusM) return true;
        }
    }
    return false;
}

export function seaTieFor(grid: WaterGrid): TieOf {
    return (sighting, centre, radiusM) => {
        const nearest = nearestEdgePoint(sighting, centre, radiusM);
        if (!nearest) return null;
        const candidates: LonLat[] = [nearest];
        for (let bearing = 0; bearing < 360; bearing += 5)
            candidates.push(pointAtEdge(centre, radiusM, Math.sin(rad(bearing)), Math.cos(rad(bearing))));
        const ranked = candidates
            .map(round5)
            .filter(([lon, lat]) => grid.isWater(lon, lat))
            .map(point => ({point, straightM: distance(sighting, point) * 1000}))
            .sort((a, b) => a.straightM - b.straightM);
        let best: {route: LonLat[], lengthM: number} | null = null;
        for (const {point, straightM} of ranked) {
            if (best && straightM >= best.lengthM) break;
            const found = seaDistance(grid, sighting, point, {limitM: JOIN_SEARCH_M});
            if ((found.kind !== 'straight' && found.kind !== 'routed') || found.distanceM > JOIN_LIMIT_M) continue;
            // The route as a leg is drawn (smooth, off the shore where that costs little); where that is
            // refused (it goes inside the range, or smoothing made it much longer than the plain route),
            // the plain route by sea, which is in water by construction.
            const drawn = found.kind === 'straight' ? [round5(sighting), point] : drawnRoute(grid, found, sighting, point);
            drawn[0] = round5(sighting);
            drawn[drawn.length - 1] = point;
            let route = drawn, lengthM = lengthOf(drawn);
            if (lengthM > found.distanceM * 1.25 + 200 || entersRange(drawn, centre, radiusM)) {
                route = found.path.map(round5);
                route[0] = round5(sighting);
                route[route.length - 1] = point;
                lengthM = lengthOf(route);
                if (entersRange(route, centre, radiusM)) continue;
                // rounded to the day file's 5 decimals, a hop that grazed a corner must still be clear
                if (route.some((p, i) => i > 0 && !straightLineInWater(grid, route[i - 1]!, p))) continue;
            }
            if (!best || lengthM < best.lengthM) best = {route, lengthM};
        }
        return best?.route ?? null;
    };
}

const lengthOf = (path: readonly LonLat[]) => lengthM(path);

/**
 * The join rule's distance (decision 063, amended): metres by sea, or null when no route is
 * within the 20 km limit. A report outside the mask, or on land with no water within reach,
 * has no sea to measure in, so it is measured in a straight line as before and can still join.
 */
export function seaDistanceFor(grid: WaterGrid): (a: LonLat, b: LonLat) => number | null {
    return (a, b) => {
        const found = seaDistance(grid, a, b, {limitM: JOIN_SEARCH_M});
        switch (found.kind) {
            case 'straight':
            case 'routed': return found.distanceM > JOIN_LIMIT_M ? null : found.distanceM;
            case 'beyond-limit': return null;
            case 'out-of-range':
            case 'no-water': return distance(a, b) * 1000;
        }
    };
}

/** Moves of the search from one point to every cell: the eight neighbours, and the eight knight's moves, which cut the error of a ring in open water from about 8% to about 2%. */
const REACH_MOVES: readonly (readonly [number, number])[] = [
    ...NEIGHBOURS,
    [-2, -1], [-2, 1], [2, -1], [2, 1], [-1, -2], [1, -2], [-1, 2], [1, 2],
];

/**
 * How far it is by water from a point to every cell of the mask within `radiusM` of it:
 * Dijkstra over the cells, with the neighbours' and the knight's moves
 * and each move's length in metres. A knight's move needs the two cells it passes between
 * to be water, so it never cuts a corner of land. A point on land is first moved to the
 * nearest water within SNAP_RADIUS_M, as `seaDistance` does. Returns the distances in
 * metres over the window of cells that was searched, Infinity where not reached; null when
 * the point is outside the mask or no water is near it.
 */
export function waterDistanceField(grid: WaterGrid, at: LonLat, radiusM: number):
    {c0: number, r0: number, w: number, h: number, metres: Float64Array} | null {
    if (!grid.contains(at[0], at[1])) return null;
    const start = grid.isWater(at[0], at[1]) ? [Math.floor(grid.colAt(at[0])), Math.floor(grid.rowAt(at[1]))] as [number, number] : nearestWaterCell(grid, at[0], at[1], SNAP_RADIUS_M);
    if (!start) return null;
    const [mxHere, my] = grid.metresPerCell(start[1]);
    const reachR = Math.ceil(radiusM / my) + 1;
    const reachC = Math.ceil(radiusM / mxHere) + 1;
    const c0 = Math.max(0, start[0] - reachC), c1 = Math.min(grid.width - 1, start[0] + reachC);
    const r0 = Math.max(0, start[1] - reachR), r1 = Math.min(grid.height - 1, start[1] + reachR);
    const w = c1 - c0 + 1, h = r1 - r0 + 1;
    const mx = new Float64Array(h);
    for (let r = 0; r < h; r++) mx[r] = grid.metresPerCell(r0 + r)[0];

    const metres = new Float64Array(w * h).fill(Infinity);
    const open: Heap = {f: [], id: []};
    const startId = (start[1] - r0) * w + (start[0] - c0);
    metres[startId] = 0;
    push(open, 0, startId);
    while (open.f.length > 0) {
        const f = open.f[0]!;
        const id = pop(open);
        if (f > metres[id]!) continue; // a stale entry
        const c = c0 + id % w, r = r0 + Math.floor(id / w);
        for (const [dc, dr] of REACH_MOVES) {
            const nc = c + dc, nr = r + dr;
            if (nc < c0 || nc > c1 || nr < r0 || nr > r1 || !grid.isWaterCell(nc, nr)) continue;
            if (Math.abs(dc) === 2 && !(grid.isWaterCell(c + dc / 2, r) && grid.isWaterCell(c + dc / 2, nr))) continue;
            if (Math.abs(dr) === 2 && !(grid.isWaterCell(c, r + dr / 2) && grid.isWaterCell(nc, r + dr / 2))) continue;
            const g = f + Math.hypot(dc * (mx[r - r0]! + mx[nr - r0]!) / 2, dr * my);
            const nid = (nr - r0) * w + (nc - c0);
            if (g >= metres[nid]! || g > radiusM) continue;
            metres[nid] = g;
            push(open, g, nid);
        }
    }
    return {c0, r0, w, h, metres};
}
