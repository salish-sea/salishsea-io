/**
 * The walk along a day's links (decision 134): how the reports' `follows` and `meets` make a
 * track's line, its chains, the chain the head is on, the route to its latest report, and the
 * bouts its ties run to. The map (src/segments.ts), the build (scripts/read-path/occurrence-days.ts)
 * and the preview-card renderer (infra/lib/card-renderer/caption.ts) all walk a track this way, so
 * it is written once.
 *
 * The card renderer is compiled by infra's `tsc` as CommonJS and can't import from src/, so it
 * holds a copy of this file, infra/lib/card-renderer/track-links.ts, which src/track-links.test.ts
 * holds byte for byte to this one. Edit this file and copy it over the other. That is why it
 * imports nothing and keeps to ES2022, which is what infra compiles to.
 *
 * Each caller has its own type of report, so the walk reads a report only through a `Shape`,
 * which the caller fills from its own fields.
 */

/** What the walk reads of a report, as each caller's type holds it. */
export interface Shape<R> {
  id(report: R): string;
  /** When it was made, in epoch milliseconds. */
  at(report: R): number;
  /** When it ended: a bout's end, else when it was made. */
  endsAt(report: R): number;
  /** An area, not a point: a bout, the range where the animals were (decision 126). */
  isArea(report: R): boolean;
  /** Only relays what a hydrophone heard (decision 128). */
  isRelayed(report: R): boolean;
  /** The id of the report it follows, and of the one it meets, as the day file names them. */
  follows(report: R): string | undefined;
  meets(report: R): string | undefined;
  /** Whether the build published it, with its `segment`; a tab's own unpublished sighting is not. */
  published(report: R): boolean;
}

/** What a report follows on its track (decision 134): the report it follows, and the second one it meets. */
export type Link<R> = {follows?: R, meets?: R};

/** A day's links, by report id, and the reports at which a track forks (`makeLinks`). */
export type Links<R> = {
  of: ReadonlyMap<string, Link<R>>;
  forks: ReadonlySet<string>;
};

/**
 * A chain of a track: its reports, oldest first; the areas on it that may not end it; and whether
 * it holds the track's oldest report, so begins the track's first branch, whose start tie is the track's.
 */
export type Chain<R> = {reports: R[], notEnd: ReadonlySet<string>, first: boolean};

/** How long a fork's branch may reach back, and how long a branch must be quiet to be met (decision 134). */
export const BRANCH_WINDOW_MS = 60 * 60 * 1000;

/** The walk, over reports of the shape given. */
export function trackLinks<R>(shape: Shape<R>) {
  const {id, at, endsAt, isArea, isRelayed} = shape;
  const isSighting = (r: R) => !isArea(r) && !isRelayed(r);

  /** Oldest first; at the same instant, by id, compared by code unit. */
  const oldestFirst = (a: R, b: R): number => at(a) - at(b) || (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0);

  /**
   * The links, and the forks among their reports: a report two reports `follow` within an hour of
   * it. A fork's branch reaches back at most an hour, past the report its own branch had already
   * gone on to, so both come within the hour. A meet is not a fork: a sighting that meets another
   * branch does so through `meets`, or, where it had nothing else to follow, through `follows`;
   * either way the branch it meets was quiet for the hour after the report it meets, so when that
   * branch goes on, its next report comes later than that.
   */
  function makeLinks(entries: Iterable<readonly [R, Link<R>]>): Links<R> {
    const of = new Map<string, Link<R>>();
    const soon = new Map<string, number>();
    for (const [report, link] of entries) {
      of.set(id(report), link);
      const {follows} = link;
      if (follows && at(report) - at(follows) <= BRANCH_WINDOW_MS) soon.set(id(follows), (soon.get(id(follows)) ?? 0) + 1);
    }
    const forks = new Set<string>();
    for (const [report, n] of soon) if (n > 1) forks.add(report);
    return {of, forks};
  }

  /** Each report following the one before it, oldest first and then by id: today's tracks, and the drawing's fallback. */
  function timeOrderLinks(reports: readonly R[]): [R, Link<R>][] {
    const sorted = [...reports].sort(oldestFirst);
    return sorted.map((report, i) => [report, i > 0 ? {follows: sorted[i - 1]!} : {}]);
  }

  /**
   * The links of a day's tracks, as the reports' `follows` and `meets` say them. A track keeps its
   * published reports' links, except one that names a report here that is not older (by time, then
   * by id, as the join orders them), which a contributor's moving a report's time can cause:
   * that link is dropped. A link to a report that is not here is dropped too, and the report
   * begins a line: a region shows whole groups (decision 022, as amended), so that is a group's
   * first hop, from a report of another group the region left out. A track no published report of
   * which has a `follows`, as a day file from before the field is, is linked in time order.
   *
   * A tab's own unpublished sighting (decision 111), and a published report that lost its `follows`
   * because it named a newer report, are put in place oldest first. The candidates to follow are
   * the newest reports of each branch as of that report's time: those older than it that no older
   * report follows. It follows the one nearest by `distance` (the browser has no water mask, so
   * the straight line), or the newest where none is given or measurable; the report that followed
   * that one after it follows it instead. On a track that does not fork there is one candidate,
   * so that is time order.
   */
  function dayLinks(tracks: readonly (readonly R[])[], distance?: (a: R, b: R) => number | null): Links<R> {
    const byId = new Map<string, R>();
    for (const track of tracks) for (const r of track) byId.set(id(r), r);
    const held = (target: string | undefined) => target === undefined ? undefined : byId.get(target);
    const newer = (report: R, target: R | undefined) => target !== undefined && oldestFirst(target, report) >= 0;
    const entries: [R, Link<R>][] = [];
    for (const reports of tracks) {
      const published = reports.filter(shape.published);
      if (!published.some(r => shape.follows(r) !== undefined)) { entries.push(...timeOrderLinks(reports)); continue; }
      const of = new Map<string, Link<R>>();
      const replace = new Set<string>();
      for (const r of published) {
        let follows = held(shape.follows(r)), meets = held(shape.meets(r));
        if (newer(r, follows)) { follows = undefined; replace.add(id(r)); }
        if (newer(r, meets)) meets = undefined;
        of.set(id(r), {...(follows && {follows}), ...(meets && {meets})});
      }
      const sorted = [...reports].sort(oldestFirst);
      sorted.forEach((own, i) => {
        if (shape.published(own) && !replace.has(id(own))) return;
        const older = sorted.slice(0, i);
        const followed = new Set<string>();
        for (const o of older) { const f = of.get(id(o))?.follows; if (f) followed.add(id(f)); }
        const candidates = older.filter(c => !followed.has(id(c)));
        let before: R | undefined;
        let best = Infinity;
        for (const c of candidates) {
          const d = distance?.(c, own) ?? Infinity;
          // Ties, and no measure at all, go to the newest: candidates run oldest first.
          if (before === undefined || d <= best) { before = c; best = d; }
        }
        // Before the track's oldest report, the first published report that begins a line follows it.
        const later = sorted.slice(i + 1);
        const next = before
          ? later.filter(r => of.get(id(r))?.follows === before)
          : later.filter(r => of.has(id(r)) && !replace.has(id(r)) && of.get(id(r))!.follows === undefined).slice(0, 1);
        of.set(id(own), {...of.get(id(own)), ...(before && {follows: before})});
        for (const r of next) of.set(id(r), {...of.get(id(r)), follows: own});
      });
      for (const r of sorted) entries.push([r, of.get(id(r)) ?? {}]);
    }
    return makeLinks(entries);
  }

  /**
   * Where a hop to `report` starts (decisions 113, 126 and 134): the nearest sighting back along
   * its `follows` (or its `meets`), past any bout or relayed report, which the line does not run
   * through; with the bouts it passed, whose ranges the line must pass through, and how many
   * relayed reports, since the join took a hop to each. No `from` on a track's first sighting.
   */
  function sightingBefore(report: R, links: Links<R>, via: 'follows' | 'meets' = 'follows'): {from?: R, areas: R[], relayed: number} {
    const areas: R[] = [];
    let relayed = 0;
    let cur = links.of.get(id(report))?.[via];
    while (cur && !isSighting(cur)) {
      if (isArea(cur)) areas.push(cur);
      else relayed++;
      cur = links.of.get(id(cur))?.follows;
    }
    return {...(cur && {from: cur}), areas, relayed};
  }

  /**
   * A track's chains: from each of its reports that no other report of it follows, back along
   * `follows` to where the track begins, oldest first. On a track that does not fork there is one,
   * the whole track. A chain stops at the track's edge, so its ties and head stay in the track,
   * though the line runs on along the link. A report met by another branch and followed by nothing
   * still ends a chain: it is the quiet branch's end.
   *
   * A bout on a chain at or before its last fork (`makeLinks`'s, anywhere in the day; a meet is
   * none) was heard while the branches were one, so it ends neither of them: it is in `notEnd`,
   * and `tieAreas` and `endAreaOf` pass it over at the end. Only a chain that holds the track's
   * oldest report has its start tie: where a meet joined two tracks, the later one's is not the
   * track's start.
   */
  function chainsOf(reports: readonly R[], links: Links<R>): Chain<R>[] {
    const members = new Set(reports.map(id));
    const followed = new Set<string>();
    for (const r of reports) {
      const before = links.of.get(id(r))?.follows;
      if (before && members.has(id(before))) followed.add(id(before));
    }
    const oldest = reports.reduce((a, b) => oldestFirst(a, b) <= 0 ? a : b);
    return reports.filter(r => !followed.has(id(r))).map(tip => {
      const chain: R[] = [];
      for (let cur: R | undefined = tip; cur && members.has(id(cur)); cur = links.of.get(id(cur))?.follows) chain.unshift(cur);
      let lastFork = -1;
      chain.forEach((r, i) => { if (links.forks.has(id(r))) lastFork = i; });
      const notEnd = new Set(chain.slice(0, lastFork + 1).filter(isArea).map(id));
      return {reports: chain, notEnd, first: chain.includes(oldest)};
    });
  }

  /**
   * The chain the head, its tie and the half-hour ring are worked out on: the one whose newest
   * sighting is the track's latest, or with no sighting, whose newest report that is not relayed is
   * the latest, or else whose newest report is. On a track that does not fork, the whole track. The
   * first such chain, where two tie.
   */
  function headChain(chains: readonly Chain<R>[]): Chain<R> {
    const newest = (rs: readonly R[]) => rs[rs.length - 1];
    const key = ({reports}: Chain<R>) => [newest(reports.filter(isSighting)), newest(reports.filter(r => !isRelayed(r))), newest(reports)];
    const later = (a: Chain<R>, b: Chain<R>) => {
      const [x, y] = [key(a), key(b)];
      for (let i = 0; i < x.length; i++) {
        if (x[i] === y[i]) continue;
        if (!x[i]) return false;
        if (!y[i]) return true;
        return oldestFirst(x[i]!, y[i]!) > 0;
      }
      return false;
    };
    return chains.reduce((best, chain) => later(chain, best) ? chain : best);
  }

  /**
   * The route the card's "along their path" is measured on, oldest first: to the last report of
   * the head's chain (`headChain`), where the label is, back along `follows`, and at a meet along
   * whichever of `follows` and `meets` reaches back to the earlier beginning. That is the route
   * that covers the most of the group's day: at a meet, the branch the report follows may have
   * begun only shortly before, as on 8 November 2026, where a track that began at 00:30 met one
   * seen since 17:40, and walking back along `follows` alone measured the last hour of eight. A
   * report's beginning is the earliest report it reaches back to by either link, so a meet further
   * back counts too. Where both reach back equally far, `follows`. On a track with no meet, the
   * head's chain. The walk stays in the track, as `chainsOf` does, though a link may lead out.
   */
  function routeTo(reports: readonly R[], links: Links<R>): R[] {
    if (reports.length === 0) return [];
    const members = new Set(reports.map(id));
    const inTrack = (r: R | undefined) => r && members.has(id(r)) ? r : undefined;
    const linksOf = (r: R) => ({follows: inTrack(links.of.get(id(r))?.follows), meets: inTrack(links.of.get(id(r))?.meets)});
    const began = new Map<string, R>();
    const beginning = (r: R): R => {
      const known = began.get(id(r));
      if (known) return known;
      const {follows, meets} = linksOf(r);
      const [viaFollows, viaMeets] = [follows && beginning(follows), meets && beginning(meets)];
      const start = viaFollows && viaMeets ? (at(viaMeets) < at(viaFollows) ? viaMeets : viaFollows) : viaFollows ?? viaMeets ?? r;
      began.set(id(r), start);
      return start;
    };
    const route: R[] = [];
    const head = headChain(chainsOf(reports, links)).reports;
    let cur: R | undefined = head[head.length - 1];
    while (cur) {
      route.unshift(cur);
      const {follows, meets} = linksOf(cur);
      cur = follows && meets ? (at(beginning(meets)) < at(beginning(follows)) ? meets : follows) : follows ?? meets;
    }
    return route;
  }

  /**
   * The area at a chain's end: of those that end after the last sighting starts (all of them,
   * where it has no sighting), the one that ends latest, the later id deciding a tie. A chain
   * needs no second sighting for this, so the half-hour ring can use it too (decision 126).
   * An area in `notEnd`, one heard before the chain's last fork (`chainsOf`), is passed over.
   */
  function endAreaOf(reports: readonly R[], notEnd?: ReadonlySet<string>): R | undefined {
    const sightings = reports.filter(isSighting);
    const lastStart = sightings.length ? at(sightings[sightings.length - 1]!) : -Infinity;
    return reports.filter(isArea).filter(r => endsAt(r) > lastStart && !notEnd?.has(id(r)))
      .reduce<R | undefined>((best, r) => !best || endsAt(r) > endsAt(best) || (endsAt(r) === endsAt(best) && id(r) > id(best)) ? r : best, undefined);
  }

  /**
   * The areas a chain's ties are at, and the sightings they are tied to (decision 126). A bout is
   * at the end if it ends after the last sighting starts, and at the start if it starts before the
   * first sighting does; one long bout can be both. Of several at an end, the one that ends latest
   * (at the start, the one that starts earliest). The build writes the ties on these reports and
   * the map and the card read them from these. None for a chain with fewer than two sightings.
   */
  function tieAreas(reports: readonly R[], notEnd?: ReadonlySet<string>): {first?: R, last?: R, end?: R, start?: R} {
    const sightings = reports.filter(isSighting);
    if (sightings.length === 0) return {};
    const first = sightings[0]!, last = sightings[sightings.length - 1]!;
    if (sightings.length < 2) return {first, last};
    const end = endAreaOf(reports, notEnd);
    const start = reports.filter(isArea).filter(r => at(r) < at(first))
      .reduce<R | undefined>((best, r) => !best || at(r) < at(best) || (at(r) === at(best) && id(r) < id(best)) ? r : best, undefined);
    return {first, last, ...(end && {end}), ...(start && {start})};
  }

  return {oldestFirst, isSighting, makeLinks, timeOrderLinks, dayLinks, sightingBefore, chainsOf, headChain, routeTo, endAreaOf, tieAreas};
}
