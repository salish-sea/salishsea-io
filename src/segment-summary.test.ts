// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import { setCatalogCodes } from './individual-links.ts';
import type { Subject } from './subject.ts';
import type { Occurrence } from './types.ts';
import './segment-summary.ts';
import { behaviourSpells, type SegmentSummary } from './segment-summary.ts';
import { dayLinks, headOf } from './segments.ts';

setCatalogCodes({
  designations: [{ code: 'T065A5', individual: { entity_id: 'SSA:0010197', primary_designation: 'T065A5' } }],
  groups: [],
});

const report = (id: string, minutes: number, body: string | null, identifiers: string[] = []) => ({
  id, body, identifiers, count: 1, photos: [], provider_slug: 'maplify', collection: 'Orca Network', direction: null,
  location: {lat: 48.5 + minutes / 1000, lon: -123},
  observed_at: new Date(Date.parse('2026-10-20T19:00:00Z') + minutes * 60_000).toISOString(),
  observed_at_ms: Date.parse('2026-10-20T19:00:00Z') + minutes * 60_000,
  taxon: {scientific_name: 'Orcinus orca', species_id: 41521},
}) as unknown as Occurrence;

async function mount(sightings: Occurrence[]) {
  const card = document.createElement('segment-summary') as SegmentSummary;
  card.sightings = sightings;
  document.body.appendChild(card);
  await card.updateComplete;
  return card;
}

afterEach(() => { document.body.innerHTML = ''; });

test("a chip on a segment's card opens the animal in the sidebar, as a sighting card's does", async () => {
  const card = await mount([report('a', 0, 'Biggs', ['T065A5']), report('b', 30, 'Biggs'), report('c', 60, 'Biggs T65A5 westbound', ['T065A5'])]);
  const opened: Subject[] = [];
  document.addEventListener('open-subject', e => opened.push((e as CustomEvent<Subject>).detail), {once: true});
  const chip = card.shadowRoot!.querySelector<HTMLAnchorElement>('ul.animals a')!;
  expect(chip.textContent).toBe('T065A5');
  const click = new MouseEvent('click', {bubbles: true, composed: true, cancelable: true, button: 0});
  chip.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(opened).toEqual([{kind: 'individuals', id: '0010197'}]);
  // And says how many of the reports name it.
  expect(card.shadowRoot!.querySelector('.support')!.textContent).toBe('2 of 3');
});

describe("how far they moved, along the route to the group's latest report (decision 134)", () => {
  const linked = (r: Occurrence, follows?: string, meets?: string) => ({...r, segment: 'p1', ...(follows && {follows}), ...(meets && {meets})}) as Occurrence;
  const movement = async (reports: Occurrence[]) => {
    const card = await mount(reports);
    card.links = dayLinks([{expectedTravelSpeedKmph: null, lastOccurrenceAt: new Date(0), occurrences: reports, taxon: reports[0]!.taxon}]);
    await card.updateComplete;
    return card.shadowRoot!.querySelector('p.movement')!.textContent!;
  };

  test("from the card's first report, where the label's branch begins there", async () => {
    expect(await movement([linked(report('p1', 0, null)), linked(report('p2', 20, null), 'p1'), linked(report('p3', 50, null), 'p2')]))
      .toMatch(/ending 5\.6 km from the first report\./);
  });

  test('across a meet, back along the track that began earlier, so from the first report', async () => {
    // p's track goes quiet at p2; q's, which began at q1, meets it at m, the newest report. m follows
    // q1, but p's track began first, so the route is p1, p2, m: 1 h 20 min, not q1 to m's 1 h 10 min.
    const reports = [linked(report('p1', 0, null)), linked(report('q1', 10, null)), linked(report('p2', 20, null), 'p1'), linked(report('m', 80, null), 'q1', 'p2')];
    expect(await movement(reports)).toMatch(/ over 1 h 20 min, .*ending 8\.9 km from the first report\.$/);
  });

  test('from the first report on this branch, where the track that began first met the route nowhere', async () => {
    // a1 began first; m follows it and meets b's track at b2, but b goes on to b3, the newest
    // report, which follows b2: the route is b1, b2, b3, and a1 is not on it.
    const reports = [linked(report('a1', 0, null)), linked(report('b1', 10, null)), linked(report('b2', 20, null), 'b1'), linked(report('m', 40, null), 'a1', 'b2'), linked(report('b3', 90, null), 'b2')];
    expect(await movement(reports)).toMatch(/ over 1 h 20 min, .*from the first report on this branch\.$/);
  });
});

test("'Latest' quotes the newest report only, and nothing when it has no words", async () => {
  const card = await mount([report('a', 0, 'Orcas milling'), report('b', 30, 'Orcas northbound'), report('c', 60, null)]);
  expect(card.shadowRoot!.querySelector('.latest')).toBeNull();
  card.sightings = [report('a', 0, 'Orcas milling'), report('b', 30, 'Orcas northbound')];
  await card.updateComplete;
  expect(card.shadowRoot!.querySelector('.latest .text')!.textContent).toContain('Orcas northbound');
});

test('an animal some reports say was absent is a struck-through chip after the others, with how many say so (decision 109)', async () => {
  const absentIn = (r: Occurrence, absent: string[]) => ({...r, absent}) as Occurrence;
  const card = await mount([absentIn(report('a', 0, 'T46s (-D)', ['T46s']), ['T065A5']), report('b', 30, 'T46s', ['T46s'])]);
  const chips = [...card.shadowRoot!.querySelectorAll('ul.animals li')];
  expect(chips.map(li => li.className)).toEqual(['', 'absent']);
  const absent = chips[1]!;
  // a screen reader hears the absence, which a strike-through doesn't say
  expect(absent.querySelector('a')!.textContent).toBe('T065A5 (not with them)');
  expect(absent.querySelector('.support')!.textContent).toBe('1 of 2');
  expect(absent.querySelector('.support')!.getAttribute('title')).toBe("1 of the 2 reports say T065A5 wasn't with them");
});

describe('what the reports say the animals were doing (decision 116)', () => {
  const said = (r: Occurrence, behaviour: string[], group_part: Occurrence['group_part'] = null) => ({...r, behaviour, group_part}) as Occurrence;

  test('in the order they said it, reports that share a tag running together', () => {
    const spells = behaviourSpells([
      said(report('a', 0, 'spread out'), ['spread out']),
      said(report('b', 30, 'milling, foraging'), ['milling', 'foraging']),
      // a report that says nothing about behaviour doesn't break a spell
      said(report('c', 45, 'J pod NB'), []),
      said(report('d', 60, 'still milling, directional changes'), ['milling', 'directional changes']),
      // surface activity is not about where they're going
      said(report('e', 90, 'spread, surface active'), ['spread out', 'surface active']),
      said(report('f', 120, 'breaching'), ['breaching']),
    ]);
    expect(spells.map(({tags, from, to}) => [tags, from.id, to.id])).toEqual([
      [['spread out'], 'a', 'a'],
      [['milling', 'foraging', 'directional changes'], 'b', 'd'],
      [['spread out'], 'e', 'e'],
    ]);
  });

  test('a report joins the spell by what the report before it said, not anything earlier in the spell', () => {
    const spells = behaviourSpells([
      said(report('a', 0, ''), ['milling']),
      said(report('b', 15, ''), ['milling', 'foraging']),
      said(report('c', 30, ''), ['foraging']),
      said(report('d', 45, ''), ['milling']),
    ]);
    expect(spells.map(({tags, from, to}) => [tags, from.id, to.id])).toEqual([
      [['milling', 'foraging'], 'a', 'c'],
      [['milling'], 'd', 'd'],
    ]);
  });

  test("a tag one report says plainly outranks the same tag hedged in another, and a hedged one is 'possibly'", async () => {
    const reports = [
      said(report('a', 0, ''), ['milling', 'foraging?']),
      said(report('b', 30, ''), ['foraging', 'breaching?']),
    ];
    expect(behaviourSpells(reports).map(({tags}) => tags)).toEqual([['milling', 'foraging']]);
    const card = await mount([said(report('a', 0, ''), ['milling', 'foraging?'])]);
    expect(card.shadowRoot!.querySelector('p.behaviour')!.textContent!.replace(/\s+/g, ' ').trim())
      .toBe('Milling and possibly foraging 12:00 PDT.');
  });

  test('the card says it as a sentence, with times, and nothing when no report says anything', async () => {
    const card = await mount([
      said(report('a', 0, 'spread out'), ['spread out']),
      said(report('b', 30, 'milling'), ['milling']),
      said(report('c', 60, 'milling, foraging'), ['milling', 'foraging']),
      said(report('d', 90, 'quickly northbound, spread'), ['quickly', 'spread out']),
    ]);
    // each tag in a form a sentence can hold: "quickly" is "moving quickly" (Peter, 2026-11-12)
    expect(card.shadowRoot!.querySelector('p.behaviour')!.textContent!.replace(/\s+/g, ' ').trim())
      .toBe('Spread out 12:00 PDT, then milling and foraging 12:30–13:00 PDT, then moving quickly and spread out 13:30 PDT.');
    card.sightings = [report('a', 0, 'Orcas'), report('b', 30, 'Orcas')];
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('p.behaviour')).toBeNull();
  });

  test("'Latest' says when the newest report is the leaders' or the trailers' position", async () => {
    const card = await mount([report('a', 0, 'J pod NB'), said(report('b', 30, 'J pod trailers here'), [], 'trailers')]);
    expect(card.shadowRoot!.querySelector('.latest .label')!.textContent).toBe('Latest, 12:30 PDT, the trailers:');
  });
});

test("a report that names pods without codes counts towards the pods' chips, once each (salish-qr32)", async () => {
  // "J and K pods NB", twice, and a bout whose tags already say J pod; the build puts the
  // pods a text names among its identifiers, as a bout's tags are (decision 121)
  const card = await mount([
    report('a', 0, 'J and K pods NB', ['J pod', 'K pod']),
    report('b', 30, 'J and K pods milling', ['J pod', 'K pod']),
    report('c', 60, 'calls', ['J pod']),
  ]);
  const chips = [...card.shadowRoot!.querySelectorAll('ul.animals li')].map(li => li.textContent!.replace(/\s+/g, ' ').trim());
  expect(chips).toEqual(['J pod3 of 3', 'K pod2 of 3']);
});

describe('a short track card (decision 139)', () => {
  const press = (target: Element) => target.dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true, cancelable: true}));

  test('opens its newest report on the map when pressed anywhere but a link or a button, and not while whole', async () => {
    const card = await mount([report('a', 0, 'Biggs', ['T065A5']), report('b', 30, 'Biggs'), report('c', 60, 'Biggs T65A5 westbound', ['T065A5'])]);
    const opened: string[] = [];
    card.addEventListener('focus-occurrence', e => opened.push((e as CustomEvent<{id: string}>).detail.id));
    const root = card.shadowRoot!;
    press(root.querySelector('cite')!);
    expect(opened).toEqual([]);
    card.short = true;
    await card.updateComplete;
    press(root.querySelector('cite')!);
    expect(opened).toEqual(['c']);
    press(root.querySelector('ul.animals a')!);
    press(root.querySelector('button.toggle')!);
    expect(opened).toEqual(['c']);
    // The list is open now: a press anywhere on one of its reports selects that report, not the
    // track's latest (salish-9hjz.15).
    await card.updateComplete;
    const listed = [...root.querySelectorAll('.reports obs-summary')];
    await Promise.all(listed.map(l => (l as unknown as {updateComplete: Promise<unknown>}).updateComplete));
    expect(listed.map(l => l.id)).toEqual(['summary-c', 'summary-b', 'summary-a']);
    press(listed[1]!.shadowRoot!.querySelector('p.place') ?? listed[1]!);
    expect(opened).toEqual(['c', 'b']);
  });

  test("selects the latest report, the first in its list, even where the line the map draws ends at an earlier one (decision 139, amended)", async () => {
    // A hydrophone's report, after the last sighting and far from it: the line ends at the sighting.
    const heard = {...report('heard', 90, null), provider_slug: 'orcasound', accuracy: 6000, area_m: 6000, location: {lat: 48.9, lon: -123.6}} as unknown as Occurrence;
    const reports = [report('a', 0, 'Biggs'), report('b', 30, 'Biggs'), heard];
    const card = await mount(reports);
    card.links = dayLinks([{expectedTravelSpeedKmph: null, lastOccurrenceAt: new Date(0), occurrences: reports, taxon: reports[0]!.taxon}]);
    card.short = true;
    await card.updateComplete;
    expect(headOf(reports, card.links)!.id).toBe('b');
    const opened: string[] = [];
    card.addEventListener('focus-occurrence', e => opened.push((e as CustomEvent<{id: string}>).detail.id));
    press(card.shadowRoot!.querySelector('cite')!);
    press(card.shadowRoot!.querySelector('a.dot')!);
    expect(opened).toEqual(['heard', 'heard']);
  });
});

test('a picture two reports carry shows once, with the first of them (decision 156)', async () => {
  const picture = (n: number) => ({src: `https://example.org/${n}.jpg`, thumb: null, attribution: null, license: 'cc0'});
  const carrying = (r: Occurrence, url: string, ...photos: number[]) => ({...r, url, photos: photos.map(picture)}) as unknown as Occurrence;
  const card = await mount([
    carrying(report('a', 0, null), 'https://example.org/a', 1),
    carrying(report('b', 30, null), 'https://example.org/b', 1, 2),
    carrying(report('c', 60, null), 'https://example.org/c', 2, 3),
  ]);
  expect([...card.shadowRoot!.querySelectorAll('ul.photos a')].map(a => [a.querySelector('img')!.getAttribute('src'), a.getAttribute('href')])).toEqual([
    ['https://example.org/1.jpg', 'https://example.org/a'],
    ['https://example.org/2.jpg', 'https://example.org/b'],
    ['https://example.org/3.jpg', 'https://example.org/c'],
  ]);
});
