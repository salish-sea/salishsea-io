/**
 * What a forecast is made from, and the few readings of a report that the forecast and its
 * scoring share.
 */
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
    /** The species' travel speed (`travelSpeedFor`). */
    speedKmph: number,
    /** The last report's point, moved to the nearest water where on land (`toWater`). */
    lastPoint: LonLat,
};
