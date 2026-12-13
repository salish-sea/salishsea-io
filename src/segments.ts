import { distance } from '@turf/distance';
import { circle } from '@turf/circle';
import type { Feature, LineString, MultiLineString, Point, Polygon } from 'geojson';
import type { Occurrence } from './types.ts';
import { travelSpeedFor } from './constants.ts';
import { labelForSegment } from './symbology.ts';
import { fromLonLat } from './map-view.ts';
import type { LonLat } from './sea-distance.ts';

const hour_in_ms = 60 * 60 * 1000;

export type Segment = {
  expectedTravelSpeedKmph: number | null;
  lastOccurrenceAt: Date;
  occurrences: Occurrence[];
  taxon: Occurrence['taxon'];
  /**
   * How the day's reports are linked (decision 134), over every report a link of this segment
   * may lead to, its own and those of other segments. The track is drawn along these links.
   * Absent, as for a segment the join made, the segment's reports follow one another in time
   * order (`linksOf`).
   */
  links?: Links;
}

/** What a report follows on its track (decision 134): the report it follows, and the second one it meets. */
export type Link = {follows?: Occurrence, meets?: Occurrence};

/** A day's links, by report id, and the reports at which a track forks (`makeLinks`). */
export type Links = {
  of: ReadonlyMap<string, Link>;
  forks: ReadonlySet<string>;
};

/**
 * The links, and the forks among their reports: a report two reports `follow` within an hour of
 * it (decision 134). A fork's branch reaches back at most an hour, past the report its own branch
 * had already gone on to, so both come within the hour. A meet is not a fork: a sighting that meets
 * another branch does so through `meets`, or, where it had nothing else to follow, through
 * `follows`; either way the branch it meets was quiet for the hour after the report it meets, so
 * when that branch goes on, its next report comes later than that.
 */
function makeLinks(entries: Iterable<readonly [Occurrence, Link]>): Links {
  const of = new Map<string, Link>();
  const soon = new Map<string, number>();
  for (const [report, link] of entries) {
    of.set(report.id, link);
    const {follows} = link;
    if (follows && report.observed_at_ms - follows.observed_at_ms <= BRANCH_WINDOW_MS) soon.set(follows.id, (soon.get(follows.id) ?? 0) + 1);
  }
  return {of, forks: new Set([...soon].filter(([, n]) => n > 1).map(([id]) => id))};
}

/** Each report following the one before it, oldest first and then by id: today's tracks, and the drawing's fallback. */
function timeOrderLinks(reports: readonly Occurrence[]): [Occurrence, Link][] {
  const sorted = reports.toSorted(oldestFirst);
  return sorted.map((report, i) => [report, i > 0 ? {follows: sorted[i - 1]!} : {}]);
}

/** A segment's links: the day's, or its own reports in time order. */
export function linksOf(segment: Segment): Links {
  return segment.links ?? makeLinks(timeOrderLinks(segment.occurrences));
}

/**
 * The links of a day's segments, as the reports' `follows` and `meets` say them (decision
 * 134). A segment takes its published reports' links (those with a `segment`) where some has
 * one and every link names a report that is here and older (by time, then by id, as the join
 * orders them). Otherwise its reports are linked in time order, as a day file from before
 * `follows` is drawn: so are one whose link leads to a report the region left out, and one
 * whose contributor has since moved a report's time.
 *
 * A tab's own unpublished sighting in a segment (decision 111) is put in time order: it
 * follows the report before it, and the next report that followed that one follows it instead.
 * On a track that does not fork, that is time order.
 */
export function dayLinks(segments: readonly Segment[]): Links {
  const byId = new Map(segments.flatMap(s => s.occurrences.map(o => [o.id, o] as const)));
  const older = (report: Occurrence, id: string | undefined) => {
    if (id === undefined) return true;
    const target = byId.get(id);
    return target !== undefined && oldestFirst(target, report) < 0;
  };
  const entries: [Occurrence, Link][] = [];
  for (const {occurrences} of segments) {
    const published = occurrences.filter(o => o.segment !== undefined);
    const linked = published.some(o => o.follows !== undefined)
      && published.every(o => older(o, o.follows) && older(o, o.meets));
    if (!linked) { entries.push(...timeOrderLinks(occurrences)); continue; }
    const of = new Map<string, Link>(published.map(o => [o.id, {
      ...(o.follows !== undefined && {follows: byId.get(o.follows)!}),
      ...(o.meets !== undefined && {meets: byId.get(o.meets)!}),
    }]));
    const sorted = occurrences.toSorted(oldestFirst);
    sorted.forEach((own, i) => {
      if (own.segment !== undefined) return;
      const before = sorted[i - 1];
      const next = sorted.slice(i + 1).find(r => of.has(r.id) && of.get(r.id)!.follows === before);
      of.set(own.id, before ? {follows: before} : {});
      if (next) of.set(next.id, {...of.get(next.id), follows: own});
    });
    entries.push(...sorted.map(o => [o, of.get(o.id)!] as [Occurrence, Link]));
  }
  return makeLinks(entries);
}

/**
 * Where a hop to `report` starts (decisions 113, 126 and 134): the nearest sighting back along
 * its `follows` (or its `meets`), past any bout or relayed report, which the line does not run
 * through; with the bouts it passed, whose ranges the line must pass through, and how many
 * relayed reports, since the join took a hop to each. No `from` on a track's first sighting.
 * The build marks `area_m` and `relays` before it asks.
 */
export function sightingBefore(report: Occurrence, links: Links, via: 'follows' | 'meets' = 'follows'): {from?: Occurrence, areas: Occurrence[], relayed: number} {
  const areas: Occurrence[] = [];
  let relayed = 0;
  let at = links.of.get(report.id)?.[via];
  while (at && (isArea(at) || isRelayed(at))) {
    if (isArea(at)) areas.push(at);
    else relayed++;
    at = links.of.get(at.id)?.follows;
  }
  return {...(at && {from: at}), areas, relayed};
}

/**
 * A chain of a track: its reports, oldest first; the areas on it that may not end it; and whether
 * it holds the track's oldest report, so begins the track's first branch, whose start tie is the track's.
 */
export type Chain = {reports: Occurrence[], notEnd: ReadonlySet<string>, first: boolean};

/**
 * A segment's chains (decision 134): from each of its reports that no other report of it
 * follows, back along `follows` to where the segment begins, oldest first. On a track that
 * does not fork there is one, the whole segment. A chain stops at the segment's edge, so its
 * ties and head stay in the segment, though the line runs on along the link. A report met by
 * another branch and followed by nothing still ends a chain: it is the quiet branch's end.
 *
 * A bout on a chain at or before its last fork (`makeLinks`'s, anywhere in the day; a meet is
 * none) was heard while the branches were one, so it ends neither of them: it is in `notEnd`,
 * and `tieAreas` and `endAreaOf` pass it over at the end. Only a chain that holds the track's
 * oldest report has its start tie: where a meet joined two tracks, the later one's is not the
 * track's start (decision 134).
 */
export function chainsOf(segment: Segment): Chain[] {
  const links = linksOf(segment);
  const members = new Set(segment.occurrences.map(o => o.id));
  const followed = new Set<string>();
  for (const o of segment.occurrences) {
    const before = links.of.get(o.id)?.follows;
    if (before && members.has(before.id)) followed.add(before.id);
  }
  const oldest = segment.occurrences.reduce((a, b) => oldestFirst(a, b) <= 0 ? a : b);
  return segment.occurrences.filter(o => !followed.has(o.id)).map(tip => {
    const reports: Occurrence[] = [];
    for (let at: Occurrence | undefined = tip; at && members.has(at.id); at = links.of.get(at.id)?.follows) reports.unshift(at);
    const lastFork = reports.findLastIndex(r => links.forks.has(r.id));
    return {reports, notEnd: new Set(reports.slice(0, lastFork + 1).filter(isArea).map(r => r.id)), first: reports.includes(oldest)};
  });
}

/**
 * The chain the head, its tie and the half-hour ring are worked out on (decision 134): the one
 * whose newest sighting is the segment's latest, or with no sighting, whose newest report that
 * is not relayed is the latest, or else whose newest report is. On a track that does not fork,
 * the whole segment.
 */
function headChain(segment: Segment): Chain {
  const newest = (reports: readonly Occurrence[]) => reports.at(-1);
  const key = ({reports}: Chain) => [newest(sightingsOf(reports)), newest(reports.filter(o => !isRelayed(o))), newest(reports)];
  const later = (a: Chain, b: Chain) => {
    const [x, y] = [key(a), key(b)];
    for (let i = 0; i < x.length; i++) {
      if (x[i] === y[i]) continue;
      if (!x[i]) return false;
      if (!y[i]) return true;
      return oldestFirst(x[i]!, y[i]!) > 0;
    }
    return false;
  };
  return chainsOf(segment).reduce((best, chain) => later(chain, best) ? chain : best);
}

/**
 * The places of a day's reports under today's join rule (decision 063), in the shape the
 * branching rule gives them (`branchingTracks`): each report's segment, and the report it
 * follows, the one before it in its segment, bouts and relayed reports included.
 */
export function todaysPlaces(occurrences: Occurrence[], distanceM: DistanceM = straightLine): Map<string, BranchPlace> {
  const places = new Map<string, BranchPlace>();
  for (const {occurrences: members} of occurrences2segments(occurrences, distanceM))
    members.forEach((member, i) => places.set(member.id, {segment: members[0]!.id, ...(i > 0 && {follows: members[i - 1]!.id})}));
  return places;
}

/**
 * A day's reports as segments, from their places (`todaysPlaces`, or later `branchingTracks`):
 * each report given its `segment`, `follows` and `meets`, the segments oldest first, each
 * report in it oldest first, and the segments linked as the places say (`dayLinks`).
 */
export function tracksFrom(occurrences: readonly Occurrence[], places: ReadonlyMap<string, BranchPlace>): Segment[] {
  const bySegment = new Map<string, Segment>();
  for (const report of occurrences.toSorted(oldestFirst)) {
    const place = places.get(report.id);
    if (!place) throw new Error(`no place for report ${report.id}`);
    const {follows: _follows, meets: _meets, ...rest} = report;
    const placed = {...rest, segment: place.segment, ...(place.follows && {follows: place.follows}), ...(place.meets && {meets: place.meets})} as Occurrence;
    const segment = bySegment.get(place.segment);
    if (!segment) bySegment.set(place.segment, startSegment(placed));
    else {
      segment.occurrences.push(placed);
      segment.lastOccurrenceAt = new Date(placed.observed_at_ms);
      segment.taxon = placed.taxon;
    }
  }
  const segments = [...bySegment.values()];
  const links = dayLinks(segments);
  for (const segment of segments) segment.links = links;
  return segments;
}

/**
 * How far apart two reports are, in metres, as the join rule measures it, or null
 * when the animals could not have swum between them within the rule's limit. The
 * default is the straight line; the build passes the distance by sea
 * (`seaDistanceFor` in sea-distance.ts), and the browser, which has no water mask,
 * keeps the straight line for a tab's own unpublished sightings (decision 111).
 */
export type DistanceM = (a: LonLat, b: LonLat) => number | null;

const straightLine: DistanceM = (a, b) => distance(a, b, {units: 'meters'});

/**
 * How far from its point the animals may have been, in metres, for a report that is an
 * area rather than a point (decision 126), or null for a report that is a point. The one
 * place that says which reports are areas: the build asks it of each report and writes
 * the answer on it as `area_m`, which the browser reads (decision 111).
 *
 * An Orcasound bout is one, its `accuracy` being its hydrophone's hearing range (077).
 * A report whose text says the animals were heard on a hydrophone is not one (decision 128):
 * where staff place such a report is a median 4 km from the hydrophone, so a hearing range round
 * that point would reach a long way beyond it. It is a report that leaves its track's line
 * (`isRelayed`), and has no range of its own.
 *
 * Read this before adding one: a tie ends at the edge of the circle of this radius, but the
 * ring the map draws comes from elsewhere, `uncertaintyRadius` in src/style.ts (which draws an
 * Orcasound bout's `accuracy`) and the stretch file's `hearing_range_m`, and a new kind of area
 * would get a tie ending at a ring nobody draws unless those draw it too.
 */
export function areaRadiusM(report: {provider_slug?: unknown, accuracy?: unknown}): number | null {
  if (report.provider_slug === 'orcasound' && typeof report.accuracy === 'number' && report.accuracy > 0)
    return report.accuracy;
  return null;
}

/** Whether the build marked a report as an area (`area_m`); a sighting, or any report in a file from before, is a point. */
export const isArea = (report: Pick<Occurrence, 'area_m'>): boolean => (report.area_m ?? 0) > 0;

/**
 * Whether the build marked a report as only relaying what one of Orcasound's hydrophones heard
 * (`relays`, decision 128, decided by `relaysHydrophone` in src/relayed.ts). Such a report stays in
 * its track, which joins it and counts it, and keeps its dot, its card, its position and its
 * accuracy; but it is not a vertex of the track's line, and it is neither a sighting nor an area:
 * no ring, no tie, no gap, and the track's end, its label and its half-hour ring follow the
 * reports that remain. A report in a file from before is not one.
 */
export const isRelayed = (report: Pick<Occurrence, 'relays'>): boolean => !!report.relays;

/**
 * A day's occurrences joined into travel segments (decision 063).
 *
 * Every segment stays open at once. Each occurrence, oldest first, goes to the
 * segment that admits it with the lowest score, or starts a new one. The score
 * is the distance from the segment's latest point plus the distance the species
 * usually travels in the time since, so a segment seen recently beats a
 * slightly nearer one seen hours ago. A report that names an ecotype never
 * joins a segment that names another: residents and Bigg's don't travel
 * together. A dead animal is a segment of its own (salish-1y8): a carcass is
 * not part of a travelling group's path, and nothing joins it.
 *
 * Reports at the same instant go in order of id, so the grouping doesn't depend
 * on the order the caller passes them in: the map, the day's list and the
 * encounter timeline each get them from somewhere else (salish-gnk3).
 */
export function occurrences2segments(occurrences: Occurrence[], distanceM: DistanceM = straightLine): Segment[] {
  const segments: Segment[] = [];
  for (const occurrence of occurrences.toSorted(oldestFirst))
    place(segments, occurrence, distanceM);
  return segments;
}

/** Put `occurrence` in the open segment that admits it with the lowest score, or start a new one. */
function place(segments: Segment[], occurrence: Occurrence, distanceM: DistanceM): void {
  let best: Segment | null = null;
  let bestScore = Infinity;
  // A segment with no travel speed takes nothing (joinScore), so a dead one stays alone.
  const dead = occurrence.vitality === 'dead';
  for (const segment of dead ? [] : segments) {
    const score = joinScore(segment, occurrence, distanceM);
    if (score < bestScore) {
      best = segment;
      bestScore = score;
    }
  }
  if (best) {
    best.occurrences.push(occurrence);
    best.lastOccurrenceAt = new Date(occurrence.observed_at_ms);
    best.taxon = occurrence.taxon;
  } else {
    segments.push(startSegment(occurrence));
  }
}

function startSegment(first: Occurrence): Segment {
  return {
    expectedTravelSpeedKmph: first.vitality === 'dead' ? null : travelSpeedFor(first.taxon.scientific_name) || null,
    lastOccurrenceAt: new Date(first.observed_at_ms),
    occurrences: [first],
    taxon: first.taxon,
  };
}

/**
 * Which segment each of a day's occurrences is in under today's join rule: the id of
 * the segment's oldest occurrence, the same for every occurrence in the segment, as
 * the day file's `segment` (decision 111). The build itself asks `todaysPlaces`, which
 * gives the same segments and what each report follows; this is for comparing rules.
 */
export function segmentIds(occurrences: Occurrence[], distanceM: DistanceM = straightLine): Map<string, string> {
  const ids = new Map<string, string>();
  for (const {occurrences: members} of occurrences2segments(occurrences, distanceM))
    for (const member of members) ids.set(member.id, members[0]!.id);
  return ids;
}

/** A report that may start or end a fork or a meet: a sighting of killer whales, not a bout (`isArea`) or a relayed report (`isRelayed`). */
const branchable = (o: Occurrence): boolean =>
  /^Orcinus orca/.test(o.taxon.scientific_name ?? '') && !isArea(o) && !isRelayed(o);

/** How far and how long back a sighting may reach for a report that is not a branch's newest, and how long a branch must be quiet for a meet. */
const BRANCH_REACH_M = 8000;
const BRANCH_WINDOW_MS = hour_in_ms;
/** The distance test of a fork: from 30 minutes after it, reports of its two sides made within 20 minutes of each other, spanning more than 30 minutes, all at least 10 km apart. */
const SEPARATION_AFTER_MS = 30 * 60 * 1000;
const SEPARATION_PAIRED_MS = 20 * 60 * 1000;
const SEPARATION_SPAN_MS = 30 * 60 * 1000;
const SEPARATION_M = 10000;

/** Two reports that a validated claim says are of different animals (decision 062): never on one group. */
export type CannotLink = readonly [string, string];

export type BranchingOptions = {
  /** Pairs of report ids that must not share a group, as hard constraints. No source in production yet (salish-2rki.13). */
  cannotLinks?: readonly CannotLink[];
  /**
   * The registered animals each report names: a matriline stands for its living members, and a pod
   * or population names none. Given, names choose between links: where a branch's newest report
   * would take the report and that branch names one of its animals, no fork wins whose branch names
   * none of them (or nobody), and no meet joins a sighting and a quiet branch that each name animals
   * and share none. The build passes them (decision 134).
   */
  animals?: (report: Occurrence) => Iterable<number | string>;
  /**
   * With `animals`, a fork whose two sides each name some and share none also becomes a group of
   * its own. Off unless asked for: its cases haven't been read.
   */
  namesSeparation?: boolean;
  /**
   * The build's clock, in epoch milliseconds. A meet waits until a branch has been quiet for an hour by
   * this clock, or by a later report of the day, so a meet once written is not withdrawn when the branch
   * goes on. Absent, a past day replayed whole: every branch's end has been quiet long enough.
   */
  now?: number;
};

/** Where a report sits among a day's branching tracks. */
export type BranchPlace = {
  /** The id of the oldest report of its group, as a day file's `segment` is. */
  segment: string;
  /** The report it follows, where the line is drawn from; absent on a track's first report. It may be in another group. */
  follows?: string;
  /** The second report it follows, where it is a sighting at which two branches meet. */
  meets?: string;
};

export type BranchingTracks = {
  reports: Map<string, BranchPlace>;
  /** Each fork: the branch's first report, the report it follows, and how many reports the branch and those descending from it hold. */
  forks: {report: string, follows: string, reports: number}[];
  /** Each meet: the sighting that meets, the quiet branch's report it meets, whether it joined two tracks, and whether that branch went on after. */
  meets: {report: string, meets: string, joinsTracks: boolean, resumes: boolean}[];
  /** Each branch, or meet, made a group of its own, by the report that begins it, and why. */
  separations: {report: string, why: 'distance' | 'names' | 'cannot-link'}[];
  /** Forks undone because their two sides came to name different ecotypes: the branch's first report starts a track instead. */
  unlinked: {report: string, follows: string}[];
};

type Branch = {
  reports: Occurrence[],
  speed: number | null,
  /** The branch it forked from, and the report there it follows. */
  parent?: Branch,
  from?: Occurrence,
  /** False once the fork is undone (`unlinked`). */
  linked: boolean,
  /** True once the branch is a group of its own. */
  separated: boolean,
};

type Meet = {x: Occurrence, m: Occurrence, score: number, joinsTracks: boolean, resumes: boolean, separated: boolean};

/**
 * A day's reports joined into tracks that may branch, separate and meet (decision 134). Not
 * shipped: the build still joins a day by today's rule (`todaysPlaces`, through `dayTracks`).
 *
 * In time order, each report is offered first to each branch's newest report under today's test
 * (`joinScore`), and the lowest score wins. Where a branch's newest refuses a sighting of killer
 * whales, the sighting may instead follow an earlier sighting of that branch at most 60 minutes old
 * and 8 km away that passes the same test, if that scores lower than any newest report: a fork,
 * which starts a branch of the same track. Bouts, relayed reports and baleen whales join only the
 * first way. The ecotype ban looks at a branch and the branches it descends from, up to each fork.
 * With `animals`, where a newest report that would take the report has a branch (with those it
 * descends from) naming one of the report's animals, no fork wins whose branch names none of them,
 * or nobody; among what is left, the scores decide.
 *
 * Then, over the day so far:
 * - a fork whose two sides came to name different ecotypes is undone;
 * - where a branch of two or more reports is quiet for an hour after a sighting (or ends there, and
 *   an hour has passed by `now` or a later report), the first sighting of another branch within that
 *   hour and the fork's limits may meet it, and
 *   so follows it too. A sighting meets at most one such branch, the one with the lowest score. A
 *   meet may join two tracks, unless they name different ecotypes, nor, with `animals`, where the
 *   sighting and the quiet branch each name registered animals and share none;
 * - a fork's branch, with what descends from it, becomes a group of its own when the distance test
 *   says its two sides are apart (from 30 minutes after the fork, reports of the two sides made
 *   within 20 minutes of each other span more than 30 minutes and are all 10 km or more apart, and
 *   no meet joins the sides), or, with `animals` and `namesSeparation`, when each side names registered animals and
 *   they share none;
 * - a cannot-link(a, b), b the later, bars b from following a or any report that descends from
 *   a; and where a and b still share a group, the latest link on the way between them is cut,
 *   until they do not.
 */
export function branchingTracks(occurrences: Occurrence[], distanceM: DistanceM = straightLine, options: BranchingOptions = {}): BranchingTracks {
  const sorted = occurrences.toSorted(oldestFirst);
  const memo = new Map<string, number | null>();
  // Each pair measured once, and from the later report to the earlier, as today's join asks it: the distance
  // by sea can differ with the direction near its search limit, and a pair must get one answer.
  const metres = (a: Occurrence, b: Occurrence): number | null => {
    const [p, q] = oldestFirst(a, b) > 0 ? [a, b] : [b, a];
    const key = `${p.id}\u0000${q.id}`;
    if (!memo.has(key)) memo.set(key, distanceM(coord(p), coord(q)));
    return memo.get(key)!;
  };
  const hop = (from: Occurrence, to: Occurrence, speed: number, limitM?: number) => hopScore(from, to, speed, metres, limitM);

  const branches: Branch[] = [];
  const branchOf = new Map<string, Branch>();
  const indexOf = new Map<string, number>();
  const add = (branch: Branch, report: Occurrence) => {
    indexOf.set(report.id, branch.reports.length);
    branch.reports.push(report);
    branchOf.set(report.id, branch);
  };

  const partners = new Map<string, Set<string>>();
  for (const [a, b] of options.cannotLinks ?? []) {
    partners.set(a, (partners.get(a) ?? new Set()).add(b));
    partners.set(b, (partners.get(b) ?? new Set()).add(a));
  }
  const byId = new Map(sorted.map(o => [o.id, o]));
  /** Whether `r` is `a` or comes after it along the links that `follows` makes. */
  const descendsFrom = (r: Occurrence, a: Occurrence): boolean => {
    const target = branchOf.get(a.id);
    let branch = branchOf.get(r.id), at = indexOf.get(r.id)!;
    while (branch) {
      if (branch === target) return at >= indexOf.get(a.id)!;
      if (!branch.parent || !branch.linked) return false;
      at = indexOf.get(branch.from!.id)!;
      branch = branch.parent;
    }
    return false;
  };
  /** Whether a cannot-link bars `candidate` from following `r`. */
  const barred = (candidate: Occurrence, r: Occurrence): boolean =>
    [...partners.get(candidate.id) ?? []].some(id => branchOf.has(id) && descendsFrom(r, byId.get(id)!));
  /** A branch's reports and those of the branches it descends from, each up to the report its child follows. */
  const lineage = (branch: Branch): Occurrence[] => {
    const out = [...branch.reports];
    for (let child = branch; child.parent && child.linked; child = child.parent)
      out.push(...child.parent.reports.slice(0, indexOf.get(child.from!.id)! + 1));
    return out;
  };

  /** The registered animals some of `reports` name, where the caller says (`animals`). */
  const named = (reports: readonly Occurrence[]): Set<number | string> =>
    new Set(options.animals ? reports.flatMap(r => [...options.animals!(r)]) : []);
  /** Whether two sets of animals are each named and share none. */
  const disjoint = (x: Set<number | string>, y: Set<number | string>) => x.size > 0 && y.size > 0 && ![...x].some(z => y.has(z));

  // Each report, oldest first: a branch's newest, or a fork, or a new track.
  for (const report of sorted) {
    // Every branch end that may take the report, and every earlier sighting it may fork from, in the order found.
    const ends: {branch: Branch, score: number}[] = [];
    const forks: {branch: Branch, from: Occurrence, score: number}[] = [];
    const dead = report.vitality === 'dead';
    for (const branch of dead ? [] : branches) {
      if (!branch.speed || !sameSpecies(branch.reports[0]!, report)) continue;
      if (ecotypesConflict(report, lineage(branch))) continue;
      const newest = branch.reports[branch.reports.length - 1]!;
      const score = barred(report, newest) ? Infinity : hop(newest, report, branch.speed);
      if (score !== Infinity) { ends.push({branch, score}); continue; }
      if (!branchable(report)) continue;
      for (const from of branch.reports) {
        if (from === newest || report.observed_at_ms - from.observed_at_ms > BRANCH_WINDOW_MS || !branchable(from) || barred(report, from)) continue;
        const score = hop(from, report, branch.speed, BRANCH_REACH_M);
        if (score !== Infinity) forks.push({branch, from, score});
      }
    }
    // Names choose between links: where a branch end that may take the report shares a registered
    // animal with it, no fork wins whose branch shares none (naming nobody included). Otherwise, and
    // among what is left, the scores decide.
    const theirs = named([report]);
    const shares = (branch: Branch) => [...named(lineage(branch))].some(x => theirs.has(x));
    const allowed = ends.some(e => shares(e.branch)) ? forks.filter(f => shares(f.branch)) : forks;
    const best = lowest(ends), fork = lowest(allowed);
    if (fork && (!best || fork.score < best.score)) {
      const branch: Branch = {reports: [], speed: travelSpeedFor(report.taxon.scientific_name) || null, parent: fork.branch, from: fork.from, linked: true, separated: false};
      branches.push(branch);
      add(branch, report);
    } else if (best) add(best.branch, report);
    else {
      const branch: Branch = {reports: [], speed: dead ? null : travelSpeedFor(report.taxon.scientific_name) || null, linked: true, separated: false};
      branches.push(branch);
      add(branch, report);
    }
  }

  const reportsOf = (members: Iterable<Branch>) => [...members].flatMap(b => b.reports);
  /** A branch and those that fork from it, through forks not undone. */
  const subtree = (branch: Branch): Branch[] => [branch, ...branches.filter(b => b.parent === branch && b.linked).flatMap(subtree)];

  // A fork whose two sides came to name different ecotypes is undone. The forks are linked again oldest
  // first, each only where what it links names no ecotype the other side does not: so of sibling forks
  // naming residents and Bigg's, the later ones naming the other ecotype are undone, and the rest stay.
  const unlinked: BranchingTracks['unlinked'] = [];
  {
    const component = new Map(branches.map(b => [b, [b]]));
    for (const branch of branches) {
      if (!branch.parent) continue;
      const [mine, theirs] = [component.get(branch)!, component.get(branch.parent)!];
      if (ecotypesClash(reportsOf(mine), reportsOf(theirs))) {
        branch.linked = false;
        unlinked.push({report: branch.reports[0]!.id, follows: branch.from!.id});
        continue;
      }
      const joined = [...theirs, ...mine];
      for (const b of joined) component.set(b, joined);
    }
  }

  // Groups: branches joined by forks not undone or separated, and by meets not separated; `without`, a
  // fork whose link is left out.
  const meets: Meet[] = [];
  const groups = (without?: Branch): Map<Branch, Branch> => {
    const parent = new Map(branches.map(b => [b, b]));
    const find = (b: Branch): Branch => { while (parent.get(b) !== b) b = parent.get(b)!; return b; };
    const join = (a: Branch, b: Branch) => { const [x, y] = [find(a), find(b)]; if (x !== y) parent.set(x, y); };
    for (const b of branches) if (b.parent && b.linked && !b.separated && b !== without) join(b, b.parent);
    for (const m of meets) if (!m.separated) join(branchOf.get(m.x.id)!, branchOf.get(m.m.id)!);
    return new Map(branches.map(b => [b, find(b)]));
  };

  // Meets: each quiet branch's end is offered the first sighting of another branch in reach;
  // each sighting so offered meets the branch with the lowest score. A branch's end is quiet only once
  // an hour has passed, by the build's clock or a later report. Sightings are met oldest first, and none
  // is met while a branch end not yet quiet would offer it one, nor any after it: so a meet, once
  // written, is not withdrawn for a lower score found later.
  const clock = Math.max(options.now ?? Infinity, sorted.at(-1)?.observed_at_ms ?? -Infinity);
  const offers = new Map<Occurrence, {x: Occurrence, score: number, resumes: boolean}[]>();
  const pending = new Set<Occurrence>();
  for (const branch of branches) {
    if (!branch.speed) continue;
    const speed = branch.speed;
    for (let i = 1; i < branch.reports.length; i++) {
      const x = branch.reports[i]!, next = branch.reports[i + 1];
      if (next && next.observed_at_ms - x.observed_at_ms <= BRANCH_WINDOW_MS) continue;
      if (!branchable(x)) continue;
      const m = sorted.find(r => r.observed_at_ms > x.observed_at_ms && r.observed_at_ms - x.observed_at_ms <= BRANCH_WINDOW_MS &&
        sameSpecies(branch.reports[0]!, r) && branchOf.get(r.id) !== branch && r.vitality !== 'dead' && branchable(r) &&
        hop(x, r, speed, BRANCH_REACH_M) !== Infinity);
      // Only the first sighting in reach is offered: where a claim or the names bar it, later sightings in
      // the hour are not tried (decision 134, as amended). Names as the branch stood at x, so that a report
      // after it does not withdraw the meet. An offer refused here is not one a sighting waits for.
      if (!m || barred(m, x) || disjoint(named([m]), named(branch.reports.slice(0, i + 1)))) continue;
      if (!next && clock - x.observed_at_ms <= BRANCH_WINDOW_MS) pending.add(m);
      else offers.set(m, [...offers.get(m) ?? [], {x, score: hop(x, m, speed, BRANCH_REACH_M), resumes: !!next}]);
    }
  }
  const firstPending = [...pending].reduce<Occurrence | null>((p, m) => !p || oldestFirst(m, p) < 0 ? m : p, null);
  for (const [m, list] of [...offers].sort(([a], [b]) => oldestFirst(a, b))) {
    if (firstPending && oldestFirst(m, firstPending) >= 0) break;
    const group = groups();
    for (const {x, score, resumes} of list.toSorted((a, b) => a.score - b.score || oldestFirst(a.x, b.x))) {
      const [gx, gm] = [group.get(branchOf.get(x.id)!), group.get(branchOf.get(m.id)!)];
      const joinsTracks = gx !== gm;
      if (joinsTracks) {
        const these = reportsOf(branches.filter(b => group.get(b) === gx)), those = reportsOf(branches.filter(b => group.get(b) === gm));
        if (ecotypesClash(these, those)) continue;
      }
      meets.push({x, m, score, joinsTracks, resumes, separated: false});
      break;
    }
  }

  // Separations, oldest fork first. Without the fork's link, its two sides are what is left on either
  // side; where other links (a meet) still join them, they are one group.
  // A fork whose sides a meet joins is skipped, and tested again once cannot-links have cut links.
  const separations: BranchingTracks['separations'] = [];
  const joined: Branch[] = [];
  const separate = (branch: Branch): void => {
    const parts = groups(branch);
    const [mySide, theirSide] = [parts.get(branch), parts.get(branch.parent!)];
    if (mySide === theirSide) { joined.push(branch); return; }
    const first = branch.reports[0]!, from = branch.from!, after = first.observed_at_ms + SEPARATION_AFTER_MS;
    const mine = reportsOf(branches.filter(b => parts.get(b) === mySide));
    const others = reportsOf(branches.filter(b => parts.get(b) === theirSide)).filter(r => r.observed_at_ms > from.observed_at_ms);
    // Every pair of reports, one from each side, made within 20 minutes of each other, from 30 minutes after the fork.
    const pairs: {at: number, m: number | null}[] = [];
    for (const x of mine) for (const y of others) {
      if (x.observed_at_ms < after || y.observed_at_ms < after || Math.abs(y.observed_at_ms - x.observed_at_ms) > SEPARATION_PAIRED_MS) continue;
      pairs.push({at: x.observed_at_ms, m: metres(x, y)});
    }
    // The span is measured on the forked side's reports, as 7 December's 14:40 was found.
    const times = pairs.map(p => p.at);
    let why: 'distance' | 'names' | null = null;
    // A pair with no route between them by sea is as far apart as can be.
    if (pairs.length > 0 && Math.max(...times) - Math.min(...times) > SEPARATION_SPAN_MS && pairs.every(p => p.m === null || p.m >= SEPARATION_M))
      why = 'distance';
    else if (options.namesSeparation && disjoint(named(mine), named(others))) why = 'names';
    if (!why) return;
    branch.separated = true;
    separations.push({report: first.id, why});
  };
  for (const branch of branches) if (branch.parent && branch.linked) separate(branch);

  // Cannot-links: while a pair shares a group, cut the latest link on the way between them.
  let cut = false;
  for (const [a, b] of options.cannotLinks ?? []) {
    const [ra, rb] = [byId.get(a), byId.get(b)];
    if (!ra || !rb) continue;
    for (;;) {
      const path = linksBetween(branchOf.get(a)!, branchOf.get(b)!);
      if (!path) break;
      const latest = path.reduce((x, y) => oldestFirst(linkTime(x), linkTime(y)) >= 0 ? x : y);
      if ('branch' in latest) { latest.branch.separated = true; separations.push({report: latest.branch.reports[0]!.id, why: 'cannot-link'}); }
      else { latest.meet.separated = true; separations.push({report: latest.meet.m.id, why: 'cannot-link'}); }
      cut = true;
    }
  }
  // A fork skipped because a meet joined its sides is tested again where cuts may have removed that meet.
  if (cut) for (const branch of joined.splice(0)) if (!branch.separated) separate(branch);
  type Link = {branch: Branch} | {meet: Meet};
  function linkTime(link: Link): Occurrence { return 'branch' in link ? link.branch.reports[0]! : link.meet.m; }
  /** The links on a shortest way from one branch to another through links not cut, or null if there is none. */
  function linksBetween(from: Branch, to: Branch): Link[] | null {
    if (from === to) return null;
    const edges = new Map<Branch, [Branch, Link][]>(branches.map(b => [b, []]));
    for (const b of branches) if (b.parent && b.linked && !b.separated) { edges.get(b)!.push([b.parent, {branch: b}]); edges.get(b.parent)!.push([b, {branch: b}]); }
    for (const meet of meets) if (!meet.separated) {
      const [p, q] = [branchOf.get(meet.x.id)!, branchOf.get(meet.m.id)!];
      edges.get(p)!.push([q, {meet}]); edges.get(q)!.push([p, {meet}]);
    }
    const via = new Map<Branch, [Branch, Link] | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const at = queue.shift()!;
      if (at === to) break;
      for (const [next, link] of edges.get(at)!) if (!via.has(next)) { via.set(next, [at, link]); queue.push(next); }
    }
    if (!via.has(to)) return null;
    const out: Link[] = [];
    for (let at = to; via.get(at); at = via.get(at)![0]) out.push(via.get(at)![1]);
    return out;
  }

  // What each report follows, and its group.
  const reports = new Map<string, BranchPlace>();
  const group = groups();
  const oldest = new Map<Branch, Occurrence>();
  for (const branch of branches) {
    const g = group.get(branch)!, first = branch.reports[0]!;
    if (!oldest.has(g) || oldestFirst(first, oldest.get(g)!) < 0) oldest.set(g, first);
  }
  for (const branch of branches) branch.reports.forEach((report, i) => {
    const follows = i > 0 ? branch.reports[i - 1] : branch.linked ? branch.from : undefined;
    reports.set(report.id, {segment: oldest.get(group.get(branch)!)!.id, ...(follows && {follows: follows.id})});
  });
  for (const {x, m} of meets) {
    const place = reports.get(m.id)!;
    if (place.follows === undefined) place.follows = x.id;
    else place.meets = x.id;
  }

  const forks = branches.filter(b => b.parent && b.linked).map(b => ({
    report: b.reports[0]!.id, follows: b.from!.id, reports: subtree(b).reduce((n, s) => n + s.reports.length, 0),
  }));
  return {
    reports, forks, unlinked, separations,
    meets: meets.map(({x, m, joinsTracks, resumes}) => ({report: m.id, meets: x.id, joinsTracks, resumes})),
  };
}

/**
 * A day's occurrences as travel segments, for the browser (decision 111). The
 * build has already decided the segments of the published reports and written
 * each one's `segment` on it, so those are grouped by it, not joined again. An
 * occurrence without the field is one the day file doesn't have yet (a signed-in
 * tab's own sighting, from the write API): it joins by `joinScore`, as the
 * published segments stood at its moment, or starts a segment of its own, until
 * the next build publishes it. A day no occurrence of which carries the field
 * (a file written before the build did this) is joined whole, as it always was.
 * Each segment is given the day's links (`dayLinks`), which it is drawn along.
 */
export function daySegments(occurrences: Occurrence[]): Segment[] {
  const sorted = occurrences.toSorted(oldestFirst);
  if (!sorted.some(o => o.segment !== undefined))
    return linked(occurrences2segments(occurrences));
  const bySegment = new Map<string, Segment>();
  const unpublished: Occurrence[] = [];
  for (const occurrence of sorted) {
    if (occurrence.segment === undefined) { unpublished.push(occurrence); continue; }
    const segment = bySegment.get(occurrence.segment);
    if (!segment) bySegment.set(occurrence.segment, startSegment(occurrence));
    else {
      segment.occurrences.push(occurrence);
      segment.lastOccurrenceAt = new Date(occurrence.observed_at_ms);
      segment.taxon = occurrence.taxon;
    }
  }
  const segments = [...bySegment.values()];
  for (const occurrence of unpublished) {
    const dead = occurrence.vitality === 'dead';
    let best: Segment | null = null;
    let bestScore = Infinity;
    for (const segment of dead ? [] : segments) {
      // The segment as it stood when this was seen: a later report doesn't count.
      const before = segment.occurrences.filter(o => oldestFirst(o, occurrence) < 0);
      if (before.length === 0) continue;
      const score = joinScore({...segment, occurrences: before}, occurrence);
      if (score < bestScore) { best = segment; bestScore = score; }
    }
    if (!best) { segments.push(startSegment(occurrence)); continue; }
    const at = best.occurrences.findIndex(o => oldestFirst(o, occurrence) > 0);
    best.occurrences.splice(at < 0 ? best.occurrences.length : at, 0, occurrence);
    const last = best.occurrences[best.occurrences.length - 1]!;
    best.lastOccurrenceAt = new Date(last.observed_at_ms);
    best.taxon = last.taxon;
  }
  return linked(segments.toSorted((a, b) => oldestFirst(a.occurrences[0]!, b.occurrences[0]!)));
}

/** The segments, each given the day's links (`dayLinks`). */
function linked(segments: Segment[]): Segment[] {
  const links = dayLinks(segments);
  for (const segment of segments) segment.links = links;
  return segments;
}

/** The first of `options` with the lowest score, or null if there are none. */
function lowest<T extends {score: number}>(options: readonly T[]): T | null {
  return options.reduce<T | null>((best, o) => !best || o.score < best.score ? o : best, null);
}

/** Oldest first; at the same instant, by id, compared by code unit. */
function oldestFirst(a: Occurrence, b: Occurrence): number {
  return a.observed_at_ms - b.observed_at_ms || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * How far `candidate` is from the end of `segment`, in kilometres of distance
 * plus travel time, or Infinity if the segment may not take it: another
 * species, more than 12 hours or 20 km after its latest point, faster than
 * three times the species' speed after a 3 km allowance, or another ecotype.
 * The distance is `distanceM`'s; when it says there is no route, the segment may not
 * take the candidate.
 */
function joinScore(segment: Segment, candidate: Occurrence, distanceM: DistanceM = straightLine): number {
  const start = segment.occurrences[0]!;
  const last = segment.occurrences[segment.occurrences.length - 1]!;
  const speed = segment.expectedTravelSpeedKmph;
  if (!speed || !sameSpecies(start, candidate))
    return Infinity;
  const score = hopScore(last, candidate, speed, (a, b) => distanceM(coord(a), coord(b)));
  if (score === Infinity || ecotypesConflict(candidate, segment.occurrences))
    return Infinity;
  return score;
}

/** Whether a report of `candidate`'s species may join a track that began with `start`: both name the same species. */
const sameSpecies = (start: Occurrence, candidate: Occurrence): boolean =>
  !!start.taxon.species_id && start.taxon.species_id === candidate.taxon.species_id;

/**
 * The join's test of one hop, from an earlier report `from` to `candidate`, for animals whose
 * usual speed is `speedKmph`: Infinity when it is more than 12 hours or `limitM` metres (20 km
 * unless said), or faster than three times that speed after a 3 km allowance; otherwise the
 * distance in kilometres plus the speed times the hours between them. `distance` is asked
 * `(candidate, from)`. The day's join (`joinScore`) and the branching rule (`branchingTracks`)
 * both ask this, the second with a shorter limit for a hop from a report that is not a branch's newest.
 */
function hopScore(from: Occurrence, candidate: Occurrence, speedKmph: number, distance: (a: Occurrence, b: Occurrence) => number | null, limitM = 20000): number {
  const delta_hours = (candidate.observed_at_ms - from.observed_at_ms) / hour_in_ms;
  if (delta_hours > 12)
    return Infinity;
  const delta_meters = distance(candidate, from);
  if (delta_meters === null || delta_meters > limitM)
    return Infinity;
  // Two occurrences at the same instant give 0/0, which is NaN and so never
  // exceeds the limit: they join.
  const meters_per_hour = Math.max(0, (delta_meters - 3000)) / delta_hours;
  if (meters_per_hour > 3.0 * (speedKmph * 1000))
    return Infinity;
  return delta_meters / 1000 + speedKmph * delta_hours;
}

export type Ecotype = 'resident' | 'biggs';

/**
 * How a travel segment moved, as its card says it (salish-fwyt.5): the length of the
 * path through its reports, oldest first; how far its last report is from its first;
 * the hours between them; and the direction the last report that gives one says. From
 * where reporters placed the animals, so a zigzag may be partly theirs. Whether it
 * travelled or stayed in one area is not judged here (salish-jdl2).
 */
export interface SegmentMovement {
  pathKm: number;
  netKm: number;
  hours: number;
  lastDirection: Occurrence['direction'];
}

export function segmentMovement(occurrences: readonly Occurrence[]): SegmentMovement {
  const placed = occurrences.filter(o => o.location?.lon != null && o.location?.lat != null);
  let pathKm = 0;
  for (let i = 1; i < placed.length; i++)
    pathKm += distance(coord(placed[i - 1]!), coord(placed[i]!), {units: 'kilometers'});
  const netKm = placed.length > 1 ? distance(coord(placed[0]!), coord(placed[placed.length - 1]!), {units: 'kilometers'}) : 0;
  const first = occurrences[0], last = occurrences[occurrences.length - 1];
  const hours = first && last ? (last.observed_at_ms - first.observed_at_ms) / hour_in_ms : 0;
  const lastDirection = occurrences.findLast(o => o.direction)?.direction ?? null;
  return {pathKm, netKm, hours, lastDirection};
}

/**
 * The ecotypes a report names, from its subspecies or from a named pod, ID or
 * ecotype: J, K and L are residents, T is Bigg's. Empty when it names neither.
 * `ater` is residents generally, not Southern Residents (see labelForSegment),
 * which is all the join needs: residents and Bigg's don't travel together.
 */
export function ecotypesOf({taxon, identifiers}: {taxon: Pick<Occurrence['taxon'], 'scientific_name'>, identifiers: Occurrence['identifiers']}): Set<Ecotype> {
  const out = new Set<Ecotype>();
  const subspecies = taxon.scientific_name?.split(' ')[2];
  if (subspecies === 'ater') out.add('resident');
  if (subspecies === 'rectipinnus') out.add('biggs');
  for (const id of identifiers ?? []) {
    if (/^[JKL](\d|\s*pod|$)/i.test(id) || /resident/i.test(id)) out.add('resident');
    else if (/^T\d/.test(id) || /bigg/i.test(id)) out.add('biggs');
  }
  return out;
}

/** True when the candidate and the segment each name an ecotype and share none. */
function ecotypesConflict(candidate: Occurrence, occurrences: readonly Occurrence[]): boolean {
  return ecotypesClash([candidate], occurrences);
}

/** True when two sets of reports each name an ecotype and share none. */
function ecotypesClash(these: readonly Occurrence[], those: readonly Occurrence[]): boolean {
  const mine = new Set(these.flatMap(o => [...ecotypesOf(o)]));
  if (mine.size === 0)
    return false;
  const theirs = new Set(those.flatMap(o => [...ecotypesOf(o)]));
  return theirs.size > 0 && ![...mine].some(e => theirs.has(e));
}

/**
 * The segment's occurrences, each told where it sits in the segment, and the
 * head told what it stands for.
 *
 * Decision 029 puts one label on each segment head and lets it speak for the
 * whole track — "Humpback / Seen 3× over 10h" — so the head needs the track's
 * size, span and pooled identifiers. They are attached here rather than in the
 * map component because this is where a segment is still an object; by the time
 * the map has a flat list of points, recovering which ones belonged together
 * means matching ids back up.
 *
 * The head is the LAST occurrence. That is the most recent position, which is
 * both what a reader wants and the point the old red `isLast` ring already
 * emphasised. Where the last is an area (a bout, decision 126), the label sits at
 * the end of what is drawn: at the end of the track's tie if it has one, otherwise
 * at the last sighting. The label still speaks for every report, areas included.
 * On a track that forks, the head, its tie and its ring are those of the chain whose
 * newest sighting is the track's latest (`headChain`, decision 134).
 */
export function placeInSegment(segment: Segment): Occurrence[] {
  const {occurrences} = segment;
  if (occurrences.length === 0)
    throw new Error("Segment had no occurrences");
  const placed: Occurrence[] = occurrences.map(occurrence => ({...occurrence}));
  const sightingAt = occurrences.flatMap((o, i) => isArea(o) || isRelayed(o) ? [] : [i]);
  const last = occurrences.length - 1;
  const chain = headChain(segment);
  const endTie = chainTies(chain).end;
  const endArea = endTie?.area, end = endTie?.tie;
  // The line starts at the first sighting, not at a bout before it (decision 126). A track with
  // one sighting has a line only where that sighting's hop comes from another track's report
  // (decision 134): the line is drawn to it, so it is the first. Without a line, the first report.
  const lone = sightingAt.length === 1 && travelParts(segment).reached.has(occurrences[sightingAt[0]!]!.id);
  placed[sightingAt.length >= 2 || lone ? sightingAt[0]! : 0]!.isFirst = true;
  // The label sits at the end of what is drawn. With a tie, the head is the end area's report,
  // drawn at the tie's end (`headAt`); its own point stays an ordinary dot. Without one it is the
  // last sighting, whatever bout or relayed report follows it; with no sighting, the latest report
  // that is not relayed (a bout), and the last only when every report is relayed.
  const {reports} = chain;
  const headReport = endArea ?? sightingsOf(reports).at(-1) ?? reports.findLast(o => !isRelayed(o)) ?? reports.at(-1)!;
  const head = placed[occurrences.findIndex(o => o.id === headReport.id)]!;
  // A code one report names plainly and another only possibly ('T65A?') is named (decision 054).
  const named = new Set(occurrences.flatMap(occurrence => occurrence.identifiers ?? []));
  const identifiers = [...named].filter(id => !(id.endsWith('?') && named.has(id.slice(0, -1))));
  Object.assign(head, {
    isLast: true,
    ...(end && {headAt: end[end.length - 1]!}),
    // Pooled, not read off the head: the pod is usually named in one sighting's
    // prose, and it is rarely the last one.
    segmentIdentity: labelForSegment(occurrences),
    segmentLength: occurrences.length,
    segmentIdentifiers: identifiers.sort(),
    // From the first report to the latest, bouts included: the track's label counts them.
    segmentSpanHours:
      (occurrences[last]!.observed_at_ms - occurrences[0]!.observed_at_ms) / hour_in_ms,
  });
  return placed;
}

/** The report that is the head of a track, as the map labels it (`placeInSegment`), for a card that focuses the head; `links`, the day's, as the map has them. */
export function headOf(reports: readonly Occurrence[], links?: Links): Occurrence | undefined {
  if (reports.length === 0) return undefined;
  const last = reports[reports.length - 1]!;
  const placed = placeInSegment({expectedTravelSpeedKmph: null, lastOccurrenceAt: new Date(last.observed_at_ms), occurrences: [...reports], taxon: last.taxon, ...(links && {links})});
  const id = placed.find(o => o.isLast)?.id;
  return reports.find(o => o.id === id);
}

export type TravelLineProperties = {
  expectedTravelSpeedKmph: number | null;
  /** When the segment's latest report of any kind was, a relayed report included. The half-hour ring is not measured from it: `imputedPositions` ages it from the last sighting or the end of the last bout. */
  lastOccurrenceAt: number;
};

/** Which end of a track a tie is at. */
export type TieProperties = {end: 'start' | 'end'};

/** Whether the route's first coordinate is the point, within the 5 decimals a leg is written to. */
function startsAt(leg: readonly [number, number][], point: [number, number]): boolean {
  const first = leg[0];
  return first !== undefined && near(first, point);
}

function near(a: readonly [number, number], b: readonly [number, number]): boolean {
  return Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5;
}

/** The reports that are neither areas nor relayed ones, oldest first: the ones a track's line runs through. */
const sightingsOf = (occurrences: readonly Occurrence[]) => occurrences.filter(o => !isArea(o) && !isRelayed(o));

/**
 * A segment's sightings as the line the map draws through them (decision 126), the areas
 * among its reports left out: a bout is where the animals were somewhere in a range, not
 * a point the track runs to. A report that only relays a hydrophone is left out too
 * (decision 128), as if it were absent. The line runs along the links (decision 134), from each
 * sighting to the nearest sighting back along what it follows; on a track that does not fork,
 * from each sighting to the one before. Where a sighting carries a `leg`, the route by sea from
 * that sighting (decision 113), its interior points are put between the two, so the
 * line bends at headlands instead of crossing land. The sightings themselves stay at
 * their own locations. A sighting without a `leg`, such as a tab's own unpublished
 * sighting, is joined to the one before by a straight line. A track with fewer than two
 * sightings has no line, unless its first follows a report of another track.
 */
export function segment2travelLine(segment: Segment): Feature<LineString | MultiLineString, TravelLineProperties> | null {
  const {hops, pieces} = travelParts(segment);
  // Fewer than two sightings, or a track of gaps only (a gap after every sighting): no line to draw.
  if (hops.length === 0)
    return null;
  return {
    type: 'Feature',
    id: `line-from-${sightingsOf(segment.occurrences)[0]!.id}`,
    geometry: pieces.length === 1 ? {type: 'LineString', coordinates: pieces[0]!} : {type: 'MultiLineString', coordinates: pieces},
    properties: {expectedTravelSpeedKmph: segment.expectedTravelSpeedKmph, lastOccurrenceAt: segment.lastOccurrenceAt.valueOf()},
  };
}

/**
 * What a track draws, worked out once from its links, so that the line and the arrows cannot
 * disagree (they once did, by each indexing the same list differently): `hops`, the drawn
 * polyline of each hop to a sighting from the nearest sighting back along what it follows
 * (`sightingBefore`), and a second hop where it meets another branch (decision 134); and `pieces`,
 * those hops joined end to end. A hop continues the piece that ends at the report it starts from,
 * if no hop has continued it yet; otherwise it starts a new piece, so a fork starts one, and so
 * does the hop after a gap (decision 126). Pieces are joined by report, not by position. Where a
 * sighting both follows and meets, the piece of its `follows` hop goes on from it, and the meet's
 * piece ends there. A sighting alone between two gaps is in neither. On a track that does not
 * fork, this is one line through the sightings in time order, cut at each gap.
 *
 * A hop follows the build's `leg` (at a meet, `meet_leg`) where it starts at the hop's first
 * sighting (decision 113); if it starts elsewhere (a region filter dropped the build's, or a
 * tab's own sighting came between) the hop is straight. A sighting with `gap` has no hop along
 * `follows`: the build says a bout between the two contradicts the route.
 */
function travelParts(segment: Segment): {hops: [number, number][][], pieces: [number, number][][], reached: Set<string>} {
  const links = linksOf(segment);
  const hops: [number, number][][] = [];
  // The sightings a hop runs to, by id.
  const reached = new Set<string>();
  const pieces: [number, number][][] = [];
  // The pieces that end at a report and that no hop has continued yet, by the report's id.
  const open = new Map<string, [number, number][]>();
  for (const to of sightingsOf(segment.occurrences)) {
    for (const via of ['follows', 'meets'] as const) {
      if (via === 'follows' && to.gap) continue;
      const {from} = sightingBefore(to, links, via);
      if (!from) continue;
      const route = via === 'follows' ? to.leg : to.meet_leg;
      const hop: [number, number][] = [coord(from), ...route && startsAt(route, coord(from)) ? route.slice(1, -1) : [], coord(to)];
      hops.push(hop);
      reached.add(to.id);
      let piece = open.get(from.id);
      if (piece) { piece.push(...hop.slice(1)); open.delete(from.id); }
      else { piece = [...hop]; pieces.push(piece); }
      if (via === 'follows') open.set(to.id, piece);
    }
  }
  return {hops, pieces, reached};
}

/** When a report ends: a bout's `observed_until`, else the instant it was made. */
const endsAt = (o: Pick<Occurrence, 'observed_at_ms' | 'observed_until'>): number =>
  o.observed_until ? Date.parse(o.observed_until) : o.observed_at_ms;

/**
 * The areas a track's ties are at, and the sightings they are tied to (decision 126). A bout
 * is at the track's end if it ends after the last sighting starts, and at its start if it
 * starts before the first sighting does; one long bout can be both. Of several at an end, the
 * one that ends latest (at the start, the one that starts earliest). The build writes the ties
 * on these reports and the browser reads them from these, so both ask this function. None for
 * a track with fewer than two sightings. On a track that forks, `occurrences` is one chain
 * (`chainsOf`), and `notEnd` the areas on it that may not end it (decision 134).
 */
export function tieAreas(occurrences: readonly Occurrence[], notEnd?: ReadonlySet<string>): {first?: Occurrence, last?: Occurrence, end?: Occurrence, start?: Occurrence} {
  const sightings = sightingsOf(occurrences);
  if (sightings.length === 0) return {};
  const first = sightings[0]!, last = sightings[sightings.length - 1]!;
  if (sightings.length < 2) return {first, last};
  const end = endAreaOf(occurrences, notEnd);
  const start = occurrences.filter(isArea).filter(o => o.observed_at_ms < first.observed_at_ms)
    .reduce<Occurrence | undefined>((best, o) => !best || o.observed_at_ms < best.observed_at_ms || (o.observed_at_ms === best.observed_at_ms && o.id < best.id) ? o : best, undefined);
  return {first, last, ...(end && {end}), ...(start && {start})};
}

/**
 * The area at a track's end: of those that end after the last sighting starts (all of them,
 * where the track has no sighting), the one that ends latest, the later id deciding a tie. A
 * track needs no second sighting for this, so the half-hour ring can use it too (decision 126).
 * An area in `notEnd`, one heard before the chain's last fork (`chainsOf`), is passed over.
 */
export function endAreaOf(occurrences: readonly Occurrence[], notEnd?: ReadonlySet<string>): Occurrence | undefined {
  const sightings = sightingsOf(occurrences);
  const lastStart = sightings.length ? sightings[sightings.length - 1]!.observed_at_ms : -Infinity;
  return occurrences.filter(isArea).filter(o => endsAt(o) > lastStart && !notEnd?.has(o.id))
    .reduce<Occurrence | undefined>((best, o) => !best || endsAt(o) > endsAt(best) || (endsAt(o) === endsAt(best) && o.id > best.id) ? o : best, undefined);
}

type ChainTie = {area: Occurrence, tie: [number, number][]};

/**
 * The ties of one chain of a track, as the build published them on its areas (decision 126):
 * the route from its last sighting to the edge of the end area's range (`tie`), and from the edge
 * of the start area's range to its first sighting (`tie_start`). Each is kept only if it still
 * joins what is drawn: it starts (or ends) at the sighting that is now the chain's last (or
 * first), which a tab's own sighting may have changed; otherwise it is dropped, since a route
 * drawn from elsewhere would not be one by sea.
 */
function chainTies({reports, notEnd, first: firstBranch}: Chain): {start?: ChainTie, end?: ChainTie} {
  const {first, last, end, start: area} = tieAreas(reports, notEnd);
  const start = firstBranch ? area : undefined;
  const endTie = end?.tie && end.tie.length >= 2 && near(end.tie[0]!, coord(last!)) ? end.tie : undefined;
  const startTie = start?.tie_start && start.tie_start.length >= 2 && near(start.tie_start[start.tie_start.length - 1]!, coord(first!)) ? start.tie_start : undefined;
  return {...(startTie && {start: {area: start!, tie: startTie}}), ...(endTie && {end: {area: end!, tie: endTie}})};
}

/**
 * A segment's ties as lines for the map: dotted, quieter than the track (decision 126). On a
 * track that forks, each chain's (decision 134), each area's once: the start ties, then the end ties.
 */
export function segment2ties(segment: Segment): Feature<LineString, TieProperties>[] {
  const all = chainsOf(segment).map(chainTies);
  const once = (ties: (ChainTie | undefined)[]) => [...new Map(ties.flatMap(t => t ? [[t.area.id, t] as const] : [])).values()];
  return [
    ...once(all.map(t => t.start)).map(({area, tie}) => ({type: 'Feature' as const, id: `tie-to-${area.id}`, geometry: {type: 'LineString' as const, coordinates: tie}, properties: {end: 'start' as const}})),
    ...once(all.map(t => t.end)).map(({area, tie}) => ({type: 'Feature' as const, id: `tie-from-${area.id}`, geometry: {type: 'LineString' as const, coordinates: tie}, properties: {end: 'end' as const}})),
  ];
}

/**
 * An arrow at the middle of each hop of a track, turned to point along it. A hop is the
 * drawn line from one report to the next, and its middle is halfway along that line as
 * drawn, which for a leg routed around land is on the route, not on the chord between
 * the two reports. The angle is that of the piece of the line the arrow sits on,
 * measured on the Mercator map, clockwise from east, since that is the way it is drawn.
 */
export function travelArrows(segment: Segment): Feature<Point, {rotation: number}>[] {
  return travelParts(segment).hops.map(hop => {
    const xy = hop.map(p => fromLonLat(p));
    const lengths = xy.slice(1).map(([x, y], i) => Math.hypot(x - xy[i]![0], y - xy[i]![1]));
    let remaining = lengths.reduce((sum, l) => sum + l, 0) / 2;
    let piece = 0;
    while (piece < lengths.length - 1 && remaining > lengths[piece]!) remaining -= lengths[piece++]!;
    const [start, finish] = [hop[piece]!, hop[piece + 1]!];
    const along = lengths[piece]! > 0 ? remaining / lengths[piece]! : 0.5;
    const [x0, y0] = xy[piece]!, [x1, y1] = xy[piece + 1]!;
    return {
      type: 'Feature',
      geometry: {type: 'Point', coordinates: [start[0] + (finish[0] - start[0]) * along, start[1] + (finish[1] - start[1]) * along]},
      properties: {rotation: -Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI},
    };
  });
}

/**
 * Where a track's animals might be now, and in half an hour, if they kept to their species'
 * usual speed: two rings, fainter the older the guess, each labelled at its top. Nothing for a
 * track whose latest report ended six hours ago or more.
 *
 * Where the track's latest report is an area (the area at its end, `endAreaOf`), the animals
 * were somewhere in its range when it ended, so each ring is the range grown by how far they
 * could have swum since: centred on the area's centre, its radius the area's radius plus the
 * speed times the time since the area ended, and since then plus half an hour. That holds with a
 * tie, without one, and for a track of fewer than two sightings (decision 126). Where the latest
 * report is a sighting, the rings are centred on the last sighting, as before, and a track needs
 * a second report to have one. On a track that forks, all this is of the head's chain
 * (`headChain`, decision 134).
 */
export function imputedPositions(segment: Segment, now: number): Feature<LineString | Point, {opacity: number} | {label: string}>[] {
  const speed = segment.expectedTravelSpeedKmph;
  if (!speed)
    return [];
  const {reports, notEnd} = headChain(segment);
  const area = endAreaOf(reports, notEnd);
  const sightings = sightingsOf(reports);
  // A track whose latest report is a sighting has the ring round it, as it always had, with or
  // without a line: it needs a second report (a bout, or a second sighting), as a one-report track has none.
  // A relayed report is not a report here (decision 128): the ring follows the reports that remain.
  if (!area && (sightings.length === 0 || reports.filter(o => !isRelayed(o)).length < 2))
    return [];
  const centre = area ? coord(area) : coord(sightings[sightings.length - 1]!);
  const baseKm = area ? (area.area_m ?? 0) / 1000 : 0;
  // A bout still being heard has no age yet, so it has the range as it is; for a sighting the age is as it always was.
  const sinceMs = now - (area ? endsAt(area) : sightings[sightings.length - 1]!.observed_at_ms);
  const ageHours = (area ? Math.max(0, sinceMs) : sinceMs) / hour_in_ms;
  if (ageHours >= 6)
    return [];
  return [ageHours, ageHours + 0.5].flatMap(delayHours => {
    const radiusKm = baseKm + (area ? Math.max(delayHours, 0) : delayHours) * speed;
    const opacity = 3 / (3 + 4 * delayHours * ageHours);
    const ring = circle(centre, Math.max(radiusKm, 0.001), {steps: 64, units: 'kilometers'}) as Feature<Polygon>;
    const outline = ring.geometry.coordinates[0]!;
    return [
      {type: 'Feature', geometry: {type: 'LineString', coordinates: outline}, properties: {opacity}},
      {
        type: 'Feature',
        // The ring's northernmost point: turf starts its circle due north.
        geometry: {type: 'Point', coordinates: outline[0]!},
        // A hearing range grown by the swim since says what it is; a ring round a sighting says the speed it is drawn at.
        properties: {label: delayHours !== ageHours ? `in 30min` : area ? `heard here, now within ${Math.ceil(radiusKm - 1e-9)} km` : `now at ${speed}km/h`},
      },
    ];
  });
}

function coord({location: {lat, lon}}: Occurrence): [number, number] {
  return [lon, lat];
}
