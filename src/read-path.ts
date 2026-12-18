/**
 * What the site reads: the static files the read-path build writes (decision 056).
 * A day of sightings on the map, and the calendar's counts, read files; the
 * manifest tells an open tab when a new build has landed. A signed-in tab overlays
 * its contributor's own sightings from the write API (write-api.ts, decision 065):
 * the files trail the store by up to a build, and a contributor must see a sighting
 * they just saved (decision 055).
 */

import type { Extent } from './extents.ts';
import { findOccurrenceWith } from './read-path-shard.ts';
import { HAULOUT_SITES_FILE, type AnimalName, type HauloutSite } from './catalog.ts';
import type { BriefMonth, StretchDay } from './types.ts';

/**
 * Where the files are served. Same origin as the page, so the CSP's
 * `connect-src 'self'` already covers it; in development vite.config.js serves
 * a build's export directory here.
 */
export const READ_PATH_BASE = '/read-path/';

type Located = {location: {lon: number | null, lat: number | null} | null};
/** A row as a day file holds it: with the group the build put it in (`segment`, decision 111), unless the build has not published it yet. */
type Grouped = Located & {segment?: string};

/**
 * What the last build covered (scripts/read-path/manifest.ts). Every Pacific
 * day up to and including `covered_through` is in the files; a new
 * `snapshot_taken_at` means a new build.
 */
export type Manifest = {
  version: 1,
  snapshot_taken_at: string,
  covered_through: string,
};

/** A file of the build's, parsed, or null when there is no such file. Any other failure throws, naming the file. */
export async function readJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return await response.json() as T;
}

/** As readJson, for a file every build writes: a missing one is an error too. */
export async function requireJson<T>(url: string): Promise<T> {
  const parsed = await readJson<T>(url);
  if (parsed === null) throw new Error(`${url}: HTTP 404`);
  return parsed;
}

/** The current manifest, or null when nothing has been built yet. Notes which build is current, for the kept files. */
export async function fetchManifest(): Promise<Manifest | null> {
  const url = `${READ_PATH_BASE}manifest.json`;
  const manifest = await readJson<Manifest>(url);
  if (manifest !== null && manifest.version !== 1) throw new Error(`${url}: unknown version ${manifest.version}`);
  noteBuild(manifest?.snapshot_taken_at ?? null);
  return manifest;
}

/**
 * The files a change of day waits for, kept in memory (decision 141), so that going back to a day
 * already seen draws it without asking the server: the day's reports, its stretches and the
 * animal names. The server serves them no-cache (fly/Caddyfile), so the browser's own copy costs a
 * round trip each time even when it is still good.
 *
 * Each kept file is marked with the build that was current when it was read, by the manifest's
 * `snapshot_taken_at`, which every read of the manifest notes. Every build has a new one, every
 * five minutes, though most change few files; so a file from an older build is not let go but
 * checked: the server is asked again, with the browser's copy's ETag, so an unchanged file
 * answers "not modified". A caller that can draw again shows the older copy at once and is told
 * if the check finds the file changed (stale-while-revalidate); any other read waits for the
 * check. A missing file from an older build is always checked first, so a day that wasn't built
 * yet then never shows as quiet or as an error. A file read while no manifest has come back is
 * checked on every read, because which build it came from is unknown.
 *
 * The manifest is written after a build's day files and animal names, so a check after a new
 * manifest gets that build's copy or a newer one. The stretches are written beside the manifest
 * rather than before it (stelis/salishsea.rkt), so a check just after a new manifest can get the
 * build before's: a detection can reach a day gone back to one build late.
 *
 * The text is kept, not what it parses to, so no caller can change another's copy; at most
 * `KEPT_FILES`, the least recently read going first.
 */
type Kept = {
  /** The build that was current when the text was read: undefined before the first manifest. */
  build: string | null | undefined,
  /** The file's text, or null for a file the build has not written. */
  text: Promise<string | null>,
  /** The check under way, which resolves true if the file had changed. */
  check?: Promise<boolean>,
  /** Whether the first request for the file has answered. */
  answered?: boolean,
};

const kept = {
  /** The current build, by its `snapshot_taken_at`; undefined before the first manifest. */
  snapshot: undefined as string | null | undefined,
  /** Counts the builds noted. */
  generation: 0,
  /** By URL, the least recently read first. */
  files: new Map<string, Kept>(),
};

/** Enough for a visitor's back and forth over weeks of days; a day's file is about 15 KB. */
const KEPT_FILES = 200;

/** Whether a kept file is the current build's, so it needs no check. */
function isCurrent(file: Kept): boolean {
  return file.build !== undefined && file.build === kept.snapshot;
}

/** Notes the build a manifest names: a kept file from any other is checked before it is used as current. */
function noteBuild(snapshot: string | null) {
  if (snapshot === kept.snapshot) return;
  kept.snapshot = snapshot;
  kept.generation++;
}

/** Lets every kept file go, as if no manifest had been read: for tests, which serve different files under one URL. */
export function forgetKeptFiles() {
  kept.snapshot = undefined;
  kept.files.clear();
  kept.generation++;
}

/** A file's text, or null when the build has not written it. Any other failure throws, naming the file. */
async function fetchText(url: string): Promise<string | null> {
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return await response.text();
}

/** Lets a kept file go. */
function forgetKept(url: string, file: Kept) {
  if (kept.files.get(url) === file) kept.files.delete(url);
}

/**
 * Asks the server for a kept file again, keeping what it answers; true if the file had changed. One
 * check at a time. A check that fails, or gets a file that doesn't parse, leaves the copy as it was.
 */
function check(url: string, file: Kept): Promise<boolean> {
  file.check ??= (async () => {
    const build = kept.snapshot;
    try {
      const text = await fetchText(url);
      if (text !== null) JSON.parse(text);
      const changed = text !== await file.text.catch(() => undefined);
      file.text = Promise.resolve(text);
      // As of the build current when it was asked for: a newer one noted meanwhile checks it again.
      file.build = build;
      return changed;
    } finally {
      file.check = undefined;
    }
  })();
  return file.check;
}

/** How a read may use a copy kept from an older build. */
export type KeptOptions = {
  /** Given, the copy is used at once and checked after, and this is called if the file had changed. */
  onNewer?: () => void,
  /** Called if that check fails; the copy stays as it was, to be checked again on the next read. */
  onCheckFailed?: (err: unknown) => void,
};

/**
 * As readJson, from memory when the file has been read before. One from an older build is
 * checked first, or, with `onNewer`, used at once and checked after. A failed read, or a file that
 * doesn't parse, isn't kept, so the next read asks again. Reads of a file already on its way
 * share the one request.
 */
async function readKept<T>(url: string, {onNewer, onCheckFailed}: KeptOptions = {}): Promise<T | null> {
  let file = kept.files.get(url);
  if (!file) {
    const asked: Kept = {build: kept.snapshot, text: fetchText(url)};
    asked.text.then(() => { asked.answered = true; }, () => {});
    file = asked;
  }
  // A read that shares a request still under way gets the answer a request of its own would.
  const sharing = !file.answered;
  // Last in the map is the most recently read.
  kept.files.delete(url);
  while (kept.files.size >= KEPT_FILES) kept.files.delete(kept.files.keys().next().value!);
  kept.files.set(url, file);
  let text;
  try {
    const read = file.text;
    text = await read;
    // A check that finished while this read waited has the newer text.
    if (file.text !== read) text = await file.text;
  } catch (err) {
    forgetKept(url, file);
    throw err;
  }
  if (!isCurrent(file) && !(sharing && file.build === kept.snapshot)) {
    if (onNewer && text !== null) {
      check(url, file).then(changed => { if (changed) onNewer(); }, err => onCheckFailed?.(err));
    } else {
      // A check under way for an older build is joined, and then another made for this one.
      for (;;) {
        const build = kept.snapshot;
        await check(url, file);
        if (isCurrent(file) || file.build === build) break;
      }
      text = await file.text;
    }
  }
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    forgetKept(url, file);
    throw err;
  }
}

/**
 * A day's occurrences, newest first, from `days/<date>.json`, in the region: every group with a
 * report inside it, whole (`withinRegion`).
 *
 * A day with no sightings has no file, unless it is recent (quiet-days.ts writes an
 * empty one), and neither does a day no build has reached. The manifest tells them apart: a missing day the last build covered
 * is empty, and any other missing day throws, because an empty list there would
 * say the water was quiet when the truth is we don't know yet. Any other failure
 * throws too, and the caller reports it.
 *
 * The not-built-yet case is its own error, because one caller can do better
 * than report it: a signed-in tab reads its own sightings live, so for the
 * minutes between Pacific midnight and the first build of the new day it shows
 * those alone rather than nothing (salish-xv35.22).
 *
 * With `onNewer`, a copy kept from an older build is given at once and `onNewer` is called if the
 * server's has changed since, for the caller to ask again, or `onCheckFailed` if asking failed;
 * without, the server is asked first.
 */
export class NotBuiltYet extends Error {
  override readonly name = 'NotBuiltYet';
}

export async function fetchDayOccurrences<T extends Grouped>(
  date: string,
  extent: Extent | null,
  options: KeptOptions = {},
): Promise<T[]> {
  const url = `${READ_PATH_BASE}days/${date}.json`;
  const generation = kept.generation;
  let rows = await readKept<T[]>(url, options);
  if (rows === null) {
    const manifest = await fetchManifest();
    // A missing file kept from the build before says nothing about the build the manifest names,
    // which may have the day.
    if (kept.generation !== generation) rows = await readKept<T[]>(url);
    if (rows !== null) return withinRegion(rows, extent);
    // Both are ISO dates, so they compare as strings.
    if (manifest && date <= manifest.covered_through) return [];
    throw new NotBuiltYet(`${url}: not built yet (covered through ${manifest?.covered_through ?? 'nothing'})`);
  }
  return withinRegion(rows, extent);
}

/**
 * The rows of every group with a row inside `extent`, whole, or all of them for none (decision
 * 022, as amended by 134). The build works a day's tracks out over the whole day, so a region
 * shows a group as the whole day draws it: its dots outside the box too, and its line, ties,
 * label and ring, which come from the whole group. Filtering rows one by one would cut a group at
 * the box's edge and leave reports whose links lead out of it. A group is the rows that share a
 * `segment`; a row without one (a tab's own unpublished sighting, or a file from before the build
 * wrote it) is judged on its own place. Inside means `withinExtent`'s test, which the calendar's
 * counts use too, so a day the region shows a group for never counts zero there.
 */
export function withinRegion<T extends Grouped>(rows: T[], extent: Extent | null): T[] {
  if (!extent) return rows;
  const inside = new Set(withinExtent(rows, extent));
  const groups = new Set([...inside].flatMap(r => r.segment === undefined ? [] : [r.segment]));
  return rows.filter(r => inside.has(r) || (r.segment !== undefined && groups.has(r.segment)));
}

/**
 * The rows inside `extent`, or all of them for none. Inclusive on every side, as
 * PostgREST's gte/lte were. A row with no location fails every comparison there, so it
 * is excluded here too.
 */
export function withinExtent<T extends Located>(rows: T[], extent: Extent | null): T[] {
  if (!extent) return rows;
  const [minx, miny, maxx, maxy] = extent;
  return rows.filter(({location}) => {
    const lon = location?.lon ?? null;
    const lat = location?.lat ?? null;
    return lon !== null && lat !== null &&
      lon >= minx && lon <= maxx &&
      lat >= miny && lat <= maxy;
  });
}

/** What a day with no detections reads as: no hydrophone heard anything. */
export const NO_STRETCHES: StretchDay = {hydrophones: [], stretches: [], species: {}};

/**
 * A day's stretches of Orcasound detections, from `stretches/<date>.json` (decision 125).
 * A day with no detections has no file, and neither has a day no build has reached, and
 * both read as no stretches rather than an error, unlike a day's occurrences: the file is
 * an addition to the day, so the map and its list are right without it, and the manifest
 * cannot tell the two cases apart for a day whose detections have not arrived. Any other
 * failure throws, and the caller reports it. `options` as for `fetchDayOccurrences`.
 */
export async function fetchDayStretches(date: string, options: KeptOptions = {}): Promise<StretchDay> {
  return await readKept<StretchDay>(`${READ_PATH_BASE}stretches/${date}.json`, options) ?? NO_STRETCHES;
}

/**
 * The day in brief's file for the month of `date` (`brief/<YYYY-MM>.json`, decision 138): what
 * each day's reports name, and in each region the days since each was last reported. An
 * addition, as the stretches are: a month with no file reads as null, and the brief then gives
 * no reasons. Any other failure throws.
 */
export async function fetchBriefMonth(date: string): Promise<BriefMonth | null> {
  const month = await readJson<unknown>(`${READ_PATH_BASE}brief/${date.slice(0, 7)}.json`);
  // A file of another shape (a page served in its place, a future format) reads as none.
  const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!isObject(month) || !isObject(month['things']) || !isObject(month['days'])) return null;
  // A thing without what the brief reads of it is left out, so it names nothing and is no one's reason.
  const things = Object.fromEntries(Object.entries(month['things']).filter(([, t]) =>
    isObject(t) && typeof t['kind'] === 'string' && typeof t['label'] === 'string' && Array.isArray(t['under'])));
  return {...month, things} as BriefMonth;
}

/**
 * The calendar's day counts for one region, for every day from `from` to `to`
 * inclusive (ISO dates), from the month files under `calendar/` — what the
 * `occurrence_days` call returns for the same range and region. A day with no
 * sightings is absent.
 *
 * The grid always reaches into next month, which no build has covered yet, so a
 * month after the manifest's coverage isn't fetched at all: its days get no
 * circle, as a failed load leaves them today. A missing month within coverage is
 * one with no sightings. With no manifest, nothing is built, and that throws.
 */
export async function fetchCalendarCounts(
  from: string,
  to: string,
  regionSlug: string,
): Promise<Map<string, number>> {
  const manifest = await fetchManifest();
  if (!manifest) throw new Error(`${READ_PATH_BASE}manifest.json: nothing built yet`);
  const coveredMonth = manifest.covered_through.slice(0, 7);
  const counts = new Map<string, number>();
  for (const month of monthsBetween(from, to)) {
    if (month > coveredMonth) break;
    const byRegion = await readJson<Record<string, Record<string, number>>>(`${READ_PATH_BASE}calendar/${month}.json`);
    if (byRegion === null) continue;
    for (const [day, count] of Object.entries(byRegion[regionSlug] ?? {})) {
      if (day >= from && day <= to) counts.set(day, count);
    }
  }
  return counts;
}

/** Every `YYYY-MM` from `from`'s month to `to`'s, inclusive. */
function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let [year, month] = from.slice(0, 7).split('-').map(Number) as [number, number];
  const last = to.slice(0, 7);
  for (;;) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    months.push(key);
    if (key >= last) return months;
    if (++month > 12) { month = 1; year++; }
  }
}

/**
 * The occurrence a `?o=<id>` link names, read from the files: its day from the
 * id index (`ids/<shard>.json`, see read-path-shard.ts), then the occurrence
 * from that day's file, with no region applied — a linked sighting opens even
 * outside the region on screen. Null when the id names no sighting the last
 * build has, which the caller treats as it treats an unknown id; an error when
 * nothing has been built or a fetch fails.
 *
 * A Maplify id in the form used before decision 112 (`maplify:228809`) that the index
 * doesn't hold is looked up in the aliases (`aliases/<shard>.json`), which name the
 * occurrence where one source uses that number. The occurrence returned carries its
 * current id, which the caller writes back to the link; a number two sources use is
 * unknown, as any id the build lacks is.
 */
export async function findOccurrence<T extends Located & {id: string}>(id: string): Promise<T | null> {
  return findOccurrenceWith<T>(id, {
    ids: async shard => {
      const url = `${READ_PATH_BASE}ids/${shard}.json`;
      const days = await readJson<unknown>(url);
      if (days === null && !await fetchManifest()) throw new Error(`${url}: nothing built yet`);
      return days;
    },
    // A build from before the aliases existed has no such file, and an id with none is unknown.
    aliases: shard => readJson<unknown>(`${READ_PATH_BASE}aliases/${shard}.json`),
    day: day => fetchDayOccurrences<T>(day, null),
  });
}

/**
 * Every haul-out site, as the main map's layer draws them, written beside the sites'
 * pages by the build (scripts/read-path/profiles.ts). A missing file is an error, not an
 * empty list: the build always writes it, so its absence means nothing is built.
 */
export async function fetchHauloutSites(): Promise<HauloutSite[]> {
  return requireJson<HauloutSite[]>(`${READ_PATH_BASE}profiles/haulouts/${HAULOUT_SITES_FILE}`);
}

/**
 * Names for specific entities, from the file the build publishes (scripts/read-path/profile-index.ts).
 * A copy kept from an older build is used and checked after: a name that changed shows on the next read.
 */
export async function fetchAnimalNames(entityIds: readonly (string | null)[]): Promise<Map<string, AnimalName>> {
  const wanted = new Set(entityIds.filter((id): id is string => !!id));
  if (!wanted.size) return new Map();
  const url = `${READ_PATH_BASE}animal-names.json`;
  const rows = await readKept<AnimalName[]>(url, {onNewer: () => {}});
  if (rows === null) {
    // Asked for again next time, not answered from memory.
    const file = kept.files.get(url);
    if (file) forgetKept(url, file);
    throw new Error(`${url}: HTTP 404`);
  }
  return new Map(rows.filter(row => wanted.has(row.entity_id)).map(row => [row.entity_id, row]));
}

/**
 * Call `onNewBuild` whenever the manifest names a new snapshot, checking every
 * `intervalMs` while the page is visible, and when it becomes visible again. The first manifest seen is the
 * baseline, not a change. A failed poll is left for the next tick, and so is a
 * new build whose `onNewBuild` resolves false: the snapshot counts as seen only
 * once the page has actually caught up with it. Returns a function that stops
 * the watch.
 */
export function watchManifest(
  onNewBuild: () => boolean | Promise<boolean>,
  {intervalMs = 60_000, isVisible = () => document.visibilityState === 'visible'}: {
    intervalMs?: number,
    isVisible?: () => boolean,
  } = {},
): () => void {
  let seen: string | null | undefined;
  // A failed first poll means the baseline comes from a later one, and a build
  // may have landed in between, so that later baseline counts as a change.
  let missedFirst = false;
  let running = false;
  const tick = async () => {
    // One poll at a time: on a slow connection a poll and its refetch can outlast
    // the interval, and an older one must not land after a newer one.
    if (running || !isVisible()) return;
    running = true;
    try {
      let manifest;
      try {
        manifest = await fetchManifest();
      } catch {
        if (seen === undefined) missedFirst = true;
        return;
      }
      const taken = manifest?.snapshot_taken_at ?? null;
      const changed = seen === undefined ? missedFirst : taken !== seen;
      if (changed && !(await onNewBuild())) return;
      seen = taken;
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  // A tab back from the background may have missed builds, and its kept files would pass as
  // current until the next tick (decision 141): look at once.
  const onVisibility = () => void tick();
  globalThis.document?.addEventListener('visibilitychange', onVisibility);
  return () => {
    clearInterval(timer);
    globalThis.document?.removeEventListener('visibilitychange', onVisibility);
  };
}

