import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { distance } from '@turf/distance';

import { WaterGrid, type LonLat } from '../../src/sea-distance.ts';
import { BAND_M, FALLBACK_SLACK_M, REACH_M, SEAWARD_M, seawardOf } from './seaward.ts';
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
        expect(found.how).toBe('band');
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
        expect(found.how).toBe('band');
        const [col, row] = cellOf(grid, found.at);
        expect(grid.isWater(...found.at)).toBe(true);
        expect(col).toBeGreaterThanOrEqual(98);
        expect(col).toBeLessThanOrEqual(101);          // in its middle, farthest from both banks
        expect(Math.abs(row - 200)).toBeGreaterThan(5); // along it: the band is too far across
        expect(found.landM).toBeGreaterThan(150);
    });

    test('a cove with no water in the band: the cell of the cove nearest 900 m, farthest from land, never nothing', () => {
        // a round cove about 280 m in radius, closed: its far side is 550 m from its near shore
        const grid = seaOf(200, 200, (col, row) => Math.hypot(col - 100, row - 100) <= 3);
        const point = centre(grid, 97, 100); // its west shore
        const found = seawardOf(grid, ...point)!;
        expect(found.how).toBe('fallback');
        expect(grid.isWater(...found.at)).toBe(true);
        expect(cellOf(grid, found.at)[0]).toBeGreaterThanOrEqual(100); // across the cove, the farthest it offers
        expect(found.distanceM).toBeLessThan(BAND_M[0]);
        expect(found.distanceM).toBeGreaterThan(500);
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
        expect(found.how).toBe('band');
        expect(found.landM).toBe(1500); // no land anywhere in sight; the edge does not count
        expect(found.distanceM).toBeGreaterThan(SEAWARD_M - 50);
        expect(found.distanceM).toBeLessThan(SEAWARD_M + 50);
    });

    test('a point outside the mask, or on land with no water within 2 km, is not placed', () => {
        const grid = seaOf(300, 200, col => col >= 100);
        expect(seawardOf(grid, -124, 48.4)).toBeNull();
        const inland = seaOf(300, 200, col => col >= 250); // water only 150 columns, 14 km, from column 100
        expect(seawardOf(inland, ...centre(inland, 100, 100))).toBeNull();
    });

    test('a point on land with no water within 1,100 m is too far inland to be an observer on the shore: not placed', () => {
        const grid = seaOf(300, 200, col => col >= 100);
        expect(seawardOf(grid, ...centre(grid, 100 - 11, 100))).not.toBeNull(); // about 1,000 m from the water
        expect(seawardOf(grid, ...centre(grid, 100 - 14, 100))).toBeNull();     // about 1,300 m
    });

    test('a pond too small to reach the band and the reach is still answered, from what it has', () => {
        const grid = seaOf(200, 200, (col, row) => Math.hypot(col - 100, row - 100) <= 1.2);
        const found = seawardOf(grid, ...centre(grid, 99, 100))!;
        expect(found.how).toBe('fallback');
        expect(found.distanceM).toBeLessThan(250);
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

    test('the constants are the rule: about 900 m, from 700 to 1,100 m, within 1,500 m', () => {
        expect([SEAWARD_M, ...BAND_M, REACH_M, FALLBACK_SLACK_M]).toEqual([900, 700, 1100, 1500, 150]);
    });
});

describe('on the fixture\'s mask (the real coast)', () => {
    const dir = path.join(import.meta.dirname, 'fixtures', 'water-mask');
    const grid = loadWaterGrid(path.join(dir, 'water-mask.png'), path.join(dir, 'water-mask.json'));

    test('Lime Kiln, on San Juan Island\'s open west shore: about 900 m out in Haro Strait, farther from land than the point', () => {
        const point: LonLat = [-123.1535, 48.5155];
        const found = seawardOf(grid, ...point)!;
        expect(found.how).toBe('band');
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
});
