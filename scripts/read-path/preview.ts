/**
 * The preview handler for map links (decision 129, step 1): the map page with the tags of
 * the sighting or the day its address names.
 *
 *   node scripts/read-path/preview.ts <index.html> <export dir> <port> <write API port>
 *
 * A link to the map can name a sighting (`?o=`) or a day (`?d=`) and the view it was
 * shared from (`x`, `y`, `z`). The page is one static file, so its Open Graph tags are
 * the same for every link. Caddy sends this server the map page when the address has
 * `o` or `d`; it answers with the built `index.html` whose generic title, description and
 * link-preview tags are replaced by the sighting's or the day's. A person's browser
 * ignores the tags and starts the map; a crawler reads them. Nothing here looks at the
 * user agent.
 *
 * It reads the id index, the aliases and the day files from the export directory on
 * local disk, and asks the write API on localhost for a sighting saved since the last
 * build, which no file holds yet. A sighting it cannot find, a malformed address, or a
 * write API that is down (it is, in maintenance mode) all give the generic tags.
 *
 * The page for `?o=` says `noindex`: sightings are not for search engines (decision 129).
 * The wording of a title and description uses the site's own code for places and for the
 * name of the clock (decisions 100 and 127), so a preview and a card on the site say the
 * same thing. Listens on localhost only: it has nothing to say to anyone but Caddy, and
 * is a process of its own so that a fault here does not stop the machine.
 */

import { createHash } from 'node:crypto';
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { brotliCompress, gzip, constants as zlibConstants } from 'node:zlib';
import { promisify } from 'node:util';

import { observedClock, observedClockRange } from '../../src/constants.ts';
import { placeLine } from '../../src/place.ts';
import { findOccurrenceWith } from '../../src/read-path-shard.ts';
import { escapeAttr, replaceOnce } from './html-edit.ts';

const SITE = 'https://salishsea.io';

/** Washington's clock, the one every date and time on the site is read in (decision 127). */
const PACIFIC = 'America/Los_Angeles';

/** What a link's preview says, before it is written into the page. */
export type Preview = {
    title: string,
    description: string,
    /** The address the link names; null leaves the page's own, the map's. */
    url: string | null,
    /** The picture; null leaves the page's brand card (decision 026). */
    image: string | null,
    /** Whether search engines are asked to leave the page out of their index. */
    noindex: boolean,
};

// ---- the map view a link was shared from -----------------------------------------

/**
 * The view a link was shared from: `x` and `y` (the centre in EPSG:3857 metres) and `z`
 * (the zoom in 256-pixel tiles, OpenLayers' numbering, which is also the card renderer's;
 * src/map-view.ts). Rounded to whole metres and a whole zoom so that near-identical views
 * share one cached card, with the zoom brought into the range the renderer draws (the
 * card renderer's VIEW_ZOOMS, infra/lib/card-renderer/handler.ts): a view zoomed in past
 * it still gets a card of that place, not of the region. Null when any of the three is
 * missing or not a number.
 */
export type MapView = { x: number, y: number, z: number };

const MIN_VIEW_ZOOM = 3;
const MAX_VIEW_ZOOM = 15;
/** Half the width of the EPSG:3857 world, in metres. */
const MERCATOR_EXTENT = 20037508.342789244;

export function sharedView(query: URLSearchParams): MapView | null {
    const [x, y, z] = ['x', 'y', 'z'].map(key => {
        const value = query.get(key);
        return value && value.trim() !== '' ? Number(value) : NaN;
    }) as [number, number, number];
    if (![x, y, z].every(Number.isFinite)) return null;
    if (Math.abs(x) > MERCATOR_EXTENT || Math.abs(y) > MERCATOR_EXTENT) return null;
    return {
        x: Math.round(x),
        y: Math.round(y),
        z: Math.min(MAX_VIEW_ZOOM, Math.max(MIN_VIEW_ZOOM, Math.round(z))),
    };
}

const viewQuery = (view: MapView | null) => view ? `&x=${view.x}&y=${view.y}&z=${view.z}` : '';

// ---- cards -----------------------------------------------------------------------

// The card renderer (a Lambda behind /cards/*) draws these; this only names their
// addresses (decision 020). Only the zoom of the view goes in a sighting's card, which
// is centred on the sighting.
function occurrenceCardUrl(id: string, view: MapView | null): string {
    return view
        ? `${SITE}/cards/o/${encodeURIComponent(id)}/${view.z}.jpg`
        : `${SITE}/cards/o/${encodeURIComponent(id)}.jpg`;
}

function dayCardUrl(date: string, view: MapView | null): string {
    return view
        ? `${SITE}/cards/day/${date}/${view.x},${view.y},${view.z}.jpg`
        : `${SITE}/cards/day/${date}.jpg`;
}

// Only cc0 and cc-by are unambiguously open for re-use.
const OPEN_LICENSES = ['cc0', 'cc-by'];

// iNaturalist photos are ingested as the 75×75 `square` thumbnail, far below what the
// social platforms accept (Facebook drops og:image under 200×200). The same path serves
// `large` (1024 px), so that one segment is swapped. The hosts are matched exactly, not by
// substring: `src` is ingested data, and a lookalike host must not talk us into rewriting
// a URL whose `large` sibling we know nothing about.
const INAT_SQUARE_RE =
    /^(https:\/\/(?:inaturalist-open-data\.s3\.amazonaws\.com|static\.inaturalist\.org)\/photos\/\d+\/)square(\.[a-z]+)$/i;

export function cardImageUrl(src: string): string {
    return src.replace(INAT_SQUARE_RE, '$1large$2');
}

// ---- dates and times -------------------------------------------------------------

// A `d=` parameter names a calendar day on Washington's clock. Only its shape and that it
// is a real date are checked here; the card renderer owns the day's boundaries.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isCalendarDate(value: string): boolean {
    if (!DATE_RE.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number) as [number, number, number];
    const probe = new Date(Date.UTC(y, m - 1, d));
    return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

/** "July 27, 2026" for a bare calendar date. */
function formatCalendarDate(date: string): string {
    return new Intl.DateTimeFormat('en-US', {
        month: 'long', day: 'numeric', year: 'numeric', timeZone: PACIFIC,
    }).format(new Date(`${date}T12:00:00Z`));
}

/**
 * An instant as ISO 8601 with its zone. A timestamp with no zone designator is UTC (that
 * is what the build's older files hold), which JavaScript would otherwise read as local.
 */
function toInstant(iso: string): string {
    return new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso.replace(' ', 'T')}Z`).toISOString();
}

const formatDate = (instant: string) => new Intl.DateTimeFormat('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: PACIFIC,
}).format(new Date(instant));

// ---- the previews ----------------------------------------------------------------

export function dayPreview(date: string, view: MapView | null): Preview {
    return {
        title: `Sightings · ${formatCalendarDate(date)}`,
        description: `Whale and marine-mammal sightings reported across the Salish Sea on ${formatCalendarDate(date)}.`,
        url: `${SITE}/?d=${encodeURIComponent(date)}${viewQuery(view)}`,
        image: dayCardUrl(date, view),
        noindex: false,
    };
}

/** A sighting as the build publishes it, so far as a preview reads it. */
export type Occurrence = {
    id: string,
    taxon?: { vernacular_name?: string },
    observed_at: string,
    observed_until?: string | null,
    count: number | null,
    photos?: { src: string, license: string | null }[],
    // Nullable in the schema: a map card for a sighting with no position could never render.
    location?: { lon: number, lat: number } | null,
    provider_slug?: string | null,
    identifiers?: string[] | null,
    attribution?: string | null,
    place?: string | null,
    landmark?: string | null,
};

/** The name of one animal and of several: "Harbour seal" and "Harbour seals". */
function countedSpecies(count: number, species: string): string {
    return `${count} ${count === 1 ? species : `${species}s`}`;
}

export function occurrencePreview(occ: Occurrence, requestedId: string, view: MapView | null): Preview {
    const species = occ.taxon?.vernacular_name ?? 'Whale sighting';
    const from = toInstant(occ.observed_at);
    const until = occ.observed_until ? toInstant(occ.observed_until) : null;
    const date = formatDate(from);

    let title: string;
    let description: string;
    if (occ.provider_slug === 'orcasound') {
        // Heard, not seen: a bout has no count, spans a time range, and names which whales
        // in its identifiers ("J pod, K pod, Southern Resident"). The hydrophone is in the
        // attribution ("Orcasound moderators at Port Townsend").
        title = `${species} heard · ${date}`;
        const when = until ? observedClockRange(from, until) : observedClock(from);
        const who = occ.identifiers?.length ? occ.identifiers.join(', ') : species;
        const where = occ.attribution?.replace(/^Orcasound moderators at /, '') ?? 'Orcasound';
        description = `${who} · ${when} · ${where} hydrophone`;
    } else {
        title = `${species} · ${date}`;
        // "{count} {species} · {time} · {place}", the time and the place as a sighting's card
        // on the site says them (decisions 100 and 127): "4 Killer whales · 15:28 PST · Puget Sound, off Wing Point".
        const place = placeLine(occ);
        description = `${countedSpecies(occ.count ?? 1, species)} · ${observedClock(from)}${place ? ` · ${place}` : ''}`;
    }

    // An open-licensed photo of the animal if there is one, otherwise a rendered map of
    // where it was seen (decision 020). A map card is offered only when there is a position
    // to put the marker at: the renderer 404s without one, and a card address that can
    // never resolve is worse than none. That case keeps the page's brand card.
    const id = occ.id ?? requestedId;
    const photo = (occ.photos ?? []).find(p => OPEN_LICENSES.includes(p.license ?? ''));
    const image = photo ? cardImageUrl(photo.src) : occ.location ? occurrenceCardUrl(id, view) : null;
    return {
        title, description, image,
        url: `${SITE}/?o=${encodeURIComponent(id)}${viewQuery(view)}`,
        noindex: true,
    };
}

// ---- the page --------------------------------------------------------------------

/**
 * The map page with a preview's tags in place of its generic ones. Every pattern must
 * match the shell exactly once, so a change to index.html that moves or renames a tag
 * fails here, loudly, instead of serving the generic title for every link. A preview of
 * null is the generic page, which still gets `noindex` for a sighting link that found
 * nothing. (`fb:app_id` is in index.html itself.)
 */
export function applyPreview(shell: string, preview: Preview | null, noindex: boolean): string {
    let html = shell;
    const meta = (attr: 'name' | 'property', key: string) => new RegExp(`<meta ${attr}="${key}" content="[^"]*">`);
    if (preview) {
        html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeAttr(preview.title)}</title>`, '<title>');
        html = replaceOnce(html, meta('name', 'description'), metaTag('name', 'description', preview.description), 'description meta');
        html = replaceOnce(html, meta('property', 'og:title'), metaTag('property', 'og:title', preview.title), 'og:title meta');
        html = replaceOnce(html, meta('property', 'og:description'), metaTag('property', 'og:description', preview.description), 'og:description meta');
        if (preview.url)
            html = replaceOnce(html, meta('property', 'og:url'), metaTag('property', 'og:url', preview.url), 'og:url meta');
        if (preview.image) {
            html = replaceOnce(html, meta('property', 'og:image'), metaTag('property', 'og:image', preview.image), 'og:image meta');
            // The page's width and height are the brand card's, not this picture's.
            html = replaceOnce(html, /\s*<meta property="og:image:width" content="[^"]*">/, '', 'og:image:width meta');
            html = replaceOnce(html, /\s*<meta property="og:image:height" content="[^"]*">/, '', 'og:image:height meta');
        }
    }
    const twitterCard = /<meta name="twitter:card" content="[^"]*">/;
    const card = html.match(twitterCard)?.[0] ?? '';
    return noindex ? replaceOnce(html, twitterCard, `${card}\n    ${metaTag('name', 'robots', 'noindex')}`, 'twitter:card meta') : html;
}

function metaTag(attr: 'name' | 'property', key: string, value: string): string {
    return `<meta ${attr}="${key}" content="${escapeAttr(value)}">`;
}

/** Every tag the handler replaces or relies on, as the page writes it. */
const PREVIEW_TAGS: [string, RegExp][] = [
    ['<title>', /<title>[^<]*<\/title>/],
    ['description meta', /<meta name="description" content="[^"]*">/],
    ...['og:title', 'og:description', 'og:url', 'og:image', 'og:image:width', 'og:image:height', 'fb:app_id']
        .map(key => [`${key} meta`, new RegExp(`<meta property="${key}" content="[^"]*">`)] as [string, RegExp]),
    ['twitter:card meta', /<meta name="twitter:card" content="[^"]*">/],
];

/**
 * Where the preview tags must sit in the built page: every one the handler replaces or
 * relies on is there once, before any inlined style, and ends within the first `limit`
 * bytes, because a crawler that reads only the start of a page must still find them
 * (Facebook's reads a limited prefix). Returns what is wrong, or null. Checked at build
 * time (scripts/check-preview-tags.ts) and in a test, so a later change to index.html
 * that pushes the tags down fails.
 */
export function misplacedTags(html: string, limit = 4096): string | null {
    const style = html.indexOf('<style');
    const problems: string[] = [];
    for (const [what, pattern] of PREVIEW_TAGS) {
        const found = [...html.matchAll(new RegExp(pattern.source, 'g'))];
        if (found.length !== 1) { problems.push(`${what}: expected exactly one, found ${found.length}`); continue; }
        const start = found[0]!.index;
        const end = Buffer.byteLength(html.slice(0, start + found[0]![0].length), 'utf8');
        if (style >= 0 && start > style) problems.push(`${what} comes after the first <style>`);
        if (end > limit) problems.push(`${what} ends at byte ${end}, past the first ${limit}`);
    }
    return problems.length ? problems.join('; ') : null;
}

// ---- looking a sighting up -------------------------------------------------------

/** How long a lookup may take in all before it is given up as "not found". */
const LOOKUP_MS = 1000;

async function readJson(file: string): Promise<unknown | null> {
    try {
        return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
        // Not a file the build has written (yet): nothing there. A file that is there but
        // unreadable or not JSON is a fault, and says so to the caller.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
    }
}

/**
 * Parsed day files, the most recent few, each kept while its file is as it was. Crawlers
 * walk many sightings of one day in a row, and a day's file is the one thing a lookup reads
 * that can be megabytes; parsing it afresh for every request is what would let the
 * handler's memory grow with the traffic. The count is small because the files are not.
 */
const DAY_CACHE_SIZE = 3;
const dayCache = new Map<string, {key: string, occurrences: Occurrence[]}>();

async function readDay(file: string): Promise<Occurrence[]> {
    let key: string;
    try {
        const {mtimeMs, size} = await stat(file);
        key = `${mtimeMs}:${size}`;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
    }
    const hit = dayCache.get(file);
    if (hit?.key === key) {
        // Most recently used last, so the first entry is the one to drop.
        dayCache.delete(file);
        dayCache.set(file, hit);
        return hit.occurrences;
    }
    const parsed = await readJson(file);
    const occurrences = Array.isArray(parsed) ? parsed as Occurrence[] : [];
    dayCache.delete(file);
    dayCache.set(file, {key, occurrences});
    while (dayCache.size > DAY_CACHE_SIZE) dayCache.delete(dayCache.keys().next().value!);
    return occurrences;
}

/** The sighting an id names, as the build published it (src/read-path-shard.ts is the shared lookup); null when it holds none. */
export function publishedOccurrence(exportDir: string, id: string): Promise<Occurrence | null> {
    return findOccurrenceWith<Occurrence>(id, {
        ids: shard => readJson(`${exportDir}/ids/${shard}.json`),
        aliases: shard => readJson(`${exportDir}/aliases/${shard}.json`),
        // The day comes from the index, but is checked before it becomes part of a path.
        day: day => isCalendarDate(day) ? readDay(`${exportDir}/days/${day}.json`) : Promise.resolve([]),
    });
}

/**
 * A sighting saved since the last build, which no file holds yet: the write API (decision
 * 065) answers a read of it by id as the build will publish it. An upstream id carries
 * its source (`maplify:…`); a native one is a bare uuid, and only those are asked. An API
 * that refuses the connection (it is down in maintenance mode) or is slow has nothing to say.
 */
export function nativeOccurrence(apiPort: number, id: string, timeoutMs = LOOKUP_MS): Promise<Occurrence | null> {
    if (id.includes(':')) return Promise.resolve(null);
    return new Promise(settle => {
        // The request's own `timeout` option only watches for silence, so a response that
        // drips a chunk now and then would hold the lookup, and one of the handler's few
        // request slots, for as long as it liked. This timer is the limit on the whole.
        const timer = setTimeout(() => { req.destroy(); settle(null); }, timeoutMs);
        const resolve = (found: Occurrence | null) => { clearTimeout(timer); settle(found); };
        const req = httpRequest({
            host: '127.0.0.1', port: apiPort, method: 'GET', path: `/api/sightings/${encodeURIComponent(id)}`,
            timeout: timeoutMs, headers: {accept: 'application/json'},
        }, res => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('error', () => resolve(null));
            res.on('end', () => {
                try {
                    resolve(res.statusCode === 200
                        ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as {occurrence?: Occurrence | null}).occurrence ?? null
                        : null);
                } catch {
                    resolve(null);
                }
            });
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve(null));
        req.end();
    });
}

// ---- the answer ------------------------------------------------------------------

/** The page for a map address's query: the preview of what it names, and whether it is `noindex`. */
export async function pageFor(
    shell: string, query: URLSearchParams,
    lookup: (id: string) => Promise<Occurrence | null>,
): Promise<string> {
    const view = sharedView(query);
    const id = query.get('o');
    if (id) {
        // Not a real id's shape: an id is short, and the lookups need no more of it.
        const occurrence = id.length <= 200 ? await lookup(id) : null;
        return applyPreview(shell, occurrence ? occurrencePreview(occurrence, id, view) : null, true);
    }
    const date = query.get('d');
    return applyPreview(shell, date && isCalendarDate(date) ? dayPreview(date, view) : null, false);
}

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

/**
 * Whether Accept-Encoding offers a coding: named (or `*`) with a quality above zero.
 * `br;q=0` refuses it.
 */
export function acceptsEncoding(acceptEncoding: string, coding: string): boolean {
    let named: number | null = null, any: number | null = null;
    for (const part of acceptEncoding.split(',')) {
        const [name, ...params] = part.trim().toLowerCase().split(';').map(p => p.trim());
        const q = params.map(p => /^q=([0-9.]+)$/.exec(p)?.[1]).find(v => v !== undefined);
        const quality = q === undefined ? 1 : Number(q);
        if (name === coding) named = quality;
        else if (name === '*') any = quality;
    }
    return (named ?? any ?? 0) > 0;
}

/** The page as the Accept-Encoding header allows: Brotli, as the static page is served, else gzip, else as is. */
async function encoded(body: Buffer, acceptEncoding: string): Promise<{body: Buffer, encoding: string | null}> {
    if (acceptsEncoding(acceptEncoding, 'br'))
        return {body: await brotli(body, {params: {[zlibConstants.BROTLI_PARAM_QUALITY]: 5}}), encoding: 'br'};
    if (acceptsEncoding(acceptEncoding, 'gzip')) return {body: await gz(body), encoding: 'gzip'};
    return {body, encoding: null};
}

/** index.html, reread when its file changes; the last good copy while it can't be read. */
export function pageFile(file: string): () => Promise<string> {
    let loaded: {mtimeMs: number, html: string} | null = null;
    return async () => {
        try {
            const {mtimeMs} = await stat(file);
            if (loaded?.mtimeMs !== mtimeMs) loaded = {mtimeMs, html: await readFile(file, 'utf8')};
        } catch (error) {
            if (!loaded) throw error;
            console.error('preview: could not reread the page; keeping the last one', error);
        }
        return loaded.html;
    };
}

/**
 * How many requests are answered at once; one more is told to try later (503), which Caddy
 * turns into the static page. A request holds a parsed day file and a compressed page, so
 * what is in flight bounds the handler's memory; crawlers can send fifty at a time.
 */
export const MAX_IN_FLIGHT = 4;

export function handler(shell: () => Promise<string>, lookup: (id: string) => Promise<Occurrence | null>, maxInFlight = MAX_IN_FLIGHT) {
    let inFlight = 0;
    return async (req: IncomingMessage, res: ServerResponse) => {
        if (inFlight >= maxInFlight) {
            res.writeHead(503, {'Retry-After': '1'}).end();
            return;
        }
        inFlight += 1;
        try {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
                res.writeHead(405, {Allow: 'GET, HEAD'}).end();
                return;
            }
            const url = new URL(req.url ?? '/', 'http://localhost');
            if (url.pathname !== '/' && url.pathname !== '/index.html') {
                res.writeHead(404).end();
                return;
            }
            const body = Buffer.from(await pageFor(await shell(), url.searchParams, lookup), 'utf8');
            // Weak, because the bytes sent depend on Accept-Encoding; the same page, whichever form.
            const etag = `W/"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
            const headers = {'Cache-Control': 'no-cache', 'ETag': etag, 'Vary': 'Accept-Encoding'};
            const match = req.headers['if-none-match'];
            if (match && match.split(',').some(tag => tag.trim() === etag)) {
                res.writeHead(304, headers).end();
                return;
            }
            const sent = await encoded(body, String(req.headers['accept-encoding'] ?? ''));
            res.writeHead(200, {
                ...headers,
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Length': sent.body.length,
                ...(sent.encoding ? {'Content-Encoding': sent.encoding} : {}),
            });
            res.end(req.method === 'HEAD' ? undefined : sent.body);
        } catch (error) {
            // Caddy answers an error with the static page, so a fault here costs one link
            // its preview and nothing more.
            console.error('preview:', req.url, error);
            if (!res.headersSent) res.writeHead(500);
            res.end();
        } finally {
            inFlight -= 1;
        }
    };
}

export async function main(): Promise<void> {
    const [file, exportDir, port, apiPort] = process.argv.slice(2);
    if (!file || !exportDir || !port || !apiPort) {
        console.error('usage: preview.ts <index.html> <export dir> <port> <write API port>');
        process.exit(2);
    }
    const lookup = async (id: string) =>
        await publishedOccurrence(exportDir, id) ?? await nativeOccurrence(Number(apiPort), id);
    const server = createServer(handler(pageFile(file), lookup));
    // A crashed listener is for the supervisor's loop (fly/start.sh) to restart.
    server.on('error', error => { console.error('preview: server error', error); process.exit(1); });
    server.listen(Number(port), '127.0.0.1', () =>
        console.log(`preview: listening on 127.0.0.1:${port}, from ${file} and ${exportDir}`));
}

if (import.meta.main) {
    await main();
}
