/**
 * The organisation pages (decision 153): which of the download's rows a page counts, what it
 * shows, and that nothing on the site links to it yet.
 */

import { DuckDBInstance } from '@duckdb/node-api';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';

import {
    assembleOrganization, DATASET_PREFIX, DOWNLOAD, LISTED_FROM, readOrganizationFiles, renderOrganizationPage,
    writeOrganizations, type DownloadRow,
} from './organizations.ts';
import { roundedCount, type OrganizationFile } from '../../src/organization-profile.ts';
import { sqlString } from './duckdb-budget.ts';

const root = new URL('../../', import.meta.url).pathname;

// profile.html's shape: the tags the prerender replaces, and the placeholder element.
const SHELL = `<!DOCTYPE html><html><head><title>x</title><meta name="description" content="x">
<meta property="og:type" content="profile"><meta property="og:title" content="x"><meta property="og:description" content="x">
</head><body><profile-page></profile-page></body></html>`;

const file: OrganizationFile = {
    id: 1, name: 'Orca Network', slug: 'orca-network', summary: 'About them.',
    logo: {file: '/logos/orca-network.png', width: 384, height: 266, source: 'https://example.org/logo.png'},
    about: 'Who they are.', links: [{text: 'their site', url: 'https://example.org/'}],
    programs: [{name: 'A program', url: 'https://example.org/a', text: 'Call [1-800](tel:+1800), or [read](https://example.org/b).'}],
    reporting: 'How reports reach us.', staff: ['Sam Staff'],
};
const organization = {id: 1, name: 'Orca Network', collections: ['Orca Network']};
const corrections = {spellings: {'Pat Persom': 'Pat Person'}, notPeople: ['WSF']};

const rows = (recordedBy: string | null, n: number, extra: Partial<DownloadRow> = {}): DownloadRow[] =>
    Array.from({length: n}, () => ({datasetName: `${DATASET_PREFIX}Orca Network`, recordedBy, eventDate: '2024-06-01T12:00:00Z', ...extra}));

const sample = () => [
    ...rows('Sam Staff', LISTED_FROM),
    ...rows('Pat Person', LISTED_FROM - 1), ...rows('Pat Persom', 1),
    ...rows('WSF', 2 * LISTED_FROM),
    ...rows('Seldom Seen', 3),
    // still 2020 on Washington's clock
    ...rows(null, 1, {eventDate: '2021-01-01T02:00:00Z'}),
    ...rows('Elsewhere', LISTED_FROM, {datasetName: `${DATASET_PREFIX}Cascadia`, eventDate: '2001-01-01T12:00:00Z'}),
];

describe('an organisation page', () => {
    const data = assembleOrganization(file, organization, sample(), corrections);

    test("counts its own collections' reports, and the people on them", () => {
        expect(data).toMatchObject({
            reports: 4 * LISTED_FROM + 4, sinceYear: 2020, others: 1,
            listed: [{name: 'Pat Person', staff: false}, {name: 'Sam Staff', staff: true}],
        });
    });

    test('shows the names without counts, the staff marked, and the rest in one sentence', () => {
        const html = renderOrganizationPage(SHELL, data);
        expect(html).toContain('<title>Orca Network · SalishSea.io</title>');
        expect(html).toContain('<link rel="canonical" href="https://salishsea.io/organizations/orca-network">');
        expect(html).toContain('404 reports have reached SalishSea.io since 2020.');
        expect(html).toContain('These are the ones credited on 100 or more, in alphabetical order.');
        expect(html).toContain('<li>Pat Person</li>');
        expect(html).toMatch(/<li>Sam Staff<span class="mark" aria-hidden="true">\*<\/span><span class="sr-only">, Orca Network staff<\/span><\/li>/);
        expect(html).toContain('An asterisk marks someone on Orca Network’s staff.');
        expect(html).toContain('1 more person is credited on fewer than 100 reports.');
        expect(html).not.toContain('WSF');
        // Lit's server renderer leaves a bogus tag where a template holds only bindings.
        expect(html).not.toContain('<?>');
        expect(html).not.toContain('Seldom Seen');
        // A link that leaves the site opens a new tab; a telephone number doesn't.
        expect(html).toContain('<a href="https://example.org/b" target="_blank" rel="noopener noreferrer">read</a>');
        expect(html).toContain('<a href="tel:+1800">1-800</a>');
    });

    test('says "each" of several people, after the list', () => {
        const html = renderOrganizationPage(SHELL, {...data, others: 12});
        expect(html).toContain('12 more people are credited on fewer than 100 reports each.');
    });

    test.each([
        [1, '1 person is credited on these reports.'],
        [3128, 'Thousands of people are credited on these reports.'],
        [40, '40 people are credited on these reports.'],
    ])('says once who is credited when nobody is listed: %i', (others, opening) => {
        const html = renderOrganizationPage(SHELL, {...data, listed: [], others});
        expect(html).toContain(`<p>${opening}</p>`);
        expect(html).toContain('<p class="rest">Nobody is credited on 100 reports or more.</p>');
        expect(html).not.toContain(' more person');
        expect(html).not.toContain(' more people');
    });

    test('has no key when nobody listed is on the staff', () => {
        const html = renderOrganizationPage(SHELL, assembleOrganization({...file, staff: []}, organization, sample(), corrections));
        expect(html).not.toContain('asterisk');
    });

    test('fails the build rather than publish a page for names that no longer match', () => {
        expect(() => assembleOrganization({...file, name: 'Orca Net'}, organization, sample(), corrections)).toThrow(/organizations.tsv/);
        expect(() => assembleOrganization(file, {...organization, collections: ['Renamed']}, sample(), corrections)).toThrow(/no report/);
    });

    test('rounds a large count to two figures', () => {
        expect([12, 99, 104, 3040, 3128].map(roundedCount)).toEqual(['12', '99', '100', '3,000', '3,100']);
    });

    test("finds the collection's name where the archive writes it", () => {
        expect(readFileSync(path.join(root, 'scripts/read-path/derive/dwc.sql'), 'utf8')).toContain(`'${DATASET_PREFIX}' ||`);
    });
});

describe('the checked-in organisation files', () => {
    test('each names its logo in public/, and says where the logo came from', async () => {
        const files = await readOrganizationFiles();
        expect(files.map(f => f.slug)).toContain('orca-network');
        for (const f of files) {
            expect(existsSync(path.join(root, 'public', f.logo.file)), f.logo.file).toBe(true);
            expect(f.logo.source).toMatch(/^https:\/\//);
        }
    });
});

describe('writing the pages', () => {
    let dir = '';
    afterEach(async () => { if (dir) await rm(dir, {recursive: true, force: true}); });

    test.each(['missing', 'empty'])('clears the old pages, reading nothing else, when the directory is %s', async state => {
        dir = await mkdtemp(path.join(tmpdir(), 'organizations-'));
        const content = path.join(dir, 'content');
        if (state === 'empty') await mkdir(content);
        const out = path.join(dir, 'profiles', 'organizations');
        await mkdir(out, {recursive: true});
        await writeFile(path.join(out, 'gone.html'), 'an old page');
        // no dist/ and no download: neither is read
        expect(await writeOrganizations(dir, path.join(dir, 'dist'), pathToFileURL(`${content}/`))).toEqual({pages: 0});
        expect(await readdir(out)).toEqual([]);
    });

    test("reads the download's Parquet copy and the reference tables", async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'organizations-'));
        const dist = path.join(dir, 'dist');
        await mkdir(path.join(dist, '.vite'), {recursive: true});
        await writeFile(path.join(dist, 'profile.html'), SHELL);
        await writeFile(path.join(dist, '.vite', 'manifest.json'), JSON.stringify({'src/site-search.ts': {file: 'assets/s.js'}}));
        await mkdir(path.join(dir, 'dwca'));
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        await conn.run(`COPY (SELECT ${sqlString(`${DATASET_PREFIX}Orca Network`)} AS "datasetName", 'A Person' AS "recordedBy",
            '2023-05-05T12:00:00Z' AS "eventDate") TO ${sqlString(path.join(dir, DOWNLOAD))} (FORMAT parquet)`);
        conn.closeSync();
        db.closeSync();

        expect(await writeOrganizations(dir, dist)).toEqual({pages: 1});
        const out = path.join(dir, 'profiles', 'organizations');
        expect(await readdir(out)).toEqual(['orca-network.html']);
        expect(readFileSync(path.join(out, 'orca-network.html'), 'utf8')).toContain('1 report has reached SalishSea.io since 2023.');
    });
});

// Peter wants to show the organisation page to people before the site links to it, and links
// to contributors' pages are their own work (salish-i1a.4.3), so no page, card, menu, sitemap
// or search index links to either yet. Take out each half of this test when its links go in.
describe('nothing on the site links to an organisation page or a contributor page', () => {
    const sources = [
        ...readdirSync(root).filter(f => f.endsWith('.html')),
        ...['src', 'scripts/read-path'].flatMap(d => readdirSync(path.join(root, d))
            .filter(f => /\.ts$/.test(f) && !f.endsWith('.test.ts') && !f.startsWith('organization'))
            .map(f => `${d}/${f}`)),
        'vite.config.js',
    ];
    // The contributor page's own modules name their own addresses, and the API's address for a
    // page is not a link to one.
    const own = ['src/contributor-page.ts', 'src/contributor-profile.ts'];

    test.each(sources.filter(s => !own.includes(s)))('%s names no contributor page', source => {
        const text = readFileSync(path.join(root, source), 'utf8')
            .replaceAll(/\/api\/contributors\/|scripts\/read-path\/contributor-figures|api\/contributor-page/g, '');
        expect(text).not.toMatch(/contributorPath|["'`(=]\/contributors\b|salishsea\.io\/contributors/);
    });

    // And none takes in the page's own modules, which is how one would come by its address.
    test.each(sources.filter(s => !own.includes(s)))('%s imports neither contributor page module', source => {
        expect(readFileSync(path.join(root, source), 'utf8'))
            .not.toMatch(/(from|import) '(\.\/|(\.\.\/)+src\/)contributor-(page|profile)\.ts'/);
    });

    test.each(sources)('%s names no organisation page', source => {
        const text = readFileSync(path.join(root, source), 'utf8');
        // Addresses an organisation page as a link or a sitemap entry would.
        expect(text).not.toMatch(/organizationPath|["'`(]\/organizations\/|salishsea\.io\/organizations/);
    });
});
