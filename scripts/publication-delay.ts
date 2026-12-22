/**
 * How long reports take to reach the site (decision 145, GitHub #1064).
 *
 *   node scripts/publication-delay.ts <arrivals.sqlite> [<days>]
 *
 * Reads a copy of the log the build machine keeps (docs/runbook/read-path-build.md says how
 * to fetch one) and prints, for the sightings of the last <days> days (7 unless given), the
 * delay's median, 90th percentile and share within fifteen minutes, by source and collection:
 *
 * - sighting to site: the publication delay;
 * - sighting to Acartia, and Acartia to site: its two parts, for a report Acartia lists.
 *
 * Sources are never added together: an iNaturalist observation is uploaded after the outing,
 * and an Orcasound bout is published once a moderator has reviewed it. A sighting's time is
 * the one its reporter gave. A report still on its way is not counted, so the newest days
 * read a little better than they will turn out.
 */

import { existsSync } from 'node:fs';

import { progress, withArrivals } from './read-path/arrivals.ts';

const TARGET_MINUTES = 15;

type Row = {
    id: string, observed_at: string, collection: string | null,
    first_published_at: string | null, added_at: string | null,
};

export type Delay = {n: number, median: number, p90: number, within: number};
export type Group = {
    group: string,
    total: Delay | null, toAcartia: Delay | null, fromAcartia: Delay | null,
    /** Reports in the group, with or without a time of publication or an Acartia time. */
    reports: number,
};

const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;

/** Nearest-rank percentiles of delays in minutes; null for none. */
export function summarize(delays: readonly number[]): Delay | null {
    if (delays.length === 0) return null;
    const sorted = [...delays].sort((a, b) => a - b);
    const at = (share: number) => sorted[Math.ceil(share * sorted.length) - 1]!;
    return {
        n: sorted.length, median: at(0.5), p90: at(0.9),
        within: sorted.filter(d => d <= TARGET_MINUTES).length / sorted.length,
    };
}

/** `maplify:whale_alert:264315` came by `maplify:whale_alert`; one of our own has a bare uuid. */
export function sourceOf(id: string): string {
    const [provider, source] = id.split(':');
    if (source === undefined) return 'salishsea';
    return provider === 'maplify' ? `maplify:${source}` : provider!;
}

/**
 * Only a sighting made since recording began is counted, `since` or not: an older one first
 * shown now is late by our doing (a backfill) as often as by its reporter's.
 */
export function publicationDelays(log: string, since: string): Group[] {
    const rows = withArrivals(log, db => {
        const began = progress(db, 'began');
        if (began === null) return [];
        return db.prepare(`
            SELECT id, observed_at, collection, first_published_at, added_at
            FROM arrivals LEFT JOIN acartia USING (id) WHERE observed_at >= ?`)
            .all(since > began ? since : began) as Row[];
    });
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
        const group = `${sourceOf(r.id)}${r.collection ? ` (${r.collection})` : ''}`;
        groups.set(group, [...groups.get(group) ?? [], r]);
    }
    return [...groups].map(([group, reports]) => ({
        group,
        reports: reports.length,
        total: summarize(reports.flatMap(r => r.first_published_at ? [minutes(r.observed_at, r.first_published_at)] : [])),
        toAcartia: summarize(reports.flatMap(r => r.added_at ? [minutes(r.observed_at, r.added_at)] : [])),
        fromAcartia: summarize(reports.flatMap(r =>
            r.added_at && r.first_published_at ? [minutes(r.added_at, r.first_published_at)] : [])),
    })).sort((a, b) => b.reports - a.reports);
}

if (import.meta.main) {
    const [log, days = '7'] = process.argv.slice(2);
    if (!log || !existsSync(log) || !(Number(days) > 0)) {
        console.error('usage: publication-delay.ts <arrivals.sqlite> [<days>]');
        process.exit(2);
    }
    const since = new Date(Date.now() - Number(days) * 86_400_000).toISOString();
    console.table(publicationDelays(log, since).flatMap(g =>
        ([['sighting to site', g.total], ['sighting to Acartia', g.toAcartia], ['Acartia to site', g.fromAcartia]] as const)
            .flatMap(([leg, d]) => d === null ? [] : [{
                source: g.group, leg, counted: `${d.n} of ${g.reports}`,
                'median (min)': Math.round(d.median), '90% within (min)': Math.round(d.p90),
                [`within ${TARGET_MINUTES} min`]: `${Math.round(d.within * 100)}%`,
            }])));
}
