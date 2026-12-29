/** The published model on the fixed grid: on made-up water, and at the Salish Sea's narrow passes. */
import { describe, expect, test } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { loadWaterGrid } from '../scripts/read-path/water-mask.ts';
import {
    forecastCells, forecastGridOf, forecastsFileText, makeForecast, measuredCells, measuredReachM, publishedCells, searchFrom, toWater,
    waterKm2Of, withinReachM, BLOCK, FILE_HORIZONS_MIN, MODEL_NAME, PUBLISHED,
} from './forecast-model.ts';
import { forecastSpeedKmph, type Head } from './forecast-head.ts';
import { writeMoment } from './forecast.ts';
import { distancesAt, QUANTILES, type WaterDistanceTable } from './forecast-measured.ts';
import { WaterGrid, waterDistanceField, type LonLat } from './sea-distance.ts';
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
const headAt = (grid: WaterGrid, at: LonLat): Head => ({earlier: [report(at)], species: 'Orcinus orca', speedKmph: 6.8, lastPoint: toWater(grid, at)!});

test('the fixed grid makes one cell of every block of five by five mask cells', () => {
    // 102 by 103 mask cells: the last block east and south reaches past the mask.
    const mask = new WaterGrid(new Uint8Array(13 * 103), {bbox: [-123, 48, -122.898, 48.103], width: 102, height: 103, cell: [0.001, 0.001]});
    const {bbox, cell, cols, rows} = forecastGridOf(mask);
    expect([cols, rows]).toEqual([21, 21]);
    expect(cell).toEqual([0.005, 0.005]);
    [-123, 48.103 - 21 * 0.005, -123 + 21 * 0.005, 48.103].forEach((edge, k) => expect(bbox[k]).toBeCloseTo(edge, 10));
});

describe('the model on the fixed grid', () => {
    const water = shore();
    const head = headAt(water, [-122.93, 48.05]);
    // A bell curve so wide as to be level: every place on the water is as likely as any other.
    const level = forecastCells(water, head, 30 * 60_000, {wander: 1, persistMin: 60, widen: 1e9}).cells;

    test('puts all its chance on water', () => {
        expect(level.reduce((sum, c) => sum + c.chance, 0)).toBeCloseTo(1, 10);
        expect(level.every(c => c.waterKm2 > 0)).toBe(true);
    });

    test('gives a cell that is mostly land the same value as open water, whatever its row', () => {
        // Column 10 of the grid holds mask columns 50 to 54, of which only 53 and 54 are water.
        const perKm2 = (col: number, row: number) => {
            const cell = level.find(c => c.col === col && c.row === row)!;
            return cell.chance / cell.waterKm2;
        };
        expect(waterKm2Of(water, 10, 10) / waterKm2Of(water, 12, 10)).toBeCloseTo(2 / BLOCK);
        expect(perKm2(10, 10) / perKm2(12, 10)).toBeCloseTo(1, 9);
        // Mask cells narrow toward the pole, by about one part in ten thousand between these rows.
        expect(perKm2(12, 9) / perKm2(12, 11)).toBeCloseTo(1, 9);
    });
});

/** Open water, 400 by 400 mask cells of about 75 m by 110 m, but for where `water` says otherwise. */
function sea(water: (col: number, row: number) => boolean = () => true): WaterGrid {
    const size = 400, stride = size / 8;
    const bits = new Uint8Array(stride * size);
    for (let row = 0; row < size; row++)
        for (let col = 0; col < size; col++)
            if (water(col, row)) bits[row * stride + (col >> 3)]! |= 0x80 >> (col & 7);
    return new WaterGrid(bits, {bbox: [-123, 48, -122.6, 48.4], width: size, height: size, cell: [0.001, 0.001]});
}

const settings = {wander: 1, persistMin: 60};

describe('the model on open water', () => {
    const water = sea();
    /** Mask cell (col, row)'s centre. */
    const centreOf = (col: number, row: number): LonLat => [water.lonOf(col), water.latOf(row)];
    // Three reports going north, ten minutes and about a kilometre apart.
    const going: Head = {
        earlier: [218, 209, 200].map((row, i) => ({...report(centreOf(200, row)), id: `${i}`, observed_at_ms: i * 600_000, accuracy: 200})),
        species: 'Orcinus orca', speedKmph: 6.8, lastPoint: centreOf(200, 200),
    };

    test('centres its bell where the filter predicts, ahead of the last report', () => {
        const {centre, cells} = forecastCells(water, going, 50 * 60_000, settings);
        const {bbox, cell} = forecastGridOf(water);
        const meanLat = cells.reduce((sum, c) => sum + c.chance * (bbox[3] - (c.row + 0.5) * cell[1]), 0);
        // About 2.5 km north of the last report.
        expect(centre[1] - going.lastPoint[1]).toBeGreaterThan(0.015);
        expect(meanLat - going.lastPoint[1]).toBeGreaterThan(0.01);
    });

    test('reaches farther the longer after the last report', () => {
        const farthest = (minutes: number) => {
            const {cells} = forecastCells(water, going, 1_200_000 + minutes * 60_000, {...settings, widen: 1e9});
            return Math.max(...cells.map(c => c.row)) - Math.min(...cells.map(c => c.row));
        };
        expect(farthest(30)).toBeGreaterThan(farthest(0) * 2);
    });

    test('gives the same cells from a search that went farther', () => {
        const at = 30 * 60_000;
        const wider = searchFrom(water, going, withinReachM(going, at) * 2);
        expect(forecastCells(water, going, at, settings, wider)).toEqual(forecastCells(water, going, at, settings));
    });

    test('counts its blocks from the mask’s corner, not from where a search began', () => {
        // The only water is the mask cells of one block, column 40 and row 40 of the grid.
        const pond = sea((col, row) => col >= 200 && col < 205 && row >= 200 && row < 205);
        const head = headAt(pond, centreOf(203, 203));
        const search = waterDistanceField(pond, head.lastPoint, withinReachM(head, 0))!;
        expect([search.c0 % BLOCK, search.r0 % BLOCK]).not.toContain(0);
        const {cells} = forecastCells(pond, head, 0, settings);
        expect(cells).toEqual([{col: 40, row: 40, chance: expect.closeTo(1, 10), waterKm2: expect.closeTo(waterKm2Of(pond, 40, 40), 10)}]);
    });

    test('makes the same bytes from the same inputs', () => {
        const written = () => forecastsFileText(water, [makeForecast(water, going, {...PUBLISHED, settings}, [0, 30])], [0, 30]);
        expect(written()).toBe(written());
    });
});

describe('the model the number of reports picks', () => {
    const water = sea();
    const centreOf = (col: number, row: number): LonLat => [water.lonOf(col), water.latOf(row)];
    /** A group of so many reports going north, the last at cell (200, 200). */
    const group = (reports: number): Head => ({
        earlier: Array.from({length: reports}, (_, i) => ({
            ...report(centreOf(200, 200 + 9 * (reports - 1 - i))), id: `${i}`, observed_at_ms: i * 600_000, accuracy: 200,
        })),
        species: 'Orcinus orca', speedKmph: 6.8, lastPoint: centreOf(200, 200),
    });
    /** Every band's distances, the same: half the chance within 1.5 km, nine tenths within 3 km. */
    const table = (scale: number): WaterDistanceTable => {
        const row = QUANTILES.map(q => scale * (q <= 0.5 ? 3000 * q : q <= 0.9 ? 3750 * q - 375 : 3000 + (q - 0.9) * 30_000));
        return {all: {cases: Array<number>(7).fill(100), water: Array.from({length: 7}, () => row)}};
    };
    const model = {settings, distances: {one: table(1), two: table(2)}};
    const atMs = 30 * 60_000;

    test.each([[1, 'one'], [2, 'two']] as const)('%i reports are forecast by the measured distances of %s', (reports, count) => {
        const head = group(reports);
        expect(publishedCells(water, head, atMs, model)).toEqual(measuredCells(water, head, atMs, model.distances[count]));
    });

    test('a forecast is searched as far as the measured distances go, past what could be travelled', () => {
        const head = group(1), far = {...model, distances: {one: table(3), two: table(3)}};
        expect(measuredReachM(head, atMs / 3, far.distances.one)).toBeGreaterThan(withinReachM(head, atMs / 3));
        const [moment] = makeForecast(water, head, far, [10]).moments;
        expect(moment).toEqual(writeMoment(measuredCells(water, head, atMs / 3, far.distances.one).cells));
    });

    test('what is spread evenly goes by the last report’s radius, whatever the first’s is', () => {
        const head = group(2), [first, last] = head.earlier;
        const wide = (a: number, b: number): Head => ({...head, earlier: [{...first!, accuracy: a}, {...last!, accuracy: b}]});
        const fine: WaterDistanceTable = {all: {cases: Array<number>(7).fill(100),
            water: Array.from({length: 7}, () => [0, 500, 800, 1100, 1500, 2000, 2500, 3200, 4500, 6000, 9000])}};
        const cells = (of: Head) => measuredCells(water, of, atMs, fine).cells;
        expect(cells(wide(5000, 200))).toEqual(cells(wide(200, 200)));
        expect(cells(wide(200, 5000))).not.toEqual(cells(wide(200, 200)));
    });

    test('three reports are forecast by the filter', () => {
        const head = group(3);
        expect(publishedCells(water, head, atMs, model)).toEqual(forecastCells(water, head, atMs, settings));
    });

    test('a forecast as the file holds it is made the same way', () => {
        const head = group(1), end = 0;
        const [moment] = makeForecast(water, head, model, [30]).moments;
        expect(moment).toEqual(writeMoment(measuredCells(water, head, end + atMs, model.distances.one).cells));
    });

    test('the measured distances put each share of the chance within its distance, around the last report', () => {
        const head = group(1);
        const {centre, cells} = measuredCells(water, head, atMs, model.distances.one);
        expect(centre).toEqual(head.lastPoint);
        expect(cells.reduce((sum, c) => sum + c.chance, 0)).toBeCloseTo(1, 10);
        const {bbox, cell} = forecastGridOf(water);
        const kmAway = (c: {col: number, row: number}) => Math.hypot(
            (bbox[0] + (c.col + 0.5) * cell[0] - centre[0]) * 111.32 * Math.cos(centre[1] * Math.PI / 180),
            (bbox[3] - (c.row + 0.5) * cell[1] - centre[1]) * 110.574);
        // To within the half kilometre a cell is wide.
        const within = (km: number) => cells.reduce((sum, c) => sum + (kmAway(c) <= km ? c.chance : 0), 0);
        expect(within(1)).toBeLessThan(0.5);
        expect(within(2)).toBeGreaterThan(0.5);
        expect(within(3.5)).toBeGreaterThan(0.9);
    });

    describe('about the last report', () => {
        /** Every share's distance at every horizon: nothing at all for a tenth, then 500 m, on to 6 km and 9 km. */
        const row = [0, 500, 800, 1100, 1500, 2000, 2500, 3200, 4500, 6000, 9000];
        const fine: WaterDistanceTable = {all: {cases: Array<number>(7).fill(100), water: Array.from({length: 7}, () => row)}};
        const reportOf = (accuracy: number): Head => {
            const head = group(1);
            return {...head, earlier: [{...head.earlier[0]!, accuracy}]};
        };
        const kx = 111.32 * Math.cos(48.2 * Math.PI / 180);
        /** The cells as densities, with each cell's distance from the report in km; open water, so the way by water is near the straight one. */
        function densities(head: Head, flatM?: number) {
            const {bbox, cell} = forecastGridOf(water);
            return measuredCells(water, head, atMs, fine, undefined, flatM).cells.map(c => ({
                ...c, perKm2: c.chance / c.waterKm2,
                km: Math.hypot((bbox[0] + (c.col + 0.5) * cell[0] - head.lastPoint[0]) * kx,
                    (bbox[3] - (c.row + 0.5) * cell[1] - head.lastPoint[1]) * 110.574),
            }));
        }
        /** A grid cell's half diagonal and a little more. */
        const MARGIN_KM = 0.6;
        /** The way by water, over the mask's cells and their diagonals, is up to about this much longer than the straight one. */
        const DETOUR = 1.09;
        const even = (cells: ReturnType<typeof densities>, km: number) => {
            const inside = cells.filter(c => c.km <= km / DETOUR - MARGIN_KM);
            const all = inside.map(c => c.perKm2);
            expect(inside.length).toBeGreaterThan(3);
            expect(Math.max(...all) / Math.min(...all)).toBeCloseTo(1, 9);
            expect(Math.max(...cells.filter(c => c.km <= km / DETOUR).map(c => c.perKm2))).toBeCloseTo(all[0]!, 9);
        };

        test('is even within 1,500 m where the report says it is finer, however near the table puts the next', () => {
            even(densities(reportOf(200)), 1.5);
            // From a point, the first cell takes a tenth of the chance.
            const point = densities(reportOf(200), 0);
            expect(Math.max(...point.map(c => c.perKm2))).toBeGreaterThan(2 * Math.max(...densities(reportOf(200)).map(c => c.perKm2)));
        });

        test('is even within the report’s own radius, past the table’s last distance too', () => {
            even(densities(reportOf(5000)), 5);
            even(densities(reportOf(17_000)), 17);
        });

        test('holds what the table puts there, and beyond it is as from a point', () => {
            const flat = densities(reportOf(5000)), point = densities(reportOf(5000), 0);
            const sum = (cells: typeof flat) => cells.reduce((total, c) => total + c.chance, 0);
            expect(sum(flat)).toBeCloseTo(1, 10);
            // The cells the edge of the radius crosses hold some of each.
            const beyond = (cells: typeof flat) => cells.filter(c => c.km > 5 + MARGIN_KM);
            expect(beyond(flat).length).toBeGreaterThan(3);
            expect(beyond(flat).map(c => [c.col, c.row, c.chance])).toEqual(beyond(point).map(c => [c.col, c.row, c.chance]));
            const near = (cells: typeof flat) => cells.filter(c => c.km <= 5 + MARGIN_KM);
            expect(sum(near(flat))).toBeCloseTo(sum(near(point)), 10);
        });
    });

    test('the measured distances put nothing on land', () => {
        const coast = shore();
        const head = headAt(coast, [-122.93, 48.05]);
        const {cells} = measuredCells(coast, head, atMs, model.distances.one);
        expect(cells.reduce((sum, c) => sum + c.chance, 0)).toBeCloseTo(1, 10);
        expect(cells.every(c => c.waterKm2 > 0)).toBe(true);
        // Land lies west of mask column 53 (grid column 10), but for column 2, which no water reaches.
        expect(cells.every(c => c.col >= 10)).toBe(true);
    });
});

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** The mask's cut that is checked in, and the whole mask where the forecast scoring has fetched it. */
const masks = [
    ['the checked-in cut of the mask', '../scripts/read-path/fixtures/water-mask/water-mask'],
    ['the whole mask, where fetched', '../node_modules/.cache/forecast/water-mask'],
] as const;

/**
 * Each pass, with water on either side of it, and the most the way by water between them can be
 * if it goes through the pass.
 */
const passes: [name: string, pass: LonLat, from: LonLat, to: LonLat, throughM: number][] = [
    ['Deception Pass', [-122.645, 48.406], [-122.665, 48.408], [-122.625, 48.405], 3500],
    ['Dodd Narrows', [-123.817, 49.135], [-123.825, 49.140], [-123.810, 49.128], 2200],
    ['Pole Pass', [-122.988, 48.601], [-123.0006, 48.5999], [-122.9781, 48.6007], 2300],
    ['Mosquito Pass', [-123.174, 48.590], [-123.175, 48.575], [-123.170, 48.603], 3800],
];

describe.each(masks)('narrow passes in %s', (_, stem) => {
    const fetched = existsSync(at(`${stem}.png`));
    let grid: WaterGrid;
    const load = () => grid ??= loadWaterGrid(at(`${stem}.png`), at(`${stem}.json`));
    const metresByWater = (from: LonLat, to: LonLat) => {
        const {c0, r0, w, metres} = waterDistanceField(load(), from, 20_000)!;
        return metres[(Math.floor(load().rowAt(to[1])) - r0) * w + Math.floor(load().colAt(to[0])) - c0]!;
    };

    test.skipIf(!fetched).each(passes)('%s is open: a cell with water, and chance gets through', (_name, pass, from, to, throughM) => {
        const block = ([lon, lat]: LonLat) => [Math.floor(load().colAt(lon) / BLOCK), Math.floor(load().rowAt(lat) / BLOCK)] as const;
        expect(load().isWater(...pass)).toBe(true);
        expect(waterKm2Of(load(), ...block(pass))).toBeGreaterThan(0);
        expect(metresByWater(from, to)).toBeLessThan(throughM);
        const {cells} = forecastCells(load(), headAt(load(), from), 30 * 60_000, settings);
        const [col, row] = block(to);
        expect(cells.find(c => c.col === col && c.row === row)?.chance).toBeGreaterThan(0);
    });

    // bd salish-2adm.5. The mask has about 1.1 km of land across the channel near its north end
    // (48.439° to 48.449° N), so no forecast goes through. This fails once the mask is fixed:
    // move the channel into `passes` then.
    test.skipIf(!fetched)('the Swinomish Channel is closed in the water mask, between La Conner and Padilla Bay', () => {
        const laConner: LonLat = [-122.497, 48.3925], padillaBay: LonLat = [-122.5131, 48.4491];
        expect(load().isWater(...laConner)).toBe(true);
        expect(load().isWater(...padillaBay)).toBe(true);
        // About 6.4 km apart, and farther than 20 km by water.
        expect(metresByWater(laConner, padillaBay)).toBe(Infinity);
    });
});

describe('the checked-in tables of measured distances', () => {
    /** Open water, about 110 km a side, in mask cells of about 150 m by 220 m: no table's forecast meets its edge. */
    const water = (() => {
        const size = 512;
        return new WaterGrid(new Uint8Array(size / 8 * size).fill(0xff), {bbox: [-123.75, 47.8, -122.25, 48.8], width: size, height: size,
            cell: [1.5 / size, 1 / size]});
    })();
    const at: LonLat = [-123, 48.3];
    const group = (reports: number, species: string): Head => ({
        earlier: Array.from({length: reports}, (_, i) => ({...report(at), id: `${i}`, observed_at_ms: 0})),
        species, speedKmph: forecastSpeedKmph(species), lastPoint: at,
    });
    const tables = ([['one', 1], ['two', 2]] as const).flatMap(([count, reports]) =>
        Object.keys(PUBLISHED.distances[count]).map(species => ({count, reports, species})));

    test.each(tables)('$count, $species: no share’s distance shrinks from one of the file’s horizons to the next', ({count, species}) => {
        const rows = PUBLISHED.distances[count][species]!.water;
        const read = FILE_HORIZONS_MIN.map(m => distancesAt(rows, m / 60));
        for (let h = 1; h < read.length; h++)
            read[h]!.forEach((distance, q) => expect(distance).toBeGreaterThanOrEqual(read[h - 1]![q]!));
    });

    test.each(tables)('$count, $species: the densest value of a forecast in open water never rises', ({reports, species}) => {
        const peaks = makeForecast(water, group(reports, species === 'all' ? 'Balaenoptera physalus' : species)).moments
            .map(({cells}) => Math.max(...cells));
        for (let h = 1; h < peaks.length; h++) expect(peaks[h]).toBeLessThanOrEqual(peaks[h - 1]!);
    });

    /** The distances from the report within which half and nine tenths of a killer whale's chance lie at 30 minutes. */
    test.each([[1, [3.5, 6.9]], [2, [2.9, 5.4]]] as const)('with %i reports, half and nine tenths lie within these distances', (reports, recorded) => {
        const {bbox, cell} = forecastGridOf(water);
        const away = publishedCells(water, group(reports, 'Orcinus orca'), 30 * 60_000).cells.map(c => ({chance: c.chance, km: Math.hypot(
            (bbox[0] + (c.col + 0.5) * cell[0] - at[0]) * 111.32 * Math.cos(at[1] * Math.PI / 180),
            (bbox[3] - (c.row + 0.5) * cell[1] - at[1]) * 110.574)})).sort((a, b) => a.km - b.km);
        const within = (share: number) => {
            let sum = 0;
            return +away.find(c => (sum += c.chance) >= share)!.km.toFixed(1);
        };
        expect([within(0.5), within(0.9)]).toEqual(recorded);
    });

    test('the file names the rule it was made by', () => {
        expect(MODEL_NAME).toBe('measured-distances-for-one-or-two-sightings-else-filter');
        expect(JSON.parse(forecastsFileText(water, [])).model).toBe(MODEL_NAME);
    });
});
