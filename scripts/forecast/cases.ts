/**
 * The cases a forecast is scored on: a group's earlier reports and its next report. Published
 * reports are grouped as the tracks are (`daySegments`, one chain of a forked track at a time);
 * the hand-labelled days' reports are grouped by their labels.
 */
import { distance } from '@turf/distance';

import { travelSpeedFor } from '../../src/constants.ts';
import { relaysHydrophone } from '../../src/relayed.ts';
import { areaRadiusM, chainsOf, dayLinks, daySegments, endsAt, isRelayed, type Segment } from '../../src/segments.ts';
import type { LonLat, WaterGrid } from '../../src/sea-distance.ts';
import { coordOf, isPosition, speciesOf, type Head } from '../../src/forecast-head.ts';
import { toWater } from '../../src/forecast-model.ts';
import type { Occurrence } from '../../src/types.ts';
import { partyOf, type Labelled } from '../gold/tracks.ts';

export type Report = Occurrence;

/** A next report from the same source this close in time and place to the one before is that sighting posted twice. */
const REPEAT_MS = 2 * 60 * 1000;
const REPEAT_M = 300;
/**
 * How many earlier reports a case is made from, as the scores are told apart: the settings, the
 * measured distances and the model kept for three or more were all chosen on those cases alone.
 */
export const COUNTS = ['one', 'two', 'three or more'] as const;
export type Count = typeof COUNTS[number];
export const countOf = ({earlier}: Pick<Head, 'earlier'>): Count => COUNTS[Math.min(earlier.length, COUNTS.length) - 1]!;
/** The dates of the year the settings and measured distances are chosen on, and of the year every model is scored on. */
export const TUNING = ['2024-12-17', '2025-12-16'] as const, SCORING = ['2025-12-17', '2026-12-16'] as const;
/** The end of the horizons scored, in hours, which is that of the last band the forecast is measured in: itself not scored. */
export const MOST_HORIZON_H = 2;

export const metresBetween = (a: LonLat, b: LonLat): number => distance(a, b, {units: 'meters'});

/** A group's head (forecast-head.ts) and its next report. */
export type Case = Head & {
    /** The track the case is of, which the intervals redraw as a whole. */
    track: string,
    /** The areas on the earlier reports' chain that may not end it, as of the last of them (`chainsOf`). */
    notEnd?: ReadonlySet<string>,
    next: Report,
    /** The next report's start less the latest end among the earlier ones. */
    horizonH: number,
    /** The next report's point, moved to the nearest water where on land, as `lastPoint` is. */
    nextPoint: LonLat,
};

/** Why cases are left out. */
export type Dropped = {nextRelayed: number, repeat: number, outsideMask: number, lastOnLand: number, nextOnLand: number, tooLate: number};
export const noneDropped = (): Dropped => ({nextRelayed: 0, repeat: 0, outsideMask: 0, lastOnLand: 0, nextOnLand: 0, tooLate: 0});
export type DroppedByCount = Record<Count, Dropped>;
export const noneDroppedByCount = (): DroppedByCount => ({one: noneDropped(), two: noneDropped(), 'three or more': noneDropped()});

/** Whether two reports come from the same provider and collection. */
export const sameSource = (a: Report, b: Report) => a.provider_slug === b.provider_slug && (a.collection ?? '') === (b.collection ?? '');

export const isRepeat = (before: Report, next: Report) =>
    sameSource(before, next) && Math.abs(next.observed_at_ms - before.observed_at_ms) <= REPEAT_MS &&
    metresBetween(coordOf(before), coordOf(next)) <= REPEAT_M;

/**
 * The cases of one group's chain of reports, oldest first: for each report after the first, that
 * report is the next one, and the earlier reports are those before it on the chain that are
 * positions (`isPosition`, the build's own test), where there are at least `fewest` of them. So a
 * relayed report, which is at a place someone guessed (decision 128), is not among the earlier
 * reports, is not the report a forecast is made from, and does not count towards how many there
 * are. Nor is it scored against as a next report, since it does not say where the animals were.
 * One already in `seen`, as the cases two chains of a forked track share are, is skipped. A next
 * report that repeats the last is left out too; a repeat among the earlier reports is counted with
 * them, as the build counts it.
 */
function casesOf(grid: WaterGrid, track: string, reports: Report[], fewest: number, droppedFrom: (earlier: Report[]) => Dropped, seen: Set<string>, notEndOf?: (last: Report) => ReadonlySet<string>): Case[] {
    const cases: Case[] = [];
    for (let n = 1; n < reports.length; n++) {
        const earlier = reports.slice(0, n).filter(isPosition), next = reports[n]!;
        if (earlier.length < fewest) continue;
        // The species is the first position's, as in the build (scripts/read-path/forecasts.ts).
        const name = earlier[0]!.taxon.scientific_name, speedKmph = travelSpeedFor(name);
        if (!speedKmph) continue;
        const key = [...earlier, next].map(r => r.id).join(' ');
        if (seen.has(key)) continue;
        seen.add(key);
        const last = earlier[earlier.length - 1]!;
        const dropped = droppedFrom(earlier);
        const horizonH = (next.observed_at_ms - Math.max(...earlier.map(endsAt))) / 3_600_000;
        if (isRelayed(next)) { dropped.nextRelayed++; continue; }
        if (isRepeat(last, next)) { dropped.repeat++; continue; }
        if (horizonH >= MOST_HORIZON_H) { dropped.tooLate++; continue; }
        if (!grid.contains(...coordOf(last)) || !grid.contains(...coordOf(next))) { dropped.outsideMask++; continue; }
        const lastPoint = toWater(grid, coordOf(last));
        if (!lastPoint) { dropped.lastOnLand++; continue; }
        const nextPoint = toWater(grid, coordOf(next));
        if (!nextPoint) { dropped.nextOnLand++; continue; }
        const notEnd = notEndOf?.(last);
        cases.push({track, species: speciesOf(name), speedKmph, earlier, ...(notEnd && {notEnd}), next, horizonH, lastPoint, nextPoint});
    }
    return cases;
}

/** A day file's or a labelled day's report as the map holds it. */
export const occurrence = (report: Record<string, unknown>) =>
    ({...report, observed_at_ms: Date.parse(report['observed_at'] as string)}) as unknown as Report;

/**
 * The areas that could not end the chain through `last` when it was the newest: those before a
 * fork already seen then, among all the day's reports up to that moment. A fork that came later
 * says nothing yet.
 */
function notEndAsOf(segments: readonly Segment[], segment: Segment, last: Report): ReadonlySet<string> {
    const upTo = (s: Segment) => ({...s, occurrences: s.occurrences.filter(o => o.observed_at_ms <= last.observed_at_ms)});
    const links = dayLinks(segments.map(upTo).filter(s => s.occurrences.length > 0));
    const chain = chainsOf({...upTo(segment), links}).find(ch => ch.reports.some(r => r.id === last.id));
    return chain?.notEnd ?? new Set();
}

/**
 * The cases of one published day file, from one earlier report up. A forked track is taken one
 * chain at a time, and the cases its chains share, from before the fork, are counted once.
 */
export function publishedCases(grid: WaterGrid, date: string, file: Record<string, unknown>[], dropped: DroppedByCount): Case[] {
    const reports = file.map(occurrence).filter(r => r.location?.lon != null && r.location.lat != null);
    const cases: Case[] = [];
    const segments = daySegments(reports);
    for (const segment of segments) {
        if (!segment.expectedTravelSpeedKmph) continue;
        const track = `${date} ${segment.occurrences[0]!.segment ?? segment.occurrences[0]!.id}`;
        const seen = new Set<string>();
        for (const chain of chainsOf(segment))
            cases.push(...casesOf(grid, track, chain.reports, 1, earlier => dropped[countOf({earlier})], seen, last => notEndAsOf(segments, segment, last)));
    }
    return cases;
}

export const oldestFirst = (a: Report, b: Report) => a.observed_at_ms - b.observed_at_ms || (a.id < b.id ? -1 : 1);

/**
 * The cases of one hand-labelled day, from three earlier reports up: the labelled days are too few
 * to say anything of each count apart. A party's reports are those with its label. A label with a
 * slash names a part of a party (the labelled days' README), whose history begins with the whole
 * party's reports from before the part's first. Cases of one party, parts and all, are of one track.
 */
export function partyCases(grid: WaterGrid, date: string, rows: (Labelled & Record<string, unknown>)[], dropped: Dropped): Case[] {
    const labelled = new Map<string, Report[]>();
    for (const row of rows) {
        if (row.track === null) continue;
        const fields = row as Record<string, unknown>;
        const area = areaRadiusM(fields);
        const relays = area === null ? relaysHydrophone(fields) : null;
        const report = occurrence({...row, ...(area !== null && {area_m: area}), ...(relays !== null && {relays})});
        if (report.location?.lon == null) continue;
        labelled.set(row.track, [...labelled.get(row.track) ?? [], report]);
    }
    const seen = new Set<string>();
    return [...labelled].flatMap(([label, own]) => {
        const party = partyOf(label), reports = own.toSorted(oldestFirst);
        const before = label === party ? [] : (labelled.get(party) ?? []).filter(r => oldestFirst(r, reports[0]!) < 0).toSorted(oldestFirst);
        return casesOf(grid, `${date} ${party}`, [...before, ...reports], 3, () => dropped, seen);
    });
}
