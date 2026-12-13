/**
 * A day's tracks as the build decides them (decision 111): the one entry point the day files'
 * task (scripts/read-path/occurrence-days.ts) calls. The encounter timelines read the day files
 * it writes (scripts/read-path/encounters.ts), so they cannot join a day differently.
 *
 * Today it runs today's join rule (decision 063) and links each report to the one before it in
 * its segment (`todaysPlaces`). The branching rule (decision 134, `branchingTracks`) is to take
 * its place here, told what the build knows of the day beyond its reports (`DayContext`): the
 * registered animals each report names and, for a day that ended less than an hour ago, the
 * build's clock. The build already passes both; today's rule reads neither.
 */
import { areaRadiusM, todaysPlaces, tracksFrom, type DistanceM, type Segment } from './segments.ts';
import { relaysHydrophone } from './relayed.ts';
import type { Occurrence } from './types.ts';

/**
 * A document as the build reads it into the rules: with `observed_at_ms`, and marked `area_m`
 * where it is an area (decision 126) or else `relays` where it only relays a hydrophone
 * (decision 128), since the rules and the walk along links (`sightingBefore`) read both.
 */
export function markedReport(doc: Record<string, unknown>): Occurrence {
  const report: Record<string, unknown> = {...doc, observed_at_ms: Date.parse(doc['observed_at'] as string)};
  const area = areaRadiusM(report);
  if (area !== null) return {...report, area_m: area} as unknown as Occurrence;
  const relays = relaysHydrophone(report);
  return (relays !== null ? {...report, relays} : report) as unknown as Occurrence;
}

/**
 * What the build knows of a day beyond its reports, which the branching rule reads (decision 134)
 * and today's rule does not.
 */
export type DayContext = {
  /** The register identifiers of the animals each report names, by report id (`build.occurrence_animals`); a report naming none is absent. */
  animals?: ReadonlyMap<string, readonly string[]>;
  /** The build's clock, in epoch milliseconds, for a day that ended less than an hour ago (`snapshot.day_clock`); absent for an older day. */
  now?: number;
};

/** A day's documents joined into tracks, linked, each report marked (`markedReport`) and carrying its `segment` and `follows`. */
export function dayTracks(docs: readonly Record<string, unknown>[], distanceM?: DistanceM, _context: DayContext = {}): Segment[] {
  const reports = docs.map(markedReport);
  return tracksFrom(reports, todaysPlaces(reports, distanceM));
}
