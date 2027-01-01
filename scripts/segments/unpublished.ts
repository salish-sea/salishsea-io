/**
 * How often the page puts a sighting the build hasn't published yet on the track the build then
 * puts it on (decision 161):
 *
 *     node scripts/segments/unpublished.ts [--every-report] [--cache <dir>]
 *
 * It reads the day files and the water mask that `node scripts/forecast/run.ts` fetches into
 * node_modules/.cache/forecast, or the same files in another `--cache`. Each whale sighting
 * reported on SalishSea.io is taken out of its day, the day is built without it, `daySegments`
 * places it as the page would, and the answer is compared with the build's over the same reports
 * and the sighting. It is asked twice: over the reports that were there when it was saved (its id
 * is a UUIDv7, which holds that time), and over the whole day. `--every-report` asks it of every
 * whale report from any source instead, over the whole day only.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { travelSpeedFor } from '../../src/constants.ts';
import { dayTracks, markedReport } from '../../src/day-tracks.ts';
import { daySegments, type DistanceM } from '../../src/segments.ts';
import { seaDistanceFor } from '../../src/sea-distance.ts';
import type { Occurrence } from '../../src/types.ts';
import { CACHE } from '../forecast/fetch.ts';
import { loadWaterGrid } from '../read-path/water-mask.ts';

type Doc = Record<string, unknown> & {id: string, provider_slug: string, observed_at: string, taxon: {scientific_name: string | null}};

/** How long another source's report is taken to need to reach the day file. */
const ARRIVES_AFTER_MS = 10 * 60_000;

const {values: {cache, 'every-report': everyReport}} = parseArgs({options: {
    cache: {type: 'string', default: CACHE},
    'every-report': {type: 'boolean', default: false},
}});
const bySea = seaDistanceFor(loadWaterGrid(path.join(cache, 'water-mask.png'), path.join(cache, 'water-mask.json')));

/** When a sighting reported here was saved, from its UUIDv7 id, or null for any other id. */
const savedAt = (id: string): number | null =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-7/.test(id) ? parseInt(id.replaceAll('-', '').slice(0, 12), 16) : null;

const unplaced = ({segment: _s, follows: _f, meets: _m, ...doc}: Doc) => doc as Doc;

/** What the page did, against what the build does. */
function verdict(file: Occurrence[], built: Occurrence[], doc: Doc): string {
    const truth = built.find(o => o.id === doc.id)!;
    const mates = new Set(built.filter(o => o.segment === truth.segment && o.id !== doc.id).map(o => o.id));
    const shown = daySegments([...file, markedReport(unplaced(doc))]).find(s => s.occurrences.some(o => o.id === doc.id))!;
    const others = shown.occurrences.filter(o => o.id !== doc.id);
    if (!others.length) return mates.size ? 'left alone, where the build joins it' : 'left alone, as the build does';
    if (!mates.size) return 'joined, where the build leaves it alone';
    if (!others.some(o => mates.has(o.id))) return 'joined to another track than the build joins it to';
    return shown.links!.of.get(doc.id)?.follows?.id === truth.follows
        ? 'joined as the build does' : 'joined to the right track, its line drawn from another report';
}

const counts = new Map<string, Map<string, number>>();
const days = readdirSync(path.join(cache, 'days')).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
for (const name of days) {
    const docs = (JSON.parse(readFileSync(path.join(cache, 'days', name), 'utf8')) as Doc[])
        .filter(d => travelSpeedFor(d.taxon.scientific_name));
    // The day is built many times over, and the distances are most of the work.
    const measured = new Map<string, number | null>();
    const metres: DistanceM = (a, b) => {
        const key = `${a}|${b}`;
        if (!measured.has(key)) measured.set(key, bySea(a, b));
        return measured.get(key)!;
    };
    // `now` is the build's clock, which a meet of two branches waits on. It is given for every day here,
    // and the build has it only for a day that ended less than an hour ago: on an older day it changes nothing.
    const build = (reports: Doc[], now?: number) =>
        dayTracks(reports.map(unplaced), metres, now === undefined ? {} : {now}).flatMap(s => s.occurrences);
    for (const doc of docs) {
        if (!everyReport && doc.provider_slug !== 'direct') continue;
        const rest = docs.filter(d => d.id !== doc.id), saved = savedAt(doc.id);
        const cases: [string, Doc[], number?][] = [['over the whole day', rest]];
        if (!everyReport && saved !== null) cases.push(['as the day stood when it was saved', rest.filter(d =>
            (savedAt(d.id) ?? Date.parse(d.observed_at) + ARRIVES_AFTER_MS) < saved), saved]);
        for (const [when, there, now] of cases) {
            const got = verdict(build(there, now), build([...there, doc], now), doc);
            const tally = counts.get(when) ?? new Map<string, number>();
            counts.set(when, tally.set(got, (tally.get(got) ?? 0) + 1));
        }
    }
}
if (!counts.size) throw new Error(`no whale sightings to ask about in ${path.join(cache, 'days')}`);
for (const [when, tally] of counts) {
    console.log(`${when}:`);
    for (const [what, n] of [...tally].sort(([, a], [, b]) => b - a)) console.log(`  ${String(n).padStart(6)}  ${what}`);
}
