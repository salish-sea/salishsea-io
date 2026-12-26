// @vitest-environment jsdom
/**
 * The "Now" list (now-list.ts, now-list-element.ts): what makes a line, what it says, when it
 * goes, and what a press on it opens.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { linkedMoment } from './clock.ts';
import { linesToday, nowLines, type NowLine } from './now-list.ts';
import { headingAt } from './now-list-element.ts';
import { ago, CETACEA, type Names } from './stretches.ts';
import type { DetectionTick, Occurrence, StretchDay } from './types.ts';

const KW = 'SSA:0000900', HW = 'SSA:0000901';
const NOW = Date.parse('2026-12-22T15:30:00-08:00');
const NAMES = new Map([
  [KW, {common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca'}],
  [HW, {common_name: 'Humpback whale', inaturalist_scientific_name: 'Megaptera novaeangliae'}],
  ['porpoise', {common_name: "Dall's porpoise", inaturalist_scientific_name: 'Phocoenoides dalli'}],
]) as unknown as Names;
const TAXA = {
  orca: {entity_id: KW, scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521},
  humpback: {entity_id: HW, scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 41536},
  gray: {entity_id: 'SSA:0000902', scientific_name: 'Eschrichtius robustus', vernacular_name: 'Gray whale', species_id: 41522},
  resident: {entity_id: 'SSA:0000010', scientific_name: 'Orcinus orca ater', vernacular_name: 'Resident killer whale', species_id: 41521},
  seal: {entity_id: 'SSA:0000904', scientific_name: 'Phoca vitulina', vernacular_name: 'Harbour seal', species_id: 41755},
};
const LAB = {lon: -123.1736, lat: 48.5583};

/** A report `minutesAgo`, far from any hydrophone unless `extra` says otherwise. */
function seen(id: string, minutesAgo: number, taxon: keyof typeof TAXA = 'orca', extra: Partial<Occurrence> = {}): Occurrence {
  const at = NOW - minutesAgo * 60_000;
  return {
    id, segment: id, taxon: TAXA[taxon], identifiers: [], observed_at: new Date(at).toISOString(), observed_at_ms: at, observed_until: null,
    place: 'Admiralty Inlet', location: {lon: -122.7, lat: 48.1}, confirmation: 'confirmed', provider_slug: 'maplify', vitality: null, ...extra,
  } as Occurrence;
}

/** A day on which one hydrophone heard a species at each of `minutesAgo`. */
function heardAt(minutesAgo: number[], {species = KW, confirmed = 0 as 0 | 1, slug = 'lab', name = 'Orcasound Lab', location = LAB} = {}): StretchDay {
  const at = minutesAgo.toSorted((a, b) => b - a).map(m => NOW / 1000 - m * 60);
  const iso = (s: number) => new Date(s * 1000).toISOString();
  return {
    hydrophones: [{id: slug, slug, name, location, hearing_range_m: 5000, overlaps: [], detections: at.map((t): DetectionTick => [t, species, confirmed, 0])}],
    stretches: [{hydrophone: slug, species, started_at: iso(at[0]!), ended_at: iso(at.at(-1)!), detections: at.length, confirmed: confirmed * at.length,
      taxa: {[species]: {detections: at.length, confirmed: confirmed * at.length}}, whale_only: {detections: 0, confirmed: 0}}],
    species: {[species]: species},
  };
}
const QUIET: StretchDay = {hydrophones: [], stretches: [], species: {}};

const say = (line: NowLine) =>
  `${line.title} ${line.where}, ${line.verb} ${ago(line.atMs, NOW)}, ${line.likely ? 'likely' : 'may'}`;
const lines = (sightings: Occurrence[], day: StretchDay = QUIET) => nowLines(sightings, day, NAMES, NOW).map(say);

describe('heard at a hydrophone', () => {
  test('three detections in half an hour are likely still there under 5 minutes, may be up to an hour, then gone', () => {
    expect(lines([], heardAt([4, 10, 20]))).toEqual(['Killer whales at Orcasound Lab, heard 4 min ago, likely']);
    expect(lines([], heardAt([5, 10, 20]))).toEqual(['Killer whales at Orcasound Lab, heard 5 min ago, may']);
    expect(lines([], heardAt([59, 60, 61]))).toHaveLength(1);
    expect(lines([], heardAt([60, 61, 62]))).toEqual([]);
  });

  test('fewer than three say less, and for a quarter of an hour; those over half an hour older don\'t count', () => {
    expect(lines([], heardAt([1, 10]))).toEqual(['Killer whales at Orcasound Lab, heard 1 min ago, may']);
    expect(lines([], heardAt([1, 40, 50]))).toEqual(['Killer whales at Orcasound Lab, heard 1 min ago, may']);
    expect(lines([], heardAt([15, 16]))).toEqual([]);
  });

  test('a detection of only a whale is a whale; one nobody has confirmed is drawn hollow', () => {
    const [line] = nowLines([], heardAt([1, 2, 3], {species: CETACEA}), NAMES, NOW);
    expect(line).toMatchObject({title: 'Whales', unconfirmed: true});
    expect(nowLines([], heardAt([1, 2, 3], {confirmed: 1}), NAMES, NOW)[0]!.unconfirmed).toBe(false);
  });

  test('two species at one hydrophone are two lines, each by its own detections', () => {
    const orcas = heardAt([3, 4, 5], {confirmed: 1}), humpback = heardAt([1], {species: HW});
    const [h] = orcas.hydrophones;
    const both: StretchDay = {
      hydrophones: [{...h!, detections: [...h!.detections, ...humpback.hydrophones[0]!.detections.map(([at, taxon, c]): DetectionTick => [at, taxon, c, 1])]}],
      stretches: [...orcas.stretches, ...humpback.stretches], species: {[KW]: KW, [HW]: HW},
    };
    expect(lines([], both)).toEqual(['Killer whales at Orcasound Lab, heard 3 min ago, likely', 'Humpback whales at Orcasound Lab, heard 1 min ago, may']);
    expect(nowLines([], both, NAMES, NOW).map(l => l.unconfirmed)).toEqual([false, true]);
  });

  test('a porpoise is left out, as one that was seen is', () => {
    expect(lines([], heardAt([1, 2, 3], {species: 'porpoise'}))).toEqual([]);
  });

  test('nothing after the clock is read, so a past moment reads as it was', () => {
    expect(lines([seen('later', -5)], heardAt([-3, 4, 10, 20]))).toEqual(['Killer whales at Orcasound Lab, heard 4 min ago, likely']);
  });
});

describe('seen', () => {
  test('killer whales are likely still there under 15 minutes, may be up to 75, then gone', () => {
    expect(lines([seen('a', 14)])).toEqual(['Killer whales in Admiralty Inlet, seen 14 min ago, likely']);
    expect(lines([seen('a', 15)])).toEqual(['Killer whales in Admiralty Inlet, seen 15 min ago, may']);
    expect(lines([seen('a', 74)])).toHaveLength(1);
    expect(lines([seen('a', 75)])).toEqual([]);
  });

  test('another whale may be there for 45 minutes, and is never called likely', () => {
    expect(lines([seen('a', 1, 'humpback')])).toEqual(['Humpback in Admiralty Inlet, seen 1 min ago, may']);
    expect(lines([seen('a', 45, 'humpback')])).toEqual([]);
  });

  test('a group is one line, named by all its reports and placed by its latest', () => {
    expect(lines([
      seen('a', 50, 'orca', {segment: 'a', identifiers: ['J pod'], place: 'Possession Sound'}),
      seen('b', 3, 'orca', {segment: 'a', place: 'Puget Sound'}),
    ])).toEqual(['J pod in Puget Sound, seen 3 min ago, likely']);
  });

  test('a sighting just saved, which the build has not grouped yet, is in the group the map joins it to', () => {
    const {segment: _, ...saved} = seen('mine', 2, 'orca', {place: null});
    expect(nowLines([seen('a', 10, 'orca', {identifiers: ['J pod']}), saved as Occurrence], QUIET, NAMES, NOW))
      .toEqual([expect.objectContaining({title: 'J pod', opens: {report: expect.objectContaining({id: 'mine'})}})]);
  });

  test('seals, dead animals and reports that only repeat a hydrophone are left out', () => {
    expect(lines([seen('a', 1, 'seal'), seen('b', 1, 'humpback', {vitality: 'dead'}), seen('c', 1, 'orca', {relays: 'sunset-bay'})])).toEqual([]);
  });
});

describe('heard and seen together', () => {
  const near = {location: {lon: -123.19, lat: 48.55}, place: 'Haro Strait', identifiers: ['K pod']};

  test('a group in a hydrophone\'s range is one line with it: the group\'s name, and the later of the two', () => {
    expect(lines([seen('a', 20, 'orca', near)], heardAt([4, 10, 20]))).toEqual(['K pod at Orcasound Lab, heard 4 min ago, likely']);
    expect(lines([seen('a', 2, 'orca', near)], heardAt([20, 25, 30]))).toEqual(['K pod in Haro Strait, seen 2 min ago, likely']);
    const [line] = nowLines([seen('a', 2, 'orca', near)], heardAt([20, 25, 30]), NAMES, NOW);
    expect(line!.opens).toMatchObject({report: {id: 'a'}});
  });

  test('a later sighting with no place says none, and does not borrow the hydrophone\'s', () => {
    const [line] = nowLines([seen('a', 2, 'orca', {...near, place: null})], heardAt([20, 25, 30]), NAMES, NOW);
    expect(line).toMatchObject({title: 'K pod', verb: 'seen', where: null});
  });

  test('another species there, or a group out of range, keeps a line of its own', () => {
    expect(lines([seen('a', 2, 'humpback', near)], heardAt([4, 10, 20]))).toHaveLength(2);
    expect(lines([seen('a', 2)], heardAt([4, 10, 20]))).toEqual([
      'Killer whales in Admiralty Inlet, seen 2 min ago, likely', 'Killer whales at Orcasound Lab, heard 4 min ago, likely']);
  });

  test('a gray whale does not join a humpback\'s calls, but a Resident joins a killer whale\'s', () => {
    expect(lines([seen('a', 20, 'gray', near)], heardAt([4, 10, 20], {species: HW}))).toHaveLength(2);
    expect(lines([seen('a', 20, 'resident', near)], heardAt([4, 10, 20]))).toEqual(['K pod at Orcasound Lab, heard 4 min ago, likely']);
  });

  test('a group joins detections of only a whale, but not those of a species whose name hasn\'t come', () => {
    const report = seen('a', 20, 'orca', near);
    expect(lines([report], heardAt([4, 10, 20], {species: CETACEA}))).toEqual(['K pod at Orcasound Lab, heard 4 min ago, likely']);
    expect(nowLines([report], heardAt([4, 10, 20], {species: HW}), new Map(), NOW)).toHaveLength(2);
  });

  test('a second group in range has its own line', () => {
    expect(lines([seen('a', 20, 'orca', near), seen('b', 30, 'orca', {...near, identifiers: ['J pod']})], heardAt([4, 10, 20]))).toEqual([
      'K pod at Orcasound Lab, heard 4 min ago, likely', 'J pod in Haro Strait, seen 30 min ago, may']);
  });

  test('nor does it take the line of the next hydrophone along', () => {
    const lab = heardAt([4, 10, 20]), bay = heardAt([6, 11, 21], {slug: 'bay', name: 'Andrews Bay', location: {lon: -123.1664, lat: 48.5467}});
    const both: StretchDay = {
      hydrophones: [...lab.hydrophones, {...bay.hydrophones[0]!, detections: bay.hydrophones[0]!.detections.map(([at, taxon, c]): DetectionTick => [at, taxon, c, 1])}],
      stretches: [...lab.stretches, ...bay.stretches], species: lab.species,
    };
    const atLab = {...near, location: {lon: -123.19, lat: 48.565}};
    expect(lines([seen('a', 20, 'orca', atLab), seen('b', 30, 'orca', {...atLab, identifiers: ['J pod']})], both)).toEqual([
      'K pod at Orcasound Lab, heard 4 min ago, likely', 'Killer whales at Andrews Bay, heard 6 min ago, may', 'J pod in Haro Strait, seen 30 min ago, may']);
  });

  test('a bout names the whales at its hydrophone, and is timed by its end', () => {
    const bout = seen('a', 40, 'orca', {location: LAB, place: 'Haro Strait', identifiers: ['K pod'], provider_slug: 'orcasound', area_m: 5000,
      observed_until: new Date(NOW - 10 * 60_000).toISOString()});
    expect(lines([bout], heardAt([12, 20, 25]))).toEqual(['K pod at Orcasound Lab, heard 10 min ago, may']);
    expect(lines([bout], heardAt([6, 20, 25]))).toEqual(['K pod at Orcasound Lab, heard 6 min ago, may']);
    expect(lines([bout])).toEqual(['K pod in Haro Strait, heard 10 min ago, may']);
  });
});

test('likely lines come first, then the newest', () => {
  expect(lines([seen('a', 1, 'humpback'), seen('b', 12), seen('c', 40, 'orca', {place: 'Rosario Strait'})]).map(l => l.split(',')[1]!.trim()))
    .toEqual(['seen 12 min ago', 'seen 1 min ago', 'seen 40 min ago']);
});

test('a link\'s d and t name the moment on Washington\'s clock; without both, or with nonsense, there is none', () => {
  expect(linkedMoment('?d=2026-12-22&t=15:30')).toBe(NOW);
  expect(linkedMoment('?d=2026-12-22')).toBeNull();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(linkedMoment('?d=2026-12-22&t=late')).toBeNull();
  error.mockRestore();
});

test('the list is headed "Now", or by the time a link asks for', () => {
  expect(headingAt(null)).toBe('Now');
  expect(headingAt(NOW)).toBe('At 15:30 PST');
});

describe('what a line stands for, and when it goes', () => {
  const minutesAgo = (ms: number) => (NOW - ms) / 60_000;

  test('a group\'s line stands for its segment, a hydrophone\'s for its key', () => {
    const [group, heard] = nowLines([seen('b', 20, 'orca', {segment: 'a'}), seen('c', 3, 'orca', {segment: 'a'})], heardAt([1, 2, 3], {species: HW}), NAMES, NOW)
      .sort((a, b) => a.segmentOrKey < b.segmentOrKey ? -1 : 1);
    expect([group!.segmentOrKey, minutesAgo(group!.reportedToMs!), minutesAgo(group!.goneAtMs)]).toEqual(['a', 3, -72]);
    expect([heard!.segmentOrKey, heard!.reportedToMs, minutesAgo(heard!.goneAtMs)]).toEqual([`hydrophone:lab:${HW}`, undefined, -59]);
  });

  test('a group the build has put in no segment stands for its oldest report, and one joined by a visitor\'s own sighting for its published segment', () => {
    expect(nowLines([seen('own', 3, 'orca', {segment: undefined})], QUIET, NAMES, NOW)[0]!.segmentOrKey).toBe('own');
    const [line] = nowLines([seen('mine', 30, 'orca', {segment: undefined}), seen('p', 20, 'orca', {segment: 'p'})], QUIET, NAMES, NOW);
    expect(line!.segmentOrKey).toBe('p');
  });

  test('a shared line stands for whichever was reported later, and stays as long as either would', () => {
    const near = (minutes: number) => seen('a', minutes, 'orca', {location: {lon: -123.19, lat: 48.55}});
    const [seenLater] = nowLines([near(2)], heardAt([10, 20, 25]), NAMES, NOW);
    expect([seenLater!.segmentOrKey, minutesAgo(seenLater!.reportedToMs!), minutesAgo(seenLater!.goneAtMs)]).toEqual(['a', 2, -73]);
    const [heardLater] = nowLines([near(30)], heardAt([1, 2, 3]), NAMES, NOW);
    expect([heardLater!.segmentOrKey, heardLater!.reportedToMs, minutesAgo(heardLater!.goneAtMs)]).toEqual([`hydrophone:lab:${KW}`, undefined, -59]);
  });

  test('lines are made for the clock\'s own day only', () => {
    expect(linesToday('2026-12-22', [seen('a', 3)], QUIET, NAMES, NOW)).toHaveLength(1);
    expect(linesToday('2026-12-21', [seen('a', 3)], QUIET, NAMES, NOW)).toHaveLength(0);
  });
});

describe('<now-list>', () => {
  /** How many Orcasound says are listening at the hydrophone `lab`, or that it doesn't answer. */
  let listening: number | 'down';
  const asked = vi.fn(async () => listening === 'down' ? new Response('', {status: 503})
    : Response.json({data: {feeds: [{slug: 'lab', latestListenerCount: {count: listening, timestamp: new Date(Date.now() - 60_000).toISOString()}}]}}));
  beforeEach(() => { vi.useFakeTimers({now: NOW}); listening = 0; asked.mockClear(); vi.stubGlobal('fetch', asked); });
  afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  /** As the page does: the lines made at the clock's moment, again each minute and when the tab comes back. */
  const pages: (() => void)[] = [];
  const stops = new WeakMap<Element, () => void>();
  afterEach(() => pages.splice(0).forEach(stop => stop()));
  const give = (el: HTMLElementTagNameMap['now-list'], date: string, sightings: Occurrence[], day: StretchDay = QUIET) => {
    const look = () => { Object.assign(el, {lines: linesToday(date, sightings, day, NAMES, Date.now()), nowMs: Date.now()}); };
    look();
    const timer = setInterval(look, 60_000);
    document.addEventListener('visibilitychange', look);
    const stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
    pages.push(stop);
    return stop;
  };

  async function draw(date: string, sightings: Occurrence[], day: StretchDay = QUIET) {
    const el = document.createElement('now-list');
    const stop = give(el, date, sightings, day);
    stops.set(el, stop);
    document.body.append(el);
    await el.updateComplete;
    return el;
  }
  const text = (el: Element) => el.shadowRoot!.querySelector('ul')?.textContent?.replace(/\s+/g, ' ').trim();

  test('shows on the current day only, and is hidden when nothing is happening', async () => {
    const today = await draw('2026-12-22', [seen('a', 3)]);
    expect(today.hidden).toBe(false);
    expect(today.shadowRoot!.querySelector('h3')!.textContent).toBe('Now');
    expect(text(today)).toBe('Killer whales in Admiralty Inlet likely still there seen 3 min ago');
    expect((await draw('2026-12-21', [seen('a', 3)])).hidden).toBe(true);
    expect((await draw('2026-12-22', [])).hidden).toBe(true);
  });

  test('moves on with the clock by itself, and goes when its last line does', async () => {
    const el = await draw('2026-12-22', [seen('a', 14)]);
    await vi.advanceTimersByTimeAsync(60_000);
    await el.updateComplete;
    expect(text(el)).toContain('may still be there seen 15 min ago');
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await el.updateComplete;
    expect(el.hidden).toBe(true);
  });

  test('a line that moves up keeps its own button', async () => {
    const el = await draw('2026-12-22', [seen('a', 3)], heardAt([4, 10, 20]));
    const lab = el.shadowRoot!.querySelectorAll('button')[1]!;
    stops.get(el)!();
    give(el, '2026-12-22', [seen('a', 9)], heardAt([4, 10, 20]));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll('button')[0]).toBe(lab);
  });

  /** Let an answer from Orcasound arrive and be drawn. */
  const settle = async (el: Awaited<ReturnType<typeof draw>>) => { await vi.advanceTimersByTimeAsync(1); await el.updateComplete; };

  test('a hydrophone\'s line says how many are listening, from five up', async () => {
    listening = 16;
    const el = await draw('2026-12-22', [seen('far', 3)], heardAt([10, 20, 25]));
    await settle(el);
    expect(text(el)).toBe('Killer whales in Admiralty Inlet likely still there seen 3 min ago '
      + 'Killer whales at Orcasound Lab may still be there · 16 listening heard 10 min ago');
    listening = 4;
    await vi.advanceTimersByTimeAsync(60_000);
    await settle(el);
    expect(text(el)).not.toContain('listening');
  });

  test('a line placed where the whales were seen names the hydrophone people are listening at', async () => {
    listening = 16;
    const el = await draw('2026-12-22', [seen('a', 2, 'orca', {location: {lon: -123.19, lat: 48.55}, place: 'Haro Strait'})], heardAt([20, 25, 30]));
    await settle(el);
    expect(text(el)).toBe('Killer whales in Haro Strait likely still there · 16 listening at Orcasound Lab seen 2 min ago');
  });

  test('asks once a minute, and only while a hydrophone has a line on a visible page', async () => {
    const quiet = await draw('2026-12-22', [seen('a', 3)]);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(asked).not.toHaveBeenCalled();
    quiet.remove();
    const el = await draw('2026-12-22', [], heardAt([1, 2, 3]));
    stops.get(el)!();
    give(el, '2026-12-22', [seen('b', 3)], heardAt([1, 2, 3]));
    await settle(el);
    expect(asked).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(asked).toHaveBeenCalledTimes(3);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await vi.advanceTimersByTimeAsync(180_000);
    expect(asked).toHaveBeenCalledTimes(3);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await settle(el);
    expect(asked).toHaveBeenCalledTimes(4);
  });

  test('when Orcasound doesn\'t answer, the last count stays until it is too old, and nothing else changes', async () => {
    listening = 16;
    const el = await draw('2026-12-22', [], heardAt([10, 20, 25]));
    await settle(el);
    listening = 'down';
    await vi.advanceTimersByTimeAsync(60_000);
    await settle(el);
    expect(text(el)).toBe('Killer whales at Orcasound Lab may still be there · 16 listening heard 11 min ago');
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    await settle(el);
    expect(text(el)).toBe('Killer whales at Orcasound Lab may still be there heard 17 min ago');
  });

  test('a press opens the stretch, or the report', async () => {
    const day = heardAt([1, 2, 3]);
    const el = await draw('2026-12-22', [seen('a', 9)], day);
    const opened: unknown[] = [];
    for (const type of ['focus-stretch', 'focus-occurrence'])
      document.body.addEventListener(type, evt => opened.push([type, (evt as CustomEvent).detail]), {once: true});
    for (const button of el.shadowRoot!.querySelectorAll('button')) button.click();
    expect(opened).toEqual([['focus-stretch', day.stretches[0]], ['focus-occurrence', expect.objectContaining({id: 'a', mark: 'head'})]]);
  });
});
