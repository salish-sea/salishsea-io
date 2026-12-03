/**
 * Orcasound's detections that changed since an instant, with retry — imperative shell
 * (salish-fizm.1, salish-fizm.5.4).
 *
 * Effectful: reads every page of orcasite's `/api/json/detections/changes`, parsing each
 * with the pure core (orcasound-detections.ts) as it goes, and returns the whole answer or
 * throws. Its caller is the read-path build's ingest
 * (scripts/read-path/ingest-orcasound-detections.ts), which writes nothing on a throw.
 *
 * `/changes` orders detections by `updated_at` and then id, and pages by a cursor: each
 * `links.next` asks for what comes after the last row of its page. That makes a read
 * complete without a count. A detection that exists throughout the read is returned, and
 * one that changes while it is read moves to the end and is returned again, later.
 * Only a deletion goes unreported (orcasite deletes none but an admin's).
 */

import { fetchJsonWithRetry, type Logger } from './fetch-json.ts';
import { parseDetectionsPage, type NormalizedDetection, type NormalizedFeed } from './orcasound-detections.ts';

const ORIGIN = 'https://live.orcasound.net';

/** More pages than a read could plausibly need at 1000 a page (41 for every detection on 2026-12-03): a runaway `next` link. */
const MAX_PAGES = 200;

/**
 * Sparse fieldsets keep a page to what the core reads, and leave out `description` and
 * `source_ip`. `page[limit]` is orcasite's maximum. With `since`, only what changed at or
 * after that instant; without it, every detection.
 */
export function changesUrl(since: string | null): string {
    return `${ORIGIN}/api/json/detections/changes?page[limit]=1000` +
        (since === null ? '' : `&filter[updated_at][greater_than_or_equal]=${since}`) +
        '&include=feed' +
        '&fields[detection]=timestamp,source,category,listener_count,visible,idempotency_key,feed_id,candidate_id,updated_at' +
        '&fields[feed]=name,location_point';
}

export type DetectionChanges = {
    /** Each detection read, once, as its latest page gave it. */
    readonly detections: readonly NormalizedDetection[];
    readonly feeds: readonly NormalizedFeed[];
    readonly pages: number;
};

/**
 * The detections that changed at or after `since`, or every one when it is null; or a
 * throw. Follows `links.next` until it is null, refusing to leave orcasite's origin and
 * refusing more than MAX_PAGES. Refuses a row that changed before `since`: the filter was
 * ignored, and the read is not what was asked for.
 */
export async function fetchChanges(since: string | null, log: Logger): Promise<DetectionChanges> {
    const byId = new Map<string, NormalizedDetection>();
    const feeds = new Map<string, NormalizedFeed>();
    let url: string | null = changesUrl(since);
    let pages = 0;

    while (url !== null) {
        if (!url.startsWith(`${ORIGIN}/`)) throw new Error(`orcasite next link left its origin: ${url}`);
        if (pages >= MAX_PAGES) throw new Error(`orcasite pagination exceeded ${MAX_PAGES} pages`);
        const raw = await fetchJsonWithRetry(url, { name: 'orcasite', accept: 'application/vnd.api+json' }, log);
        const result = parseDetectionsPage(raw);
        if (!result.ok) throw new Error(`orcasound detections parse failed on page ${pages + 1}: ${result.error}`);
        pages++;
        for (const d of result.detections) {
            // orcasite writes every updated_at with six decimals and a Z, so text compares as time does
            if (since !== null && d.updatedAt < since)
                throw new Error(`orcasite returned ${d.id}, changed at ${d.updatedAt}, for changes since ${since}; nothing written`);
            // a later page holds a later version
            byId.set(d.id, d);
        }
        for (const f of result.feeds) feeds.set(f.id, f);
        log('orcasound detections page', { page: pages, detections: result.detections.length, next: result.next !== null });
        url = result.next;
    }

    return { detections: [...byId.values()], feeds: [...feeds.values()], pages };
}
