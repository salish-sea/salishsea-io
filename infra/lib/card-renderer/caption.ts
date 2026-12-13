// What a day card says about the sightings in its frame, and the travel lines it draws
// under them. Everything here reads fields the read-path build already wrote into the
// day's file; nothing is worked out again.

import type { Occurrence } from './data.js';
import type { LonLat } from './mercator.js';

/**
 * The water region the sightings were in, as the build names each one ("Puget Sound",
 * "Haro Strait"): the fewest regions, at most two, that hold more than half of the
 * sightings, most first. Null when no region holds them, as when they are spread across
 * the coast, so that a card framed on the whole sea doesn't name one corner of it.
 */
export function placeInFocus(occurrences: readonly Occurrence[]): string | null {
  const counts = new Map<string, number>();
  for (const { place } of occurrences) if (place) counts.set(place, (counts.get(place) ?? 0) + 1);
  // A Map keeps the order names were first seen in, and sort is stable, so a tie goes to the first seen.
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  let held = 0;
  for (let i = 0; i < Math.min(ranked.length, 2); i++) {
    held += ranked[i]![1];
    if (held * 2 > occurrences.length) return ranked.slice(0, i + 1).map(([name]) => name).join(' and ');
  }
  return null;
}

/** A pod's tag as a bout writes it, or a code as the catalogue writes one ("T65A5", "J27s", "CRC56"). */
const NAMED = /^(?:[JKL] pod|[A-Z]{1,4}\d[A-Za-z0-9]*)$/;
const MAX_NAMES = 3;

/** How long the line of animals may run before the card would cut it off (chrome.ts). */
export const MAX_ANIMALS_CHARS = 60;

/**
 * The animals the sightings name, most named first: the pods their text names, then the
 * animals they name with certainty. A possible one ("K pod?") and a population's name
 * ("Southern Resident"), which the species already says, are left out.
 */
function namedAnimals(occurrences: readonly Occurrence[]): string {
  const pods = new Set<string>();
  const codes = new Map<string, number>();
  for (const o of occurrences) {
    for (const pod of o.pods ?? []) pods.add(pod);
    for (const id of o.identifiers ?? []) {
      if (!NAMED.test(id)) continue;
      const pod = id.match(/^([JKL]) pod$/);
      // Reporters pad some codes with a zero ("T046Bs" for T46Bs); one animal is named once.
      const code = id.replace(/^([A-Z]+)0+(?=\d)/, '$1');
      if (pod) pods.add(pod[1]!);
      else codes.set(code, (codes.get(code) ?? 0) + 1);
    }
  }
  const names: string[] = [];
  const letters = [...pods].sort();
  if (letters.length === 1) names.push(`${letters[0]} pod`);
  else if (letters.length > 1) names.push(`${list(letters)} pods`);
  names.push(...[...codes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([code]) => code));
  return names.length > MAX_NAMES ? `${names.slice(0, MAX_NAMES).join(', ')}…` : names.join(', ');
}

/** "J", "J and K", "J, K and L". */
function list(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/**
 * The animals in the frame, a species to an item, most reported first, each with the
 * animals its reports name: "Southern Resident killer whales (J pod) · Humpback whales".
 * Where one species is reported under a general name and a narrower one ("Killer whale"
 * and "Southern Resident killer whale"), the narrower stands for both; where under two
 * narrower ones (Bigg's and Southern Residents), the general one does. Two species under
 * one name are one item. Items that would run past `maxChars` are left off whole, and
 * "and more" says so.
 */
export function animalsInFocus(occurrences: readonly Occurrence[], maxChars = MAX_ANIMALS_CHARS): string | null {
  const bySpecies = new Map<string, Occurrence[]>();
  for (const o of occurrences) {
    const key = o.speciesId != null ? `id:${o.speciesId}` : `name:${o.species}`;
    bySpecies.set(key, [...bySpecies.get(key) ?? [], o]);
  }
  const byName = new Map<string, Occurrence[]>();
  for (const reports of bySpecies.values()) {
    const name = plural(speciesName(reports));
    byName.set(name, [...byName.get(name) ?? [], ...reports]);
  }
  const items = [...byName]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([name, reports]) => {
      const named = namedAnimals(reports);
      return named ? `${name} (${named})` : name;
    });
  if (!items.length) return null;
  let line = items[0]!;
  for (const [i, item] of items.slice(1).entries()) {
    const rest = i + 2 < items.length ? ' · and more' : '';
    // "and more" goes only where it fits: a first item that fills the line stands alone.
    if (`${line} · ${item}${rest}`.length > maxChars) return `${line} · and more`.length > maxChars ? line : `${line} · and more`;
    line = `${line} · ${item}`;
  }
  return line;
}

function speciesName(reports: readonly Occurrence[]): string {
  const counts = new Map<string, number>();
  for (const { species } of reports) counts.set(species, (counts.get(species) ?? 0) + 1);
  const names = [...counts.keys()];
  const general = names.filter(n => names.some(m => m !== n && m.toLowerCase().endsWith(` ${n.toLowerCase()}`)));
  const narrow = names.filter(n => !general.includes(n));
  if (narrow.length === 1) return narrow[0]!;
  if (general.length) return general.reduce((a, b) => (a.length <= b.length ? a : b));
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
}

/** The card's plural, as its occurrence caption has always made it ("3 Orcas"). */
const plural = (name: string) => (name.endsWith('s') ? name : `${name}s`);

/**
 * What the map draws for each travel segment (src/segments.ts, decisions 126 and 134), worked
 * out the same way, since this bundle cannot import it (it needs turf and the map's modules):
 * the line along the reports' links (`follows`, and `meets` where two branches meet), from each
 * sighting to the nearest sighting back along what it follows, a report that is an area
 * (`areaM`) or only relays a hydrophone (`relays`, decision 128) passed over; the build's legs by
 * sea along those hops; on each chain of the track (from a report nothing in the track follows,
 * back to where the track begins), a tie from the last sighting to the edge of the range of the
 * bout at the chain's end, and one at its start, where the build published them and they still
 * join the sightings; and the head, on the chain whose newest sighting is the track's latest,
 * which is the bout at the end of a tie, drawn at the tie's end, else the last sighting. A track
 * whose reports carry no links, or whose links lead to a report the day lacks, is linked in time
 * order. test/track-drawing.json holds the cases that src/areas.test.ts and caption.test.ts both
 * run, and src/card-drawing.test.ts gives the two the same days, which keeps them in step.
 */
export interface SegmentDrawing {
  /** The line along the links, in pieces where a gap or a fork starts one (decisions 126 and 134); none with no hop. */
  lines: LonLat[][];
  ties: LonLat[][];
  /** The report the label is on and its dot at the head's mark; `at` is the tie's end where the head is drawn away from the report. */
  head: { id: string; at?: LonLat };
}

const endsAt = (o: Occurrence) => Date.parse(o.observedUntil ?? o.observedAt);
const ms = (o: Occurrence) => Date.parse(o.observedAt);
const oldestFirst = (a: Occurrence, b: Occurrence) => ms(a) - ms(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const isArea = (o: Occurrence) => (o.areaM ?? 0) > 0;
const isRelayed = (o: Occurrence) => !!o.relays;
const isSighting = (o: Occurrence) => !isArea(o) && !isRelayed(o);
const at = (p: [number, number]): LonLat => ({ lon: p[0], lat: p[1] });

type Link = { follows?: Occurrence; meets?: Occurrence };
/** A day's links by report id, and the reports at which a track forks. */
interface Links { of: Map<string, Link>; forks: Set<string> }

function timeOrder(reports: readonly Occurrence[]): [Occurrence, Link][] {
  const sorted = [...reports].sort(oldestFirst);
  return sorted.map((r, i) => [r, i > 0 ? { follows: sorted[i - 1]! } : {}]);
}

/** As src/segments.ts's makeLinks: a fork is a report two reports `follow` within an hour of it; a meet is none. */
function makeLinks(entries: Iterable<[Occurrence, Link]>): Links {
  const of = new Map<string, Link>();
  const soon = new Map<string, number>();
  for (const [report, link] of entries) {
    of.set(report.id, link);
    if (link.follows && ms(report) - ms(link.follows) <= 60 * 60 * 1000) soon.set(link.follows.id, (soon.get(link.follows.id) ?? 0) + 1);
  }
  return { of, forks: new Set([...soon].filter(([, n]) => n > 1).map(([id]) => id)) };
}

/**
 * The links of a day's tracks, as src/segments.ts's dayLinks makes them: a track's reports' own,
 * where some report has one and every link names a report of the day that is older (by time,
 * then by id), else its reports in time order.
 */
function dayLinks(tracks: readonly (readonly Occurrence[])[]): Links {
  const byId = new Map(tracks.flatMap(t => t.map(o => [o.id, o] as const)));
  const older = (o: Occurrence, id: string | undefined) => {
    if (id === undefined) return true;
    const target = byId.get(id);
    return target !== undefined && oldestFirst(target, o) < 0;
  };
  const entries: [Occurrence, Link][] = [];
  for (const reports of tracks) {
    if (!reports.some(o => o.follows !== undefined) || !reports.every(o => older(o, o.follows) && older(o, o.meets))) {
      entries.push(...timeOrder(reports));
      continue;
    }
    for (const o of reports) entries.push([o, {
      ...(o.follows !== undefined && { follows: byId.get(o.follows)! }),
      ...(o.meets !== undefined && { meets: byId.get(o.meets)! }),
    }]);
  }
  return makeLinks(entries);
}

/** The nearest sighting back along a report's `follows` (or `meets`), past areas and relayed reports. */
function sightingBefore(report: Occurrence, links: Links, via: 'follows' | 'meets'): Occurrence | undefined {
  let cur = links.of.get(report.id)?.[via];
  while (cur && !isSighting(cur)) cur = links.of.get(cur.id)?.follows;
  return cur;
}

type Chain = { reports: Occurrence[]; notEnd: Set<string>; first: boolean };

/**
 * A track's chains, oldest first within each, cut at the track's edge, with the areas at or before the chain's
 * last fork, which end neither branch, and whether it holds the track's oldest report (only that branch has the start tie).
 */
function chainsOf(reports: readonly Occurrence[], links: Links): Chain[] {
  const members = new Set(reports.map(o => o.id));
  const followed = new Set<string>();
  for (const o of reports) {
    const before = links.of.get(o.id)?.follows;
    if (before && members.has(before.id)) followed.add(before.id);
  }
  const oldest = reports.reduce((a, b) => oldestFirst(a, b) <= 0 ? a : b);
  return reports.filter(o => !followed.has(o.id)).map(tip => {
    const chain: Occurrence[] = [];
    for (let cur: Occurrence | undefined = tip; cur && members.has(cur.id); cur = links.of.get(cur.id)?.follows) chain.unshift(cur);
    let lastFork = -1;
    chain.forEach((r, i) => { if (links.forks.has(r.id)) lastFork = i; });
    return { reports: chain, notEnd: new Set(chain.slice(0, lastFork + 1).filter(isArea).map(r => r.id)), first: chain.includes(oldest) };
  });
}

/** One chain's ties, as the map keeps them, and its end area when that has a tie. */
function chainTies({ reports: chain, notEnd, first: firstBranch }: Chain) {
  const sightings = chain.filter(isSighting);
  if (sightings.length < 2) return {};
  const first = sightings[0]!, last = sightings[sightings.length - 1]!;
  const areas = chain.filter(isArea);
  const endArea = areas.filter(o => endsAt(o) > ms(last) && !notEnd.has(o.id))
    .reduce<Occurrence | undefined>((best, o) => !best || endsAt(o) > endsAt(best) || (endsAt(o) === endsAt(best) && o.id > best.id) ? o : best, undefined);
  const startArea = !firstBranch ? undefined : areas.filter(o => ms(o) < ms(first))
    .reduce<Occurrence | undefined>((best, o) => !best || ms(o) < ms(best) || (ms(o) === ms(best) && o.id < best.id) ? o : best, undefined);
  return {
    ...(startArea?.tieStart && startArea.tieStart.length >= 2 && near(startArea.tieStart.at(-1)!, first.location!) && { start: { area: startArea, tie: startArea.tieStart } }),
    ...(endArea?.tie && endArea.tie.length >= 2 && near(endArea.tie[0]!, last.location!) && { end: { area: endArea, tie: endArea.tie } }),
  };
}

/** One segment's drawing; `reports` are all its reports, in any order; `links`, the day's, else its reports in time order. */
export function drawSegment(reports: readonly Occurrence[], links: Links = dayLinks([reports.filter(o => o.location)])): SegmentDrawing {
  const sorted = reports.filter(o => o.location).sort(oldestFirst);
  // The line: a hop to each sighting from the nearest sighting back along each link. A hop continues
  // the piece that ends at its first report, if none has yet; at a meet, the `follows` hop's piece goes on.
  const lines: LonLat[][] = [];
  const open = new Map<string, LonLat[]>();
  for (const to of sorted.filter(isSighting)) {
    for (const via of ['follows', 'meets'] as const) {
      if (via === 'follows' && to.gap) continue;
      const from = sightingBefore(to, links, via);
      if (!from?.location) continue;
      const route = via === 'follows' ? to.leg : to.meetLeg;
      // A leg runs from the hop's first sighting; one that starts elsewhere is drawn straight.
      const hop = [from.location, ...(route && route.length > 2 && near(route[0]!, from.location) ? route.slice(1, -1).map(at) : []), to.location!];
      let line = open.get(from.id);
      if (line) { line.push(...hop.slice(1)); open.delete(from.id); }
      else { line = [...hop]; lines.push(line); }
      if (via === 'follows') open.set(to.id, line);
    }
  }
  const chains = chainsOf(sorted, links);
  const all = chains.map(chainTies);
  const once = (list: ({ area: Occurrence; tie: [number, number][] } | undefined)[]) =>
    [...new Map(list.flatMap(t => t ? [[t.area.id, t] as const] : [])).values()].map(t => t.tie.map(at));
  const ties = [...once(all.map(t => t.start)), ...once(all.map(t => t.end))];
  // The head's chain: the one whose newest sighting is the track's latest (else whose newest report not relayed is, else whose newest report is).
  const key = (c: Occurrence[]) => [c.filter(isSighting).at(-1), c.filter(o => !isRelayed(o)).at(-1), c.at(-1)];
  const later = (a: Occurrence[], b: Occurrence[]) => {
    const [x, y] = [key(a), key(b)];
    for (let i = 0; i < x.length; i++) {
      if (x[i] === y[i]) continue;
      if (!x[i]) return false;
      if (!y[i]) return true;
      return oldestFirst(x[i]!, y[i]!) > 0;
    }
    return false;
  };
  const headAt = chains.reduce((best, c, i) => later(c.reports, chains[best]!.reports) ? i : best, 0);
  const chain = chains[headAt]!.reports;
  const endTie = all[headAt]!.end;
  // With no sighting: the latest report that is not relayed (a bout), and the last only when every report is relayed.
  const head = endTie ? { id: endTie.area.id, at: at(endTie.tie.at(-1)!) }
    : { id: (chain.filter(isSighting).at(-1) ?? [...chain].reverse().find(o => !isRelayed(o)) ?? chain.at(-1)!).id };
  return { lines, ties, head };
}

/** Each segment's drawing, by the segment's id, the day's reports linked together. A report with no `segment` or no position is left out. */
export function segmentDrawings(occurrences: readonly Occurrence[]): Map<string, SegmentDrawing> {
  const bySegment = new Map<string, Occurrence[]>();
  for (const o of occurrences) {
    if (o.segment === undefined || !o.location) continue;
    bySegment.set(o.segment, [...bySegment.get(o.segment) ?? [], o]);
  }
  const links = dayLinks([...bySegment.values()]);
  return new Map([...bySegment].map(([id, reports]) => [id, drawSegment(reports, links)]));
}

function drawings(occurrences: readonly Occurrence[]): SegmentDrawing[] {
  return [...segmentDrawings(occurrences).values()];
}

/** Each segment's line and its ties, as the map draws them: sightings only. */
export function travelLines(occurrences: readonly Occurrence[]): { lines: LonLat[][]; ties: LonLat[][] } {
  const all = drawings(occurrences);
  return { lines: all.flatMap(d => d.lines), ties: all.flatMap(d => d.ties) };
}

const near = ([lon, lat]: [number, number], p: LonLat) => Math.abs(lon - p.lon) < 1e-5 && Math.abs(lat - p.lat) < 1e-5;

/** The head of each segment, and where it is drawn when that is not at the report (the end of a tie). */
export function segmentHeads(occurrences: readonly Occurrence[]): Map<string, LonLat | null> {
  return new Map(drawings(occurrences).map(d => [d.head.id, d.head.at ?? null]));
}
