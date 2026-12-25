/** Writing and reading the forecasts file, on made-up cells. */
import { describe, expect, test } from 'vitest';

import {
    forecastAt, forecastsFor, parseForecasts, valueAt, writeForecasts, writeMoment, UNIT,
    type CellChance, type ForecastFile, type Moment,
} from './forecast.ts';

/** A cell of 0.2 km² of water unless said, and its chance. */
const cell = (col: number, row: number, chance: number, waterKm2 = 0.2): CellChance => ({col, row, chance, waterKm2});
/** Chance falling off along a row of cells, summing to one. */
const falling = Array.from({length: 20}, (_, i) => cell(100 + i, 50, 2 ** -(i + 1) / (1 - 2 ** -20)));

const written = (moments: Moment[], horizons: number[]) => writeForecasts({
    model: 'made up', grid: {bbox: [-129, 42, -122, 51.5], cell: [0.00625, 0.004165], cols: 1120, rows: 2281}, full: 0.13, horizons,
    forecasts: [{key: 'report:b', segment: 'a', at: 1000, moments}],
});
const read = (text: string): ForecastFile => parseForecasts(JSON.parse(text))!;

describe('a moment', () => {
    test('keeps the densest cells holding at least 95 in 100 of the chance', () => {
        const {window, cells} = writeMoment(falling);
        // A half, a quarter and so on reach 95 in 100 at the fifth cell.
        expect(window).toEqual([100, 50, 5, 1]);
        const kept = cells.reduce((sum, n) => sum + n * UNIT * 0.2, 0);
        expect(kept).toBeGreaterThanOrEqual(0.95);
        expect(kept).toBeLessThan(0.98);
    });

    test('gives a cell mostly land the value of open water with the same chance per km² of water', () => {
        expect(writeMoment([cell(0, 0, 0.1, 0.02), cell(1, 0, 0.9, 0.18)]).cells).toEqual([50_000, 50_000]);
    });

    test('runs its rows north to south', () => {
        expect(writeMoment([cell(3, 7, 0.6), cell(4, 8, 0.4)])).toEqual({window: [3, 7, 2, 2], cells: [30_000, 0, 0, 20_000]});
    });

    test('of no water is empty', () => {
        expect(writeMoment([])).toEqual({window: [0, 0, 0, 0], cells: []});
    });
});

describe('the file', () => {
    const early = writeMoment([cell(10, 20, 1)]), late = writeMoment([cell(10, 20, 0.5), cell(11, 21, 0.5)]);
    const file = read(written([early, late], [0, 10]));
    const forecast = file.forecasts[0]!;
    const at = (minutes: number) => forecastAt(file, forecast, (1000 + minutes * 60) * 1000);

    test('written and read back gives each value to within the unit', () => {
        const chances = [cell(5, 5, 0.3123), cell(6, 5, 0.6877, 0.137)];
        const back = read(written([writeMoment(chances)], [0]));
        const shade = forecastAt(back, back.forecasts[0]!, 0)!;
        for (const c of chances) expect(Math.abs(valueAt(shade, c.col, c.row) - c.chance / c.waterKm2)).toBeLessThanOrEqual(UNIT);
    });

    test('is the same bytes for the same arguments', () => {
        expect(written([early, late], [0, 10])).toBe(written([early, late], [0, 10]));
    });

    test('is found by its track or its key', () => {
        expect([forecastsFor(file, 'a').length, forecastsFor(file, 'report:b').length, forecastsFor(file, 'c').length]).toEqual([1, 1, 0]);
    });

    test('gives a moment at its horizon, and the blend between two', () => {
        expect(at(0)!.window).toEqual([10, 20, 1, 1]);
        expect(at(10)!.window).toEqual([10, 20, 2, 2]);
        expect(valueAt(at(10)!, 10, 20)).toBeCloseTo(2.5, 4);
        const between = at(4)!;
        expect(between.window).toEqual([10, 20, 2, 2]);
        expect(valueAt(between, 10, 20)).toBeCloseTo(0.6 * 5 + 0.4 * 2.5, 4);
        expect(valueAt(between, 11, 21)).toBeCloseTo(0.4 * 2.5, 4);
    });

    test('gives the first moment before the last report ends, and nothing after the last horizon', () => {
        expect(at(-5)).toEqual(at(0));
        expect(at(10.5)).toBeNull();
    });

    test('of another version, or cut short, is not read', () => {
        const json = JSON.parse(written([early, late], [0, 10]));
        expect(parseForecasts({...json, version: 2})).toBeNull();
        expect(parseForecasts({...json, horizons: [0, 10, 20]})).toBeNull();
        expect(parseForecasts(null)).toBeNull();
    });
});
