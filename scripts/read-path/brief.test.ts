/**
 * The day in brief's monthly files (brief.ts, decision 138), from a small hand-made snapshot and
 * register: what each report names, and the gaps per region.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { BriefMonth } from '../../src/types.ts';
import { briefMonths, writeBrief } from './brief.ts';

const KW = 'SSA:0000900', HW = 'SSA:0000901', SEALS = 'SSA:0000950', ORCINUS = 'SSA:0000960', KILLED = 'SSA:0003032';
const BIGGS = 'SSA:0000002', RES = 'SSA:0000003', SRC = 'SSA:0000010', OLD_SR = 'SSA:0000001', JPOD = 'SSA:0000020';
const T90S = 'SSA:0000040', T90AS = 'SSA:0000041';
// social_groups' numeric ids, which the link tables use
const SID: Record<string, number> = {[BIGGS]: 2, [SRC]: 10, [OLD_SR]: 1, [JPOD]: 20, [T90S]: 40, [T90AS]: 41, [KILLED]: 3032};

// Haro Strait: inside the Salish Sea, the San Juans and the SRKW range, not Puget Sound
const HARO = '{lat: 48.55, lon: -123.17}';
// Off California: inside only "everywhere"
const AWAY = '{lat: 30.0, lon: -140.0}';

type Occ = [id: string, at: string, taxon: string, where?: string, confirmation?: string];
type Claim = [occurrence: string, group: string, extra?: {status?: string, certainty?: string, is_present?: boolean}];

async function makeSnapshot(dir: string, occ: Occ[], claims: Claim[] = []): Promise<string> {
    const snapshot = path.join(dir, 'snapshot.duckdb');
    await mkdir(path.join(dir, 'mirrors'), {recursive: true});
    let db = await DuckDBInstance.create(':memory:');
    let conn = await db.connect();
    await conn.run(`ATTACH '${path.join(dir, 'mirrors', 'register.duckdb')}' AS register`);
    await conn.run(`
        CREATE TABLE register.entities (entity_id VARCHAR, kind VARCHAR, label VARCHAR);
        INSERT INTO register.entities VALUES
            ('${KW}', 'taxon', 'Orcinus orca'), ('${HW}', 'taxon', 'Megaptera novaeangliae'), ('${SEALS}', 'taxon', 'Pinnipedia'),
            ('${BIGGS}', 'group', 'Bigg''s'), ('${RES}', 'group', 'Resident'), ('${SRC}', 'group', 'Southern Resident'),
            ('${OLD_SR}', 'group', 'Southern Resident'), ('${JPOD}', 'group', 'J pod'),
            ('${T90S}', 'group', 'T090s'), ('${T90AS}', 'group', 'T090As'),
            ('${ORCINUS}', 'taxon', 'Orcinus'), ('${KILLED}', 'group', 'K36s');
        CREATE TABLE register.classification (entity_id VARCHAR, scientific_name VARCHAR, taxon_rank VARCHAR, genus VARCHAR);
        INSERT INTO register.classification VALUES ('${KW}', 'Orcinus orca', 'species', 'Orcinus'),
            ('${HW}', 'Megaptera novaeangliae', 'species', 'Megaptera'), ('${SEALS}', 'Pinnipedia', 'clade', NULL),
            ('${ORCINUS}', 'Orcinus', 'genus', 'Orcinus');
        CREATE TABLE register.group_ranks (entity_id VARCHAR, rank VARCHAR);
        -- as in production, every entity has a row, with no rank for a taxon
        INSERT INTO register.group_ranks VALUES ('${BIGGS}', 'ecotype'), ('${RES}', 'ecotype'), ('${SRC}', 'community'),
            ('${OLD_SR}', 'ecotype'), ('${JPOD}', 'pod'), ('${T90S}', 'matriline'), ('${T90AS}', 'matriline'),
            ('${KILLED}', 'matriline'), ('${KW}', NULL), ('${HW}', NULL), ('${SEALS}', NULL), ('${ORCINUS}', NULL);
        CREATE TABLE register.ancestor (entity_id VARCHAR, ancestor_id VARCHAR, depth INTEGER, ancestor_kind VARCHAR);
        INSERT INTO register.ancestor VALUES
            ('${BIGGS}', '${KW}', 1, 'taxon'),
            ('${SRC}', '${RES}', 1, 'group'), ('${SRC}', '${KW}', 2, 'taxon'),
            ('${JPOD}', '${SRC}', 1, 'group'), ('${JPOD}', '${RES}', 2, 'group'), ('${JPOD}', '${KW}', 3, 'taxon'),
            ('${T90S}', '${BIGGS}', 1, 'group'), ('${T90S}', '${KW}', 2, 'taxon'),
            ('${T90AS}', '${T90S}', 1, 'group'), ('${T90AS}', '${BIGGS}', 2, 'group'), ('${T90AS}', '${KW}', 3, 'taxon');
        CREATE TABLE register.deprecations (entity_id VARCHAR, replaced_by VARCHAR);
        -- the old Southern Resident ecotype is now the community; the K36s are retired, replaced by nothing
        INSERT INTO register.deprecations VALUES ('${OLD_SR}', '${SRC}'), ('${KILLED}', NULL);
        DETACH register;`);
    conn.closeSync();
    db.closeSync();

    db = await DuckDBInstance.create(':memory:');
    conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run(`
        CREATE SCHEMA store.build; CREATE SCHEMA store.snapshot;
        CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR, location STRUCT(lat DOUBLE, lon DOUBLE));
        CREATE TABLE store.build.ecotype_occurrences (doc VARCHAR);
        CREATE TABLE store.build.group_occurrences (doc VARCHAR);
        CREATE TABLE store.snapshot.social_groups (doc VARCHAR);
        CREATE TABLE store.snapshot.animal_names (doc VARCHAR);
        INSERT INTO store.snapshot.animal_names VALUES ('{"entity_id": "${KW}", "common_name": "Killer whale"}'),
            ('{"entity_id": "${HW}", "common_name": "Humpback whale"}');`);
    for (const [entity, sid] of Object.entries(SID))
        await conn.run(`INSERT INTO store.snapshot.social_groups VALUES ('{"id": ${sid}, "entity_id": "${entity}"}')`);
    for (const [id, at, taxon, where = HARO, confirmation = 'confirmed'] of occ) {
        const doc = JSON.stringify({id, taxon: taxon === 'NULL' ? null : {entity_id: taxon}, confirmation}).replaceAll("'", "''");
        await conn.run(`INSERT INTO store.build.occurrences VALUES ('${id}', '${at}', '${doc}', ${where})`);
    }
    for (const [occurrence, group, extra = {}] of claims) {
        const matriline = group === T90S || group === T90AS || group === KILLED;
        const doc = JSON.stringify({
            occurrence_id: occurrence, status: extra.status ?? 'candidate', certainty: extra.certainty ?? null,
            is_present: extra.is_present ?? true, [matriline ? 'social_group_id' : 'ecotype_id']: SID[group],
        });
        await conn.run(`INSERT INTO store.build.${matriline ? 'group' : 'ecotype'}_occurrences VALUES ('${doc}')`);
    }
    await conn.run('DETACH store');
    conn.closeSync();
    db.closeSync();
    return snapshot;
}

describe('briefMonths', () => {
    let dirs: string[] = [];
    const fresh = async () => { const d = await mkdtemp(path.join(tmpdir(), 'read-path-brief-')); dirs.push(d); return d; };
    afterEach(async () => { await Promise.all(dirs.map(d => rm(d, {recursive: true, force: true}))); dirs = []; });
    const day = (months: Map<string, BriefMonth>, d: string) => months.get(`${d.slice(0, 7)}.json`)?.days[d];

    test('a gap is the whole Pacific days since the last report in the region, null for the first, and carries across months', async () => {
        const snapshot = await makeSnapshot(await fresh(), [
            ['h1', '2026-07-01T20:00:00Z', HW],
            // 03:00 UTC on 4 July is the evening of 3 July in Seattle
            ['h2', '2026-07-04T03:00:00Z', HW],
            ['h3', '2026-07-20T20:00:00Z', HW],
            ['h4', '2026-08-02T20:00:00Z', HW],
        ]);
        const months = await briefMonths(snapshot);
        const gap = (d: string) => day(months, d)?.gaps['salish-sea']?.[HW];
        expect([gap('2026-07-01'), gap('2026-07-03'), gap('2026-07-20'), gap('2026-08-02')]).toEqual([null, 2, 17, 13]);
        expect(day(months, '2026-07-04')).toBeUndefined();
        expect(day(months, '2026-07-03')?.reports).toEqual({[HW]: ['h2']});
        expect(months.get('2026-08.json')?.things).toEqual({[HW]: {kind: 'species', label: 'Humpback whale', under: []}});
    });

    test('each region counts only reports inside it', async () => {
        const snapshot = await makeSnapshot(await fresh(), [
            ['a1', '2026-07-01T20:00:00Z', HW, AWAY],
            ['h1', '2026-07-05T20:00:00Z', HW],
        ]);
        const gaps = day(await briefMonths(snapshot), '2026-07-05')?.gaps;
        expect(gaps?.['everywhere']?.[HW]).toBe(4);
        expect(gaps?.['salish-sea']?.[HW]).toBeNull();
        expect(gaps?.['puget-sound']).toBeUndefined();
    });

    test("the Salish Sea is the outline of its watershed, not the box around it", async () => {
        // Tofino was in the box the region used to be; the head of Bute Inlet was not
        const TOFINO = '{lat: 49.153, lon: -125.905}', BUTE = '{lat: 50.90, lon: -124.87}';
        const snapshot = await makeSnapshot(await fresh(), [
            ['t1', '2026-07-01T20:00:00Z', HW, TOFINO],
            ['b1', '2026-07-03T20:00:00Z', HW, BUTE],
            ['h1', '2026-07-06T20:00:00Z', HW],
        ]);
        const months = await briefMonths(snapshot);
        expect(day(months, '2026-07-01')?.gaps['salish-sea']).toBeUndefined();
        expect(day(months, '2026-07-03')?.gaps['salish-sea']).toEqual({[HW]: null});
        expect(day(months, '2026-07-06')?.gaps['salish-sea']).toEqual({[HW]: 3});
        expect(day(months, '2026-07-06')?.gaps['everywhere']).toEqual({[HW]: 3});
    });

    test('a report of a population names its species and the groups above it; a replaced entity counts as its replacement', async () => {
        const snapshot = await makeSnapshot(await fresh(), [
            ['b1', '2026-07-01T20:00:00Z', BIGGS],
            ['s1', '2026-07-02T20:00:00Z', OLD_SR],
            ['j1', '2026-07-03T20:00:00Z', JPOD],
        ]);
        const months = await briefMonths(snapshot);
        expect(Object.keys(day(months, '2026-07-01')!.reports).sort()).toEqual([BIGGS, KW]);
        expect(Object.keys(day(months, '2026-07-02')!.reports).sort()).toEqual([SRC, RES, KW].sort());
        expect(Object.keys(day(months, '2026-07-03')!.reports).sort()).toEqual([SRC, JPOD, RES, KW].sort());
        expect(day(months, '2026-07-03')!.gaps['salish-sea']![KW]).toBe(1);
        expect(months.get('2026-07.json')!.things[JPOD]).toEqual({kind: 'pod', label: 'J pod', under: [SRC, RES, KW]});
    });

    test('claims name groups when they stand and are not hedged; a matriline is labelled as reporters write it', async () => {
        const snapshot = await makeSnapshot(await fresh(), [
            ['k1', '2026-07-01T20:00:00Z', KW], ['k2', '2026-07-01T21:00:00Z', KW], ['k3', '2026-07-01T22:00:00Z', KW],
            ['k4', '2026-07-01T23:00:00Z', KW], ['k5', '2026-07-02T00:00:00Z', KW],
        ], [
            ['k1', T90AS], ['k1', T90S], ['k1', BIGGS],
            ['k2', T90S, {status: 'rejected'}],
            ['k3', T90S, {certainty: 'possible'}],
            ['k4', T90S, {is_present: false}],
            ['k5', T90S, {certainty: 'probable'}],
        ]);
        const months = await briefMonths(snapshot);
        const reports = day(months, '2026-07-01')!.reports;
        expect(reports[T90S]).toEqual(['k1', 'k5']);
        expect(reports[T90AS]).toEqual(['k1']);
        expect(reports[KW]).toEqual(['k1', 'k2', 'k3', 'k4', 'k5']);
        expect(months.get('2026-07.json')!.things[T90S]).toEqual({kind: 'matriline', label: 'T90s', under: [BIGGS, KW]});
        expect(months.get('2026-07.json')!.things[T90AS]).toEqual({kind: 'matriline', label: 'T90As', under: [T90S, BIGGS, KW]});
    });

    test('disputed reports, reports without a place, and taxa above species name nothing', async () => {
        const snapshot = await makeSnapshot(await fresh(), [
            ['d1', '2026-07-01T20:00:00Z', HW, HARO, 'disputed'],
            ['n1', '2026-07-01T20:00:00Z', HW, 'NULL'],
            ['p1', '2026-07-01T20:00:00Z', SEALS],
            ['u1', '2026-07-01T20:00:00Z', HW, HARO, 'unconfirmed'],
        ]);
        const d = day(await briefMonths(snapshot), '2026-07-01');
        expect(d?.reports).toEqual({[HW]: ['u1']});
    });
});

describe('briefMonths: what a report names', () => {
    let dirs: string[] = [];
    const fresh = async () => { const d = await mkdtemp(path.join(tmpdir(), 'read-path-brief-')); dirs.push(d); return d; };
    afterEach(async () => { await Promise.all(dirs.map(d => rm(d, {recursive: true, force: true}))); dirs = []; });
    const named = async (occ: Occ[], claims: Claim[] = []) => {
        const months = await briefMonths(await makeSnapshot(await fresh(), occ, claims));
        const reports = months.get('2026-07.json')?.days['2026-07-01']?.reports ?? {};
        return Object.fromEntries(Object.entries(reports).map(([thing, ids]) => [thing, ids])) as Record<string, string[]>;
    };

    test('a claim on a pod names every group above it, and the species', async () => {
        const reports = await named([['k1', '2026-07-01T20:00:00Z', KW]], [['k1', JPOD]]);
        expect(Object.keys(reports).sort()).toEqual([SRC, JPOD, RES, KW].sort());
    });

    test('a report with no taxon names the species its claims are of', async () => {
        const reports = await named([['x1', '2026-07-01T20:00:00Z', 'NULL']], [['x1', BIGGS]]);
        expect(Object.keys(reports).sort()).toEqual([BIGGS, KW]);
    });

    test("a claim on another species' report names nothing", async () => {
        // a humpback seen "behind J pod"
        const reports = await named([['h1', '2026-07-01T20:00:00Z', HW]], [['h1', JPOD]]);
        expect(reports).toEqual({[HW]: ['h1']});
    });

    test('a genus with one species in the register is that species', async () => {
        expect(await named([['o1', '2026-07-01T20:00:00Z', ORCINUS]])).toEqual({[KW]: ['o1']});
    });

    test('a claim on a replaced group counts as its replacement; one retired with no replacement as itself', async () => {
        const reports = await named([['k1', '2026-07-01T20:00:00Z', KW], ['k2', '2026-07-01T21:00:00Z', KW]],
            [['k1', OLD_SR], ['k2', KILLED]]);
        expect(reports[SRC]).toEqual(['k1']);
        expect(reports[OLD_SR]).toBeUndefined();
        expect(reports[KILLED]).toEqual(['k2']);
    });
});

describe('briefMonths: gaps', () => {
    let dirs: string[] = [];
    const fresh = async () => { const d = await mkdtemp(path.join(tmpdir(), 'read-path-brief-')); dirs.push(d); return d; };
    afterEach(async () => { await Promise.all(dirs.map(d => rm(d, {recursive: true, force: true}))); dirs = []; });

    test('several reports on a day are one day, and a point on a box edge is inside it', async () => {
        // Puget Sound's box is -123.15, 47.04, -122.2, 48.16: this is its north-west corner
        const corner = '{lat: 48.16, lon: -123.15}';
        const snapshot = await makeSnapshot(await fresh(), [
            ['h1', '2026-07-01T20:00:00Z', HW, corner],
            ['h2', '2026-07-03T18:00:00Z', HW, corner],
            ['h3', '2026-07-03T19:00:00Z', HW, corner],
        ]);
        const d = (await briefMonths(snapshot)).get('2026-07.json')!.days['2026-07-03']!;
        expect(d.gaps['puget-sound']).toEqual({[HW]: 2});
        expect(d.reports[HW]).toEqual(['h2', 'h3']);
    });
});

describe('writeBrief', () => {
    let dir = '';
    afterEach(() => rm(dir, {recursive: true, force: true}));

    test('writes one file per month and the marker the heartbeat reads', async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'read-path-brief-write-'));
        const snapshot = await makeSnapshot(dir, [['h1', '2026-07-01T20:00:00Z', HW], ['h2', '2026-08-01T20:00:00Z', HW]]);
        const exportDir = path.join(dir, 'export');
        const counts = await writeBrief(snapshot, exportDir, new Date('2026-08-02T00:00:00Z'));
        expect(counts).toEqual({files: 2, written: 3, removed: 0});
        expect((await readdir(path.join(exportDir, 'brief'))).sort()).toEqual(['2026-07.json', '2026-08.json', 'built.json']);
        expect(JSON.parse(await readFile(path.join(exportDir, 'brief', 'built.json'), 'utf8'))).toEqual({built_at: '2026-08-02T00:00:00.000Z'});
        // a second run with nothing new writes only the marker
        expect(await writeBrief(snapshot, exportDir)).toEqual({files: 2, written: 1, removed: 0});
    });
});
