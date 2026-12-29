/**
 * Which iNaturalist observations are out of the map's scope, decided in the build
 * (decision 061, salish-xv35.8), as derive/maplify-entities.ts decides Maplify's: the
 * build's iNaturalist mirror keeps everything in the fetch box, so the ingest's own
 * isIngestable runs here (decision 044: a killer whale anywhere, anything else only inside
 * the Salish Sea).
 *
 * isIngestable reads an observation's taxon ancestry, which iNaturalist sends with each
 * observation. What the build derives from today, Postgres's copy, doesn't keep it, so the
 * ancestry is walked up the taxa table's parent links, which the taxon closure guarantees
 * are all there.
 */

import type { DuckDBConnection } from '@duckdb/node-api';

import { INAT_CETACEA_TAXON_ID, isIngestable, type NormalizedObservation } from '../../ingest/inaturalist.ts';

/** A taxon's ancestors, nearest last, by its parent links; a cycle or a gap ends the walk. */
export function ancestry(taxonId: number, parentOf: ReadonlyMap<number, number | null>): number[] {
    const chain: number[] = [];
    const seen = new Set<number>([taxonId]);
    for (let p = parentOf.get(taxonId) ?? null; p !== null && !seen.has(p); p = parentOf.get(p) ?? null) {
        seen.add(p);
        chain.unshift(p);
    }
    return chain;
}

/**
 * Write `inaturalist_out_of_scope(id)` into the connection's in-memory catalog. The
 * connection must already be using the snapshot.
 */
export async function writeInaturalistOutOfScope(conn: DuckDBConnection): Promise<void> {
    const parentOf = new Map(
        ((await conn.runAndReadAll('SELECT id, parent_id FROM source_inaturalist_taxa')).getRows() as [number, number | null][]));
    await conn.run('CREATE OR REPLACE TABLE memory.main.inaturalist_out_of_scope (id BIGINT)');
    // Streamed, as the Maplify sightings are: there are tens of thousands.
    const result = await conn.stream(
        'SELECT id, location_lon, location_lat, taxon_id FROM source_inaturalist_observations');
    const out: bigint[] = [];
    for await (const rows of result.yieldRows() as AsyncIterable<[bigint, number, number, number][]>) {
        for (const [id, lon, lat, taxonId] of rows) {
            // isIngestable reads only these of an observation's fields.
            const o = {lon, lat, taxonId, ancestorIds: ancestry(taxonId, parentOf)} as unknown as NormalizedObservation;
            if (!isIngestable(o)) out.push(id);
        }
    }
    const appender = await conn.createAppender('inaturalist_out_of_scope', 'main', 'memory');
    try {
        for (const id of out) {
            appender.appendBigInt(id);
            appender.endRow();
        }
        appender.flushSync();
    } finally {
        appender.closeSync();
    }
}

/**
 * Write `inaturalist_on_map(id)` into the connection's in-memory catalog: the observations
 * the iNaturalist rows of build.occurrences are made from. It is the one statement of which
 * observations those are. The arm's view in occurrences.sql makes rows only for them, and
 * readings.ts reads descriptions, comments and identifications' remarks only for them, so
 * the two cannot disagree. Run after writeInaturalistOutOfScope, whose table it reads.
 */
export async function writeInaturalistOnMap(conn: DuckDBConnection): Promise<void> {
    await conn.run(`CREATE OR REPLACE TABLE memory.main.inaturalist_on_map AS
      SELECT o.id
      FROM source_inaturalist_observations o
      -- Out of the map's scope by the ingest's isIngestable, decided in the build because the
      -- mirror keeps the whole fetch box (salish-xv35.8).
      WHERE o.id NOT IN (SELECT id FROM memory.inaturalist_out_of_scope)
        -- A photo iNaturalist took down as a copyright infringement or as AI-generated means
        -- the observer showed someone else's evidence, or made it, so the sighting it backs
        -- can't be trusted either. The observation itself stays up there, often without even
        -- a flag of its own (decision 081).
        AND NOT EXISTS (
          SELECT 1 FROM source_inaturalist_observation_photos p
          WHERE p.observation_id = o.id
            AND regexp_matches(p.url, '/assets/(copyright-infringement|artificially-generated-content)-'))
        -- Nor is one whose community said it isn't a wild animal (iNaturalist's "captive"), or
        -- that its location, date or evidence is wrong: any data-quality question on which fewer
        -- than half the votes agree, a tie passing, as iNaturalist's own rule has it
        -- (Observation#passes_quality_metric?). A missing photo, which also makes an observation
        -- Casual there, doesn't take it out here (decision 081).
        AND NOT EXISTS (
          SELECT 1 FROM (SELECT unnest(o.quality_metrics) AS v)
          GROUP BY v.metric
          HAVING 2 * count_if(v.agree) < count(*))`);
}

/**
 * Write `cetacean_taxon(id)` into the connection's in-memory catalog: Cetacea and every
 * taxon of iNaturalist's with Cetacea among its ancestors, by the same parent links the
 * scope walks. iNaturalist's own taxonomy, not the register's, so a taxon the register
 * has no entity for (a family, an infraorder) is still recognised. The floor on a
 * cetacean's accuracy reads it (uncertainty-floor.ts, salish-quqf.2).
 */
export async function writeCetaceanTaxa(conn: DuckDBConnection): Promise<void> {
    const parentOf = new Map(
        ((await conn.runAndReadAll('SELECT id, parent_id FROM source_inaturalist_taxa')).getRows() as [number, number | null][]));
    await conn.run('CREATE OR REPLACE TABLE memory.main.cetacean_taxon (id BIGINT)');
    const appender = await conn.createAppender('cetacean_taxon', 'main', 'memory');
    try {
        for (const id of parentOf.keys()) {
            if (id !== INAT_CETACEA_TAXON_ID && !ancestry(id, parentOf).includes(INAT_CETACEA_TAXON_ID)) continue;
            appender.appendBigInt(BigInt(id));
            appender.endRow();
        }
        appender.flushSync();
    } finally {
        appender.closeSync();
    }
}
