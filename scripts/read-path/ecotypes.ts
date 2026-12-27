/**
 * Which ecotypes an occurrence is of (decision 135), for the animals pages
 * (field-guide.ts) and a contributor's figures (contributor-figures.ts, decision 153).
 *
 * An occurrence is an ecotype's when the taxon it names is that ecotype or something
 * beneath it, or when the build linked it to a group under the ecotype by an identifier in
 * its text (build.ecotype_occurrences, read through dedupeOccurrenceLinks as that
 * population's page reads it).
 *
 * The queries expect the snapshot attached as `store` and the register as `register`.
 */

import { readFile } from 'node:fs/promises';
import type { DuckDBConnection } from '@duckdb/node-api';

import { dedupeOccurrenceLinks, type OccurrenceRow } from '../../src/catalog.ts';

/** The groups of animals with pages of reports, by the register taxon each is. */
export const GROUP_TAXA = {cetaceans: 'SSA:0000934', pinnipeds: 'SSA:0000938'} as const;
export type ReportGroup = keyof typeof GROUP_TAXA;

/** The register's taxa under each group's taxon, the group's own included, with their rank. */
export const GROUP_TAXA_SQL = `
    SELECT DISTINCT g.grp AS "group", c.entity_id, c.scientific_name, c.taxon_rank
    FROM (VALUES ${Object.entries(GROUP_TAXA).map(([g, id]) => `('${g}', '${id}')`).join(', ')}) g(grp, root)
    JOIN register.classification r ON r.entity_id = g.root
    JOIN register.taxon_ancestor a ON a.ancestor_id = r.taxon_id
    JOIN register.classification c ON c.taxon_id = a.taxon_id
    JOIN register.entities e ON e.entity_id = c.entity_id AND e.kind = 'taxon'`;

/** The register's ecotypes that aren't deprecated, each with its species. */
const ECOTYPES = `
    SELECT e.entity_id, et.taxon_entity_id AS species_entity_id, e.label
    FROM register.entities e
    JOIN register.group_ranks r ON r.entity_id = e.entity_id AND r.rank = 'ecotype'
    JOIN entity_taxon et ON et.entity_id = e.entity_id
    WHERE e.kind = 'group'
      AND e.entity_id NOT IN (SELECT entity_id FROM register.deprecations)`;

/**
 * Each entity that is an ecotype or lies beneath one, with that ecotype. A deprecated
 * entity has its replacement's, through derive/shared.sql's `entity_replacement`, as its
 * taxon does through `taxon_entity`: a report still filed as the old Southern Resident
 * ecotype, SSA:0000001, is a resident's.
 */
const ENTITY_ECOTYPE = `
    WITH beneath AS (
        SELECT entity_id, entity_id AS ecotype_entity_id FROM ecotypes
        UNION
        SELECT a.entity_id, a.ancestor_id FROM register.ancestor a JOIN ecotypes x ON x.entity_id = a.ancestor_id)
    SELECT r.asked AS entity_id, b.ecotype_entity_id
    FROM entity_replacement r JOIN beneath b ON b.entity_id = r.entity_id`;

/**
 * The temporary tables the queries below and their callers read: `entity_taxon` (each
 * entity's taxon, as the derivations find it), `ecotypes` and `entity_ecotype`.
 */
export async function createEcotypeTables(conn: DuckDBConnection): Promise<void> {
    await conn.run(await readFile(new URL('./derive/shared.sql', import.meta.url), 'utf8'));
    await conn.run('CREATE TEMP TABLE entity_taxon AS SELECT entity_id, taxon_entity_id FROM taxon_entity');
    await conn.run(`CREATE TEMP TABLE ecotypes AS ${ECOTYPES}`);
    await conn.run(`CREATE TEMP TABLE entity_ecotype AS ${ENTITY_ECOTYPE}`);
}

export type EcotypeLink = OccurrenceRow & {ecotype_entity_id: string, group_id: number};

/** What the population pages count, read as they read it (profiles.ts): by group. */
export async function readEcotypeLinks(conn: DuckDBConnection): Promise<EcotypeLink[]> {
    const rows = (await conn.runAndReadAll(`
        SELECT ee.ecotype_entity_id, json_extract(l.doc, '$.ecotype_id')::INTEGER AS group_id, l.doc
        FROM store.build.ecotype_occurrences l
        JOIN store.snapshot.social_groups g
          ON json_extract(g.doc, '$.id')::INTEGER = json_extract(l.doc, '$.ecotype_id')::INTEGER
        JOIN entity_ecotype ee ON ee.entity_id = json_extract_string(g.doc, '$.entity_id')`))
        .getRowObjectsJS() as unknown as (EcotypeLink & {doc: string})[];
    return rows.map(({doc, ...r}) => ({...JSON.parse(doc), ...r}));
}

/**
 * The ecotypes each occurrence is of, by occurrence id: the one its taxon names
 * (`ecotype_entity_id` of each of `reports`), and every one whose population pages count it.
 * An occurrence of no ecotype has no entry.
 */
export function ecotypesByOccurrence(
    reports: Iterable<{occurrence_id: string, ecotype_entity_id: string | null}>, links: readonly EcotypeLink[],
): Map<string, Set<string>> {
    const of = new Map<string, Set<string>>();
    const add = (occurrence: string, ecotype: string) => {
        let set = of.get(occurrence);
        if (!set) of.set(occurrence, set = new Set());
        set.add(ecotype);
    };
    for (const r of reports) if (r.ecotype_entity_id) add(r.occurrence_id, r.ecotype_entity_id);
    const byGroup = new Map<number, EcotypeLink[]>();
    for (const l of links) {
        let rows = byGroup.get(l.group_id);
        if (!rows) byGroup.set(l.group_id, rows = []);
        rows.push(l);
    }
    // dedupeOccurrenceLinks drops a claim of absence and a rejected one.
    for (const rows of byGroup.values()) {
        for (const link of dedupeOccurrenceLinks(rows)) add(link.occurrence_id, rows[0]!.ecotype_entity_id);
    }
    return of;
}

/**
 * The species of a report named only above species ("Cetacea"): that of the first of
 * `ecotypes` it is of. The caller passes the ecotypes of the report's own group of animals.
 */
export function speciesByEcotype(
    ecotypes: readonly {entity_id: string, species_entity_id: string}[], of: ReadonlySet<string> | undefined,
): string | undefined {
    return ecotypes.find(e => of?.has(e.entity_id))?.species_entity_id;
}

/** An ecotype's common name: the register's, or its label with its species' name. */
export function ecotypeCommonName(e: {label: string, common_name: string | null}, species: string): string {
    return e.common_name ?? `${e.label} ${species.toLowerCase()}`;
}
