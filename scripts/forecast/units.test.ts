/** The pieces of the forecast scoring on made-up inputs. */
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { WaterGrid } from '../../src/sea-distance.ts';
import { encodePng } from '../read-path/water-mask.ts';
import { PUBLISHED } from '../../src/forecast-model.ts';
import { countOf, noneDroppedByCount, publishedCases } from './cases.ts';
import { wholeWaterGrid } from './fetch.ts';
import { headBranches, isPosition } from '../../src/forecast-head.ts';
import { daySegments } from '../../src/segments.ts';
import type { Occurrence } from '../../src/types.ts';
import { bandName, bandOf, neverShrinking, pooledUpward, QUANTILES, quantile, tableOf } from './measured.ts';
import { MODELS, SHARES } from './models.ts';
import { stepsOfDay } from './replay-steps.ts';
import { ruleSection, scoreRule, type RuleScored } from './rule.ts';
import { heldBy, HORIZON_SETS } from './fixed.ts';
import { replayShares } from './shares.ts';
import { areaOf, difference, inHeadline, summarise, type Scored } from './score.ts';
import { breakdowns } from './tables.ts';

/** A square of open water, 0.01 degrees a cell. */
const sea = new WaterGrid(new Uint8Array(13 * 100).fill(0xff), {bbox: [-123, 48, -122, 49], width: 100, height: 100, cell: [0.01, 0.01]});

describe('the densest cells holding a share', () => {
    /** Ten cells holding nine tenths evenly, but for how their sums were rounded, and a tenth spread thin over ten more. */
    const cells = Array.from({length: 20}, (_, i) => ({
        col: i, row: 0, waterKm2: 0.2, chance: i < 10 ? 0.09 * (1 + (i % 3 - 1) * 1e-14) : 0.01,
    }));

    test('are all the equally dense cells, whichever of them holds the next report', () => {
        for (let col = 0; col < 10; col++) expect(heldBy(cells, [col, 0]).held, `cell ${col}`).toEqual({50: true, 80: true, 90: true, 95: true});
        expect(heldBy(cells, [0, 0]).waterKm2).toBeCloseTo(2, 9);
    });

    test('leave out a cell that is less dense', () => {
        expect(heldBy(cells, [15, 0]).held).toEqual({50: false, 80: false, 90: false, 95: true});
    });

    test('leave out a point on no cell of the forecast', () => {
        expect(heldBy(cells, [50, 0]).held).toEqual({50: false, 80: false, 90: false, 95: false});
    });
});

/** A killer whale sighting `minute` minutes after noon, a little north of the one a minute before. */
function report(id: string, minute: number, follows?: string, fields: Record<string, unknown> = {}) {
    const at = (m: number) => new Date(Date.UTC(2026, 0, 1, 20, m)).toISOString();
    return {
        id, observed_at: at(minute), segment: 'a', ...(follows && {follows}), identifiers: [],
        taxon: {species_id: 1, scientific_name: 'Orcinus orca'}, location: {lon: -122.5, lat: 48.3 + minute / 2000},
        provider_slug: 'maplify', collection: 'Orca Network', accuracy: 1500, ...fields,
    };
}

describe('publishedCases', () => {
    const names = (cases: ReturnType<typeof publishedCases>) => cases.map(c => `${c.earlier.map(r => r.id).join('')}>${c.next.id}`).sort();

    test('counts once the cases two chains of a forked track share', () => {
        const file = [report('a', 0), report('b', 10, 'a'), report('c', 20, 'b'), report('d', 30, 'c'), report('e', 40, 'd'), report('f', 41, 'd')];
        expect(names(publishedCases(sea, '2026-01-01', file, noneDroppedByCount()))).toEqual(['a>b', 'ab>c', 'abc>d', 'abcd>e', 'abcd>f']);
    });

    test('drops a next report posted twice, and measures the horizon from the latest end', () => {
        const long = report('b', 10, 'a', {observed_until: report('x', 35).observed_at});
        const file = [report('a', 0), long, report('c', 20, 'b'), report('d', 50, 'c'), report('e', 51, 'd', {location: report('d', 50).location})];
        const dropped = noneDroppedByCount();
        const cases = publishedCases(sea, '2026-01-01', file, dropped);
        expect(names(cases)).toEqual(['a>b', 'ab>c', 'abc>d']);
        expect(cases.at(-1)!.horizonH).toBeCloseTo(15 / 60);
        expect(dropped['three or more'].repeat).toBe(1);
    });

    test('a bout heard before a fork that comes later may still end the chain', () => {
        const bout = report('b', 10, 'a', {provider_slug: 'orcasound', area_m: 6000, accuracy: 6000});
        const file = [report('a', 0), bout, report('c', 11, 'b'), report('d', 30, 'c'), report('e', 40, 'd'), report('f', 41, 'd')];
        for (const c of publishedCases(sea, '2026-01-01', file, noneDroppedByCount())) expect([...c.notEnd!]).toEqual([]);
    });
});

describe('cases from one and two earlier reports', () => {
    const names = (cases: ReturnType<typeof publishedCases>) => cases.map(c => `${c.earlier.map(r => r.id).join('')}>${c.next.id} ${countOf(c)}`).sort();

    test('a group with one report makes a case from its second', () => {
        expect(names(publishedCases(sea, '2026-01-01', [report('a', 0), report('b', 10, 'a')], noneDroppedByCount()))).toEqual(['a>b one']);
        expect(publishedCases(sea, '2026-01-01', [report('a', 0)], noneDroppedByCount())).toEqual([]);
    });

    test('a second report that repeats the first is no case, and counts among the earlier ones after it', () => {
        const file = [report('a', 0), report('b', 1, 'a', {location: report('a', 0).location}), report('c', 20, 'b')];
        const dropped = noneDroppedByCount();
        expect(names(publishedCases(sea, '2026-01-01', file, dropped))).toEqual(['ab>c two']);
        expect([dropped.one.repeat, dropped.two.repeat]).toEqual([1, 0]);
    });

    test('at a fork each branch counts its own reports, and the shared case is counted once', () => {
        const file = [report('a', 0), report('b', 10, 'a'), report('c', 20, 'a'), report('d', 30, 'c'), report('e', 40, 'd')];
        expect(names(publishedCases(sea, '2026-01-01', file, noneDroppedByCount()))).toEqual(
            ['a>b one', 'a>c one', 'ac>d two', 'acd>e three or more']);
    });
});

describe('relayed reports, which are not positions', () => {
    const relayed = {relays: 'somewhere'};
    const casesOfFile = (file: ReturnType<typeof report>[], dropped = noneDroppedByCount()) => publishedCases(sea, '2026-01-01', file, dropped);
    const names = (cases: ReturnType<typeof publishedCases>) => cases.map(c => `${c.earlier.map(r => r.id).join('')}>${c.next.id} ${countOf(c)}`).sort();
    /** The reports of each head of the file, as the build would forecast from them. */
    const heads = (file: ReturnType<typeof report>[]) => daySegments(file.map(r => ({...r, observed_at_ms: Date.parse(r.observed_at)}) as unknown as Occurrence))
        .flatMap(segment => headBranches(segment, isPosition)).map(branch => branch.map(r => r.id).join(''));

    test('are left out of the earlier reports, and the next report follows the one before them', () => {
        const file = [report('a', 0), report('b', 10, 'a', relayed), report('c', 30, 'b'), report('d', 40, 'c')];
        const cases = casesOfFile(file);
        expect(names(cases)).toEqual(['a>c one', 'ac>d two']);
        expect(cases.find(c => c.next.id === 'c')!.horizonH).toBeCloseTo(30 / 60);
        // The build forecasts from the same reports: at its end, and as the day stood before each next report.
        expect([heads(file.slice(0, 2)), heads(file.slice(0, 3)), heads(file)]).toEqual([['a'], ['ac'], ['acd']]);
    });

    test('are no next report, and are counted', () => {
        const dropped = noneDroppedByCount();
        expect(names(casesOfFile([report('a', 0), report('b', 10, 'a', relayed)], dropped))).toEqual([]);
        expect(dropped.one.nextRelayed).toBe(1);
    });

    test('make no case where there is no position before the next report', () => {
        expect(names(casesOfFile([report('a', 0, undefined, relayed), report('b', 10, 'a')]))).toEqual([]);
    });

    test('at a fork, branches that differ only in them make a case once', () => {
        const file = [report('a', 0), report('r', 10, 'a', relayed), report('b', 20, 'r'), report('c', 25, 'a')];
        expect(names(casesOfFile(file))).toEqual(['a>b one', 'a>c one']);
    });
});

describe('a case scored by the rule', () => {
    const scoredFrom = (...file: ReturnType<typeof report>[]) =>
        scoreRule(sea, PUBLISHED, publishedCases(sea, '2026-01-01', file, noneDroppedByCount()).at(-1)!, undefined, undefined, [[0, 30, 90]]);

    test('is made by the measured distances for one report, and set beside the filter', () => {
        const scored = scoredFrom(report('a', 0), report('b', 30, 'a'));
        expect([scored.count, scored.measured]).toEqual(['one', true]);
        expect(scored.models['rule']!.score).not.toBeCloseTo(scored.models['filterAlone']!.score, 3);
    });
});

test('the comparison with the distances from a point leaves out the cases that end in an area', () => {
    const made = {score: -2, held: {50: true, 80: true, 90: true, 95: true}, waterKm2: 1, noWater: 0, fromCentreM: 0, floored: false, missed: false};
    const caseOf = (count: RuleScored['count'], area: boolean, i: number): RuleScored => ({
        track: `${i}`, horizonH: 0.6, count, area, measured: !area && count !== 'three or more',
        models: new Proxy({}, {get: () => made}),
        sizes: HORIZON_SETS.map(() => ({bytes: 1, zstdBytes: 1})), peaks: [0, 0, 0], pointPeaks: [0, 0, 0],
    });
    const section = ruleSection([
        caseOf('one', false, 0), caseOf('one', true, 1), caseOf('two', false, 2), caseOf('two', true, 3), caseOf('two', true, 4),
        caseOf('three or more', false, 5),
    ], [1]);
    const compared = section.split('### About the last report')[1]!.split('###')[0]!;
    for (const count of ['one', 'two'])
        expect(compared).toMatch(new RegExp(`\\| ${count} \\| from a point \\| 1 \\|`));
});

describe('the steps a replayed day has', () => {
    test.each([
        ['2026-03-08', 276, '2026-03-08T08:00:00.000Z'],
        ['2026-11-01', 300, '2026-11-01T07:00:00.000Z'],
        ['2026-12-12', 288, '2026-12-12T08:00:00.000Z'],
    ])('%s has %i, the first at Pacific midnight', (date, count, midnight) => {
        const steps = stepsOfDay(date);
        expect([steps.length, new Date(steps[0]!).toISOString()]).toEqual([count, midnight]);
    });
});

describe('distances that never shrink with the horizon', () => {
    test('a run that falls takes its weighted mean, which keeps the mean of the whole', () => {
        const values = [1, 5, 3, 9], weights = [1, 3, 1, 1];
        const pooled = pooledUpward(values, weights);
        expect(pooled).toEqual([1, 4.5, 4.5, 9]);
        const mean = (of: number[]) => of.reduce((sum, v, i) => sum + v * weights[i]!, 0);
        expect(mean(pooled)).toBeCloseTo(mean(values));
        expect(pooledUpward([6, 4, 2], [1, 1, 1])).toEqual([4, 4, 4]);
    });

    test('a table is pooled share by share over its bands, each weighed by its cases', () => {
        const row = (metres: number) => QUANTILES.map(() => metres);
        const table = neverShrinking({all: {cases: [1, 3], water: [row(900), row(500)], line: [row(100), row(200)]}});
        expect(table['all']!.water).toEqual([row(600), row(600)]);
        expect(table['all']!.line).toEqual([row(100), row(200)]);
    });
});

describe('the shares of published forecasts', () => {
    // Noon Pacific is 20:00 UTC, which `report` counts from. The last report ends at 12:10, so
    // the file holds its group until 13:40.
    const day = (date: string) => date === '2026-01-01' ? [report('a', 0), report('b', 10, 'a')] : null;

    test('a group counts at every fifth minute from its report until 90 minutes after its last', () => {
        const {groups, total, unmeasured} = replayShares(sea, '2026-01-01', '2026-01-01', day);
        // 12:00 and 12:05 with one report; 12:10 to 13:40 with two.
        expect(groups).toEqual({one: 2, two: 19, 'three or more': 0});
        expect([total, unmeasured]).toEqual([21, 0]);
    });

    test("yesterday's groups are in the file until 01:00", () => {
        // 23:30 on the 1st is 07:30 UTC on the 2nd.
        const late = (date: string) => date === '2026-01-01' ? [report('a', 11 * 60 + 30)] : null;
        expect(replayShares(sea, '2026-01-02', '2026-01-02', late).groups.one).toBe(12);
    });

    test('a seal is in no forecast, and a whale of unknown speed is in one', () => {
        const of = (scientific_name: string) => () => [report('a', 0, undefined, {taxon: {species_id: 1, scientific_name}})];
        expect(replayShares(sea, '2026-01-01', '2026-01-01', of('Phoca vitulina')).total).toBe(0);
        const fin = replayShares(sea, '2026-01-01', '2026-01-01', of('Balaenoptera physalus'));
        expect([fin.total, fin.unmeasured]).toEqual([19, 19]);
    });
});

describe('measured distances', () => {
    test('a band runs from its lower edge up to but not including its upper one', () => {
        expect([9.9, 10, 89.9, 90].map(m => bandName(bandOf(m / 60)))).toEqual(['0-10 min', '10-20 min', '60-90 min', '90-120 min']);
        expect([10, 90].map(m => inHeadline({horizonH: m / 60}))).toEqual([true, false]);
    });

    test('quantile is the smallest value that enough of them do not pass', () => {
        expect([0.25, 0.5, 0.9, 1].map(q => quantile([1, 2, 3, 4], q))).toEqual([1, 2, 4, 4]);
    });

    test('a species with few cases in a band takes every species’ distances there', () => {
        const pairs = [
            ...Array.from({length: 20}, (_, i) => ({species: 'common', band: 0, water: 1000 + i, line: 900 + i})),
            {species: 'rare', band: 0, water: 9000, line: 9000},
        ];
        const table = tableOf(pairs);
        expect(table['rare']!.water[0]).toEqual(table['all']!.water[0]);
        expect(table['common']!.water[0]).toEqual([1001, 1003, 1005, 1007, 1009, 1011, 1013, 1015, 1017, 1018, 1019]);
    });
});

/** A case where every model scores alike but the first, which scores `better` more. */
function scored(i: number, horizonMin: number, better: number): Scored {
    return {
        track: `t${i % 7}`, species: 'Orcinus orca', horizonH: horizonMin / 60, area: 'elsewhere', kind: 'the rest',
        crossesLand: false, sameSource: true,
        models: Object.fromEntries(MODELS.map((m, k) => [m.name, {
            score: -2 + (k === 0 ? better : 0), held: Object.fromEntries(SHARES.map(s => [s, true])),
            waterKm2: 1, noWater: 0, fromCentreM: 100, floored: false,
        }])),
    };
}

test('a difference is paired by case, and its seeded interval is the same twice', () => {
    const cases = Array.from({length: 30}, (_, i) => scored(i, 20, i % 3));
    const [a, b] = [MODELS[0]!.name, MODELS[1]!.name];
    const once = difference(cases, a, b);
    expect(once.by).toBe(1);
    expect(once.low).toBeLessThanOrEqual(1);
    expect(once.high).toBeGreaterThanOrEqual(1);
    expect(difference(cases, a, b)).toEqual(once);
    expect(difference(cases.slice(0, 19), a, b)).toEqual({by: expect.any(Number)});
});

test('a band’s count in the tables is the number of cases in it', () => {
    const text = breakdowns([10, 10, 19, 20].map((m, i) => scored(i, m, 0)));
    expect(text).toContain('| 10-20 min (3) |');
    expect(text).toContain('| 20-30 min (1) |');
});

test('no cases is an error, not a table or a report of nothing', () => {
    expect(() => tableOf([])).toThrow(/no tuning cases/);
    expect(() => summarise([], MODELS[0]!.name)).toThrow(/no cases/);
});

test('the cached water mask is fetched again when the style names another', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'forecast-mask-'));
    onTestFinished(() => { rmSync(dir, {recursive: true, force: true}); vi.unstubAllGlobals(); });
    const served = new Map<string, Uint8Array>();
    const named = (name: string, extension: string, bytes: Uint8Array) => {
        const url = `https://example.org/${name}-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${extension}`;
        served.set(url, bytes);
        return url;
    };
    vi.stubGlobal('fetch', async (url: string) => new Response(served.get(url) as Uint8Array<ArrayBuffer>));
    const style = path.join(dir, 'style.json');
    /** A style naming a mask of one cell, water or land. */
    const name = (water: number) => {
        const mask = named('mask', 'png', encodePng({width: 1, height: 1, bitDepth: 1, data: new Uint8Array([water])}));
        const grid = named('grid', 'json', Buffer.from(JSON.stringify({water: 1, bbox: [0, 0, 1, 1], width: 1, height: 1, cell: [1, 1]})));
        writeFileSync(style, JSON.stringify({metadata: {'salishsea:water': {mask, grid}}}));
    };
    name(0x80);
    expect((await wholeWaterGrid(style, dir)).isWaterCell(0, 0)).toBe(true);
    name(0);
    expect((await wholeWaterGrid(style, dir)).isWaterCell(0, 0)).toBe(false);
});

test('where the two boxes meet, off the west side of Whidbey, is Admiralty Inlet’s', () => {
    expect(areaOf([-122.78, 48.4])).toBe('Admiralty Inlet and Whidbey');
});
