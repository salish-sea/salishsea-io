/**
 * What the browser shows of a day's stretches of Orcasound detections (decision 125). The
 * build decides everything about them (which detections, which species, the counts, the
 * bouts: scripts/read-path/stretches.ts); this module only turns the file's rows into
 * words, lines and an address. Nothing here sorts a detection into a stretch again.
 */

import { inObservationZone, observedClock, type Extent } from './constants.ts';
import type { AnimalName } from './catalog.ts';
import { GROUPS, taxonGroup } from './symbology.ts';
import type { Stretch, StretchDay, StretchHydrophone } from './types.ts';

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
 * What a line of the mark calls its animals, as a card gives them: the species, and where
 * the detections name ecotypes, a colon and the ecotypes, each one a person has confirmed
 * plainly and each unanswered claim of a detector hedged with a question mark (decisions
 * 054, 121): "Killer whale: Southern Resident, Bigg's?". Else the species' name alone.
 */
export function animalsLabel(stretch: Pick<Stretch, 'taxa' | 'species'>, names: Names): string {
  const ecotypes = taxonParts(stretch, names).filter(part => part.ecotype);
  return ecotypes.length
    ? `${speciesName(names, stretch.species)}: ${ecotypes.map(part => part.confirmed > 0 ? part.label : `${part.label}?`).join(', ')}`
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

/** The stretch at a hydrophone heard most recently, whatever its species: what a press on its mark opens. */
export function latestStretch(day: StretchDay, hydrophone: string): Stretch | undefined {
  return day.stretches.filter(s => s.hydrophone === hydrophone)
    .reduce<Stretch | undefined>((a, b) => !a || Date.parse(b.ended_at) > Date.parse(a.ended_at) ? b : a, undefined);
}

/**
 * Which side of its icon a hydrophone's label goes: on the left when a hydrophone whose range
 * overlaps its own lies to its east, so two that hear the same water (Andrews Bay and
 * Orcasound Lab, 1.3 km apart) have their labels apart; else on the right.
 */
export function markSide(day: StretchDay, hydrophone: StretchHydrophone): 'left' | 'right' {
  return day.hydrophones.some(o => o.id !== hydrophone.id && hydrophone.overlaps.includes(o.id) && o.location.lon > hydrophone.location.lon)
    ? 'left' : 'right';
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

/** What a link to a stretch names: a hydrophone's slug, a species, and a moment in epoch seconds. */
export type StretchLink = {hydrophone: string, species: string, at: number};

/**
 * The link's value: `<hydrophone's slug>.<register number of the species>.<epoch seconds>`,
 * as in `andrews-bay.0000901.1795111360`, beside the page's `d=` day.
 *
 * Why this form: a stretch has no lasting identity, since it grows, merges and splits
 * (decision 125), so the link names only things that last, a hydrophone, a species and a
 * moment. The hydrophone is its slug, the name its page on live.orcasound.net has, which a
 * person can read and which the file gives. The moment is the stretch's first detection:
 * later detections extend a stretch at either end without moving that moment out of it,
 * which is the commonest way a stretch changes. The species is the register's seven-digit
 * number as `s=` has them (`SSA:0000901` is `0000901`), because `:` would be written `%3A`.
 * The separator is `.`, which neither a slug nor a number contains. It is not `o=`, which
 * names an occurrence in the id index, nor `s=`, the subject in the sidebar: a stretch is
 * neither.
 */
export function stretchParam(stretch: Pick<Stretch, 'species' | 'started_at'>, hydrophone: Pick<StretchHydrophone, 'slug'>): string {
  const at = Math.ceil(Date.parse(stretch.started_at) / 1000);
  return `${hydrophone.slug}.${stretch.species.replace(/^SSA:/, '')}.${at}`;
}

export function parseStretchParam(value: string | null): StretchLink | null {
  const match = value?.match(/^([a-z0-9][a-z0-9-]*)\.(\d{7})\.(\d+)$/);
  return match ? {hydrophone: match[1]!, species: `SSA:${match[2]}`, at: Number(match[3])} : null;
}

/** The stretch a link names: the species' stretch at that hydrophone that contains the moment, or undefined. */
export function findStretch(day: StretchDay, {hydrophone, species, at}: StretchLink): Stretch | undefined {
  const id = day.hydrophones.find(h => h.slug === hydrophone)?.id;
  const ms = at * 1000;
  return id === undefined ? undefined : day.stretches.find(s => s.hydrophone === id && s.species === species
    && Date.parse(s.started_at) <= ms && ms <= Date.parse(s.ended_at));
}

// ---------------------------------------------------------------------------
// In the day
// ---------------------------------------------------------------------------

/**
 * The day's stretches inside the region, as the day's occurrences are: by their hydrophone's
 * position, and a link's hydrophone whatever its position (as `?o=`'s sighting is kept). A tick names its stretch by its place in the list, so the ticks are renumbered
 * for the shorter list; a tick's stretch is always at its own hydrophone, so it is kept.
 */
export function stretchesWithin(day: StretchDay, extent: Extent | null, keep?: string): StretchDay {
  if (!extent) return day;
  const [minx, miny, maxx, maxy] = extent;
  // `keep` is the slug of a hydrophone that stays whatever the region: the one a link to a stretch names.
  const hydrophones = day.hydrophones.filter(({slug, location: {lon, lat}}) => slug === keep || (lon >= minx && lon <= maxx && lat >= miny && lat <= maxy));
  const kept = new Set(hydrophones.map(h => h.id));
  const renumbered = new Map<number, number>();
  const stretches = day.stretches.filter((s, i) => kept.has(s.hydrophone) && renumbered.set(i, renumbered.size));
  return {
    hydrophones: hydrophones.map(h => ({
      ...h,
      overlaps: h.overlaps.filter(id => kept.has(id)),
      detections: h.detections.map(([at, taxon, confirmed, stretch]) => [at, taxon, confirmed, renumbered.get(stretch)!]),
    })),
    stretches,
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

/** Whether a located thing is at a hydrophone: Orcasound places a bout exactly at its hydrophone, which this allows a rounding of; for the map's ring of a bout, which the hydrophone's ring stands for. */
export function atHydrophone({location}: {location: {lon: number | null, lat: number | null}}, hydrophone: Pick<StretchHydrophone, 'location'>): boolean {
  return location.lon !== null && location.lat !== null
    && Math.abs(location.lon - hydrophone.location.lon) < 1e-4 && Math.abs(location.lat - hydrophone.location.lat) < 1e-4;
}

/** What a tick's taxon is called on a row of the strip: an ecotype as "Southern Resident", a species or Cetacea as on the mark. */
export function taxonLabel(names: Names, species: Record<string, string>, taxon: string): string {
  return species[taxon] === taxon || taxon === CETACEA
    ? speciesName(names, taxon)
    : ecotypeName(names.get(taxon)?.common_name ?? speciesName(names, taxon));
}

// ---------------------------------------------------------------------------
// The strip's time axis
// ---------------------------------------------------------------------------

/** The least a strip spans, so a stretch of one detection is still readable: ten minutes. */
export const MIN_STRIP_MS = 10 * 60_000;

/**
 * The span a card's strip covers: the stretch's own time, and that of any detection counted
 * on it that lies outside (`at` are those detections' times in seconds), with a margin of a
 * tenth of its length each side, and at least ten minutes in all, so a stretch of one
 * detection has room to be seen.
 */
export function stripSpan(stretch: Pick<Stretch, 'started_at' | 'ended_at'>, at: readonly number[] = []): {startMs: number, endMs: number} {
  const from = Math.min(Date.parse(stretch.started_at), ...at.map(t => t * 1000));
  const to = Math.max(Date.parse(stretch.ended_at), ...at.map(t => t * 1000));
  const margin = Math.max((to - from) * 0.1, (MIN_STRIP_MS - (to - from)) / 2);
  return {startMs: from - margin, endMs: to + margin};
}

/** Steps between labels, in minutes: from a minute to a day. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

/** The most labels an axis has, counting both ends. */
const MAX_LABELS = 4;

/** A label is five characters of 13px mono text (src/site.css's `--fs-mono`), each 0.6em wide. */
export const LABEL_PX = 39;
/** The least space between two labels. */
export const LABEL_GAP_PX = 8;
/** What a card's track is wide when it has not been measured: a sidebar's, a little over two hundred. */
export const DEFAULT_TRACK_PX = 206;

/** A label on a strip's axis, and where it lies on a track `trackPx` wide: left-aligned at its tick near the start, right-aligned near the end, centred between, so none leaves the card. */
export type AxisLabel = {ms: number, label: string, align: 'start' | 'middle' | 'end', x0: number, x1: number};

/**
 * Labels for a time axis from `startMs` to `endMs` on a track `trackPx` wide: the Pacific clock
 * at whole multiples of a step, the smallest step (a minute up to a day) whose labels fit, that is,
 * are no more than four, counted (both ends included), and leave LABEL_GAP_PX between each and the
 * next, where each lies as the card sets it (`align`). So on a narrow card the step is longer: a
 * stretch of 04:02 to 05:48 is labelled every half hour on a wide track and every hour on a narrow one.
 */
export function axisLabels(startMs: number, endMs: number, trackPx = DEFAULT_TRACK_PX): AxisLabel[] {
  const midnight = inObservationZone(new Date(startMs).toISOString()).startOfDay().epochMilliseconds;
  const at = (step: number): AxisLabel[] => {
    const labels: AxisLabel[] = [];
    for (let ms = midnight + Math.ceil((startMs - midnight) / (step * 60_000)) * step * 60_000; ms <= endMs; ms += step * 60_000) {
      const x = (ms - startMs) / (endMs - startMs) * trackPx;
      // Where a centred label would leave the track, it is set against that edge instead.
      const align = x < LABEL_PX / 2 ? 'start' : x > trackPx - LABEL_PX / 2 ? 'end' : 'middle';
      const x0 = align === 'start' ? x : align === 'end' ? x - LABEL_PX : x - LABEL_PX / 2;
      labels.push({ms, label: observedClock(new Date(ms).toISOString()), align, x0, x1: x0 + LABEL_PX});
    }
    return labels;
  };
  const fits = (labels: AxisLabel[]) => labels.length <= MAX_LABELS
    && labels.every((l, i) => i === 0 || labels[i - 1]!.x1 + LABEL_GAP_PX <= l.x0);
  // Counted and measured, not estimated from the span: where it starts decides whether an end lands on a label.
  for (const step of STEPS) {
    const labels = at(step);
    if (fits(labels)) return labels;
  }
  // Longer than the longest step reaches: the first label alone.
  return at(STEPS.at(-1)!).slice(0, 1);
}
