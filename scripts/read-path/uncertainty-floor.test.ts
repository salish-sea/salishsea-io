import path from 'node:path';
import { describe, expect, test } from 'vitest';

import { onLandOrWithin } from '../../src/sea-distance.ts';
import { inaturalistCetaceanFloorM, NEAR_LAND_M, NEAR_SHORE_FLOOR_M, OPEN_WATER_FLOOR_M } from './uncertainty-floor.ts';
import { loadWaterGrid } from './water-mask.ts';

// The fixture's mask (fixtures/water-mask/), 125.5 to 122 degrees west and 47 to 50.5 north.
// Along 48.45 N: land at -122.914, water within 500 m of it at -122.924, and open water at -123.2.
const dir = path.join(import.meta.dirname, 'fixtures', 'water-mask');
const grid = loadWaterGrid(path.join(dir, 'water-mask.png'), path.join(dir, 'water-mask.json'));

describe('the floor on an iNaturalist cetacean\'s accuracy', () => {
    test('a point on land gets the near-shore floor', () => {
        expect(grid.isWater(-122.914, 48.45)).toBe(false);
        expect(inaturalistCetaceanFloorM(grid, -122.914, 48.45)).toBe(NEAR_SHORE_FLOOR_M);
    });

    test('a point in water within 500 m of land gets the near-shore floor', () => {
        expect(grid.isWater(-122.924, 48.45)).toBe(true);
        expect(inaturalistCetaceanFloorM(grid, -122.924, 48.45)).toBe(NEAR_SHORE_FLOOR_M);
    });

    test('a point in water farther than 500 m from land gets the open-water floor', () => {
        expect(onLandOrWithin(grid, -123.2, 48.45, NEAR_LAND_M)).toBe(false);
        expect(inaturalistCetaceanFloorM(grid, -123.2, 48.45)).toBe(OPEN_WATER_FLOOR_M);
    });

    test('a point outside the mask has none', () => {
        expect(inaturalistCetaceanFloorM(grid, -124.5, 50.9)).toBeNull();
        expect(inaturalistCetaceanFloorM(grid, -126, 48.4)).toBeNull();
    });

    test('the edge of the mask is not land: a point in water just inside it is not near-shore for that reason', () => {
        // the westernmost column, in open water at 48.4 N
        const lon = grid.spec.bbox[0] + grid.spec.cell[0] * 0.5;
        expect(grid.isWater(lon, 48.4)).toBe(true);
        expect(inaturalistCetaceanFloorM(grid, lon, 48.4)).toBe(OPEN_WATER_FLOOR_M);
    });

    test('the floors are the ones Peter confirmed on 2026-11-30', () => {
        expect([NEAR_SHORE_FLOOR_M, OPEN_WATER_FLOOR_M, NEAR_LAND_M]).toEqual([6000, 1000, 500]);
    });
});
