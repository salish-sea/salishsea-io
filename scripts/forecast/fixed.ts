/**
 * Scores a case on the grid the forecasts file holds (decision 149, src/forecast-model.ts): the
 * published model, the finer measured distances as a second witness, the model blended between
 * sets of horizons, and the file written at each set and read back as the browser reads it.
 *
 * On that grid a cell's value lies evenly over its water, so the chance within the next report's
 * radius is read mask cell by mask cell, each from the grid cell it is in.
 */
import { zstdCompressSync } from 'node:zlib';

import {
    BLOCK, forecastCells, forecastsFileText, latestEndOf, maskCellKm2, measuredCells, measuredReachM, searchFrom, waterKm2Of, withinReachM, type Field,
} from '../../src/forecast-model.ts';
import { radiusOf, METRES_PER_DEGREE_LAT, METRES_PER_DEGREE_LON_AT_EQUATOR } from '../../src/forecast-head.ts';
import {
    blend, forecastAt, parseForecasts, shadeOf, UNIT, valueAt, writeMoment,
    type CellChance, type Moment, type Shade,
} from '../../src/forecast.ts';
import type { LonLat, WaterGrid } from '../../src/sea-distance.ts';
import { metresBetween, type Case } from './cases.ts';
import { minutesOf } from './measured.ts';
import { SHARES, type Tuned } from './models.ts';
import { EVEN, type ModelScore } from './score.ts';

const every = (step: number) => Array.from({length: 90 / step + 1}, (_, i) => i * step);

/** The sets of horizons tried, shortest first; the first is the one decision 149 lists. */
export const HORIZON_SETS: readonly (readonly number[])[] = [
    [0, 10, 20, 30, 45, 60, 75, 90],
    [0, 5, 10, 15, 20, 25, 30, 45, 60, 75, 90],
    [0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90],
    every(5),
];
/** The `models` keys of a case's scores on the grid. */
export const FIXED = 'fixed', FIXED_FINE = 'fixedFine';
export const blendKey = (set: number) => `blend${set}`;
export const fileKey = (set: number) => `file${set}`;
/** The file as read back with its values scaled to sum to one, which the file does not do. */
export const scaledKey = (set: number) => `scaled${set}`;

/** The size of one group's forecast in the file at a set of horizons. */
export type Size = {bytes: number, zstdBytes: number};
/** The times after the last report at which a forecast's densest water is recorded, in minutes. */
export const PEAK_MIN = [0, 30, 60] as const;
/** `peaks` has, for each of PEAK_MIN among the horizons scored, the greatest value the file holds then, per km². */
export type FixedScores = {models: Record<string, ModelScore>, sizes: Size[], peaks: number[]};

const perKm2 = (cells: readonly CellChance[]) => shadeOf(cells.map(c => ({col: c.col, row: c.row, perKm2: c.chance / c.waterKm2})));

/** The mask cells of water within the next report's radius of its point, and the one holding it. */
function nearNext(grid: WaterGrid, c: Case, field: Field, reachM: number) {
    const [lon, lat] = c.nextPoint, radiusM = radiusOf(c.next);
    const kx = METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(lat * Math.PI / 180), ky = METRES_PER_DEGREE_LAT;
    const holdingCol = Math.floor(grid.colAt(lon)), holdingRow = Math.floor(grid.rowAt(lat));
    const cols = Math.ceil(radiusM / kx / grid.spec.cell[0]) + 1, rows = Math.ceil(radiusM / ky / grid.spec.cell[1]) + 1;
    const near: {col: number, row: number, km2: number, reached: boolean}[] = [];
    for (let row = holdingRow - rows; row <= holdingRow + rows; row++) {
        for (let col = holdingCol - cols; col <= holdingCol + cols; col++) {
            if (!grid.isWaterCell(col, row)) continue;
            const metres = Math.hypot((grid.lonOf(col) - lon) * kx, (grid.latOf(row) - lat) * ky);
            if (metres > radiusM && !(col === holdingCol && row === holdingRow)) continue;
            const x = col - field.c0, y = row - field.r0;
            const reached = x >= 0 && y >= 0 && x < field.w && y < field.h && field.metres[y * field.w + x]! <= reachM;
            near.push({col: Math.floor(col / BLOCK), row: Math.floor(row / BLOCK), km2: maskCellKm2(grid, row), reached});
        }
    }
    return {near, holding: [Math.floor(holdingCol / BLOCK), Math.floor(holdingRow / BLOCK)] as const};
}

/**
 * How much of a share spread evenly over the water within reach falls on these mask cells: their
 * area there, out of the reach's. Mask cells in different rows differ in area.
 */
export const evenShare = (cells: readonly {km2: number, reached: boolean}[], reachKm2: number): number =>
    cells.reduce((sum, c) => sum + (c.reached ? c.km2 : 0), 0) / reachKm2;

/**
 * Cells whose chance per km² differs by no more than this fraction count as equally dense: an even
 * spread's cells differ only in how their sums were rounded.
 */
const EQUALLY_DENSE = 1e-9;

/**
 * The densest cells holding each share of the chance, and whether the next report's cell is among
 * them. Where a share is reached among equally dense cells, all of them are taken, so over an even
 * spread the water said to hold a share can hold more than it.
 */
export function heldBy(cells: readonly CellChance[], holding: readonly [number, number]) {
    const densest = cells.map(c => ({...c, perKm2: c.chance / c.waterKm2})).sort((a, b) => b.perKm2 - a.perKm2);
    const own = densest.find(c => c.col === holding[0] && c.row === holding[1])?.perKm2 ?? 0;
    const held: ModelScore['held'] = {}, waterKm2: Record<number, number> = {};
    let sum = 0, i = 0;
    for (const share of SHARES) {
        while (i < densest.length && sum < share / 100 - 1e-9) sum += densest[i++]!.chance;
        const least = densest[Math.max(i - 1, 0)]!.perKm2 * (1 - EQUALLY_DENSE);
        held[share] = own > 0 && own >= least;
        waterKm2[share] = densest.reduce((total, c) => total + (c.perKm2 >= least ? c.waterKm2 : 0), 0);
    }
    return {held, waterKm2: waterKm2[90]!};
}

/** A shade's values scaled so that the chance over its cells' water sums to one. */
function scaledToOne(grid: WaterGrid, {window, perKm2: values}: Shade): Shade {
    const [west, north, cols] = window;
    let total = 0;
    values.forEach((v, i) => { if (v > 0) total += v * waterKm2Of(grid, west + i % cols, north + Math.floor(i / cols)); });
    return {window, perKm2: values.map(v => v / total)};
}

/** The chance in each grid cell at a time, by one model, from a search that went far enough. */
export type CellsAt = (atMs: number, field: Field) => {centre: LonLat, cells: CellChance[]};

/**
 * What scoring a case on the file's grid takes, whatever the model: one search by water, as far
 * as the case's reach and `farM`, and the score of a shade against the next report.
 */
export function scoringOf(grid: WaterGrid, c: Case, farM: number) {
    const reachM = withinReachM(c, c.next.observed_at_ms);
    const field = searchFrom(grid, c, Math.max(reachM, farM));

    let reachKm2 = 0;
    const rowKm2 = Float64Array.from({length: field.h}, (_, r) => maskCellKm2(grid, field.r0 + r));
    field.metres.forEach((metres, k) => {
        if (!(metres <= reachM)) return;
        reachKm2 += rowKm2[Math.floor(k / field.w)]!;
    });
    const {near, holding} = nearNext(grid, c, field, reachM);
    const even = evenShare(near, reachKm2);

    const score = (shade: Shade, centre: LonLat, cells?: readonly CellChance[]): ModelScore => {
        let p = 0;
        for (const n of near) p += valueAt(shade, n.col, n.row) * n.km2;
        const p1 = (1 - EVEN) * p + EVEN * even;
        const {held, waterKm2} = cells ? heldBy(cells, holding) : {held: {}, waterKm2: 0};
        return {
            // As on the other grid, a next report past all reach is scored as one 500 m cell of the even part.
            score: Math.log(p1 > 0 ? p1 : EVEN * 0.25 / reachKm2),
            held, waterKm2, noWater: 0, fromCentreM: metresBetween(centre, c.nextPoint), floored: !(p1 > 0), missed: !(p > 0),
        };
    };
    return {field, score};
}

/** The times after the last report that any of these sets of horizons holds. */
const horizonsOf = (sets: readonly (readonly number[])[]) => [...new Set(sets.flat())].sort((a, b) => a - b);

/** A model's scores at a case's time: exact, and for each set of horizons blended, written and read back, and scaled. */
export function horizonsScored(grid: WaterGrid, c: Case, {field, score}: ReturnType<typeof scoringOf>, cellsAt: CellsAt, sets: readonly (readonly number[])[]) {
    const end = latestEndOf(c), at = c.next.observed_at_ms, minutes = minutesOf(c.horizonH);
    const last = c.earlier[c.earlier.length - 1]!;
    const exactCells = cellsAt(at, field);
    const exact = score(perKm2(exactCells.cells), exactCells.centre, exactCells.cells);

    const atHorizon = new Map<number, {shade: Shade, moment: Moment}>();
    for (const h of horizonsOf(sets)) {
        const {cells} = cellsAt(end + h * 60_000, field);
        atHorizon.set(h, {shade: perKm2(cells), moment: writeMoment(cells)});
    }

    const sizes: Size[] = [];
    const bySet = sets.map(set => {
        const after = Math.max(1, set.findIndex(h => h >= minutes));
        const from = set[after - 1]!, to = set[after]!;
        const w = Math.min(1, Math.max(0, (minutes - from) / (to - from)));
        const blended = score(blend(atHorizon.get(from)!.shade, atHorizon.get(to)!.shade, w), exactCells.centre);

        const text = forecastsFileText(grid, [
            {key: `report:${last.id}`, segment: last.segment ?? last.id, at: end / 1000, moments: set.map(h => atHorizon.get(h)!.moment)},
        ], set);
        const file = parseForecasts(JSON.parse(text))!;
        const back = forecastAt(file, file.forecasts[0]!, at)!;
        const forecast = JSON.stringify(file.forecasts[0]);
        sizes.push({bytes: Buffer.byteLength(forecast), zstdBytes: zstdCompressSync(forecast).length});
        return {blend: blended, file: score(back, exactCells.centre), scaled: score(scaledToOne(grid, back), exactCells.centre)};
    });
    const peaks = PEAK_MIN.flatMap(h => {
        const moment = atHorizon.get(h)?.moment;
        return moment ? [moment.cells.reduce((most, n) => Math.max(most, n), 0) * UNIT] : [];
    });
    return {exact, bySet, sizes, peaks};
}

/** Scores a case with the horizon sets given; with none, the filter and the measured distances alone. */
export function scoreFixed(grid: WaterGrid, tuned: Tuned, c: Case, sets = HORIZON_SETS): FixedScores {
    const settings = tuned.filterHeld;
    const end = latestEndOf(c);
    // One search serves every horizon and both models, and reaches as far as any asks of it.
    const measuredM = measuredReachM(c, c.next.observed_at_ms, tuned.distances);
    const scoring = scoringOf(grid, c, Math.max(withinReachM(c, end + (horizonsOf(sets).at(-1) ?? 0) * 60_000), measuredM));
    // From a point, as the same distances are scored on the other grid: the two differ only in grid.
    const fine = measuredCells(grid, c, c.next.observed_at_ms, tuned.distances, scoring.field, 0);
    const {exact, bySet, sizes, peaks} = horizonsScored(grid, c, scoring, (at, field) => forecastCells(grid, c, at, settings, field), sets);
    const models: Record<string, ModelScore> = {
        [FIXED]: exact,
        [FIXED_FINE]: scoring.score(perKm2(fine.cells), c.lastPoint, fine.cells),
    };
    bySet.forEach((s, n) => {
        models[blendKey(n)] = s.blend;
        models[fileKey(n)] = s.file;
        models[scaledKey(n)] = s.scaled;
    });
    return {models, sizes, peaks};
}
