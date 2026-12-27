/**
 * What a forecast is made from, and the few readings of a report that the forecast and its
 * scoring share.
 */
import { travelSpeedFor, travelSpeedKmH } from './constants.ts';
import { isListed } from './now-list.ts';
import { chainsOf, linksOf, type Segment } from './segments.ts';
import type { LonLat } from './sea-distance.ts';
import type { Occurrence } from './types.ts';

export const METRES_PER_DEGREE_LAT = 110_574;
export const METRES_PER_DEGREE_LON_AT_EQUATOR = 111_320;

/** A report's radius where it has none, as the research note reads it, and the most one is read as. */
export const NO_ACCURACY_M = 1500;
export const MOST_ACCURACY_M = 20_000;

export const radiusOf = (report: Occurrence): number => Math.min(report.accuracy ?? NO_ACCURACY_M, MOST_ACCURACY_M);
export const coordOf = (report: Occurrence): LonLat => [report.location.lon, report.location.lat];

export type Head = {
    /** The group's reports so far, oldest first; the forecast is made from the last of them. */
    earlier: Occurrence[],
    /** The species as `speciesOf` gives it, which the measured distances are read by. */
    species: string,
    /** The species' travel speed (`travelSpeedFor`). */
    speedKmph: number,
    /** The last report's point, moved to the nearest water where on land (`toWater`). */
    lastPoint: LonLat,
};

/**
 * The speed the build forecasts a species at where `travelSpeedFor` has none, as for a fin whale
 * or a report of only "a whale": the fastest in the table, so that the shade is the wider and
 * the paler. No model was scored on such a species.
 */
export const UNMEASURED_SPEED_KMPH = travelSpeedKmH['Orcinus orca']!;

/** A scientific name's genus and species, without a subspecies; empty where there is none. */
export const speciesOf = (scientificName: string | null): string => scientificName?.split(' ').slice(0, 2).join(' ') ?? '';

export const forecastSpeedKmph = (scientificName: string | null): number =>
    travelSpeedFor(scientificName) ?? UNMEASURED_SPEED_KMPH;

/**
 * Whether a report is one a track's forecast is made from, and counted by: a whale the "Now"
 * list is for (`isListed`, which leaves out a relayed report, decision 128), with a location.
 * The build and the scoring both ask this.
 */
export const isPosition = (o: Occurrence): boolean => isListed(o) && o.location?.lon != null && o.location.lat != null;

/**
 * The reports the build makes each of a track's forecasts from, oldest first, one list for each
 * head: a position that no later position of the track follows or meets. A forked track has a
 * head for each branch. Each list is the head's chain (`chainsOf`) less the reports that are not
 * positions (`isPosition`), and a link through such a report counts as a link past it.
 */
export function headBranches(segment: Segment, isPosition: (report: Occurrence) => boolean): Occurrence[][] {
    const {of} = linksOf(segment);
    const branches = chainsOf(segment).map(chain => chain.reports.filter(isPosition)).filter(b => b.length > 0);
    const passed = new Set(branches.flatMap(b => b.slice(0, -1).map(r => r.id)));
    const members = new Set(segment.occurrences.map(r => r.id));
    for (const report of segment.occurrences.filter(isPosition)) {
        let met = of.get(report.id)?.meets;
        while (met && members.has(met.id) && !isPosition(met)) met = of.get(met.id)?.follows;
        if (met) passed.add(met.id);
    }
    // Chains that differ only in reports that are not positions end at one head.
    const heads = new Map(branches.map(b => [b[b.length - 1]!.id, b]));
    return [...heads].filter(([id]) => !passed.has(id)).map(([, branch]) => branch);
}
