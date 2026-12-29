import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { DetectionChanges } from '../ingest/fetch-orcasound-detections.ts';

import { parseDetectionsPage, type NormalizedDetection } from '../ingest/orcasound-detections.ts';
import { isRefused } from './ingest-runs.ts';
import { applyChanges, ensureMirror, ingest, needsFullRead, readFrom, readState } from './ingest-orcasound-detections.ts';

/** Six detections orcasite's /changes returned, two of them tombstones (scripts/ingest/fixtures/orcasound-detection-changes.json). */
const page = parseDetectionsPage(JSON.parse(readFileSync(path.join(import.meta.dirname, '../ingest/fixtures/orcasound-detection-changes.json'), 'utf8')));
if (!page.ok) throw new Error(page.error);
const response = {detections: page.detections, feeds: page.feeds};
const [first, second] = response.detections as [NormalizedDetection, NormalizedDetection, ...NormalizedDetection[]];

const rowsIn = (file: string) => {
    const db = new DatabaseSync(file, {readOnly: true});
    try { return db.prepare('SELECT * FROM detections ORDER BY id').all() as unknown as Record<string, unknown>[]; } finally { db.close(); }
};
const count = (file: string, table: string) => {
    const db = new DatabaseSync(file, {readOnly: true});
    try { return (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as {n: number}).n; } finally { db.close(); }
};
const many = (n: number) => Array.from({length: n}, (_, i) => ({...first, id: `det_many${String(i).padStart(2, '0')}`}));

describe('the mirror of orcasite\'s detections', () => {
    let dir: string;
    beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'orcasound-detections-')); });
    afterAll(async () => { await rm(dir, {recursive: true, force: true}); });

    test('a full read writes its detections and the feeds they name, and records itself', () => {
        const file = path.join(dir, 'new.sqlite');
        const now = new Date('2026-12-03T21:00:00Z');
        expect(applyChanges(file, response, {full: true, now})).toEqual({changed: 9, deleted: 0, refused: null});
        expect(rowsIn(file).find(r => r['id'] === first.id)).toEqual({
            id: 'det_0357PqsuShHEsj64IyKdd5', feed_id: 'feed_02y0cKla21bfTG7d8DQgPl', timestamp: '2026-12-02T00:25:29.000000Z',
            updated_at: '2026-12-02T00:34:30.450581Z', source: 'machine', category: 'whale', listener_count: 0, visible: 1,
            orcahello_id: 'd1c357d4-0e0e-456c-bddd-4608c9a37698', candidate_id: 'cand_0357PnpMAHrngrafIRfWgQ',
        });
        expect(count(file, 'feeds')).toBe(3);
        expect(readState(file)).toEqual({latest: '2026-12-03T06:37:54.556062Z', lastFullRead: now.toISOString(), emptyReadFallback: null});
    });

    test('the same read again changes nothing', () => {
        const file = path.join(dir, 'again.sqlite');
        applyChanges(file, response, {full: true, now: new Date('2026-12-02T00:00:00Z')});
        expect(applyChanges(file, response, {full: false})).toMatchObject({changed: 0, deleted: 0});
        // a full read that changes nothing still records itself, or every run would read in full
        const later = new Date('2026-12-03T00:00:00Z');
        expect(applyChanges(file, response, {full: true, now: later})).toMatchObject({changed: 0, deleted: 0});
        expect(readState(file).lastFullRead).toBe(later.toISOString());
    });

    test('a tombstone replaces what the mirror held, leaving where and when', () => {
        const file = path.join(dir, 'tombstone.sqlite');
        applyChanges(file, response, {full: true});
        const hidden: NormalizedDetection = {
            ...second, updatedAt: '2026-12-03T22:00:00.000000Z', visible: false,
            source: null, category: null, listenerCount: null, orcahelloId: null, candidateId: null,
        };
        expect(applyChanges(file, {detections: [hidden], feeds: response.feeds}, {full: false})).toMatchObject({changed: 1, deleted: 0});
        expect(rowsIn(file).find(r => r['id'] === second.id)).toMatchObject({
            visible: 0, source: null, category: null, orcahello_id: null, updated_at: '2026-12-03T22:00:00.000000Z',
        });
        expect(rowsIn(file)).toHaveLength(6);
    });

    test('an incremental read deletes nothing; a full read deletes what it lacks', () => {
        const file = path.join(dir, 'deletes.sqlite');
        applyChanges(file, response, {full: true});
        expect(applyChanges(file, {detections: [first], feeds: response.feeds}, {full: false}).deleted).toBe(0);
        expect(rowsIn(file)).toHaveLength(6);
        expect(applyChanges(file, {detections: response.detections.slice(1), feeds: response.feeds}, {full: true}))
            .toMatchObject({changed: 1, deleted: 1});
        expect(rowsIn(file).map(r => r['id'])).not.toContain(first.id);
    });

    test('a scheduled full read that would delete more than a tenth writes what it read and keeps the rest; a run by hand deletes', () => {
        const file = path.join(dir, 'delete-limit.sqlite');
        applyChanges(file, {detections: many(30), feeds: response.feeds}, {full: true});
        const hidden = {...many(30)[0]!, updatedAt: '2026-12-03T22:00:00.000000Z', visible: false};
        const result = applyChanges(file, {detections: [hidden, ...many(30).slice(1, 20)], feeds: response.feeds}, {full: true});
        expect(result).toMatchObject({changed: 1, deleted: 0});
        expect(isRefused(result.refused)).toBe(true);
        expect(result.refused?.message).toMatch(/lacks 10 of the 30 detections/);
        expect(rowsIn(file)).toHaveLength(30);
        expect(rowsIn(file).find(r => r['id'] === hidden.id)).toMatchObject({visible: 0});
        expect(applyChanges(file, {detections: many(30).slice(0, 20), feeds: response.feeds}, {full: true, maxDeleteShare: null}).deleted).toBe(10);
        expect(rowsIn(file)).toHaveLength(20);
    });

    test('a full read that returns nothing writes nothing, even by hand', () => {
        const file = path.join(dir, 'empty-read.sqlite');
        applyChanges(file, response, {full: true});
        for (const maxDeleteShare of [undefined, null])
            expect(() => applyChanges(file, {detections: [], feeds: []}, {full: true, maxDeleteShare})).toThrow(/returned nothing/);
        expect(rowsIn(file)).toHaveLength(6);
    });

    test('a table with the old layout is replaced by the first full read, and keeps its rows until then', () => {
        const file = path.join(dir, 'old-layout.sqlite');
        const db = new DatabaseSync(file);
        db.exec(`
            CREATE TABLE detections (
                id TEXT PRIMARY KEY, feed_id TEXT NOT NULL, timestamp TEXT NOT NULL, source TEXT NOT NULL,
                category TEXT, listener_count INTEGER, visible INTEGER NOT NULL, orcahello_id TEXT, candidate_id TEXT);
            CREATE INDEX detections_timestamp ON detections (timestamp);
            CREATE TABLE feeds (id TEXT PRIMARY KEY, name TEXT NOT NULL, lon REAL NOT NULL, lat REAL NOT NULL);
            CREATE TABLE covered_days (day TEXT PRIMARY KEY);
            INSERT INTO covered_days VALUES ('2026-12-02');`);
        const insert = db.prepare('INSERT INTO detections VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        // what the old ingest held of the second detection before it was hidden, and one since deleted
        insert.run(second.id, second.feedId, second.timestamp, 'machine', 'whale', 0, 1, 'x', 'cand_x');
        insert.run('det_gone', second.feedId, second.timestamp, 'human', 'whale', 1, 1, null, null);
        db.close();

        ensureMirror(file);
        expect(rowsIn(file)).toHaveLength(2);
        expect(readState(file)).toEqual({latest: null, lastFullRead: null, emptyReadFallback: null});
        expect(() => applyChanges(file, response, {full: false})).toThrow(/only a full read/);
        expect(applyChanges(file, response, {full: true})).toMatchObject({changed: 10, deleted: 1, refused: null});
        expect(rowsIn(file)).toHaveLength(6);
        expect(rowsIn(file).find(r => r['id'] === second.id)).toMatchObject({updated_at: second.updatedAt, orcahello_id: second.orcahelloId});
        const after = new DatabaseSync(file, {readOnly: true});
        try {
            expect(after.prepare("SELECT name FROM sqlite_master WHERE name = 'covered_days'").all()).toEqual([]);
            expect(after.prepare("SELECT name FROM sqlite_master WHERE name = 'detections_timestamp'").all()).toHaveLength(1);
        } finally { after.close(); }
    });

    test('a table with the old layout whose full read would delete more than a tenth is still replaced, and keeps those rows', () => {
        const file = path.join(dir, 'old-layout-delete-limit.sqlite');
        const db = new DatabaseSync(file);
        db.exec(`
            CREATE TABLE detections (
                id TEXT PRIMARY KEY, feed_id TEXT NOT NULL, timestamp TEXT NOT NULL, source TEXT NOT NULL,
                category TEXT, listener_count INTEGER, visible INTEGER NOT NULL, orcahello_id TEXT, candidate_id TEXT);
            CREATE INDEX detections_timestamp ON detections (timestamp);
            CREATE TABLE feeds (id TEXT PRIMARY KEY, name TEXT NOT NULL, lon REAL NOT NULL, lat REAL NOT NULL);
            CREATE TABLE covered_days (day TEXT PRIMARY KEY);`);
        const insert = db.prepare('INSERT INTO detections VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        for (const d of many(30)) insert.run(d.id, d.feedId, d.timestamp, 'machine', 'whale', 0, 1, null, null);
        db.close();
        const result = applyChanges(file, {detections: many(30).slice(0, 20), feeds: response.feeds}, {full: true});
        expect(isRefused(result.refused)).toBe(true);
        const rows = rowsIn(file);
        expect(rows).toHaveLength(30);
        expect(rows.filter(r => r['updated_at'] === null)).toHaveLength(10);
        expect(readState(file).latest).toBe(first.updatedAt);
        const after = new DatabaseSync(file, {readOnly: true});
        try {
            expect(after.prepare("SELECT name FROM sqlite_master WHERE name IN ('detections_before', 'covered_days')").all()).toEqual([]);
            expect(after.prepare("SELECT name FROM sqlite_master WHERE name = 'detections_timestamp'").all()).toHaveLength(1);
        } finally { after.close(); }
    });

    test('a mirror made empty has its tables, so a derivation can attach it before any fetch', () => {
        const file = path.join(dir, 'empty.sqlite');
        ensureMirror(file);
        ensureMirror(file);
        expect(count(file, 'detections')).toBe(0);
        expect(count(file, 'feeds')).toBe(0);
        expect(readState(file)).toEqual({latest: null, lastFullRead: null, emptyReadFallback: null});
    });

    test('the mirror never holds a description or a source address', () => {
        const file = path.join(dir, 'columns.sqlite');
        applyChanges(file, response, {full: true});
        const db = new DatabaseSync(file, {readOnly: true});
        try {
            const columns = (db.prepare("SELECT name FROM pragma_table_info('detections')").all() as {name: string}[]).map(c => c.name);
            expect(columns).not.toContain('description');
            expect(columns).not.toContain('source_ip');
        } finally { db.close(); }
    });
});

describe('when a scheduled run reads', () => {
    const now = new Date('2026-12-03T21:00:00Z');

    test('in full when the mirror has nothing to read from, or its last full read is a day old', () => {
        expect(needsFullRead({latest: null, lastFullRead: '2026-12-03T20:00:00.000Z'}, now)).toBe(true);
        expect(needsFullRead({latest: '2026-12-03T20:42:29.505394Z', lastFullRead: null}, now)).toBe(true);
        expect(needsFullRead({latest: '2026-12-03T20:42:29.505394Z', lastFullRead: '2026-12-02T21:00:00.000Z'}, now)).toBe(true);
        expect(needsFullRead({latest: '2026-12-03T20:42:29.505394Z', lastFullRead: '2026-12-02T21:05:00.000Z'}, now)).toBe(false);
    });

    test('otherwise from ten minutes before the newest change held, never later', () => {
        expect(readFrom('2026-12-03T20:42:29.505394Z')).toBe('2026-12-03T20:32:29.505000Z');
        expect(readFrom('2026-12-03T00:05:00.000000Z')).toBe('2026-12-02T23:55:00.000000Z');
    });
});

describe('a run', () => {
    let dir: string;
    beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'orcasound-detections-run-')); });
    afterAll(async () => { await rm(dir, {recursive: true, force: true}); });
    const log = () => {};
    const answer = (detections: readonly NormalizedDetection[]): DetectionChanges => ({detections, feeds: response.feeds, pages: 1});
    /** A fetch that answers from `script` by since, and records what it was asked. */
    const scripted = (script: (since: string | null) => DetectionChanges) => {
        const asked: (string | null)[] = [];
        const fetch = (since: string | null) => { asked.push(since); return Promise.resolve(script(since)); };
        return {asked, fetch};
    };

    test('reads in full on a new mirror, then from ten minutes before the newest change', async () => {
        const file = path.join(dir, 'runs.sqlite');
        ensureMirror(file);
        const {asked, fetch} = scripted(() => answer(response.detections));
        const now = new Date('2026-12-03T21:00:00Z');
        expect(await ingest(file, {manual: false, log, now, fetch})).toEqual({changed: 9, since: null});
        expect(await ingest(file, {manual: false, log, now, fetch})).toEqual({changed: 0, since: '2026-12-03T06:27:54.556000Z'});
        expect(asked).toEqual([null, '2026-12-03T06:27:54.556000Z']);
    });

    test('falls back to a full read once when the incremental read is empty, and fails the second time running', async () => {
        const file = path.join(dir, 'fallback.sqlite');
        ensureMirror(file);
        const now = new Date('2026-12-03T21:00:00Z');
        await ingest(file, {manual: false, log, now, fetch: scripted(() => answer(response.detections)).fetch});
        const empty = scripted(since => answer(since === null ? response.detections : []));
        expect(await ingest(file, {manual: false, log, now, fetch: empty.fetch})).toMatchObject({since: null});
        expect(empty.asked).toEqual(['2026-12-03T06:27:54.556000Z', null]);
        expect(readState(file).emptyReadFallback).toBe(now.toISOString());
        await expect(ingest(file, {manual: false, log, now, fetch: empty.fetch})).rejects.toThrow(/second run running/);
        // a read that returns something clears it
        await ingest(file, {manual: false, log, now, fetch: scripted(() => answer([first])).fetch});
        expect(readState(file).emptyReadFallback).toBeNull();
    });

    test('a full read that was not a fallback clears the last one, so a later empty read falls back again', async () => {
        const file = path.join(dir, 'fallback-cleared.sqlite');
        ensureMirror(file);
        const now = new Date('2026-12-03T21:00:00Z');
        await ingest(file, {manual: false, log, now, fetch: scripted(() => answer(response.detections)).fetch});
        const empty = scripted(since => answer(since === null ? response.detections : []));
        await ingest(file, {manual: false, log, now, fetch: empty.fetch});
        expect(readState(file).emptyReadFallback).not.toBeNull();
        await ingest(file, {manual: true, log, now, fetch: scripted(() => answer(response.detections)).fetch});
        expect(readState(file).emptyReadFallback).toBeNull();
        expect(await ingest(file, {manual: false, log, now, fetch: empty.fetch})).toMatchObject({since: null});
    });

    test('a fallback whose full read returned nothing is tried again on the next run', async () => {
        const file = path.join(dir, 'fallback-refused.sqlite');
        ensureMirror(file);
        const now = new Date('2026-12-03T21:00:00Z');
        await ingest(file, {manual: false, log, now, fetch: scripted(() => answer(response.detections)).fetch});
        const nothing = scripted(() => answer([]));
        await expect(ingest(file, {manual: false, log, now, fetch: nothing.fetch})).rejects.toThrow(/returned nothing/);
        expect(readState(file).emptyReadFallback).toBeNull();
        const recovered = scripted(since => answer(since === null ? response.detections : []));
        expect(await ingest(file, {manual: false, log, now, fetch: recovered.fetch})).toMatchObject({since: null});
        expect(recovered.asked).toEqual(['2026-12-03T06:27:54.556000Z', null]);
    });

    test('a run by hand reads in full with no limit on deletions', async () => {
        const file = path.join(dir, 'manual.sqlite');
        ensureMirror(file);
        const now = new Date('2026-12-03T21:00:00Z');
        await ingest(file, {manual: false, log, now, fetch: scripted(() => answer(many(30))).fetch});
        const {asked, fetch} = scripted(() => answer(many(30).slice(0, 20)));
        expect(await ingest(file, {manual: true, log, now, fetch})).toEqual({changed: 10, since: null});
        expect(asked).toEqual([null]);
    });

    test('a scheduled full read that would delete too much writes what it read, then fails as refused', async () => {
        const file = path.join(dir, 'refused.sqlite');
        ensureMirror(file);
        await ingest(file, {manual: false, log, now: new Date('2026-12-02T21:00:00Z'), fetch: scripted(() => answer(many(30))).fetch});
        const fresh = {...many(31)[30]!, updatedAt: '2026-12-03T22:00:00.000000Z'};
        const run = ingest(file, {manual: false, log, now: new Date('2026-12-03T21:00:00Z'),
            fetch: scripted(() => answer([...many(30).slice(0, 20), fresh])).fetch});
        await expect(run).rejects.toSatisfy(isRefused);
        expect(rowsIn(file)).toHaveLength(31);
        expect(readState(file).lastFullRead).toBe('2026-12-03T21:00:00.000Z');
    });
});
