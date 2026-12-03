import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { parseDetectionsPage, type NormalizedDetection } from '../ingest/orcasound-detections.ts';
import { applyChanges, ensureMirror, needsFullRead, readFrom, readState } from './ingest-orcasound-detections.ts';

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
        expect(applyChanges(file, response, {full: true, now})).toEqual({changed: 6, deleted: 0});
        expect(rowsIn(file).find(r => r['id'] === first.id)).toEqual({
            id: 'det_0357PqsuShHEsj64IyKdd5', feed_id: 'feed_02y0cKla21bfTG7d8DQgPl', timestamp: '2026-12-02T00:25:29.000000Z',
            updated_at: '2026-12-02T00:34:30.450581Z', source: 'machine', category: 'whale', listener_count: 0, visible: 1,
            orcahello_id: 'd1c357d4-0e0e-456c-bddd-4608c9a37698', candidate_id: 'cand_0357PnpMAHrngrafIRfWgQ',
        });
        expect(count(file, 'feeds')).toBe(3);
        expect(readState(file)).toEqual({latest: '2026-12-03T06:37:54.556062Z', lastFullRead: now.toISOString()});
    });

    test('the same read again changes nothing', () => {
        const file = path.join(dir, 'again.sqlite');
        applyChanges(file, response, {full: true});
        expect(applyChanges(file, response, {full: false})).toEqual({changed: 0, deleted: 0});
        expect(applyChanges(file, response, {full: true})).toEqual({changed: 0, deleted: 0});
    });

    test('a tombstone replaces what the mirror held, leaving where and when', () => {
        const file = path.join(dir, 'tombstone.sqlite');
        applyChanges(file, response, {full: true});
        const hidden: NormalizedDetection = {
            ...second, updatedAt: '2026-12-03T22:00:00.000000Z', visible: false,
            source: null, category: null, listenerCount: null, orcahelloId: null, candidateId: null,
        };
        expect(applyChanges(file, {detections: [hidden], feeds: response.feeds}, {full: false})).toEqual({changed: 1, deleted: 0});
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
            .toEqual({changed: 1, deleted: 1});
        expect(rowsIn(file).map(r => r['id'])).not.toContain(first.id);
    });

    test('a scheduled full read refuses to delete more than a tenth, or to empty the mirror; a curator\'s applies it', () => {
        const file = path.join(dir, 'floor.sqlite');
        applyChanges(file, {detections: many(30), feeds: response.feeds}, {full: true});
        expect(() => applyChanges(file, {detections: many(30).slice(0, 20), feeds: response.feeds}, {full: true}))
            .toThrow(/lacks 10 of the 30 detections .* nothing written/);
        expect(() => applyChanges(file, {detections: [], feeds: []}, {full: true})).toThrow(/returned nothing/);
        expect(rowsIn(file)).toHaveLength(30);
        expect(applyChanges(file, {detections: many(30).slice(0, 20), feeds: response.feeds}, {full: true, maxDeleteShare: null}).deleted).toBe(10);
        expect(rowsIn(file)).toHaveLength(20);
    });

    test('a mirror in the shape before /changes is replaced by the first full read, and keeps its rows until then', () => {
        const file = path.join(dir, 'old-shape.sqlite');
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
        expect(readState(file)).toEqual({latest: null, lastFullRead: null});
        expect(() => applyChanges(file, response, {full: false})).toThrow(/only a full read/);
        expect(applyChanges(file, response, {full: true})).toEqual({changed: 7, deleted: 1});
        expect(rowsIn(file)).toHaveLength(6);
        expect(rowsIn(file).find(r => r['id'] === second.id)).toMatchObject({updated_at: second.updatedAt, orcahello_id: second.orcahelloId});
        const after = new DatabaseSync(file, {readOnly: true});
        try {
            expect(after.prepare("SELECT name FROM sqlite_master WHERE name = 'covered_days'").all()).toEqual([]);
            expect(after.prepare("SELECT name FROM sqlite_master WHERE name = 'detections_timestamp'").all()).toHaveLength(1);
        } finally { after.close(); }
    });

    test('a mirror made empty has its tables, so a derivation can attach it before any fetch', () => {
        const file = path.join(dir, 'empty.sqlite');
        ensureMirror(file);
        ensureMirror(file);
        expect(count(file, 'detections')).toBe(0);
        expect(count(file, 'feeds')).toBe(0);
        expect(readState(file)).toEqual({latest: null, lastFullRead: null});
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
