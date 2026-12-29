/**
 * Draws the mentions of places whose roles are labelled by hand (salish-i1a.3.13): where the
 * animals were, where they were heading, where the observer stood, and so on. The role a rule
 * gives a mention is scored against these labels. Run once; the mentions are never redrawn, so
 * later versions of the rule are scored on the same ones. The draw depends on the place finder as
 * it was when it ran; to see how it was drawn, run it as it was at the commit that added it.
 *
 *   node scripts/gold/place-roles.ts <out.json>
 *
 * A mention is one place the finder places in one of the staff-points reports
 * (scripts/read-path/fixtures/staff-points/), at one span. Two seeded draws, without
 * replacement: 120 mentions with a word before them in their clause that often gives a place a
 * role other than where the animals were ("towards", "from", "of", "on", "for", "via", "past"),
 * and 80 from the rest; then 60 and 40 more, drawn after the rule was written from the first 200,
 * to test it on. The first stratum is weighted so the rarer roles are labelled often
 * enough to count; the second says how often a mention with none of those words has another role.
 */

import { writeFileSync } from 'node:fs';
import { loadFinder } from './place-lists.ts';
import { loadStaffPoints } from './staff-points-score.ts';

const SEED = 20261201;
const CUED = 120, PLAIN = 80;
/** Drawn after the rule was first written from the others, to score it on mentions it wasn't written from. */
const TEST_CUED = 60, TEST_PLAIN = 40;

/** A word that often comes before a place with a role other than where the animals were. */
const CUE = /\b(?:to|towards?|from|of|on|for|via|past|passing|cam|webcam|hydrophone)\b/i;

/** The clause a mention is in, up to the mention: from the last sentence break or comma. */
const clauseBefore = (text: string, at: number) => text.slice(0, at).split(/[.;!?\n,]/).at(-1) ?? '';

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

async function main(out: string) {
    const find = await loadFinder();
    const mentions = loadStaffPoints().flatMap(row => find(row.text)
        .filter(f => !f.unknown && f.lon !== undefined)
        .flatMap(f => f.spans.map(([start, end]) => ({
            maplify_source: row.maplify_source, maplify_id: row.maplify_id, start, end,
            mention: row.text.slice(start, end), name: f.name, kind: f.kind!,
            stratum: CUE.test(clauseBefore(row.text, start)) ? 'cued' : 'plain',
            text: row.text,
        }))));
    // One shuffle per stratum: the first mentions of each are the set the rule was written from,
    // the next ones the set it is tested on.
    const cued = sample(mentions.filter(m => m.stratum === 'cued'), CUED + TEST_CUED, SEED);
    const plain = sample(mentions.filter(m => m.stratum === 'plain'), PLAIN + TEST_PLAIN, SEED + 1);
    const rows = [
        ...[...cued.slice(0, CUED), ...plain.slice(0, PLAIN)].map(m => ({...m, set: 'written from'})),
        ...[...cued.slice(CUED), ...plain.slice(PLAIN)].map(m => ({...m, set: 'tested on'})),
    ].map(m => ({...m, role: null}));
    writeFileSync(out, JSON.stringify(rows, null, 1) + '\n');
    console.log(`${mentions.length} mentions: ${mentions.filter(m => m.stratum === 'cued').length} cued, ${mentions.filter(m => m.stratum === 'plain').length} plain; drew ${rows.length}`);
}

const [out] = process.argv.slice(2);
if (!out) { console.error('usage: node scripts/gold/place-roles.ts <out.json>'); process.exit(1); }
await main(out);
