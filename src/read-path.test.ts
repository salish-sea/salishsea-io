import { afterEach, describe, expect, test, vi } from 'vitest';

import { fetchAnimalNames, fetchBriefMonth, fetchCalendarCounts, fetchDayOccurrences, fetchDayStretches, fetchForecasts, fetchManifest, findOccurrence, forgetKeptFiles, NO_STRETCHES, prefetchDay, NotBuiltYet, watchManifest, withinRegion, type Manifest } from './read-path.ts';
import { idShard } from './read-path-shard.ts';
import type { Extent } from './extents.ts';
import { writeForecasts } from './forecast.ts';

afterEach(() => {
  vi.restoreAllMocks();
  forgetKeptFiles();
});

type Row = {id: string, location: {lon: number | null, lat: number | null} | null, segment?: string};

function serve(status: number, body: unknown = null) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(body === null ? null : JSON.stringify(body), {status}),
  );
}

/** A day file's response, and the manifest's: `null` for either is a 404. */
function serveDayAndManifest(day: unknown, manifest: Manifest | null) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
    const body = String(url).endsWith('manifest.json') ? manifest : day;
    return new Response(body === null ? null : JSON.stringify(body), {status: body === null ? 404 : 200});
  });
}

const manifest = (coveredThrough: string, takenAt = `${coveredThrough}T20:00:00.000Z`): Manifest =>
  ({version: 1, snapshot_taken_at: takenAt, covered_through: coveredThrough});

const box: Extent = [-123, 48, -122, 49];

const day: Row[] = [
  {id: 'inside', location: {lon: -122.5, lat: 48.5}},
  {id: 'on-the-edge', location: {lon: -123, lat: 49}},
  {id: 'outside', location: {lon: -124, lat: 48.5}},
  {id: 'no-location', location: null},
  {id: 'half-location', location: {lon: -122.5, lat: null}},
];

describe('fetchDayOccurrences', () => {
  test('asks for the day file on this origin', async () => {
    const fetch = serve(200, []);
    await fetchDayOccurrences<Row>('2025-03-09', null);
    expect(fetch).toHaveBeenCalledWith('/read-path/days/2025-03-09.json');
  });

  test('with no region, every row, in the file\'s order', async () => {
    serve(200, day);
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id))
      .toEqual(day.map(r => r.id));
  });

  test('a region keeps what PostgREST\'s inclusive bounds kept', async () => {
    serve(200, day);
    expect((await fetchDayOccurrences<Row>('2025-03-09', box)).map(r => r.id))
      .toEqual(['inside', 'on-the-edge']);
  });

  test('a region keeps every group with a report inside it, whole (decision 022, as amended by 134)', async () => {
    serve(200, [
      {id: 'g-outside', segment: 'g', location: {lon: -124, lat: 48.5}},
      {id: 'g-inside', segment: 'g', location: {lon: -122.5, lat: 48.5}},
      {id: 'h-outside', segment: 'h', location: {lon: -124, lat: 48.6}},
      {id: 'h-nowhere', segment: 'h', location: null},
      {id: 'g-nowhere', segment: 'g', location: null},
    ]);
    expect((await fetchDayOccurrences<Row>('2025-03-09', box)).map(r => r.id))
      .toEqual(['g-outside', 'g-inside', 'g-nowhere']);
  });

  test('a missing day the last build covered is a day with no sightings', async () => {
    serveDayAndManifest(null, manifest('2025-03-09'));
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toEqual([]);
  });

  test('a missing day past the last build is not built yet, not quiet', async () => {
    serveDayAndManifest(null, manifest('2025-03-08'));
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toThrow(/not built yet/);
    // its own kind of error, so a signed-in tab can show its own sightings meanwhile
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toBeInstanceOf(NotBuiltYet);
  });

  test('with no manifest, nothing is built, so a missing day is not quiet either', async () => {
    serveDayAndManifest(null, null);
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toThrow(/covered through nothing/);
  });

  test('any other failure throws, so the caller reports it', async () => {
    serve(503);
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toThrow(/HTTP 503/);
  });
});

describe('fetchDayStretches', () => {
  test('asks for the day\'s stretches file on this origin', async () => {
    const fetch = serve(200, NO_STRETCHES);
    await fetchDayStretches('2026-11-19');
    expect(fetch).toHaveBeenCalledWith('/read-path/stretches/2026-11-19.json');
  });

  test('gives the file\'s stretches', async () => {
    const file = {hydrophones: [], species: {}, stretches: [{hydrophone: 'feed_a', species: 'SSA:0000900'}]};
    serve(200, file);
    expect(await fetchDayStretches('2026-11-19')).toEqual(file);
  });

  test('a day with no file has no stretches, not an error, whether or not the build has reached it', async () => {
    serve(404);
    expect(await fetchDayStretches('2026-11-19')).toEqual(NO_STRETCHES);
    expect(await fetchDayStretches('2999-01-01')).toEqual(NO_STRETCHES);
  });

  test('any other failure throws, so the caller reports it', async () => {
    serve(503);
    await expect(fetchDayStretches('2026-11-19')).rejects.toThrow(/HTTP 503/);
  });
});

describe('fetchBriefMonth', () => {
  test('asks for the month\'s file, and a month without one gives no reasons', async () => {
    const fetch = serve(404);
    expect(await fetchBriefMonth('2026-11-19')).toBeNull();
    expect(fetch).toHaveBeenCalledWith('/read-path/brief/2026-11.json');
  });

  test('a file of another shape reads as none, and a thing missing what the brief reads of it is left out', async () => {
    serve(200, []);
    expect(await fetchBriefMonth('2026-11-19')).toBeNull();
    forgetKeptFiles();
    const whole = {kind: 'species', label: 'Humpback whale', under: []};
    serve(200, {things: {'SSA:1': whole, 'SSA:2': {kind: 'species', under: []}, 'SSA:3': null}, days: {}});
    expect(await fetchBriefMonth('2026-11-19')).toEqual({things: {'SSA:1': whole}, days: {}});
  });
});

describe('watchManifest', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Let the watcher's pending fetches settle. */
  const settle = () => vi.advanceTimersByTimeAsync(0);

  test('the first manifest is the baseline; a new snapshot is a new build', async () => {
    vi.useFakeTimers();
    let current: Manifest | null = manifest('2025-03-09', '2025-03-09T20:00:00.000Z');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify(current), {status: 200}));
    const onNewBuild = vi.fn(() => true);
    const stop = watchManifest(onNewBuild, {intervalMs: 1000, isVisible: () => true});
    await settle();
    expect(onNewBuild).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(onNewBuild).not.toHaveBeenCalled();

    current = manifest('2025-03-09', '2025-03-09T21:00:00.000Z');
    await vi.advanceTimersByTimeAsync(1000);
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    stop();
  });

  test('a hidden page does not poll', async () => {
    vi.useFakeTimers();
    const fetch = serve(200, manifest('2025-03-09'));
    const stop = watchManifest(() => true, {intervalMs: 1000, isVisible: () => false});
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetch).not.toHaveBeenCalled();
    stop();
  });

  test('a tab that becomes visible looks at once rather than at the next tick', async () => {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), {visibilityState: 'hidden'});
    vi.stubGlobal('document', doc);
    let taken = '2025-03-09T20:00:00.000Z';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(manifest('2025-03-09', taken))));
    const onNewBuild = vi.fn(() => true);
    const stop = watchManifest(onNewBuild, {intervalMs: 60_000});
    // Opened in the background, the page drew its day with no baseline, so the first look counts.
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    taken = '2025-03-09T21:00:00.000Z';
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(onNewBuild).toHaveBeenCalledTimes(2);
    stop();
    vi.unstubAllGlobals();
  });

  test('a tab that becomes visible while a poll is under way looks again when it ends', async () => {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), {visibilityState: 'visible'});
    vi.stubGlobal('document', doc);
    let taken = '2025-03-09T20:00:00.000Z';
    let release: (() => void) | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const answer = JSON.stringify(manifest('2025-03-09', taken));
      if (release === null) await new Promise<void>(resolve => { release = resolve; });
      return new Response(answer);
    });
    const onNewBuild = vi.fn(() => true);
    const stop = watchManifest(onNewBuild, {intervalMs: 60_000});
    // The first poll is out, with the old build's answer; a build lands and the tab comes back.
    taken = '2025-03-09T21:00:00.000Z';
    doc.dispatchEvent(new Event('visibilitychange'));
    release!();
    await settle();
    await settle();
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    stop();
    vi.unstubAllGlobals();
  });

  test('a poll that answers after the watch stopped starts nothing', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let polls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (++polls === 2) await held;
      return new Response(JSON.stringify(manifest('2025-03-09', `2025-03-09T2${polls}:00:00.000Z`)));
    });
    const onNewBuild = vi.fn(() => true);
    const stop = watchManifest(onNewBuild, {intervalMs: 1000, isVisible: () => true});
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    release();
    await settle();
    expect(onNewBuild).not.toHaveBeenCalled();
  });

  test('a page opened in the background counts a build that landed before it was shown', async () => {
    vi.useFakeTimers();
    let visible = false;
    let taken = '2025-03-09T20:00:00.000Z';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(manifest('2025-03-09', taken))));
    const onNewBuild = vi.fn(() => true);
    const stop = watchManifest(onNewBuild, {intervalMs: 1000, isVisible: () => visible});
    await settle();
    taken = '2025-03-09T21:00:00.000Z';
    visible = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    stop();
  });

  test('a failed poll is not a new build', async () => {
    vi.useFakeTimers();
    const fetch = serve(200, manifest('2025-03-09'));
    const onNewBuild = vi.fn(() => true);
    const stop = watchManifest(onNewBuild, {intervalMs: 1000, isVisible: () => true});
    await settle();
    fetch.mockImplementation(async () => new Response(null, {status: 503}));
    await vi.advanceTimersByTimeAsync(3000);
    expect(onNewBuild).not.toHaveBeenCalled();
    stop();
  });

  test('a new build the page failed to load is tried again on the next poll', async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify(current), {status: 200}));
    let current = manifest('2025-03-09', '2025-03-09T20:00:00.000Z');
    const results = [false, true];
    const onNewBuild = vi.fn(() => results.shift() ?? true);
    const stop = watchManifest(onNewBuild, {intervalMs: 1000, isVisible: () => true});
    await settle();
    current = manifest('2025-03-09', '2025-03-09T21:00:00.000Z');
    await vi.advanceTimersByTimeAsync(1000);   // the load fails
    await vi.advanceTimersByTimeAsync(1000);   // so the same build is tried again, and loads
    await vi.advanceTimersByTimeAsync(1000);   // then it's seen, and nothing more happens
    expect(onNewBuild).toHaveBeenCalledTimes(2);
    stop();
  });

  test('a baseline taken after a failed first poll counts as a change', async () => {
    vi.useFakeTimers();
    const fetch = serve(503);
    const onNewBuild = vi.fn(() => true);
    const stop = watchManifest(onNewBuild, {intervalMs: 1000, isVisible: () => true});
    await settle();
    fetch.mockImplementation(async () => new Response(JSON.stringify(manifest('2025-03-09')), {status: 200}));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    stop();
  });

  test('a poll still refetching when the next is due holds that one back', async () => {
    vi.useFakeTimers();
    let current = manifest('2025-03-09', '2025-03-09T20:00:00.000Z');
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify(current), {status: 200}));
    let finish!: (ok: boolean) => void;
    const onNewBuild = vi.fn(() => new Promise<boolean>(resolve => finish = resolve));
    const stop = watchManifest(onNewBuild, {intervalMs: 1000, isVisible: () => true});
    await settle();
    current = manifest('2025-03-09', '2025-03-09T21:00:00.000Z');
    await vi.advanceTimersByTimeAsync(1000);   // a new build: the refetch starts, and hangs
    const polls = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3000);   // three ticks pass while it runs
    expect(fetch.mock.calls.length).toBe(polls);
    expect(onNewBuild).toHaveBeenCalledTimes(1);
    finish(true);
    stop();
  });
});

describe('fetchCalendarCounts', () => {
  const files: Record<string, unknown> = {
    '2025-08': {'salish-sea': {'2025-08-30': 4, '2025-08-31': 5}, 'puget-sound': {'2025-08-31': 2}},
    '2025-09': {'salish-sea': {'2025-09-01': 7, '2025-09-15': 1}},
    '2025-10': {'salish-sea': {'2025-10-04': 3, '2025-10-20': 9}},
  };

  function serveCalendar(manifest: Manifest | null, missing: string[] = []) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.endsWith('manifest.json'))
        return new Response(manifest && JSON.stringify(manifest), {status: manifest ? 200 : 404});
      const [, month] = u.match(/calendar\/(\d{4}-\d{2})\.json$/)!;
      const body = missing.includes(month!) ? undefined : files[month!];
      return new Response(body ? JSON.stringify(body) : null, {status: body ? 200 : 404});
    });
  }

  test('a grid across three months reads three files, clipped to the grid, for one region', async () => {
    const fetch = serveCalendar(manifest('2025-10-31'));
    const counts = await fetchCalendarCounts('2025-08-31', '2025-10-11', 'salish-sea');
    expect([...counts]).toEqual([['2025-08-31', 5], ['2025-09-01', 7], ['2025-09-15', 1], ['2025-10-04', 3]]);
    expect(fetch.mock.calls.map(([u]) => String(u))).toEqual([
      '/read-path/manifest.json',
      '/read-path/calendar/2025-08.json', '/read-path/calendar/2025-09.json', '/read-path/calendar/2025-10.json']);
  });

  test('a region with nothing in a month contributes nothing from it', async () => {
    serveCalendar(manifest('2025-10-31'));
    expect([...await fetchCalendarCounts('2025-08-31', '2025-10-11', 'puget-sound')]).toEqual([['2025-08-31', 2]]);
  });

  test('a missing month the last build covered is empty', async () => {
    serveCalendar(manifest('2025-10-31'), ['2025-09']);
    expect([...(await fetchCalendarCounts('2025-09-01', '2025-09-30', 'salish-sea')).keys()]).toEqual([]);
  });

  test('the grid\'s days in next month, past the last build, are not fetched and get no circle', async () => {
    const fetch = serveCalendar(manifest('2025-09-28'), ['2025-10']);
    const counts = await fetchCalendarCounts('2025-08-31', '2025-10-11', 'salish-sea');
    expect([...counts.keys()]).toEqual(['2025-08-31', '2025-09-01', '2025-09-15']);
    expect(fetch.mock.calls.map(([u]) => String(u))).not.toContain('/read-path/calendar/2025-10.json');
  });

  test('with nothing built, it throws rather than draw an empty month', async () => {
    serveCalendar(null);
    await expect(fetchCalendarCounts('2025-09-01', '2025-09-30', 'salish-sea')).rejects.toThrow(/nothing built/);
  });
});

describe('findOccurrence', () => {
  const linked = {id: 'maplify:42', location: {lon: -130, lat: 55}};   // outside every region
  const other = {id: 'maplify:43', location: {lon: -122.5, lat: 48.5}};

  function serveIndex({shard, day, manifest: m}: {shard?: Record<string, string>, day?: unknown[], manifest?: Manifest | null}) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const u = String(url);
      const body = u.endsWith('manifest.json') ? m ?? null
        : u.includes('/ids/') ? shard ?? null
        : u.includes('/days/') ? day ?? null
        : null;
      return new Response(body === null ? null : JSON.stringify(body), {status: body === null ? 404 : 200});
    });
  }

  test('reads the id\'s shard, then its day, and returns it whatever the region', async () => {
    const fetch = serveIndex({shard: {'maplify:42': '2025-03-09'}, day: [other, linked], manifest: manifest('2025-03-09')});
    expect(await findOccurrence<Row & {id: string}>('maplify:42')).toEqual(linked);
    expect(fetch.mock.calls.map(([u]) => String(u))).toEqual([
      `/read-path/ids/${idShard('maplify:42')}.json`, '/read-path/days/2025-03-09.json']);
  });

  test('a link to a sighting newer than its day\'s kept copy finds it', async () => {
    const taken = '2025-03-09T20:00:00.000Z';
    let rows: Row[] = [other];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const u = String(url);
      const body = u.endsWith('manifest.json') ? manifest('2025-03-09', taken)
        : u.includes('/ids/') ? {'maplify:42': '2025-03-09'}
        : rows;
      return new Response(JSON.stringify(body));
    });
    await fetchManifest();
    await fetchDayOccurrences<Row>('2025-03-09', null);
    // A build since has written the linked sighting's day and index entry, but not yet its manifest.
    rows = [other, linked];
    expect(await findOccurrence<Row & {id: string}>('maplify:42')).toEqual(linked);
  });

  test('an id its shard doesn\'t list is not ours: null, as an unknown link is today', async () => {
    serveIndex({shard: {'maplify:43': '2025-03-09'}, manifest: manifest('2025-03-09')});
    expect(await findOccurrence('maplify:42')).toBeNull();
  });

  test('a missing shard after a build is an unknown id too', async () => {
    serveIndex({manifest: manifest('2025-03-09')});
    expect(await findOccurrence('maplify:42')).toBeNull();
  });

  test('with nothing built, it throws, so the page says the link couldn\'t be opened', async () => {
    serveIndex({manifest: null});
    await expect(findOccurrence('maplify:42')).rejects.toThrow(/nothing built/);
  });

  describe('an old-form Maplify id (decision 112)', () => {
    const current = {id: 'maplify:whale_alert:228809', location: {lon: -123.15, lat: 48.51}};

    function serveAliases(aliases: Record<string, string> | null, indexed = true) {
      return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const u = String(url);
        const body = u.endsWith('manifest.json') ? manifest('2025-07-15')
          : u.includes('/aliases/') ? aliases
          : u.includes('/ids/') ? (indexed ? {[current.id]: '2025-07-14'} : {})
          : u.includes('/days/') ? [current]
          : null;
        return new Response(body === null ? null : JSON.stringify(body), {status: body === null ? 404 : 200});
      });
    }

    test('is found through the alias, and the occurrence returned carries its current id', async () => {
      const fetch = serveAliases({'maplify:228809': current.id});
      expect(await findOccurrence<Row & {id: string}>('maplify:228809')).toEqual(current);
      expect(fetch.mock.calls.map(([u]) => String(u))).toEqual([
        `/read-path/ids/${idShard('maplify:228809')}.json`,
        `/read-path/aliases/${idShard('maplify:228809')}.json`,
        `/read-path/ids/${idShard(current.id)}.json`,
        '/read-path/days/2025-07-14.json']);
    });

    test('a number two sources use has no alias, so it is unknown', async () => {
      serveAliases({'maplify:228810': 'maplify:wras:228810'});
      expect(await findOccurrence('maplify:228809')).toBeNull();
    });

    test('with no aliases built yet, it is unknown too', async () => {
      serveAliases(null);
      expect(await findOccurrence('maplify:228809')).toBeNull();
    });

    test('the current form is found at once, without a look at the aliases', async () => {
      const fetch = serveAliases(null);
      expect(await findOccurrence<Row & {id: string}>(current.id)).toEqual(current);
      expect(fetch.mock.calls.some(([u]) => String(u).includes('/aliases/'))).toBe(false);
    });

    test('an id that is not in the old form is not looked up as one', async () => {
      const fetch = serveAliases({'maplify:228809': current.id}, false);
      expect(await findOccurrence('maplify:wras:228809')).toBeNull();
      expect(await findOccurrence('inaturalist:228809')).toBeNull();
      expect(fetch.mock.calls.some(([u]) => String(u).includes('/aliases/'))).toBe(false);
    });
  });

  test('an id naming an inherited property is not found', async () => {
    serveIndex({shard: {'maplify:43': '2025-03-09'}, manifest: manifest('2025-03-09')});
    expect(await findOccurrence('constructor')).toBeNull();
    expect(await findOccurrence('__proto__')).toBeNull();
  });
});

describe('withinRegion', () => {
  test('a row without a group, a tab\'s own new sighting or a row of an older file, is judged by its own place', () => {
    expect(withinRegion<Row>([
      {id: 'own-inside', location: {lon: -122.5, lat: 48.5}},
      {id: 'own-outside', location: {lon: -124, lat: 48.5}},
      {id: 'g-outside', segment: 'g', location: {lon: -124, lat: 48.5}},
    ], box).map(r => r.id)).toEqual(['own-inside']);
  });

  test('no region, every row', () => {
    expect(withinRegion<Row>(day, null)).toEqual(day);
  });
});

describe('kept files', () => {
  /** Serves `files` by the end of the URL, counting the requests for each; a missing one is a 404. */
  function serveFiles(files: Record<string, unknown>) {
    const asked = new Map<string, number>();
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const name = String(url).replace('/read-path/', '');
      asked.set(name, (asked.get(name) ?? 0) + 1);
      const body = files[name];
      return body === undefined ? new Response(null, {status: 404}) : new Response(JSON.stringify(body), {status: 200});
    });
    return {asked, fetch};
  }

  test('a day read ahead is read from memory, its first requests at low priority; a failed one is asked for again (salish-aa55)', async () => {
    const files: Record<string, unknown> = {'manifest.json': manifest('2025-03-10'), 'days/2025-03-09.json': day, 'stretches/2025-03-09.json': NO_STRETCHES};
    const {asked, fetch} = serveFiles(files);
    await fetchManifest();
    prefetchDay('2025-03-09');
    expect(fetch).toHaveBeenCalledWith('/read-path/days/2025-03-09.json', {priority: 'low'});
    expect(fetch).toHaveBeenCalledWith('/read-path/stretches/2025-03-09.json', {priority: 'low'});
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toHaveLength(5);
    expect(await fetchDayStretches('2025-03-09')).toEqual(NO_STRETCHES);
    expect(asked.get('days/2025-03-09.json')).toBe(1);
    expect(asked.get('stretches/2025-03-09.json')).toBe(1);

    fetch.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    prefetchDay('2025-03-08');
    await new Promise(resolve => setTimeout(resolve));
    fetch.mockImplementation(async () => new Response(JSON.stringify(day)));
    expect(await fetchDayOccurrences<Row>('2025-03-08', null)).toHaveLength(5);
  });

  test('a day read again in the same build comes from memory, and after a new build the server is asked first', async () => {
    const files: Record<string, unknown> = {'manifest.json': manifest('2025-03-10'), 'days/2025-03-09.json': day};
    const {asked} = serveFiles(files);
    await fetchManifest();
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id)).toHaveLength(5);
    expect((await fetchDayOccurrences<Row>('2025-03-09', box)).map(r => r.id)).toEqual(['inside', 'on-the-edge']);
    expect(asked.get('days/2025-03-09.json')).toBe(1);

    // The same build again keeps it; a new one lets it go.
    await fetchManifest();
    await fetchDayOccurrences<Row>('2025-03-09', null);
    expect(asked.get('days/2025-03-09.json')).toBe(1);
    files['manifest.json'] = manifest('2025-03-10', '2025-03-10T21:00:00.000Z');
    files['days/2025-03-09.json'] = [day[0]];
    await fetchManifest();
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id)).toEqual(['inside']);
    expect(asked.get('days/2025-03-09.json')).toBe(2);
  });

  test('the stretches and the animal names are kept too, a missing file as well, but not the brief\'s month', async () => {
    const {asked} = serveFiles({'manifest.json': manifest('2025-03-10'), 'animal-names.json': [{entity_id: 'a', name: 'A'}]});
    await fetchManifest();
    for (let i = 0; i < 2; i++) {
      expect(await fetchDayStretches('2025-03-09')).toEqual(NO_STRETCHES);
      expect(await fetchBriefMonth('2025-03-09')).toBeNull();
      expect([...(await fetchAnimalNames(['a'])).keys()]).toEqual(['a']);
    }
    // The brief's file is written beside the manifest, not before it, and the page keeps its months itself.
    expect([...asked]).toEqual([['manifest.json', 1], ['stretches/2025-03-09.json', 1], ['brief/2025-03.json', 2], ['animal-names.json', 1]]);
  });

  test('a day missing from the build before is read again once the manifest names a new one', async () => {
    const files: Record<string, unknown> = {'manifest.json': manifest('2025-03-08')};
    const {asked} = serveFiles(files);
    await fetchManifest();
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toBeInstanceOf(NotBuiltYet);
    files['manifest.json'] = manifest('2025-03-09');
    files['days/2025-03-09.json'] = day;
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toHaveLength(5);
    expect(asked.get('days/2025-03-09.json')).toBe(2);
  });

  test('after a new build a kept day is checked before it is used, and is read from memory again after', async () => {
    const files: Record<string, unknown> = {'manifest.json': manifest('2025-03-10'), 'days/2025-03-09.json': day};
    const {asked} = serveFiles(files);
    await fetchManifest();
    await fetchDayOccurrences<Row>('2025-03-09', null);

    // A new build that left the day as it was: one check, then memory.
    files['manifest.json'] = manifest('2025-03-10', '2025-03-10T21:00:00.000Z');
    await fetchManifest();
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toHaveLength(5);
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toHaveLength(5);
    expect(asked.get('days/2025-03-09.json')).toBe(2);

    // One that changed it: the check brings the new day.
    files['manifest.json'] = manifest('2025-03-10', '2025-03-10T22:00:00.000Z');
    files['days/2025-03-09.json'] = [day[0]];
    await fetchManifest();
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id)).toEqual(['inside']);
    expect(asked.get('days/2025-03-09.json')).toBe(3);
  });

  test('a manifest answer older than one already seen doesn\'t pass an older build\'s files as current', async () => {
    const files: Record<string, unknown> = {'manifest.json': manifest('2025-03-10'), 'days/2025-03-09.json': day};
    const {asked} = serveFiles(files);
    await fetchManifest();
    await fetchDayOccurrences<Row>('2025-03-09', null);
    files['manifest.json'] = manifest('2025-03-10', '2025-03-10T21:00:00.000Z');
    await fetchManifest();
    // An answer to an earlier request, arriving last.
    files['manifest.json'] = manifest('2025-03-10');
    await fetchManifest();
    await fetchDayOccurrences<Row>('2025-03-09', null);
    expect(asked.get('days/2025-03-09.json')).toBe(2);
  });

  test('a check that fails, or gets a file that doesn\'t parse, throws, and the next read checks again', async () => {
    let status = 200;
    let body = JSON.stringify(day);
    let taken = '2025-03-10T20:00:00.000Z';
    let dayRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('manifest.json')) return new Response(JSON.stringify(manifest('2025-03-10', taken)));
      dayRequests++;
      return new Response(status === 200 ? body : null, {status});
    });
    await fetchManifest();
    await fetchDayOccurrences<Row>('2025-03-09', null);
    taken = '2025-03-10T21:00:00.000Z';
    await fetchManifest();
    status = 503;
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toThrow(/HTTP 503/);
    status = 200;
    body = '[{"id": "cut off';
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toThrow(SyntaxError);
    body = JSON.stringify([day[0]]);
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id)).toEqual(['inside']);
    expect(dayRequests).toBe(4);
  });

  test('a read for a newer build doesn\'t wait on a first request still out for the older one', async () => {
    let taken = '2025-03-10T20:00:00.000Z';
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let dayRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('manifest.json')) return new Response(JSON.stringify(manifest('2025-03-10', taken)));
      if (++dayRequests === 1) {
        await held;
        return new Response(null, {status: 503});
      }
      return new Response(JSON.stringify(day));
    });
    await fetchManifest();
    const first = fetchDayOccurrences<Row>('2025-03-09', null);
    taken = '2025-03-10T21:00:00.000Z';
    await fetchManifest();
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toHaveLength(5);
    release();
    await expect(first).rejects.toThrow(/HTTP 503/);
    // The newer build's copy stays kept.
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toHaveLength(5);
    expect(dayRequests).toBe(2);
  });

  test('a missing day is judged against the manifest of the build that answered', async () => {
    let current = manifest('2025-03-08', '2025-03-10T20:00:00.000Z');
    let hold: Promise<void> | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('manifest.json')) return new Response(JSON.stringify(current));
      const wait = hold;
      if (wait) await wait;
      return new Response(null, {status: 404});
    });
    await fetchManifest();
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toBeInstanceOf(NotBuiltYet);
    // Build B still stops at the 8th; the read's check for it is held while build C, which covers the 9th, lands.
    current = manifest('2025-03-08', '2025-03-10T21:00:00.000Z');
    let release!: () => void;
    hold = new Promise(resolve => { release = resolve; });
    const read = fetchDayOccurrences<Row>('2025-03-09', null);
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(5));
    current = manifest('2025-03-09', '2025-03-10T22:00:00.000Z');
    await fetchManifest();
    hold = null;
    release();
    expect(await read).toEqual([]);
  });

  test('a missing day isn\'t judged by a manifest answer older than the build already noted', async () => {
    // Build A stops at the 8th; B covers the 9th, which is quiet. A's answer to a manifest request arrives after B's.
    const older = manifest('2025-03-08', '2025-03-10T20:00:00.000Z');
    const newer = manifest('2025-03-09', '2025-03-10T21:00:00.000Z');
    let answer: Manifest = older;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) =>
      String(url).endsWith('manifest.json') ? new Response(JSON.stringify(answer)) : new Response(null, {status: 404}));
    await fetchManifest();
    await expect(fetchDayOccurrences<Row>('2025-03-09', null)).rejects.toBeInstanceOf(NotBuiltYet);
    answer = newer;
    await fetchManifest();
    answer = older;
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toEqual([]);
  });

  test('a quiet day the current build covers is read again from memory, without the manifest', async () => {
    const {asked} = serveFiles({'manifest.json': manifest('2025-03-10')});
    await fetchManifest();
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toEqual([]);
    expect(await fetchDayOccurrences<Row>('2025-03-09', null)).toEqual([]);
    expect([...asked]).toEqual([['manifest.json', 1], ['days/2025-03-09.json', 1]]);
  });

  test('a check that was out when the first manifest came back is made again for that build', async () => {
    const files: Record<string, unknown> = {'days/2025-03-09.json': day};
    let release!: () => void;
    let hold: Promise<void> | null = null;
    const asked: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const name = String(url).replace('/read-path/', '');
      asked.push(name);
      const body = JSON.stringify(files[name]);
      const wait = name.startsWith('days/') ? hold : null;
      if (wait) await wait;
      return new Response(body);
    });
    // Read with no manifest yet; the next read checks it, and that check is held.
    await fetchDayOccurrences<Row>('2025-03-09', null);
    hold = new Promise(resolve => { release = resolve; });
    const read = fetchDayOccurrences<Row>('2025-03-09', null);
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    // The first manifest names a build that deleted a report.
    files['manifest.json'] = manifest('2025-03-10');
    await fetchManifest();
    files['days/2025-03-09.json'] = [day[0]];
    hold = null;
    release();
    expect((await read).map(r => r.id)).toEqual(['inside']);
  });

  test('a read for a newer build makes its own check, and the older build\'s, answering last, changes nothing', async () => {
    let taken = '2025-03-10T20:00:00.000Z';
    let rows: Row[] = day;
    let hold: Promise<void> | null = null;
    let dayRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('manifest.json')) return new Response(JSON.stringify(manifest('2025-03-10', taken)));
      dayRequests++;
      const answer = JSON.stringify(rows);
      const wait = hold;
      if (wait) await wait;
      return new Response(answer);
    });
    await fetchManifest();
    await fetchDayOccurrences<Row>('2025-03-09', null);
    // Build 2: a check starts and is held, answering with build 2's day.
    taken = '2025-03-10T21:00:00.000Z';
    await fetchManifest();
    let release!: () => void;
    hold = new Promise(resolve => { release = resolve; });
    rows = day.slice(0, 2);
    const first = fetchDayOccurrences<Row>('2025-03-09', null);
    await vi.waitFor(() => expect(dayRequests).toBe(2));
    // Build 3 deletes another report while that check is out; a read for it doesn't wait on build 2's.
    taken = '2025-03-10T22:00:00.000Z';
    await fetchManifest();
    hold = null;
    rows = day.slice(0, 1);
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id)).toEqual(['inside']);
    release();
    expect((await first).map(r => r.id)).toEqual(['inside']);
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id)).toEqual(['inside']);
    expect(dayRequests).toBe(3);
  });

  test('with no manifest yet every read of a kept file asks again, but reads of one on its way share it', async () => {
    const {asked} = serveFiles({'days/2025-03-09.json': day});
    await Promise.all([fetchDayOccurrences<Row>('2025-03-09', null), fetchDayOccurrences<Row>('2025-03-09', null)]);
    expect(asked.get('days/2025-03-09.json')).toBe(1);
    await fetchDayOccurrences<Row>('2025-03-09', null);
    expect(asked.get('days/2025-03-09.json')).toBe(2);
  });

  test('no caller can change what another reads', async () => {
    serveFiles({'manifest.json': manifest('2025-03-10'), 'days/2025-03-09.json': day});
    await fetchManifest();
    const first = await fetchDayOccurrences<Row>('2025-03-09', null);
    first[0]!.id = 'changed';
    first.pop();
    expect((await fetchDayOccurrences<Row>('2025-03-09', null)).map(r => r.id)).toEqual(day.map(r => r.id));
  });

  test('a failed read, or a file that doesn\'t parse, is asked for again', async () => {
    let status = 503;
    let body = 'not json';
    let stretchRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('manifest.json')) return new Response(JSON.stringify(manifest('2025-03-10')));
      stretchRequests++;
      return new Response(body, {status});
    });
    await fetchManifest();
    await expect(fetchDayStretches('2025-03-09')).rejects.toThrow(/HTTP 503/);
    status = 200;
    await expect(fetchDayStretches('2025-03-09')).rejects.toThrow(SyntaxError);
    body = JSON.stringify(NO_STRETCHES);
    expect(await fetchDayStretches('2025-03-09')).toEqual(NO_STRETCHES);
    expect(await fetchDayStretches('2025-03-09')).toEqual(NO_STRETCHES);
    expect(stretchRequests).toBe(3);
  });

  test('reads of a file on its way share one request', async () => {
    const {asked} = serveFiles({'stretches/2025-03-09.json': NO_STRETCHES});
    await Promise.all([fetchDayStretches('2025-03-09'), fetchDayStretches('2025-03-09')]);
    expect(asked.get('stretches/2025-03-09.json')).toBe(1);
  });

  test('a file on its way when a new build is named is checked on its next read', async () => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let taken = '2025-03-10T20:00:00.000Z';
    let dayRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('manifest.json')) return new Response(JSON.stringify(manifest('2025-03-10', taken)));
      dayRequests++;
      if (dayRequests === 1) await held;
      return new Response(JSON.stringify(day));
    });
    await fetchManifest();
    const first = fetchDayOccurrences<Row>('2025-03-09', null);
    taken = '2025-03-10T21:00:00.000Z';
    await fetchManifest();
    release();
    await first;
    await fetchDayOccurrences<Row>('2025-03-09', null);
    expect(dayRequests).toBe(2);
  });

  test('the least recently read file goes first once enough are kept', async () => {
    const {asked} = serveFiles({'manifest.json': manifest('2025-08-01')});
    await fetchManifest();
    const days = Array.from({length: 201}, (_, i) => `stretches/${new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)}.json`);
    const read = (name: string) => fetchDayStretches(name.slice('stretches/'.length, -'.json'.length));
    for (const name of days.slice(0, 200)) await read(name);
    await read(days[0]!);
    await read(days[200]!);
    await read(days[0]!);
    await read(days[1]!);
    expect(asked.get(days[0]!)).toBe(1);
    expect(asked.get(days[1]!)).toBe(2);
  });
});

describe('fetchForecasts', () => {
  const text = writeForecasts({
    model: 'made-up', grid: {bbox: [-123, 48, -122, 49], cell: [0.005, 0.005], cols: 200, rows: 200}, full: 0.13,
    horizons: [0, 10], forecasts: [],
  });
  const answers = (...responses: (Response | Error)[]) => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    for (const response of responses)
      fetch.mockImplementationOnce(async () => { if (response instanceof Error) throw response; return response; });
    return fetch;
  };
  const good = () => new Response(text, {headers: {ETag: '"a"'}});

  test('reads the file', async () => {
    const fetch = answers(good());
    expect((await fetchForecasts())!.model).toBe('made-up');
    expect(fetch).toHaveBeenCalledWith('/read-path/forecasts.json');
  });

  test('asks again with the ETag, and keeps the file that has not changed', async () => {
    const fetch = answers(good(), new Response(null, {status: 304}));
    const first = await fetchForecasts();
    expect(await fetchForecasts()).toBe(first);
    expect(fetch).toHaveBeenLastCalledWith('/read-path/forecasts.json', {headers: {'If-None-Match': '"a"'}});
  });

  test.each<[string, Response]>([
    ['missing', new Response(null, {status: 404})],
    ['of another version', new Response(text.replace('"version":1', '"version":2'))],
    ['not JSON', new Response('<!doctype html>')],
  ])('a file %s is no forecasts, and the one before is let go', async (_, response) => {
    const fetch = answers(good(), response, new Response(null, {status: 503}));
    await fetchForecasts();
    expect(await fetchForecasts()).toBeNull();
    expect(await fetchForecasts()).toBeNull();
    expect(fetch).toHaveBeenLastCalledWith('/read-path/forecasts.json');
  });

  test.each([
    ['of another version', text.replace('"version":1', '"version":2')],
    ['not JSON', '<!doctype html>'],
  ])('asks whether a file %s has changed, and it is still no forecasts while it has not', async (_, body) => {
    const fetch = answers(new Response(body, {headers: {ETag: '"b"'}}), new Response(null, {status: 304}));
    expect(await fetchForecasts()).toBeNull();
    expect(await fetchForecasts()).toBeNull();
    expect(fetch).toHaveBeenLastCalledWith('/read-path/forecasts.json', {headers: {'If-None-Match': '"b"'}});
  });

  test('is let go with the other kept files', async () => {
    const fetch = answers(good(), new Response(null, {status: 503}));
    await fetchForecasts();
    forgetKeptFiles();
    expect(await fetchForecasts()).toBeNull();
    expect(fetch).toHaveBeenLastCalledWith('/read-path/forecasts.json');
  });

  test.each<[string, Response | Error]>([
    ['a network failure', new TypeError('offline')],
    ['a server error', new Response(null, {status: 502})],
  ])('%s keeps the last good file', async (_, response) => {
    answers(good(), response);
    const first = await fetchForecasts();
    expect(await fetchForecasts()).toBe(first);
  });

  test('two asks at once share one request', async () => {
    const fetch = answers(good());
    const [a, b] = await Promise.all([fetchForecasts(), fetchForecasts()]);
    expect(a).toBe(b);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
