/**
 * A day's tracks as the build decides them (decision 111): the one entry point the day files'
 * task (scripts/read-path/occurrence-days.ts) calls. The encounter timelines read the day files
 * it writes (scripts/read-path/encounters.ts), so they cannot join a day differently.
 *
 * It runs the branching rule (decision 134, `branchingTracks`), told what the build knows of the
 * day beyond its reports (`DayContext`): the registered animals each report names, which break a
 * tie between links the distances allow, and, for a day that ended less than an hour ago, the
 * build's clock, which a meet waits on. To go back to today's rule (decision 063), each report
 * linked to the one before it in its segment, this calls `todaysPlaces(reports, distanceM)` in
 * its place; the runbook's undo reverts the commit that made the change.
 */
import { areaRadiusM, branchingTracks, tracksFrom, type DistanceM, type Segment } from './segments.ts';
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
export function dayTracks(docs: readonly Record<string, unknown>[], distanceM?: DistanceM, {animals, now}: DayContext = {}): Segment[] {
  const reports = docs.map(markedReport);
  const {reports: places} = branchingTracks(reports, distanceM, {
    ...(animals && {animals: (report: Occurrence) => animals.get(report.id) ?? []}),
    ...(now !== undefined && {now}),
  });
  return tracksFrom(reports, places);
}
