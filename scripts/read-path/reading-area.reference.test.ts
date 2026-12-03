/**
 * The area a reading claims, checked against the obvious way to compute it (salish-i1a.3.18):
 * a water cell is in the area when its centre is within the margin of the shape, measured
 * straight to the shape's edge (0 inside it). reading-area.ts computes the same thing quickly,
 * by marking cells and spreading a distance from them, which is where its edge cases lie: thin
 * shapes, corners, shapes partly or wholly off the grid. So random shapes of those sorts are
 * thrown at both, on a small grid of water with land in it, and every cell must agree, except
 * within a tolerance at the margin's edge, since the fast way measures from cell centres.
 *
 * The shapes come from a seeded generator, so a failure names the seed that reproduces it.
 */
import { describe, expect, test } from 'vitest';

import { WaterGrid } from '../../src/sea-distance.ts';
import { placeShapes } from './place-shapes.ts';
import { betweenArea, readingArea, BETWEEN_MARGIN_KM, MARGIN_KM } from './reading-area.ts';
import { waterRegions, type RegionList } from './water-regions.ts';

// A grid of 200 by 240 cells of the basemap's size (about 93 by 92 m), with land where a smooth
// pattern says so, so that the area is cut to water in irregular places.
const spec = {bbox: [-123, 47, -122.75, 47.2] as [number, number, number, number], width: 200, height: 240, cell: [0.00125, 0.000833] as [number, number]};
const stride = Math.ceil(spec.width / 8);
const bits = new Uint8Array(stride * spec.height);
for (let r = 0; r < spec.height; r++) for (let c = 0; c < spec.width; c++) {
    const land = Math.sin(c / 13) + Math.cos(r / 17) > 1.2;
    if (!land) bits[r * stride + (c >> 3)]! |= 0x80 >> (c & 7);
}
const grid = new WaterGrid(bits, spec);

/** A small generator of numbers in [0, 1), the same for the same seed (mulberry32). */
function random(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

type Ring = [number, number][];
const close = (ring: Ring): Ring => [...ring, ring[0]!];

/**
 * A shape of one of the sorts that break a quick way of marking cells: a star (an island's
 * irregular outline), a strip narrower than a cell at any angle, a sliver of a triangle, or a
 * box with a hole; placed anywhere from well inside the grid to wholly off it.
 */
function shape(rand: () => number): {kind: string, rings: Ring[]} {
    const [w, s, e, n] = spec.bbox;
    // centres up to a quarter of the grid's size beyond its edges
    const cx = w - 0.25 * (e - w) + rand() * 1.5 * (e - w), cy = s - 0.25 * (n - s) + rand() * 1.5 * (n - s);
    const size = 0.002 + rand() * 0.04;
    const pick = rand();
    if (pick < 0.35) {
        const k = 3 + Math.floor(rand() * 12), ring: Ring = [];
        for (let i = 0; i < k; i++) {
            const a = 2 * Math.PI * i / k, rad = size * (0.2 + rand());
            ring.push([cx + rad * Math.cos(a) / 0.68, cy + rad * Math.sin(a)]);
        }
        return {kind: 'star', rings: [close(ring)]};
    }
    if (pick < 0.65) {
        // a strip a tenth to a half of a cell wide and up to 6 km long, at any angle
        const a = rand() * Math.PI, len = size * 3, wide = spec.cell[1] * (0.1 + 0.4 * rand());
        const [dx, dy] = [Math.cos(a) * len / 0.68, Math.sin(a) * len], [px, py] = [-Math.sin(a) * wide / 0.68, Math.cos(a) * wide];
        return {kind: 'strip', rings: [close([[cx, cy], [cx + dx, cy + dy], [cx + dx + px, cy + dy + py], [cx + px, cy + py]])]};
    }
    if (pick < 0.85) {
        // a triangle with one short side, its corners anywhere within their cells
        const j = () => (rand() - 0.5) * spec.cell[0];
        return {kind: 'sliver', rings: [close([[cx + j(), cy + j()], [cx + size + j(), cy + size * 0.3 + j()], [cx + j() * 2, cy + spec.cell[1] * rand() * 2]])]};
    }
    const h = size * 0.4;
    return {kind: 'box with a hole', rings: [
        close([[cx - size, cy - size], [cx + size, cy - size], [cx + size, cy + size], [cx - size, cy + size]]),
        close([[cx - h, cy - h], [cx - h, cy + h], [cx + h, cy + h], [cx + h, cy - h]]),
    ]};
}

/** How far a margin's edge may lie from where the reference puts it, in km: the fast way measures from cell centres, half a cell's diagonal off. */
const TOLERANCE_KM = 0.1;

describe('readingArea against the obvious computation', () => {
    test('every cell agrees with the straight distance to the shape, for 150 random shapes', () => {
        const place = {name: 'Shape', kind: 'water', lon: -122.875, lat: 47.1};
        const margin = MARGIN_KM.water!;
        const failures: string[] = [];
        for (let seed = 1; seed <= 150 && failures.length < 5; seed++) {
            const rand = random(seed);
            const {kind, rings} = shape(rand);
            const list: RegionList = {features: [{properties: {name: 'Shape'}, geometry: {type: 'Polygon', coordinates: rings}}]};
            const reference = waterRegions(list);
            let area: ReturnType<typeof readingArea>;
            try {
                area = readingArea(grid, place, 'animals', placeShapes(list, null));
            } catch (e) {
                failures.push(`seed ${seed} (${kind}): threw ${(e as Error).message}`);
                continue;
            }
            for (let r = 0; r < spec.height; r++) for (let c = 0; c < spec.width; c++) {
                const lon = grid.lonOf(c), lat = grid.latOf(r);
                const d = reference.distanceKm('Shape', lon, lat)!;
                const water = grid.isWaterCell(c, r), inArea = area?.contains(lon, lat) ?? false;
                if (inArea && (!water || d > margin + TOLERANCE_KM))
                    failures.push(`seed ${seed} (${kind}): cell ${c},${r} is in the area but ${water ? `${d.toFixed(2)} km off` : 'land'}`);
                else if (!inArea && water && d <= margin - TOLERANCE_KM)
                    failures.push(`seed ${seed} (${kind}): cell ${c},${r} is ${d.toFixed(2)} km off, on water, but not in the area`);
                if (failures.length >= 5) break;
            }
        }
        expect(failures).toEqual([]);
    });

    test('a point is widened by its margin, from anywhere in its cell', () => {
        const failures: string[] = [];
        for (let seed = 1; seed <= 60 && failures.length < 5; seed++) {
            const rand = random(1000 + seed);
            const [w, s, e, n] = spec.bbox;
            const lon = w + rand() * (e - w), lat = s + rand() * (n - s);
            const area = readingArea(grid, {name: 'Point', kind: 'point', lon, lat}, 'animals', () => null);
            const margin = MARGIN_KM.point!;
            for (let r = 0; r < spec.height; r++) for (let c = 0; c < spec.width; c++) {
                const x = grid.lonOf(c), y = grid.latOf(r);
                const d = Math.hypot((x - lon) * 111.2 * Math.cos(lat * Math.PI / 180), (y - lat) * 111.2);
                const water = grid.isWaterCell(c, r), inArea = area?.contains(x, y) ?? false;
                if (inArea && (!water || d > margin + TOLERANCE_KM)) failures.push(`seed ${seed}: cell ${c},${r} in the area, ${water ? `${d.toFixed(2)} km off` : 'land'}`);
                else if (!inArea && water && d <= margin - TOLERANCE_KM) failures.push(`seed ${seed}: cell ${c},${r} ${d.toFixed(2)} km off on water, not in the area`);
                if (failures.length >= 5) break;
            }
        }
        expect(failures).toEqual([]);
    });

    test('the area between a shape and a point is where the two distances add up to at most the gap and the margin, for 80 random shapes', () => {
        const place = {name: 'Shape', kind: 'water', lon: -122.875, lat: 47.1};
        const margin = BETWEEN_MARGIN_KM;
        const failures: string[] = [];
        // the lens sums three distances measured from cell centres, so it may be off by three times as much
        const tolerance = 3 * TOLERANCE_KM;
        for (let seed = 1; seed <= 80 && failures.length < 5; seed++) {
            const rand = random(2000 + seed);
            const {kind, rings} = shape(rand);
            const list: RegionList = {features: [{properties: {name: 'Shape'}, geometry: {type: 'Polygon', coordinates: rings}}]};
            const reference = waterRegions(list);
            const [w, s, e, n] = spec.bbox;
            const lon = w + rand() * (e - w), lat = s + rand() * (n - s);
            const straight = (x: number, y: number) => Math.hypot((x - lon) * 111.2 * Math.cos(lat * Math.PI / 180), (y - lat) * 111.2);
            const gap = reference.distanceKm('Shape', lon, lat)!;
            let area: ReturnType<typeof betweenArea>;
            try {
                area = betweenArea(grid, place, {name: 'Point', kind: 'point', lon, lat}, placeShapes(list, null));
            } catch (e) {
                failures.push(`seed ${seed} (${kind}): threw ${(e as Error).message}`);
                continue;
            }
            for (let r = 0; r < spec.height; r++) for (let c = 0; c < spec.width; c++) {
                const x = grid.lonOf(c), y = grid.latOf(r);
                const excess = reference.distanceKm('Shape', x, y)! + straight(x, y) - gap;
                const water = grid.isWaterCell(c, r), inArea = area?.contains(x, y) ?? false;
                if (inArea && (!water || excess > margin + tolerance))
                    failures.push(`seed ${seed} (${kind}): cell ${c},${r} is in the area but ${water ? `${excess.toFixed(2)} km beyond the gap` : 'land'}`);
                else if (!inArea && water && excess <= margin - tolerance)
                    failures.push(`seed ${seed} (${kind}): cell ${c},${r} is ${excess.toFixed(2)} km beyond the gap, on water, but not in the area`);
                if (failures.length >= 5) break;
            }
        }
        expect(failures).toEqual([]);
    });
});
