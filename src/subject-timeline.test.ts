// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Encounter } from './encounter.ts';
import { setCatalogCodes } from './individual-links.ts';
import { reportsLine, scopeStart, summarizeSpan, type EncounterCard, type SubjectTimeline } from './subject-timeline.ts';

setCatalogCodes({
  designations: [
    {code: 'T065A5', individual: {entity_id: 'SSA:0010197', primary_designation: 'T065A5'}},
    {code: 'T037', individual: {entity_id: 'SSA:0010082', primary_designation: 'T037'}},
  ],
  groups: [
    {kind: 'matriline', designation: 'T065A', entity_id: 'SSA:0002163'},
    {kind: 'matriline', designation: 'T137', entity_id: 'SSA:0002078'},
    {kind: 'ecotype', designation: "Bigg's", entity_id: 'SSA:0000020'},
  ],
});

const OWN = ['/individuals/0010197/T065A5', '/matrilines/0002163/T065As'];
const CODES = (await import('./individual-links.ts'));
const codes = [CODES.catalogCodes()!, CODES.matrilineCodes()!, CODES.populationCodes()!, CODES.podCodes()!] as const;

const encounter = (day: string, more: Partial<Encounter> = {}): Encounter => ({
  day, start: `${day}T18:00:00+00:00`, end: `${day}T20:00:00+00:00`, reports: 3, ids: [`${day}-a`, `${day}-b`], as_self: 2,
  identifiers: [], location: {lon: -122.5, lat: 47.3}, photos: [], channels: [['Orca Network', 3]], ...more,
});

describe('the past 12 months', () => {
  test('begin on the first of the month eleven months before this one, on the Pacific clock', () => {
    expect(scopeStart(Date.parse('2026-10-28T12:00:00Z'))).toBe('2025-11-01');
    // Still 31 October in Seattle.
    expect(scopeStart(Date.parse('2026-11-01T06:00:00Z'))).toBe('2025-11-01');
    expect(scopeStart(Date.parse('2026-11-01T08:00:00Z'))).toBe('2025-12-01');
  });
});

describe("a span's summary", () => {
  test('counts a picture two encounters carry once, the first that carries it (decision 156)', () => {
    const photo = (n: number, href: string) => ({src: `https://example.org/${n}.jpg`, thumb: null, attribution: null, href});
    const s = summarizeSpan([
      encounter('2026-10-25', {photos: [photo(1, 'a')]}),
      encounter('2026-10-24', {photos: [photo(1, 'b'), photo(2, 'b')]}),
    ], {placeOf: () => null, ownPaths: OWN, codes: [...codes]});
    expect(s.photos).toEqual([photo(1, 'a'), photo(2, 'b')]);
  });

  const list = [
    encounter('2026-10-25', {identifiers: [['T65A5', 'T37', 'T137s'], ['T65As', 'T37'], ["Bigg's"]], location: {lon: -122.66, lat: 47.35}}),
    encounter('2026-10-24', {identifiers: [['T65A5', 'T137s?']], location: {lon: -122.5, lat: 48.15}, reports: 2, ids: ['x'], as_self: 0}),
    encounter('2026-10-24', {location: {lon: -122.51, lat: 48.16}, channels: [['SalishSea.io', 1], ['Orca Network', 1]]}),
  ];
  const placeOf = (e: Encounter) => e.location!.lat > 48 ? 'Saratoga Passage' : 'Henderson Bay';
  const s = summarizeSpan(list, {placeOf, ownPaths: OWN, codes: [...codes]});

  test('counts days, not encounters, at each place, and names the two farthest apart', () => {
    expect(s.days).toBe(2);
    expect(s.waters).toEqual([{name: 'Henderson Bay', days: 1}, {name: 'Saratoga Passage', days: 1}]);
    expect(s.farthest).toMatchObject({from: 'Henderson Bay', to: 'Saratoga Passage'});
    expect(s.farthest!.km).toBeGreaterThan(80);
  });

  test('names no range within one place, however far apart its encounters were', () => {
    const one = summarizeSpan(list, {placeOf: () => 'Puget Sound', ownPaths: OWN, codes: [...codes]});
    expect(one.farthest).toBeNull();
  });

  test("counts the encounters naming each other animal, leaving out the subject, its groups and its population", () => {
    expect(s.others.map(({label, encounters, possibly}) => [label, encounters, possibly])).toEqual([
      ['T137s', 2, false], ['T37', 1, false],
    ]);
  });

  test('adds up its reports and its channels', () => {
    expect([s.naming, s.asSelf, s.reports]).toEqual([5, 4, 8]);
    expect(s.channels).toEqual([['Orca Network', 7], ['SalishSea.io', 1]]);
  });
});

describe('the line on how the reports name it', () => {
  test.each([
    [{naming: 86, asSelf: 74, reports: 140}, '86 of 140 reports name T065A5, 12 of them through a group it is in'],
    [{naming: 30, asSelf: 30, reports: 30}, 'All 30 reports name T065A5'],
    [{naming: 10, asSelf: 0, reports: 10}, 'All 10 reports name T065A5, all through a group it is in'],
    [{naming: 1, asSelf: 1, reports: 1}, 'The one report names T065A5'],
    [{naming: 1, asSelf: 0, reports: 4}, '1 of 4 reports names T065A5, through a group it is in'],
    // a report that only possibly names it ("possibly T065A5", decision 054)
    [{naming: 86, asSelf: 74, reports: 140, possibly: 3}, '86 of 140 reports name T065A5, 12 of them through a group it is in, 3 only possibly'],
    [{naming: 3, asSelf: 3, reports: 3, possibly: 3}, 'All 3 reports name T065A5, all of them only possibly'],
    [{naming: 1, asSelf: 1, reports: 4, possibly: 1}, '1 of 4 reports names T065A5, only possibly'],
    [{naming: 2, asSelf: 2, reports: 4, possibly: 2}, '2 of 4 reports name T065A5, both only possibly'],
  ])('%o', (counts, line) => expect(reportsLine('T065A5', counts)).toBe(line));

  // A matriline's reports include its sub-lineages' and members' (salish-fwyt.7).
  test.each([
    [{naming: 86, asSelf: 6, onlyMembers: 30, reports: 140}, '86 of 140 reports name T065s or its members: 6 T065s itself, 50 a sub-lineage, 30 only members'],
    [{naming: 30, asSelf: 30, onlyMembers: 0, reports: 30}, 'All 30 reports name T065s'],
    [{naming: 10, asSelf: 0, onlyMembers: 0, reports: 10}, 'All 10 reports name a sub-lineage of T065s'],
    [{naming: 1, asSelf: 0, onlyMembers: 1, reports: 4}, '1 of 4 reports names only members of T065s'],
    [{naming: 1, asSelf: 0, onlyMembers: 1, reports: 4, possibly: 1}, '1 of 4 reports names only members of T065s, only possibly'],
    [{naming: 12, asSelf: 2, onlyMembers: 10, reports: 12, possibly: 3}, 'All 12 reports name T065s or its members: 2 T065s itself, 10 only members; 3 only possibly'],
  ])('a matriline: %o', (counts, line) => expect(reportsLine('T065s', counts, {matriline: true})).toBe(line));
});

describe('the timeline', () => {
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

  async function mount(scope: 'year' | 'all') {
    // No day files or place lists: the cards say they couldn't load, the rows name no place.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', {status: 500})));
    const timeline = document.createElement('subject-timeline') as SubjectTimeline;
    timeline.encounters = [
      encounter('2026-10-25'), encounter('2026-10-03'), encounter('2026-07-14'),
      encounter('2026-01-05'), encounter('2025-10-30'), encounter('2023-06-01'),
    ];
    timeline.designation = 'T065A5';
    timeline.ownPaths = OWN;
    timeline.scope = scope;
    timeline.now = Date.parse('2026-10-28T12:00:00Z');
    document.body.appendChild(timeline);
    await timeline.updateComplete;
    return timeline.shadowRoot!;
  }

  const titles = (root: ShadowRoot) => [...root.querySelectorAll('article.span > header h3')]
    .filter(h => !h.closest('details')).map(h => h.textContent);

  test('lists the past 12 months a card each, newest first and the newest open, with the gaps between', async () => {
    const root = await mount('year');
    expect(titles(root)).toEqual(['October 2026', 'July 2026', 'January 2026']);
    expect([...root.querySelectorAll('article.span > details')].map(d => (d as HTMLDetailsElement).open)).toEqual([true, false, false]);
    expect([...root.querySelectorAll('.gap')].map(g => g.textContent)).toEqual([
      'No reports in August 2026 to September 2026', 'No reports in February 2026 to June 2026',
    ]);
    expect(root.querySelector('.notable')?.textContent).toBe('First report in 81 days');
  });

  test('marks the first report of a year', async () => {
    const root = await mount('year');
    const january = [...root.querySelectorAll('article.span')].find(a => a.querySelector('h3')?.textContent === 'January 2026')!;
    expect(january.querySelector('.notable')?.textContent).toBe('First report of 2026: Mon, Jan 5, after 67 days without one');
  });

  test('adds a card per earlier year under All time', async () => {
    const root = await mount('all');
    expect(titles(root)).toEqual(['October 2026', 'July 2026', 'January 2026', '2025', '2023']);
  });

  test("shows an encounter's first photo on its line, with how many when there are more, and no time of day", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', {status: 500})));
    const timeline = document.createElement('subject-timeline') as SubjectTimeline;
    const photo = (n: number) => ({src: `https://example.org/${n}.jpg`, thumb: null, attribution: null, href: 'https://example.org/'});
    timeline.encounters = [encounter('2026-10-25', {photos: [photo(1), photo(2), photo(3)]}), encounter('2026-10-24')];
    timeline.now = Date.parse('2026-10-28T12:00:00Z');
    document.body.appendChild(timeline);
    await timeline.updateComplete;
    const [withPhotos, without] = [...timeline.shadowRoot!.querySelectorAll('details.encounter > summary')];
    expect(withPhotos!.querySelector('img')?.getAttribute('src')).toBe('https://example.org/1.jpg');
    expect(withPhotos!.querySelector('.count')?.textContent).toBe('3');
    expect(without!.querySelector('.photo')).toBeNull();
    expect(withPhotos!.querySelector('time')).toBeNull();
  });

  test("opens an encounter's line to its card", async () => {
    const root = await mount('year');
    const line = root.querySelector<HTMLDetailsElement>('details.encounter')!;
    const card = line.querySelector('encounter-card')!;
    expect(card.lazy).toBe(true);
    line.open = true;
    line.dispatchEvent(new Event('toggle'));
    await card.updateComplete;
    expect(card.lazy).toBe(false);
  });
});

describe("an encounter's card", () => {
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

  // A day's file holding one report, whose id is the day's.
  const dayFile = (day: string) => [{
    id: day, observed_at: `${day}T19:00:00+00:00`, body: day, count: 1, identifiers: [], photos: [], url: null,
    location: {lon: -122.5, lat: 47.3}, taxon: {scientific_name: 'Orcinus orca rectipinnus'}, provider_slug: 'maplify',
    collection: 'Orca Network', vitality: null, direction: null, confirmation: 'confirmed',
  }];

  test('shows the reports of the encounter it now holds, when reused for another', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const day = /days\/(.*)\.json/.exec(url)?.[1];
      return day ? Response.json(dayFile(day)) : new Response('', {status: 404});
    }));
    const card = document.createElement('encounter-card') as EncounterCard;
    card.encounter = encounter('2026-10-03', {ids: ['2026-10-03']});
    document.body.appendChild(card);
    await vi.waitFor(() => expect(card.shadowRoot!.querySelector('obs-summary')).not.toBeNull());
    card.encounter = encounter('2026-10-25', {ids: ['2026-10-25']});
    const shown = () => (card.shadowRoot!.querySelector('obs-summary') as unknown as {sighting?: {id: string}} | null)?.sighting?.id;
    await vi.waitFor(() => expect(shown()).toBe('2026-10-25'));
  });

  test("focuses the head the map draws, along the day's links (decision 134)", async () => {
    // A bout heard from before a fork until after both branches' last sightings: in time order it would
    // be the track's end and its head; along the links it ends neither branch, and the head is e.
    const day = '2026-09-14';
    const report = (id: string, minutes: number, more: Record<string, unknown> = {}) => ({
      ...dayFile(day)[0], id, observed_at: new Date(Date.parse(`${day}T19:00:00Z`) + minutes * 60_000).toISOString(), segment: 'x', ...more,
    });
    const rows = [report('x', 0, {area_m: 6000, observed_until: `${day}T20:00:00Z`, tie: [[-122.5, 47.3], [-122.51, 47.3]]}), report('a', 5, {follows: 'x'}), report('b', 10, {follows: 'a'}),
      report('c', 20, {follows: 'a'}), report('d', 30, {follows: 'b'}), report('e', 40, {follows: 'c'})];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes(`days/${day}.json`) ? Response.json(rows) : new Response('', {status: 404})));
    const card = document.createElement('encounter-card') as EncounterCard;
    card.encounter = encounter(day, {ids: ['a']});
    document.body.appendChild(card);
    await vi.waitFor(() => expect(card.shadowRoot!.querySelector('segment-summary')).not.toBeNull());
    const summary = card.shadowRoot!.querySelector('segment-summary')!;
    await (summary as unknown as {updateComplete: Promise<unknown>}).updateComplete;
    const heads: string[] = [];
    summary.addEventListener('focus-occurrence', event => heads.push((event as CustomEvent<{id: string}>).detail.id));
    (summary.shadowRoot!.querySelector('a.dot') as HTMLElement).click();
    expect(heads).toEqual(['e']);
  });
});
