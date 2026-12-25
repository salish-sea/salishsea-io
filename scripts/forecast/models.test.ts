/** The newer models' arithmetic on made-up inputs: the finer shape, the filter and the spreading. */
import { describe, expect, test } from 'vitest';

import { WaterGrid, type LonLat } from '../../src/sea-distance.ts';
import type { Case, Report } from './cases.ts';
import { ahead, predicted } from '../../src/forecast-filter.ts';
import { METRES_PER_DEGREE_LAT, METRES_PER_DEGREE_LON_AT_EQUATOR } from '../../src/forecast-head.ts';
import { cellsAround, waterDistances, type Cells } from './grid.ts';
import { evenShare } from './fixed.ts';
import { COARSE, FEWEST_OTHER_SOURCE, pooled, QUANTILES, tableOf } from './measured.ts';
import { MODELS, spreading, type Situation, type Tuned } from './models.ts';
import { verdicts, type Scored } from './score.ts';
import { linksOf, spread } from './spread.ts';
import { keptTable, overall } from './tables.ts';
import { bestThatHolds } from './tune.ts';

/** Cells of about 110 m east and west and north and south, land where `land` says. */
function grid(land: (col: number, row: number) => boolean = () => false): WaterGrid {
    const width = 400, height = 400, stride = width / 8;
    const bits = new Uint8Array(stride * height);
    for (let row = 0; row < height; row++) for (let col = 0; col < width; col++)
        if (!land(col, row)) bits[row * stride + (col >> 3)]! |= 0x80 >> (col & 7);
    return new WaterGrid(bits, {bbox: [-123, 48, -122.4, 48.4], width, height, cell: [0.0015, 0.001]});
}

const CENTRE: LonLat = [-122.7, 48.2];
const KX = METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(48.2 * Math.PI / 180);
/** A point so many metres east and north of the centre. */
const off = (east: number, north: number): LonLat => [CENTRE[0] + east / KX, CENTRE[1] + north / METRES_PER_DEGREE_LAT];

/** A killer whale sighting at a point, `minute` minutes on. */
function report(minute: number, [lon, lat]: LonLat, accuracy = 1500): Report {
    return {
        id: `${minute}`, observed_at_ms: minute * 60_000, location: {lon, lat}, accuracy,
        provider_slug: 'maplify', taxon: {scientific_name: 'Orcinus orca'},
    } as unknown as Report;
}

/** A group heading north, 1 km every 10 minutes, its last report at the centre; the next is asked for `after` minutes on. */
function heading(after: number): Case {
    const earlier = [-3, -2, -1, 0].map(i => report(30 + i * 10, off(0, i * 1000), 200));
    return {
        track: 't', species: 'Orcinus orca', speedKmph: 6.8, earlier, next: report(30 + after, off(0, after * 100)),
        horizonH: after / 60, lastPoint: CENTRE, nextPoint: off(0, after * 100),
    };
}

/** The chance's total, its mean offset from the centre in metres, and its variance along each axis. */
function moments(cells: Cells, chance: Float64Array) {
    let total = 0, east = 0, north = 0, ee = 0, nn = 0;
    chance.forEach((p, k) => {
        const x = (k % cells.size - cells.half) * 500, y = (Math.floor(k / cells.size) - cells.half) * 500;
        total += p; east += p * x; north += p * y; ee += p * x * x; nn += p * y * y;
    });
    return {total, east, north, varianceEast: ee - east * east, varianceNorth: nn - north * north};
}

/** All the chance in the middle cell, moved and spread for an hour. */
function spreadFromCentre(water: WaterGrid, rate: number, drift: (from: number, to: number) => [number, number] = () => [0, 0]) {
    const cells = cellsAround(water, CENTRE, 8000);
    const open = [...cells.water.keys()].filter(k => cells.water[k] === 1);
    const start = new Float64Array(cells.water.length);
    start[cells.half * cells.size + cells.half] = 1;
    const chance = spread(start, linksOf(water, cells, open), open, {seconds: 3600, rate, drift});
    return {cells, chance, ...moments(cells, chance)};
}

describe('spreading', () => {
    test('on open water stays centred, sums to one and gains the variance asked for', () => {
        const {total, east, north, varianceEast, varianceNorth} = spreadFromCentre(grid(), 300);
        expect(total).toBeCloseTo(1, 10);
        expect(east).toBeCloseTo(0, 6);
        expect(north).toBeCloseTo(0, 6);
        expect(varianceEast / (300 * 3600)).toBeCloseTo(1, 2);
        expect(varianceNorth / (300 * 3600)).toBeCloseTo(1, 2);
    });

    test('drifts by whole cells without spreading of itself', () => {
        // 3 km east over the hour.
        const {total, east, north, varianceEast} = spreadFromCentre(grid(), 0, (from, to) => [(to - from) * 3000 / 3600, 0]);
        expect(total).toBeCloseTo(1, 10);
        expect(Math.abs(east - 3000)).toBeLessThanOrEqual(250);
        expect(north).toBe(0);
        expect(varianceEast).toBeCloseTo(0, 6);
    });

    test('a drift of exactly half a cell a step ends, and goes the whole way', () => {
        // 250 m in each step of three minutes.
        const {total, east} = spreadFromCentre(grid(), 0, (from, to) => [(to - from) * 250 / 180, 0]);
        expect(total).toBeCloseTo(1, 10);
        expect(Math.abs(east - 5000)).toBeLessThanOrEqual(250);
    });

    test('none crosses a wall of land, drifting or not', () => {
        // One 110 m cell thick, so narrower than the forecast's cells, about 1 km east of the centre.
        const wall = Math.floor(grid().colAt(off(1000, 0)[0]));
        const {cells, chance, total} = spreadFromCentre(grid(col => col === wall), 600, (from, to) => [(to - from) * 3000 / 3600, 0]);
        expect(total).toBeCloseTo(1, 10);
        const beyond = chance.reduce((sum, p, k) => sum + ((k % cells.size - cells.half) * 500 > 1100 ? p : 0), 0);
        expect(beyond).toBe(0);
    });

    test('the drift is the filter’s velocity, trusted in part and fading', () => {
        const c = heading(30);
        const {drift, seconds, rate} = spreading(c, {wander: 1, trust: 0.5, persistMin: 30}, {wander: 1, persistMin: 30});
        expect(seconds).toBe(1800);
        expect(rate).toBeCloseTo((6.8 / 3.6) ** 2 * 1800);
        const [east, north] = drift(0, 1800);
        expect(east).toBeCloseTo(0);
        // Half of the metres a velocity of about 1.6 m/s covers while fading with a 30-minute persistence time.
        expect(north).toBeGreaterThan(800);
        expect(north).toBeLessThan(1100);
        expect(spreading(c, {wander: 1, trust: 0, persistMin: 30}, {wander: 1, persistMin: 30}).drift(0, 1800)).toEqual([0, 0]);
    });
});

describe('the filter', () => {
    test('moves its centre ahead along a straight track', () => {
        const [lon, lat] = predicted(heading(20), heading(20).next.observed_at_ms, {wander: 1, persistMin: 60}).centre;
        expect((lon - CENTRE[0]) * KX).toBeCloseTo(0, 0);
        // At 100 m a minute the group would be 2 km on; a velocity that fades falls a little short.
        const north = (lat - CENTRE[1]) * METRES_PER_DEGREE_LAT;
        expect(north).toBeGreaterThan(1500);
        expect(north).toBeLessThan(2000);
    });

    test('carries velocity and variance ahead as the research note has it', () => {
        const then = ahead({position: [0, 0], velocity: [2, 0], pp: 100, pv: 0, vv: 1}, 600, 600, 1);
        const f = Math.exp(-1);
        expect(then.position[0]).toBeCloseTo(2 * 600 * (1 - f));
        expect(then.velocity[0]).toBeCloseTo(2 * f);
        expect(then.vv).toBeCloseTo(1);
        expect(then.pp).toBeCloseTo(100 + (600 * (1 - f)) ** 2 + 600 ** 2 * (2 - 3 + 4 * f - f * f));
    });
});

describe('the measured distances', () => {
    const table = tableOf(Array.from({length: 100}, (_, i) => ({species: 'Orcinus orca', band: 2, water: 60 * (i + 1), line: 60 * (i + 1)})));
    const tuned: Tuned = {
        distances: table, otherSource: table, filter: {wander: 1, persistMin: 60},
        spread: {wander: 1, trust: 1, persistMin: 60}, noDrift: {wander: 1, trust: 0, persistMin: 10},
        filterHeld: {wander: 1, persistMin: 60, widen: 2}, spreadHeld: {wander: 2, trust: 1, persistMin: 60},
    };

    test('the finer shape puts each tenth of its chance within its own distance', () => {
        const water = grid(), c = heading(25);
        const cells = cellsAround(water, CENTRE, 16_000);
        const situation: Situation = {cells, water: (from, radiusM) => waterDistances(water, from, radiusM), links: () => new Int32Array()};
        const {chance} = MODELS.find(m => m.name === 'measuredFine')!.plan(c, tuned).forecast(situation);
        const metres = waterDistances(water, CENTRE, 16_000).cells(cells);
        for (const share of QUANTILES) {
            const within = table['all']!.water[2]![QUANTILES.indexOf(share)]!;
            expect(chance.reduce((sum, p, k) => sum + (metres[k]! <= within ? p : 0), 0)).toBeCloseTo(share, 10);
        }
        expect(COARSE.every(share => QUANTILES.includes(share))).toBe(true);
    });

    test('both spreading models total one though the measured shape goes farther than the reach', () => {
        const water = grid();
        for (const after of [0, 1]) {
            // A report good to 200 m reaches about 3.5 km in a minute; the shape goes to about 6 km.
            const c = heading(after);
            const cells = cellsAround(water, CENTRE, 16_000);
            const situation: Situation = {
                cells, water: (from, radiusM) => waterDistances(water, from, radiusM), links: open => linksOf(water, cells, open),
            };
            for (const name of ['spread', 'spreadNoDrift']) {
                const {chance} = MODELS.find(m => m.name === name)!.plan(c, tuned).forecast(situation);
                expect(chance.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
            }
        }
    });

    test('where every species together has too few cases in a band, the bands beside it are taken too', () => {
        const pairs = [
            ...Array.from({length: 40}, () => ({species: 'a', band: 0, water: 1000, line: 1000})),
            ...Array.from({length: 10}, () => ({species: 'a', band: 1, water: 2000, line: 2000})),
            ...Array.from({length: 25}, () => ({species: 'a', band: 2, water: 3000, line: 3000})),
        ];
        expect(pooled(pairs, 1, FEWEST_OTHER_SOURCE)).toMatchObject({from: 0, to: 2});
        const made = tableOf(pairs, FEWEST_OTHER_SOURCE);
        expect(made['a']!.cases.slice(0, 3)).toEqual([40, 10, 25]);
        expect(made['a']!.water[1]).toEqual(made['all']!.water[1]);
        expect(made['a']!.water[1]![0]).toBe(1000);
        expect(made['a']!.water[1]!.at(-1)).toBe(3000);
    });
});

test('a model is kept if it beats the best kept before it by more than chance and its nine-in-ten water is honest', () => {
    const scores = {first: -3, better: -2, sharp: -1, later: -1.5};
    const nineInTen: Record<string, number> = {first: 0.5, better: 0.9, sharp: 0.5, later: 0.9};
    const cases = Array.from({length: 40}, (_, i): Scored => ({
        track: `t${i}`, species: 'Orcinus orca', horizonH: 0.5, area: 'elsewhere', kind: 'the rest', crossesLand: false, sameSource: true,
        models: Object.fromEntries(Object.entries(scores).map(([name, score]) => [name, {
            score, held: {90: i < nineInTen[name]! * 40}, waterKm2: 1, noWater: 0, fromCentreM: 0, floored: false,
        }])),
    }));
    expect(verdicts(cases, Object.keys(scores)).map(v => [v.model, v.against, v.kept])).toEqual([
        ['better', 'first', true], ['sharp', 'better', false], ['later', 'better', true],
    ]);
});

test('the settings tuned to hold are the best-scoring of those that hold, else the nearest to nine in ten', () => {
    const trial = (settings: string, score: number, held: number) => ({settings, score, held});
    expect(bestThatHolds([trial('sharp', -1, 0.7), trial('good', -2, 0.86), trial('wide', -3, 0.9), trial('all', -1.5, 0.99)]))
        .toMatchObject({settings: 'good', met: true});
    expect(bestThatHolds([trial('sharp', -1, 0.7), trial('near', -2, 0.84)])).toMatchObject({settings: 'near', met: false});
});

test('a set with no cases says so in place of its tables', () => {
    expect(keptTable([])).toBe('No cases.');
    expect(overall([])).toBe('No cases.');
});

test('the even part is even over the water within reach, not over its cells, which differ in area', () => {
    // Two cells near the next report, one of them out of reach, in a reach of 10 km².
    expect(evenShare([{km2: 2, reached: true}, {km2: 1, reached: false}], 10)).toBeCloseTo(0.2);
    expect(evenShare([{km2: 0.5, reached: true}, {km2: 1.5, reached: true}], 10)).toBeCloseTo(0.2);
});
