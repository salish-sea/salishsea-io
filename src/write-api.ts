/**
 * The write API (decision 065), from the browser: what a signed-in contributor does,
 * sent to salishsea.io/api/.
 *
 * Same origin as the page, so the session cookie the API sets travels with every call
 * and the CSP's connect-src 'self' already admits it.
 */

import { TERMS_VERSION } from './terms.ts';
import type { ContributorPage } from '../api/contributor-page.ts';
import type { ChangeRequest, Decision } from './review-decision.ts';
import type { SeenPost } from './facebook-merged-post.ts';
import type { PostSummary } from './facebook-post-list.ts';
import type { Occurrence, UpsertObservationArgs } from './types.ts';

/** Who is signed in, as GET /api/me answers. */
export type Me = {
  user_id: string,
  contributor: {id: number, name: string, picture: string | null, editor: boolean, orcid: string | null,
    terms_version: number | null, facebook_sender: boolean, curator: boolean},
};

import type { OwnSighting } from './own-occurrence.ts';
import { withinRegion } from './read-path.ts';
import type { Area } from './extents.ts';
export { ownOccurrence, type OwnSighting, type SpeciesNames } from './own-occurrence.ts';

export class ApiError extends Error {
  readonly status: number;
  /** The answer's JSON, for a refusal that says more than its message (a 409's). */
  readonly body: unknown;
  constructor(status: number, message: string, body: unknown = null) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function call<T>(method: string, path: string,
  init: {json?: unknown, body?: Blob, contentType?: string, contentEncoding?: string, signal?: AbortSignal} = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  } else if (init.body) {
    headers['content-type'] = init.contentType ?? init.body.type;
    body = init.body;
    if (init.contentEncoding) headers['content-encoding'] = init.contentEncoding;
  }
  const response = await fetch(path, {method, headers, body, credentials: 'same-origin', ...(init.signal && {signal: init.signal})});
  const text = await response.text();
  let parsed: unknown = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* not JSON: the status says it */ }
  if (!response.ok) {
    const message = (parsed as {error?: string} | null)?.error ?? `${method} ${path}: HTTP ${response.status}`;
    throw new ApiError(response.status, message, parsed);
  }
  return parsed as T;
}

/** The signed-in user, or null when nobody is. */
export async function fetchMe(): Promise<Me | null> {
  try {
    return await call<Me | null>('GET', '/api/me');
  } catch (error) {
    // An API from before null meant signed out answered 401.
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** Sign in with Google's ID token and the raw nonce whose hash Google signed (030). */
export const signIn = (credential: string, nonce: string) => call<Me>('POST', '/api/session', {json: {credential, nonce}});

/** Sign out: the API ends every session the user has. */
export const signOut = () => call<unknown>('DELETE', '/api/session');

/**
 * What the API reads of a sighting the form saves. Each photo goes as its URL and license
 * alone: the form also carries a thumbnail, which is the whole image as a data URL, and
 * would take a save with one photo past the API's 64 KB limit on a request.
 */
export function sightingBody(sighting: UpsertObservationArgs) {
  const {body, count, direction, observed_at, observed_from, location, accuracy, entity_id, url, photos, agree_terms} = sighting;
  return {body, count, direction, observed_at, observed_from, location, accuracy, entity_id, url,
    photos: photos.map(({src, license}) => ({src, license})),
    ...(agree_terms === undefined ? {} : {agree_terms})};
}

export const saveSighting = (sighting: UpsertObservationArgs) =>
  call<{id: string, outcome: 'created' | 'updated'}>('PUT', `/api/sightings/${encodeURIComponent(sighting.id)}`,
    {json: sightingBody(sighting)});

/** Agree to the current terms of use apart from a save, as the prompt at sign-in asks (#739). */
export const agreeToTerms = () => call<Me>('POST', '/api/terms', {json: {version: TERMS_VERSION}});

export const deleteSighting = (id: string) => call<unknown>('DELETE', `/api/sightings/${encodeURIComponent(id)}`);

/** Upload a photo for a sighting; resolves to its URL at salishsea.io/media/. */
export async function uploadPhoto(file: File, sightingId: string): Promise<string> {
  const params = new URLSearchParams({sighting: sightingId, name: file.name ?? ''});
  const {url} = await call<{url: string}>('POST', `/api/photos?${params}`, {body: file, contentType: file.type || 'image/jpeg'});
  return url;
}

export const submitFeedback = (feedback: {name: string, email: string | null, message: string, page_url: string,
  user_agent: string, release: string}) => call<unknown>('POST', '/api/feedback', {json: feedback});

/** What the API found in a post sent from Facebook: counts, never what it says (decision 117). */
export type SentPost = {lines: number, comments: number, collapsed: number, sort: string | null,
  new_lines: number, new_comments: number, changed_comments: number};

/**
 * Send a post the bookmarklet took, as the gzipped JSON it packed: unzipped, a long post is
 * several times larger. A 422 means Facebook's page couldn't be read. The time zone is this
 * browser's, the one Facebook's page gives each comment's date and time in; the window adds
 * it to the address, so that installed bookmarklets needn't send it.
 */
export const sendFacebookPost = (zipped: Uint8Array<ArrayBuffer>) =>
  call<SentPost>('POST', `/api/facebook-posts?${new URLSearchParams({time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone})}`,
    {body: new Blob([zipped]), contentType: 'application/json', contentEncoding: 'gzip'});

/** The signed-in contributor's own sightings observed in [since, until). */
export async function fetchOwnSightings(since: Date, until: Date): Promise<OwnSighting[]> {
  const params = new URLSearchParams({since: since.toISOString(), until: until.toISOString()});
  return (await call<{sightings: OwnSighting[]}>('GET', `/api/sightings?${params}`)).sightings;
}

/**
 * A sighting anyone may read by id, as the build will publish it (salish-9uu.5): for a
 * `?o=` link to one saved since the last build, which no file holds yet. Null when the
 * API has no such sighting (404), or when the id is no sighting id at all (400: a native
 * id is a uuid) — both the quiet "we don't have it" the link has always fallen back to;
 * any other failure throws, as a file read's does.
 */
export async function fetchPublicSighting(id: string): Promise<Occurrence | null> {
  try {
    return (await call<{occurrence: Occurrence}>('GET', `/api/sightings/${encodeURIComponent(id)}`)).occurrence;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}

/**
 * Every sighting the store holds for one Pacific day, by anyone, shaped as the map's
 * occurrence with its revision: what a page lays over the day's file (`overlayStore`,
 * decision 158). With it, `now`: the store's clock in milliseconds when it answered, on the
 * same clock as the revisions. No session is needed.
 */
export async function fetchDaySightings(date: string, signal?: AbortSignal): Promise<{sightings: Occurrence[], now: number}> {
  const {sightings, now} = await call<{sightings: Occurrence[], now: number}>('GET',
    `/api/sightings?${new URLSearchParams({day: date})}`, signal ? {signal} : {});
  return {sightings, now};
}

type Row = {id: string, contributor_id: number | null, revision?: number, observed_at: string, segment?: string, follows?: string, meets?: string};

/**
 * The day's file rows with the store's sightings for that day laid over them (decision 158).
 * The file's rows from other sources are left as they are. Of its sightings reported here,
 * those with a contributor:
 *
 * - one the store lists at the same revision keeps the file's row, which has what only the
 *   build works out;
 * - one the store lists at another revision, or where the file's row has none, gives way
 *   to the store's;
 * - one the store doesn't list has been deleted, or moved to another day, and goes.
 *
 * A sighting the file lacks comes in from the store. Newest first, as the files are. This
 * compares the two as they stand, so it doesn't matter which of them reached the page first.
 */
export function overlayStore<T extends Row>(file: T[], store: T[]): T[] {
  const filed = new Map(file.flatMap(o => o.contributor_id === null ? [] : [[o.id, o] as const]));
  const live = store.map(o => {
    const row = filed.get(o.id);
    if (!row) return o;
    if (row.revision !== undefined && row.revision === o.revision) return row;
    // A sighting the build has already published keeps its segment on the store's copy
    // (decision 111), so it stays with the others of its track, and its links (decision
    // 134), so the line still runs to it; a new one has none and joins them when the day
    // is grouped (daySegments).
    const {segment, follows, meets} = row;
    return {...o, ...(segment !== undefined && {segment}), ...(follows !== undefined && {follows}), ...(meets !== undefined && {meets})};
  });
  // A sighting the file holds that the store no longer lists is gone from the day. A report
  // that followed it follows what it followed, and likewise for a meet, so the line closes the
  // gap instead of beginning again. A link to a report a region left out is another matter: that
  // report is not in the file's rows at all, so it is never here to be relinked.
  const kept = new Set(store.map(o => o.id));
  const gone = new Map([...filed].filter(([id]) => !kept.has(id)));
  const across = (target: string | undefined, via: 'follows' | 'meets'): string | undefined => {
    const seen = new Set<string>();
    while (target !== undefined && gone.has(target) && !seen.has(target)) { seen.add(target); target = gone.get(target)![via]; }
    return target !== undefined && gone.has(target) ? undefined : target;
  };
  const relink = (o: T): T => {
    if (gone.size === 0 || !(gone.has(o.follows ?? '') || gone.has(o.meets ?? ''))) return o;
    const {follows: _f, meets: _m, ...bare} = o;
    const follows = across(o.follows, 'follows'), meets = across(o.meets, 'meets');
    return {...bare, ...(follows !== undefined && {follows}), ...(meets !== undefined && {meets})} as T;
  };
  return [...file.filter(o => o.contributor_id === null), ...live].map(relink)
    .sort((a, b) => Date.parse(b.observed_at) - Date.parse(a.observed_at));
}

/**
 * The day a tab shows: the whole day's file with the store's sightings laid over it
 * (`overlayStore`), then the region's groups (`withinRegion`, decision 022 as amended by
 * 134). The overlay comes first because a sighting can move: the group it is in now is the
 * one to show or hide, so the file is not cut by the region before it. With no answer from
 * the store yet (`store` null), the file alone.
 *
 * The sighting the page has selected (`selected`, its id) is shown wherever it is, if it is the
 * signed-in contributor's own: one just saved outside the region must still be seen (decision 055).
 */
export function shownDay<T extends Row & {location: {lon: number | null, lat: number | null} | null}>(
  file: T[], store: T[] | null, area: Area | null, contributorId: number | null = null, selected: string | null = null): T[] {
  return withinRegion(store ? overlayStore(file, store) : file, area,
    row => row.id === selected && contributorId !== null && row.contributor_id === contributorId);
}

/**
 * The posts with a line or comment first seen on a Pacific day, members' comments and names
 * included (decisions 120 and 152): for curators only, and never to be stored or logged.
 */
export const fetchReviewDay = async (day: string) => {
  const answer = await call<{day: string, posts: SeenPost[], reports?: Decision[]}>('GET', `/api/review/posts?${new URLSearchParams({day})}`);
  return {posts: answer.posts, reports: answer.reports ?? []};
};

/** What curators have decided about these published reports, and about any last shown on this day (decision 160). */
export const fetchPublishedDecisions = async (day: string, ids: readonly string[]) =>
  (await call<{reports: Decision[]}>('POST', '/api/review/published', {json: {day, ids}})).reports;

/** Every Facebook post sent, its first line but none of its comments: for curators only (bd salish-i1a.3.35). */
export const fetchPostList = async () =>
  (await call<{posts: PostSummary[]}>('GET', '/api/review/post-list')).posts;

/** Record a curator's decision; a 409 carries the report as it now stands. */
export const sendReviewChange = async (change: ChangeRequest) =>
  (await call<{report: Decision}>('POST', '/api/review/changes', {json: change})).report;

/**
 * A contributor's page (decision 153), if the person asking may see it. A 404 means "no such
 * page, or not yours to see", and the two can't be told apart.
 */
export const fetchContributorPage = (id: string) =>
  call<ContributorPage>('GET', `/api/contributors/${encodeURIComponent(id)}`);

/**
 * Make your own contributor page public or private. `contributor` is the number of the page
 * meant: a 409 means the browser is signed in as someone else by now, and nothing changed.
 */
export const publishContributorPage = (contributor: number, published: boolean) =>
  call<{published: boolean}>('PUT', '/api/me/page', {json: {published, contributor}});
