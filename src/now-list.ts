/**
 * What is happening now (decision 146): the lines of the "Now" list that opens the current day's
 * sidebar, above the day in brief. A line for each species a hydrophone heard lately, and for
 * each group of whales reported lately that no hydrophone's line already speaks for, with how
 * long ago and how likely they are to be there still.
 *
 * How long a line lasts, and which words it gets, come from what followed such reports before
 * (decision 146).
 */
import { distanceKm } from './catalog.ts';
import { observedDate } from './constants.ts';
import { groupName } from './day-brief.ts';
import { isUnconfirmed } from './occurrence.ts';
import { atPlace } from './place.ts';
import { daySegments, endsAt, isArea, isRelayed } from './segments.ts';
import { CETACEA, speciesGroup, speciesName, type Names } from './stretches.ts';
import { displayNameFor, pluralName, taxonGroup, type GroupKey } from './symbology.ts';
import type { DetectionTick, Occurrence, Stretch, StretchDay } from './types.ts';

/** Minutes since the last report for which its line says "likely still there", and after which it is gone. */
type Lasts = {likely: number, gone: number};

/** Heard at a hydrophone: three or more detections in the half hour up to the last one, and fewer. */
const HEARD: Lasts = {likely: 5, gone: 60};
const HEARD_ONCE: Lasts = {likely: 0, gone: 15};
/** Reported by someone: killer whales, and the other whales, which are reported again less often. */
const SEEN_ORCA: Lasts = {likely: 15, gone: 75};
const SEEN_WHALE: Lasts = {likely: 0, gone: 45};

const RUN = 3;
const RUN_MS = 30 * 60_000;

/** The kinds of animal the list is for. Seals, otters and porpoises are about every day, and nothing was measured for them. */
const WHALES: ReadonlySet<GroupKey> = new Set(['orca', 'baleen', 'toothed']);

export type NowLine = {
  /** `hydrophone:<id>:<species>` or `group:<its oldest report>`, for telling the lines apart. */
  key: string,
  title: string,
  /** "at Andrews Bay", "in Haro Strait"; null when the report has no place. */
  where: string | null,
  verb: 'heard' | 'seen',
  /** When they were last heard or seen, in epoch milliseconds. */
  atMs: number,
  /** Likely to be there still, by what followed such reports before; otherwise they may be. */
  likely: boolean,
  /** The kind of animal, whose colour its dot takes. */
  animal: GroupKey,
  /** Drawn hollow, as an unconfirmed report's dot is (decision 080). */
  unconfirmed: boolean,
  /** The hydrophone that heard them, on its own line and on the one a group shares with it; null for whales only reported. */
  hydrophone: {slug: string, name: string} | null,
  /** What a press opens: the stretch's card, or the latest report's. */
  opens: {stretch: Stretch} | {report: Occurrence},
  /**
   * What the forecast it stands for is filed under in forecasts.json (`forecastsFor`): its
   * group's segment, or its hydrophone's key. A group that shares a line with a hydrophone
   * stands for whichever of the two was reported later (decision 149).
   */
  segmentOrKey: string,
  /** When the line leaves the list, if nothing more is heard or seen, in epoch milliseconds. */
  goneAtMs: number,
  /**
   * For a line that stands for its group's segment, when the newest of the reports the build
   * forecasts from ended, in epoch milliseconds: a forecast made before then is out of date.
   */
  reportedToMs?: number,
};

const minutes = (fromMs: number, toMs: number) => Math.max(0, toMs - fromMs) / 60_000;

type Located<T> = {line: T, point: {lon: number, lat: number}, scientificName: string | null};

/** Whether two scientific names can be one species: the same, or one the other's genus or subspecies. */
const sameSpecies = (a: string | null, b: string | null) => !!a && !!b && (`${a} `.startsWith(`${b} `) || `${b} `.startsWith(`${a} `));

type HeardLine = Located<NowLine> & {rangeKm: number, whaleOnly: boolean};

/**
 * Whether a sighting is of what a hydrophone's line is of: the same species, or any whale where
 * the detections name only a whale. The scoring of hydrophones' forecasts asks this too.
 */
export const isOfHeard = (heard: {whaleOnly: boolean, scientificName: string | null}, scientificName: string | null): boolean =>
  heard.whaleOnly || sameSpecies(heard.scientificName, scientificName);

/** The key of a hydrophone's line for one species, which the build's forecasts file keys its forecast by too. */
export const heardKey = (hydrophoneId: string, species: string) => `hydrophone:${hydrophoneId}:${species}`;

/** One hydrophone's detections up to `nowMs` by the species of their stretch, oldest first, as its lines count them. */
export function detectionsBySpecies(h: StretchDay['hydrophones'][number], day: StretchDay, nowMs: number): Map<string, DetectionTick[]> {
  const bySpecies = new Map<string, DetectionTick[]>();
  for (const tick of h.detections) {
    const species = day.stretches[tick[3]]?.species;
    if (species !== undefined && tick[0] * 1000 <= nowMs) bySpecies.set(species, [...(bySpecies.get(species) ?? []), tick]);
  }
  return bySpecies;
}

/**
 * Whether a report can put its group on the list: a whale (see WHALES), alive, and not one that
 * only repeats what a hydrophone heard, which is at a place someone guessed (decision 128; the
 * hydrophone has its own line). The build forecasts from the same reports.
 */
export const isListed = (o: Occurrence): boolean =>
  WHALES.has(taxonGroup(o.taxon.scientific_name)) && !isRelayed(o) && o.vitality !== 'dead';

/**
 * A line for each species each hydrophone heard lately, by that species' own detections (those of
 * only a whale counted on its stretches among them), so one species' calls don't speak for another's.
 */
function heardLines(day: StretchDay, names: Names, nowMs: number): HeardLine[] {
  return day.hydrophones.flatMap(h => {
    return [...detectionsBySpecies(h, day, nowMs)].flatMap(([species, ticks]): HeardLine[] => {
      const last = ticks.at(-1)!;
      const atMs = last[0] * 1000;
      const run = ticks.filter(([at]) => at * 1000 > atMs - RUN_MS);
      const lasts = run.length >= RUN ? HEARD : HEARD_ONCE;
      const age = minutes(atMs, nowMs);
      if (age >= lasts.gone) return [];
      const scientificName = names.get(species)?.inaturalist_scientific_name ?? null;
      const whaleOnly = species === CETACEA;
      // A species whose name hasn't come is kept: what Orcasound's detections name is nearly always a whale.
      if (!whaleOnly && scientificName !== null && !WHALES.has(taxonGroup(scientificName))) return [];
      const name = pluralName(speciesName(names, species));
      return [{
        point: h.location, scientificName, rangeKm: h.hearing_range_m / 1000, whaleOnly,
        line: {
          key: heardKey(h.id, species), title: name.charAt(0).toUpperCase() + name.slice(1), where: `at ${h.name}`, verb: 'heard', atMs,
          likely: age < lasts.likely, animal: speciesGroup(names, species), unconfirmed: !run.some(([, , confirmed]) => confirmed),
          hydrophone: {slug: h.slug, name: h.name}, opens: {stretch: day.stretches[last[3]]!},
          segmentOrKey: heardKey(h.id, species), goneAtMs: atMs + lasts.gone * 60_000,
        },
      }];
    });
  });
}

/**
 * A line for each group of whales reported lately, by its latest report. The groups are the map's
 * (`daySegments`), so a sighting the visitor has just saved, which the build hasn't put in a group
 * yet, is in the one the map joins it to.
 */
function groupLines(sightings: readonly Occurrence[], nowMs: number): Located<NowLine>[] {
  return daySegments([...sightings]).flatMap(({occurrences}) => {
    const reports = occurrences.filter(o => isListed(o) && o.observed_at_ms <= nowMs);
    if (!reports.length) return [];
    const key = occurrences[0]!.id;
    // A bout still going when the clock stands inside it was heard just now.
    const endMs = (o: Occurrence) => Math.min(endsAt(o), nowMs);
    const sorted = reports.toSorted((a, b) => endMs(a) - endMs(b) || (a.id < b.id ? -1 : 1));
    const latest = sorted.at(-1)!;
    const kind = taxonGroup(latest.taxon.scientific_name);
    const heard = isArea(latest);
    const lasts = heard ? HEARD : kind === 'orca' ? SEEN_ORCA : SEEN_WHALE;
    const atMs = endMs(latest), age = minutes(atMs, nowMs);
    const {lon, lat} = latest.location;
    if (age >= lasts.gone || typeof lon !== 'number' || typeof lat !== 'number') return [];
    // The segment as the build named it, which is its oldest published report's `segment`. A
    // sighting of the visitor's own that the build has not published has none.
    const segment = occurrences.find(o => o.segment !== undefined)?.segment ?? key;
    const positions = reports.filter(o => o.location.lon != null && o.location.lat != null);
    return [{
      point: {lon, lat}, scientificName: latest.taxon.scientific_name,
      line: {
        key: `group:${key}`, // Killer whales as the brief names a group; another whale in the singular, as on its map label, since most are alone.
        title: kind === 'orca' ? groupName(sorted).title : displayNameFor(latest.taxon), where: latest.place ? atPlace(latest.place, 'in') : null,
        verb: heard ? 'heard' as const : 'seen' as const, atMs, likely: age < lasts.likely,
        animal: kind, unconfirmed: isUnconfirmed(latest), hydrophone: null, opens: {report: latest},
        segmentOrKey: segment, goneAtMs: atMs + lasts.gone * 60_000, reportedToMs: Math.max(...positions.map(endsAt)),
      },
    }];
  });
}

/**
 * The lines, those likely still there first and each half the newest first, as they stand at
 * `nowMs`; no report or detection after it is read. Which group or species one belongs to is as
 * the build has it today, though, so for a link to a past moment a detection of only a whale may
 * be called by the species whose calls came just after.
 *
 * Whales heard at a hydrophone and a group last reported inside its hearing range are most
 * likely the same animals, and two lines would say there were two events, so they are one line:
 * the group's name, and whichever is later of where it was seen and the hydrophone. A group
 * joins only the nearest such hydrophone's line of its species, or of only a whale, and a line takes
 * only the latest such group.
 */
export function nowLines(sightings: readonly Occurrence[], day: StretchDay, names: Names, nowMs: number): NowLine[] {
  const heard = heardLines(day, names, nowMs);
  const groups = groupLines(sightings, nowMs).sort((a, b) => b.line.atMs - a.line.atMs || (a.line.key < b.line.key ? -1 : 1));
  const lines: NowLine[] = [];
  const joined = new Map<string, NowLine>();
  for (const {line, point, scientificName} of groups) {
    const near = heard
      .filter(h => isOfHeard(h, scientificName))
      .map(h => ({h, km: distanceKm(h.point, point)}))
      .filter(({h, km}) => km <= h.rangeKm)
      .sort((a, b) => a.km - b.km)[0]?.h;
    if (!near || joined.has(near.line.key)) { lines.push(line); continue; }
    const later = line.atMs > near.line.atMs ? line : near.line;
    joined.set(near.line.key, {
      ...later, key: near.line.key, title: line.title, animal: line.animal, where: later.verb === 'seen' ? later.where : near.line.where,
      likely: line.likely || near.line.likely, hydrophone: near.line.hydrophone,
      // The line stays while either of the two would.
      goneAtMs: Math.max(line.goneAtMs, near.line.goneAtMs),
    });
  }
  lines.push(...heard.map(h => joined.get(h.line.key) ?? h.line));
  return lines.sort((a, b) => Number(b.likely) - Number(a.likely) || b.atMs - a.atMs || (a.key < b.key ? -1 : 1));
}

/**
 * The list's lines for the day `date`, the day of the reports and detections given: those of
 * `nowLines` on the day `nowMs` falls in, and none on any other. The page makes them once and
 * gives the same ones to the list and to the map, which shades what they stand for.
 */
export function linesToday(date: string, sightings: readonly Occurrence[], day: StretchDay, names: Names, nowMs: number): NowLine[] {
  return date === observedDate(new Date(nowMs).toISOString()).toString() ? nowLines(sightings, day, names, nowMs) : [];
}
