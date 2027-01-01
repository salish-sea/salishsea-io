/**
 * A day as the review page shows it (decisions 152 and 159): the day's Facebook reports, read in
 * the browser, and its published ones, in the groups the rule that joins reports into tracks puts
 * them in, with how far and how long each is from the one before it. `readDay` makes the rows,
 * `groupDay` puts them in groups, once each time the day is shown, and `correctDay` shows the
 * curators' corrections over that as they are made. Pure; the page fetches what it needs and
 * draws what this returns (review-page.ts).
 */

import { distance } from '@turf/distance';

import { observedDate, travelSpeedFor } from './constants.ts';
import { channelOf } from './encounter.ts';
import { dayTracks } from './day-tracks.ts';
import { currentWording, reportsOf, standingTextsOf, type Finder, type LeftOut, type PostReports, type Report, type ReportTime } from './facebook-reports.ts';
import { facebookUrl, isGone, type SeenPost } from './facebook-merged-post.ts';
import type { PostTitle } from './facebook-title.ts';
import type { AnimalName } from './catalog.ts';
import { correctedPlace, textHash } from './review-correction.ts';
import { showsReading, type Corrections, type GroupCorrection, type PlaceCorrection, type Reading, type SaidWording } from './review-decision.ts';
import type { FinderPlace, Found, Role } from './place-finder.ts';
import { MARGIN_KM, ROUTE_MARGIN_KM, STAFF_PLACED_M } from './reading-margins.ts';
import { chosenPlace, placed, reportAnimals, reportEntity, reportIdentifiers, reportPlaces, reportToOccurrence, taxonOf } from './review-occurrence.ts';
import { HOP_ALLOWANCE_M, HOP_LIMIT_HOURS, HOP_LIMIT_M, pairScore } from './segments.ts';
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

/** A comment, reply or line of the thread a report is from; `id` is the id its row has, if it has one. */
export type ThreadEntry = {
  id: string,
  author: string | null,
  /** When it was posted, in epoch seconds, `rough` when only by Facebook's age of it; null for a line. */
  at: number | null,
  rough: boolean,
  text: string,
  reply: boolean,
};

/** Why a report the join left out is listed in its group: its posted time, its thread, or its post. */
export type Guess = 'time' | 'thread' | 'post';

export type ReviewRow = {
  id: string,
  facebook: boolean,
  /** For a Facebook report, where it is there: its comment or reply, or for a line, its post. */
  url?: string,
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
  /** The post a Facebook report is on. */
  post?: {label: string, url: string},
  /** Its thread as on Facebook: the comment at its head and every reply, or for a line the post's own lines. */
  thread?: ThreadEntry[],
  /** The animals, heading and behaviour read, in that order. */
  read: string[],
  place: PlaceView | null,
  /** Names in the text that no list holds. */
  unknown: string[],
  /** The other places the reader found, or could have meant by the chosen name, numbered from 1 on the map. */
  others: PlaceView[],
  /** The animals' scientific name, for their usual speed, whether or not the report has a place. */
  species: string | null,
  /** The species those are of, which the join goes by; null where nothing says. */
  speciesId: number | null,
  /** A curator's corrections, which the fields above then show (`correctDay`). */
  corrections: Corrections,
  /** What was read, where a correction shows in its stead: the time, and the animals' words. */
  was?: {at?: {at: number | null, until: number | null, rough: boolean}, animals?: string[]},
  /** Why the report is in its group, where that is only likely and no curator has said so. */
  guess?: Guess,
  /** For a report a curator moved, the heading of the group it would be in otherwise. */
  movedFrom?: string,
  /** The group it has been moved to, where it isn't listed there yet. */
  movingTo?: {id: string, label: string},
  /** A curator moved it to reports none of which it can be put with now: gone, moved again, or in no group. */
  moveLost?: true,
  /** The reader's places, its choice first, or the one a published report's source gave: what a correction chooses among. */
  readerPlaces: PlaceView[],
  /** For a published report, what was published, whatever a curator has corrected. */
  occurrence: Occurrence | null,
  /** Its time is only when it was posted, so no speed is worked out from it. */
  approximate: boolean,
  /**
   * For a Facebook report, what the reader made of it and when the wording it read was first
   * seen: what an approval keeps (decisions 152 and 154), with the post it is on and that
   * post's title, which the animals may come from.
   */
  facebookReport: {report: Report, wordingFirstSeenAt: string, postId: string, title: PostTitle | null,
    /** The wordings the report's reading on its own post rests on, without their words. */
    said: SaidWording[],
    /** Where `report` and `title` are without some of what its post lends (159), both with all of it. */
    own?: {report: Report, title: PostTitle | null}} | null,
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
  /** Newest first, a report with no time last. */
  rows: ReviewRow[],
};

/** What a post holds that is listed in no group. */
export type PostFold = {
  id: string,
  label: string,
  url: string,
  /** Its lines and comments that are no report, or a report of another animal than a whale. */
  leftOut: {key: string, kind: LeftOut['kind'] | 'not a whale', author: string | null, text: string}[],
  /** Its reports of other days. */
  otherDay: {key: string, author: string | null, text: string}[],
  /** Every report the reader makes of it, of any day, by row id: a decision about another is listed apart. */
  reportIds: string[],
};

/** A day's reports as read, before they are put in groups. */
export type DayReading = {date: string, rows: ReviewRow[], posts: PostFold[], near: Near, names: Names,
  /** Every published report of the day, of whatever animal. */
  publishedIds: ReadonlySet<string>};

export type ReviewDay = {date: string, groups: ReviewGroup[], hops: Map<string, Hop>, posts: PostFold[],
  /** The group most of a post's reports are in, by the post's id: the only one the post lends names to. */
  homes: ReadonlyMap<string, string>,
  near: Near, names: Names, publishedIds: ReadonlySet<string>};

/**
 * A colour for each group of two reports or more, in turn (data colours: greens, purple, pink and brown, none a speed's).
 * Each is a role of src/site.css, light or dark; the map looks it up in review-palette.ts.
 */
export const GROUP_COLOURS = [1, 2, 3, 4, 5].map(n => `var(--review-group-${n})`);
/** A report on its own, or in no group (data colour). */
export const OTHER_COLOUR = 'var(--review-group-other)';

/**
 * The colour of the line between two reports, by the speed it implies as a share of the group's
 * usual speed (data colours): at most that speed, at most twice it, at most three times, and
 * beyond, which the join rule refuses and the line shows dashed.
 */
export const SPEED_STEPS = [
  {colour: 'var(--review-speed-0)', label: 'their usual speed or less'},
  {colour: 'var(--review-speed-1)', label: 'up to twice it'},
  {colour: 'var(--review-speed-2)', label: 'up to three times'},
  {colour: 'var(--review-speed-3)', label: 'beyond what the join rule allows'},
] as const;

/**
 * Which of `SPEED_STEPS` a hop is, after the join rule's allowance for where each report was placed:
 * the last for any hop farther or longer than the rule joins, however slow. `slackKm` of the
 * distance is forgiven besides.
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

export const samePoint = (a: {name: string, lon: number, lat: number}, b: {name: string, lon: number, lat: number}) =>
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

/** An entity's species, by its scientific name and its id. */
const speciesOf = (entity: string | null, names: Names): Pick<ReviewRow, 'species' | 'speciesId'> => {
  const name = entity ? names.get(entity) : undefined;
  return {species: name?.inaturalist_scientific_name ?? null, speciesId: name?.species_id ?? null};
};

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

/** What the report's reading rests on, each wording named without its words. */
function saidWordings(post: SeenPost, report: Report): SaidWording[] {
  return report.restsOn.map(({kind, id, text}) => {
    const seen = kind === 'comment'
      ? post.comments.find(c => c.id === id)?.texts.find(t => t.text === text)
      : post.lines.find(l => l.text === text && String(l.nth) === id);
    return {kind, id, first_seen_at: seen?.firstSeenAt ?? post.firstSeenAt, hash: textHash(text)};
  });
}

/** The thread a report is from, without what is gone from Facebook. */
function threadOf(post: SeenPost, report: Report): ThreadEntry[] {
  if (report.row === 'line') return post.lines.filter(l => !isGone(l.lastSeenAt, post.linesSeenAt))
    .toSorted((a, b) => a.position - b.position)
    .map(l => ({id: `facebook:${post.postId}:${l.nth}:${l.text}`, author: null, at: null, rough: false, text: l.text, reply: false}));
  const head = threadHead(report);
  return post.comments.filter(c => (c.id === head || c.replyTo === head) && !isGone(c.lastSeenAt, post.commentsSeenAt))
    .toSorted((a, b) => Number(b.id === head) - Number(a.id === head) || a.position - b.position)
    .map(c => ({id: `facebook:${c.id}`, author: c.author, at: Date.parse(c.postedAt) / 1000, rough: !c.exact,
      text: currentWording(c)?.text ?? '', reply: c.id !== head}));
}

/** The comment a report's thread hangs from, or a line's own key. */
const threadHead = (report: Report) => report.replyTo ?? report.key;

function facebookRow(post: SeenPost, report: Report, title: PostTitle | null, names: Names, near: Near): ReviewRow {
  const {place, others, unknown} = reportPlaceViews(report, near);
  return {
    id: `facebook:${report.key}`,
    facebook: true,
    url: facebookUrl(post.groupId, post.postId, report.row === 'line' ? undefined : {id: report.key, replyTo: report.replyTo ?? null}),
    at: report.time?.at ?? null,
    until: report.time?.until ?? null,
    timeFrom: report.time ? timeSource(report.time) : null,
    source: 'Facebook',
    observer: report.author,
    text: report.text,
    marks: marksOf(report),
    ...repliesOf(post, report),
    post: {label: postLabel(title), url: facebookUrl(post.groupId, post.postId)},
    thread: threadOf(post, report),
    read: readOf(report, title, names),
    place,
    others,
    ...speciesOf(reportEntity(report, title), names),
    corrections: {},
    readerPlaces: place ? [place, ...others] : others,
    unknown,
    occurrence: null,
    approximate: report.time?.from === 'posted',
    facebookReport: {report, wordingFirstSeenAt: wordingFirstSeenAt(post, report), postId: post.postId, title,
      said: saidWordings(post, report)},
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

/** The name a published report's place shows under when its source gave none. */
const AS_PLACED = 'as the source placed it';

/** The animals a published report gives. */
const publishedAnimals = (o: Occurrence): string[] =>
  [o.taxon.vernacular_name, ...o.identifiers ?? []].filter((x): x is string => !!x);

/** The heading and behaviour it gives. */
const publishedDoing = (o: Occurrence): string[] => [...o.direction ? [heading(o.direction)] : [], ...o.behaviour ?? []];

function otherRow(o: Occurrence, near: Near): ReviewRow {
  const {lon, lat} = o.location ?? {lon: null, lat: null};
  const radius = (o.area_m ?? o.accuracy ?? 0) / 1000;
  const name = o.place ?? AS_PLACED;
  const place: PlaceView | null = lon === null || lat === null ? null : {
    name, kind: null, near: near({name, lon, lat}), role: null, lon, lat, radiusKm: radius || null,
  };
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
    read: [...publishedAnimals(o), ...publishedDoing(o)],
    place,
    unknown: [],
    others: [],
    species: o.taxon.scientific_name,
    speciesId: o.taxon.species_id ?? null,
    corrections: {},
    readerPlaces: place ? [place] : [],
    occurrence: o,
    approximate: false,
    facebookReport: null,
  };
}

const newestFirst = (a: ReviewRow, b: ReviewRow) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || a.id.localeCompare(b.id);

/** A post's label: its title's group number, animals and region. */
export function postLabel(title: PostTitle | null): string {
  if (!title) return 'Post with no dated title';
  const kind = title.kind && `${title.kind.charAt(0).toUpperCase()}${title.kind.slice(1)}`;
  return [title.group && `Group ${title.group.toLowerCase()}`, kind, title.region].filter(Boolean).join(' · ') || 'Post';
}

/**
 * How much area a curator added to a row's place, in km: what they set beyond a chosen place's
 * own, or for a moved point the area they set, if wider than the default. Narrowing adds none.
 */
function addedArea({corrections: {place}}: ReviewRow): number {
  if (place?.kind === 'dragged') return place.area_set && place.radius_m > STAFF_PLACED_M ? place.radius_m / 1000 : 0;
  if (place?.kind === 'place' && place.radius_m !== undefined) return Math.max(0, place.radius_m / 1000 - (place.place.radiusKm ?? 0));
  return 0;
}

/** The hops down a group, each from the report before it that has a time and a place. */
function hopsOf(rows: readonly ReviewRow[], hops: Map<string, Hop>): void {
  const chain = rows.filter(r => r.at !== null && r.place).toSorted((a, b) => -newestFirst(a, b));
  for (let i = 1; i < chain.length; i++) {
    const before = chain[i - 1]!, row = chain[i]!;
    const metres = km(before.place!, row.place!), minutes = (row.at! - before.at!) / 60;
    const usual = travelSpeedFor(row.species) ?? travelSpeedFor(before.species);
    const approximate = before.approximate || row.approximate;
    // Only area a curator added is forgiven, so that widening a place can bring an implied speed
    // within reason; otherwise the speed shows as the join judged it.
    const slack = addedArea(before) + addedArea(row);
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
const mayBeWhale = (species: string | null) =>
  species === null || species === 'Cetacea' || WHALES.has(taxonGroup(species));

/** The day's reports from both sources, each a row, and what else the posts hold. */
export function readDay({date, reads, others, places, names}: {
  date: string,
  reads: readonly ReadPost[],
  others: readonly Occurrence[],
  places: readonly FinderPlace[],
  names: Names,
}): DayReading {
  const near = nearTown(places);
  const onDay = (at: number) => observedDate(new Date(at * 1000).toISOString()).toString() === date;
  const rows = others.map(o => otherRow(o, near));
  const posts: PostFold[] = [];
  for (const {post, read} of reads) {
    const ofDay = (r: Report) => r.time ? onDay(r.time.at) : read.date === date;
    const mine = read.reports.filter(ofDay);
    // The next day's answer brings posts that have nothing to do with this one.
    if (!mine.length && read.date !== date) continue;
    rows.push(...mine.map(r => facebookRow(post, r, read.title, names, near)));
    posts.push({
      id: post.postId,
      label: postLabel(read.title),
      url: facebookUrl(post.groupId, post.postId),
      leftOut: read.others.map(({key, kind, author, text}) => ({key, kind, author, text})),
      otherDay: read.reports.filter(r => !ofDay(r)).map(({key, author, text}) => ({key, author, text})),
      reportIds: read.reports.map(r => `facebook:${r.key}`),
    });
  }
  return {date, rows, posts, near, names, publishedIds: new Set(others.map(o => o.id))};
}

/** The rows a reading lists: all that may be of a whale, and any in `keep`, as one a curator has decided on. */
export const listedRows = (reading: DayReading, keep: ReadonlySet<string>): ReviewRow[] =>
  reading.rows.filter(r => keep.has(r.id) || mayBeWhale(r.species));

/** The group of the reports that nothing puts in another. */
export const NONE = 'none';
/** A group a curator made for one report. */
export const isOwn = (group: string) => group.startsWith('own:');

/** A report beside the group it is in where no curator has moved it. */
type Entry = {row: ReviewRow, group: string, guess?: Guess | undefined};

/**
 * The curators' moves in the order they were made (159), each with the ids of the reports it goes
 * with, or none for a group of its own. `inGroup` are the reports that are in a group with no move.
 * A move still being saved has no time, and comes last. A report named by a move but moved again
 * since isn't counted: where it was when it was named isn't kept. `lost` are the moves left with no
 * report to go with, which change nothing.
 */
function movesOf(rows: readonly ReviewRow[], inGroup: Iterable<string>, corrections: ReadonlyMap<string, Corrections>):
    {moves: {id: string, beside: string[]}[], lost: Set<string>} {
  const ids = new Map(rows.map(r => [addressId(r), r.id]));
  const settled = new Set(inGroup), lost = new Set<string>();
  const madeAt = (move: GroupCorrection) => move.at === undefined ? Infinity : Date.parse(move.at);
  const made = rows.flatMap(row => {
    const move = corrections.get(row.id)?.group;
    return move ? [{id: row.id, move}] : [];
  }).sort((a, b) => (madeAt(a.move) === madeAt(b.move) ? 0 : madeAt(a.move) - madeAt(b.move)) || a.id.localeCompare(b.id));
  const later = new Set(made.map(m => m.id));
  const moves = made.flatMap(({id, move}) => {
    const beside = move.with.flatMap(address => {
      const named = ids.get(address);
      return named && !later.has(named) && settled.has(named) ? [named] : [];
    });
    later.delete(id);
    if (move.with.length && !beside.length) {
      lost.add(id);
      return [];
    }
    settled.add(id);
    return [{id, beside}];
  });
  return {moves, lost};
}

/** The group each report is in once the curators' moves are replayed over `entries`: each goes where most of the reports it names then are. */
function replay(entries: readonly Entry[], corrections: ReadonlyMap<string, Corrections>): {at: Map<string, string>, lost: Set<string>} {
  const at = new Map(entries.map(e => [e.row.id, e.group]));
  // A report only likely to be in a group says nothing of where the others in it are.
  const {moves, lost} = movesOf(entries.map(e => e.row), entries.filter(e => !e.guess && e.group !== NONE).map(e => e.row.id), corrections);
  for (const {id, beside} of moves) {
    const votes = new Map<string, number>();
    for (const named of beside) votes.set(at.get(named)!, (votes.get(at.get(named)!) ?? 0) + 1);
    let group: string | null = null;
    // Of two with as many, the one named first.
    for (const [g, n] of votes) if (group === null || n > votes.get(group)!) group = g;
    at.set(id, group ?? `own:${id}`);
  }
  return {at, lost};
}

const entriesOf = (day: ReviewDay): Entry[] => day.groups.flatMap(g => g.rows.map(row => ({row, group: g.id, guess: row.guess})));

/** The group each of the day's reports belongs in with these corrections, by row id. */
export const groupsOf = (day: ReviewDay, corrections: ReadonlyMap<string, Corrections>): ReadonlyMap<string, string> =>
  replay(entriesOf(day), corrections).at;

/** A published report with a curator's corrections, without the build's own tracks, which are no part of the day's join. */
function publishedAs({occurrence, place, corrections}: ReviewRow, names: Names): Occurrence {
  const {segment: _s, follows: _f, meets: _m, ...source} = occurrence as Occurrence & {meets?: unknown};
  const shown: Occurrence = {...source};
  if (corrections.place && place) {
    shown.location = {lon: place.lon, lat: place.lat};
    // Whether it only relays a hydrophone is worked out again, from the new point (`markedReport`).
    delete shown.relays;
  }
  if (corrections.time) {
    shown.observed_at_ms = corrections.time.at * 1000;
    shown.observed_at = new Date(shown.observed_at_ms).toISOString();
    shown.observed_until = null;
  }
  if (corrections.animals) {
    const {identifiers, entity} = corrections.animals;
    shown.identifiers = identifiers;
    // Codes that say no species keep the source's.
    if (entity && entity !== source.taxon.entity_id) shown.taxon = taxonOf(entity, names);
  }
  return shown;
}

/** A corrected row as the join takes it, or null without a place, a time or a species. */
function asOccurrence(row: ReviewRow, names: Names): Occurrence | null {
  if (!row.place || row.at === null || row.speciesId === null) return null;
  if (!row.facebookReport) return publishedAs(row, names);
  const {report, title} = row.facebookReport, {animals} = row.corrections;
  return reportToOccurrence(report, title, names, {at: row.at, place: row.place, ...(animals && {animals})});
}

/** A group's heading, from its corrected rows, oldest first: its animals, and the latest place that has a name. */
function headingOf(rows: readonly ReviewRow[], names: Names): string {
  if (rows.every(r => r.speciesId === null)) return OWN_GROUP_LABEL;
  const animals = labelForSegment(rows.map(r => r.facebookReport
    ? reportAnimals(r.facebookReport.report, r.facebookReport.title, names, r.corrections.animals) : publishedAs(r, names)));
  const place = rows.findLast(r => r.place && r.place.name !== AS_PLACED && r.place.name !== BY_HAND)?.place;
  return place ? `${animals} · ${place.name}` : animals;
}

/** How long and how far from a report of its thread or post one can be and still likely be of its group. */
const NEARBY_S = 3 * 3600, NEARBY_KM = 20;

/**
 * The day's rows in groups (159), each listed where it would be had no curator moved it; the
 * moves are `correctDay`'s. The rule that joins reports into tracks runs over every report that has a
 * place, a species and a time of its own, as corrected, except those a curator's move places. The others
 * are then put where they likely belong, each saying why (`guess`), so that none of them links two groups.
 * `keep` are rows to list whatever animal they are of. `now`, in epoch milliseconds, is for
 * today, whose last reports may yet be met by others.
 */
export function groupDay(reading: DayReading, corrections: ReadonlyMap<string, Corrections> = new Map(),
  keep: ReadonlySet<string> = new Set(), now?: number): ReviewDay {
  const {names} = reading;
  const rows = listedRows(reading, keep);
  const correctionsOf = (r: ReviewRow) => corrections.get(r.id);
  // With all its post lends, since which group a post lends names to isn't known until they are made.
  const shown = new Map(rows.map(r => [r.id, correctRow(r, correctionsOf(r), 'all', reading)]));
  const readable = rows.flatMap(row => {
    const occurrence = asOccurrence(shown.get(row.id)!, names);
    return occurrence ? [{row, occurrence, exact: !row.approximate || !!correctionsOf(row)?.time}] : [];
  });
  // A move that is lost leaves its report to the rule, as if it had never been made.
  const held = new Set(movesOf(rows, readable.filter(p => p.exact).map(p => p.row.id), corrections).moves.map(m => m.id));
  const placedRows = readable.map(p => ({...p, moved: held.has(p.row.id)}));
  const joined = dayTracks(placedRows.filter(p => p.exact && !p.moved).map(p => p.occurrence) as unknown as Record<string, unknown>[],
    undefined, now === undefined ? {} : {now}).map(t => ({id: `track:${t.occurrences[0]!.id}`, occurrences: t.occurrences}));

  const entries = new Map<string, Entry>(rows.map(row => [row.id, {row, group: NONE}]));
  for (const {id, occurrences} of joined) for (const o of occurrences) entries.get(o.id)!.group = id;
  for (const {row, occurrence: mine, exact, moved} of placedRows) {
    if (exact && !moved) continue;
    let best: string | null = null, score = Infinity;
    for (const {id, occurrences} of joined) for (const theirs of occurrences) {
      const s = theirs.observed_at_ms < mine.observed_at_ms ? pairScore(theirs, mine) : pairScore(mine, theirs);
      if (s < score) [best, score] = [id, s];
    }
    if (best) entries.set(row.id, {row, group: best, ...(!exact && {guess: 'time' as const})});
    else if (exact) entries.set(row.id, {row, group: `track:${row.id}`});
  }

  // What is settled of each post: the reports that say where others of their thread or post likely are.
  const sofar = replay([...entries.values()], corrections);
  const anchors = rows.filter(r => r.facebook).flatMap(r => {
    const group = sofar.at.get(r.id)!;
    return group === NONE || isOwn(group) ? [] : [{row: shown.get(r.id)!, group}];
  });
  const head = (r: ReviewRow) => threadHead(r.facebookReport!.report), postOf = (r: ReviewRow) => r.facebookReport!.postId;
  for (const row of rows) {
    if (!row.facebook || entries.get(row.id)!.group !== NONE) continue;
    const mine = shown.get(row.id)!;
    const likely = anchors.filter(({row: r}) => r.id !== row.id && postOf(r) === postOf(row) && r.at !== null && mine.at !== null
      && Math.abs(r.at - mine.at) <= NEARBY_S && (mine.speciesId === null || r.speciesId === null || r.speciesId === mine.speciesId)
      && (!mine.place || !r.place || km(mine.place, r.place) <= NEARBY_KM))
      .sort((a, b) => Math.abs(a.row.at! - mine.at!) - Math.abs(b.row.at! - mine.at!));
    const ofThread = likely.find(a => head(a.row) === head(row));
    const nearest = ofThread ?? likely[0];
    if (nearest) entries.set(row.id, {row, group: nearest.group, guess: ofThread ? 'thread' : 'post'});
  }

  const homes = new Map<string, string>();
  for (const post of reading.posts) {
    const counts = new Map<string, number>();
    for (const a of anchors) if (postOf(a.row) === post.id) counts.set(a.group, (counts.get(a.group) ?? 0) + 1);
    const [most, next] = [...counts].sort((a, b) => b[1] - a[1]);
    if (most && most[1] !== next?.[1]) homes.set(post.id, most[0]);
  }

  const listed = new Set(rows.map(r => r.id));
  const day: ReviewDay = {date: reading.date, groups: [], hops: new Map(), homes, near: reading.near, names,
    publishedIds: reading.publishedIds, posts: foldsOf(reading, listed)};
  const byId = new Map<string, ReviewGroup>();
  for (const {row, group, guess} of entries.values()) {
    if (!byId.has(group)) byId.set(group, {id: group, label: group === NONE ? 'Not in a group yet' : '', colour: OTHER_COLOUR, rows: []});
    byId.get(group)!.rows.push(guess ? {...row, guess} : row);
  }
  day.groups = [...byId.values()];
  // Headings, colours and order are of the rows as they are now shown, and then stay.
  const showing = new Map(correctDay(day, corrections).groups.map(g => [g.id, g]));
  for (const group of day.groups) {
    group.rows.sort(newestFirst);
    const members = showing.get(group.id)?.rows ?? [], settled = members.filter(r => !r.guess);
    if (group.id !== NONE) group.label = headingOf((settled.length ? settled : members.length ? members : group.rows).toReversed(), names);
  }
  const newest = (g: ReviewGroup) => (showing.get(g.id) ?? g).rows[0]?.at ?? -Infinity;
  day.groups.sort((a, b) => Number(a.id === NONE) - Number(b.id === NONE) || newest(b) - newest(a) || a.id.localeCompare(b.id));
  day.groups.filter(g => g.id !== NONE && (showing.get(g.id)?.rows.length ?? 0) > 1)
    .forEach((g, i) => { g.colour = GROUP_COLOURS[i % GROUP_COLOURS.length]!; });
  return day;
}

/** What each post holds that is in no group: its reports of other animals not in `listed`, and what the reader left out. */
const foldsOf = (reading: DayReading, listed: ReadonlySet<string>): PostFold[] => reading.posts.map(post => {
  const others = reading.rows.filter(r => r.facebookReport?.postId === post.id && !listed.has(r.id) && !mayBeWhale(r.species));
  return {...post, leftOut: [...others.map(r => ({key: r.facebookReport!.report.key, kind: 'not a whale' as const, author: r.observer, text: r.text})),
    ...post.leftOut]};
});

/** A shown day with its rows as a newer reading has them, each where it was. */
export function refreshed(day: ReviewDay, reading: DayReading): ReviewDay {
  const rows = new Map(reading.rows.map(r => [r.id, r]));
  return {...day, groups: day.groups.map(g => ({...g, rows: g.rows.map(r => ({...rows.get(r.id) ?? r, ...(r.guess && {guess: r.guess})}))})),
    posts: foldsOf(reading, new Set(rowIds(day))), publishedIds: reading.publishedIds};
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
 * What a report takes of what its post lends (159): all of it; only the kind of animal its title
 * gives; or nothing.
 */
type Lending = 'all' | 'kind' | 'none';

/** A Facebook row, read with that much of what its post lends. What it took from its thread it keeps. */
function lentRow(row: ReviewRow, lending: Lending, names: Names): ReviewRow {
  const {report: own, title: ownTitle} = row.facebookReport!;
  const borrows = own.borrowed?.from === 'post';
  if (lending === 'all' || (lending === 'kind' && !borrows)) return row;
  const title = lending === 'kind' ? ownTitle : null;
  // A clock time's day is read from the title, so the approval still rests on it.
  const restsOnTitle = lending === 'kind' || own.time?.clock != null;
  const report: Report = {...own, borrowed: borrows ? null : own.borrowed,
    restsOn: own.restsOn.filter((w, i) => i === 0 || w.kind === 'comment' || (w.kind === 'title' && restsOnTitle))};
  return {...row, read: readOf(report, title, names), ...speciesOf(reportEntity(report, title), names),
    facebookReport: {...row.facebookReport!, report, title, own: {report: own, title: ownTitle}}};
}

/** A row with its corrections, and with that much of what its post lends. */
function correctRow(row: ReviewRow, corrections: Corrections | undefined, lending: Lending, {near, names}: Pick<ReviewDay, 'near' | 'names'>): ReviewRow {
  let out = row.facebookReport ? lentRow(row, lending, names) : row;
  if (!corrections) return out;
  const {place, time, animals} = corrections;
  if (place) out = correctPlace(out, place, near);
  const was: NonNullable<ReviewRow['was']> = {};
  if (time) {
    was.at = {at: row.at, until: row.until, rough: row.timeFrom === ROUGH_TIME};
    out = {...out, at: time.at, until: null, approximate: time.about, timeFrom: time.about ? 'corrected, about' : 'corrected'};
  }
  if (animals) {
    const {facebookReport: read, occurrence} = out;
    was.animals = read ? animalsOf(read.report, read.title, names) : publishedAnimals(occurrence!);
    const words = animals.identifiers.length ? animals.identifiers : [animalName(names, animals.entity) ?? animals.text];
    // Codes that say no species keep the report's.
    out = {...out, read: [...words, ...read ? doingOf(read.report) : publishedDoing(occurrence!)], ...(animals.entity && speciesOf(animals.entity, names))};
  }
  return {...out, corrections, was};
}

export const OWN_GROUP_LABEL = 'A group of its own';

/** Where each row is listed: the time it is put in order by, and its group. */
export type Order = ReadonlyMap<string, {at: number | null, group: string}>;

/**
 * The day with these corrections, by row id, and each hop worked out again from them. A moved
 * report is listed in the group it was moved to, and one in a group of its own just below the group
 * it left. Each report shows the animals its post lends it there (159), or for an approved one, by
 * `approved` (its reading, with the corrections then in it), whichever of them it was approved with. Where `order` has a row, it is listed by that
 * time and in that group, so that the page says when a correction moves a row; groups keep their
 * order, heading and colour. A row moved but not yet listed there has no hop, being no longer of the group it is in.
 */
export function correctDay(day: ReviewDay, corrections: ReadonlyMap<string, Corrections>, order: Order = new Map(),
  approved: ReadonlyMap<string, {reading: Reading, corrections: Corrections}> = new Map()): ReviewDay {
  const entries = entriesOf(day), {at, lost} = replay(entries, corrections);
  const moveOf = (row: ReviewRow) => !lost.has(row.id) ? corrections.get(row.id)?.group : undefined;

  // The species a group is of, by the reports that are there on their own account.
  const species = new Map<string, number>();
  for (const {row, guess} of entries) {
    const group = at.get(row.id)!, move = moveOf(row);
    if (species.has(group) || group === NONE || (move ? move.with.length : guess)) continue;
    const id = correctRow(row, corrections.get(row.id), move ? 'none' : 'all', day).speciesId;
    if (id !== null) species.set(group, id);
  }
  const lendingOf = (row: ReviewRow): Lending => {
    const group = at.get(row.id)!, move = moveOf(row);
    if (group === NONE || day.homes.get(row.facebookReport!.postId) === group) return 'all';
    if (!move) return 'kind';
    return move.with.length && species.has(group) && lentRow(row, 'kind', day.names).speciesId === species.get(group) ? 'kind' : 'none';
  };
  const correct = (row: ReviewRow): ReviewRow => {
    const correction = corrections.get(row.id);
    // A post lends names only to its own reports.
    if (!row.facebookReport) return correctRow(row, correction, 'all', day);
    const now = lendingOf(row), approval = approved.get(row.id);
    // An approval is of what the curator saw, whatever group the post's reports have gone to since.
    // It is looked for in the row as it was approved, so that a correction not yet saved, which keeps
    // the approval, keeps its animals too; a move doesn't.
    const stands = approval && (approval.corrections.group ?? null) === (correction?.group ?? null);
    const then = stands ? ([now, 'all', 'kind', 'none'] as const)
      .find(lending => showsReading(correctRow(row, approval.corrections, lending, day), approval.reading)) : undefined;
    return correctRow(row, correction, then ?? now, day);
  };

  const groups = day.groups.map(g => ({...g, rows: [] as ReviewRow[]}));
  const byId = new Map(groups.map(g => [g.id, g]));
  const alone = new Map<string, ReviewGroup[]>();
  for (const origin of day.groups) {
    for (const before of origin.rows) {
      const target = at.get(before.id)!, move = moveOf(before);
      let listed = order.get(before.id)?.group ?? target;
      if (!isOwn(listed) && !byId.has(listed)) listed = target;
      const {guess, ...row} = correct(before);
      if (!byId.has(listed)) {
        const own = {id: listed, label: '', colour: OTHER_COLOUR, rows: []};
        byId.set(listed, own);
        alone.set(origin.id, [...alone.get(origin.id) ?? [], own]);
      }
      byId.get(listed)!.rows.push({...row, ...(guess && !move && {guess}),
        ...(listed !== origin.id && {movedFrom: origin.label}),
        ...(listed !== target && {movingTo: {id: target, label: byId.get(target)?.label || OWN_GROUP_LABEL}}),
        ...(lost.has(row.id) && {moveLost: true as const})});
    }
  }
  const all = groups.flatMap(g => [g, ...alone.get(g.id) ?? []]).filter(g => g.rows.length);
  const placed = (r: ReviewRow) => ({...r, at: order.has(r.id) ? order.get(r.id)!.at : r.at});
  const hops = new Map<string, Hop>();
  for (const group of all) {
    group.rows.sort((a, b) => newestFirst(placed(a), placed(b)));
    if (isOwn(group.id)) group.label = headingOf(group.rows.filter(r => !r.movingTo).toReversed(), day.names);
    if (group.id !== NONE) hopsOf(group.rows.filter(r => !r.movingTo), hops);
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
  return `facebook:line:${textHash(row.id)}`;
}

/** Every row's id in the order the table lists them. */
export const rowIds = (day: ReviewDay): string[] => day.groups.flatMap(g => g.rows.map(r => r.id));
