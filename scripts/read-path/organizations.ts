/**
 * The organisation pages, prerendered (decision 153).
 *
 *   EXPORT_DIR=… node scripts/read-path/organizations.ts <dist>
 *
 * An organisation has a page when data/organizations/ holds a file of its content.
 * Writes $EXPORT_DIR/profiles/organizations/<slug>.html into dist/profile.html, the shell
 * every profile page is written into.
 *
 * The figures and names come from the Darwin Core archive the build has just written
 * ($EXPORT_DIR/dwca/, its Parquet copy), so the page and the data download agree: the
 * reports are the download's rows for the organisation's collections, and the people are
 * their `recordedBy`, with the corrections in data/credit-corrections.json applied.
 *
 * Nothing on the site links to these pages yet, so that they can be shown to people
 * first: they are in neither the sitemap (profile-index.ts) nor the search index.
 */

import { DuckDBInstance } from '@duckdb/node-api';
import { readdir, readFile } from 'node:fs/promises';
import * as path from 'node:path';

import { observedDate } from '../../src/constants.ts';
import {
    organizationPreview, organizationStyles, renderOrganizationProfile,
    type OrganizationFile, type OrganizationPageData,
} from '../../src/organization-profile.ts';
import { profileStyles, renderProfileFrame } from '../../src/profile-shared.ts';
import { countCredits, nameKey, type Corrections } from './credits.ts';
import { budget, sqlString } from './duckdb-budget.ts';
import { islandFromManifest, renderDocument, SEARCH_ISLAND, type Island } from './profile-document.ts';
import { readFile as readReference, REFERENCE } from './reference.ts';
import { recoverDir, replaceDir } from './replace-dir.ts';

export const ORGANIZATIONS_DIR = new URL('../../data/organizations/', import.meta.url);
export const CORRECTIONS_FILE = new URL('../../data/credit-corrections.json', import.meta.url);
/** The data download's Parquet copy, under the export directory (dwca.ts writes it). */
export const DOWNLOAD = path.join('dwca', 'salishsea-occurrences-v1.parquet');

/** How many reports put a person's name on the page (decision 153). */
export const LISTED_FROM = 100;

/** What the archive's `datasetName` puts before a collection's name (derive/dwc.sql). */
export const DATASET_PREFIX = 'SalishSea.io — ';

export type DownloadRow = {datasetName: string, recordedBy: string | null, eventDate: string};

/** An organisation as the reference tables hold it, with its collections' names. */
export type Organization = {id: number, name: string, collections: string[]};

export async function readOrganizationFiles(dir: URL = ORGANIZATIONS_DIR): Promise<OrganizationFile[]> {
    // Git keeps no empty directory, so removing the last organisation's file removes it.
    const entries = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
    });
    const names = entries.filter(f => f.endsWith('.json')).sort();
    const files = await Promise.all(names.map(async f => JSON.parse(await readFile(new URL(f, dir), 'utf8')) as OrganizationFile));
    for (const [i, file] of files.entries()) {
        if (!/^[a-z0-9-]+$/.test(file.slug) || `${file.slug}.json` !== names[i])
            throw new Error(`data/organizations/${names[i]}: its slug, ${file.slug}, is not the file's name`);
    }
    return files;
}

/** One organisation's page data, from the download's rows. */
export function assembleOrganization(
    file: OrganizationFile, organization: Organization, rows: DownloadRow[], corrections: Corrections,
): OrganizationPageData {
    if (file.name !== organization.name)
        throw new Error(`data/organizations/${file.slug}.json names organisation ${file.id} ${file.name}; organizations.tsv names it ${organization.name}`);
    const datasets = new Set(organization.collections.map(c => DATASET_PREFIX + c));
    const own = rows.filter(r => datasets.has(r.datasetName));
    // A page saying nobody has reported would mean the names no longer match, not that.
    if (own.length === 0) throw new Error(`organizations: the download holds no report of ${organization.name}'s collections`);
    const earliest = own.reduce((a, r) => (r.eventDate < a ? r.eventDate : a), own[0]!.eventDate);
    const {listed, others} = countCredits(own.map(r => r.recordedBy), corrections, LISTED_FROM);
    const staff = new Set(file.staff.map(nameKey));
    return {
        organization: file,
        reports: own.length,
        sinceYear: observedDate(earliest).year,
        listed: listed.map(name => ({name, staff: staff.has(nameKey(name))})),
        others,
        threshold: LISTED_FROM,
    };
}

export function renderOrganizationPage(shell: string, data: OrganizationPageData, islands: Island[] = []): string {
    return renderDocument(shell, 'organization-page', [profileStyles, organizationStyles],
        {...organizationPreview(data), type: 'website'}, renderProfileFrame(renderOrganizationProfile(data)), islands);
}

/** The organisations the files name, and the download's rows, read with DuckDB. */
async function readInputs(exportDir: string, ids: number[]): Promise<{organizations: Map<number, Organization>, rows: DownloadRow[]}> {
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    try {
        // Three columns of one small Parquet file: 64MB is DuckDB's floor with room to spare.
        await budget(conn, path.join(exportDir, 'organizations'), '64MB');
        const read = async (sql: string) => (await conn.runAndReadAll(sql)).getRowObjectsJson();
        const table = (name: string) => readReference(REFERENCE.find(r => r.table === name)!);
        const organizations = new Map<number, Organization>();
        for (const row of await read(`
            SELECT o.id, o.name, list(c.name ORDER BY c.id) AS collections
              FROM ${table('public.organizations')} o
              JOIN ${table('public.collections')} c ON c.organization_id = o.id
             WHERE o.id IN (${ids.map(Number).join(', ')})
             GROUP BY o.id, o.name`))
            organizations.set(Number(row['id']), {id: Number(row['id']), name: row['name'] as string, collections: row['collections'] as string[]});
        const rows = await read(`SELECT "datasetName", "recordedBy", CAST("eventDate" AS VARCHAR) AS "eventDate"
                                   FROM read_parquet(${sqlString(path.join(exportDir, DOWNLOAD))})`) as DownloadRow[];
        return {organizations, rows};
    } finally {
        conn.closeSync();
        db.closeSync();
    }
}

export async function writeOrganizations(
    exportDir: string, dist: string, dir: URL = ORGANIZATIONS_DIR,
): Promise<{pages: number}> {
    const outDir = path.join(exportDir, 'profiles', 'organizations');
    await recoverDir(outDir);
    const files = await readOrganizationFiles(dir);
    // No organisation, so nothing to read: clear the pages an earlier build wrote.
    if (files.length === 0) {
        await replaceDir(outDir, []);
        return {pages: 0};
    }
    const corrections = JSON.parse(await readFile(CORRECTIONS_FILE, 'utf8')) as Corrections;
    const shell = await readFile(path.join(dist, 'profile.html'), 'utf8');
    const manifest = JSON.parse(await readFile(path.join(dist, '.vite', 'manifest.json'), 'utf8'));
    const islands = [islandFromManifest(manifest, SEARCH_ISLAND, 'site-search')];
    const {organizations, rows} = await readInputs(exportDir, files.map(f => f.id));
    const pages = files.map((file): [string, string] => {
        const organization = organizations.get(file.id);
        if (!organization) throw new Error(`data/organizations/${file.slug}.json: no organisation ${file.id} with a collection`);
        return [`${file.slug}.html`, renderOrganizationPage(shell, assembleOrganization(file, organization, rows, corrections), islands)];
    });
    await replaceDir(outDir, pages);
    return {pages: pages.length};
}

export async function main(): Promise<void> {
    const [dist] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!dist || !exportDir) {
        console.error('usage: EXPORT_DIR=… organizations.ts <dist>');
        process.exit(2);
    }
    const {pages} = await writeOrganizations(exportDir, dist);
    console.log(`profiles/organizations/: ${pages} page${pages === 1 ? '' : 's'}`);
}

if (import.meta.main) {
    await main();
}
