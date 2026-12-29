/** The cases of hydrophones' forecasts, on made-up days. */
import { describe, expect, test } from 'vitest';

import { PUBLISHED } from '../../src/forecast-model.ts';
import { WaterGrid } from '../../src/sea-distance.ts';
import { CETACEA } from '../../src/stretches.ts';
import type { StretchDay } from '../../src/types.ts';
import { byWater, hydrophoneCases, inStraightLine, saysOnlyHeard, type Days } from './hydrophone-cases.ts';
import { distancesOf, groupedBy, HEARD_MODELS, heldAndMissed, scoreHeard } from './hydrophones.ts';

const ORCA = 'SSA:0000900';
const names = new Map([[ORCA, 'Orcinus orca'], [CETACEA, 'Cetacea']]);

/** A square of water, 0.01 degrees a cell, its north edge at 49 and its west at 123 W; `land` says which cells are not water. */
function gridWith(land: (col: number, row: number) => boolean = () => false) {
    const bits = new Uint8Array(13 * 100);
    for (let row = 0; row < 100; row++)
        for (let col = 0; col < 100; col++) if (!land(col, row)) bits[row * 13 + (col >> 3)]! |= 128 >> (col & 7);
    return new WaterGrid(bits, {bbox: [-123, 48, -122, 49], width: 100, height: 100, cell: [0.01, 0.01]});
}
const sea = gridWith();

/** Minutes after noon Pacific on 1 January 2026. */
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 20, minute)).toISOString();

const PHONE = {id: 'feed_a', name: 'A', location: {lat: 48.5, lon: -122.5}};

/** A stretch file for one hydrophone with a detection of `species` at each of these minutes. */
function heard(minutes: number[], species = ORCA): StretchDay {
    return {
        hydrophones: [{...PHONE, slug: 'a', hearing_range_m: 6000, overlaps: [],
            detections: minutes.map(m => [Date.parse(at(m)) / 1000, species, 1, 0])}],
        stretches: [{species} as StretchDay['stretches'][number]],
        species: {},
    };
}

/** A sighting `minute` minutes after noon, `north` kilometres north of the hydrophone. */
function sighting(id: string, minute: number, fields: Record<string, unknown> = {}, north = 2) {
    return {
        id, observed_at: at(minute), identifiers: [], taxon: {species_id: 1, scientific_name: 'Orcinus orca ater'},
        location: {lon: PHONE.location.lon, lat: PHONE.location.lat + north / 111.2},
        provider_slug: 'maplify', collection: 'Orca Network', accuracy: 1500, ...fields,
    };
}

const made = (reports: ReturnType<typeof sighting>[], stretches: StretchDay, grid = sea, near = byWater(grid)) => {
    const days: Days = {reports: d => d === '2026-01-01' ? reports : null, stretches: d => d === '2026-01-01' ? stretches : null};
    return hydrophoneCases(grid, ['2026-01-01'], days, names, near);
};
const pairs = ({cases}: ReturnType<typeof made>) => cases.map(c => `${c.next.id} after ${(c.next.observed_at_ms - c.earlier[0]!.observed_at_ms) / 60_000}`);

describe('hydrophoneCases', () => {
    test('pairs a sighting with the latest detection before it, as a bout with the hearing range as its radius', () => {
        const {cases} = made([sighting('s', 40)], heard([0, 10, 50]));
        expect(pairs({cases} as ReturnType<typeof made>)).toEqual(['s after 30']);
        expect(cases[0]).toMatchObject({hydrophone: 'A', heard: ORCA, track: '2026-01-01 A', species: 'Orcinus orca'});
        expect(cases[0]!.earlier).toMatchObject([{area_m: 6000, accuracy: 6000, location: PHONE.location}]);
        expect(cases[0]!.horizonH).toBeCloseTo(0.5);
    });

    test('only the first sighting after a detection makes a case with it', () => {
        const result = made([sighting('a', 10), sighting('b', 20), sighting('c', 40)], heard([0, 30]));
        expect(pairs(result)).toEqual(['a after 10', 'c after 10']);
        expect(result.dropped.alreadyUsed).toBe(1);
    });

    test('a relayed report and a bout are not sightings, and leave the detection for the next one', () => {
        const result = made([
            sighting('relayed', 5, {relays: 'a'}),
            sighting('bout', 6, {provider_slug: 'orcasound', area_m: 6000, accuracy: 6000}),
            sighting('seen', 20),
        ], heard([0]));
        expect(pairs(result)).toEqual(['seen after 20']);
        expect(result.dropped).toMatchObject({relayed: 1, bout: 1, alreadyUsed: 0});
    });

    test('a sighting 120 minutes or more after the detection is no case', () => {
        expect(pairs(made([sighting('s', 119)], heard([0])))).toEqual(['s after 119']);
        const late = made([sighting('s', 120)], heard([0]));
        expect(late.cases).toEqual([]);
        expect(late.dropped.tooLate).toBe(1);
    });

    test('a sighting is near within 20 km, and its case keeps how far it is', () => {
        const [c] = made([sighting('s', 10, {}, 19.8)], heard([0])).cases;
        expect(c!.metres / 1000).toBeCloseTo(19.8, 1);
        expect(made([sighting('s', 10, {}, 20.2)], heard([0])).cases).toEqual([]);
    });

    test('the distance a case keeps is the way round land', () => {
        // Land across the square 3 to 4 km north, open east of 122.5 W by a few cells.
        const walled = gridWith((col, row) => row === 46 && col < 55);
        const reports = [sighting('s', 10, {}, 8)];
        const [round] = made(reports, heard([0]), walled).cases;
        const [straight] = made(reports, heard([0]), walled, inStraightLine).cases;
        expect(straight!.metres / 1000).toBeCloseTo(8, 1);
        expect(round!.metres).toBeGreaterThan(straight!.metres + 500);
    });

    test('by water the way round land counts, and in a straight line it does not', () => {
        // Land across the square 3 to 4 km north of the hydrophone, open only far to the east.
        const walled = gridWith((col, row) => row === 46 && col < 80);
        const reports = [sighting('s', 10, {}, 8)];
        expect(made(reports, heard([0]), walled).cases).toEqual([]);
        expect(made(reports, heard([0]), walled, inStraightLine).cases).toHaveLength(1);
    });

    test('a sighting is of what was heard by species, and any whale where only a whale was heard', () => {
        const humpback = sighting('h', 10, {taxon: {species_id: 2, scientific_name: 'Megaptera novaeangliae'}});
        expect(made([humpback], heard([0])).cases).toEqual([]);
        expect(made([humpback], heard([0], CETACEA)).cases).toHaveLength(1);
    });

    test('a detection late one day is paired with a sighting early the next only until 01:00, as the build reads it', () => {
        // Heard at 23:40 Pacific, and seen at 00:59 or at 01:00 the next day.
        const early = (minute: number) => hydrophoneCases(sea, ['2026-01-02'], {
            reports: d => d === '2026-01-02' ? [sighting('s', minute)] : null,
            stretches: d => d === '2026-01-01' ? heard([11 * 60 + 40]) : null,
        }, names, byWater(sea));
        const before = early(12 * 60 + 59);
        expect(before.cases.map(c => [c.track, Math.round(c.horizonH * 60)])).toEqual([['2026-01-01 A', 79]]);
        const from = early(13 * 60);
        expect(from.cases).toEqual([]);
        expect(from.dropped.notPublished).toBe(1);
    });

    test('a seal is nothing a hydrophone that heard only a whale can have heard', () => {
        const seal = sighting('seal', 10, {taxon: {species_id: 3, scientific_name: 'Phoca vitulina'}});
        const result = made([seal], heard([0], CETACEA));
        expect(result.cases).toEqual([]);
        expect(Object.values(result.dropped).every(n => n === 0)).toBe(true);
    });

    test('a report ignored is taken for no sighting', () => {
        const days: Days = {reports: () => [sighting('calls', 5, {body: '[Orca Network] J pod calls'}), sighting('seen', 20)], stretches: () => heard([0])};
        const {cases} = hydrophoneCases(sea, ['2026-01-01'], days, names, byWater(sea), saysOnlyHeard);
        expect(cases.map(c => c.next.id)).toEqual(['seen']);
    });
});

test('every forecast of a hydrophone gives a sighting beside it a chance, and holds it', () => {
    const [c] = made([sighting('s', 15, {}, 0.5)], heard([0])).cases;
    const {models} = scoreHeard(sea, PUBLISHED, c!);
    expect(Object.keys(models)).toEqual(HEARD_MODELS.map(([key]) => key));
    for (const model of Object.values(models)) {
        expect(Number.isFinite(model.score)).toBe(true);
        expect(model.held[50]).toBe(true);
    }
});

describe('the breakdowns', () => {
    test('groups by a property, in order of its values', () => {
        expect(groupedBy([3, 1, 2, 4], n => n % 2 ? 'odd' : 'even')).toEqual([['even', [2, 4]], ['odd', [3, 1]]]);
    });

    test('gives the share inside the hearing range and the percentiles of distance', () => {
        // Ten sightings 1 to 10 km off, the last two of a hydrophone that hears farther.
        const cases = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(n => ({metres: n * 1000, rangeM: n > 8 ? 6000 : 5000}));
        expect(distancesOf(cases)).toEqual({cases: 10, rangeM: [5000, 6000], inside: 0.5, atM: [5000, 8000, 9000, 10_000]});
    });

    test('sets the sightings the nine-in-ten water held beside those it missed', () => {
        const of = (metres: number, held: boolean) => ({metres, models: {published: {held: {90: held}} as never}});
        const [held, missed] = heldAndMissed([of(1000, true), of(9000, false), of(2000, true), of(3000, true), of(4000, true)]);
        expect([held!.name, held!.cases.length, held!.quartilesM]).toEqual(['held', 4, [1000, 2000, 3000]]);
        expect([missed!.name, missed!.cases.length, missed!.quartilesM]).toEqual(['missed', 1, [9000, 9000, 9000]]);
        expect(heldAndMissed([of(1000, true)])[1]!.quartilesM).toBeNull();
    });
});
