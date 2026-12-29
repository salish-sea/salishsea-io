/**
 * The forecasts file (decision 149): for each group, the chance per square kilometre of being
 * on the water of each cell of a fixed grid, at a list of times after the group's last report.
 * This module is what the build writes it with and what the browser reads it with, so it holds
 * no model: the model is src/forecast-model.ts, which the browser never imports.
 */

export const FORECAST_VERSION = 1;
/** One count in a moment's `cells` is this much chance per square kilometre. */
export const UNIT = 0.0001;
/** A moment keeps the densest cells holding this share of the chance. */
export const HOLDS = 0.95;
/**
 * Cells whose chance per km² differs by no more than this fraction count as equally dense: an even
 * spread's cells differ only in how their sums were rounded.
 */
export const EQUALLY_DENSE = 1e-9;

export type ForecastGrid = {
    /** West, south, east, north, in degrees; rows run north to south, columns west to east. */
    bbox: [number, number, number, number],
    /** A cell's width and height, in degrees of longitude and latitude. */
    cell: [number, number],
    cols: number,
    rows: number,
};

/** A rectangle of the grid: its west column, its north row, and how many columns and rows. */
export type Window = [col: number, row: number, cols: number, rows: number];

export type Moment = {window: Window, cells: number[]};

export type Forecast = {
    key: string,
    /** The day file's segment value for a track; absent for a hydrophone's line. */
    segment?: string,
    /** Epoch seconds: the latest end of the reports the forecast was made from. */
    at: number,
    /** One for each of the file's horizons, in order. */
    moments: Moment[],
};

export type ForecastFile = {
    version: typeof FORECAST_VERSION,
    /** Which scored model wrote it; for people, not read by code. */
    model: string,
    grid: ForecastGrid,
    unit: number,
    /** The chance per square kilometre the map draws at full strength. */
    full: number,
    holds: number,
    /** Minutes after a forecast's `at`, ascending. */
    horizons: number[],
    forecasts: Forecast[],
};

/** One grid cell's chance, and the area of its water, which the chance lies on. */
export type CellChance = {col: number, row: number, chance: number, waterKm2: number};

/** Chance per square kilometre of water over a window, rows north to south, zero where none. */
export type Shade = {window: Window, perKm2: Float64Array};

export function shadeOf(cells: readonly {col: number, row: number, perKm2: number}[]): Shade {
    if (cells.length === 0) return {window: [0, 0, 0, 0], perKm2: new Float64Array()};
    let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
    for (const {col, row} of cells) {
        west = Math.min(west, col); east = Math.max(east, col);
        north = Math.min(north, row); south = Math.max(south, row);
    }
    const cols = east - west + 1, rows = south - north + 1;
    const perKm2 = new Float64Array(cols * rows);
    for (const cell of cells) perKm2[(cell.row - north) * cols + cell.col - west] = cell.perKm2;
    return {window: [west, north, cols, rows], perKm2};
}

/** The chance per square kilometre at a cell of the grid. */
export function valueAt({window: [west, north, cols, rows], perKm2}: Shade, col: number, row: number): number {
    const x = col - west, y = row - north;
    return x < 0 || y < 0 || x >= cols || y >= rows ? 0 : perKm2[y * cols + x]!;
}

/** `a` and `b` blended in a straight line, `w` of the way from `a` to `b`, over a window covering both. */
export function blend(a: Shade, b: Shade, w: number): Shade {
    const sides = [a, b].filter(s => s.perKm2.length > 0).map(s => s.window);
    if (sides.length === 0) return {window: [0, 0, 0, 0], perKm2: new Float64Array()};
    const west = Math.min(...sides.map(s => s[0])), north = Math.min(...sides.map(s => s[1]));
    const cols = Math.max(...sides.map(s => s[0] + s[2])) - west, rows = Math.max(...sides.map(s => s[1] + s[3])) - north;
    const perKm2 = new Float64Array(cols * rows);
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++)
            perKm2[y * cols + x] = (1 - w) * valueAt(a, west + x, north + y) + w * valueAt(b, west + x, north + y);
    return {window: [west, north, cols, rows], perKm2};
}

/**
 * A moment from the chance in each cell of water: the cells at least as dense, per square
 * kilometre of water, as the one where the densest cells reach `holds` of the chance, rounded
 * to whole units, over the smallest window that holds them. Equally dense cells are kept or left
 * out together, so a moment can hold more than `holds`.
 */
export function writeMoment(chances: readonly CellChance[]): Moment {
    const cells = chances.map(c => ({...c, perKm2: c.chance / c.waterKm2})).sort((a, b) => b.perKm2 - a.perKm2);
    const total = cells.reduce((sum, c) => sum + c.chance, 0);
    let sum = 0, least = 0;
    for (const c of cells) {
        sum += c.chance;
        least = c.perKm2;
        if (sum >= HOLDS * total - 1e-12) break;
    }
    const kept = cells.filter(c => c.perKm2 >= least * (1 - EQUALLY_DENSE) && Math.round(c.perKm2 / UNIT) > 0);
    const {window, perKm2} = shadeOf(kept);
    return {window, cells: Array.from(perKm2, v => Math.round(v / UNIT))};
}

/** The file's text. The same values give the same bytes, whatever order their keys were made in. */
export function writeForecasts({model, grid: {bbox, cell, cols, rows}, full, horizons, forecasts}: Pick<ForecastFile, 'model' | 'grid' | 'full' | 'horizons' | 'forecasts'>): string {
    const file: ForecastFile = {
        version: FORECAST_VERSION, model, grid: {bbox, cell, cols, rows}, unit: UNIT, full, holds: HOLDS, horizons,
        forecasts: forecasts.map(({key, segment, at, moments}) => ({
            key, ...(segment !== undefined && {segment}), at, moments: moments.map(({window, cells}) => ({window, cells})),
        })),
    };
    return JSON.stringify(file);
}

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNumber = (x: unknown): x is number => Number.isFinite(x);
const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;
const isListOf = <T>(x: unknown, is: (item: unknown) => item is T, length?: number): x is T[] =>
    Array.isArray(x) && (length === undefined || x.length === length) && x.every(is);

const isGrid = (grid: unknown) =>
    isObject(grid) && isListOf(grid['bbox'], isNumber, 4) && isListOf(grid['cell'], isNumber, 2) &&
    grid['cell'].every(side => side > 0) && isCount(grid['cols']) && isCount(grid['rows']);

function isMoment(moment: unknown): moment is Moment {
    if (!isObject(moment) || !isListOf(moment['window'], isCount, 4)) return false;
    const [, , cols, rows] = moment['window'];
    return isListOf(moment['cells'], isCount, cols! * rows!);
}

/** Whether a moment's window lies on the grid; an empty one at the corner does. */
const isOn = ({cols, rows}: ForecastGrid, {window: [col, row, wide, high]}: Moment) =>
    col < cols && row < rows && col + wide <= cols && row + high <= rows;

const isForecast = (forecast: unknown, moments: number) =>
    isObject(forecast) && typeof forecast['key'] === 'string' && isNumber(forecast['at']) &&
    (forecast['segment'] === undefined || typeof forecast['segment'] === 'string') &&
    isListOf(forecast['moments'], isMoment, moments);

/**
 * The file from its parsed JSON, or null where it is not a version 1 file this module can read,
 * so that a tab running older code than the build shows no shade rather than a wrong one.
 */
export function parseForecasts(json: unknown): ForecastFile | null {
    if (!isObject(json) || json['version'] !== FORECAST_VERSION || !isGrid(json['grid'])) return null;
    const {unit, full, horizons, forecasts} = json;
    if (!isNumber(unit) || unit <= 0 || !isNumber(full)) return null;
    if (!isListOf(horizons, isNumber) || horizons.length === 0 || horizons.some((h, i) => i > 0 && h <= horizons[i - 1]!)) return null;
    if (!Array.isArray(forecasts) || !forecasts.every(f => isForecast(f, horizons.length))) return null;
    const file = json as unknown as ForecastFile;
    return file.forecasts.every(f => f.moments.every(m => isOn(file.grid, m))) ? file : null;
}

/** A track's forecasts, one for each branch, or a hydrophone line's. */
export const forecastsFor = (file: ForecastFile, segmentOrKey: string): Forecast[] =>
    file.forecasts.filter(f => f.segment === segmentOrKey || f.key === segmentOrKey);

/**
 * The shade of a forecast at a time: blended in a straight line between the two horizons around
 * it. At or before the forecast's `at` it is the first moment, and after the last horizon null.
 */
export function forecastAt({horizons, unit}: ForecastFile, {at, moments}: Forecast, nowMs: number): Shade | null {
    const minutes = (nowMs - at * 1000) / 60_000;
    if (minutes > horizons[horizons.length - 1]!) return null;
    const shadeAt = (i: number): Shade => ({window: moments[i]!.window, perKm2: Float64Array.from(moments[i]!.cells, n => n * unit)});
    const after = horizons.findIndex(h => h >= minutes);
    if (after <= 0 || horizons[after] === minutes) return shadeAt(Math.max(after, 0));
    const from = horizons[after - 1]!;
    return blend(shadeAt(after - 1), shadeAt(after), (minutes - from) / (horizons[after]! - from));
}
