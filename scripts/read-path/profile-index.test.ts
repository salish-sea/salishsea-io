/**
 * The profile index: what redirects a designation path, and what the sitemap lists.
 */

import { describe, expect, test } from 'vitest';

import { buildAnimalNames, buildCatalogCodes, buildRedirects, buildSitemap, profilePaths } from './profile-index.ts';
import { redirectFor } from './redirect.ts';
import { matrilineCodes, namedAnimals, podCodes, setCatalogCodes, topMatrilineOf } from '../../src/individual-links.ts';
import { individualPath, matrilinePath } from '../../src/catalog.ts';

const animal = (id: number, entityId: string | null, designation: string) =>
    ({id, entity_id: entityId, primary_designation: designation});
const code = (id: number, individualId: number, c: string, extra: Record<string, unknown> = {}) =>
    ({id, individual_id: individualId, code: c, is_primary: false, status: 'current', ...extra});

function tables() {
    return {
        individuals: [animal(2, 'SSA:0010002', 'T065A2'), animal(1, 'SSA:0010193', 'T065A'), animal(3, null, 'X1')],
        designations: [
            code(10, 1, 'T065A', {is_primary: true}),
            code(11, 1, 'AM25'),
            code(12, 2, 'T065A2', {is_primary: true}),
            code(13, 3, 'X1', {is_primary: true}),
            // A superseded code another animal now holds: the one it's primary for wins.
            code(14, 1, 'T65A2', {status: 'superseded'}),
        ],
        social_groups: [
            {id: 200, kind: 'ecotype', entity_id: 'SSA:0000002', designation: 'Biggs'},
            {id: 100, kind: 'matriline', entity_id: 'SSA:0002163', designation: 'T065A'},
            {id: 101, kind: 'matriline', entity_id: null, designation: 'T065A2'},
            {id: 10000020, kind: 'pod', entity_id: 'SSA:0000020', designation: 'J'},
        ],
        // T065A2 is a matriline inside T065A, which sits in the Biggs ecotype. T065A is a member of
        // T065A only; T065A2 (the animal) is of both, its innermost being T065A2.
        group_parents: [{group_id: 100, parent_group_id: 200}, {group_id: 101, parent_group_id: 100}],
        matriline_members: [{group_id: 100, individual_id: 1, innermost_group_id: 100},
            {group_id: 100, individual_id: 2, innermost_group_id: 101}, {group_id: 101, individual_id: 2, innermost_group_id: 101}],
        haulouts: [{id: 510, name: 'Race Rocks'}, {id: 12, name: 'Protection Island'}],
    };
}

describe('buildRedirects', () => {
    const redirects = () => buildRedirects(tables());

    test('every code an animal has carried, folded, to its canonical page', () => {
        expect(redirects().individuals).toEqual({
            't65a': '/individuals/0010193/T065A',
            'am25': '/individuals/0010193/T065A',
            't65a2': '/individuals/0010002/T065A2',
        });
    });

    test('groups by their designation; none for a subject without a page', () => {
        expect(redirects().matrilines).toEqual({'t65a': '/matrilines/0002163/T065As'});
        expect(redirects().populations).toEqual({'biggs': '/populations/0000002/Biggs'});
        expect(redirects().pods).toEqual({'j': '/pods/0000020/J-pod'});
    });

    test('every published page by its bare identifier, to its slugged address', () => {
        expect(redirects().ids).toEqual({
            'populations/0000002': '/populations/0000002/Biggs',
            'pods/0000020': '/pods/0000020/J-pod',
            'matrilines/0002163': '/matrilines/0002163/T065As',
            'individuals/0010002': '/individuals/0010002/T065A2',
            'individuals/0010193': '/individuals/0010193/T065A',
            'haulouts/12': '/haulouts/12/Protection-Island',
            'haulouts/510': '/haulouts/510/Race-Rocks',
        });
    });

    test('depends on the data alone: shuffled rows give the same map', () => {
        const t = tables();
        for (const rows of Object.values(t)) rows.reverse();
        expect(JSON.stringify(buildRedirects(t))).toBe(JSON.stringify(redirects()));
    });
});

describe('redirectFor', () => {
    const redirects = buildRedirects(tables());

    test.each([
        ['/individuals/T065A', '/individuals/0010193/T065A'],
        ['/individuals/t65a/', '/individuals/0010193/T065A'],
        ['/individuals/AM25', '/individuals/0010193/T065A'],
        ['/individuals/T65A?d=2026-01-01&o=x', '/individuals/0010193/T065A?d=2026-01-01&o=x'],
        ['/matrilines/T065As', '/matrilines/0002163/T065As'],
        ['/matrilines/t65a', '/matrilines/0002163/T065As'],
        ['/populations/Bigg%E2%80%99s', '/populations/0000002/Biggs'],
        ['/pods/J', '/pods/0000020/J-pod'],
        ['/pods/j-pod', '/pods/0000020/J-pod'],
        ['/pods/J%20pod', '/pods/0000020/J-pod'],
        ['/pods/Jpod/', '/pods/0000020/J-pod'],
    ])('%s → %s, folded as the register compares names', (url, target) => {
        expect(redirectFor(redirects, url)).toBe(target);
    });

    test.each([
        ['/individuals/0010193', '/individuals/0010193/T065A'],
        ['/individuals/0010193/', '/individuals/0010193/T065A'],
        ['/matrilines/0002163?o=x', '/matrilines/0002163/T065As?o=x'],
        ['/pods/0000020', '/pods/0000020/J-pod'],
        ['/haulouts/510', '/haulouts/510/Race-Rocks'],
    ])('a bare identifier %s → %s (decision 034)', (url, target) => {
        expect(redirectFor(redirects, url)).toBe(target);
    });

    test.each(['/individuals/0099999', '/haulouts/999', '/haulouts/510/Race-Rocks'])(
        '%s is no bare identifier we publish', url => {
            expect(redirectFor(redirects, url)).toBeNull();
        });

    test('a map written before bare identifiers redirects none of them', () => {
        const {ids: _ids, ...older} = redirects;
        expect(redirectFor(older, '/individuals/0010193')).toBeNull();
        expect(redirectFor(older, '/individuals/T065A')).toBe('/individuals/0010193/T065A');
    });

    test.each([
        '/individuals/J35', '/individuals/X1', '/individuals/constructor', '/individuals/__proto__',
        '/individuals/%E0%A4', '/individuals/T065A/photos', '/haulouts/T065A', '/matrilines/T065A2s',
        '/pods/K', '/pods/pod', '/pods/T065A',
    ])('%s names nothing we publish', url => {
        expect(redirectFor(redirects, url)).toBeNull();
    });
});

describe('the sitemap', () => {
    const VITE = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://salishsea.io/</loc>
  </url>
</urlset>
`;

    test("every published profile, and only those, after the site's own pages", () => {
        expect(profilePaths(tables())).toEqual([
            '/populations/0000002/Biggs', '/pods/0000020/J-pod', '/matrilines/0002163/T065As',
            '/individuals/0010193/T065A', '/individuals/0010002/T065A2',
            '/haulouts/12/Protection-Island', '/haulouts/510/Race-Rocks',
        ]);
        const sitemap = buildSitemap(VITE, ['/populations/0000002/Biggs']);
        expect(sitemap).toContain('<loc>https://salishsea.io/</loc>\n  </url>\n  <url>\n    <loc>https://salishsea.io/populations/0000002/Biggs</loc>');
        expect(sitemap.endsWith('</urlset>\n')).toBe(true);
    });

    test('a Vite sitemap that has changed shape fails the build', () => {
        expect(() => buildSitemap('<urlset>', [])).toThrow(/exactly one <\/urlset>/);
    });
});

describe('buildCatalogCodes', () => {
    test('every designation with the animal carrying it, and the groups, as the Supabase query returned them', () => {
        expect(buildCatalogCodes(tables())).toEqual({
            // Least preferred first, so the lookup's last-row-wins picks what the redirects pick.
            designations: [
                {code: 'X1', individual: {entity_id: null, primary_designation: 'X1'}},
                {code: 'T65A2', individual: {entity_id: 'SSA:0010193', primary_designation: 'T065A'}, matriline: 'T065A'},
                {code: 'AM25', individual: {entity_id: 'SSA:0010193', primary_designation: 'T065A'}, matriline: 'T065A'},
                {code: 'T065A2', individual: {entity_id: 'SSA:0010002', primary_designation: 'T065A2'}, matriline: 'T065A'},
                {code: 'T065A', individual: {entity_id: 'SSA:0010193', primary_designation: 'T065A'}, matriline: 'T065A'},
            ],
            // Each matriline names the topmost matriline above it (or itself); an animal with no
            // matriline (X1) and the other kinds of group name none.
            groups: [
                {kind: 'matriline', designation: 'T065A2', entity_id: null, matriline: 'T065A'},
                // A pod, so a bout tagged 'J pod' links its chip (salish-fwyt.3).
                {kind: 'pod', designation: 'J', entity_id: 'SSA:0000020'},
                {kind: 'ecotype', designation: 'Biggs', entity_id: 'SSA:0000002'},
                {kind: 'matriline', designation: 'T065A', entity_id: 'SSA:0002163', matriline: 'T065A'},
            ],
        });
    });

    test('a matriline in a matriline in a matriline rolls up to the outermost, and stops short of its pod', () => {
        const t = tables();
        // T065A is now inside T065B (id 102), itself inside a pod (300) that is not a matriline.
        t.social_groups.push({id: 102, kind: 'matriline', entity_id: 'SSA:0002164', designation: 'T065B'},
            {id: 300, kind: 'pod', entity_id: 'SSA:0000021', designation: 'K'});
        t.group_parents = [{group_id: 100, parent_group_id: 102}, {group_id: 101, parent_group_id: 100}, {group_id: 102, parent_group_id: 300}];
        const {designations, groups} = buildCatalogCodes(t);
        expect(designations.filter(d => d.code.startsWith('T065')).map(d => d.matriline)).toEqual(['T065B', 'T065B']);
        expect(Object.fromEntries(groups.filter(g => g.kind === 'matriline').map(g => [g.designation, g.matriline])))
            .toEqual({T065A2: 'T065B', T065A: 'T065B', T065B: 'T065B'});
        expect(setCatalogCodes(buildCatalogCodes(t)) && topMatrilineOf('T065A2')).toBe('T65Bs');
    });

    test('depends on the data alone: shuffled rows give the same file', () => {
        const t = tables();
        for (const rows of Object.values(t)) rows.reverse();
        expect(JSON.stringify(buildCatalogCodes(t))).toBe(JSON.stringify(buildCatalogCodes(tables())));
    });

    test('where two animals share a folded code, the sighting links agree with the redirects', () => {
        const t = tables();
        const codes = setCatalogCodes(buildCatalogCodes(t));
        expect(individualPath(codes.get('t65a2')!)).toBe(buildRedirects(t).individuals['t65a2']);
        expect(individualPath(codes.get('t65a2')!)).toBe('/individuals/0010002/T065A2');
    });

    test('an animal with no published page never takes a shared code from one that has one', () => {
        const t = tables();
        // X1 (unpublished) also carries a current, non-primary code folding like AM25.
        t.designations.push(code(30, 3, 'AM-25'));
        const codes = setCatalogCodes(buildCatalogCodes(t));
        expect(individualPath(codes.get('am25')!)).toBe(buildRedirects(t).individuals['am25']);
        expect(individualPath(codes.get('am25')!)).toBe('/individuals/0010193/T065A');
    });

    test('where two groups fold alike, the sighting link and the redirect choose the same one', () => {
        const t = tables();
        // T65A folds like T065A; a later, published group, and an unpublished one.
        t.social_groups.push(
            {id: 150, kind: 'matriline', entity_id: 'SSA:0020009', designation: 'T65A'},
            {id: 90, kind: 'matriline', entity_id: null, designation: 'T065a'},
        );
        setCatalogCodes(buildCatalogCodes(t));
        const group = matrilineCodes()!.get('t65as')!;
        expect(matrilinePath(group)).toBe(buildRedirects(t).matrilines['t65a']);
        expect(matrilinePath(group)).toBe('/matrilines/0002163/T065As'); // the lowest-id published group
    });

    test("a bout's 'J pod' tag finds the pod's page the build publishes (salish-fwyt.3)", () => {
        const t = tables();
        setCatalogCodes(buildCatalogCodes(t));
        const [chip] = namedAnimals(['J pod'], new Map(), new Map(), new Map(), podCodes()!);
        expect(chip!.href).toBe('/pods/0000020/J-pod');
        expect(profilePaths(t)).toContain(chip!.href);
    });
});

describe('animal-names.json', () => {
    test("every entity's names, by entity id, in fetchAnimalNames's columns", () => {
        expect(buildAnimalNames({animal_names: [
            {entity_id: 'SSA:0000900', common_name: 'Killer whale', taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca'},
            {entity_id: 'SSA:0000001', common_name: null, taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca ater', species_id: 41521, extra: 1},
            {entity_id: null, common_name: 'x'},
        ]})).toEqual([
            {entity_id: 'SSA:0000001', common_name: null, taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca ater', species_id: 41521},
            {entity_id: 'SSA:0000900', common_name: 'Killer whale', taxon_entity_id: 'SSA:0000900', taxon_common_name: 'Killer whale', inaturalist_scientific_name: 'Orcinus orca', species_id: null},
        ]);
    });
});
