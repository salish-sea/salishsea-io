/** The shade's picture (shade.ts), from made-up forecasts files and "Now" lines. */
import { describe, expect, test } from 'vitest';
import { FORECAST_VERSION, UNIT, type Forecast, type ForecastFile, type Window } from './forecast.ts';
import type { NowLine } from './now-list.ts';
import { FADE_MINUTES, SHADE_OPACITY, shadePicture, shadePixels, strengthOf, type ShadePicture } from './shade.ts';

const NOW = Date.parse('2026-12-22T15:30:00-08:00');
const MINUTE = 60_000;
const HORIZONS = [0, 30, 60, 90];
const FULL = 0.1;

const GRID = {bbox: [-124, 47, -122, 49], cell: [0.01, 0.01], cols: 200, rows: 200} as ForecastFile['grid'];

/** A forecast reported `ago` minutes before NOW, holding the same cells at every horizon unless `later` says. */
function forecast(segment: string, {window, values}: {window: Window, values: number[]}, ago = 0, later?: number[][]): Forecast {
  const cells = (v: number[]) => v.map(n => Math.round(n / UNIT));
  return {key: `report:${segment}`, segment, at: (NOW - ago * MINUTE) / 1000,
    moments: HORIZONS.map((_, i) => ({window, cells: cells(later?.[i] ?? values)}))};
}
const oneCell = (col: number, row: number, value = FULL) => ({window: [col, row, 1, 1] as Window, values: [value]});

const file = (forecasts: Forecast[], over: Partial<ForecastFile> = {}): ForecastFile =>
  ({version: FORECAST_VERSION, model: 'made up', grid: GRID, unit: UNIT, full: FULL, holds: 0.95, horizons: HORIZONS, forecasts, ...over});

/** A "Now" line that stands for `segmentOrKey` and leaves the list `goneIn` minutes from NOW. */
const line = (segmentOrKey: string, goneIn = 60, over: Partial<NowLine> = {}) =>
  ({segmentOrKey, goneAtMs: NOW + goneIn * MINUTE, ...over}) as NowLine;

const draw = (forecasts: Forecast[], lines: NowLine[], nowMs = NOW, linked = false) => shadePicture(file(forecasts), lines, nowMs, linked);

/** The alpha, 0 to 1, of the pixel over the centre of a grid cell. */
function opacityAt(picture: ShadePicture, col: number, row: number): number {
  const [[west, north], [east], [, south]] = picture.coordinates;
  const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const lon = GRID.bbox[0] + (col + 0.5) * GRID.cell[0], lat = GRID.bbox[3] - (row + 0.5) * GRID.cell[1];
  const x = Math.floor((lon - west) / (east - west) * picture.width);
  const y = Math.floor((merc(north) - merc(lat)) / (merc(north) - merc(south)) * picture.height);
  if (x < 0 || y < 0 || x >= picture.width || y >= picture.height) return 0;
  return picture.opacity[y * picture.width + x]! / 255;
}

describe('shadePicture', () => {
  test('is in the colour it is given, with a clear cell all round, its corners at the cells\' outer edges', () => {
    const picture = draw([forecast('a', oneCell(10, 20))], [line('a')])!;
    const [topLeft, topRight, bottomRight, bottomLeft] = picture.coordinates;
    // Columns 9 to 11 and rows 19 to 21: the cell and one each side.
    for (const [corner, expected] of [[topLeft, [-123.91, 48.81]], [topRight, [-123.88, 48.81]], [bottomRight, [-123.88, 48.78]], [bottomLeft, [-123.91, 48.78]]] as const) {
      expect(corner[0]).toBeCloseTo(expected[0], 9);
      expect(corner[1]).toBeCloseTo(expected[1], 9);
    }
    expect([picture.width, picture.height]).toEqual([3, 3]);
    const middle = (Math.floor(picture.height / 2) * 3 + 1) * 4;
    expect([...shadePixels(picture, [1, 2, 3]).slice(middle, middle + 4)]).toEqual([1, 2, 3, Math.round(SHADE_OPACITY * 255)]);
    for (let y = 0; y < picture.height; y++)
      for (let x = 0; x < 3; x++)
        if (x !== 1 || y !== 1)
          expect(picture.opacity[y * 3 + x]).toBe(0);
  });

  test('places each row by its latitude, which the map stretches by more the further north', () => {
    // Two cells at the north and south ends of two degrees of latitude.
    const picture = draw([forecast('a', oneCell(10, 0)), forecast('b', oneCell(10, 199))], [line('a'), line('b')])!;
    const [[, north], , [, south]] = picture.coordinates;
    const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
    for (let y = 0; y < picture.height; y++) {
      const lat = (2 * Math.atan(Math.exp(merc(north) - (y + 0.5) / picture.height * (merc(north) - merc(south)))) - Math.PI / 2) * 180 / Math.PI;
      const row = Math.floor((GRID.bbox[3] - lat) / GRID.cell[1]);
      expect(picture.opacity[y * picture.width + 1]! > 0, `pixel row ${y}, grid row ${row}`).toBe(row === 0 || row === 199);
    }
    // No grid row is skipped: there are at least as many pixel rows as cell rows.
    expect(picture.height).toBeGreaterThanOrEqual(202);
    // Halfway up in degrees is below halfway up on the map, by about 0.7 of a cell.
    const middle = draw([forecast('a', oneCell(10, 0)), forecast('m', oneCell(10, 100)), forecast('b', oneCell(10, 199))], [line('a'), line('m'), line('b')])!;
    expect(opacityAt(middle, 10, 100)).toBeGreaterThan(0);
    expect(opacityAt(middle, 10, 102)).toBe(0);
    expect(opacityAt(middle, 10, 98)).toBe(0);
  });

  test('takes strength as the square root of the value over "full", at most one', () => {
    const picture = draw([forecast('a', {window: [10, 20, 3, 1], values: [FULL / 4, FULL, FULL * 3]})], [line('a')])!;
    expect(opacityAt(picture, 10, 20)).toBeCloseTo(SHADE_OPACITY / 2, 2);
    expect(opacityAt(picture, 11, 20)).toBeCloseTo(SHADE_OPACITY, 2);
    expect(opacityAt(picture, 12, 20)).toBeCloseTo(SHADE_OPACITY, 2);
    expect(strengthOf(0)).toBe(0);
  });

  test('draws the stronger where two overlap, not their sum', () => {
    const picture = draw([forecast('a', oneCell(10, 20, FULL / 4)), forecast('b', oneCell(10, 20, FULL / 9))], [line('a'), line('b')])!;
    expect(opacityAt(picture, 10, 20)).toBeCloseTo(SHADE_OPACITY / 2, 2);
  });

  test('draws each branch of a forked track', () => {
    const branch = (id: string, col: number) => ({...forecast('a', oneCell(col, 20)), key: `report:${id}`});
    const picture = draw([branch('x', 10), branch('y', 30)], [line('a')])!;
    expect([opacityAt(picture, 10, 20) > 0, opacityAt(picture, 30, 20) > 0]).toEqual([true, true]);
  });

  test('a hydrophone\'s line draws the forecast filed under its key', () => {
    const {segment: _, ...heard} = forecast('a', oneCell(10, 20));
    expect(draw([{...heard, key: 'hydrophone:lab:SSA:0000900'}], [line('hydrophone:lab:SSA:0000900')])).not.toBeNull();
  });

  test('draws nothing for a group the list does not name, or a line the file has nothing for', () => {
    expect(draw([forecast('a', oneCell(10, 20))], [])).toBeNull();
    expect(draw([forecast('a', oneCell(10, 20))], [line('b')])).toBeNull();
    expect(shadePicture(null, [line('a')], NOW, false)).toBeNull();
  });

  test('weakens a line\'s shade to nothing over its last minutes in the list', () => {
    const at = (goneIn: number) => {
      const picture = draw([forecast('a', oneCell(10, 20))], [line('a', goneIn)]);
      return picture ? opacityAt(picture, 10, 20) : 0;
    };
    expect(at(FADE_MINUTES + 5)).toBeCloseTo(SHADE_OPACITY, 2);
    expect(at(FADE_MINUTES)).toBeCloseTo(SHADE_OPACITY, 2);
    expect(at(FADE_MINUTES / 2)).toBeCloseTo(SHADE_OPACITY / 2, 2);
    expect(at(0)).toBe(0);
  });

  test('draws none of a segment\'s forecasts while the page has a report later than every one of them', () => {
    const forecasts = [forecast('a', oneCell(10, 20), 20), {...forecast('a', oneCell(30, 20), 10), key: 'report:other'}];
    const reported = (ago: number) => draw(forecasts, [line('a', 60, {reportedToMs: NOW - ago * MINUTE})]);
    expect(reported(5)).toBeNull();
    // As new as the newest branch: the file is not behind, and both branches are drawn.
    const picture = reported(10)!;
    expect([opacityAt(picture, 10, 20) > 0, opacityAt(picture, 30, 20) > 0]).toEqual([true, true]);
  });

  test('follows the forecast between its horizons, and draws nothing after the last', () => {
    const fading = forecast('a', oneCell(10, 20), 0, [[FULL], [0], [0], [FULL]]);
    const picture = draw([fading], [line('a', 200)], NOW + 15 * MINUTE)!;
    expect(opacityAt(picture, 10, 20)).toBeCloseTo(SHADE_OPACITY * Math.SQRT1_2, 2);
    expect(draw([fading], [line('a', 200)], NOW + 90 * MINUTE)).not.toBeNull();
    expect(draw([fading], [line('a', 200)], NOW + 91 * MINUTE)).toBeNull();
  });

  test('draws the first moment on a clock behind the report, as a slow device\'s is', () => {
    const fading = forecast('a', oneCell(10, 20), 0, [[FULL], [0], [0], [0]]);
    expect(opacityAt(draw([fading], [line('a')], NOW - 5 * MINUTE)!, 10, 20)).toBeCloseTo(SHADE_OPACITY, 2);
  });

  test('draws nothing on a clock a link asks for', () => {
    expect(draw([forecast('a', oneCell(10, 20))], [line('a')], NOW, true)).toBeNull();
  });
});
