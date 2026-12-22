/**
 * Save when Acartia first listed each report (decision 145), which divides the delay before a
 * report reaches the site into the part before it was entered and the part after.
 *
 *   node scripts/read-path/record-acartia.ts <arrivals.sqlite>
 *
 * Acartia's public feed holds the last seven days, so a time not saved within a week is lost.
 * fly/build.sh runs this with every scheduled build, and it reads the feed at most once an
 * hour. A read that fails is not retried until the next build.
 */

import { z } from 'zod';

import { inTransaction, progress, setProgress, withArrivals } from './arrivals.ts';

const FEED = 'https://acartia.io/api/v1/sightings/current';
const EVERY_MS = 3_600_000;

/**
 * A row of the feed, as far as we read it. The rows from Conserve.io's Spotter carry Maplify's
 * number for its source `whale_alert`; Maplify's numbers are unique only within a source.
 */
const Row = z.object({
    data_source_name: z.literal('Spotter-API'),
    data_source_id: z.number().int(),
    // 'Wed Dec 16 2026 18:11:09 GMT+0000 (Coordinated Universal Time)'
    ssemmi_date_added: z.string().refine(s => !Number.isNaN(Date.parse(s)), 'not a date'),
});

export type AcartiaTimes = {times: Map<string, string>, skipped: number};

/** When each report was first listed. One that is edited is listed again, with a later time. */
export function acartiaTimes(feed: unknown): AcartiaTimes {
    const times = new Map<string, string>();
    let skipped = 0;
    for (const raw of z.array(z.unknown()).parse(feed)) {
        const row = Row.safeParse(raw);
        if (!row.success) { skipped++; continue; }
        const id = `maplify:whale_alert:${row.data.data_source_id}`;
        const addedAt = new Date(row.data.ssemmi_date_added).toISOString();
        const held = times.get(id);
        if (held === undefined || addedAt < held) times.set(id, addedAt);
    }
    return {times, skipped};
}

/** Whether the feed is due to be read again. */
export function acartiaDue(log: string, now: Date): boolean {
    const last = withArrivals(log, db => progress(db, 'acartia'));
    return last === null || now.getTime() - Date.parse(last) >= EVERY_MS;
}

export function saveAcartiaTimes(log: string, times: ReadonlyMap<string, string>, now: Date): void {
    withArrivals(log, db => inTransaction(db, () => {
        const save = db.prepare(`
            INSERT INTO acartia (id, added_at) VALUES (?, ?)
            ON CONFLICT (id) DO UPDATE SET added_at = min(added_at, excluded.added_at)`);
        for (const [id, addedAt] of times) save.run(id, addedAt);
        setProgress(db, 'acartia', now.toISOString());
    }));
}

if (import.meta.main) {
    const [log] = process.argv.slice(2);
    if (!log) {
        console.error('usage: record-acartia.ts <arrivals.sqlite>');
        process.exit(2);
    }
    const now = new Date();
    if (acartiaDue(log, now)) {
        const response = await fetch(FEED, {signal: AbortSignal.timeout(15_000)});
        if (!response.ok) throw new Error(`Acartia answered ${response.status}`);
        const {times, skipped} = acartiaTimes(await response.json());
        if (times.size === 0 && skipped > 0) throw new Error(`none of Acartia's ${skipped} rows could be read; has the feed changed?`);
        saveAcartiaTimes(log, times, now);
        console.log(`acartia: ${times.size} reports listed${skipped > 0 ? `; ${skipped} rows not read` : ''}`);
    }
}
