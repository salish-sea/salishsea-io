import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { migrations, openStore } from './store.ts';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'store-')); });
afterEach(async () => { await rm(dir, {recursive: true, force: true}); });

const fixtures = (db: ReturnType<typeof openStore>) => {
    db.exec(`INSERT INTO contributors (id, entity_id, name) VALUES (1, 'e1', 'Scott')`);
    db.exec(`INSERT INTO users (id, google_sub, contributor_id, created_at) VALUES ('u1', 'g1', 1, '2026-01-01T00:00:00Z')`);
};
const sighting = (id: string, extra = '') => `INSERT INTO observations
    (id, observed_at, subject_lon, subject_lat, contributor_id, user_id, entity_id, created_at, updated_at${extra ? ', count' : ''})
    VALUES ('${id}', '2026-10-05T00:00:00Z', -123.1, 48.5, 1, 'u1', 'SSA:0000900', 'now', 'now'${extra ? `, ${extra}` : ''})`;

describe('the store (decision 065)', () => {
    test('opening it applies every migration once, and opening it again applies none', () => {
        const file = path.join(dir, 'store.db');
        const first = openStore(file);
        expect(Number((first.prepare('PRAGMA user_version').get() as {user_version: number}).user_version)).toBe(migrations().length);
        first.close();
        const again = openStore(file);
        expect(again.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'`).get()).toMatchObject({n: 17});
        again.close();
    });

    test("it holds Postgres's constraints", () => {
        const db = openStore(path.join(dir, 'store.db'));
        fixtures(db);
        expect(() => db.exec(sighting('a').replace('SSA:0000900', 'SSA:900'))).toThrow(/CHECK/);
        expect(() => db.exec(sighting('b', '0'))).toThrow(/CHECK/);
        expect(() => db.exec(`INSERT INTO feedback (created_at, name, message) VALUES ('now', '', 'hi')`)).toThrow(/CHECK/);
        expect(() => db.exec(`INSERT INTO identifications (occurrence_id, individual_id, social_group_id, method, created_at)
                              VALUES ('o', 1, 2, 'manual', 'now')`)).toThrow(/CHECK/);
        expect(() => db.exec(sighting('c').replace("'u1'", "'nobody'"))).toThrow(/FOREIGN KEY/);
        db.close();
    });

    test('removing a contributor is refused while anything names them', () => {
        const db = openStore(path.join(dir, 'store.db'));
        fixtures(db);
        db.exec(sighting('s'));
        expect(() => db.exec('DELETE FROM contributors WHERE id = 1')).toThrow(/FOREIGN KEY/);
        expect(db.prepare('SELECT count(*) AS n FROM observations').get()).toMatchObject({n: 1});
        db.close();
    });

    test("deleting a sighting deletes its photos, as Postgres's cascade did", () => {
        const db = openStore(path.join(dir, 'store.db'));
        fixtures(db);
        db.exec(sighting('s'));
        db.exec(`INSERT INTO observation_photos (observation_id, seq, href, license_code) VALUES ('s', 0, 'x', 'cc-by')`);
        db.exec(`DELETE FROM observations WHERE id = 's'`);
        expect(db.prepare('SELECT count(*) AS n FROM observation_photos').get()).toMatchObject({n: 0});
        db.close();
    });
});

describe('013: decisions about published reports (decision 160)', () => {
    const version = (name: string) => migrations().find(m => m.name.startsWith(name))!.version;
    const report = (id: string, comment: string) => `INSERT INTO review_reports (id, post_id, source, comment_id, version, status, note,
        corrections, earlier, missing, changed_by, changed_at)
        VALUES ('${id}', '900', 'comment', '${comment}', 2, 'withheld', 'n', '{"place":{"kind":"none"}}', '[{"by":1}]', '{"1":"then"}', 1, 'now')`;
    const change = (id: string, n: number) => `INSERT INTO review_changes VALUES ('${id}', ${n}, 1, 'now', '{"note":"n"}', '{"places":[]}')`;

    test('keeps every decision and change already made, in order, and lets a change be made after', () => {
        const file = path.join(dir, 'store.db');
        const old = new DatabaseSync(file);
        old.exec('PRAGMA foreign_keys = ON');
        for (const m of migrations().filter(m => m.version < version('013'))) old.exec(m.sql);
        old.exec(`PRAGMA user_version = ${version('013') - 1}`);
        old.exec(`INSERT INTO contributors (id, entity_id, name) VALUES (1, 'e1', 'Scott')`);
        for (const sql of [report('z', '1'), report('a', '2'), change('z', 1), change('z', 2), change('a', 1),
            `DELETE FROM review_changes WHERE report_id = 'z' AND version = 1`]) old.exec(sql);
        const rows = (db: DatabaseSync, table: string) => db.prepare(`SELECT rowid, * FROM ${table} ORDER BY rowid`).all();
        const [reports, changes] = [rows(old, 'review_reports'), rows(old, 'review_changes')];
        old.close();

        const db = openStore(file);
        expect(rows(db, 'review_reports')).toEqual(reports.map(r => ({__proto__: null, ...r, published_id: null, published_day: null})));
        expect(rows(db, 'review_changes')).toEqual(changes);
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        db.exec(change('a', 2));
        expect(() => db.exec(change('nobody', 1))).toThrow(/FOREIGN KEY/);
        expect(() => db.exec(report('b', '2'))).toThrow(/UNIQUE/);
        db.close();
    });

    test('a published report has its id and its day, and nothing of a post; a Facebook one the reverse', () => {
        const db = openStore(path.join(dir, 'store.db'));
        fixtures(db);
        const insert = (columns: Record<string, string>) => db.exec(`INSERT INTO review_reports (id, version, status, earlier, changed_by,
            changed_at, ${Object.keys(columns).join(', ')}) VALUES (hex(randomblob(4)), 1, 'waiting', '[]', 1, 'now', ${Object.values(columns).map(v => `'${v}'`).join(', ')})`);
        const good = {source: 'published', published_id: 'maplify:1', published_day: '2026-12-31'};
        insert(good);
        expect(() => insert(good)).toThrow(/UNIQUE/);
        const wrong: Record<string, string>[] = [{source: 'published', published_id: 'maplify:2'}, {...good, published_id: 'maplify:2', post_id: '900'},
            {source: 'comment', comment_id: '1'}, {source: 'comment', post_id: '900', comment_id: '1', published_id: 'maplify:2'}];
        for (const bad of wrong) expect(() => insert(bad), JSON.stringify(bad)).toThrow(/CHECK/);
        db.close();
    });
});
