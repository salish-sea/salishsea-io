/**
 * Which file of the read-path id index holds an occurrence id (decision 056).
 *
 * A `?o=<id>` link names a sighting but not its day, and on the static read path
 * nothing can be asked. So the build writes an index — id to Pacific day — split
 * into ID_SHARDS small files by this hash of the id, and the browser opens one.
 * The build (scripts/read-path/occurrence-ids.ts) and the browser (read-path.ts)
 * both import this, so they cannot disagree about where an id lives.
 *
 * FNV-1a, 32-bit, over the id's UTF-16 code units: tiny, dependency-free, the
 * same in Node and every browser, and spreads short similar strings
 * ("maplify:1", "maplify:2") evenly. Not for anything adversarial — an id can at
 * worst choose its own shard.
 */

export const ID_SHARDS = 256;

export function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** The shard's name: two lowercase hex digits, "00" to "ff". */
export function idShard(id: string): string {
  return (fnv1a32(id) % ID_SHARDS).toString(16).padStart(2, '0');
}

/**
 * Whether an id is a Maplify sighting named the way it was until decision 112: `maplify:`
 * and the number alone. Maplify numbers sightings within a source, so the number alone can
 * mean two sightings, and an occurrence is now `maplify:<source>:<number>`. A link written
 * in the old form is looked up in the aliases (`aliases/<shard>.json`, below) instead.
 */
export function isLegacyMaplifyId(id: string): boolean {
  return /^maplify:\d+$/.test(id);
}

/**
 * The aliases for old-form Maplify ids: for each number that exactly one source uses among
 * `ids`, `maplify:<number>` to the occurrence's id. A number two sources use names nothing
 * (an old link to it was never safe to follow), and so has no alias. Pure; the build
 * (scripts/read-path/occurrence-ids.ts) writes them, one file for each shard of the old id.
 */
export function legacyMaplifyAliases(ids: Iterable<string>): Map<string, string> {
  const named = new Map<string, string | null>();
  for (const id of ids) {
    const m = /^maplify:(.+):(\d+)$/.exec(id);
    if (!m) continue;
    const old = `maplify:${m[2]}`;
    named.set(old, named.has(old) ? null : id);
  }
  const aliases = new Map<string, string>();
  for (const [old, id] of named) if (id !== null) aliases.set(old, id);
  return aliases;
}

/**
 * How to read the build's files for a sighting's lookup: the browser reads them over HTTP
 * (src/read-path.ts), the preview handler from disk (scripts/read-path/preview.ts). Each
 * returns what the file holds, parsed, or null when the build has no such file.
 */
export type OccurrenceReaders<T> = {
  /** `ids/<shard>.json`: the id index's file for a shard, id to day. */
  ids(shard: string): Promise<unknown | null>;
  /** `aliases/<shard>.json`: old-form Maplify ids to the current ones. */
  aliases(shard: string): Promise<unknown | null>;
  /** `days/<day>.json`: that day's occurrences. */
  day(day: string): Promise<T[]>;
};

/** An own property's value: an id comes from a link, and `constructor` must not find an inherited one. */
function ownValue(table: unknown, key: string): unknown {
  return table && typeof table === 'object' && Object.hasOwn(table, key)
    ? (table as Record<string, unknown>)[key]
    : undefined;
}

async function findIndexed<T extends {id: string}>(id: string, read: OccurrenceReaders<T>): Promise<T | null> {
  const day = ownValue(await read.ids(idShard(id)), id);
  if (typeof day !== 'string') return null;
  return (await read.day(day)).find(o => o.id === id) ?? null;
}

/**
 * The occurrence an id names, from the id index and then that day's file; null when the
 * build has none. An old-form Maplify id the index doesn't hold is looked up in the
 * aliases, and the occurrence returned carries its current id. One function for the
 * browser and the preview handler, so they cannot disagree about which sighting a link names.
 */
export async function findOccurrenceWith<T extends {id: string}>(id: string, read: OccurrenceReaders<T>): Promise<T | null> {
  const found = await findIndexed(id, read);
  if (found || !isLegacyMaplifyId(id)) return found;
  const current = ownValue(await read.aliases(idShard(id)), id);
  return typeof current === 'string' ? findIndexed(current, read) : null;
}
