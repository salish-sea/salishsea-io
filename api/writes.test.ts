import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { Temporal } from 'temporal-polyfill/implementation';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { parseFeedback, rateLimiter, submitFeedback } from './feedback.ts';
import { parseSearch, recordSearch } from './searches.ts';
import { sender, serve } from './server.ts';
import { mint } from './session.ts';
import { daySightings, deleteSighting, isoMicros, ownSightings, parseSighting, publicSighting, saveSighting } from './sightings.ts';
import { openStore } from './store/store.ts';
import { TERMS_VERSION } from '../src/terms.ts';
import { agreeToTerms, me, signIn, type Me } from './users.ts';

let dir: string;
let store: DatabaseSync;
let owner: Me, stranger: Me, editor: Me;
beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'writes-'));
    store = openStore(path.join(dir, 'store.db'));
    // Each has agreed to the terms of use, as anyone saving a new sighting must (#739).
    const user = (sub: string, name: string) => {
        const who = me(store, signIn(store, {sub, name, email: null, email_verified: false, picture: null}))!;
        agreeToTerms(store, who, TERMS_VERSION);
        return me(store, who.user_id)!;
    };
    owner = user('g1', 'Owner');
    stranger = user('g2', 'Stranger');
    editor = user('g3', 'Editor');
    store.prepare('UPDATE contributors SET editor = 1 WHERE id = ?').run(editor.contributor.id);
    editor = me(store, editor.user_id)!;
});
afterEach(async () => {
    store.close();
    await rm(dir, {recursive: true, force: true});
});

const ID = '01977c2a-b313-77a9-8433-ffccbd56bf57';
const input = (over: Record<string, unknown> = {}) => parseSighting({
    body: '  Three orcas heading north  ', count: 3, direction: 'north', observed_at: '2026-10-05T17:00:00Z',
    observed_from: null, location: {lon: -123.1, lat: 48.5}, entity_id: 'SSA:0000900', url: null, accuracy: 50,
    photos: [{src: 'https://salishsea.io/media/a.jpg', license: 'cc-by'}, {src: 'https://salishsea.io/media/b.jpg', license: 'cc-by'}],
    ...over,
});
const row = () => store.prepare('SELECT * FROM observations WHERE id = ?').get(ID) as Record<string, unknown>;
const photos = () => store.prepare('SELECT seq, href FROM observation_photos WHERE observation_id = ? ORDER BY seq').all(ID);

describe("saving a sighting, as upsert_observation and its row-level security did", () => {
    test('a new sighting is the saver\'s: owner stamped, body trimmed, photos from 1', () => {
        expect(saveSighting(store, owner, ID, input())).toBe('created');
        expect(row()).toMatchObject({user_id: owner.user_id, contributor_id: owner.contributor.id, body: 'Three orcas heading north'});
        expect(photos()).toEqual([{seq: 1, href: 'https://salishsea.io/media/a.jpg'}, {seq: 2, href: 'https://salishsea.io/media/b.jpg'}]);
    });

    test('its owner may change it, a stranger may not, an editor may and leaves the owner as it was', () => {
        saveSighting(store, owner, ID, input());
        expect(saveSighting(store, owner, ID, input({count: 4}))).toBe('updated');
        expect(() => saveSighting(store, stranger, ID, input({count: 9}))).toThrow(/only its owner or an editor/);
        expect(row()['count']).toBe(4);
        saveSighting(store, editor, ID, input({body: 'corrected'}));
        expect(row()).toMatchObject({body: 'corrected', user_id: owner.user_id, contributor_id: owner.contributor.id});
    });

    test('photos merge by position: one kept is updated, one no longer sent removed', () => {
        saveSighting(store, owner, ID, input());
        saveSighting(store, owner, ID, input({photos: [{src: 'https://salishsea.io/media/c.jpg', license: 'cc0'}]}));
        expect(photos()).toEqual([{seq: 1, href: 'https://salishsea.io/media/c.jpg'}]);
    });

    test('an empty body is none', () => {
        saveSighting(store, owner, ID, input({body: '   '}));
        expect(row()).toMatchObject({body: null});
    });

    test('accuracy is stored, and changed or cleared by a later save (decision 077)', () => {
        saveSighting(store, owner, ID, input());
        expect(row()).toMatchObject({accuracy: 50});
        saveSighting(store, owner, ID, input({accuracy: 120}));
        expect(row()).toMatchObject({accuracy: 120});
        saveSighting(store, owner, ID, input({accuracy: null}));
        expect(row()).toMatchObject({accuracy: null});
    });

    test('a save that says nothing of accuracy, from a page older than the field, leaves it as it was', () => {
        saveSighting(store, owner, ID, input());
        saveSighting(store, owner, ID, input({accuracy: undefined}));
        expect(row()).toMatchObject({accuracy: 50});
    });

    test.each([
        [{entity_id: 'SSA:900'}, /SSA identifier/],
        [{count: 0}, /whole number/],
        [{direction: 'up'}, /compass point/],
        [{location: {lon: 200, lat: 0}}, /location/],
        [{observed_at: 'yesterday'}, /a time/],
        [{photos: [{src: 'javascript:alert(1)', license: 'cc-by'}]}, /https URL/],
        [{accuracy: 0}, /metres/],
        [{accuracy: 12.5}, /metres/],
        [{accuracy: 200_000}, /metres/],
    ])('a sighting that Postgres would refuse is refused: %j', (over, error) => {
        expect(() => input(over)).toThrow(error);
    });

    test("Postgres's varchar limits hold, an empty url is none, and times carry microseconds", () => {
        expect(() => input({body: 'x'.repeat(2001)})).toThrow(/at most 2000/);
        expect(() => input({photos: [{src: 'https://salishsea.io/media/a.jpg', license: 'x'.repeat(21)}]})).toThrow(/https URL, license/);
        saveSighting(store, owner, ID, input({url: '  '}));
        expect(row()).toMatchObject({url: null, observed_at: '2026-10-05T17:00:00.000000Z'});
        expect(isoMicros(new Date('2026-10-05T17:00:00.123Z'))).toBe('2026-10-05T17:00:00.123000Z');
    });

    test('a sighting id must be a UUID', () => {
        expect(() => saveSighting(store, owner, 'not-a-uuid', input())).toThrow(/UUID/);
    });
});

describe('the terms of use (#739)', () => {
    const newcomer = () => me(store, signIn(store, {sub: 'g9', name: 'Newcomer', email: null, email_verified: false, picture: null}))!;
    const agreements = (who: Me) => store.prepare('SELECT version, user_id FROM terms_agreements WHERE contributor_id = ?').all(who.contributor.id);

    test('a contributor who hasn\'t agreed is named so, and may not save a new sighting', () => {
        const who = newcomer();
        expect(who.contributor.terms_version).toBeNull();
        expect(owner.contributor.terms_version).toBe(TERMS_VERSION);
        expect(() => saveSighting(store, who, ID, input())).toThrow(/agree to the terms of use first/);
        expect(row()).toBeUndefined();
    });

    test('agreeing with the save records the agreement, from the saving account, and saves', () => {
        const who = newcomer();
        expect(saveSighting(store, who, ID, input({agree_terms: TERMS_VERSION}))).toBe('created');
        expect(agreements(who)).toEqual([{version: TERMS_VERSION, user_id: who.user_id}]);
        expect(me(store, who.user_id)!.contributor.terms_version).toBe(TERMS_VERSION);
    });

    test('only the current version may be agreed to', () => {
        expect(() => input({agree_terms: TERMS_VERSION + 1})).toThrow(/agree_terms must be the current version/);
        expect(() => input({agree_terms: 'yes'})).toThrow(/agree_terms/);
    });

    test('editing a sighting asks nothing: its owner agreed, or it predates the terms', () => {
        saveSighting(store, owner, ID, input());
        store.prepare('DELETE FROM terms_agreements WHERE contributor_id = ?').run(owner.contributor.id);
        expect(saveSighting(store, me(store, owner.user_id)!, ID, input({count: 5}))).toBe('updated');
    });

    test('agreeing twice records one agreement', () => {
        const who = newcomer();
        agreeToTerms(store, who, TERMS_VERSION);
        agreeToTerms(store, who, TERMS_VERSION);
        expect(agreements(who)).toHaveLength(1);
    });
});

describe('deleting a sighting', () => {
    test('its owner or an editor may; a stranger may not; one that is gone is reported', () => {
        saveSighting(store, owner, ID, input());
        expect(() => deleteSighting(store, stranger, ID)).toThrow(/only its owner or an editor/);
        expect(deleteSighting(store, editor, ID)).toBe(true);
        expect(photos()).toEqual([]);
        expect(deleteSighting(store, owner, ID)).toBe(false);
    });
});

describe("a contributor's own sightings, for the map to lay over the files", () => {
    const OTHER = '01977c2a-b313-77a9-8433-ffccbd56bf58';
    const DAY = ['2026-10-05T07:00:00Z', '2026-10-06T07:00:00Z'] as const;

    test('only theirs, only the span asked, as saved, newest first, with photos in order', () => {
        saveSighting(store, owner, ID, input());
        saveSighting(store, owner, OTHER, input({observed_at: '2026-10-05T19:00:00Z', photos: [], observed_from: {lon: -123.2, lat: 48.6}}));
        saveSighting(store, owner, '01977c2a-b313-77a9-8433-ffccbd56bf59', input({observed_at: '2026-10-04T19:00:00Z'}));
        saveSighting(store, stranger, '01977c2a-b313-77a9-8433-ffccbd56bf5a', input());
        // an editor's correction leaves it the owner's
        saveSighting(store, editor, ID, input({body: 'corrected'}));
        const own = ownSightings(store, owner.contributor.id, ...DAY);
        expect(own.map(s => s.id)).toEqual([OTHER, ID]);
        expect(own[1]).toMatchObject({
            observed_at: '2026-10-05T17:00:00.000000Z', location: {lon: -123.1, lat: 48.5}, observed_from: null,
            body: 'corrected', count: 3, direction: 'north', entity_id: 'SSA:0000900', contributor_id: owner.contributor.id,
            photos: [{src: 'https://salishsea.io/media/a.jpg', license: 'cc-by'}, {src: 'https://salishsea.io/media/b.jpg', license: 'cc-by'}],
        });
        expect(own[0]).toMatchObject({observed_from: {lon: -123.2, lat: 48.6}, photos: []});
        expect(ownSightings(store, editor.contributor.id, ...DAY)).toEqual([]);
    });

    test('a span must be two times in order, and not too long', () => {
        expect(() => ownSightings(store, owner.contributor.id, null, DAY[1])).toThrow(/since and until/);
        expect(() => ownSightings(store, owner.contributor.id, DAY[1], DAY[0])).toThrow(/since the earlier/);
        expect(() => ownSightings(store, owner.contributor.id, '2020-01-01T00:00:00Z', DAY[1])).toThrow(/400 days/);
    });
});

describe('feedback (039)', () => {
    test('trimmed, an empty optional field none, the sender stamped when signed in', () => {
        submitFeedback(store, owner.user_id, parseFeedback({name: ' Ann ', message: ' Hello ', email: ' ', page_url: 'https://salishsea.io/'}));
        submitFeedback(store, null, parseFeedback({name: 'Bob', message: 'Hi'}));
        expect(store.prepare('SELECT name, message, email, page_url, user_id FROM feedback ORDER BY id').all()).toEqual([
            {name: 'Ann', message: 'Hello', email: null, page_url: 'https://salishsea.io/', user_id: owner.user_id},
            {name: 'Bob', message: 'Hi', email: null, page_url: null, user_id: null},
        ]);
    });

    test('no name or message, or one too long, is refused', () => {
        expect(() => parseFeedback({name: ' ', message: 'x'})).toThrow(/a name and a message/);
        expect(() => submitFeedback(store, null, parseFeedback({name: 'x'.repeat(201), message: 'x'}))).toThrow(/too long/);
    });

    test('a sender is held to a few messages in a window', () => {
        const allow = rateLimiter(2, 1000);
        expect([allow('a', 0), allow('a', 1), allow('a', 2), allow('b', 2), allow('a', 1001)]).toEqual([true, true, false, true, true]);
    });
});

describe('searches (078)', () => {
    test('a hit and a miss are kept with nothing about who searched', () => {
        recordSearch(store, parseSearch({query: ' lime kiln ', results: 1, chosen_kind: 'place', chosen_label: 'Lime Kiln Point', page: 'map'}));
        recordSearch(store, parseSearch({query: 'jeff head', results: 0, page: 'individuals'}));
        recordSearch(store, parseSearch({query: 'j35', results: null, page: 'map'}));
        expect(store.prepare('SELECT query, results, chosen_kind, chosen_label, page FROM searches ORDER BY id').all()).toEqual([
            {query: 'lime kiln', results: 1, chosen_kind: 'place', chosen_label: 'Lime Kiln Point', page: 'map'},
            {query: 'jeff head', results: 0, chosen_kind: null, chosen_label: null, page: 'individuals'},
            {query: 'j35', results: null, chosen_kind: null, chosen_label: null, page: 'map'},
        ]);
        expect(store.prepare("SELECT name FROM pragma_table_info('searches')").all().map(c => (c as {name: string}).name))
            .toEqual(['id', 'created_at', 'query', 'results', 'chosen_kind', 'chosen_label', 'page']);
    });

    test('no query, no count, half a choice, or a query too long, is refused', () => {
        expect(() => parseSearch({query: ' ', results: 0})).toThrow(/query/);
        expect(() => parseSearch({query: 'x', results: -1})).toThrow(/query/);
        expect(() => parseSearch({query: 'x'})).toThrow(/query/);
        expect(() => parseSearch({query: 'x', results: 1, chosen_kind: 'place'})).toThrow(/kind and its label/);
        expect(() => recordSearch(store, parseSearch({query: 'x'.repeat(201), results: 0}))).toThrow(/too long/);
    });
});

describe("a feedback sender is the client's address, as the edge saw it", () => {
    const req = (headers: Record<string, string>) => ({headers, socket: {remoteAddress: '10.0.0.1'}}) as never;
    test("CloudFront's viewer address only with CloudFront's secret; otherwise Fly's client address", () => {
        expect(sender(req({'cloudfront-viewer-address': '203.0.113.5:443', 'x-origin-verify': 's3cret'}), 's3cret')).toBe('203.0.113.5');
        // forged: anyone reaching the Fly app directly could send the header
        expect(sender(req({'cloudfront-viewer-address': '203.0.113.5:443', 'fly-client-ip': '198.51.100.9'}), 's3cret')).toBe('198.51.100.9');
        expect(sender(req({'cloudfront-viewer-address': '203.0.113.5:443', 'x-origin-verify': 'guess', 'fly-client-ip': '198.51.100.9'}), 's3cret')).toBe('198.51.100.9');
        expect(sender(req({'x-forwarded-for': '1.2.3.4'}))).toBe('10.0.0.1');
    });
});

describe('a sighting anyone may read by id (salish-9uu.5)', () => {
    test('the sighting as saved, with its contributor\'s name; none for an unknown id; a malformed id refused', () => {
        saveSighting(store, owner, ID, input());
        const found = publicSighting(store, ID)!;
        expect(found.contributor).toEqual({name: 'Owner'});
        expect(found.sighting).toMatchObject({id: ID, count: 3, entity_id: 'SSA:0000900', contributor_id: owner.contributor.id,
            location: {lon: -123.1, lat: 48.5}, photos: [{src: 'https://salishsea.io/media/a.jpg', license: 'cc-by'},
                {src: 'https://salishsea.io/media/b.jpg', license: 'cc-by'}]});
        expect(publicSighting(store, '01977c2a-b313-77a9-8433-000000000000')).toBeNull();
        expect(() => publicSighting(store, 'not-a-uuid')).toThrow(/UUID/);
        deleteSighting(store, owner, ID);
        expect(publicSighting(store, ID)).toBeNull();
    });

    test('over HTTP, signed out: the occurrence as the build will publish it, species named from the export', async () => {
        saveSighting(store, owner, ID, input());
        const key = Buffer.alloc(32, 2);
        const server = serve({store, key, keys: async () => new Map(), origins: new Set(['https://salishsea.io']),
            names: ids => new Map(ids.filter(id => id === 'SSA:0000900')
                .map(id => [id, {common_name: 'Orca', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca'}]))}, 0);
        await new Promise(r => server.once('listening', r));
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        try {
            const res = await fetch(`${base}/api/sightings/${ID}`);
            expect(res.status).toBe(200);
            expect(res.headers.get('cache-control')).toBe('no-cache');
            const {occurrence} = await res.json() as {occurrence: Record<string, unknown>};
            expect(occurrence).toMatchObject({
                id: ID, count: 3, body: 'Three orcas heading north', attribution: 'Owner on SalishSea.io', observer: 'Owner',
                contributor_id: owner.contributor.id, location: {lon: -123.1, lat: 48.5}, direction: 'north',
                taxon: {entity_id: 'SSA:0000900', vernacular_name: 'Orca', scientific_name: 'Orcinus orca'},
                photos: [{src: 'https://salishsea.io/media/a.jpg', license: 'cc-by'}, {src: 'https://salishsea.io/media/b.jpg', license: 'cc-by'}],
                provider_slug: 'direct', accuracy: 50, observed_until: null,
            });
            expect(occurrence['observed_at']).toBe(isoMicros(new Date('2026-10-05T17:00:00Z')));
            expect((await fetch(`${base}/api/sightings/01977c2a-b313-77a9-8433-000000000000`)).status).toBe(404);
            expect((await fetch(`${base}/api/sightings/not-a-uuid`)).status).toBe(400);
            expect((await fetch(`${base}/api/sightings/${ID}`, {method: 'HEAD'})).status).toBe(200);
        } finally {
            server.close();
        }
    });
});

describe('the writes over HTTP', () => {
    test('signed out is 401; a save is 201 then 200 and wakes the build; feedback and searches are open; a flood is 429', async () => {
        let woken = 0;
        const key = Buffer.alloc(32, 2);
        const server = serve({store, key, keys: async () => new Map(), origins: new Set(['https://salishsea.io']),
            changed: () => { woken++; }, feedbackAllowed: rateLimiter(1, 60_000)}, 0);
        await new Promise(r => server.once('listening', r));
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const session = `salishsea_session=${mint(key, owner.user_id, 0)}`;
        const put = (cookie?: string) => fetch(`${base}/api/sightings/${ID}`, {
            method: 'PUT',
            headers: {'content-type': 'application/json', origin: 'https://salishsea.io', ...(cookie ? {cookie} : {})},
            body: JSON.stringify({observed_at: '2026-10-05T17:00:00Z', location: {lon: -123.1, lat: 48.5}, entity_id: 'SSA:0000900'}),
        });
        const feedback = () => fetch(`${base}/api/feedback`, {
            method: 'POST', headers: {'content-type': 'application/json', origin: 'https://salishsea.io'},
            body: JSON.stringify({name: 'Ann', message: 'Hi'}),
        });
        const searched = (origin?: string) => fetch(`${base}/api/searches`, {
            method: 'POST', headers: {'content-type': 'application/json', ...(origin ? {origin} : {})},
            body: JSON.stringify({query: 'orcas', results: 3, chosen_kind: 'place', chosen_label: 'Orcas Island', page: 'map'}),
        });
        try {
            expect((await put()).status).toBe(401);
            expect((await put(session)).status).toBe(201);
            expect((await put(session)).status).toBe(200);
            expect(woken).toBe(2);
            const del = await fetch(`${base}/api/sightings/${ID}`, {method: 'DELETE', headers: {origin: 'https://salishsea.io', cookie: session}});
            expect(del.status).toBe(200);
            expect(woken).toBe(3);
            const span = 'since=2026-10-05T07:00:00Z&until=2026-10-06T07:00:00Z';
            expect((await fetch(`${base}/api/sightings?${span}`)).status).toBe(401);
            const mine = await fetch(`${base}/api/sightings?${span}`, {headers: {cookie: session}});
            expect(mine.status).toBe(200);
            expect(await mine.json()).toEqual({sightings: []});
            expect((await fetch(`${base}/api/sightings?since=x&until=y`, {headers: {cookie: session}})).status).toBe(400);
            expect((await feedback()).status).toBe(201);
            expect((await feedback()).status).toBe(429);
            // A search is open to anyone from the site, and kept; from elsewhere it is refused.
            expect((await searched('https://salishsea.io')).status).toBe(201);
            expect((await searched()).status).toBe(403);
            expect(store.prepare('SELECT count(*) AS n FROM searches').get()).toEqual({n: 1});
            // Agreeing to the terms apart from a save, as the sign-in prompt does (#739).
            const fresh = me(store, signIn(store, {sub: 'g8', name: 'Fresh', email: null, email_verified: false, picture: null}))!;
            const terms = (version: unknown, cookie?: string) => fetch(`${base}/api/terms`, {
                method: 'POST',
                headers: {'content-type': 'application/json', origin: 'https://salishsea.io', ...(cookie ? {cookie} : {})},
                body: JSON.stringify({version}),
            });
            const freshSession = `salishsea_session=${mint(key, fresh.user_id, 0)}`;
            expect((await terms(TERMS_VERSION)).status).toBe(401);
            expect((await terms(TERMS_VERSION + 1, freshSession)).status).toBe(400);
            const agreed = await terms(TERMS_VERSION, freshSession);
            expect(agreed.status).toBe(200);
            expect((await agreed.json()).contributor.terms_version).toBe(TERMS_VERSION);
            const malformed = await fetch(`${base}/api/sightings/%E0%A4%A`, {method: 'DELETE', headers: {origin: 'https://salishsea.io', cookie: session}});
            expect(malformed.status).toBe(400);
        } finally {
            server.close();
        }
    });
});

describe('a day of sightings anyone may read (decision 158)', () => {
    const day = Temporal.PlainDate.from('2026-10-05');

    test("the day's sightings by everyone, each with its revision; none without a contributor", () => {
        saveSighting(store, owner, ID, input());
        const other = '01977c2a-b313-77a9-8433-000000000002';
        saveSighting(store, stranger, other, input({observed_at: '2026-10-05T18:00:00Z', photos: []}));
        const found = daySightings(store, day);
        expect(found.map(f => [f.sighting.id, f.contributor.name])).toEqual([[other, 'Stranger'], [ID, 'Owner']]);
        expect(found[1]!.sighting.revision).toBe(row()['revision']);
        // as the build, which joins each sighting to its contributor, leaves one out
        store.prepare('UPDATE observations SET contributor_id = NULL WHERE id = ?').run(other);
        expect(daySightings(store, day).map(f => f.sighting.id)).toEqual([ID]);
        deleteSighting(store, owner, ID);
        expect(daySightings(store, day)).toEqual([]);
    });

    test("the day's sightings are found by an index on their times, not by reading every one", () => {
        const prepare = vi.spyOn(store, 'prepare');
        daySightings(store, day);
        const sql = prepare.mock.calls[0]![0];
        prepare.mockRestore();
        const plan = store.prepare(`EXPLAIN QUERY PLAN ${sql}`).all('a', 'b') as {detail: string}[];
        expect(plan.map(step => step.detail)).toContainEqual(expect.stringMatching(/^SEARCH observations USING INDEX observations_observed_at/));
    });

    test('over HTTP, signed out: the public shape, not cached, and a day that is no date refused', async () => {
        saveSighting(store, owner, ID, input());
        const server = serve({store, key: Buffer.alloc(32, 2), keys: async () => new Map(),
            origins: new Set(['https://salishsea.io'])}, 0);
        await new Promise(r => server.once('listening', r));
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        try {
            const res = await fetch(`${base}/api/sightings?day=2026-10-05`);
            expect(res.status).toBe(200);
            expect(res.headers.get('cache-control')).toBe('no-store');
            const one = await (await fetch(`${base}/api/sightings/${ID}`)).json() as {occurrence: unknown};
            const answer = await res.json() as {now: number};
            expect(answer).toEqual({day: '2026-10-05', sightings: [one.occurrence], now: expect.any(Number)});
            expect(one.occurrence).toMatchObject({id: ID, revision: row()['revision']});
            // The store's clock, on the same scale as the revision: a page subtracts one from the other.
            expect(answer.now).toBeGreaterThanOrEqual(row()['revision'] as number);
            expect(answer.now).toBeLessThanOrEqual(Date.now());
            for (const bad of ['', '2026-13-01', 'today'])
                expect((await fetch(`${base}/api/sightings?day=${bad}`)).status).toBe(400);
        } finally {
            server.close();
        }
    });
});
