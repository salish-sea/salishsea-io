// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import { renderMark, lineDescription } from './hydrophone-mark.ts';
import { markLines, type Names } from './stretches.ts';
import './stretch-card.ts';
import { dayAxis, type StretchCard } from './stretch-card.ts';
import type { Occurrence, Stretch, StretchDay } from './types.ts';

const names: Names = new Map([
  ['SSA:0000900', {entity_id: 'SSA:0000900', common_name: 'Killer whale', taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca'}],
  ['SSA:0000010', {entity_id: 'SSA:0000010', common_name: 'Southern Resident killer whale', taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca ater'}],
  ['SSA:0000901', {entity_id: 'SSA:0000901', common_name: 'Humpback whale', taxon_entity_id: 'SSA:0000901', taxon_common_name: 'Humpback whale', inaturalist_scientific_name: 'Megaptera novaeangliae'}],
]);

const killer: Stretch = {
  hydrophone: 'feed_A', species: 'SSA:0000900', started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T13:00:00+00:00',
  detections: 3, confirmed: 1, taxa: {'SSA:0000010': {detections: 3, confirmed: 1}}, whale_only: {detections: 2, confirmed: 0},
  bouts: ['orcasound:bout_1:SSA:0000900', 'orcasound:bout_gone:SSA:0000900'],
};
const humpback: Stretch = {
  hydrophone: 'feed_A', species: 'SSA:0000901', started_at: '2026-11-19T14:00:00+00:00', ended_at: '2026-11-19T14:10:00+00:00',
  detections: 1, confirmed: 0, taxa: {'SSA:0000901': {detections: 1, confirmed: 0}}, whale_only: {detections: 0, confirmed: 0}, bouts: [],
};
const day: StretchDay = {
  species: {'SSA:0000010': 'SSA:0000900', 'SSA:0000900': 'SSA:0000900', 'SSA:0000901': 'SSA:0000901'},
  stretches: [killer, humpback],
  hydrophones: [
    {id: 'feed_A', slug: 'andrews-bay', name: 'Andrews Bay', location: {lon: -123.17, lat: 48.55}, hearing_range_m: 5000, overlaps: ['feed_B'], bouts: [
      {id: 'orcasound:bout_1:SSA:0000900', species: 'SSA:0000900', started_at: '2026-11-19T12:10:00+00:00', ended_at: '2026-11-19T12:40:00+00:00'},
      {id: 'orcasound:open', species: 'SSA:0000901', started_at: '2026-11-19T14:00:00+00:00', ended_at: null},
    ], detections: [
      [Date.parse('2026-11-19T12:00:00Z') / 1000, 'SSA:0000010', 1, 0],
      [Date.parse('2026-11-19T12:30:00Z') / 1000, 'SSA:0000010', 0, 0],
      [Date.parse('2026-11-19T13:00:00Z') / 1000, 'SSA:0000010', 0, 0],
      [Date.parse('2026-11-19T14:00:00Z') / 1000, 'SSA:0000901', 0, 1],
    ]},
    {id: 'feed_B', slug: 'orcasound-lab', name: 'Orcasound Lab', location: {lon: -123.18, lat: 48.56}, hearing_range_m: 5000, overlaps: ['feed_A'], bouts: [],
      detections: [[Date.parse('2026-11-19T12:05:00Z') / 1000, 'SSA:0000010', 0, 0]]},
  ],
};
const bout = {id: 'orcasound:bout_1:SSA:0000900', body: 'SRKW whistles', identifiers: ['K pod'], observed_at: '2026-11-19T12:10:00+00:00',
  observed_until: '2026-11-19T12:40:00+00:00', taxon: {entity_id: 'SSA:0000900'}} as unknown as Occurrence;

async function mount(stretch: Stretch) {
  const card = document.createElement('stretch-card') as StretchCard;
  Object.assign(card, {stretch, day, names, occurrences: [bout], date: '2026-11-19'});
  document.body.appendChild(card);
  await card.updateComplete;
  return card;
}
afterEach(() => { document.body.innerHTML = ''; });

describe('a stretch\'s card', () => {
  test('says the species, the clock, the hydrophone, the ecotypes with counts and how many are confirmed', async () => {
    const root = (await mount(killer)).shadowRoot!;
    expect(root.querySelector('.title')!.textContent).toBe('Killer whale');
    expect(root.querySelector('header time')!.textContent).toBe('04:00–05:00');
    expect(root.querySelector('.where')!.textContent).toBe('Andrews Bay hydrophone');
    expect(root.querySelector('ul.taxa')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Southern Resident3');
    expect(root.querySelector('.counts')!.textContent).toBe('3 detections, 1 confirmed, and also 2 detections of a whale, species not known, within 30 minutes.');
  });

  test('an ecotype nobody has answered is a hedged claim', async () => {
    const card = await mount({...killer, confirmed: 0, taxa: {'SSA:0000010': {detections: 3, confirmed: 0}}});
    const item = card.shadowRoot!.querySelector('ul.taxa li')!;
    expect(item.classList.contains('claim')).toBe(true);
    expect(item.textContent).toContain('Southern Resident?');
    expect(card.shadowRoot!.querySelector('.counts')!.textContent).toContain('none confirmed yet');
  });

  test('names the bouts it overlaps with their text and tags, and passes over one the day file lacks', async () => {
    const root = (await mount(killer)).shadowRoot!;
    const items = root.querySelectorAll('ul.bouts li');
    expect(items).toHaveLength(1);
    expect(items[0]!.textContent!.replace(/\s+/g, ' ').trim()).toBe('04:10–04:40 SRKW whistles K pod');
  });

  test('a bout opens its own card', async () => {
    const card = await mount(killer);
    const seen: unknown[] = [];
    card.addEventListener('focus-occurrence', e => seen.push((e as CustomEvent).detail));
    card.shadowRoot!.querySelector<HTMLButtonElement>('ul.bouts button')!.click();
    expect(seen).toEqual([bout]);
  });

  test('draws the day as a row for each species, a tick for each detection, a span for each bout', async () => {
    const root = (await mount(killer)).shadowRoot!;
    const strips = root.querySelectorAll('.strip');
    expect(strips).toHaveLength(2);
    const rows = [...strips[0]!.querySelectorAll('.label')].map(l => l.textContent);
    expect(rows).toEqual(['Killer whale', 'Humpback whale']);
    const svgs = strips[0]!.querySelectorAll('svg');
    // Killer whale: a highlight, a bout's span (two rects), three ticks.
    expect(svgs[0]!.querySelectorAll('rect')).toHaveLength(1 + 2 + 3);
    // Humpback whale: an open bout's span (two rects), one tick.
    expect(svgs[1]!.querySelectorAll('rect')).toHaveLength(2 + 1);
  });

  test('highlights the stretch on its own species\' row only, and the other hydrophone\'s strip has none', async () => {
    const root = (await mount(killer)).shadowRoot!;
    const strips = root.querySelectorAll('.strip');
    expect(strips[0]!.querySelectorAll('svg')[0]!.querySelectorAll('.stretch')).toHaveLength(1);
    expect(strips[0]!.querySelectorAll('svg')[1]!.querySelectorAll('.stretch')).toHaveLength(0);
    expect(strips[1]!.querySelectorAll('.stretch')).toHaveLength(0);
  });

  test('draws a confirmed detection filled and an unconfirmed one white inside, in the same colour', async () => {
    const svg = (await mount(killer)).shadowRoot!.querySelectorAll('.strip svg')[0]!;
    const ticks = [...svg.querySelectorAll('rect')].filter(r => r.getAttribute('width') === '7' && r.getAttribute('y') !== '0' && r.getAttribute('y') !== '10');
    const [confirmed, unconfirmed] = [ticks[0]!, ticks[1]!];
    expect(confirmed.getAttribute('fill')).toBe('#1a1a1a');
    expect(unconfirmed.getAttribute('fill')).toBe('#ffffff');
    expect(unconfirmed.getAttribute('stroke')).toBe('#1a1a1a');
  });

  test('a detection of a whale counted on this stretch is marked on its row', async () => {
    const cetacean = structuredClone(day);
    cetacean.species['SSA:0000934'] = 'SSA:0000934';
    cetacean.hydrophones[0]!.detections.push([Date.parse('2026-11-19T13:20:00Z') / 1000, 'SSA:0000934', 0, 0]);
    const card = document.createElement('stretch-card') as StretchCard;
    Object.assign(card, {stretch: cetacean.stretches[0], day: cetacean, names, occurrences: [], date: '2026-11-19'});
    document.body.appendChild(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelectorAll('rect.own')).toHaveLength(1);
  });

  test('links to the hydrophone on live.orcasound.net by its slug', async () => {
    const link = (await mount(killer)).shadowRoot!.querySelector<HTMLAnchorElement>('a.listen')!;
    expect(link.href).toBe('https://live.orcasound.net/listen/andrews-bay');
    expect(link.target).toBe('_blank');
  });

  test('says how much of the day has not come on the current day', async () => {
    const card = await mount(killer);
    card.nowMs = Date.parse('2026-11-19T20:00:00Z');
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.not-yet')).not.toBeNull();
  });
});

test('the day axis spans a Pacific day, 25 hours when the clocks go back', () => {
  const {startMs, endMs, hours} = dayAxis('2026-11-01');
  expect((endMs - startMs) / 3_600_000).toBe(25);
  expect(hours.at(-1)!.at).toBe(1);
  expect(hours.find(h => h.hour === 6)!.at).toBeCloseTo(7 / 25);
});

describe('a hydrophone\'s mark', () => {
  const draw = (focused: Stretch | null = null) => {
    const element = document.createElement('div');
    const opened: Stretch[] = [];
    renderMark(element, {name: 'Andrews Bay', lines: markLines(day, 'feed_A', names), lastHeardMs: Date.parse('2026-11-19T14:00:00Z'),
      nowMs: Date.parse('2026-11-19T14:02:00Z'), names, focused}, s => opened.push(s));
    return {element, opened};
  };

  test('a line for each species, the confirmed one first, each with its times', () => {
    const lines = [...draw().element.querySelectorAll('.hmark-line')];
    expect(lines.map(l => l.querySelector('.hmark-animals')!.textContent)).toEqual(['Southern Resident', 'Humpback whale']);
    expect(lines.map(l => l.querySelector('.hmark-clock')!.textContent)).toEqual(['04:00–05:00', '06:00–06:10']);
  });

  test('a line with no confirmed detection is drawn unconfirmed, with its text at full strength', () => {
    const [confirmed, unconfirmed] = [...draw().element.querySelectorAll('.hmark-line')];
    expect(confirmed!.classList.contains('unconfirmed')).toBe(false);
    expect(unconfirmed!.classList.contains('unconfirmed')).toBe(true);
    expect(unconfirmed!.querySelector<HTMLElement>('.hmark-dot')!.getAttribute('style')).toContain('#ffffff');
    expect(unconfirmed!.getAttribute('style')).not.toMatch(/opacity/);
  });

  test('says how many are unconfirmed, and how long ago on the current day', () => {
    const {element} = draw();
    expect(element.querySelector('.hmark-meta')!.textContent).toBe('2 unconfirmed');
    expect(element.querySelector('.hmark-foot')!.textContent).toBe('Heard 2 min ago');
  });

  test('selecting a line opens its latest stretch', () => {
    const {element, opened} = draw();
    element.querySelectorAll<HTMLButtonElement>('.hmark-line')[1]!.click();
    expect(opened).toEqual([humpback]);
  });

  test('the line of the open stretch\'s species shows as selected', () => {
    const lines = [...draw(killer).element.querySelectorAll('.hmark-line')];
    expect(lines.map(l => l.classList.contains('selected'))).toEqual([true, false]);
  });

  test('a line is described for a screen reader', () => {
    expect(lineDescription(markLines(day, 'feed_A', names)[1]!)).toBe('Humpback whale 06:00–06:10, unconfirmed');
  });
});
