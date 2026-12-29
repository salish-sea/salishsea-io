import { afterEach, describe, expect, test, vi } from 'vitest';

import { fetchPublicSighting, overlayOwn, ownOccurrence, signedInDay, sightingBody, type OwnSighting } from './write-api.ts';
import type { UpsertObservationArgs } from './types.ts';
import { daySegments } from './segments.ts';
import type { Occurrence } from './types.ts';
import { parseSighting } from '../api/sightings.ts';

const sighting = (over: Partial<OwnSighting> = {}): OwnSighting => ({
  id: '01977c2a-b313-77a9-8433-ffccbd56bf57', observed_at: '2026-10-05T17:00:00.000000Z',
  location: {lon: -123.1, lat: 48.5}, observed_from: null, body: 'J35 and J47 heading north', count: 3,
  direction: 'north', url: null, entity_id: 'SSA:0000002', photos: [{src: 'https://salishsea.io/media/7/x/a.jpg', license: 'cc-by'}],
  contributor_id: 7, updated_at: '2026-10-05T17:01:00.000000Z', ...over,
});

describe("a contributor's own sighting, before a build has it", () => {
  test("shaped as the map's occurrence: names from the published names, identifiers as the form finds them", () => {
    const names = new Map([['SSA:0000002', {common_name: null, taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca ater'}]]);
    const o = ownOccurrence(sighting(), {name: 'Ann'}, names);
    expect(o).toMatchObject({
      id: sighting().id, attribution: 'Ann on SalishSea.io', observer: 'Ann', contributor_id: 7,
      observed_at_ms: Date.parse('2026-10-05T17:00:00Z'),
      taxon: {entity_id: 'SSA:0000002', scientific_name: 'Orcinus orca ater', vernacular_name: 'Killer whale'},
      photos: [{src: 'https://salishsea.io/media/7/x/a.jpg', license: 'cc-by', thumb: null}],
    });
    expect(o.identifiers).toEqual(expect.arrayContaining(['J35', 'J47']));
    expect(ownOccurrence(sighting(), {name: 'Ann'}, undefined).taxon).toMatchObject({scientific_name: null, entity_id: 'SSA:0000002'});
  });

  test("the overlay replaces every file row of theirs, keeps everyone else's, newest first", () => {
    const row = (id: string, contributor_id: number | null, observed_at: string) => ({id, contributor_id, observed_at});
    const file = [row('mine-old', 7, '2026-10-05T18:00:00Z'), row('theirs', 8, '2026-10-05T17:30:00Z'), row('inat', null, '2026-10-05T16:00:00Z')];
    const own = [row('mine-new', 7, '2026-10-05T17:45:00Z')];
    expect(overlayOwn(file, own, 7).map(r => r.id)).toEqual(['mine-new', 'theirs', 'inat']);
  });
});

describe("a published sighting of the contributor's, overlaid live", () => {
  test('the live copy keeps the segment the file gave it; a new one has none', () => {
    const row = (id: string, observed_at: string, segment?: string) => ({id, contributor_id: 7, observed_at, ...(segment ? {segment} : {})});
    const file = [row('published', '2026-10-05T18:00:00Z', 'oldest')];
    const own = [row('published', '2026-10-05T18:00:00Z'), row('new', '2026-10-05T19:00:00Z')];
    expect(overlayOwn(file, own, 7)).toEqual([row('new', '2026-10-05T19:00:00Z'), row('published', '2026-10-05T18:00:00Z', 'oldest')]);
  });

  test('and the links the file gave it (decision 134), so its track still draws to it', () => {
    const filed = {id: 'published', contributor_id: 7, observed_at: '2026-10-05T18:00:00Z', segment: 'oldest', follows: 'oldest', meets: 'other'};
    const live = {id: 'published', contributor_id: 7, observed_at: '2026-10-05T18:00:00Z'};
    expect(overlayOwn([filed], [live], 7)).toEqual([filed]);
  });
});

describe("a deleted sighting of the contributor's closes the gap in its track (salish-2rki.15)", () => {
  const row = (id: string, contributor_id: number | null, follows?: string, meets?: string) =>
    ({id, contributor_id, observed_at: '2026-10-05T18:00:00Z', segment: 's', ...(follows && {follows}), ...(meets && {meets})});
  const links = (rows: {id: string, follows?: string, meets?: string}[]) => Object.fromEntries(rows.map(r => [r.id, [r.follows, r.meets]]));

  test('the report that followed it follows what it followed, in the middle of a branch', () => {
    const file = [row('a', 8), row('b', 7, 'a'), row('c', 8, 'b'), row('d', 8, 'c')];
    expect(links(overlayOwn(file, [], 7))).toEqual({a: [undefined, undefined], c: ['a', undefined], d: ['c', undefined]});
  });

  test("at a branch's start, the report that followed it begins a line", () => {
    const file = [row('b', 7), row('c', 8, 'b'), row('d', 8, 'b')];
    expect(links(overlayOwn(file, [], 7))).toEqual({c: [undefined, undefined], d: [undefined, undefined]});
  });

  test('a meet is carried over too, and two deleted in a row are both passed', () => {
    const file = [row('a', 8), row('x', 8), row('b', 7, 'a'), row('c', 7, 'b', 'x'), row('d', 8, 'c', 'c'), row('e', 8, 'b', 'b')];
    expect(links(overlayOwn(file, [], 7))).toEqual({a: [undefined, undefined], x: [undefined, undefined], d: ['a', 'x'], e: ['a', undefined]});
  });

  test("a link to a report the region left out is not touched: it is not a deleted report of theirs", () => {
    const file = [row('c', 8, 'out'), row('mine', 7, 'out')];
    expect(links(overlayOwn(file, [row('mine', 7)], 7))).toEqual({c: ['out', undefined], mine: ['out', undefined]});
  });

  test('a sighting they still have is not deleted', () => {
    const file = [row('b', 7), row('c', 8, 'b')];
    expect(links(overlayOwn(file, [row('b', 7)], 7))).toEqual({b: [undefined, undefined], c: ['b', undefined]});
  });
});

describe("a contributor's own sighting joins a group before the build has it (salish-2rki.15)", () => {
  const names = new Map([['SSA:0000010', {common_name: 'Southern Resident killer whale', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca ater', species_id: 41521}]]);
  const published = (id: string, minutes: number, lon: number): Occurrence => ({
    ...ownOccurrence(sighting({id, observed_at: new Date(Date.parse('2026-12-07T18:00:00Z') + minutes * 60_000).toISOString(), location: {lon, lat: 48.5}, entity_id: 'SSA:0000010'}), {name: 'Ann'}, names),
    contributor_id: null, segment: 'a'} as Occurrence);

  test('its species is the one the build gives a report of the same entity; unknown stays null', () => {
    expect(ownOccurrence(sighting({entity_id: 'SSA:0000010'}), {name: 'Ann'}, names).taxon.species_id).toBe(41521);
    expect(ownOccurrence(sighting({entity_id: 'SSA:0000010'}), {name: 'Ann'}, new Map()).taxon.species_id).toBeNull();
    expect(ownOccurrence(sighting({entity_id: 'SSA:0000010'}), {name: 'Ann'}, undefined).taxon.species_id).toBeNull();
  });

  test("near a group's newest report, it joins that group's segment", () => {
    const own = ownOccurrence(sighting({id: 'own', observed_at: '2026-12-07T18:40:00Z', location: {lon: -123.02, lat: 48.5}, entity_id: 'SSA:0000010'}), {name: 'Ann'}, names);
    const segments = daySegments([published('p1', 0, -123.0), published('p2', 20, -123.01), own]);
    expect(segments.map(s => s.occurrences.map(o => o.id))).toEqual([['p1', 'p2', 'own']]);
  });

  test('without the species it starts a group of its own, as it did before', () => {
    const own = ownOccurrence(sighting({id: 'own', observed_at: '2026-12-07T18:40:00Z', location: {lon: -123.02, lat: 48.5}, entity_id: 'SSA:0000010'}), {name: 'Ann'}, undefined);
    expect(daySegments([published('p1', 0, -123.0), published('p2', 20, -123.01), own]).length).toBe(2);
  });
});

describe("the day a signed-in tab shows: the overlay, then the region's groups (decision 022, as amended)", () => {
  // The region is the box from 0 to 1 in each direction.
  const box: [number, number, number, number] = [0, 0, 1, 1];
  const row = (id: string, contributor_id: number | null, lon: number, segment?: string) =>
    ({id, contributor_id, observed_at: '2026-10-05T18:00:00Z', location: {lon, lat: 0.5}, ...(segment && {segment})});
  // g has a report inside the box and one outside it; h is wholly outside; k's only report inside is the contributor's.
  const file = [row('g-in', 8, 0.5, 'g'), row('g-out', 8, 2, 'g'), row('h-out', 8, 3, 'h'), row('k-mine', 7, 0.5, 'k'), row('k-out', 8, 2, 'k')];
  const ids = (rows: {id: string}[]) => rows.map(r => r.id).sort();

  test('each group with a report inside the box, whole, and no group without one', () => {
    expect(ids(signedInDay(file, [row('k-mine', 7, 0.5)], 7, box))).toEqual(['g-in', 'g-out', 'k-mine', 'k-out']);
  });

  test("an own sighting moved out of the box takes its group with it, where it was the group's only report inside", () => {
    expect(ids(signedInDay(file, [row('k-mine', 7, 2.5)], 7, box))).toEqual(['g-in', 'g-out']);
  });

  test('an own sighting moved into the box brings its whole group, and a new one is judged by its own place', () => {
    const filedOut = [...file, row('h-mine', 7, 3, 'h')];
    expect(ids(signedInDay(filedOut, [row('k-mine', 7, 2.5), row('h-mine', 7, 0.5)], 7, box))).toEqual(['g-in', 'g-out', 'h-mine', 'h-out']);
    expect(ids(signedInDay(file, [row('k-mine', 7, 0.5), row('new-in', 7, 0.5), row('new-out', 7, 3)], 7, box)))
      .toEqual(['g-in', 'g-out', 'k-mine', 'k-out', 'new-in']);
  });

  test("the contributor's selected sighting is shown wherever it is, with its group; anyone else's is not", () => {
    const own = [row('k-mine', 7, 2.5), row('new-out', 7, 3)];
    expect(ids(signedInDay(file, own, 7, box, 'new-out'))).toEqual(['g-in', 'g-out', 'new-out']);
    expect(ids(signedInDay(file, own, 7, box, 'k-mine'))).toEqual(['g-in', 'g-out', 'k-mine', 'k-out']);
    expect(ids(signedInDay(file, own, 7, box, 'h-out'))).toEqual(['g-in', 'g-out']);
  });

  test("without their own sightings, the file's groups; with no region, the whole day", () => {
    expect(ids(signedInDay(file, null, 7, box))).toEqual(['g-in', 'g-out', 'k-mine', 'k-out']);
    expect(ids(signedInDay(file, [row('k-mine', 7, 2.5)], 7, null))).toEqual(['g-in', 'g-out', 'h-out', 'k-mine', 'k-out']);
  });
});

describe('a save, as the API is sent it', () => {
  test("a photo goes as its URL and license, never the form's thumbnail, so a save stays small", () => {
    const thumb = `data:image/jpeg;base64,${'A'.repeat(500_000)}`;
    const args = {
      id: 'x', body: 'b', count: 1, direction: null, observed_at: '2026-10-05T17:00:00Z', observed_from: null,
      location: {lon: -123, lat: 48.5}, accuracy: null, entity_id: 'SSA:0000900', url: '',
      photos: [{src: 'https://salishsea.io/media/7/x/a.jpg', license: 'cc-by', thumb, attribution: null, mimetype: null}],
    } as unknown as UpsertObservationArgs;
    const sent = sightingBody(args);
    expect(sent.photos).toEqual([{src: 'https://salishsea.io/media/7/x/a.jpg', license: 'cc-by'}]);
    expect(JSON.stringify(sent).length).toBeLessThan(1000);
  });
  test('every field the API reads is sent, the accuracy among them: it went missing between the form and the API (#742)', () => {
    const args: UpsertObservationArgs = {
      id: '01a15be7-4af5-737d-a45e-ce1d74cf7e31', body: '[WSSJI] SRKW', count: 27, direction: 'northeast',
      observed_at: '2026-10-20T19:00:00Z', observed_from: null, location: {lon: -123.2879, lat: 48.4029},
      accuracy: 1200, entity_id: 'SSA:0000003', url: '', photos: [],
    };
    const body = sightingBody(args);
    expect(Object.keys(body).sort()).toEqual(
      ['accuracy', 'body', 'count', 'direction', 'entity_id', 'location', 'observed_at', 'observed_from', 'photos', 'url']);
    // Through the API's own parser, as a save is read on the other side: a radius arrives
    // as the radius, and a cleared one as null, never as a key the API would take as
    // "unchanged" (api/sightings.ts, saveSighting).
    expect(parseSighting(body).accuracy).toBe(1200);
    expect(parseSighting(sightingBody({...args, accuracy: null})).accuracy).toBeNull();
  });
});

describe('fetchPublicSighting (salish-9uu.5)', () => {
  afterEach(() => vi.restoreAllMocks());

  test('the occurrence the API answers; null for a 404; any other failure throws', async () => {
    const id = '01977c2a-b313-77a9-8433-ffccbd56bf57';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({occurrence: {id, count: 3}}), {status: 200}));
    expect(await fetchPublicSighting(id)).toMatchObject({id, count: 3});
    expect(String(fetchSpy.mock.calls[0]![0])).toBe(`/api/sightings/${id}`);
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({error: 'no such sighting'}), {status: 404}));
    expect(await fetchPublicSighting(id)).toBeNull();
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({error: 'a sighting id is a UUID'}), {status: 400}));
    expect(await fetchPublicSighting('abc')).toBeNull();
    fetchSpy.mockResolvedValueOnce(new Response('', {status: 503}));
    await expect(fetchPublicSighting(id)).rejects.toThrow(/503/);
  });
});
