import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { distance } from '@turf/distance';

import { WaterGrid, straightLineInWater, type LonLat } from '../../src/sea-distance.ts';
import { BAND_M, MAX_LAND_ON_LINE_M, MIN_LAND_M, REACH_M, SEAWARD_M, longestLandRunM, seawardOf } from './seaward.ts';
import { loadWaterGrid } from './water-mask.ts';

// Small made-up seas, so each shape the rule must behave in is exactly the shape: a cell is
// about 92 m square at this latitude. `water(col, row)` says what each cell is.
const CELL: [number, number] = [0.00125, 0.000833];
function seaOf(width: number, height: number, water: (col: number, row: number) => boolean): WaterGrid {
    const stride = Math.ceil(width / 8);
    const bits = new Uint8Array(stride * height);
    for (let row = 0; row < height; row++) for (let col = 0; col < width; col++)
        if (water(col, row)) bits[row * stride + (col >> 3)]! |= 0x80 >> (col & 7);
    return new WaterGrid(bits, {bbox: [-123, 48.5 - height * CELL[1], -123 + width * CELL[0], 48.5], width, height, cell: CELL});
}
const centre = (grid: WaterGrid, col: number, row: number): LonLat => [grid.lonOf(col), grid.latOf(row)];
const cellOf = (grid: WaterGrid, [lon, lat]: LonLat): [number, number] => [Math.floor(grid.colAt(lon)), Math.floor(grid.rowAt(lat))];
const metres = (a: LonLat, b: LonLat) => distance(a, b) * 1000;

describe('where the animals are put, seaward of a point on shore', () => {
    test('an open coast: out to sea, about 900 m from the point, and in open water', () => {
        const grid = seaOf(300, 200, col => col >= 100); // land to the west of column 100
        const point = centre(grid, 100, 100);
        const found = seawardOf(grid, ...point)!;
        const [col, row] = cellOf(grid, found.at);
        expect(col).toBeGreaterThan(105);              // seaward, which is east here
        expect(Math.abs(row - 100)).toBeLessThan(3);   // and not along the shore
        expect(found.distanceM).toBeGreaterThanOrEqual(BAND_M[0]);
        expect(found.distanceM).toBeLessThanOrEqual(BAND_M[1]);
        expect(found.distanceM).toBeCloseTo(metres(point, found.at), -1);
        expect(found.landM).toBeGreaterThan(600);
    });

    test('a point on land: through the nearest water, and out to sea from there', () => {
        const grid = seaOf(300, 200, col => col >= 100);
        const point = centre(grid, 92, 100); // about 740 m inland
        expect(grid.isWater(...point)).toBe(false);
        const found = seawardOf(grid, ...point)!;
        expect(grid.isWater(...found.at)).toBe(true);
        expect(cellOf(grid, found.at)[0]).toBeGreaterThan(100);
        expect(found.distanceM).toBeGreaterThanOrEqual(BAND_M[0]);
        expect(found.distanceM).toBeLessThanOrEqual(BAND_M[1]);
    });

    test('a narrow channel: along the channel, in its middle, not into the land beside it', () => {
        // a channel six cells (about 550 m) wide, running north to south through land
        const grid = seaOf(200, 400, col => col >= 97 && col < 103);
        const found = seawardOf(grid, ...centre(grid, 97, 200))!; // on the channel's west bank
        const [col, row] = cellOf(grid, found.at);
        expect(grid.isWater(...found.at)).toBe(true);
        expect(col).toBeGreaterThanOrEqual(98);
        expect(col).toBeLessThanOrEqual(101);          // in its middle, farthest from both banks
        expect(Math.abs(row - 200)).toBeGreaterThan(5); // along it: the band is too far across
        expect(found.landM).toBeGreaterThan(150);
    });

    test('a dead-end bay with nothing 700 m out: not placed (there is no second rule)', () => {
        // a bay five cells (460 m) wide and eight (740 m) long, closed at its head, the point at its head
        const grid = seaOf(200, 200, (col, row) => col >= 100 && col <= 106 && row >= 98 && row <= 102);
        expect(seawardOf(grid, ...centre(grid, 100, 100))).toBeNull();
    });

    test('a round cove too small for open water in it: not placed, where the animals would be at its rim', () => {
        const grid = seaOf(200, 200, (col, row) => Math.hypot(col - 100, row - 100) <= 3);
        expect(seawardOf(grid, ...centre(grid, 97, 100))).toBeNull();
    });

    test('a peninsula: a point on one side is not placed in the water on the other side', () => {
        // A thin peninsula (three cells, 275 m, rows 50 to 52) runs east from a mainland far away,
        // its tip 13 km to the west. North of it a sound four cells wide (rows 45 to 49), land
        // north of that; open sea south of it. The open sea south is farther from land, so
        // without the connectivity test it would win; the water there is reached only round the tip.
        const grid = seaOf(500, 120, (col, row) => {
            if (row <= 44) return false;                 // the north coast
            if (row >= 50 && row <= 52) return col < 60; // the peninsula, from col 60 east: land
            return true;
        });
        const point = centre(grid, 300, 49);
        const found = seawardOf(grid, ...point)!;
        expect(grid.isWater(...found.at)).toBe(true);
        expect(cellOf(grid, found.at)[1]).toBeLessThan(50); // on the sound's side
        expect(found.landM).toBeLessThan(300);              // all a sound that narrow offers; the open sea south of the spit is farther from land
    });

    test('the mask\'s edge is neither land nor water: a point beside it is placed as if the sea went on', () => {
        const grid = seaOf(200, 200, () => true);
        const found = seawardOf(grid, ...centre(grid, 3, 100))!;
        expect(found.landM).toBe(1500); // no land anywhere in sight; the edge does not count
        expect(found.distanceM).toBeGreaterThan(SEAWARD_M - 50);
        expect(found.distanceM).toBeLessThan(SEAWARD_M + 50);
    });

    test('a point outside the mask, or on land with no water within 1,100 m, is not placed', () => {
        const grid = seaOf(300, 200, col => col >= 100);
        expect(seawardOf(grid, -124, 48.4)).toBeNull();
        const inland = seaOf(300, 200, col => col >= 250); // water only 150 columns, 14 km, from column 100
        expect(seawardOf(inland, ...centre(inland, 100, 100))).toBeNull();
    });

    test('a point on land with no water within 1,100 m is too far inland to be an observer on the shore: not placed', () => {
        const grid = seaOf(300, 200, col => col >= 100);
        expect(seawardOf(grid, ...centre(grid, 100 - 8, 100))).not.toBeNull();  // about 740 m from the water
        expect(seawardOf(grid, ...centre(grid, 100 - 14, 100))).toBeNull();     // about 1,300 m
    });

    test('a pond with nothing 700 m out is not placed', () => {
        const pond = seaOf(200, 200, (col, row) => Math.hypot(col - 100, row - 100) <= 1.2);
        expect(seawardOf(pond, ...centre(pond, 99, 100))).toBeNull();
    });

    test('a cell the sea joins only at a corner is placed from the open water beside it, 700 m or more from the point, not at the point (Port Townsend)', () => {
        const corner = seaOf(200, 200, (col, row) => (col === 100 && row === 100) || (col >= 101 && row >= 101));
        const found = seawardOf(corner, ...centre(corner, 100, 100))!;
        expect(found).not.toBeNull();
        expect(found.distanceM).toBeGreaterThanOrEqual(BAND_M[0]);
    });

    test('a point on land beside a small pocket of sea is placed in the open water two cells beyond it (Port Townsend, Friday Harbor)', () => {
        // land west of column 105, open sea from it east, and a pocket of three cells at column 103 the sea does not reach
        const grid = seaOf(300, 200, (col, row) => col >= 105 || (col === 103 && row >= 99 && row <= 101));
        const found = seawardOf(grid, ...centre(grid, 101, 100));
        expect(found).not.toBeNull();
        expect(cellOf(grid, found!.at)[0]).toBeGreaterThan(105);
        // with a wall of three cells between the pocket and the sea it is not reached
        const walled = seaOf(300, 200, (col, row) => col >= 106 || (col === 102 && row >= 99 && row <= 101));
        expect(seawardOf(walled, ...centre(walled, 100, 100))).toBeNull();
    });

    test('a creek or channel with no open water, every cell within 200 m of a bank: not placed, not put at its inland end (False Creek)', () => {
        // a channel three cells (275 m) wide and 3 km long: the middle is 140 m from either bank
        const grid = seaOf(200, 400, col => col >= 98 && col < 101);
        expect(seawardOf(grid, ...centre(grid, 98, 200))).toBeNull();
        // the same channel six cells wide has a middle 270 m from the banks, and is placed
        const wide = seaOf(200, 400, col => col >= 97 && col < 103);
        expect(seawardOf(wide, ...centre(wide, 97, 200))).not.toBeNull();
    });

    test('a headland whose tip is inside the circle: the animals are not put in the open water on its far side (Echo Bay)', () => {
        // Land everywhere but two pockets of sea, a channel five cells wide on the west of a headland (columns 147 to 152,
        // 550 m wide, rows up to 101) and a big open pocket on its east, joined by a strip of water below the headland's tip
        // (rows 102 to 104). From a point in the channel the open pocket is 0.9 km across the headland and 1.5 km round its
        // tip: a search limited by the straight line reaches it, and it is farther from land than anything in the channel.
        const grid = seaOf(300, 200, (col, row) =>
            row <= 104 && ((col >= 142 && col <= 146) || (col >= 153 && col <= 175) || (row >= 102 && col >= 142 && col <= 175)));
        const found = seawardOf(grid, ...centre(grid, 146, 99));
        expect(found === null || cellOf(grid, found.at)[0] <= 152).toBe(true);
    });

    test('the same point gives the same place, and a mirror image gives the mirror image', () => {
        const grid = seaOf(300, 200, col => col >= 100);
        const a = seawardOf(grid, ...centre(grid, 100, 100)), b = seawardOf(grid, ...centre(grid, 100, 100));
        expect(a).toEqual(b);
        const east = seaOf(300, 200, col => col < 200); // the same coast facing west
        const mirrored = seawardOf(east, ...centre(east, 199, 100))!;
        expect(cellOf(east, mirrored.at)[0]).toBeLessThan(195);
        expect(mirrored.distanceM).toBeCloseTo(a!.distanceM, -2);
    });

    test('the constants are the rule: about 900 m, from 700 to 1,100 m, within 1,500 m, never nearer land than 200 m', () => {
        expect([SEAWARD_M, ...BAND_M, REACH_M, MIN_LAND_M]).toEqual([900, 700, 1100, 1500, 200]);
    });
});

describe('the limit on land along the straight line', () => {
    // water everywhere but the strips; cells are about 92 m square, so a strip of one cell is about 93 m (the sampling counts
    // half a cell either side) and two cells about 190 m
    const along = (land: (col: number) => boolean) => longestLandRunM((col, _row) => !land(col), 0.5, 5.5, 20.5, 5.5, 92, 92);

    test('two separate strips of about 93 m each are allowed: runs of land are not added up', () => {
        const run = along(col => col === 6 || col === 12);
        expect(run).toBeLessThanOrEqual(MAX_LAND_ON_LINE_M);
    });

    test('a single strip of about 190 m is not', () => {
        const run = along(col => col === 8 || col === 9);
        expect(run).toBeGreaterThan(MAX_LAND_ON_LINE_M);
    });
});

describe('on the fixture\'s mask (the real coast)', () => {
    const dir = path.join(import.meta.dirname, 'fixtures', 'water-mask');
    const grid = loadWaterGrid(path.join(dir, 'water-mask.png'), path.join(dir, 'water-mask.json'));

    test('Lime Kiln, on San Juan Island\'s open west shore: about 900 m out in Haro Strait, farther from land than the point', () => {
        const point: LonLat = [-123.1535, 48.5155];
        const found = seawardOf(grid, ...point)!;
        expect(grid.isWater(...found.at)).toBe(true);
        expect(found.at[0]).toBeLessThan(point[0]); // west, away from the island
        expect(found.distanceM).toBeGreaterThan(800);
        expect(found.distanceM).toBeLessThan(1100);
        expect(found.landM).toBeGreaterThan(800);
    });

    test('a point on the harbour side of Ediz Hook, a spit 200 m wide, is not placed in the strait on its other side', () => {
        const point: LonLat = [-123.4, 48.1385];
        const found = seawardOf(grid, ...point)!;
        expect(found.at[1]).toBeLessThan(point[1]); // south, in the harbour with the point, not north across the spit
    });

    test('Echo Bay on Sucia Island, a bay that opens east, is placed in the bay\'s own water, not north of the island across the land', () => {
        const point: LonLat = [-122.90188, 48.76484];
        const found = seawardOf(grid, ...point)!;
        expect(found).not.toBeNull();
        expect(straightLineInWater(grid, point, found.at)).toBe(true);
        expect(found.at[1]).toBeLessThan(48.7700); // the placement the scan found was at 48.77317, across the island
    });

    test('Port Townsend\'s waterfront, in the water and one cell inland, is placed in Admiralty Inlet; False Creek\'s south shore is not placed', () => {
        for (const point of [[-122.75187, 48.1176], [-122.7531, 48.1176]] as [number, number][]) {
            const found = seawardOf(grid, ...point)!;
            expect(found, String(point)).not.toBeNull();
            expect(found.distanceM).toBeGreaterThanOrEqual(BAND_M[0]);
        }
        expect(seawardOf(grid, -123.13062, 49.27214)).toBeNull();
    });
});
