/**
 * A day's tracks as the build decides them (decision 111): the one entry point the day files'
 * task (scripts/read-path/occurrence-days.ts) and the encounter timelines' task
 * (src/encounter.ts, run by scripts/read-path/encounters.ts) both call, so the two cannot join
 * a day differently.
 *
 * Today it runs today's join rule (decision 063) and links each report to the one before it in
 * its segment (`todaysPlaces`). The branching rule (decision 134, `branchingTracks`) is to take
 * its place here; what it needs first is in bd `salish-2rki.12`.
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

/** A day's documents joined into tracks, linked, each report marked (`markedReport`) and carrying its `segment` and `follows`. */
export function dayTracks(docs: readonly Record<string, unknown>[], distanceM?: DistanceM): Segment[] {
  const reports = docs.map(markedReport);
  return tracksFrom(reports, todaysPlaces(reports, distanceM));
}
