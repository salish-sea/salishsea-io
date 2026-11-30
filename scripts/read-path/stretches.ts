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
 * The directory is replaced whole every run, not keyed by day as days/ is. days/ can be
 * written a day at a time because the build observes build.occurrences by Pacific day (Stelis
 * ADR 0016). build.detections is replaced whole by the derivation every time it runs and is
 * not observed that way, so the task cannot be told which days moved. The cost of the whole
 * is small, since there are few files and each is small (measured in decision 125's work,
 * bd salish-fizm.4): a detection is a few bytes of the file, and 27,000 detections over three
 * years are 784 days.
 *
 * A stretch is computed in `stretchesOfDay`, a function of rows with no database in it, so
 * the rule can be tested alone (stretches.test.ts).
 */

import * as path from 'node:path';

import type { DetectionTick, Stretch, StretchDay, StretchHydrophone } from '../../src/types.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { dayOf } from './pacific-day.ts';
import { attachRegister, registerFile } from './register-file.ts';
import { recoverDir, replaceDir } from './replace-dir.ts';

/** More than this between two detections of a species at a hydrophone and a stretch ends (125). */
export const GAP_MS = 30 * 60 * 1000;

/** Cetacea: what a detection that claims only a whale is, and that nobody has settled further (122). */
export const WHALE_ONLY = 'SSA:0000934';

/** A detection that is not rejected. */
export type DetectionRow = {feed: string, atMs: number, taxon: string, confirmed: boolean};

/** An Orcasound bout's occurrence, for the stretches of its species at its hydrophone. */
export type BoutRow = {id: string, feed: string, species: string, startMs: number, endMs: number | null};

export type HydrophoneRow = {id: string, name: string, lat: number, lon: number, rangeM: number};

const iso = (ms: number): string => new Date(ms).toISOString().replace('Z', '+00:00');

/** The distance between two points on the Earth, in metres, by the haversine formula. */
export function distanceM(a: {lat: number, lon: number}, b: {lat: number, lon: number}): number {
    const rad = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
        + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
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

/**
 * One Pacific day's file. `detections` are the day's, rejected ones left out already;
 * `bouts` may be any (it takes those that overlap a stretch); `hydrophones` are the places
 * detections can be (a detection at one that is not listed is left out), and `speciesOf` says
 * what species a taxon is of.
 *
 * Every rule is decision 125's. A detection of a species is in one stretch, of that species
 * at its hydrophone. A detection of only a whale is counted on the nearest species' stretch
 * at its hydrophone, within GAP_MS: the distance is 0 inside it, else to its nearer end. Of two
 * equally near, the one that began first is taken, then the lower species id, so a run
 * gives one answer. The rest make stretches of Cetacea, by the same gap rule among themselves.
 * Only the day's own detections count, so a stretch is cut at midnight and a whale-only
 * detection just after it counts on none of the day before's.
 */
export function stretchesOfDay(
    detections: readonly DetectionRow[],
    bouts: readonly BoutRow[],
    hydrophones: readonly HydrophoneRow[],
    speciesOf: (taxon: string) => string,
): StretchDay {
    const known = new Map(hydrophones.map(h => [h.id, h]));
    const sorted = detections
        .filter(d => known.has(d.feed))
        .toSorted((a, b) => a.atMs - b.atMs || (a.taxon < b.taxon ? -1 : a.taxon > b.taxon ? 1 : 0));
    const feeds = [...new Set(sorted.map(d => d.feed))].toSorted();

    const stretches: Stretch[] = [];
    for (const feed of feeds) {
        const mine = sorted.filter(d => d.feed === feed);
        const bySpecies = new Map<string, DetectionRow[]>();
        const whaleOnly: DetectionRow[] = [];
        for (const d of mine) {
            const species = speciesOf(d.taxon);
            if (species === WHALE_ONLY) whaleOnly.push(d);
            else bySpecies.set(species, [...(bySpecies.get(species) ?? []), d]);
        }
        const own: {species: string, run: Run, whaleOnly: number}[] = [...bySpecies]
            .toSorted(([a], [b]) => a < b ? -1 : 1)
            .flatMap(([species, rows]) => runsOf(rows).map(run => ({species, run, whaleOnly: 0})));

        const unplaced: DetectionRow[] = [];
        for (const d of whaleOnly) {
            let best: {stretch: typeof own[number], away: number} | null = null;
            for (const stretch of own) {
                const away = Math.max(0, stretch.run.first - d.atMs, d.atMs - stretch.run.last);
                if (away > GAP_MS) continue;
                if (!best || away < best.away
                    || (away === best.away && (stretch.run.first < best.stretch.run.first
                        || (stretch.run.first === best.stretch.run.first && stretch.species < best.stretch.species))))
                    best = {stretch, away};
            }
            if (best) best.stretch.whaleOnly++; else unplaced.push(d);
        }
        const all = [...own, ...runsOf(unplaced).map(run => ({species: WHALE_ONLY, run, whaleOnly: 0}))];

        for (const {species, run, whaleOnly: counted} of all) {
            const taxa: Stretch['taxa'] = {};
            for (const d of run.rows) {
                const t = (taxa[d.taxon] ??= {detections: 0, confirmed: 0});
                t.detections++;
                if (d.confirmed) t.confirmed++;
            }
            stretches.push({
                hydrophone: feed,
                species,
                started_at: iso(run.first),
                ended_at: iso(run.last),
                detections: run.rows.length,
                confirmed: run.rows.filter(d => d.confirmed).length,
                taxa: Object.fromEntries(Object.entries(taxa).toSorted(([a], [b]) => a < b ? -1 : 1)),
                whale_only: counted,
                // An open bout has no end yet and overlaps everything after its start.
                bouts: bouts
                    .filter(b => b.feed === feed && b.species === species
                        && b.startMs <= run.last && (b.endMs ?? Infinity) >= run.first)
                    .map(b => b.id).toSorted(),
            });
        }
    }
    stretches.sort((a, b) =>
        a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1
        : a.hydrophone < b.hydrophone ? -1 : a.hydrophone > b.hydrophone ? 1
        : a.species < b.species ? -1 : a.species > b.species ? 1 : 0);

    const here = feeds.map(id => known.get(id)!);
    const hydrophoneList: StretchHydrophone[] = here.map(h => ({
        id: h.id,
        name: h.name,
        location: {lat: h.lat, lon: h.lon},
        hearing_range_m: h.rangeM,
        overlaps: here
            .filter(o => o.id !== h.id && distanceM(h, o) < h.rangeM + o.rangeM)
            .map(o => o.id).toSorted(),
        detections: sorted.filter(d => d.feed === h.id)
            .map((d): DetectionTick => [Math.round(d.atMs / 1000), d.taxon, d.confirmed ? 1 : 0]),
    }));

    const species: Record<string, string> = {};
    for (const d of sorted) species[d.taxon] = speciesOf(d.taxon);
    return {
        hydrophones: hydrophoneList,
        stretches,
        species: Object.fromEntries(Object.entries(species).toSorted(([a], [b]) => a < b ? -1 : 1)),
    };
}

type Raw = {day: string, feed_id: string, at_ms: number, taxon_entity: string, confirmation: string};

/**
 * The species each taxon (or group) entity belongs to, by the register's ancestry, which
 * stops at the species (derive/sources.sql's register_implies is the same ancestry, and what
 * detections.sql asks for the killer whale): the entity itself when it is a taxon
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
          UNION SELECT DISTINCT doc->'taxon'->>'entity_id' FROM store.build.occurrences
                WHERE id LIKE 'orcasound:%') t
    LEFT JOIN register.entities e ON e.entity_id = t.entity_id
    WHERE t.entity_id IS NOT NULL`;

/**
 * Write the files for `snapshot` under `exportDir/stretches`, replacing the directory whole.
 * Returns how many files and detections.
 */
export async function writeStretches(snapshot: string, exportDir: string): Promise<{files: number, detections: number, skipped: number}> {
    const outDir = path.join(exportDir, 'stretches');
    await recoverDir(outDir);
    const counts = {files: 0, detections: 0, skipped: 0};
    const files: [string, string][] = [];
    // The detections are 27,000 small rows over three years: all of them are held at once, as
    // a few MB. Measured on production's snapshot, in the commit that added this.
    await withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        await attachRegister(conn, registerFile(snapshot));
        const species = new Map<string, string>();
        for (const [taxon, of] of (await conn.runAndReadAll(SPECIES_SQL)).getRows() as [string, string][])
            species.set(taxon, of);
        const speciesOf = (taxon: string) => species.get(taxon) ?? taxon;

        const hydrophones = new Map<string, HydrophoneRow>();
        const positions = (await conn.runAndReadAll(`
            SELECT h.feed_id, h.name, any_value(d.location.lat), any_value(d.location.lon), h.hearing_range_m
            FROM store.public.hydrophones h
            JOIN store.build.detections d ON d.feed_id = h.feed_id
            GROUP BY h.feed_id, h.name, h.hearing_range_m`)).getRows() as [string, string, number, number, number][];
        for (const [id, name, lat, lon, rangeM] of positions) hydrophones.set(id, {id, name, lat, lon, rangeM: Number(rangeM)});

        // A bout belongs to the hydrophone at its position; the two sources write the same
        // coordinates to different precisions, so they are matched within a metre or so.
        const bouts: BoutRow[] = [];
        const boutRows = (await conn.runAndReadAll(`
            SELECT id, doc->'taxon'->>'entity_id', CAST(epoch_ms(observed_at) AS DOUBLE),
                   CAST(epoch_ms(CAST(doc->>'observed_until' AS TIMESTAMPTZ)) AS DOUBLE),
                   CAST(doc->'location'->>'lat' AS DOUBLE), CAST(doc->'location'->>'lon' AS DOUBLE)
            FROM store.build.occurrences
            WHERE id LIKE 'orcasound:%' AND observed_at IS NOT NULL
              AND doc->'taxon'->>'entity_id' IS NOT NULL`)).getRows() as [string, string, number, number | null, number, number][];
        for (const [id, taxon, startMs, endMs, lat, lon] of boutRows) {
            const at = [...hydrophones.values()].find(h => Math.abs(h.lat - lat) < 1e-5 && Math.abs(h.lon - lon) < 1e-5);
            if (at) bouts.push({id, feed: at.id, species: speciesOf(taxon), startMs, endMs});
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
        for (const [day, rows] of byDay) {
            files.push([`${day}.json`, JSON.stringify(stretchesOfDay(rows, bouts, [...hydrophones.values()], speciesOf))]);
            counts.files++;
            counts.detections += rows.length;
        }
    });
    await replaceDir(outDir, files);
    return counts;
}

export async function main(): Promise<void> {
    const [snapshot, ...extra] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || extra.length || !exportDir) {
        console.error('usage: EXPORT_DIR=… stretches.ts <snapshot.duckdb>');
        process.exit(2);
    }
    const {files, detections, skipped} = await writeStretches(snapshot, exportDir);
    console.log(`stretches/: ${files} files, ${detections} detections${skipped ? ` (${skipped} at a hydrophone public.hydrophones lacks, left out)` : ''}`);
}

if (import.meta.main) {
    await main();
}
