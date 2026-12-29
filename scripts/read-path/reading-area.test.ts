import { describe, expect, test } from 'vitest';

import { loadWaterGrid } from './water-mask.ts';
import { placeShapes, type OutlineList } from './place-shapes.ts';
import { betweenArea, readingArea, routeArea, routeLines, BETWEEN_MARGIN_KM, MARGIN_KM, ROUTE_MARGIN_KM, type FerryList } from './reading-area.ts';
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

    test('a strip narrower than a cell, between the rows\' centres, claims water along all its length', () => {
        // 9 km long, a fifth of a cell high, lying wholly between two rows' centres
        const row = Math.floor(grid.rowAt(47.80)), top = grid.latOf(row) - 0.0002, bottom = top - grid.spec.cell[1] / 5;
        const strip = placeShapes({features: [{properties: {name: 'Strip'}, geometry: {type: 'Polygon', coordinates: [box(-122.50, bottom, -122.38, top)]}}]}, null);
        const area = readingArea(grid, {name: 'Strip', kind: 'water', lon: -122.44, lat: (top + bottom) / 2}, 'animals', strip)!;
        expect(area.basis).toBe('region');
        expect(area.contains(-122.44, top + 0.018)).toBe(true);  // 2 km north of its middle, 4.5 km from either end
    });

    test('an islet a little less than a cell off an island is joined to it', () => {
        // an island whose eastern edge and an islet whose western edge lie in the same column of cells,
        // 0.6 of a cell apart: their boxes don't meet, but they share a cell
        const [cw] = grid.spec.cell, left = grid.lonOf(Math.floor(grid.colAt(-122.43))) - cw / 2;
        const near: OutlineList = {features: [
            {properties: {name: 'Island', kind: 'island', lon: left - 0.04, lat: 47.43}, geometry: {type: 'Polygon', coordinates: [box(left - 0.09, 47.35, left + 0.2 * cw, 47.51)]}},
            {properties: {name: 'Islet', kind: 'island', lon: left + 0.003, lat: 47.47}, geometry: {type: 'Polygon', coordinates: [box(left + 0.8 * cw, 47.465, left + 0.006, 47.475)]}},
        ]};
        const area = readingArea(grid, {name: 'Island', kind: 'island', lon: left - 0.04, lat: 47.43}, 'animals', placeShapes(regions, near), near)!;
        expect(area.joined).toEqual(['Islet']);
    });

    test('an edge that clips a cell near its corner marks it', () => {
        // In the grid's own columns and rows: an island's edge runs from (c + 0.9, r + 0.8) to
        // (c + 1.2, r + 1.1), clipping cell (c + 1, r) below its corner; an islet lies wholly in that cell.
        const c = Math.floor(grid.colAt(-122.43)), r = Math.floor(grid.rowAt(47.47));
        const at = (fc: number, fr: number) => [grid.spec.bbox[0] + fc * grid.spec.cell[0], grid.spec.bbox[3] - fr * grid.spec.cell[1]];
        const tri = [at(c + 0.9, r + 0.8), at(c + 1.2, r + 1.1), at(c - 20, r + 20), at(c + 0.9, r + 0.8)];
        const islet = [at(c + 1.6, r + 0.1), at(c + 1.9, r + 0.1), at(c + 1.9, r + 0.3), at(c + 1.6, r + 0.3), at(c + 1.6, r + 0.1)];
        const [lon, lat] = at(c - 6, r + 7);
        const near: OutlineList = {features: [
            {properties: {name: 'Island', kind: 'island', lon: lon!, lat: lat!}, geometry: {type: 'Polygon', coordinates: [tri]}},
            {properties: {name: 'Islet', kind: 'island', lon: at(c + 1.75, r + 0.2)[0]!, lat: at(c + 1.75, r + 0.2)[1]!}, geometry: {type: 'Polygon', coordinates: [islet]}},
        ]};
        const area = readingArea(grid, {name: 'Island', kind: 'island', lon: lon!, lat: lat!}, 'animals', placeShapes(regions, near), near)!;
        expect(area.joined).toEqual(['Islet']);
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

    test('"between" two places claims the water across the gap, not round either place', () => {
        // two points about 9 km apart across Puget Sound, off Kingston and off Edmonds
        const a = {name: 'West', kind: 'point', lon: -122.50, lat: 47.80}, b = {name: 'East', kind: 'point', lon: -122.38, lat: 47.80};
        const area = betweenArea(grid, a, b, shapeOf)!;
        expect(area.basis).toBe('between');
        expect(area.between).toEqual(['West', 'East']);
        expect(area.marginKm).toBe(BETWEEN_MARGIN_KM);
        expect(area.contains(-122.44, 47.80)).toBe(true);    // the middle
        expect(area.contains(-122.44, 47.8135)).toBe(true);  // 1.5 km north of it: 0.5 km longer than the gap
        expect(area.contains(-122.44, 47.827)).toBe(false);  // 3 km north of it: 1.8 km longer
        // the middle is 4.5 km from each, beyond a point's own margin, so neither alone claims it
        expect(readingArea(grid, a, 'animals', shapeOf)!.contains(-122.44, 47.80)).toBe(false);
        expect(readingArea(grid, b, 'animals', shapeOf)!.contains(-122.44, 47.80)).toBe(false);
    });

    test('"between" a place with no margin and another claims nothing', () => {
        const a = {name: 'Point No Point', kind: 'point', lon: -122.527, lat: 47.912};
        expect(betweenArea(grid, a, {name: 'Somewhere', lon: -122.5, lat: 47.95}, shapeOf)).toBeNull();
        expect(betweenArea(grid, a, {name: 'Off the grid', kind: 'point', lon: -130, lat: 47.9}, shapeOf)).toBeNull();
        // a shape that marks no cell
        const empty = () => ({name: 'Empty', geometry: {type: 'MultiPolygon' as const, coordinates: []}, edge: null as never});
        expect(betweenArea(grid, {name: 'Empty', kind: 'water', lon: -122.45, lat: 47.80}, a, empty)).toBeNull();
    });

    test("a town claims the water within the waterfront's margin of its waterfront, not round its inland point", () => {
        // Edmonds's waterfront as a band about 100 m wide across the shore, its town point 1.3 km inland
        const waterfronts: OutlineList = {features: [...outlines.features,
            {properties: {name: 'Edmonds', kind: 'waterfront', lon: -122.37, lat: 47.81}, geometry: {type: 'Polygon', coordinates: [box(-122.3897, 47.795, -122.3884, 47.83)]}}]};
        const withWaterfronts = placeShapes(regions, waterfronts);
        const area = readingArea(grid, {name: 'Edmonds', kind: 'town', lon: -122.372, lat: 47.811}, 'animals', withWaterfronts, waterfronts)!;
        expect(area.basis).toBe('outline');
        expect(area.shape).toBe('Edmonds');
        expect(area.marginKm).toBe(MARGIN_KM.waterfront);
        expect(area.contains(-122.409, 47.81)).toBe(true);   // 1.5 km off the waterfront
        expect(area.contains(-122.429, 47.81)).toBe(false);  // 3 km off
        // a neighbour whose point lies on Edmonds's waterfront doesn't take it: it keeps its point
        const neighbour = readingArea(grid, {name: 'Shoreside', kind: 'village', lon: -122.389, lat: 47.80}, 'animals', withWaterfronts, waterfronts)!;
        expect(neighbour.basis).toBe('point');
        expect(neighbour.marginKm).toBe(MARGIN_KM.village);
        // a neighbourhood has no margin of its own, so it claims an area only by its waterfront
        const magnolia: OutlineList = {features: [...waterfronts.features,
            {properties: {name: 'Magnolia', kind: 'waterfront', lon: -122.40, lat: 47.86}, geometry: {type: 'Polygon', coordinates: [box(-122.3897, 47.85, -122.3884, 47.87)]}}]};
        const withMagnolia = placeShapes(regions, magnolia);
        expect(readingArea(grid, {name: 'Magnolia', kind: 'neighbourhood', lon: -122.40, lat: 47.86}, 'animals', withMagnolia, magnolia)!.marginKm).toBe(MARGIN_KM.waterfront);
        expect(readingArea(grid, {name: 'Magnolia', kind: 'neighbourhood', lon: -122.40, lat: 47.86}, 'animals', withWaterfronts, waterfronts)).toBeNull();
        // nor does a town of the same name far off
        expect(readingArea(grid, {name: 'Edmonds', kind: 'town', lon: -122.37, lat: 47.90}, 'animals', withWaterfronts, waterfronts)!.basis).toBe('point');
    });

    test('a ferry crossing claims the water along its route as mapped, not the straight line between its ends', () => {
        // an L-shaped route in mid Puget Sound: north, then east
        const area = routeArea(grid, {route: 'Somewhere', lines: [[[-122.46, 47.76], [-122.46, 47.84], [-122.42, 47.84]]]})!;
        expect(area.basis).toBe('route');
        expect(area.marginKm).toBe(ROUTE_MARGIN_KM);
        expect(area.contains(-122.4533, 47.80)).toBe(true);   // 0.5 km east of the first leg
        expect(area.contains(-122.44, 47.8467)).toBe(true);   // 0.7 km north of the second leg
        expect(area.contains(-122.44, 47.80)).toBe(false);    // on the straight line from end to end, 1.5 km from either leg
        expect(routeArea(grid, {route: 'None', lines: []})).toBeNull();
    });

    test("a route's lines are the list's routes between its terminals", () => {
        const line = (name: string, terminals: [string, string] | null, coordinates: number[][]) =>
            ({properties: {name, terminals}, geometry: {type: 'LineString' as const, coordinates}});
        const list: FerryList = {features: [
            line('Fauntleroy - Vashon Island Ferry', ['Vashon Island', 'Fauntleroy'], [[-122.46, 47.51], [-122.40, 47.52]]),
            line('Fauntleroy - Southworth Ferry', ['Southworth', 'Fauntleroy'], [[-122.50, 47.51], [-122.40, 47.52]]),
            {properties: {name: 'Vashon Island - Southworth Ferry', terminals: ['Southworth', 'Vashon Island']}, geometry: {type: 'MultiLineString', coordinates: [[[-122.50, 47.51], [-122.48, 47.51]], [[-122.48, 47.51], [-122.46, 47.51]]]}},
            line('Vashon Island Water Taxi', ['Vashon Island', 'Seattle'], [[-122.46, 47.51], [-122.34, 47.60]]),
            line('Herron Island Ferry', null, [[-122.83, 47.26], [-122.82, 47.26]]),
        ]};
        expect(routeLines(list, ['Fauntleroy', 'Vashon Island', 'Southworth'])).toHaveLength(4);
        expect(routeLines(list, ['Seattle', 'Bremerton'])).toEqual([]);
    });
});
