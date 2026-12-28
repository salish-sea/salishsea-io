/**
 * A contributor's page over real HTTP (decision 153): who may read it, and the switch that
 * makes it public. Every person and figure here is invented.
 */
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { ContributorFigures } from '../scripts/read-path/contributor-figures.ts';
import { contributorFigures, contributorPage, viewerOf, type Viewer } from './contributor-page.ts';
import { serve } from './server.ts';
import { mint } from './session.ts';
import { migrations, openStore } from './store/store.ts';
import { me, signIn, signOut, type Me } from './users.ts';

const KEY = Buffer.alloc(32, 5);
const ORIGIN = 'https://salishsea.io';

const figuresOf = (name: string, total: number): ContributorFigures => ({
    name, orcid: null, first_year: 2024, total, years: [{year: 2024, reports: total}], animals: [],
    reports_in_several_populations: 0, pod_only_reports: 0, regions: [], no_region_reports: total, photos: [],
});

let store: DatabaseSync, server: Server, base: string, dir: string, file: string;
let owner: Me, second: Me, another: Me, curator: Me, ownerCurator: Me;

const person = (sub: string, email: string | null = null) =>
    me(store, signIn(store, {sub, name: sub, email, email_verified: email !== null, picture: null}))!;

/** Write the figures file with a later modification time than any before it. */
let written = 0;
const writeFigures = async (text: string) => {
    await writeFile(file, text);
    const at = new Date(Date.UTC(2026, 0, 1) + ++written * 1000);
    await utimes(file, at, at);
};
const figuresFor = (who: Me, name: string, total: number) =>
    writeFigures(JSON.stringify({contributors: {[who.contributor.id]: figuresOf(name, total)}}));

beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'contributor-page-'));
    file = path.join(dir, 'contributor-figures.json');
    store = openStore(':memory:');
    owner = person('Invented Owner', 'owner@example.org');
    second = person('second account', 'owner@example.org');
    another = person('Invented Other');
    // every other mark there is, none of which opens a page
    store.prepare('UPDATE contributors SET editor = 1, facebook_sender = 1 WHERE id = ?').run(another.contributor.id);
    const markedCurator = (who: Me) => {
        store.prepare('UPDATE contributors SET curator = 1 WHERE id = ?').run(who.contributor.id);
        return me(store, who.user_id)!;
    };
    curator = markedCurator(person('Invented Curator'));
    ownerCurator = markedCurator(person('Invented Both'));
    await figuresFor(owner, 'Name In The File', 7);
    server = serve({store, key: KEY, keys: async () => new Map(), origins: new Set([ORIGIN]),
        figures: contributorFigures(dir)}, 0);
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
    server.close();
    store.close();
    vi.restoreAllMocks();
    await rm(dir, {recursive: true, force: true});
});

const cookieOf = (who: Me | null): Record<string, string> => who ? {cookie: `salishsea_session=${mint(KEY, who.user_id, 0)}`} : {};
const get = (who: Me | null, id: number | string) => fetch(`${base}/api/contributors/${id}`, {headers: cookieOf(who)});
const put = (who: Me | null, body: unknown, origin: string | null = ORIGIN) => fetch(`${base}/api/me/page`, {
    method: 'PUT',
    headers: {...cookieOf(who), 'content-type': 'application/json', ...(origin ? {origin} : {})},
    body: typeof body === 'string' ? body : JSON.stringify(body),
});
const publish = async (who: Me, published = true) => {
    const response = await put(who, {published, contributor: who.contributor.id});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({published});
};
/** Everything about an answer that could tell two apart, the time of day aside. */
const whole = async (response: Response) => ({
    status: response.status,
    headers: Object.fromEntries([...response.headers].filter(([name]) => name !== 'date')),
    body: await response.text(),
});
const noSuchPage = () => get(null, 999999).then(whole);
const columns = (who: Me) => store.prepare('SELECT page_published_at AS at, page_published_by AS by FROM contributors WHERE id = ?')
    .get(who.contributor.id) as {at: string | null, by: string | null};

describe('viewerOf', () => {
    const askers = () => ({signedOut: null, owner, second, another, curator});

    test('a private page is for its owner and curators', () => {
        const page = {contributorId: owner.contributor.id, published: false};
        expect(Object.fromEntries(Object.entries(askers()).map(([k, who]) => [k, viewerOf(who, page)])))
            .toEqual({signedOut: null, owner: 'owner', second: 'owner', another: null, curator: 'curator'});
    });

    test('a public page is for anyone', () => {
        const page = {contributorId: owner.contributor.id, published: true};
        expect(Object.fromEntries(Object.entries(askers()).map(([k, who]) => [k, viewerOf(who, page)])))
            .toEqual({signedOut: 'public', owner: 'owner', second: 'owner', another: 'public', curator: 'curator'});
    });

    test('someone who is both the owner and a curator is the owner', () => {
        expect(viewerOf(ownerCurator, {contributorId: ownerCurator.contributor.id, published: false})).toBe('owner');
    });
});

describe('GET /api/contributors/<id>', () => {
    const cases: [string, () => Me | null, Viewer | null, Viewer][] = [
        ['signed out', () => null, null, 'public'],
        ['the owner', () => owner, 'owner', 'owner'],
        ['a second account of the owner', () => second, 'owner', 'owner'],
        ['another person', () => another, null, 'public'],
        ['a curator', () => curator, 'curator', 'curator'],
    ];

    test.each(cases)('%s, private and then public', async (_, who, whenPrivate, whenPublic) => {
        for (const [published, viewer] of [[false, whenPrivate], [true, whenPublic]] as const) {
            if (published) await publish(owner);
            const response = await get(who(), owner.contributor.id);
            expect(response.headers.get('cache-control')).toBe('private, no-store');
            expect(response.headers.get('x-robots-tag')).toBe('noindex');
            if (viewer === null) {
                expect(await whole(response)).toEqual(await noSuchPage());
                continue;
            }
            expect(response.status).toBe(200);
            const {name: _name, orcid: _orcid, ...figures} = figuresOf('Name In The File', 7);
            // the name from the store, and no account's id
            expect(await response.json()).toEqual({name: 'Invented Owner', orcid: null, published, viewer, figures});
        }
    });

    test.each([false, true])('an owner who is a curator, published %s', async published => {
        if (published) await publish(ownerCurator);
        const response = await get(ownerCurator, ownerCurator.contributor.id);
        expect(await response.json()).toMatchObject({viewer: 'owner', published});
    });

    test('the 404 for no page is the same whatever the reason, and is not to be kept', async () => {
        const missing = await noSuchPage();
        expect(missing).toMatchObject({status: 404, headers: {'cache-control': 'private, no-store', 'x-robots-tag': 'noindex'}});
        expect(await whole(await get(null, owner.contributor.id))).toEqual(missing);
        expect(await whole(await get(another, owner.contributor.id))).toEqual(missing);
    });

    test('a session that has been signed out opens nothing', async () => {
        const headers = cookieOf(owner);
        signOut(store, owner.user_id);
        const response = await fetch(`${base}/api/contributors/${owner.contributor.id}`, {headers});
        expect(response.status).toBe(404);
    });

    test('a contributor nobody signs in as has no page, for curators either', async () => {
        const {id} = store.prepare(`INSERT INTO contributors (entity_id, name) VALUES ('e', 'Invented Witness') RETURNING id`)
            .get() as {id: number};
        await writeFigures(JSON.stringify({contributors: {[id]: figuresOf('Invented Witness', 3)}}));
        for (const who of [null, curator]) expect(await whole(await get(who, id))).toEqual(await noSuchPage());
    });

    /** A GET of the path exactly as written, which fetch would tidy first. */
    const raw = (path: string, who: Me) => new Promise<{status: number, cache: string | undefined, body: string}>((resolve, reject) => {
        const {port} = server.address() as AddressInfo;
        request({host: '127.0.0.1', port, path, headers: cookieOf(who)}, res => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => resolve({status: res.statusCode!, cache: res.headers['cache-control'], body}));
        }).on('error', reject).end();
    });

    test('an id that is not digits is no page, even to a curator', async () => {
        await publish(owner);
        const id = owner.contributor.id;
        for (const bad of ['', 'abc', '1.5', '-1', '0', `000${id}`, `${id}/`, `1/../${id}`, `%2e%2e/contributors/${id}`,
            `${id}/..`, '9'.repeat(400), '9007199254740993']) {
            expect([bad, await raw(`/api/contributors/${bad}`, curator)])
                .toEqual([bad, {status: 404, cache: 'private, no-store', body: '{"error":"no such page"}'}]);
        }
        expect((await raw(`/api/contributors/${id}?x=1`, curator)).status).toBe(200);
    });

    test('contributorPage refuses such an id by itself', () => {
        const id = String(owner.contributor.id);
        expect(contributorPage(store, undefined, curator, id)).not.toBeNull();
        for (const bad of ['', 'abc', '0', `0${id}`, `${id}.0`, `+${id}`, ` ${id}`, '0x1', '1e0'])
            expect([bad, contributorPage(store, undefined, curator, bad)]).toEqual([bad, null]);
    });

    describe('without figures', () => {
        const noFigures = async () => {
            for (const who of [owner, curator]) {
                const response = await get(who, owner.contributor.id);
                expect(response.status).toBe(200);
                expect(await response.json()).toMatchObject({name: 'Invented Owner', published: false, figures: null});
            }
            expect(await whole(await get(another, owner.contributor.id))).toEqual(await noSuchPage());
            await publish(owner);
            expect(await (await get(null, owner.contributor.id)).json())
                .toEqual({name: 'Invented Owner', orcid: null, published: true, viewer: 'public', figures: null});
        };

        test('no file', async () => {
            await rm(file);
            await noFigures();
        });

        test('no entry for this contributor', async () => {
            await figuresFor(another, 'Invented Other', 2);
            await noFigures();
        });

        test.each([
            ['cut off', '{"contributors": {"1": {"name": "Quoted Name", "total": 41'],
            ['not JSON', 'Quoted Name'],
            ['null', 'null'],
            ['another shape', '{"name": "Quoted Name"}'],
        ])('a broken file, %s, is logged without a word of it', async (_, text) => {
            const log = vi.spyOn(console, 'error').mockImplementation(() => {});
            await writeFigures(text);
            await noFigures();
            // once for the file, however often it is asked for
            expect(log.mock.calls).toEqual([['api: contributor-figures.json is not the figures the build writes']]);
        });
    });

    test('a file that can\'t be read is logged once, not at every request', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        await rm(file);
        await mkdir(file); // a directory where the file should be
        for (let i = 0; i < 3; i++) {
            const response = await get(owner, owner.contributor.id);
            expect(await response.json()).toMatchObject({figures: null});
        }
        expect(log.mock.calls).toEqual([['api: contributor-figures.json could not be read']]);
    });

    test('a file the build has rewritten is read again, after a broken one too', async () => {
        const total = async () => (await (await get(owner, owner.contributor.id)).json() as {figures: {total: number} | null}).figures?.total;
        expect(await total()).toBe(7);
        await figuresFor(owner, 'x', 8);
        expect(await total()).toBe(8);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await writeFigures('{');
        expect(await total()).toBeUndefined();
        await figuresFor(owner, 'x', 9);
        expect(await total()).toBe(9);
    });
});

describe('PUT /api/me/page', () => {
    const seenByOthers = async () => (await get(another, owner.contributor.id)).status;

    test('on, off and on again, each at once', async () => {
        expect(await seenByOthers()).toBe(404);
        await publish(owner);
        expect(await seenByOthers()).toBe(200);
        await publish(owner, false);
        expect(await seenByOthers()).toBe(404);
        expect(await whole(await get(null, owner.contributor.id))).toEqual(await noSuchPage());
        expect(columns(owner)).toEqual({at: null, by: null});
        await publish(owner);
        expect(await seenByOthers()).toBe(200);
    });

    test('keeps when the page stopped being private, and from which account', async () => {
        await publish(second);
        const first = columns(owner);
        expect(first.by).toBe(second.user_id);
        expect(Date.parse(first.at!)).not.toBeNaN();
        await publish(owner);
        expect(columns(owner)).toEqual(first);
        // either account may make it private again
        await publish(owner, false);
        expect(columns(owner)).toEqual({at: null, by: null});
    });

    test('changes the asker\'s own page and no other, a curator\'s ask included', async () => {
        await publish(owner);
        await publish(curator, false);
        expect(await seenByOthers()).toBe(200);
        await publish(curator);
        await publish(owner, false);
        await publish(curator);
        expect(await seenByOthers()).toBe(404);
        expect((await put(curator, {published: true, contributor: owner.contributor.id})).status).toBe(409);
        expect(columns(owner)).toEqual({at: null, by: null});
    });

    // A tab still shows the owner's page, and the browser has since signed in as another.
    test.each([false, true])('409, and neither page changed, for another contributor\'s number (published %s)', async published => {
        // both pages in the other state, so that a write to either would show
        if (!published) {
            await publish(owner);
            await publish(another);
        }
        const before = [columns(owner), columns(another)];
        const refused = await whole(await put(another, {published, contributor: owner.contributor.id}));
        expect(refused).toMatchObject({status: 409, body: '{"error":"this account is not that contributor\'s"}'});
        expect([columns(owner), columns(another)]).toEqual(before);
        // the same for a number nobody has, so the answer says nothing about any contributor
        expect(await whole(await put(another, {published, contributor: 999999}))).toEqual(refused);
        expect([columns(owner), columns(another)]).toEqual(before);
    });

    test('a second account of the same contributor may use the switch', async () => {
        expect(second.user_id).not.toBe(owner.user_id);
        expect((await put(second, {published: true, contributor: owner.contributor.id})).status).toBe(200);
        expect(await seenByOthers()).toBe(200);
    });

    test('needs no agreement to the terms', async () => {
        expect(owner.contributor.terms_version).toBeNull();
        await publish(owner);
    });

    test('401 signed out, and 403 from another site', async () => {
        const body = {published: true, contributor: owner.contributor.id};
        expect((await put(null, body)).status).toBe(401);
        expect((await put(owner, body, 'https://evil.example')).status).toBe(403);
        expect((await put(owner, body, null)).status).toBe(403);
        expect(columns(owner)).toEqual({at: null, by: null});
    });

    test('400 for anything but {published: true|false, contributor: <number>}', async () => {
        await publish(owner);
        const contributor = owner.contributor.id;
        for (const body of [{}, {published: false}, {contributor}, {published: 'false', contributor},
            {published: 0, contributor}, {published: null, contributor}, {Published: false, contributor},
            {published: false, contributor, also: 1}, {published: false, contributor: String(contributor)},
            {published: false, contributor: 0}, {published: false, contributor: -contributor},
            {published: false, contributor: contributor + 0.5}, {published: false, contributor: null},
            {published: false, contributor: 2 ** 53}, {published: false, id: contributor},
            '[false]', 'false', '{']) {
            expect([body, (await put(owner, body)).status]).toEqual([body, 400]);
        }
        expect(await seenByOthers()).toBe(200);
    });
});

test('the migration leaves every page private, those of contributors already in the store included', () => {
    const old = new DatabaseSync(':memory:');
    old.exec('PRAGMA foreign_keys = ON');
    const pages = migrations().find(m => m.name === '011-contributor-pages.sql')!;
    for (const m of migrations().filter(m => m.version < pages.version)) old.exec(m.sql);
    old.exec("INSERT INTO contributors (entity_id, name, curator) VALUES ('e', 'Invented Pat', 1)");
    old.exec("INSERT INTO users (id, google_sub, contributor_id, created_at) VALUES ('u', 'g', 1, 'now')");
    old.exec(pages.sql);
    expect(old.prepare('SELECT page_published_at AS at, page_published_by AS by FROM contributors').get())
        .toEqual({__proto__: null, at: null, by: null});
    // the two go together, and the account is one in the store
    expect(() => old.exec("UPDATE contributors SET page_published_at = 'now'")).toThrow(/CHECK/);
    expect(() => old.exec("UPDATE contributors SET page_published_by = 'u'")).toThrow(/CHECK/);
    expect(() => old.exec("UPDATE contributors SET page_published_at = 'now', page_published_by = 'nobody'")).toThrow(/FOREIGN KEY/);
    old.close();
});
