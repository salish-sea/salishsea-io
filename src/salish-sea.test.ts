// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// Every test here instantiates <salish-sea>, whose constructor asks the write API who is
// signed in and whose first render fetches a day of sightings and watches the manifest.
// Stub the file readers and the API so none of that reaches the network, and so a
// failure is something a test can ask for. A test that serves the files itself, through
// a fetch stub, sets `files` and gets the real readers.
const occurrenceQuery = vi.hoisted(() => ({
  rows: [] as unknown[] | null,
  error: null as unknown,
  /** Set to hold a response open, so a test can decide when it lands. */
  gate: null as Promise<void> | null,
  /** What a `?o=` permalink lookup finds in the files, and a gate to hold it open. */
  single: {data: null as unknown, error: null as unknown, gate: null as Promise<void> | null},
  /** Read the files for real, from whatever the test's fetch stub serves. */
  files: false,
}));
/** What the day's stretches file says, when a test doesn't serve the files itself. */
const stretchQuery = vi.hoisted(() => ({
  day: null as unknown,
  error: null as unknown,
  /** Set to hold the file back, so a test can show the day does not wait for it. */
  gate: null as Promise<void> | null,
  /** Common names for the species of the day's stretches, by entity id, and whether the names file fails. */
  names: {} as Record<string, string>,
  namesError: null as unknown,
}));
/** What the forecasts file says, when a test doesn't serve the files itself, and how often it was asked for. */
const forecastQuery = vi.hoisted(() => ({file: null as unknown, asked: 0}));
/** The days whose files the page read ahead (salish-aa55), when a test doesn't serve the files itself. */
const prefetched = vi.hoisted(() => [] as string[]);
/** What the day in brief's month file says, when a test doesn't serve the files itself. */
const briefQuery = vi.hoisted(() => ({month: null as unknown}));
const api = vi.hoisted(() => ({
  /** Who GET /api/me (and a sign-in) says is signed in. */
  me: null as unknown,
  /** Set to make GET /api/me fail. */
  meError: null as unknown,
  /** The signed-in contributor's own sightings, as GET /api/sightings answers. */
  own: [] as unknown[],
  /** Set to hold GET /api/sightings open. */
  ownGate: null as Promise<void> | null,
  /** The store's sightings, by anyone, as GET /api/sightings?day= answers for their days (decision 158). */
  day: [] as Occurrence[],
  /** The days asked for; set `dayError` to make the read fail. */
  dayAsked: [] as string[],
  dayError: null as unknown,
  /** Answers the next reads in place of the above, one function each, so a test can hold one. */
  dayReads: [] as (() => Promise<Occurrence[]>)[],
  /** The store's clock as the day's read answers it; null for this machine's. */
  dayNow: null as number | null,
}));
vi.mock('./read-path.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./read-path.ts')>();
  return {
    ...actual,
    fetchDayOccurrences: ((...args: Parameters<typeof actual.fetchDayOccurrences>) => {
      if (occurrenceQuery.files) return actual.fetchDayOccurrences(...args);
      // Captured when the request is issued, not when it lands: a test that holds a
      // response open is modelling a server whose answer is already decided.
      const {rows, error, gate} = occurrenceQuery;
      return (async () => {
        if (gate) await gate;
        if (error) throw error;
        return rows;
      })();
    }) as typeof actual.fetchDayOccurrences,
    fetchDayStretches: (async (...args: Parameters<typeof actual.fetchDayStretches>) => {
      if (occurrenceQuery.files) return actual.fetchDayStretches(...args);
      if (stretchQuery.gate) await stretchQuery.gate;
      if (stretchQuery.error) throw stretchQuery.error;
      return stretchQuery.day ?? actual.NO_STRETCHES;
    }) as typeof actual.fetchDayStretches,
    prefetchDay: ((date: string) => {
      if (occurrenceQuery.files) return actual.prefetchDay(date);
      prefetched.push(date);
    }) as typeof actual.prefetchDay,
    fetchBriefMonth: (async (...args: Parameters<typeof actual.fetchBriefMonth>) =>
      occurrenceQuery.files ? actual.fetchBriefMonth(...args) : briefQuery.month) as typeof actual.fetchBriefMonth,
    findOccurrence: ((id: string) => {
      if (occurrenceQuery.files) return actual.findOccurrence(id);
      // Captured when the lookup is asked for, like the day's rows above.
      const {data, error, gate} = occurrenceQuery.single;
      return (async () => {
        if (gate) await gate;
        if (error) throw error;
        return data;
      })();
    }) as typeof actual.findOccurrence,
    fetchForecasts: (async () => {
      if (occurrenceQuery.files) return actual.fetchForecasts();
      forecastQuery.asked += 1;
      return forecastQuery.file;
    }) as typeof actual.fetchForecasts,
    fetchCalendarCounts: ((...args: Parameters<typeof actual.fetchCalendarCounts>) =>
      occurrenceQuery.files ? actual.fetchCalendarCounts(...args) : Promise.resolve(new Map())) as typeof actual.fetchCalendarCounts,
    watchManifest: ((...args: Parameters<typeof actual.watchManifest>) =>
      occurrenceQuery.files ? actual.watchManifest(...args) : () => {}) as typeof actual.watchManifest,
    // The published names, which the sighting form's menu asks for on mount (salish-53t.3)
    // and a contributor's own sightings are named from. Only the fixtures' animal.
    fetchAnimalNames: async (ids: readonly (string | null)[]) => {
      if (stretchQuery.namesError) throw stretchQuery.namesError;
      const names = new Map<string, unknown>([['SSA:0000002',
        {common_name: null, taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca'}]]);
      // A day's species, when a test gives them names.
      for (const id of ids) if (id && stretchQuery.names[id]) names.set(id, {entity_id: id, common_name: stretchQuery.names[id]});
      return names;
    },
  };
});
/** The ways the sidebar slid, in order: the motion itself is sidebar-motion.test.ts's. */
const slides = vi.hoisted(() => [] as string[]);
vi.mock('./sidebar-motion.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('./sidebar-motion.ts')>(),
  slideIn: (_elements: unknown, direction: string) => { slides.push(direction); },
}));

vi.mock('./write-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./write-api.ts')>();
  return {
    ...actual,
    fetchMe: async () => { if (api.meError) throw api.meError; return api.me; },
    signIn: async () => api.me,
    signOut: async () => {},
    fetchOwnSightings: async () => { if (api.ownGate) await api.ownGate; return api.own; },
    fetchDaySightings: async (date: string) => {
      api.dayAsked.push(date);
      const answer = (sightings: Occurrence[]) => ({sightings, now: api.dayNow ?? Date.now()});
      const read = api.dayReads.shift();
      if (read) return answer(await read());
      if (api.dayError) throw api.dayError;
      return answer(api.day.filter(o => observedDate(o.observed_at).toString() === date));
    },
    fetchPublicSighting: ((id: string) =>
      occurrenceQuery.files ? actual.fetchPublicSighting(id) : Promise.resolve(null)) as typeof actual.fetchPublicSighting,
  };
});

// jsdom has no WebGL, so MapLibre can't make a map there. A map that draws nothing
// stands in for it: <obs-map> still takes its occurrences and moves, and nothing here
// looks at the drawing.
vi.mock('maplibre-gl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('maplibre-gl')>()),
  Map: class {
    touchZoomRotate = {disableRotation() {}};
    keyboard = {disableRotation() {}};
    #container: HTMLElement;
    constructor({container}: {container: HTMLElement}) { this.#container = container; }
    addControl() {}
    on() {}
    once() {}
    setMissingStyleImageResolver() {}
    off() {}
    jumpTo() {}
    fitBounds() {}
    easeTo() {}
    getBounds() { return {contains: () => true}; }
    getCenter() { return {lng: -123, lat: 48.5}; }
    getZoom() { return 8; }
    remove() {}
    getContainer() { return this.#container; }
    getCanvasContainer() { return this.#container; }
  },
}));

const captureException = vi.hoisted(() => vi.fn());
/** The spans the page started, with what was set on each and whether it ended. */
const spans = vi.hoisted(() => [] as {name: string, op?: string, attributes: Record<string, unknown>, ended: boolean}[]);
vi.mock('@sentry/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sentry/browser')>()),
  captureException,
  startInactiveSpan: ({name, op}: {name: string, op?: string}) => {
    const span = {name, op, attributes: {} as Record<string, unknown>, ended: false};
    spans.push(span);
    return {
      setAttribute(key: string, value: unknown) { if (!span.ended) span.attributes[key] = value; return this; },
      end() { span.ended = true; },
    };
  },
}));

import SalishSea from './salish-sea.ts';
import { observationToday, observedDate } from './constants.ts';
import { ownOccurrence } from './own-occurrence.ts';
import { regionBySlug } from './regions.ts';
import { Temporal } from 'temporal-polyfill/implementation';
import { fetchManifest, forgetKeptFiles } from './read-path.ts';
import type { Occurrence, StretchDay } from './types.ts';

beforeEach(() => {
  slides.length = 0;
  prefetched.length = 0;
  spans.length = 0;
  occurrenceQuery.rows = [];
  occurrenceQuery.error = null;
  occurrenceQuery.gate = null;
  occurrenceQuery.single = {data: null, error: null, gate: null};
  occurrenceQuery.files = false;
  forgetKeptFiles();
  stretchQuery.day = null;
  stretchQuery.error = null;
  stretchQuery.gate = null;
  stretchQuery.names = {};
  stretchQuery.namesError = null;
  briefQuery.month = null;
  forecastQuery.file = null;
  forecastQuery.asked = 0;
  api.me = null;
  api.meError = null;
  api.own = [];
  api.ownGate = null;
  api.day = [];
  api.dayAsked = [];
  api.dayError = null;
  api.dayReads = [];
  api.dayNow = null;
  captureException.mockClear();
});

afterEach(() => {
  // Remove any <salish-sea> elements added by tests
  document.body.querySelectorAll('salish-sea').forEach(el => el.remove());
});

test('the header carries the site nav, the map marked as the page you are on, and no dialog', async () => {
  const el = document.createElement('salish-sea') as InstanceType<typeof import('./salish-sea.ts').default>;
  document.body.appendChild(el);
  await el.updateComplete;

  const links = [...el.shadowRoot!.querySelectorAll('header nav.site-nav a')] as HTMLAnchorElement[];
  expect(links.map(a => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])).toEqual([
    ['About', '/about.html', 'false'],
    ['Map', '/', 'page'],
    ['Animals', '/animals', 'false'],
  ]);

  const dialog = el.shadowRoot!.querySelector('dialog');
  expect(dialog).toBeNull();
});

/** Enough of an Occurrence for the panel to render a row for it. */
function occurrenceFixture(id: string, observedAt: string, contributorId: number | null = null): Occurrence {
  return {
    attribution: 'Test',
    body: 'Two orcas heading north',
    collection: null,
    contributor_id: contributorId,
    count: 2,
    id,
    location: {lat: 48.5, lon: -123.0},
    observed_at: observedAt,
    observed_at_ms: Date.parse(observedAt),
    observer: null,
    organization_url: null,
    photos: [],
    provider: 'Test',
    provider_slug: 'test',
    source_url: null,
    taxon: {scientific_name: 'Orcinus orca'},
    url: null,
  } as unknown as Occurrence;
}

async function mountWithSightings(...occurrences: Occurrence[]) {
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;
  // Attaching asks who is signed in, and the answer refetches the day; let that
  // land first, or its empty day would replace the sightings put in here.
  await new Promise(resolve => setTimeout(resolve));
  el.receiveOccurrences(occurrences, el.date, el.region.slug);
  await el.updateComplete;
  return el;
}

const summaryIds = (el: SalishSea) =>
  [...el.shadowRoot!.querySelectorAll('obs-summary')].map(node => node.id);

/** The rendered toast text, or null when nothing is on screen. */
async function toastText(el: SalishSea): Promise<string | null> {
  const toast = el.shadowRoot!.querySelector('error-toast')!;
  await toast.updateComplete;
  return toast.shadowRoot!.querySelector('.toast p')?.textContent ?? null;
}

test('a deleted sighting leaves the list on the delete, not on the next build', async () => {
  const el = await mountWithSightings(
    occurrenceFixture('aaa', '2024-07-15T18:23:00Z'),
    occurrenceFixture('bbb', '2024-07-15T19:23:00Z'),
  );
  expect(summaryIds(el)).toEqual(['summary-aaa', 'summary-bbb']);

  el.dispatchEvent(new CustomEvent('sighting-deleted', {detail: 'aaa'}));
  await el.updateComplete;

  // No build has landed. Before this, a missed refresh left the deleted sighting
  // on screen indefinitely.
  expect(summaryIds(el)).toEqual(['summary-bbb']);
});

test('deleting the focused sighting clears the focus it leaves behind', async () => {
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  const focusedId = () => (el as unknown as {focusedOccurrenceId: string | null}).focusedOccurrenceId;
  el.focusOccurrence(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  expect(focusedId()).toBe('aaa');

  el.dispatchEvent(new CustomEvent('sighting-deleted', {detail: 'aaa'}));
  await el.updateComplete;

  expect(focusedId()).toBeNull();
});

test('a failed sighting load says so, and says it may be incomplete', async () => {
  occurrenceQuery.error = new Error('FetchError: network request failed');
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;
  await el.fetchOccurrences(el.date);
  await el.updateComplete;

  // An empty list is indistinguishable from a quiet day on the water, so
  // silence here is the map misrepresenting the data.
  expect(await toastText(el)).toBe("Couldn't load sightings. The list may be incomplete.");
});

test("a failure loading the day reaches Sentry as the error itself", async () => {
  occurrenceQuery.error = new Error('https://salishsea.io/days/2024-07-16.json: HTTP 503');
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;
  captureException.mockClear();
  await el.fetchOccurrences(el.date);

  expect(captureException).toHaveBeenCalledWith(occurrenceQuery.error);
});

test('a fire-and-forget refetch that fails outright surfaces instead of rejecting into nothing', async () => {
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;

  const unhandled: unknown[] = [];
  const onUnhandled = (e: PromiseRejectionEvent) => { unhandled.push(e.reason); e.preventDefault(); };
  window.addEventListener('unhandledrejection', onUnhandled as EventListener);
  try {
    // A response the reader is happy with and the code that reads it is
    // not. It fails *after* fetchOccurrences' own try/catch, which is the
    // failure that used to reject into nothing — the read errors it does catch
    // report themselves.
    occurrenceQuery.rows = null;
    el.date = '2024-07-16';
    await new Promise(resolve => setTimeout(resolve, 0));
    await el.updateComplete;
  } finally {
    window.removeEventListener('unhandledrejection', onUnhandled as EventListener);
  }

  expect(await toastText(el)).toBe("Couldn't refresh sightings. The list may be out of date.");
  expect(unhandled).toEqual([]);
});

test('a response already in flight when a sighting is deleted does not put the row back', async () => {
  const aaa = occurrenceFixture('aaa', '2024-07-15T18:23:00Z');
  const bbb = occurrenceFixture('bbb', '2024-07-15T19:23:00Z');
  // Two responses held open independently, so the test can land them in the
  // order that exposes the race: the one issued *before* the delete arrives
  // last, and would have the final word.
  let landStale!: () => void;
  let landFresh!: () => void;
  occurrenceQuery.rows = [aaa, bbb];
  occurrenceQuery.gate = new Promise<void>(resolve => { landStale = resolve; });

  const el = await mountWithSightings(aaa, bbb);
  const stale = el.fetchOccurrences(el.date);

  // The delete commits. Its own refetch sees the shorter list; the outstanding
  // request above still answers with both, and it asked for the same day and
  // the same region, so neither existing staleness guard knows it is out of
  // date — only that it predates the delete.
  occurrenceQuery.rows = [bbb];
  occurrenceQuery.gate = new Promise<void>(resolve => { landFresh = resolve; });
  el.dispatchEvent(new CustomEvent('sighting-deleted', {detail: 'aaa'}));
  await el.updateComplete;
  expect(summaryIds(el)).toEqual(['summary-bbb']);

  landFresh();
  await new Promise(resolve => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(summaryIds(el)).toEqual(['summary-bbb']);

  landStale();
  await stale;
  await el.updateComplete;

  expect(summaryIds(el)).toEqual(['summary-bbb']);
});

test('a permalink lookup that fails is not reported as a sighting that does not exist', async () => {
  const failure = new Error('/read-path/ids/ab.json: HTTP 503');
  occurrenceQuery.single = {data: null, error: failure, gate: null};
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;

  // A failed lookup and a `?o=` for a sighting we don't have both leave nothing to
  // show. Reaching firstUpdated's toast depends on the two being told apart: the
  // files' reader throws for one and resolves null for the other.
  await expect(
    (el as unknown as {hydrateFromOccurrenceId(id: string): Promise<void>}).hydrateFromOccurrenceId('abc'),
  ).rejects.toBe(failure);
});

test('a permalink for a sighting we do not have stays quiet, as it always has', async () => {
  occurrenceQuery.single = {data: null, error: null, gate: null};
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;

  await (el as unknown as {hydrateFromOccurrenceId(id: string): Promise<void>}).hydrateFromOccurrenceId('abc');

  expect(await toastText(el)).toBeNull();
});

// The lookup and the day's fetch can take seconds, and the page may change under them.
// SALISHSEA-IO-51: something took the page off the document while a link's day loaded,
// Lit emptied the map's reference, and centring the map threw.
type Opening = 'opened' | 'missing' | 'moved-on';
const hydrate = (el: SalishSea, id: string) =>
  (el as unknown as {hydrateFromOccurrenceId(id: string): Promise<Opening>}).hydrateFromOccurrenceId(id);

async function holdLinkOpen() {
  occurrenceQuery.single = {data: occurrenceFixture('abc', '2025-03-10T20:00:00Z'), error: null, gate: null};
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;
  let land!: () => void;
  occurrenceQuery.gate = new Promise<void>(resolve => { land = resolve; });
  const opened = hydrate(el, 'abc');
  // Until the day's fetch has been asked for, the link has not taken the focus.
  await vi.waitFor(() => expect((el as unknown as {focusedOccurrenceId: string | null}).focusedOccurrenceId).toBe('abc'));
  return {el, opened, land};
}

test('a link whose page is taken off the document while its day loads does nothing more', async () => {
  const {el, opened, land} = await holdLinkOpen();
  el.remove();
  land();
  await expect(opened).resolves.toBe('moved-on');
});

test('a link whose day loads after the visitor has picked another day leaves them there', async () => {
  window.history.replaceState({}, '', '/?o=abc');
  try {
    const {el, opened, land} = await holdLinkOpen();
    el.date = '2025-01-01';
    land();
    await expect(opened).resolves.toBe('moved-on');
    expect(el.date).toBe('2025-01-01');
  } finally {
    window.history.replaceState({}, '', '/');
  }
});

test('of two sightings opened in turn, the later is shown even when the earlier answers first', async () => {
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;
  occurrenceQuery.single = {data: occurrenceFixture('aaa', '2025-03-10T20:00:00Z'), error: null, gate: null};
  const earlier = hydrate(el, 'aaa');
  let landLater!: () => void;
  occurrenceQuery.single = {data: occurrenceFixture('bbb', '2025-03-11T20:00:00Z'), error: null,
    gate: new Promise<void>(resolve => { landLater = resolve; })};
  const later = hydrate(el, 'bbb');
  await expect(earlier).resolves.toBe('moved-on');
  landLater();
  await expect(later).resolves.toBe('opened');
  expect(el.date).toBe('2025-03-11');
});

test('a sighting looked up while the visitor goes to another day, none selected, leaves them there', async () => {
  const el = document.createElement('salish-sea') as SalishSea;
  document.body.appendChild(el);
  await el.updateComplete;
  let land!: () => void;
  occurrenceQuery.single = {data: occurrenceFixture('abc', '2025-03-10T20:00:00Z'), error: null,
    gate: new Promise<void>(resolve => { land = resolve; })};
  const opened = hydrate(el, 'abc');
  el.date = '2025-01-01';
  land();
  await expect(opened).resolves.toBe('moved-on');
  expect(el.date).toBe('2025-01-01');
});

/** A contributor's own sighting as GET /api/sightings answers (decision 065). */
const ownSighting = (id: string, observedAt: string) => ({
  id, observed_at: observedAt, location: {lon: -123.0, lat: 48.5}, observed_from: null, body: 'Two orcas heading north',
  count: 2, direction: null, url: null, entity_id: 'SSA:0000002', photos: [], contributor_id: 7, updated_at: observedAt,
});
const CONTRIBUTOR = {id: 7, name: 'Contributor', picture: null, editor: false, orcid: null, terms_version: 1};
/** A sighting as the store's read of its day lists it (decision 158). */
const storeRow = (id: string, observedAt: string, over: Partial<ReturnType<typeof ownSighting> & {revision: number}> = {}) =>
  ownOccurrence({...ownSighting(id, observedAt), revision: 1, ...over}, CONTRIBUTOR, undefined);

// Decisions 056 and 158: the day comes from the read-path file, and the map page lays the store's
// sightings of the day over it, because the files trail the store and a save, an edit or a delete
// is to show to everyone within seconds.
test('a signed-out visitor and a signed-in contributor both see the store\'s sightings over the day file, the file from memory', async () => {
  occurrenceQuery.files = true;
  const fromFile = (date: string) => new Response(JSON.stringify([
    occurrenceFixture('from-file', `${date}T20:00:00Z`),
    // Saved here, then deleted or moved to another day since the build.
    occurrenceFixture('stale-native', `${date}T19:00:00Z`, 7),
  ]), {status: 200});
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) =>
    String(url).endsWith('manifest.json') ? new Response(null, {status: 404}) : fromFile(el.date));
  const el = document.createElement('salish-sea') as SalishSea;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    // The manifest has come back (nothing built, here), so the day's file is kept from here on.
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledWith('/read-path/manifest.json'));
    api.day = [storeRow('live-native', `${el.date}T21:00:00Z`)];

    await el.fetchOccurrences(el.date);
    // The file's upstream sighting and the store's, newest first; the file's copy of a sighting
    // the store no longer lists goes.
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-live-native', 'summary-from-file']));

    fetchSpy.mockClear();
    Object.assign(el as unknown as {user: unknown, contributor: unknown}, {user: {id: 'contributor'}, contributor: CONTRIBUTOR});
    api.day = [...api.day, storeRow('just-saved', `${el.date}T22:00:00Z`)];
    await el.fetchOccurrences(el.date);
    await el.updateComplete;
    // The file comes from memory; the store is read every time, and a signed-in tab waits for it.
    expect(fetchSpy).not.toHaveBeenCalledWith(`/read-path/days/${el.date}.json`);
    expect(summaryIds(el)).toEqual(['summary-just-saved', 'summary-live-native', 'summary-from-file']);
  } finally {
    fetchSpy.mockRestore();
  }
});

describe('what is saved by anyone shows on an open page (decision 158)', () => {
  const day = '2025-03-09';
  /** A page on `day`, its file holding `rows`, with the clock's intervals the test's to turn. */
  async function open(rows: () => unknown[], manifest: Record<string, unknown> = {covered_through: '2099-01-01'}) {
    occurrenceQuery.files = true;
    window.history.replaceState({}, '', `/?d=${day}`);
    vi.useFakeTimers({toFake: ['setInterval', 'clearInterval']});
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.endsWith('manifest.json')) return new Response(JSON.stringify({version: 1, snapshot_taken_at: '2025-03-09T00:00:00.000Z', ...manifest}));
      if (u.endsWith(`/days/${day}.json`) && rows().length) return new Response(JSON.stringify(rows()));
      if (u.includes('/read-path/ids/')) return new Response(JSON.stringify({linked: day}));
      return new Response(null, {status: 404});
    });
    const el = document.createElement('salish-sea') as SalishSea;
    el.date = day;
    document.body.appendChild(el);
    await el.updateComplete;
    const poll = async () => { await vi.advanceTimersByTimeAsync(2000); await el.updateComplete; };
    const close = () => { el.remove(); vi.useRealTimers(); fetchSpy.mockRestore(); window.history.replaceState({}, '', '/'); };
    return {el, poll, close};
  }
  const upstream = occurrenceFixture('upstream', `${day}T18:00:00Z`);

  test('a save, an edit and a delete each show within a poll, signed out', async () => {
    const page = await open(() => [upstream]);
    try {
      await vi.waitFor(() => expect(summaryIds(page.el)).toEqual(['summary-upstream']));
      api.day = [storeRow('saved', `${day}T19:00:00Z`)];
      await page.poll();
      expect(summaryIds(page.el)).toEqual(['summary-saved', 'summary-upstream']);
      // Moved to an earlier time.
      api.day = [storeRow('saved', `${day}T17:00:00Z`, {revision: 2})];
      await page.poll();
      expect(summaryIds(page.el)).toEqual(['summary-upstream', 'summary-saved']);
      api.day = [];
      await page.poll();
      expect(summaryIds(page.el)).toEqual(['summary-upstream']);
    } finally {
      page.close();
    }
  });

  test('an answer that changes nothing redraws nothing, and a failed one leaves the list as it was', async () => {
    const page = await open(() => [upstream]);
    try {
      api.day = [storeRow('saved', `${day}T19:00:00Z`)];
      await vi.waitFor(async () => { await page.poll(); expect(summaryIds(page.el)).toEqual(['summary-saved', 'summary-upstream']); });
      const list = (page.el as unknown as {sightings: unknown}).sightings;
      await page.poll();
      expect((page.el as unknown as {sightings: unknown}).sightings).toBe(list);
      api.dayError = new Error('HTTP 502');
      await page.poll();
      expect(summaryIds(page.el)).toEqual(['summary-saved', 'summary-upstream']);
      expect(await toastText(page.el)).toBeNull();
    } finally {
      page.close();
    }
  });

  /**
   * A read is sent by the timer, the visitor acts, the read made after that fails, and only
   * then does the first one answer, with the store as it was before.
   */
  async function actWhileAsking(page: Awaited<ReturnType<typeof open>>, act: () => void, stale: Occurrence[]) {
    let land!: (sightings: Occurrence[]) => void;
    api.dayReads = [() => new Promise<Occurrence[]>(resolve => { land = resolve; })];
    await page.poll();
    api.dayError = new Error('HTTP 502');
    const asked = api.dayAsked.length;
    act();
    await vi.waitFor(() => expect(api.dayAsked.length).toBeGreaterThan(asked));
    land(stale);
    await new Promise(resolve => setTimeout(resolve, 0));
    // Loads the day again, laying whatever answer the page holds over the file.
    await page.el.fetchOccurrences(day);
    await page.el.updateComplete;
  }

  test("an answer to a read sent before the visitor's own save is not taken", async () => {
    const page = await open(() => [upstream]);
    try {
      await vi.waitFor(() => expect(summaryIds(page.el)).toEqual(['summary-upstream']));
      await actWhileAsking(page,
        () => page.el.dispatchEvent(new CustomEvent('sighting-saved', {detail: ownSighting('saved', `${day}T20:00:00Z`)})),
        [storeRow('as-it-was', `${day}T19:00:00Z`)]);
      expect(summaryIds(page.el)).toEqual(['summary-upstream']);
    } finally {
      page.close();
    }
  });

  test("a sighting the visitor deletes doesn't come back with an answer to a read sent before", async () => {
    const row = storeRow('doomed', `${day}T19:00:00Z`);
    api.day = [row];
    const page = await open(() => [upstream]);
    try {
      await vi.waitFor(async () => { await page.poll(); expect(summaryIds(page.el)).toEqual(['summary-doomed', 'summary-upstream']); });
      await actWhileAsking(page,
        () => page.el.dispatchEvent(new CustomEvent('sighting-deleted', {detail: 'doomed'})),
        [row]);
      expect(summaryIds(page.el)).toEqual(['summary-upstream']);
    } finally {
      page.close();
    }
  });

  test('a hidden tab does not ask, and one that comes back asks at once', async () => {
    const page = await open(() => [upstream]);
    try {
      await vi.waitFor(() => expect(summaryIds(page.el)).toEqual(['summary-upstream']));
      Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
      api.dayAsked = [];
      await page.poll();
      expect(api.dayAsked).toEqual([]);
      delete (document as {visibilityState?: unknown}).visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(api.dayAsked).toEqual([day]);
    } finally {
      delete (document as {visibilityState?: unknown}).visibilityState;
      page.close();
    }
  });

  test('a day with no file yet shows what the store has, signed out', async () => {
    api.day = [storeRow('saved', `${day}T19:00:00Z`)];
    const page = await open(() => [], {covered_through: '2025-03-08'});
    try {
      await vi.waitFor(() => expect(summaryIds(page.el)).toEqual(['summary-saved']));
      expect(await toastText(page.el)).toBe("Today's sightings from other sources arrive with the next update; those reported here are shown.");
    } finally {
      page.close();
    }
  });

  test('a day with no file yet, and no answer from the store, fails to load', async () => {
    api.dayError = new Error('HTTP 502');
    const page = await open(() => [], {covered_through: '2025-03-08'});
    try {
      await vi.waitFor(async () => expect(await toastText(page.el)).toBe("Couldn't load sightings. The list may be incomplete."));
    } finally {
      page.close();
    }
  });

  test('a day with no file yet, whose first read of the store failed, shows once a later read answers', async () => {
    api.dayError = new Error('HTTP 502');
    const page = await open(() => [], {covered_through: '2025-03-08'});
    try {
      await vi.waitFor(async () => expect(await toastText(page.el)).toBe("Couldn't load sightings. The list may be incomplete."));
      api.dayError = null;
      api.day = [storeRow('saved', `${day}T19:00:00Z`)];
      await page.poll();
      await vi.waitFor(() => expect(summaryIds(page.el)).toEqual(['summary-saved']));
    } finally {
      page.close();
    }
  });

  test('a sighting opened by its link, outside the region, follows the store: changed, then deleted', async () => {
    // Off Tofino, so the list holds it only as the linked sighting.
    const location = {lon: -126.0, lat: 49.1};
    const filed = {...occurrenceFixture('linked', `${day}T19:00:00Z`, 7), location, revision: 1};
    api.day = [storeRow('linked', `${day}T19:00:00Z`, {location})];
    const page = await open(() => [upstream, filed]);
    const body = () => (page.el as unknown as {sightings: Occurrence[]}).sightings.find(o => o.id === 'linked')?.body;
    try {
      await withScroll(async () => {
        await vi.waitFor(() => expect(summaryIds(page.el)).toEqual(['summary-upstream']));
        expect(await hydrate(page.el, 'linked')).toBe('opened');
        await page.el.updateComplete;
        expect(summaryIds(page.el)).toEqual(['summary-linked', 'summary-upstream']);
        api.day = [storeRow('linked', `${day}T19:00:00Z`, {location, revision: 2, body: 'Now three'})];
        await page.poll();
        expect(body()).toBe('Now three');
        api.day = [];
        await page.poll();
        expect(summaryIds(page.el)).toEqual(['summary-upstream']);
        await new Promise(resolve => setTimeout(resolve, 0));
      });
    } finally {
      page.close();
    }
  });

  describe('each page says how long after a save it showed the sighting (salish-guss)', () => {
    const saves = () => spans.filter(span => span.op === 'ui.save-seen');
    const savedAt = Date.parse(`${day}T19:00:05Z`);
    const observedAt = `${day}T19:00:00Z`;
    // Another contributor's than the signed-in one, CONTRIBUTOR.
    const others = (id: string, over: Parameters<typeof storeRow>[2] = {}) =>
      storeRow(id, observedAt, {contributor_id: 8, revision: savedAt, ...over});
    /** A page that has had the store's first answer for `day`, which holds `first`. */
    async function watching(first: Occurrence[]) {
      api.day = first;
      api.dayNow = savedAt + 1500;
      const page = await open(() => [upstream]);
      await vi.waitFor(() => expect(summaryIds(page.el)).toContain('summary-upstream'));
      await page.poll();
      return page;
    }

    test("another contributor's new sighting, and later its edit, are each one span", async () => {
      const page = await watching([]);
      try {
        api.day = [others('saved')];
        await page.poll();
        expect(summaryIds(page.el)).toEqual(['summary-saved', 'summary-upstream']);
        expect(saves()).toEqual([{name: 'save seen', op: 'ui.save-seen', ended: true, attributes: {
          'save.after_ms': 1500,
          'save.kind': 'new',
          'save.answer_gap_ms': expect.any(Number),
          'save.observed_before_ms': 6500,
        }}]);
        spans.length = 0;
        await page.poll();
        expect(saves()).toEqual([]);
        // A revision a few milliseconds ahead of the store's clock counts as no delay.
        api.day = [others('saved', {revision: savedAt + 1503})];
        await page.poll();
        expect(saves()).toEqual([expect.objectContaining({ended: true, attributes: {
          'save.after_ms': 0, 'save.kind': 'changed', 'save.answer_gap_ms': expect.any(Number),
        }})]);
      } finally {
        page.close();
      }
    });

    test('the first answer for a day sends none, whatever it holds', async () => {
      const page = await watching([others('saved')]);
      try {
        expect(summaryIds(page.el)).toEqual(['summary-saved', 'summary-upstream']);
        expect(saves()).toEqual([]);
      } finally {
        page.close();
      }
    });

    test("the signed-in visitor's own sighting sends none, and another's beside it sends one", async () => {
      api.me = {user_id: 'contributor', contributor: CONTRIBUTOR};
      const page = await watching([]);
      try {
        api.day = [others('theirs'), storeRow('mine', observedAt, {revision: savedAt})];
        await page.poll();
        expect(summaryIds(page.el)).toEqual(expect.arrayContaining(['summary-mine', 'summary-theirs']));
        expect(saves()).toHaveLength(1);
      } finally {
        page.close();
      }
    });

    test("a sighting drawn while an animal's page covers the list is marked covered", async () => {
      const page = await watching([]);
      try {
        Object.assign(page.el as unknown as {subject: unknown}, {subject: {kind: 'individuals', id: '0000002'}});
        await page.el.updateComplete;
        api.day = [others('saved')];
        await page.poll();
        expect(saves()).toEqual([expect.objectContaining({ended: true,
          attributes: expect.objectContaining({'save.covered': true})})]);
        expect(saves()[0]!.attributes).not.toHaveProperty('save.hidden');
      } finally {
        page.close();
      }
    });

    test('a sighting read while the tab is hidden is marked hidden', async () => {
      const page = await watching([]);
      // A hidden tab's timer doesn't ask, but its day is loaded again for a new build.
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      try {
        api.day = [others('saved')];
        await page.el.fetchOccurrences(day);
        await vi.waitFor(() => expect(saves()).toEqual([expect.objectContaining({ended: true,
          attributes: expect.objectContaining({'save.hidden': true})})]));
        expect(saves()[0]!.attributes).not.toHaveProperty('save.covered');
      } finally {
        visibility.mockRestore();
        page.close();
      }
    });

    test('a sighting outside the region shown sends none', async () => {
      const page = await watching([]);
      try {
        // Off Tofino, outside the Salish Sea, the region the map opens on.
        api.day = [others('far', {location: {lon: -126.0, lat: 49.1}}), others('near')];
        await page.poll();
        expect(summaryIds(page.el)).toEqual(['summary-near', 'summary-upstream']);
        expect(saves()).toHaveLength(1);
      } finally {
        page.close();
      }
    });
  });
});

// Decision 022, as amended by 134: a region shows each group with a report inside it, whole. A
// signed-in tab reads the whole day's file and takes the region's groups after laying its own
// sightings over it, since one of theirs may have moved out of the region or into it.
test("a signed-in tab shows the region's groups whole, judged after its own sightings are laid over the file", async () => {
  occurrenceQuery.files = true;
  const at = (id: string, lon: number, segment: string, contributorId: number | null = null) =>
    ({...occurrenceFixture(id, `${el.date}T20:00:00Z`, contributorId), location: {lat: 48.5, lon}, segment});
  // g crosses the San Juans' western edge; h is wholly west of it, the contributor's h-mine too, which
  // they have since moved into the region; k's only report inside is the contributor's k-mine, since moved out.
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) =>
    String(url).endsWith('manifest.json') ? new Response(null, {status: 404}) : new Response(JSON.stringify([
      at('g-in', -123.0, 'g'), at('g-out', -124.5, 'g'), at('h-out', -124.6, 'h'), at('h-mine', -124.65, 'h', 7), at('k-mine', -123.0, 'k', 7), at('k-out', -124.7, 'k'),
    ]), {status: 200}));
  const el = document.createElement('salish-sea') as SalishSea;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    el.region = regionBySlug('san-juans');
    api.day = [
      storeRow('k-mine', `${el.date}T20:00:00Z`, {location: {lon: -124.8, lat: 48.5}}),
      storeRow('h-mine', `${el.date}T20:00:00Z`, {location: {lon: -123.0, lat: 48.5}}),
    ];
    Object.assign(el as unknown as {user: unknown, contributor: unknown}, {user: {id: 'contributor'}, contributor: CONTRIBUTOR});
    await el.fetchOccurrences(el.date);
    await el.updateComplete;
    // h comes whole, with h-out, which a file cut to the region before the overlay would have lost
    expect(summaryIds(el).sort()).toEqual(['summary-g-in', 'summary-g-out', 'summary-h-mine', 'summary-h-out']);
  } finally {
    fetchSpy.mockRestore();
  }
});

test('a sign-in while the day file is on its way shares that request, and shows the file with their own over it', async () => {
  occurrenceQuery.files = true;
  let held: Promise<void> | null = null;
  let dayRequests = 0;
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
    if (String(url).endsWith('manifest.json')) return new Response(null, {status: 404});
    if (!String(url).includes('/read-path/days/')) return new Response(null, {status: 404});
    dayRequests++;
    if (held) await held;
    return new Response(JSON.stringify([occurrenceFixture('from-file', `${el.date}T19:00:00Z`)]));
  });
  const el = document.createElement('salish-sea') as SalishSea;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-from-file']));
    // From a known build with nothing kept.
    forgetKeptFiles();
    await fetchManifest();
    let release!: () => void;
    held = new Promise<void>(resolve => { release = resolve; });
    api.day = [storeRow('live-native', `${el.date}T20:00:00Z`)];
    const before = dayRequests;
    const signedOut = el.fetchOccurrences(el.date);
    api.me = {user_id: 'contributor', contributor: CONTRIBUTOR};
    await el.receiveIdToken('token', 'nonce');
    release();
    await signedOut;
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-live-native', 'summary-from-file']));
    // One request, which the signed-in read shared.
    expect(dayRequests).toBe(before + 1);
  } finally {
    el.remove();
    fetchSpy.mockRestore();
  }
});

test('a day file still in flight when someone signs in does not overwrite their overlaid list', async () => {
  occurrenceQuery.files = true;
  let release!: (r: Response) => void;
  const held = new Promise<Response>(resolve => release = resolve);
  let dayRequests = 0;
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url: RequestInfo | URL) => {
    if (String(url).endsWith('manifest.json')) return Promise.resolve(new Response(null, {status: 404}));
    if (!String(url).includes('/read-path/days/')) return Promise.resolve(new Response(null, {status: 404}));
    // The first day request (signed out) is held open; later ones answer at once.
    return dayRequests++ === 0 ? held : Promise.resolve(new Response(JSON.stringify([])));
  });
  const el = document.createElement('salish-sea') as SalishSea;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    api.day = [storeRow('live-native', `${el.date}T20:00:00Z`)];
    const signedOut = el.fetchOccurrences(el.date);   // the file request, held open
    // A read of the same file would share that request; a new one models a server whose answers differ.
    forgetKeptFiles();

    api.me = {user_id: 'contributor', contributor: CONTRIBUTOR};
    await el.receiveIdToken('token', 'nonce');
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-live-native']));

    release(new Response(JSON.stringify([occurrenceFixture('from-file', `${el.date}T20:00:00Z`)]), {status: 200}));
    await signedOut;
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-live-native']);
  } finally {
    fetchSpy.mockRestore();
  }
});

describe("a contributor's own sighting outside the region (salish-36tc)", () => {
  // Off Tofino: outside the Salish Sea, the region the map opens on.
  const OFF_TOFINO = {lon: -126.0, lat: 49.1};
  const signedIn = async () => {
    const el = await mountWithSightings();
    Object.assign(el as unknown as {user: unknown, contributor: unknown}, {user: {id: 'contributor'}, contributor: CONTRIBUTOR});
    return el;
  };
  const settled = async (el: SalishSea) => { await new Promise(resolve => setTimeout(resolve, 20)); await el.updateComplete; };

  test('one just saved is in the list while it is selected, and leaves with a later reading of the day once it is not', async () => {
    const el = await signedIn();
    const saved = {...ownSighting('saved', `${el.date}T20:00:00Z`), location: OFF_TOFINO};
    api.day = [storeRow('saved', `${el.date}T20:00:00Z`, {location: OFF_TOFINO})];
    // what the form sends, not a finished sighting: it has no taxon
    el.dispatchEvent(new CustomEvent('sighting-saved', {detail: saved}));
    await settled(el);
    expect(summaryIds(el)).toEqual(['summary-saved']);

    el.focusOccurrence(null);
    await el.fetchOccurrences(el.date);
    await el.updateComplete;
    expect(summaryIds(el)).toEqual([]);
  });

  test('"My last observation" shows it, on the day already on screen', async () => {
    const el = await signedIn();
    api.day = [storeRow('last', `${el.date}T20:00:00Z`, {location: OFF_TOFINO})];
    await el.fetchOccurrences(el.date);
    await el.updateComplete;
    expect(summaryIds(el)).toEqual([]);

    el.dispatchEvent(new CustomEvent('focus-occurrence', {detail: {...occurrenceFixture('last', `${el.date}T20:00:00Z`, 7), location: OFF_TOFINO}}));
    await settled(el);
    expect(summaryIds(el)).toEqual(['summary-last']);
  });
});

test('a permalink to a sighting saved since the last build opens it from the API (salish-9uu.5)', async () => {
  occurrenceQuery.files = true;
  const fresh = '01977c2a-b313-77a9-8433-ffccbd56bf57';
  const asked: string[] = [];
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
    const u = String(url);
    asked.push(u);
    // no file holds it yet; the API, which holds what was saved, does
    if (u.includes('/read-path/ids/')) return new Response(JSON.stringify({'maplify:1': '2025-03-09'}));
    if (u.endsWith('/read-path/manifest.json')) return new Response(JSON.stringify({version: 1, covered_through: '2025-03-10'}));
    if (u === `/api/sightings/${fresh}`)
      return new Response(JSON.stringify({occurrence: occurrenceFixture(fresh, '2025-03-10T20:00:00Z', 7)}), {status: 200});
    if (u.includes('/api/sightings/')) return new Response(JSON.stringify({error: 'no such sighting'}), {status: 404});
    if (u.endsWith('/read-path/days/2025-03-10.json')) return new Response(JSON.stringify([]));
    return new Response(null, {status: 404});
  });
  api.day = [storeRow(fresh, '2025-03-10T20:00:00Z')];
  const el = document.createElement('salish-sea') as SalishSea;
  const hydrate = (id: string) =>
    (el as unknown as {hydrateFromOccurrenceId(id: string): Promise<void>}).hydrateFromOccurrenceId(id);
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    const today = el.date;
    Element.prototype.scrollIntoView = () => {};
    await hydrate(fresh).catch(() => {});   // jsdom has no map to centre
    expect(el.date).toBe('2025-03-10');
    expect(asked).toContain(`/api/sightings/${fresh}`);

    // an upstream id no file holds is not asked of the API: it comes with the build or not at all
    asked.length = 0;
    await hydrate('maplify:9');
    expect(asked.some(u => u.includes('/api/sightings/'))).toBe(false);
    // nor is a native id the API has not got an error: the quiet fallback, as ever
    await hydrate('01977c2a-b313-77a9-8433-000000000000');
    expect(el.date).toBe('2025-03-10');
    void today;
  } finally {
    el.remove();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    fetchSpy.mockRestore();
  }
});

// Decision 112: a Maplify sighting is named by its source as well as its id. A link shared
// before then says `maplify:228809`; the build's aliases know which sighting that was, and
// the page rewrites the link so that one shared again carries the current form.
test('a link in the old Maplify form opens the sighting and is rewritten to the current id', async () => {
  occurrenceQuery.files = true;
  const current = 'maplify:whale_alert:228809';
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u.includes('/read-path/ids/')) return new Response(JSON.stringify({[current]: '2025-07-14'}));
    if (u.includes('/read-path/aliases/')) return new Response(JSON.stringify({'maplify:228809': current}));
    if (u.endsWith('/read-path/manifest.json')) return new Response(JSON.stringify({version: 1, covered_through: '2025-07-15'}));
    if (u.endsWith('/read-path/days/2025-07-14.json'))
      return new Response(JSON.stringify([occurrenceFixture(current, '2025-07-14T19:07:00Z')]));
    return new Response(JSON.stringify([]));
  });
  window.history.replaceState({}, '', '/?o=maplify%3A228809');
  const el = document.createElement('salish-sea') as SalishSea;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    Element.prototype.scrollIntoView = () => {};
    expect(await hydrate(el, 'maplify:228809')).toBe('opened');
    expect(el.date).toBe('2025-07-14');
    expect(new URLSearchParams(window.location.search).get('o')).toBe(current);
    // The focused card scrolls itself into view in a later update; let it, while the stub stands.
    await el.updateComplete;
    await new Promise(resolve => setTimeout(resolve, 0));
  } finally {
    el.remove();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    window.history.replaceState({}, '', '/');
    fetchSpy.mockRestore();
  }
});

// Decision 141: a day gone back to in the same build is drawn from memory; after a new build, which
// comes every five minutes, it is checked with the server first and drawn as the server has it.
test('a day gone back to after a new build is checked first, and drawn as the server has it', async () => {
  occurrenceQuery.files = true;
  let takenAt = '2025-03-10T20:00:00.000Z';
  let dayRows = [occurrenceFixture('before', '2025-03-09T20:00:00Z')];
  let check: Promise<void> | null = null;
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u.endsWith('manifest.json'))
      return new Response(JSON.stringify({version: 1, snapshot_taken_at: takenAt, covered_through: '2099-01-01'}));
    if (u.endsWith('/days/2025-03-09.json')) {
      if (check) await check;
      return new Response(JSON.stringify(dayRows));
    }
    return new Response(JSON.stringify([]));
  });
  const el = document.createElement('salish-sea') as SalishSea;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledWith('/read-path/manifest.json'));
    el.date = '2025-03-09';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-before']));
    el.date = '2025-03-08';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual([]));

    // A new build changed the day; the server's answer to the check is held.
    takenAt = '2025-03-10T21:00:00.000Z';
    dayRows = [occurrenceFixture('after', '2025-03-09T20:00:00Z')];
    let answer!: () => void;
    check = new Promise(resolve => { answer = resolve; });
    await fetchManifest();
    el.date = '2025-03-09';
    // The day left stays on screen while the check is out, and the kept copy is never shown.
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(summaryIds(el)).toEqual([]);
    answer();
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-after']));
  } finally {
    el.remove();
    fetchSpy.mockRestore();
  }
});

test('a new build makes a signed-in tab refetch its day too', async () => {
  occurrenceQuery.files = true;
  vi.useFakeTimers({toFake: ['setInterval', 'clearInterval']});
  let takenAt = '2025-03-09T20:00:00.000Z';
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) =>
    String(url).endsWith('manifest.json')
      ? new Response(JSON.stringify({version: 1, snapshot_taken_at: takenAt, covered_through: '2099-01-01'}))
      : new Response(JSON.stringify([occurrenceFixture('from-file', '2025-03-09T20:00:00Z')])));
  const el = document.createElement('salish-sea') as SalishSea;
  const dayFetches = () => fetchSpy.mock.calls.filter(([url]) => String(url).includes('/read-path/days/')).length;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    (el as unknown as {user: unknown}).user = {id: 'contributor'};
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledWith('/read-path/manifest.json'));
    // The day as this build has it, so the count starts after any check of a copy read before it.
    await el.fetchOccurrences(el.date);
    const before = dayFetches();

    takenAt = '2025-03-09T21:00:00.000Z';
    await vi.advanceTimersByTimeAsync(60_000);
    // Upstream sightings reach a contributor only through the files now.
    await vi.waitFor(() => expect(dayFetches()).toBe(before + 1));
  } finally {
    el.remove();
    vi.useRealTimers();
    fetchSpy.mockRestore();
  }
});

test('a new build makes a signed-out tab refetch its day', async () => {
  occurrenceQuery.files = true;
  vi.useFakeTimers({toFake: ['setInterval', 'clearInterval']});
  let takenAt = '2025-03-09T20:00:00.000Z';
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) =>
    String(url).endsWith('manifest.json')
      ? new Response(JSON.stringify({version: 1, snapshot_taken_at: takenAt, covered_through: '2099-01-01'}))
      : new Response(JSON.stringify([occurrenceFixture('from-file', '2025-03-09T20:00:00Z')])));
  const el = document.createElement('salish-sea') as SalishSea;
  // Its own day only: once that is drawn, a signed-out tab reads the days either side as well (decision 141).
  const dayFetches = () => fetchSpy.mock.calls.filter(([url]) => String(url).endsWith(`/read-path/days/${el.date}.json`)).length;
  const calendarFetches = () => fetchSpy.mock.calls.filter(([url]) => String(url).includes('/read-path/calendar/')).length;
  try {
    document.body.appendChild(el);
    await el.updateComplete;
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledWith('/read-path/manifest.json'));
    await vi.waitFor(() => expect(calendarFetches()).toBeGreaterThan(0));
    await vi.waitFor(() => expect(dayFetches()).toBeGreaterThan(0));
    const before = dayFetches();
    const calendarBefore = calendarFetches();

    await vi.advanceTimersByTimeAsync(60_000);   // same snapshot: nothing to do
    expect(dayFetches()).toBe(before);

    expect(calendarFetches()).toBe(calendarBefore);

    takenAt = '2025-03-09T21:00:00.000Z';
    await vi.advanceTimersByTimeAsync(60_000);   // a new build landed
    await vi.waitFor(() => expect(dayFetches()).toBe(before + 1));
    // The calendar's months are fetched again too, so its circles follow the build.
    await vi.waitFor(() => expect(calendarFetches()).toBeGreaterThan(calendarBefore));
  } finally {
    el.remove();
    vi.useRealTimers();
    fetchSpy.mockRestore();
  }
});



/** Focusing a sighting scrolls its card into view, which jsdom doesn't implement. */
async function withScroll(run: () => Promise<void>) {
  Element.prototype.scrollIntoView = () => {};
  try {
    await run();
  } finally {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  }
}

// The sidebar's subject (decision 093, salish-7ds1.1).
test('a subject opened on the page is in the URL, readably, and remembers it was opened here through a map move', async () => {
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  el.shadowRoot!.querySelector('main')!.dispatchEvent(new CustomEvent('open-subject', {bubbles: true, composed: true,
    detail: {kind: 'individuals', id: '0010082'}}));
  await el.updateComplete;
  expect(window.location.search).toContain('s=individuals/0010082');
  expect(el.shadowRoot!.querySelector('obs-panel')!.hidden).toBe(true);
  expect(el.shadowRoot!.querySelector('subject-view')!.hidden).toBe(false);
  // A map move rewrites the URL in place, as this does; the entry must still say the subject
  // was opened here, so the sidebar's Back steps back rather than taking it out of the URL.
  const {setQueryParams} = await import('./salish-sea.ts');
  setQueryParams({x: '1', y: '2', z: '9'}, {replace: true});
  expect((window.history.state as {subjectOpenedHere?: boolean}).subjectOpenedHere).toBe(true);
  expect(window.location.search).toContain('s=individuals/0010082');
});

test('focusing a sighting, from a dot on the map, closes the subject in the same history entry', async () => {
  await withScroll(async () => {
    window.history.replaceState({}, '', '/?d=2024-07-15');
    const sighting = occurrenceFixture('aaa', '2024-07-15T18:23:00Z');
    const el = await mountWithSightings(sighting);
    // A subject in the URL, as a link or the browser's Back would put it there.
    window.history.pushState({}, '', '/?d=2024-07-15&s=individuals/0010082');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('subject-view')!.hidden).toBe(false);
    el.focusOccurrence(sighting);
    await el.updateComplete;
    const params = new URLSearchParams(window.location.search);
    expect(params.get('o')).toBe('aaa');
    expect(params.get('s')).toBeNull();
    expect(el.shadowRoot!.querySelector('obs-panel')!.hidden).toBe(false);
  });
});

test("an address naming a day that hasn't started in Washington shows today; one naming today or a past day shows that day", async () => {
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const el = await mountWithSightings();
  const today = observationToday();
  const shownFor = (d: string) => {
    window.history.pushState({}, '', `/?d=${d}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
    return el.date;
  };
  expect(shownFor('2024-07-16')).toBe('2024-07-16');
  expect(shownFor(today.add({days: 1}).toString())).toBe(today.toString());
  expect(shownFor('2024-07-16')).toBe('2024-07-16');
  expect(shownFor(today.toString())).toBe(today.toString());
});

test('cloning from the sidebar closes the subject in place, and the entry no longer claims one was opened here', async () => {
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const sighting = occurrenceFixture('aaa', '2024-07-15T18:23:00Z');
  const el = await mountWithSightings(sighting);
  el.shadowRoot!.querySelector('main')!.dispatchEvent(new CustomEvent('open-subject', {bubbles: true, composed: true,
    detail: {kind: 'individuals', id: '0010082'}}));
  await el.updateComplete;
  expect((window.history.state as {subjectOpenedHere?: boolean}).subjectOpenedHere).toBe(true);
  el.dispatchEvent(new CustomEvent('clone-sighting', {bubbles: true, composed: true, detail: sighting}));
  await el.updateComplete;
  expect(new URLSearchParams(window.location.search).get('s')).toBeNull();
  expect(window.history.state).toEqual({});
  expect(el.shadowRoot!.querySelector('obs-panel')!.hidden).toBe(false);
});

const openSubjectFrom = async (el: SalishSea, origin: Element, subject = {kind: 'individuals', id: '0010082'}) => {
  origin.dispatchEvent(new CustomEvent('open-subject', {bubbles: true, composed: true, detail: subject}));
  await el.updateComplete;
};

test("the sidebar's Back steps back past a deselected sighting to where the subject was opened, once however often it's pressed", async () => {
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await openSubjectFrom(el, el.shadowRoot!.querySelector('main')!);
  // Clicking empty water deselects, which pushes an entry with the subject still open.
  el.focusOccurrence(null);
  expect((window.history.state as {stepsBack?: number}).stepsBack).toBe(2);
  const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
  const back = el.shadowRoot!.querySelector('subject-view')!.shadowRoot!.querySelector<HTMLButtonElement>('nav.back button');
  el.shadowRoot!.querySelector('subject-view')!.dispatchEvent(new Event('close-subject', {bubbles: true, composed: true}));
  el.shadowRoot!.querySelector('subject-view')!.dispatchEvent(new Event('close-subject', {bubbles: true, composed: true}));
  expect(go.mock.calls).toEqual([[-2]]);
  expect(back).not.toBeNull();
  go.mockRestore();
  window.dispatchEvent(new PopStateEvent('popstate'));
});

test('"Last reported" moves to the day the sighting is found on, and leaves the subject open when it is gone', async () => {
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await openSubjectFrom(el, el.shadowRoot!.querySelector('main')!);
  const view = el.shadowRoot!.querySelector('subject-view')!;

  occurrenceQuery.single = {data: null, error: null, gate: null};
  view.dispatchEvent(new CustomEvent('go-to-occurrence', {bubbles: true, composed: true, detail: {date: '2024-07-15', occurrenceId: 'gone'}}));
  await new Promise(r => setTimeout(r, 0));
  await el.updateComplete;
  expect(new URLSearchParams(window.location.search).get('s')).toBe('individuals/0010082');
  expect(await toastText(el)).toMatch(/no longer on the map/);

  // The link says the 16th; the sighting, edited since the build, is on the 15th.
  occurrenceQuery.single = {data: occurrenceFixture('bbb', '2024-07-15T20:00:00Z'), error: null, gate: null};
  view.dispatchEvent(new CustomEvent('go-to-occurrence', {bubbles: true, composed: true, detail: {date: '2024-07-16', occurrenceId: 'bbb'}}));
  await new Promise(r => setTimeout(r, 0));
  await el.updateComplete;
  const params = new URLSearchParams(window.location.search);
  expect([params.get('d'), params.get('o'), params.get('s')]).toEqual(['2024-07-15', 'bbb', null]);
  occurrenceQuery.single = {data: null, error: null, gate: null};
});

test('"Last reported" says nothing when the visitor goes to another day before the sighting is found', async () => {
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await openSubjectFrom(el, el.shadowRoot!.querySelector('main')!);
  const view = el.shadowRoot!.querySelector('subject-view')!;

  let land!: () => void;
  occurrenceQuery.single = {data: occurrenceFixture('bbb', '2024-07-10T20:00:00Z'), error: null,
    gate: new Promise<void>(resolve => { land = resolve; })};
  view.dispatchEvent(new CustomEvent('go-to-occurrence', {bubbles: true, composed: true, detail: {date: '2024-07-10', occurrenceId: 'bbb'}}));
  el.date = '2024-07-01';
  land();
  await new Promise(r => setTimeout(r, 0));
  await el.updateComplete;
  expect(el.date).toBe('2024-07-01');
  expect(await toastText(el)).toBeNull();
  occurrenceQuery.single = {data: null, error: null, gate: null};
});

test('opening a subject from a link moves focus to its Back button, and closing it returns focus to the link', async () => {
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  const link = document.createElement('a');
  link.href = '/individuals/0010082/T037';
  link.textContent = 'T37';
  el.shadowRoot!.querySelector('obs-panel')!.append(link);
  link.focus();
  await openSubjectFrom(el, link);
  const view = el.shadowRoot!.querySelector('subject-view')!;
  await view.updateComplete;
  await new Promise(r => setTimeout(r, 0));
  expect(view.shadowRoot!.activeElement).toBe(view.shadowRoot!.querySelector('nav.back button'));
  // Closed from a link's entry: the subject leaves the URL in place, and focus goes home.
  window.history.replaceState({}, '', window.location.href);
  view.dispatchEvent(new Event('close-subject', {bubbles: true, composed: true}));
  await el.updateComplete;
  expect(el.shadowRoot!.activeElement ?? document.activeElement).toBe(link);
});

test('closing the subject by focusing a sighting leaves focus where the page put it, not on the opening link', async () => {
  await withScroll(async () => {
    window.history.replaceState({}, '', '/?d=2024-07-15');
    const sighting = occurrenceFixture('aaa', '2024-07-15T18:23:00Z');
    const el = await mountWithSightings(sighting);
    const link = document.createElement('a');
    link.href = '/individuals/0010082/T037';
    el.shadowRoot!.querySelector('obs-panel')!.append(link);
    await openSubjectFrom(el, link);
    const focus = vi.spyOn(link, 'focus');
    el.focusOccurrence(sighting);
    await el.updateComplete;
    expect(focus).not.toHaveBeenCalled();
  });
});

test("a travel segment of three reports is one card in the day's list, opened at the report focused on the map (salish-fwyt.5)", async () => {
  Element.prototype.scrollIntoView = () => {};
  try {
    // Joined into one track: the same species, an hour apart, at the same place.
    const orca = (id: string, at: string) =>
      ({...occurrenceFixture(id, at), taxon: {scientific_name: 'Orcinus orca', species_id: 41521}}) as unknown as Occurrence;
    const el = await mountWithSightings(
      orca('c', '2024-07-15T20:23:00Z'), orca('b', '2024-07-15T19:23:00Z'), orca('a', '2024-07-15T18:23:00Z'),
      occurrenceFixture('lone', '2024-07-15T17:00:00Z'),
    );
    const cards = [...el.shadowRoot!.querySelectorAll('segment-summary')];
    expect(cards).toHaveLength(1);
    // The lone sighting keeps its own card; the three are inside the segment's, closed.
    expect(summaryIds(el)).toEqual(['summary-lone']);
    const inside = () => [...cards[0]!.shadowRoot!.querySelectorAll('obs-summary')].map(n => n.id);
    expect(inside()).toEqual([]);

    el.focusOccurrence(orca('b', '2024-07-15T19:23:00Z'));
    await el.updateComplete;
    await cards[0]!.updateComplete;
    expect(inside()).toEqual(['summary-c', 'summary-b', 'summary-a']);
    expect(cards[0]!.shadowRoot!.querySelector('obs-summary.focused')?.id).toBe('summary-b');
  } finally {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  }
});

test("a track's card focuses the head the map draws, along the day's links (decision 134)", async () => {
  // A bout heard from before a fork until after both branches' last sightings: in time order it would
  // be the track's end and its head; along the links it ends neither branch, and the head is e.
  const orca = (id: string, at: string, over: Partial<Occurrence> = {}) =>
    ({...occurrenceFixture(id, `2024-07-15T${at}:00Z`), taxon: {scientific_name: 'Orcinus orca', species_id: 41521}, segment: 'x', ...over}) as unknown as Occurrence;
  const el = await mountWithSightings(
    orca('x', '18:00', {area_m: 6000, observed_until: '2024-07-15T19:00:00Z', tie: [[-123, 48.5], [-123.01, 48.5]]}), orca('a', '18:05', {follows: 'x'}),
    orca('b', '18:10', {follows: 'a'}), orca('c', '18:20', {follows: 'a'}), orca('d', '18:30', {follows: 'b'}), orca('e', '18:40', {follows: 'c'}),
  );
  const card = el.shadowRoot!.querySelector('segment-summary')!;
  await (card as unknown as {updateComplete: Promise<unknown>}).updateComplete;
  const heads: string[] = [];
  card.addEventListener('focus-occurrence', event => heads.push((event as CustomEvent<Occurrence>).detail.id));
  (card.shadowRoot!.querySelector('a.dot') as HTMLElement).click();
  expect(heads).toEqual(['e']);
});

test('two reports stay two cards', async () => {
  const orca = (id: string, at: string) =>
    ({...occurrenceFixture(id, at), taxon: {scientific_name: 'Orcinus orca', species_id: 41521}}) as unknown as Occurrence;
  const el = await mountWithSightings(orca('b', '2024-07-15T19:23:00Z'), orca('a', '2024-07-15T18:23:00Z'));
  expect(el.shadowRoot!.querySelectorAll('segment-summary')).toHaveLength(0);
  expect(summaryIds(el)).toEqual(['summary-b', 'summary-a']);
});

test('a copy of the page that is never attached asks nothing and reports nothing (SALISHSEA-IO-4X)', async () => {
  // A cloned DOM (an extension's, say) constructs the element without attaching it,
  // so it never renders its map. Asking who is signed in would refetch the day and
  // reach for that map.
  api.me = {user_id: 'u1', contributor: {id: 'c1'}} as typeof api.me;
  document.createElement('salish-sea');
  await new Promise(resolve => setTimeout(resolve));
  expect(captureException).not.toHaveBeenCalled();
});

// Decision 125: a hydrophone's stretches of detections come beside the day, as cards in its list.
const stretchFixture = (): StretchDay => ({
  species: {'SSA:0000901': 'SSA:0000901'},
  stretches: [{
    hydrophone: 'feed_A', species: 'SSA:0000901', started_at: '2024-07-15T18:40:00+00:00', ended_at: '2024-07-15T19:10:00+00:00',
    detections: 2, confirmed: 1, taxa: {'SSA:0000901': {detections: 2, confirmed: 1}}, whale_only: {detections: 0, confirmed: 0},
  }],
  hydrophones: [{id: 'feed_A', slug: 'andrews-bay', name: 'Andrews Bay', location: {lon: -123.17, lat: 48.55}, hearing_range_m: 5000,
    overlaps: [], detections: [[Date.parse('2024-07-15T18:40:00Z') / 1000, 'SSA:0000901', 1, 0], [Date.parse('2024-07-15T19:10:00Z') / 1000, 'SSA:0000901', 0, 0]]}],
});
// The day's cards, without the brief above them.
const listOf = (el: SalishSea) => [...el.shadowRoot!.querySelectorAll('obs-panel > :not(day-brief, now-list)')].map(card => card.tagName.toLowerCase());

test('a stretch is a card in the day\'s list, among the sightings by its last detection', async () => {
  stretchQuery.day = stretchFixture();
  // Sightings at 18:23 and 19:23 UTC; the stretch ends between them, at 19:10.
  const el = await mountWithSightings(occurrenceFixture('bbb', '2024-07-15T19:23:00Z'), occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await vi.waitFor(() => expect(listOf(el)).toEqual(['obs-summary', 'stretch-card', 'obs-summary']));
});

test('the day\'s list and map do not wait for the stretches', async () => {
  let release!: () => void;
  stretchQuery.gate = new Promise<void>(resolve => { release = resolve; });
  stretchQuery.day = stretchFixture();
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  expect(listOf(el)).toEqual(['obs-summary']);
  release();
  await vi.waitFor(() => expect(listOf(el)).toEqual(['stretch-card', 'obs-summary']));
});

test('a day with no stretches reads as none, and says nothing', async () => {
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(listOf(el)).toEqual(['obs-summary']);
  expect(await toastText(el)).toBeNull();
});

test('a stretches file that fails to load is reported, and the day still shows', async () => {
  stretchQuery.error = new Error('/read-path/stretches/2024-07-15.json: HTTP 503');
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await vi.waitFor(async () => expect(await toastText(el)).toBe("Couldn't load what the hydrophones heard. The map may be missing it."));
  expect(listOf(el)).toEqual(['obs-summary']);
});

const pressMark = (el: SalishSea, stretch: StretchDay['stretches'][number]) =>
  el.shadowRoot!.querySelector('obs-map')!.dispatchEvent(new CustomEvent('focus-stretch', {bubbles: true, composed: true, detail: stretch}));
const focusedCard = (el: SalishSea) => el.shadowRoot!.querySelector('stretch-card[focused]');

test('pressing a mark focuses the stretch\'s card in the page only: no address, no history entry', async () => {
  const day = stretchFixture();
  stretchQuery.day = day;
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  window.history.replaceState({}, '', '/?d=2024-07-15');
  const before = [window.location.href, window.history.length];
  pressMark(el, day.stretches[0]!);
  await el.updateComplete;
  expect(focusedCard(el)).not.toBeNull();
  expect([window.location.href, window.history.length]).toEqual(before);
});

test('a sighting, a change of day and a change of region each take the focus from a stretch\'s card', async () => {
  const day = stretchFixture();
  stretchQuery.day = day;
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  pressMark(el, day.stretches[0]!);
  await el.updateComplete;
  el.focusOccurrence(occurrenceFixture('aaa', el.date + 'T18:23:00Z'));
  await el.updateComplete;
  expect(focusedCard(el)).toBeNull();

  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  pressMark(el, day.stretches[0]!);
  await el.updateComplete;
  el.date = '2024-01-01';
  await el.updateComplete;
  expect(focusedCard(el)).toBeNull();
  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  expect(focusedCard(el)).toBeNull();

  pressMark(el, day.stretches[0]!);
  await el.updateComplete;
  el.region = regionBySlug('san-juans');
  await el.updateComplete;
  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  expect(focusedCard(el)).toBeNull();
});

test('a stretch stays focused when a new build reloads the day', async () => {
  const day = stretchFixture();
  stretchQuery.day = day;
  const el = await mountWithSightings();
  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  pressMark(el, day.stretches[0]!);
  await el.updateComplete;
  stretchQuery.day = structuredClone(day);   // a new file, as a poll fetches it
  await (el as unknown as {fetchOccurrences(d: string): Promise<boolean>}).fetchOccurrences(el.date);
  await vi.waitFor(() => expect(focusedCard(el)).not.toBeNull());
});

test('a change of region leaves the old region\'s stretches off the new region\'s list, so a failed load leaves none under it', async () => {
  stretchQuery.day = stretchFixture();
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  stretchQuery.error = new Error('/read-path/stretches/x.json: HTTP 503');
  el.region = regionBySlug('puget-sound');
  await el.updateComplete;
  // The old region's whole list stays until the new region's reports arrive (salish-gnrf.4)...
  el.receiveOccurrences([occurrenceFixture('aaa', '2024-07-15T18:23:00Z')], el.date, el.region.slug);
  await el.updateComplete;
  // ...and the new region's has none of its stretches.
  expect(listOf(el)).not.toContain('stretch-card');
  await vi.waitFor(async () => expect(await toastText(el)).toBe("Couldn't load what the hydrophones heard. The map may be missing it."));
  expect(listOf(el)).not.toContain('stretch-card');
});

test('names loaded for one day are kept when another day\'s names fail to load', async () => {
  stretchQuery.day = stretchFixture();
  stretchQuery.names = {'SSA:0000901': 'Humpback whale'};
  const el = await mountWithSightings();
  const names = () => (el as unknown as {stretchNames: Map<string, {common_name: string}>}).stretchNames;
  await vi.waitFor(() => expect(names().get('SSA:0000901')?.common_name).toBe('Humpback whale'));
  // Another day, whose names do not load: what was known is still known, and still right.
  stretchQuery.namesError = new Error('/read-path/animal-names.json: HTTP 503');
  await (el as unknown as {fetchOccurrences(d: string): Promise<boolean>}).fetchOccurrences(el.date);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(names().get('SSA:0000901')?.common_name).toBe('Humpback whale');
  // And a later day's names are added, not swapped for.
  stretchQuery.namesError = null;
  stretchQuery.names = {'SSA:0000901': 'Humpback whale', 'SSA:0000900': 'Killer whale'};
  await (el as unknown as {fetchOccurrences(d: string): Promise<boolean>}).fetchOccurrences(el.date);
  await vi.waitFor(() => expect(names().size).toBeGreaterThanOrEqual(2));
});

test('pressing a mark while a sighting is open takes the focus from it without adding a history entry', async () => {
  const day = stretchFixture();
  stretchQuery.day = day;
  const el = await mountWithSightings(occurrenceFixture('aaa', '2024-07-15T18:23:00Z'));
  await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
  window.history.replaceState({}, '', '/?o=aaa');
  const entries = window.history.length;
  pressMark(el, day.stretches[0]!);
  await el.updateComplete;
  expect(new URLSearchParams(window.location.search).has('o')).toBe(false);
  expect(window.history.length).toBe(entries);
  expect(focusedCard(el)).not.toBeNull();
});

describe('the day in brief (decision 138)', () => {
  const orca = (id: string, at: string) => occurrenceFixture(id, at);
  const humpback = (id: string, at: string) =>
    ({...occurrenceFixture(id, at), taxon: {scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale'}}) as unknown as Occurrence;
  const brief = (el: SalishSea) => el.shadowRoot!.querySelector('day-brief')!;
  const lineButtons = async (el: SalishSea) => {
    await brief(el).updateComplete;
    return [...brief(el).shadowRoot!.querySelectorAll('li button')] as HTMLButtonElement[];
  };
  const param = (name: string) => new URLSearchParams(window.location.search).get(name);
  const settle = async (el: SalishSea) => { await new Promise(resolve => setTimeout(resolve)); await el.updateComplete; };

  beforeEach(() => window.history.replaceState({}, '', '/'));

  test('pressing a line narrows the list to it, selecting nothing, as one step of history; Back returns to the day', async () => {
    const el = await mountWithSightings(orca('aaa', '2024-07-15T18:23:00Z'), humpback('hhh', '2024-07-15T19:23:00Z'), orca('bbb', '2024-07-15T20:23:00Z'));
    await settle(el);
    const buttons = await lineButtons(el);
    // Two killer whale reports in no segment are two groups; the humpback, not new, is counted below them.
    expect(buttons.map(b => b.querySelector('.what')!.textContent)).toEqual([expect.stringMatching(/^Killer whales/), expect.stringMatching(/^Killer whales/)]);
    expect(brief(el).shadowRoot!.querySelector('.rest')!.textContent).toMatch(/^Also reported: humpback.* \(1 report\)\.$/);

    const before = window.history.length;
    buttons[1]!.click();
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    expect([param('b'), param('o')]).toEqual(['group:aaa', null]);
    expect(window.history.length).toBe(before + 1);
    await brief(el).updateComplete;
    expect(brief(el).shadowRoot!.querySelector('.selected')!.textContent).toMatch(/^Killer whales/);
    // The pressed button is gone, so focus goes to the way back.
    expect(brief(el).shadowRoot!.activeElement?.className).toBe('back');

    const back = new Promise(resolve => window.addEventListener('popstate', resolve, {once: true}));
    (brief(el).shadowRoot!.querySelector('.back') as HTMLButtonElement).click();
    await back;
    await el.updateComplete;
    expect(param('b')).toBeNull();
    expect(summaryIds(el)).toEqual(['summary-aaa', 'summary-hhh', 'summary-bbb']);
  });

  test("today, \"Now\" stands above the brief, a press on it opens the report, and a line of the brief hides it", async () => {
    const at = new Date().toISOString();
    const el = await mountWithSightings();
    const today = observedDate(at).toString();
    el.date = today;
    await settle(el);
    el.receiveOccurrences([orca('aaa', at)], today, el.region.slug);
    await settle(el);
    const nowList = el.shadowRoot!.querySelector('now-list')!;
    await nowList.updateComplete;
    expect(nowList.hidden).toBe(false);
    expect(nowList.nextElementSibling).toBe(brief(el));
    nowList.shadowRoot!.querySelector('button')!.click();
    await el.updateComplete;
    expect(param('o')).toBe('aaa');
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    await nowList.updateComplete;
    expect(nowList.hidden).toBe(true);
  });

  test("each minute the page remakes the \"Now\" lines, asks for the forecasts while visible and shades the map from the same lines", async () => {
    vi.useFakeTimers({toFake: ['setInterval', 'clearInterval', 'Date'], now: new Date('2026-12-22T15:30:00-08:00')});
    try {
      const at = new Date(Date.now() - 14 * 60_000).toISOString();
      const el = await mountWithSightings();
      const setShade = vi.spyOn(el.shadowRoot!.querySelector('obs-map')!, 'setShade');
      forecastQuery.file = {
        version: 1, model: 'made up', grid: {bbox: [-124, 47, -122, 49], cell: [0.01, 0.01], cols: 200, rows: 200}, unit: 0.0001, full: 0.1, holds: 0.95,
        horizons: [0, 90], forecasts: [{key: 'report:aaa', segment: 'aaa', at: Date.parse(at) / 1000,
          moments: [{window: [100, 50, 1, 1], cells: [1000]}, {window: [100, 50, 1, 1], cells: [1000]}]}],
      };
      el.date = '2026-12-22';
      await settle(el);
      el.receiveOccurrences([orca('aaa', at)], '2026-12-22', el.region.slug);
      await settle(el);
      const nowList = el.shadowRoot!.querySelector('now-list')!;
      expect(nowList.shadowRoot!.textContent).toContain('likely still there');
      expect(setShade.mock.lastCall![0]).toMatchObject({width: 3});
      const asked = forecastQuery.asked;
      expect(asked).toBeGreaterThan(0);

      await vi.advanceTimersByTimeAsync(60_000);
      await settle(el);
      await nowList.updateComplete;
      expect(nowList.shadowRoot!.textContent).toContain('may still be there');
      expect(forecastQuery.asked).toBe(asked + 1);

      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(forecastQuery.asked).toBe(asked + 1);
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(forecastQuery.asked).toBe(asked + 2);
      visibility.mockRestore();

      // Past the time the line leaves the list, its shade has gone with it.
      await vi.advanceTimersByTimeAsync(75 * 60_000);
      await settle(el);
      expect(nowList.hidden).toBe(true);
      expect(setShade.mock.lastCall![0]).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("a report outside the line, pressed on the map, widens the list to the day again in the same step", async () => {
    const el = await mountWithSightings(orca('aaa', '2024-07-15T18:23:00Z'), humpback('hhh', '2024-07-15T19:23:00Z'));
    await settle(el);
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    expect(param('b')).toBe('group:aaa');
    el.focusOccurrence(humpback('hhh', '2024-07-15T19:23:00Z'));
    await el.updateComplete;
    expect([param('b'), param('o')]).toEqual([null, 'hhh']);
    expect(summaryIds(el)).toEqual(['summary-aaa', 'summary-hhh']);
  });

  test("selecting a report in the line keeps the line, and the way back still lands on the day it was opened from", async () => {
    const el = await mountWithSightings();
    el.date = '2024-07-15';
    // Let the new day's own fetch land first, or its empty day would replace these reports.
    await settle(el);
    el.receiveOccurrences([orca('aaa', '2024-07-15T18:23:00Z'), humpback('hhh', '2024-07-15T19:23:00Z')], '2024-07-15', el.region.slug);
    await settle(el);
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    el.focusOccurrence(orca('aaa', '2024-07-15T18:23:00Z'));
    await el.updateComplete;
    expect([param('b'), param('o')]).toEqual(['group:aaa', 'aaa']);
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    await brief(el).updateComplete;
    (brief(el).shadowRoot!.querySelector('.back') as HTMLButtonElement).click();
    expect(go.mock.calls).toEqual([[-2]]);
    go.mockRestore();
  });

  test("a line's way back still lands on the day after an animal's page was opened from it and a report in it selected", async () => {
    const el = await mountWithSightings();
    el.date = '2024-07-15';
    await settle(el);
    el.receiveOccurrences([orca('aaa', '2024-07-15T18:23:00Z'), humpback('hhh', '2024-07-15T19:23:00Z')], '2024-07-15', el.region.slug);
    await settle(el);
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    await openSubjectFrom(el, el.shadowRoot!.querySelector('main')!);
    expect(param('s')).not.toBeNull();
    el.focusOccurrence(orca('aaa', '2024-07-15T18:23:00Z'));
    await el.updateComplete;
    expect([param('b'), param('o'), param('s')]).toEqual(['group:aaa', 'aaa', null]);
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    await brief(el).updateComplete;
    (brief(el).shadowRoot!.querySelector('.back') as HTMLButtonElement).click();
    expect(go.mock.calls).toEqual([[-3]]);
    go.mockRestore();
  });

  test('"Last reported" to a report outside the line lets the line go, so the list shows it', async () => {
    window.history.replaceState({}, '', '/?d=2024-07-15');
    const el = await mountWithSightings(orca('aaa', '2024-07-15T18:23:00Z'), humpback('hhh', '2024-07-15T19:23:00Z'));
    await settle(el);
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    await openSubjectFrom(el, el.shadowRoot!.querySelector('main')!);
    occurrenceQuery.single = {data: humpback('hhh', '2024-07-15T19:23:00Z'), error: null, gate: null};
    el.shadowRoot!.querySelector('subject-view')!.dispatchEvent(new CustomEvent('go-to-occurrence',
      {bubbles: true, composed: true, detail: {date: '2024-07-15', occurrenceId: 'hhh'}}));
    await settle(el);
    occurrenceQuery.single = {data: null, error: null, gate: null};
    expect([param('b'), param('o'), param('s')]).toEqual([null, 'hhh', null]);
    expect(summaryIds(el)).toContain('summary-hhh');
  });

  test('"Last reported" to another day leaves the line in the entry it was opened from, for Back', async () => {
    const el = await mountWithSightings();
    el.date = '2024-07-15';
    await settle(el);
    el.receiveOccurrences([orca('aaa', '2024-07-15T18:23:00Z')], '2024-07-15', el.region.slug);
    await settle(el);
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    await openSubjectFrom(el, el.shadowRoot!.querySelector('main')!);
    const origin = window.location.search;
    expect(new URLSearchParams(origin).get('b')).toBe('group:aaa');
    const replace = vi.spyOn(window.history, 'replaceState');
    occurrenceQuery.single = {data: humpback('zzz', '2024-07-20T19:23:00Z'), error: null, gate: null};
    el.shadowRoot!.querySelector('subject-view')!.dispatchEvent(new CustomEvent('go-to-occurrence',
      {bubbles: true, composed: true, detail: {date: '2024-07-20', occurrenceId: 'zzz'}}));
    await settle(el);
    await settle(el);
    occurrenceQuery.single = {data: null, error: null, gate: null};
    // Nothing rewrote the entry the visitor came from, and the new one has no line.
    expect(replace.mock.calls.filter(([, , url]) => !String(url).includes('o=zzz'))).toEqual([]);
    replace.mockRestore();
    expect([param('d'), param('o'), param('b'), param('s')]).toEqual(['2024-07-20', 'zzz', null, null]);
  });

  test('a line opened while "Last reported" is still looking its report up stays open', async () => {
    window.history.replaceState({}, '', '/?d=2024-07-15');
    const el = await mountWithSightings();
    el.date = '2024-07-15';
    await settle(el);
    el.receiveOccurrences([orca('aaa', '2024-07-15T18:23:00Z'), humpback('hhh', '2024-07-15T19:23:00Z')], '2024-07-15', el.region.slug);
    await settle(el);
    await openSubjectFrom(el, el.shadowRoot!.querySelector('main')!);
    let land!: () => void;
    occurrenceQuery.single = {data: humpback('hhh', '2024-07-15T19:23:00Z'), error: null, gate: new Promise<void>(resolve => { land = resolve; })};
    el.shadowRoot!.querySelector('subject-view')!.dispatchEvent(new CustomEvent('go-to-occurrence',
      {bubbles: true, composed: true, detail: {date: '2024-07-15', occurrenceId: 'hhh'}}));
    (el as unknown as {subject: unknown}).subject = null;
    await el.updateComplete;
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    land();
    await settle(el);
    occurrenceQuery.single = {data: null, error: null, gate: null};
    expect(param('b')).toBe('group:aaa');
    expect(summaryIds(el)).toEqual(['summary-aaa']);
  });

  test("while another day's reports load, the day just left keeps its brief and its cards together, and the new day's brief comes with its own reports (salish-gnrf.4)", async () => {
    const el = await mountWithSightings(orca('aaa', '2024-07-15T18:23:00Z'));
    await settle(el);
    expect(await lineButtons(el)).toHaveLength(1);
    occurrenceQuery.gate = new Promise(() => {});   // the 16th's file is on its way
    el.date = '2024-07-16';
    await el.updateComplete;
    // The 15th's brief and card, not a brief drawn from the 15th's reports for the 16th, nor a
    // card left in the place of a brief that went first.
    expect(await lineButtons(el)).toHaveLength(1);
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    el.receiveOccurrences([humpback('hhh', '2024-07-16T19:23:00Z'), humpback('iii', '2024-07-16T20:23:00Z')], el.date, el.region.slug);
    await settle(el);
    expect(summaryIds(el)).not.toContain('summary-aaa');
    expect(brief(el).shadowRoot!.textContent).not.toMatch(/killer whale/i);
  });

  test("a month's brief file that comes late doesn't hold the day back: after a short wait its brief is drawn without reasons", async () => {
    const el = await mountWithSightings(orca('aaa', '2024-07-15T18:23:00Z'));
    await settle(el);
    briefQuery.month = new Promise(() => {});   // August's file never comes
    occurrenceQuery.rows = [orca('bbb', '2024-08-02T18:23:00Z')];
    el.date = '2024-08-02';
    await el.updateComplete;
    // The reports are in; they wait a little for their month's file.
    await new Promise(resolve => setTimeout(resolve));
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']), {timeout: 1000});
    expect(await lineButtons(el)).toHaveLength(1);
  });

  test('a line whose reports are gone from the day is let go quietly', async () => {
    const el = await mountWithSightings(orca('aaa', '2024-07-15T18:23:00Z'), humpback('hhh', '2024-07-15T19:23:00Z'));
    await settle(el);
    (await lineButtons(el))[0]!.click();
    await el.updateComplete;
    el.receiveOccurrences([humpback('hhh', '2024-07-15T19:23:00Z')], el.date, el.region.slug);
    await settle(el);
    expect(param('b')).toBeNull();
    expect(summaryIds(el)).toEqual(['summary-hhh']);
  });

  test("the month file's reasons are shown, and the day's reports wait a little for the file, so the brief draws its lines with them", async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const el = document.createElement('salish-sea') as SalishSea;
    const date = el.date;
    briefQuery.month = gate.then(() => ({
      things: {'SSA:0000901': {kind: 'species', label: 'Humpback whale', under: []}},
      days: {[date]: {reports: {'SSA:0000901': ['hhh']}, gaps: {[el.region.slug]: {'SSA:0000901': 54}}}},
    }));
    occurrenceQuery.rows = [humpback('hhh', `${date}T19:23:00Z`)];
    document.body.appendChild(el);
    await el.updateComplete;
    await new Promise(resolve => setTimeout(resolve));
    await el.updateComplete;
    // Nothing yet: the reports wait a little for their month's file, so the humpback isn't
    // counted in "Also reported", where it would sit without its reason.
    await brief(el).updateComplete;
    expect(brief(el).shadowRoot!.querySelector('section')).toBeNull();
    expect(summaryIds(el)).toEqual([]);
    release();
    await settle(el);
    await settle(el);
    const [line] = await lineButtons(el);
    expect(line!.querySelector('.why')!.textContent).toBe('the first in 54 days');
  });
});

describe("a new day's list slides in from the day's side (salish-gnrf.4)", () => {
  const settle = async (el: SalishSea) => { await new Promise(resolve => setTimeout(resolve)); await el.updateComplete; };
  const brief = (el: SalishSea) => el.shadowRoot!.querySelector('day-brief')!;
  /** The page on the 15th, with one report, and nothing slid yet. */
  async function onThe15th() {
    const el = await mountWithSightings();
    occurrenceQuery.rows = [occurrenceFixture('aaa', '2024-07-15T18:23:00Z')];
    el.date = '2024-07-15';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-aaa']));
    await settle(el);
    slides.length = 0;
    return el;
  }
  /** Holds the next requests for a day's reports open until the returned function is called. */
  function holdReports() {
    let release!: () => void;
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });
    return () => { occurrenceQuery.gate = null; release(); };
  }

  beforeEach(() => window.history.replaceState({}, '', '/'));

  test('a later day slides in from the right once its reports arrive, not when the date changes', async () => {
    const el = await onThe15th();
    const release = holdReports();
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    await settle(el);
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    expect(slides).toEqual([]);
    release();
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    expect(slides).toEqual(['forward']);
  });

  test('an earlier day slides in from the left', async () => {
    const el = await onThe15th();
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-14T18:23:00Z')];
    el.date = '2024-07-14';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    expect(slides).toEqual(['back']);
  });

  test("another region on the same day doesn't slide", async () => {
    const el = await onThe15th();
    el.region = regionBySlug('san-juans');
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-aaa']));
    await settle(el);
    expect(slides).toEqual([]);
  });

  test("a day left and come back to before the other loaded never changed, so it doesn't slide", async () => {
    const el = await onThe15th();
    const release = holdReports();
    el.date = '2024-07-16';
    await el.updateComplete;
    el.date = '2024-07-15';
    await el.updateComplete;
    release();
    await settle(el);
    await settle(el);
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    expect(slides).toEqual([]);
  });

  test("a day whose reports failed to load doesn't leave the last day's list under its date, and doesn't slide in when a retry brings it", async () => {
    stretchQuery.day = stretchFixture();
    const el = await onThe15th();
    await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
    occurrenceQuery.error = new Error('/read-path/days/2024-07-16.json: HTTP 503');
    stretchQuery.day = null;   // the 16th had none, so a detection card left is the 15th's
    el.date = '2024-07-16';
    await vi.waitFor(async () => expect(await toastText(el)).toBe("Couldn't load sightings. The list may be incomplete."));
    await settle(el);
    expect(summaryIds(el)).toEqual([]);
    expect(listOf(el)).not.toContain('stretch-card');
    await brief(el).updateComplete;
    expect(brief(el).shadowRoot!.querySelector('section')).toBeNull();
    occurrenceQuery.error = null;
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    await el.fetchOccurrences(el.date);
    await settle(el);
    expect(summaryIds(el)).toEqual(['summary-bbb']);
    expect(slides).toEqual([]);
  });

  test("a run of presses slides the new day in from the side of the day it replaces, not the day last pressed from", async () => {
    const el = await onThe15th();
    const release = holdReports();
    el.date = '2024-07-16';
    await el.updateComplete;
    el.date = '2024-07-17';
    await el.updateComplete;
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    await el.updateComplete;
    release();
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    expect(slides).toEqual(['forward']);
  });

  test("detections that come ahead of the new day's reports wait for them, and come in with them", async () => {
    const el = await onThe15th();
    const release = holdReports();
    stretchQuery.day = stretchFixture();
    occurrenceQuery.rows = [];   // the 16th has no reports, only the detections
    el.date = '2024-07-16';
    await settle(el);
    await settle(el);
    expect(listOf(el)).not.toContain('stretch-card');
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    release();
    await vi.waitFor(() => expect(listOf(el)).toContain('stretch-card'));
    expect(summaryIds(el)).toEqual([]);
  });

  test("a day changed behind an animal's page doesn't slide when the page is closed", async () => {
    const el = await onThe15th();
    window.history.pushState({}, '', '/?d=2024-07-15&s=individuals/0010082');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await settle(el);
    slides.length = 0;
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    await settle(el);
    await settle(el);
    expect(slides).toEqual([]);
  });

  test("a line of the brief on a day whose reports failed to load is kept for the retry", async () => {
    const el = await onThe15th();
    occurrenceQuery.error = new Error('/read-path/days/2024-08-02.json: HTTP 503');
    window.history.pushState({}, '', '/?d=2024-08-02&b=group:bbb');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await vi.waitFor(async () => expect(await toastText(el)).toBe("Couldn't load sightings. The list may be incomplete."));
    await settle(el);
    expect(new URLSearchParams(window.location.search).get('b')).toBe('group:bbb');
    occurrenceQuery.error = null;
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-08-02T18:23:00Z'), occurrenceFixture('ccc', '2024-08-02T19:23:00Z')];
    await el.fetchOccurrences(el.date);
    await settle(el);
    expect(summaryIds(el)).toEqual(['summary-bbb']);
  });

  test("an older request's reports, held up waiting for their month's brief file, don't replace a newer one's", async () => {
    const el = await onThe15th();
    briefQuery.month = new Promise(() => {});   // the first request's August file never comes
    occurrenceQuery.rows = [occurrenceFixture('old', '2024-08-02T18:23:00Z')];
    el.date = '2024-08-02';
    await settle(el);
    briefQuery.month = Promise.resolve(null);   // the second's comes at once
    occurrenceQuery.rows = [occurrenceFixture('new', '2024-08-02T18:23:00Z')];
    await el.fetchOccurrences(el.date);
    await settle(el);
    expect(summaryIds(el)).toEqual(['summary-new']);
    await new Promise(resolve => setTimeout(resolve, 400));   // past the first one's wait
    await settle(el);
    expect(summaryIds(el)).toEqual(['summary-new']);
  });

  test("a refresh of the day on screen that fails leaves its list", async () => {
    const el = await onThe15th();
    occurrenceQuery.error = new Error('/read-path/days/2024-07-15.json: HTTP 503');
    expect(await el.fetchOccurrences(el.date)).toBe(false);
    await settle(el);
    expect(summaryIds(el)).toEqual(['summary-aaa']);
  });

  test("Back to a line of the brief on a day in another month keeps the day just left whole until the new day's reports are in", async () => {
    const el = await onThe15th();
    const release = holdReports();
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-08-02T18:23:00Z'), occurrenceFixture('ccc', '2024-08-02T19:23:00Z')];
    window.history.pushState({}, '', '/?d=2024-08-02&b=group:bbb');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await settle(el);
    // Not the 15th's cards narrowed by the 2nd's line, which would leave none.
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    release();
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    await brief(el).updateComplete;
    expect(brief(el).shadowRoot!.querySelector('.back')).not.toBeNull();
  });
});

describe("Sentry times how long a change of day keeps the old day's list on screen (salish-pice)", () => {
  const settle = async (el: SalishSea) => { await new Promise(resolve => setTimeout(resolve)); await el.updateComplete; };
  const dayChanges = () => spans.filter(span => span.op === 'ui.day-change');
  async function onThe15th() {
    const el = await mountWithSightings();
    occurrenceQuery.rows = [occurrenceFixture('aaa', '2024-07-15T18:23:00Z')];
    el.date = '2024-07-15';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-aaa']));
    await settle(el);
    spans.length = 0;
    return el;
  }

  beforeEach(() => window.history.replaceState({}, '', '/'));

  test('the first day drawn is no change of day, and is not timed', async () => {
    const el = await mountWithSightings();
    await settle(el);
    expect(dayChanges()).toEqual([]);
  });

  test("a change of day is timed until the drawing that shows the new day's list, with how long its reports took and whether it waited for a month's file", async () => {
    const el = await onThe15th();
    let release!: () => void;
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    await settle(el);
    expect(dayChanges()).toEqual([expect.objectContaining({name: 'day change', ended: false})]);
    occurrenceQuery.gate = null;
    release();
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    const [span] = dayChanges();
    expect(span!.ended).toBe(true);
    expect(span!.attributes).toEqual(expect.objectContaining({'day.outcome': 'shown', 'day.month_wait': 'kept'}));
    expect(span!.attributes['day.reports_ms']).toEqual(expect.any(Number));
  });

  test("a new month's file that doesn't come in time is recorded as a wait that ran out", async () => {
    const el = await onThe15th();
    briefQuery.month = new Promise(() => {});
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-08-02T18:23:00Z')];
    el.date = '2024-08-02';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']), {timeout: 1000});
    expect(dayChanges()[0]!.attributes).toEqual(expect.objectContaining({'day.outcome': 'shown', 'day.month_wait': 'ran_out'}));
  });

  test("a new month's file that comes ahead of the reports, or within the wait, is recorded as such", async () => {
    const el = await onThe15th();
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-08-02T18:23:00Z')];
    el.date = '2024-08-02';   // August's file answers at once, before the reports
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    let release!: (month: null) => void;
    briefQuery.month = new Promise(resolve => { release = resolve; });
    occurrenceQuery.rows = [occurrenceFixture('ccc', '2024-09-02T18:23:00Z')];
    el.date = '2024-09-02';
    await new Promise(resolve => setTimeout(resolve, 50));
    release(null);   // September's comes after the reports, inside the wait
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-ccc']));
    expect(dayChanges().map(span => span.attributes['day.month_wait'])).toEqual(['came_first', 'waited']);
  });

  test("a sighting opened on another day while a change of day loads ends that change as superseded", async () => {
    const el = await onThe15th();
    occurrenceQuery.gate = new Promise(() => {});
    el.date = '2024-07-16';
    await el.updateComplete;
    occurrenceQuery.single = {data: occurrenceFixture('abc', '2024-07-17T18:23:00Z'), error: null, gate: null};
    void hydrate(el, 'abc');
    await vi.waitFor(() => expect(el.date).toBe('2024-07-17'));
    expect(dayChanges().map(span => [span.ended, span.attributes['day.outcome']])).toEqual([[true, 'superseded']]);
  });

  test("an older run's reports, held up for a day pressed again, are dropped, and the newer run's times go on the newer change (salish-7qce)", async () => {
    const el = await onThe15th();
    briefQuery.month = new Promise(() => {});   // August's file never comes, so each run waits
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-08-02T18:23:00Z')];
    el.date = '2024-08-02';   // the first run: its reports arrive and wait
    await new Promise(resolve => setTimeout(resolve, 20));
    let release!: () => void;
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });   // the later runs' reports are held
    el.date = '2024-08-03';
    await el.updateComplete;
    el.date = '2024-08-02';
    // The first run's wait has run out, but another run has started since: it draws nothing.
    await new Promise(resolve => setTimeout(resolve, 400));
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    release();
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']), {timeout: 1000});
    const last = dayChanges().at(-1)!;
    expect(last.attributes['day.outcome']).toBe('shown');
    expect(last.attributes['day.reports_ms']).toBeGreaterThanOrEqual(390);
  });

  test('a tab put in the background and brought back while the new day loads is marked hidden', async () => {
    const el = await onThe15th();
    let release!: () => void;
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });
    el.date = '2024-07-16';
    await el.updateComplete;
    let state: DocumentVisibilityState = 'hidden';
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      state = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      occurrenceQuery.gate = null;
      release();
      await vi.waitFor(() => expect(dayChanges()[0]?.ended).toBe(true));
    } finally {
      visibility.mockRestore();
    }
    expect(dayChanges()[0]!.attributes).toEqual(expect.objectContaining({'day.outcome': 'shown', 'day.hidden': true}));
  });

  test('a change of day in a tab that stays in view is not marked hidden', async () => {
    const el = await onThe15th();
    el.date = '2024-07-16';
    await vi.waitFor(() => expect(dayChanges()[0]?.ended).toBe(true));
    expect(dayChanges()[0]!.attributes).not.toHaveProperty('day.hidden');
  });

  test('a page taken off the document while a change of day loads ends that change', async () => {
    const el = await onThe15th();
    occurrenceQuery.gate = new Promise(() => {});
    el.date = '2024-07-16';
    await el.updateComplete;
    el.remove();
    expect(dayChanges().map(span => [span.ended, span.attributes['day.outcome']])).toEqual([[true, 'superseded']]);
  });

  test('a day whose reports failed to load ends as failed', async () => {
    const el = await onThe15th();
    occurrenceQuery.error = new Error('/read-path/days/2024-07-16.json: HTTP 503');
    el.date = '2024-07-16';
    await vi.waitFor(() => expect(dayChanges()[0]?.ended).toBe(true));
    expect(dayChanges()[0]!.attributes['day.outcome']).toBe('failed');
  });

  test('another day pressed before the first loaded ends the first as superseded; back to the day on screen starts nothing', async () => {
    const el = await onThe15th();
    occurrenceQuery.gate = new Promise(() => {});
    el.date = '2024-07-16';
    await el.updateComplete;
    el.date = '2024-07-17';
    await el.updateComplete;
    el.date = '2024-07-15';
    await settle(el);
    expect(dayChanges().map(span => [span.ended, span.attributes['day.outcome']])).toEqual([[true, 'superseded'], [true, 'superseded']]);
  });
});

// salish-7qce: the day's loading is one @lit/task Task. A run that a newer one, or the page
// leaving, has aborted draws nothing and says nothing, at whichever wait it was in.
describe('the day is loaded by one run at a time (salish-7qce)', () => {
  const pause = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
  async function onThe15th() {
    const el = await mountWithSightings();
    occurrenceQuery.rows = [occurrenceFixture('aaa', '2024-07-15T18:23:00Z')];
    el.date = '2024-07-15';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-aaa']));
    await pause();
    captureException.mockClear();
    return el;
  }

  test('reports that fail after the page has left say nothing and leave the list', async () => {
    const el = await onThe15th();
    let release!: () => void;
    occurrenceQuery.error = new TypeError('Failed to fetch');
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });
    el.date = '2024-07-16';
    const loading = el.fetchOccurrences(el.date);
    el.remove();
    release();
    await expect(loading).resolves.toBe(true);
    await pause();
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-aaa']);
    expect(await toastText(el)).toBeNull();
    expect(captureException).not.toHaveBeenCalled();
  });

  test("reports that arrive while their month's file is awaited, after the page has left, are not drawn", async () => {
    const el = await onThe15th();
    briefQuery.month = new Promise(() => {});   // August's file never comes, so the run waits
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-08-02T18:23:00Z')];
    el.date = '2024-08-02';
    await pause(20);   // the reports are in; the run waits for the month
    el.remove();
    await pause(400);
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-aaa']);
  });

  test('stretches that come after the page has left are not drawn', async () => {
    const el = await onThe15th();
    let release!: () => void;
    stretchQuery.gate = new Promise<void>(resolve => { release = resolve; });
    stretchQuery.day = stretchFixture();
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    el.remove();
    release();
    await pause();
    await el.updateComplete;
    expect(listOf(el)).toEqual(['obs-summary']);
  });

  test('stretches that fail after the page has left are not reported', async () => {
    const el = await onThe15th();
    let release!: () => void;
    stretchQuery.gate = new Promise<void>(resolve => { release = resolve; });
    stretchQuery.error = new TypeError('Failed to fetch');
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
    el.remove();
    release();
    await pause();
    expect(await toastText(el)).toBeNull();
    expect(captureException).not.toHaveBeenCalled();
  });

  test("a day whose reports failed still shows its detections, whether they came first or after", async () => {
    const el = await onThe15th();
    let fail!: () => void;
    occurrenceQuery.error = new Error('/read-path/days/2024-07-16.json: HTTP 503');
    occurrenceQuery.gate = new Promise<void>(resolve => { fail = resolve; });
    stretchQuery.day = stretchFixture();
    el.date = '2024-07-16';
    await pause(20);   // the stretches are in; the reports fail after them
    fail();
    await vi.waitFor(async () => expect(await toastText(el)).toBe("Couldn't load sightings. The list may be incomplete."));
    await el.updateComplete;
    expect(listOf(el)).toEqual(['stretch-card']);

    occurrenceQuery.gate = null;
    let release!: () => void;
    stretchQuery.gate = new Promise<void>(resolve => { release = resolve; });
    el.date = '2024-07-17';
    await vi.waitFor(() => expect(listOf(el)).toEqual([]));
    release();
    await vi.waitFor(() => expect(listOf(el)).toEqual(['stretch-card']));
  });

  test("the day's load is done once its reports are drawn, without waiting for the stretches", async () => {
    const el = await onThe15th();
    stretchQuery.gate = new Promise(() => {});   // the stretches never come
    stretchQuery.day = stretchFixture();
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    await expect(el.fetchOccurrences(el.date)).resolves.toBe(true);
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-bbb']);
  });

  test("a refresh whose reports fail still draws the new stretches that came before them", async () => {
    const el = await onThe15th();
    let fail!: () => void;
    occurrenceQuery.error = new Error('/read-path/days/2024-07-15.json: HTTP 503');
    occurrenceQuery.gate = new Promise<void>(resolve => { fail = resolve; });
    stretchQuery.day = stretchFixture();
    const refresh = el.fetchOccurrences(el.date);
    await pause(20);   // the stretches are in; the reports fail after them
    fail();
    await expect(refresh).resolves.toBe(false);
    await el.updateComplete;
    expect(listOf(el)).toEqual(['stretch-card', 'obs-summary']);
  });

  test("a page put back after it left while a day loaded loads that day, though who is signed in can't be asked", async () => {
    const el = await onThe15th();
    let release!: () => void;
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-16T18:23:00Z')];
    el.date = '2024-07-16';
    el.remove();
    release();
    await pause();
    occurrenceQuery.gate = null;
    api.meError = new TypeError('Failed to fetch');
    document.body.appendChild(el);
    await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-bbb']));
  });

  test('a load asked for while the page is off it starts nothing', async () => {
    const el = await onThe15th();
    el.remove();
    occurrenceQuery.rows = [occurrenceFixture('bbb', '2024-07-15T19:23:00Z')];
    await expect(el.fetchOccurrences(el.date)).resolves.toBe(true);
    await pause();
    await el.updateComplete;
    expect(summaryIds(el)).toEqual(['summary-aaa']);
  });

  test("a day whose reports and stretches both fail keeps a lasting message that says both", async () => {
    const el = await onThe15th();
    let fail!: () => void;
    occurrenceQuery.error = new Error('/read-path/days/2024-07-16.json: HTTP 503');
    stretchQuery.gate = new Promise<void>(resolve => { fail = resolve; });
    stretchQuery.error = new Error('/read-path/stretches/2024-07-16.json: HTTP 503');
    el.date = '2024-07-16';
    await vi.waitFor(async () => expect(await toastText(el)).toBe("Couldn't load sightings. The list may be incomplete."));
    const show = vi.spyOn(el.shadowRoot!.querySelector('error-toast')!, 'show');
    fail();
    await vi.waitFor(() => expect(show).toHaveBeenCalledWith(
      "Couldn't load sightings or what the hydrophones heard. The list may be incomplete.", {persist: true}));
  });

  test("a sighting deleted while the lookup of the contributor's last one is under way isn't named as their last", async () => {
    let release!: () => void;
    api.ownGate = new Promise<void>(resolve => { release = resolve; });
    api.me = {user_id: 'contributor', contributor: CONTRIBUTOR};
    api.own = [ownSighting('just-deleted', '2024-07-15T20:00:00Z')];
    const el = await mountWithSightings();
    el.dispatchEvent(new CustomEvent('sighting-deleted', {detail: 'just-deleted'}));
    release();
    await pause();
    await el.updateComplete;
    expect((el as unknown as {lastOwnOccurrence: unknown}).lastOwnOccurrence).toBeNull();
  });

  test('a load superseded by another resolves with how the newer one went', async () => {
    const el = await onThe15th();
    let release!: () => void;
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });
    const first = el.fetchOccurrences(el.date);
    occurrenceQuery.gate = null;
    occurrenceQuery.error = new Error('/read-path/days/2024-07-15.json: HTTP 503');
    const second = el.fetchOccurrences(el.date);
    release();
    await expect(second).resolves.toBe(false);
    await expect(first).resolves.toBe(false);
  });
});

// salish-aa55: once a new day's list is drawn, while the page is idle, the days either side are
// read into memory, so Previous day and Next day draw at once.
describe('the days either side are read ahead while the page is idle (salish-aa55)', () => {
  const idle = () => new Promise(resolve => setTimeout(resolve, 300));

  test("a day drawn has the days either side read ahead, but not a day after today", async () => {
    const el = await mountWithSightings();
    await idle();
    const today = el.date;
    expect(prefetched).toEqual([Temporal.PlainDate.from(today).subtract({days: 1}).toString()]);
    prefetched.length = 0;
    el.date = '2024-07-15';
    await idle();
    expect(prefetched).toEqual(['2024-07-14', '2024-07-16']);
  });

  test("a day left before the page was idle isn't read around, and a refresh of the day reads nothing ahead", async () => {
    const el = await mountWithSightings();
    await idle();
    prefetched.length = 0;
    el.date = '2024-07-15';
    await new Promise(resolve => setTimeout(resolve));
    // Left for a day still loading when the page is idle.
    let release!: () => void;
    occurrenceQuery.gate = new Promise<void>(resolve => { release = resolve; });
    el.date = '2024-08-02';
    await idle();
    expect(prefetched).toEqual([]);
    release();
    await idle();
    expect(prefetched).toEqual(['2024-08-01', '2024-08-03']);
    occurrenceQuery.gate = null;
    prefetched.length = 0;
    await el.fetchOccurrences(el.date);
    await idle();
    expect(prefetched).toEqual([]);
  });

  test("a day whose reports failed has the days either side read ahead once a retry draws it", async () => {
    const el = await mountWithSightings();
    await idle();
    prefetched.length = 0;
    occurrenceQuery.error = new Error('/read-path/days/2024-07-15.json: HTTP 503');
    el.date = '2024-07-15';
    await idle();
    expect(prefetched).toEqual([]);
    occurrenceQuery.error = null;
    await el.fetchOccurrences(el.date);
    await idle();
    expect(prefetched).toEqual(['2024-07-14', '2024-07-16']);
  });

  test('nothing is read ahead for a signed-in contributor, nor when the browser asks to save data', async () => {
    api.me = {user_id: 'contributor', contributor: CONTRIBUTOR};
    const el = await mountWithSightings();
    el.date = '2024-07-15';
    await idle();
    expect(prefetched).toEqual([]);
    el.remove();

    api.me = null;
    Object.defineProperty(navigator, 'connection', {value: {saveData: true}, configurable: true});
    try {
      const saving = await mountWithSightings();
      saving.date = '2024-07-15';
      await idle();
      expect(prefetched).toEqual([]);
    } finally {
      delete (navigator as {connection?: unknown}).connection;
    }
  });

  test('nothing is read ahead if the visitor signs in, or hides the tab, while the page waits to be idle', async () => {
    const el = await mountWithSightings();
    await idle();
    prefetched.length = 0;
    el.date = '2024-07-15';
    await new Promise(resolve => setTimeout(resolve));
    Object.assign(el as unknown as {user: unknown}, {user: {id: 'contributor'}});
    await idle();
    expect(prefetched).toEqual([]);

    Object.assign(el as unknown as {user: unknown}, {user: undefined});
    el.date = '2024-07-20';
    await new Promise(resolve => setTimeout(resolve));
    Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
    try {
      await idle();
      expect(prefetched).toEqual([]);
    } finally {
      delete (document as {visibilityState?: unknown}).visibilityState;
    }
  });

  test('a step to a day read ahead asks the server for nothing', async () => {
    occurrenceQuery.files = true;
    const asked: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const u = String(url);
      asked.push(u);
      if (u.endsWith('manifest.json')) return new Response(JSON.stringify({version: 1, covered_through: '2024-07-31', snapshot_taken_at: '2024-07-31T12:00:00.000Z'}));
      const day = /days\/(\d{4}-\d{2}-\d{2})\.json$/.exec(u)?.[1];
      if (day) return new Response(JSON.stringify([occurrenceFixture(`on-${day}`, `${day}T18:23:00Z`)]));
      return new Response(null, {status: 404});
    });
    const el = document.createElement('salish-sea') as SalishSea;
    try {
      document.body.appendChild(el);
      await el.updateComplete;
      await vi.waitFor(() => expect(asked).toContain('/read-path/manifest.json'));
      el.date = '2024-07-15';
      await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-on-2024-07-15']));
      await vi.waitFor(() => expect(asked).toContain('/read-path/days/2024-07-16.json'));
      expect(asked).toContain('/read-path/stretches/2024-07-16.json');
      expect(asked).toContain('/read-path/days/2024-07-14.json');
      asked.length = 0;
      el.date = '2024-07-16';
      await vi.waitFor(() => expect(summaryIds(el)).toEqual(['summary-on-2024-07-16']));
      expect(asked.filter(u => u.includes('2024-07-16'))).toEqual([]);
    } finally {
      el.remove();
      fetchSpy.mockRestore();
    }
  });
});
