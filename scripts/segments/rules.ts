/**
 * Rules for joining a day's sightings into travel segments, for comparison
 * against each other and the map's own rule (#445, decisions 062 and 063).
 *
 * `current` is the map's rule, `occurrences2segments` in `src/segments.ts`;
 * since decision 063 it is `spaceTimeEcotype`. `previous` is the rule it
 * replaced, kept so `compare.ts` can still measure against it. The rest are
 * candidates, pinned in `rules.test.ts` with the cases that motivated them.
 *
 * Every rule admits a sighting to a track with the same test:
 * same species, within 12 hours and 20 km of the track's latest point, and no
 * faster than three times the species' speed after a 3 km allowance. They differ
 * in which track gets a sighting when more than one could take it.
 */
import {distance} from '@turf/distance';
import {travelSpeedFor} from '../../src/constants.ts';
import {branchingTracks, ecotypesOf, occurrences2segments, type BranchingOptions, type BranchingTracks} from '../../src/segments.ts';
import {seaDistanceFor} from '../../src/sea-distance.ts';
import {loadWaterGrid} from '../read-path/water-mask.ts';
import type {Occurrence} from '../../src/types.ts';

const hour = 60 * 60 * 1000;

export type Sighting = {
  id: string;
  observed_at_ms: number;
  location: {lat: number; lon: number};
  taxon: {species_id: number | null; scientific_name: string};
  identifiers: string[];
  /** Registered animals the sighting names, with matrilines expanded to their members. */
  animals: Set<number>;
  /** As the day file has them: a bout's range (`area_m`), the hydrophone a relayed report relays (`relays`), and a dead animal. */
  area_m?: number;
  relays?: string;
  vitality?: Occurrence['vitality'];
};
export type Track = Sighting[];
export type Rule = (sightings: Sighting[]) => Track[];

export const km = (a: Sighting, b: Sighting) =>
  distance([a.location.lon, a.location.lat], [b.location.lon, b.location.lat], {units: 'kilometers'});

/** The map's rule. It reads a sighting's id, time, place, taxon and identifiers. */
export const current: Rule = sightings =>
  occurrences2segments(sightings as unknown as Occurrence[]).map(s => s.occurrences as unknown as Track);

/**
 * `current` with the distance measured by sea on the basemap's water mask, as the build
 * measured it (salish-20u7.3) before it ran the branching rule (`branchingRule`, decision 134). `base` is the mask's path without its extension: the picture
 * is `<base>.png` and its georeference `<base>.json`.
 */
export function seaDistanceRule(base: string): Rule {
  const distanceM = seaDistanceFor(loadWaterGrid(`${base}.png`, `${base}.json`));
  return sightings =>
    occurrences2segments(sightings as unknown as Occurrence[], distanceM).map(s => s.occurrences as unknown as Track);
}

/**
 * The rule that lets tracks branch, separate and meet (`branchingTracks`, decision 134), by sea
 * as `seaDistanceRule` measures, with its whole answer for a day: groups, forks, meets and
 * separations. `tracks` turns the answer into the groups, for the measures every rule gets.
 */
export function branchingRule(base: string, options: BranchingOptions = {}): (sightings: Sighting[]) => BranchingTracks {
  const distanceM = seaDistanceFor(loadWaterGrid(`${base}.png`, `${base}.json`));
  return sightings => branchingTracks(sightings as unknown as Occurrence[], distanceM, options);
}

/** A day's sightings grouped as `branchingRule`'s answer groups them, oldest group first. */
export function groupsOf(sightings: Sighting[], answer: BranchingTracks): Track[] {
  const groups = new Map<string, Track>();
  for (const s of sightings.toSorted((a, b) => a.observed_at_ms - b.observed_at_ms || (a.id < b.id ? -1 : 1))) {
    const g = answer.reports.get(s.id)!.segment;
    groups.set(g, [...groups.get(g) ?? [], s]);
  }
  return [...groups.values()];
}

/**
 * The map's rule before decision 063. It builds one track at a time, oldest
 * sighting first, and each track takes every later sighting it admits before
 * the next track is started, so a sighting one track passed over can never
 * join another.
 */
export const previous: Rule = sightings => {
  const sorted = sightings.toSorted((a, b) => a.observed_at_ms - b.observed_at_ms);
  const placed = new Set<string>();
  const tracks: Track[] = [];
  for (const start of sorted) {
    if (placed.has(start.id)) continue;
    const track = [start];
    placed.add(start.id);
    for (const candidate of sorted) {
      if (placed.has(candidate.id) || candidate.observed_at_ms < start.observed_at_ms) continue;
      if (admits(start, track[track.length - 1]!, candidate)) {
        track.push(candidate);
        placed.add(candidate.id);
      }
    }
    tracks.push(track);
  }
  return tracks;
};

/** The admission test of `segments.ts`, applied to one track's latest point. */
export function admits(start: Sighting, tail: Sighting, candidate: Sighting): boolean {
  const speed = travelSpeedFor(start.taxon.scientific_name);
  if (!start.taxon.species_id || !speed) return false;
  if (start.taxon.species_id !== candidate.taxon.species_id) return false;
  const dt = candidate.observed_at_ms - tail.observed_at_ms;
  if (dt < 0 || dt > 12 * hour) return false;
  const meters = km(tail, candidate) * 1000;
  if (meters > 20000) return false;
  // As in segments.ts, two sightings at the same instant give 0/0, which is NaN
  // and so never exceeds the limit: they join.
  const metersPerHour = Math.max(0, meters - 3000) / (dt / hour);
  return !(metersPerHour > 3.0 * speed * 1000);
}

export {ecotypesOf};

/** True when the sighting and the track each name an ecotype and they share none. */
function ecotypesDisagree(s: Sighting, track: Track): boolean {
  const mine = ecotypesOf(s);
  if (mine.size === 0) return false;
  const theirs = new Set(track.flatMap(t => [...ecotypesOf(t)]));
  return theirs.size > 0 && ![...mine].some(e => theirs.has(e));
}

/**
 * Build every track at once, oldest sighting first. Each sighting goes to the
 * admitting track whose latest point scores lowest, or starts a new track if
 * none admits it. Unlike the map's rule, a sighting passed over by one track is
 * still considered by the others.
 */
function bestFit(sightings: Sighting[], score: (tail: Sighting, s: Sighting) => number, checkEcotype: boolean): Track[] {
  const tracks: Track[] = [];
  for (const s of sightings.toSorted((a, b) => a.observed_at_ms - b.observed_at_ms)) {
    let best: Track | null = null;
    let bestScore = Infinity;
    for (const track of tracks) {
      const tail = track[track.length - 1]!;
      if (!admits(track[0]!, tail, s)) continue;
      if (checkEcotype && ecotypesDisagree(s, track)) continue;
      const value = score(tail, s);
      if (value < bestScore) {
        best = track;
        bestScore = value;
      }
    }
    if (best) best.push(s);
    else tracks.push([s]);
  }
  return tracks;
}

/** The track whose latest point is nearest. */
const byDistance = (tail: Sighting, s: Sighting) => km(tail, s);

/**
 * Nearest in space and time: each hour since the track's latest point counts as
 * the distance the species usually travels in an hour.
 */
const bySpaceTime = (tail: Sighting, s: Sighting) =>
  km(tail, s) + (travelSpeedFor(tail.taxon.scientific_name) ?? 0) * (s.observed_at_ms - tail.observed_at_ms) / hour;

export const nearest: Rule = s => bestFit(s, byDistance, false);
export const spaceTime: Rule = s => bestFit(s, bySpaceTime, false);
export const nearestEcotype: Rule = s => bestFit(s, byDistance, true);
export const spaceTimeEcotype: Rule = s => bestFit(s, bySpaceTime, true);

/**
 * Identity-preferred, with the ecotype check. Among the tracks that admit a
 * sighting, prefer one whose last six hours name an animal the sighting names;
 * then one naming nobody in that window; then one naming others. Nearest within
 * each tier. Named animals never forbid a join, because groups join and split
 * and observers name different members of the same group.
 *
 * `sees` says whose names the rule may read, so it can be graded on names it
 * was never shown.
 */
export function identityPreferred(sees: (s: Sighting) => boolean = () => true): Rule {
  const animals = (s: Sighting) => (sees(s) ? s.animals : new Set<number>());
  return sightings => {
    const tracks: Track[] = [];
    for (const s of sightings.toSorted((a, b) => a.observed_at_ms - b.observed_at_ms)) {
      const mine = animals(s);
      let best: Track | null = null;
      let bestTier = Infinity, bestKm = Infinity;
      for (const track of tracks) {
        const tail = track[track.length - 1]!;
        if (!admits(track[0]!, tail, s) || ecotypesDisagree(s, track)) continue;
        const recent = new Set(track
          .filter(t => s.observed_at_ms - t.observed_at_ms <= 6 * hour)
          .flatMap(t => [...animals(t)]));
        const tier = mine.size === 0 || recent.size === 0 ? 1 : [...mine].some(a => recent.has(a)) ? 0 : 2;
        const d = km(tail, s);
        if (tier < bestTier || (tier === bestTier && d < bestKm)) {
          best = track;
          bestTier = tier;
          bestKm = d;
        }
      }
      if (best) best.push(s);
      else tracks.push([s]);
    }
    return tracks;
  };
}

export const RULES = {
  current,
  previous,
  nearest,
  spaceTime,
  nearestEcotype,
  spaceTimeEcotype,
  identity: identityPreferred(),
} satisfies Record<string, Rule>;
export type RuleName = keyof typeof RULES;
