/**
 * What the browser shows of a day's stretches of Orcasound detections (decision 125). The
 * build decides everything about them (which detections, which species, the counts, the
 * bouts: scripts/read-path/stretches.ts); this module only turns the file's rows into
 * words, lines and an address. Nothing here sorts a detection into a stretch again.
 */

import { observedClock, type Extent } from './constants.ts';
import type { AnimalName } from './catalog.ts';
import { GROUPS, taxonGroup } from './symbology.ts';
import type { Occurrence, Stretch, StretchDay, StretchHydrophone } from './types.ts';

/** Cetacea, the "species" of a detection that claims only a whale (src/types.ts's `Stretch`). */
export const CETACEA = 'SSA:0000934';

/** Names for the entities a day's file mentions, as `fetchAnimalNames` returns them. */
export type Names = ReadonlyMap<string, AnimalName>;

/** The most lines a hydrophone's mark shows (decision 125). */
export const MARK_LINES = 3;

/**
 * Data colours for the strip of a hydrophone's day and the marks (decision 125): a species
 * is drawn in the colour of its taxon group on the map (decision 029), so a humpback is
 * the blue of a humpback's dot. What a detection's tick says besides is whether anyone has
 * confirmed it: a confirmed one is filled, an unconfirmed one is white inside and edged in
 * the species' colour, as an unconfirmed report's dot is (decision 080), not faded.
 */
export function speciesColour(names: Names, species: string): string {
  return GROUPS[taxonGroup(names.get(species)?.inaturalist_scientific_name ?? null)].color;
}

/**
 * How opaque a bout's span is under a strip's ticks: a bout is a moderator's span, drawn as a
 * bar in its species' colour (a data colour, as above), light enough that the ticks it
 * contains show through.
 */
export const BOUT_ALPHA = 0.28;

/** A species' name as the register's file gives it, "Whale" for Cetacea as decision 125 says. */
export function speciesName(names: Names, species: string): string {
  if (species === CETACEA) return 'Whale';
  return names.get(species)?.common_name ?? 'Whale';
}

/** "Southern Resident killer whale" is a Southern Resident on a line that already says killer whale. */
const ecotypeName = (name: string): string => name.replace(/ killer whales?$/i, '');

/** One taxon a stretch's detections claim: an ecotype of a killer whale, or the species itself. */
export type TaxonPart = {
  taxon: string;
  label: string;
  /** Under the species (an ecotype) rather than the species itself. */
  ecotype: boolean;
  detections: number;
  confirmed: number;
};

/**
 * The taxa of a stretch, a person's confirmed answers first and the detectors' unanswered
 * claims after them, each group the larger first (decision 125).
 */
export function taxonParts(stretch: Pick<Stretch, 'taxa' | 'species'>, names: Names): TaxonPart[] {
  return Object.entries(stretch.taxa)
    .map(([taxon, {detections, confirmed}]): TaxonPart => {
      const ecotype = taxon !== stretch.species;
      const label = ecotype ? ecotypeName(names.get(taxon)?.common_name ?? speciesName(names, taxon)) : speciesName(names, taxon);
      return {taxon, label, ecotype, detections, confirmed};
    })
    .sort((a, b) => Number(b.confirmed > 0) - Number(a.confirmed > 0) || b.detections - a.detections || a.label.localeCompare(b.label));
}

/**
 * What a line of the mark or a card calls its animals: the ecotypes where the detections
 * name any, each confirmed one plainly and each unanswered claim hedged with a question
 * mark (decisions 054, 121), else the species' name.
 */
export function animalsLabel(stretch: Pick<Stretch, 'taxa' | 'species'>, names: Names): string {
  const ecotypes = taxonParts(stretch, names).filter(part => part.ecotype);
  return ecotypes.length
    ? ecotypes.map(part => part.confirmed > 0 ? part.label : `${part.label}?`).join(', ')
    : speciesName(names, stretch.species);
}

/** The Pacific clock times of a stretch: "04:17–07:48", or one time for a single detection. */
export function stretchClock({started_at, ended_at}: Pick<Stretch, 'started_at' | 'ended_at'>): string {
  const from = observedClock(started_at);
  const to = observedClock(ended_at);
  return from === to ? from : `${from}–${to}`;
}

/** One line of a hydrophone's mark: a species, with its latest stretch. */
export type MarkLine = {
  species: string;
  /** The species' stretch heard most recently that day, which the line opens. */
  stretch: Stretch;
  name: string;
  animals: string;
  clock: string;
  /** How many of the species' stretches that day came before this one. */
  earlier: number;
  /** Its detections that day that nobody has confirmed. */
  unconfirmed: number;
  /** Any detection of the species that day is confirmed. A line with none is drawn as unconfirmed. */
  confirmed: boolean;
};

/**
 * The lines of a hydrophone's mark, one for each species with a stretch that day, at most
 * MARK_LINES: those with a confirmed detection first, then the most recently heard (125).
 */
export function markLines(day: StretchDay, hydrophone: string, names: Names): MarkLine[] {
  const bySpecies = new Map<string, Stretch[]>();
  for (const stretch of day.stretches)
    if (stretch.hydrophone === hydrophone)
      bySpecies.set(stretch.species, [...(bySpecies.get(stretch.species) ?? []), stretch]);
  const lines = [...bySpecies].map(([species, stretches]): MarkLine => {
    const latest = stretches.reduce((a, b) => Date.parse(b.ended_at) >= Date.parse(a.ended_at) ? b : a);
    return {
      species,
      stretch: latest,
      name: speciesName(names, species),
      animals: animalsLabel(latest, names),
      clock: stretchClock(latest),
      earlier: stretches.length - 1,
      unconfirmed: stretches.reduce((n, s) => n + s.detections - s.confirmed, 0),
      confirmed: stretches.some(s => s.confirmed > 0),
    };
  });
  return lines
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed)
      || Date.parse(b.stretch.ended_at) - Date.parse(a.stretch.ended_at)
      || a.species.localeCompare(b.species))
    .slice(0, MARK_LINES);
}

/** When a hydrophone last heard anything that day, in epoch milliseconds, or null for a day it heard nothing. */
export function lastHeardMs(hydrophone: StretchHydrophone): number | null {
  const last = hydrophone.detections.at(-1);
  return last ? last[0] * 1000 : null;
}

/** "2 min ago", "1 h 5 min ago": how long before `nowMs` a detection was. */
export function ago(thenMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs - thenMs) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min ago` : `${hours} h ago`;
}

// ---------------------------------------------------------------------------
// The address of a stretch
// ---------------------------------------------------------------------------

/** The query parameter a link to a stretch uses (`h`, for the hydrophone it names). */
export const STRETCH_PARAM = 'h';

/** What a link to a stretch names: a hydrophone, a species, and a moment, in epoch seconds. */
export type StretchLink = {hydrophone: string, species: string, at: number};

/**
 * The link's value: `<orcasite feed id>.<register number of the species>.<epoch seconds>`,
 * as in `feed_02y0cKla21bfTG7d8DQgPl.0000901.1763581200`, beside the page's `d=` day.
 *
 * Why this form: a stretch has no lasting identity, since it grows, merges and splits
 * (decision 125), so the link names only things that last, a hydrophone, a species and a
 * moment. The moment is the stretch's first detection (rounded up to a whole second, so it
 * is not before it): later detections extend a stretch at either end without moving that
 * moment out of it, which is the commonest way a stretch changes. The species is the
 * register's seven-digit number as `s=` has them (`SSA:0000901` is `0000901`), because
 * `:` would be written `%3A`. The separator is `.`, which neither an orcasite id nor a
 * number contains. It is not `o=`, which names an occurrence in the id index, nor `s=`,
 * the subject in the sidebar, and a stretch is neither.
 */
export function stretchParam(stretch: Pick<Stretch, 'hydrophone' | 'species' | 'started_at'>): string {
  const at = Math.ceil(Date.parse(stretch.started_at) / 1000);
  return `${stretch.hydrophone}.${stretch.species.replace(/^SSA:/, '')}.${at}`;
}

export function parseStretchParam(value: string | null): StretchLink | null {
  const match = value?.match(/^(feed_[A-Za-z0-9]+)\.(\d{7})\.(\d+)$/);
  return match ? {hydrophone: match[1]!, species: `SSA:${match[2]}`, at: Number(match[3])} : null;
}

/** The stretch a link names: the species' stretch at that hydrophone that contains the moment, or undefined. */
export function findStretch(day: StretchDay, {hydrophone, species, at}: StretchLink): Stretch | undefined {
  const ms = at * 1000;
  return day.stretches.find(s => s.hydrophone === hydrophone && s.species === species
    && Date.parse(s.started_at) <= ms && ms <= Date.parse(s.ended_at));
}

// ---------------------------------------------------------------------------
// In the day
// ---------------------------------------------------------------------------

/** The day's stretches inside the region, as the day's occurrences are: by their hydrophone's position. */
export function stretchesWithin(day: StretchDay, extent: Extent | null): StretchDay {
  if (!extent) return day;
  const [minx, miny, maxx, maxy] = extent;
  const hydrophones = day.hydrophones.filter(({location: {lon, lat}}) => lon >= minx && lon <= maxx && lat >= miny && lat <= maxy);
  const kept = new Set(hydrophones.map(h => h.id));
  return {
    hydrophones: hydrophones.map(h => ({...h, overlaps: h.overlaps.filter(id => kept.has(id))})),
    stretches: day.stretches.filter(s => kept.has(s.hydrophone)),
    species: day.species,
  };
}

/**
 * Cards among the day's list, which runs newest first: each stretch goes in before the
 * first card that is older than the stretch's last detection, the time a travel segment's
 * card is placed by too (decision 097), and after any card as new.
 */
export function insertStretches<T extends {ms: number}>(items: readonly T[], stretches: readonly Stretch[]): ((T | {stretch: Stretch, ms: number})[]) {
  const cards = stretches.map(stretch => ({stretch, ms: Date.parse(stretch.ended_at)})).sort((a, b) => b.ms - a.ms);
  const merged: (T | {stretch: Stretch, ms: number})[] = [];
  let next = 0;
  for (const item of items) {
    while (next < cards.length && cards[next]!.ms > item.ms) merged.push(cards[next++]!);
    merged.push(item);
  }
  merged.push(...cards.slice(next));
  return merged;
}

/** Whether a located thing is at a hydrophone: Orcasound places a bout exactly at its hydrophone, which this allows a rounding of. */
export function atHydrophone({location}: {location: {lon: number | null, lat: number | null}}, hydrophone: Pick<StretchHydrophone, 'location'>): boolean {
  return location.lon !== null && location.lat !== null
    && Math.abs(location.lon - hydrophone.location.lon) < 1e-4 && Math.abs(location.lat - hydrophone.location.lat) < 1e-4;
}

/** A bout at a hydrophone, for the strip of its day: the span of a moderator's, in one species. */
export type StripBout = {id: string, species: string, fromMs: number, toMs: number};

/**
 * The day's bouts at a hydrophone: Orcasound's occurrences at its position. The file names
 * a stretch's bouts by id, but a strip draws every bout at the hydrophone, which the file
 * leaves to the day's occurrences. A bout's species is its taxon's (053).
 */
export function hydrophoneBouts(day: StretchDay, hydrophone: StretchHydrophone, occurrences: readonly Occurrence[]): StripBout[] {
  return occurrences
    .filter(o => o.provider_slug === 'orcasound' && atHydrophone(o, hydrophone))
    .map(o => {
      const taxon = o.taxon.entity_id ?? CETACEA;
      const fromMs = Date.parse(o.observed_at);
      return {id: o.id, species: day.species[taxon] ?? taxon, fromMs, toMs: o.observed_until ? Date.parse(o.observed_until) : fromMs};
    });
}
