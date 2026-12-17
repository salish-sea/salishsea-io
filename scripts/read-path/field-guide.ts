/**
 * The animals pages (decision 136), prerendered from the read-path store and the
 * checked-in field guide.
 *
 *   EXPORT_DIR=… node scripts/read-path/field-guide.ts <snapshot.duckdb> <inaturalist.sqlite> <dist>
 *
 * Writes $EXPORT_DIR/animals.html, whales.html and pinnipeds.html into dist/field-guide.html,
 * the shell Vite built, as a profile page is written into its kind's.
 *
 * The reports: every species the register knows under Cetacea or Pinnipedia that has a
 * report, each with its small map (decision 067). A report counts toward its species when
 * it names the species or something beneath it, such as an ecotype (register.ancestor),
 * as the derivations find an entity's taxon (derive/shared.sql). A species with ecotypes
 * in the register, which is killer whale, is listed as its ecotypes and its reports that
 * name neither (decision 135). A report is an ecotype's when it names the ecotype or
 * something beneath it, or when its population's page counts it: the build linked it to a
 * group under the ecotype, by an identifier in its text (build.ecotype_occurrences, read
 * through dedupeOccurrenceLinks as that page reads it).
 *
 * The field guide: data/field-guide/entries.json (field marks, photos, encyclopedia pages)
 * and lengths.tsv (adult lengths, each with its source), and data/reading.json (articles
 * and news about each animal). A photo whose observation the
 * iNaturalist mirror holds is shown only while that observation still carries it, under a
 * licence we accept and with no photo of it taken down (decision 081), with the credit
 * iNaturalist gives now; so a photo taken down or relicensed there leaves the page once
 * the mirror has fetched the change. One the mirror doesn't hold, a fish's or one from
 * outside the area it fetches, is shown as it was checked in, and the log counts them.
 */

import { readFile, rename, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

import { dedupeOccurrenceLinks, POPULATION_KINDS, populationLabel, populationPath, type OccurrenceRow } from '../../src/catalog.ts';
import {
    fieldGuidePreview, fieldGuideStyles, renderFieldGuide,
    type FieldGuideData, type FieldGuidePage, type Guide, type GroupReports, type ReportedAnimal,
} from '../../src/field-guide.ts';
import type { Reading } from '../../src/reading-card.ts';
import { PHOTO_LICENSES, type FieldPhoto, type PhotoLicense } from '../../src/field-photo.ts';
import type { LengthRow } from '../../src/length-chart.ts';
import type { MapDot } from '../../src/profile-map.ts';
import { profileStyles, renderProfileFrame } from '../../src/profile-shared.ts';
import { sqlString, withSnapshot } from './duckdb-budget.ts';
import { islandFromManifest, renderDocument, SEARCH_ISLAND, type Island } from './profile-document.ts';
import { attachRegister, registerFile } from './register-file.ts';

/** The groups with pages of reports, by the register taxon each is. */
export const GROUP_TAXA = {cetaceans: 'SSA:0000934', pinnipeds: 'SSA:0000938'} as const;
export type ReportGroup = keyof typeof GROUP_TAXA;

export const GUIDE_FILE = new URL('../../data/field-guide/entries.json', import.meta.url);
export const READING_FILE = new URL('../../data/reading.json', import.meta.url);
export const LENGTHS_FILE = new URL('../../data/field-guide/lengths.tsv', import.meta.url);

/** A photo of one of the guide's observations, as the iNaturalist mirror holds it. */
export type MirrorPhoto = {observation_id: number, photo_id: number, url: string, license: string | null,
    attribution: string, hidden: boolean};

/** The placeholder iNaturalist puts in place of a photo it took down (inaturalist skill, gotcha 15). */
const TAKEN_DOWN = /\/assets\/(copyright-infringement|artificially-generated-content|media-hidden)-/;

/** What the queries read, row for row. */
export type Inputs = {
    /** The register's taxa of species rank under each group. */
    species: {group: ReportGroup, entity_id: string, scientific_name: string, common_name: string | null}[],
    /**
     * Every report of either group: the taxon it reaches, whether that taxon is a species,
     * and the ecotype it names, if it names one or something beneath one.
     */
    reports: {group: ReportGroup, taxon_entity_id: string, species: boolean, ecotype_entity_id: string | null,
        occurrence_id: string, observed_at: string, lon: number | null, lat: number | null}[],
    /**
     * The register's ecotypes (decision 135): the species, the common name, and the names
     * the register keeps hidden, one of which is the subspecies name it is mapped to.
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
    /** Which of the guide's iNaturalist observations the mirror holds, and their photos. */
    mirror: {observations: number[], photos: MirrorPhoto[]},
};

/** The register's taxa under each group's taxon, the group's own included, with their rank. */
const GROUP_TAXA_SQL = `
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
 * `inaturalist`: the mirror's file, or null to check no photos; `observations`: the
 * guide's iNaturalist observations, whose photos the mirror may hold.
 */
export async function readInputs(snapshot: string, inaturalist: string | null = null,
                                 observations: readonly number[] = []): Promise<Inputs> {
    // Measured on 64,000 occurrences with documents of 1.3 KB on average (production's
    // are 1.1): runs out at 64 and 96 MB, completes at 128, peaking at 370 MB resident
    // with the page's rendering. The first production build ran out at 64.
    return withSnapshot(snapshot, {memory: '128MB'}, async conn => {
        await attachRegister(conn, registerFile(snapshot));
        // An entity's taxon, and its replacement, as the derivations find them.
        await conn.run(await readFile(new URL('./derive/shared.sql', import.meta.url), 'utf8'));
        await conn.run('CREATE TEMP TABLE entity_taxon AS SELECT entity_id, taxon_entity_id FROM taxon_entity');
        await conn.run(`CREATE TEMP TABLE group_taxa AS ${GROUP_TAXA_SQL}`);
        await conn.run(`CREATE TEMP TABLE ecotypes AS ${ECOTYPES}`);
        await conn.run(`CREATE TEMP TABLE entity_ecotype AS ${ENTITY_ECOTYPE}`);
        const rows = async <T>(sql: string) => (await conn.runAndReadAll(sql)).getRowObjectsJS() as unknown as T[];
        const species = await rows<Inputs['species'][number]>(`
            SELECT t."group", t.entity_id, t.scientific_name, json_extract_string(n.doc, '$.common_name') AS common_name
            FROM group_taxa t
            LEFT JOIN store.snapshot.animal_names n ON json_extract_string(n.doc, '$.entity_id') = t.entity_id
            WHERE t.taxon_rank = 'species'
            ORDER BY t.entity_id`);
        // Sorted below rather than here, newest first and a tie by id, so the same store
        // renders the same page without DuckDB holding the extracted rows for a sort.
        const reports = (await rows<Inputs['reports'][number] & {at: number}>(`
            SELECT t."group", t.entity_id AS taxon_entity_id, t.taxon_rank = 'species' AS species,
                   (SELECT min(ee.ecotype_entity_id) FROM entity_ecotype ee WHERE ee.entity_id = et.entity_id) AS ecotype_entity_id,
                   o.id AS occurrence_id, json_extract_string(o.doc, '$.observed_at') AS observed_at,
                   json_extract(o.doc, '$.location.lon')::DOUBLE AS lon,
                   json_extract(o.doc, '$.location.lat')::DOUBLE AS lat,
                   epoch(o.observed_at) AS at
            FROM store.build.occurrences o
            JOIN entity_taxon et ON et.entity_id = json_extract_string(o.doc, '$.taxon.entity_id')
            JOIN group_taxa t ON t.entity_id = et.taxon_entity_id`))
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
        // Integers only, so the list is safe to write into the query.
        const ids = [...new Set(observations.filter(Number.isInteger))].join(', ');
        const mirror: Inputs['mirror'] = {observations: [], photos: []};
        if (inaturalist && ids) {
            await conn.run('INSTALL sqlite; LOAD sqlite');
            await conn.run(`ATTACH ${sqlString(inaturalist)} AS inaturalist_mirror (TYPE sqlite, READ_ONLY)`);
            mirror.observations = (await rows<{id: number}>(
                `SELECT id::INTEGER AS id FROM inaturalist_mirror.observations WHERE id IN (${ids}) ORDER BY id`)).map(r => r.id);
            mirror.photos = (await rows<MirrorPhoto>(`
                SELECT observation_id::INTEGER AS observation_id, id::INTEGER AS photo_id, url, license, attribution,
                       hidden <> 0 AS hidden
                FROM inaturalist_mirror.observation_photos WHERE observation_id IN (${ids}) ORDER BY id`));
        }
        return {species, reports, ecotypes, ecotype_links, populations, mirror};
    });
}

/**
 * An ecotype's scientific name: the subspecies name the register keeps for it as a hidden
 * name, which begins with its species' name; else its species' name.
 */
function ecotypeScientificName(hidden: readonly string[], species: string): string {
    return hidden.find(n => n.startsWith(`${species} `) && n.split(' ').length === 3) ?? species;
}

const byCount = (a: ReportedAnimal, b: ReportedAnimal) =>
    b.reports.length - a.reports.length || a.common_name.localeCompare(b.common_name);

/**
 * A group's reports: the species with reports, most-reported first, a tie by name. A
 * species with ecotypes is listed as its ecotypes, each where its count puts it, and then,
 * right after the later of them, its reports that name none of them (decision 135).
 */
export function assembleGroup(inputs: Inputs, group: ReportGroup): GroupReports {
    const species = inputs.species.filter(s => s.group === group);
    const reports = inputs.reports.filter(r => r.group === group);
    const ecotypes = inputs.ecotypes.filter(e => species.some(s => s.entity_id === e.species_entity_id));
    const {ecotype_links, populations} = inputs;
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
        const of = r.species ? r.taxon_entity_id
            : ecotypes.find(e => linked.get(e.entity_id)?.has(r.occurrence_id))?.species_entity_id;
        if (!of) { unidentified++; continue; }
        let dots = bySpecies.get(of);
        if (!dots) bySpecies.set(of, dots = []);
        dots.push({occurrence_id: r.occurrence_id, observed_at: r.observed_at,
            location: r.lon === null || r.lat === null ? null : {lon: r.lon, lat: r.lat}});
        if (r.ecotype_entity_id) named.set(r.occurrence_id, new Set([r.ecotype_entity_id]));
    }
    const populationLinks = (keep: (p: Inputs['populations'][number]) => boolean) =>
        populations.filter(keep).map(p => ({
            entity_id: p.entity_id,
            href: populationPath(p),
            label: populationLabel(p).replace(/ killer whales$/, ''),
        }));

    const entries: ReportedAnimal[] = [];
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
    return {animals: sorted, unidentified,
        ecotypes: ecotypes.map(e => ({entity_id: e.entity_id, species_entity_id: e.species_entity_id}))};
}

/** "(c) Liam Steele, some rights reserved (CC BY)": the name; null for "no rights reserved". */
function creditFrom(attribution: string | null): string | null {
    return attribution?.match(/^\(c\) (.+), (?:some|all) rights reserved/)?.[1] ?? null;
}

/**
 * The guide as iNaturalist holds its photos now, so far as the mirror knows. A photo of an
 * observation the mirror holds is kept only while the observation still carries it, not
 * hidden, under a licence we accept, and while none of the observation's photos has been
 * taken down: a takedown means the observer showed someone else's evidence, or made it,
 * so their credit for the rest can't be trusted either (decision 081). It is shown with
 * iNaturalist's credit and licence as they stand. A photo of an observation the mirror
 * doesn't hold is as checked in, and counted as unchecked.
 */
export function checkPhotos(guide: Guide, mirror: Inputs['mirror']): {guide: Guide, dropped: string[], unchecked: string[]} {
    const held = new Set(mirror.observations);
    const dropped: string[] = [], unchecked: string[] = [];
    const check = (p: FieldPhoto): FieldPhoto | null => {
        if (!held.has(p.observation)) {
            unchecked.push(`${p.observation}/${p.photo}`);
            return p;
        }
        const photos = mirror.photos.filter(m => m.observation_id === p.observation);
        const now = photos.find(m => m.photo_id === p.photo);
        const license = now?.license?.toLowerCase();
        if (!now || now.hidden || TAKEN_DOWN.test(now.url) || photos.some(m => TAKEN_DOWN.test(m.url))
            || !license || !(license in PHOTO_LICENSES)) {
            dropped.push(`${p.observation}/${p.photo}`);
            return null;
        }
        return {...p, license: license as PhotoLicense, credit: creditFrom(now.attribution) ?? p.credit};
    };
    return {
        guide: {...guide, entries: guide.entries.map(e => ({...e, photos: e.photos.map(check).filter((p): p is FieldPhoto => !!p)}))},
        dropped, unchecked,
    };
}

/** data/field-guide/lengths.tsv, parsed; a row whose figures don't parse is left out. */
export function parseLengths(tsv: string): LengthRow[] {
    const [header, ...lines] = tsv.trimEnd().split('\n');
    const columns = header!.split('\t');
    const at = (name: string) => columns.indexOf(name);
    const num = (s: string | undefined) => s ? Number(s) : null;
    return lines.map(line => line.split('\t')).flatMap(cells => {
        const sex = cells[at('sex')];
        const row = {
            entity_id: cells[at('entity_id')] ?? '',
            label: cells[at('label')] ?? '',
            sex: sex as LengthRow['sex'],
            typical_m: num(cells[at('typical_m')]),
            max_m: num(cells[at('max_m')]),
            kind: cells[at('kind')] ?? '',
        };
        const ok = (sex === 'female' || sex === 'male' || sex === 'both') && row.entity_id && row.label
            && (row.typical_m !== null || row.max_m !== null)
            && [row.typical_m, row.max_m].every(v => v === null || Number.isFinite(v) && v > 0);
        return ok ? [row] : [];
    });
}

export async function readGuide(): Promise<{guide: Guide, lengths: LengthRow[], reading: Reading}> {
    const [guide, lengths, reading] = await Promise.all([GUIDE_FILE, LENGTHS_FILE, READING_FILE].map(f => readFile(f, 'utf8')));
    return {guide: JSON.parse(guide!) as Guide, lengths: parseLengths(lengths!), reading: JSON.parse(reading!) as Reading};
}

export function assembleFieldGuide(inputs: Inputs, guide: Guide, lengths: LengthRow[], reading: Reading): FieldGuideData & {dropped: string[], unchecked: string[]} {
    const checked = checkPhotos(guide, inputs.mirror);
    return {
        cetaceans: assembleGroup(inputs, 'cetaceans'),
        pinnipeds: assembleGroup(inputs, 'pinnipeds'),
        guide: checked.guide,
        lengths,
        reading,
        dropped: checked.dropped,
        unchecked: checked.unchecked,
    };
}

export const FIELD_GUIDE_PAGES: readonly FieldGuidePage[] = ['animals', 'whales', 'pinnipeds'];

export function renderFieldGuidePage(page: FieldGuidePage, shell: string, data: FieldGuideData, islands: Island[] = []): string {
    // The nav's Animals is this page on /animals, and the section it is in on the other two.
    return renderDocument(shell, 'field-guide-page', [profileStyles, ...fieldGuideStyles], fieldGuidePreview(page),
        renderProfileFrame(renderFieldGuide(page, data), 'animals', page !== 'animals'), islands);
}

export async function writeFieldGuide(snapshot: string, inaturalist: string, exportDir: string, dist: string) {
    const shell = await readFile(path.join(dist, 'field-guide.html'), 'utf8');
    // The nav's search field is the pages' one script (GH #640).
    const manifest = JSON.parse(await readFile(path.join(dist, '.vite', 'manifest.json'), 'utf8'));
    const islands = [islandFromManifest(manifest, SEARCH_ISLAND, 'site-search')];
    const {guide, lengths, reading} = await readGuide();
    const observations = guide.entries.flatMap(e => e.photos.map(p => p.observation));
    const data = assembleFieldGuide(await readInputs(snapshot, inaturalist, observations), guide, lengths, reading);
    for (const page of FIELD_GUIDE_PAGES) {
        // Replaced with a rename, so a reader never sees half of one.
        const file = path.join(exportDir, `${page}.html`);
        await writeFile(`${file}.partial`, renderFieldGuidePage(page, shell, data, islands));
        await rename(`${file}.partial`, file);
    }
    return data;
}

async function main(): Promise<void> {
    const [snapshot, inaturalist, dist] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || !inaturalist || !dist || !exportDir) {
        console.error('usage: EXPORT_DIR=… field-guide.ts <snapshot.duckdb> <inaturalist.sqlite> <dist>');
        process.exit(2);
    }
    const data = await writeFieldGuide(snapshot, inaturalist, exportDir, dist);
    for (const group of ['cetaceans', 'pinnipeds'] as const) {
        const {animals, unidentified} = data[group];
        console.log(`${group}: ${animals.length} entries, ${unidentified} reports named only above species; `
            + animals.slice(0, 6).map(a => `${a.common_name} ${a.reports.length}`).join(', '));
    }
    // A photo taken down or relicensed on iNaturalist: the page goes on without it, and
    // data/field-guide/entries.json wants a replacement.
    if (data.dropped.length) console.warn(`photos no longer shown (observation/photo): ${data.dropped.join(', ')}`);
    // Not held by the mirror, so shown as checked in: the fish, and any from outside the area it fetches.
    console.log(`${data.unchecked.length} photos not checked, their observations not in the mirror: ${data.unchecked.join(', ')}`);
}

// Only when run as a script, so the test can import the rest.
if (import.meta.main) {
    await main();
}
