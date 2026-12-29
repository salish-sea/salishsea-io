/**
 * The animals pages from a store shaped like the build's: which taxa count as cetaceans
 * and pinnipeds, how a report reaches its species, how killer whales divide (decision
 * 135), which photos stay up, and what the three pages say (decision 136).
 */

import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DuckDBInstance } from '@duckdb/node-api';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import type { Guide } from '../../src/field-guide.ts';
import type { Reading } from '../../src/reading-card.ts';
import { Temporal } from 'temporal-polyfill/implementation';
import {
    assembleFieldGuide, assembleGroup, checkPhotos, parseLengths, readGuide, readInputs, renderFieldGuidePage,
    type Inputs, type MirrorPhoto,
} from './field-guide.ts';
import { registerFile } from './register-file.ts';

const shell = `<!DOCTYPE html><html><head><title>x</title><meta name="description" content="x">
<meta property="og:title" content="x"><meta property="og:description" content="x">
<script type="module" src="/src/field-guide-page.ts"></script></head><body><field-guide-page></field-guide-page></body></html>`;

/** A register with Cetacea, two whales beneath it, a parvorder, Pinnipedia with a seal, an otter outside both, and killer whale ecotypes. */
const ENTITIES: [string, string, string][] = [
    ['SSA:0000934', 'taxon', 'Cetacea'],
    ['SSA:0000935', 'taxon', 'Mysticeti'],
    ['SSA:0000900', 'taxon', 'Orcinus orca'],
    ['SSA:0000901', 'taxon', 'Megaptera novaeangliae'],
    ['SSA:0000904', 'taxon', 'Phoca vitulina'],
    ['SSA:0000938', 'taxon', 'Pinnipedia'],
    ['SSA:0000906', 'taxon', 'Lontra canadensis'],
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
    ['SSA:0000938', 'NCBITaxon:33554', 'Pinnipedia', 'superfamily'],
    ['SSA:0000906', 'NCBITaxon:9657', 'Lontra canadensis', 'species'],
];
const TAXON_ANCESTOR: [string, string, number][] = [
    ['NCBITaxon:9721', 'NCBITaxon:9721', 0],
    ['NCBITaxon:9761', 'NCBITaxon:9761', 0], ['NCBITaxon:9761', 'NCBITaxon:9721', 1],
    ['NCBITaxon:9733', 'NCBITaxon:9733', 0], ['NCBITaxon:9733', 'NCBITaxon:9721', 3],
    ['NCBITaxon:9773', 'NCBITaxon:9773', 0], ['NCBITaxon:9773', 'NCBITaxon:9761', 3],
    ['NCBITaxon:9773', 'NCBITaxon:9721', 4],
    ['NCBITaxon:9720', 'NCBITaxon:9720', 0], ['NCBITaxon:9720', 'NCBITaxon:33554', 2],
    ['NCBITaxon:33554', 'NCBITaxon:33554', 0], ['NCBITaxon:9657', 'NCBITaxon:9657', 0],
];
const ANCESTOR: [string, string, number, string][] = [
    ['SSA:0000002', 'SSA:0000900', 1, 'taxon'],
    ['SSA:0000003', 'SSA:0000900', 1, 'taxon'],
    ['SSA:0000010', 'SSA:0000003', 1, 'group'],
    ['SSA:0000010', 'SSA:0000900', 2, 'taxon'],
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
    ['pinniped-1', '2026-09-21T18:00:00+00:00', 'SSA:0000938', true],
    ['otter-1', '2026-09-22T18:00:00+00:00', 'SSA:0000906', true],
    // An iNaturalist observation whose photos the guide uses: one still up, one gone.
    ['inaturalist:111', '2026-09-23T18:00:00+00:00', 'SSA:0000904', true],
];

let inputs: Inputs;
let dir: string;

afterAll(async () => { if (dir) await rm(dir, {recursive: true, force: true}); });

/** The iNaturalist mirror's two tables the photo check reads, as ingest-inaturalist.ts makes them. */
function writeMirror(file: string, observations: number[], photos: MirrorPhoto[]) {
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE observations (id INTEGER PRIMARY KEY);
        CREATE TABLE observation_photos (id INTEGER NOT NULL, observation_id INTEGER NOT NULL, seq INTEGER NOT NULL,
            attribution TEXT NOT NULL, hidden INTEGER NOT NULL, license TEXT, height INTEGER, width INTEGER, url TEXT NOT NULL,
            PRIMARY KEY (observation_id, id))`);
    for (const id of observations) db.prepare('INSERT INTO observations VALUES (?)').run(id);
    for (const p of photos) db.prepare('INSERT INTO observation_photos VALUES (?, ?, 0, ?, ?, ?, NULL, NULL, ?)')
        .run(p.photo_id, p.observation_id, p.attribution, p.hidden ? 1 : 0, p.license, p.url);
    db.close();
}

beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'read-path-field-guide-'));
    const snapshot = path.join(dir, 'snapshot.duckdb');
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
    for (const [entity_id, common_name] of [['SSA:0000900', 'Killer whale'], ['SSA:0000901', 'Humpback whale'], ['SSA:0000904', 'Harbour seal']])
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
        const photos = id === 'inaturalist:111'
            ? [{src: 'https://inaturalist-open-data.s3.amazonaws.com/photos/9001/square.jpg', license: 'CC-BY', attribution: '(c) Ann Example, some rights reserved (CC BY)'}]
            : [];
        const doc = {id, observed_at, taxon: {entity_id}, location: located ? {lat: 48.5, lon: -123} : null, photos};
        await conn.run(`INSERT INTO store.build.occurrences VALUES (${q(id)}, ${q(observed_at)}, ${q(JSON.stringify(doc))})`);
    }
    conn.closeSync();
    db.closeSync();
    // Observation 111 is in the mirror, its photo 9001 now CC BY; 222 isn't.
    const mirror = path.join(dir, 'inaturalist.sqlite');
    writeMirror(mirror, [111], [{observation_id: 111, photo_id: 9001, license: 'CC-BY', hidden: false,
        url: 'https://inaturalist-open-data.s3.amazonaws.com/photos/9001/square.jpg', attribution: '(c) Ann Example, some rights reserved (CC BY)'}]);
    inputs = await readInputs(snapshot, mirror, [111, 222]);
});

const photo = (observation: number, id: number, license = 'cc-by-nc') => ({observation, photo: id,
    image: `https://inaturalist-open-data.s3.amazonaws.com/photos/${id}/medium.jpg`, view: 'Hauled out', credit: 'checked in', license}) as Guide['entries'][number]['photos'][number];

/** A small guide: the two killer whale kinds, humpback, the seal, and a fish we hold no reports of. */
const guide: Guide = {
    entries: [
        {key: 'resident', group: 'cetaceans', entity_id: 'SSA:0000003', lengths_of: 'SSA:0000010', name: 'Resident killer whale',
            scientific: '*Orcinus orca ater*', marks: 'Eats fish.', photos: [photo(1, 11)]},
        {key: 'biggs', group: 'cetaceans', entity_id: 'SSA:0000002', name: 'Bigg’s killer whale',
            scientific: '*Orcinus orca rectipinnus*', marks: 'Eats mammals.', photos: [photo(2, 21)]},
        {key: 'humpback', group: 'cetaceans', entity_id: 'SSA:0000901', name: 'Humpback whale', encyclopedia: 'megaptera-novaeangliae',
            scientific: '*Megaptera novaeangliae*', marks: 'A stubby fin.', photos: [photo(3, 31)]},
        {key: 'harbour-seal', group: 'pinnipeds', entity_id: 'SSA:0000904', name: 'Harbour seal',
            scientific: '*Phoca vitulina*', marks: 'No ear flaps.', photos: [photo(111, 9001), photo(222, 9002)]},
        {key: 'salmon', group: 'fish', entity_id: null, name: 'Salmon', scientific: 'Chinook: *Oncorhynchus tshawytscha*',
            marks: 'Silver at sea.', photos: [photo(4, 41)]},
    ],
    group_photos: {cetaceans: [{entry: 'humpback', photo: 31, label: 'Humpback whale'}], pinnipeds: [{entry: 'harbour-seal', photo: 9001, label: 'Harbour seal'}]},
    encyclopedia: {},
};
/** Two articles on the humpback, the older listed first. */
const reading: Reading = {items: [
    {subjects: ['SSA:0000901'], title: 'Humpbacks before whaling', href: 'https://example.org/old', source: 'A journal', date: '2014-06-23', summary: 'An old one.'},
    {subjects: ['SSA:0000901'], title: 'Humpback whales of the Salish Sea', href: 'https://www.eopugetsound.org/article/humpback-whales-salish-sea',
        source: 'Encyclopedia of Puget Sound', date: '2026-01-22', summary: 'How they came back.'},
]};
const lengths = parseLengths(['entity_id\tlabel\tsex\ttypical_m\tmax_m\tkind\tquote\tsource',
    'SSA:0000010\tSouthern Resident killer whale\tfemale\t6.0\t6.4\trange\tq\thttps://example.org',
    'SSA:0000010\tSouthern Resident killer whale\tmale\t6.9\t7.2\trange\tq\thttps://example.org',
    'SSA:0000904\tHarbour seal\tboth\t1.5\t1.8\trange\tq\thttps://example.org'].join('\n'));

describe('which reports count', () => {
    test('a cetacean is a species under Cetacea, a pinniped one under Pinnipedia; the otter is neither', () => {
        expect(inputs.species.map(s => [s.group, s.entity_id])).toEqual([
            ['cetaceans', 'SSA:0000900'], ['cetaceans', 'SSA:0000901'], ['pinnipeds', 'SSA:0000904']]);
        expect(inputs.reports.filter(r => r.group === 'cetaceans').map(r => r.occurrence_id)).not.toContain('seal-1');
        expect(inputs.reports.map(r => r.occurrence_id)).not.toContain('otter-1');
    });

    test('a species without ecotypes is one entry; one named only above species is counted apart', () => {
        const {animals, unidentified} = assembleGroup(inputs, 'cetaceans');
        expect(animals.find(s => s.common_name === 'Humpback whale')!.reports.map(r => r.occurrence_id))
            .toEqual(['hump-1', 'hump-2']);
        expect(unidentified).toBe(2);
        const pinnipeds = assembleGroup(inputs, 'pinnipeds');
        expect(pinnipeds.animals.map(a => [a.common_name, a.reports.map(r => r.occurrence_id)])).toEqual([
            ['Harbour seal', ['inaturalist:111', 'seal-1']]]);
        expect(pinnipeds.unidentified).toBe(1);
    });

    test('killer whale is its ecotypes and the reports that name neither, which follow them (decision 135)', () => {
        const {animals, ecotypes} = assembleGroup(inputs, 'cetaceans');
        expect(animals.map(s => [s.kind, s.common_name, s.scientific_name, s.reports.map(r => r.occurrence_id)])).toEqual([
            ['ecotype', "Bigg's killer whale", 'Orcinus orca rectipinnus', ['biggs-1', 'orca-t065a', 'cetacean-t065a']],
            ['species', 'Humpback whale', 'Megaptera novaeangliae', ['hump-1', 'hump-2']],
            ['ecotype', 'Resident killer whale', 'Orcinus orca ater', ['srkw-1', 'srkw-old']],
            ['unstated', 'Killer whale, kind not stated', 'Orcinus orca', ['orca-1', 'orca-rejected', 'orca-absent']],
        ]);
        expect(ecotypes.map(e => e.entity_id)).toEqual(['SSA:0000002', 'SSA:0000003']);
        expect(assembleGroup(inputs, 'pinnipeds').ecotypes).toEqual([]);
    });

    test('a species whose reports name none of its ecotypes is placed by its count', () => {
        const only = {...inputs, reports: inputs.reports.filter(r => !['biggs-1', 'srkw-1', 'srkw-old'].includes(r.occurrence_id)),
            ecotype_links: []};
        expect(assembleGroup(only, 'cetaceans').animals.map(s => [s.common_name, s.reports.length])).toEqual([
            ['Killer whale, kind not stated', 4], ['Humpback whale', 2]]);
        const one = {...only, reports: only.reports.filter(r => !r.occurrence_id.startsWith('orca-') || r.occurrence_id === 'orca-1')};
        expect(assembleGroup(one, 'cetaceans').animals.map(s => s.common_name)).toEqual(['Humpback whale', 'Killer whale, kind not stated']);
    });

    // An ecotype's page and a community's are peers (decision 070); the Resident ecotype has none.
    test('an ecotype links the population pages that are it or lie beneath it', () => {
        const {animals} = assembleGroup(inputs, 'cetaceans');
        expect(Object.fromEntries(animals.map(s => [s.common_name, s.populations]))).toMatchObject({
            "Bigg's killer whale": [{entity_id: 'SSA:0000002', href: '/populations/0000002/Biggs', label: "Bigg's (transient)"}],
            'Resident killer whale': [{entity_id: 'SSA:0000010', href: '/populations/0000010/Southern-Resident', label: 'Southern Resident'}],
            'Killer whale, kind not stated': [],
        });
    });
});

describe('the field guide', () => {
    test('a photo the mirror holds stays while its observation still has it, with the credit and licence it has now', () => {
        const {guide: checked, dropped, unchecked} = checkPhotos(guide, inputs.mirror);
        const seal = checked.entries.find(e => e.key === 'harbour-seal')!;
        // 9001 is still on observation 111, now CC BY; 222 isn't in the mirror, so 9002 is as checked in.
        expect(seal.photos.map(p => [p.photo, p.license, p.credit])).toEqual([[9001, 'cc-by', 'Ann Example'], [9002, 'cc-by-nc', 'checked in']]);
        expect(dropped).toEqual([]);
        expect(unchecked).toEqual(['1/11', '2/21', '3/31', '222/9002', '4/41']);
    });

    // Each of the ways iNaturalist takes a photo away, or the right to show it.
    const held = (i: Inputs) => i.mirror.photos[0]!;
    test.each([
        ['gone from its observation', (p: MirrorPhoto) => [{...p, photo_id: 9999}]],
        ['hidden', (p: MirrorPhoto) => [{...p, hidden: true}]],
        ['replaced by the copyright placeholder', (p: MirrorPhoto) => [{...p, url: 'https://static.inaturalist.org/assets/copyright-infringement-square.png'}]],
        ['relicensed, all rights reserved', (p: MirrorPhoto) => [{...p, license: null}]],
        ['relicensed, no derivatives', (p: MirrorPhoto) => [{...p, license: 'cc-by-nd'}]],
        // Decision 081: a takedown of one photo means the observer's credit for the rest can't be trusted.
        ['kept, but another photo of its observation taken down', (p: MirrorPhoto) =>
            [p, {...p, photo_id: 9003, url: 'https://static.inaturalist.org/assets/artificially-generated-content-square.png'}]],
    ])('a photo %s is no longer shown', (_, change) => {
        const photos = change(held(inputs));
        expect(checkPhotos(guide, {observations: [111], photos}).dropped).toEqual(['111/9001']);
    });

    test('a lengths row whose figures don\'t parse is left out', () => {
        expect(parseLengths('entity_id\tlabel\tsex\ttypical_m\tmax_m\nSSA:1\tA\tboth\t\t\nSSA:2\tB\tnone\t1\t2\nSSA:3\tC\tmale\tx\t2\nSSA:4\tD\tmale\t1\t').map(r => r.entity_id))
            .toEqual(['SSA:4']);
    });
});

describe('the pages', () => {
    const data = () => assembleFieldGuide(inputs, guide, lengths, reading);

    test('/whales: Animals marked as the section, the chart, killer whales first, then the rest', () => {
        const doc = renderFieldGuidePage('whales', shell, data());
        expect(doc).toContain('<title>Whales · SalishSea.io</title>');
        expect(doc).toContain('<link rel="canonical" href="https://salishsea.io/whales">');
        expect(doc).toMatch(/<a class="animals-link" href="\/animals" aria-current="true" aria-label="Animals" title="Animals">.*?<span class="nav-label">Animals<\/span><\/a>/s);
        expect(doc).not.toContain('<script');
        expect(doc).toContain('<p class="vitals">2 species, and two kinds of killer whale, reported in the Salish Sea</p>');
        expect(doc).toMatch(/<h2>Sizes<\/h2>.*<svg class="lengths wide".*Southern Resident killer whale.*<svg class="lengths narrow".*Southern Resident killer whale.*<h2>Killer whales<\/h2>.*<h3>Resident killer whale<\/h3>.*<h3>Bigg’s killer whale<\/h3>.*<h3>Killer whale, kind not stated<\/h3>.*<h2>Other whales, dolphins and porpoises<\/h2>.*<h3>Humpback whale<\/h3>/s);
        expect(doc).toContain('Females 6–6.4 m; males 6.9–7.2 m, as measured in Southern Resident killer whales');
        expect(doc).toContain('<a href="/populations/0000010/Southern-Resident">Southern Residents</a>');
        expect(doc).toContain('aria-label="Map of where killer whales of a kind not stated have been reported"');
        expect(doc).toContain('href="https://www.eopugetsound.org/species/megaptera-novaeangliae"');
        // Its further reading, under its photos: newest first, each card one link that leaves the site.
        expect(doc).toMatch(/<h3>Humpback whale<\/h3>(?:(?!<h3>).)*<h4>Further reading<\/h4>(?:(?!<h3>).)*<a class="reading-card" href="https:\/\/www\.eopugetsound\.org\/article\/humpback-whales-salish-sea" target="_blank" rel="noopener noreferrer">\s*<span class="title">Humpback whales of the Salish Sea<\/span>\s*<span class="source">Encyclopedia of Puget Sound · January 2026<\/span>\s*<span class="summary">How they came back\.<\/span>(?:(?!<h3>).)*Humpbacks before whaling/s);
        // An animal nothing has been written about has no heading for it.
        expect(doc).not.toMatch(/<h3>Bigg’s killer whale<\/h3>(?:(?!<h3>).)*Further reading/s);
        expect(doc).toMatch(/2 more reports name a cetacean only/);
        expect(doc).not.toContain('Harbour seal');
    });

    test('/whales with no killer whale reports still says how to tell the two kinds apart', () => {
        const none = {...inputs, reports: inputs.reports.filter(r => r.taxon_entity_id !== 'SSA:0000900'), ecotype_links: []};
        const doc = renderFieldGuidePage('whales', shell, assembleFieldGuide(none, guide, lengths, reading));
        expect(doc).toMatch(/<h2>Killer whales<\/h2>.*<h3>Resident killer whale<\/h3>.*No reports yet.*<h3>Bigg’s killer whale<\/h3>.*No reports yet/s);
        expect(doc).not.toContain('kind not stated');
    });

    test('/pinnipeds: the seal in full with its photos, credited, and its map', () => {
        const doc = renderFieldGuidePage('pinnipeds', shell, data());
        expect(doc).toContain('<title>Seals and sea lions · SalishSea.io</title>');
        expect(doc).toContain('<p class="vitals">1 species reported in the Salish Sea</p>');
        expect(doc).toMatch(/<h3>Harbour seal<\/h3>.*2 reports/s);
        expect(doc).toContain('<a href="https://www.inaturalist.org/observations/111" target="_blank" rel="noopener noreferrer">Ann Example</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer license">CC BY</a>');
        expect(doc).toContain('loading="lazy"');
        expect(doc).toMatch(/1 more report names a seal or sea lion only/);
        expect(doc).not.toContain('Humpback');
    });

    test('/animals: Animals marked as the page, both groups summarised, the fish in full without maps', () => {
        const doc = renderFieldGuidePage('animals', shell, data());
        expect(doc).toContain('<link rel="canonical" href="https://salishsea.io/animals">');
        expect(doc).toContain('aria-current="page" aria-label="Animals"');
        expect(doc).toContain('<h2><a href="/whales">Whales, dolphins and porpoises</a></h2>');
        expect(doc).toContain('12 reports of 2 species, with killer whales listed as their kinds. Most reported: Bigg&#39;s killer whale, Humpback whale and Resident killer whale.');
        expect(doc).toContain('3 reports of 1 species. Most reported: Harbour seal.');
        expect(doc).toMatch(/<h3>Salmon<\/h3>\s*<p class="scientific mixed">Chinook: <i>Oncorhynchus tshawytscha<\/i><\/p>/);
        expect(doc).not.toContain('<svg class="small-map"');
    });

    test('the checked-in guide: each entry names a known group, an entity where it has reports, and photos we may show', async () => {
        const {guide: real, lengths: rows, reading: realReading} = await readGuide();
        for (const i of realReading.items) {
            expect(i.subjects.length, i.title).toBeGreaterThan(0);
            for (const s of i.subjects) expect(s, i.title).toMatch(/^SSA:\d{7}$/);
            expect(i.href, i.title).toMatch(/^https:\/\//);
            expect(i.title.trim() && i.source.trim() && i.summary.trim(), i.href).toBeTruthy();
            if (i.date) expect(Temporal.PlainDate.from(i.date).toString(), i.href).toBe(i.date);
        }
        expect(new Set(realReading.items.map(i => i.href)).size).toBe(realReading.items.length);
        const keys = new Set<string>();
        for (const e of real.entries) {
            expect(keys.has(e.key), e.key).toBe(false);
            keys.add(e.key);
            expect(['cetaceans', 'pinnipeds', 'otters', 'fish']).toContain(e.group);
            expect(e.entity_id === null, e.key).toBe(e.group === 'fish');
            expect(e.photos.length, e.key).toBeGreaterThanOrEqual(2);
            if (e.source) expect(e.source.href, e.key).toMatch(/^https:\/\/doi\.org\/10\./);
            if (e.encyclopedia) expect(e.encyclopedia).toMatch(/^[a-z-]+(\/[0-9]+)?$|^custom-lists\/\d+$/);
            for (const p of e.photos) {
                expect(['cc0', 'cc-by', 'cc-by-sa', 'cc-by-nc']).toContain(p.license);
                expect(p.image).toBe(`https://inaturalist-open-data.s3.amazonaws.com/photos/${p.photo}/medium.${p.image.split('.').at(-1)}`);
                expect(p.view && p.credit, `${e.key} ${p.photo}`).toBeTruthy();
            }
            // Every mammal entry has its lengths in the table.
            if (e.group !== 'fish') expect(rows.some(r => r.entity_id === (e.lengths_of ?? e.entity_id)), e.key).toBe(true);
        }
        for (const [group, picks] of Object.entries(real.group_photos))
            for (const g of picks) expect(real.entries.find(e => e.key === g.entry && e.group === group)?.photos.some(p => p.photo === g.photo), g.entry).toBe(true);
    });

    test('the checked-in lengths: every row parses and quotes a source with a link', async () => {
        const {readFile} = await import('node:fs/promises');
        const tsv = await readFile(new URL('../../data/field-guide/lengths.tsv', import.meta.url), 'utf8');
        const lines = tsv.trimEnd().split('\n');
        expect(lines[0]).toBe('entity_id\tlabel\tsex\ttypical_m\tmax_m\tkind\tquote\tsource');
        expect(parseLengths(tsv)).toHaveLength(lines.length - 1);
        for (const line of lines.slice(1)) {
            const cells = line.split('\t');
            expect(cells, line).toHaveLength(8);
            expect(cells[6], line).not.toBe('');
            expect(cells[7], line).toMatch(/https:\/\//);
        }
    });
});
