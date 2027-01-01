/**
 * The snapshot from the store (decision 065, salish-9uu.3.5): the derivation must not be
 * able to tell it from the snapshot from Postgres, which the twin tests still take, so
 * this pins the store's tables to the Postgres read's names and types. That the two
 * agreed row for row on production's data was checked at the cutover and retired with
 * the way back (salish-9uu.3.9).
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DuckDBInstance } from '@duckdb/node-api';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { migrations, openStore } from '../../api/store/store.ts';
import { parseSighting, saveSighting } from '../../api/sightings.ts';
import { mergePost, seenOnce } from '../../api/facebook-merge.ts';
import { me, signIn } from '../../api/users.ts';
import { TERMS_VERSION } from '../../src/terms.ts';
import { DAY_CLOCK_SQL, snapshotStore } from './snapshot.ts';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'snapshot-store-')); });
afterEach(async () => { await rm(dir, {recursive: true, force: true}); });

type Query = (sql: string) => Promise<Record<string, unknown>[]>;

/** Runs `use` with one read-only connection to `file`: opening DuckDB afresh for each query is slow. */
async function reading(file: string, use: (query: Query) => Promise<void>): Promise<void> {
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    try {
        await conn.run(`ATTACH '${file}' AS s (READ_ONLY)`);
        await use(async sql => (await conn.runAndReadAll(sql)).getRowObjectsJson() as Record<string, unknown>[]);
    } finally {
        conn.closeSync();
        db.closeSync();
    }
}

const COLUMNS_SQL = `
    SELECT table_schema || '.' || table_name AS t, column_name AS c, data_type AS type
    FROM information_schema.columns WHERE table_catalog = 's' AND table_schema IN ('public', 'snapshot')
    ORDER BY t, ordinal_position`;

/** The four tables as the Postgres read gives them: production's types (DuckDB's postgres scanner). */
const POSTGRES_TYPES = {
    // and, Postgres never having had it, the version of the terms of use agreed to (#739)
    'public.contributors': ['id INTEGER', 'name VARCHAR', 'orcid VARCHAR', 'terms_version INTEGER'],
    'public.identifications': ['occurrence_id VARCHAR', 'individual_id INTEGER', 'social_group_id INTEGER',
        'is_present BOOLEAN', 'evidence VARCHAR', 'status VARCHAR', 'code VARCHAR', 'certainty VARCHAR'],
    'public.observation_photos': ['id INTEGER', 'observation_id UUID', 'seq SMALLINT', 'href VARCHAR', 'license_code VARCHAR'],
    'public.observations': ['id UUID', 'url VARCHAR', 'body VARCHAR', 'count SMALLINT', 'direction VARCHAR',
        'subject_location_lon DOUBLE', 'subject_location_lat DOUBLE', 'observer_location_lon DOUBLE',
        'observer_location_lat DOUBLE', 'observed_at TIMESTAMP WITH TIME ZONE', 'entity_id VARCHAR',
        'contributor_id INTEGER', 'provider_id INTEGER', 'collection_id INTEGER', 'source_url VARCHAR', 'accuracy INTEGER',
        // and the store's own, which Postgres never had either (decision 158)
        'revision BIGINT'],
    'snapshot.day': ['day VARCHAR'],
    'snapshot.day_clock': ['day VARCHAR', 'now TIMESTAMP WITH TIME ZONE'],
    'snapshot.meta': ['taken_at TIMESTAMP WITH TIME ZONE'],
    'snapshot.year': ['year INTEGER'],
};

describe('the snapshot from the store', () => {
    test("the store's rows arrive under Postgres's names, with Postgres's types, and when they were taken", async () => {
        const storeFile = path.join(dir, 'store.db');
        const store = openStore(storeFile);
        const owner = me(store, signIn(store, {sub: 'g1', name: 'Owner', email: null, email_verified: false, picture: null}))!;
        const id = '01977c2a-b313-77a9-8433-ffccbd56bf57';
        saveSighting(store, owner, id, parseSighting({
            observed_at: '2026-10-05T17:00:00.123Z', location: {lon: -123.12345678901234, lat: 48.5},
            observed_from: {lon: -123.2, lat: 48.6}, entity_id: 'SSA:0000900', count: 3, direction: 'north',
            body: 'Three heading north', photos: [{src: 'https://salishsea.io/media/1/a.jpg', license: 'cc-by'}],
            agree_terms: TERMS_VERSION,
        }));
        // what a post sent from Facebook says is kept in the store, and must go no further (117)
        mergePost(store, seenOnce({
            lines: ['PRIVATE line'], media: ['PRIVATE media'], collapsed: 0, cutShort: 0, sort: 'All comments', address: null,
            comments: [{id: '1', replyTo: null, replyToName: 'PRIVATE name', kind: 'comment', author: 'PRIVATE author', ago: '2 hours ago',
                at: 1_794_000_000, exact: false, text: 'PRIVATE comment', media: []}],
        }, {group: '1', post: '2'}, new Date('2026-10-05T17:00:00Z')));
        // one who has signed in and never agreed
        signIn(store, {sub: 'g2', name: 'Lurker', email: null, email_verified: false, picture: null});
        // What curators decide isn't taken either (decision 154): nothing publishes yet.
        store.prepare(`INSERT INTO review_reports (id, post_id, source, line_text, line_nth, version, status, note, corrections, approval, earlier, changed_by, changed_at)
            VALUES ('r', '1', 'line', 'PRIVATE line', 0, 1, 'approved', 'PRIVATE note', '{"PRIVATE":1}', '{"PRIVATE":1}', '[]', ?, '2026-10-05T00:00:00.000000Z')`).run(owner.contributor.id);
        store.prepare(`INSERT INTO review_changes (report_id, version, changed_by, changed_at, change) VALUES ('r', 1, ?, '2026-10-05T00:00:00.000000Z', '{"note":"PRIVATE"}')`)
            .run(owner.contributor.id);
        store.close();

        const snapshot = path.join(dir, 'snapshot.duckdb');
        const before = Date.now();
        await snapshotStore(snapshot, storeFile);

        await reading(snapshot, async query => {
            const types: Record<string, string[]> = {};
            for (const {t, c, type} of await query(COLUMNS_SQL) as {t: string, c: string, type: string}[])
                (types[t] ??= []).push(`${c} ${type}`);
            expect(types).toEqual(POSTGRES_TYPES);

            const holding = async (text: string) => {
                const found = [];
                for (const {t, c} of await query(`SELECT table_schema || '.' || table_name AS t, column_name AS c
                        FROM information_schema.columns WHERE table_catalog = 's'`) as {t: string, c: string}[])
                    if ((await query(`SELECT 1 FROM s.${t} WHERE contains(CAST("${c}" AS VARCHAR), '${text}') LIMIT 1`)).length) found.push(`${t}.${c}`);
                return found;
            };
            expect(await holding('Three heading north')).toEqual(['public.observations.body']);
            expect(await holding('PRIVATE')).toEqual([]);

            expect(await query(`SELECT CAST(id AS VARCHAR) AS id, count, direction, subject_location_lon,
                    observer_location_lat, epoch_ms(observed_at) AS observed_at, contributor_id, provider_id, collection_id
                FROM s.public.observations`)).toEqual([{
                id, count: 3, direction: 'north', subject_location_lon: -123.12345678901234, observer_location_lat: 48.6,
                observed_at: String(Date.parse('2026-10-05T17:00:00.123Z')), contributor_id: owner.contributor.id, provider_id: 1, collection_id: 10,
            }]);
            expect(await query('SELECT name, terms_version FROM s.public.contributors ORDER BY id'))
                .toEqual([{name: 'Owner', terms_version: TERMS_VERSION}, {name: 'Lurker', terms_version: null}]);
            expect(await query('SELECT seq, href FROM s.public.observation_photos'))
                .toEqual([{seq: 1, href: 'https://salishsea.io/media/1/a.jpg'}]);
            const [{taken}] = await query('SELECT epoch_ms(taken_at) AS taken FROM s.snapshot.meta') as [{taken: string}];
            expect(Number(taken)).toBeGreaterThanOrEqual(before - 1000);
            expect(Number(taken)).toBeLessThanOrEqual(Date.now());
        });
    });
});

describe('a store the write API has not yet brought up to date (decision 158)', () => {
    test('is read all the same, its sightings with no revision, and is not changed', async () => {
        const storeFile = path.join(dir, 'old.db');
        const old = new DatabaseSync(storeFile);
        const added = migrations().find(m => m.name === '012-sighting-revisions.sql')!;
        old.exec('PRAGMA journal_mode = WAL');
        for (const m of migrations().filter(m => m.version < added.version)) old.exec(m.sql);
        old.exec(`INSERT INTO contributors (id, entity_id, name) VALUES (1, 'e1', 'Scott')`);
        old.exec(`INSERT INTO users (id, google_sub, contributor_id, created_at) VALUES ('u1', 'g1', 1, 'now')`);
        old.exec(`INSERT INTO observations (id, observed_at, subject_lon, subject_lat, contributor_id, user_id, entity_id, created_at, updated_at)
            VALUES ('01977c2a-b313-77a9-8433-ffccbd56bf57', '2026-10-05T00:00:00.000000Z', -123, 48, 1, 'u1', 'SSA:0000900', 'now', 'now')`);
        old.close();

        const snapshot = path.join(dir, 'snapshot.duckdb');
        await snapshotStore(snapshot, storeFile);

        await reading(snapshot, async query =>
            expect(await query('SELECT count(*)::INTEGER AS n, count(revision)::INTEGER AS revised FROM s.public.observations'))
                .toEqual([{n: 1, revised: 0}]));
        const after = new DatabaseSync(storeFile, {readOnly: true});
        expect(after.prepare(`SELECT count(*) AS n FROM pragma_table_info('observations') WHERE name = 'revision'`).get()).toMatchObject({n: 0});
        after.close();
    });
});

describe("the clock the day files' join may read (decision 134)", () => {
    /** snapshot.day_clock's rows for a snapshot taken at `taken`, oldest day first. */
    async function dayClock(taken: string): Promise<{day: string, now: string}[]> {
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        try {
            await conn.run(`ATTACH ':memory:' AS store`);
            await conn.run('CREATE SCHEMA store.snapshot');
            await conn.run(`CREATE TABLE store.snapshot.meta AS SELECT TIMESTAMPTZ '${taken}' AS taken_at`);
            await conn.run(DAY_CLOCK_SQL);
            return (await conn.runAndReadAll(`SELECT day, strftime(timezone('UTC', now), '%Y-%m-%dT%H:%M:%SZ') AS now FROM store.snapshot.day_clock ORDER BY day`))
                .getRowObjectsJson() as {day: string, now: string}[];
        } finally {
            conn.closeSync();
            db.closeSync();
        }
    }

    test('in the afternoon, today alone, holding the moment', async () => {
        expect(await dayClock('2026-12-13T21:00:00Z')).toEqual([{day: '2026-12-13', now: '2026-12-13T21:00:00Z'}]);
    });

    test("in the evening, when it is already tomorrow in UTC, the Pacific day", async () => {
        // 18:00 PST on 2026-12-13 is 02:00 UTC on 2026-12-14
        expect(await dayClock('2026-12-14T02:00:00Z')).toEqual([{day: '2026-12-13', now: '2026-12-14T02:00:00Z'}]);
    });

    test('in the first hour after midnight, yesterday too; from 01:00, today alone', async () => {
        expect((await dayClock('2026-12-13T08:59:59Z')).map(r => r.day)).toEqual(['2026-12-12', '2026-12-13']);
        expect((await dayClock('2026-12-13T09:00:00Z')).map(r => r.day)).toEqual(['2026-12-13']);
    });

    test("by the Pacific clock on the days it changes", async () => {
        // 00:30 on the morning the clocks go forward (PST, UTC-8) and on the morning they go back (PDT, UTC-7)
        expect((await dayClock('2026-03-08T08:30:00Z')).map(r => r.day)).toEqual(['2026-03-07', '2026-03-08']);
        expect((await dayClock('2026-11-01T07:30:00Z')).map(r => r.day)).toEqual(['2026-10-31', '2026-11-01']);
    });
});
