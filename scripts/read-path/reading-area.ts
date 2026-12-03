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
    // A town measured from its waterfront, not its point (decision 131). Chosen by Peter on 2026-12-02
    // from maps of nine towns' areas at 1 to 3.5 km, as the margin of "between" was: 2 km holds 37 of
    // the staff's 57 points for those towns (3.5 km, nine in ten, holds 49 but reaches across
    // Possession Sound from Mukilteo to Clinton). Many of the points outside name a ferry crossing,
    // not the town ("in the Mukilteo/Clinton ferry lanes"), which is a reading of its own.
    waterfront: 2,
};

/**
 * The margin of the lens "between A and B" claims, in km: how much longer than the gap the way from
 * A to the animals to B may be. Chosen by Peter on 2026-12-02 from maps of the lens at 0.5 to 3 km,
 * not by the nine-in-ten rule the kinds' margins follow: at 3 km the lenses were far bigger than
 * what the reports say, and spilled into water off the way between the places ("between Tolmie
 * State Park and Johnsons Point" took in Henderson Inlet). Of the staff-points set's 89 reports that
 * say "between", the finder pairs 52, and 41 of those name two places with margins of their own. A
 * 1 km lens holds the staff's points for 31 of the 41 (3 km: 37), at a median area of 14 km² (3 km:
 * 33); the first place's own area, which stood for such a report before, holds 33 of the same 41.
 * Some of the staff's points are not where the text puts the animals but a guess between two
 * groups ("one orca off NE tip Vashon, 3 orcas still milling between Vashon and Southworth").
 */
export const BETWEEN_MARGIN_KM = 1;

/**
 * How far a ferry crossing's area reaches from the line between its terminals (salish-i1a.3.18.4):
 * a report "in the Mukilteo/Clinton ferry lanes" places the animals somewhere along the crossing.
 */
export const ROUTE_MARGIN_KM = 1;

export type ReadingArea = {
    /** What the area is drawn round: a water's region, an island's outline (with the islands joined to it), or the place's point. */
    basis: 'region' | 'outline' | 'point' | 'between' | 'route',
    /** For an area between two places, the names of their shapes, or the places' names where they have only points. */
    between?: [string, string],
    /** For a ferry crossing, the route's name ("Mukilteo–Clinton"). */
    route?: string,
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
 * the even-odd rule over all its rings, and every cell an edge passes through, so a channel narrower
 * than a cell still marks the cells along it.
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
    // every cell an edge passes through: a walk from cell to cell along it (Amanatides and Woo)
    const mark = (c: number, r: number) => {
        c -= w.col0; r -= w.row0;
        if (c >= 0 && r >= 0 && c < w.width && r < w.height) out[r * w.width + c] = 1;
    };
    for (const ring of rings)
        for (let i = 1; i < ring.length; i++) {
            const x0 = grid.colAt(ring[i - 1]![0]!), y0 = grid.rowAt(ring[i - 1]![1]!);
            const x1 = grid.colAt(ring[i]![0]!), y1 = grid.rowAt(ring[i]![1]!);
            let c = Math.floor(x0), r = Math.floor(y0);
            const c1 = Math.floor(x1), r1 = Math.floor(y1);
            const dx = x1 - x0, dy = y1 - y0, sx = Math.sign(dx), sy = Math.sign(dy);
            let tx = dx === 0 ? Infinity : (sx > 0 ? c + 1 - x0 : x0 - c) / Math.abs(dx);
            let ty = dy === 0 ? Infinity : (sy > 0 ? r + 1 - y0 : y0 - r) / Math.abs(dy);
            const ddx = dx === 0 ? Infinity : 1 / Math.abs(dx), ddy = dy === 0 ? Infinity : 1 / Math.abs(dy);
            mark(c, r);
            for (let n = Math.abs(c1 - c) + Math.abs(r1 - r); n > 0; n--) {
                if (tx < ty) { c += sx; tx += ddx; } else { r += sy; ty += ddy; }
                mark(c, r);
            }
        }
}

/**
 * The smaller islands that may be joined to an island: those whose boxes overlap its box. Which of
 * them are joined (share a cell of the grid with it) is decided once the window is known, since the
 * window must take them in whole.
 */
function joinCandidates(grid: WaterGrid, shape: Shape, outlines: OutlineList): OutlineList['features'] {
    const own = roughArea(shape.geometry);
    // the box widened by a cell, since two outlines a little less than a cell apart can share one
    const [cw, ch] = grid.spec.cell, [bw, bs, be, bn] = bboxOf(shape.geometry);
    const [sw, ss, se, sn] = [bw - cw, bs - ch, be + cw, bn + ch];
    return outlines.features.filter(f => {
        if (f.properties.kind !== 'island' || f.properties.name === shape.name || f.geometry === shape.geometry) return false;
        const [w2, s2, e2, n2] = bboxOf(f.geometry);
        return !(w2 > se || e2 < sw || s2 > sn || n2 < ss) && roughArea(f.geometry) < own;
    });
}

/**
 * The squared distance from each place on a line to the nearest of the line's sources, where
 * `f[p]` is the squared cost already at p and a step costs `step` metres: Felzenszwalb and
 * Huttenlocher's lower envelope of parabolas, exact, in time proportional to the line's length.
 */
function envelope(f: Float64Array, step: number, out: Float64Array, v: Int32Array, z: Float64Array): void {
    const n = f.length, w2 = step * step;
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) {
        // z[0] is minus infinity, so the parabola at q always starts somewhere after the first
        let x: number;
        for (;;) {
            const p = v[k]!;
            x = ((f[q]! + w2 * q * q) - (f[p]! + w2 * p * p)) / (2 * w2 * (q - p));
            if (x <= z[k]!) k--; else break;
        }
        k++; v[k] = q; z[k] = x; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
        while (z[k + 1]! < q) k++;
        const p = v[k]!;
        out[q] = w2 * (q - p) * (q - p) + f[p]!;
    }
}

/** A place made ready for an area: its shape, the islands that may join it, and the boxes they cover. */
type Prepared = {place: ShapedPlace & {lon: number, lat: number}, shape: Shape | null, candidates: OutlineList['features'], box: [number, number, number, number]};

function prepare(grid: WaterGrid, place: ShapedPlace, shapeOf: (place: ShapedPlace) => Shape | null, outlines: OutlineList | null): Prepared | null {
    if (place.lon === undefined || place.lat === undefined || !place.kind || !grid.contains(place.lon, place.lat)) return null;
    const shape = shapeOf(place);
    const candidates = shape && place.kind === 'island' && outlines ? joinCandidates(grid, shape, outlines) : [];
    const boxes = shape ? [shape.geometry, ...candidates.map(f => f.geometry)].map(bboxOf) : [[place.lon, place.lat, place.lon, place.lat] as [number, number, number, number]];
    const box = boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
    return {place: place as Prepared['place'], shape, candidates, box};
}

/**
 * The margin of a place made ready: a town (or a neighbourhood) with a waterfront is measured from
 * the shore, so it has the waterfront's margin; any other place has its kind's, if any.
 */
function marginOf(p: Prepared): number | undefined {
    return MARGIN_KM[p.shape?.kind === 'waterfront' ? 'waterfront' : p.place.kind!];
}

/**
 * The window over a box widened by `km` and a cell. It is not cut to the grid, so a shape just off
 * the grid still widens into it; a cell off the grid is never in an area, since the grid counts it
 * as land. A window that misses the grid is null.
 */
function windowAround(grid: WaterGrid, [w, s, e, n]: [number, number, number, number], km: number): Window | null {
    const dLat = (km + 0.2) / 111.2, dLon = dLat / Math.cos((s + n) / 2 * Math.PI / 180);
    const col0 = Math.floor(grid.colAt(w - dLon)), col1 = Math.ceil(grid.colAt(e + dLon));
    const row0 = Math.floor(grid.rowAt(n + dLat)), row1 = Math.ceil(grid.rowAt(s - dLat));
    if (col1 < 0 || row1 < 0 || col0 >= grid.width || row0 >= grid.height) return null;
    return {col0, row0, width: col1 - col0 + 1, height: row1 - row0 + 1};
}

/** The cells of the window a place covers (its shape, with the islands joined to it, or its point's cell), and the islands joined. */
function seedsOf(grid: WaterGrid, win: Window, p: Prepared): {seeds: Uint8Array, joined: string[]} {
    const seeds = new Uint8Array(win.width * win.height);
    const joined: string[] = [];
    if (p.shape) {
        rasterize(grid, win, p.shape.geometry, seeds);
        // A reading of an island covers the smaller islands joined to it, those whose outlines share a
        // cell with it: the basemap's outlines join Maury to Vashon at Portage, and an islet that
        // touches an island. Reporters name the larger for both ("Vashon" for Maury); a reading of
        // the smaller is itself.
        const own = seeds.slice(), scratch = new Uint8Array(seeds.length);
        for (const f of p.candidates) {
            scratch.fill(0);
            rasterize(grid, win, f.geometry, scratch);
            if (!scratch.some((v, i) => v === 1 && own[i] === 1)) continue;
            for (let i = 0; i < seeds.length; i++) seeds[i]! |= scratch[i]!;
            joined.push(f.properties.name);
        }
    } else {
        const c = Math.floor(grid.colAt(p.place.lon)) - win.col0, r = Math.floor(grid.rowAt(p.place.lat)) - win.row0;
        if (c >= 0 && r >= 0 && c < win.width && r < win.height) seeds[r * win.width + c] = 1;
    }
    return {seeds, joined};
}

/**
 * The squared distance in metres from each cell of the window to the nearest seed, exact between
 * cell centres: down each column, then along each row (Felzenszwalb and Huttenlocher's distance
 * transform, done in squares).
 */
function distances(grid: WaterGrid, win: Window, seeds: Uint8Array): Float64Array {
    const [mx, my] = grid.metresPerCell(win.row0 + (win.height >> 1));
    const at = (c: number, r: number) => r * win.width + c;
    const FAR = 1e20; // finite, so the envelope's arithmetic never meets Infinity minus Infinity
    const d = new Float64Array(seeds.length).map((_, i) => seeds[i] ? 0 : FAR);
    const longest = Math.max(win.width, win.height);
    const line = new Float64Array(longest), res = new Float64Array(longest), v = new Int32Array(longest), z = new Float64Array(longest + 1);
    for (let c = 0; c < win.width; c++) {
        const f = line.subarray(0, win.height), o = res.subarray(0, win.height);
        for (let r = 0; r < win.height; r++) f[r] = d[at(c, r)]!;
        envelope(f, my, o, v, z);
        for (let r = 0; r < win.height; r++) d[at(c, r)] = o[r]!;
    }
    for (let r = 0; r < win.height; r++) {
        const f = line.subarray(0, win.width), o = res.subarray(0, win.width);
        for (let c = 0; c < win.width; c++) f[c] = d[at(c, r)]!;
        envelope(f, mx, o, v, z);
        for (let c = 0; c < win.width; c++) d[at(c, r)] = o[c]!;
    }
    return d;
}

/** An area of the window's water cells for which `within(i)` holds. */
function areaOf(grid: WaterGrid, win: Window, within: (i: number) => boolean, about: Pick<ReadingArea, 'basis' | 'shape' | 'joined' | 'marginKm' | 'between' | 'route'>): ReadingArea {
    const {col0, row0} = win;
    const at = (c: number, r: number) => r * win.width + c;
    const cells = new Uint8Array(win.width * win.height);
    let size = 0;
    for (let r = 0; r < win.height; r++) for (let c = 0; c < win.width; c++)
        if (within(at(c, r)) && grid.isWaterCell(col0 + c, row0 + r)) { cells[at(c, r)] = 1; size++; }
    return {
        ...about, window: win, cells, size,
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

/**
 * The area a reading of the place claims, or null when it claims none: a place not named as where
 * the animals were, a kind with no margin (a ferry route, an unknown name), or a place outside the grid.
 */
export function readingArea(grid: WaterGrid, place: ShapedPlace, role: Role, shapeOf: (place: ShapedPlace) => Shape | null,
                            outlines: OutlineList | null = null): ReadingArea | null {
    if (role !== 'animals') return null;
    const p = prepare(grid, place, shapeOf, outlines);
    const marginKm = p ? marginOf(p) : undefined;
    if (!p || marginKm === undefined) return null;
    // the window: the box of the shape and the islands that may join it, widened by the margin
    const win = windowAround(grid, p.box, marginKm!);
    if (!win) return null;
    const {seeds, joined} = seedsOf(grid, win, p);
    const d = distances(grid, win, seeds);
    const limit = (marginKm! * 1000) ** 2;
    return areaOf(grid, win, i => d[i]! <= limit, {
        basis: p.shape ? (place.kind === 'water' ? 'region' : 'outline') : 'point',
        ...(p.shape ? {shape: p.shape.name} : {}),
        joined, marginKm: marginKm!,
    });
}

/**
 * The area a reading of "between A and B" claims (salish-i1a.3.18.3): the water across the gap
 * between the two places, a lens whose cells are those where the distance to A plus the distance to
 * B is at most the gap plus a margin, each distance taken to the place's shape (a water's region,
 * an island's outline with the islands joined to it) or else its point, as readingArea takes it.
 * Between two facing shores the lens is the water between them; between two points it is an oval
 * across the gap, as wide as the margin allows, reaching at most half the margin behind either
 * place; between two places on one shore it runs along the shore between them. The distances are straight, as readingArea's are, not by sea: where land
 * lies between the two places, the lens may take in water on its far side. Null when either place claims no area of its own (an unknown name, a kind
 * with no margin) or lies off the grid.
 */
export function betweenArea(grid: WaterGrid, a: ShapedPlace, b: ShapedPlace, shapeOf: (place: ShapedPlace) => Shape | null,
                            outlines: OutlineList | null = null, marginKm: number = BETWEEN_MARGIN_KM): ReadingArea | null {
    const pa = prepare(grid, a, shapeOf, outlines), pb = prepare(grid, b, shapeOf, outlines);
    if (!pa || !pb || marginOf(pa) === undefined || marginOf(pb) === undefined) return null;
    const box: [number, number, number, number] = [Math.min(pa.box[0], pb.box[0]), Math.min(pa.box[1], pb.box[1]), Math.max(pa.box[2], pb.box[2]), Math.max(pa.box[3], pb.box[3])];
    // A cell outside both places' boxes widened by r is at least r from each, so one in the lens is
    // within half the gap and the margin of them; the gap is known only once both are seeded, so the
    // window starts at half the margin and is widened once if the gap needs it.
    let widen = marginKm / 2;
    for (;;) {
        const win = windowAround(grid, box, widen);
        if (!win) return null;
        const sa = seedsOf(grid, win, pa), sb = seedsOf(grid, win, pb);
        const da = distances(grid, win, sa.seeds), db = distances(grid, win, sb.seeds);
        // a shape that marks no cell (an empty geometry) has no distance to measure across
        if (!sa.seeds.includes(1) || !sb.seeds.includes(1)) return null;
        let gap = Infinity;
        for (let i = 0; i < sb.seeds.length; i++) if (sb.seeds[i] && da[i]! < gap) gap = da[i]!;
        gap = Math.sqrt(gap);
        const need = (gap / 1000 + marginKm) / 2;
        if (need > widen + 1e-9) { widen = need; continue; }
        const limit = gap + marginKm * 1000;
        return areaOf(grid, win, i => Math.sqrt(da[i]!) + Math.sqrt(db[i]!) <= limit, {
            basis: 'between', joined: [...new Set([...sa.joined, ...sb.joined])], marginKm,
            between: [pa.shape?.name ?? a.name, pb.shape?.name ?? b.name],
        });
    }
}

/** A ferry route's lines in the basemap's list of routes (places-ferries.json): what routeArea measures from. */
export type FerryList = {features: {geometry: {type: 'LineString', coordinates: number[][]} | {type: 'MultiLineString', coordinates: number[][][]},
    properties: {name: string, terminals: [string, string] | null}}[]};

/**
 * The lines of a route from the list: every route there whose two landings are both among the
 * route's terminals (data/ferry-routes.tsv names them as the OpenStreetMap list does). The Vashon
 * triangle is its three legs, and Seattle to Bremerton both the car ferry and the fast ferry,
 * which share Rich Passage.
 */
export function routeLines(list: FerryList, terminals: readonly string[]): number[][][] {
    return list.features.filter(f => f.properties.terminals?.every(t => terminals.includes(t)))
        .flatMap(f => f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates);
}

/**
 * The area a reading of a ferry crossing claims (salish-i1a.3.18.4): the water within the margin of
 * the route's lines as the basemap's list maps them, so Seattle to Bremerton runs through Rich
 * Passage rather than across Bainbridge. Each line's cells are marked every quarter of a cell along
 * it, and the distances are straight, as readingArea's are. Null for a route with no lines, or
 * one off the grid.
 */
export function routeArea(grid: WaterGrid, route: {route: string, lines: readonly (readonly (readonly number[])[])[]},
                          marginKm: number = ROUTE_MARGIN_KM): ReadingArea | null {
    const points = route.lines.flat();
    if (!points.length) return null;
    const box: [number, number, number, number] = [Math.min(...points.map(p => p[0]!)), Math.min(...points.map(p => p[1]!)), Math.max(...points.map(p => p[0]!)), Math.max(...points.map(p => p[1]!))];
    const win = windowAround(grid, box, marginKm);
    if (!win) return null;
    const seeds = new Uint8Array(win.width * win.height);
    const mark = (x: number, y: number) => {
        const c = Math.floor(x) - win.col0, r = Math.floor(y) - win.row0;
        if (c >= 0 && r >= 0 && c < win.width && r < win.height) seeds[r * win.width + c] = 1;
    };
    for (const line of route.lines) {
        if (line.length === 1) mark(grid.colAt(line[0]![0]!), grid.rowAt(line[0]![1]!));
        for (let k = 1; k < line.length; k++) {
            const [x0, y0] = [grid.colAt(line[k - 1]![0]!), grid.rowAt(line[k - 1]![1]!)], [x1, y1] = [grid.colAt(line[k]![0]!), grid.rowAt(line[k]![1]!)];
            const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 4));
            for (let t = 0; t <= steps; t++) mark(x0 + (x1 - x0) * t / steps, y0 + (y1 - y0) * t / steps);
        }
    }
    if (!seeds.includes(1)) return null;
    const d = distances(grid, win, seeds);
    const limit = (marginKm * 1000) ** 2;
    return areaOf(grid, win, i => d[i]! <= limit, {basis: 'route', route: route.route, joined: [], marginKm});
}
