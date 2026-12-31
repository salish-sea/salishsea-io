/**
 * A day as the review page shows it (decision 152): the Facebook reports, read in the browser
 * and grouped by the post they came from, beside the day's published reports, with how far and
 * how long each is from the one before it in its group. Pure; the page fetches what it needs
 * and draws what this returns (review-page.ts).
 */

import { distance } from '@turf/distance';

import { observedDate, travelSpeedFor } from './constants.ts';
import { channelOf } from './encounter.ts';
import { canBorrow } from './facebook-context.ts';
import { currentWording, reportsOf, standingTextsOf, type Finder, type LeftOut, type PostReports, type Report, type ReportTime } from './facebook-reports.ts';
import { isGone, type SeenPost } from './facebook-merged-post.ts';
import type { PostTitle } from './facebook-title.ts';
import type { AnimalName } from './catalog.ts';
import { correctedPlace } from './review-correction.ts';
import type { Corrections, PlaceCorrection } from './review-decision.ts';
import type { FinderPlace, Found, Role } from './place-finder.ts';
import { MARGIN_KM, ROUTE_MARGIN_KM } from './reading-margins.ts';
import { chosenPlace, placed, reportEntity, reportIdentifiers, reportPlaces, reportToOccurrence } from './review-occurrence.ts';
import { HOP_ALLOWANCE_M, HOP_LIMIT_HOURS, HOP_LIMIT_M } from './segments.ts';
import { dayTracks } from './day-tracks.ts';
import { labelForSegment, taxonGroup, type GroupKey } from './symbology.ts';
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
  /** The animals' scientific name, for their usual speed, whether or not the report has a place. */
  species: string | null,
  /** A curator's corrections, which the fields above then show (`correctDay`). */
  corrections: Corrections,
  /** What was read, where a correction shows in its stead: the time, and the animals' words. */
  was?: {at?: {at: number | null, until: number | null, rough: boolean}, animals?: string[]},
  /** For a report listed under another group than its post, the heading of the post it is on. */
  movedFrom?: string,
  /** The group it has been moved to, where it isn't listed there yet. */
  movingTo?: string,
  /** Its group is a post that isn't on this day. */
  away?: true,
  /** The reader's places, its choice first: what a correction chooses among. */
  readerPlaces: PlaceView[],
  /** What the join takes, for a report with a time of sighting and a place. */
  occurrence: Occurrence | null,
  /** Its time is only when it was posted, so no speed is worked out from it. */
  approximate: boolean,
  postTitle?: string,
  guessed?: 'thread' | 'post',
  /** Its thread as on Facebook: the comment at its head and every reply, or for a line the post's own lines. */
  thread?: {url: string, entries: {id: string, author: string | null, at: number | null, rough: boolean, text: string, reply: boolean}[]},
  /**
   * For a Facebook report, what the reader made of it and when the wording it read was first
   * seen: what an approval keeps (decisions 152 and 154), with the post it is on and that
   * post's title, which the animals may come from.
   */
  facebookReport: {report: Report, wordingFirstSeenAt: string, postId: string, title: PostTitle | null,
    /** For a moved report, which `report` and `title` then read as of its new group: that group, and both as on its post. */
    readIn?: string | null, own?: {report: Report, title: PostTitle | null}} | null,
};

/** From a report to the one before it in its group, in a straight line. */
export type Hop = {
  from: string,
  km: number,
  minutes: number,
  /** The speed it implies beside the animals' usual speed (`speedStep`); null where that isn't known. */
  step: 0 | 1 | 2 | 3 | null,
  /** Either report's time is only when it was posted. */
  approximate: boolean,
};

export type ReviewGroup = {
  id: string,
  label: string,
  /** A data colour: the group's points on the map, and its node on the table's track line. */
  colour: string,
  post: boolean,
  /** Newest first, a report with no time last. */
  rows: ReviewRow[],
  /** A post's lines and comments that are no report. */
  leftOut: {key: string, kind: LeftOut['kind'] | 'not a whale', author: string | null, text: string}[],
  /** A post's reports of other days. */
  otherDay: {key: string, author: string | null, text: string}[],
  /** For a post, every report the reader makes of it, of any day, by row id: a decision about another is listed apart. */
  reportIds: string[],
  /** For a post, its title and what it lends a report that names no animals. */
  title?: PostTitle | null,
  lends?: PostReports['lends'],
};

export type ReviewDay = {date: string, groups: ReviewGroup[], hops: Map<string, Hop>, near: Near, names: Names};

/** A colour for each post, in turn (data colours: greens, purple, pink and brown, none a speed's). */
export const GROUP_COLOURS = ['#009E73', '#7B3294', '#E377C2', '#8C564B', '#808000'];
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
  {colour: '#b3261e', label: 'beyond what the join rule allows'},
] as const;

/**
 * Which of `SPEED_STEPS` a hop is, after the join rule's allowance for where each report was placed:
 * the last for any hop farther or longer than the rule joins, however slow. `slackKm` of the
 * distance is forgiven besides, as `fit` forgives it (`pairScore`'s).
 */
export function speedStep(km: number, minutes: number, usualKmh: number, slackKm = 0): 0 | 1 | 2 | 3 {
  if ((km - slackKm) * 1000 > HOP_LIMIT_M || minutes > HOP_LIMIT_HOURS * 60) return 3;
  const beyond = km - slackKm - HOP_ALLOWANCE_M / 1000;
  const ratio = minutes > 0 ? Math.max(0, beyond) / (minutes / 60) / usualKmh : (beyond > 0 ? Infinity : 0);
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
  return time.clock || time.exact ? 'posted' : ROUGH_TIME;
}

/** What a time only roughly known by Facebook's age of the comment shows as coming from. */
export const ROUGH_TIME = "Facebook's rough time";

/** The name a point put by hand shows under. */
export const BY_HAND = 'put there by hand';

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

/** The animals a report is read as, each borrowed one saying where from. */
function animalsOf(report: Report, title: PostTitle | null, names: Names): string[] {
  const own = report.reading.claims.filter(c => c.presence !== 'absent');
  const identifiers = reportIdentifiers(report);
  // A code is the report's own, borrowed, or one the observer added in a reply.
  const from = (i: string) => own.some(c => i === c.code || i === `${c.code}?`) ? i
    : `${i} (from ${report.borrowed?.labels.includes(i) ? `the ${report.borrowed.from}` : 'a reply'})`;
  const animals = identifiers.length ? identifiers.map(from)
    : report.reading.taxa.map(t => animalName(names, t.taxon)).filter((n): n is string => !!n);
  const fallback = animals.length ? animals
    : [animalName(names, reportEntity(report, title))].flatMap(n => n ? [`${n} (from the title)`] : []);
  return [...new Set(fallback)];
}

/** The heading and behaviour. */
function doingOf(report: Report): string[] {
  const direction = report.reading.direction ? heading(report.reading.direction)
    : report.thread?.direction ? `${heading(report.thread.direction)} (from a reply)` : null;
  return [...(direction ? [direction] : []), ...report.reading.behaviour];
}

/** The animals, heading and behaviour a report is read as. */
export const readOf = (report: Report, title: PostTitle | null, names: Names): string[] =>
  [...new Set([...animalsOf(report, title, names), ...doingOf(report)])];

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

/** When the report's wording was first seen: a comment's current wording, or a line's own. */
function wordingFirstSeenAt(post: SeenPost, report: Report): string {
  const comment = post.comments.find(c => c.id === report.key);
  if (comment) return currentWording(comment)?.firstSeenAt ?? comment.firstSeenAt;
  return post.lines.find(l => `${post.postId}:${l.nth}:${l.text}` === report.key)?.firstSeenAt ?? post.firstSeenAt;
}

function threadOf(post: SeenPost, report: Report): NonNullable<ReviewRow['thread']> {
  const url = `https://www.facebook.com/groups/${encodeURIComponent(post.groupId)}/posts/${encodeURIComponent(post.postId)}/`;
  if (report.row === 'line') return {url, entries: post.lines.filter(l => !isGone(l.lastSeenAt, post.linesSeenAt)).toSorted((a, b) => a.position - b.position)
    .map(l => ({id: `facebook:${post.postId}:${l.nth}:${l.text}`, author: null, at: null, rough: false, text: l.text, reply: false}))};
  const head = report.replyTo ?? report.key;
  const comments = post.comments.filter(c => (c.id === head || c.replyTo === head) && !isGone(c.lastSeenAt, post.commentsSeenAt))
    .toSorted((a, b) => Number(b.id === head) - Number(a.id === head) || a.position - b.position);
  return {
    url: `${url}?comment_id=${encodeURIComponent(head)}${report.replyTo ? `&reply_comment_id=${encodeURIComponent(report.key)}` : ''}`,
    entries: comments.map(c => ({id: `facebook:${c.id}`, author: c.author, at: Date.parse(c.postedAt) / 1000, rough: !c.exact, text: currentWording(c)?.text ?? '', reply: c.id !== head})),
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
    thread: threadOf(post, report),
    read: readOf(report, title, names),
    place,
    others,
    species: names.get(reportEntity(report, title) ?? '')?.inaturalist_scientific_name ?? null,
    corrections: {},
    readerPlaces: place ? [place, ...others] : others,
    unknown,
    occurrence: reportToOccurrence(report, title, names),
    approximate: report.time?.from === 'posted',
    facebookReport: {report, wordingFirstSeenAt: wordingFirstSeenAt(post, report), postId: post.postId, title},
  };
}

/**
 * A published report's text without the markup Maplify and iNaturalist send, its blocks kept
 * apart and its character references read. DOMParser's document runs and loads nothing.
 */
function plain(body: string | null): string {
  const spaced = (body ?? '').replace(/<\/?(?:br|p|div|li|ul|ol|h[1-6]|tr|td|blockquote)\b[^>]*>/gi, ' $&');
  const document = new DOMParser().parseFromString(spaced, 'text/html');
  for (const element of document.querySelectorAll('script, style')) element.remove();
  return (document.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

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
    species: o.taxon.scientific_name,
    corrections: {},
    readerPlaces: [],
    occurrence: lon === null || lat === null ? null : o,
    approximate: false,
    facebookReport: null,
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
    const usual = travelSpeedFor(row.species) ?? travelSpeedFor(before.species);
    const approximate = before.approximate || row.approximate;
    // Between a Facebook report and a published one, as when the track was fitted to the post:
    // the Facebook report is placed only as closely as its place's radius.
    const slack = before.facebook === row.facebook ? 0 : (before.facebook ? before : row).place!.radiusKm ?? 0;
    hops.set(row.id, {
      from: before.id,
      km: Math.round(metres * 10) / 10,
      minutes: Math.round(minutes),
      step: usual && !approximate ? speedStep(metres, minutes, usual, slack) : null,
      approximate,
    });
  }
}

export type ReadPost = {post: SeenPost, read: PostReports};

/** Each post's reports, as the reader makes them. */
export function readPosts(posts: readonly SeenPost[], finder: Finder): ReadPost[] {
  const standing = standingTextsOf(posts);
  return posts.map(post => ({post, read: reportsOf(post, finder, standing)}));
}

/**
 * The posts of two of the API's answers, each once: a post sent on both days comes in both, and
 * the copy seen later is kept. In the order first seen.
 */
export function mergePosts(...answers: (readonly SeenPost[])[]): SeenPost[] {
  // Either of the last two is null until a send had every line, or every comment, to see.
  const seen = (p: SeenPost) => [p.lastSeenAt, p.linesSeenAt, p.commentsSeenAt].filter(t => t !== null).toSorted().at(-1)!;
  const byId = new Map<string, SeenPost>();
  for (const post of answers.flat()) {
    const had = byId.get(post.postId);
    if (!had || seen(post) >= seen(had)) byId.set(post.postId, post);
  }
  return [...byId.values()].sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt) || a.postId.localeCompare(b.postId));
}

const WHALES: ReadonlySet<GroupKey> = new Set(['orca', 'baleen', 'toothed', 'dolphin', 'porpoise']);

/** Whether a report is, or for all we read may be, of a whale, dolphin or porpoise: one naming no animal may be. */
const mayBeWhale = (scientificName: string | null) =>
  scientificName === null || scientificName === 'Cetacea' || WHALES.has(taxonGroup(scientificName));

/**
 * The day's groups. Each post is a group of its reports, and the published reports keep the
 * tracks the build put them in (`segment`). A track goes whole under the post it fits best
 * (`fit`); one that fits none is a group of its own.
 */
export function buildReviewDay({date, reads, others: published, places, names}: {
  date: string,
  reads: readonly ReadPost[],
  others: readonly Occurrence[],
  places: readonly FinderPlace[],
  names: Names,
}): ReviewDay {
  const others = published.filter(o => mayBeWhale(o.taxon?.scientific_name ?? null));
  const near = nearTown(places);
  const onDay = (at: number) => observedDate(new Date(at * 1000).toISOString()).toString() === date;
  const groups = reads.flatMap(({post, read}): ReviewGroup[] => {
    const ofDay = (r: Report) => r.time ? onDay(r.time.at) : read.date === date;
    const ofTheDay = read.reports.filter(ofDay).map(r => facebookRow(post, r, read.title, names, near)).sort(newestFirst);
    const rows = ofTheDay.filter(r => mayBeWhale(r.species));
    const notWhales = ofTheDay.filter(r => !mayBeWhale(r.species)).map(r => ({key: r.id.slice('facebook:'.length), kind: 'not a whale' as const, author: r.observer, text: r.text}));
    // The next day's answer brings posts that have nothing to do with this one.
    if (!rows.length && read.date !== date) return [];
    return [{
      id: `post:${post.postId}`,
      label: postLabel(read.title),
      colour: OTHER_COLOUR,
      post: true,
      rows,
      leftOut: [...notWhales, ...read.others.map(({key, kind, author, text}) => ({key, kind, author, text}))],
      otherDay: read.reports.filter(r => !ofDay(r)).map(({key, author, text}) => ({key, author, text})),
      reportIds: read.reports.map(r => `facebook:${r.key}`),
      title: read.title,
      lends: read.lends,
    }];
  });

  // PROTOTYPE: every report through the site's own join, whatever post it came from.
  const posts = groups;
  let facebook = posts.flatMap(g => g.rows.map(row => ({row: {...row, postTitle: g.label} as ReviewRow, post: g.id})));
  const rough = (row: ReviewRow) => row.occurrence ?? (row.facebookReport?.report.time && row.place
    ? reportToOccurrence({...row.facebookReport.report, time: {...row.facebookReport.report.time, from: 'text'}}, row.facebookReport.title, names) : null);
  let rowById = new Map([...facebook.map(f => [f.row.id, f.row] as const), ...others.map(o => [o.id, otherRow(o, near)] as const)]);
  const join = () => dayTracks([...others.map(({segment: _s, follows: _f, meets: _m, ...o}) => o), ...facebook.flatMap(f => rough(f.row) ?? [])] as unknown as Record<string, unknown>[]);
  let joined = join();
  // A post lends its animals only to its reports in the group most of its reports are in.
  const trackOf = () => new Map(joined.flatMap((t, i) => t.occurrences.map(o => [o.id, i] as const)));
  const first = trackOf();
  facebook = facebook.map(f => {
    const mates = facebook.filter(g => g.post === f.post).flatMap(g => first.get(g.row.id) ?? []);
    const most = mates.toSorted((a, b) => mates.filter(m => m === b).length - mates.filter(m => m === a).length || a - b)[0];
    if (first.get(f.row.id) === undefined || first.get(f.row.id) === most) return f;
    const moved = movedRow(f.row, null, names), {report} = moved.facebookReport!;
    return {...f, row: {...moved, occurrence: reportToOccurrence(report, null, names)}};
  });
  rowById = new Map([...facebook.map(f => [f.row.id, f.row] as const), ...others.map(o => [o.id, otherRow(o, near)] as const)]);
  joined = join();
  const kind = (x: ReviewRow) => x.species?.split(' ').slice(0, 2).join(' ');
  const all: ReviewGroup[] = joined.map(t => {
    const place = t.occurrences.map(o => rowById.get(o.id)!.place?.name).findLast(n => n && n !== 'as the source placed it');
    return {id: `track:${t.occurrences[0]!.id}`, label: [labelForSegment(t.occurrences), place].filter(Boolean).join(' · '), colour: OTHER_COLOUR, post: false,
      rows: t.occurrences.map(o => rowById.get(o.id)!), leftOut: [], otherDay: [], reportIds: []};
  });
  const placedIn = new Map(all.flatMap(g => g.rows.map(r => [r.id, g] as const)));
  const none: ReviewGroup = {id: 'none', label: 'Not in a group yet', colour: OTHER_COLOUR, post: false, rows: [], leftOut: [], otherDay: [], reportIds: []};
  for (const {row, post} of facebook) {
    if (placedIn.has(row.id)) continue;
    let best: ReviewGroup | null = null, away = 3 * 3600, by: 'thread' | 'post' = 'post';
    const head = (x: ReviewRow) => x.facebookReport!.report.replyTo ?? x.id.slice('facebook:'.length);
    // Its thread says more than its post: another report of the thread first, then of the post.
    for (const mates of [facebook.filter(f => head(f.row) === head(row)), facebook]) for (const f of best ? [] : mates) {
      const g = placedIn.get(f.row.id);
      if (f.post !== post || !g || kind(f.row) !== kind(row) || row.at === null || f.row.at === null) continue;
      const d = Math.abs(f.row.at - row.at);
      if (d < away) [best, away, by] = [g, d, mates === facebook ? 'post' : 'thread'];
    }
    (best ?? none).rows.push({...row, ...(best && {guessed: by})});
  }
  for (const group of [...all, none]) group.rows.sort(newestFirst);
  all.sort((a, b) => groupNewest(b) - groupNewest(a) || a.id.localeCompare(b.id));
  all.filter(g => g.rows.length > 1).forEach((g, i) => { g.colour = GROUP_COLOURS[i % GROUP_COLOURS.length]!; });
  if (none.rows.length) all.push(none);
  // What each post holds that is no report of the day, a fold for each post.
  all.push(...posts.filter(g => g.leftOut.length || g.otherDay.length).map(g => ({...g, id: `left:${g.id}`, post: false, rows: [], colour: OTHER_COLOUR})));
  const hops = new Map<string, Hop>();
  for (const group of all) hopsOf(group.rows, hops);
  return {date, groups: all, hops, near, names};
}

/** A row with a curator's correction of its place: the reader's other places are then all but the one shown. */
function correctPlace(row: ReviewRow, correction: PlaceCorrection, near: Near): ReviewRow {
  const kept = correctedPlace(correction);
  let place: PlaceView | null = null;
  if (kept) {
    const {byHand, ...at} = kept;
    const shown = byHand ? {...at, name: BY_HAND, kind: 'by hand', role: ROLE_WORDS.animals} : at;
    place = {...shown, near: at.line ? null : near({name: shown.name, lon: at.lon, lat: at.lat})};
  }
  return {...row, place, others: row.readerPlaces.filter(p => !place || !samePoint(p, place))};
}

/**
 * A report as read in another group (decision 154): the animals it took from its own post's
 * lines and title it takes from the new post's instead, and in a group of its own from none.
 * What it took from its thread goes with it.
 */
function movedRow(row: ReviewRow, into: {post_id: string, group: ReviewGroup} | null, names: Names): ReviewRow {
  const {report: own, title: ownTitle, postId} = row.facebookReport!;
  const threads = own.borrowed && own.borrowed.from !== 'post' ? own.borrowed : null;
  const lends = into?.group.lends;
  const lent = !threads && lends && canBorrow(own, lends.labels) ? {labels: lends.labels, from: 'post' as const} : null;
  const title = into?.group.title ?? null;
  const from = (w: Report['restsOn'][number]) => ({...w, post_id: into!.post_id});
  const report: Report = {...own, borrowed: threads ?? lent, restsOn: [
    // Its own wording, and its thread's; the other lines were its old post's.
    ...own.restsOn.filter((w, i) => i === 0 || w.kind === 'comment'),
    ...(lent ? lends!.lines.map(from) : []),
    ...(lends?.title ? [from(lends.title)] : []),
    // A clock time's day is read from the old post's title, so the approval still rests on it.
    ...(own.time?.clock != null ? own.restsOn.filter((w, i) => i > 0 && w.kind === 'title') : []),
  ]};
  return {...row, read: readOf(report, title, names), species: names.get(reportEntity(report, title) ?? '')?.inaturalist_scientific_name ?? null,
    facebookReport: {report, title, postId, wordingFirstSeenAt: row.facebookReport!.wordingFirstSeenAt,
      readIn: into?.post_id ?? null, own: {report: own, title: ownTitle}}};
}

/** A row with its corrections; `posts` are the day's groups by id, for the post it was moved to. */
function correctRow(row: ReviewRow, corrections: Corrections, day: ReviewDay, posts: ReadonlyMap<string, ReviewGroup>): ReviewRow {
  const {place, time, animals, group} = corrections;
  let out = row;
  if (group) {
    const post = group.post_id === null ? null : posts.get(`post:${group.post_id}`);
    if (group.post_id === null) out = movedRow(out, null, day.names);
    else if (!post) out = {...out, away: true};
    else if (group.post_id !== row.facebookReport!.postId) out = movedRow(out, {post_id: group.post_id, group: post}, day.names);
  }
  if (place) out = correctPlace(out, place, day.near);
  const was: NonNullable<ReviewRow['was']> = {};
  if (time) {
    was.at = {at: row.at, until: row.until, rough: row.timeFrom === ROUGH_TIME};
    out = {...out, at: time.at, until: null, approximate: time.about, timeFrom: time.about ? 'corrected, about' : 'corrected'};
  }
  if (animals) {
    const {report, title} = out.facebookReport!;
    was.animals = animalsOf(report, title, day.names);
    const words = animals.identifiers.length ? animals.identifiers : [animalName(day.names, animals.entity) ?? animals.text];
    // Codes that say no species keep the report's.
    const species = animals.entity ? day.names.get(animals.entity)?.inaturalist_scientific_name ?? null : out.species;
    out = {...out, read: [...words, ...doingOf(report)], species};
  }
  return {...out, corrections, was};
}

export const OWN_GROUP_LABEL = 'A group of its own';

/** Where each row is listed: the time it is put in order by, and its group. */
export type Order = ReadonlyMap<string, {at: number | null, group: string}>;

/** The group a row's corrections put it in, `origin` being its post's or track's. */
export function groupOf(row: ReviewRow, corrections: Corrections | undefined, origin: string, groups: ReadonlySet<string>): string {
  const moved = row.facebook ? corrections?.group : undefined;
  if (!moved) return origin;
  if (moved.post_id === null) return `own:${row.id}`;
  return groups.has(`post:${moved.post_id}`) ? `post:${moved.post_id}` : origin;
}

/**
 * The day with these corrections, by row id, and each hop worked out again from them. A report
 * moved to another post is listed under it, and one in a group of its own just below its post.
 * Where `order` has a row, it is listed by that time and under that group, so that the page says
 * when a correction moves a row; groups keep their order and colour. A row moved but not yet
 * listed there, or moved to a post not on this day, has no hop, being no longer of the group it is under.
 */
export function correctDay(day: ReviewDay, corrections: ReadonlyMap<string, Corrections>, order: Order = new Map()): ReviewDay {
  if (!corrections.size && !order.size) return day;
  const groups = day.groups.map(g => ({...g, rows: [] as ReviewRow[]}));
  const byId = new Map(groups.map(g => [g.id, g]));
  const posts = new Map(day.groups.map(g => [g.id, g]));
  const ids = new Set(byId.keys());
  const alone = new Map<string, ReviewGroup[]>();
  let own = 0;
  const colours = day.groups.filter(g => g.post).length;
  for (const group of day.groups) {
    for (const before of group.rows) {
      const correction = before.facebook ? corrections.get(before.id) : undefined;
      let row = correction ? correctRow(before, correction, day, posts) : before;
      const target = groupOf(before, correction, group.id, ids);
      let listed = order.get(row.id)?.group ?? target;
      if (!listed.startsWith('own:') && !byId.has(listed)) listed = target;
      let into = byId.get(listed);
      if (!into) {
        into = {id: listed, label: OWN_GROUP_LABEL, colour: GROUP_COLOURS[(colours + own++) % GROUP_COLOURS.length]!,
          post: false, rows: [], leftOut: [], otherDay: [], reportIds: []};
        byId.set(listed, into);
        alone.set(group.id, [...alone.get(group.id) ?? [], into]);
      }
      if (listed !== group.id) row = {...row, movedFrom: group.label};
      if (listed !== target) row = {...row, movingTo: posts.get(target)?.label ?? OWN_GROUP_LABEL};
      into.rows.push(row);
    }
  }
  const all = groups.flatMap(g => [g, ...alone.get(g.id) ?? []]);
  const placed = (r: ReviewRow) => ({...r, at: order.has(r.id) ? order.get(r.id)!.at : r.at});
  const hops = new Map<string, Hop>();
  for (const group of all) {
    group.rows.sort((a, b) => newestFirst(placed(a), placed(b)));
    hopsOf(group.rows.filter(r => !r.movingTo && !r.away), hops);
  }
  return {...day, groups: all, hops};
}

/**
 * The name a report has in the page's address. A published report's id and a comment's are their
 * source's own numbers, but a line's id is made from its text, which the address must not carry
 * (nor the server logs that record addresses), so a line goes by a hash of its id (32-bit
 * FNV-1a). The hash stays the same however the post's other lines change.
 */
export function addressId(row: ReviewRow): string {
  if (row.facebookReport?.report.row !== 'line') return row.id;
  let hash = 0x811c9dc5;
  for (let i = 0; i < row.id.length; i++) hash = Math.imul(hash ^ row.id.charCodeAt(i), 0x01000193);
  return `facebook:line:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/** Every row's id in the order the table lists them. */
export const rowIds = (day: ReviewDay): string[] => day.groups.flatMap(g => g.rows.map(r => r.id));
