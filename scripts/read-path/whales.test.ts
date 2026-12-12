/**
 * The whales page from a store shaped like the build's: which taxa count as cetaceans,
 * how a report reaches its species, and what the page says (salish-nkbq).
 */

import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { DuckDBInstance } from '@duckdb/node-api';
import { beforeAll, describe, expect, test } from 'vitest';

import { assembleWhales, readInputs, renderWhalesPage, type Inputs } from './whales.ts';
import { registerFile } from './register-file.ts';

const shell = `<!DOCTYPE html><html><head><title>x</title><meta name="description" content="x">
<meta property="og:title" content="x"><meta property="og:description" content="x">
<script type="module" src="/src/whales-page.ts"></script></head><body><whales-page></whales-page></body></html>`;

/** A register with Cetacea, two whales beneath it, a parvorder, a seal, and killer whale ecotypes. */
const ENTITIES: [string, string, string][] = [
    ['SSA:0000934', 'taxon', 'Cetacea'],
    ['SSA:0000935', 'taxon', 'Mysticeti'],
    ['SSA:0000900', 'taxon', 'Orcinus orca'],
    ['SSA:0000901', 'taxon', 'Megaptera novaeangliae'],
    ['SSA:0000904', 'taxon', 'Phoca vitulina'],
    ['SSA:0000002', 'group', "Bigg's"],
    ['SSA:0000003', 'group', 'Resident'],
    ['SSA:0000010', 'group', 'Southern Resident'],
    ['SSA:0000001', 'group', 'Southern Resident'],
    ['SSA:0020001', 'group', 'T065A'],
];
/** The ecotypes, one of them deprecated, as SSA:0000001 is. */
const GROUP_RANKS: [string, string][] = [
    ['SSA:0000002', 'ecotype'], ['SSA:0000003', 'ecotype'], ['SSA:0000001', 'ecotype'],
    ['SSA:0000010', 'community'], ['SSA:0020001', 'matriline'],
];
const NAMES: [string, string, string][] = [
    ['SSA:0000002', "Bigg's killer whale", 'common'], ['SSA:0000002', 'Biggs', 'hidden'],
    ['SSA:0000002', 'Orcinus orca rectipinnus', 'hidden'],
    ['SSA:0000003', 'Resident killer whale', 'common'], ['SSA:0000003', 'Orcinus orca ater', 'hidden'],
];
const CLASSIFICATION: [string, string, string, string][] = [
    ['SSA:0000934', 'NCBITaxon:9721', 'Cetacea', 'infraorder'],
    ['SSA:0000935', 'NCBITaxon:9761', 'Mysticeti', 'parvorder'],
    ['SSA:0000900', 'NCBITaxon:9733', 'Orcinus orca', 'species'],
    ['SSA:0000901', 'NCBITaxon:9773', 'Megaptera novaeangliae', 'species'],
    ['SSA:0000904', 'NCBITaxon:9720', 'Phoca vitulina', 'species'],
];
const TAXON_ANCESTOR: [string, string, number][] = [
    ['NCBITaxon:9721', 'NCBITaxon:9721', 0],
    ['NCBITaxon:9761', 'NCBITaxon:9761', 0], ['NCBITaxon:9761', 'NCBITaxon:9721', 1],
    ['NCBITaxon:9733', 'NCBITaxon:9733', 0], ['NCBITaxon:9733', 'NCBITaxon:9721', 3],
    ['NCBITaxon:9773', 'NCBITaxon:9773', 0], ['NCBITaxon:9773', 'NCBITaxon:9761', 3],
    ['NCBITaxon:9773', 'NCBITaxon:9721', 4],
    ['NCBITaxon:9720', 'NCBITaxon:9720', 0], ['NCBITaxon:9720', 'NCBITaxon:33554', 5],
];
const ANCESTOR: [string, string, number, string][] = [
    ['SSA:0000002', 'SSA:0000900', 1, 'taxon'],
    ['SSA:0000003', 'SSA:0000900', 1, 'taxon'],
    ['SSA:0000010', 'SSA:0000003', 1, 'group'],
    ['SSA:0000010', 'SSA:0000900', 2, 'taxon'],
    ['SSA:0000001', 'SSA:0000900', 1, 'taxon'],
    ['SSA:0020001', 'SSA:0000002', 1, 'group'],
    ['SSA:0020001', 'SSA:0000900', 2, 'taxon'],
];
/** id, observed_at, the entity it names, located */
const OCCURRENCES: [string, string, string, boolean][] = [
    ['hump-1', '2026-09-01T18:00:00+00:00', 'SSA:0000901', true],
    ['hump-2', '2026-08-01T18:00:00+00:00', 'SSA:0000901', true],
    ['biggs-1', '2026-07-01T18:00:00+00:00', 'SSA:0000002', true],
    ['srkw-1', '2026-09-15T18:00:00+00:00', 'SSA:0000010', false],
    // Filed as the deprecated Southern Resident ecotype, which the community replaced.
    ['srkw-old', '2026-09-14T18:00:00+00:00', 'SSA:0000001', false],
    // Named only as killer whale: the first names T065A in its text, which the build links
    // to the Bigg's (build.ecotype_occurrences); the next two are a claim that the Bigg's
    // were absent and a rejected one, which the Bigg's page doesn't count; the last says nothing.
    ['orca-t065a', '2026-06-01T18:00:00+00:00', 'SSA:0000900', true],
    ['orca-absent', '2026-06-02T18:00:00+00:00', 'SSA:0000900', true],
    ['orca-rejected', '2026-06-03T18:00:00+00:00', 'SSA:0000900', true],
    ['orca-1', '2026-06-04T18:00:00+00:00', 'SSA:0000900', true],
    // Named only as a cetacean, but its text names T065A: the Bigg's page counts it.
    ['cetacean-t065a', '2026-03-01T18:00:00+00:00', 'SSA:0000934', true],
    ['baleen-1', '2026-05-01T18:00:00+00:00', 'SSA:0000935', true],
    ['cetacean-1', '2026-04-01T18:00:00+00:00', 'SSA:0000934', true],
    ['seal-1', '2026-09-20T18:00:00+00:00', 'SSA:0000904', true],
];

let inputs: Inputs;

beforeAll(async () => {
    const snapshot = path.join(await mkdtemp(path.join(tmpdir(), 'read-path-whales-')), 'snapshot.duckdb');
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
    await conn.run(`ATTACH '${snapshot}' AS store`);
    for (const schema of ['snapshot', 'build']) await conn.run(`CREATE SCHEMA store.${schema}`);
    await mkdir(path.dirname(registerFile(snapshot)), {recursive: true});
    await conn.run(`ATTACH '${registerFile(snapshot)}' AS register`);
    await conn.run('CREATE TABLE register.entities (entity_id VARCHAR, kind VARCHAR, label VARCHAR)');
    await conn.run(`INSERT INTO register.entities VALUES ${ENTITIES.map(r => `(${r.map(q).join(', ')})`).join(', ')}`);
    await conn.run('CREATE TABLE register.classification (entity_id VARCHAR, taxon_id VARCHAR, scientific_name VARCHAR, taxon_rank VARCHAR)');
    await conn.run(`INSERT INTO register.classification VALUES ${CLASSIFICATION.map(r => `(${r.map(q).join(', ')})`).join(', ')}`);
    await conn.run('CREATE TABLE register.taxon_ancestor (taxon_id VARCHAR, ancestor_id VARCHAR, depth INTEGER)');
    await conn.run(`INSERT INTO register.taxon_ancestor VALUES ${TAXON_ANCESTOR.map(([t, a, d]) => `(${q(t)}, ${q(a)}, ${d})`).join(', ')}`);
    await conn.run('CREATE TABLE register.group_ranks (entity_id VARCHAR, rank VARCHAR)');
    await conn.run(`INSERT INTO register.group_ranks VALUES ${GROUP_RANKS.map(r => `(${r.map(q).join(', ')})`).join(', ')}`);
    await conn.run('CREATE TABLE register.names (entity_id VARCHAR, name VARCHAR, type VARCHAR, language VARCHAR)');
    await conn.run(`INSERT INTO register.names VALUES ${NAMES.map(r => `(${r.map(q).join(', ')}, 'en')`).join(', ')}`);
    await conn.run('CREATE TABLE register.deprecations (entity_id VARCHAR, replaced_by VARCHAR)');
    await conn.run(`INSERT INTO register.deprecations VALUES ('SSA:0000001', 'SSA:0000010')`);
    await conn.run('CREATE TABLE register.ancestor (entity_id VARCHAR, ancestor_id VARCHAR, depth INTEGER, ancestor_kind VARCHAR)');
    await conn.run(`INSERT INTO register.ancestor VALUES ${ANCESTOR.map(([e, a, d, k]) => `(${q(e)}, ${q(a)}, ${d}, ${q(k)})`).join(', ')}`);
    await conn.run('CREATE TABLE store.snapshot.animal_names (doc VARCHAR)');
    for (const [entity_id, common_name] of [['SSA:0000900', 'Killer whale'], ['SSA:0000901', 'Humpback whale']])
        await conn.run(`INSERT INTO store.snapshot.animal_names VALUES (${q(JSON.stringify({entity_id, common_name}))})`);
    await conn.run('CREATE TABLE store.snapshot.social_groups (doc VARCHAR)');
    for (const g of [{id: 10000002, kind: 'ecotype', entity_id: 'SSA:0000002', designation: 'Biggs'},
        {id: 10000010, kind: 'community', entity_id: 'SSA:0000010', designation: 'Southern Resident'},
        {id: 20001, kind: 'matriline', entity_id: 'SSA:0020001', designation: 'T065A'}])
        await conn.run(`INSERT INTO store.snapshot.social_groups VALUES (${q(JSON.stringify(g))})`);
    // The Bigg's page's rows: what derive/profile-links.sql writes for a group under it.
    await conn.run('CREATE TABLE store.build.ecotype_occurrences (doc VARCHAR)');
    for (const [occurrence_id, is_present, status] of [['orca-t065a', true, 'candidate'], ['cetacean-t065a', true, 'candidate'],
        ['orca-absent', false, 'confirmed'], ['orca-rejected', true, 'rejected']] as const)
        await conn.run(`INSERT INTO store.build.ecotype_occurrences VALUES (${q(JSON.stringify({ecotype_id: 10000002,
            occurrence_id, is_present, status, certainty: null, observed_at: '2026-06-01T18:00:00+00:00', location: null}))})`);
    await conn.run('CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR)');
    for (const [id, observed_at, entity_id, located] of OCCURRENCES) {
        const doc = {id, observed_at, taxon: {entity_id}, location: located ? {lat: 48.5, lon: -123} : null};
        await conn.run(`INSERT INTO store.build.occurrences VALUES (${q(id)}, ${q(observed_at)}, ${q(JSON.stringify(doc))})`);
    }
    conn.closeSync();
    db.closeSync();
    inputs = await readInputs(snapshot);
});

describe('the whales page', () => {
    test('a cetacean is a species under Cetacea: the seal is not one', () => {
        expect(inputs.species.map(s => s.entity_id)).toEqual(['SSA:0000900', 'SSA:0000901']);
        expect(inputs.reports.map(r => r.occurrence_id)).not.toContain('seal-1');
    });

    test('a species without ecotypes is one entry; one named only above species is counted apart', () => {
        const {species, unidentified} = assembleWhales(inputs);
        expect(species.find(s => s.common_name === 'Humpback whale')!.reports.map(r => r.occurrence_id))
            .toEqual(['hump-1', 'hump-2']);
        expect(unidentified).toBe(2);
    });

    test('killer whale is its ecotypes and the reports that name neither, which follow them (decision 135)', () => {
        const {species} = assembleWhales(inputs);
        expect(species.map(s => [s.kind, s.common_name, s.scientific_name, s.reports.map(r => r.occurrence_id)])).toEqual([
            ['ecotype', "Bigg's killer whale", 'Orcinus orca rectipinnus', ['biggs-1', 'orca-t065a', 'cetacean-t065a']],
            ['species', 'Humpback whale', 'Megaptera novaeangliae', ['hump-1', 'hump-2']],
            ['ecotype', 'Resident killer whale', 'Orcinus orca ater', ['srkw-1', 'srkw-old']],
            ['unstated', 'Killer whale, kind not stated', 'Orcinus orca', ['orca-1', 'orca-rejected', 'orca-absent']],
        ]);
    });

    test('a species whose reports name none of its ecotypes is placed by its count', () => {
        const only = {...inputs, reports: inputs.reports.filter(r => !['biggs-1', 'srkw-1', 'srkw-old'].includes(r.occurrence_id)),
            ecotype_links: []};
        expect(assembleWhales(only).species.map(s => [s.common_name, s.reports.length])).toEqual([
            ['Killer whale, kind not stated', 4], ['Humpback whale', 2]]);
        const one = {...only, reports: only.reports.filter(r => !r.occurrence_id.startsWith('orca-') || r.occurrence_id === 'orca-1')};
        expect(assembleWhales(one).species.map(s => s.common_name)).toEqual(['Humpback whale', 'Killer whale, kind not stated']);
    });

    // An ecotype's page and a community's are peers (decision 070); the Resident ecotype has none.
    test('an ecotype links the population pages that are it or lie beneath it', () => {
        const {species} = assembleWhales(inputs);
        expect(Object.fromEntries(species.map(s => [s.common_name, s.populations]))).toMatchObject({
            "Bigg's killer whale": [{href: '/populations/0000002/Biggs', label: "Bigg's (transient)"}],
            'Resident killer whale': [{href: '/populations/0000010/Southern-Resident', label: 'Southern Resident'}],
            'Killer whale, kind not stated': [],
        });
    });

    test('the page: the nav with Whales current, each entry with its facts and map, the rest counted', () => {
        const doc = renderWhalesPage(shell, assembleWhales(inputs));
        expect(doc).toContain('<title>Whales · SalishSea.io</title>');
        expect(doc).toContain('<link rel="canonical" href="https://salishsea.io/whales">');
        expect(doc).toMatch(/<a class="whales-link" href="\/whales" aria-current="page" aria-label="Whales" title="Whales">.*?<span class="nav-label">Whales<\/span><\/a>/s);
        expect(doc).not.toContain('<script');
        expect(doc).toContain('<p class="vitals">2 species reported in the Salish Sea</p>');
        expect(doc).toMatch(/<h2>Bigg&#39;s killer whale<\/h2>.*<h2>Humpback whale<\/h2>.*<h2>Resident killer whale<\/h2>.*<h2>Killer whale, kind not stated<\/h2>/s);
        expect(doc).toContain('Populations: <a href="/populations/0000002/Biggs">Bigg&#39;s (transient)</a>');
        expect(doc).toContain('aria-label="Map of where killer whales of a kind not stated have been reported"');
        expect(doc).toMatch(/2 more reports name a cetacean only/);
        expect(doc.match(/<svg class="small-map"/g)).toHaveLength(4);
    });
});
