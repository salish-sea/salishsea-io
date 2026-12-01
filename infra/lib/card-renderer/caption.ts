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
 * What the map draws for each travel segment (src/segments.ts, decision 126), worked out the
 * same way, since this bundle cannot import it (it needs turf and the map's modules): the line
 * through the segment's sightings, a report that is an area (`areaM`) or only relays a hydrophone
 * (`relays`, decision 128) left out; the build's
 * legs by sea between consecutive sightings; a tie from the last sighting to the edge of the
 * range of the bout at the track's end, and one at its start, where the build published them
 * and they still join the sightings; and the head, which is the bout at the end of a tie,
 * drawn at the tie's end, else the last sighting. test/track-drawing.json holds the cases that
 * src/areas.test.ts and caption.test.ts both run, which keeps the two in step.
 */
export interface SegmentDrawing {
  /** The line through the sightings, in pieces where a gap cuts it (decision 126); none with fewer than two sightings. */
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
const at = (p: [number, number]): LonLat => ({ lon: p[0], lat: p[1] });

/** One segment's drawing; `reports` are all its reports, in any order. */
export function drawSegment(reports: readonly Occurrence[]): SegmentDrawing {
  const sorted = reports.filter(o => o.location).sort(oldestFirst);
  const sightings = sorted.filter(o => !isArea(o) && !isRelayed(o));
  const lines: LonLat[][] = [];
  const ties: LonLat[][] = [];
  let tieEnd: LonLat | undefined;
  let endArea: Occurrence | undefined;
  if (sightings.length >= 2) {
    let line: LonLat[] = [];
    sightings.forEach((r, i) => {
      // No line from the sighting before: start a new piece.
      if (i > 0 && r.gap) { lines.push(line); line = []; }
      // A leg runs from the sighting before this one; one that starts elsewhere is drawn straight.
      else if (i > 0 && r.leg && r.leg.length > 2 && near(r.leg[0]!, sightings[i - 1]!.location!))
        line.push(...r.leg.slice(1, -1).map(at));
      line.push(r.location!);
    });
    lines.push(line);
    for (let i = lines.length - 1; i >= 0; i--) if (lines[i]!.length < 2) lines.splice(i, 1);
    const first = sightings[0]!, last = sightings[sightings.length - 1]!;
    const areas = sorted.filter(isArea);
    endArea = areas.filter(o => endsAt(o) > ms(last))
      .reduce<Occurrence | undefined>((best, o) => !best || endsAt(o) > endsAt(best) || (endsAt(o) === endsAt(best) && o.id > best.id) ? o : best, undefined);
    const startArea = areas.filter(o => ms(o) < ms(first))
      .reduce<Occurrence | undefined>((best, o) => !best || ms(o) < ms(best) || (ms(o) === ms(best) && o.id < best.id) ? o : best, undefined);
    if (startArea?.tieStart && startArea.tieStart.length >= 2 && near(startArea.tieStart.at(-1)!, first.location!))
      ties.push(startArea.tieStart.map(at));
    if (endArea?.tie && endArea.tie.length >= 2 && near(endArea.tie[0]!, last.location!)) {
      ties.push(endArea.tie.map(at));
      tieEnd = at(endArea.tie.at(-1)!);
    }
  }
  const lastSighting = sightings.at(-1);
  // With no sighting: the latest report that is not relayed (a bout), and the last only when every report is relayed.
  const fallback = [...sorted].reverse().find(o => !isRelayed(o)) ?? sorted.at(-1)!;
  const head = tieEnd && endArea ? { id: endArea.id, at: tieEnd } : { id: (lastSighting ?? fallback).id };
  return { lines, ties, head };
}

function drawings(occurrences: readonly Occurrence[]): SegmentDrawing[] {
  const bySegment = new Map<string, Occurrence[]>();
  for (const o of occurrences) {
    if (o.segment === undefined || !o.location) continue;
    bySegment.set(o.segment, [...bySegment.get(o.segment) ?? [], o]);
  }
  return [...bySegment.values()].map(drawSegment);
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
