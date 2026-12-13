/**
 * Each report's registered animals (decision 134), for the day files' task to join each
 * day's reports by.
 *
 *   node scripts/read-path/derive-occurrence-animals.ts <snapshot.duckdb>
 *
 * Writes `build.occurrence_animals` into the snapshot: for each occurrence that names
 * registered animals, its `id`, its `observed_at` and `animals`, the register identifiers
 * (the seven digits of an individual's page, `0010197`) of the animals it names, sorted. An
 * animal is named where its profile links (`build.individual_occurrences`, written by
 * derive-profile-links.ts) hold a claim that is present and not rejected, which is what its
 * page links (`dedupeOccurrenceLinks` in src/catalog.ts): a code on the report, an
 * identification, or a matriline it is a living member of. A pod or a population names no
 * animal. scripts/segments/published.ts reads the same animals from the published links
 * files for compare.ts.
 *
 * `observed_at` is the occurrence's, from build.occurrences, so the build can observe the
 * relation by Pacific day as it does the occurrences (stelis/salishsea.rkt's
 * OCCURRENCE-DAY): when the register or a curator changes which animals a report names,
 * occurrence-days is told which days moved and rewrites those alone.
 */

import { withSnapshot } from './duckdb-budget.ts';

/** Who a claim is about and whether it stands, as dedupeOccurrenceLinks reads a link row. */
const STANDING = `
    json_extract_string(l.doc, '$.occurrence_id') IS NOT NULL
    AND json_extract_string(l.doc, '$.observed_at') IS NOT NULL
    AND json_extract_string(l.doc, '$.status') IS NOT NULL
    AND json_extract_string(l.doc, '$.status') <> 'rejected'
    AND coalesce(json_extract(l.doc, '$.is_present')::BOOLEAN, true)`;

export const OCCURRENCE_ANIMALS_SQL = `
    CREATE OR REPLACE TABLE build.occurrence_animals AS
    SELECT o.id, o.observed_at,
           list_sort(list_distinct(list(regexp_replace(json_extract_string(i.doc, '$.entity_id'), '^SSA:', '')))) AS animals
    FROM build.individual_occurrences l
    JOIN snapshot.individuals i
      ON json_extract(i.doc, '$.id')::BIGINT = json_extract(l.doc, '$.individual_id')::BIGINT
    JOIN build.occurrences o ON o.id = json_extract_string(l.doc, '$.occurrence_id')
    WHERE ${STANDING}
      AND json_extract_string(i.doc, '$.entity_id') IS NOT NULL
      AND o.observed_at IS NOT NULL
    GROUP BY o.id, o.observed_at`;

export async function deriveOccurrenceAnimals(snapshot: string): Promise<number> {
    // As derive-identifier-candidates.ts: capped for the Fly machine, one thread as Fly has.
    return withSnapshot(snapshot, {memory: '128MB', write: true}, async conn => {
        await conn.run('SET preserve_insertion_order = false');
        await conn.run('USE store');
        await conn.run(OCCURRENCE_ANIMALS_SQL);
        const reader = await conn.runAndReadAll('SELECT count(*) FROM build.occurrence_animals');
        return Number(reader.getRows()[0]![0]);
    });
}

export async function main(): Promise<void> {
    const [snapshot, ...extra] = process.argv.slice(2);
    if (!snapshot || extra.length) {
        console.error('usage: derive-occurrence-animals.ts <snapshot.duckdb>');
        process.exit(2);
    }
    console.log(`build.occurrence_animals: ${await deriveOccurrenceAnimals(snapshot)} rows`);
}

if (import.meta.main) {
    await main();
}
