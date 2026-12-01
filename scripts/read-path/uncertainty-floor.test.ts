import path from 'node:path';
import { describe, expect, test } from 'vitest';

import { onLandOrWithin } from '../../src/sea-distance.ts';
import { inaturalistCetaceanFloor, maplifyUncertainty, NEAR_LAND_M, NEAR_SHORE_FLOOR_M, NEAR_SHORE_PLACED_M, OPEN_WATER_FLOOR_M, STAFF_PLACED_M } from './uncertainty-floor.ts';
import { seawardOf } from './seaward.ts';
import { loadWaterGrid } from './water-mask.ts';

// The fixture's mask (fixtures/water-mask/), 125.5 to 122 degrees west and 47 to 50.5 north.
// Along 48.45 N: land at -122.914, water within 500 m of it at -122.924, and open water at -123.2.
const dir = path.join(import.meta.dirname, 'fixtures', 'water-mask');
const grid = loadWaterGrid(path.join(dir, 'water-mask.png'), path.join(dir, 'water-mask.json'));

const anywhere = () => true; // stands for a build with water regions, in which every place is in one

describe('the floor on an iNaturalist cetacean\'s accuracy', () => {
    test('a point on land gets the near-shore floor, at the place the animals are put', () => {
        expect(grid.isWater(-122.914, 48.45)).toBe(false);
        expect(inaturalistCetaceanFloor(grid, -122.914, 48.45, null, anywhere)?.metres).toBe(NEAR_SHORE_PLACED_M);
    });

    test('a point in water within 500 m of land gets it too', () => {
        expect(grid.isWater(-122.924, 48.45)).toBe(true);
        expect(inaturalistCetaceanFloor(grid, -122.924, 48.45, null, anywhere)?.metres).toBe(NEAR_SHORE_PLACED_M);
    });

    test('a point in water farther than 500 m from land gets the open-water floor', () => {
        expect(onLandOrWithin(grid, -123.2, 48.45, NEAR_LAND_M)).toBe(false);
        expect(inaturalistCetaceanFloor(grid, -123.2, 48.45, null, anywhere)).toEqual({metres: OPEN_WATER_FLOOR_M});
    });

    test('a point outside the mask has none', () => {
        expect(inaturalistCetaceanFloor(grid, -124.5, 50.9, null, anywhere)).toBeNull();
        expect(inaturalistCetaceanFloor(grid, -126, 48.4, null, anywhere)).toBeNull();
    });

    test('the edge of the mask is not land: a point in water just inside it is not near-shore for that reason', () => {
        // the westernmost column, in open water at 48.4 N
        const lon = grid.spec.bbox[0] + grid.spec.cell[0] * 0.5;
        expect(grid.isWater(lon, 48.4)).toBe(true);
        expect(inaturalistCetaceanFloor(grid, lon, 48.4, null, anywhere)).toEqual({metres: OPEN_WATER_FLOOR_M});
    });

    test('the values are the ones Peter decided on 2026-11-30', () => {
        expect([NEAR_SHORE_FLOOR_M, NEAR_SHORE_PLACED_M, OPEN_WATER_FLOOR_M, NEAR_LAND_M, STAFF_PLACED_M]).toEqual([6000, 3000, 1500, 500, 1500]);
    });
});

describe('a Maplify point\'s uncertainty', () => {
    const land: [number, number] = [-122.914, 48.45], nearShore: [number, number] = [-122.924, 48.45],
          far: [number, number] = [-123.2, 48.45], outside: [number, number] = [-124.5, 50.9],
          // inland, on land with no water within 2 km (a place near Everett): inside the mask, and not placeable
          inland: [number, number] = [-122.288, 47.889];

    test('a point staff placed has the staff value wherever it is, with or without the mask', () => {
        for (const [lon, lat] of [land, nearShore, far, outside, inland])
            expect(maplifyUncertainty('staff', grid, lon, lat, anywhere)).toEqual({metres: 1500, basis: 'staff'});
        expect(maplifyUncertainty('staff', null, ...far, anywhere)).toEqual({metres: 1500, basis: 'staff'});
    });

    test('a point from the public\'s phones on land or near it: the animals are placed seaward, with 3,000 m', () => {
        for (const point of [land, nearShore]) {
            const found = maplifyUncertainty('public', grid, ...point, anywhere);
            expect(found).toMatchObject({metres: 3000, basis: 'near-shore-seaward'});
            expect(grid.isWater(...found.placedAt!)).toBe(true);
            expect(found.placedAt).toEqual(seawardOf(grid, ...point)!.at);
        }
    });

    test('a point on land with no water within 2 km, which cannot be placed, has the shore value at the point', () => {
        expect(grid.contains(...inland)).toBe(true);
        expect(grid.isWater(...inland)).toBe(false);
        expect(maplifyUncertainty('public', grid, ...inland, anywhere)).toEqual({metres: 6000, basis: 'near-shore'});
        expect(maplifyUncertainty(null, grid, ...inland, anywhere)).toEqual({metres: 6000, basis: 'no-collection'});
        expect(inaturalistCetaceanFloor(grid, ...inland, null, anywhere)).toEqual({metres: 6000});
    });

    test('a build with no water regions does not place; nor does a placement that is not in a named water region (a river the mask counts as sea)', () => {
        expect(maplifyUncertainty('public', grid, ...land, null)).toEqual({metres: 6000, basis: 'near-shore'});
        expect(inaturalistCetaceanFloor(grid, ...land, null, null)).toEqual({metres: 6000});
        expect(maplifyUncertainty('public', grid, ...land, () => false)).toEqual({metres: 6000, basis: 'near-shore'});
        expect(inaturalistCetaceanFloor(grid, ...land, null, () => false)).toEqual({metres: 6000});
    });

    test('an animal that is not a cetacean is not placed: the shore value at its point', () => {
        expect(maplifyUncertainty('public', grid, ...land, null)).toEqual({metres: 6000, basis: 'near-shore'});
        expect(maplifyUncertainty(null, grid, ...nearShore, null)).toEqual({metres: 6000, basis: 'no-collection'});
        expect(maplifyUncertainty('public', grid, ...far, null)).toEqual({metres: 1500, basis: 'open-water'});
    });

    test('an iNaturalist point whose stated accuracy is over 3,000 m is not moved; at 3,000 or less it is', () => {
        expect(inaturalistCetaceanFloor(grid, ...land, 3001, anywhere)).toEqual({metres: 6000});
        expect(inaturalistCetaceanFloor(grid, ...land, 15051, anywhere)).toEqual({metres: 6000});
        expect(inaturalistCetaceanFloor(grid, ...land, 3000, anywhere)).toMatchObject({metres: 3000});
        expect(inaturalistCetaceanFloor(grid, ...land, 30, anywhere)!.placedAt).toBeDefined();
        expect(inaturalistCetaceanFloor(grid, ...far, 15051, anywhere)).toEqual({metres: 1500});
    });

    test('a point from the public\'s phones in water farther out has the open-water value, and stays', () => {
        expect(maplifyUncertainty('public', grid, ...far, anywhere)).toEqual({metres: 1500, basis: 'open-water'});
    });

    test('a point from the public\'s phones outside the mask, or with no mask, has the wide value, and stays', () => {
        expect(maplifyUncertainty('public', grid, ...outside, anywhere)).toEqual({metres: 6000, basis: 'position-unknown'});
        expect(maplifyUncertainty('public', null, ...far, anywhere)).toEqual({metres: 6000, basis: 'position-unknown'});
    });

    test('a report filed under no collection is read as the public\'s phones are, by position', () => {
        expect(maplifyUncertainty(null, grid, ...land, anywhere)).toMatchObject({metres: 3000, basis: 'no-collection-seaward'});
        expect(maplifyUncertainty(null, grid, ...far, anywhere)).toEqual({metres: 1500, basis: 'no-collection'});
        expect(maplifyUncertainty(null, grid, ...outside, anywhere)).toEqual({metres: 6000, basis: 'no-collection'});
        expect(maplifyUncertainty(null, null, ...far, anywhere)).toEqual({metres: 6000, basis: 'no-collection'});
    });

    test('it gives the same value and place as an iNaturalist cetacean\'s floor for the same point', () => {
        for (const [lon, lat] of [land, nearShore, far, inland]) {
            const maplify = maplifyUncertainty('public', grid, lon, lat, anywhere), inat = inaturalistCetaceanFloor(grid, lon, lat, null, anywhere)!;
            expect(maplify.metres).toBe(inat.metres);
            expect(maplify.placedAt).toEqual(inat.placedAt);
        }
    });
});
