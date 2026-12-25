/** The published model on the fixed grid: on made-up water, and at the Salish Sea's narrow passes. */
import { describe, expect, test } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { loadWaterGrid } from '../scripts/read-path/water-mask.ts';
import { forecastCells, forecastGridOf, toWater, waterKm2Of, BLOCK } from './forecast-model.ts';
import { writeForecasts, writeMoment } from './forecast.ts';
import type { Head } from './forecast-head.ts';
import { WaterGrid, type LonLat } from './sea-distance.ts';
import type { Occurrence } from './types.ts';

/** 100 by 100 mask cells, land west of column 53 but for column 2. */
function shore(): WaterGrid {
    const size = 100, stride = Math.ceil(size / 8);
    const bits = new Uint8Array(stride * size);
    for (let row = 0; row < size; row++)
        for (let col = 0; col < size; col++)
            if (col >= 53 || col === 2) bits[row * stride + (col >> 3)]! |= 0x80 >> (col & 7);
    return new WaterGrid(bits, {bbox: [-123, 48, -122.9, 48.1], width: size, height: size, cell: [0.001, 0.001]});
}

const report = ([lon, lat]: LonLat) => ({id: 'a', observed_at_ms: 0, accuracy: 1500, location: {lon, lat}}) as unknown as Occurrence;
const headAt = (grid: WaterGrid, at: LonLat): Head => ({earlier: [report(at)], speedKmph: 6.8, lastPoint: toWater(grid, at)!});

test('the fixed grid makes one cell of every block of five by five mask cells', () => {
    const grid = forecastGridOf(shore());
    expect([grid.cols, grid.rows, grid.cell[0]]).toEqual([20, 20, 0.005]);
});

describe('the model on the fixed grid', () => {
    const water = shore();
    const head = headAt(water, [-122.93, 48.05]);
    // A bell curve so wide as to be level: every place on the water is as likely as any other.
    const level = forecastCells(water, head, 30 * 60_000, {wander: 1, persistMin: 60, widen: 1000}).cells;

    test('puts all its chance on water', () => {
        expect(level.reduce((sum, c) => sum + c.chance, 0)).toBeCloseTo(1, 10);
        expect(level.every(c => c.waterKm2 > 0)).toBe(true);
    });

    test('gives a cell that is mostly land the same value as open water', () => {
        // Column 10 of the grid holds mask columns 50 to 54, of which only 53 and 54 are water.
        const perKm2 = (col: number) => {
            const cell = level.find(c => c.col === col && c.row === 10)!;
            return cell.chance / cell.waterKm2;
        };
        expect(waterKm2Of(water, 10, 10) / waterKm2Of(water, 12, 10)).toBeCloseTo(2 / BLOCK);
        expect(perKm2(10) / perKm2(12)).toBeCloseTo(1, 4);
    });

    test('the same inputs give the same bytes', () => {
        const written = () => writeForecasts({
            model: 'm', grid: forecastGridOf(water), full: 0.13, horizons: [0],
            forecasts: [{key: 'k', at: 0, moments: [writeMoment(forecastCells(water, head, 600_000, {wander: 1, persistMin: 60}).cells)]}],
        });
        expect(written()).toBe(written());
    });
});

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** The mask's cut that is checked in, and the whole mask where the forecast scoring has fetched it. */
const masks = [
    ['the checked-in cut of the mask', '../scripts/read-path/fixtures/water-mask/water-mask'],
    ['the whole mask, where fetched', '../node_modules/.cache/forecast/water-mask'],
] as const;

describe.each(masks)('narrow passes in %s', (_, stem) => {
    const fetched = existsSync(at(`${stem}.png`));
    const load = () => loadWaterGrid(at(`${stem}.png`), at(`${stem}.json`));
    let grid: WaterGrid;

    test.skipIf(!fetched).each([
        ['Deception Pass', [-122.645, 48.406]],
        ['Dodd Narrows', [-123.817, 49.135]],
        ['Pole Pass', [-122.988, 48.601]],
        ['Mosquito Pass', [-123.174, 48.590]],
        ['the Swinomish Channel, at La Conner', [-122.497, 48.3925]],
    ] as [string, LonLat][])('%s has a grid cell with water', (_name, [lon, lat]) => {
        grid ??= load();
        expect(grid.isWater(lon, lat)).toBe(true);
        expect(waterKm2Of(grid, Math.floor(grid.colAt(lon) / BLOCK), Math.floor(grid.rowAt(lat) / BLOCK))).toBeGreaterThan(0);
    });

    test.skipIf(!fetched)('a forecast from just west of Deception Pass puts chance east of it', () => {
        grid ??= load();
        const {cells} = forecastCells(grid, headAt(grid, [-122.66, 48.407]), 60 * 60_000, {wander: 1, persistMin: 60});
        const {bbox, cell} = forecastGridOf(grid);
        const east = cells.filter(c => bbox[0] + c.col * cell[0] > -122.63 && bbox[3] - c.row * cell[1] < 48.42);
        expect(east.reduce((sum, c) => sum + c.chance, 0)).toBeGreaterThan(0.01);
    });
});
