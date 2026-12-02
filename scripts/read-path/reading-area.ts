/**
 * The area a reading of a place claims for the animals (salish-i1a.3.18, decision 130): the
 * place's shape widened by a margin for its kind, on water only. A curator sees it drawn on the
 * map and judges whether the reading is good enough; a reading the curator accepts carries it.
 *
 * The area is a set of cells of the basemap's water mask (about 90 m), not a polygon: the cells
 * inside the shape are marked, a distance is spread out from them across the grid, and the water
 * cells within the margin are the area. So it is clipped to water by construction ("Whidbey Island"
 * claims the water round the island, not the island), and needs no polygon library.
 *
 * Only a place named as where the animals were claims an area. A destination ("towards
 * Saratoga"), an origin, the observer's spot, a place a direction is measured from, and the end of
 * a spread group say something about where the animals were, but not that they were there.
 */

import type { WaterGrid } from '../../src/sea-distance.ts';
import type { Role } from '../../src/place-finder.ts';
import type { OutlineList, Shape, ShapedPlace } from './place-shapes.ts';

type Geometry = OutlineList['features'][number]['geometry'];

/**
 * The margin round a place's shape, in km, by its kind: the distance within which nine in ten of
 * Orca Network's staff placed the reports that name a place of that kind as where the animals were,
 * measured to an island's outline or a water's region and otherwise to the place's point. Measured
 * on 2026-12-02 over the staff-points set (scripts/read-path/fixtures/staff-points/), leaving out
 * readings more than 20 km off, which are the finder's mistakes rather than the staff's offsets: a
 * curator corrects those, and a margin wide enough to hold them would claim far too much for every
 * other reading. A town's margin is the widest because its point is the town's middle, inland,
 * while reports of it are on the water off its shore (salish-i1a.3.18.2).
 */
export const MARGIN_KM: Readonly<Record<string, number>> = {
    water: 2.5, island: 2.8, point: 3.7, community: 3.6, park: 4.1, nature_reserve: 4.1, ferry_terminal: 4.2,
    town: 6.1, village: 6.1, hamlet: 6.1, city: 6.1,
    // Andrews Bay and the other bays from GNIS (decision 119): a water with only a point
    bay: 2.5,
};

export type ReadingArea = {
    /** What the area is drawn round: a water's region, an island's outline (with the islands joined to it), or the place's point. */
    basis: 'region' | 'outline' | 'point',
    /** The region's or outline's name, and the smaller islands joined to the outline ("Maury Island" for Vashon). */
    shape?: string,
    joined: string[],
    marginKm: number,
    /** The cells, as a window of the grid: a byte a cell, 1 in the area. */
    window: {col0: number, row0: number, width: number, height: number},
    cells: Uint8Array,
    /** How many cells are in the area. */
    size: number,
    /** Whether the point is in the area. */
    contains(lon: number, lat: number): boolean,
    /** The area as GeoJSON, for a map to draw: rectangles of whole cells. */
    toGeometry(): {type: 'MultiPolygon', coordinates: number[][][][]},
};

const polygonsOf = (g: Geometry) => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;

/** An outline's area in square degrees of latitude, enough to tell which of two islands is the larger. */
function roughArea(g: Geometry): number {
    let a = 0;
    for (const polygon of polygonsOf(g)) polygon.forEach((ring, i) => {
        let s = 0;
        for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) s += (ring[j]![0]! - ring[k]![0]!) * (ring[j]![1]! + ring[k]![1]!);
        const scaled = Math.abs(s / 2) * Math.cos(ring[0]![1]! * Math.PI / 180);
        a += i === 0 ? scaled : -scaled; // a hole takes away
    });
    return a;
}

function bboxOf(g: Geometry): [number, number, number, number] {
    let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const polygon of polygonsOf(g)) for (const ring of polygon) for (const [x, y] of ring) {
        w = Math.min(w, x!); e = Math.max(e, x!); s = Math.min(s, y!); n = Math.max(n, y!);
    }
    return [w, s, e, n];
}

type Window = ReadingArea['window'];

/**
 * Marks in `out` (a byte a cell of the window) the cells whose centres lie inside the geometry, by
 * the even-odd rule over all its rings, and every cell a vertex lies in, so a channel narrower than
 * a cell still marks the cells along it.
 */
function rasterize(grid: WaterGrid, w: Window, g: Geometry, out: Uint8Array): void {
    const rings = polygonsOf(g).flat();
    for (let r = 0; r < w.height; r++) {
        const lat = grid.latOf(w.row0 + r);
        const xs: number[] = [];
        for (const ring of rings)
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
                if ((yi! > lat) !== (yj! > lat)) xs.push((xj! - xi!) * (lat - yi!) / (yj! - yi!) + xi!);
            }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const c0 = Math.max(0, Math.ceil(grid.colAt(xs[k]!) - 0.5) - w.col0), c1 = Math.min(w.width - 1, Math.floor(grid.colAt(xs[k + 1]!) - 0.5) - w.col0);
            for (let c = c0; c <= c1; c++) out[r * w.width + c] = 1;
        }
    }
    for (const ring of rings) for (const [x, y] of ring) {
        const c = Math.floor(grid.colAt(x!)) - w.col0, r = Math.floor(grid.rowAt(y!)) - w.row0;
        if (c >= 0 && r >= 0 && c < w.width && r < w.height) out[r * w.width + c] = 1;
    }
}

/**
 * The smaller islands joined to an island: those whose outlines share a cell of the grid with it,
 * which the basemap's outlines do where an isthmus joins two named islands (Maury to Vashon, at
 * Portage) and where an islet touches an island. A reading of the larger island covers them, since
 * reporters name it for both ("Vashon" for Maury), while a reading of the smaller one is itself.
 */
function joinedIslands(grid: WaterGrid, w: Window, shape: Shape, outlines: OutlineList, seeds: Uint8Array): OutlineList['features'] {
    const own = roughArea(shape.geometry);
    const [sw, ss, se, sn] = bboxOf(shape.geometry);
    const scratch = new Uint8Array(seeds.length);
    return outlines.features.filter(f => {
        if (f.properties.kind !== 'island' || f.properties.name === shape.name || f.geometry === shape.geometry) return false;
        const [w2, s2, e2, n2] = bboxOf(f.geometry);
        if (w2 > se || e2 < sw || s2 > sn || n2 < ss || roughArea(f.geometry) >= own) return false;
        scratch.fill(0);
        rasterize(grid, w, f.geometry, scratch);
        return scratch.some((v, i) => v === 1 && seeds[i] === 1);
    });
}

/**
 * The area a reading of the place claims, or null when it claims none: a place not named as where
 * the animals were, a kind with no margin (a ferry route, an unknown name), or a place outside the grid.
 */
export function readingArea(grid: WaterGrid, place: ShapedPlace, role: Role, shapeOf: (place: ShapedPlace) => Shape | null,
                            outlines: OutlineList | null = null): ReadingArea | null {
    if (role !== 'animals' || place.lon === undefined || place.lat === undefined || !place.kind) return null;
    const marginKm = MARGIN_KM[place.kind];
    if (marginKm === undefined || !grid.contains(place.lon, place.lat)) return null;
    const shape = shapeOf(place);
    const [w, s, e, n] = shape ? bboxOf(shape.geometry) : [place.lon, place.lat, place.lon, place.lat];
    // the window: the shape's box widened by the margin and a cell, cut to the grid
    const dLat = (marginKm + 0.2) / 111.2, dLon = dLat / Math.cos((s + n) / 2 * Math.PI / 180);
    const col0 = Math.max(0, Math.floor(grid.colAt(w - dLon))), col1 = Math.min(grid.width - 1, Math.ceil(grid.colAt(e + dLon)));
    const row0 = Math.max(0, Math.floor(grid.rowAt(n + dLat))), row1 = Math.min(grid.height - 1, Math.ceil(grid.rowAt(s - dLat)));
    const win: Window = {col0, row0, width: col1 - col0 + 1, height: row1 - row0 + 1};
    const seeds = new Uint8Array(win.width * win.height);
    let joined: string[] = [];
    if (shape) {
        rasterize(grid, win, shape.geometry, seeds);
        if (place.kind === 'island' && outlines) {
            const others = joinedIslands(grid, win, shape, outlines, seeds);
            for (const f of others) rasterize(grid, win, f.geometry, seeds);
            joined = others.map(f => f.properties.name);
        }
    } else {
        seeds[(Math.floor(grid.rowAt(place.lat)) - row0) * win.width + Math.floor(grid.colAt(place.lon)) - col0] = 1;
    }

    // Distance from the seeds, in metres, by two passes over the window (a chamfer distance with
    // the cell's own width, height and diagonal: within a few per cent of the straight line).
    const [mx, my] = grid.metresPerCell(row0 + (win.height >> 1));
    const md = Math.hypot(mx, my);
    const d = new Float32Array(seeds.length).map((_, i) => seeds[i] ? 0 : Infinity);
    const at = (c: number, r: number) => r * win.width + c;
    for (let r = 0; r < win.height; r++) for (let c = 0; c < win.width; c++) {
        let v = d[at(c, r)]!;
        if (c > 0) v = Math.min(v, d[at(c - 1, r)]! + mx);
        if (r > 0) {
            v = Math.min(v, d[at(c, r - 1)]! + my);
            if (c > 0) v = Math.min(v, d[at(c - 1, r - 1)]! + md);
            if (c < win.width - 1) v = Math.min(v, d[at(c + 1, r - 1)]! + md);
        }
        d[at(c, r)] = v;
    }
    for (let r = win.height - 1; r >= 0; r--) for (let c = win.width - 1; c >= 0; c--) {
        let v = d[at(c, r)]!;
        if (c < win.width - 1) v = Math.min(v, d[at(c + 1, r)]! + mx);
        if (r < win.height - 1) {
            v = Math.min(v, d[at(c, r + 1)]! + my);
            if (c < win.width - 1) v = Math.min(v, d[at(c + 1, r + 1)]! + md);
            if (c > 0) v = Math.min(v, d[at(c - 1, r + 1)]! + md);
        }
        d[at(c, r)] = v;
    }
    const limit = marginKm * 1000;
    const cells = new Uint8Array(seeds.length);
    let size = 0;
    for (let r = 0; r < win.height; r++) for (let c = 0; c < win.width; c++)
        if (d[at(c, r)]! <= limit && grid.isWaterCell(col0 + c, row0 + r)) { cells[at(c, r)] = 1; size++; }

    return {
        basis: shape ? (place.kind === 'water' ? 'region' : 'outline') : 'point',
        ...(shape ? {shape: shape.name} : {}),
        joined, marginKm, window: win, cells, size,
        contains(lon, lat) {
            const c = Math.floor(grid.colAt(lon)) - col0, r = Math.floor(grid.rowAt(lat)) - row0;
            return c >= 0 && r >= 0 && c < win.width && r < win.height && cells[at(c, r)] === 1;
        },
        toGeometry() {
            // each row's runs of cells, a run extended down while the rows below repeat it
            const coordinates: number[][][][] = [];
            const open = new Map<string, {c0: number, c1: number, r0: number}>();
            const close = (run: {c0: number, c1: number, r0: number}, r1: number) => {
                const [x0, x1] = [grid.lonOf(col0 + run.c0) - grid.spec.cell[0] / 2, grid.lonOf(col0 + run.c1) + grid.spec.cell[0] / 2];
                const [y0, y1] = [grid.latOf(row0 + run.r0) + grid.spec.cell[1] / 2, grid.latOf(row0 + r1) - grid.spec.cell[1] / 2];
                coordinates.push([[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]);
            };
            for (let r = 0; r <= win.height; r++) {
                const runs = new Set<string>();
                for (let c = 0; r < win.height && c < win.width; c++) {
                    if (!cells[at(c, r)]) continue;
                    const c0 = c;
                    while (c + 1 < win.width && cells[at(c + 1, r)]) c++;
                    const key = `${c0}:${c}`;
                    runs.add(key);
                    if (!open.has(key)) open.set(key, {c0, c1: c, r0: r});
                }
                for (const [key, run] of open) if (!runs.has(key)) { close(run, r - 1); open.delete(key); }
            }
            return {type: 'MultiPolygon', coordinates};
        },
    };
}
