/**
 * Shell test for fetchChanges: it follows `links.next`, stays on orcasite's origin, keeps
 * the latest version of a detection read twice, and refuses an answer that ignored its
 * filter. Against a stubbed fetch.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changesUrl, fetchChanges } from './fetch-orcasound-detections.ts';

const noopLog = () => {};
const since = '2026-12-03T20:30:00.000000Z';

const feed = { type: 'feed', id: 'feed_1', attributes: { name: 'Lab', location_point: { type: 'Point', coordinates: [-123, 48] } } };
const detection = (id: string, updatedAt = '2026-12-03T20:40:00.000000Z', visible = true) => ({
    type: 'detection', id,
    attributes: { timestamp: '2026-12-03T10:00:00.000000Z', updated_at: updatedAt, source: 'human', category: 'whale',
                  listener_count: 1, visible, idempotency_key: null, feed_id: 'feed_1', candidate_id: 'cand_1' },
});
const page = (rows: unknown[], next: string | null) => JSON.stringify({ data: rows, included: [feed], links: { next } });

function stubFetch(script: Record<string, string>): string[] {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
        asked.push(url);
        const body = script[url];
        if (body === undefined) throw new Error(`unexpected fetch: ${url}`);
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(body) });
    });
    return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe('changesUrl', () => {
    it('asks for what changed since an instant, a thousand at a time, with sparse fieldsets', () => {
        const url = changesUrl(since);
        expect(url).toMatch(/^https:\/\/live\.orcasound\.net\/api\/json\/detections\/changes\?/);
        expect(url).toContain(`filter[updated_at][greater_than_or_equal]=${since}`);
        expect(url).toContain('page[limit]=1000');
        expect(url).toMatch(/fields\[detection\]=[^&]*updated_at/);
        expect(url).toMatch(/fields\[detection\]=[^&]*idempotency_key/);
        // never the listener's free text or the address it came from
        expect(url).not.toMatch(/description|source_ip/);
    });

    it('asks for every detection when there is no since', () => {
        expect(changesUrl(null)).not.toContain('filter');
    });
});

describe('fetchChanges', () => {
    const second = 'https://live.orcasound.net/api/json/detections/changes?page[after]=abc&page[limit]=1000';

    it('follows next links until there is none', async () => {
        const asked = stubFetch({ [changesUrl(since)]: page([detection('det_1'), detection('det_2')], second), [second]: page([detection('det_3')], null) });
        const result = await fetchChanges(since, noopLog);
        expect(asked).toEqual([changesUrl(since), second]);
        expect(result.pages).toBe(2);
        expect(result.detections.map(d => d.id)).toEqual(['det_1', 'det_2', 'det_3']);
        expect(result.feeds.map(f => f.id)).toEqual(['feed_1']);
    });

    it('keeps the later version of a detection that changed while it was read', async () => {
        stubFetch({
            [changesUrl(since)]: page([detection('det_1')], second),
            [second]: page([detection('det_1', '2026-12-03T20:45:00.000000Z', false)], null),
        });
        const result = await fetchChanges(since, noopLog);
        expect(result.detections).toHaveLength(1);
        expect(result.detections[0]).toMatchObject({ visible: false, updatedAt: '2026-12-03T20:45:00.000000Z' });
    });

    it('accepts an answer with nothing in it', async () => {
        stubFetch({ [changesUrl(since)]: page([], null) });
        expect((await fetchChanges(since, noopLog)).detections).toEqual([]);
    });

    it('refuses a detection that changed before since: orcasite ignored the filter', async () => {
        stubFetch({ [changesUrl(since)]: page([detection('det_1', '2019-08-30T20:16:01.000000Z')], null) });
        await expect(fetchChanges(since, noopLog)).rejects.toThrow(/changed at 2019-08-30.* nothing written/);
    });

    it('refuses a detection that changed before since on a later page too', async () => {
        stubFetch({ [changesUrl(since)]: page([detection('det_1')], second), [second]: page([detection('det_2', '2026-12-03T20:29:59.999999Z')], null) });
        await expect(fetchChanges(since, noopLog)).rejects.toThrow(/det_2, changed at 2026-12-03T20:29:59.999999Z/);
    });

    it('refuses a next link that leaves orcasite', async () => {
        stubFetch({ [changesUrl(since)]: page([detection('det_1')], 'https://example.org/detections/changes?page[after]=x') });
        await expect(fetchChanges(since, noopLog)).rejects.toThrow(/left its origin/);
    });

    it('fails the run on a page the core cannot account for', async () => {
        stubFetch({ [changesUrl(since)]: JSON.stringify({ data: [detection('det_1')], included: [], links: {} }) });
        await expect(fetchChanges(since, noopLog)).rejects.toThrow(/parse failed on page 1: detection det_1: feed feed_1 is not in included/);
    });
});
