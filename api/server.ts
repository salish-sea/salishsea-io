/**
 * The write API (decision 065): what replaces Supabase for what salishsea.io's users
 * write — sign-in (salish-9uu.3.3), sightings, their photos and feedback (salish-9uu.3.4).
 *
 *   STORE_PATH=… SESSION_SIGNING_KEY=… node api/server.ts
 *
 * Plain node:http on loopback; Caddy proxies salishsea.io/api/* to it, so it shares the
 * site's origin. Routes:
 *
 *   POST   /api/session  {credential, nonce}  Google's ID token and the raw nonce (030):
 *                                             verified, the user found or made, a session
 *                                             cookie set; answers as GET /api/me does
 *   DELETE /api/session                       ends the session
 *   GET    /api/me                            {user_id, contributor}, or null signed out:
 *                                             a 200, since every page asks and a browser
 *                                             logs each 401 as an error
 *   GET    /api/sightings?since=<time>&until=<time>
 *                                             {sightings}: the signed-in contributor's own,
 *                                             as saved, for "My last observation"; 401
 *                                             signed out
 *   GET    /api/sightings?day=YYYY-MM-DD      {day, sightings, now}: every sighting of that
 *                                             Pacific day, as GET /api/sightings/<id> shapes
 *                                             one, and the store's clock in milliseconds, for
 *                                             anyone (158); 400 not a date
 *   GET    /api/sightings/<id>                 {occurrence}: one sighting as the build will
 *                                             publish it, for anyone (salish-9uu.5) — a link
 *                                             shared before the build lands; 404 if none
 *   PUT    /api/sightings/<id>  a sighting      save it (sightings.ts): 401 signed out, 403 not
 *                                             the owner's or an editor's
 *   DELETE /api/sightings/<id>                 delete it, likewise; 404 if there is none
 *   POST   /api/photos?sighting=<id>&name=<file>  a JPEG's, PNG's or JPEG 2000's bytes, at most
 *                                             8 MiB (photos.ts): put in the photo bucket;
 *                                             answers {url}, at salishsea.io/media/
 *   POST   /api/feedback        a message       anyone (039), a few per sender per window;
 *                                             notifier.ts files it as a GitHub issue
 *   POST   /api/searches        a search        anyone (078), what the search field found and
 *                                             what was chosen (searches.ts); a cap per sender
 *   POST   /api/facebook-posts?time_zone=<zone>  {html, url, sent_at}, gzipped
 *                                             (Content-Encoding: gzip) or plain
 *                                             a post from the Orca Network Community Group,
 *                                             sent by the bookmarklet's window (117,
 *                                             facebook-sends.ts): 401 signed out, 403 not a
 *                                             sender; 201 {send_id, post_id, lines, comments,
 *                                             collapsed, sort, new_lines, new_comments,
 *                                             changed_comments} read, 422 {send_id, error}
 *                                             not. What the post says is kept
 *                                             (facebook-merge.ts), and only the next two
 *                                             routes return any of it
 *   GET    /api/review/posts?day=YYYY-MM-DD   {day, posts, reports}: the posts with a line or
 *                                             comment first seen on that Pacific day, members'
 *                                             comments and names included (120), and what
 *                                             curators have decided about them: 401 signed
 *                                             out, 403 not a curator, 400 not a date
 *   GET    /api/review/post-list              {posts}: every post sent, with its first line,
 *                                             how many comments are kept, and when it was last
 *                                             sent and by whom: 401 signed out, 403 not a curator
 *   POST   /api/review/published  {day, ids}  {reports}: what curators have decided about these
 *                                             published reports, and about any last shown on
 *                                             that day (160): a read, sent as a POST for its
 *                                             length; 401, 403, 400
 *   POST   /api/review/changes                {report, base_version, change, approval?,
 *                                             reader_said}: a curator's decision (152, 154),
 *                                             review-store.ts; answers {report}, the state made;
 *                                             401, 403, 400, 404, 413, 422 (approval without a
 *                                             time or place), 409 {error, reason, report} when
 *                                             the version, a wording or the undo is not current
 *   GET    /api/contributors/<id>              a contributor's page (153, contributor-page.ts):
 *                                             {name, orcid, published, viewer, figures}, for
 *                                             its owner and curators, and for anyone once it
 *                                             is public; otherwise the same 404 as for no
 *                                             such contributor
 *   PUT    /api/me/page  {published, contributor}
 *                                             make your own page public or private; answers
 *                                             {published}; 401 signed out, 409 when
 *                                             `contributor` is not the account's own
 *
 * A change to a sighting wakes the build (BUILD_COMMAND: the snapshot and what derives from
 * it, fly/start.sh) at once, so the published files follow within seconds: a running
 * scheduled build yields to it after its current task (fly/build.sh), and a second save
 * follows once the first build is done and a few seconds have passed (coalesce.ts's
 * SAVE_OPTIONS). Until the files carry it, the two public reads of sightings answer for it.
 *
 * Anything that changes state must come from an allowed origin: the cookie is SameSite=Lax,
 * and the Origin check is the second lock on the same door.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { gunzip as gunzipCallback } from 'node:zlib';

import { Temporal } from 'temporal-polyfill/implementation';

import { WORKFLOW_AUTHOR } from '../scripts/feedback/filing.ts';
import { ownOccurrence } from '../src/own-occurrence.ts';
import { TERMS_VERSION } from '../src/terms.ts';
import { BuildCoalescer, commandBuild, SAVE_OPTIONS } from '../scripts/read-path/coalesce.ts';
import { animalNames, type NamesLookup } from './animal-names.ts';
import { contributorFigures, contributorPage, publishPage, type FiguresLookup } from './contributor-page.ts';
import { postsSeenOn, postSummaries } from './facebook-merge.ts';
import { MAX_SEND_BYTES, MAX_UNZIPPED_SEND_BYTES, parseSend, receiveSend, sweepSends } from './facebook-sends.ts';
import { parseFeedback, rateLimiter, submitFeedback } from './feedback.ts';
import { googleKeys, InvalidToken, verifyIdToken, type KeySource } from './google.ts';
import { startNotifier, storeQueue } from './notifier.ts';
import { MAX_PHOTO_BYTES, PHOTO_CACHE_CONTROL, photoFolder, photoName, photoType } from './photos.ts';
import { putObject } from './s3.ts';
import { Conflict, decisionsFor, makeChange, MAX_CHANGE_BYTES, parseChange, parsePublishedRead, publishedDecisions, sweepMissingWords, Unacceptable } from './review-store.ts';
import { parseSearch, recordSearch } from './searches.ts';
import { Refused, daySightings, deleteSighting, ownSightings, parseSighting, publicSighting, saveSighting } from './sightings.ts';
import { cookie, mint, readCookie, signingKey, verifySession } from './session.ts';
import { openStore } from './store/store.ts';
import { agreeToTerms, me, sessionEpoch, signIn, signOut, type Me } from './users.ts';

export const DEFAULT_ORIGINS = ['https://salishsea.io', 'https://salishsea-io.fly.dev'];
const MAX_BODY = 64 * 1024;
const gunzip = promisify(gunzipCallback);

export type Api = {
    store: DatabaseSync, key: Buffer, keys: KeySource, origins: ReadonlySet<string>, clientId?: string,
    /** Told after a sighting changes: wakes the build. */
    changed?: () => void,
    /** Whether a sender may send feedback now. */
    feedbackAllowed?: (sender: string) => boolean,
    /** Whether a sender may record another search now. */
    searchesAllowed?: (sender: string) => boolean,
    /**
     * Where the HTML of posts sent from Facebook is kept, and whether a user may send
     * another now. Without it, a send answers 503.
     */
    facebookSends?: {dir: string, allowed?: (userId: string) => boolean},
    /** The species names the build published, for a public sighting read; none without it. */
    names?: NamesLookup,
    /** The figures the build wrote for contributors' pages; without it every page has none. */
    figures?: FiguresLookup,
    /**
     * The secret CloudFront adds to every request it forwards (an origin custom header,
     * x-origin-verify). Only a request carrying it is believed about the viewer's address.
     */
    edgeSecret?: string,
    /**
     * Where photos go: `put` stores an object, and a photo's URL is `base` and its key.
     * Without it, a photo upload answers 503.
     */
    photos?: {
        put: (key: string, body: Uint8Array<ArrayBuffer>, meta: {contentType: string, cacheControl: string}) => Promise<void>,
        base: string,
    },
};

/**
 * Who sent a request, by the client's address. Through CloudFront, the viewer address it
 * reports — but only when the request proves it came through CloudFront, since anyone can
 * reach the Fly app directly and send that header. Otherwise Fly-Client-IP, which Fly's
 * proxy sets and a client can't. Caddy's X-Forwarded-For is not used: it would be Fly's
 * proxy, the same for everyone.
 */
function sameSecret(given: string | string[] | undefined, secret: string): boolean {
    if (typeof given !== 'string') return false;
    const a = createHash('sha256').update(given).digest();
    const b = createHash('sha256').update(secret).digest();
    return timingSafeEqual(a, b);
}

export function sender(req: IncomingMessage, edgeSecret?: string): string {
    const cloudfront = req.headers['cloudfront-viewer-address'];
    if (edgeSecret && sameSecret(req.headers['x-origin-verify'], edgeSecret) && typeof cloudfront === 'string')
        return cloudfront.replace(/:\d+$/, '');
    const fly = req.headers['fly-client-ip'];
    if (typeof fly === 'string') return fly;
    return req.socket.remoteAddress ?? 'unknown';
}

class HttpError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

async function bytes(req: IncomingMessage, max: number): Promise<Buffer<ArrayBuffer>> {
    if (Number(req.headers['content-length'] ?? 0) > max) throw new HttpError(413, 'too large');
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > max) throw new HttpError(413, 'too large');
        chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
}

/** A gzipped body unzipped, stopping at `max` bytes. */
async function unzip(body: Buffer, max: number): Promise<Buffer> {
    try {
        return await gunzip(body, {maxOutputLength: max});
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new HttpError(413, 'too large');
        throw new HttpError(400, 'not a gzipped body');
    }
}

/**
 * The JSON object a request carries, of at most `max` bytes. A route that gives
 * `maxUnzipped` also takes it gzipped, of at most `max` bytes as it arrives and
 * `maxUnzipped` unzipped, and refuses any other Content-Encoding. There, a body that starts
 * as gzip does is taken as gzipped without the header too, so sending doesn't rest on what
 * is in between forwarding it: CloudFront drops the headers it isn't told to pass on.
 */
async function json(req: IncomingMessage, max = MAX_BODY, maxUnzipped?: number): Promise<Record<string, unknown>> {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'send JSON');
    const encoding = maxUnzipped === undefined ? undefined : req.headers['content-encoding']?.toLowerCase();
    if (encoding !== undefined && encoding !== 'gzip') throw new HttpError(415, 'send the body gzipped or plain');
    let raw: Buffer = await bytes(req, max);
    // No JSON starts with gzip's two bytes, 1f 8b.
    const gzipped = encoding === 'gzip' || (maxUnzipped !== undefined && raw[0] === 0x1f && raw[1] === 0x8b);
    if (gzipped) raw = await unzip(raw, maxUnzipped!);
    try {
        const body = JSON.parse(raw.toString('utf8'));
        if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error();
        return body as Record<string, unknown>;
    } catch {
        throw new HttpError(400, 'not a JSON object');
    }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
    res.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store', ...headers});
    res.end(JSON.stringify(body));
}

/** A date written YYYY-MM-DD, or a 400. */
function calendarDay(given: string | null): Temporal.PlainDate {
    try {
        if (given !== null && /^\d{4}-\d{2}-\d{2}$/.test(given)) return Temporal.PlainDate.from(given);
    } catch {
        // a month or a day that no calendar has
    }
    throw new HttpError(400, 'send ?day=YYYY-MM-DD');
}

/**
 * The signed-in user a request carries, or null: a session cookie that is ours, unexpired,
 * for a user still in the store, at the epoch the store has for them.
 */
export function currentUser(api: Api, req: IncomingMessage): Me | null {
    const session = verifySession(api.key, readCookie(req.headers['cookie']));
    if (session === null || sessionEpoch(api.store, session.userId) !== session.epoch) return null;
    return me(api.store, session.userId);
}

/** The signed-in curator, or a 401 or 403. */
function curatorOf(api: Api, req: IncomingMessage): Me {
    const who = currentUser(api, req);
    if (who === null) throw new HttpError(401, 'sign in first');
    if (!who.contributor.curator) throw new HttpError(403, 'this account may not review posts');
    return who;
}

/** Handle one request. Exported for tests, which call it without a socket. */
export async function handle(api: Api, req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
        const url = new URL(req.url ?? '/', 'http://api');
        const method = req.method ?? 'GET';
        if (method !== 'GET' && method !== 'HEAD') {
            const origin = req.headers['origin'];
            if (!origin || !api.origins.has(origin)) throw new HttpError(403, 'not from salishsea.io');
        }
        if (url.pathname === '/api/session' && method === 'POST') {
            const {credential, nonce} = await json(req);
            if (typeof credential !== 'string' || typeof nonce !== 'string') throw new HttpError(400, 'send {credential, nonce}');
            let identity;
            try {
                identity = await verifyIdToken(credential, nonce, api.keys, api.clientId ? {clientId: api.clientId} : {});
            } catch (error) {
                if (error instanceof InvalidToken) throw new HttpError(401, `sign-in refused: ${error.message}`);
                throw error;
            }
            const userId = signIn(api.store, identity);
            const epoch = sessionEpoch(api.store, userId)!;
            return send(res, 200, me(api.store, userId), {'set-cookie': cookie(mint(api.key, userId, epoch))});
        }
        if (url.pathname === '/api/session' && method === 'DELETE') {
            // Signing out ends the user's every session, not only this cookie.
            const who = currentUser(api, req);
            if (who !== null) signOut(api.store, who.user_id);
            return send(res, 200, {signed_in: false}, {'set-cookie': cookie(null)});
        }
        if (url.pathname === '/api/me' && method === 'GET') {
            const who = currentUser(api, req);
            return send(res, 200, who);
        }
        if (url.pathname.startsWith('/api/contributors/') && method === 'GET') {
            // The id is read from the address as sent: `url` has already resolved `..`.
            const id = /^\/api\/contributors\/([1-9][0-9]*)(?:\?.*)?$/.exec(req.url ?? '')?.[1];
            const page = id === undefined ? null : contributorPage(api.store, api.figures, currentUser(api, req), id);
            // noindex: a public page is for whoever has its address, not for search engines (153).
            const headers = {'cache-control': 'private, no-store', 'x-robots-tag': 'noindex'};
            // One answer for every page that isn't to be seen, so none shows it exists.
            if (page === null) return send(res, 404, {error: 'no such page'}, headers);
            return send(res, 200, page, headers);
        }
        if (url.pathname === '/api/me/page' && method === 'PUT') {
            const who = currentUser(api, req);
            if (who === null) throw new HttpError(401, 'sign in first');
            const body = await json(req);
            const {published, contributor} = body;
            if (Object.keys(body).length !== 2 || typeof published !== 'boolean'
                || typeof contributor !== 'number' || !Number.isSafeInteger(contributor) || contributor < 1)
                throw new HttpError(400, 'send {published: true or false, contributor: <number>}');
            if (!publishPage(api.store, who, contributor, published))
                throw new HttpError(409, 'this account is not that contributor\'s');
            return send(res, 200, {published}, {'cache-control': 'private, no-store'});
        }
        if (url.pathname === '/api/terms' && method === 'POST') {
            // Agreeing to the terms of use apart from a save: asked at sign-in (#739).
            const who = currentUser(api, req);
            if (who === null) throw new HttpError(401, 'sign in first');
            const {version} = await json(req);
            if (version !== TERMS_VERSION) throw new HttpError(400, `send {version: ${TERMS_VERSION}}, the current version`);
            agreeToTerms(api.store, who, TERMS_VERSION);
            api.changed?.();
            return send(res, 200, me(api.store, who.user_id));
        }
        if (url.pathname === '/api/sightings' && method === 'GET' && url.searchParams.has('day')) {
            // Anyone, without a session: the day's sightings as the store holds them now,
            // which the map page lays over the day's file (decision 158).
            const day = calendarDay(url.searchParams.get('day'));
            const found = daySightings(api.store, day);
            const names = api.names?.(found.map(f => f.sighting.entity_id));
            // `now` is this process's clock after the read, so a page can tell how long after a
            // save it learned of it without trusting the visitor's clock.
            return send(res, 200, {day: day.toString(),
                sightings: found.map(f => ownOccurrence(f.sighting, f.contributor, names)), now: Date.now()});
        }
        if (url.pathname === '/api/sightings' && method === 'GET') {
            const who = currentUser(api, req);
            if (who === null) throw new HttpError(401, 'sign in first');
            return send(res, 200, {sightings: ownSightings(api.store, who.contributor.id,
                url.searchParams.get('since'), url.searchParams.get('until'))});
        }
        const sighting = /^\/api\/sightings\/([^/]+)$/.exec(url.pathname);
        if (sighting && (method === 'GET' || method === 'HEAD')) {
            // Anyone: the sighting as the build will publish it, so a link shared the
            // moment it is saved opens, and its preview card and text render, before the
            // build lands (salish-9uu.5). The files stay the authority once they hold it:
            // the page, the card renderer and the OG handler ask here only when they don't.
            let id: string;
            try {
                id = decodeURIComponent(sighting[1]!);
            } catch {
                throw new HttpError(400, 'not a sighting id');
            }
            const found = publicSighting(api.store, id);
            if (!found) throw new HttpError(404, 'no such sighting');
            const names = api.names?.([found.sighting.entity_id]);
            // no-cache, not no-store: a browser may keep it but must ask again, since the
            // sighting may be edited or deleted before any file carries it
            return send(res, 200, {occurrence: ownOccurrence(found.sighting, found.contributor, names)},
                {'cache-control': 'no-cache'});
        }
        if (sighting && (method === 'PUT' || method === 'DELETE')) {
            const who = currentUser(api, req);
            if (who === null) throw new HttpError(401, 'sign in first');
            let id: string;
            try {
                id = decodeURIComponent(sighting[1]!);
            } catch {
                throw new HttpError(400, 'not a sighting id');
            }
            if (method === 'PUT') {
                const outcome = saveSighting(api.store, who, id, parseSighting(await json(req)));
                api.changed?.();
                return send(res, outcome === 'created' ? 201 : 200, {id, outcome});
            }
            if (!deleteSighting(api.store, who, id)) throw new HttpError(404, 'no such sighting');
            api.changed?.();
            return send(res, 200, {id, deleted: true});
        }
        if (url.pathname === '/api/photos' && method === 'POST') {
            const who = currentUser(api, req);
            if (who === null) throw new HttpError(401, 'sign in first');
            if (!api.photos) throw new HttpError(503, 'photo uploads are not configured');
            const folder = photoFolder(who.contributor.id, url.searchParams.get('sighting') ?? '');
            const body = await bytes(req, MAX_PHOTO_BYTES);
            const type = photoType(req.headers['content-type'], body);
            const key = `${folder}/${photoName(url.searchParams.get('name'), type)}`;
            await api.photos.put(key, body, {contentType: type, cacheControl: PHOTO_CACHE_CONTROL});
            return send(res, 201, {url: `${api.photos.base}/${key}`});
        }
        if (url.pathname === '/api/feedback' && method === 'POST') {
            const message = parseFeedback(await json(req));
            if (api.feedbackAllowed && !api.feedbackAllowed(sender(req, api.edgeSecret)))
                throw new HttpError(429, 'too much feedback; try again later');
            submitFeedback(api.store, currentUser(api, req)?.user_id ?? null, message);
            return send(res, 201, {received: true});
        }
        if (url.pathname === '/api/searches' && method === 'POST') {
            const search = parseSearch(await json(req));
            if (api.searchesAllowed && !api.searchesAllowed(sender(req, api.edgeSecret)))
                throw new HttpError(429, 'too many searches; try again later');
            recordSearch(api.store, search);
            return send(res, 201, {received: true});
        }
        if (url.pathname === '/api/facebook-posts' && method === 'POST') {
            const who = currentUser(api, req);
            if (who === null) throw new HttpError(401, 'sign in first');
            if (!who.contributor.facebook_sender) throw new HttpError(403, 'this account may not send posts from Facebook');
            if (!api.facebookSends) throw new HttpError(503, 'sending posts from Facebook is not configured');
            const body = await json(req, MAX_SEND_BYTES, MAX_UNZIPPED_SEND_BYTES);
            const receivedAt = new Date();
            // The gzipped body is what the bookmarklet packed, so the window puts its
            // browser's time zone in the address; a window opened before that put it in the body.
            const zone = url.searchParams.get('time_zone');
            const input = parseSend(zone === null ? body : {...body, time_zone: zone}, receivedAt);
            if (api.facebookSends.allowed && !api.facebookSends.allowed(who.user_id))
                throw new HttpError(429, 'too many sends; try again in a few minutes');
            const answer = await receiveSend(api.store, api.facebookSends.dir, who, input, receivedAt);
            return send(res, answer.status, answer.body);
        }
        if (url.pathname === '/api/review/posts' && method === 'GET') {
            const who = curatorOf(api, req);
            const day = calendarDay(url.searchParams.get('day'));
            const posts = postsSeenOn(api.store, day);
            const reports = decisionsFor(api.store, posts.map(p => p.postId), who.contributor.id);
            return send(res, 200, {day: day.toString(), posts, reports}, {'cache-control': 'private, no-store'});
        }
        if (url.pathname === '/api/review/post-list' && method === 'GET') {
            curatorOf(api, req);
            return send(res, 200, {posts: postSummaries(api.store)}, {'cache-control': 'private, no-store'});
        }
        if (url.pathname === '/api/review/published' && method === 'POST') {
            const who = curatorOf(api, req);
            const {day, ids} = parsePublishedRead(await json(req, MAX_CHANGE_BYTES));
            return send(res, 200, {reports: publishedDecisions(api.store, day, ids, who.contributor.id)}, {'cache-control': 'private, no-store'});
        }
        if (url.pathname === '/api/review/changes' && method === 'POST') {
            const who = curatorOf(api, req);
            const report = makeChange(api.store, who.contributor.id, parseChange(await json(req, MAX_CHANGE_BYTES)));
            return send(res, 200, {report}, {'cache-control': 'private, no-store'});
        }
        throw new HttpError(404, 'no such route');
    } catch (error) {
        if (error instanceof Conflict)
            return send(res, 409, {error: error.message, reason: error.reason, report: error.report}, {'cache-control': 'private, no-store'});
        if (error instanceof HttpError || error instanceof Refused || error instanceof Unacceptable)
            return send(res, error.status, {error: error.message});
        console.error(error);
        return send(res, 500, {error: 'internal error'});
    }
}

export function serve(api: Api, port: number): Server {
    return createServer((req, res) => {
        handle(api, req, res).catch(error => {
            console.error(error);
            if (!res.headersSent) send(res, 500, {error: 'internal error'});
        });
    }).listen(port, '127.0.0.1');
}

if (import.meta.main) {
    const store = process.env['STORE_PATH'];
    if (!store) {
        console.error('STORE_PATH is not set');
        process.exit(2);
    }
    const configured = (process.env['ALLOWED_ORIGINS'] ?? '').split(',').map(o => o.trim()).filter(Boolean);
    const origins = new Set(configured.length > 0 ? configured : DEFAULT_ORIGINS);
    const port = Number(process.env['API_PORT'] ?? 8082);
    // Read once, then gone from this process's environment, which the build it wakes
    // inherits: the key is the API's alone.
    const key = signingKey(process.env['SESSION_SIGNING_KEY']);
    delete process.env['SESSION_SIGNING_KEY'];
    const edgeSecret = process.env['EDGE_SECRET'] || undefined;
    delete process.env['EDGE_SECRET'];
    // The AWS key may only add photos (and keep Litestream's replica, which has its own
    // copy): no photos without it.
    const accessKeyId = process.env['AWS_ACCESS_KEY_ID'];
    const secretAccessKey = process.env['AWS_SECRET_ACCESS_KEY'];
    delete process.env['AWS_ACCESS_KEY_ID'];
    delete process.env['AWS_SECRET_ACCESS_KEY'];
    const bucket = accessKeyId && secretAccessKey ? {
        name: process.env['MEDIA_BUCKET'] ?? 'salishsea-io-media',
        region: process.env['MEDIA_BUCKET_REGION'] ?? 'us-west-2',
        credentials: {accessKeyId, secretAccessKey},
    } : null;
    if (!bucket) console.warn('api: no AWS key, so photo uploads answer 503');
    // The feedback notifier's GitHub token (notifier.ts), likewise the API's alone. Without
    // it, feedback is kept and nobody is told.
    const githubToken = process.env['FEEDBACK_GITHUB_TOKEN'];
    delete process.env['FEEDBACK_GITHUB_TOKEN'];
    const issueAuthor = process.env['FEEDBACK_ISSUE_AUTHOR'];
    const build = process.env['BUILD_COMMAND']?.split(' ').filter(Boolean) ?? [];
    // The build's export directory, for the species names a public sighting read carries
    // (animal-names.ts); without it the read still answers, species unnamed.
    const exportDir = process.env['READ_PATH_EXPORT_DIR'] || undefined;
    if (!exportDir) console.warn('api: READ_PATH_EXPORT_DIR is not set, so a public sighting read names no species');
    // The build's private directory, for the figures of contributors' pages
    // (contributor-page.ts); without it a page answers with none.
    const privateDir = process.env['READ_PATH_PRIVATE_DIR'] || undefined;
    if (!privateDir) console.warn('api: READ_PATH_PRIVATE_DIR is not set, so contributors\' pages have no figures');
    // SAVE_OPTIONS (salish-9uu.6): no quiet period — a save is one signal, and a visitor
    // who has just saved is about to share the link — and a spacing that bounds the
    // machine's work, not forgery.
    // Where the HTML of posts sent from Facebook is kept (facebook-sends.ts); without it,
    // a send answers 503.
    const facebookSendsDir = process.env['FACEBOOK_SENDS_DIR'] || undefined;
    if (!facebookSendsDir) console.warn('api: FACEBOOK_SENDS_DIR is not set, so posts sent from Facebook answer 503');
    const coalescer = build.length > 0 ? new BuildCoalescer(commandBuild(build), SAVE_OPTIONS) : null;
    const db = openStore(store);
    if (githubToken && issueAuthor) {
        startNotifier(storeQueue(db, store), {
            repo: process.env['GITHUB_REPOSITORY'] ?? 'salish-sea/salishsea-io',
            token: githubToken,
            authors: new Set([issueAuthor, WORKFLOW_AUTHOR]),
        });
    } else {
        console.warn('api: FEEDBACK_GITHUB_TOKEN or FEEDBACK_ISSUE_AUTHOR is not set, so feedback files no issues');
    }
    const server = serve({
        store: db, key, keys: googleKeys(), origins,
        changed: coalescer ? () => coalescer.changed() : undefined,
        feedbackAllowed: rateLimiter(),
        // Generous: a search is a few seconds' typing, and a cap only stops a script.
        searchesAllowed: rateLimiter(120, 10 * 60_000),
        names: exportDir ? animalNames(exportDir) : undefined,
        figures: privateDir ? contributorFigures(privateDir) : undefined,
        edgeSecret,
        // Up to five posts a day, each sent again every few minutes while they grow (117):
        // 300 an hour leaves room for that, and only stops a loop.
        facebookSends: facebookSendsDir ? {dir: facebookSendsDir, allowed: rateLimiter(300, 60 * 60_000)} : undefined,
        photos: bucket ? {
            put: (key, body, meta) => putObject(bucket, key, body, meta),
            base: process.env['MEDIA_BASE_URL'] ?? 'https://salishsea.io',
        } : undefined,
    }, port);
    console.log(`api: listening on 127.0.0.1:${port}`);
    if (facebookSendsDir) {
        const sweep = () => sweepSends(facebookSendsDir).catch(error => console.error('api: sweeping sent posts:', error));
        void sweep();
        setInterval(sweep, 60 * 60_000).unref();
    }
    // The words of a comment a week missing are erased from curators' decisions (decision 154).
    const erase = () => {
        try {
            sweepMissingWords(db);
        } catch (error) {
            console.error('api: erasing deleted comments\' words:', error);
        }
    };
    erase();
    setInterval(erase, 60 * 60_000).unref();
    // The machine stopping (decision 066): Litestream passes on SIGTERM. Finish the requests
    // in flight, so the final sync Litestream makes once this exits carries their writes. Ten
    // seconds at most, inside fly.toml's kill_timeout with the sync's own thirty.
    process.once('SIGTERM', () => {
        console.log('api: stopping');
        server.close(() => process.exit(0));
        server.closeIdleConnections();
        setTimeout(() => process.exit(0), 10_000).unref();
    });
}
