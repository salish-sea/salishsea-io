import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { idShard } from '../../src/read-path-shard.ts';
import {
    acceptsEncoding, applyPreview, cardImageUrl, handler, misplacedTags, nativeOccurrence, pageFile, pageFor, publishedOccurrence,
    type Occurrence,
} from './preview.ts';

// The page the handler rewrites is the site's own source page: its tags are the ones the
// build keeps near the top (the build's own check is scripts/check-preview-tags.ts).
const SHELL = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

const sampleOccurrence = {
    id: 'abc123',
    taxon: { vernacular_name: 'Orca' },
    observed_at: '2025-06-03T14:32:00Z',
    count: 3,
    photos: [{ src: 'https://example.com/orca.jpg', license: 'cc0' }],
    location: { lon: -123.0882, lat: 48.6132 },
} satisfies Occurrence;

type Published = Occurrence & { [field: string]: unknown };

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'preview-test-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** The build's files for these sightings: the id index names each one's day (2025-06-03), and the day's file holds them. */
function publish(occurrences: Published[], aliases: Record<string, string> = {}) {
    for (const sub of ['ids', 'days', 'aliases']) mkdirSync(join(dir, sub), { recursive: true });
    for (const o of occurrences) {
        const file = join(dir, 'ids', `${idShard(o.id)}.json`);
        let shard: Record<string, string> = {};
        try { shard = JSON.parse(readFileSync(file, 'utf8')); } catch { /* the first in its shard */ }
        shard[o.id] = '2025-06-03';
        writeFileSync(file, JSON.stringify(shard));
    }
    writeFileSync(join(dir, 'days', '2025-06-03.json'), JSON.stringify(occurrences));
    for (const [old, current] of Object.entries(aliases)) {
        const file = join(dir, 'aliases', `${idShard(old)}.json`);
        writeFileSync(file, JSON.stringify({ [old]: current }));
    }
}

/** The page as the handler gives it for a query, with only the build's files to read (and a write API that has nothing). */
async function pageOf(query: string, ...occurrences: Published[]): Promise<string> {
    publish(occurrences);
    return pageFor(SHELL, new URLSearchParams(query), id => publishedOccurrence(dir, id));
}

const metaContent = (html: string, key: string) =>
    html.match(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)">`))?.[1];

describe('the preview of a sighting', () => {
    it('gives the generic tags, with fb:app_id, for a link that names nothing', async () => {
        const html = await pageOf('');
        expect(html).toContain('<title>Salish Sea — Whale &amp; Orca Sightings Map</title>');
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/social-card.jpg');
        expect(metaContent(html, 'og:image:width')).toBe('1200');
        expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
        expect(metaContent(html, 'fb:app_id')).toBe('678644427974059');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/');
    });

    it('titles a sighting, describes it, and shows its open-licensed photo', async () => {
        const html = await pageOf('o=abc123', sampleOccurrence);
        expect(html).toContain('<title>Orca · June 3, 2025</title>');
        expect(metaContent(html, 'og:title')).toBe('Orca · June 3, 2025');
        expect(metaContent(html, 'og:description')).toBe('3 Orcas · 07:32 PDT');
        expect(metaContent(html, 'description')).toBe('3 Orcas · 07:32 PDT');
        expect(metaContent(html, 'og:image')).toBe('https://example.com/orca.jpg');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/?o=abc123');
        expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
        expect(metaContent(html, 'fb:app_id')).toBe('678644427974059');
        // The page's size tags are the brand card's, not the photo's.
        expect(metaContent(html, 'og:image:width')).toBeUndefined();
        expect(metaContent(html, 'og:image:height')).toBeUndefined();
    });

    it('keeps the rest of the page as it was', async () => {
        const html = await pageOf('o=abc123', sampleOccurrence);
        expect(html).toContain('http-equiv="Content-Security-Policy"');
        expect(html).toContain('<script type="module" src="src/salish-sea.ts"></script>');
        expect(html).toContain('<salish-sea></salish-sea>');
    });

    it('reads an evening sighting, next-day in UTC, on Washington\'s clock', async () => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, observed_at: '2026-08-30T01:38:00Z', count: 5 });
        expect(html).toContain('Orca · August 29, 2026');
        expect(html).toContain('18:38 PDT');
        expect(html).not.toContain('August 30, 2026');
        expect(html).not.toContain('01:38');
    });

    it('reads a timestamp with no zone as UTC', async () => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, observed_at: '2026-08-30 01:38:00' });
        expect(html).toContain('Orca · August 29, 2026');
        expect(html).toContain('18:38 PDT');
    });

    it('leaves an explicit negative offset alone', async () => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, observed_at: '2026-08-29T18:38:00-07:00' });
        expect(html).toContain('Orca · August 29, 2026');
        expect(html).toContain('18:38 PDT');
    });

    it('names a winter clock PST', async () => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, observed_at: '2026-11-29T23:28:00Z', count: 4 });
        expect(metaContent(html, 'og:description')).toBe('4 Orcas · 15:28 PST');
    });

    it('says "1 Orca" for one animal, not "1 Orcas"', async () => {
        expect(metaContent(await pageOf('o=abc123', { ...sampleOccurrence, count: 1 }), 'og:description')).toBe('1 Orca · 07:32 PDT');
        expect(metaContent(await pageOf('o=abc123', { ...sampleOccurrence, count: null }), 'og:description')).toBe('1 Orca · 07:32 PDT');
        expect(metaContent(await pageOf('o=abc123', { ...sampleOccurrence, count: 0 }), 'og:description')).toBe('0 Orcas · 07:32 PDT');
    });

    it('says where a sighting was, as its card on the site does', async () => {
        expect(metaContent(await pageOf('o=abc123', { ...sampleOccurrence, place: 'Admiralty Inlet', landmark: 'Olele Point' }), 'og:description'))
            .toBe('3 Orcas · 07:32 PDT · Admiralty Inlet, off Olele Point');
        expect(metaContent(await pageOf('o=abc123', { ...sampleOccurrence, place: 'Admiralty Inlet', landmark: null }), 'og:description'))
            .toBe('3 Orcas · 07:32 PDT · Admiralty Inlet');
        // A landmark comes only with a region.
        expect(metaContent(await pageOf('o=abc123', { ...sampleOccurrence, place: null, landmark: 'Olele Point' }), 'og:description'))
            .toBe('3 Orcas · 07:32 PDT');
    });

    it('names each clock when a bout spans the change from daylight time', async () => {
        const bout = {
            id: 'orcasound:bout_x:SSA:0000900',
            taxon: { vernacular_name: 'Killer whale' },
            observed_at: '2026-11-01T08:55:00Z',
            observed_until: '2026-11-01T09:05:00Z',
            count: null, photos: [], location: { lon: -122.76, lat: 48.13 },
            provider_slug: 'orcasound', identifiers: [], attribution: 'Orcasound moderators at Port Townsend',
        };
        expect(await pageOf(`o=${encodeURIComponent(bout.id)}`, bout)).toContain('01:55 PDT–01:05 PST');
    });

    it('describes an acoustic occurrence as heard, over its span, at its hydrophone', async () => {
        const bout = {
            id: 'orcasound:bout_031YvAeJ4O13YgkbQlc8yJ:SSA:0000900',
            taxon: { vernacular_name: 'Killer whale' },
            observed_at: '2025-11-10T04:00:50.373+00:00',
            observed_until: '2025-11-10T04:30:32.358+00:00',
            count: null, photos: [], location: { lon: -122.760614, lat: 48.135743 },
            provider_slug: 'orcasound',
            identifiers: ['J pod', 'K pod', 'Southern Resident'],
            attribution: 'Orcasound moderators at Port Townsend',
        };
        const html = await pageOf(`o=${encodeURIComponent(bout.id)}`, bout);
        expect(html).toContain('Killer whale heard · November 9, 2025');
        expect(html).toContain('J pod, K pod, Southern Resident · 20:01–20:31 PST · Port Townsend hydrophone');
        expect(html).not.toContain('1 Killer whales');
        expect(metaContent(html, 'og:image')).toBe(`https://salishsea.io/cards/o/${encodeURIComponent(bout.id)}.jpg`);
    });

    it.each([
        ['cc-by-nc', [{ src: 'https://example.com/restricted.jpg', license: 'cc-by-nc' }]],
        ['no photos', []],
        ['no open photo', [
            { src: 'https://example.com/photo1.jpg', license: 'cc-by-nd' },
            { src: 'https://example.com/photo2.jpg', license: 'none' },
            { src: 'https://example.com/photo3.jpg', license: null },
        ]],
    ])('falls back to the map card when there is no open photo (%s)', async (_, photos) => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, photos });
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/cards/o/abc123.jpg');
        expect(html).not.toContain('example.com');
        expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
    });

    it('percent-encodes the colon in a provider-prefixed id', async () => {
        const html = await pageOf('o=inaturalist:375544838', { ...sampleOccurrence, id: 'inaturalist:375544838', photos: [] });
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/cards/o/inaturalist%3A375544838.jpg');
    });

    it('falls back to the brand card for a photoless sighting with no position', async () => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, photos: [], location: null });
        expect(html).not.toContain('/cards/o/');
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/social-card.jpg');
        expect(metaContent(html, 'og:image:width')).toBe('1200');
        expect(html).toContain('Orca · June 3, 2025');
    });

    it('still uses an open photo when the sighting has no position', async () => {
        expect(metaContent(await pageOf('o=abc123', { ...sampleOccurrence, location: null }), 'og:image')).toBe('https://example.com/orca.jpg');
    });

    it("draws a sighting's map card at the zoom of the view it was shared from", async () => {
        const html = await pageOf('o=abc123&x=-13649453&y=6103847&z=12', { ...sampleOccurrence, photos: [] });
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/cards/o/abc123/12.jpg');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/?o=abc123&amp;x=-13649453&amp;y=6103847&amp;z=12');
    });

    it('prefers the sighting when both o and d are given', async () => {
        const html = await pageOf('d=2026-07-27&o=abc123', { ...sampleOccurrence, photos: [] });
        expect(html).toContain('/cards/o/abc123.jpg');
        expect(html).not.toContain('/cards/day/');
    });
});

describe('the iNaturalist thumbnail', () => {
    it.each([
        ['https://inaturalist-open-data.s3.amazonaws.com/photos/705787369/square.jpg', 'https://inaturalist-open-data.s3.amazonaws.com/photos/705787369/large.jpg'],
        ['https://inaturalist-open-data.s3.amazonaws.com/photos/1/square.jpeg', 'https://inaturalist-open-data.s3.amazonaws.com/photos/1/large.jpeg'],
        ['https://static.inaturalist.org/photos/42/square.png', 'https://static.inaturalist.org/photos/42/large.png'],
    ])('becomes the large photo: %s', (src, large) => {
        expect(cardImageUrl(src)).toBe(large);
    });

    it.each([
        'https://au-hw-media-m.happywhale.com/49f1c4f4-1f5b-4c6f-9c7a-000000000000.jpg',
        'https://spotter-production.s3.amazonaws.com/images/photo.jpg',
        'https://salishsea-io.s3.us-west-2.amazonaws.com/Js-susan.jpg',
        'https://example.com/photos/7/square.jpg',
        'https://evil-inaturalist.example/photos/7/square.jpg',
        'https://static.inaturalist.org.evil.example/photos/7/square.jpg',
        'https://inaturalist-open-data.s3.amazonaws.com.evil.example/photos/7/square.jpg',
        'https://inaturalist-open-data.s3.amazonaws.com/photos/705787369/large.jpg',
    ])('is left alone: %s', src => {
        expect(cardImageUrl(src)).toBe(src);
    });

    it('is the picture in a sighting\'s preview', async () => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, photos: [{ src: 'https://static.inaturalist.org/photos/42/square.png', license: 'cc-by' }] });
        expect(metaContent(html, 'og:image')).toBe('https://static.inaturalist.org/photos/42/large.png');
    });
});

describe('the preview of a day', () => {
    it('names a day card for a shared date', async () => {
        const html = await pageOf('d=2026-07-27');
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/cards/day/2026-07-27.jpg');
        expect(html).toContain('<title>Sightings · July 27, 2026</title>');
        expect(metaContent(html, 'og:description')).toBe('Whale and marine-mammal sightings reported across the Salish Sea on July 27, 2026.');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/?d=2026-07-27');
        expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
    });

    it('frames the day card on the view a link was shared from', async () => {
        const html = await pageOf('d=2026-11-10&x=-13638453&y=6082529&z=11');
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/cards/day/2026-11-10/-13638453,6082529,11.jpg');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/?d=2026-11-10&amp;x=-13638453&amp;y=6082529&amp;z=11');
    });

    it('rounds a view, and brings its zoom into the range the renderer draws', async () => {
        expect(await pageOf('d=2026-11-10&x=-13638453.4&y=6082528.6&z=18')).toContain('/cards/day/2026-11-10/-13638453,6082529,15.jpg');
        expect(await pageOf('d=2026-11-10&x=0&y=0&z=1')).toContain('/cards/day/2026-11-10/0,0,3.jpg');
    });

    it.each([
        ['x=-13638453&y=6082529', 'no zoom'],
        ['x=&y=6082529&z=11', 'an empty x'],
        ['x=west&y=6082529&z=11', 'a word'],
        ['x=-13638453&y=99999999&z=11', 'a point off the map'],
        ['x=Infinity&y=6082529&z=11', 'an infinite x'],
    ])('frames the Salish Sea when the view is unusable: %s (%s)', async view => {
        expect(metaContent(await pageOf(`d=2026-11-10&${view}`), 'og:image')).toBe('https://salishsea.io/cards/day/2026-11-10.jpg');
    });

    it.each([
        ['2026-02-31', 'a date that does not exist'],
        ['2026-13-01', 'a month that does not exist'],
        ['2026-7-27', 'an unpadded date'],
        ['yesterday', 'a word'],
        ['', 'an empty value'],
    ])('gives the generic tags for %s (%s)', async date => {
        const html = await pageOf(`d=${date}`);
        expect(html).not.toContain('/cards/day/');
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/social-card.jpg');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/');
        expect(html).toContain('Salish Sea');
    });
});

describe('what a search engine is told', () => {
    const noindex = '<meta name="robots" content="noindex">';

    it('asks that a sighting link not be indexed', async () => {
        expect(await pageOf('o=abc123', sampleOccurrence)).toContain(noindex);
    });

    it('asks it too when the sighting is not found, since the address is still a sighting link', async () => {
        expect(await pageOf('o=nonexistent-id')).toContain(noindex);
    });

    it('does not for a day link, a plain map, or an address with other parameters', async () => {
        expect(await pageOf('d=2026-07-27')).not.toContain('robots');
        expect(await pageOf('d=nonsense')).not.toContain('robots');
        expect(await pageOf('')).not.toContain('robots');
        expect(await pageOf('x=1&y=2&z=3')).not.toContain('robots');
        expect(await pageOf('o=')).not.toContain('robots');
    });

    it('does not say it of the page in the image', () => {
        expect(SHELL).not.toContain('robots');
    });

    it('has fb:app_id in the page itself, so the generic page and every fallback carry it', () => {
        expect(metaContent(SHELL, 'fb:app_id')).toBe('678644427974059');
    });
});

describe('finding the sighting', () => {
    it('gives the generic tags for an id nothing holds', async () => {
        const html = await pageOf('o=nonexistent-id');
        expect(html).toContain('og:title" content="Salish Sea');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/');
    });

    it('reads an old-form Maplify id through the aliases, under its current id', async () => {
        const current = 'maplify:whale_alert:228809';
        publish([{ ...sampleOccurrence, id: current }], { 'maplify:228809': current });
        const html = await pageFor(SHELL, new URLSearchParams('o=maplify:228809'), id => publishedOccurrence(dir, id));
        expect(html).toContain('Orca · June 3, 2025');
        expect(metaContent(html, 'og:url')).toBe(`https://salishsea.io/?o=${encodeURIComponent(current)}`);
    });

    it('gives the generic tags for an old-form Maplify id with no alias, because two sources use the number', async () => {
        const html = await pageOf('o=maplify:228809',
            { ...sampleOccurrence, id: 'maplify:whale_alert:228809' }, { ...sampleOccurrence, id: 'maplify:wras:228809' });
        expect(html).toContain('og:title" content="Salish Sea');
    });

    it('does not find an id that names an inherited property', async () => {
        for (const id of ['constructor', '__proto__', 'maplify:constructor', 'toString'])
            expect(await publishedOccurrence(dir, id)).toBeNull();
        publish([sampleOccurrence]);
        for (const id of ['constructor', '__proto__', 'toString'])
            expect(await publishedOccurrence(dir, id)).toBeNull();
    });

    it('does not follow a day the index names that is not a date', async () => {
        mkdirSync(join(dir, 'ids'), { recursive: true });
        writeFileSync(join(dir, 'ids', `${idShard('abc123')}.json`), JSON.stringify({ abc123: '../../etc/passwd' }));
        expect(await publishedOccurrence(dir, 'abc123')).toBeNull();
    });

    it('does not read a file outside the export for any id', async () => {
        expect(await publishedOccurrence(dir, '../../../etc/passwd')).toBeNull();
    });
});

describe('a sighting saved since the last build', () => {
    let api: Server;
    let requested: string[];
    let apiPort: number;
    const fresh = { ...sampleOccurrence, id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' };

    beforeEach(async () => {
        requested = [];
        api = createServer((req, res) => {
            requested.push(req.url ?? '');
            if (req.url === `/api/sightings/${fresh.id}`) {
                res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ occurrence: fresh }));
            } else {
                res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'no such sighting' }));
            }
        });
        await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
        apiPort = (api.address() as AddressInfo).port;
    });
    afterEach(() => new Promise<void>(resolve => api.close(() => resolve())));

    const lookup = (id: string) => async () => await publishedOccurrence(dir, id) ?? await nativeOccurrence(apiPort, id);

    it('is asked of the write API, for a native id the files do not hold', async () => {
        publish([]);
        expect(await lookup(fresh.id)()).toMatchObject({ id: fresh.id });
        expect(requested).toEqual([`/api/sightings/${fresh.id}`]);
    });

    it('is not asked of the write API when a file holds the sighting', async () => {
        publish([sampleOccurrence]);
        expect(await lookup('abc123')()).toMatchObject({ id: 'abc123' });
        expect(requested).toEqual([]);
    });

    it('is not asked about an upstream id the files do not hold', async () => {
        publish([]);
        expect(await lookup('maplify:1')()).toBeNull();
        expect(requested).toEqual([]);
    });

    it('is not found when the write API has not got it either', async () => {
        publish([]);
        expect(await lookup('0199a1b2-0000-7e5f-8a9b-0c1d2e3f4a5b')()).toBeNull();
    });

    it('is not found when the write API is down, as in maintenance mode', async () => {
        await new Promise<void>(resolve => api.close(() => resolve()));
        expect(await nativeOccurrence(apiPort, fresh.id)).toBeNull();
        api = createServer().listen(0); // for afterEach to close
    });

    it('is not found when the write API is slower than the lookup allows', async () => {
        await new Promise<void>(resolve => api.close(() => resolve()));
        api = createServer(() => { /* never answers */ });
        await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
        const started = Date.now();
        expect(await nativeOccurrence((api.address() as AddressInfo).port, fresh.id, 100)).toBeNull();
        expect(Date.now() - started).toBeLessThan(1000);
    });

    it('is not found when the write API sends headers and then drips its body past the limit, and the slot is freed', async () => {
        await new Promise<void>(resolve => api.close(() => resolve()));
        api = createServer((_, res) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.write('{"occurrence":');
            const drip = setInterval(() => res.write(' '), 60);
            res.on('close', () => clearInterval(drip));
        });
        await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
        const slowPort = (api.address() as AddressInfo).port;
        // The socket is never silent for 150 ms, so only an absolute limit can end this.
        const started = Date.now();
        expect(await nativeOccurrence(slowPort, fresh.id, 150)).toBeNull();
        expect(Date.now() - started).toBeLessThan(600);

        // Through the handler, with one slot: the page is the generic one, and the next request is served.
        publish([]);
        const server = createServer(handler(async () => SHELL,
            id => nativeOccurrence(slowPort, id, 150), 1));
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const port = (server.address() as AddressInfo).port;
        const get = (path: string) => new Promise<{ status: number, body: string }>(resolve =>
            request({ host: '127.0.0.1', port, path }, res => {
                const chunks: Buffer[] = [];
                res.on('data', (c: Buffer) => chunks.push(c));
                res.on('end', () => resolve({ status: res.statusCode!, body: Buffer.concat(chunks).toString() }));
            }).end());
        try {
            const first = await get(`/?o=${fresh.id}`);
            expect(first.status).toBe(200);
            expect(first.body).toContain('og:title" content="Salish Sea');
            expect((await get('/?d=2026-07-27')).status).toBe(200); // not 503: the slot was released
        } finally {
            server.closeAllConnections();
            server.close();
        }
    });

    it('is not found when the write API answers with something that is not a sighting', async () => {
        await new Promise<void>(resolve => api.close(() => resolve()));
        api = createServer((_, res) => { res.writeHead(200).end('<html>not json'); });
        await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
        expect(await nativeOccurrence((api.address() as AddressInfo).port, fresh.id)).toBeNull();
    });
});

describe('hostile input', () => {
    const hostile = '"><script>alert(1)</script>&\'';

    it('is never written into the page from o, whether or not it names a sighting', async () => {
        const html = await pageOf(`o=${encodeURIComponent(hostile)}`);
        expect(html).not.toContain('<script>alert');
        expect(html).not.toContain('alert(1)');
    });

    it('is escaped from the sighting\'s own text, which is ingested data', async () => {
        const id = 'x"><script>alert(1)</script>';
        const html = await pageOf(`o=${encodeURIComponent(id)}`, {
            ...sampleOccurrence, id,
            taxon: { vernacular_name: '"><b>Orca' }, place: '<i>Strait', landmark: '&"Point',
            photos: [{ src: 'https://example.com/a"><script>1</script>.jpg', license: 'cc0' }],
        });
        expect(html).not.toContain('<script>alert');
        expect(html).not.toContain('<script>1');
        expect(html).not.toContain('<b>Orca');
        expect(html).not.toContain('<i>Strait');
        expect(html).toContain('&quot;&gt;&lt;b&gt;Orca');
        // The page's own script tag is still there, once.
        expect(html.match(/<script type="module" src="src\/salish-sea.ts">/g)).toHaveLength(1);
    });

    it('is not written from d, x, y or z', async () => {
        const html = await pageOf(`d=${encodeURIComponent(hostile)}&x=${encodeURIComponent(hostile)}&y=${encodeURIComponent(hostile)}&z=${encodeURIComponent(hostile)}`);
        expect(html).not.toContain('alert');
        expect(metaContent(html, 'og:url')).toBe('https://salishsea.io/');
    });

    it('is not written from x, y or z beside a good date', async () => {
        const html = await pageOf(`d=2026-11-10&x=${encodeURIComponent(hostile)}&y=1&z=2`);
        expect(html).not.toContain('alert');
        expect(html).toContain('/cards/day/2026-11-10.jpg');
    });

    it('keeps a view\'s numbers as numbers, even written strangely', async () => {
        const html = await pageOf('d=2026-11-10&x=1e3&y=0x10&z=%2B7.4');
        expect(metaContent(html, 'og:image')).toBe('https://salishsea.io/cards/day/2026-11-10/1000,16,7.jpg');
    });

    it('does not let $ patterns in a sighting\'s text act as replacement patterns', async () => {
        const html = await pageOf('o=abc123', { ...sampleOccurrence, taxon: { vernacular_name: "$& $1 $'" } });
        expect(metaContent(html, 'og:title')).toBe("$&amp; $1 $' · June 3, 2025");
    });

    it('does not take an overlong id for a sighting', async () => {
        let asked = 0;
        const html = await pageFor(SHELL, new URLSearchParams(`o=${'a'.repeat(5000)}`), async () => { asked += 1; return null; });
        expect(asked).toBe(0);
        expect(html).toContain('noindex');
    });
});

describe('the page it rewrites', () => {
    it('fails loudly when the page has lost a tag it replaces', () => {
        const preview = { title: 't', description: 'd', url: 'u', image: 'i', noindex: false };
        expect(() => applyPreview(SHELL.replace(/<meta property="og:title"[^>]*>/, ''), preview, false)).toThrow(/og:title/);
        expect(() => applyPreview(SHELL + SHELL, preview, false)).toThrow(/found 2/);
    });

    it('keeps the Open Graph tags near the top of the source page, before any style', () => {
        expect(misplacedTags(SHELL)).toBeNull();
    });

    it('notices tags pushed past the start of the page, or behind a style', () => {
        const css = '<style>' + 'a{}'.repeat(2000) + '</style>';
        expect(misplacedTags(SHELL.replace('<title>', css + '<title>'))).toMatch(/after the first <style>/);
        expect(misplacedTags(SHELL.replace('<title>', '<!--' + 'x'.repeat(5000) + '-->\n<title>'))).toMatch(/past the first 4096/);
        // Each tag the handler relies on is checked, not only the last: a moved og:title fails, and so does a missing fb:app_id.
        const style = '<style>a{}</style>';
        for (const tag of ['og:title', 'og:url', 'fb:app_id']) {
            const line = SHELL.match(new RegExp(`\\s*<meta property="${tag}" content="[^"]*">`))![0];
            expect(misplacedTags(SHELL.replace(line, '').replace('</head>', style + line + '</head>')), tag).toMatch(new RegExp(`${tag} meta comes after the first <style>`));
            expect(misplacedTags(SHELL.replace(line, '')), tag).toMatch(new RegExp(`${tag} meta: expected exactly one, found 0`));
        }
        // The end is measured in bytes: multibyte text before the tags counts for what it takes on the wire.
        expect(misplacedTags(SHELL.replace('<title>', '<!--' + 'é'.repeat(1800) + '-->\n<title>'))).toMatch(/past the first 4096/);
        expect(misplacedTags(SHELL.replace('<title>', '<!--' + 'e'.repeat(1800) + '-->\n<title>'))).toBeNull();
        expect(misplacedTags('<html></html>')).toMatch(/og:title meta: expected exactly one, found 0/);
    });
});

describe('the server', () => {
    let server: Server;
    let port: number;
    let indexFile: string;
    let apiPort = 1; // nothing listens there: the write API is down

    beforeEach(async () => {
        indexFile = join(dir, 'index.html');
        writeFileSync(indexFile, SHELL);
        publish([sampleOccurrence]);
        server = createServer(handler(pageFile(indexFile),
            async id => await publishedOccurrence(dir, id) ?? await nativeOccurrence(apiPort, id)));
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        port = (server.address() as AddressInfo).port;
    });
    afterEach(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));

    type Answer = { status: number, headers: Record<string, string | string[] | undefined>, body: Buffer };
    const get = (path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<Answer>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path, method, headers }, res => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
        });
        req.on('error', reject);
        req.end();
    });

    it('answers a sighting link with the sighting\'s tags, uncompressed when the client asks for nothing else', async () => {
        const answer = await get('/?o=abc123');
        expect(answer.status).toBe(200);
        expect(answer.headers['content-type']).toBe('text/html; charset=utf-8');
        expect(answer.headers['cache-control']).toBe('no-cache');
        expect(answer.headers['content-encoding']).toBeUndefined();
        expect(answer.body.toString()).toContain('<title>Orca · June 3, 2025</title>');
        expect(answer.body.toString()).toContain('<meta name="robots" content="noindex">');
    });

    it('answers /index.html too, and a day link without noindex', async () => {
        const answer = await get('/index.html?d=2026-07-27');
        expect(answer.status).toBe(200);
        expect(answer.body.toString()).toContain('Sightings · July 27, 2026');
        expect(answer.body.toString()).not.toContain('noindex');
    });

    it('compresses with Brotli, else gzip, as the client accepts', async () => {
        const plain = (await get('/?o=abc123')).body.toString();
        const br = await get('/?o=abc123', { 'accept-encoding': 'gzip, deflate, br, zstd' });
        expect(br.headers['content-encoding']).toBe('br');
        expect(brotliDecompressSync(br.body).toString()).toBe(plain);
        expect(br.body.length).toBeLessThan(plain.length);
        const gzip = await get('/?o=abc123', { 'accept-encoding': 'gzip;q=0.8, identity' });
        expect(gzip.headers['content-encoding']).toBe('gzip');
        expect(gunzipSync(gzip.body).toString()).toBe(plain);
        expect(gzip.headers['vary']).toBe('Accept-Encoding');
        expect((await get('/?o=abc123', { 'accept-encoding': 'br;q=0, gzip;q=1' })).headers['content-encoding']).toBe('gzip');
        // A coding it was not offered is not used, and a name that only contains one does not count.
        expect((await get('/?o=abc123', { 'accept-encoding': 'zstd, xbr' })).headers['content-encoding']).toBeUndefined();
    });

    it('gives a validator, and answers 304 to a request that has it, in any encoding', async () => {
        const first = await get('/?o=abc123', { 'accept-encoding': 'br' });
        const etag = first.headers['etag'] as string;
        expect(etag).toMatch(/^W\/"[\w-]{22}"$/);
        for (const encoding of ['br', 'gzip', 'identity']) {
            const again = await get('/?o=abc123', { 'if-none-match': etag, 'accept-encoding': encoding });
            expect(again.status).toBe(304);
            expect(again.body).toHaveLength(0);
            expect(again.headers['etag']).toBe(etag);
            expect(again.headers['cache-control']).toBe('no-cache');
        }
        expect((await get('/?o=abc123', { 'if-none-match': '"other", ' + etag })).status).toBe(304);
        expect((await get('/?o=abc123', { 'if-none-match': 'W/"stale"' })).status).toBe(200);
        // Another link has another validator.
        expect((await get('/?d=2026-07-27', { 'if-none-match': etag })).status).toBe(200);
    });

    it('answers HEAD with the headers and no body', async () => {
        const answer = await get('/?o=abc123', {}, 'HEAD');
        expect(answer.status).toBe(200);
        expect(answer.body).toHaveLength(0);
        expect(Number(answer.headers['content-length'])).toBeGreaterThan(1000);
    });

    it('gives 200 and the generic tags for unknown and malformed input', async () => {
        for (const path of ['/?o=nope', '/?o=%FF%FE', '/?o=', '/?d=bogus', '/?d=2026-02-31', '/?x=1', '/?o=%00', '/?%',
            `/?o=${'a'.repeat(5000)}`, '/?d[]=1&o[]=2']) {
            const answer = await get(path);
            expect(answer.status, path).toBe(200);
            expect(answer.body.toString(), path).toContain('og:title" content="Salish Sea');
        }
    });

    it('gives the generic tags for a native id when the write API is down', async () => {
        const answer = await get('/?o=0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b');
        expect(answer.status).toBe(200);
        expect(answer.body.toString()).toContain('og:title" content="Salish Sea');
    });

    it('answers only the map page, and only to a read', async () => {
        expect((await get('/assets/x.js')).status).toBe(404);
        expect((await get('/', {}, 'POST')).status).toBe(405);
    });

    it('rereads the page when its file is replaced, and keeps the last one when it is gone', async () => {
        const first = await get('/?d=2026-07-27');
        expect(first.body.toString()).toContain('<salish-sea></salish-sea>');
        await new Promise(resolve => setTimeout(resolve, 20));
        writeFileSync(indexFile, SHELL.replace('<salish-sea></salish-sea>', '<salish-sea data-new></salish-sea>'));
        expect((await get('/?d=2026-07-27')).body.toString()).toContain('data-new');
        rmSync(indexFile);
        expect((await get('/?d=2026-07-27')).body.toString()).toContain('data-new');
    });

    it('answers 500, for Caddy to cover, when it never had a page, and goes on serving', async () => {
        rmSync(indexFile);
        const fresh = createServer(handler(pageFile(indexFile), async () => null));
        await new Promise<void>(resolve => fresh.listen(0, '127.0.0.1', resolve));
        const freshPort = (fresh.address() as AddressInfo).port;
        const status = () => new Promise<number>(resolve => request({ host: '127.0.0.1', port: freshPort, path: '/?o=x' }, res => { res.resume(); resolve(res.statusCode!); }).end());
        const quiet = console.error;
        console.error = () => {};
        try {
            expect(await status()).toBe(500);
            expect(await status()).toBe(500);
            writeFileSync(indexFile, SHELL);
            expect(await status()).toBe(200);
        } finally {
            console.error = quiet;
            fresh.closeAllConnections();
            fresh.close();
        }
    });

    it('answers 500 for a corrupt file of the build\'s, and goes on', async () => {
        writeFileSync(join(dir, 'ids', `${idShard('zzz')}.json`), '{not json');
        const quiet = console.error;
        console.error = () => {};
        try {
            expect((await get('/?o=zzz')).status).toBe(500);
        } finally {
            console.error = quiet;
        }
        expect((await get('/?o=abc123')).status).toBe(200);
    });
});

describe('Accept-Encoding', () => {
    it.each([
        ['br', 'br', true],
        ['gzip, deflate, br', 'br', true],
        ['br;q=0, gzip;q=1', 'br', false],
        ['br;q=0, gzip;q=1', 'gzip', true],
        ['br; q=0.0', 'br', false],
        ['gzip;q=0.8, identity', 'br', false],
        ['*', 'br', true],
        ['*;q=0', 'gzip', false],
        ['br;q=0, *', 'br', false],
        ['BR', 'br', true],
        ['xbr, zstd', 'br', false],
        ['', 'gzip', false],
    ])('%j offers %s: %s', (header, coding, offered) => {
        expect(acceptsEncoding(header, coding)).toBe(offered);
    });
});

describe('the handler\'s memory', () => {
    it('keeps a day\'s parsed file while it is as it was, and only the last few days', async () => {
        const days = ['2025-06-01', '2025-06-02', '2025-06-03', '2025-06-04'];
        mkdirSync(join(dir, 'ids'), { recursive: true });
        mkdirSync(join(dir, 'days'), { recursive: true });
        const index: Record<string, string> = {};
        days.forEach((day, i) => {
            index[`s${i}`] = day;
            writeFileSync(join(dir, 'days', `${day}.json`), JSON.stringify([{ ...sampleOccurrence, id: `s${i}` }]));
        });
        writeFileSync(join(dir, 'ids', `${idShard('s0')}.json`), JSON.stringify(index));
        // The index is read per shard; give every id its shard's file with the whole index.
        for (let i = 0; i < 4; i++) writeFileSync(join(dir, 'ids', `${idShard(`s${i}`)}.json`), JSON.stringify(index));
        const first = await publishedOccurrence(dir, 's0');
        expect(await publishedOccurrence(dir, 's0')).toBe(first); // the same parsed object: not read again
        for (const i of [1, 2, 3]) await publishedOccurrence(dir, `s${i}`);
        expect(await publishedOccurrence(dir, 's0')).not.toBe(first); // the oldest was dropped
        // A changed file is read again.
        const before = await publishedOccurrence(dir, 's3');
        await new Promise(resolve => setTimeout(resolve, 15));
        writeFileSync(join(dir, 'days', '2025-06-04.json'), JSON.stringify([{ ...sampleOccurrence, id: 's3', count: 9 }]));
        expect(await publishedOccurrence(dir, 's3')).toMatchObject({ count: 9 });
        expect(before).toMatchObject({ count: 3 });
    });

    it('answers 503 beyond its limit of requests at once, and goes on afterwards', async () => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const server = createServer(handler(async () => SHELL, async () => { await gate; return null; }, 2));
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const port = (server.address() as AddressInfo).port;
        const status = () => new Promise<number>(resolve => request({ host: '127.0.0.1', port, path: '/?o=x' }, res => { res.resume(); resolve(res.statusCode!); }).end());
        try {
            const held = [status(), status()];
            await new Promise(resolve => setTimeout(resolve, 50));
            expect(await status()).toBe(503);
            release();
            expect(await Promise.all(held)).toEqual([200, 200]);
            expect(await status()).toBe(200);
        } finally {
            server.closeAllConnections();
            server.close();
        }
    });
});
