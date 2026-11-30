import path from 'node:path';
import { describe, expect, test } from 'vitest';

import { onLandOrWithin } from '../../src/sea-distance.ts';
import { inaturalistCetaceanFloorM, maplifyUncertainty, NEAR_LAND_M, NEAR_SHORE_FLOOR_M, OPEN_WATER_FLOOR_M, STAFF_PLACED_M } from './uncertainty-floor.ts';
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

    test('the values are the ones Peter confirmed on 2026-11-30', () => {
        expect([NEAR_SHORE_FLOOR_M, OPEN_WATER_FLOOR_M, NEAR_LAND_M, STAFF_PLACED_M]).toEqual([6000, 1500, 500, 1500]);
    });
});

describe('a Maplify point\'s uncertainty', () => {
    const land: [number, number] = [-122.914, 48.45], nearShore: [number, number] = [-122.924, 48.45],
          far: [number, number] = [-123.2, 48.45], outside: [number, number] = [-124.5, 50.9];

    test('a point staff placed has the staff value wherever it is, with or without the mask', () => {
        for (const [lon, lat] of [land, nearShore, far, outside])
            expect(maplifyUncertainty('staff', grid, lon, lat)).toEqual({metres: 1500, basis: 'staff'});
        expect(maplifyUncertainty('staff', null, ...far)).toEqual({metres: 1500, basis: 'staff'});
    });

    test('a point from the public\'s phones is by its position: the shore value on land and near it', () => {
        expect(maplifyUncertainty('public', grid, ...land)).toEqual({metres: 6000, basis: 'near-shore'});
        expect(maplifyUncertainty('public', grid, ...nearShore)).toEqual({metres: 6000, basis: 'near-shore'});
    });

    test('a point from the public\'s phones in water farther out has the open-water value', () => {
        expect(maplifyUncertainty('public', grid, ...far)).toEqual({metres: 1500, basis: 'open-water'});
    });

    test('a point from the public\'s phones outside the mask, or with no mask, has the wide value', () => {
        expect(maplifyUncertainty('public', grid, ...outside)).toEqual({metres: 6000, basis: 'position-unknown'});
        expect(maplifyUncertainty('public', null, ...far)).toEqual({metres: 6000, basis: 'position-unknown'});
    });

    test('a report filed under no collection is read as the public\'s phones are, by position', () => {
        expect(maplifyUncertainty(null, grid, ...land)).toEqual({metres: 6000, basis: 'no-collection'});
        expect(maplifyUncertainty(null, grid, ...far)).toEqual({metres: 1500, basis: 'no-collection'});
        expect(maplifyUncertainty(null, grid, ...outside)).toEqual({metres: 6000, basis: 'no-collection'});
        expect(maplifyUncertainty(null, null, ...far)).toEqual({metres: 6000, basis: 'no-collection'});
    });

    test('it gives the same value as an iNaturalist cetacean\'s floor for the same point', () => {
        for (const [lon, lat] of [land, nearShore, far])
            expect(maplifyUncertainty('public', grid, lon, lat)!.metres).toBe(inaturalistCetaceanFloorM(grid, lon, lat));
    });
});
