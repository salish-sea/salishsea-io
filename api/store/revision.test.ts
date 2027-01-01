/**
 * The number on each sighting that changes whenever the sighting does (decision 158).
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { deleteSighting, parseSighting, saveSighting } from '../sightings.ts';
import { TERMS_VERSION } from '../../src/terms.ts';
import { me, signIn, type Me } from '../users.ts';
import { migrations, openStore } from './store.ts';

let dir: string;
let db: DatabaseSync;
let owner: Me;
beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'revision-'));
    db = openStore(path.join(dir, 'store.db'));
    owner = me(db, signIn(db, {sub: 'g1', name: 'Owner', email: null, email_verified: false, picture: null}))!;
});
afterEach(async () => {
    db.close();
    await rm(dir, {recursive: true, force: true});
});

const A = '01977c2a-b313-77a9-8433-ffccbd56bf57', B = '01977c2a-b313-77a9-8433-000000000002';
const photo = (name: string) => ({src: `https://salishsea.io/media/${name}.jpg`, license: 'cc-by'});
const save = (id: string, photos: string[] = []) => saveSighting(db, owner, id, parseSighting({
    observed_at: '2026-10-05T17:00:00Z', location: {lon: -123.1, lat: 48.5}, entity_id: 'SSA:0000900',
    photos: photos.map(photo), agree_terms: TERMS_VERSION,
}));
const revision = (id: string) =>
    (db.prepare('SELECT revision FROM observations WHERE id = ?').get(id) as {revision: number} | undefined)?.revision;

describe("a sighting's revision", () => {
    test('a new sighting has one, and every save gives it a higher one, even one that changes nothing', () => {
        save(A);
        const first = revision(A)!;
        expect(first).toBeGreaterThan(0);
        save(A);
        expect(revision(A)).toBeGreaterThan(first);
    });

    test('an update or an upsert made straight to the table raises it too', () => {
        save(A);
        const first = revision(A)!;
        db.prepare('UPDATE observations SET accuracy = 10 WHERE id = ?').run(A);
        const second = revision(A)!;
        expect(second).toBeGreaterThan(first);
        db.prepare(`INSERT INTO observations (id, observed_at, subject_lon, subject_lat, user_id, entity_id, created_at, updated_at)
            SELECT id, observed_at, subject_lon, subject_lat, user_id, entity_id, created_at, updated_at FROM observations WHERE id = ?
            ON CONFLICT (id) DO UPDATE SET count = 4`).run(A);
        expect(revision(A)).toBeGreaterThan(second);
    });

    test('a change of photos alone raises it: added, changed and removed', () => {
        save(A);
        const seen = [revision(A)!];
        db.prepare(`INSERT INTO observation_photos (observation_id, seq, href, license_code) VALUES (?, 1, 'https://x/a.jpg', 'cc-by')`).run(A);
        seen.push(revision(A)!);
        db.prepare(`UPDATE observation_photos SET license_code = 'cc0' WHERE observation_id = ?`).run(A);
        seen.push(revision(A)!);
        db.prepare('DELETE FROM observation_photos WHERE observation_id = ?').run(A);
        seen.push(revision(A)!);
        expect(seen).toEqual([...new Set(seen)].sort((a, b) => a - b));
    });

    test("the save's photo upsert leaves the sighting with one revision, above the last", () => {
        save(A, ['a', 'b']);
        const first = revision(A)!;
        save(A, ['c']);
        expect(revision(A)).toBeGreaterThan(first);
    });

    test('a sighting deleted and saved again under the same id does not get an old number back', () => {
        save(A, ['a']);
        save(B);
        const before = revision(A)!;
        const highest = revision(B)!;
        deleteSighting(db, owner, A);
        save(A);
        expect(revision(A)).toBeGreaterThan(Math.max(before, highest));
    });

    test('a store restored to an earlier counter does not hand out a number it has given before', async () => {
        save(A);
        const given = [revision(A)!];
        save(A);
        given.push(revision(A)!);
        save(A);
        given.push(revision(A)!);
        // as a restore from the replica would leave it: a counter from before
        db.exec('UPDATE sighting_revision SET last = 1');
        // A restore takes seconds at least. Without the wait, the clock could still read the
        // millisecond the last number was taken from.
        await new Promise(resolve => setTimeout(resolve, 20));
        save(B);
        expect(revision(B)).toBeGreaterThan(Math.max(...given));
    });

    test('the migration gives each sighting already in the store a revision of its own', () => {
        const file = path.join(dir, 'before.db');
        const before = new DatabaseSync(file);
        const added = migrations().find(m => m.name === '012-sighting-revisions.sql')!;
        for (const m of migrations().filter(m => m.version < added.version)) before.exec(m.sql);
        before.exec(`PRAGMA user_version = ${added.version - 1}`);
        before.exec(`INSERT INTO contributors (id, entity_id, name) VALUES (1, 'e1', 'Scott')`);
        before.exec(`INSERT INTO users (id, google_sub, contributor_id, created_at) VALUES ('u1', 'g1', 1, 'now')`);
        for (const id of ['x', 'y'])
            before.exec(`INSERT INTO observations (id, observed_at, subject_lon, subject_lat, user_id, entity_id, created_at, updated_at)
                VALUES ('${id}', '2026-10-05T00:00:00Z', -123, 48, 'u1', 'SSA:0000900', 'now', 'now')`);
        before.close();
        const after = openStore(file);
        const rows = after.prepare('SELECT revision FROM observations ORDER BY id').all() as {revision: number}[];
        expect(new Set(rows.map(r => r.revision)).size).toBe(2);
        expect(rows.every(r => r.revision > 0)).toBe(true);
        after.close();
    });
});
