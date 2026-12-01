/**
 * Draws the fixed set of Orca Network reports that the place finder is scored against, with the
 * point Orca Network's staff placed each one at (salish-quqf.8, step 1b). Run once; the rows are
 * never redrawn, so later versions of the finder are scored on the same reports. The finder has
 * changed since, so this script no longer draws the same set; to see how it was drawn, run it as
 * it was at commit 5342d29.
 *
 *   node scripts/gold/staff-points.ts <maplify.sqlite> <out.json>
 *
 * A report is in the set when it is filed under Orca Network by the build's rules (a leading
 * bracket tag, data/reference/maplify-collection-rules.tsv) and either:
 *  - the place finder as it was when the set was drawn, the Facebook demo's at commit 5342d29,
 *    finds any place in its text, observers' names in parentheses included, or a name it can't place:
 *    a rule looser than any finder to be tested, so the set
 *    also holds the reports a later finder gets right by finding less; or
 *  - it is in a seeded draw of 200 from all of Orca Network's reports with text, for a person to
 *    label which places the text names, so that misses can be counted.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { reportText } from '../../src/sighting-text.ts';
// @ts-expect-error the demo is plain JavaScript, with no declarations
import { loadPlaces } from '../../tools/facebook-demo/places.mjs';

const SEED = 20261130;
const DRAWN = 200;

/** The bracket tags the build files under Orca Network (collection 1). */
function orcaNetworkTags(): Set<string> {
    const [head, ...rows] = readFileSync(new URL('../../data/reference/maplify-collection-rules.tsv', import.meta.url), 'utf8')
        .trim().split('\n').map(l => l.split('\t'));
    const at = (c: string) => head!.indexOf(c);
    // A quoted value keeps its whitespace (data/README.md): '" Orca Network"' is ' Orca Network'.
    const value = (v: string) => v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v;
    return new Set(rows.filter(r => r[at('match_kind')] === 'bracket' && r[at('collection_id')] === '1').map(r => value(r[at('match_value')]!)));
}

/** A seeded shuffle (scripts/gold/behaviour.ts's), so the draw is the same on every run. */
function sample<T>(xs: T[], n: number, seed: number): T[] {
    const a = [...xs];
    let s = seed;
    for (let i = a.length - 1; i > 0; i--) {
        s = (s * 1103515245 + 12345) % 2 ** 31;
        const j = s % (i + 1);
        [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a.slice(0, n);
}

type Sighting = {id: number, source: string, created_at: string, lon: number, lat: number, comments: string};

async function main(mirror: string, out: string) {
    const tags = orcaNetworkTags();
    const db = new DatabaseSync(mirror, {readOnly: true});
    const all = db.prepare('SELECT id, source, created_at, lon, lat, comments FROM sightings WHERE is_test = 0 AND comments IS NOT NULL ORDER BY source, id')
        .all() as Sighting[];
    const reports = all
        .filter(s => tags.has(/^\[([^\]]+)\]/.exec(s.comments)?.[1] ?? ''))
        .map(s => ({...s, text: reportText(s.comments)}))
        .filter(s => s.text);
    const find: (text: string) => {name: string, unknown?: boolean}[] = await loadPlaces();
    const drawn = new Set(sample(reports, DRAWN, SEED).map(s => `${s.source}\t${s.id}`));
    const rows = reports.flatMap(s => {
        const found = find(s.text);
        const isDrawn = drawn.has(`${s.source}\t${s.id}`);
        if (!found.length && !isDrawn) return [];
        return [{
            maplify_source: s.source, maplify_id: s.id, created_at: s.created_at, lon: s.lon, lat: s.lat,
            comment: s.comments, text: s.text, matched: found.length > 0, drawn: isDrawn,
            // what a person reads the text to name, for the drawn rows only; null until labelled
            ...(isDrawn ? {places: null} : {}),
        }];
    });
    writeFileSync(out, JSON.stringify(rows, null, 1) + '\n');
    console.log(`${reports.length} Orca Network reports with text; ${rows.filter(r => r.matched).length} matched, ${DRAWN} drawn, ${rows.length} rows`);
}

const [mirror, out] = process.argv.slice(2);
if (!mirror || !out) {
    console.error('usage: staff-points.ts <maplify.sqlite> <out.json>');
    process.exit(1);
}
await main(mirror, out);
