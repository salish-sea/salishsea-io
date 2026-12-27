/**
 * The cases a hydrophone's forecast is scored on (bd `salish-2adm.7`): a sighting of what the
 * hydrophone heard, near it and soon after its last detection. A hydrophone's detections are on no
 * track, so there is no track's next report to score against (decision 149); the next sighting
 * stands in for it, and there is one only where somebody was watching and reported.
 *
 * The forecast is the one the build would have made at the time of the sighting: the hydrophones'
 * groups and each one's head come from the build's own functions (scripts/read-path/forecasts.ts),
 * read from the stretch files as the site serves them now.
 */
import { inObservationZone, observedDate } from '../../src/constants.ts';
import { coordOf, isPosition } from '../../src/forecast-head.ts';
import { toWater } from '../../src/forecast-model.ts';
import { readKnownBy } from '../../src/heard.ts';
import { isOfHeard } from '../../src/now-list.ts';
import { seaDistance, type LonLat, type WaterGrid } from '../../src/sea-distance.ts';
import { readText, reportText } from '../../src/sighting-text.ts';
import { isArea, isRelayed } from '../../src/segments.ts';
import { CETACEA } from '../../src/stretches.ts';
import type { StretchDay } from '../../src/types.ts';
import { headOf, hydrophoneGroups, type ScientificNames } from '../read-path/forecasts.ts';
import { metresBetween, MOST_HORIZON_H, occurrence, oldestFirst, type Case, type Report } from './cases.ts';

/** A sighting this far from a hydrophone, or nearer, may be a case of it (decision 149). */
export const NEAR_M = 20_000;

/** A case's head is the hydrophone's, and its next report the sighting. Its `track`, which the intervals redraw as a whole, is one hydrophone on one Pacific day. */
export type HeardCase = Case & {
    hydrophone: string,
    /** What was heard, by its register entity. */
    heard: string,
    /** From the hydrophone to the sighting, by whichever distance `Near` judged it near by. */
    metres: number,
};

/**
 * How many hours after Pacific midnight the build stops reading the day before's stretch file. The
 * rule is written only in SQL, as `INTERVAL 1 HOUR` in `DAY_CLOCK_SQL`
 * (scripts/read-path/snapshot.ts), which says which days the forecasts task reads.
 */
const YESTERDAY_READ_HOURS = 1;

/** Whether the build, at `atMs`, still reads the stretch file of the day a detection was on. */
function stillRead(detectionMs: number, atMs: number): boolean {
    const [heardOn, asked] = [detectionMs, atMs].map(ms => inObservationZone(new Date(ms).toISOString()));
    return heardOn!.toPlainDate().equals(asked!.toPlainDate()) || asked!.hour < YESTERDAY_READ_HOURS;
}

/**
 * Why a sighting near a hydrophone, of what it heard, makes no case there, counted once for each
 * hydrophone and species heard; and the reports that are not sightings, which are counted where
 * they came within the two hours and would otherwise have made a case.
 */
export type HeardDropped = {
    alreadyUsed: number, tooLate: number,
    /** The detection was on the day before, which the build no longer read at the sighting's time. */
    notPublished: number,
    outsideMask: number, lastOnLand: number, nextOnLand: number,
    relayed: number, bout: number,
};
export const noneHeardDropped = (): HeardDropped =>
    ({alreadyUsed: 0, tooLate: 0, notPublished: 0, outsideMask: 0, lastOnLand: 0, nextOnLand: 0, relayed: 0, bout: 0});

/** How far a point is from a hydrophone, in metres, or null where it is not near enough. */
export type Near = (hydrophone: LonLat, sighting: LonLat) => number | null;

const within = (metres: number) => metres <= NEAR_M ? metres : null;

export const inStraightLine: Near = (a, b) => within(metresBetween(a, b));

/**
 * Near by water. A point the mask cannot measure from is judged in a straight line, as the
 * stretches' overlaps are, and the case is then left out for what is wrong with the point.
 */
export const byWater = (grid: WaterGrid): Near => (a, b) => {
    const straight = inStraightLine(a, b);
    if (straight === null) return null;
    // A search stopped at exactly the limit refuses a route just under it once straightened.
    const found = seaDistance(grid, a, b, {limitM: NEAR_M * 1.1});
    switch (found.kind) {
        case 'straight':
        case 'routed': return within(found.distanceM);
        case 'beyond-limit': return null;
        case 'out-of-range':
        case 'no-water': return straight;
    }
};

/**
 * Whether a report's text reads as of animals only heard (the site's own reading, src/heard.ts).
 * Many such reports are positions all the same: a report is relayed only where its whole text is
 * understood (decision 128).
 */
export function saysOnlyHeard({body}: Report): boolean {
    if (!body) return false;
    const text = reportText(body);
    return readKnownBy(text, readText(text).direction) === 'heard';
}

export type Days = {
    /** A date's day file, or null where there is none. */
    reports: (date: string) => Record<string, unknown>[] | null,
    /** A date's stretch file, or null where there is none. */
    stretches: (date: string) => StretchDay | null,
};

export const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * The cases of the sightings in these dates' day files, which must be in order. A sighting is a
 * report the build forecasts from (`isPosition`, so not a relayed one) that is not an area: a
 * bout is itself what was heard. It is paired with each nearby hydrophone's latest detection, at
 * or before it, of what it is a sighting of, and only the first sighting after a detection is a
 * case with it. A report that `ignored` picks is taken for no sighting at all.
 */
export function hydrophoneCases(
    grid: WaterGrid, dates: readonly string[], days: Days, names: ScientificNames, near: Near, ignored: (report: Report) => boolean = () => false,
): {cases: HeardCase[], dropped: HeardDropped} {
    const cases: HeardCase[] = [], dropped = noneHeardDropped();
    const used = new Set<string>();
    for (const date of dates) {
        const reports = (days.reports(date) ?? []).map(occurrence)
            .filter(r => r.location?.lon != null && r.location.lat != null)
            // A relayed report is kept here only to be counted.
            .filter(r => isPosition({...r, relays: undefined}) && !ignored(r))
            .toSorted(oldestFirst);
        if (!reports.length) continue;
        // The day before's stretches too: a detection late on one day may have its sighting early on the
        // next, while the build still reads yesterday's (`stillRead`).
        const stretches = [date, dayBefore(date)].flatMap(d => days.stretches(d) ?? []);
        const hydrophones = new Map(stretches.flatMap(s => s.hydrophones.map(h => [h.id, h.name] as const)));
        for (const report of reports) {
            const at = report.observed_at_ms;
            for (const group of hydrophoneGroups(stretches.map(s => ({reports: [], stretches: s})), at)) {
                const {key, species} = group.heard!, bout = group.earlier[0]!;
                // Every report here is a whale's, having passed `isPosition` above (a relayed one but for
                // its being relayed), so "any whale", for a detection of only a whale, takes no seal.
                if (!isOfHeard({whaleOnly: species === CETACEA, scientificName: names.get(species) ?? null}, report.taxon.scientific_name)) continue;
                const metres = near(coordOf(bout), coordOf(report));
                if (metres === null) continue;
                const horizonH = (at - bout.observed_at_ms) / 3_600_000;
                const inTime = horizonH < MOST_HORIZON_H, published = stillRead(bout.observed_at_ms, at);
                if (isRelayed(report)) { if (inTime && published) dropped.relayed++; continue; }
                if (isArea(report)) { if (inTime && published) dropped.bout++; continue; }
                if (!inTime) { dropped.tooLate++; continue; }
                if (!published) { dropped.notPublished++; continue; }
                const detection = `${key} ${bout.observed_at_ms}`;
                if (used.has(detection)) { dropped.alreadyUsed++; continue; }
                used.add(detection);
                if (!grid.contains(...coordOf(bout)) || !grid.contains(...coordOf(report))) { dropped.outsideMask++; continue; }
                const head = headOf(grid, group, names);
                if (!head) { dropped.lastOnLand++; continue; }
                const nextPoint = toWater(grid, coordOf(report));
                if (!nextPoint) { dropped.nextOnLand++; continue; }
                const hydrophone = hydrophones.get(key.split(':')[1]!)!;
                const track = `${observedDate(new Date(bout.observed_at_ms).toISOString())} ${hydrophone}`;
                cases.push({...head, track, next: report, horizonH, nextPoint, hydrophone, heard: species, metres});
            }
        }
    }
    return {cases, dropped};
}
