// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { renderMark, lineDescription } from './hydrophone-mark.ts';
import { LABEL_GAP_PX, LABEL_PX, markLines, type Names } from './stretches.ts';
import './stretch-card.ts';
import type { StretchCard } from './stretch-card.ts';
import type { DetectionTick, Stretch, StretchDay } from './types.ts';

const names: Names = new Map([
  ['SSA:0000900', {entity_id: 'SSA:0000900', common_name: 'Killer whale', taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca'}],
  ['SSA:0000010', {entity_id: 'SSA:0000010', common_name: 'Southern Resident killer whale', taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca ater'}],
  ['SSA:0000901', {entity_id: 'SSA:0000901', common_name: 'Humpback whale', taxon_entity_id: 'SSA:0000901', taxon_common_name: 'Humpback whale', inaturalist_scientific_name: 'Megaptera novaeangliae'}],
]);

const killer: Stretch = {
  hydrophone: 'feed_A', species: 'SSA:0000900', started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T13:00:00+00:00',
  detections: 3, confirmed: 1, taxa: {'SSA:0000010': {detections: 3, confirmed: 1}}, whale_only: {detections: 2, confirmed: 0},
};
const humpback: Stretch = {
  hydrophone: 'feed_A', species: 'SSA:0000901', started_at: '2026-11-19T14:00:00+00:00', ended_at: '2026-11-19T14:10:00+00:00',
  detections: 1, confirmed: 0, taxa: {'SSA:0000901': {detections: 1, confirmed: 0}}, whale_only: {detections: 0, confirmed: 0},
};
const sec = (iso: string) => Date.parse(iso) / 1000;
const day: StretchDay = {
  species: {'SSA:0000010': 'SSA:0000900', 'SSA:0000900': 'SSA:0000900', 'SSA:0000901': 'SSA:0000901', 'SSA:0000934': 'SSA:0000934'},
  stretches: [killer, humpback],
  hydrophones: [
    {id: 'feed_A', slug: 'andrews-bay', name: 'Andrews Bay', location: {lon: -123.17, lat: 48.55}, hearing_range_m: 5000, overlaps: ['feed_B'], detections: [
      [sec('2026-11-19T12:00:00Z'), 'SSA:0000010', 1, 0],
      [sec('2026-11-19T12:30:00Z'), 'SSA:0000010', 0, 0],
      [sec('2026-11-19T13:00:00Z'), 'SSA:0000010', 0, 0],
      // Counted on the killer whale stretch, though twenty minutes after its last detection.
      [sec('2026-11-19T13:20:00Z'), 'SSA:0000934', 0, 0],
      [sec('2026-11-19T14:00:00Z'), 'SSA:0000901', 0, 1],
    ]},
    {id: 'feed_B', slug: 'orcasound-lab', name: 'Orcasound Lab', location: {lon: -123.18, lat: 48.56}, hearing_range_m: 5000, overlaps: ['feed_A'],
      detections: [[sec('2026-11-19T12:05:00Z'), 'SSA:0000010', 0, 0], [sec('2026-11-19T20:00:00Z'), 'SSA:0000010', 0, 0]]},
  ],
};

async function mount(stretch: Stretch, forDay = day) {
  const card = document.createElement('stretch-card') as StretchCard;
  Object.assign(card, {stretch, day: forDay, names});
  document.body.appendChild(card);
  await card.updateComplete;
  return card;
}
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

/** One per detection: a confirmed bar, or an unconfirmed one's edge. */
const ticks = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('.tick.confirmed, .tick.edge')];

describe('a stretch\'s card', () => {
  test('says the species, the clock, the hydrophone, the ecotypes with counts and how many are confirmed', async () => {
    const root = (await mount(killer)).shadowRoot!;
    expect(root.querySelector('.title')!.textContent).toBe('Killer whale');
    expect(root.querySelector('header time')!.textContent).toBe('04:00–05:00 PST');
    expect(root.querySelector('.where')!.textContent).toBe('Heard at Andrews Bay');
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

  test('names no bout: only the link to make one says the word', async () => {
    const root = (await mount(killer)).shadowRoot!;
    root.querySelector('a.replay')!.remove();
    expect(root.textContent).not.toMatch(/[Bb]out/);
  });

  test('draws a row for each taxon among this stretch\'s detections, and the whale counted on it', async () => {
    const root = (await mount(killer)).shadowRoot!;
    const strip = root.querySelector('.strip')!;
    expect([...strip.querySelectorAll('.label')].map(l => l.textContent)).toEqual(['Southern Resident', 'Whale']);
    // Three of the ecotype's and one whale; the humpback stretch's detection is not on it.
    expect(ticks(strip.querySelectorAll('.track')[0]!)).toHaveLength(3);
    expect(ticks(strip.querySelectorAll('.track')[1]!)).toHaveLength(1);
  });

  test('draws unconfirmed edges, then their white interiors over them, then the confirmed bars over all', async () => {
    const track = (await mount(killer)).shadowRoot!.querySelector('.strip .track')!;
    const order = [...track.querySelectorAll('.tick')].map(t => t.classList.contains('edge') ? 'edge' : t.classList.contains('interior') ? 'interior' : 'confirmed');
    // Later in the document is drawn over: so overlapping unconfirmed bars merge into one outlined block.
    expect(order).toEqual(['edge', 'edge', 'interior', 'interior', 'confirmed']);
    const confirmed = track.querySelector<HTMLElement>('.tick.confirmed')!;
    expect(confirmed.style.backgroundColor).not.toBe('');
  });

  test('an interior is inset from its edge, at the same place', async () => {
    const track = (await mount(killer)).shadowRoot!.querySelector('.strip .track')!;
    const edges = [...track.querySelectorAll<HTMLElement>('.tick.edge')].map(e => e.style.left);
    const interiors = [...track.querySelectorAll<HTMLElement>('.tick.interior')].map(e => e.style.left);
    expect(interiors).toEqual(edges);
  });

  /** The rendered labels' places on a track `px` wide, as the card sets them: [x0, x1, text]. */
  async function placed(stretch: Stretch, px: number, forDay: StretchDay = day) {
    const card = await mount(stretch, forDay);
    card.trackPx = px;
    await card.updateComplete;
    return [...card.shadowRoot!.querySelectorAll<HTMLElement>('.axis span')].map(span => {
      const x = parseFloat(span.style.left) / 100 * px;
      const x0 = span.className === 'start' ? x : span.className === 'end' ? x - LABEL_PX : x - LABEL_PX / 2;
      return [x0, x0 + LABEL_PX, span.textContent] as const;
    });
  }

  test('the labels on the axis fit the track at any width: none leaves it, none touches the next', async () => {
    const long: Stretch = {...killer, started_at: '2026-11-19T12:02:00+00:00', ended_at: '2026-11-19T13:48:00+00:00'};
    const wide = {...day, stretches: [long, humpback]};
    for (const px of [120, 150, 206, 300, 500]) {
      const labels = await placed(long, px, wide);
      expect(labels.length).toBeGreaterThan(0);
      labels.forEach(([x0, x1], i) => {
        expect(x0).toBeGreaterThanOrEqual(-0.5);
        expect(x1).toBeLessThanOrEqual(px + 0.5);
        if (i) expect(labels[i - 1]![1] + LABEL_GAP_PX).toBeLessThanOrEqual(x0 + 1e-6);
      });
      document.body.innerHTML = '';
    }
  });

  test('a stretch of 04:02 to 05:48 is labelled every hour on a narrow card and every half hour on a wide one', async () => {
    const long: Stretch = {...killer, started_at: '2026-11-19T12:02:00+00:00', ended_at: '2026-11-19T13:48:00+00:00', whale_only: {detections: 0, confirmed: 0}};
    const wide = {...day, stretches: [long, humpback], hydrophones: [{...day.hydrophones[0]!, detections: [[sec('2026-11-19T12:02:00Z'), 'SSA:0000010', 0, 0]] as DetectionTick[]}, day.hydrophones[1]!]};
    expect((await placed(long, 206, wide)).map(l => l[2])).toEqual(['04:00', '05:00']);
    document.body.innerHTML = '';
    expect((await placed(long, 300, wide)).map(l => l[2])).toEqual(['04:00', '04:30', '05:00', '05:30']);
  });

  test('the axis is the stretch\'s own time with a margin, labelled on the Pacific clock', async () => {
    const root = (await mount(killer)).shadowRoot!;
    const labels = [...root.querySelectorAll('.axis span')].map(l => l.textContent);
    expect(labels.length).toBeGreaterThanOrEqual(2);
    expect(labels.length).toBeLessThanOrEqual(4);
    // 04:00 to 05:20 (the whale counted on it), not a day: no label is outside the afternoon's morning.
    for (const label of labels) expect(label).toMatch(/^0[3-5]:\d\d$/);
  });

  test('a stretch of one detection still has an axis to read', async () => {
    const one: Stretch = {...humpback, started_at: '2026-11-19T14:00:00+00:00', ended_at: '2026-11-19T14:00:00+00:00'};
    const single = {...day, stretches: [killer, one]};
    const root = (await mount(one, single)).shadowRoot!;
    const labels = [...root.querySelectorAll('.axis span')].map(l => l.textContent);
    expect(labels).toEqual(['05:55', '06:00', '06:05']);
    expect(ticks(root.querySelector('.track')!)).toHaveLength(1);
  });

  test('shows what an overlapping hydrophone heard in the same span, and nothing it heard outside it', async () => {
    const root = (await mount(killer)).shadowRoot!;
    const strips = root.querySelectorAll('.strip');
    expect(strips).toHaveLength(2);
    expect(root.querySelector('.strip-name')!.textContent).toBe('Orcasound Lab, which hears the same water');
    expect(ticks(strips[1]!)).toHaveLength(1);
  });

  test('says so when the other hydrophone heard nothing in the span', async () => {
    const quiet = structuredClone(day);
    quiet.hydrophones[1]!.detections = [[sec('2026-11-19T20:00:00Z'), 'SSA:0000010', 0, 0]];
    const root = (await mount(quiet.stretches[0]!, quiet)).shadowRoot!;
    expect(root.querySelector('.strip-name')!.textContent).toContain('nothing heard then');
    expect(root.querySelectorAll('.strip')).toHaveLength(1);
  });

  test('the link to Orcasound is a touch target of 44px, its text centred', async () => {
    const styles = (await import('./stretch-card.ts')).StretchCard.styles.toString();
    expect(styles).toMatch(/\.listen \{[^}]*align-items: center;[^}]*min-height: 44px;/);
  });

  test('the focus colours are for the attribute the card reflects', async () => {
    const styles = (await import('./stretch-card.ts')).StretchCard.styles.toString();
    expect(styles).toContain(':host([focused])');
    expect(styles).not.toContain(':host(.focused)');
    const card = await mount(killer);
    card.focused = true;
    await card.updateComplete;
    expect(card.hasAttribute('focused')).toBe(true);
  });

  test('the timeline is a picture with its content in words: the taxa, their counts, the span, and what the other hydrophone heard', async () => {
    const root = (await mount(killer)).shadowRoot!;
    const strips = root.querySelectorAll('.strip');
    expect([...strips].every(strip => strip.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(root.querySelector('[role="img"]')).toBeNull();
    const [own, other] = [...root.querySelectorAll('.visually-hidden')].map(p => p.textContent);
    expect(own).toMatch(/^Timeline at Andrews Bay, 03:5\d to 05:2\d PST: Southern Resident, 3 detections, 1 confirmed; Whale, 1 detection, none confirmed\.$/);
    expect(other).toMatch(/^Orcasound Lab heard, 03:5\d to 05:2\d PST: Southern Resident, 1 detection, none confirmed\.$/);
  });

  test('links to the hydrophone on live.orcasound.net by its slug, and says it is live', async () => {
    const link = (await mount(killer)).shadowRoot!.querySelector<HTMLAnchorElement>('a.live')!;
    expect(link.textContent).toBe('Listen live on Orcasound');
    expect(link.getAttribute('aria-label')).toBe('Listen live on Orcasound: Andrews Bay');
    expect(link.href).toBe('https://live.orcasound.net/listen/andrews-bay');
    expect(link.target).toBe('_blank');
  });

  test('puts the live stream first on the day itself, and the recording first on a day that is over', async () => {
    const order = async () => [...(await mount(killer)).shadowRoot!.querySelectorAll('.links a')].map(a => a.classList.contains('live') ? 'live' : 'recording');
    vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-11-20T07:59:00Z')}); // 23:59 on the 19th in Washington
    expect(await order()).toEqual(['live', 'recording']);
    document.body.innerHTML = '';
    vi.setSystemTime(new Date('2026-11-20T08:01:00Z'));
    expect(await order()).toEqual(['recording', 'live']);
  });

  describe('a press on the timeline', () => {
    /** The link over a strip's rows, which jsdom gives no size, as if 200px by 24px a row; and a press on it. */
    const aimed = (root: ParentNode, strip: number) => {
      const link = root.querySelectorAll('.strip')[strip]!.querySelector<HTMLAnchorElement>('a.hear')!;
      const rows = root.querySelectorAll('.strip')[strip]!.querySelectorAll('.track').length;
      link.getBoundingClientRect = () => ({left: 100, top: 50, width: 200, height: rows * 24}) as DOMRect;
      return (x: number, y: number) => {
        link.dispatchEvent(new MouseEvent('pointerdown', {clientX: 100 + x, clientY: 50 + y}));
        return link;
      };
    };
    // killer's strip runs from 03:52 to 05:28 PST: 04:00 to 05:20 and a tenth of that either side.
    const x = (iso: string) => (Date.parse(iso) - Date.parse('2026-11-19T11:52:00Z')) / (96 * 60_000) * 200;

    test('opens the recording 15 seconds before the detection pressed, at its own hydrophone', async () => {
      const root = (await mount(killer)).shadowRoot!;
      const link = aimed(root, 0)(x('2026-11-19T12:30:00Z') + 3, 12);
      expect(link.href).toBe('https://live.orcasound.net/bouts/new/andrews-bay?time=2026-11-19T12%3A29%3A45.000Z&category=biophony');
      expect(link.title).toBe('Hear Southern Resident at 04:30 PST on Orcasound');
      expect(link.target).toBe('_blank');
      const other = aimed(root, 1)(x('2026-11-19T12:05:00Z'), 12);
      expect(other.href).toBe('https://live.orcasound.net/bouts/new/orcasound-lab?time=2026-11-19T12%3A04%3A45.000Z&category=biophony');
    });

    test('takes the bar on the row pressed', async () => {
      const press = aimed((await mount(killer)).shadowRoot!, 0);
      expect(press(x('2026-11-19T13:20:00Z'), 36).title).toBe('Hear Whale at 05:20 PST on Orcasound');
    });

    test('does nothing where no bar is near, even after one was', async () => {
      const root = (await mount(killer)).shadowRoot!;
      const press = aimed(root, 0);
      const link = press(x('2026-11-19T12:30:00Z'), 12);
      // jsdom follows no link to a new tab, so what is read is whether the press was let through.
      const pressed = (iso: string, type = 'click') => link.dispatchEvent(new MouseEvent(type, {clientX: 100 + x(iso), clientY: 62, cancelable: true}));
      expect(pressed('2026-11-19T12:30:00Z')).toBe(true);
      expect(pressed('2026-11-19T12:45:00Z')).toBe(false);
      expect(link.hasAttribute('title')).toBe(false);
      expect(pressed('2026-11-19T12:45:00Z', 'auxclick')).toBe(false);
    });

    test('is aimed by the press alone, and has an address before it', async () => {
      const root = (await mount(killer)).shadowRoot!;
      aimed(root, 0);
      const link = root.querySelector<HTMLAnchorElement>('a.hear')!;
      expect(new URL(link.href).searchParams.get('time')).toBe('2026-11-19T11:59:45.000Z');
      link.dispatchEvent(new MouseEvent('click', {clientX: 100 + x('2026-11-19T13:00:00Z'), clientY: 62, cancelable: true}));
      expect(new URL(link.href).searchParams.get('time')).toBe('2026-11-19T12:59:45.000Z');
    });

    test('is not there on a short card, where a press opens the card, nor in the way of the keyboard', async () => {
      const card = await mount(killer);
      expect([...card.shadowRoot!.querySelectorAll('a.hear')].map(a => a.getAttribute('tabindex'))).toEqual(['-1', '-1']);
      card.short = true;
      await card.updateComplete;
      expect(card.shadowRoot!.querySelector('a.hear')).toBeNull();
    });
  });

  test("links to orcasite's new-bout page at the hydrophone, from 15 seconds before the first detection on the card to the last", async () => {
    const link = (await mount(killer)).shadowRoot!.querySelector<HTMLAnchorElement>('a.replay')!;
    const url = new URL(link.href);
    expect(url.origin + url.pathname).toBe('https://live.orcasound.net/bouts/new/andrews-bay');
    expect(url.searchParams.get('time')).toBe('2026-11-19T11:59:45.000Z');
    // The whale counted on the stretch, twenty minutes after its last detection.
    expect(url.searchParams.get('until')).toBe('2026-11-19T13:20:00.000Z');
    expect(url.searchParams.get('category')).toBe('biophony');
    expect(link.target).toBe('_blank');
    expect(link.textContent).toBe('Replay or make a bout on Orcasound');
    // A day has a card for each stretch, so a screen reader's list of links tells them apart
    // by the label, which begins with the words shown.
    expect(link.getAttribute('aria-label')).toBe('Replay or make a bout on Orcasound: Killer whale at Andrews Bay, 04:00–05:00 PST');
  });

  test('the recording starts before a whale counted on the stretch that was heard before it', async () => {
    const early = structuredClone(day);
    early.hydrophones[0]!.detections.unshift([sec('2026-11-19T11:40:00Z'), 'SSA:0000934', 0, 0]);
    const link = (await mount(early.stretches[0]!, early)).shadowRoot!.querySelector<HTMLAnchorElement>('a.replay')!;
    expect(new URL(link.href).searchParams.get('time')).toBe('2026-11-19T11:39:45.000Z');
  });
});

describe('a hydrophone\'s mark', () => {
  const draw = (focused: Stretch | null = null, lastHeardMs: number | null = Date.parse('2026-11-19T14:00:00Z')) => {
    const element = document.createElement('div');
    const opened: Stretch[] = [];
    renderMark(element, {name: 'Andrews Bay', lines: markLines(day, 'feed_A', names), latest: humpback, lastHeardMs,
      nowMs: Date.parse('2026-11-19T14:02:00Z'), names, focused}, s => opened.push(s));
    return {element, opened};
  };

  test('a line for each species, the confirmed one first, each with its ecotypes and times', () => {
    const lines = [...draw().element.querySelectorAll('.hmark-line')];
    expect(lines.map(l => l.querySelector('.hmark-animals')!.textContent)).toEqual(['Killer whale: Southern Resident', 'Humpback whale']);
    expect(lines.map(l => l.querySelector('.hmark-clock')!.textContent)).toEqual(['04:00–05:00 PST', '06:00–06:10 PST']);
  });

  test('says nothing of earlier stretches', () => {
    expect(draw().element.textContent).not.toMatch(/earlier/);
  });

  test('a line with no confirmed detection is drawn unconfirmed, with its text at full strength', () => {
    const [confirmed, unconfirmed] = [...draw().element.querySelectorAll('.hmark-line')];
    expect(confirmed!.classList.contains('unconfirmed')).toBe(false);
    expect(unconfirmed!.classList.contains('unconfirmed')).toBe(true);
    expect(unconfirmed!.querySelector<HTMLElement>('.hmark-dot')!.getAttribute('style')).toContain('var(--mark-inside)');
    expect(unconfirmed!.getAttribute('style')).not.toMatch(/opacity/);
  });

  test('says nothing of how many detections are unconfirmed: the card has that', () => {
    const {element} = draw();
    expect(element.querySelector('.hmark-badge')).toBeNull();
    expect(element.textContent).not.toMatch(/unconfirmed/);
  });

  test('each line has its times in a column of their own, after the animals', () => {
    for (const line of draw().element.querySelectorAll('.hmark-line'))
      expect([...line.children].map(c => c.className)).toEqual(['hmark-dot', 'hmark-animals', 'hmark-clock']);
  });

  test('the screen reader\'s description says how long ago too, on the current day', () => {
    expect(draw().element.querySelector('button')!.getAttribute('aria-label')).toContain('; heard 2 min ago. Opens');
    expect(draw(null, null).element.querySelector('button')!.getAttribute('aria-label')).not.toContain('heard');
  });

  test('says how long ago on the current day, in the head, and not on another', () => {
    expect(draw().element.querySelector('.hmark-heard')!.textContent).toBe('heard 2 min ago');
    expect(draw(null, null).element.querySelector('.hmark-heard')).toBeNull();
  });

  test('the whole label is one button, which opens the stretch heard most recently', () => {
    const {element, opened} = draw();
    expect(element.querySelectorAll('button')).toHaveLength(1);
    element.querySelector('button')!.click();
    expect(opened).toEqual([humpback]);
  });

  test('the button is described as a whole for a screen reader', () => {
    expect(draw().element.querySelector('button')!.getAttribute('aria-label'))
      .toBe('Andrews Bay: Killer whale: Southern Resident 04:00–05:00 PST; Humpback whale 06:00–06:10 PST, none confirmed; heard 2 min ago. Opens the latest stretch.');
  });

  test('the line of the open stretch\'s species shows as selected', () => {
    const lines = [...draw(killer).element.querySelectorAll('.hmark-line')];
    expect(lines.map(l => l.classList.contains('selected'))).toEqual([true, false]);
  });

  test('a line is described for a screen reader', () => {
    expect(lineDescription(markLines(day, 'feed_A', names)[1]!)).toBe('Humpback whale 06:00–06:10 PST, none confirmed');
  });
});

describe('a short stretch card (decision 139)', () => {
  const press = (target: Element) => target.dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true, cancelable: true}));

  test('opens when pressed anywhere but a link, or by its dot, which a keyboard can reach', async () => {
    const card = await mount(killer);
    const opened: Stretch[] = [];
    card.addEventListener('focus-stretch', e => opened.push((e as CustomEvent<Stretch>).detail));
    const root = card.shadowRoot!;
    press(root.querySelector('.counts')!);
    expect(opened).toEqual([]);
    card.short = true;
    await card.updateComplete;
    press(root.querySelector('.counts')!);
    expect(opened).toEqual([killer]);
    press(root.querySelector('a.listen')!);
    expect(opened).toEqual([killer]);
    const dot = root.querySelector<HTMLAnchorElement>('a.dot')!;
    expect(dot.getAttribute('href')).toBe('#');
    card.short = false;
    await card.updateComplete;
    press(dot);
    expect(opened).toEqual([killer, killer]);
  });
});
