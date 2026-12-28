/**
 * Each contributor's figures, for their page (decision 153).
 *
 *   node scripts/read-path/contributor-figures.ts <snapshot.duckdb> <out.json>
 *
 * A contributor's page is private until they publish it, so this file must not be served
 * as it is: it is written to a directory Caddy serves nothing from (READ_PATH_PRIVATE_DIR,
 * stelis/salishsea.rkt), never under the export directory, and never into the snapshot
 * database, everything in which can be published (snapshot.ts). The write API will read it
 * and decide who sees which contributor's figures.
 *
 * The sightings counted are the ones people entered here that are on the map
 * (build.occurrences, source `native`), each for the contributor its document names.
 */

import { mkdir } from 'node:fs/promises';
import * as path from 'node:path';

import { observedDate } from '../../src/constants.ts';
import { withSnapshot } from './duckdb-budget.ts';
import {
    createEcotypeTables, ecotypeCommonName, ecotypesByOccurrence, GROUP_TAXA_SQL, readEcotypeLinks, speciesByEcotype,
    type EcotypeLink, type ReportGroup,
} from './ecotypes.ts';
import { attachRegister, registerFile } from './register-file.ts';
import { writeFileIfChanged } from './write-changed.ts';

/** A native sighting, as the build derived it. */
export type Report = {
    occurrence_id: string,
    contributor_id: number,
    observed_at: string,
    /** The water region its point is in, or null. */
    place: string | null,
    /** The taxon the reported animal is or sits under, or null when the register has none for it. */
    taxon_entity_id: string | null,
    /** The ecotype the report names, or names something beneath. */
    ecotype_entity_id: string | null,
    /** In the order the page shows them within one sighting. */
    photos: {src: string, license: string}[],
};

/** One of the register's taxa. */
export type Taxon = {
    entity_id: string,
    name: string,
    scientific_name: string | null,
    /** The species it is or lies under; null above species. */
    species_entity_id: string | null,
    group: ReportGroup | null,
};

export type Ecotype = {entity_id: string, species_entity_id: string, label: string, common_name: string | null};

/** A name a report's text gives (build.occurrence_identifier_candidates). */
export type Candidate = {
    occurrence_id: string,
    individual_id: number | null,
    /** The kind of the catalogue's group the name resolves to, or null. */
    group_kind: string | null,
    is_present: boolean,
};

export type Inputs = {
    contributors: {id: number, name: string, orcid: string | null}[],
    reports: Report[],
    taxa: Taxon[],
    ecotypes: Ecotype[],
    ecotype_links: EcotypeLink[],
    candidates: Candidate[],
};

/** What a row of the animals table, or a photo, is of. */
export type Animal = {
    /** A species, or the taxon a report stopped at; null when the register has none. */
    entity_id: string | null,
    name: string | null,
    scientific_name: string | null,
    /** False for a report identified above species. */
    species: boolean,
};
export type Population = {entity_id: string, name: string};

/** How many reports, and how many of them name an individual or a matriline. */
export type Counts = {reports: number, naming_individual: number};

/** An animal's reports of one population; `population` is null for those that give none. */
export type PopulationRow = Counts & {population: Population | null};

/** One animal, each of its reports counted once, and those reports by population. */
export type AnimalRow = Animal & Counts & {
    /**
     * Empty for an animal whose species has no ecotypes. A report of two populations is in
     * two of these rows, so their counts can add up to more than the animal's.
     */
    populations: PopulationRow[],
};

export type Photo = {
    src: string,
    license: string,
    occurrence_id: string,
    year: number,
    animal: Animal,
    populations: Population[],
    population_not_given: boolean,
};

/**
 * One contributor's figures. The animals' `reports` add up to `total`: each report is of one
 * animal (a species, a taxon above species, or none the register knows).
 *
 * Every field but name and orcid is published on a public page: see PageFigures
 * (api/contributor-page.ts).
 */
export type ContributorFigures = {
    name: string,
    orcid: string | null,
    first_year: number,
    total: number,
    years: {year: number, reports: number}[],
    animals: AnimalRow[],
    /** Reports of two populations, so counted in two population rows of their animal. */
    reports_in_several_populations: number,
    /** Reports that name a pod and no individual or matriline. */
    pod_only_reports: number,
    regions: {name: string, reports: number}[],
    no_region_reports: number,
    /** Newest first. */
    photos: Photo[],
};

export type Figures = {contributors: Record<string, ContributorFigures>};

const text = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '', 'en');

/** Most reported first, then by name. */
const animalOrder = (a: AnimalRow, b: AnimalRow) =>
    b.reports - a.reports || text(a.name, b.name) || text(a.entity_id, b.entity_id);
/** Most reported first; among equals the reports that give no population last, then by name. */
const populationOrder = (a: PopulationRow, b: PopulationRow) =>
    b.reports - a.reports || Number(!a.population) - Number(!b.population)
    || text(a.population?.name ?? null, b.population?.name ?? null)
    || text(a.population?.entity_id ?? null, b.population?.entity_id ?? null);

/**
 * Every contributor's figures. The result depends on the rows alone, not on the order they
 * come in, so the same data writes the same bytes.
 */
export function assembleContributors(inputs: Inputs): Figures {
    const taxa = new Map(inputs.taxa.map(t => [t.entity_id, t]));
    const ecotypes = [...inputs.ecotypes].sort((a, b) => text(a.entity_id, b.entity_id));
    const ecotypesOf = ecotypesByOccurrence(inputs.reports, inputs.ecotype_links);

    const individual = new Set<string>(), pod = new Set<string>();
    for (const c of inputs.candidates) {
        if (!c.is_present) continue;
        if (c.individual_id !== null || c.group_kind === 'matriline') individual.add(c.occurrence_id);
        else if (c.group_kind === 'pod') pod.add(c.occurrence_id);
    }

    const animalOf = (entity: string | null): Animal => {
        const t = entity === null ? undefined : taxa.get(entity);
        return {entity_id: entity, name: t?.name ?? null, scientific_name: t?.scientific_name ?? null,
            species: !!t && t.species_entity_id === t.entity_id};
    };

    /** The animal a report is of, and its ecotypes. */
    const identify = (r: Report) => {
        const taxon = r.taxon_entity_id === null ? undefined : taxa.get(r.taxon_entity_id);
        // Named only above species, it may still be an ecotype's by a code in its text,
        // as on the animals pages.
        const species = taxon?.species_entity_id
            ?? (taxon?.group ? speciesByEcotype(
                ecotypes.filter(e => taxa.get(e.species_entity_id)?.group === taxon.group),
                ecotypesOf.get(r.occurrence_id)) : undefined);
        const animal = animalOf(species ?? r.taxon_entity_id);
        const kinds = ecotypes.filter(e => e.species_entity_id === species);
        const populations = kinds.filter(e => ecotypesOf.get(r.occurrence_id)?.has(e.entity_id))
            .map(e => ({entity_id: e.entity_id, name: ecotypeCommonName(e, animal.name ?? '')}));
        return {animal, populations, population_not_given: kinds.length > 0 && populations.length === 0};
    };

    const byContributor = new Map<number, Report[]>();
    for (const r of inputs.reports) {
        let own = byContributor.get(r.contributor_id);
        if (!own) byContributor.set(r.contributor_id, own = []);
        own.push(r);
    }

    const contributors = new Map(inputs.contributors.map(c => [c.id, c]));
    const figures: [string, ContributorFigures][] = [...byContributor].sort(([a], [b]) => a - b).map(([id, reports]) => {
        const contributor = contributors.get(id);
        if (!contributor) throw new Error(`contributor-figures: no contributor ${id}, though a sighting is theirs`);
        // Newest first, for the photos.
        const own = reports.map(r => ({r, at: Date.parse(r.observed_at), year: observedDate(r.observed_at).year}))
            .sort((a, b) => b.at - a.at || text(a.r.occurrence_id, b.r.occurrence_id));

        const years = new Map<number, number>(), regions = new Map<string, number>();
        const animals = new Map<string | null, Animal & Counts & {populations: Map<string | null, PopulationRow>}>();
        const photos: Photo[] = [];
        let several = 0, pods = 0, nowhere = 0;
        for (const {r, year} of own) {
            years.set(year, (years.get(year) ?? 0) + 1);
            if (r.place === null) nowhere++;
            else regions.set(r.place, (regions.get(r.place) ?? 0) + 1);
            const {animal, populations, population_not_given} = identify(r);
            if (populations.length > 1) several++;
            const named = individual.has(r.occurrence_id);
            if (!named && pod.has(r.occurrence_id)) pods++;
            let row = animals.get(animal.entity_id);
            if (!row) animals.set(animal.entity_id, row = {...animal, reports: 0, naming_individual: 0, populations: new Map()});
            row.reports++;
            if (named) row.naming_individual++;
            // An animal with ecotypes has a row for each one reported, and one for the
            // reports that give none; any other has no population rows.
            for (const population of population_not_given ? [null] : populations) {
                const key = population?.entity_id ?? null;
                let of = row.populations.get(key);
                if (!of) row.populations.set(key, of = {population, reports: 0, naming_individual: 0});
                of.reports++;
                if (named) of.naming_individual++;
            }
            for (const {src, license} of r.photos) {
                photos.push({src, license, occurrence_id: r.occurrence_id, year, animal, populations, population_not_given});
            }
        }

        return [String(id), {
            name: contributor.name,
            orcid: contributor.orcid,
            first_year: Math.min(...years.keys()),
            total: own.length,
            years: [...years].sort(([a], [b]) => a - b).map(([year, n]) => ({year, reports: n})),
            animals: [...animals.values()]
                .map(row => ({...row, populations: [...row.populations.values()].sort(populationOrder)}))
                .sort(animalOrder),
            reports_in_several_populations: several,
            pod_only_reports: pods,
            regions: [...regions].sort(([a, m], [b, n]) => n - m || text(a, b)).map(([name, n]) => ({name, reports: n})),
            no_region_reports: nowhere,
            photos,
        }];
    });
    return {contributors: Object.fromEntries(figures)};
}

/** The register's taxa, with the common names the pages use. */
const TAXA = `
    SELECT e.entity_id,
           coalesce(json_extract_string(n.doc, '$.common_name'), c.scientific_name, e.label) AS name,
           c.scientific_name,
           (SELECT min(s.entity_id)
              FROM register.taxon_ancestor a
              JOIN register.classification s ON s.taxon_id = a.ancestor_id AND s.taxon_rank = 'species'
              JOIN register.entities se ON se.entity_id = s.entity_id AND se.kind = 'taxon'
             WHERE a.taxon_id = c.taxon_id) AS species_entity_id,
           (SELECT min(g."group") FROM group_taxa g WHERE g.entity_id = e.entity_id) AS "group"
    FROM register.entities e
    LEFT JOIN register.classification c ON c.entity_id = e.entity_id
    LEFT JOIN store.snapshot.animal_names n ON json_extract_string(n.doc, '$.entity_id') = e.entity_id
    WHERE e.kind = 'taxon'`;

export async function readInputs(snapshot: string): Promise<Inputs> {
    // Measured on production's snapshot of 2026-12-27: runs out at 24 MB and completes at
    // 32. Twice that here, for the reports to grow into.
    return withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        await attachRegister(conn, registerFile(snapshot));
        await createEcotypeTables(conn);
        await conn.run(`CREATE TEMP TABLE group_taxa AS ${GROUP_TAXA_SQL}`);
        const rows = async <T>(sql: string) => (await conn.runAndReadAll(sql)).getRowObjectsJS() as unknown as T[];
        const contributors = await rows<Inputs['contributors'][number]>(
            'SELECT id, name, orcid FROM store.public.contributors');
        const reports = (await rows<Omit<Report, 'photos'> & {photos: string | null}>(`
            SELECT o.id AS occurrence_id,
                   CAST(json_extract_string(o.doc, '$.contributor_id') AS INTEGER) AS contributor_id,
                   json_extract_string(o.doc, '$.observed_at') AS observed_at,
                   json_extract_string(o.doc, '$.place') AS place,
                   et.taxon_entity_id,
                   (SELECT min(ee.ecotype_entity_id) FROM entity_ecotype ee WHERE ee.entity_id = et.entity_id) AS ecotype_entity_id,
                   CAST(json_extract(o.doc, '$.photos') AS VARCHAR) AS photos
            FROM store.build.occurrences o
            LEFT JOIN entity_taxon et ON et.entity_id = json_extract_string(o.doc, '$.taxon.entity_id')
            WHERE o.source = 'native'`))
            .map(r => ({...r, photos: (JSON.parse(r.photos ?? '[]') as Report['photos'])
                .map(({src, license}) => ({src, license}))}));
        const taxa = await rows<Taxon>(TAXA);
        const ecotypes = await rows<Ecotype>(`
            SELECT x.entity_id, x.species_entity_id, x.label,
                   (SELECT min(n.name) FROM register.names n
                    WHERE n.entity_id = x.entity_id AND n.type = 'common' AND n.language = 'en') AS common_name
            FROM ecotypes x`);
        const ecotype_links = await readEcotypeLinks(conn);
        const candidates = await rows<Candidate>(`
            SELECT x.occurrence_id, x.individual_id, json_extract_string(g.doc, '$.kind') AS group_kind, x.is_present
            FROM store.build.occurrence_identifier_candidates x
            JOIN store.build.occurrences o ON o.id = x.occurrence_id AND o.source = 'native'
            LEFT JOIN store.snapshot.social_groups g
              ON CAST(json_extract_string(g.doc, '$.id') AS INTEGER) = x.social_group_id`);
        return {contributors, reports, taxa, ecotypes, ecotype_links, candidates};
    });
}

/** Write every contributor's figures to `out`, replaced whole by a rename when they differ. */
export async function writeContributorFigures(snapshot: string, out: string): Promise<{contributors: number, written: boolean}> {
    const figures = assembleContributors(await readInputs(snapshot));
    await mkdir(path.dirname(out), {recursive: true});
    const written = await writeFileIfChanged(out, JSON.stringify(figures));
    return {contributors: Object.keys(figures.contributors).length, written};
}

async function main(): Promise<void> {
    const [snapshot, out] = process.argv.slice(2);
    if (!snapshot || !out) {
        console.error('usage: contributor-figures.ts <snapshot.duckdb> <out.json>');
        process.exit(2);
    }
    // Counts only: the build's log is no place for anyone's name or figures.
    const {contributors, written} = await writeContributorFigures(snapshot, out);
    console.log(`${path.basename(out)}: ${contributors} contributors, ${written ? 'written' : 'unchanged'}`);
}

if (import.meta.main) {
    await main();
}
