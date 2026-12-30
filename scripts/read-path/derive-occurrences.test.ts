import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, test, vi } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { DatabaseSync } from 'node:sqlite';

import { CATALOGUE_VIEWS, deriveCatalogue } from './derive-catalogue.ts';
import { deriveIdentifierCandidates } from './derive-identifier-candidates.ts';
import { readFile } from 'node:fs/promises';
import { ARM_INPUTS, armsFor, changedInputs, deriveOccurrences, parseArms, SOURCES, type Source } from './derive-occurrences.ts';
import { deriveProfileLinks } from './derive-profile-links.ts';
import { mirrorsFromSnapshot } from './derive/mirrors-from-snapshot.ts';
import { withDwc } from './dwca.ts';
import { fixtureSnapshot } from './twin-fixture.ts';
import { readsText, REMARKS, TEXTS } from './derive/readings.ts';

/** Run `use` on a read-only connection to the snapshot, closed after. */
async function withStore<T>(snapshot: string, use: (conn: DuckDBConnection) => Promise<T>): Promise<T> {
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    try {
        await conn.run(`ATTACH '${snapshot.replaceAll("'", "''")}' AS store (READ_ONLY)`);
        return await use(conn);
    } finally { conn.closeSync(); db.closeSync(); }
}

/**
 * The documents a query returns, sorted, each parsed and written out again as the day
 * files write it: spacing and how a number is written ("48.0" or "48") don't count, but
 * key order and every value do. `omit` drops keys the expected rows don't carry.
 */
async function documents(conn: DuckDBConnection, sql: string, omit: string[] = []): Promise<string[]> {
    return (await conn.runAndReadAll(sql)).getRows().map(([text]) => {
        const doc = JSON.parse(text as string) as Record<string, unknown>;
        for (const key of omit) delete doc[key];
        return JSON.stringify(doc);
    }).sort();
}

/**
 * The rows one query returns and the other doesn't, counting duplicates, each labelled
 * with its side; none when the two agree. Every column is compared as text.
 */
async function rowsOnOneSide(conn: DuckDBConnection, expected: string, derived: string) {
    const text = (sql: string) => `SELECT COLUMNS(*)::VARCHAR FROM (${sql})`;
    return (await conn.runAndReadAll(`
        SELECT 'expected only' AS side, * FROM (${text(expected)} EXCEPT ALL ${text(derived)})
        UNION ALL
        SELECT 'derived only', * FROM (${text(derived)} EXCEPT ALL ${text(expected)})
        ORDER BY ALL`)).getRowObjectsJson();
}

// Which arms a build's changed inputs re-derive (Stelis ADR 0015, salish-9uu.8.1).
describe('armsFor', () => {
    test('a save changes the store\'s tables: the native arm alone', () => {
        expect(armsFor(['public.observations', 'public.observation_photos'])).toEqual({arms: ['native']});
    });

    // Orcasound's occurrences and the detections depend on which of a bout's tags the
    // register's taxonomy says another implies (register_implies), so a change to it must
    // reach that arm (salish-3ppo).
    test('a change to the register\'s taxonomy re-derives every arm, Orcasound\'s among them', () => {
        expect(armsFor(['register.classification'])).toHaveProperty('all');
        expect(armsFor(['register.taxon_ancestor'])).toHaveProperty('all');
        expect(armsFor(['orcasound.bouts', 'register.classification'])).toHaveProperty('all');
    });

    test('two sources\' inputs: both arms, no more', () => {
        expect(armsFor(['orcasound.bouts', 'maplify_mirror.sightings'])).toEqual({arms: ['maplify', 'orcasound']});
    });

    test('an input every arm reads, or one unknown here, rebuilds everything, and is named', () => {
        expect(armsFor(['register.names'])).toEqual({all: 'register.names is read by every arm, or unknown here'});
        expect(armsFor(['public.observations', 'inaturalist_mirror.taxa'])).toEqual({all: 'inaturalist_mirror.taxa is read by every arm, or unknown here'});
        // the water mask sets a Maplify point's accuracy and an iNaturalist cetacean's (salish-quqf.10)
        expect(armsFor(['water-mask.png'])).toHaveProperty('all');
        expect(armsFor(['water-mask.json'])).toHaveProperty('all');
        // a new basemap version's water regions move every arm's places (salish-fwyt.2)
        expect(armsFor(['water-regions.json'])).toEqual({all: 'water-regions.json is read by every arm, or unknown here'});
        // and so does a change to the landmarks, or to the list that places them (decision 100)
        expect(armsFor(['reference/landmarks.tsv'])).toHaveProperty('all');
        expect(armsFor(['places-osm.json'])).toHaveProperty('all');
        expect(armsFor(['places-parks.json'])).toHaveProperty('all');
        expect(armsFor(['public.observations', 'types.enums'])).toHaveProperty('all');
        expect(armsFor(['something.declared.later'])).toHaveProperty('all');
    });

    test('no list, or an empty one, is no basis: everything, and says which', () => {
        expect(armsFor(null)).toEqual({all: 'no list of changed inputs'});
        expect(armsFor([])).toEqual({all: 'an empty list of changed inputs'});
    });

    test('no input belongs to two arms', () => {
        const seen = new Map<string, string>();
        for (const source of SOURCES)
            for (const input of ARM_INPUTS[source]) {
                expect(seen.get(input), `${input} in ${seen.get(input)} and ${source}`).toBeUndefined();
                seen.set(input, source);
            }
    });

    // The map is checked against the SQL, not trusted: each input one arm claims names a
    // table (or the lookup over it) that the arm's view reads — directly, through the
    // shared helper views, or in the resolutions its TypeScript writer runs first — and
    // that no other arm's does. A view or writer that starts reading another arm's table
    // fails here, before a partial rebuild could leave its rows stale. Inputs with no table
    // of their own (the name guard's token) are the build's to vary, not the SQL's.
    // KNOWN BLIND SPOTS, stated rather than discovered: a read inside a macro body is not
    // followed (the macros here compute from their arguments and read nothing), nor is SQL a
    // writer imports from elsewhere (maplify-entities.ts's name index reads the register,
    // which every arm shares).
    const SQL_NAME: Record<string, string | null> = {
        'maplify_mirror.sightings': 'source_maplify_sightings',
        'maplify.collection_rule': 'maplify_collection',
        'maplify-names-hold': null,
        'inaturalist_mirror.observations': 'source_inaturalist_observations',
        'inaturalist_mirror.observation_photos': 'source_inaturalist_observation_photos',
        'inaturalist_mirror.identifications': 'source_inaturalist_identifications',
        'inaturalist_mirror.comments': 'inaturalist_mirror.comments',
        'public.observations': 'public.observations', 'public.observation_photos': 'public.observation_photos',
        'public.contributors': 'public.contributors',
        'orcasound.bouts': 'source_acoustic_bouts', 'orcasound.bout_entities': 'source_acoustic_bout_entities', 'public.hydrophones': 'public.hydrophones',
        'orcasound_detections.detections': 'source_orcasound_detections', 'orcasound_detections.feeds': 'source_orcasound_feeds',
        'orcahello.detections': 'source_orcahello_detections',
    };

    // detections.sql is the orcasound arm's too, over the arm's own view (derive-occurrences.ts)
    const HELPERS = ['sources.sql', 'detection-sources.sql', 'shared.sql', 'inaturalist-names.sql', 'lookups.sql', 'maplify-collection.sql'];
    // the two arms whose views bind to tables a TypeScript writer resolves first: what it reads counts as the arm's
    const WRITERS: Partial<Record<Source, string>> = {maplify: 'maplify-entities.ts', inaturalist: 'inaturalist-scope.ts'};

    /** Every view (or CTE) a statement defines, and every relation it reads, by name. */
    function readGraph(sql: string): Map<string, Set<string>> {
        const graph = new Map<string, Set<string>>();
        // one fragment per definition: a `;` can sit inside a macro's body
        // A table an arm writes into `memory` first, as the iNaturalist arm's confirmations
        // are, counts as a view under the name the arm reads it by.
        for (const statement of sql.split(/(?=CREATE OR REPLACE (?:TEMP |TABLE memory\.))/)) {
            const defined = [
                ...[...statement.matchAll(/CREATE OR REPLACE TEMP VIEW (\w+)/g)].map(m => m[1]!),
                ...[...statement.matchAll(/CREATE OR REPLACE TABLE memory\.main\.(\w+)/g)].map(m => `memory.${m[1]!}`),
            ];
            const reads = new Set([...statement.matchAll(/\b(?:FROM|JOIN)\s+([a-z_][\w.]*)/gi)].map(m => m[1]!));
            for (const name of defined) graph.set(name, new Set([...(graph.get(name) ?? []), ...reads]));
        }
        return graph;
    }

    /** What a view reads, through every view it reads: the tables at the bottom and the views on the way. */
    function reaches(graph: Map<string, Set<string>>, from: string, seen = new Set<string>()): Set<string> {
        for (const name of graph.get(from) ?? [])
            if (!seen.has(name)) { seen.add(name); reaches(graph, name, seen); }
        return seen;
    }

    test("each arm's inputs are read by its view, through the shared helpers too, and by no other arm's", async () => {
        const dir = new URL('./derive/', import.meta.url);
        const helpers = await Promise.all(HELPERS.map(f => readFile(new URL(f, dir), 'utf8')));
        const parts = parseArms(await readFile(new URL('occurrences.sql', dir), 'utf8'));
        const detections = await readFile(new URL('detections.sql', dir), 'utf8');
        const graph = readGraph([...helpers, ...SOURCES.map(s => parts.arms[s]), detections].join(';\n'));
        graph.set('orcasound_occurrences', new Set([...graph.get('orcasound_occurrences')!, 'detections_derived']));
        for (const [source, file] of Object.entries(WRITERS) as [Source, string][]) {
            const code = await readFile(new URL(file, dir), 'utf8');
            const reads = [...code.matchAll(/\b(?:FROM|JOIN)\s+([a-z_][\w.]*)/gi)].map(m => m[1]!);
            graph.set(`${source}_occurrences`, new Set([...(graph.get(`${source}_occurrences`) ?? []), ...reads]));
        }
        // each text-reading arm's texts, which derive/readings.ts reads for it into memory.reading
        for (const source of SOURCES) {
            if (!readsText(source)) continue;
            const reads = [...TEXTS[source].matchAll(/\b(?:FROM|JOIN)\s+([a-z_][\w.]*)/gi)].map(m => m[1]!);
            graph.set(`${source}_occurrences`, new Set([...(graph.get(`${source}_occurrences`) ?? []), ...reads]));
        }
        // and the remarks on iNaturalist's observations, which it reads into memory.remark_claims
        const remarks = [...REMARKS.matchAll(/\b(?:FROM|JOIN)\s+([a-z_][\w.]*)/gi)].map(m => m[1]!);
        graph.set('inaturalist_occurrences', new Set([...(graph.get('inaturalist_occurrences') ?? []), ...remarks]));
        const reads = Object.fromEntries(SOURCES.map(s => [s, reaches(graph, `${s}_occurrences`)])) as Record<Source, Set<string>>;
        for (const source of SOURCES)
            for (const input of ARM_INPUTS[source]) {
                expect(SQL_NAME, `${input} has no SQL name in this test`).toHaveProperty(input);
                const name = SQL_NAME[input];
                if (name === null || name === undefined) continue;
                expect(reads[source].has(name), `${source}'s view reads ${name}`).toBe(true);
                for (const other of SOURCES)
                    if (other !== source)
                        expect(reads[other].has(name), `${other}'s view must not read ${name}, which is ${source}'s`).toBe(false);
            }
    });

    test('occurrences.sql parts: a comment preamble, five arms each defining its own view, a shared tail', async () => {
        const parts = parseArms(await readFile(new URL('./derive/occurrences.sql', import.meta.url), 'utf8'));
        expect(parts.preamble).not.toMatch(/^CREATE/m);
        for (const source of SOURCES) {
            const views = [...parts.arms[source].matchAll(/CREATE OR REPLACE TEMP VIEW (\w+)/g)].map(m => m[1]);
            expect(views, `${source}'s section`).toEqual([`${source}_occurrences`]);
        }
        expect(parts.shared).toMatch(/CREATE SCHEMA IF NOT EXISTS build/);
        expect(parts.shared).toMatch(/TEMP MACRO occurrence_doc/);
        expect(parts.shared).not.toMatch(/INSERT INTO|CREATE OR REPLACE TABLE/);
    });

    test("a remark adds the codes the observer doesn't name, present or absent (decision 106)", async () => {
        const parts = parseArms(await readFile(new URL('./derive/occurrences.sql', import.meta.url), 'utf8'));
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        try {
            await conn.run(parts.shared.split(/^-- --- The store/m)[0]!);
            const code = (c: string, origin = 'comment', id = 1) => `{'code': '${c}', 'origin': '${origin}', 'origin_id': ${id}}`;
            const claim = (c: string, presence: string) => `{'code': '${c.replace(/'/g, "''")}', 'presence': '${presence}', 'certainty': 'certain'}`;
            const added = async (codes: string, claims: string, absent = 'NULL') => (await conn.runAndReadAll(
                `SELECT list_transform(remark_codes(${codes}, ${claims}, ${absent}), lambda x: x.code)`)).getRows()[0]![0];
            // the observer names T46s and says T46D was absent; a comment names all three
            expect(await added(`[${code('T46s')}, ${code('T46D')}, ${code('T46B')}]`,
                `[${claim('T46s', 'present')}, ${claim('T46D', 'absent')}]`)).toEqual({items: ['T46B']});
            // no description, or no remarks
            expect(await added(`[${code('T19B', 'identification')}]`, 'NULL')).toEqual({items: ['T19B']});
            expect(await added('NULL', `[${claim('T46s', 'present')}]`)).toEqual({items: []});
            // no description, but the observer's own comment says T46D was absent
            expect(await added(`[${code('T46D')}, ${code('T46B')}]`, 'NULL', `[${code('T46D')}]`)).toEqual({items: ['T46B']});
            // and that absence is the occurrence's, unless the description names T46D either way
            const absent = async (gone: string, claims: string) => (await conn.runAndReadAll(
                `SELECT list_transform(remark_absent(${gone}, ${claims}), lambda x: x.code)`)).getRows()[0]![0];
            expect(await absent(`[${code('T46D', 'comment', 5)}]`, 'NULL')).toEqual({items: ['T46D']});
            expect(await absent(`[${code('T46D', 'comment', 5)}]`, `[${claim('T46D', 'present')}]`)).toEqual({items: []});
            expect(await absent('NULL', `[${claim('T46s', 'present')}]`)).toEqual({items: []});
        } finally { conn.closeSync(); db.closeSync(); }
    });

    test('a code only possibly there is marked with a ?, and an absent code is kept apart (decision 109)', async () => {
        const parts = parseArms(await readFile(new URL('./derive/occurrences.sql', import.meta.url), 'utf8'));
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        try {
            await conn.run(parts.shared.split(/^-- --- The store/m)[0]!);
            const claim = (c: string, presence: string, certainty = 'certain', kind = 'code') => `{'code': '${c.replace(/'/g, "''")}', 'presence': '${presence}', 'certainty': '${certainty}', 'kind': '${kind}'}`;
            const read = async (macro: string, claims: string) =>
                (await conn.runAndReadAll(`SELECT ${macro}(${claims})`)).getRows()[0]![0];
            // "T46s (-D), maybe T65A, likely T137A": probable shows plain, possible with a ?
            const claims = `[${claim('T46s', 'present')}, ${claim('T65A', 'present', 'possible')}, ${claim('T137A', 'present', 'probable')}, ${claim('T46D', 'absent')}]`;
            expect(await read('reading_identifiers', claims)).toEqual({items: ['T46s', 'T65A?', 'T137A']});
            // a pod and a population are named among the identifiers as a bout's tags are (decision 121)
            const groups = `[${claim('J pod', 'present', 'possible', 'pod')}, ${claim("Bigg's", 'present', 'certain', 'population')}, ${claim('T65A', 'present')}]`;
            expect(await read('reading_identifiers', groups)).toEqual({items: ['J pod?', "Bigg's", 'T65A']});
            expect((await conn.runAndReadAll(`SELECT list_transform(report_claims(${groups}), lambda x: x.kind)`)).getRows()[0]![0])
                .toEqual({items: ['pod', 'population', 'code']});
            expect(await read('reading_absent', claims)).toEqual({items: ['T46D']});
            // a code named both ways is present, and only present
            const both = `[${claim('T46D', 'present')}, ${claim('T46D', 'absent')}]`;
            expect(await read('reading_identifiers', both)).toEqual({items: ['T46D']});
            expect(await read('reading_absent', both)).toEqual({items: []});
            expect((await conn.runAndReadAll(`SELECT list_transform(report_claims(${both}), lambda x: x.presence)`)).getRows()[0]![0])
                .toEqual({items: ['present']});
            // no reading is none of them
            expect(await read('reading_identifiers', 'NULL')).toEqual({items: []});
            expect(await read('reading_absent', 'NULL')).toEqual({items: []});
        } finally { conn.closeSync(); db.closeSync(); }
    });

    test('a marker twice, an arm missing, or a statement above the first marker is a parse error, not a silently dropped section', () => {
        expect(() => parseArms('-- arm: native\nx;\n-- arm: native\ny;\n-- shared\nz;')).toThrow(/twice/);
        expect(() => parseArms('-- arm: native\nx;\n-- shared\nz;')).toThrow(/no '-- arm: maplify'/);
        expect(() => parseArms('-- arm: nowhere\nx;')).toThrow(/unknown arm/);
        expect(() => parseArms("SET TimeZone = 'UTC';\n-- arm: native\nx;")).toThrow(/would never run/);
    });

    test('the variable is newline-separated names; absent is null, not empty', () => {
        expect(changedInputs({})).toBeNull();
        expect(changedInputs({STELIS_CHANGED_INPUTS: ''})).toEqual([]);
        expect(changedInputs({STELIS_CHANGED_INPUTS: 'public.observations\npublic.contributors\n'}))
            .toEqual(['public.observations', 'public.contributors']);
    });
});

// The water mask the build passes (--water-mask): the part of the basemap's that covers the
// fixture's points, which sets the floor on an iNaturalist cetacean's accuracy.
const FIXTURE_MASK = {png: path.join(import.meta.dirname, 'fixtures/water-mask/water-mask.png'),
                      json: path.join(import.meta.dirname, 'fixtures/water-mask/water-mask.json')};

// Every derivation over the fixture (fixtures/twins/README.md, twin-fixture.ts), against the
// rows it should derive, which the fixture holds beside its inputs: a change to a derivation
// under derive/ that changes what it derives from these rows fails here. The build derives
// from its own mirrors (salish-xv35.9); here the mirrors are written from the fixture's
// source tables (derive/mirrors-from-snapshot.ts).
describe('the derivations over the fixture', () => {
    test('derive and check: occurrences, their identifier candidates, the catalogue, the profile links, the archive', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'derive-occurrences-'));
        try {
            const snapshot = path.join(dir, 'snapshot.duckdb');
            await fixtureSnapshot(snapshot);
            // The reference tables are checked-in files, as in the build (decision 064).
            await promisify(execFile)('node', [path.join(import.meta.dirname, 'reference.ts'), snapshot]);
            const mirrors = await mirrorsFromSnapshot(snapshot, dir);
            // The occurrences against snapshot.occurrences. The expected rows don't carry the
            // keys asserted on their own below: what each text says was absent (`absent`) and says
            // (`behaviour`, `group_part`), where each sighting was (`place`, `landmark`), and what
            // people said on it (`activity`, `identified_as`).
            const expectOccurrences = () => withStore(snapshot, async conn => expect(
                await documents(conn, 'SELECT doc FROM store.build.occurrences',
                    ['place', 'landmark', 'activity', 'identified_as', 'absent', 'behaviour', 'group_part']))
                .toEqual(await documents(conn, 'SELECT doc FROM store.snapshot.occurrences')));
            expect((await deriveOccurrences(snapshot, mirrors, null, null, null, FIXTURE_MASK)).arms).toBe('all');
            await expectOccurrences();
            // A pod or a population a text names is among its identifiers (decision 121): one text
            // here names a pod ("J35 and J47 with Ls"), and a comment on 9000001 names J pod,
            // which joins that observation's (decision 106). No document has a `pods` key.
            {
                await withStore(snapshot, async conn => {
                    const docs = (await conn.runAndReadAll('SELECT doc FROM store.build.occurrences')).getRows()
                        .map(([doc]) => JSON.parse(doc as string) as Record<string, unknown>);
                    expect(docs.length).toBeGreaterThan(0);
                    // and one comment, on 9000001, names J pod, which joins that observation's (decision 106)
                    expect(docs.filter(doc => (doc['identifiers'] as string[]).some(i => / pod\??$/.test(i)))
                        .map(doc => [doc['id'], (doc['identifiers'] as string[]).filter(i => / pod\??$/.test(i))]).sort())
                        .toEqual([['inaturalist:9000001', ['J pod']], ['maplify:acartia:13', ['L pod']],
                            // and a bout's tag, as before
                            ['orcasound:bout_twin0000000000000001:SSA:0000900', ['J pod']]]);
                    // What people said on an iNaturalist observation, as its card shows it (decision
                    // 107): its identifications grouped by taxon, and its comments and remarks, oldest
                    // first. Not the hidden identification (6000005) or comment (8000003), the
                    // withdrawn identification (6000006), nor what deleted accounts wrote (6000012,
                    // 8000002). The observer's own comment says so; a comment's author is their
                    // display name, else their login.
                    const said = docs.find(doc => doc['id'] === 'inaturalist:9000002')!;
                    expect(said['identified_as']).toEqual([{taxon: 'Humpback whale', people: 1}, {taxon: 'Baleen Whales', people: 1}]);
                    expect(said['activity']).toEqual([
                        {kind: 'identification', id: 6000004, at: '2026-09-12T16:13:00+00:00', author: 'Synthetic Identifier',
                         by_observer: false, taxon: 'Baleen Whales', body: 'T137s, I think'},
                        {kind: 'comment', id: 8000001, at: '2026-09-12T17:15:00+00:00', author: 'Synthetic Identifier',
                         by_observer: false, taxon: null, body: 'Looks like T137B to me, with T137A nearby'},
                        {kind: 'comment', id: 8000005, at: '2026-09-12T19:00:00+00:00', author: 'synthetic_observer',
                         by_observer: true, taxon: null, body: 'T137s (-B)'},
                    ]);
                    // and no other source has any
                    expect(docs.filter(doc => !String(doc['id']).startsWith('inaturalist:'))
                        .every(doc => (doc['activity'] as unknown[]).length === 0 && (doc['identified_as'] as unknown[]).length === 0)).toBe(true);
                    for (const doc of docs) expect(Object.keys(doc)).not.toContain('pods');
                    // What each text says the animals were doing (decision 116): two texts here say
                    // something, and no text puts the leaders or the trailers at its position.
                    expect(docs.filter(doc => (doc['behaviour'] as string[]).length)
                        .map(doc => [doc['id'], doc['behaviour']]).sort())
                        .toEqual([['inaturalist:9000001', ['foraging']], ['maplify:whale_alert:12', ['hauled out']]]);
                    expect(docs.every(doc => doc['group_part'] === null)).toBe(true);
                });
            }
            // told the store's tables changed: the native arm re-derived over the same
            // rows, the others untouched, and the whole still as expected
            expect((await deriveOccurrences(snapshot, mirrors, ['public.observations'], null, null, FIXTURE_MASK)).arms).toEqual(['native']);
            await expectOccurrences();
            // the two arms that resolve into memory tables first, re-derived together
            expect((await deriveOccurrences(snapshot, mirrors, ['inaturalist_mirror.observations', 'maplify_mirror.sightings'], null, null, FIXTURE_MASK)).arms)
                .toEqual(['maplify', 'inaturalist']);
            await expectOccurrences();
            // Given the water regions (salish-fwyt.2), each document names the one its point
            // is in, and only that, and the rest of each document is unchanged. One region
            // over the Salish Sea stands in for the basemap's list.
            const regions = path.join(dir, 'water-regions.json');
            const [w, s, e, n] = [-125.5, 47, -122, 50.5];
            await writeFile(regions, JSON.stringify({features: [{properties: {name: 'The Sea'},
                geometry: {type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}}]}));
            const places = () => withStore(snapshot, async conn => (await conn.runAndReadAll(`
                SELECT count(*) FILTER (doc->>'place' = 'The Sea'),
                       count(*) FILTER (location.lon BETWEEN ${w} AND ${e} AND location.lat BETWEEN ${s} AND ${n}),
                       count(*) FILTER (json_exists(doc, '$.place'))
                FROM store.build.occurrences`)).getRows()[0]!.map(Number));
            const [, inside, total] = await places();
            expect(inside).toBeGreaterThan(0);
            expect((await deriveOccurrences(snapshot, mirrors, null, regions, null, FIXTURE_MASK)).arms).toBe('all');
            expect(await places()).toEqual([inside, inside, total]);
            await expectOccurrences();
            // one arm re-derived: the others keep the places they were given
            await deriveOccurrences(snapshot, mirrors, ['public.observations'], regions, null, FIXTURE_MASK);
            expect(await places()).toEqual([inside, inside, total]);
            // Given the landmarks too (decision 100), a document with a place names the one
            // within 5 km of its point, and the rest of each document is unchanged. A point of
            // land at one occurrence's own position stands for the list.
            const query = (sql: string) => withStore(snapshot, async conn => (await conn.runAndReadAll(sql)).getRows());
            const [id, lon, lat] = (await query(`SELECT id, location.lon, location.lat FROM store.build.occurrences
                WHERE doc->>'place' = 'The Sea' ORDER BY id LIMIT 1`))[0] as [string, number, number];
            const landmarksTsv = path.join(dir, 'landmarks.tsv');
            await writeFile(landmarksTsv, `name\tkind\tsource\tlon\tlat\treports\tsays\nHere Point\tpoint\tgazetteers\t${lon}\t${lat}\t1\tHere\n`);
            const osm = path.join(dir, 'places-osm.json');
            await writeFile(osm, JSON.stringify({columns: ['name', 'kind', 'lon', 'lat', 'zoom', 'other_names'], places: []}));
            const parks = path.join(dir, 'places-parks.json');
            await writeFile(parks, JSON.stringify({columns: ['name', 'kind', 'lon', 'lat', 'zoom', 'other_names'], places: []}));
            await deriveOccurrences(snapshot, mirrors, null, regions, {list: landmarksTsv, osm, parks}, FIXTURE_MASK);
            const [here, far, keyed] = (await query(`
                SELECT count(*) FILTER (id = '${id}' AND (doc->>'landmark') = 'Here'),
                       count(*) FILTER ((doc->>'landmark') = 'Here' AND abs(location.lat - ${lat}) > 0.05),
                       count(*) FILTER (json_exists(doc, '$.landmark'))
                FROM store.build.occurrences`))[0]!.map(Number);
            expect([here, far, keyed]).toEqual([1, 0, total]);
            await expectOccurrences();
            // The identifier candidates against derived.occurrence_identifier_candidates, in
            // the columns it has.
            await deriveIdentifierCandidates(snapshot);
            const columns = 'occurrence_id, code, individual_id, social_group_id, observed_at, location_lon, location_lat, is_present, certainty';
            expect(await withStore(snapshot, conn => rowsOnOneSide(conn,
                `SELECT ${columns} FROM store.derived.occurrence_identifier_candidates`,
                `SELECT ${columns} FROM store.build.occurrence_identifier_candidates`))).toEqual([]);
            // Where each iNaturalist candidate was read (salish-4s42, decision 106), which the
            // expected rows don't carry. 9000001's T137A is its observer's, though a comment
            // names it too. 9000002 has no description. Its observer commented "T137s (-B)",
            // so T137s is theirs and T137B was absent, which outweighs another person's
            // comment naming T137B and T137A; an identification's remark naming T137s again
            // adds nothing. A deleted account's comment, a hidden one and a withdrawn
            // identification's remark name animals too, and count for nothing. T137B is a
            // candidate all the same, one that says it was absent, read from the observer's
            // comment (decision 109). A comment on 9000001 names J pod, which is a candidate
            // now too, resolved to the pod (salish-wgv9).
            expect(await query(`SELECT occurrence_id, code, origin, origin_id, by_observer, is_present
                FROM store.build.occurrence_identifier_candidates
                WHERE occurrence_id LIKE 'inaturalist:%' ORDER BY occurrence_id, code`)).toEqual([
                ['inaturalist:9000001', 'J pod', 'comment', 8000004n, false, true],
                ['inaturalist:9000001', 'T137A', 'report', null, true, true],
                ['inaturalist:9000001', 'T137B', 'report', null, true, true],
                ['inaturalist:9000002', 'T137A', 'comment', 8000001n, false, true],
                ['inaturalist:9000002', 'T137B', 'comment', 8000005n, true, false],
                ['inaturalist:9000002', 'T137s', 'comment', 8000005n, true, true],
            ]);
            // every other source's candidates are their reports'
            expect(await query(`SELECT DISTINCT origin, origin_id IS NULL, by_observer
                FROM store.build.occurrence_identifier_candidates WHERE occurrence_id NOT LIKE 'inaturalist:%'`))
                .toEqual([['report', true, true]]);
            // and they are the occurrence's own identifiers too, which its card and the map
            // label show: the observer's first, then other people's, in the order read
            expect(await query(`SELECT identifiers FROM store.build.occurrences WHERE id = 'inaturalist:9000002'`))
                .toEqual([[{items: ['T137s', 'T137A']}]]);
            // and the absent ones are the document's `absent` (decision 109): the native
            // sighting's "T137s (-B) nearby, possibly T65A2" names T137B as absent and T65A2
            // with a '?', and 9000002's observer's comment "T137s (-B)" does the same
            expect(await query(`SELECT id, CAST(json_extract(doc, '$.absent') AS VARCHAR[])
                FROM store.build.occurrences WHERE json_array_length(json_extract(doc, '$.absent')) > 0 ORDER BY id`))
                .toEqual([['00000000-0000-4000-a000-000000000002', {items: ['T137B']}], ['inaturalist:9000002', {items: ['T137B']}]]);
            // The catalogue's views over the register (salish-9uu.2.3), which the profile
            // links read, derived as the build derives them: each snapshot.<view> against
            // snapshot.<view>_answer.
            await deriveCatalogue(snapshot, mirrors.inaturalist);
            await withStore(snapshot, async conn => {
                for (const view of CATALOGUE_VIEWS)
                    expect(await documents(conn, `SELECT doc FROM store.snapshot.${view}`), view)
                        .toEqual(await documents(conn, `SELECT doc FROM store.snapshot.${view}_answer`));
            });
            // What the report form gets for an entity says the species a native report of it has (salish-2rki.15):
            // a tab's own sighting is joined to a track by it, before the build publishes its own copy.
            const nativeSpecies = await query(`SELECT o.id, json_extract(o.doc, '$.taxon.species_id'), json_extract(n.doc, '$.species_id')
                FROM store.build.occurrences o JOIN store.snapshot.animal_names n
                  ON json_extract_string(n.doc, '$.entity_id') = json_extract_string(o.doc, '$.taxon.entity_id')
                WHERE o.id LIKE '00000000-%'`);
            expect(nativeSpecies.length).toBeGreaterThan(0);
            for (const [id, published, names] of nativeSpecies) expect(names, String(id)).toEqual(published);
            // The profile links: each build.<view> against snapshot.<view>.
            await deriveProfileLinks(snapshot, mirrors);
            await withStore(snapshot, async conn => {
                for (const view of ['individual_occurrences', 'group_occurrences', 'ecotype_occurrences', 'haulout_occurrences'])
                    expect(await documents(conn, `SELECT doc FROM store.build.${view}`), view)
                        .toEqual(await documents(conn, `SELECT doc FROM store.snapshot.${view}`));
                // A Maplify report's accuracy is our estimate, not one it states, so a haul-out
                // page must read it as none stated, though the occurrence itself carries 5000
                // (decision 124, salish-quqf.1). The fixture's one Maplify report is at a haul-out.
                const maplify = (await documents(conn, `SELECT doc FROM store.build.haulout_occurrences`))
                    .map(d => JSON.parse(d)).filter(d => d.body === "Hauled out at low tide");
                expect(maplify).toHaveLength(1);
                expect(maplify[0].accuracy).toBeNull();
            });
            // The Darwin Core archive's relations (salish-xv35.9): each against the fixture's
            // dwc.<view>, every column as text.
            const unexpected = await withDwc(snapshot, mirrors, async conn => {
                const out: Record<string, unknown[]> = {};
                for (const view of ['occurrences', 'multimedia', 'export_coverage'])
                    out[view] = await rowsOnOneSide(conn, `SELECT * FROM store.dwc.${view}`, `SELECT * FROM archive.dwc.${view}`);
                return out;
            });
            expect(unexpected).toEqual({occurrences: [], multimedia: [], export_coverage: []});
            // A contributor who hasn't agreed to the terms of use (#739): their sightings and
            // photos stay out of the archive, counted as withheld, which the guard accepts.
            {
                const db = await DuckDBInstance.create(':memory:');
                const conn = await db.connect();
                try {
                    await conn.run(`ATTACH '${snapshot}' AS store`);
                    await conn.run('UPDATE store.public.contributors SET terms_version = NULL');
                } finally { conn.closeSync(); db.closeSync(); }
            }
            const withheld = await withDwc(snapshot, mirrors, async conn => (await conn.runAndReadAll(`
                SELECT (SELECT count(*) FROM archive.dwc.occurrences WHERE "occurrenceID" LIKE 'salishsea:%'),
                       (SELECT count(*) FROM archive.dwc.multimedia),
                       (SELECT no_agreement FROM archive.dwc.export_coverage WHERE branch = 'native'),
                       (SELECT exported_rows FROM archive.dwc.export_coverage WHERE branch = 'maplify')`)).getRows()[0]!.map(Number));
            expect(withheld).toEqual([0, 0, 2, 7]);
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    }, 120_000);

    // The floor on an iNaturalist cetacean's accuracy (decision 124, salish-quqf.2): the larger of
    // what iNaturalist states and 6000 m on land or within 500 m of it, 1500 m farther out, and
    // nothing for a point outside the mask or a taxon that is not a cetacean. Points on the
    // fixture's mask (fixtures/water-mask/): on land at -122.914, 48.45; in water within 500 m of
    // it at -122.924; open water at -123.2. Each new observation copies 9000002's other columns.
    test('iNaturalist cetaceans: the accuracy floor by distance from land', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'derive-floor-'));
        try {
            const snapshot = path.join(dir, 'snapshot.duckdb');
            await fixtureSnapshot(snapshot);
            await promisify(execFile)('node', [path.join(import.meta.dirname, 'reference.ts'), snapshot]);
            const mirrors = await mirrorsFromSnapshot(snapshot, dir);
            const humpback = 41566, killerWhale = 41521, harborSeal = 41708;
            const cases: [id: number, lon: number, lat: number, taxon: number, stated: number | null][] = [
                [9100001, -122.914, 48.45, humpback, null],  // on land, none stated: 3000, the animals placed seaward
                [9100002, -122.914, 48.45, humpback, 30],    // on land, phone-sized: 3000
                [9100003, -122.924, 48.45, humpback, 30],    // in water within 500 m of land: 3000
                [9100004, -123.2, 48.45, humpback, null],    // open water, none stated: 1500
                [9100005, -123.2, 48.45, humpback, 30],      // open water, phone-sized: 1500
                [9100006, -123.2, 48.45, humpback, 8000],    // a stated value larger than the floor stays
                [9100007, -122.924, 48.45, humpback, 20000], // so does one larger than the shore floor, which is also over 3000, so it is not moved
                [9100008, -124.5, 50.9, killerWhale, 30],    // north of the mask (killer whales are in scope there): unchanged
                [9100009, -122.914, 48.45, harborSeal, 30],  // a seal on land: unchanged
                [9100010, -122.914, 48.45, harborSeal, null],
                [9100011, -123.2, 48.45, 41479, null],       // Delphinidae, a family the register has no entity for: 1500
                [9100012, -122.914, 48.45, humpback, 4000],  // a stated value over 3000 is obscured or coarse: not moved, the floor as before, 6000
                [9100013, -122.924, 48.45, humpback, 3000],  // exactly 3000 is still placed
            ];
            const inat = new DatabaseSync(mirrors.inaturalist);
            try {
                const insert = inat.prepare(`INSERT INTO observations
                    SELECT ?, description, ?, ?, observed_at, uri, login, ?, ?, quality_metrics, annotations
                    FROM observations WHERE id = 9000002`);
                for (const [id, lon, lat, taxon, stated] of cases) insert.run(id, lon, lat, taxon, stated);
            } finally { inat.close(); }
            await deriveOccurrences(snapshot, mirrors, null, null, null, FIXTURE_MASK);
            const accuracies = async () => withStore(snapshot, async conn => Object.fromEntries(
                (await conn.runAndReadAll(`SELECT id, doc->>'accuracy' FROM store.build.occurrences
                    WHERE id LIKE 'inaturalist:91%' ORDER BY id`)).getRows().map(([id, a]) => [id, a === null ? null : Number(a)])));
            expect(await accuracies()).toEqual({
                'inaturalist:9100001': 3000, 'inaturalist:9100002': 3000, 'inaturalist:9100003': 3000,
                'inaturalist:9100004': 1500, 'inaturalist:9100005': 1500,
                'inaturalist:9100006': 8000, 'inaturalist:9100007': 20000,
                'inaturalist:9100008': 30,
                'inaturalist:9100009': 30, 'inaturalist:9100010': null,
                'inaturalist:9100011': 1500, 'inaturalist:9100012': 6000, 'inaturalist:9100013': 3000,
            });
            // The animals' position is the placed one, the observer's the reported point (salish-quqf.12); a
            // point left where it is has the reported one as its location and no observer's
            const positions = async () => withStore(snapshot, async conn => Object.fromEntries(
                (await conn.runAndReadAll(`SELECT id, doc->'location', doc->'observed_from', location.lon, location.lat FROM store.build.occurrences
                    WHERE id LIKE 'inaturalist:91%' ORDER BY id`)).getRows()
                    .map(([id, location, from, lon, lat]) => [id, {location: JSON.parse(String(location)), from: from === null ? null : JSON.parse(String(from)), lon: Number(lon), lat: Number(lat)}])));
            // a moved occurrence says so in accuracy_basis, as a Maplify one does; one left where it is has none
            expect(await withStore(snapshot, async conn => Object.fromEntries(
                (await conn.runAndReadAll(`SELECT id, accuracy_basis FROM store.build.occurrences WHERE id LIKE 'inaturalist:91%' ORDER BY id`)).getRows())))
                .toMatchObject({'inaturalist:9100001': 'near-shore-seaward', 'inaturalist:9100003': 'near-shore-seaward', 'inaturalist:9100013': 'near-shore-seaward',
                                'inaturalist:9100002': 'near-shore-seaward', 'inaturalist:9100012': null, 'inaturalist:9100007': null, 'inaturalist:9100004': null});
            const placed = await positions();
            for (const id of ['inaturalist:9100001', 'inaturalist:9100003', 'inaturalist:9100013']) {
                const {location, from, lon, lat} = placed[id]!;
                expect(from).toEqual({lon: id === 'inaturalist:9100001' ? -122.914 : -122.924, lat: 48.45});
                expect(location.lon).toBeLessThan(from.lon);          // west, out to sea: the land is to the east here
                expect(Math.abs(location.lon - from.lon)).toBeLessThan(0.02);
                expect(location.lon).toBeCloseTo(lon, 4);              // the column the build reads carries the same place
                expect(location.lat).toBeCloseTo(lat, 4);
            }
            expect(placed['inaturalist:9100004']!.from).toBeNull();     // open water: stays
            expect(placed['inaturalist:9100004']!.location).toEqual({lon: -123.2, lat: 48.45});
            expect(placed['inaturalist:9100009']!.from).toBeNull();     // a seal: stays
            expect(placed['inaturalist:9100007']!.from).toBeNull();     // 20000 stated: stays
            expect(placed['inaturalist:9100012']!.from).toBeNull();     // coarse: stays where it is
            expect(placed['inaturalist:9100012']!.location).toEqual({lon: -122.914, lat: 48.45});
            expect(placed['inaturalist:9100013']!.from).toEqual({lon: -122.924, lat: 48.45});
            // Without the mask, the stated value alone, as before, and nothing moves
            await deriveOccurrences(snapshot, mirrors, null);
            expect(Object.values(await accuracies())).toEqual([null, 30, 30, null, 30, 8000, 20000, 30, 30, null, null, 4000, 3000]);
            expect(placed['inaturalist:9100001']!.from).not.toBeNull();
            expect((await positions())['inaturalist:9100001']!.from).toBeNull();
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    }, 120_000);

    // The build reads text only for the observations that become rows (salish-ry8k). Each new
    // observation here says something in one place only, so a reading or a remark's claim left
    // out for an observation that is a row shows in that row. The last three have text in every
    // place and are kept off the map, each for a different reason. Each copies the fixture's
    // observation 9000002, which has no description, and changes what is listed.
    test("iNaturalist: each row has what its description, comments and remarks say, and no row comes of one kept off the map", async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'derive-inaturalist-text-'));
        try {
            const snapshot = path.join(dir, 'snapshot.duckdb');
            await fixtureSnapshot(snapshot);
            await promisify(execFile)('node', [path.join(import.meta.dirname, 'reference.ts'), snapshot]);
            const mirrors = await mirrorsFromSnapshot(snapshot, dir);
            const inat = new DatabaseSync(mirrors.inaturalist);
            try {
                const killerWhale = 1602533;
                const observation = inat.prepare(`INSERT INTO observations
                    SELECT ?, ?, ?, ?, observed_at, uri, login, ${killerWhale}, public_positional_accuracy, ?, annotations
                    FROM observations WHERE id = 9000002`);
                const comment = inat.prepare(`INSERT INTO comments (id, observation_id, user_id, login, body, hidden)
                    VALUES (?, ?, 1, 'a_commenter', ?, 0)`);
                const remark = inat.prepare(`INSERT INTO identifications
                    (id, observation_id, taxon_id, "current", own_observation, hidden, user_id, body, login, created_at)
                    VALUES (?, ?, ${killerWhale}, 1, 0, 0, 1, ?, 'an_identifier', '2026-09-16T00:00:00Z')`);
                const water = [-123.2, 48.45] as const;
                observation.run(9200001, 'T65A heading north', ...water, null);
                observation.run(9200002, null, ...water, null);
                remark.run(9200002, 9200002, 'This is T137A');
                observation.run(9200003, null, ...water, null);
                comment.run(9200003, 9200003, 'J pod');
                // out of the map's scope: a killer whale is in scope anywhere, so this one is a harbour seal far out
                observation.run(9200004, 'T65A heading north', -130, 40, null);
                inat.exec('UPDATE observations SET taxon_id = 41708 WHERE id = 9200004');
                // a photo taken down as a copyright infringement
                observation.run(9200005, 'T65A heading north', ...water, null);
                inat.exec(`INSERT INTO observation_photos (id, observation_id, seq, attribution, hidden, license, url)
                    VALUES (9200005, 9200005, 1, 'x', 0, 'cc-by', 'https://www.inaturalist.org/assets/copyright-infringement-square.png')`);
                // voted not a wild animal
                observation.run(9200006, 'T65A heading north', ...water, '[{"metric": "wild", "agree": false}]');
                for (const id of [9200004, 9200005, 9200006]) {
                    comment.run(id, id, 'J pod');
                    remark.run(id, id, 'This is T137A');
                }
            } finally { inat.close(); }
            await deriveOccurrences(snapshot, mirrors, null, null, null, FIXTURE_MASK);
            const rows = await withStore(snapshot, async conn => (await conn.runAndReadAll(`
                SELECT id, doc->>'direction', array_to_string(identifiers, ', '),
                       array_to_string(list_transform(claims, lambda c: c.code || ' in ' || c.origin), ', ')
                FROM store.build.occurrences WHERE id LIKE 'inaturalist:92%' ORDER BY id`)).getRows());
            expect(rows).toEqual([
                ['inaturalist:9200001', 'north', 'T65A', 'T65A in report'],
                ['inaturalist:9200002', null, 'T137A', 'T137A in identification'],
                ['inaturalist:9200003', null, 'J pod', 'J pod in comment'],
            ]);
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    }, 120_000);

    // A report filed as a population is one of its page's reports, whether or not it names an
    // animal or a group (salish-ho99), unless its text names only animals of other
    // populations: then the text is believed (decision 017). Each occurrence here copies the fixture's observation
    // 9000001, which is filed as Bigg's and names T137A and J pod, under an id with no
    // identifier, changing only what it is filed as; the `text:` ones then have text that
    // names the groups listed.
    test('the population pages count the reports filed as the population', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'derive-filed-as-'));
        try {
            const snapshot = path.join(dir, 'snapshot.duckdb');
            await fixtureSnapshot(snapshot);
            await promisify(execFile)('node', [path.join(import.meta.dirname, 'reference.ts'), snapshot]);
            const mirrors = await mirrorsFromSnapshot(snapshot, dir);
            await deriveOccurrences(snapshot, mirrors, null, null, null, FIXTURE_MASK);
            await deriveIdentifierCandidates(snapshot);
            await deriveCatalogue(snapshot, mirrors.inaturalist);
            const filed: [id: string, entity: string][] = [
                ['filed:biggs', 'SSA:0000002'],
                ['filed:southern-resident', 'SSA:0000010'],
                ['filed:deprecated-southern-resident', 'SSA:0000001'],
                ['filed:j-pod', 'SSA:0000020'],
                ['filed:j-clan', 'SSA:0000011'],
                ['filed:resident', 'SSA:0000003'],       // might be a Northern Resident, so on no page
                ['filed:killer-whale', 'SSA:0000900'],
                ['filed:ruled-out', 'SSA:0000010'],
                ['filed:j-pod-ruled-out', 'SSA:0000020'],
            ];
            const [biggs, southernResident, jPod, t137] = [61, 62, 400, 168];
            const named: [id: string, entity: string, groups: number[], present?: boolean][] = [
                ['text:biggs', 'SSA:0000010', [biggs]],             // "Biggs westbound", tagged Southern Resident
                ['text:t137s', 'SSA:0000010', [t137]],
                ['text:j-pod-chasing-biggs', 'SSA:0000010', [jPod, biggs]],
                ['text:not-biggs', 'SSA:0000010', [biggs], false],
                ['text:biggs-ruled-out', 'SSA:0000010', [biggs]],
                ['text:biggs-claim-rejected', 'SSA:0000010', [biggs]],
                ['text:j-pod', 'SSA:0000002', [jPod]],
                ['text:southern-residents', 'SSA:0000020', [southernResident]], // filed as J pod: the text agrees
            ];
            const db = await DuckDBInstance.create(':memory:');
            const conn = await db.connect();
            try {
                await conn.run(`ATTACH '${snapshot}' AS store`);
                for (const [id, entity] of [...filed, ...named])
                    await conn.run(`INSERT INTO store.build.occurrences BY NAME
                        SELECT * REPLACE ('${id}' AS id, json_merge_patch(doc, '{"id": "${id}", "taxon": {"entity_id": "${entity}"}}') AS doc)
                        FROM store.build.occurrences WHERE id = 'inaturalist:9000001'`);
                for (const [id, , groups, present = true] of named) for (const group of groups)
                    await conn.run(`INSERT INTO store.build.occurrence_identifier_candidates BY NAME
                        SELECT * REPLACE ('${id}' AS occurrence_id, NULL AS individual_id, ${group} AS social_group_id,
                                          ${present} AS is_present, NULL AS certainty)
                        FROM store.build.occurrence_identifier_candidates WHERE occurrence_id = 'inaturalist:9000001' LIMIT 1`);
                // a person says these aren't Southern Residents, aren't J pod, or aren't Bigg's
                await conn.run(`INSERT INTO store.public.identifications BY NAME
                    SELECT 'filed:ruled-out' AS occurrence_id, 62 AS social_group_id, false AS is_present, 'rejected' AS status
                    UNION ALL SELECT 'filed:j-pod-ruled-out', 400, false, 'rejected'
                    UNION ALL SELECT 'text:biggs-ruled-out', 61, false, 'validated'
                    UNION ALL SELECT 'text:biggs-claim-rejected', 61, true, 'rejected'`);
            } finally { conn.closeSync(); db.closeSync(); }
            await deriveProfileLinks(snapshot, mirrors);
            const rows = await withStore(snapshot, async c => (await c.runAndReadAll(`
                SELECT doc->>'occurrence_id', CAST(doc->>'ecotype_id' AS INTEGER), doc->>'status', doc->>'certainty'
                FROM store.build.ecotype_occurrences
                WHERE doc->>'occurrence_id' LIKE 'filed:%' OR doc->>'occurrence_id' LIKE 'text:%' OR (doc->>'occurrence_id' = 'inaturalist:9000001' AND doc->>'ecotype_id' = '61')
                ORDER BY ALL`)).getRows());
            expect(rows).toEqual([
                ['filed:biggs', biggs, 'candidate', null],
                ['filed:deprecated-southern-resident', southernResident, 'candidate', null],
                ['filed:j-clan', southernResident, 'candidate', null],
                ['filed:j-pod', southernResident, 'candidate', null],
                ['filed:j-pod', jPod, 'candidate', null],
                ['filed:j-pod-ruled-out', southernResident, 'rejected', null],
                ['filed:j-pod-ruled-out', jPod, 'rejected', null],
                ['filed:ruled-out', southernResident, 'rejected', null],
                ['filed:southern-resident', southernResident, 'candidate', null],
                // filed as Bigg's and naming one of them: still one row
                ['inaturalist:9000001', biggs, 'candidate', null],
                ['text:biggs', biggs, 'candidate', null],
                ['text:biggs-claim-rejected', biggs, 'rejected', null],
                ['text:biggs-claim-rejected', southernResident, 'candidate', null],
                ['text:biggs-ruled-out', biggs, 'validated', null],
                ['text:biggs-ruled-out', southernResident, 'candidate', null],
                ['text:j-pod', southernResident, 'candidate', null],
                ['text:j-pod', jPod, 'candidate', null],
                ['text:j-pod-chasing-biggs', biggs, 'candidate', null],
                ['text:j-pod-chasing-biggs', southernResident, 'candidate', null],
                ['text:j-pod-chasing-biggs', jPod, 'candidate', null],
                ['text:not-biggs', southernResident, 'candidate', null],
                ['text:southern-residents', southernResident, 'candidate', null],
                ['text:southern-residents', jPod, 'candidate', null],
                ['text:t137s', biggs, 'candidate', null],
            ]);
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    }, 120_000);

    // A Maplify occurrence's accuracy is ours, by who placed its point (its collection's
    // `maplify_placement`) and, for a point from the public's phones, where it is (decision 124,
    // salish-quqf.10). The archive carries the same value, with remarks that say which case
    // applied. Points on the fixture's mask as for the iNaturalist floor above. Each new report
    // copies the fixture's Maplify report 1 (a killer whale) and changes what is listed.
    test('Maplify: the accuracy by who placed the point and where it is, in the occurrence and the archive', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'derive-maplify-accuracy-'));
        try {
            const snapshot = path.join(dir, 'snapshot.duckdb');
            await fixtureSnapshot(snapshot);
            await promisify(execFile)('node', [path.join(import.meta.dirname, 'reference.ts'), snapshot]);
            const mirrors = await mirrorsFromSnapshot(snapshot, dir);
            const land: [number, number] = [-122.914, 48.45], near: [number, number] = [-122.924, 48.45],
                  far: [number, number] = [-123.2, 48.45], outside: [number, number] = [-124.5, 50.9];
            const orcaNetwork = '[Orca Network] orcas off the point', phone = 'Orcas off the point';
            const cases: [id: number, source: string, at: [number, number], comments: string][] = [
                [91001, 'whale_alert', land, orcaNetwork],    // staff placed: 1500 wherever it is
                [91002, 'whale_alert', far, orcaNetwork],
                [91003, 'whale_alert', outside, orcaNetwork],
                [91004, 'whale_alert', land, phone],          // Whale Alert, the public's phones: by position
                [91005, 'whale_alert', near, phone],
                [91006, 'whale_alert', far, phone],
                [91007, 'whale_alert', outside, phone],       // outside the mask: 6000, as we cannot tell
                [91008, 'acartia', land, phone],              // filed under no collection: read as the public's phones are, by position
                [91009, 'acartia', far, phone],
            ];
            // a harbour seal near shore is where the report says: only cetaceans are placed seaward
            const seal = [[91010, 'whale_alert', land, phone], [91011, 'acartia', land, phone], [91012, 'whale_alert', far, phone]] as const;
            const sightings = new DatabaseSync(mirrors.maplify);
            try {
                const insert = sightings.prepare(`INSERT INTO sightings
                    SELECT ?, name, scientific_name, ?, ?, number_sighted, created_at, photo_url, ?, is_test, trusted, ?, usernm
                    FROM sightings WHERE id = 1 AND source = 'whale_alert'`);
                for (const [id, source, [lon, lat], comments] of cases) insert.run(id, lon, lat, comments, source);
                const insertSeal = sightings.prepare(`INSERT INTO sightings
                    SELECT ?, name, scientific_name, ?, ?, number_sighted, created_at, photo_url, ?, is_test, trusted, ?, usernm
                    FROM sightings WHERE id = 12 AND source = 'whale_alert'`);
                for (const [id, source, [lon, lat], comments] of seal) insertSeal.run(id, lon, lat, comments, source);
            } finally { sightings.close(); }
            const accuracies = async () => withStore(snapshot, async conn => Object.fromEntries(
                (await conn.runAndReadAll(`SELECT id, doc->>'accuracy', accuracy_basis FROM store.build.occurrences
                    WHERE id LIKE 'maplify:%:910%' ORDER BY id`)).getRows()
                    .map(([id, a, basis]) => [String(id).replace(/^maplify:\w+:/, ''), [a === null ? null : Number(a), basis]])));
            await deriveOccurrences(snapshot, mirrors, null, null, null, FIXTURE_MASK);
            expect(await accuracies()).toEqual({
                '91001': [1500, 'staff'], '91002': [1500, 'staff'], '91003': [1500, 'staff'],
                '91004': [3000, 'near-shore-seaward'], '91005': [3000, 'near-shore-seaward'], '91006': [1500, 'open-water'],
                '91007': [6000, 'position-unknown'],
                '91008': [3000, 'no-collection-seaward'], '91009': [1500, 'no-collection'],
                // a seal is not placed seaward: the shore value, at its point
                '91010': [6000, 'near-shore'], '91011': [6000, 'no-collection'], '91012': [1500, 'open-water'],
            });
            // A partial re-derivation of the Maplify arm reads the mask too
            expect((await deriveOccurrences(snapshot, mirrors, ['maplify_mirror.sightings'], null, null, FIXTURE_MASK)).arms).toEqual(['maplify']);
            expect(Object.values(await accuracies()).map(([a]) => a)).toEqual([1500, 1500, 1500, 3000, 3000, 1500, 6000, 3000, 1500, 6000, 6000, 1500]);
            // A point on shore is the observer's: the occurrence's location is the animals', placed seaward, and
            // `observed_from` is the point as reported (salish-quqf.12). Its place is the place of the animals'.
            const positions = () => withStore(snapshot, async conn => Object.fromEntries(
                (await conn.runAndReadAll(`SELECT id, doc->'location', doc->'observed_from', doc->>'place', location.lon FROM store.build.occurrences
                    WHERE id LIKE 'maplify:%:910%' ORDER BY id`)).getRows()
                    .map(([id, location, from, place, lon]) => [String(id).replace(/^maplify:\w+:/, ''), {location: JSON.parse(String(location)), from: from === null ? null : JSON.parse(String(from)), place, lon: Number(lon)}])));
            const regions = path.join(dir, 'regions.json');
            // a region whose east edge lies between the land point and the water where the animals are placed
            await writeFile(regions, JSON.stringify({features: [{properties: {name: 'West Water'},
                geometry: {type: 'Polygon', coordinates: [[[-125.5, 47], [-122.916, 47], [-122.916, 50.5], [-125.5, 50.5], [-125.5, 47]]]}}]}));
            await deriveOccurrences(snapshot, mirrors, null, regions, null, FIXTURE_MASK);
            const where = await positions();
            for (const id of ['91004', '91008']) {
                expect(where[id]!.from).toEqual({lon: -122.914, lat: 48.45});
                expect(where[id]!.location.lon).toBeLessThan(-122.916);
                expect(where[id]!.place).toBe('West Water'); // the reported point, on land to the east, has none
                expect(where[id]!.lon).toBeCloseTo(where[id]!.location.lon, 4);
            }
            expect(where['91005']!.from).toEqual({lon: -122.924, lat: 48.45});
            for (const id of ['91001', '91002', '91003', '91006', '91007', '91009', '91010', '91011', '91012']) expect(where[id]!.from, id).toBeNull(); // staff, open water, outside, a seal: stay
            expect(where['91010']!.location).toEqual({lon: -122.914, lat: 48.45});
            expect(where['91006']!.location).toEqual({lon: -123.2, lat: 48.45});
            await deriveOccurrences(snapshot, mirrors, null, null, null, FIXTURE_MASK);
            // The archive carries the occurrence's value, and says which case applied
            const archive = await withDwc(snapshot, mirrors, async conn => Object.fromEntries(
                (await conn.runAndReadAll(`SELECT "occurrenceID", "coordinateUncertaintyInMeters", "georeferenceProtocol", "georeferenceRemarks"
                    FROM archive.dwc.occurrences WHERE "occurrenceID" LIKE 'maplify:%:910%' ORDER BY 1`)).getRows()
                    .map(([id, metres, protocol, remarks]) => [String(id).replace(/^maplify:\w+:/, ''), [metres === null ? null : Number(metres), protocol, remarks]])));
            const ours = "coordinateUncertaintyInMeters is SalishSea.io's estimate, not a value the reporter or Maplify stated: the radius we expect to hold the animals nine times in ten, ";
            const protocol = "The position is as the reporter or the reporting organization's staff gave it, and was not measured to the animals.";
            const placedProtocol = "The position was placed by SalishSea.io, about 900 m seaward of the point the reporter gave. Neither was measured to the animals.";
            expect(archive['91001']).toEqual([1500, protocol, ours + "for a point Orca Network's staff placed."]);
            expect(archive['91003']![0]).toBe(1500);
            expect(archive['91004']).toEqual([3000, placedProtocol, ours + "for the position given here, which is about 900 m seaward of a point from a reporter's phone on or near the shore. That point is likely the observer's position, and is in verbatimLatitude and verbatimLongitude."]);
            expect(archive['91006']).toEqual([1500, protocol, ours + "for a point from a reporter's phone well out on the water."]);
            expect(archive['91007']).toEqual([6000, protocol, ours + "for a point from a reporter's phone whose distance from the shore we could not tell."]);
            expect(archive['91008']).toEqual([3000, placedProtocol, ours + "for the position given here, which is about 900 m seaward of the point of a report that names no collection. We treat that point as we do one from a reporter's phone: on or near the shore, it is likely the observer's position, and it is in verbatimLatitude and verbatimLongitude."]);
            expect(archive['91009']).toEqual([1500, protocol, ours + 'for a report that names no collection, so we treat its point as we do one from a reporter\'s phone.']);
            // The archive's position is the placed one where the occurrences step placed the animals, with the reported
            // point kept as text in the verbatim columns; every other record has the reported point and no verbatim
            const positions2 = await withDwc(snapshot, mirrors, async conn => Object.fromEntries(
                (await conn.runAndReadAll(`SELECT "occurrenceID", "decimalLatitude", "decimalLongitude", "verbatimLatitude", "verbatimLongitude",
                           "verbatimCoordinateSystem", "verbatimSRS", "georeferencedBy"
                    FROM archive.dwc.occurrences WHERE "occurrenceID" LIKE 'maplify:%:910%' ORDER BY 1`)).getRows()
                    .map(([id, lat, lon, vlat, vlon, system, srs, by]) => [String(id).replace(/^maplify:\w+:/, ''), [Number(lat), Number(lon), vlat, vlon, system, srs, by]])));
            for (const id of ['91004', '91005', '91008']) {
                expect(positions2[id]![2]).toBe('48.45');
                expect(positions2[id]![3]).toBe(id === '91005' ? '-122.924' : '-122.914');
                expect(positions2[id]!.slice(4)).toEqual(['decimal degrees', 'WGS84', 'SalishSea.io']); // only a placed record says how it was written, and who placed it
                expect(positions2[id]![1] as number).toBeLessThan(-122.916); // west, out to sea: the land is to the east here
                expect(Math.abs((positions2[id]![0] as number) - 48.45)).toBeLessThan(0.01);
            }
            for (const id of ['91001', '91006', '91007', '91009', '91010']) expect(positions2[id]!.slice(2), id).toEqual([null, null, null, null, null]);
            expect(positions2['91006']!.slice(0, 2)).toEqual([48.45, -123.2]);
            // every Maplify record states a value and says which case applied, or neither
            const mismatched = await withDwc(snapshot, mirrors, async conn => (await conn.runAndReadAll(`
                SELECT "occurrenceID" FROM archive.dwc.occurrences WHERE "occurrenceID" LIKE 'maplify:%'
                  AND (coalesce("coordinateUncertaintyInMeters", 0) > 0) <> ("georeferenceRemarks" IS NOT NULL)`)).getRows());
            expect(mismatched).toEqual([]);
            const stated = await withDwc(snapshot, mirrors, async conn => (await conn.runAndReadAll(`
                SELECT count(*) FROM archive.dwc.occurrences WHERE "occurrenceID" LIKE 'maplify:%' AND "coordinateUncertaintyInMeters" IS NULL`)).getRows()[0]![0]);
            expect(Number(stated)).toBe(0);
            // Without the mask, a staff point is as before, and the public's phones have the wide value
            await deriveOccurrences(snapshot, mirrors, null);
            expect(Object.values(await accuracies())).toEqual([
                [1500, 'staff'], [1500, 'staff'], [1500, 'staff'],
                [6000, 'position-unknown'], [6000, 'position-unknown'], [6000, 'position-unknown'], [6000, 'position-unknown'],
                [6000, 'no-collection'], [6000, 'no-collection'],
                [6000, 'position-unknown'], [6000, 'no-collection'], [6000, 'position-unknown']]);
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    }, 120_000);

    // build.detections (salish-fizm.1, decision 122): each Orcasound detection marked as a
    // whale, whether an OrcaHello moderator or a confirmed bout has confirmed or rejected it, and the
    // taxon that gives. One detection for each case of the order, in fixtures/twins/detections/:
    // mirrors.json holds the two mirrors' rows, expected.csv what each derives. The twin bouts
    // here are 001 (J pod, probable: confirmed) and 002 (an orca, only possible: unconfirmed).
    test('build.detections: the confirmation and taxon rule of decision 122, a case at a time', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'derive-detections-'));
        try {
            const snapshot = path.join(dir, 'snapshot.duckdb');
            await fixtureSnapshot(snapshot);
            await promisify(execFile)('node', [path.join(import.meta.dirname, 'reference.ts'), snapshot]);
            const mirrors = await mirrorsFromSnapshot(snapshot, dir);
            expect((await deriveOccurrences(snapshot, mirrors, null)).arms).toBe('all');
            const columns = `id, strftime(timezone('UTC', observed_at), '%Y-%m-%d %H:%M:%S+00') AS observed_at, feed_id, source, detector_claim, orcahello_answer,
                bout_id, taxon_entity, confirmation, basis`;
            const expected = path.join(import.meta.dirname, 'fixtures', 'twins', 'detections', 'expected.csv');
            expect(await withStore(snapshot, conn => rowsOnOneSide(conn,
                `SELECT * FROM read_csv('${expected}', header = true, all_varchar = true, nullstr = '')`,
                `SELECT ${columns} FROM store.build.detections`))).toEqual([]);
            const query = (sql: string) => withStore(snapshot, async conn => (await conn.runAndReadAll(sql)).getRows());
            // A vessel, another sound and a hidden detection are in the mirror and not here.
            expect(await query(`SELECT count(*) FROM store.build.detections WHERE id IN
                ('orcasound:det_T08', 'orcasound:det_T09', 'orcasound:det_T16')`)).toEqual([[0n]]);
            // Where the hydrophone is, and how far it hears (decision 077)
            expect(await query(`SELECT location.lon, location.lat, accuracy FROM store.build.detections WHERE id = 'orcasound:det_T01'`))
                .toEqual([[-123.1735, 48.5583, 5000]]);
            // A moderator's tags are kept, lower-cased or not, only once they have answered
            expect(await query(`SELECT orcahello_tags FROM store.build.detections WHERE id = 'orcasound:det_T12'`))
                .toEqual([[{items: ['Whale', 'orca']}]]);
            expect(await query(`SELECT orcahello_tags IS NULL FROM store.build.detections WHERE id = 'orcasound:det_T07'`)).toEqual([[true]]);
            // Nothing the detections add reaches the occurrences, which the twins check as before
            expect(await query(`SELECT count(*) FROM store.build.occurrences WHERE id LIKE 'orcasound:det%'`)).toEqual([[0n]]);

            // A bout that confirms two cetacean species gives the one the detector's claim is
            // under, else the lowest register identifier. One more bout at Bush Point, an orca and a
            // humpback both certain, with three unanswered detections in it.
            const orcasound = new DatabaseSync(mirrors.orcasound);
            try {
                orcasound.exec(`
                    INSERT INTO bouts (id, feed_id, feed_name, lon, lat, started_at, ended_at, title, category)
                        VALUES ('bout_twin0000000000000003', 'feed_02u8r4EOo8cuSHdC7xDqMI', 'Bush Point', -122.6040035, 48.0336664,
                        '2026-09-20T10:00:00Z', '2026-09-20T11:00:00Z', 'Two species', 'biophony');
                    INSERT INTO bout_entities (bout_id, entity_id, certainty) VALUES ('bout_twin0000000000000003', 'SSA:0000900', 'certain'),
                        ('bout_twin0000000000000003', 'SSA:0000901', 'certain');
                    -- and one that spans the same moments, started earlier, whose orca is only possible:
                    -- the detections fall in both, and take the bout that confirms
                    INSERT INTO bouts (id, feed_id, feed_name, lon, lat, started_at, ended_at, title, category)
                        VALUES ('bout_twin0000000000000004', 'feed_02u8r4EOo8cuSHdC7xDqMI', 'Bush Point', -122.6040035, 48.0336664,
                        '2026-09-20T09:50:00Z', '2026-09-20T11:10:00Z', 'Faint', 'biophony');
                    INSERT INTO bout_entities (bout_id, entity_id, certainty) VALUES ('bout_twin0000000000000004', 'SSA:0000900', 'possible')`);
            } finally { orcasound.close(); }
            const detections = new DatabaseSync(mirrors.detections!.orcasite);
            const orcahello = new DatabaseSync(mirrors.detections!.orcahello);
            try {
                const detection = detections.prepare(`INSERT INTO detections (id, feed_id, timestamp, source, category, listener_count, visible, orcahello_id)
                    VALUES (?, 'feed_02u8r4EOo8cuSHdC7xDqMI', ?, ?, 'whale', 0, 1, ?)`);
                detection.run('det_T20', '2026-09-20T10:10:00.000000Z', 'machine', 'oh-t20');
                detection.run('det_T21', '2026-09-20T10:20:00.000000Z', 'machine', 'oh-t21');
                detection.run('det_T22', '2026-09-20T10:30:00.000000Z', 'human', null);
                const row = orcahello.prepare(`INSERT INTO detections (id, location_id, timestamp, model_id, ai_model, global_prediction_label, reviewed, found, tags, annotations)
                    VALUES (?, 'rpi_bush_point', '2026-09-20T10:10:00Z', ?, ?, ?, 0, 'No', '[]', '[]')`);
                row.run('oh-t20', 'FastAI', 'OrcaHello', '');
                row.run('oh-t21', 'davethaler/whale-call-detector', 'PODS-AI', 'humpback');
            } finally { detections.close(); orcahello.close(); }
            // the orcasound arm alone is re-derived, and build.detections follows it
            expect((await deriveOccurrences(snapshot, mirrors, ['orcasound.bouts'])).arms).toEqual(['orcasound']);
            expect(await query(`SELECT id, taxon_entity, confirmation, basis, bout_id FROM store.build.detections
                WHERE id IN ('orcasound:det_T20', 'orcasound:det_T21', 'orcasound:det_T22') ORDER BY id`)).toEqual([
                // a Southern Resident detector's claim is under the orca
                ['orcasound:det_T20', 'SSA:0000900', 'confirmed', 'bout', 'bout_twin0000000000000003'],
                // a PODS-AI humpback
                ['orcasound:det_T21', 'SSA:0000901', 'confirmed', 'bout', 'bout_twin0000000000000003'],
                // a listener's whale is under neither: the lowest identifier
                ['orcasound:det_T22', 'SSA:0000900', 'confirmed', 'bout', 'bout_twin0000000000000003'],
            ]);
            // a change only to the detections' mirrors re-derives the same arm, and only it
            expect((await deriveOccurrences(snapshot, mirrors, ['orcahello.detections'])).arms).toEqual(['orcasound']);

            // A store that has build.occurrences but no build.detections, as one built before they
            // existed does, is derived whole even when told only a native input changed.
            const drop = async (sql: string) => {
                const db = await DuckDBInstance.create(':memory:');
                const conn = await db.connect();
                try { await conn.run(`ATTACH '${snapshot}' AS store`); await conn.run(sql); } finally { conn.closeSync(); db.closeSync(); }
            };
            await drop('DROP TABLE store.build.detections');
            expect((await deriveOccurrences(snapshot, mirrors, ['public.observations'])).arms).toBe('all');
            const kept = await query('SELECT count(*) FROM store.build.detections');
            expect(Number(kept[0]![0])).toBe(16);

            // A failure building them costs them, not the occurrences: the mirror has lost a table,
            // the occurrences are derived as ever, and the last build.detections stays.
            const lost = new DatabaseSync(mirrors.detections!.orcahello);
            try { lost.exec('DROP TABLE detections'); } finally { lost.close(); }
            const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
            expect((await deriveOccurrences(snapshot, mirrors, ['orcasound.bouts'])).arms).toEqual(['orcasound']);
            expect(errors).toHaveBeenCalledWith(expect.stringMatching(/build\.detections: .*not derived this run/));
            expect(await query('SELECT count(*) FROM store.build.detections')).toEqual(kept);
            expect(Number((await query(`SELECT count(*) FROM store.build.occurrences WHERE source = 'orcasound'`))[0]![0])).toBeGreaterThan(0);

            // And before the first ingest has made the mirrors, a derivation still derives the occurrences.
            const early = {...mirrors, detections: {orcasite: path.join(dir, 'not-yet.sqlite'), orcahello: path.join(dir, 'not-yet-either.sqlite')}};
            await drop('DROP TABLE store.build.detections');
            expect((await deriveOccurrences(snapshot, early, null)).arms).toBe('all');
            expect(await query(`SELECT count(*) FROM information_schema.tables WHERE table_schema = 'build' AND table_name = 'detections'`)).toEqual([[0n]]);
            errors.mockRestore();
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    }, 120_000);
});
