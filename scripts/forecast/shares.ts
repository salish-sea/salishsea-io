/**
 * What share of the forecasts the build publishes are made from one, from two and from three or
 * more earlier reports: the day files replayed every five minutes through the build's rule for
 * which groups of reported whales the forecasts file holds (decision 149, as amended).
 *
 * The rule is `groupsAt`'s, in the build's forecasts task, with `headBranches` and `isListed`,
 * copied here because none of them was on main when this was written. Once they are, this should
 * call them. A hydrophone's forecasts are not counted: they are made from detections, which the
 * day files do not hold, and no case scores them.
 */
import { travelSpeedFor } from '../../src/constants.ts';
import { coordOf } from '../../src/forecast-head.ts';
import { FILE_HORIZONS_MIN, latestEndOf, toWater } from '../../src/forecast-model.ts';
import type { WaterGrid } from '../../src/sea-distance.ts';
import { chainsOf, daySegments, isRelayed, linksOf, type Segment } from '../../src/segments.ts';
import { taxonGroup, type GroupKey } from '../../src/symbology.ts';
import type { Occurrence } from '../../src/types.ts';
import { DAY_ZONE } from '../read-path/pacific-day.ts';
import { countOf, COUNTS, type Count } from './cases.ts';

const STEP_MS = 5 * 60_000;
const WHALES: ReadonlySet<GroupKey> = new Set(['orca', 'baleen', 'toothed']);

const isPosition = (o: Occurrence) => WHALES.has(taxonGroup(o.taxon.scientific_name)) && !isRelayed(o) &&
    o.vitality !== 'dead' && o.location?.lon != null && o.location.lat != null;

/** The reports of each head of a track, oldest first: a forked track has one for each branch. */
function headBranches(segment: Segment): Occurrence[][] {
    const {of} = linksOf(segment);
    const branches = chainsOf(segment).map(chain => chain.reports.filter(isPosition)).filter(b => b.length > 0);
    const passed = new Set(branches.flatMap(b => b.slice(0, -1).map(r => r.id)));
    const members = new Set(segment.occurrences.map(r => r.id));
    for (const report of segment.occurrences.filter(isPosition)) {
        let met = of.get(report.id)?.meets;
        while (met && members.has(met.id) && !isPosition(met)) met = of.get(met.id)?.follows;
        if (met) passed.add(met.id);
    }
    const heads = new Map(branches.map(b => [b[b.length - 1]!.id, b]));
    return [...heads].filter(([id]) => !passed.has(id)).map(([, branch]) => branch);
}

/** A group the file would hold while its latest report ended recently enough. */
type Group = {count: Count, endMs: number, unmeasured: boolean};

function groupsOf(grid: WaterGrid, reports: Occurrence[]): Group[] {
    return daySegments(reports).flatMap(headBranches).flatMap((earlier): Group[] => {
        const point = coordOf(earlier[earlier.length - 1]!);
        if (!grid.contains(...point) || !toWater(grid, point)) return [];
        return [{count: countOf({earlier}), endMs: latestEndOf({earlier, speedKmph: 0, lastPoint: point}), unmeasured: !travelSpeedFor(earlier[0]!.taxon.scientific_name)}];
    });
}

const CLOCK = new Intl.DateTimeFormat('en-CA', {timeZone: DAY_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'});

/** The Pacific date and hour of a moment. */
function pacific(ms: number): {date: string, hour: number} {
    const parts = Object.fromEntries(CLOCK.formatToParts(ms).map(p => [p.type, p.value]));
    return {date: `${parts['year']}-${parts['month']}-${parts['day']}`, hour: Number(parts['hour'])};
}

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export type Shares = {
    /** Groups in the file, summed over the moments, by how many reports each was made from. */
    groups: Record<Count, number>,
    /** Those of them of a species with no travel speed, which no case scores. */
    unmeasured: number,
    total: number,
};

/**
 * The groups in the file at every fifth minute of the Pacific days from `first` to `last`. The
 * build reads today's file, and yesterday's until 01:00, and nothing dated after its clock. The
 * day files are as they are now, so a report that reached the site late counts from its own time.
 */
export function replayShares(grid: WaterGrid, first: string, last: string, read: (date: string) => Record<string, unknown>[] | null): Shares {
    const shares: Shares = {groups: {one: 0, two: 0, 'three or more': 0}, unmeasured: 0, total: 0};
    type Day = {reports: Occurrence[], seen: number, groups: Group[]};
    const days = new Map<string, Day>();
    const dayOf = (date: string): Day => {
        let day = days.get(date);
        if (!day) {
            const reports = (read(date) ?? []).map(r => ({...r, observed_at_ms: Date.parse(r['observed_at'] as string)}) as unknown as Occurrence)
                .sort((a, b) => a.observed_at_ms - b.observed_at_ms);
            days.set(date, day = {reports, seen: 0, groups: []});
        }
        return day;
    };
    // Pacific midnight is 07:00 or 08:00 UTC: start before either, and keep the days asked for.
    for (let now = Date.parse(`${first}T06:00:00Z`); ; now += STEP_MS) {
        const {date, hour} = pacific(now);
        if (date > last) break;
        if (date < first) continue;
        for (const current of hour === 0 ? [dayBefore(date), date] : [date]) {
            const day = dayOf(current);
            let seen = day.seen;
            while (seen < day.reports.length && day.reports[seen]!.observed_at_ms <= now) seen++;
            // The groups change only when a report comes.
            if (seen !== day.seen) {
                day.seen = seen;
                day.groups = groupsOf(grid, day.reports.slice(0, seen));
            }
            for (const group of day.groups) {
                if (group.endMs < now - FILE_HORIZONS_MIN.at(-1)! * 60_000) continue;
                shares.groups[group.count]++;
                shares.total++;
                if (group.unmeasured) shares.unmeasured++;
            }
        }
        for (const key of days.keys()) if (key < dayBefore(date)) days.delete(key);
    }
    return shares;
}

export const shareOf = ({groups, total}: Shares): Record<Count, number> =>
    Object.fromEntries(COUNTS.map(count => [count, total ? groups[count] / total : 0])) as Record<Count, number>;
