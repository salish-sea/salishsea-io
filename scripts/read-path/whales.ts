/**
 * The whales page (salish-nkbq), prerendered from the read-path store.
 *
 *   EXPORT_DIR=… node scripts/read-path/whales.ts <snapshot.duckdb> <dist>
 *
 * Writes $EXPORT_DIR/whales.html: every cetacean species the register knows that has a
 * report, most-reported first, with its small map (decision 067). A cetacean is a register
 * taxon whose lineage (register.taxon_ancestor) reaches Cetacea; a report counts toward
 * its species when it names the species or something beneath it, such as an ecotype
 * (register.ancestor). A species with ecotypes in the register, which is killer whale, is
 * listed as its ecotypes and its reports that name neither (decision 135). A report is an
 * ecotype's when it names the ecotype or something beneath it, or when its population's
 * page counts it: the build linked it to a group under the ecotype, by an identifier in
 * its text (build.ecotype_occurrences, read through dedupeOccurrenceLinks as that page
 * reads it). The page is src/whales.ts's template inside dist/whales.html, the shell
 * Vite built, as a profile page is inside its kind's.
 */

import { readFile, rename, writeFile } from 'node:fs/promises';
import * as path from 'node:path';


import { dedupeOccurrenceLinks, POPULATION_KINDS, populationLabel, populationPath, type OccurrenceRow } from '../../src/catalog.ts';
import type { MapDot } from '../../src/profile-map.ts';
import { profileStyles, renderProfileFrame } from '../../src/profile-shared.ts';
import { renderWhales, whalesPreview, whalesStyles, type WhaleEntry, type WhalesData } from '../../src/whales.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { islandFromManifest, renderDocument, SEARCH_ISLAND, type Island } from './profile-document.ts';
import { attachRegister, registerFile } from './register-file.ts';

/** Cetacea, as the register identifies it. */
export const CETACEA = 'SSA:0000934';

/** What the query reads, row for row. */
export type Inputs = {
    /** The register's cetacean taxa of species rank. */
    species: {entity_id: string, scientific_name: string, common_name: string | null}[],
    /**
     * Every report of a cetacean: the taxon it reaches, whether that taxon is a species, and
     * the ecotype it names, if it names one or something beneath one.
     */
    reports: {taxon_entity_id: string, species: boolean, ecotype_entity_id: string | null,
        occurrence_id: string, observed_at: string, lon: number | null, lat: number | null}[],
    /**
     * The register's ecotypes of a cetacean species (decision 135): the species, the
     * common name, and the names the register keeps hidden, one of which is the
     * subspecies name it is mapped to.
     */
    ecotypes: {entity_id: string, species_entity_id: string, label: string, common_name: string | null,
        hidden_names: string[]}[],
    /** What the population pages count (build.ecotype_occurrences), each row with the ecotype its group is or lies under. */
    ecotype_links: (OccurrenceRow & {ecotype_entity_id: string, group_id: number})[],
    /**
     * The populations with pages, an ecotype or a community (decision 070), the taxon
     * each belongs to, and the ecotype it is or lies under.
     */
    populations: {taxon_entity_id: string, ecotype_entity_id: string | null, entity_id: string, designation: string}[],
};

/**
 * An entity's taxon: itself, if it is one, or the nearest taxon above it, which for an
 * ecotype or a population is its species. A deprecated entity has its replacement's, as
 * the derivation's `taxon_entity` view has it.
 */
const ENTITY_TAXON = `
    WITH resolved AS (
        SELECT e.entity_id AS asked, coalesce(d.replaced_by, e.entity_id) AS entity_id
        FROM register.entities e LEFT JOIN register.deprecations d ON d.entity_id = e.entity_id)
    SELECT r.asked AS entity_id,
           CASE WHEN e.kind = 'taxon' THEN e.entity_id
                ELSE (SELECT arg_min(a.ancestor_id, a.depth) FROM register.ancestor a
                      WHERE a.entity_id = r.entity_id AND a.ancestor_kind = 'taxon') END AS taxon_entity_id
    FROM resolved r JOIN register.entities e ON e.entity_id = r.entity_id`;

/** The register's taxa under Cetacea, Cetacea included, with their rank. */
const CETACEAN_TAXA = `
    SELECT c.entity_id, c.scientific_name, c.taxon_rank
    FROM register.classification c
    JOIN register.entities e ON e.entity_id = c.entity_id AND e.kind = 'taxon'
    WHERE c.taxon_id IN (
        SELECT a.taxon_id FROM register.taxon_ancestor a
        WHERE a.ancestor_id = (SELECT taxon_id FROM register.classification WHERE entity_id = '${CETACEA}'))`;

/** The register's ecotypes that aren't deprecated, each with its species. */
const ECOTYPES = `
    SELECT e.entity_id, et.taxon_entity_id AS species_entity_id, e.label
    FROM register.entities e
    JOIN register.group_ranks r ON r.entity_id = e.entity_id AND r.rank = 'ecotype'
    JOIN entity_taxon et ON et.entity_id = e.entity_id
    WHERE e.kind = 'group'
      AND e.entity_id NOT IN (SELECT entity_id FROM register.deprecations)`;

/**
 * Each entity that is an ecotype or lies beneath one, with that ecotype; a deprecated
 * entity has its replacement's, as the derivation's lookups follow a deprecation (a report
 * still filed as the old Southern Resident ecotype, SSA:0000001, is a resident's).
 */
const ENTITY_ECOTYPE = `
    WITH beneath AS (
        SELECT entity_id, entity_id AS ecotype_entity_id FROM ecotypes
        UNION
        SELECT a.entity_id, a.ancestor_id FROM register.ancestor a JOIN ecotypes x ON x.entity_id = a.ancestor_id)
    SELECT * FROM beneath
    UNION
    SELECT d.entity_id, b.ecotype_entity_id
    FROM register.deprecations d JOIN beneath b ON b.entity_id = d.replaced_by`;

export async function readInputs(snapshot: string): Promise<Inputs> {
    // Measured on 64,000 occurrences with documents of 1.3 KB on average (production's
    // are 1.1): runs out at 64 and 96 MB, completes at 128, peaking at 370 MB resident
    // with the page's rendering. The first production build ran out at 64.
    return withSnapshot(snapshot, {memory: '128MB'}, async conn => {
        await attachRegister(conn, registerFile(snapshot));
        await conn.run(`CREATE TEMP TABLE entity_taxon AS ${ENTITY_TAXON}`);
        await conn.run(`CREATE TEMP TABLE cetacean_taxa AS ${CETACEAN_TAXA}`);
        await conn.run(`CREATE TEMP TABLE ecotypes AS ${ECOTYPES}`);
        await conn.run(`CREATE TEMP TABLE entity_ecotype AS ${ENTITY_ECOTYPE}`);
        const rows = async <T>(sql: string) => (await conn.runAndReadAll(sql)).getRowObjectsJS() as unknown as T[];
        const species = await rows<Inputs['species'][number]>(`
            SELECT t.entity_id, t.scientific_name, json_extract_string(n.doc, '$.common_name') AS common_name
            FROM cetacean_taxa t
            LEFT JOIN store.snapshot.animal_names n ON json_extract_string(n.doc, '$.entity_id') = t.entity_id
            WHERE t.taxon_rank = 'species'
            ORDER BY t.entity_id`);
        // Sorted below rather than here, newest first and a tie by id, so the same store
        // renders the same page without DuckDB holding the extracted rows for a sort.
        const reports = (await rows<Inputs['reports'][number] & {at: number}>(`
            SELECT t.entity_id AS taxon_entity_id, t.taxon_rank = 'species' AS species,
                   (SELECT min(ee.ecotype_entity_id) FROM entity_ecotype ee WHERE ee.entity_id = et.entity_id) AS ecotype_entity_id,
                   o.id AS occurrence_id, json_extract_string(o.doc, '$.observed_at') AS observed_at,
                   json_extract(o.doc, '$.location.lon')::DOUBLE AS lon,
                   json_extract(o.doc, '$.location.lat')::DOUBLE AS lat,
                   epoch(o.observed_at) AS at
            FROM store.build.occurrences o
            JOIN entity_taxon et ON et.entity_id = json_extract_string(o.doc, '$.taxon.entity_id')
            JOIN cetacean_taxa t ON t.entity_id = et.taxon_entity_id`))
            .sort((a, b) => b.at - a.at || (a.occurrence_id < b.occurrence_id ? -1 : a.occurrence_id > b.occurrence_id ? 1 : 0))
            .map(({at: _, ...r}) => r);
        const ecotypes = (await rows<Omit<Inputs['ecotypes'][number], 'hidden_names'> & {hidden_names: string | null}>(`
            SELECT x.entity_id, x.species_entity_id, x.label,
                   (SELECT min(n.name) FROM register.names n
                    WHERE n.entity_id = x.entity_id AND n.type = 'common' AND n.language = 'en') AS common_name,
                   (SELECT string_agg(n.name, chr(10) ORDER BY n.name) FROM register.names n
                    WHERE n.entity_id = x.entity_id AND n.type = 'hidden') AS hidden_names
            FROM ecotypes x
            ORDER BY x.entity_id`))
            .map(e => ({...e, hidden_names: e.hidden_names ? e.hidden_names.split('\n') : []}));
        // The population pages' rows, read as they read them (profiles.ts): by group, then
        // through dedupeOccurrenceLinks, which drops a claim of absence and a rejected one.
        const ecotype_links = (await rows<Inputs['ecotype_links'][number] & {doc: string}>(`
            SELECT ee.ecotype_entity_id, json_extract(l.doc, '$.ecotype_id')::INTEGER AS group_id, l.doc
            FROM store.build.ecotype_occurrences l
            JOIN store.snapshot.social_groups g
              ON json_extract(g.doc, '$.id')::INTEGER = json_extract(l.doc, '$.ecotype_id')::INTEGER
            JOIN entity_ecotype ee ON ee.entity_id = json_extract_string(g.doc, '$.entity_id')`))
            .map(({doc, ...r}) => ({...JSON.parse(doc), ...r}));
        const populations = await rows<Inputs['populations'][number]>(`
            SELECT et.taxon_entity_id,
                   (SELECT min(ee.ecotype_entity_id) FROM entity_ecotype ee
                    WHERE ee.entity_id = json_extract_string(g.doc, '$.entity_id')) AS ecotype_entity_id,
                   json_extract_string(g.doc, '$.entity_id') AS entity_id,
                   json_extract_string(g.doc, '$.designation') AS designation
            FROM store.snapshot.social_groups g
            JOIN entity_taxon et ON et.entity_id = json_extract_string(g.doc, '$.entity_id')
            WHERE json_extract_string(g.doc, '$.kind') IN (${POPULATION_KINDS.map(k => `'${k}'`).join(', ')})
            ORDER BY designation`);
        return {species, reports, ecotypes, ecotype_links, populations};
    });
}

/**
 * An ecotype's scientific name: the subspecies name the register keeps for it as a hidden
 * name, which begins with its species' name; else its species' name.
 */
function ecotypeScientificName(hidden: readonly string[], species: string): string {
    return hidden.find(n => n.startsWith(`${species} `) && n.split(' ').length === 3) ?? species;
}

const byCount = (a: WhaleEntry, b: WhaleEntry) =>
    b.reports.length - a.reports.length || a.common_name.localeCompare(b.common_name);

/**
 * The page's data: the species with reports, most-reported first, a tie by name. A
 * species with ecotypes is listed as its ecotypes, each where its count puts it, and then,
 * right after the later of them, its reports that name none of them (decision 135).
 */
export function assembleWhales({species, reports, ecotypes, ecotype_links, populations}: Inputs): WhalesData {
    // What each population page counts, by the ecotype its group is or lies under.
    const linked = new Map<string, Set<string>>();  // ecotype -> occurrences
    const byGroup = new Map<number, typeof ecotype_links>();
    for (const l of ecotype_links) {
        let rows = byGroup.get(l.group_id);
        if (!rows) byGroup.set(l.group_id, rows = []);
        rows.push(l);
    }
    for (const rows of byGroup.values()) {
        const ecotype = rows[0]!.ecotype_entity_id;
        let set = linked.get(ecotype);
        if (!set) linked.set(ecotype, set = new Set());
        for (const link of dedupeOccurrenceLinks(rows)) set.add(link.occurrence_id);
    }
    const bySpecies = new Map<string, MapDot[]>();
    const named = new Map<string, Set<string>>();  // occurrence -> the ecotypes its taxon names
    let unidentified = 0;
    for (const r of reports) {
        // A report named only above species ("Cetacea") that its population page counts is
        // that ecotype's, and so its species'; any other is counted apart.
        const species = r.species ? r.taxon_entity_id
            : ecotypes.find(e => linked.get(e.entity_id)?.has(r.occurrence_id))?.species_entity_id;
        if (!species) { unidentified++; continue; }
        let dots = bySpecies.get(species);
        if (!dots) bySpecies.set(species, dots = []);
        dots.push({occurrence_id: r.occurrence_id, observed_at: r.observed_at,
            location: r.lon === null || r.lat === null ? null : {lon: r.lon, lat: r.lat}});
        if (r.ecotype_entity_id) named.set(r.occurrence_id, new Set([r.ecotype_entity_id]));
    }
    const populationLinks = (keep: (p: Inputs['populations'][number]) => boolean) =>
        populations.filter(keep).map(p => ({
            href: populationPath(p),
            label: populationLabel(p).replace(/ killer whales$/, ''),
        }));

    const entries: WhaleEntry[] = [];
    for (const s of species) {
        const dots = bySpecies.get(s.entity_id);
        if (!dots) continue;
        const common_name = s.common_name ?? s.scientific_name;
        const kinds = ecotypes.filter(e => e.species_entity_id === s.entity_id);
        if (!kinds.length) {
            entries.push({entity_id: s.entity_id, species_entity_id: s.entity_id, kind: 'species', common_name, scientific_name: s.scientific_name,
                reports: dots, populations: populationLinks(p => p.taxon_entity_id === s.entity_id)});
            continue;
        }
        const isOf = (d: MapDot, ecotype: string) =>
            named.get(d.occurrence_id)?.has(ecotype) || linked.get(ecotype)?.has(d.occurrence_id);
        const ofKind = kinds.map(e => ({
            entity_id: e.entity_id,
            species_entity_id: s.entity_id,
            kind: 'ecotype' as const,
            common_name: e.common_name ?? `${e.label} ${common_name.toLowerCase()}`,
            scientific_name: ecotypeScientificName(e.hidden_names, s.scientific_name),
            reports: dots.filter(d => isOf(d, e.entity_id)),
            populations: populationLinks(p => p.ecotype_entity_id === e.entity_id),
        })).filter(e => e.reports.length);
        entries.push(...ofKind);
        const unstated = dots.filter(d => !kinds.some(e => isOf(d, e.entity_id)));
        if (unstated.length) entries.push({entity_id: s.entity_id, species_entity_id: s.entity_id, kind: 'unstated',
            common_name: `${common_name}, kind not stated`, scientific_name: s.scientific_name,
            reports: unstated, populations: []});
    }
    // Most-reported first; a species' reports that name none of its ecotypes follow the later of them.
    const sorted = entries.filter(e => e.kind !== 'unstated').sort(byCount);
    for (const u of entries.filter(e => e.kind === 'unstated')) {
        const last = sorted.findLastIndex(e => e.kind === 'ecotype' && e.species_entity_id === u.species_entity_id);
        // With no ecotype entry to follow, it goes where its count puts it.
        const at = last >= 0 ? last + 1 : sorted.findIndex(e => byCount(u, e) < 0);
        sorted.splice(at >= 0 ? at : sorted.length, 0, u);
    }
    return {species: sorted, unidentified};
}

export function renderWhalesPage(shell: string, data: WhalesData, islands: Island[] = []): string {
    return renderDocument(shell, 'whales-page', [profileStyles, ...whalesStyles], whalesPreview(),
        renderProfileFrame(renderWhales(data), 'whales'), islands);
}

export async function writeWhales(snapshot: string, exportDir: string, dist: string): Promise<WhalesData> {
    const shell = await readFile(path.join(dist, 'whales.html'), 'utf8');
    // The nav's search field is the page's one script (GH #640).
    const manifest = JSON.parse(await readFile(path.join(dist, '.vite', 'manifest.json'), 'utf8'));
    const islands = [islandFromManifest(manifest, SEARCH_ISLAND, 'site-search')];
    const data = assembleWhales(await readInputs(snapshot));
    // Replaced with a rename, so a reader never sees half of one.
    const file = path.join(exportDir, 'whales.html');
    await writeFile(`${file}.partial`, renderWhalesPage(shell, data, islands));
    await rename(`${file}.partial`, file);
    return data;
}

async function main(): Promise<void> {
    const [snapshot, dist] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || !dist || !exportDir) {
        console.error('usage: EXPORT_DIR=… whales.ts <snapshot.duckdb> <dist>');
        process.exit(2);
    }
    const {species, unidentified} = await writeWhales(snapshot, exportDir, dist);
    const ecotypes = species.filter(s => s.kind !== 'species').map(s => `${s.common_name} ${s.reports.length}`).join(', ');
    console.log(`whales.html: ${species.length} entries, ${unidentified} reports named only above species; ${ecotypes}`);
}

// Only when run as a script, so the test can import the rest.
if (import.meta.main) {
    await main();
}
