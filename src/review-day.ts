/**
 * A day as the review page shows it (decision 152): the Facebook reports, read in the browser
 * and grouped by the post they came from, beside the day's published reports, with how far and
 * how long each is from the one before it in its group. Pure; the page fetches what it needs
 * and draws what this returns (review-page.ts).
 */

import { distance } from '@turf/distance';

import { observedDate, travelSpeedFor } from './constants.ts';
import { channelOf } from './encounter.ts';
import { currentWording, reportsOf, standingTextsOf, type Finder, type LeftOut, type Report, type ReportTime } from './facebook-reports.ts';
import type { SeenPost } from './facebook-merged-post.ts';
import type { PostTitle } from './facebook-title.ts';
import type { AnimalName } from './catalog.ts';
import type { FinderPlace, Found, Role } from './place-finder.ts';
import { MARGIN_KM, ROUTE_MARGIN_KM } from './reading-margins.ts';
import { chosenPlace, placed, reportEntity, reportIdentifiers, reportPlaces, reportToOccurrence } from './review-occurrence.ts';
import { occurrences2segments } from './segments.ts';
import { labelForSegment } from './symbology.ts';
import type { Occurrence } from './types.ts';

export type Names = ReadonlyMap<string, AnimalName>;

/** A place as the table and the map show it. */
export type PlaceView = {
  name: string,
  /** Its kind in words ("point", "ferry terminal"). */
  kind: string | null,
  /** The town it is by, telling namesakes apart: "5 km NW of Langley". */
  near: string | null,
  /** What the report says of it; null for a published report's own point. */
  role: string | null,
  lon: number,
  lat: number,
  /** A ferry route's ends. */
  line?: [number, number][],
  /** How far round the point the animals may have been, or null when nothing says. */
  radiusKm: number | null,
};

/** A stretch of a report's text that names a place; `animals` when it says where they were. */
export type Mark = {start: number, end: number, animals: boolean, role: string};

export type Reply = {author: string, text: string};

export type ReviewRow = {
  id: string,
  facebook: boolean,
  /** Epoch seconds. */
  at: number | null,
  until: number | null,
  /** Where a Facebook report's time came from; null for a published report's. */
  timeFrom: string | null,
  source: string,
  observer: string | null,
  text: string,
  marks: Mark[],
  /** For a reply, who and what it answers. */
  answers: Reply | null,
  replies: Reply[],
  /** The animals, heading and behaviour read, in that order. */
  read: string[],
  place: PlaceView | null,
  /** Names in the text that no list holds. */
  unknown: string[],
  /** The other places the reader found, or could have meant by the chosen name, numbered from 1 on the map. */
  others: PlaceView[],
  /** What the join takes, for a report with a time and a place. */
  occurrence: Occurrence | null,
};

/** From a report to the one before it in its group, in a straight line. */
export type Hop = {
  from: string,
  km: number,
  minutes: number,
  /** The speed it implies beside the animals' usual speed (`speedStep`); null where that isn't known. */
  step: 0 | 1 | 2 | 3 | null,
};

export type ReviewGroup = {
  id: string,
  label: string,
  /** A data colour: the group's points on the map, and its node on the table's track line. */
  colour: string,
  post: boolean,
  /** Newest first, a report with no time last. */
  rows: ReviewRow[],
  /** A post's lines and comments that are none of its reports of this day. */
  leftOut: {key: string, kind: LeftOut['kind'] | 'another day', author: string | null, text: string}[],
};

export type ReviewDay = {date: string, groups: ReviewGroup[], hops: Map<string, Hop>};

/** A colour for each post, in turn (data colours: Okabe and Ito's, told apart without red and green). */
export const GROUP_COLOURS = ['#D55E00', '#009E73', '#0072B2', '#CC79A7', '#56B4E9', '#E69F00'];
/** A group of published reports alone (data colour). */
export const OTHER_COLOUR = '#6B7280';

/**
 * The colour of the line between two reports, by the speed it implies as a share of the group's
 * usual speed (data colours): at most that speed, at most twice it, at most three times, and
 * beyond, which the join rule refuses and the line shows dashed.
 */
export const SPEED_STEPS = [
  {colour: '#2c7fb8', label: 'their usual speed or less'},
  {colour: '#e3a21a', label: 'up to twice it'},
  {colour: '#e3631a', label: 'up to three times'},
  {colour: '#b3261e', label: 'faster than the join rule allows'},
] as const;

/** Which of `SPEED_STEPS` a hop is, after the join rule's 3 km allowance for where each report was placed. */
export function speedStep(km: number, minutes: number, usualKmh: number): 0 | 1 | 2 | 3 {
  const ratio = minutes > 0 ? Math.max(0, km - 3) / (minutes / 60) / usualKmh : (km > 3 ? Infinity : 0);
  return ratio <= 1 ? 0 : ratio <= 2 ? 1 : ratio <= 3 ? 2 : 3;
}

/** "3 min", "1 h", "1 h 5 min". */
export const duration = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;

export const hopText = (hop: Pick<Hop, 'km' | 'minutes'>) => `${hop.km} km in ${duration(hop.minutes)}`;

/** Where a report's time came from, in the page's words. */
export function timeSource(time: ReportTime): string {
  if (time.from === 'text') return 'in the text';
  if (time.from === 'reply') return "observer's reply";
  return time.clock || time.exact ? 'posted' : "Facebook's rough time";
}

export const ROLE_WORDS: Record<Role, string> = {
  animals: 'where the animals were',
  destination: 'where they were heading',
  origin: 'where they came from',
  observer: 'where the observer stood',
  offset: 'a place a direction is reckoned from',
  extent: 'the end of a spread group',
};

const KIND_WORDS: Record<string, string> = {ferry_terminal: 'ferry terminal', nature_reserve: 'nature reserve', water: 'water'};
const kindWords = (kind: string | undefined) => kind ? KIND_WORDS[kind] ?? kind : null;

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const TOWN_KINDS = new Set(['town', 'city', 'village', 'hamlet']);
const km = (a: {lon: number, lat: number}, b: {lon: number, lat: number}) => distance([a.lon, a.lat], [b.lon, b.lat]);

/** "2 km NW of Langley" or "at Langley", by the nearest town within 40 km, to tell places of one name apart. */
export function nearTown(places: readonly FinderPlace[]): (p: {name: string, lon: number, lat: number}) => string | null {
  const towns = places.filter(p => p.community || TOWN_KINDS.has(p.kind));
  return p => {
    let best: FinderPlace | null = null, away = Infinity;
    for (const town of towns) {
      if (town.name === p.name) continue;
      const d = km(town, p);
      if (d < away) [best, away] = [town, d];
    }
    if (!best || away > 40) return null;
    if (away < 0.5) return `at ${best.name}`;
    const r = Math.PI / 180;
    const y = Math.sin((p.lon - best.lon) * r) * Math.cos(p.lat * r);
    const x = Math.cos(best.lat * r) * Math.sin(p.lat * r) - Math.sin(best.lat * r) * Math.cos(p.lat * r) * Math.cos((p.lon - best.lon) * r);
    const bearing = (Math.atan2(y, x) / r + 360) % 360;
    return `${Math.round(away)} km ${COMPASS[Math.round(bearing / 45) % 8]} of ${best.name}`;
  };
}

type Near = ReturnType<typeof nearTown>;

function placeView(found: Found & {lon: number, lat: number}, at: {kind?: string, lon: number, lat: number}, near: Near): PlaceView {
  const route = found.line && found.line.length > 1;
  return {
    name: found.name,
    kind: kindWords(at.kind),
    near: route ? null : near({name: found.name, lon: at.lon, lat: at.lat}),
    role: found.roles.includes('animals') ? ROLE_WORDS.animals : found.roles[0] ? ROLE_WORDS[found.roles[0]] : null,
    lon: at.lon,
    lat: at.lat,
    ...(route && {line: found.line!}),
    radiusKm: route ? ROUTE_MARGIN_KM : MARGIN_KM[at.kind ?? ''] ?? 3,
  };
}

const samePoint = (a: {name: string, lon: number, lat: number}, b: {name: string, lon: number, lat: number}) =>
  a.name === b.name && Math.abs(a.lon - b.lon) < 1e-4 && Math.abs(a.lat - b.lat) < 1e-4;

/** The chosen place, and every other the report's words could put it at. */
function reportPlaceViews(report: Report, near: Near): {place: PlaceView | null, others: PlaceView[], unknown: string[]} {
  const chosen = chosenPlace(report);
  const place = chosen && placeView(chosen, chosen, near);
  const others: PlaceView[] = [];
  for (const found of reportPlaces(report).filter(placed)) {
    // Each listed place of the name: which one the text means is the curator's choice.
    for (const at of found.places?.length && !found.line ? found.places : [found]) {
      const view = placeView(found, at as {kind?: string, lon: number, lat: number}, near);
      if ([place, ...others].some(p => p && samePoint(p, view))) continue;
      others.push(view);
    }
  }
  return {place, others, unknown: [...new Set(reportPlaces(report).filter(f => f.unknown).map(f => f.name))]};
}

const heading = (direction: string) => direction === 'milling' ? 'milling' : `heading ${direction}`;

const animalName = (names: Names, entity: string | null) => {
  const name = entity ? names.get(entity) : undefined;
  return name?.common_name ?? name?.taxon_common_name ?? null;
};

/** The animals, heading and behaviour a report is read as, each borrowed one saying where from. */
export function readOf(report: Report, title: PostTitle | null, names: Names): string[] {
  const own = report.reading.claims.filter(c => c.presence !== 'absent');
  const identifiers = reportIdentifiers(report);
  const animals = own.length ? identifiers
    : report.borrowed ? identifiers.map(i => `${i} (from the ${report.borrowed!.from})`)
    : report.reading.taxa.map(t => animalName(names, t.taxon)).filter((n): n is string => !!n);
  const fallback = animals.length ? animals
    : [animalName(names, reportEntity(report, title))].flatMap(n => n ? [`${n} (from the title)`] : []);
  const direction = report.reading.direction ? heading(report.reading.direction)
    : report.thread?.direction ? `${heading(report.thread.direction)} (from a reply)` : null;
  return [...new Set(fallback), ...(direction ? [direction] : []), ...report.reading.behaviour];
}

const marksOf = (report: Report): Mark[] => report.places
  .flatMap(p => p.spans.map(([start, end], i) => {
    const role = p.roles[i] ?? 'animals';
    return {start: start + report.offset, end: end + report.offset, animals: role === 'animals', role: ROLE_WORDS[role]};
  }))
  .sort((a, b) => a.start - b.start);

function repliesOf(post: SeenPost, report: Report): {answers: Reply | null, replies: Reply[]} {
  const said = (c: SeenPost['comments'][number]) => ({author: c.author, text: currentWording(c)?.text ?? ''});
  const answered = report.replyTo ? post.comments.find(c => c.id === report.replyTo) : undefined;
  return {
    answers: answered ? said(answered) : null,
    replies: report.row === 'comment' ? post.comments.filter(c => c.replyTo === report.key).sort((a, b) => a.position - b.position).map(said) : [],
  };
}

function facebookRow(post: SeenPost, report: Report, title: PostTitle | null, names: Names, near: Near): ReviewRow {
  const {place, others, unknown} = reportPlaceViews(report, near);
  return {
    id: `facebook:${report.key}`,
    facebook: true,
    at: report.time?.at ?? null,
    until: report.time?.until ?? null,
    timeFrom: report.time ? timeSource(report.time) : null,
    source: 'Facebook',
    observer: report.author,
    text: report.text,
    marks: marksOf(report),
    ...repliesOf(post, report),
    read: readOf(report, title, names),
    place,
    others,
    unknown,
    occurrence: reportToOccurrence(report, title, names),
  };
}

/** A published report's text without the markup Maplify and iNaturalist send. */
const plain = (body: string | null) => (body ?? '').replace(/<br\s*\/?\s*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

function otherRow(o: Occurrence, near: Near): ReviewRow {
  const {lon, lat} = o.location ?? {lon: null, lat: null};
  const radius = (o.area_m ?? o.accuracy ?? 0) / 1000;
  const name = o.place ?? 'as the source placed it';
  return {
    id: o.id,
    facebook: false,
    at: o.observed_at_ms / 1000,
    until: o.observed_until ? Date.parse(o.observed_until) / 1000 : null,
    timeFrom: null,
    source: channelOf(o),
    observer: o.observer ?? o.attribution,
    text: plain(o.body) || (o.taxon.vernacular_name ?? ''),
    marks: [],
    answers: null,
    replies: [],
    read: [o.taxon.vernacular_name, ...(o.identifiers ?? []), o.direction && heading(o.direction), ...(o.behaviour ?? [])]
      .filter((x): x is string => !!x),
    place: lon === null || lat === null ? null : {
      name, kind: null, near: near({name, lon, lat}), role: null, lon, lat, radiusKm: radius || null,
    },
    unknown: [],
    others: [],
    occurrence: lon === null || lat === null ? null : o,
  };
}

const newestFirst = (a: ReviewRow, b: ReviewRow) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || a.id.localeCompare(b.id);
const groupNewest = (g: ReviewGroup) => g.rows[0]?.at ?? -Infinity;

/** A post's label: its title's group number, animals and region. */
export function postLabel(title: PostTitle | null): string {
  if (!title) return 'Post with no dated title';
  const kind = title.kind && `${title.kind.charAt(0).toUpperCase()}${title.kind.slice(1)}`;
  return [title.group && `Group ${title.group.toLowerCase()}`, kind, title.region].filter(Boolean).join(' · ') || 'Post';
}

/** The hops down a group, each from the report before it that has a time and a place. */
function hopsOf(rows: readonly ReviewRow[], hops: Map<string, Hop>): void {
  const chain = rows.filter(r => r.at !== null && r.place).toSorted((a, b) => -newestFirst(a, b));
  for (let i = 1; i < chain.length; i++) {
    const before = chain[i - 1]!, row = chain[i]!;
    const metres = km(before.place!, row.place!), minutes = (row.at! - before.at!) / 60;
    const usual = travelSpeedFor(row.occurrence?.taxon.scientific_name ?? null)
      ?? travelSpeedFor(before.occurrence?.taxon.scientific_name ?? null);
    hops.set(row.id, {
      from: before.id,
      km: Math.round(metres * 10) / 10,
      minutes: Math.round(minutes),
      step: usual ? speedStep(metres, minutes, usual) : null,
    });
  }
}

/**
 * The day's groups. Each post is a group of its reports. A published report is under a post when
 * the join rule (segments.ts), run here over both together with straight-line distances, puts it
 * in a track with one of that post's reports; under the post nearest it in time, when the track
 * holds several posts'. Otherwise it is in a group with the others of the track the build put it
 * in (`segment`).
 */
export function buildReviewDay({date, posts, others, finder, places, names}: {
  date: string,
  posts: readonly SeenPost[],
  others: readonly Occurrence[],
  finder: Finder,
  places: readonly FinderPlace[],
  names: Names,
}): ReviewDay {
  const near = nearTown(places);
  const standing = standingTextsOf(posts);
  const onDay = (at: number) => observedDate(new Date(at * 1000).toISOString()).toString() === date;
  const groups = posts.map((post): ReviewGroup => {
    const read = reportsOf(post, finder, standing);
    const ofDay = (r: Report) => r.time ? onDay(r.time.at) : read.date === date;
    return {
      id: `post:${post.postId}`,
      label: postLabel(read.title),
      colour: OTHER_COLOUR,
      post: true,
      rows: read.reports.filter(ofDay).map(r => facebookRow(post, r, read.title, names, near)).sort(newestFirst),
      leftOut: [
        ...read.others.map(({key, kind, author, text}) => ({key, kind, author, text})),
        ...read.reports.filter(r => !ofDay(r)).map(r => ({key: r.key, kind: 'another day' as const, author: r.author, text: r.text})),
      ],
    };
  });

  const postOf = new Map(groups.flatMap(g => g.rows.map(r => [r.id, g] as const)));
  const occurrences = [...others, ...groups.flatMap(g => g.rows.flatMap(r => r.occurrence ? [r.occurrence] : []))];
  const joined = new Map<string, ReviewGroup>();
  for (const segment of occurrences2segments(occurrences)) {
    const fromPosts = segment.occurrences.filter(o => postOf.has(o.id));
    if (!fromPosts.length) continue;
    for (const o of segment.occurrences) {
      if (postOf.has(o.id)) continue;
      const nearest = fromPosts.reduce((a, b) => Math.abs(b.observed_at_ms - o.observed_at_ms) < Math.abs(a.observed_at_ms - o.observed_at_ms) ? b : a);
      joined.set(o.id, postOf.get(nearest.id)!);
    }
  }

  const tracks = new Map<string, Occurrence[]>();
  for (const o of others) {
    const post = joined.get(o.id);
    if (post) { post.rows.push(otherRow(o, near)); continue; }
    const id = o.segment ?? o.id;
    tracks.set(id, [...tracks.get(id) ?? [], o]);
  }
  const trackGroups = [...tracks].map(([id, members]): ReviewGroup => {
    const oldestFirst = members.toSorted((a, b) => a.observed_at_ms - b.observed_at_ms);
    const place = oldestFirst.findLast(o => o.place)?.place;
    return {
      id: `track:${id}`,
      label: [labelForSegment(oldestFirst), place].filter(Boolean).join(' · '),
      colour: OTHER_COLOUR,
      post: false,
      rows: members.map(o => otherRow(o, near)).sort(newestFirst),
      leftOut: [],
    };
  });

  for (const group of groups) group.rows.sort(newestFirst);
  const byNewest = (a: ReviewGroup, b: ReviewGroup) => groupNewest(b) - groupNewest(a) || a.id.localeCompare(b.id);
  groups.sort(byNewest);
  groups.forEach((g, i) => { g.colour = GROUP_COLOURS[i % GROUP_COLOURS.length]!; });
  const all = [...groups, ...trackGroups.sort(byNewest)];
  const hops = new Map<string, Hop>();
  for (const group of all) hopsOf(group.rows, hops);
  return {date, groups: all, hops};
}

/** Every row's id in the order the table lists them. */
export const rowIds = (day: ReviewDay): string[] => day.groups.flatMap(g => g.rows.map(r => r.id));
