/**
 * The published forecast model and the grid it is published on (decisions 147, 149). Which model
 * makes a group's forecast goes by its reports: the measured distances by water
 * (forecast-measured.ts) where there are one or two and the last is not an area (`isArea`), and
 * otherwise the filter (forecast-filter.ts) moved ahead along the group's heading and cut to the
 * water it could reach, a hydrophone's forecast among them. The build runs these
 * functions and scripts/forecast/ scores them; the browser imports neither this module nor the
 * water mask, and reads the build's file with forecast.ts.
 *
 * Either model is worked out on the water mask's own cells and summed into the grid's cells, each
 * a block of BLOCK by BLOCK of them (about 450 m), so that the chance lies only on water the mask
 * has and a pass narrower than a cell still has cells.
 */
import { endsAt, isArea } from './segments.ts';
import { nearestWaterCell, SNAP_RADIUS_M, waterDistanceField, type LonLat, type WaterGrid } from './sea-distance.ts';
import { predicted, type FilterSettings } from './forecast-filter.ts';
import { METRES_PER_DEGREE_LAT, METRES_PER_DEGREE_LON_AT_EQUATOR, NO_ACCURACY_M, radiusOf, type Head } from './forecast-head.ts';
import type { Occurrence } from './types.ts';
import { writeForecasts, writeMoment, type CellChance, type Forecast, type ForecastGrid } from './forecast.ts';
import { measuredShells, QUANTILES, shellChances, type WaterDistanceTable } from './forecast-measured.ts';
import publishedDistances from './forecast-distances.json' with {type: 'json'};
import publishedSettings from './forecast-settings.json' with {type: 'json'};

/**
 * The settings the published model runs with: those the scoring chooses for the filter tuned to
 * hold what it claims (scripts/forecast/run.ts writes forecast-settings.json).
 */
export const PUBLISHED_SETTINGS: FilterSettings = publishedSettings;

/** What the published model is made of, both parts chosen by the scoring and written by it. */
export type PublishedModel = {
    /** The filter's settings. */
    settings: FilterSettings,
    /** The measured distances read from groups of one report and of two. */
    distances: {one: WaterDistanceTable, two: WaterDistanceTable},
};

export const PUBLISHED: PublishedModel = {settings: PUBLISHED_SETTINGS, distances: publishedDistances};

/**
 * The measured distances that make this group's forecast, or none where the filter makes it. The
 * reports counted are those the forecast is made from, so not those that only repeat a hydrophone.
 * A group whose last report is an area keeps the filter: the distances are from a place a group
 * was reported at to its next, and nothing was measured of how far the animals are from the middle
 * of an area, such as a hydrophone's hearing range.
 */
export function measuredTableFor({earlier}: Pick<Head, 'earlier'>, {distances}: PublishedModel = PUBLISHED): WaterDistanceTable | undefined {
    if (isArea(earlier[earlier.length - 1]!)) return undefined;
    return earlier.length === 1 ? distances.one : earlier.length === 2 ? distances.two : undefined;
}

/** What the file calls the model, for people; no code reads it. */
export const MODEL_NAME = 'measured-distances-for-one-or-two-sightings-else-filter';

/** The chance per square kilometre the map draws at full strength, which the file carries. */
export const FULL_STRENGTH_PER_KM2 = 0.13;

/** The mask cells along each side of a grid cell. */
export const BLOCK = 5;

/**
 * The times after the last report at which the file holds a forecast, in minutes. They were chosen
 * so that blending between them changes the filter's score by less than 0.01. By the rule now
 * published the score differs by more than that at 30 to 45 minutes, where the blend scores the
 * higher (docs/research/forecast-scores.md).
 */
export const FILE_HORIZONS_MIN: readonly number[] = [0, 10, 20, 30, 45, 60, 75, 90];

/** The longest a forecast runs: a group last reported longer ago than this is left out of the file. */
export const LAST_HORIZON_MIN = FILE_HORIZONS_MIN[FILE_HORIZONS_MIN.length - 1]!;

/** The least standard deviation, in metres: a report said to be exact, asked about at its own moment, has none. */
export const LEAST_DEVIATION_M = 50;

/** The point itself where it is in water, else the nearest water cell's centre, else null. */
export function toWater(grid: WaterGrid, at: LonLat): LonLat | null {
    if (grid.isWater(...at)) return at;
    const cell = nearestWaterCell(grid, at[0], at[1], SNAP_RADIUS_M);
    return cell && [grid.lonOf(cell[0]), grid.latOf(cell[1])];
}

/** The latest end among the earlier reports, which the horizon is counted from. */
export const latestEndOf = ({earlier}: Pick<Head, 'earlier'>): number => Math.max(...earlier.map(endsAt));

/**
 * How far the group could be by water `horizonH` hours after its reports: at the join's fastest
 * (three times the travel speed), from within the last report's radius, and a margin.
 */
export const reachAfterM = ({earlier, speedKmph}: Head, horizonH: number): number =>
    3 * speedKmph * 1000 * Math.max(horizonH, 0) + radiusOf(earlier[earlier.length - 1]!) + 3000;

/** The same at a time. */
export const withinReachM = (head: Head, atMs: number): number =>
    reachAfterM(head, (atMs - latestEndOf(head)) / 3_600_000);

/** The standard deviation of the model's bell curve, from the filter's. */
export const bellDeviationM = (deviationM: number, {widen}: FilterSettings) =>
    Math.max(deviationM * (widen ?? 1), LEAST_DEVIATION_M);

/**
 * The chance on each of a set of cells of a bell curve of standard deviation `s` around a point,
 * from each cell's distance to it in a straight line and, where the cells differ, its area;
 * summing to one.
 */
export function bellChances(metres: ArrayLike<number>, s: number, areaOf: (i: number) => number = () => 1): Float64Array {
    let least = Infinity;
    for (let i = 0; i < metres.length; i++) least = Math.min(least, metres[i]!);
    // Measured from the nearest cell, so that a curve far narrower than its distance still sits on one.
    const weights = Float64Array.from(metres, (d, i) => Math.exp((least ** 2 - d ** 2) / (2 * s * s)) * areaOf(i));
    let total = 0;
    for (const w of weights) total += w;
    return weights.map(w => w / total);
}

/** The fixed grid: the mask's, with every block of BLOCK by BLOCK cells made one. */
export function forecastGridOf({spec}: Pick<WaterGrid, 'spec'>): ForecastGrid {
    const [west, , , north] = spec.bbox;
    const cell: [number, number] = [spec.cell[0] * BLOCK, spec.cell[1] * BLOCK];
    const cols = Math.ceil(spec.width / BLOCK), rows = Math.ceil(spec.height / BLOCK);
    return {bbox: [west, north - rows * cell[1], west + cols * cell[0], north], cell, cols, rows};
}

/** The area of a mask cell in a row of the mask, in km². */
export const maskCellKm2 = (grid: WaterGrid, row: number): number => {
    const [width, height] = grid.metresPerCell(row);
    return width * height / 1e6;
};

const waterAreas = new WeakMap<WaterGrid, Map<number, number>>();

/** The area of the water in a grid cell, in km²: its mask cells that are water, reached or not. */
export function waterKm2Of(grid: WaterGrid, col: number, row: number): number {
    let known = waterAreas.get(grid);
    if (!known) waterAreas.set(grid, known = new Map());
    const key = row * grid.width + col;
    let area = known.get(key);
    if (area === undefined) {
        area = 0;
        for (let r = row * BLOCK; r < (row + 1) * BLOCK; r++)
            for (let c = col * BLOCK; c < (col + 1) * BLOCK; c++)
                if (grid.isWaterCell(c, r)) area += maskCellKm2(grid, r);
        known.set(key, area);
    }
    return area;
}

export type Field = NonNullable<ReturnType<typeof waterDistanceField>>;

/** The distance by water from the last report to every mask cell within `radiusM`. */
export function searchFrom(grid: WaterGrid, head: Head, radiusM: number): Field {
    const field = waterDistanceField(grid, head.lastPoint, radiusM);
    if (!field) throw new Error(`no water at ${head.lastPoint.join(', ')}: a head's last point is moved to water`);
    return field;
}

/** Sums the chance on a search's mask cells into the grid's cells, leaving out the cells with none. */
export function toGridCells(grid: WaterGrid, {c0, r0, w, h}: Field, indices: ArrayLike<number>, chance: ArrayLike<number>): CellChance[] {
    // The grid cells the search's window of mask cells touches.
    const west = Math.floor(c0 / BLOCK), north = Math.floor(r0 / BLOCK);
    const cols = Math.floor((c0 + w - 1) / BLOCK) - west + 1, rows = Math.floor((r0 + h - 1) / BLOCK) - north + 1;
    const sums = new Float64Array(cols * rows);
    for (let i = 0; i < indices.length; i++) {
        const k = indices[i]!;
        sums[(Math.floor((r0 + Math.floor(k / w)) / BLOCK) - north) * cols + Math.floor((c0 + k % w) / BLOCK) - west]! += chance[i]!;
    }
    const cells: CellChance[] = [];
    sums.forEach((sum, i) => {
        if (sum === 0) return;
        const col = west + i % cols, row = north + Math.floor(i / cols);
        cells.push({col, row, chance: sum, waterKm2: waterKm2Of(grid, col, row)});
    });
    return cells;
}

/**
 * The chance in each grid cell that the group is on its water at `atMs`, and the centre the
 * filter predicts. `field` is a search from the last point at least as far as the group could
 * be by then; where none is given, one is made.
 */
export function forecastCells(grid: WaterGrid, head: Head, atMs: number, settings: FilterSettings, field?: Field): {centre: LonLat, cells: CellChance[]} {
    const {centre, deviationM} = predicted(head, atMs, settings);
    const reachM = withinReachM(head, atMs);
    const search = field ?? searchFrom(grid, head, reachM);
    const {c0, r0, w, metres} = search;
    const kx = METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(centre[1] * Math.PI / 180);
    let count = 0;
    for (let k = 0; k < metres.length; k++) if (metres[k]! <= reachM) count++;
    const indices = new Int32Array(count), away = new Float64Array(count), areas = new Float64Array(count);
    const rowAreas = Float64Array.from({length: search.h}, (_, r) => maskCellKm2(grid, r0 + r));
    for (let k = 0, i = 0; k < metres.length; k++) {
        if (!(metres[k]! <= reachM)) continue;
        const col = k % w, row = Math.floor(k / w);
        indices[i] = k;
        away[i] = Math.hypot((grid.lonOf(c0 + col) - centre[0]) * kx, (grid.latOf(r0 + row) - centre[1]) * METRES_PER_DEGREE_LAT);
        areas[i++] = rowAreas[row]!;
    }
    const chance = bellChances(away, bellDeviationM(deviationM, settings), i => areas[i]!);
    return {centre, cells: toGridCells(grid, search, indices, chance)};
}

/** The measured distances that shape a group's forecast at a time, and how far the rest is spread. */
const shellsAt = (head: Head, atMs: number, table: WaterDistanceTable) =>
    measuredShells((table[head.species] ?? table['all']!).water, QUANTILES, (atMs - latestEndOf(head)) / 3_600_000, withinReachM(head, atMs));

/** How far by water the measured distances' forecast goes at a time. */
export function measuredReachM(head: Head, atMs: number, table: WaterDistanceTable): number {
    const {shells, outerM} = shellsAt(head, atMs, table);
    return Math.max(outerM, ...shells.map(s => s.radiusM));
}

/**
 * The radius within which the measured distances say nothing of where a group is, about a report:
 * the report's own radius (`radiusOf`), and no less than the radius a report that states none is
 * read as. A table's first distance can be 0 m, next reports placed at the same named spot as the
 * last, which would put a tenth of the chance in one cell.
 */
export const flatRadiusM = (report: Occurrence): number => Math.max(radiusOf(report), NO_ACCURACY_M);

/**
 * The chance in each grid cell by the measured distances at `atMs`: each share even over the
 * water, by area, within its distance by water of the last report, and what is left as far as the
 * group could be. The chance this puts within `flatM` of the report by water is then spread evenly
 * over that water, so that a forecast claims nothing finer than the report does; beyond it nothing
 * changes. Its centre is the last report.
 */
export function measuredCells(
    grid: WaterGrid, head: Head, atMs: number, table: WaterDistanceTable, field?: Field,
    flatM = flatRadiusM(head.earlier[head.earlier.length - 1]!),
): {centre: LonLat, cells: CellChance[]} {
    const {shells, outerM} = shellsAt(head, atMs, table);
    const radiusM = Math.max(outerM, ...shells.map(s => s.radiusM));
    const search = field ?? searchFrom(grid, head, radiusM);
    const {w, metres} = search;
    const areas = Float64Array.from({length: search.h}, (_, r) => maskCellKm2(grid, search.r0 + r));
    const areaOf = (k: number) => areas[Math.floor(k / w)]!;
    const {chance, nearest} = shellChances(metres, k => metres[k]! <= radiusM, [...shells, {radiusM, upTo: 1}], areaOf);
    const flat: number[] = [];
    let within = 0, withinKm2 = 0;
    metres.forEach((m, k) => {
        if (k !== nearest && !(m <= Math.min(flatM, radiusM))) return;
        flat.push(k);
        within += chance[k]!;
        withinKm2 += areaOf(k);
    });
    for (const k of flat) chance[k] = within * areaOf(k) / withinKm2;
    const indices: number[] = [];
    chance.forEach((p, k) => { if (p > 0) indices.push(k); });
    return {centre: head.lastPoint, cells: toGridCells(grid, search, indices, indices.map(k => chance[k]!))};
}

/** How far a search from the last report must go for `publishedCells` at a time. */
export function publishedReachM(head: Head, atMs: number, model: PublishedModel = PUBLISHED): number {
    const table = measuredTableFor(head, model);
    return table ? measuredReachM(head, atMs, table) : withinReachM(head, atMs);
}

/** The chance in each grid cell at `atMs` by whichever model the group's reports pick. */
export function publishedCells(grid: WaterGrid, head: Head, atMs: number, model: PublishedModel = PUBLISHED, field?: Field): {centre: LonLat, cells: CellChance[]} {
    const table = measuredTableFor(head, model);
    return table ? measuredCells(grid, head, atMs, table, field) : forecastCells(grid, head, atMs, model.settings, field);
}

/**
 * A group's forecast as the file holds it: one search by water, and the model at each horizon
 * after the latest end of its reports. The build and the scoring both call this.
 */
export function makeForecast(grid: WaterGrid, head: Head, model: PublishedModel = PUBLISHED, horizons = FILE_HORIZONS_MIN): Forecast {
    const end = latestEndOf(head), last = head.earlier[head.earlier.length - 1]!;
    const times = horizons.map(h => end + h * 60_000);
    const field = searchFrom(grid, head, Math.max(...times.map(at => publishedReachM(head, at, model))));
    const moments = times.map(at => writeMoment(publishedCells(grid, head, at, model, field).cells));
    // `at` is when the reports ended, as they say: a bout still going at the build's clock ends
    // a little after it, and is not cut to it, which would write the clock into the file.
    return {key: `report:${last.id}`, segment: last.segment ?? last.id, at: end / 1000, moments};
}

/** The text of the forecasts file for these forecasts, made at these horizons. */
export const forecastsFileText = (grid: Pick<WaterGrid, 'spec'>, forecasts: Forecast[], horizons = FILE_HORIZONS_MIN): string =>
    writeForecasts({model: MODEL_NAME, grid: forecastGridOf(grid), full: FULL_STRENGTH_PER_KM2, horizons: [...horizons], forecasts});
