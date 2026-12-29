/** Writing and reading the forecasts file, on made-up cells. */
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

import {
    blend, forecastAt, forecastsFor, parseForecasts, shadeOf, valueAt, writeForecasts, writeMoment, UNIT,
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

    test('leaves out of its window a kept cell that rounds to no units', () => {
        // The second cell is needed to reach 95 in 100, and its chance is spread too thin to write.
        expect(writeMoment([cell(0, 0, 0.9), cell(10, 10, 0.1, 10_000)])).toEqual({window: [0, 0, 1, 1], cells: [45_000]});
    });

    test('takes its cells densest first, not those with the most chance', () => {
        // By chance alone the first two come to 0.8 and the third, denser than the second, ends
        // the count at a value that would leave the first out.
        const {window} = writeMoment([cell(0, 0, 0.5, 1), cell(1, 0, 0.3, 0.003), cell(2, 0, 0.2, 0.02)]);
        expect(window).toEqual([0, 0, 3, 1]);
    });

    test('keeps or leaves out equally dense cells together, however their sums were rounded', () => {
        // Nine tenths on one cell, and a tenth even over ten, of which half would reach 95 in 100.
        const even = Array.from({length: 10}, (_, i) => cell(i, 1, 0.01 * (1 + (i % 3 - 1) * 1e-14)));
        expect(writeMoment([cell(0, 0, 0.9), ...even])).toEqual({
            window: [0, 0, 10, 2], cells: [45_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...Array(10).fill(500)],
        });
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

    test('gives each count the unit the file names', () => {
        const coarser = {...file, unit: UNIT * 10};
        expect(valueAt(forecastAt(coarser, forecast, 0)!, 10, 20)).toBeCloseTo(50, 3);
    });

    test('is the same bytes however its objects’ keys are ordered', () => {
        const shuffled = writeForecasts({
            horizons: [0], full: 0.13, model: 'made up',
            grid: {rows: 2281, cols: 1120, cell: [0.00625, 0.004165], bbox: [-129, 42, -122, 51.5]},
            forecasts: [{moments: [{cells: early.cells, window: early.window}], at: 1000, segment: 'a', key: 'report:b'}],
        });
        expect(shuffled).toBe(written([early], [0]));
    });

    test('of another version, or cut short, is not read', () => {
        const json = JSON.parse(written([early, late], [0, 10]));
        expect(parseForecasts({...json, version: 2})).toBeNull();
        expect(parseForecasts({...json, horizons: [0, 10, 20]})).toBeNull();
        expect(parseForecasts(null)).toBeNull();
    });
});

describe('a file this module cannot read is refused, and never throws', () => {
    const good = () => JSON.parse(written([writeMoment([cell(10, 20, 1)]), writeMoment([cell(11, 20, 1)])], [0, 10]));
    const withForecast = (fields: object) => (file: any) => ({...file, forecasts: [{...file.forecasts[0], ...fields}]});
    const withMoment = (moment: unknown) => (file: any) => withForecast({moments: [moment, file.forecasts[0].moments[1]]})(file);
    const withGrid = (fields: object) => (file: any) => ({...file, grid: {...file.grid, ...fields}});

    test('the file the others are made from is read', () => {
        expect(parseForecasts(good())).not.toBeNull();
    });

    test('an empty moment, and one in the far corner, are read', () => {
        expect(parseForecasts(withMoment(writeMoment([]))(good()))).not.toBeNull();
        expect(parseForecasts(withMoment({window: [1119, 2280, 1, 1], cells: [1]})(good()))).not.toBeNull();
    });

    test.each<[string, (file: any) => unknown]>([
        ['no horizons, and forecasts of no moments', f => ({...withForecast({moments: []})(f), horizons: []})],
        ['horizons as strings', f => ({...f, horizons: ['0', '10']})],
        ['horizons out of order', f => ({...f, horizons: [10, 0]})],
        ['a horizon twice', f => ({...f, horizons: [10, 10]})],
        ['fewer moments than horizons', f => ({...f, horizons: [0, 10, 20]})],
        ['a unit that is not a number', f => ({...f, unit: '0.0001'})],
        ['no full strength', f => ({...f, full: undefined})],
        ['forecasts that are not a list', f => ({...f, forecasts: {}})],
        ['a forecast that is null', f => ({...f, forecasts: [null]})],
        ['a forecast with no time', withForecast({at: undefined})],
        ['a forecast with no key', withForecast({key: undefined})],
        ['a segment that is a number', withForecast({segment: 1})],
        ['moments that are not a list', withForecast({moments: 'ab'})],
        ['a moment that is null', withMoment(null)],
        ['a moment with no window', withMoment({cells: []})],
        ['a window of three numbers', withMoment({window: [0, 0, 0], cells: []})],
        ['a window at a negative column', withMoment({window: [-1, 0, 1, 1], cells: [1]})],
        ['a window of part of a cell', withMoment({window: [0, 0, 0.5, 2], cells: [1]})],
        ['a window of negative sides', withMoment({window: [0, 0, -1, -1], cells: [1]})],
        ['a window west of the grid', withMoment({window: [-1, 20, 2, 1], cells: [1, 1]})],
        ['a window north of the grid', withMoment({window: [10, -1, 1, 2], cells: [1, 1]})],
        ['a window starting past its east edge', withMoment({window: [1120, 20, 1, 1], cells: [1]})],
        ['a window running past its east edge', withMoment({window: [1119, 20, 2, 1], cells: [1, 1]})],
        ['a window starting past its south edge', withMoment({window: [10, 2281, 1, 1], cells: [1]})],
        ['a window running past its south edge', withMoment({window: [10, 2280, 1, 2], cells: [1, 1]})],
        ['an empty window off the grid', withMoment({window: [1120, 0, 0, 0], cells: []})],
        ['fewer cells than the window holds', withMoment({window: [0, 0, 2, 1], cells: [1]})],
        ['cells as strings', withMoment({window: [0, 0, 1, 1], cells: ['1']})],
        ['a negative cell', withMoment({window: [0, 0, 1, 1], cells: [-1]})],
        ['a cell of part of a unit', withMoment({window: [0, 0, 1, 1], cells: [1.5]})],
        ['a grid that is a string', f => ({...f, grid: 'grid'})],
        ['a grid with a short box', withGrid({bbox: [0, 0, 1]})],
        ['a grid with cells of no size', withGrid({cell: [0, 0.004]})],
        ['a grid with no count of columns', withGrid({cols: undefined})],
    ])('%s', (_, spoil) => {
        expect(parseForecasts(spoil(good()))).toBeNull();
    });

    test.each([undefined, null, 3, 'file', []])('%j', json => {
        expect(parseForecasts(json)).toBeNull();
    });
});

describe('blending two shades', () => {
    const one = (col: number, row: number, perKm2: number) => shadeOf([{col, row, perKm2}]);

    test('covers both windows, whichever reaches farther west or north', () => {
        const both = blend(one(5, 5, 2), one(3, 4, 4), 0.25);
        expect(both.window).toEqual([3, 4, 3, 2]);
        expect([valueAt(both, 5, 5), valueAt(both, 3, 4)]).toEqual([1.5, 1]);
    });

    test('takes an empty side as nothing anywhere, adding no cells to the window', () => {
        const none = shadeOf([]);
        for (const [a, b] of [[none, one(5, 5, 2)], [one(5, 5, 2), none]] as const) {
            const half = blend(a, b, 0.5);
            expect(half.window).toEqual([5, 5, 1, 1]);
            expect(valueAt(half, 5, 5)).toBe(1);
        }
        expect(blend(none, none, 0.5)).toEqual(none);
    });
});

// The browser loads forecast.ts, so it must not pull in the model or the water mask. With no
// import at all, it cannot.
test('forecast.ts imports nothing', () => {
    const source = readFileSync(new URL('forecast.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/^\s*import\b|\bimport\s*\(|^\s*export\b[^;=(]*\bfrom\s*['"]/m);
});
