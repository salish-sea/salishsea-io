/**
 * Each animal's and matriline's encounters, for its timeline in the map page's sidebar
 * (decision 098).
 *
 *   EXPORT_DIR=… node scripts/read-path/encounters.ts <snapshot.duckdb>
 *
 * Writes $EXPORT_DIR/encounters/individuals/<id>.json and encounters/matrilines/<id>.json,
 * one for every subject with a page (<id> is its register identifier's seven digits, as
 * the page's is), newest first: src/encounter.ts's Encounter. An encounter is one of a
 * day's groups that holds a report of the subject, so it needs every report of that day,
 * not only the subject's: it reads the day files the build wrote ($EXPORT_DIR/days,
 * occurrence-days.ts) and groups each day by the `segment` the build gave each report, as
 * the map does (decision 111), so a timeline's encounters are the map's groups by
 * construction. The browser doing the same would fetch every day file a subject was
 * reported on: 14 MB for T065A5.
 *
 * A subject's reports are its page's links (build.individual_occurrences and
 * build.group_occurrences, deduplicated as the page's are): a matriline's include its
 * sub-lineages' and members' (salish-fwyt.7). The links carry each report's time, which
 * says which day files to read. The directory is replaced whole each run; it reruns
 * whenever a day file or the links change.
 */

import { readFile } from 'node:fs/promises';
import * as path from 'node:path';

import { dedupeOccurrenceLinks, newestFirst as newer } from '../../src/catalog.ts';
import { observedDate } from '../../src/constants.ts';
import { dayEncounters, type CalfFirst, type DayOccurrence, type Encounter, type SubjectReport } from '../../src/encounter.ts';
import { recoverDir, replaceDir } from './replace-dir.ts';
import { readSnapshot, type Doc } from './snapshot-tables.ts';

/** A subject's file, relative to encounters/: `individuals/0010197.json`. */
type SubjectFile = string;

const localPart = (entityId: string) => entityId.replace(/^SSA:/, '');

/**
 * Which subjects each occurrence is a report of: an individual's links and a matriline's,
 * deduplicated as their pages' are (a rejected or absent link isn't one). Every subject
 * with a page is in `files`, so one with no encounters still gets its empty file.
 */
export function subjectReports(
    t: {individuals: Doc[], social_groups: Doc[], individual_occurrences: Doc[], group_occurrences: Doc[], matriline_members: Doc[]},
): {reports: Map<string, SubjectReport<SubjectFile>[]>, files: SubjectFile[], firsts: Map<string, (CalfFirst & {subjects: SubjectFile[]})[]>, dayOf: Map<string, string>} {
    const reports = new Map<string, SubjectReport<SubjectFile>[]>();
    // The Pacific day of each report, from the time its links carry: the day whose file holds it.
    const dayOf = new Map<string, string>();
    const files: SubjectFile[] = [];
    // Each individual's link rows as the build wrote them, for its first report below.
    const rowsOf = new Map<number, Doc[]>();
    const add = (subjects: Doc[], kind: string, links: Doc[], key: string) => {
        const bySubject = new Map<number, Doc[]>();
        for (const l of links) {
            const list = bySubject.get(l[key]);
            if (list) list.push(l);
            else bySubject.set(l[key], [l]);
        }
        for (const s of subjects) {
            const file = `${kind}/${localPart(s['entity_id'])}.json`;
            files.push(file);
            const links = dedupeOccurrenceLinks((bySubject.get(s['id']) ?? []) as never);
            if (kind === 'individuals') rowsOf.set(s['id'], bySubject.get(s['id']) ?? []);
            for (const {occurrence_id, observed_at, via_group, via_member, possibly} of links) {
                if (!dayOf.has(occurrence_id)) dayOf.set(occurrence_id, observedDate(observed_at).toString());
                const report = {subject: file, via_group, ...(via_member ? {via_member} : {}), ...(possibly ? {possibly} : {})};
                const list = reports.get(occurrence_id);
                if (list) list.push(report);
                else reports.set(occurrence_id, [report]);
            }
        }
    };
    add(t.individuals.filter(i => i['entity_id']), 'individuals', t.individual_occurrences, 'individual_id');
    // The matrilines that have pages (profiles.ts's assembleMatrilines).
    add(t.social_groups.filter(g => g['kind'] === 'matriline' && g['entity_id']), 'matrilines', t.group_occurrences, 'social_group_id');
    return {reports, files: files.sort(), firsts: calfFirsts(t, rowsOf), dayOf};
}

/**
 * Each calf's first report (decision 096's notable sighting, salish-fwyt.4.2): the
 * earliest report that names the animal itself rather than its matriline, and not only
 * possibly, for the animal and each matriline with a page that it is in. The register
 * gives a birth year, not a date, and most calves are reported only through their
 * matriline, so this is the first report naming the calf, not the first that saw it. It
 * counts only when the build holds a report of the animal from its birth year (or its
 * birth years, when the register gives a range): otherwise its first report here may not
 * be its first at all, as for an animal born before the sources begin.
 *
 * Read from the link rows, not the page's merged links: a report of the matriline that
 * says "possibly T036B1A" merges into one plain link, since a plain claim outranks a
 * hedged one on a page (decision 054), but it doesn't name the calf.
 */
export function calfFirsts(
    t: {individuals: Doc[], social_groups: Doc[], matriline_members: Doc[]},
    rowsOf: ReadonlyMap<number, readonly Doc[]>,
): Map<string, (CalfFirst & {subjects: SubjectFile[]})[]> {
    const pageOf = new Map(t.social_groups.filter(g => g['kind'] === 'matriline' && g['entity_id'])
        .map(g => [g['id'] as number, `matrilines/${localPart(g['entity_id'])}.json`]));
    const matrilinesOf = new Map<number, SubjectFile[]>();
    for (const m of t.matriline_members) {
        const page = pageOf.get(m['group_id']);
        if (page) (matrilinesOf.get(m['individual_id']) ?? matrilinesOf.set(m['individual_id'], []).get(m['individual_id'])!).push(page);
    }
    const firsts = new Map<string, (CalfFirst & {subjects: SubjectFile[]})[]>();
    for (const i of t.individuals) {
        const born = i['born_earliest'] as number | null;
        const rows = rowsOf.get(i['id']) ?? [];
        const links = dedupeOccurrenceLinks(rows as never);
        if (born == null || !i['entity_id'] || !links.length) continue;
        // newest first, so the last is the earliest
        const year = observedDate(links.at(-1)!.observed_at).year;
        if (year < born || year > (i['born_latest'] ?? born)) continue;
        // The earliest row that names it, plainly, and isn't absent or rejected.
        const first = rows.filter(r => !r['via_group'] && r['certainty'] !== 'possible' && r['is_present'] !== false
                && r['status'] !== 'rejected' && r['occurrence_id'] && r['observed_at'])
            // ties by id, so the same input always marks the same report
            .sort((a, b) => newer(b['observed_at'], a['observed_at']) || (a['occurrence_id'] < b['occurrence_id'] ? -1 : 1)).at(0);
        if (!first) continue;
        const subjects = [`individuals/${localPart(i['entity_id'])}.json`, ...(matrilinesOf.get(i['id']) ?? [])];
        const id = first['occurrence_id'] as string;
        const list = firsts.get(id) ?? firsts.set(id, []).get(id)!;
        list.push({label: i['primary_designation'], born, subjects});
    }
    return firsts;
}

/**
 * Write each subject's encounters under `exportDir/encounters`, from the day files the build
 * wrote under `exportDir/days` (occurrence-days.ts): every day that holds a report of a subject,
 * read one at a time and grouped as the map groups it (`dayEncounters`).
 */
export async function writeEncounters(snapshot: string, exportDir: string): Promise<{subjects: number, encounters: number, days: number}> {
    const outDir = path.join(exportDir, 'encounters');
    await recoverDir(outDir);
    const {reports, files, firsts, dayOf} = await readSnapshot(snapshot, async s =>
        subjectReports(await s.tables(['individuals', 'social_groups', 'individual_occurrences', 'group_occurrences', 'matriline_members'] as const)));

    const bySubject = new Map<SubjectFile, Encounter[]>(files.map(f => [f, []]));
    const counts = {subjects: files.length, encounters: 0, days: 0};
    // Only the days that hold a report of a subject: the Pacific day of each report's time as its
    // links give it, which is the occurrence's, so the day whose file holds it (pacific-day.ts).
    const days = [...new Set([...reports.keys()].map(id => dayOf.get(id)!))].sort();
    const found = new Set<string>();
    for (const d of days) {
        let text: string;
        try {
            text = await readFile(path.join(exportDir, 'days', `${d}.json`), 'utf8');
        } catch (e) {
            throw new Error(`days/${d}.json: a subject's report is on that day, and the day files have none`, {cause: e});
        }
        const rows = JSON.parse(text) as DayOccurrence[];
        for (const r of rows) if (reports.has(r.id)) found.add(r.id);
        counts.days++;
        for (const [subject, encounter] of dayEncounters(d, rows, id => reports.get(id) ?? [], id => firsts.get(id) ?? [])) {
            bySubject.get(subject)!.push(encounter);
            counts.encounters++;
        }
    }
    // A report the links name that no day file holds would be quietly left out of every timeline.
    const lost = [...reports.keys()].filter(id => !found.has(id));
    if (lost.length) throw new Error(`${lost.length} report(s) of a subject are on no day file, as ${lost.slice(0, 3).join(', ')}: the links and the day files disagree`);
    // Newest first, as the timeline lists them.
    const newestFirst = (a: Encounter, b: Encounter) => newer(a.end, b.end) || newer(a.start, b.start);
    await replaceDir(outDir, files.map(f => [f, JSON.stringify(bySubject.get(f)!.sort(newestFirst))]));
    return counts;
}

export async function main(): Promise<void> {
    const [snapshot, ...extra] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || extra.length || !exportDir) {
        console.error('usage: EXPORT_DIR=… encounters.ts <snapshot.duckdb>');
        process.exit(2);
    }
    const {subjects, encounters, days} = await writeEncounters(snapshot, exportDir);
    console.log(`encounters/: ${encounters} encounters on ${days} days, for ${subjects} subjects`);
}

if (import.meta.main) {
    await main();
}
