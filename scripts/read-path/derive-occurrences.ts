/**
 * Derive the occurrences in the build (decision 061, salish-xv35.2): Maplify, iNaturalist
 * and Orcasound from the build's own mirrors (salish-xv35.9, derive/sources.sql), and
 * the rest (native sightings, the register, the reference tables) from the
 * snapshot's copies of Postgres's tables.
 *
 *   node scripts/read-path/derive-occurrences.ts <snapshot.duckdb> <maplify.sqlite> <inaturalist.sqlite> <orcasound.sqlite> [<orcasound-detections.sqlite> <orcahello.sqlite>] [--regions <water-regions.json> [--landmarks <landmarks.tsv> <places-osm.json> <places-parks.json>]] [--water-mask <water-mask.png> <water-mask.json>]
 *
 * Writes `build.occurrences` into the snapshot: id, observed_at and the document,
 * the shape Postgres's derived.occurrences had. The SQL is derive/occurrences.sql, ported
 * from the five Postgres views, after derive/shared.sql; what each sighting's text says is
 * read here in node by src/sighting-text.ts, the module the browser runs
 * (derive/readings.ts, decision 105), and joined in.
 * derive-occurrences.test.ts checks it against the rows the fixture expects (fixtures/twins/).
 *
 * Given the two mirrors of Orcasound's detections as well (salish-fizm.1, decision 122), the
 * orcasound arm also writes `build.detections`: each detection marked as a whale, what it
 * claims, and whether a moderator or a confirmed bout has confirmed or rejected it
 * (derive/detections.sql). Not an occurrence, and nothing that publishes reads it yet.
 *
 * Each document also names the water region its point is in (`place`, salish-fwyt.2),
 * which Postgres never derived: looked up here in node, in the basemap's regions list
 * that --regions names (water-regions.ts), arm by arm, and joined in as the arm's rows
 * are written. Without the list, every place is null. Given the landmarks too
 * (`landmark`, decision 100: data/reference/landmarks.tsv, placed by the basemap's
 * OpenStreetMap list; landmarks.ts), a document with a place also names the nearest
 * landmark reporters use, or null.
 *
 * Given the water mask (--water-mask), an iNaturalist cetacean's document carries as its
 * `accuracy` the larger of what iNaturalist states and a floor by its distance from land
 * (uncertainty-floor.ts, decision 124, salish-quqf.2). Without it, the stated value.
 * A Maplify occurrence states none, so its `accuracy` is ours, by who placed its point
 * (its collection's `maplify_placement`; a report under no collection is read as the public's) and, for a point from the public's phones, by
 * its distance from land (salish-quqf.10). Without the mask that is the wide value, since
 * we cannot tell. The column `accuracy_basis` says which case applied, for the archive.
 *
 * For either source, a point on land or within 500 m of it is most likely the observer's: the
 * occurrence's `observed_from` becomes the reported point and its `location` (the animals')
 * a water position about 900 m seaward of it, with an `accuracy` of 3,000 m (seaward.ts,
 * decision 124, salish-quqf.12). Its `place` and `landmark` are those of the placed position.
 *
 * One source at a time, and only the sources whose inputs changed when the build says
 * which (STELIS_CHANGED_INPUTS, Stelis ADR 0015; salish-9uu.8.1): a sighting saved here
 * changes the store's tables and nothing else, so its build re-derives the native arm's
 * few hundred rows and leaves the other ~63,000 as they were. Absent the variable, or
 * given an input every arm reads (the register, the reference tables, iNaturalist's taxa,
 * which name species for every source), the whole table is rebuilt as before.
 */

import type { DuckDBConnection } from '@duckdb/node-api';
import { readFile } from 'node:fs/promises';

import { writeCetaceanTaxa, writeInaturalistOnMap, writeInaturalistOutOfScope } from './derive/inaturalist-scope.ts';
import { writeMaplifyEntities } from './derive/maplify-entities.ts';
import { CREATE_READING, CREATE_REMARK_CLAIMS, readsText, writeReadings, writeRemarkClaims } from './derive/readings.ts';
import { attachSources, mirrorArgs, type Mirrors } from './derive/sources.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { attachRegister, registerFile } from './register-file.ts';
import { landmarks as landmarksNear, parseLandmarks, resolveLandmarks, type Landmarks, type PlaceList } from './landmarks.ts';
import { waterRegions, type WaterRegions } from './water-regions.ts';
import { loadWaterGrid } from './water-mask.ts';
import { inaturalistCetaceanFloor, maplifyUncertainty, type AccuracyBasis, type Placement } from './uncertainty-floor.ts';
import type { LonLat, WaterGrid } from '../../src/sea-distance.ts';

export const SOURCES = ['maplify', 'inaturalist', 'native', 'orcasound'] as const;
export type Source = typeof SOURCES[number];

/**
 * The inputs each source's arm reads and no other arm does, by the names the build
 * declares them under (Stelis's salishsea.rkt, the derive-occurrences task). An input
 * absent from every list is one every arm reads — the register, the reference tables,
 * iNaturalist's taxa (every arm names its species through them), the enums — or one
 * declared since this was written; either way a change to it rebuilds every arm. Erring
 * toward "all" is the safe side: a full rebuild is always right, a missed arm is not.
 */
export const ARM_INPUTS: Readonly<Record<Source, readonly string[]>> = {
    // The water mask (water-mask.png and .json) is in neither list: the Maplify arm and the
    // iNaturalist arm both read it for a point's accuracy (uncertainty-floor.ts), so a new mask
    // is an input every arm reads and rebuilds them all.
    maplify: ['maplify_mirror.sightings', 'maplify.collection_rule', 'maplify-names-hold'],
    inaturalist: ['inaturalist_mirror.observations', 'inaturalist_mirror.observation_photos', 'inaturalist_mirror.identifications',
                  'inaturalist_mirror.comments'],
    native: ['public.observations', 'public.observation_photos', 'public.contributors'],
    // the detections' two mirrors are the orcasound arm's too: build.detections is derived with it
    orcasound: ['orcasound.bouts', 'orcasound.bout_entities', 'public.hydrophones',
                'orcasound_detections.detections', 'orcasound_detections.feeds', 'orcahello.detections'],
};

/**
 * Which arms to recompute for the inputs the build says changed, in SOURCES order — or
 * every arm, and why: no list (no basis: the first run, a code change, an output missing or
 * rewritten), an empty one, or a changed input no single arm claims.
 */
export type Arms = {arms: readonly Source[]} | {all: string};
export function armsFor(changed: readonly string[] | null): Arms {
    if (changed === null) return {all: 'no list of changed inputs'};
    if (changed.length === 0) return {all: 'an empty list of changed inputs'};
    const stray = changed.find(input => !SOURCES.some(s => ARM_INPUTS[s].includes(input)));
    if (stray !== undefined) return {all: `${stray} is read by every arm, or unknown here`};
    const arms = new Set(changed.map(input => SOURCES.find(s => ARM_INPUTS[s].includes(input))!));
    return {arms: SOURCES.filter(s => arms.has(s))};
}

/**
 * occurrences.sql in its parts: the comment preamble, one section per arm (its view, and
 * any macro only it needs), and the shared tail (the build schema and the document
 * macro). Marked in the file with `-- arm: <source>` and `-- shared` lines, so the script
 * runs the shared part first and then each arm it re-derives, and no other: DuckDB binds
 * a view's tables at CREATE, so an arm's view must follow the memory tables its arm
 * resolves into (writeMaplifyEntities, writeInaturalistOnMap), which an arm left
 * alone never writes.
 */
export function parseArms(sql: string): {preamble: string, arms: Record<Source, string>, shared: string} {
    const parts = sql.split(/^-- (arm: \w+|shared)$/m);
    const preamble = parts[0]!;
    // the preamble is never run, so it may hold nothing that would need running
    for (const line of preamble.split('\n'))
        if (line.trim() !== '' && !line.trimStart().startsWith('--'))
            throw new Error(`occurrences.sql: a statement before the first '-- arm:' marker would never run: ${line.trim()}`);
    const arms: Partial<Record<Source, string>> = {};
    let shared: string | undefined;
    for (let i = 1; i < parts.length; i += 2) {
        const marker = parts[i]!, body = parts[i + 1] ?? '';
        if (marker === 'shared') shared = body;
        else {
            const source = marker.slice('arm: '.length) as Source;
            if (!SOURCES.includes(source)) throw new Error(`occurrences.sql: unknown arm '${source}'`);
            if (arms[source] !== undefined) throw new Error(`occurrences.sql: '-- arm: ${source}' twice`);
            arms[source] = body;
        }
    }
    for (const source of SOURCES) if (arms[source] === undefined) throw new Error(`occurrences.sql: no '-- arm: ${source}' section`);
    if (shared === undefined) throw new Error("occurrences.sql: no '-- shared' section");
    return {preamble, arms: arms as Record<Source, string>, shared};
}

/** The build's list of changed inputs, newline-separated; null when it said nothing. */
export function changedInputs(env: NodeJS.ProcessEnv = process.env): string[] | null {
    const raw = env['STELIS_CHANGED_INPUTS'];
    if (raw === undefined) return null;
    return raw.split('\n').map(s => s.trim()).filter(Boolean);
}

/**
 * The table's columns, each with its type and the expression an arm's view supplies it
 * from — one list, so the CREATE TABLE and the INSERTs cannot disagree.
 */
// Where the animals are placed and where the observer's point is, when the rule moves them
// (writePlaces): null for an occurrence it leaves where it is.
const PLACED = `CASE WHEN p.placed_lon IS NOT NULL THEN {'lat': p.placed_lat, 'lon': p.placed_lon} END`;
const OBSERVED_FROM = `coalesce(o.observed_from, CASE WHEN p.placed_lon IS NOT NULL THEN {'lat': p.from_lat, 'lon': p.from_lon} END)`;
/**
 * The occurrence's document. The native arm's also carries the sighting's `revision` (decision
 * 158), copied from the store; a merge with a null leaves the key out, so a snapshot of a
 * store with no revisions yet gives the same document as before they existed.
 */
function document(source: Source): string {
    const doc = `occurrence_doc(o, p.place, p.landmark, p.accuracy_floor, ${PLACED}, ${OBSERVED_FROM})`;
    return source === 'native' ? `CAST(json_merge_patch(${doc}, json_object('revision', o.revision)) AS VARCHAR)` : doc;
}
const COLUMNS: readonly {name: string, type: string, from: (source: Source) => string}[] = [
    {name: 'id', type: 'VARCHAR', from: () => 'o.id'},
    {name: 'observed_at', type: 'TIMESTAMPTZ', from: () => 'o.observed_at'},
    {name: 'doc', type: 'VARCHAR', from: source => document(source)},
    {name: 'source', type: 'VARCHAR', from: source => `'${source}'`},
    // Which case of the rule gave a Maplify occurrence its accuracy (uncertainty-floor.ts's
    // AccuracyBasis) or, for an iNaturalist cetacean the rule placed seaward, `near-shore-seaward`; null
    // for every other occurrence. The archive reads it to explain the value.
    {name: 'accuracy_basis', type: 'VARCHAR', from: () => 'p.accuracy_basis'},
    {name: 'identifiers', type: 'VARCHAR[]', from: () => 'o.identifiers'},
    {name: 'location', type: 'STRUCT(lat DOUBLE, lon DOUBLE)', from: () => `coalesce(${PLACED}, o.location)`},
    // Every name the occurrence's text gives, a code, a pod or a population (its `kind`,
    // decisions 109 and 121): whether it says the animal was
    // present or absent, how sure the writer was, and where it was read: the occurrence's
    // own text ('report'), or a comment or an identification on an iNaturalist observation
    // (salish-4s42, decision 106), with whether the observer wrote it. Null for a bout,
    // whose claims are its tags. Read by the identifier candidates; not in the document,
    // which has the present names as `identifiers` and the absent ones as `absent`.
    {name: 'claims', type: 'STRUCT(code VARCHAR, presence VARCHAR, certainty VARCHAR, kind VARCHAR, origin VARCHAR, origin_id BIGINT, by_observer BOOLEAN)[]',
     from: () => 'o.claims'},
];
const CREATE_TABLE = `CREATE OR REPLACE TABLE build.occurrences (${COLUMNS.map(c => `${c.name} ${c.type}`).join(', ')})`;
const insertArm = (source: Source) =>
    `INSERT INTO build.occurrences SELECT ${COLUMNS.map(c => c.from(source)).join(', ')}
     FROM ${source}_occurrences o LEFT JOIN memory.main.occurrence_place p ON p.id = o.id`;

/**
 * Write `occurrence_place(id, place, landmark, accuracy_floor, accuracy_basis, placed_lon,
 * placed_lat, from_lon, from_lat)` into the
 * connection's in-memory catalog: the water region of each of the arm's occurrences, by its
 * point (not where it was seen from), and the landmark near it in that region; for an
 * iNaturalist cetacean inside the water mask, the floor on its accuracy; and for a Maplify
 * occurrence, its accuracy and the case that gave it
 * (uncertainty-floor.ts); and, where the rule places the animals seaward of a point on
 * shore, where (placed_*) and the reported point (from_*). The place and the landmark are
 * those of the animals' position. A row is written only where one of them exists.
 */
async function writePlaces(conn: DuckDBConnection, source: Source, regions: WaterRegions | null,
    landmarks: Landmarks | null, waterGrid: WaterGrid | null): Promise<void> {
    const appender = await conn.createAppender('occurrence_place', 'main', 'memory');
    try {
        // what each arm's view says about the point besides where it is: whether an iNaturalist
        // observation is of a cetacean; who placed a Maplify point, or null if no collection (read as the public's)
        // an iNaturalist observation's stated accuracy, which keeps a coarse position where it is
        // Maplify: also whether it is of a cetacean, the only animals placed seaward
        const kind = source === 'inaturalist' ? 'cetacean' : source === 'maplify' ? 'maplify_placement' : null;
        const extra = source === 'inaturalist' ? 'accuracy' : source === 'maplify' ? 'cetacean' : 'false';
        if (regions || kind !== null) {
            const rows = (await conn.runAndReadAll(
                `SELECT id, location.lon, location.lat, ${kind ?? 'false'}, ${extra} FROM ${source}_occurrences`)).getRows() as [string, number, number, boolean | string | null, boolean | number | null][];
            for (const [id, lon, lat, value, other] of rows) {
                const stated = source === 'inaturalist' ? other : null, cetacean = source === 'maplify' ? other : null;
                let accuracy: {metres: number, basis: AccuracyBasis | null, placedAt?: LonLat} | null = null;
                if (source === 'inaturalist' && waterGrid !== null && value === true) {
                    const floor = inaturalistCetaceanFloor(waterGrid, lon, lat, stated as number | null);
                    // a moved occurrence says so, as a Maplify one does (accuracy_basis)
                    if (floor !== null) accuracy = {metres: floor.metres, basis: floor.placedAt ? 'near-shore-seaward' : null, ...(floor.placedAt && {placedAt: floor.placedAt})};
                } else if (source === 'maplify') {
                    accuracy = maplifyUncertainty(value as Placement | null, waterGrid, lon, lat, cetacean === true);
                }
                // the place is the animals': where the rule put them, else the reported point
                const [animalsLon, animalsLat] = accuracy?.placedAt ?? [lon, lat];
                const place = regions?.regionAt(animalsLon, animalsLat) ?? null;
                const landmark = place === null ? null : landmarks?.landmarkAt(animalsLon, animalsLat, place) ?? null;
                if (place === null && accuracy === null) continue;
                appender.appendVarchar(id);
                if (place === null) appender.appendNull(); else appender.appendVarchar(place);
                if (landmark === null) appender.appendNull(); else appender.appendVarchar(landmark);
                if (accuracy === null) appender.appendNull(); else appender.appendInteger(accuracy.metres);
                if (accuracy?.basis == null) appender.appendNull(); else appender.appendVarchar(accuracy.basis);
                const placed = accuracy?.placedAt;
                for (const value of placed ? [placed[0], placed[1], lon, lat] : [null, null, null, null])
                    if (value === null) appender.appendNull(); else appender.appendDouble(value);
                appender.endRow();
            }
        }
        appender.flushSync();
    } finally {
        appender.closeSync();
    }
}

export async function deriveOccurrences(snapshot: string, mirrors: Mirrors,
    changed: readonly string[] | null = changedInputs(),
    regionsPath: string | null = null,
    landmarkPaths: {list: string, osm: string, parks: string} | null = null,
    waterMask: {png: string, json: string} | null = null): Promise<{rows: number, arms: readonly Source[] | 'all'}> {
        const regions = regionsPath ? waterRegions(JSON.parse(await readFile(regionsPath, 'utf8'))) : null;
    let landmarks: Landmarks | null = null;
    if (regions && landmarkPaths) {
        const rows = parseLandmarks(await readFile(landmarkPaths.list, 'utf8'));
        const osm = JSON.parse(await readFile(landmarkPaths.osm, 'utf8')) as PlaceList;
        const parks = JSON.parse(await readFile(landmarkPaths.parks, 'utf8')) as PlaceList;
        const resolved = resolveLandmarks(rows, osm, parks);
        // A basemap version that renamed a place leaves its row without one: named, not
        // fatal, since every other landmark still stands (update-basemap.ts reports it too).
        if (resolved.unmatched.length)
            console.warn(`landmarks: the OpenStreetMap or parks list has no place for ${resolved.unmatched.map(r => `${r.name} (${r.kind})`).join(', ')}`);
        landmarks = landmarksNear(resolved.landmarks, regions);
    }
    const shared = await readFile(new URL('./derive/shared.sql', import.meta.url), 'utf8');
    const inaturalistNames = await readFile(new URL('./derive/inaturalist-names.sql', import.meta.url), 'utf8');
    const lookups = await readFile(new URL('./derive/lookups.sql', import.meta.url), 'utf8');
    const maplifyCollection = await readFile(new URL('./derive/maplify-collection.sql', import.meta.url), 'utf8');
    const sql = await readFile(new URL('./derive/occurrences.sql', import.meta.url), 'utf8');
    const detectionsSql = await readFile(new URL('./derive/detections.sql', import.meta.url), 'utf8');
    // Capped, as snapshot.ts is, for the 1 GB Fly machine: what doesn't fit spills
    // beside the snapshot. Measured on 63,720 occurrences: it ran out at 64 MB and
    // completed at 96; at 128 the process peaked at 324 MB on macOS, of which about
    // 115 is node and DuckDB before any query. Measured again on 2026-11-05 with the
    // Maplify mirror keyed on (source, id) and read into a table (sources.sql): 62,218
    // occurrences run out at 112 MB and complete at 128, so 192 leaves room. Running
    // out fails this task, loudly, which is the failure to want here, rather than the
    // machine thrashing.
    return withSnapshot(snapshot, {memory: '192MB', write: true}, async conn => {
        // Postgres's session: timestamps rendered in UTC, text sorted by ICU's en-US.
        await conn.run(`INSTALL icu; LOAD icu; SET TimeZone = 'UTC'`);
        // The table's row order means nothing (readers order by observed_at and id),
        // and keeping it would make DuckDB buffer the result.
        await conn.run('SET preserve_insertion_order = false');
        await conn.run('USE store');
        await attachRegister(conn, registerFile(snapshot));
        let detectionsOn = await attachSources(conn, mirrors);
        await conn.run(shared);
        await conn.run(inaturalistNames);
        await conn.run(lookups);
        await conn.run(maplifyCollection);
        const parts = parseArms(sql);
        await conn.run(parts.shared);
        const wanted = armsFor(changed);
        // Stelis gives the list only when the last run's table is intact (ADR 0015); a hand
        // run with the variable set on a fresh snapshot has no table to replace into, so
        // whatever it was told, every arm is written. (Ingest builds are told too, and
        // today always re-derive every arm: iNaturalist's taxa, which every arm names
        // species through, are restamped a few at a time each run.)
        const tablePresent = async (table: string) => Number((await conn.runAndReadAll(
            `SELECT count(*) FROM information_schema.tables
             WHERE table_catalog = 'store' AND table_schema = 'build' AND table_name = '${table}'`,
        )).getRows()[0]![0]) > 0;
        const present = await tablePresent('occurrences');
        // build.detections comes with the orcasound arm, so a store that lacks it, as one built
        // before it existed does, is derived whole once.
        const detectionsPresent = !detectionsOn || await tablePresent('detections');
        // Told, but every arm goes anyway: say why, since the engine's own line lists
        // what changed and the two are read side by side.
        const chosen: Arms = !present ? {all: 'no table yet to replace into'}
            : !detectionsPresent ? {all: 'no build.detections yet to replace'} : wanted;
        if (changed !== null && 'all' in chosen)
            console.log(`build.occurrences: told ${changed.length} input(s) changed, re-deriving every arm: ${chosen.all}`);
        const all = 'all' in chosen;
        const arms: readonly Source[] = all ? SOURCES : chosen.arms;
        // only the Maplify and iNaturalist arms read the mask, so only a run that derives one loads it
        const waterGrid = waterMask && (arms.includes('inaturalist') || arms.includes('maplify')) ? loadWaterGrid(waterMask.png, waterMask.json) : null;
        // Each arm's view, after the memory tables it binds to (writeMaplifyEntities,
        // writeInaturalistOnMap), and all of it BEFORE any transaction below: a DuckDB
        // transaction may write one attached database, and these write `memory`, while
        // the rows go to the store.
        await conn.run('CREATE OR REPLACE TABLE memory.main.occurrence_place (id VARCHAR, place VARCHAR, landmark VARCHAR, accuracy_floor INTEGER, accuracy_basis VARCHAR, placed_lon DOUBLE, placed_lat DOUBLE, from_lon DOUBLE, from_lat DOUBLE)');
        await conn.run(CREATE_READING);
        await conn.run(CREATE_REMARK_CLAIMS);
        // the taxa that are cetaceans, which the Maplify and iNaturalist arms both read: written once,
        // before either's view is created, since a view binds the table it names when it is created
        if (arms.includes('maplify') || arms.includes('inaturalist')) await writeCetaceanTaxa(conn);
        for (const source of arms) {
            if (source === 'maplify') await writeMaplifyEntities(conn);
            if (source === 'inaturalist') {
                await writeInaturalistOutOfScope(conn);
                await writeInaturalistOnMap(conn);
                await writeRemarkClaims(conn);
            }
            if (readsText(source)) await writeReadings(conn, source);
            await conn.run(parts.arms[source]);
            await writePlaces(conn, source, regions, landmarks, waterGrid);
            if (source === 'orcasound' && detectionsOn) {
                // The detections are not what the site is built from: a failure here is said, and
                // costs them (the last build.detections stays), not the occurrences.
                try { await conn.run(detectionsSql); } catch (error) {
                    detectionsOn = false;
                    console.error(`build.detections: not derived this run, the last one stays: ${String(error)}`);
                }
            }
        }
        // A full run REPLACES the table, so a column added here reaches the file on the
        // volume; a partial one replaces its arms' rows in place.
        if (all) await conn.run(CREATE_TABLE);
        // One transaction PER ARM, as the one-INSERT-per-source design always was: only one
        // source's joins and photo lists are held uncommitted at once, which is what the
        // 128 MB budget was measured against. A failure in an arm — the budget running out,
        // a refused direction — rolls that arm back; the task then fails, the build's
        // receipt no longer matches the table, and the next run re-derives everything.
        for (const source of arms) {
            await conn.run('BEGIN');
            try {
                if (!all) await conn.run(`DELETE FROM build.occurrences WHERE source = '${source}'`);
                await conn.run(insertArm(source));
                // Postgres cast the extracted direction to its enum and failed on anything
                // else; reading_direction can only yield these eight, so this is the cast's
                // refusal, kept — over the rows just written, before they are committed.
                const odd = await conn.runAndReadAll(`
                    SELECT count(*) FROM (
                      SELECT json_extract_string(doc, '$.direction') AS direction
                      FROM build.occurrences WHERE source = '${source}')
                    WHERE direction IS NOT NULL AND direction NOT IN
                      ('north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest')`);
                if (Number(odd.getRows()[0]![0]) > 0) throw new Error(`a direction outside the enum (${source})`);
                await conn.run('COMMIT');
            } catch (error) {
                // the failure is the thing to report; a rollback that fails too (a connection
                // the failure already invalidated) must not replace it
                try { await conn.run('ROLLBACK'); } catch (rollback) { console.error('rollback failed too:', rollback); }
                throw error;
            }
        }
        // The detections, derived over the orcasound arm's view, a table of their own: replaced
        // whole whenever the arm is, since a bout's confirmation or an answer can change any of them.
        if (detectionsOn && arms.includes('orcasound')) {
            try { await conn.run('CREATE OR REPLACE TABLE build.detections AS SELECT * FROM detections_derived'); } catch (error) {
                console.error(`build.detections: not derived this run, the last one stays: ${String(error)}`);
            }
        }
        // Rows replaced in place leave dead rows in the file until a checkpoint compacts
        // them; a save every half-minute would otherwise grow the snapshot on the volume.
        if (!all) await conn.run('CHECKPOINT store');
        const reader = await conn.runAndReadAll('SELECT count(*) FROM build.occurrences');
        return {rows: Number(reader.getRows()[0]![0]), arms: all ? 'all' : arms};
    });
}

export async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const flag = args.indexOf('--regions');
    const regions = flag >= 0 ? args.splice(flag, 2)[1] : undefined;
    const mflag = args.indexOf('--water-mask');
    const [maskPng, maskJson] = mflag >= 0 ? args.splice(mflag, 3).slice(1) : [];
    const lflag = args.indexOf('--landmarks');
    const [list, osm, parks] = lflag >= 0 ? args.splice(lflag, 4).slice(1) : [];
    const [snapshot, ...rest] = args;
    const mirrors = mirrorArgs(rest);
    if (!snapshot || !mirrors || (flag >= 0 && !regions) || (lflag >= 0 && (!list || !osm || !parks || !regions)) || (mflag >= 0 && (!maskPng || !maskJson))) {
        console.error('usage: derive-occurrences.ts <snapshot.duckdb> <maplify.sqlite> <inaturalist.sqlite> <orcasound.sqlite> [<orcasound-detections.sqlite> <orcahello.sqlite>] [--regions <water-regions.json> [--landmarks <landmarks.tsv> <places-osm.json> <places-parks.json>]] [--water-mask <water-mask.png> <water-mask.json>]');
        process.exit(2);
    }
    const {rows, arms} = await deriveOccurrences(snapshot, mirrors, changedInputs(), regions ?? null,
        list && osm && parks ? {list, osm, parks} : null, maskPng && maskJson ? {png: maskPng, json: maskJson} : null);
    console.log(`build.occurrences: ${rows} rows${arms === 'all' ? '' : ` (${arms.join(', ')} re-derived; the rest as they were)`}`);
}

if (import.meta.main) {
    await main();
}
