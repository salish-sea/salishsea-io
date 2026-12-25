/**
 * Scores a case on the grid the forecasts file holds (decision 149, src/forecast-model.ts): the
 * published model, the finer measured distances as a second witness, the model blended between
 * sets of horizons, and the file written at each set and read back as the browser reads it.
 *
 * On that grid a cell's value lies evenly over its water, so the chance within the next report's
 * radius is read mask cell by mask cell, each from the grid cell it is in.
 */
import { performance } from 'node:perf_hooks';
import { zstdCompressSync } from 'node:zlib';

import {
    BLOCK, forecastCells, forecastGridOf, latestEndOf, maskCellKm2, searchFrom, toGridCells, withinReachM, type Field,
} from '../../src/forecast-model.ts';
import { radiusOf, METRES_PER_DEGREE_LAT, METRES_PER_DEGREE_LON_AT_EQUATOR } from '../../src/forecast-head.ts';
import {
    blend, forecastAt, parseForecasts, shadeOf, valueAt, writeForecasts, writeMoment,
    type CellChance, type Moment, type Shade,
} from '../../src/forecast.ts';
import type { LonLat, WaterGrid } from '../../src/sea-distance.ts';
import { metresBetween, type Case } from './cases.ts';
import { minutesOf, QUANTILES } from './measured.ts';
import { measuredShells, shellChances, SHARES, type Tuned } from './models.ts';
import { EVEN, type ModelScore } from './score.ts';

const every = (step: number) => Array.from({length: 90 / step + 1}, (_, i) => i * step);

/** The sets of horizons tried, shortest first; the first is the one decision 149 lists. */
export const HORIZON_SETS: readonly (readonly number[])[] = [
    [0, 10, 20, 30, 45, 60, 75, 90],
    [0, 5, 10, 15, 20, 25, 30, 45, 60, 75, 90],
    [0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90],
    every(5),
];
/** Every horizon in any set. */
const HORIZONS = every(5);

/** The `models` keys of a case's scores on the grid. */
export const FIXED = 'fixed', FIXED_FINE = 'fixedFine';
export const blendKey = (set: number) => `blend${set}`;
export const fileKey = (set: number) => `file${set}`;

/** The size of one group's forecast in the file, and the time to make it, at a set of horizons. */
export type Cost = {bytes: number, zstdBytes: number, ms: number};
export type FixedScores = {models: Record<string, ModelScore>, costs: Cost[]};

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

/** The finer measured distances' chance on the mask's cells, summed into the grid's. */
function measuredCells(grid: WaterGrid, tuned: Tuned, c: Case, field: Field): CellChance[] {
    const {shells, outerM} = measuredShells(c, tuned.distances, 'water', QUANTILES);
    const radiusM = Math.max(...shells.map(s => s.radiusM), outerM);
    const areas = Float64Array.from({length: field.h}, (_, r) => maskCellKm2(grid, field.r0 + r));
    const {chance} = shellChances(field.metres, k => field.metres[k]! <= radiusM,
        [...shells, {level: null, radiusM, upTo: 1}], k => areas[Math.floor(k / field.w)]!);
    const indices: number[] = [];
    chance.forEach((p, k) => { if (p > 0) indices.push(k); });
    return toGridCells(grid, field, indices, indices.map(k => chance[k]!));
}

/** The densest cells holding each share of the chance, and whether the next report's cell is among them. */
function heldBy(cells: readonly CellChance[], holding: readonly [number, number]) {
    const densest = cells.map(c => ({...c, perKm2: c.chance / c.waterKm2})).sort((a, b) => b.perKm2 - a.perKm2);
    const own = densest.find(c => c.col === holding[0] && c.row === holding[1])?.perKm2 ?? 0;
    const held: ModelScore['held'] = {}, waterKm2: Record<number, number> = {};
    let sum = 0, i = 0;
    for (const share of SHARES) {
        while (i < densest.length && sum < share / 100 - 1e-9) sum += densest[i++]!.chance;
        const least = densest[Math.max(i - 1, 0)]!.perKm2;
        held[share] = own > 0 && own >= least;
        waterKm2[share] = densest.reduce((total, c) => total + (c.perKm2 >= least ? c.waterKm2 : 0), 0);
    }
    return {held, waterKm2: waterKm2[90]!};
}

/** One group's forecast as the build would make it: one search, a moment at each horizon, and the file. */
export function makeForecast(grid: WaterGrid, c: Case, settings: Tuned['filterHeld'], horizons: readonly number[]): string {
    const end = latestEndOf(c), last = c.earlier[c.earlier.length - 1]!;
    const field = searchFrom(grid, c, withinReachM(c, end + horizons.at(-1)! * 60_000));
    const moments = horizons.map(h => writeMoment(forecastCells(grid, c, end + h * 60_000, settings, field).cells));
    return writeForecasts({
        model: 'filter-tuned-to-hold', grid: forecastGridOf(grid), full: 0.13, horizons: [...horizons],
        forecasts: [{key: `report:${last.id}`, segment: last.segment ?? last.id, at: end / 1000, moments}],
    });
}

export function scoreFixed(grid: WaterGrid, tuned: Tuned, c: Case): FixedScores {
    const settings = tuned.filterHeld;
    const end = latestEndOf(c), at = c.next.observed_at_ms, minutes = minutesOf(c.horizonH);
    const last = c.earlier[c.earlier.length - 1]!;
    // One search serves every horizon, and reaches as far as the last of them.
    const reachM = withinReachM(c, at);
    const measuredM = Math.max(...measuredShells(c, tuned.distances, 'water', QUANTILES).shells.map(s => s.radiusM));
    const searched = performance.now();
    const field = searchFrom(grid, c, Math.max(withinReachM(c, end + HORIZONS.at(-1)! * 60_000), measuredM));
    const searchMs = performance.now() - searched;

    let reached = 0, reachKm2 = 0;
    const rowKm2 = Float64Array.from({length: field.h}, (_, r) => maskCellKm2(grid, field.r0 + r));
    field.metres.forEach((metres, k) => {
        if (!(metres <= reachM)) return;
        reached++;
        reachKm2 += rowKm2[Math.floor(k / field.w)]!;
    });
    const {near, holding} = nearNext(grid, c, field, reachM);
    const even = near.filter(n => n.reached).length / reached;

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

    const exact = forecastCells(grid, c, at, settings, field);
    const fine = measuredCells(grid, tuned, c, field);
    const models: Record<string, ModelScore> = {
        [FIXED]: score(perKm2(exact.cells), exact.centre, exact.cells),
        [FIXED_FINE]: score(perKm2(fine), c.lastPoint, fine),
    };

    const atHorizon = new Map<number, {shade: Shade, moment: Moment, centre: LonLat, ms: number}>();
    for (const h of HORIZONS) {
        const began = performance.now();
        const {centre, cells} = forecastCells(grid, c, end + h * 60_000, settings, field);
        const moment = writeMoment(cells);
        const ms = performance.now() - began;
        atHorizon.set(h, {shade: perKm2(cells), moment, centre, ms});
    }

    const costs: Cost[] = [];
    HORIZON_SETS.forEach((set, n) => {
        const after = Math.max(1, set.findIndex(h => h >= minutes));
        const from = set[after - 1]!, to = set[after]!;
        const w = Math.min(1, Math.max(0, (minutes - from) / (to - from)));
        models[blendKey(n)] = score(blend(atHorizon.get(from)!.shade, atHorizon.get(to)!.shade, w), exact.centre);

        const began = performance.now();
        const text = writeForecasts({
            model: 'filter-tuned-to-hold', grid: forecastGridOf(grid), full: 0.13, horizons: [...set],
            forecasts: [{key: `report:${last.id}`, segment: last.segment ?? last.id, at: end / 1000, moments: set.map(h => atHorizon.get(h)!.moment)}],
        });
        const writeMs = performance.now() - began;
        const file = parseForecasts(JSON.parse(text))!;
        models[fileKey(n)] = score(forecastAt(file, file.forecasts[0]!, at)!, exact.centre);
        const forecast = JSON.stringify(file.forecasts[0]);
        costs.push({
            bytes: Buffer.byteLength(forecast),
            zstdBytes: zstdCompressSync(forecast).length,
            ms: searchMs + set.reduce((sum, h) => sum + atHorizon.get(h)!.ms, 0) + writeMs,
        });
    });
    return {models, costs};
}
