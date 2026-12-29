/**
 * How many people are listening at each of Orcasound's hydrophones, asked of Orcasound by the
 * browser itself (decision 146), so the number is as new as Orcasound's own record of it.
 *
 * Orcasound saves a hydrophone's count every five minutes, and saves nothing when nobody is
 * listening, so a count that hasn't been replaced in time means nobody rather than "still 12".
 */
const URL_OF_COUNTS = `https://live.orcasound.net/graphql?${new URLSearchParams({query: '{ feeds { slug latestListenerCount { count timestamp } } }'})}`;

/** Five minutes between two counts, and time for Orcasound to save one and for us to ask again. */
const FRESH_MS = 8 * 60_000;
const TIMEOUT_MS = 10_000;

/** Each hydrophone's newest saved count, by its slug. */
export type ListenerCounts = ReadonlyMap<string, {count: number, atMs: number}>;

/** The counts in Orcasound's answer. A hydrophone whose part of it can't be read is left out. */
export function readListenerCounts(body: unknown): ListenerCounts {
  const feeds = (body as {data?: {feeds?: unknown} | null} | null)?.data?.feeds;
  if (!Array.isArray(feeds)) throw new Error('Orcasound\'s answer has no feeds');
  return new Map((feeds as ({slug?: unknown, latestListenerCount?: {count?: unknown, timestamp?: unknown} | null} | null)[]).flatMap(feed => {
    const {count, timestamp} = feed?.latestListenerCount ?? {};
    const atMs = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
    return typeof feed?.slug === 'string' && typeof count === 'number' && !Number.isNaN(atMs) ? [[feed.slug, {count, atMs}] as const] : [];
  }));
}

/** Ask Orcasound. A plain GET, which the browser sends without asking first whether it may. */
export async function fetchListenerCounts(): Promise<ListenerCounts> {
  const response = await fetch(URL_OF_COUNTS, {signal: AbortSignal.timeout(TIMEOUT_MS)});
  if (!response.ok) throw new Error(`Orcasound's listener counts: HTTP ${response.status}`);
  return readListenerCounts(await response.json());
}

/** How many are listening at a hydrophone at `nowMs`: none when its newest count is too old to stand. */
export function listeningAt(counts: ListenerCounts, slug: string, nowMs: number): number {
  const newest = counts.get(slug);
  return newest && nowMs - newest.atMs < FRESH_MS ? newest.count : 0;
}
