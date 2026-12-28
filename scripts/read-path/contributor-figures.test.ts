/**
 * A contributor's figures (decision 153), worked out from hand-made rows. Every person,
 * sighting and name here is invented.
 */

import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

import {
    assembleContributors, type Candidate, type ContributorFigures, type Inputs, type Report, type Taxon,
} from './contributor-figures.ts';

const taxon = (entity_id: string, name: string, species = true, group: Taxon['group'] = 'cetaceans'): Taxon =>
    ({entity_id, name, scientific_name: `${name} sci`, species_entity_id: species ? entity_id : null, group});

const ORCA = 'SSA:0000900', HUMPBACK = 'SSA:0000901', SEAL = 'SSA:0000904', OTTER = 'SSA:0000906';
const CETACEA = 'SSA:0000934', PINNIPEDIA = 'SSA:0000938';
const BIGGS = 'SSA:0000002', RESIDENT = 'SSA:0000003';

const TAXA: Taxon[] = [
    taxon(ORCA, 'Killer whale'), taxon(HUMPBACK, 'Humpback whale'), taxon(SEAL, 'Harbour seal', true, 'pinnipeds'),
    taxon(OTTER, 'River otter', true, null),
    taxon(CETACEA, 'Whale', false), taxon(PINNIPEDIA, 'Seal or sea lion', false, 'pinnipeds'),
];

const report = (occurrence_id: string, taxon_entity_id: string | null, over: Partial<Report> = {}): Report => ({
    occurrence_id, contributor_id: 1, observed_at: '2025-06-01T18:00:00+00:00', place: 'Invented Strait',
    taxon_entity_id, ecotype_entity_id: null, photos: [], ...over,
});

const link = (ecotype: string, group_id: number, occurrence_id: string, over: object = {}) => ({
    ecotype_entity_id: ecotype, group_id, occurrence_id, is_present: true, status: 'candidate', certainty: null,
    observed_at: '2025-06-01T18:00:00+00:00', location: null, ...over,
}) as Inputs['ecotype_links'][number];

const inputs = (reports: Report[], over: Partial<Inputs> = {}): Inputs => ({
    contributors: [{id: 1, name: 'Ada Example', orcid: null}, {id: 2, name: 'Bram Invented', orcid: 'https://orcid.org/0000-0000-0000-0000'}],
    reports, taxa: TAXA, ecotype_links: [], candidates: [],
    ecotypes: [
        {entity_id: BIGGS, species_entity_id: ORCA, label: "Bigg's", common_name: "Bigg's killer whale"},
        {entity_id: RESIDENT, species_entity_id: ORCA, label: 'Resident', common_name: null},
    ],
    ...over,
});

const of = (i: Inputs, id = 1): ContributorFigures => assembleContributors(i).contributors[String(id)]!;
/** Each animal's row, with its population rows as [name or 'not given', reports, naming an individual]. */
const rows = (f: ContributorFigures) => f.animals.map(a =>
    [a.name, a.species, a.reports, a.naming_individual,
        a.populations.map(p => [p.population?.name ?? 'not given', p.reports, p.naming_individual])]);
/** The candidate that makes a report one naming an individual. */
const naming = (occurrence_id: string): Candidate => ({occurrence_id, individual_id: 7, group_kind: null, is_present: true});

describe('which animals', () => {
    test('any species has a row, a river otter too; a report identified above species has its own', () => {
        const f = of(inputs([report('a', OTTER), report('b', CETACEA), report('c', HUMPBACK), report('d', HUMPBACK)]));
        expect(rows(f)).toEqual([
            ['Humpback whale', true, 2, 0, []], ['River otter', true, 1, 0, []], ['Whale', false, 1, 0, []]]);
    });

    test('a report the register has no taxon for is still counted', () => {
        expect(rows(of(inputs([report('a', null)])))).toEqual([[null, false, 1, 0, []]]);
    });

    test('killer whales divide by population; a report of neither has a row of its own', () => {
        const f = of(inputs([
            report('a', ORCA, {ecotype_entity_id: BIGGS}), report('b', ORCA), report('c', ORCA),
        ], {ecotype_links: [link(RESIDENT, 3, 'c')]}));
        expect(rows(f)).toEqual([['Killer whale', true, 3, 0,
            [["Bigg's killer whale", 1, 0], ['Resident killer whale', 1, 0], ['not given', 1, 0]]]]);
        expect(f.reports_in_several_populations).toBe(0);
    });

    test('a claim of absence or a rejected link gives no population', () => {
        const f = of(inputs([report('a', ORCA), report('b', ORCA)], {ecotype_links: [
            link(BIGGS, 2, 'a', {is_present: false}), link(BIGGS, 2, 'b', {status: 'rejected'})]}));
        expect(rows(f)).toEqual([['Killer whale', true, 2, 0, [['not given', 2, 0]]]]);
    });

    test('a report of two populations counts once for its animal and once in each population row', () => {
        const f = of(inputs([report('a', ORCA, {ecotype_entity_id: BIGGS}), report('b', ORCA)],
            {ecotype_links: [link(RESIDENT, 3, 'a')], candidates: [naming('a')]}));
        expect(rows(f)).toEqual([['Killer whale', true, 2, 1,
            [["Bigg's killer whale", 1, 1], ['Resident killer whale', 1, 1], ['not given', 1, 0]]]]);
        expect(f.total).toBe(2);
        expect(f.reports_in_several_populations).toBe(1);
    });

    test('animals and their populations are most reported first; those giving no population last among equals', () => {
        const f = of(inputs([
            report('a', ORCA), report('b', ORCA, {ecotype_entity_id: RESIDENT}), report('c', ORCA, {ecotype_entity_id: RESIDENT}),
            report('d', ORCA, {ecotype_entity_id: BIGGS}), report('e', HUMPBACK), report('f', SEAL),
        ]));
        expect(rows(f)).toEqual([
            ['Killer whale', true, 4, 0,
                [['Resident killer whale', 2, 0], ["Bigg's killer whale", 1, 0], ['not given', 1, 0]]],
            ['Harbour seal', true, 1, 0, []], ['Humpback whale', true, 1, 0, []],
        ]);
    });

    test('the animals\' reports add up to the total', () => {
        const f = of(inputs([
            report('a', ORCA, {ecotype_entity_id: BIGGS}), report('b', ORCA), report('c', CETACEA), report('d', CETACEA),
            report('e', OTTER), report('f', null), report('g', PINNIPEDIA),
        ], {ecotype_links: [link(RESIDENT, 3, 'a'), link(BIGGS, 2, 'c')]}));
        expect(f.animals.reduce((n, a) => n + a.reports, 0)).toBe(f.total);
    });

    test('a report named only above species is an ecotype\'s by its link, within its own group of animals', () => {
        const f = of(inputs([report('a', CETACEA), report('b', PINNIPEDIA)],
            {ecotype_links: [link(BIGGS, 2, 'a'), link(BIGGS, 2, 'b')]}));
        expect(rows(f)).toEqual([
            ['Killer whale', true, 1, 0, [["Bigg's killer whale", 1, 0]]], ['Seal or sea lion', false, 1, 0, []]]);
    });
});

describe('naming an individual', () => {
    const named = (candidate: Partial<Candidate>) => of(inputs([report('a', HUMPBACK)], {candidates: [
        {occurrence_id: 'a', individual_id: null, group_kind: null, is_present: true, ...candidate}]}));
    const counts = (f: ContributorFigures) => [f.animals[0]!.naming_individual, f.pod_only_reports];

    test('an individual, or a matriline, counts', () => {
        expect(counts(named({individual_id: 7}))).toEqual([1, 0]);
        expect(counts(named({group_kind: 'matriline'}))).toEqual([1, 0]);
    });

    // A hedged code ("T65A?") is a candidate like any other: the build keeps the hedge in a
    // column of its own, which these figures don't read.
    test('a hedged code counts', () => {
        expect(counts(named({individual_id: 7, certainty: 'possible'} as Partial<Candidate>))).toEqual([1, 0]);
    });

    test('a pod alone is counted apart; a population, a code the catalogue lacks and an absence count for nothing', () => {
        expect(counts(named({group_kind: 'pod'}))).toEqual([0, 1]);
        expect(counts(named({group_kind: 'ecotype'}))).toEqual([0, 0]);
        expect(counts(named({group_kind: 'community'}))).toEqual([0, 0]);
        expect(counts(named({}))).toEqual([0, 0]);
        expect(counts(named({individual_id: 7, is_present: false}))).toEqual([0, 0]);
    });

    test('a report naming a pod and an individual is not one naming a pod only', () => {
        const f = of(inputs([report('a', ORCA)], {candidates: [
            {occurrence_id: 'a', individual_id: null, group_kind: 'pod', is_present: true},
            {occurrence_id: 'a', individual_id: 7, group_kind: null, is_present: true}]}));
        expect(counts(f)).toEqual([1, 0]);
    });
});

describe('where and when', () => {
    test('a sighting with no water region is counted as such, so the counts add up', () => {
        const f = of(inputs([report('a', SEAL), report('b', SEAL, {place: null}), report('c', SEAL, {place: 'Made-up Pass'}),
            report('d', SEAL)]));
        expect(f.regions).toEqual([{name: 'Invented Strait', reports: 2}, {name: 'Made-up Pass', reports: 1}]);
        expect(f.no_region_reports).toBe(1);
    });

    test('the year is Washington\'s: 07:00 UTC on 1 January is still the year before', () => {
        const f = of(inputs([
            report('a', SEAL, {observed_at: '2026-01-01T07:00:00+00:00'}),
            report('b', SEAL, {observed_at: '2026-01-01T08:00:00+00:00'}),
            report('c', SEAL, {observed_at: '2024-03-01T20:00:00+00:00'}),
        ]));
        expect(f.years).toEqual([{year: 2024, reports: 1}, {year: 2025, reports: 1}, {year: 2026, reports: 1}]);
        expect(f.first_year).toBe(2024);
        expect(f.total).toBe(3);
    });

    test('each contributor has their own figures, name and ORCID; one with no sighting has none', () => {
        const all = assembleContributors(inputs([report('a', SEAL), report('b', OTTER, {contributor_id: 2})]));
        expect(Object.keys(all.contributors)).toEqual(['1', '2']);
        expect(all.contributors['2']).toMatchObject({name: 'Bram Invented', orcid: 'https://orcid.org/0000-0000-0000-0000', total: 1});
        expect(Object.keys(assembleContributors(inputs([report('a', SEAL)])).contributors)).toEqual(['1']);
    });
});

describe('photos', () => {
    const LICENSES = ['none', 'cc0', 'cc-by', 'cc-by-nc', 'cc-by-nc-sa', 'cc-by-nc-nd', 'cc-by-nd', 'cc-by-sa'];

    test('every licence code is kept, newest sighting first, in the sighting\'s own order', () => {
        const f = of(inputs([
            report('old', SEAL, {observed_at: '2024-05-01T18:00:00+00:00', photos: [{src: 'old.jpg', license: 'none'}]}),
            report('new', ORCA, {ecotype_entity_id: BIGGS,
                photos: LICENSES.map(license => ({src: `${license}.jpg`, license}))}),
        ]));
        expect(f.photos.map(p => p.license)).toEqual([...LICENSES, 'none']);
        expect(f.photos[0]).toEqual({
            src: 'none.jpg', license: 'none', occurrence_id: 'new', year: 2025,
            animal: {entity_id: ORCA, name: 'Killer whale', scientific_name: 'Killer whale sci', species: true},
            populations: [{entity_id: BIGGS, name: "Bigg's killer whale"}], population_not_given: false,
        });
        expect(f.photos.at(-1)).toMatchObject({src: 'old.jpg', year: 2024, populations: [], population_not_given: false});
    });
});

test('the order of the rows does not change the output\'s bytes', () => {
    const reports = [
        report('a', ORCA, {ecotype_entity_id: BIGGS, photos: [{src: '1.jpg', license: 'cc0'}, {src: '2.jpg', license: 'none'}]}),
        report('b', ORCA, {contributor_id: 2, place: null}),
        report('c', HUMPBACK, {place: 'Made-up Pass', observed_at: '2023-01-02T00:00:00+00:00'}),
        report('d', CETACEA, {photos: [{src: '3.jpg', license: 'cc-by'}]}),
        report('e', OTTER, {contributor_id: 2}),
    ];
    const i = inputs(reports, {
        ecotype_links: [link(RESIDENT, 3, 'a'), link(BIGGS, 2, 'd'), link(RESIDENT, 3, 'b')],
        candidates: [{occurrence_id: 'a', individual_id: 7, group_kind: null, is_present: true},
            {occurrence_id: 'c', individual_id: null, group_kind: 'pod', is_present: true}],
    });
    const reversed = Object.fromEntries(Object.entries(i).map(([k, v]) => [k, [...v].reverse()])) as Inputs;
    expect(JSON.stringify(assembleContributors(reversed))).toBe(JSON.stringify(assembleContributors(i)));
});

// The graph gives the script a path under READ_PATH_PRIVATE_DIR (stelis/salishsea-test.rkt),
// so on the machine the file is private only while that directory is outside the export.
test('on the Fly machine the private directory is not under the export directory', async () => {
    const toml = await readFile(new URL('../../fly.toml', import.meta.url), 'utf8');
    const dockerfile = await readFile(new URL('../../fly/Dockerfile', import.meta.url), 'utf8');
    const privateDir = toml.match(/^\s*READ_PATH_PRIVATE_DIR = "([^"]+)"/m)?.[1];
    const exportDir = dockerfile.match(/READ_PATH_EXPORT_DIR=(\S+)/)?.[1];
    expect(privateDir).toBe('/data/private');
    expect(exportDir).toBeDefined();
    expect(`${privateDir}/`.startsWith(`${exportDir}/`)).toBe(false);
});
