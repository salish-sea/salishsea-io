/** How many people are listening at a hydrophone (listeners.ts): what is read from Orcasound's answer, and when a count no longer stands. */
import { afterEach, expect, test, vi } from 'vitest';
import { fetchListenerCounts, listeningAt, readListenerCounts } from './listeners.ts';

const AT = '2026-12-22T23:25:00Z', AT_MS = Date.parse(AT);
const feed = (slug: unknown, latestListenerCount: unknown) => ({slug, latestListenerCount});

afterEach(() => { vi.unstubAllGlobals(); });

test('reads each hydrophone\'s newest count, and leaves out one it can\'t read', () => {
  const counts = readListenerCounts({data: {feeds: [
    feed('orcasound-lab', {count: 16, timestamp: AT}), feed('never-heard', null), feed('no-number', {count: '9', timestamp: AT}),
    feed('no-time', {count: 9, timestamp: 'soon'}), feed(null, {count: 9, timestamp: AT}), null,
  ]}});
  expect([...counts]).toEqual([['orcasound-lab', {count: 16, atMs: AT_MS}]]);
});

test('an answer without feeds is an error, not nobody listening', () => {
  for (const body of [null, {}, {data: null}, {errors: [{message: 'no'}]}]) expect(() => readListenerCounts(body)).toThrow('no feeds');
});

test('a count stands until the next has had time to come, since Orcasound saves none when nobody is listening', () => {
  const counts = new Map([['orcasound-lab', {count: 16, atMs: AT_MS}]]);
  expect(listeningAt(counts, 'orcasound-lab', AT_MS + 7 * 60_000)).toBe(16);
  expect(listeningAt(counts, 'orcasound-lab', AT_MS + 8 * 60_000)).toBe(0);
  expect(listeningAt(counts, 'bush-point', AT_MS)).toBe(0);
});

test('asks with a plain GET, and an error page is an error', async () => {
  const fetched = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({data: {feeds: [feed('orcasound-lab', {count: 2, timestamp: AT})]}}));
  vi.stubGlobal('fetch', fetched);
  expect((await fetchListenerCounts()).get('orcasound-lab')!.count).toBe(2);
  const [url, init] = fetched.mock.calls[0]!;
  expect(new URL(url).origin).toBe('https://live.orcasound.net');
  expect(new URL(url).searchParams.get('query')).toContain('latestListenerCount');
  expect(Object.keys(init!)).toEqual(['signal']);
  vi.stubGlobal('fetch', async () => new Response('busy', {status: 503}));
  await expect(fetchListenerCounts()).rejects.toThrow('HTTP 503');
});
