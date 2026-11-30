/**
 * One file per Pacific day that has Orcasound detections: the day's stretches, the
 * hydrophones that heard them and each detection as a small tuple, for the card of a
 * stretch (decision 125, salish-fizm.4).
 *
 *   EXPORT_DIR=… node scripts/read-path/stretches.ts <snapshot.duckdb>
 *
 * Writes $EXPORT_DIR/stretches/<YYYY-MM-DD>.json, shaped as src/types.ts's StretchDay, from
 * `build.detections` (derive/detections.sql), the bouts among `build.occurrences`, the
 * snapshot's `public.hydrophones` and the register's ancestry, which says what species a
 * taxon is of. A day with no detections has no file; src/read-path.ts reads that as no
 * stretches. Nothing else reads build.detections, and the day files are unchanged.
 *
 * Every day is computed every run, not keyed by day as days/ is. days/ can be written a day at
 * a time because the build observes build.occurrences by Pacific day (Stelis ADR 0016).
 * build.detections is replaced whole by the derivation and is not observed that way, so the
 * task cannot be told which days moved. Computing them all is cheap (27,000 detections over
 * three years, under a second), so the files are what is kept from changing: a file is written
 * only when its bytes differ, so a browser that already has a day is not made to fetch it
 * again, and only a day that has gone loses its file (`writeChanged`). Each file is written
 * beside itself and renamed into place, so a reader sees the old file or the new one.
 *
 * `built.json` is written every run, and the task runs at least daily (it reads snapshot-day,
 * as the archive does): the heartbeat reads its age (scripts/ingest/heartbeat.ts), since
 * the manifest does not wait on this task and nothing else would say it was failing.
 *
 * It reads `build.orcasound_bouts` rather than `build.occurrences`, so a Maplify or iNaturalist
 * change or a save does not rerun it.
 *
 * A stretch is computed in `stretchesOfDay`, a function of rows with no database in it, so
 * the rule can be tested alone (stretches.test.ts).
 */

import * as path from 'node:path';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';

import { seaDistance, type WaterGrid } from '../../src/sea-distance.ts';
import type { DetectionTick, Stretch, StretchBout, StretchDay, StretchHydrophone } from '../../src/types.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { dayOf, DAY_ZONE } from './pacific-day.ts';
import { attachRegister, registerFile } from './register-file.ts';
import { recoverDir } from './replace-dir.ts';
import { loadWaterGrid } from './water-mask.ts';

/** More than this between two detections of a species at a hydrophone and a stretch ends (125). */
export const GAP_MS = 30 * 60 * 1000;

/** Cetacea: what a detection that claims only a whale is, and that nobody has settled further (122). */
export const WHALE_ONLY = 'SSA:0000934';

/** A detection that is not rejected. */
export type DetectionRow = {feed: string, atMs: number, taxon: string, confirmed: boolean};

/** An Orcasound bout's occurrence: where, of what, and when; `endMs` null while it is open. */
export type BoutRow = {id: string, feed: string, taxon: string, startMs: number, endMs: number | null};

export type HydrophoneRow = {id: string, slug: string, name: string, lat: number, lon: number, rangeM: number};

/** A Pacific calendar day, from its midnight to the next (they are 23 or 25 hours long twice a year). */
export type DayWindow = {startMs: number, endMs: number};

const iso = (ms: number): string => new Date(ms).toISOString().replace('Z', '+00:00');
const seconds = (ms: number): number => Math.floor(ms / 1000);
const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

/** The distance between two points on the Earth, in metres, by the haversine formula. */
export function distanceM(a: {lat: number, lon: number}, b: {lat: number, lon: number}): number {
    const rad = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
        + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

/**
 * How far apart two hydrophones are by sea, as far as it matters: the distance when it is less
 * than the sum of their ranges (a route around land included), else Infinity. A hydrophone the
 * mask cannot place (outside it, or in water the sea does not reach) is measured in a straight
 * line, as the join measures such a point (src/sea-distance.ts's seaDistanceFor).
 */
export function seaApart(grid: WaterGrid): (a: HydrophoneRow, b: HydrophoneRow) => number {
    return (a, b) => {
        const found = seaDistance(grid, [a.lon, a.lat], [b.lon, b.lat], {limitM: a.rangeM + b.rangeM});
        switch (found.kind) {
            case 'straight':
            case 'routed': return found.distanceM;
            case 'beyond-limit': return Infinity;
            case 'out-of-range':
            case 'no-water': return distanceM(a, b);
        }
    };
}

type Run = {first: number, last: number, rows: DetectionRow[]};

/** `rows`, in time order, broken wherever two neighbours are more than GAP_MS apart. */
function runsOf(rows: DetectionRow[]): Run[] {
    const runs: Run[] = [];
    for (const row of rows) {
        const run = runs.at(-1);
        if (run && row.atMs - run.last <= GAP_MS) {
            run.rows.push(row);
            run.last = row.atMs;
        } else runs.push({first: row.atMs, last: row.atMs, rows: [row]});
    }
    return runs;
}

type Item = {feed: string, species: string, run: Run, counted: DetectionRow[]};

/**
 * One Pacific day's file. `detections` are the day's, rejected ones left out already;
 * `bouts` may be any (the day's are taken); `hydrophones` are the places detections can be (a
 * detection at one that is not listed is left out); `speciesOf` says what species a taxon is
 * of; `apartM` how far apart two hydrophones are, which is what overlaps are judged by.
 *
 * Every rule is decision 125's. A detection of a species is in one stretch, of that species
 * at its hydrophone. A detection of only a whale is counted on the nearest species' stretch
 * at its hydrophone, within GAP_MS: the distance is 0 inside it, else to its nearer end. Of two
 * equally near, the one that began first is taken, then the lower species id, so a run
 * gives one answer. The rest make stretches of Cetacea, by the same gap rule among themselves.
 * Only the day's own detections count, so a stretch is cut at midnight and a whale-only
 * detection just after it counts on none of the day before's. A bout with no end yet
 * overlaps no stretch (build.detections gives it no detections either: "no span yet").
 */
export function stretchesOfDay(
    detections: readonly DetectionRow[],
    bouts: readonly BoutRow[],
    hydrophones: readonly HydrophoneRow[],
    speciesOf: (taxon: string) => string,
    window: DayWindow,
    apartM: (a: HydrophoneRow, b: HydrophoneRow) => number = distanceM,
): StretchDay {
    const known = new Map(hydrophones.map(h => [h.id, h]));
    const sorted = detections
        .filter(d => known.has(d.feed))
        .toSorted((a, b) => a.atMs - b.atMs || compare(a.taxon, b.taxon));
    const feeds = [...new Set(sorted.map(d => d.feed))];

    const items: Item[] = [];
    for (const feed of feeds) {
        const mine = sorted.filter(d => d.feed === feed);
        const bySpecies = new Map<string, DetectionRow[]>();
        const whaleOnly: DetectionRow[] = [];
        for (const d of mine) {
            const species = speciesOf(d.taxon);
            if (species === WHALE_ONLY) whaleOnly.push(d);
            else bySpecies.set(species, [...(bySpecies.get(species) ?? []), d]);
        }
        const own: Item[] = [...bySpecies]
            .toSorted(([a], [b]) => compare(a, b))
            .flatMap(([species, rows]) => runsOf(rows).map(run => ({feed, species, run, counted: []})));

        const unplaced: DetectionRow[] = [];
        for (const d of whaleOnly) {
            let best: {item: Item, away: number} | null = null;
            for (const item of own) {
                const away = Math.max(0, item.run.first - d.atMs, d.atMs - item.run.last);
                if (away > GAP_MS) continue;
                if (!best || away < best.away
                    || (away === best.away && (item.run.first < best.item.run.first
                        || (item.run.first === best.item.run.first && item.species < best.item.species))))
                    best = {item, away};
            }
            if (best) best.item.counted.push(d); else unplaced.push(d);
        }
        items.push(...own, ...runsOf(unplaced).map(run => ({feed, species: WHALE_ONLY, run, counted: []})));
    }

    // Whole seconds, for bounds and ticks alike, so a tick is never outside its own stretch's bounds.
    const start = (item: Item) => iso(seconds(item.run.first) * 1000);
    items.sort((a, b) => compare(start(a), start(b)) || compare(a.feed, b.feed) || compare(a.species, b.species));

    const stretchOf = new Map<DetectionRow, number>();
    const stretches: Stretch[] = items.map((item, index) => {
        for (const d of [...item.run.rows, ...item.counted]) stretchOf.set(d, index);
        const taxa: Stretch['taxa'] = {};
        for (const d of item.run.rows) {
            const t = (taxa[d.taxon] ??= {detections: 0, confirmed: 0});
            t.detections++;
            if (d.confirmed) t.confirmed++;
        }
        return {
            hydrophone: item.feed,
            species: item.species,
            started_at: start(item),
            ended_at: iso(seconds(item.run.last) * 1000),
            detections: item.run.rows.length,
            confirmed: item.run.rows.filter(d => d.confirmed).length,
            taxa: Object.fromEntries(Object.entries(taxa).toSorted(([a], [b]) => compare(a, b))),
            whale_only: {detections: item.counted.length, confirmed: item.counted.filter(d => d.confirmed).length},
            bouts: bouts
                .filter(b => b.endMs !== null && b.feed === item.feed && speciesOf(b.taxon) === item.species
                    && b.startMs <= item.run.last && b.endMs >= item.run.first)
                .map(b => b.id).toSorted(),
        };
    });

    // A bout is on the day its span reaches into; an open one only on the day it began.
    const onDay = (b: BoutRow) => b.endMs === null
        ? b.startMs >= window.startMs && b.startMs < window.endMs
        : b.startMs < window.endMs && b.endMs > window.startMs;
    const dayBouts = bouts.filter(onDay);

    const here = feeds.map(id => known.get(id)!).toSorted((a, b) => compare(a.name, b.name) || compare(a.id, b.id));
    const hydrophoneList: StretchHydrophone[] = here.map(h => ({
        id: h.id,
        slug: h.slug,
        name: h.name,
        location: {lat: h.lat, lon: h.lon},
        hearing_range_m: h.rangeM,
        overlaps: here
            .filter(o => o.id !== h.id && apartM(h, o) < h.rangeM + o.rangeM)
            .map(o => o.id).toSorted(),
        detections: sorted.filter(d => d.feed === h.id)
            .map((d): DetectionTick => [seconds(d.atMs), d.taxon, d.confirmed ? 1 : 0, stretchOf.get(d)!]),
        bouts: dayBouts.filter(b => b.feed === h.id)
            .toSorted((a, b) => a.startMs - b.startMs || compare(a.id, b.id))
            .map((b): StretchBout => ({
                id: b.id,
                species: speciesOf(b.taxon),
                started_at: iso(seconds(b.startMs) * 1000),
                ended_at: b.endMs === null ? null : iso(seconds(b.endMs) * 1000),
            })),
    }));

    const species: Record<string, string> = {};
    for (const d of sorted) species[d.taxon] = speciesOf(d.taxon);
    for (const h of hydrophoneList) for (const b of dayBouts.filter(b => b.feed === h.id)) species[b.taxon] = speciesOf(b.taxon);
    return {
        hydrophones: hydrophoneList,
        stretches,
        species: Object.fromEntries(Object.entries(species).toSorted(([a], [b]) => compare(a, b))),
    };
}

/**
 * The species each taxon (or group) entity belongs to, by the register's ancestry
 * (register.ancestor, which stops at the species, and is the first half of derive/sources.sql's
 * register_implies, which detections.sql asks for the killer whale): the entity itself when it is a taxon
 * (Orcinus orca, a humpback, Cetacea), else the nearest taxon above it (Southern Resident
 * and Bigg's both reach the killer whale), else itself.
 */
const SPECIES_SQL = `
    SELECT t.entity_id,
           coalesce(
             CASE WHEN e.kind = 'taxon' THEN t.entity_id END,
             (SELECT a.ancestor_id FROM register.ancestor a
              WHERE a.entity_id = t.entity_id AND a.ancestor_kind = 'taxon'
              ORDER BY a.depth LIMIT 1),
             t.entity_id) AS species
    FROM (SELECT DISTINCT taxon_entity AS entity_id FROM store.build.detections
          UNION SELECT DISTINCT taxon_entity FROM store.build.orcasound_bouts) t
    LEFT JOIN register.entities e ON e.entity_id = t.entity_id
    WHERE t.entity_id IS NOT NULL`;

/** The file `writeChanged` always writes: the heartbeat reads its age. */
export const BUILT_FILE = 'built.json';

/**
 * Make `dir` hold exactly `files` (name to contents), touching only what differs: a file whose
 * bytes are already there is left alone, so its modification time (and a browser's cached
 * copy) stays, a changed one is written beside itself and renamed into place, and one that is
 * no longer wanted is removed. Returns how many were written and removed.
 */
export async function writeChanged(dir: string, files: ReadonlyMap<string, string>): Promise<{written: number, removed: number}> {
    await recoverDir(dir);
    // what an earlier whole-directory swap or a killed run left beside it
    for (const beside of ['staging', 'previous']) await rm(`${dir}.${beside}`, {recursive: true, force: true});
    await mkdir(dir, {recursive: true});
    const existing = await readdir(dir);
    for (const name of existing) if (name.endsWith('.partial')) await rm(path.join(dir, name), {force: true});
    const had = new Set(existing.filter(name => !name.endsWith('.partial')));
    let written = 0, removed = 0;
    for (const [name, body] of files) {
        const final = path.join(dir, name);
        if (had.has(name) && await readFile(final, 'utf8') === body) continue;
        const partial = `${final}.partial`;
        await writeFile(partial, body);
        await rename(partial, final);
        written++;
    }
    for (const name of had) if (!files.has(name)) { await rm(path.join(dir, name), {force: true}); removed++; }
    return {written, removed};
}

export type Counts = {
    files: number, detections: number, skipped: number, skippedBouts: number, written: number, removed: number,
};

/**
 * Write the files for `snapshot` under `exportDir/stretches`. `grid` is the water mask the
 * hydrophones' overlaps are measured on; without it they are measured in a straight line.
 */
export async function writeStretches(
    snapshot: string, exportDir: string, grid?: WaterGrid, now = new Date(),
): Promise<Counts> {
    const outDir = path.join(exportDir, 'stretches');
    const counts: Counts = {files: 0, detections: 0, skipped: 0, skippedBouts: 0, written: 0, removed: 0};
    const files = new Map<string, string>();
    // The detections are 27,000 small rows over three years: all of them are held at once, as
    // a few MB. Measured on production's snapshot (docs/runbook/read-path-build.md).
    await withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        await attachRegister(conn, registerFile(snapshot));
        const species = new Map<string, string>();
        for (const [taxon, of] of (await conn.runAndReadAll(SPECIES_SQL)).getRows() as [string, string][])
            species.set(taxon, of);
        const speciesOf = (taxon: string) => species.get(taxon) ?? taxon;

        // Where each hydrophone is comes from its detections: the mirror of orcasite's feeds is
        // not in the snapshot, and a hydrophone with none has nothing to show.
        const hydrophones = new Map<string, HydrophoneRow>();
        const positions = (await conn.runAndReadAll(`
            SELECT h.feed_id, h.slug, h.name, any_value(d.location.lat), any_value(d.location.lon), h.hearing_range_m
            FROM store.public.hydrophones h
            JOIN store.build.detections d ON d.feed_id = h.feed_id
            GROUP BY h.feed_id, h.slug, h.name, h.hearing_range_m`)).getRows() as [string, string, string, number, number, number][];
        for (const [id, slug, name, lat, lon, rangeM] of positions) hydrophones.set(id, {id, slug, name, lat, lon, rangeM: Number(rangeM)});

        const bouts: BoutRow[] = [];
        const boutRows = (await conn.runAndReadAll(`
            SELECT id, feed_id, taxon_entity, CAST(epoch_ms(started_at) AS DOUBLE), CAST(epoch_ms(ended_at) AS DOUBLE)
            FROM store.build.orcasound_bouts WHERE started_at IS NOT NULL`)).getRows() as [string, string, string, number, number | null][];
        for (const [id, feed, taxon, startMs, endMs] of boutRows) {
            if (hydrophones.has(feed)) bouts.push({id, feed, taxon, startMs, endMs});
            else counts.skippedBouts++;
        }

        const result = await conn.runAndReadAll(`
            SELECT ${dayOf('observed_at')} AS day, feed_id, CAST(epoch_ms(observed_at) AS DOUBLE), taxon_entity, confirmation
            FROM store.build.detections
            WHERE observed_at IS NOT NULL AND confirmation <> 'rejected'
            ORDER BY day, observed_at, id`);
        const byDay = new Map<string, DetectionRow[]>();
        for (const [day, feed, atMs, taxon, confirmation] of result.getRows() as [string, string, number, string, string][]) {
            if (!hydrophones.has(feed)) { counts.skipped++; continue; }
            const list = byDay.get(day) ?? [];
            list.push({feed, atMs, taxon, confirmed: confirmation === 'confirmed'});
            byDay.set(day, list);
        }
        const windows = new Map<string, DayWindow>();
        if (byDay.size) {
            const rows = (await conn.runAndReadAll(`
                SELECT day, CAST(epoch_ms(timezone('${DAY_ZONE}', CAST(day AS TIMESTAMP))) AS DOUBLE),
                       CAST(epoch_ms(timezone('${DAY_ZONE}', CAST(day AS TIMESTAMP) + INTERVAL 1 DAY)) AS DOUBLE)
                FROM (VALUES ${[...byDay.keys()].map(day => `('${day}')`).join(', ')}) AS days(day)`)).getRows() as [string, number, number][];
            for (const [day, startMs, endMs] of rows) windows.set(day, {startMs, endMs});
        }

        const memo = new Map<string, number>();
        const base = grid ? seaApart(grid) : distanceM;
        const apartM = (a: HydrophoneRow, b: HydrophoneRow) => {
            const key = compare(a.id, b.id) < 0 ? `${a.id} ${b.id}` : `${b.id} ${a.id}`;
            let apart = memo.get(key);
            if (apart === undefined) memo.set(key, apart = base(a, b));
            return apart;
        };
        const all = [...hydrophones.values()];
        for (const [day, rows] of byDay) {
            files.set(`${day}.json`, JSON.stringify(stretchesOfDay(rows, bouts, all, speciesOf, windows.get(day)!, apartM)));
            counts.files++;
            counts.detections += rows.length;
        }
    });
    files.set(BUILT_FILE, JSON.stringify({built_at: now.toISOString()}));
    const {written, removed} = await writeChanged(outDir, files);
    return {...counts, written, removed};
}

export async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const at = args.indexOf('--water-mask');
    const mask = at < 0 ? null : args.splice(at, 3).slice(1);
    const [snapshot, ...extra] = args;
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || extra.length || !exportDir || (mask && (mask.length !== 2 || mask.some(p => !p || p.startsWith('--'))))) {
        console.error('usage: EXPORT_DIR=… stretches.ts <snapshot.duckdb> [--water-mask <png> <json>]');
        process.exit(2);
    }
    const grid = mask ? loadWaterGrid(mask[0]!, mask[1]!) : undefined;
    const c = await writeStretches(snapshot, exportDir, grid);
    console.log(`stretches/: ${c.files} files (${c.written} written, ${c.removed} removed, the rest unchanged), ${c.detections} detections`
        + (c.skipped ? `; ${c.skipped} detections at a hydrophone public.hydrophones lacks, left out` : '')
        + (c.skippedBouts ? `; ${c.skippedBouts} bouts at a hydrophone public.hydrophones lacks, left out` : ''));
}

if (import.meta.main) {
    await main();
}
