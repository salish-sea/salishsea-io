/**
 * The day in brief (decision 138): the few lines at the top of the day's list that say what
 * happened. A line for each killer whale group (a segment, as the build wrote it), named as
 * the map names its track, with where it was last reported; a line for each other animal that
 * is new; the rest counted in a sentence.
 *
 * What is new comes from the build's month file (scripts/read-path/brief.ts): for each report,
 * what it names (a species, population, pod or matriline, rolled up through the register), and
 * for each region the days since each was last reported there. This module only reads it. A
 * thing with no gap in the file (a report outside the region's box, a disputed one, a sighting
 * the visitor saved since the last build) gives no reason; so does a missing file.
 */
import { distanceKm } from './catalog.ts';
import { isUnconfirmed } from './occurrence.ts';
import { atPlace } from './place.ts';
import { displayNameFor, GROUPS, identifiersBeyond, inSentence, labelForSegment, pluralName, segmentNoun, taxonGroup } from './symbology.ts';
import type { BriefMonth, BriefThing, Occurrence } from './types.ts';

/** A thing is new when it had not been reported in the region for this many days or more (Peter, 2026-12-16). */
export const NEW_AFTER_DAYS = 14;

/** Groups of one name whose last reports are this close are one line (decision 138: Carr Inlet, 13 km). */
export const SAME_WATERS_KM = 15;

export type BriefReport = Pick<Occurrence, 'id' | 'taxon' | 'identifiers' | 'observed_at' | 'place' | 'location' | 'confirmation' | 'provider_slug'>
  & {segment?: string};

export type BriefLine = {
  /** Its address in `b=`: `group:<a report's id>` for killer whales, `species:<name>` for the rest. */
  key: string,
  /** Its reports, oldest first. */
  ids: string[],
  /** Its dot's data colour, the map's for its kind of animal (decision 029). */
  colour: string,
  /** Whether its newest report is unconfirmed, which draws the dot hollow, as on a card (decision 080). */
  unconfirmed: boolean,
  title: string,
  /** "in Carr Inlet", "the latest in Haro Strait", "heard at Andrews Bay"; null when no report has a place. */
  where: string | null,
  /** Why it is news: "J pod: the first in 14 days"; null when it isn't. */
  reason: string | null,
  /** Its newest report's time. */
  at: string,
};

export type DayBrief = {
  /** A line for each killer whale group, newest first. */
  groups: BriefLine[],
  /** A line for each other animal that is new, newest first. */
  novel: BriefLine[],
  /** The other animals, by how many reports, most first. */
  rest: BriefLine[],
};

type Gaps = Record<string, number | null>;

/** "the first in 14 days", or "the first on record" for a thing never reported before in the region. */
function since(gap: number | null): string {
  return gap === null ? 'the first on record' : `the first in ${gap} days`;
}

/** How a thing reads in a killer whale line's reason: "the T65As", "J pod", "Bigg's killer whales". */
function thingNoun(thing: BriefThing): string {
  switch (thing.kind) {
    case 'matriline': return `the ${thing.label}`;
    case 'pod': return thing.label;
    case 'community': return `${thing.label}s`;
    case 'ecotype': return `${thing.label} killer whales`;
    case 'species': return pluralName(thing.label);
    // A kind a later build adds reads as its label.
    default: return thing.label;
  }
}

/**
 * The thing that makes these reports news, and its gap: among what they name with a gap of at
 * least NEW_AFTER_DAYS (or none before), the most specific (the T65As rather than the T65s, J
 * pod rather than the Southern Residents), and of those the one never reported before, else the
 * longest away. Null when nothing they name is news.
 */
export function newsOf(ids: readonly string[], named: ReadonlyMap<string, readonly string[]>, gaps: Gaps,
  things: Readonly<Record<string, BriefThing>>, kinds?: ReadonlySet<BriefThing['kind']>): {thing: string, gap: number | null} | null {
  const candidates = [...new Set(ids.flatMap(id => named.get(id) ?? []))].filter(thing => {
    if (!(thing in gaps) || !things[thing]) return false;
    if (kinds && !kinds.has(things[thing].kind)) return false;
    const gap = gaps[thing]!;
    return gap === null || gap >= NEW_AFTER_DAYS;
  });
  const covered = new Set(candidates.flatMap(thing => things[thing]!.under));
  const ranked = candidates.filter(thing => !covered.has(thing))
    .map(thing => ({thing, gap: gaps[thing]!}))
    .sort((a, b) => (b.gap ?? Infinity) - (a.gap ?? Infinity) || (a.thing < b.thing ? -1 : 1));
  return ranked[0] ?? null;
}

/** A name at the start of a line: "Killer whales", not "killer whales". */
const capitalised = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** The place the reports were last given at: the newest report's, or the newest with one. */
function lastPlace(reports: readonly BriefReport[]): string | null {
  for (let i = reports.length - 1; i >= 0; i--)
    if (reports[i]!.place) return reports[i]!.place!;
  return null;
}

/** The newest report with a point. */
function lastPoint(reports: readonly BriefReport[]): {lon: number, lat: number} | null {
  for (let i = reports.length - 1; i >= 0; i--) {
    const {lon, lat} = reports[i]!.location ?? {};
    if (typeof lon === 'number' && typeof lat === 'number') return {lon, lat};
  }
  return null;
}

/**
 * A group's title, "Bigg's killer whales (T109s, T65A5)", "J pod", "Killer whales", and what it
 * names in an order that doesn't depend on the reports': two groups naming the same animals
 * are the same name, whichever was reported first.
 */
export function groupName(reports: readonly BriefReport[]): {title: string, names: string} {
  const title = (rows: readonly BriefReport[]) => {
    const label = labelForSegment(rows);
    const beyond = [...new Set(identifiersBeyond(label, rows.flatMap(r => r.identifiers ?? [])))];
    return `${capitalised(segmentNoun(label))}${beyond.length ? ` (${beyond.join(', ')})` : ''}`;
  };
  // The name the map would give the same reports had they come in another order: each
  // report's names sorted, and the reports sorted by them.
  const sorted = reports
    .map(r => ({...r, identifiers: [...(r.identifiers ?? [])].sort()}))
    .sort((a, b) => {
      const ka = `${a.taxon.scientific_name}\n${a.identifiers.join('\n')}`, kb = `${b.taxon.scientific_name}\n${b.identifiers.join('\n')}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  return {title: title(reports), names: title(sorted)};
}

/** For each report, what the build says it names that day. */
function namedBy(month: BriefMonth | null, date: string): Map<string, string[]> {
  const named = new Map<string, string[]>();
  for (const [thing, ids] of Object.entries(month?.days?.[date]?.reports ?? {}))
    if (Array.isArray(ids)) for (const id of ids) named.set(id, [...(named.get(id) ?? []), thing]);
  return named;
}

const SPECIES_ONLY: ReadonlySet<BriefThing['kind']> = new Set(['species']);

/**
 * The day in brief for `sightings` (the region's, as the list shows them), from the month's
 * file (null when it is missing or hasn't loaded) and the region's slug.
 */
export function dayBrief(sightings: readonly BriefReport[], month: BriefMonth | null, date: string, region: string): DayBrief {
  const byTime = [...sightings].sort((a, b) => a.observed_at.localeCompare(b.observed_at) || (a.id < b.id ? -1 : 1));
  const named = namedBy(month, date);
  // Read with care: a file of a later format may lack a part, and the brief must not break the list.
  const regional: unknown = month?.days?.[date]?.gaps?.[region];
  const gaps: Gaps = typeof regional === 'object' && regional !== null && !Array.isArray(regional) ? regional as Gaps : {};
  const things = month?.things ?? {};
  const isOrca = (r: BriefReport) => taxonGroup(r.taxon.scientific_name) === 'orca';

  // Killer whales: a line for each group.
  const segments = new Map<string, BriefReport[]>();
  for (const r of byTime) if (isOrca(r)) {
    const key = r.segment ?? r.id;
    segments.set(key, [...(segments.get(key) ?? []), r]);
  }
  type Group = {title: string, names: string, place: string | null, point: {lon: number, lat: number} | null, reports: BriefReport[]};
  // Groups of the same name whose last reports are in the same waters are one line, listing
  // both (decision 138): the same animals spread out, or a report placed wrong.
  const merged: Group[] = [];
  for (const reports of segments.values()) {
    const group: Group = {...groupName(reports), place: lastPlace(reports), point: lastPoint(reports), reports};
    const same = merged.find(g => g.names === group.names && g.place !== null && g.place === group.place
      && g.point && group.point && distanceKm(g.point, group.point) <= SAME_WATERS_KM);
    if (!same) { merged.push(group); continue; }
    same.reports = [...same.reports, ...reports].sort((a, b) => a.observed_at.localeCompare(b.observed_at) || (a.id < b.id ? -1 : 1));
    same.title = groupName(same.reports).title;
    same.place = lastPlace(same.reports);
    same.point = lastPoint(same.reports);
  }
  const groups = merged.map(({title, place, reports}): BriefLine => {
    const newest = reports.at(-1)!;
    const ids = reports.map(r => r.id);
    const news = newsOf(ids, named, gaps, things);
    // Only heard: a group of Orcasound bouts is at its hydrophone, as a stretch's card says.
    const heard = reports.every(r => r.provider_slug === 'orcasound');
    return {
      key: `group:${ids[0]}`, ids, colour: GROUPS.orca.color, unconfirmed: isUnconfirmed(newest), title,
      where: place ? (heard ? `heard ${atPlace(place, 'at')}` : atPlace(place, 'in')) : null,
      reason: news ? `${thingNoun(things[news.thing]!)}: ${since(news.gap)}` : null,
      at: newest.observed_at,
    };
  }).sort((a, b) => b.at.localeCompare(a.at));

  // Other animals: a line for each name, new or not.
  const byName = new Map<string, BriefReport[]>();
  for (const r of byTime) if (!isOrca(r)) {
    const name = displayNameFor(r.taxon);
    byName.set(name, [...(byName.get(name) ?? []), r]);
  }
  const novel: BriefLine[] = [], rest: BriefLine[] = [];
  for (const [name, reports] of byName) {
    const newest = reports.at(-1)!;
    const ids = reports.map(r => r.id);
    const news = newsOf(ids, named, gaps, things, SPECIES_ONLY);
    const place = lastPlace(reports);
    const several = reports.length > 1;
    const line: BriefLine = {
      key: `species:${name}`, ids, colour: GROUPS[taxonGroup(newest.taxon.scientific_name)].color,
      unconfirmed: isUnconfirmed(newest), title: several ? capitalised(pluralName(name)) : name,
      where: several ? `${reports.length} reports${place ? `, the latest ${atPlace(place, 'in')}` : ''}` : place ? atPlace(place, 'in') : null,
      reason: news ? since(news.gap) : null, at: newest.observed_at,
    };
    (line.reason ? novel : rest).push(line);
  }
  novel.sort((a, b) => b.at.localeCompare(a.at));
  rest.sort((a, b) => b.ids.length - a.ids.length || a.key.localeCompare(b.key));
  return {groups, novel, rest};
}

/**
 * The line a `b=` key names in today's brief: a species' line by its key, a group's as the line
 * that holds the report the key names, since a group's first report changes when an earlier one
 * arrives or two groups become one line. Null when nothing matches.
 */
export function lineFor(brief: DayBrief, key: string): BriefLine | null {
  const lines = [...brief.groups, ...brief.novel, ...brief.rest];
  if (key.startsWith('group:')) {
    const id = key.slice('group:'.length);
    return brief.groups.find(line => line.ids.includes(id)) ?? null;
  }
  return lines.find(line => line.key === key) ?? null;
}

/** A line's text, as one run: "J pod heard at Andrews Bay". */
export function lineText(line: BriefLine): string {
  return line.where ? `${line.title} ${line.where}` : line.title;
}

/** An animal counted in "Also reported": "harbour seals (27 reports)", "a river otter". */
export function restText(line: BriefLine): string {
  const name = line.title;
  return line.ids.length === 1 ? `${inSentence(name)} (1 report)` : `${pluralName(name)} (${line.ids.length} reports)`;
}
