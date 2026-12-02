import { describe, expect, test } from 'vitest';

import { loadWaterGrid } from './water-mask.ts';
import { placeShapes, type OutlineList } from './place-shapes.ts';
import { readingArea, MARGIN_KM } from './reading-area.ts';
import type { RegionList } from './water-regions.ts';

const fixture = (name: string) => new URL(`fixtures/water-mask/${name}`, import.meta.url).pathname;
const grid = loadWaterGrid(fixture('water-mask.png'), fixture('water-mask.json'));

const box = (w: number, s: number, e: number, n: number) => [[w, s], [e, s], [e, n], [w, n], [w, s]];

// Vashon, roughly, as a box of land; and a small island touching its southeastern corner, as Maury does
const outlines: OutlineList = {features: [
    {properties: {name: 'Vashon Island', kind: 'island', lon: -122.46, lat: 47.43}, geometry: {type: 'Polygon', coordinates: [box(-122.52, 47.35, -122.43, 47.51)]}},
    {properties: {name: 'Maury Island', kind: 'island', lon: -122.415, lat: 47.37}, geometry: {type: 'Polygon', coordinates: [box(-122.432, 47.355, -122.40, 47.385)]}},
]};
// a stretch of Puget Sound between Edmonds and Kingston, as a region
const regions: RegionList = {features: [
    {properties: {name: 'Puget Sound (Edmonds)', base: 'Edmonds Reach'}, geometry: {type: 'Polygon', coordinates: [box(-122.47, 47.78, -122.42, 47.83)]}},
]};
const shapeOf = placeShapes(regions, outlines);

describe('readingArea', () => {
    test('a headland claims the water within its margin of its point, not the land', () => {
        const area = readingArea(grid, {name: 'Point No Point', kind: 'point', lon: -122.527, lat: 47.912}, 'animals', shapeOf)!;
        expect(area.basis).toBe('point');
        expect(area.marginKm).toBe(MARGIN_KM.point);
        expect(area.contains(-122.50, 47.915)).toBe(true);   // 2 km offshore
        expect(area.contains(-122.56, 47.905)).toBe(false);  // Hansville, inland
        expect(area.contains(-122.47, 47.95)).toBe(false);   // 6 km off
    });

    test('the margin is measured in a straight line, not cell by cell', () => {
        // a town (margin 6.1 km) in mid Puget Sound, and points 5.9 and 6.3 km off on a bearing of
        // 22.5 degrees, where stepping across or diagonally between cells overstates by about 8%
        const area = readingArea(grid, {name: 'Midsound', kind: 'town', lon: -122.45, lat: 47.80}, 'animals', shapeOf)!;
        expect(area.marginKm).toBe(6.1);
        expect(area.contains(-122.4198, 47.8493)).toBe(true);
        expect(area.contains(-122.4178, 47.8526)).toBe(false);
    });

    test('only a place named as where the animals were claims an area', () => {
        const place = {name: 'Point No Point', kind: 'point', lon: -122.527, lat: 47.912};
        for (const role of ['destination', 'origin', 'observer', 'offset', 'extent'] as const)
            expect(readingArea(grid, place, role, shapeOf)).toBeNull();
        expect(readingArea(grid, {name: 'Somewhere', lon: -122.5, lat: 47.9}, 'animals', shapeOf)).toBeNull();
        expect(readingArea(grid, {name: 'Off the grid', kind: 'point', lon: -130, lat: 47.9}, 'animals', shapeOf)).toBeNull();
    });

    test('an island claims the water round its outline and the islands joined to it, never its land', () => {
        const area = readingArea(grid, {name: 'Vashon Island', kind: 'island', lon: -122.46, lat: 47.43}, 'animals', shapeOf, outlines)!;
        expect(area.basis).toBe('outline');
        expect(area.shape).toBe('Vashon Island');
        expect(area.joined).toEqual(['Maury Island']);
        expect(area.contains(-122.46, 47.43)).toBe(false);   // the island's middle is land
        expect(area.contains(-122.405, 47.43)).toBe(true);   // East Passage, 2 km off
        expect(area.contains(-122.36, 47.43)).toBe(false);   // 5 km off
        // 1.9 km east of Maury and 4.1 km from Vashon: the margin runs round the joined island too
        expect(area.contains(-122.375, 47.37)).toBe(true);
    });

    test('a smaller island claims itself, not the larger one it touches', () => {
        const area = readingArea(grid, {name: 'Maury Island', kind: 'island', lon: -122.415, lat: 47.37}, 'animals', shapeOf, outlines)!;
        expect(area.joined).toEqual([]);
        expect(area.contains(-122.405, 47.43)).toBe(false);  // off Vashon, 5 km north of Maury
    });

    test('a water claims its region and its margin beyond, on water', () => {
        const area = readingArea(grid, {name: 'Edmonds Reach', kind: 'water', lon: -122.45, lat: 47.80}, 'animals', shapeOf)!;
        expect(area.basis).toBe('region');
        expect(area.shape).toBe('Puget Sound (Edmonds)');
        expect(area.contains(-122.45, 47.80)).toBe(true);
        expect(area.contains(-122.45, 47.85)).toBe(true);    // 2.2 km north of the region
        expect(area.contains(-122.45, 47.87)).toBe(false);   // 4.5 km north
    });

    test('its geometry covers exactly its cells', () => {
        const area = readingArea(grid, {name: 'Point No Point', kind: 'point', lon: -122.527, lat: 47.912}, 'animals', shapeOf)!;
        const [cw, ch] = grid.spec.cell;
        const cells = area.toGeometry().coordinates.reduce((sum, [ring]) => {
            const [x0, y0] = ring![0]!, [x1, y1] = ring![2]!;
            return sum + Math.round((x1! - x0!) / cw) * Math.round((y0! - y1!) / ch);
        }, 0);
        expect(cells).toBe(area.size);
        expect(area.size).toBeGreaterThan(0);
    });
});
