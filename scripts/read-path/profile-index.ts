/**
 * Where every profile lives, for what finds the pages rather than renders them
 * (decision 057, step 5).
 *
 *   EXPORT_DIR=… node scripts/read-path/profile-index.ts <snapshot.duckdb> <dist>
 *
 * Writes four files into $EXPORT_DIR:
 *
 * - redirects.json: each profile kind's designations, folded, mapped to the canonical
 *   address. A legacy or typed link (/individuals/T65A, /matrilines/T065As) is
 *   redirected from this by scripts/read-path/redirect.ts, with no database lookup:
 *   the same answers the Lambda@Edge function gave by asking PostgREST, before the move to Fly.
 * - sitemap.xml: the site's own pages, as Vite writes them into <dist>/sitemap.xml,
 *   and after them every published profile.
 * - catalog-codes.json: the rows the map's sighting cards link designations from
 *   (src/individual-links.ts), so a sighting that mentions T065A links to her page. Each
 *   individual's and matriline's row also names the topmost matriline above it, which is
 *   what the map's labels roll the identifiers of a segment up to (decision 029).
 * - animal-names.json: every register name the map shows for an entity (the build's
 *   animal_names), keyed by entity (src/catalog.ts's AnimalName), so the report form's
 *   species menu reads it without a database (decision 065).
 *
 * Only subjects the profile build writes a page for are listed (profiles.ts's
 * filters: an animal or a group with a register identifier, every haul-out site), so
 * neither file points at a page that isn't there.
 */

import { readFile, writeFile, rename } from 'node:fs/promises';
import * as path from 'node:path';

import { groupChain, hauloutPath, individualPath, isPopulation, matrilinePath, podPath, populationPath, type AnimalName, type SocialGroup } from '../../src/catalog.ts';
import { designationKey, type Redirects } from './redirect-keys.ts';
import { SITE_ORIGIN } from './profile-document.ts';
import { readSnapshot, type Doc, type Tables } from './snapshot-tables.ts';
import type { CatalogCodeRows } from '../../src/individual-links.ts';

const TABLES = ['individuals', 'designations', 'social_groups', 'group_parents', 'matriline_members', 'haulouts', 'animal_names'] as const;
type IndexTables = Pick<Tables, 'individuals' | 'designations' | 'social_groups' | 'haulouts'>;
// What the catalogue codes add: the groups' parents and each animal's matrilines.
type CodeTables = IndexTables & Pick<Tables, 'group_parents' | 'matriline_members'>;

export { designationKey, matrilineKey, type Redirects } from './redirect-keys.ts';

const byId = (a: Doc, b: Doc) => a['id'] - b['id'];

// The canonical paths, from the columns each needs.
const individualAt = (i: Doc) => individualPath({entity_id: i['entity_id'], primary_designation: i['primary_designation']});
const matrilineAt = (g: Doc) => matrilinePath({entity_id: g['entity_id'], designation: g['designation']});
const populationAt = (g: Doc) => populationPath({entity_id: g['entity_id'], designation: g['designation']});
const podAt = (g: Doc) => podPath({entity_id: g['entity_id'], designation: g['designation']});
const hauloutAt = (h: Doc) => hauloutPath({id: h['id'], name: h['name']});

/**
 * Which designation row wins when two animals' codes fold alike: the animal the code
 * is primary for, then the one it is current for, then the lower individual id, then
 * the lower row id — never row order. Most preferred first.
 */
function byPrecedence(a: Doc, b: Doc): number {
    const rank = (d: Doc) => [d['is_primary'] ? 0 : 1, d['status'] === 'current' ? 0 : 1, d['individual_id'], d['id']];
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3];
}

export function buildRedirects(t: IndexTables): Redirects {
    const individuals = new Map(t.individuals.filter(i => i['entity_id']).map(i => [i['id'], i]));
    // Every code an animal has carried, current or not: a link made with a superseded
    // code still names the animal. Should two animals ever share a folded code, the
    // one it is primary for wins, then the current one, then the lower id — never row
    // order.
    const ranked = [...t.designations].sort(byPrecedence);
    const out: Redirects = {individuals: {}, matrilines: {}, populations: {}, pods: {}};
    for (const d of ranked) {
        const individual = individuals.get(d['individual_id']);
        const key = designationKey(d['code']);
        if (individual && !Object.hasOwn(out.individuals, key))
            out.individuals[key] = individualAt(individual);
    }
    for (const g of [...t.social_groups].filter(g => g['entity_id']).sort(byId)) {
        const into = g['kind'] === 'matriline' ? out.matrilines : isPopulation({kind: g['kind']}) ? out.populations
            : g['kind'] === 'pod' ? out.pods! : null;
        const key = designationKey(g['designation']);
        if (into && !Object.hasOwn(into, key))
            into[key] = g['kind'] === 'matriline' ? matrilineAt(g) : g['kind'] === 'pod' ? podAt(g) : populationAt(g);
    }
    // Every published page by its bare identifier: the canonical path's first two segments.
    // Only where a slug follows, or the bare path would redirect to itself.
    const ids: Record<string, string> = {};
    for (const path of profilePaths(t)) {
        const segments = path.split('/');
        if (segments.length > 3 && segments[3]) ids[segments.slice(1, 3).join('/')] = path;
    }
    out.ids = ids;
    return out;
}

/** Every entity's names, by entity id, in the columns fetchAnimalNames reads. */
export function buildAnimalNames(t: Pick<Tables, 'animal_names'>): AnimalName[] {
    return t.animal_names
        .filter(n => n['entity_id'])
        .sort((a, b) => (a['entity_id'] < b['entity_id'] ? -1 : a['entity_id'] > b['entity_id'] ? 1 : 0))
        .map(n => ({
            entity_id: n['entity_id'], common_name: n['common_name'] ?? null, taxon_entity_id: n['taxon_entity_id'] ?? null,
            taxon_common_name: n['taxon_common_name'] ?? null, inaturalist_scientific_name: n['inaturalist_scientific_name'] ?? null,
            species_id: n['species_id'] ?? null,
        }));
}

/**
 * What src/individual-links.ts builds its lookup from (catalog-codes.json): every
 * designation with the individual carrying it, and the matriline and ecotype
 * designations. Every row, as the Supabase query this replaced had no filter.
 *
 * The lookup built from these keeps the LAST row for a folded code, so where two
 * subjects' designations fold alike the rows run so that the last is the one the
 * redirects choose: subjects without a published page first (the redirects never
 * pick those), then published ones from least preferred to most — for animals the
 * redirects' own precedence reversed, for groups the highest id first.
 */
export function buildCatalogCodes(t: CodeTables): CatalogCodeRows {
    const individuals = new Map(t.individuals.map(i => [i['id'], i]));
    // The topmost matriline above a group, itself included, by the same ancestry the pages use
    // (groupChain over group_parents): the last matriline on the way up to its pod or population.
    const parentOf = new Map(t.group_parents.map(p => [p['group_id'], p['parent_group_id']]));
    const groups = new Map(t.social_groups.map(g => [g['id'], {...g, parent_group_id: parentOf.get(g['id']) ?? null} as SocialGroup]));
    const topOf = (groupId: number | undefined) =>
        groupId === undefined ? undefined : groupChain(groupId, groups).filter(g => g.kind === 'matriline').at(-1)?.designation;
    const innermost = new Map(t.matriline_members.map(m => [m['individual_id'], m['innermost_group_id']]));
    const published = (d: Doc) => individuals.get(d['individual_id'])?.['entity_id'] ? 1 : 0;
    return {
        designations: [...t.designations]
            .sort((a, b) => published(a) - published(b) || byPrecedence(b, a))
            .map(d => {
                const i = individuals.get(d['individual_id']);
                const matriline = topOf(innermost.get(d['individual_id']));
                return {code: d['code'], individual: i ? {entity_id: i['entity_id'], primary_designation: i['primary_designation']} : null,
                    ...(matriline && {matriline})};
            }),
        groups: [...t.social_groups]
            .filter(g => g['kind'] === 'matriline' || g['kind'] === 'pod' || isPopulation({kind: g['kind']}))
            .sort((a, b) => (a['entity_id'] ? 1 : 0) - (b['entity_id'] ? 1 : 0) || b['id'] - a['id'])
            .map(g => {
                const matriline = g['kind'] === 'matriline' ? topOf(g['id']) : undefined;
                return {kind: g['kind'], designation: g['designation'], entity_id: g['entity_id'], ...(matriline && {matriline})};
            }),
    };
}

/**
 * Every published profile's canonical path, in a fixed order.
 * Organisation pages are left out: they are shown to people before the site links to them.
 */
export function profilePaths(t: IndexTables): string[] {
    const individuals = t.individuals.filter(i => i['entity_id']).sort(byId).map(individualAt);
    const groups = t.social_groups.filter(g => g['entity_id']).sort(byId);
    const matrilines = groups.filter(g => g['kind'] === 'matriline').map(matrilineAt);
    const populations = groups.filter(g => isPopulation({kind: g['kind']})).map(populationAt);
    const pods = groups.filter(g => g['kind'] === 'pod').map(podAt);
    const haulouts = [...t.haulouts].sort(byId).map(hauloutAt);
    return [...populations, ...pods, ...matrilines, ...individuals, ...haulouts];
}

function escapeXml(s: string): string {
    return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * Vite's sitemap with the profiles after its own entries. A profile carries no
 * <lastmod>: the build knows when it last rendered a page, not when the page last
 * changed, and a date that moves every hour says nothing.
 */
export function buildSitemap(viteSitemap: string, paths: string[]): string {
    const close = '</urlset>';
    const at = viteSitemap.lastIndexOf(close);
    if (at < 0 || viteSitemap.indexOf(close) !== at)
        throw new Error('dist/sitemap.xml: expected exactly one </urlset>');
    const urls = paths.map(p => `  <url>\n    <loc>${escapeXml(SITE_ORIGIN + p)}</loc>\n    <changefreq>weekly</changefreq>\n  </url>\n`).join('');
    return viteSitemap.slice(0, at) + urls + viteSitemap.slice(at);
}

/** Written beside and renamed over, so a reader never sees half a file. */
async function writeAtomically(file: string, content: string): Promise<void> {
    const tmp = `${file}.tmp`;
    await writeFile(tmp, content);
    await rename(tmp, file);
}

export async function main(): Promise<void> {
    const [snapshot, dist] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || !dist || !exportDir) {
        console.error('usage: EXPORT_DIR=… profile-index.ts <snapshot.duckdb> <dist>');
        process.exit(2);
    }
    const tables = await readSnapshot(snapshot, s => s.tables(TABLES));
    const redirects = buildRedirects(tables);
    const paths = profilePaths(tables);
    const sitemap = buildSitemap(await readFile(path.join(dist, 'sitemap.xml'), 'utf8'), paths);
    await writeAtomically(path.join(exportDir, 'redirects.json'), JSON.stringify(redirects));
    await writeAtomically(path.join(exportDir, 'sitemap.xml'), sitemap);
    await writeAtomically(path.join(exportDir, 'catalog-codes.json'), JSON.stringify(buildCatalogCodes(tables)));
    await writeAtomically(path.join(exportDir, 'animal-names.json'), JSON.stringify(buildAnimalNames(tables)));
    const counts = Object.entries(redirects).map(([k, v]) => `${Object.keys(v).length} ${k}`).join(', ');
    console.log(`redirects.json: ${counts}; sitemap.xml: ${paths.length} profiles`);
}

if (import.meta.main) {
    await main();
}
