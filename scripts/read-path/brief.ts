/**
 * The day in brief's monthly files (salishsea decision 138): for each Pacific day, what the
 * day's reports name (each species, population, pod and matriline, with the ids of the reports
 * that name it), and for each of the site's regions how many days had passed since each was
 * last reported inside that region's box. The browser says why a line is news from these: "the
 * first in 18 days".
 *
 * The browser can't work these out from a day file. A report there carries what its text said
 * ("T77C", "Bigg's"), but only the build knows, through the register, that T77C is one of the
 * T77s, and a gap needs every earlier day. So the whole history is read each run: a report
 * arriving late for day D changes the gap on a later day, which a rewrite of D alone would miss.
 * Files whose bytes are unchanged are left alone (`writeChanged`).
 *
 * What a report names:
 * - its species: the report's taxon when that is a species, else the taxon above the group it
 *   names (a report of Bigg's is a killer whale too). A taxon above species ("Pinniped", "Eared
 *   seal") names nothing: a rare vague identification is not news.
 * - the populations, communities and pods its taxon is or is under (a Maplify "Southern
 *   Resident killer whale" with no pod in its text);
 * - the groups its claims reach (build.ecotype_occurrences, build.group_occurrences), which roll
 *   a member or a sub-lineage up to every matriline above it. Only claims that stand count, as
 *   every other reader has it (derive-occurrence-animals.ts's STANDING), and not hedged ones:
 *   "J27?" is not news about the J27s.
 * A report without a place or a time names nothing, as in the calendar, and nor does a disputed
 * one (decision 080). An entity the register has replaced is counted as its replacement.
 *
 * Not a manifest input, as the stretches are not (salishsea.rkt): the map and the list are
 * right without it, and a failure here must not hold the site's files back. built.json, written
 * last on every run, tells the heartbeat when it has been failing.
 */
import path from 'node:path';
import { rename, writeFile } from 'node:fs/promises';
import { REGIONS } from '../../src/constants.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { dayOf } from './pacific-day.ts';
import { attachRegister, registerFile } from './register-file.ts';
import { BUILT_FILE, writeChanged } from './stretches.ts';

/** The kinds of thing a line can be news about. */
export type BriefKind = 'species' | 'ecotype' | 'community' | 'pod' | 'matriline';

/** One month's file, `brief/<YYYY-MM>.json`. */
export type BriefMonth = {
    /** Each entity named this month: its kind and the name the brief gives it. */
    things: Record<string, {kind: BriefKind, label: string}>,
    days: Record<string, {
        /** For each entity named that day, the ids of the reports that name it. */
        reports: Record<string, string[]>,
        /**
         * For each region, each entity named inside its box that day, and the whole days since
         * it was last named there; null when the build holds no earlier report of it there.
         */
        gaps: Record<string, Record<string, number | null>>,
    }>,
};

const KINDS: readonly BriefKind[] = ['species', 'ecotype', 'community', 'pod', 'matriline'];

const regionValues = () => REGIONS.map(r => r.extent
    ? `('${r.slug}', ${r.extent[0]}, ${r.extent[1]}, ${r.extent[2]}, ${r.extent[3]})`
    : `('${r.slug}', NULL, NULL, NULL, NULL)`).join(', ');

/**
 * The tables the files are read from: `occ` (each report that can name something), `named`
 * (report id and entity), `things` (entity, kind, label) and `gaps` (region, entity, day, gap).
 * Exported for the test, which runs it on a hand-made snapshot.
 */
export const BRIEF_SQL = () => `
    CREATE TEMP TABLE region (slug VARCHAR, w DOUBLE, s DOUBLE, e DOUBLE, n DOUBLE);
    INSERT INTO region VALUES ${regionValues()};

    CREATE TEMP TABLE occ AS
    SELECT id, ${dayOf('observed_at')} AS day, location.lon AS lon, location.lat AS lat,
           json_extract_string(doc, '$.taxon.entity_id') AS taxon
    FROM store.build.occurrences
    WHERE observed_at IS NOT NULL AND location.lon IS NOT NULL AND location.lat IS NOT NULL
      AND coalesce(json_extract_string(doc, '$.confirmation'), '') <> 'disputed';

    CREATE TEMP TABLE current AS SELECT entity_id AS old, replaced_by AS id FROM register.deprecations;

    CREATE TEMP TABLE named AS
    WITH t AS (
        SELECT o.id, coalesce(c.id, o.taxon) AS taxon
        FROM occ o LEFT JOIN current c ON c.old = o.taxon
        WHERE o.taxon IS NOT NULL),
    species AS (
        SELECT t.id, CASE
            WHEN cl.taxon_rank = 'species' THEN t.taxon
            WHEN e.kind = 'group' THEN (
                SELECT a.ancestor_id FROM register.ancestor a
                WHERE a.entity_id = t.taxon AND a.ancestor_kind = 'taxon'
                ORDER BY a.depth LIMIT 1)
          END AS thing
        FROM t
        LEFT JOIN register.entities e ON e.entity_id = t.taxon
        LEFT JOIN register.classification cl ON cl.entity_id = t.taxon),
    taxon_groups AS (
        SELECT t.id, t.taxon AS thing FROM t
        JOIN register.group_ranks r ON r.entity_id = t.taxon
        UNION ALL
        SELECT t.id, a.ancestor_id FROM t
        JOIN register.ancestor a ON a.entity_id = t.taxon AND a.ancestor_kind = 'group'),
    social_group AS (
        SELECT CAST(json_extract_string(doc, '$.id') AS BIGINT) AS sid,
               json_extract_string(doc, '$.entity_id') AS entity_id
        FROM store.snapshot.social_groups),
    claim AS (
        SELECT json_extract_string(doc, '$.occurrence_id') AS id,
               CAST(json_extract_string(doc, '$.ecotype_id') AS BIGINT) AS sid,
               json_extract_string(doc, '$.status') AS status,
               json_extract_string(doc, '$.certainty') AS certainty,
               json_extract_string(doc, '$.is_present') AS present
        FROM store.build.ecotype_occurrences
        UNION ALL
        SELECT json_extract_string(doc, '$.occurrence_id'),
               CAST(json_extract_string(doc, '$.social_group_id') AS BIGINT),
               json_extract_string(doc, '$.status'),
               json_extract_string(doc, '$.certainty'),
               json_extract_string(doc, '$.is_present')
        FROM store.build.group_occurrences),
    claimed AS (
        SELECT c.id, g.entity_id AS thing
        FROM claim c JOIN social_group g USING (sid)
        WHERE c.status IS NOT NULL AND c.status <> 'rejected'
          AND coalesce(c.present, 'true') <> 'false'
          AND coalesce(c.certainty, '') <> 'possible')
    SELECT DISTINCT n.id, coalesce(c.id, n.thing) AS thing
    FROM (SELECT * FROM species UNION ALL SELECT * FROM taxon_groups UNION ALL SELECT * FROM claimed) n
    JOIN occ USING (id)
    LEFT JOIN current c ON c.old = n.thing
    WHERE n.thing IS NOT NULL;

    CREATE TEMP TABLE things AS
    SELECT thing, kind, CASE
        WHEN kind = 'species' THEN coalesce(
            (SELECT json_extract_string(a.doc, '$.common_name') FROM store.snapshot.animal_names a
             WHERE json_extract_string(a.doc, '$.entity_id') = thing LIMIT 1), label)
        -- a matriline as reporters write it and the brief lists it: "T90s", not "T090s"
        WHEN kind = 'matriline' THEN regexp_replace(label, '(^|[A-Za-z])0+([0-9])', '\\1\\2', 'g')
        ELSE label END AS label
    FROM (
        SELECT DISTINCT n.thing, coalesce(r.rank, CASE WHEN cl.taxon_rank = 'species' THEN 'species' END) AS kind,
               e.label
        FROM named n
        LEFT JOIN register.group_ranks r ON r.entity_id = n.thing
        LEFT JOIN register.classification cl ON cl.entity_id = n.thing
        LEFT JOIN register.entities e ON e.entity_id = n.thing)
    WHERE kind IN (${KINDS.map(k => `'${k}'`).join(', ')});

    CREATE TEMP TABLE gaps AS
    WITH present AS (
        SELECT DISTINCT r.slug, n.thing, o.day
        FROM named n JOIN things USING (thing) JOIN occ o USING (id)
        JOIN region r ON r.w IS NULL OR (o.lon BETWEEN r.w AND r.e AND o.lat BETWEEN r.s AND r.n))
    SELECT slug, thing, day,
           CAST(day AS DATE) - CAST(lag(day) OVER (PARTITION BY slug, thing ORDER BY day) AS DATE) AS gap
    FROM present;`;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The months' files, by name, from the snapshot's tables. */
export async function briefMonths(snapshot: string): Promise<Map<string, BriefMonth>> {
    const months = new Map<string, BriefMonth>();
    const month = (day: string) => {
        const name = `${day.slice(0, 7)}.json`;
        let m = months.get(name);
        if (!m) months.set(name, m = {things: {}, days: {}});
        return m;
    };
    const dayOfMonth = (day: string) => {
        const m = month(day);
        return m.days[day] ??= {reports: {}, gaps: {}};
    };
    // Measured on production's snapshot (2026-12-17): about a second and 165 MB resident for the
    // DuckDB command line under this limit, 113,000 report-to-entity rows and 88,000 gaps.
    await withSnapshot(snapshot, {memory: '128MB'}, async conn => {
        await attachRegister(conn, registerFile(snapshot));
        await conn.run('SET preserve_insertion_order = false');
        await conn.run(BRIEF_SQL());
        const things = new Map<string, {kind: BriefKind, label: string}>();
        for (const [thing, kind, label] of (await conn.runAndReadAll('SELECT thing, kind, label FROM things')).getRows() as [string, BriefKind, string][])
            things.set(thing, {kind, label});
        const named = await conn.runAndReadAll(`
            SELECT o.day, n.thing, list_sort(list(n.id)) AS ids
            FROM named n JOIN things USING (thing) JOIN occ o USING (id)
            GROUP BY o.day, n.thing ORDER BY o.day, n.thing`);
        for (const [day, thing, ids] of named.getRowsJS() as [string, string, string[]][]) {
            dayOfMonth(day).reports[thing] = ids;
            month(day).things[thing] = things.get(thing)!;
        }
        const gaps = await conn.runAndReadAll('SELECT day, slug, thing, gap FROM gaps ORDER BY day, slug, thing');
        for (const [day, slug, thing, gap] of gaps.getRowsJS() as [string, string, string, number | null][])
            (dayOfMonth(day).gaps[slug] ??= {})[thing] = gap === null ? null : Number(gap);
    });
    for (const m of months.values())
        m.things = Object.fromEntries(Object.entries(m.things).toSorted(([a], [b]) => compare(a, b)));
    return months;
}

export type Counts = {files: number, written: number, removed: number};

/** Write the months' files for `snapshot` under `exportDir/brief`, built.json last. */
export async function writeBrief(snapshot: string, exportDir: string, now = new Date()): Promise<Counts> {
    const outDir = path.join(exportDir, 'brief');
    const months = await briefMonths(snapshot);
    const files = new Map([...months].map(([name, m]) => [name, JSON.stringify(m)]));
    const {written, removed} = await writeChanged(outDir, files, new Set([BUILT_FILE]));
    // As the stretches': last, so a run that fails partway leaves it as old as the last that finished.
    const built = path.join(outDir, BUILT_FILE);
    await writeFile(`${built}.partial`, JSON.stringify({built_at: now.toISOString()}));
    await rename(`${built}.partial`, built);
    return {files: files.size, written: written + 1, removed};
}

export async function main(): Promise<void> {
    const [snapshot, ...extra] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || extra.length || !exportDir) {
        console.error('usage: EXPORT_DIR=… brief.ts <snapshot.duckdb>');
        process.exit(2);
    }
    const c = await writeBrief(snapshot, exportDir);
    console.log(`brief/: ${c.files} months (${c.written} written, ${c.removed} removed, the rest unchanged)`);
}

if (import.meta.main) {
    await main();
}
