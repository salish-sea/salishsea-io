/**
 * One file per Pacific calendar day of occurrences, from the occurrences the build
 * derives into the snapshot file, build.occurrences (salish-t3g.1; decision 061).
 *
 *   EXPORT_DIR=… node scripts/read-path/occurrence-days.ts <snapshot.duckdb> [--water-mask <png> <json>]
 *
 * Writes $EXPORT_DIR/days/<YYYY-MM-DD>.json for every day that has at least one
 * occurrence: a JSON array, newest first — what `fetchOccurrences` receives for
 * that day with no region selected. The region is left to the browser, so the
 * seven regions don't multiply the files.
 *
 * A day with no occurrences has no file here (a recent one has an empty file in
 * quiet-days/, quiet-days.ts). The directory is replaced whole each
 * run, so a day that loses its last occurrence loses its file too.
 *
 * Or only some days (Stelis ADR 0016, salish-9uu.8.2): the build observes the
 * occurrences by Pacific day, and when it knows which days moved since the last build
 * it names them in STELIS_REBUILD_KEYS (newline-separated), one file each to rewrite in
 * place, atomically, the rest of the directory untouched; a named day with no rows left
 * loses its file. Days that emptied are the build's to prune (it knows the removed
 * keys; this is told only what to write). A save touches one day, and this is how the
 * build stops rewriting 4,400 files for it. Without the variable, the whole directory
 * as before. The grouping here and the build's key expression are the same by hand
 * (pacific-day.ts's dayOf), and the build checks the directory's files against its keys.
 *
 * The join is also given what the build knows of each day beyond its reports (`dayContexts`,
 * decision 134): the registered animals each report names (build.occurrence_animals) and, for
 * a day that ended less than an hour ago, the build's clock (snapshot.day_clock). The build
 * observes both by Pacific day too, so a day whose animals or clock moved is named as one
 * whose reports moved: today's on every build, since its clock does. The branching rule reads
 * both: the animals break a tie between links, and a meet waits an hour by the clock.
 *
 * Each occurrence carries `segment`, the travel segment the build put it in (decision
 * 111): the id of the segment's oldest occurrence, and `follows`, the report it follows on
 * its track (decision 134), from the day's rows as the file lists them (`dayTracks` in
 * src/day-tracks.ts), measuring distance by sea on the basemap's water
 * mask when told where it is (salish-20u7.3; the build always does). The browser groups by
 * it rather than joining the day again, and so do the encounter timelines (encounters.ts),
 * which read these files. Editing this script or what it imports (the join rule included) changes the
 * task's address, so the first build after a change rewrites every file.
 *
 * Deterministic by construction: rows are ordered by observed_at and then id
 * (PostgREST ordered by observed_at alone, so ties there fell in no particular
 * order), and each document is re-serialized compactly from its JSON text, whose
 * key order the derivation fixes as Postgres's to_jsonb did.
 */

import * as path from 'node:path';

import { access, readdir, rename, rm, writeFile } from 'node:fs/promises';

import type { Occurrence } from '../../src/types.ts';
import { dayTracks, type DayContext } from '../../src/day-tracks.ts';
import { chainsOf, headChain, isArea, isRelayed, linksOf, sightingBefore, tieAreas, type DistanceM, type Segment } from '../../src/segments.ts';
import { nearestEdgePoint, reachesRange, type LegOf, type TieOf } from '../../src/sea-distance.ts';
import { withSnapshot } from './duckdb-budget.ts';
import type { DuckDBConnection } from '@duckdb/node-api';
import { dayOf } from './pacific-day.ts';
import { recoverDir, replaceDir } from './replace-dir.ts';
import { waterMaskArgs } from './water-mask.ts';

const exists = (p: string) => access(p).then(() => true, () => false);

const DAY_EXPR = dayOf('observed_at');
const A_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The days the build asks to have rewritten, newline-separated in STELIS_REBUILD_KEYS;
 * null when it says nothing, which means every day. A key that is not a date — an
 * empty one included, which is what the build makes of a NULL observed_at, a row no
 * day file holds (dayFiles) — is a disagreement between the two groupings, refused
 * rather than interpolated or dropped.
 */
export function rebuildKeys(env: NodeJS.ProcessEnv): string[] | null {
    const raw = env['STELIS_REBUILD_KEYS'];
    if (raw === undefined) return null;
    const keys = raw === '' ? [] : raw.replace(/\n$/, '').split('\n');
    for (const key of keys) if (!A_DAY.test(key)) throw new Error(`STELIS_REBUILD_KEYS names a day that is not a date: ${JSON.stringify(key)}`);
    return keys;
}

/**
 * Past this many named days, a partial run costs more than the swap — one query and
 * two renames per file against one pass and two renames — and readers see a mixed
 * directory for longer. Whether a run is partial at all is the build's decision (it
 * has a basis or it has not); this is only how a partial run told "most of them"
 * chooses to do the work. The build's prune and identity check are the same either way.
 */
export const PARTIAL_LIMIT = 500;

/**
 * Write the day files for `snapshot` under `exportDir/days`: every day, replacing the
 * directory whole (`keys` null), or only `keys` (the days the build says moved), each
 * file rewritten in place and the rest untouched. Returns what it wrote, and how.
 */
export async function writeDays(
    snapshot: string,
    exportDir: string,
    keys: readonly string[] | null,
    distanceM?: DistanceM,
    legOf?: LegOf,
    tieOf?: TieOf,
): Promise<{files: number, occurrences: number, mode: 'all' | 'some'}> {
    const outDir = path.join(exportDir, 'days');
    await recoverDir(outDir);
    // a partial run rewrites files in a directory the last run left; with none to
    // rewrite into (a fresh export dir, a hand run), it is a full run
    if (keys !== null && keys.length <= PARTIAL_LIMIT && await exists(outDir))
        return {...await writeSomeDays(snapshot, outDir, keys, distanceM, legOf, tieOf), mode: 'some'};

    const counts = {files: 0, occurrences: 0};
    // Measured on 63,762 occurrences: runs out at 64 MB; at 128 the process peaks at
    // ~380 MB on macOS (366 on Fly uncapped). Most of that is outside DuckDB's budget,
    // in node-api holding the sorted result: the same query peaks at 152 MB in the
    // DuckDB CLI. Assembling each day's file in DuckDB instead (string_agg) was
    // byte-identical but peaked at 854 MB, so the cap is what's taken here.
    await withSnapshot(snapshot, {memory: '128MB'}, async conn => {
        // Streamed, a chunk of rows at a time, in day order: each day's file is
        // finished and written before the next day's rows are read. Reading every
        // row at once held the whole table three times over (DuckDB's result,
        // its JS copy, the parsed documents) and took the 1 GB Fly machine down.
        const contextOf = await dayContexts(conn, null);
        const result = await conn.stream(`
            SELECT ${DAY_EXPR} AS day, doc
            FROM store.build.occurrences
            ORDER BY day, observed_at DESC, id
        `);
        await replaceDir(outDir, dayFiles(result.yieldRows() as AsyncIterable<[string, string][]>, counts, distanceM, legOf, tieOf, contextOf));
    });
    return {...counts, mode: 'all'};
}

/**
 * The named days only, each file written beside itself and renamed into place, so a
 * reader — the Fly app serves this directory — sees the old file or the new one. A day
 * named but empty loses its file: its rows went while the build was deciding, and a
 * file for a day with no occurrences is what the whole-directory run never leaves.
 */
async function writeSomeDays(
    snapshot: string, outDir: string, keys: readonly string[], distanceM?: DistanceM, legOf?: LegOf,
    tieOf?: TieOf,
): Promise<{files: number, occurrences: number}> {
    const counts = {files: 0, occurrences: 0};
    // a run killed between writing a file beside itself and renaming it leaves the
    // `.partial` where the app would serve it; swept before and after. So is what a
    // full run killed mid-swap leaves beside the directory (replace-dir.ts's staging and
    // previous), which only a full run would otherwise clear.
    const sweep = async () => {
        for (const name of await readdir(outDir))
            if (name.endsWith('.partial')) await rm(path.join(outDir, name), {force: true});
        for (const beside of ['staging', 'previous']) await rm(`${outDir}.${beside}`, {recursive: true, force: true});
    };
    await sweep();
    if (keys.length === 0) return counts;
    try {
        await withSnapshot(snapshot, {memory: '128MB'}, async conn => {
            const contextOf = await dayContexts(conn, keys);
            const result = await conn.stream(`
                SELECT ${DAY_EXPR} AS day, doc
                FROM store.build.occurrences
                WHERE ${DAY_EXPR} IN (${keys.map(k => `'${k}'`).join(', ')})
                ORDER BY day, observed_at DESC, id
            `);
            const written = new Set<string>();
            for await (const [name, body] of dayFiles(result.yieldRows() as AsyncIterable<[string, string][]>, counts, distanceM, legOf, tieOf, contextOf)) {
                const final = path.join(outDir, name);
                const partial = `${final}.partial`;
                await writeFile(partial, body);
                await rename(partial, final);
                written.add(name);
            }
            for (const key of keys)
                if (!written.has(`${key}.json`)) await rm(path.join(outDir, `${key}.json`), {force: true});
        });
    } finally {
        await sweep();
    }
    return counts;
}

/**
 * Rows in day order, as one file per day: each emitted once its day's rows have all
 * arrived. A row with no day (a NULL observed_at: DuckDB orders those last) is on no
 * day's file and is left out, uncounted — before this it was counted and then lost to
 * the day sentinel.
 */
export async function* dayFiles(
    chunks: AsyncIterable<[string | null, string][]>,
    counts = {files: 0, occurrences: 0},
    distanceM?: DistanceM,
    legOf?: LegOf,
    tieOf?: TieOf,
    contextOf: (day: string) => DayContext = () => ({}),
): AsyncGenerator<[string, string]> {
    let day: string | null = null;
    let list: Record<string, unknown>[] = [];
    for await (const rows of chunks) {
        for (const [rowDay, doc] of rows) {
            if (rowDay === null) continue;
            if (rowDay !== day) {
                if (day !== null) {
                    counts.files++;
                    yield [`${day}.json`, JSON.stringify(withSegments(list, distanceM, legOf, tieOf, contextOf(day)))];
                }
                day = rowDay;
                list = [];
            }
            list.push(JSON.parse(doc));
            counts.occurrences++;
        }
    }
    if (day !== null) {
        counts.files++;
        yield [`${day}.json`, JSON.stringify(withSegments(list, distanceM, legOf, tieOf, contextOf(day)))];
    }
}

/**
 * A day's documents, in the order the file lists them, each with its `segment`, and after it the
 * fields the map draws a track from (decisions 113, 126, 128 and 134). The day is joined into
 * tracks by `dayTracks` (src/day-tracks.ts); the encounter timelines group each day by the
 * `segment` this writes (scripts/read-path/encounters.ts), and the map draws each track along
 * its links:
 *
 *  - `follows`, the report it follows on its track (decision 134): on a track that does not fork,
 *    the one before it in its segment, oldest first and then by id, bouts and relayed reports
 *    included; absent on a track's first report, and it may name a report of another group.
 *    `meets`, on a sighting where two branches meet, the second report it follows;
 *  - `area_m` on a report that is an area, not a point (`areaRadiusM`, src/segments.ts), the
 *    radius of where the animals may have been;
 *  - `relays` on a report that only relays what one of Orcasound's hydrophones heard (`relaysHydrophone`,
 *    src/relayed.ts, decision 128): the hydrophone's slug. It stays in its segment, which joins and counts
 *    it, but is skipped as a bout is, and is not an area: no tie, no gap, no range of its own;
 *  - `leg` on a sighting that the straight line from the sighting it follows does not reach across
 *    water: the route by sea between the two (`legOf`, given only when the build has the water
 *    mask). That sighting is the nearest one back along `follows` (`sightingBefore`), past any
 *    bout or relayed report: the line runs through sightings only. `meet_leg` is the same along `meets`;
 *  - `gap: true` on a sighting whose line from the sighting before skips an area and does not pass
 *    through that area's range (each, if it skips several): the animals were in the range, so there
 *    is no line there (decision 126). It is written in place of a `leg`, and an absent `leg` is a
 *    straight hop, so the gap needs a mark of its own;
 *  - `tie` on the area that ends a chain of a track (`chainsOf` and `tieAreas`, src/segments.ts),
 *    when the chain's last sighting is outside its range: the route by sea from that sighting to the
 *    nearest point of the range's edge. Where one area ends two chains, the tie is from the head's
 *    chain (`headChain`), the one the map labels; `tie_start` on the area that begins it, from the edge to the
 *    first sighting. `tieOf` routes it with the mask; without one it is the straight line, which a
 *    hand run or a test may draw across land. On a track that does not fork there is one chain.
 *
 * The rules read `observed_at_ms`, which the browser adds on reading a file; it is added here for
 * them only and not written. Which reports join is the join's alone: none of this changes a segment.
 */
export function withSegments(list: Record<string, unknown>[], distanceM?: DistanceM, legOf?: LegOf, tieOf?: TieOf, context: DayContext = {}): Record<string, unknown>[] {
    return withTracks(list, dayTracks(list, distanceM, context), legOf, tieOf);
}

/**
 * What the build knows of each day beyond its reports (`DayContext`, decision 134), for `days` (all
 * of them when null): the registered animals each report names, from `build.occurrence_animals`
 * (derive-occurrence-animals.ts), and the build's clock for a day that ended less than an hour ago,
 * from `snapshot.day_clock` (snapshot.ts). The build observes both by Pacific day, as it does the
 * occurrences, so a change to either names the days to rewrite. A few thousand short rows: read
 * whole, beside the stream of documents rather than joined into it, so the documents' query and the
 * bytes it writes are as they were.
 */
export async function dayContexts(conn: DuckDBConnection, days: readonly string[] | null): Promise<(day: string) => DayContext> {
    const only = (expr: string) => days === null ? '' : `WHERE ${expr} IN (${days.map(k => `'${k}'`).join(', ')})`;
    const contexts = new Map<string, {animals: Map<string, readonly string[]>, now?: number}>();
    const of = (day: string) => contexts.get(day) ?? contexts.set(day, {animals: new Map()}).get(day)!;
    const animals = await conn.runAndReadAll(`
        SELECT ${DAY_EXPR} AS day, id, to_json(animals)::VARCHAR FROM store.build.occurrence_animals ${only(DAY_EXPR)}
    `);
    for (const [day, id, list] of animals.getRows() as [string, string, string][]) of(day).animals.set(id, JSON.parse(list));
    const clock = await conn.runAndReadAll(`SELECT day, epoch_ms(now) FROM store.snapshot.day_clock ${only('day')}`);
    for (const [day, now] of clock.getRows() as [string, bigint][]) of(day).now = Number(now);
    return day => contexts.get(day) ?? {};
}

/**
 * The day's documents with the fields of `withSegments`, from tracks already decided: `segments`
 * as `tracksFrom` (src/segments.ts) gives them, from any rule's places, so that a test can hand it
 * places made by hand, or today's rule's (`todaysPlaces`).
 */
export function withTracks(list: Record<string, unknown>[], segments: readonly Segment[], legOf?: LegOf, tieOf?: TieOf): Record<string, unknown>[] {
    const reports = new Map(segments.flatMap(s => s.occurrences.map(o => [o.id, o] as const)));
    const legs = new Map<string, [number, number][]>();
    const meetLegs = new Map<string, [number, number][]>();
    const ties = new Map<string, [number, number][]>();
    const startTies = new Map<string, [number, number][]>();
    const gaps = new Set<string>();
    for (const segment of segments) {
        const links = linksOf(segment);
        for (const report of segment.occurrences) {
            if (isArea(report) || isRelayed(report)) continue;
            for (const via of ['follows', 'meets'] as const) {
                const {from, areas, relayed} = sightingBefore(report, links, via);
                if (!from) continue;
                // A line that skips areas and relayed reports stands for the hops it replaces: searched out to their limits together.
                const leg = legOf ? legOf(coord(from), coord(report), areas.length + relayed + 1) : null;
                // ...and is drawn only where it passes through the range of each area it skips. Otherwise it
                // contradicts the area (the animals were in its range), and the line has a gap there. A meet
                // never starts or ends at an area (decision 134), so it skips none.
                const path = leg ?? [coord(from), coord(report)];
                if (areas.some(area => !reachesRange(path, coord(area), area.area_m!))) { if (via === 'follows') gaps.add(report.id); }
                else if (leg) (via === 'follows' ? legs : meetLegs).set(report.id, leg);
            }
        }
        // Each chain's end tie, and the start tie of the track's first branch only (decision 134). The
        // head's chain first (`headChain`): where one bout ends two chains, its tie runs from the head
        // chain's last sighting, so the tie the map draws is the one it puts the label at.
        const chains = chainsOf(segment);
        const head = headChain(segment, chains);
        for (const {reports: chain, notEnd, first: firstBranch} of [head, ...chains.filter(c => c !== head)]) {
            const {first, last, end, start: area} = tieAreas(chain, notEnd);
            const start = firstBranch ? area : undefined;
            if (end && !ties.has(end.id)) {
                const tie = tieFor(coord(last!), coord(end), end.area_m!, tieOf);
                if (tie) ties.set(end.id, tie);
            }
            if (start && !startTies.has(start.id)) {
                const tie = tieFor(coord(first!), coord(start), start.area_m!, tieOf);
                if (tie) startTies.set(start.id, tie.reverse());
            }
        }
    }
    // What a document already says of its track (a file read back, a test's rows) gives way to the
    // tracks supplied: a field they don't give is left out, not kept from before.
    const STALE = new Set(['follows', 'meets', 'leg', 'meet_leg', 'gap', 'tie', 'tie_start']);
    return list.map(doc => {
        const id = doc['id'] as string;
        const report = reports.get(id)!;
        return {
            ...Object.fromEntries(Object.entries(doc).filter(([key]) => !STALE.has(key))), segment: report.segment,
            ...(report.follows !== undefined && {follows: report.follows}),
            ...(report.meets !== undefined && {meets: report.meets}),
            ...(report.area_m !== undefined && {area_m: report.area_m}),
            ...(report.relays !== undefined && {relays: report.relays}),
            ...(legs.has(id) && {leg: legs.get(id)}),
            ...(meetLegs.has(id) && {meet_leg: meetLegs.get(id)}),
            ...(gaps.has(id) && {gap: true}),
            ...(ties.has(id) && {tie: ties.get(id)}),
            ...(startTies.has(id) && {tie_start: startTies.get(id)}),
        };
    });
}

/** The route from a sighting to the edge of a range, by sea if there is a mask, else straight; null inside the range. */
function tieFor(sighting: [number, number], centre: [number, number], radiusM: number, tieOf?: TieOf): [number, number][] | null {
    if (tieOf) return tieOf(sighting, centre, radiusM);
    const edge = nearestEdgePoint(sighting, centre, radiusM);
    return edge && [sighting, edge.map(v => Math.round(v * 1e5) / 1e5) as [number, number]];
}

const coord = ({location: {lon, lat}}: Occurrence): [number, number] => [lon!, lat!];

export async function main(): Promise<void> {
    const {rest: [snapshot, ...extra], distanceM, legOf, tieOf} = waterMaskArgs(process.argv.slice(2));
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || extra.length || !exportDir) {
        console.error('usage: EXPORT_DIR=… occurrence-days.ts <snapshot.duckdb> [--water-mask <png> <json>]');
        process.exit(2);
    }
    const keys = rebuildKeys(process.env);
    const {files, occurrences, mode} = await writeDays(snapshot, exportDir, keys, distanceM, legOf, tieOf);
    console.log(mode === 'all'
        ? `days/: ${files} files, ${occurrences} occurrences${keys === null ? '' : ` (told ${keys.length} days, past the partial limit: replaced whole)`}`
        : `days/: ${files} of ${keys!.length} named day(s) rewritten in place, ${occurrences} occurrences; the rest as they were`);
}

// Only when run as a script, so the test can import writeDays.
if (import.meta.main) {
    await main();
}
