/**
 * A subject's encounters are the map's travel segments that hold a report of it (decision
 * 098): two tracks far apart on one day are two encounters, a report on the same track
 * that doesn't name the subject is counted in it, and a day without a report of any
 * subject is never read.
 */

import { describe, test, expect, afterAll, beforeAll } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import type { Encounter } from '../../src/encounter.ts';
import { dedupeOccurrenceLinks } from '../../src/catalog.ts';
import { calfFirsts, writeEncounters } from './encounters.ts';
import { writeDays } from './occurrence-days.ts';

const BIGGS = {scientific_name: 'Orcinus orca rectipinnus', vernacular_name: "Bigg's killer whale", species_id: 1, entity_id: null};

/** A report as a day's file holds it, with only what the summary reads set. */
function report(id: string, observed_at: string, lon: number, lat: number, more: object = {}) {
    return {
        id, observed_at, url: `https://example.org/${id}`, body: null, count: null, identifiers: null, vitality: null,
        location: {lon, lat}, photos: [], provider: 'Maplify', provider_slug: 'maplify', collection: 'Orca Network',
        taxon: BIGGS, direction: null, confirmation: 'confirmed', ...more,
    };
}

const OCCURRENCES = [
    // 1 October 2026 (Pacific), Dalco Passage: one track of three reports, one naming the
    // matriline, one naming T065A5, and one naming nobody.
    report('dalco-1', '2026-10-01T17:00:00+00:00', -122.50, 47.33, {identifiers: ['T65As']}),
    report('dalco-2', '2026-10-01T17:30:00+00:00', -122.51, 47.34, {provider: 'SalishSea.io', provider_slug: 'direct', collection: null}),
    report('dalco-3', '2026-10-01T18:00:00+00:00', -122.52, 47.35, {identifiers: ['T65A5'],
        photos: [{src: 'https://example.org/p.jpg', thumb: null, attribution: 'A. Observer', mimetype: null, license: null}]}),
    // The same day, 90 km north in Saratoga Passage: a track of its own, whose report only
    // possibly names T065A5 ("possibly T65A5").
    report('saratoga-1', '2026-10-01T19:00:00+00:00', -122.50, 48.15, {identifiers: ['T65A5?']}),
    // 20:00 on 2 October in Haro Strait, naming the calf: already 3 October in UTC, a day with no
    // file, so the encounters find it only if they look for it on the Pacific day.
    report('haro-evening', '2026-10-03T03:00:00+00:00', -123.20, 48.60, {identifiers: ['T65A6']}),
    // 2 October: a report of nobody, and the evening report below.
    report('quiet-1', '2026-10-02T19:00:00+00:00', -123.0, 48.5),
];

// 2 is a calf born in 2026, a member of matriline 10 (salish-fwyt.4.2).
const INDIVIDUALS = [{id: 1, entity_id: 'SSA:0010197', primary_designation: 'T065A5', born_earliest: null},
    {id: 2, entity_id: 'SSA:0010198', primary_designation: 'T065A6', born_earliest: 2026}];
const MEMBERS = [{group_id: 10, individual_id: 1, innermost_group_id: 10}, {group_id: 10, individual_id: 2, innermost_group_id: 10}];
const GROUPS = [{id: 10, kind: 'matriline', entity_id: 'SSA:0002163'}, {id: 11, kind: 'pod', entity_id: 'SSA:0000500'}];
const link = (occurrence_id: string, via_group: string | null = null) => ({
    occurrence_id, observed_at: OCCURRENCES.find(o => o.id === occurrence_id)!.observed_at,
    location: null, is_present: true, status: 'candidate', via_group,
});
const INDIVIDUAL_LINKS = [
    {individual_id: 1, ...link('dalco-1', 'T065A')},
    {individual_id: 1, ...link('dalco-3')},
    {individual_id: 1, ...link('saratoga-1'), certainty: 'possible'},
    // Rejected: not a report of it.
    {individual_id: 1, ...link('quiet-1'), status: 'rejected'},
    // The calf: reached through its matriline at Dalco Passage, then named itself at Saratoga.
    {individual_id: 2, ...link('dalco-1', 'T065A')},
    {individual_id: 2, ...link('saratoga-1')},
    {individual_id: 2, ...link('haro-evening')},
];
// The matriline's own report, and its members' direct claims, as derive/profile-links.sql
// writes them (salish-fwyt.7).
const GROUP_LINKS = [
    {social_group_id: 10, ...link('dalco-1')},
    {social_group_id: 10, ...link('dalco-3'), via_member: 'T065A5'},
    {social_group_id: 10, ...link('saratoga-1'), via_member: 'T065A5', certainty: 'possible'},
    {social_group_id: 10, ...link('saratoga-1'), via_member: 'T065A6'},
];

let out: string;
let snapshotFile: string;
let fixtureDir: string;

beforeAll(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'read-path-encounters-'));
    fixtureDir = dir;
    const snapshot = path.join(dir, 'snapshot.duckdb');
    snapshotFile = snapshot;
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run('CREATE SCHEMA store.build');
    await conn.run('CREATE SCHEMA store.snapshot');
    const docs = async (table: string, rows: object[]) => {
        await conn.run(`CREATE TABLE ${table} (doc VARCHAR)`);
        for (const row of rows) await conn.run(`INSERT INTO ${table} VALUES ('${JSON.stringify(row).replaceAll("'", "''")}')`);
    };
    await docs('store.snapshot.individuals', INDIVIDUALS);
    await docs('store.snapshot.social_groups', GROUPS);
    await docs('store.build.individual_occurrences', INDIVIDUAL_LINKS);
    await docs('store.build.group_occurrences', GROUP_LINKS);
    await docs('store.snapshot.matriline_members', MEMBERS);
    await conn.run('CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR)');
    for (const o of OCCURRENCES)
        await conn.run(`INSERT INTO store.build.occurrences VALUES ('${o.id}', '${o.observed_at}', '${JSON.stringify(o).replaceAll("'", "''")}')`);
    // What the day files' task reads beside the reports (decision 134); nothing here needs it.
    await conn.run('CREATE TABLE store.build.occurrence_animals (id VARCHAR, observed_at TIMESTAMPTZ, animals VARCHAR[])');
    await conn.run('CREATE TABLE store.snapshot.day_clock (day VARCHAR, now TIMESTAMPTZ)');
    await conn.run('DETACH store');
    conn.closeSync();
    // The encounters read the day files the build writes from the same snapshot.
    await writeDays(snapshot, path.join(dir, 'export'), null);
    await writeEncounters(snapshot, path.join(dir, 'export'));
    out = path.join(dir, 'export', 'encounters');
});

afterAll(async () => { await rm(fixtureDir, {recursive: true, force: true}); });

const encounters = async (file: string): Promise<Encounter[]> => JSON.parse(await readFile(path.join(out, file), 'utf8'));

describe('writeEncounters', () => {
    test('writes a file for every subject with a page, and only those', async () => {
        expect((await readdir(path.join(out, 'individuals'))).sort()).toEqual(['0010197.json', '0010198.json']);
        expect(await readdir(path.join(out, 'matrilines'))).toEqual(['0002163.json']);
        expect((await encounters('individuals/0010198.json')).map(e => e.ids)).toEqual([['haro-evening'], ['saratoga-1'], ['dalco-1']]);
    });

    test("a day's two tracks far apart are two encounters, newest first", async () => {
        const [saratoga, dalco] = await encounters('individuals/0010197.json');
        expect(saratoga).toMatchObject({day: '2026-10-01', reports: 1, ids: ['saratoga-1'], as_self: 1});
        expect(dalco).toMatchObject({day: '2026-10-01', reports: 3, ids: ['dalco-1', 'dalco-3']});
    });

    test('an encounter counts the reports that only possibly name the subject, and says nothing when none do (decision 054)', async () => {
        const [saratoga, dalco] = await encounters('individuals/0010197.json');
        expect(saratoga!.possibly).toBe(1);
        expect(dalco).not.toHaveProperty('possibly');
    });

    test("an encounter counts every report on its track, says how many name the subject itself, and pools what they hold", async () => {
        const dalco = (await encounters('individuals/0010197.json'))[1]!;
        expect(dalco.as_self).toBe(1);
        expect(dalco.start).toBe('2026-10-01T17:00:00+00:00');
        expect(dalco.end).toBe('2026-10-01T18:00:00+00:00');
        expect(dalco.identifiers).toEqual([['T65As'], ['T65A5']]);
        expect(dalco.location).toEqual({lon: -122.51, lat: 47.34});
        expect(dalco.photos).toEqual([{src: 'https://example.org/p.jpg', thumb: null, attribution: 'A. Observer', href: 'https://example.org/dalco-3'}]);
        expect(dalco.channels).toEqual([['Orca Network', 2], ['SalishSea.io', 1]]);
    });

    test("a calf's first report naming it marks that encounter, on its own timeline and on its matriline's if the matriline holds it (salish-fwyt.4.2)", async () => {
        const [, saratoga, dalco] = await encounters('individuals/0010198.json');
        expect(saratoga!.firsts).toEqual([{label: 'T065A6', born: 2026}]);
        expect(dalco).not.toHaveProperty('firsts');
        // the matriline holds the Saratoga track through its members' reports, so its
        // timeline marks the calf there too, and nowhere else
        expect((await encounters('matrilines/0002163.json')).map(e => e.firsts ?? null))
            .toEqual([[{label: 'T065A6', born: 2026}], null]);
        // T065A5 has no birth year, so no first report is marked for it
        expect((await encounters('individuals/0010197.json')).some(e => e.firsts)).toBe(false);
    });

    test("a matriline's encounters are the tracks holding a report of the group or of its members, each counted by how it named them (salish-fwyt.7)", async () => {
        const [saratoga, dalco] = await encounters('matrilines/0002163.json');
        expect(saratoga).toMatchObject({ids: ['saratoga-1'], as_self: 0, only_members: 1});
        expect(dalco).toMatchObject({ids: ['dalco-1', 'dalco-3'], as_self: 1, only_members: 1});
        // an animal's timeline never counts members
        expect((await encounters('individuals/0010197.json')).some(e => 'only_members' in e)).toBe(false);
    });
});

describe('calfFirsts', () => {
    // Link rows as derive/profile-links.sql writes them, before the page merges them.
    const row = (occurrence_id: string, observed_at: string, more: object = {}) =>
        ({occurrence_id, observed_at, location: null, is_present: true, status: 'candidate', via_group: null, certainty: null, ...more});
    const t = {individuals: [{id: 2, entity_id: 'SSA:0010198', primary_designation: 'T065A6', born_earliest: 2025, born_latest: 2025}],
        social_groups: [{id: 10, kind: 'matriline', entity_id: 'SSA:0002163'}], matriline_members: [{group_id: 10, individual_id: 2}]};
    const subjects = ['individuals/0010198.json', 'matrilines/0002163.json'];
    test('a report that names the matriline plainly and the calf only possibly is not its first report naming it (decision 054)', () => {
        // "Biggs T65As, possibly T65A6": one plain row through the group and one hedged row naming it,
        // which the page merges into a plain link that names it; then a plain report naming it
        const rows = [row('hedged', '2025-08-01T20:00:00Z', {via_group: 'T065A'}), row('hedged', '2025-08-01T20:00:00Z', {certainty: 'possible'}),
            row('plain', '2026-04-03T20:00:00Z')];
        const merged = dedupeOccurrenceLinks(rows as never).find(l => l.occurrence_id === 'hedged');
        expect(merged).toMatchObject({via_group: null});
        expect(merged).not.toHaveProperty('possibly');
        expect([...calfFirsts(t, new Map([[2, rows]]))]).toEqual([['plain', [{label: 'T065A6', born: 2025, subjects}]]]);
    });
    test('two first reports at the same moment: the same one, whatever the order', () => {
        const rows = [row('b', '2025-08-01T20:00:00Z'), row('a', '2025-08-01T20:00:00Z')];
        expect([...calfFirsts(t, new Map([[2, rows]]))].map(([id]) => id)).toEqual(['a']);
        expect([...calfFirsts(t, new Map([[2, [...rows].reverse()]]))].map(([id]) => id)).toEqual(['a']);
    });
    test('nothing is marked when the build holds no report of the calf from its birth years', () => {
        expect(calfFirsts(t, new Map([[2, [row('plain', '2026-04-03T20:00:00Z')]]])).size).toBe(0);
        // a range of birth years: a report in either year counts
        const ranged = {...t, individuals: [{...t.individuals[0]!, born_earliest: 2024, born_latest: 2025}]};
        expect([...calfFirsts(ranged, new Map([[2, [row('plain', '2025-04-03T20:00:00Z')]]]))].map(([id]) => id)).toEqual(['plain']);
    });
});

describe('writeEncounters, against the day files', () => {
    test("a report made in the evening, Pacific time, is on that day's file and timeline", async () => {
        const [evening] = await encounters('individuals/0010198.json');
        expect(evening).toMatchObject({day: '2026-10-02', ids: ['haro-evening']});
    });

    test("a subject's report that no day file holds is refused rather than left off its timeline", async () => {
        // a link to a report the build has no occurrence for, on a day that has a file
        const dir = await mkdtemp(path.join(tmpdir(), 'read-path-encounters-lost-'));
        try {
            const snapshot = path.join(dir, 'snapshot.duckdb');
            await cp(snapshotFile, snapshot);
            await cp(path.join(fixtureDir, 'export', 'days'), path.join(dir, 'days'), {recursive: true});
            const db = await DuckDBInstance.create(':memory:');
            const conn = await db.connect();
            try {
                await conn.run(`ATTACH '${snapshot}' AS store`);
                const ghost = {individual_id: 1, occurrence_id: 'ghost', observed_at: '2026-10-01T17:15:00+00:00',
                    location: null, is_present: true, status: 'candidate', via_group: null};
                await conn.run(`INSERT INTO store.build.individual_occurrences VALUES ('${JSON.stringify(ghost)}')`);
                await conn.run('DETACH store');
            } finally {
                conn.closeSync();
                db.closeSync();
            }
            await expect(writeEncounters(snapshot, dir)).rejects.toThrow(/on no day file, as ghost/);
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    });

    test("a subject's report on a day with no day file is refused rather than left off its timeline", async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'read-path-encounters-nodays-'));
        try {
            await expect(writeEncounters(snapshotFile, dir)).rejects.toThrow(/2026-10-01\.json/);
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    });
});
