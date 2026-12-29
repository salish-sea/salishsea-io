// The card renderer reads the read-path build's files (decisions 056, 061), and the write
// API only for a sighting saved here since the last build (salish-9uu.5).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchDayOccurrences, fetchOccurrence, idShard } from './data.ts';

const row = (id: string, location: { lon: number; lat: number } | null = { lon: -123, lat: 48.5 }) => ({
  id, location, observed_at: '2025-06-03T14:32:00Z', count: 2, taxon: { vernacular_name: 'Orca' },
});

type Routes = Record<string, unknown>;

/** Answers each URL from `routes`; anything else is a 404. */
function serve(routes: Routes) {
  return vi.spyOn(global, 'fetch').mockImplementation(async (input: any) => {
    const url = String(input);
    const key = Object.keys(routes).find(k => url.startsWith(k));
    if (key === undefined) return { ok: false, status: 404, json: async () => null } as Response;
    return { ok: true, status: 200, json: async () => routes[key] } as Response;
  });
}

const RP = 'https://salishsea.io/read-path/';
const API = 'https://salishsea.io/api/sightings/';

afterEach(() => vi.restoreAllMocks());

// Generated from src/read-path-shard.ts, which the build and the browser share and this
// bundle cannot import: an edit to either copy must change this table too.
it.each([
  ['abc123', '05'], ['maplify:1', '42'], ['inaturalist:375544838', 'c6'],
  ['0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', '3f'], ['', 'c5'],
])('shards %j into %s, as the build and the browser do', (id, shard) => {
  expect(idShard(id)).toBe(shard);
});

describe('fetchOccurrence', () => {
  it('reads a sighting from the id index and its day file, never the API', async () => {
    const fetchSpy = serve({
      [`${RP}ids/${idShard('maplify:1')}.json`]: { 'maplify:1': '2025-06-03' },
      [`${RP}days/2025-06-03.json`]: [row('maplify:2'), row('maplify:1')],
    });
    expect(await fetchOccurrence('maplify:1')).toMatchObject({ id: 'maplify:1', species: 'Orca', count: 2 });
    expect(fetchSpy.mock.calls.map(([u]) => String(u)).some(u => u.startsWith(API))).toBe(false);
  });

  it('asks the API, for native sightings only, about one no file holds yet', async () => {
    const id = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    const fetchSpy = serve({ [`${RP}ids/`]: {}, [`${API}${id}`]: { occurrence: row(id) } });
    expect(await fetchOccurrence(id)).toMatchObject({ id, species: 'Orca', count: 2 });
    expect(fetchSpy.mock.calls.map(([u]) => String(u))).toContain(`${API}${id}`);
  });

  it('a native id the API has not got either is unknown', async () => {
    serve({ [`${RP}ids/`]: {} });
    expect(await fetchOccurrence('0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b')).toBeNull();
  });

  it('a bare id that is no uuid, which the API refuses, is a miss too, not a failure', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.startsWith(`${RP}ids/`)) return { ok: true, status: 200, json: async () => ({}) } as Response;
      if (url.startsWith(API)) return { ok: false, status: 400, json: async () => ({ error: 'a sighting id is a UUID' }) } as Response;
      throw new Error(`unexpected fetch ${url}`);
    });
    expect(await fetchOccurrence('abc123')).toBeNull();
  });

  it('an upstream id no file holds is unknown, without asking the API', async () => {
    const fetchSpy = serve({ [`${RP}ids/`]: {} });
    expect(await fetchOccurrence('maplify:1')).toBeNull();
    expect(fetchSpy.mock.calls.map(([u]) => String(u)).some(u => u.startsWith(API))).toBe(false);
  });

  // Decision 112: Maplify numbers sightings within a source, so a link written
  // `maplify:228809` is followed only where one source uses the number.
  describe('an old-form Maplify id', () => {
    const current = 'maplify:whale_alert:228809';
    const routes = (aliases: Record<string, string>): Routes => ({
      [`${RP}aliases/${idShard('maplify:228809')}.json`]: aliases,
      [`${RP}ids/${idShard(current)}.json`]: { [current]: '2025-07-14' },
      [`${RP}days/2025-07-14.json`]: [row(current)],
    });

    it('is read through its alias, and the card is for the current id', async () => {
      serve(routes({ 'maplify:228809': current }));
      expect(await fetchOccurrence('maplify:228809')).toMatchObject({ id: current, species: 'Orca' });
    });

    it('with no alias, because two sources use the number, is unknown', async () => {
      const fetchSpy = serve(routes({}));
      expect(await fetchOccurrence('maplify:228809')).toBeNull();
      expect(fetchSpy.mock.calls.map(([u]) => String(u)).some(u => u.startsWith(API))).toBe(false);
    });

    it('with no aliases built, is unknown', async () => {
      serve({ [`${RP}ids/`]: {} });
      expect(await fetchOccurrence('maplify:228809')).toBeNull();
    });

    it('is not looked up for any other form', async () => {
      const fetchSpy = serve(routes({ 'maplify:228809': current }));
      expect(await fetchOccurrence('maplify:wras:228809')).toBeNull();
      expect(fetchSpy.mock.calls.map(([u]) => String(u)).some(u => u.includes('/aliases/'))).toBe(false);
    });
  });

  it('an id naming an inherited property is not in the index', async () => {
    serve({ [`${RP}ids/`]: {} });
    expect(await fetchOccurrence('maplify:constructor')).toBeNull();
  });

  it('a failing read path throws, so the card is a 500 rather than a wrong miss', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 503, json: async () => null } as Response);
    await expect(fetchOccurrence('maplify:1')).rejects.toThrow(/HTTP 503/);
  });
});

describe('fetchDayOccurrences', () => {
  it('the day\'s located sightings, from its file', async () => {
    serve({ [`${RP}days/2025-06-03.json`]: [row('a'), row('b', null), row('c')] });
    expect((await fetchDayOccurrences('2025-06-03')).map(o => o.id)).toEqual(['a', 'c']);
  });

  it('reads the links the build writes, and the leg from the branch a sighting meets (decision 134)', async () => {
    const meetLeg = [[-123.1, 48.5], [-123.05, 48.52], [-123, 48.5]];
    serve({ [`${RP}days/2025-06-03.json`]: [{ ...row('d'), segment: 'a', follows: 'b', meets: 'c', meet_leg: meetLeg }] });
    const [d] = await fetchDayOccurrences('2025-06-03');
    expect(d).toMatchObject({ segment: 'a', follows: 'b', meets: 'c', meetLeg });
  });

  it('a day with no file has no sightings', async () => {
    serve({});
    expect(await fetchDayOccurrences('2025-06-03')).toEqual([]);
  });
});
