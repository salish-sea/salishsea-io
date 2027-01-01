/**
 * /review?d=YYYY-MM-DD&r=<report> (decision 152): a day's Facebook reports, read here in the browser, and
 * its published ones, in groups of the same animals as the map's join rule finds them (decision 159), on a table and a map.
 * For curators only: they approve, withhold or mark each report not a sighting, with a note
 * and an undo (decision 154), and nothing is published yet. A report already published can be
 * corrected, moved and noted, which changes only this page (decision 160). With `view=posts` it shows the
 * ONCG Posts tab instead (review-posts.ts), and reads no day until the Curate tab is shown. The tabs,
 * and the links from one to the other, switch inside the page: a load of a new page would fade
 * one view over the other (site.css), and lose the map and the table's place.
 *
 * What members wrote stays in this page: it loads no error reporting (no Sentry, as on the
 * bookmarklet's page), records no search typed on it, writes none of it to storage or the console,
 * puts only the day and the selected report's opaque name (`addressId`) in its address, and reloads after a sign-in so that Google's sign-in script
 * is never in the page beside it.
 */

import { provide } from '@lit/context';
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { createRef, ref } from 'lit/directives/ref.js';
import { Temporal } from 'temporal-polyfill/implementation';

import { EARLIEST_OBSERVATION_DATE, observationToday } from './constants.ts';
import { formatDate } from './date-format.ts';
import type { SeenPost } from './facebook-merged-post.ts';
import type { Finder } from './facebook-reports.ts';
import { fetchRelease, release } from './release.ts';
import { recordNoSearches } from './search-log.ts';
import { loadFinderListsInBrowser } from './finder-lists-browser.ts';
import { contributorContext, userContext, type User } from './identity.ts';
import { linkStyles } from './icons.ts';
import { placeFinder, type FinderPlace } from './place-finder.ts';
import { STAFF_PLACED_M } from './reading-margins.ts';
import { fetchAllAnimalNames, fetchDayOccurrences, fetchManifest, NotBuiltYet } from './read-path.ts';
import { CORRECTED, isBout } from './review-correction.ts';
import { approvedReading, cannotApprove, decidedOn, readDifferently, readerReading, readerSaidOf, readingPlace, refusal, reportKeyOf, rowIdOf, standing,
  STATUS_WORDS, type Change, type ChangeRequest, type CorrectionChange, type Corrections, type Decision,
  type PlaceCorrection } from './review-decision.ts';
import { addressId, correctDay, groupDay, groupsOf, listedRows, mergePosts, readDay, readPosts, refreshed, rowIds, samePoint,
  type DayReading, type Order, type ReviewDay, type ReviewRow } from './review-day.ts';
import './review-map.ts';
import './review-posts.ts';
import './review-table.ts';
import { renderSiteHeader, siteHeaderStyles } from './site-header.ts';
import './site-search.ts';
import type { Contributor, Occurrence } from './types.ts';
import { ApiError, fetchMe, fetchPublishedDecisions, fetchReviewDay, sendReviewChange, signIn, signOut, type Me } from './write-api.ts';

recordNoSearches();

export const POLL_MS = 30_000;
/** How long after the last change to the date field a typed date is taken as meant. */
const SETTLE_MS = 800;

/** `value` as a day the page shows, from the earliest the site has to today, or null. */
function validDay(value: string): string | null {
  try {
    const day = Temporal.PlainDate.from(value, {overflow: 'reject'});
    return Temporal.PlainDate.compare(day, EARLIEST_OBSERVATION_DATE) < 0 || Temporal.PlainDate.compare(day, observationToday()) > 0
      ? null : day.toString();
  } catch {
    return null;
  }
}

/** The day `?d=` names, or today in Washington. */
export function dayOf(search: string): string {
  const d = new URLSearchParams(search).get('d');
  return (d && validDay(d)) || observationToday().toString();
}

/** Whether the address asks for the ONCG Posts tab. */
const showsPosts = (search: string) => new URLSearchParams(search).get('view') === 'posts';

/** The report `?r=` names, or null. */
const reportOf = (search: string) => new URLSearchParams(search).get('r');
/** Whether two queries name the same view, in whatever order. */
const sameQuery = (a: string, b: string) => {
  const [x, y] = [a, b].map(search => {
    const params = new URLSearchParams(search);
    params.sort();
    return params.toString();
  });
  return x === y;
};

/** The review's title is its heading, and only a curator has a reason to sign in. */
const HEADER = {heading: false, signedOutNote: 'For curators. Sign in to review a day.'};

type Lists = {finder: Finder, places: FinderPlace[]};
let lists: Promise<Lists> | null = null;
/** The place finder and its lists, fetched once; a failure is asked again. */
const finderLists = () => lists ??= loadFinderListsInBrowser().then(
  ([places, abbreviations, routes]) => ({finder: placeFinder(places, abbreviations, routes), places}),
  error => { lists = null; throw error; });

/**
 * The decisions of both days' answers. Where both have one at the same version, the answer
 * whose copy of the post was kept says whether it is stale or gone, being the later.
 */
function mergeDecisions(answers: readonly {posts: readonly SeenPost[], reports: readonly Decision[]}[],
  kept: readonly SeenPost[]): Decision[] {
  const current = new Set(kept);
  const byId = new Map<string, {d: Decision, later: boolean}>();
  for (const {posts, reports} of answers) {
    const later = new Set<string | null>(posts.filter(p => current.has(p)).map(p => p.postId));
    for (const d of reports) {
      const had = byId.get(d.id), next = {d, later: later.has(d.post_id)};
      if (!had || d.version > had.d.version || (d.version === had.d.version && (next.later || !had.later))) byId.set(d.id, next);
    }
  }
  return [...byId.values()].map(x => x.d);
}

/** What a decision on a report rests on: a Facebook report's wordings, or what a published one's source says. */
function restsOn({facebookReport, occurrence: o}: ReviewRow): unknown {
  return facebookReport ? facebookReport.report.restsOn
    : [o!.observed_at, o!.observed_until, o!.location?.lon, o!.location?.lat, o!.body, o!.identifiers, o!.taxon.scientific_name];
}

/** Whether a newer reading lists other reports than the page shows, or one that says something else. */
function differs(shown: ReviewDay, listed: readonly ReviewRow[]): boolean {
  const words = (rows: readonly ReviewRow[]) => new Map(rows.map(r => [r.id, JSON.stringify(restsOn(r))]));
  const before = words(shown.groups.flatMap(g => g.rows)), after = words(listed);
  return before.size !== after.size || [...before].some(([id, w]) => after.get(id) !== w);
}

/** What to say of a change the API wouldn't take. Its own words are not shown. */
const REFUSALS: Partial<Record<number, string>> = {
  400: 'Not saved: the server didn’t understand the change. Reload the page and try again.',
  404: 'Not saved: that report is no longer on its post.',
  413: 'Not saved: the change is too large to send.',
  422: 'Not saved: an approval needs a time, a place, a reason for a moved point and the report’s own words.',
};

async function loadDay(date: string): Promise<{reading: DayReading, decisions: Decision[]}> {
  // The API answers by the day a line or comment was first sent, so what happened late on a day
  // and was sent after midnight is in the next day's answer.
  const next = Temporal.PlainDate.from(date).add({days: 1});
  const days = Temporal.PlainDate.compare(next, observationToday()) > 0 ? [date] : [date, next.toString()];
  const answers = await Promise.all(days.map(fetchReviewDay));
  const posts = mergePosts(...answers.map(a => a.posts));
  // Reading the manifest has a kept day file from an older build checked.
  await fetchManifest();
  const [others, {finder, places}] = await Promise.all([
    fetchDayOccurrences<Occurrence>(date, null).catch(error => {
      if (error instanceof NotBuiltYet) return [];
      throw error;
    }),
    finderLists(),
  ]);
  const reads = readPosts(posts, finder);
  // Of every report in the file, not only those the page lists: one decided on is always listed.
  const decided = await fetchPublishedDecisions(date, others.map(o => o.id));
  // Without the names no report would have a species, and the groups would fall apart: fail instead.
  const names = await fetchAllAnimalNames();
  return {
    reading: readDay({date, reads, others: others.map(o => ({...o, observed_at_ms: Date.parse(o.observed_at)})), places, names}),
    decisions: [...mergeDecisions(answers, posts), ...decided],
  };
}

/** A point as the map gives it, to a metre or so. */
const rounded = (degrees: number) => Math.round(degrees * 1e5) / 1e5;

type Dragged = Extract<PlaceCorrection, {kind: 'dragged'}>;
/** A move not saved, and the version of the report it was made on. */
type Held = {place: Dragged, base: number};

/**
 * The correction that gives a row's place this area: null to put back what was read, undefined
 * when it has that area already. The reader's own place with another area is a correction.
 */
function withArea(row: ReviewRow, radius_m: number): PlaceCorrection | null | undefined {
  const {corrections: {place: had}, place: shown, readerPlaces} = row;
  const metres = (km: number | null) => km === null ? null : Math.round(km * 1000);
  if (!shown || metres(shown.radiusKm) === radius_m) return undefined;
  if (had?.kind === 'dragged') {
    // Choosing the default again leaves the area unset.
    const {area_set: _, ...point} = had;
    return {...point, radius_m, ...(radius_m !== STAFF_PLACED_M && {area_set: true as const})};
  }
  // The reading may offer no place any more: then there is nothing to put back to.
  const own = readerPlaces[0];
  const place = had?.kind === 'place' ? had.place : readingPlace(own!);
  const isOwn = !!own && samePoint(place, own);
  // What the reader says now, which may not be the area the saved place had.
  if (isOwn && metres(own.radiusKm) === radius_m) return null;
  return isOwn || metres(place.radiusKm) !== radius_m ? {kind: 'place', place, radius_m} : {kind: 'place', place};
}

/** A change's corrections, if it makes any. */
function correctionsIn(change: Change): CorrectionChange {
  return Object.fromEntries(CORRECTED.flatMap(k => change[k] === undefined ? [] : [[k, change[k]]]));
}

/** The report and version a change is made on. */
type Base = Pick<ChangeRequest, 'report' | 'base_version'>;

@customElement('review-page')
export class ReviewPage extends LitElement {
  static styles = [siteHeaderStyles, linkStyles, css`
    :host { display: flex; flex-direction: column; height: 100dvh; }
    /* The page's own row, under the site's header: one baseline for the day's title, the date,
       the guide's button and the counts. The space under them is the row's, since a margin on one
       of them would lift it off the line. */
    .day-bar {
      /* Lines from the top, and a height both tabs' rows fit in, so that what is under the bar
         stays where it is from one tab to the other. */
      align-content: flex-start;
      box-sizing: border-box;
      min-height: 112px;
      align-items: baseline;
      border-bottom: 1px solid var(--color-border);
      display: flex;
      flex-wrap: wrap;
      gap: 0 16px;
      padding: 0 16px 8px;
    }
    /* Marked as the site's nav marks the page you are on (site-nav.ts). */
    nav.tabs { display: flex; flex: 1 0 100%; gap: 4px; margin: 0 0 8px -10px; }
    nav.tabs a {
      align-items: center;
      border-bottom: 2px solid transparent;
      box-sizing: border-box;
      color: var(--color-text-secondary);
      display: inline-flex;
      font-size: var(--fs-body2);
      font-weight: 400;
      min-height: 44px;
      padding: 0 10px;
      text-decoration: none;
    }
    nav.tabs a[aria-current=page] { border-bottom-color: var(--color-primary); color: var(--color-text); }
    main h1, .day-bar h1 { font-size: var(--fs-h6); font-weight: 700; margin: 0; }
    /* As tall as the date field beside it, so both tabs' titles sit at the same height. */
    .day-bar h1 { line-height: 44px; }
    input[type=date] {
      background: var(--color-surface-raised);
      color: var(--color-text);
      border: 1px solid var(--color-border-field);
      border-radius: 4px;
      font: inherit;
      font-size: var(--fs-body2);
      height: 44px;
      padding: 0 8px;
    }
    /* At the end of the row, apart from what it describes. */
    .guide { margin-left: auto; position: relative; }
    .guide button {
      background: none;
      border: 0;
      color: var(--color-primary);
      cursor: pointer;
      font: inherit;
      font-size: var(--fs-body2);
      font-weight: 400;
      min-height: 44px;
      min-width: 44px;
      padding: 0;
    }
    /* Over the table and map, so that opening it moves neither. */
    .guide [role=dialog] {
      background: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      box-shadow: var(--shadow-popover);
      box-sizing: border-box;
      font-size: var(--fs-body2);
      /* Room for the button on the second line, where a narrower window wraps it. */
      max-height: calc(100dvh - 13rem);
      overflow-y: auto;
      padding: 8px 16px 16px;
      position: absolute;
      right: 0;
      top: 100%;
      width: min(28rem, 100vw - 32px);
      z-index: 10;
    }
    .guide-head { align-items: center; display: flex; gap: 16px; justify-content: space-between; }
    .guide h2 { font-size: var(--fs-body1); font-weight: 400; margin: 0; }
    .guide h3 { font-size: var(--fs-body2); font-weight: 400; margin: 16px 0 4px; }
    .guide p { margin: 0 0 8px; }
    .guide dl { display: grid; gap: 4px 8px; grid-template-columns: auto 1fr; margin: 0 0 8px; }
    .guide dt { font-weight: 400; }
    .guide dd { margin: 0; }
    .guide kbd { font-family: var(--font-mono); font-size: var(--fs-mono); }
    .counts { color: var(--color-text-secondary); font-size: var(--fs-body2); margin: 0; }
    .bar {
      background: var(--color-primary-tint);
      border: 0;
      border-bottom: 1px solid var(--color-primary);
      color: var(--color-primary);
      cursor: pointer;
      font: inherit;
      font-weight: 400;
      min-height: 44px;
      width: 100%;
    }
    .only { align-items: center; display: inline-flex; font-size: var(--fs-body2); gap: 4px; min-height: 44px; }
    /* Over the page, so that a refusal moves nothing. */
    .notice {
      align-items: center;
      background: var(--color-warning-tint);
      border: 1px solid var(--color-warning-border);
      border-radius: 8px;
      bottom: 16px;
      box-shadow: var(--shadow-popover);
      display: flex;
      gap: 8px;
      left: 50%;
      margin: 0;
      max-width: calc(100vw - 32px);
      padding: 4px 16px;
      position: fixed;
      transform: translateX(-50%);
      z-index: 20;
    }
    .notice button {
      background: none;
      border: 0;
      color: var(--color-primary);
      cursor: pointer;
      font: inherit;
      min-height: 44px;
      min-width: 44px;
    }
    .problem { background: var(--color-warning-tint); border-left: 4px solid var(--color-warning-border); margin: 0; padding: 8px 16px; }
    .none { margin: 0; padding: 16px; }
    /* The two tabs' views share one place. Curate is hidden, not removed, while the other shows,
       so the map and the table keep their size and where they were. */
    .views { display: grid; flex: 1; grid-template: minmax(0, 1fr) / minmax(0, 1fr); min-height: 0; }
    .views > * { grid-area: 1 / 1; min-height: 0; }
    .curate { display: flex; flex-direction: column; }
    /* Nothing of it shows or answers a press: MapLibre makes its credits visible again under a
       hidden parent, which no descendant can do to “opacity” or to “inert” (set in render). */
    .curate.away { opacity: 0; visibility: hidden; }
    .split { display: grid; flex: 1; grid-template-columns: minmax(0, 62fr) minmax(0, 38fr); min-height: 0; }
    review-table { border-right: 1px solid var(--color-border); }
    @media (max-width: 60rem) {
      .split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 3fr) minmax(0, 2fr); }
    }
    main { box-sizing: border-box; margin: 0 auto; max-width: 42rem; padding: 16px; width: 100%; }
    /* On a narrow screen the button can sit anywhere in its row, so hang the guide from the header. */
    @media (max-width: 60rem) {
      .day-bar { position: relative; }
      .guide { position: static; }
      .guide [role=dialog] { left: 16px; }
    }
  `];

  /** Whether the ONCG Posts tab shows, as the address says. */
  @state() private postsTab = showsPosts(window.location.search);
  /** Whether Curate has been shown, and so is kept while the other tab is. */
  private curateSeen = false;

  /** The reports with an undo not yet answered, until nothing of theirs is being saved. */
  private undoing = new Set<string>();

  /** Undefined until the API says; null when signed out. */
  @state() private me: Me | null | undefined;
  /** Who the account button shows. */
  @provide({context: userContext}) protected user: User | undefined;
  @provide({context: contributorContext}) protected contributor: Contributor | undefined;
  @state() private date = dayOf(window.location.search);
  @state() private shown: ReviewDay | null = null;
  /** A newer reading of the day, with other rows than the shown one, waiting for a press. */
  @state() private pending: DayReading | null = null;
  @state() private problem: string | null = null;
  @state() private selected: string | null = null;
  /** Whether “How this page works” is open. */
  @state() private guideOpen = false;
  /** What curators have decided, by the table's row id. */
  @state() private records = new Map<string, Decision>();
  /** Changes sent and not yet answered. */
  @state() private sending = new Map<string, Change>();
  /** Corrections sent and not yet answered, which the page already shows; null puts what was read back. */
  @state() private correcting = new Map<string, CorrectionChange>();
  /**
   * Where each row is listed. Set from the day as it is first shown, and afterwards only by this
   * curator's own saves: a time or a group another curator corrects moves no row.
   */
  @state() private order: Order = new Map();
  /**
   * Moves of approved reports not yet saved: an approval can't hold a moved point without a
   * reason (152), so a move is sent when the curator gives one. Kept until the API takes it,
   * and across a change of day.
   */
  @state() private held = new Map<string, Held>();
  /** The report whose point the next drag or click on the map moves. */
  @state() private arming: string | null = null;
  /** The shown day with the corrections, and what it was made from. */
  private corrected: {from: readonly unknown[], day: ReviewDay} | null = null;
  /** Why a row's last change wasn't saved, or couldn't be made. */
  @state() private messages = new Map<string, string>();
  @state() private notice: {row: string | null, text: string} | null = null;
  @state() private onlyWaiting = false;
  /** The rows the only-waiting filter leaves out: taken when it was turned on, and added to by the curator's own decisions. */
  @state() private leftOff = new Set<string>();
  /** The load under way when this page's own save of a row was last answered, by row id. */
  private savedDuring = new Map<string, number>();
  /**
   * Each row's changes in turn: one made while another is saving is made on the version that
   * one makes, and any other on the version the curator was looking at.
   */
  private queues = new Map<string, Promise<Base | null>>();
  /** The site has been deployed since the page loaded. */
  @state() private outdated = false;
  private loadedRelease = 'unknown';
  /** The report the address names, until it is on the shown day or the curator chooses one. */
  private wanted = reportOf(window.location.search);
  private settling: ReturnType<typeof setTimeout> | undefined;
  /** Its own method so a test can stand in for it. */
  reload = () => window.location.reload();

  private guide = createRef<HTMLDivElement>();
  private guideButton = createRef<HTMLButtonElement>();
  private guidePanel = createRef<HTMLDivElement>();
  private table = createRef<HTMLElementTagNameMap['review-table']>();
  private map = createRef<HTMLElementTagNameMap['review-map']>();
  private timer: ReturnType<typeof setInterval> | undefined;
  /** The date the latest load is under way for, so a poll doesn't start a second. */
  private loading: string | null = null;
  /** Counts loads, so that one a later load has superseded is dropped. */
  private loads = 0;

  constructor() {
    super();
    // The account menu's rows (account-menu.ts).
    this.addEventListener('log-in', () => this.logIn());
    this.addEventListener('log-out', () => this.logOut());
    this.addEventListener('click', this.onLink);
  }

  override willUpdate(changed: PropertyValues) {
    if (!(changed as Map<PropertyKey, unknown>).has('me')) return;
    this.user = this.me ? {id: this.me.user_id} : undefined;
    this.contributor = this.me ? this.me.contributor as Contributor : undefined;
  }

  override connectedCallback() {
    super.connectedCallback();
    window.addEventListener('popstate', this.onPopState);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('click', this.onDocumentClick);
    document.addEventListener('visibilitychange', this.onVisible);
    this.timer = setInterval(() => this.poll(), POLL_MS);
    release().then(r => { this.loadedRelease = r; });
    this.identify();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('popstate', this.onPopState);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('click', this.onDocumentClick);
    document.removeEventListener('visibilitychange', this.onVisible);
    clearInterval(this.timer);
    clearTimeout(this.settling);
  }

  private async identify() {
    try {
      this.me = await fetchMe();
    } catch {
      this.problem = 'We couldn’t check whether you are signed in. Reload the page to try again.';
      return;
    }
    if (this.me?.contributor.curator && !this.postsTab) await this.load();
  }

  /** `anew` asks again though a load is under way, which may be older than what the page has just learnt. */
  private async load(anew = false) {
    const date = this.date;
    if (!anew && this.loading === date) return;
    this.loading = date;
    const load = ++this.loads;
    try {
      const {reading, decisions} = await loadDay(date);
      if (load !== this.loads || date !== this.date) return;
      this.problem = null;
      // Another's change shows at once, in its row, even while new reports wait behind the bar.
      this.takeLoaded(decisions, reading, load);
      const shown = this.shown;
      // Reports are put in groups when the day is first shown, and then stay there. New reports, or
      // other words under one, wait behind the bar: a decision is on what is read.
      if (!shown || shown.date !== date) this.showGrouped(reading);
      else if (differs(shown, this.listing(reading))) this.pending = reading;
      else {
        this.showReading(refreshed(shown, reading));
        this.pending = null;
      }
    } catch (error) {
      if (load !== this.loads || date !== this.date) return;
      // Say what to do, never what was in the answer: it may hold what members wrote.
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) this.refused(error.status);
      else this.problem = 'We couldn’t read this day. We will try again shortly.';
    } finally {
      if (load === this.loads) this.loading = null;
    }
  }

  /** Signed out, or no longer a curator: nothing of the day stays. */
  private refused(status: number) {
    // A load under way was asked for by whoever was signed in: its answer is dropped.
    this.loads++;
    this.loading = null;
    if (status === 401) this.me = null;
    else if (this.me) this.me = {...this.me, contributor: {...this.me.contributor, curator: false}};
    this.shown = this.pending = null;
    this.records = new Map();
    this.held = new Map();
    this.notice = null;
  }

  private poll() {
    if (document.hidden || this.postsTab) return;
    this.checkRelease();
    if (this.me?.contributor.curator) this.load();
  }

  /** A tab left open all day keeps the code it loaded: say when the site has moved on. */
  private async checkRelease() {
    const now = await fetchRelease();
    if (now === 'unknown') return;
    if (this.loadedRelease === 'unknown') this.loadedRelease = now;
    else if (now !== this.loadedRelease) this.outdated = true;
  }

  private onVisible = () => this.poll();

  private onPopState = () => this.follow();

  /** A press on a link to another view of this page: a tab, or a day in the list of posts. */
  private onLink = (event: MouseEvent) => {
    const link = event.composedPath().find(t => t instanceof HTMLAnchorElement);
    // With a key held, or another button, the browser opens it elsewhere.
    if (!link || link.target || link.origin !== window.location.origin || link.pathname !== '/review'
        || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (sameQuery(link.search, window.location.search)) return;
    window.history.pushState(null, '', link.href);
    this.follow();
  };

  /** Shows the tab and the day the address now names. */
  private follow() {
    const {search} = window.location;
    const returning = this.postsTab && !showsPosts(search);
    this.postsTab = showsPosts(search);
    this.guideOpen = false;
    this.arming = null;
    const date = dayOf(search);
    if (date !== this.date) this.show(date);
    else if (!this.postsTab) {
      this.want(reportOf(search));
      // What was read before the other tab showed may be old by now.
      if (returning && this.me?.contributor.curator) this.load();
    }
  }

  /** Selects the report an address of the shown day names, now or when the day has been read. */
  private want(address: string | null) {
    // An address naming no report selects none, as a reload of it would.
    if (!address) {
      this.wanted = null;
      this.selected = null;
      return;
    }
    const row = this.shown && this.withCorrections(this.shown).groups.flatMap(g => g.rows).find(r => addressId(r) === address);
    if (row) {
      if (row.id !== this.selected) this.select(row.id);
    } else {
      this.wanted = address;
      this.selected = null;
    }
  }

  private show(date: string) {
    if (date === this.date) return;
    this.date = date;
    this.wanted = reportOf(window.location.search);
    this.shown = this.pending = null;
    this.selected = null;
    this.guideOpen = false;
    const unsaved = this.held.size;
    this.records = new Map();
    this.arming = null;
    this.correcting = new Map();
    this.order = new Map();
    this.messages = new Map();
    this.notice = unsaved ? {row: null, text: 'A move you made isn’t saved. It is kept until you leave or reload this page.'} : null;
    this.onlyWaiting = false;
    this.leftOff = new Set();
    this.savedDuring = new Map();
    this.problem = null;
    if (this.me?.contributor.curator && !this.postsTab) this.load();
  }

  // A date field reports a change for each digit typed into its year, so wait for it to stop.
  private onDateChange(event: Event) {
    const field = event.target as HTMLInputElement;
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.chooseDate(field.value), SETTLE_MS);
  }

  private onDateDone(event: Event) {
    if (event instanceof KeyboardEvent && event.key !== 'Enter') return;
    clearTimeout(this.settling);
    this.chooseDate((event.target as HTMLInputElement).value);
  }

  private chooseDate(value: string) {
    const day = validDay(value);
    if (!day || day === this.date) return;
    const url = new URL(window.location.href);
    url.searchParams.set('d', day);
    url.searchParams.delete('r');
    window.history.pushState(null, '', url);
    this.show(day);
  }

  private takePending() {
    if (this.pending) this.showGrouped(this.pending);
  }

  /** The rows a reading lists: every whale's, and any a curator has decided on or the page already shows. */
  private listing(reading: DayReading): ReviewRow[] {
    return listedRows(reading, this.keep());
  }

  private keep(): ReadonlySet<string> {
    return new Set([...this.records.keys(), ...this.shown ? rowIds(this.shown) : []]);
  }

  /** Puts a reading's reports in groups and shows them, each where it now belongs. */
  private showGrouped(reading: DayReading) {
    const today = reading.date === observationToday().toString();
    const day = groupDay(reading, this.correctionsShown(), this.keep(), today ? Date.now() : undefined);
    // A new report that is already decided doesn't come into a list of those waiting.
    if (this.onlyWaiting && this.shown) {
      const had = new Set(rowIds(this.shown));
      this.hide(rowIds(day).filter(id => !had.has(id)), day);
    }
    this.showReading(day);
    this.takeOrder(day);
    this.pending = null;
  }

  /**
   * A load's answer replaces what the page holds for its posts and for published reports: a later
   * load has read a later state, and whether an approval is stale or its comment gone changes
   * with no new version.
   * Only this page's own saves can be newer than the answer, and those are kept.
   */
  private takeLoaded(decisions: readonly Decision[], reading: DayReading, load: number) {
    const posts = new Set([...decisions.map(d => d.post_id), ...reading.posts.map(p => p.id)]);
    const records = new Map([...this.records].filter(([id, d]) => (d.post_id !== null && !posts.has(d.post_id)) || (this.savedDuring.get(id) ?? 0) >= load));
    for (const d of decisions) {
      const id = rowIdOf(d), held = this.records.get(id);
      records.set(id, held && held.version > d.version ? held : d);
    }
    this.records = records;
  }

  /** The answer to a save, or a refusal's: a load's answer at the same version is kept, being no older. */
  private takeSaved(d: Decision) {
    const id = rowIdOf(d), held = this.records.get(id);
    this.savedDuring.set(id, this.loads);
    if (!held || d.version > held.version) this.records = new Map(this.records).set(id, d);
  }

  /** The curators' corrections, saved, being saved or held, by row id. */
  private correctionsShown(): Map<string, Corrections> {
    const corrections = new Map<string, Corrections>([...this.records].flatMap(([id, d]) =>
      Object.keys(d.corrections).length ? [[id, {...d.corrections}]] : []));
    for (const [id, pending] of this.correcting) {
      const made: Corrections = {...corrections.get(id)};
      for (const field of CORRECTED) {
        if (pending[field] === undefined) continue;
        if (pending[field]) Object.assign(made, {[field]: pending[field]});
        else delete made[field];
      }
      corrections.set(id, made);
    }
    // A move made before another's change shows theirs, and is marked in the row.
    for (const [id, {place}] of this.held) if (!this.conflicts(id)) corrections.set(id, {...corrections.get(id), place});
    return corrections;
  }

  /** The day as it shows: `day` with the curators' corrections, and each approved report as it was approved. */
  private withCorrections(day: ReviewDay): ReviewDay {
    const from = [day, this.records, this.correcting, this.held, this.order];
    if (this.corrected && from.every((x, i) => x === this.corrected!.from[i])) return this.corrected.day;
    const approved = new Map([...this.records].flatMap(([id, d]) => {
      const reading = approvedReading(d);
      return reading ? [[id, {reading, corrections: d.corrections}] as const] : [];
    }));
    const made = correctDay(day, this.correctionsShown(), this.order, approved);
    this.corrected = {from, day: made};
    return made;
  }

  /** Lists every row of a reading where it now belongs. */
  private takeOrder(day: ReviewDay) {
    this.order = new Map();
    this.order = new Map(this.withCorrections(day).groups.flatMap(g => g.rows.map(r => [r.id, {at: r.at, group: g.id}] as const)));
  }

  /** What was decided about reports last shown on this day that its file no longer has, in the reading shown or one waiting. */
  private noLongerPublished(): Decision[] {
    const inFile = (d: Decision) => [this.shown, this.pending].some(day => day?.publishedIds.has(d.published_id!));
    return [...this.records.values()].filter(d => d.source === 'published' && !inFile(d) && decidedOn(d));
  }

  /** After this curator's own save of a time or a group, or an undo: the row goes to its place. */
  private async reorder(id: string, record: Decision, change: Change) {
    const read = this.shown?.groups.flatMap(g => g.rows).find(r => r.id === id), had = this.order.get(id);
    if (!read || !had) return;
    const saved = new Map([...this.records].map(([row, d]) => [row, d.corrections])).set(id, record.corrections);
    const next = {
      at: change.time !== undefined || change.undo ? record.corrections.time?.at ?? read.at : had.at,
      group: change.group !== undefined || change.undo ? groupsOf(this.shown!, saved).get(id) ?? had.group : had.group,
    };
    if (next.at === had.at && next.group === had.group) return;
    this.order = new Map(this.order).set(id, next);
    if (this.selected === id) await this.reveal(id);
  }

  private rowsById(day = this.shown && this.withCorrections(this.shown)): Map<string, ReviewRow> {
    return new Map(day?.groups.flatMap(g => g.rows).map(r => [r.id, r]) ?? []);
  }

  private isWaiting(row: ReviewRow) {
    return row.facebook && !this.sending.get(row.id)?.status && standing(this.records.get(row.id)) === 'waiting';
  }

  /** Leaves out of the only-waiting list those of `ids` that aren't waiting. */
  private hide(ids: readonly string[], day = this.shown) {
    const rows = this.rowsById(day);
    this.leftOff = new Set([...this.leftOff, ...ids.filter(id => !rows.get(id) || !this.isWaiting(rows.get(id)!))]);
  }

  private toggleOnlyWaiting() {
    this.onlyWaiting = !this.onlyWaiting;
    this.leftOff = new Set();
    if (this.onlyWaiting && this.shown) this.hide(rowIds(this.shown));
  }

  /** The rows the table lists, in its order. */
  private listed(): string[] {
    if (!this.shown) return [];
    const rows = this.rowsById();
    return rowIds(this.withCorrections(this.shown)).filter(id => !this.onlyWaiting || id === this.selected || (rows.get(id)!.facebook && !this.leftOff.has(id)));
  }

  private isApproved(id: string) {
    const d = this.records.get(id);
    return this.sending.get(id)?.status === 'approved' || (d?.status === 'approved' && !d.stale);
  }

  /** Whether the report has changed since the held move of it was made. */
  private conflicts(id: string) {
    const hold = this.held.get(id);
    return !!hold && !this.correcting.get(id)?.place && (this.records.get(id)?.version ?? 0) > hold.base;
  }

  private hold(id: string, hold: Held | null) {
    const held = new Map(this.held);
    if (hold) held.set(id, hold);
    else held.delete(id);
    this.held = held;
  }

  /** The selected report's point was dragged to here, or put here by a click. */
  private movePoint(id: string, lon: number, lat: number) {
    this.arming = null;
    const row = this.rowsById().get(id);
    if (!row || isBout(id)) return;
    // A point moved again keeps the area set for it.
    const had = row.corrections.place;
    const place = {kind: 'dragged', lon: rounded(lon), lat: rounded(lat),
      radius_m: had?.kind === 'dragged' ? had.radius_m : STAFF_PLACED_M,
      ...(had?.kind === 'dragged' && had.area_set && {area_set: true as const}), reason: null} as const;
    if (!this.isApproved(id)) {
      // A move that failed to save is replaced by this one, and kept until this one is saved.
      if (this.held.has(id)) this.hold(id, {place, base: this.records.get(id)?.version ?? 0});
      this.decide(id, {place});
      return;
    }
    const before = this.conflicts(id) ? undefined : this.held.get(id);
    this.hold(id, {place, base: before?.base ?? this.records.get(id)?.version ?? 0});
    this.say(id, null);
  }

  /** The size menu: the area of the place shown, for a moved point or one of the reader's places. */
  private setArea(id: string, radius_m: number) {
    const row = this.rowsById().get(id);
    if (!row?.place || isBout(id)) return;
    const place = withArea(row, radius_m);
    if (place === undefined) return;
    const hold = this.held.get(id);
    // A move not yet saved for want of its reason stays unsaved, with the new area.
    if (hold && place?.kind === 'dragged' && !place.reason && this.isApproved(id)) {
      this.hold(id, {place, base: hold.base});
      return;
    }
    this.decide(id, {place});
  }

  /** “Keep my move” or “Save my move": the held move, on the report as it now shows. */
  private keepMove(id: string) {
    const hold = this.held.get(id);
    if (!hold) return;
    this.say(id, null);
    // Held until the API takes it (send), so that a save that fails loses nothing.
    this.hold(id, {...hold, base: this.records.get(id)?.version ?? 0});
    if (hold.place.reason || !this.isApproved(id)) this.decide(id, {place: hold.place});
  }

  /** Records a change to a report, shown as pending until the API answers. */
  private decide(id: string, change: Change) {
    let row = this.rowsById().get(id);
    if (!row) return;
    const hold = this.held.get(id);
    let base = this.records.get(id)?.version ?? 0;
    if (hold && (change.undo || change.place === null)) {
      this.hold(id, null);
      this.say(id, null);
      // Undo and “Discard my move” take back only the move. The reader's place, chosen with a
      // correction saved or on its way, is also sent.
      if (change.undo || !(this.records.get(id)?.corrections.place || this.correcting.get(id)?.place)) return;
      row = this.rowsById().get(id)!;
    }
    const corrections = correctionsIn(change);
    const corrects = Object.keys(corrections).length > 0;
    // What an undo puts back isn't known until it is saved, nor so what a report reads as. A held
    // move would be sent with any status, so that waits too.
    if (this.undoing.has(id) && (change.status === 'approved' || corrects || (hold && change.status !== undefined))) {
      this.say(id, 'Wait until the undo is saved.');
      return;
    }
    const held = this.records.get(id);
    const before = held?.status ?? 'waiting';
    const wasApproved = before === 'approved' && !held!.stale;
    if (hold && change.status !== undefined && !this.correcting.get(id)?.place) {
      if (this.conflicts(id)) { this.say(id, 'Keep your move or discard it first.'); return; }
      if (!hold.place.reason) { this.say(id, 'Say why it moved first, or discard your move.'); return; }
      this.decide(id, {place: hold.place});
      row = this.rowsById().get(id)!;
    }
    if (corrects) {
      if (hold && change.place?.kind === 'dragged') {
        base = hold.base;
        this.hold(id, {place: change.place, base});
      } else if (hold && change.place !== undefined) this.hold(id, null);
      this.correcting = new Map(this.correcting).set(id, {...this.correcting.get(id), ...corrections});
      row = this.rowsById().get(id)!;
    }
    const choosing = change.status !== undefined && change.status !== 'waiting';
    if (change.status === 'approved') {
      const no = cannotApprove(row);
      if (no) { this.say(id, no); return; }
    }
    const report = row.facebookReport?.report;
    // What the curator saw, taken now: a later reading must not slip into an approval.
    const seen = {
      key: reportKeyOf(row),
      reader_said: readerSaidOf(row, this.loadedRelease),
      // With a correction too: the API records an approved report's approval again with it (154).
      // The reading is the reader's: the API applies the corrections it stores.
      approval: report && (change.status === 'approved' || corrects) ? {wordings: report.restsOn, reading: readerReading(row),
        release: this.loadedRelease} : undefined,
      ...((change.time || !report) && {day: this.date}),
    };
    this.sending = new Map(this.sending).set(id, change);
    if (change.undo) this.undoing.add(id);
    this.say(id, null);
    if (this.onlyWaiting) {
      const hidden = new Set(this.leftOff);
      if (change.status && change.status !== 'waiting') hidden.add(id);
      else if (change.status === 'waiting' || change.undo) hidden.delete(id);
      this.leftOff = hidden;
    }
    const date = this.date;
    const earlier = this.queues.get(id) ?? Promise.resolve<Base>({report: held?.id ?? seen.key, base_version: base});
    const turn = earlier.then(base => base && this.send(id, date, base, change, seen, before, wasApproved));
    this.queues.set(id, turn);
    turn.finally(() => {
      if (this.queues.get(id) !== turn) return;
      this.queues.delete(id);
      this.undoing.delete(id);
      const sending = new Map(this.sending);
      sending.delete(id);
      this.sending = sending;
      if (!this.correcting.has(id)) return;
      const correcting = new Map(this.correcting);
      correcting.delete(id);
      this.correcting = correcting;
    });
    if (choosing) this.advance(id);
  }

  /** Saves a change made on `date`'s page, wherever the page has gone since; answers what the next is made on. */
  private async send(id: string, date: string, base: Base, change: Change,
    seen: Pick<ChangeRequest, 'approval' | 'reader_said' | 'day'>, before: Decision['status'], wasApproved: boolean): Promise<Base | null> {
    try {
      const record = await sendReviewChange({...base, change,
        ...(seen.approval && {approval: seen.approval}), ...(seen.day && {day: seen.day}), reader_said: seen.reader_said});
      const hold = this.held.get(id);
      if (hold && change.place === hold.place) this.hold(id, null);
      // This page's own change doesn't make its held move conflict.
      else if (hold && hold.base === base.base_version) this.hold(id, {...hold, base: record.version});
      if (date === this.date) {
        this.takeSaved(record);
        if (change.time !== undefined || change.group !== undefined || change.undo) this.reorder(id, record, change);
        if (Object.keys(correctionsIn(change)).length && wasApproved && record.status === 'waiting')
          this.say(id, change.group !== undefined ? 'You moved this approved report, so it is back to waiting: its new group may change its animals.'
            : 'An approval needs a time, a place and the current words, so this is back to waiting.');
      }
      return {report: record.id, base_version: record.version};
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) { this.refused(error.status); return null; }
      if (date !== this.date) {
        this.notice = {row: null, text: `A change made on ${date} was not saved.`};
        return null;
      }
      // The filter left it out on the strength of a change that wasn't made.
      const hidden = new Set(this.leftOff);
      hidden.delete(id);
      this.leftOff = hidden;
      let text = 'Not saved: we couldn’t reach the server. Try again.';
      if (error instanceof ApiError && error.status === 409) {
        const {reason, report} = (error.body ?? {}) as {reason?: 'version' | 'wording' | 'undo', report?: Decision | null};
        if (report) this.takeSaved(report);
        if (reason === 'undo') text = 'Not saved: only your own latest change can be undone.';
        else if (reason === 'version' && report) text = refusal(report, before, observationToday().toString());
        else {
          text = reason === 'wording' ? 'Not saved: the words changed since you read them.' : 'Not saved: the report has changed.';
          this.load(true);
        }
      } else if (error instanceof ApiError) text = REFUSALS[error.status] ?? text;
      this.say(id, text);
      this.notice = {row: id, text};
      return null;
    }
  }

  private say(id: string, text: string | null) {
    const messages = new Map(this.messages);
    if (text === null) messages.delete(id);
    else messages.set(id, text);
    this.messages = messages;
    if (text === null && this.notice?.row === id) this.notice = null;
  }

  /** After a decision, on to the next report waiting, in the table's order and round to the top. */
  private advance(from: string) {
    const rows = this.rowsById(), ids = rowIds(this.withCorrections(this.shown!));
    const at = ids.indexOf(from);
    const next = [...ids.slice(at + 1), ...ids.slice(0, at)].find(id => this.isWaiting(rows.get(id)!));
    if (next) this.select(next);
  }

  /** u: this curator's own latest change to the selected report, as the row's Undo button. */
  private undo() {
    const id = this.selected;
    if (id && (this.held.has(id) || this.records.get(id)?.can_undo)) this.decide(id, {undo: true});
    else this.notice = {row: null, text: 'Nothing of yours to undo on the selected report.'};
  }

  /**
   * Shows a reading of the day, and selects the report the address names if it is now there. Only
   * the day's first reading scrolls to it: after that, nothing moves under the curator.
   */
  private showReading(day: ReviewDay) {
    const first = !this.shown;
    this.shown = day;
    if (!this.wanted || this.selected) return;
    const row = day.groups.flatMap(g => g.rows).find(r => addressId(r) === this.wanted);
    if (!row) return;
    this.wanted = null;
    this.selected = row.id;
    this.writeAddress(row.id); // pins the day too, for an address that named only the report
    if (first) this.reveal(row.id);
  }

  /** A notice's “Show it”: on the Curate tab, whichever is showing. */
  private showReport(id: string | null) {
    if (this.postsTab) {
      window.history.pushState(null, '', `/review?${new URLSearchParams({d: this.date})}`);
      this.follow();
    }
    this.select(id);
  }

  /** The curator's choice of a report, or of none. */
  private select(id: string | null) {
    this.wanted = null;
    if (id !== this.selected) this.arming = null;
    this.selected = id;
    this.writeAddress(id);
    if (id) this.reveal(id);
  }

  // In place of the history entry, so Back leaves the day rather than stepping through reports.
  private writeAddress(id: string | null) {
    const row = this.shown?.groups.flatMap(g => g.rows).find(r => r.id === id);
    const url = new URL(window.location.href);
    // The day too, so that a link made on today's page opens the same day tomorrow.
    if (row) {
      url.searchParams.set('d', this.date);
      url.searchParams.set('r', addressId(row));
    } else url.searchParams.delete('r');
    try {
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // Safari refuses more than 100 in 30 seconds, as a held j can ask: the address lags.
    }
  }

  private async reveal(id: string) {
    await this.updateComplete;
    await this.table.value?.updateComplete;
    this.table.value?.reveal(id);
  }

  private async openGuide() {
    this.guideOpen = true;
    await this.updateComplete;
    this.guidePanel.value?.focus();
  }

  private closeGuide() {
    this.guideOpen = false;
    this.guideButton.value?.focus();
  }

  /** A click outside closes the guide; focus goes back to its button unless the click took it. */
  private onDocumentClick = (event: MouseEvent) => {
    if (!this.guideOpen || event.composedPath().includes(this.guide.value!)) return;
    const taken = this.shadowRoot!.activeElement;
    if (!taken || this.guide.value?.contains(taken)) this.closeGuide();
    else this.guideOpen = false;
  };

  /**
   * Esc closes the guide, or else clears the selection; j and k: the next and previous report;
   * a, w and x: approve, withhold, not a sighting; u: undo; n: only the waiting reports.
   */
  private onKey = (event: KeyboardEvent) => {
    // Keys pressed in the account menu, or while it is open, are its own: an “a” there approves
    // nothing. Safari doesn't focus a pressed button, so the key may not come from inside it.
    if (event.composedPath().some(t => t instanceof Element && t.localName === 'account-menu')
        || this.renderRoot.querySelector('account-menu')?.open) return;
    // Whatever else is held: a drag being abandoned by Escape disarms too, and keeps the selection.
    if (event.key === 'Escape' && !this.guideOpen && (this.arming || event.defaultPrevented)) { this.arming = null; return; }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape' && this.guideOpen) { this.closeGuide(); return; }
    // The reports aren't shown on the other tab, so no key decides one there.
    if (!this.shown || this.postsTab) return;
    const typing = event.composedPath()[0];
    if (typing instanceof HTMLElement && typing.matches('input:not([type=checkbox]), textarea, select, [contenteditable]')) return;
    if (event.key === 'Escape') { this.select(null); return; }
    if (event.key === 'j' || event.key === 'k') {
      const ids = this.listed();
      const at = this.selected ? ids.indexOf(this.selected) : -1;
      const next = ids[Math.min(ids.length - 1, Math.max(0, at + (event.key === 'j' ? 1 : -1)))];
      if (next) this.select(next);
      return;
    }
    // A held key must not decide one report after another.
    if (event.repeat) return;
    if (event.key === 'u') { this.undo(); return; }
    if (event.key === 'n') { this.toggleOnlyWaiting(); return; }
    const status = ({a: 'approved', w: 'withheld', x: 'not_sighting'} as const)[event.key as 'a' | 'w' | 'x'];
    const id = this.selected;
    const row = id ? this.rowsById().get(id) : undefined;
    if (!status || !id || !row?.facebook || this.sending.get(id)?.status) return;
    const record = this.records.get(id);
    if (standing(record) === status && !readDifferently(row, record) && !this.held.has(id)) return;
    this.decide(id, {status});
  };

  private logIn() {
    this.problem = null;
    this.renderRoot.querySelector('account-menu')!.logIn(async (credential, nonce) => {
      try {
        await signIn(credential, nonce);
      } catch {
        this.problem = 'Signing in failed. Reload the page to try again.';
        return;
      }
      // Without Google's script, which a fresh page of a signed-in curator never loads.
      this.reload();
    }).catch(() => { this.problem = 'Sign-in couldn’t load. An ad blocker may be blocking it.'; });
  }

  private async logOut() {
    try {
      await signOut();
    } catch {
      this.notice = {row: null, text: 'We couldn’t sign you out. Please try again.'};
      return;
    }
    this.problem = null;
    this.refused(401);
  }

  private renderGuide() {
    return html`<div class="guide" ${ref(this.guide)}>
      <button type="button" aria-haspopup="dialog" aria-expanded=${this.guideOpen} ${ref(this.guideButton)}
          @click=${() => this.guideOpen ? this.closeGuide() : this.openGuide()}>How this page works</button>
      ${this.guideOpen ? html`<div role="dialog" aria-labelledby="guide-title" tabindex="-1" ${ref(this.guidePanel)}>
        <div class="guide-head">
          <h2 id="guide-title">How this page works</h2>
          <button type="button" @click=${this.closeGuide}>Close</button>
        </div>
        <p>A day’s reports from the Orca Network Facebook group, as the site reads them, beside the reports already published. They are in groups of the same animals, as the map joins reports into tracks.</p>
        <p>You can approve a report, withhold it, mark it not a sighting, or correct its place, time, animals and group. Nothing is published yet.</p>
        <p>You can also correct a report that is already published, move it to another group or add a note. That changes only this page for now: the map still shows the report as its source gave it. If the source changes the report afterwards, its row says so.</p>
        <h3>Reading a row</h3>
        <dl>
          <dt>Time</dt><dd>and where it came from</dd>
          <dt>Decision</dt><dd>${Object.values(STATUS_WORDS).slice(0, 4).join(', ')}, with who decided and when. An approval whose words have changed since counts as waiting.</dd>
          <dt>From</dt><dd>the source, who reported, and the post it is on; “Facebook” opens the comment there, or for a line of a post, the post</dd>
          <dt>Report</dt><dd>the text, places found underlined</dd>
          <dt>Read as</dt><dd>what the site understood</dd>
          <dt>Place</dt><dd>and its role, such as where the animals were</dd>
          <dt>Since the one before</dt><dd>measured in a straight line; the map’s Key explains the colours</dd>
        </dl>
        <p>Only whales, dolphins and porpoises are listed, and reports that name no animal. What else each post holds is folded at the end.</p>
        <h3>How reports are grouped</h3>
        <p>A report joins a group when it is of the same species as one there, and near enough in time and distance to have been the same animals. One with no time of its own, no place or no animals is put where it likely belongs, by when it was posted, its thread or its post, and says so under its place. The rest are under “Not in a group yet”.</p>
        <p>Reports are grouped when you open the day, or take in new reports, and then stay put while you work. A report that names no animals is given those of its post only in the group most of the post’s reports are in.</p>
        <p>Comments added after a post was last sent aren’t here. The ONCG Posts tab says when each was last sent.</p>
        <h3>Selecting a report</h3>
        <p>Click it, or press <kbd>j</kbd> (next) or <kbd>k</kbd> (previous); <kbd>Esc</kbd> clears. The map marks its point, area and other places (numbered as in its row), and thickens the line from the one before. Under the row is its thread as on Facebook, each other report in it saying which group it is in.</p>
        <h3>Deciding</h3>
        <p>The selected report has the buttons and a note; one already published has only the note and the corrections. After a decision the next waiting report is selected; go back to a report to undo it. A change is saved at once; if another curator changed the report first, yours is not saved and you see theirs.</p>
        <dl>
          <dt><kbd>a</kbd></dt><dd>approve</dd>
          <dt><kbd>w</kbd></dt><dd>withhold</dd>
          <dt><kbd>x</kbd></dt><dd>not a sighting</dd>
          <dt><kbd>u</kbd></dt><dd>undo your latest change to the selected report; you can’t undo another curator’s</dd>
          <dt><kbd>n</kbd></dt><dd>show only the waiting reports</dd>
        </dl>
        <h3>Correcting a place</h3>
        <p>Under the selected report, “change…” offers the other places read, and “No place”. To move its point, press “Move it on the map”, then drag the point, or click or tap the map where it was; <kbd>Esc</kbd> or a second press cancels. Holding <kbd>Option</kbd> (<kbd>Alt</kbd> on Windows and Linux) while you drag the point does the same, and so does an <kbd>Option</kbd>-click for a report with no place.</p>
        <p>A moved point needs a reason: it can’t be approved until you say why. “Put it back” returns to the place read.</p>
        <p>The “Area” menu says how far round the point the animals may have been: widen or narrow it for a moved point or for a place read, other than a ferry route. The row says what it was.</p>
        <p>An approved report stays approved when you correct it, except that with no place it goes back to waiting. A point you move on an approved report is saved once you say why; until then “Discard my move” or <kbd>u</kbd> drops it.</p>
        <p>A hydrophone’s report keeps its place and time, which are the hydrophone’s own.</p>
        <h3>Correcting a time, the animals or the group</h3>
        <p>Under the selected report are a time field, an Animals field and a Group menu. A time is on Washington’s clock, written as 13:05 or 1:05 pm, and only on the day shown; in the hour the clocks repeat in November, the first is taken. Tick “about” if it is only roughly known, and no speed is judged from it.</p>
        <p>Type the animals as a post would name them (“T137s, T36Bs”, “J pod”, “humpbacks”): the site reads them.</p>
        <p>The Group menu moves a report to the group whose animals it is of, such as one written on the wrong post, or gives it a group of its own. Where a report is only likely in its group, choosing that group confirms it. An approved report you move goes back to waiting, as its animals may change.</p>
        <p>A time or the animals are saved on <kbd>Enter</kbd> or when you leave the field. The row says what was read (“was 9:01”, “moved from …”), and “Put it back” returns to it. A report that was approved stays approved when you correct its time or animals. Once your change of a time or a group is saved, the row moves; another curator’s shows where the row is until you next open the day.</p>
        <h3>Sharing and new reports</h3>
        <p>The address names the day and selected report: reload it, or send it to another curator. New reports wait behind a “new reports” bar, so nothing moves while you read.</p>
      </div>` : nothing}
    </div>`;
  }

  private renderTabs() {
    const chosen = this.selected ? this.rowsById().get(this.selected) : undefined;
    const tab = (posts: boolean, label: string) => {
      // Curate's address keeps the selected report, which is still selected on the way back.
      const query = new URLSearchParams({...posts ? {view: 'posts'} : {}, d: this.date, ...!posts && chosen ? {r: addressId(chosen)} : {}});
      return html`<a href=${`/review?${query}`} aria-current=${posts === this.postsTab ? 'page' : 'false'}>${label}</a>`;
    };
    return html`<nav class="tabs" aria-label="Review">${tab(false, 'Curate')}${tab(true, 'ONCG Posts')}</nav>`;
  }

  private words(body: unknown) {
    return html`${renderSiteHeader(null, HEADER)}<main><h1>Review of a day</h1>${body}
      ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}
      ${this.notice ? html`<p role="status">${this.notice.text}</p>` : nothing}</main>`;
  }

  override render() {
    if (this.me === undefined) return this.words(nothing);
    if (this.me === null) return this.words(html`<p>Sign in to see the day’s reports. They are for curators only.</p>
      <p>To sign in, press the account button at the top right.</p>`);
    if (!this.me.contributor.curator) return this.words(html`<p>This page is for curators, and your account isn’t one.</p>`);
    const day = this.shown && this.withCorrections(this.shown);
    const title = formatDate(Temporal.PlainDate.from(this.date), {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
    const rows = day?.groups.flatMap(g => g.rows) ?? [];
    const otherDay = day?.posts.reduce((n, p) => n + p.otherDay.length, 0) ?? 0;
    const waiting = rows.filter(r => r.facebook && standing(this.records.get(r.id)) === 'waiting').length;
    const had = new Set(rows.map(r => r.id));
    const fresh = this.pending && day ? this.listing(this.pending).filter(r => !had.has(r.id)).length : 0;
    const posts = this.postsTab;
    this.curateSeen ||= !posts;
    // One template for both tabs, so that switching leaves what they share as it is.
    return html`
      ${renderSiteHeader(null, HEADER)}
      <div class="day-bar">
        ${this.renderTabs()}
        ${posts ? html`<h1>ONCG Posts</h1>` : html`<h1>${title}</h1>
        <input type="date" aria-label="Day" .value=${this.date} min=${EARLIEST_OBSERVATION_DATE.toString()} max=${observationToday().toString()}
            @change=${this.onDateChange} @blur=${this.onDateDone} @keydown=${this.onDateDone}>
        <label class="only"><input type="checkbox" .checked=${this.onlyWaiting} @change=${this.toggleOnlyWaiting}> Only waiting</label>
        <p class="counts">${day ? `${rows.filter(r => r.facebook).length} from Facebook · ${waiting} waiting · ${rows.filter(r => !r.facebook).length} published${otherDay ? ` · ${otherDay} of another day` : ''}` : 'Reading…'}</p>
        ${this.renderGuide()}`}
      </div>
      <div class="views">
      ${this.curateSeen ? html`<div class="curate ${posts ? 'away' : ''}" ?inert=${posts}>
      ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}
      ${this.outdated ? html`<button type="button" class="bar" @click=${this.reload}>The page has been updated: reload</button>` : nothing}
      ${this.pending ? html`<button type="button" class="bar" @click=${this.takePending}>
        ${fresh ? `${fresh} new ${fresh === 1 ? 'report' : 'reports'}` : 'The day has changed'}: show</button>` : nothing}
      ${day && !rows.length ? html`<p class="none">No reports for this day.</p>` : nothing}
      <div class="split"
          @review-select=${(e: CustomEvent<string | null>) => this.select(e.detail)}
          @review-decide=${(e: CustomEvent<{id: string, change: Change}>) => this.decide(e.detail.id, e.detail.change)}
          @review-move=${(e: CustomEvent<{id: string, lon: number, lat: number}>) => this.movePoint(e.detail.id, e.detail.lon, e.detail.lat)}
          @review-arm=${(e: CustomEvent<string>) => { this.arming = this.arming === e.detail ? null : e.detail; }}
          @review-keep=${(e: CustomEvent<string>) => this.keepMove(e.detail)}
          @review-area=${(e: CustomEvent<{id: string, radius_m: number}>) => this.setArea(e.detail.id, e.detail.radius_m)}
          @review-say=${(e: CustomEvent<{id: string, text: string | null}>) => this.say(e.detail.id, e.detail.text)}
          @review-undo=${(e: CustomEvent<string>) => this.decide(e.detail, {undo: true})}
          @review-fit=${(e: CustomEvent<string>) => this.map.value?.fit(day?.groups.find(g => g.id === e.detail)?.rows ?? [])}>
        <review-table ${ref(this.table)} .day=${day} .selected=${this.selected} .records=${this.records} .sending=${this.sending}
            .messages=${this.messages} .me=${this.me.contributor.id} .arming=${this.arming} .unpublished=${this.noLongerPublished()}
            .held=${new Map([...this.held.keys()].map(id => [id, {conflicting: this.conflicts(id), reason: this.held.get(id)!.place.reason !== null, approved: this.isApproved(id)}]))} .listed=${this.onlyWaiting ? new Set(this.listed()) : null}></review-table>
        <review-map ${ref(this.map)} .day=${day} .selected=${this.selected} .armed=${this.arming !== null && this.arming === this.selected}></review-map>
      </div>
      </div>` : nothing}
      ${posts ? html`<review-posts .me=${this.me.contributor.id}></review-posts>` : nothing}
      </div>
      ${this.notice ? html`<p class="notice" role="status">${this.notice.text}
        ${this.notice.row ? html`<button type="button" @click=${() => this.showReport(this.notice!.row)}>Show it</button>` : nothing}
        <button type="button" @click=${() => { this.notice = null; }}>Close</button></p>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'review-page': ReviewPage,
  }
}
