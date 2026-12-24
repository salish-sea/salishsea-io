/**
 * The cases a forecast is scored on: a group's earlier reports and its next report. Published
 * reports are grouped as the tracks are (`daySegments`, one chain of a forked track at a time);
 * the hand-labelled days' reports are grouped by their labels.
 */
import { distance } from '@turf/distance';

import { travelSpeedFor } from '../../src/constants.ts';
import { relaysHydrophone } from '../../src/relayed.ts';
import { areaRadiusM, chainsOf, daySegments, endsAt } from '../../src/segments.ts';
import { nearestWaterCell, SNAP_RADIUS_M, type LonLat, type WaterGrid } from '../../src/sea-distance.ts';
import type { Occurrence } from '../../src/types.ts';
import type { Labelled } from '../gold/tracks.ts';

export type Report = Occurrence;

/** A report's radius where it has none, as the research note reads it, and the most one is read as. */
const NO_ACCURACY_M = 1500;
export const MOST_ACCURACY_M = 20_000;
/** A next report from the same source this close in time and place to the one before is that sighting posted twice. */
const REPEAT_MS = 2 * 60 * 1000;
const REPEAT_M = 300;
/** The fewest earlier reports a case has. */
const FEWEST_EARLIER = 3;
/** The longest horizon scored, in hours: the end of the last band the forecast is measured in. */
export const MOST_HORIZON_H = 2;

export const radiusOf = (report: Report): number => Math.min(report.accuracy ?? NO_ACCURACY_M, MOST_ACCURACY_M);
export const coordOf = (report: Report): LonLat => [report.location.lon, report.location.lat];
export const metresBetween = (a: LonLat, b: LonLat): number => distance(a, b, {units: 'meters'});

export type Case = {
    /** The track the case is of, which the intervals redraw as a whole. */
    track: string,
    /** The species whose travel speed the track has, as `Genus species`. */
    species: string,
    speedKmph: number,
    /** Oldest first; the last of them is the one the forecast is centred on. */
    earlier: Report[],
    /** The areas on the chain that may not end it (`chainsOf`). */
    notEnd?: ReadonlySet<string>,
    next: Report,
    /** The next report's start less the latest end among the earlier ones. */
    horizonH: number,
    /** The last and next reports' points, moved to the nearest water where on land. */
    lastPoint: LonLat,
    nextPoint: LonLat,
};

/** Why cases are left out. */
export type Dropped = {repeat: number, outsideMask: number, lastOnLand: number, nextOnLand: number, tooLate: number};
export const noneDropped = (): Dropped => ({repeat: 0, outsideMask: 0, lastOnLand: 0, nextOnLand: 0, tooLate: 0});

/** The point itself where it is in water, else the nearest water cell's centre, else null. */
export function toWater(grid: WaterGrid, at: LonLat): LonLat | null {
    if (grid.isWater(...at)) return at;
    const cell = nearestWaterCell(grid, at[0], at[1], SNAP_RADIUS_M);
    return cell && [grid.lonOf(cell[0]), grid.latOf(cell[1])];
}

const source = (r: Report) => `${r.provider_slug} ${r.collection ?? ''}`;

const isRepeat = (before: Report, next: Report) =>
    source(before) === source(next) && Math.abs(next.observed_at_ms - before.observed_at_ms) <= REPEAT_MS &&
    metresBetween(coordOf(before), coordOf(next)) <= REPEAT_M;

/**
 * The cases of one group's reports, oldest first: each n from three up, then report n + 1. One
 * already in `seen`, as the cases two chains of a forked track share are, is skipped.
 */
function casesOf(grid: WaterGrid, track: string, reports: Report[], notEnd: ReadonlySet<string> | undefined, dropped: Dropped, seen = new Set<string>()): Case[] {
    const first = reports[0]!;
    const speedKmph = first.vitality === 'dead' ? undefined : travelSpeedFor(first.taxon.scientific_name);
    if (!speedKmph) return [];
    const species = first.taxon.scientific_name!.split(' ').slice(0, 2).join(' ');
    const cases: Case[] = [];
    for (let n = FEWEST_EARLIER; n < reports.length; n++) {
        const earlier = reports.slice(0, n), last = earlier[n - 1]!, next = reports[n]!;
        const key = reports.slice(0, n + 1).map(r => r.id).join(' ');
        if (seen.has(key)) continue;
        seen.add(key);
        const horizonH = (next.observed_at_ms - Math.max(...earlier.map(endsAt))) / 3_600_000;
        if (isRepeat(last, next)) { dropped.repeat++; continue; }
        if (horizonH > MOST_HORIZON_H) { dropped.tooLate++; continue; }
        if (!grid.contains(...coordOf(last)) || !grid.contains(...coordOf(next))) { dropped.outsideMask++; continue; }
        const lastPoint = toWater(grid, coordOf(last));
        if (!lastPoint) { dropped.lastOnLand++; continue; }
        const nextPoint = toWater(grid, coordOf(next));
        if (!nextPoint) { dropped.nextOnLand++; continue; }
        cases.push({track, species, speedKmph, earlier, ...(notEnd && {notEnd}), next, horizonH, lastPoint, nextPoint});
    }
    return cases;
}

/** A day file's or a labelled day's report as the map holds it. */
const occurrence = (report: Record<string, unknown>) =>
    ({...report, observed_at_ms: Date.parse(report['observed_at'] as string)}) as unknown as Report;

/**
 * The cases of one published day file. A forked track is taken one chain at a time, and the
 * cases its chains share, from before the fork, are counted once.
 */
export function publishedCases(grid: WaterGrid, date: string, file: Record<string, unknown>[], dropped: Dropped): Case[] {
    const reports = file.map(occurrence).filter(r => r.location?.lon != null && r.location.lat != null);
    const cases: Case[] = [];
    for (const segment of daySegments(reports)) {
        if (!segment.expectedTravelSpeedKmph) continue;
        const track = `${date} ${segment.occurrences[0]!.segment ?? segment.occurrences[0]!.id}`;
        const seen = new Set<string>();
        for (const chain of chainsOf(segment))
            cases.push(...casesOf(grid, track, chain.reports, chain.notEnd, dropped, seen));
    }
    return cases;
}

/** The cases of one hand-labelled day: a party's reports are those with its label. */
export function partyCases(grid: WaterGrid, date: string, rows: (Labelled & Record<string, unknown>)[], dropped: Dropped): Case[] {
    const parties = new Map<string, Report[]>();
    for (const row of rows) {
        if (row.track === null) continue;
        const fields = row as Record<string, unknown>;
        const area = areaRadiusM(fields);
        const relays = area === null ? relaysHydrophone(fields) : null;
        const report = occurrence({...row, ...(area !== null && {area_m: area}), ...(relays !== null && {relays})});
        if (report.location?.lon == null) continue;
        parties.set(row.track, [...parties.get(row.track) ?? [], report]);
    }
    return [...parties].flatMap(([label, reports]) => casesOf(grid, `${date} ${label}`,
        reports.toSorted((a, b) => a.observed_at_ms - b.observed_at_ms || (a.id < b.id ? -1 : 1)), undefined, dropped));
}
