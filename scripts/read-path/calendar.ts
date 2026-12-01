/**
 * The calendar's day counts, one file per Pacific month, from the read-path
 * build's occurrences, build.occurrences (decision 056; decision 061).
 *
 *   EXPORT_DIR=… node scripts/read-path/calendar.ts <snapshot.duckdb>
 *
 * Writes $EXPORT_DIR/calendar/<YYYY-MM>.json:
 *
 *   {"puget-sound": {"2026-09-04": 31, …}, "salish-sea": {…}, …, "everywhere": {…}}
 *
 * What the calendar's `occurrence_days` call returns today, for every region at
 * once: a day's count of occurrences inside the region's box. The same rules, so
 * the circles don't change size when the source does:
 *   - a day is a Pacific day (America/Los_Angeles)
 *   - the box is inclusive on every side
 *   - a row without a location is not counted, not even for "Everywhere", whose
 *     function bounds are the whole world and so exclude only a missing one.
 * The boxes are the map's own, imported from src/constants.ts, so a region can't
 * be redrawn in one place and not the other.
 *
 * Every month from the first occurrence's to the current Pacific month has a
 * file, an empty object for a month with none: the site reads every month up to
 * the build's coverage (src/read-path.ts), and a missing file there shows as a
 * failed request in the browser's console, which on the first of each month
 * failed the production smoke test until the month's first sighting arrived.
 * A day with none in a region is absent from that region's map. Months, not
 * days, because the calendar draws six weeks at a time: at most three files per
 * view, and a new sighting today rewrites only this month's.
 */

import * as path from 'node:path';

import { REGIONS } from '../../src/constants.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { DAY_ZONE, dayOf } from './pacific-day.ts';
import { recoverDir, replaceDir } from './replace-dir.ts';

/** occurrence_days' bounds when a region has none: the whole world. */
const WORLD = [-180, -90, 180, 90] as const;

export type MonthCounts = Record<string, Record<string, number>>;

export async function writeCalendar(snapshot: string, exportDir: string, now: Date = new Date()): Promise<{months: number}> {
    const outDir = path.join(exportDir, 'calendar');
    await recoverDir(outDir);

    const months = new Map<string, MonthCounts>();
    // Measured on 63,762 occurrences: runs out at 32 MB, completes at 64; uncapped it
    // peaked at 275 MB, and at 96 MB it peaks at 239.
    await withSnapshot(snapshot, {memory: '96MB'}, async conn => {
        await conn.run(`
            CREATE TEMP TABLE located AS
            SELECT ${dayOf('observed_at')} AS day,
                   json_extract(doc, '$.location.lon')::DOUBLE AS lon,
                   json_extract(doc, '$.location.lat')::DOUBLE AS lat
            FROM store.build.occurrences
        `);
        for (const region of REGIONS) {
            const [minLon, minLat, maxLon, maxLat] = region.extent ?? WORLD;
            const reader = await conn.runAndReadAll(`
                SELECT day, count(*)::INTEGER
                FROM located
                WHERE lon BETWEEN ${minLon} AND ${maxLon} AND lat BETWEEN ${minLat} AND ${maxLat}
                GROUP BY day
                ORDER BY day
            `);
            for (const [day, count] of reader.getRows() as [string, number][])
                tally(months, region.slug, day, count);
        }
    });

    for (const month of monthsThrough(months, pacificMonth(now))) if (!months.has(month)) months.set(month, {});
    await replaceDir(outDir, [...months].sort(([a], [b]) => a.localeCompare(b))
        .map(([month, counts]) => [`${month}.json`, JSON.stringify(counts)] as [string, string]));
    return {months: months.size};
}

/** The month of a moment on the Pacific calendar, as YYYY-MM. */
export function pacificMonth(moment: Date): string {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone: DAY_ZONE, year: 'numeric', month: '2-digit'}).formatToParts(moment);
    return `${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}`;
}

/** Every YYYY-MM from the earliest month counted to `last`, inclusive; just `last` when none is counted. */
function monthsThrough(counted: ReadonlyMap<string, unknown>, last: string): string[] {
    const first = [...counted.keys()].sort()[0] ?? last;
    const out: string[] = [];
    let [year, month] = first.split('-').map(Number) as [number, number];
    for (let m = first; m <= last; m = `${year}-${String(month).padStart(2, '0')}`) {
        out.push(m);
        if (++month > 12) { month = 1; year++; }
    }
    return out;
}

function tally(months: Map<string, MonthCounts>, region: string, day: string, count: number): void {
    const month = day.slice(0, 7);
    let counts = months.get(month);
    if (!counts) months.set(month, counts = {});
    (counts[region] ??= {})[day] = count;
}

export async function main(): Promise<void> {
    const [snapshot] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || !exportDir) {
        console.error('usage: EXPORT_DIR=… calendar.ts <snapshot.duckdb>');
        process.exit(2);
    }
    const {months} = await writeCalendar(snapshot, exportDir);
    console.log(`calendar/: ${months} month files`);
}

if (import.meta.main) {
    await main();
}
