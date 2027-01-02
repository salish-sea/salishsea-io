import { animateCards } from './card-motion.ts';
import { directionOf, drawnChildren, slideIn, type Direction, type Traversal } from './sidebar-motion.ts';
import { scrollWithin } from './scroller.ts';
import { css, html, LitElement, type PropertyValues} from "lit";
import { Task } from "@lit/task";
import { customElement, property, state } from "lit/decorators.js";
import './obs-map.ts';
import { contributorContext, userContext, type User } from "./identity.ts";
import { provide } from "@lit/context";
import { Temporal } from "temporal-polyfill/implementation";
import { repeat } from "lit/directives/repeat.js";
import { classMap } from "lit/directives/class-map.js";
import { sightingDraftsContext, type SightingDrafts } from "./sighting-drafts.ts";
import { markFor, type LayersChangeDetail, type MapMoveDetail, type ObsMap, type SubjectSighting } from "./obs-map.ts";
import { daySegments, type Links } from './segments.ts';
import { SEGMENT_CARD_MIN } from './segment-summary.ts';
import './segment-summary.ts';
import { LAYERS_PARAM, layersParam, parseLayersParam, type ReferenceLayer } from "./reference-layers.ts";
import type { CloneSightingEvent, EditSightingEvent } from "./obs-summary.ts";
import { fetchBriefMonth, fetchDayOccurrences, fetchDayStretches, fetchAnimalNames, fetchForecasts, findOccurrence, NO_STRETCHES, NotBuiltYet, prefetchDay, watchManifest } from "./read-path.ts";
import { insertStretches, stretchesWithin, type Names } from './stretches.ts';
import './stretch-card.ts';
import { fetchMe, fetchOwnSightings, fetchPublicSighting, ownOccurrence, shownDay, signIn as apiSignIn, signOut as apiSignOut, type Me } from "./write-api.ts";
import { StoreDay, type Answer } from "./store-day.ts";
import { initSentry } from "./sentry.ts";
import { startInactiveSpan, type Span } from "@sentry/browser";
import './error-toast.ts';
import type ErrorToast from './error-toast.ts';
import './feedback-form.ts';
import './terms-prompt.ts';
import type { TermsPrompt } from './terms-prompt.ts';
import { agreedToCurrent } from './terms.ts';
import { reportError, type ErrorReport } from './report-error.ts';
import { v7 } from "uuid";
import { fromLonLat } from './map-view.ts';
import { type Extent, isExtent, observationToday, observedDate } from "./constants.ts";
import { DEFAULT_REGION_SLUG, regionBySlug, type Region } from './regions.ts';
import { ObsPanel } from "./obs-panel.ts";
import { createRef, ref } from "lit/directives/ref.js";
import type { BriefMonth, Contributor, Occurrence, Stretch, StretchDay } from "./types.ts";
import { renderSiteHeader, siteHeaderStyles } from './site-header.ts';
import './site-search.ts';
import './subject-view.ts';
import './day-brief-element.ts';
import './now-list-element.ts';
import { linked, now } from './clock.ts';
import { linesToday, type NowLine } from './now-list.ts';
import { shadePicture } from './shade.ts';
import type { ForecastFile } from './forecast.ts';
import { dayBrief, lineFor, type BriefLine, type DayBrief } from './day-brief.ts';
import type { OccurrenceTarget, SubjectView } from './subject-view.ts';
import { parseSubject, readableSubject, sameSubject, SUBJECT_PARAM, subjectParam, type Subject } from './subject.ts';

/**
 * The day's list, in the order the sightings came (newest first): a travel segment of
 * SEGMENT_CARD_MIN reports or more as one card in the place of its first-listed report,
 * the map's own segments (salish-fwyt.5), and every other sighting as its own. Keyed by
 * a segment's oldest report, which stays its oldest as later reports join it.
 */
type DayItem = {key: string, at: number, ms: number} & ({reports: Occurrence[], links?: Links, sighting?: never} | {sighting: Occurrence, reports?: never});
/** A stretch's card among the day's (decision 125): placed by its last detection, as a segment is by its newest report. */
type StretchItem = {stretch: Stretch, ms: number};

function dayList(sightings: Occurrence[], stretches: readonly Stretch[] = []): (DayItem | StretchItem)[] {
  const position = new Map(sightings.map((s, i) => [s.id, i]));
  const items = daySegments(sightings).flatMap((segment): DayItem[] => {
    const reports = segment.occurrences;
    return reports.length >= SEGMENT_CARD_MIN
      ? [{key: `segment-${reports[0]!.id}`, at: Math.min(...reports.map(r => position.get(r.id)!)), ms: Math.max(...reports.map(r => r.observed_at_ms)), reports, ...(segment.links && {links: segment.links})}]
      : reports.map(sighting => ({key: sighting.id, at: position.get(sighting.id)!, ms: sighting.observed_at_ms, sighting}));
  }).sort((a, b) => a.at - b.at);
  return insertStretches(items, stretches);
}

// Every animal and group the sidebar opens is a killer whale (the register's catalogue
// holds no other species), so its sightings take the killer whale's colour (decision 029).
const SUBJECT_ANIMAL = 'orca';

initSentry();

const viewInitiallySmall = window.innerWidth < 800;

const dateRE = /^(\d\d\d\d-\d\d-\d\d)$/;

/** The address's parameter for the line of the day in brief the list is narrowed to (decision 138). */
const BRIEF_PARAM = 'b';
/**
 * How long a day's reports wait, once they arrive, for their month's brief file when the page
 * has none for the month (the first day loaded, and a move into another month) before the list
 * and the map are drawn, with a brief that gives no reasons until the file comes (salish-gnrf.4).
 * On phones over 30 days to 2026-12-18 the file came more than 300ms after the reports in 2 of 55
 * first loads; each change of day now says whether its wait ran out (`day.month_wait`, docs/site-usage.md).
 */
const MONTH_WAIT = 300;
/** How often a tab in view asks the store for the sightings of the day it shows (decision 158). */
const STORE_POLL_MS = 2000;
/** At most how long the neighbouring days' fetch waits for the page to be idle, in milliseconds. */
const NEIGHBOURS_WAIT = 2000;
/** A change of day being timed for Sentry (salish-pice): its day, its span, when it began, whether the tab was hidden during it. */
/** A change of day under way; `monthKept` is whether the page had the new day's month file when its first run began. */
type DayTiming = {date: string, span: Span, started: number, hidden: boolean, stopWatching: () => void, monthKept?: boolean};
/** Who the day's list is for: a signed-in tab waits for the store's sightings before drawing it. */
type Viewer = {user: User | undefined};
/** The day's reports as read, and what a run says about them. */
type DayRead = {rows: DayRow[], notBuiltYet: boolean};
/** A report as a day file or the API gives it, before the page adds its time in milliseconds. */
type DayRow = Omit<Occurrence, 'observed_at_ms'>;
/** The day's stretches as read, or why they couldn't be. */
type StretchResult = {day: StretchDay, names: Names | undefined} | {error: unknown};
/** How many months' brief files the page keeps, so going back and forth across a month's end doesn't drop the reasons. */
const BRIEF_MONTHS_KEPT = 3;

function parseUrlParams(searchParams: URLSearchParams) {
  // A link to a day that hasn't started in Washington opens on today, the last day there is to
  // show (salish-3i7p): from 4 or 5 p.m. there until midnight, the UTC date is already tomorrow's,
  // and a link made from it would otherwise open on an error. Both are ISO dates, so they compare
  // as strings.
  const today = observationToday().toString();
  const dateParam = searchParams.get('d');
  const date = dateParam && dateRE.test(dateParam) && dateParam <= today
    ? dateParam
    : today;

  const x = parseFloat(searchParams.get('x') || '');
  const y = parseFloat(searchParams.get('y') || '');
  const z = parseFloat(searchParams.get('z') || '');

  const hasValidMapPosition = !isNaN(x) && !isNaN(y) && !isNaN(z);

  const occurrenceId = searchParams.get('o') || null;

  // An unknown or absent slug falls back to the default rather than erroring —
  // a stale link should still show the map, just not the region it asked for.
  const region = regionBySlug(searchParams.get('r'));

  const layers = parseLayersParam(searchParams.get(LAYERS_PARAM));

  // The animal or matriline the sidebar shows in place of the day's list (salish-7ds1.1).
  const subject = parseSubject(searchParams.get(SUBJECT_PARAM));

  // The line of the day in brief the list is narrowed to (decision 138).
  const brief = searchParams.get(BRIEF_PARAM) || null;

  return {
    brief,
    date,
    layers,
    subject,
    occurrenceId,
    region,
    mapPosition: hasValidMapPosition
      ? { x, y, z }
      : {
          x: viewInitiallySmall ? -13732579 : -13880076,
          y: viewInitiallySmall ? 6095660 : 6211076,
          z: viewInitiallySmall ? 7 : 8
        }
  };
}

const initialParams = parseUrlParams(new URLSearchParams(document.location.search));
/** Whether the address the page opened with names the day it shows, rather than no day, or one it can't show. */
const addressHadDate = new URLSearchParams(document.location.search).get('d') === initialParams.date;
const rawRegionParam = new URLSearchParams(document.location.search).get('r');
const hadMapPosition = ['x', 'y', 'z'].every(k => new URLSearchParams(document.location.search).has(k));

/** What the "Now" list's lines, and so the map's shade, are made from: a change in any of these remakes them. */
const LINES_FROM = ['sightings', 'stretchDay', 'stretchNames', 'minutes'];
/** Whether an update changes any of these properties, the private ones included. */
const changedAny = (changed: PropertyValues, names: readonly string[]) => names.some(name => (changed as Map<PropertyKey, unknown>).has(name));

@customElement('salish-sea')
export default class SalishSea extends LitElement {
  static styles = [siteHeaderStyles, css`
    :host {
      display: flex;
      flex-direction: column;
      position: fixed;
      inset: 0;
      overflow: hidden;
    }
    a {
      text-decoration: none;
    }

    main {
      display: flex;
      /* The toast hangs from this corner, so it clears the header without
         anyone having to hardcode the header's height. */
      position: relative;
      flex-direction: row;
      flex-grow: 1;
      min-height: 0;
      /* Clip, not hidden: a box with overflow: hidden can still be scrolled by script.
         Mobile Safari counts the list's content in this box's height, so a card's
         scrollIntoView scrolled it too, sliding the map up behind the header and leaving
         a blank gap under the list (salish-r3rw). A clipped box can't be scrolled. */
      overflow: clip;
    }
    obs-panel {
      border-left: 1px solid var(--color-border);
      border-top: 0;
      /* Room under the last card for it to scroll to the middle, where a card the map
         selects is put (salish-6mxa): about half the panel, which is the page's height
         less the header's. */
      padding: 0.5rem 0.5rem max(5.5rem, calc(50svh - 4rem)) 0.5rem;
      width: 25rem;
    }
    /* The sidebar's view of one animal or matriline, in the panel's place (salish-7ds1.1). */
    subject-view {
      border-left: 1px solid var(--color-border);
      flex-shrink: 0;
      width: 25rem;
    }
    /* Each sets its own display, which would otherwise outrank the hidden attribute. */
    obs-panel[hidden], subject-view[hidden] {
      display: none;
    }

    @media (max-aspect-ratio: 1) {
      main {
        flex-direction: column;
      }
      obs-map {
        /* Not just shrink: until the panel renders it is short, and a growing
           map took the slack, then lost it a frame later. */
        flex-grow: 0;
        flex-shrink: 0;
        height: 50svh;
      }
      obs-panel, subject-view {
        border-left: 0;
        border-top: 1px solid var(--color-border);
        flex-grow: 1;
        min-height: 0;
        /* Sideways hidden, as each sets for itself: content sliding in (src/sidebar-motion.ts) shows no scrollbar. */
        overflow-x: hidden;
        overflow-y: auto;
        width: 100%;
      }
      /* Here the panel has the half of the page under the map. */
      obs-panel {
        padding-bottom: max(5.5rem, calc(25svh - 4rem));
      }
    }

  `];

  @provide({context: sightingDraftsContext})
  sightingDrafts: SightingDrafts | undefined

  #isRestoringFromHistory = false
  #isFocusingOccurrence = false
  #mapMoveDebounceTimer: ReturnType<typeof setTimeout> | null = null
  /** Writes the map move that is waiting on the timer into the address, while one is. */
  #writeMapMove: (() => void) | null = null

  @property({attribute: false})
  private focusedOccurrenceId: string | null = initialParams.occurrenceId;
  @property({attribute: false})
  private focusedMark: 'head' | 'dot' = 'head';
  /** The report an explicit press (or a card) named a mark for; the mark means nothing for any other (see `selectsHead`). */
  #markNamed: {id: string, mark: 'head' | 'dot'} | null = null;

  /** The day's stretches of Orcasound detections, in the region (decision 125); none until the file arrives, or for a day with none. */
  @state() private stretchDay: StretchDay = NO_STRETCHES;
  /** Names for the species and ecotypes the stretches mention, from the register's file. */
  @state() private stretchNames: Names = new Map();
  /**
   * The stretch whose card a press on a hydrophone's mark opened, in the page only: it has no
   * place in the address and makes no history entry. Named by what a reload of the day finds again.
   */
  @state() private focusedStretchKey: {hydrophone: string, species: string, started_at: string} | null = null;
  private get focusedStretch(): Stretch | null {
    const key = this.focusedStretchKey;
    return key ? this.stretchDay.stretches.find(s => s.hydrophone === key.hydrophone && s.species === key.species && s.started_at === key.started_at) ?? null : null;
  }

  /** Counts the looks at the clock ({@link #look}): a "Now" line's words and its going away are its doing. */
  @state() private minutes = 0;
  /** The last forecasts file read (decision 149); null for none. */
  @state() private forecasts: ForecastFile | null = null;
  /** The "Now" list's lines, made once for the list and the map (now-list.ts), and the moment they were made at. */
  #nowLines: NowLine[] = [];
  #linesAtMs = 0;
  #minute: ReturnType<typeof setInterval> | undefined;

  private mapRef = createRef<ObsMap>();
  private panelRef = createRef<ObsPanel>();
  private errorToastRef = createRef<ErrorToast>();
  private termsPromptRef = createRef<TermsPrompt>();

  @state()
  private lastOwnOccurrence: Occurrence | null = null;

  @provide({context: userContext})
  @state()
  protected user: User | undefined;

  @provide({context: contributorContext})
  @state()
  protected contributor: Contributor | undefined;

  /**
   * Counts the sightings {@link hydrateFromOccurrenceId} has started to open, and the lines of
   * the brief opened since: either makes an opening still under way give way.
   */
  #openings = 0;

  #date: string = initialParams.date;
  @property({type: String, reflect: true})
  get date() { return this.#date }
  set date(d: string) {
    if (d === this.#date)
      return;
    // The new day's list slides in from the side of the day it is on, once its reports arrive
    // (salish-gnrf.4); not on the first drawing, which sets the day from the address.
    if (this.#drawnList !== null) {
      this.#dayMove = d;
      this.#timeDayChange(d);
    }
    this.#date = d;
    // Another day's brief has other lines. Its detections stay, on the map and in the list, with
    // the reports still shown, until the new day's arrive (receiveOccurrences).
    this.briefKey = null;
    this.focusedStretchKey = null;
    this.refetchOccurrences(d);
    if (!this.#isRestoringFromHistory) {
      if (this.#isFocusingOccurrence) {
        setQueryParams({d}, {remove: [BRIEF_PARAM]});
      } else {
        // A user-initiated day change clears any selected observation — it belongs to
        // another day — including its ?o= in the URL (single history entry).
        this.focusedOccurrenceId = null;
        setQueryParams({d}, {remove: ['o', BRIEF_PARAM]});
      }
    }
  }

  #region: Region = initialParams.region;
  /**
   * The scope of every occurrence query, independent of the viewport. Panning
   * away from a region does not widen it — that is what makes this a filter and
   * not the "Go to" it grew out of.
   */
  get region() { return this.#region }
  set region(r: Region) {
    if (r.slug === this.#region.slug)
      return;
    this.#region = r;
    // Another region's stretches are not this one's: they go with the old region's reports when
    // the new region's arrive (receiveOccurrences), and if its stretches failed to load, none
    // are left under it.
    this.focusedStretchKey = null;
    // Another region's brief has other lines.
    this.briefKey = null;
    this.requestUpdate();
    this.refetchOccurrences(this.date);
    // The calendar invalidates its own counts when the new slug reaches it —
    // doing it from here would race the property propagation and cache the
    // region we just left. See date-calendar's willUpdate.
    if (!this.#isRestoringFromHistory) {
      if (r.slug === DEFAULT_REGION_SLUG)
        setQueryParams({}, {remove: ['r', BRIEF_PARAM]});
      else
        setQueryParams({r: r.slug}, {remove: [BRIEF_PARAM]});
    }
  }

  /**
   * The line of the day in brief the list is narrowed to, by its key (`b=`, decision 138), or
   * null for the whole day. A key, not the line: the line is worked out again at each drawing,
   * so a report a build adds to the group joins it.
   */
  @state() private briefKey: string | null = initialParams.brief;

  /**
   * The day in brief's month files, by month (`YYYY-MM`), the latest few; null for a month whose
   * file is missing, failed, or was not waited for. A month not here hasn't loaded yet.
   */
  @state() private briefMonths: ReadonlyMap<string, BriefMonth | null> = new Map();

  /** Counts the requests for each month's brief file, so only the newest is kept. */
  #briefRequests = new Map<string, number>();

  /** The day and region the list's sightings are for, once they have loaded. */
  #sightingsFor: {date: string, region: string} | null = null;

  @property({attribute: false})
  private sightings: Occurrence[] = []

  /** The store's sightings for the day shown, as the API last answered (decision 158). */
  #storeDay = new StoreDay();
  /** The whole day's rows as its file had them, for the reports last drawn: what a new answer from the store is laid over. */
  #fileRows: {date: string, rows: DayRow[]} | null = null;
  #storePoll: ReturnType<typeof setInterval> | undefined;
  /** Whether a request the timer made is still out, so that the timer doesn't stack them. */
  #polling = false;

  /**
   * The animal or matriline the sidebar shows in place of the day's list, or null for
   * the list (salish-7ds1.1). In the URL as `s=`, so a link opens it and Back leaves it.
   */
  @state()
  private subject: Subject | null = initialParams.subject;

  private subjectViewRef = createRef<SubjectView>();

  /** The link a subject was opened from, out of the day's list, which gets focus back when it closes. */
  #returnFocus: HTMLElement | null = null;
  /** Set when a subject was opened by a click or a key, so the view takes focus once it renders. */
  #focusView = false;
  /** Set while the sidebar's Back waits for the browser to step back, so a second press can't step again. */
  #closing = false;
  /**
   * Set when the visitor goes back from the subject, by either Back, so focus returns to
   * the link it was opened from. Closed any other way (a dot on the map, Edit, "Last
   * reported"), the page has put the visitor somewhere else, and focus stays put.
   */
  #restoreFocus = false;

  #openSubject = (evt: Event) => {
    const subject = (evt as CustomEvent<Subject>).detail;
    if (sameSubject(subject, this.subject)) return;
    if (!this.subject) {
      const origin = evt.composedPath()[0];
      this.#returnFocus = origin instanceof HTMLElement ? origin : null;
    }
    this.#focusView = true;
    // What the sidebar's Back will return to: the subject open now, by name, or the day.
    const backTo = this.subject ? this.subjectViewRef.value?.subjectTitle ?? null : null;
    this.subject = subject;
    // Marked as opened here, so the sidebar's Back can step back through history to
    // exactly where the visitor was, list or subject.
    setQueryParams({[SUBJECT_PARAM]: subjectParam(subject)}, {state: {subjectOpenedHere: true, backTo}});
  };

  /** The open subject's sightings, as its view last sent them; null until they arrive. */
  #subjectSightings: SubjectSighting[] | null = null;

  #onSubjectSightings = (evt: Event) => {
    this.#subjectSightings = (evt as CustomEvent<SubjectSighting[]>).detail;
    if (this.subject) this.mapRef.value?.setSubjectSightings(this.#subjectSightings, SUBJECT_ANIMAL);
  };

  /** What the map shows: an open subject's sightings in place of the day's (decision 096), or the day's. */
  #drawMap() {
    const map = this.mapRef.value;
    if (!map) return;
    this.#drawStretches();
    if (this.subject) {
      map.setOccurrences([]);
      map.setSubjectSightings(this.#subjectSightings, SUBJECT_ANIMAL);
    } else {
      map.setSubjectSightings(null, SUBJECT_ANIMAL);
      map.setOccurrences(this.sightings);
    }
  }

  #pollStore = () => {
    if (this.#polling || document.visibilityState !== 'visible') return;
    this.#polling = true;
    void this.#askStore(this.date).finally(() => { this.#polling = false; });
  };

  /** A tab that comes back asks at once, whatever was out when it was hidden. */
  #askStoreOnReturn = () => {
    if (document.visibilityState === 'visible') void this.#askStore(this.date);
  };

  /** Asks the store for `date`'s sightings, and redraws the day on screen if the answer is new. */
  async #askStore(date: string): Promise<void> {
    const answer = await this.#storeDay.ask(date);
    if (!answer) return;
    if (answer.changed) this.#redrawDay();
    // Not awaited: a signed-in tab's day load waits for this method.
    void this.#timeSavesSeen(date, answer);
  }

  /**
   * Sends Sentry a span for each sighting this answer is the first to bring to the list on
   * screen (salish-guss). It says how long after the sighting's save the API answered
   * (`save.after_ms`), and it lasts as long as the page then takes to draw, since this is
   * called after the redraw and before Lit draws it; the answer's trip from the API to the
   * page is not measured. Not for the visitor's own, which their page shows by another path.
   * It carries nothing that names the sighting.
   */
  async #timeSavesSeen(date: string, {now, since}: Answer): Promise<void> {
    // A server from before it sent its clock gives no delay to report.
    if (!since || !Number.isFinite(now) || date !== this.date || this.#sightingsFor?.date !== date) return;
    const spans = since.seen
      .filter(({sighting}) => sighting.contributor_id !== this.contributor?.id
        // A sighting outside the region, or an answer that wasn't drawn, is not on screen.
        && this.sightings.some(o => o.id === sighting.id && o.revision === sighting.revision))
      .map(({sighting, kind}) => {
        const span = startInactiveSpan({name: 'save seen', op: 'ui.save-seen', forceTransaction: true});
        span.setAttribute('save.after_ms', Math.max(0, now - sighting.revision!));
        span.setAttribute('save.kind', kind);
        span.setAttribute('save.answer_gap_ms', since.ms);
        if (kind === 'new') span.setAttribute('save.observed_before_ms', now - Date.parse(sighting.observed_at));
        // Nobody sees a sighting drawn behind an animal's page or in a tab in the background.
        if (this.subject) span.setAttribute('save.covered', true);
        if (document.visibilityState !== 'visible') span.setAttribute('save.hidden', true);
        return span;
      });
    if (!spans.length) return;
    await this.updateComplete;
    for (const span of spans) span.end();
  }

  /**
   * Lays the store's latest answer over the file rows of the day on screen, and draws the list if
   * that changes it. A day whose load failed has no rows to lay it over, so it is loaded again.
   */
  #redrawDay() {
    const file = this.#fileRows, shown = this.#sightingsFor, region = this.#region;
    // Not while another day or region is on its way: its own load draws it.
    if (!this.isConnected || shown?.date !== this.date || shown.region !== region.slug) return;
    if (this.#listFailed) {
      this.refetchOccurrences(this.date);
      return;
    }
    if (!file || file.date !== this.date) return;
    const rows = this.#compose(file.rows, file.date, region);
    if (JSON.stringify(this.#withPinned(rows, file.date)) !== JSON.stringify(this.sightings))
      this.receiveOccurrences(rows, file.date, region.slug);
  }

  /** The day's reports as they are to be shown: the file's rows with the store's sightings laid over them, in the region. */
  #compose(file: DayRow[], date: string, region: Region): Occurrence[] {
    const store = this.#storeDay.on(date) as DayRow[] | null;
    return shownDay(file, store, region.area, this.contributor?.id ?? null, this.focusedOccurrenceId)
      .map(record => ({observed_at_ms: Date.parse(record.observed_at), ...record}) as Occurrence);
  }

  /**
   * The linked sighting to keep in `date`'s list ({@link #permalinkOccurrence}), as the store
   * now has it. Null for a sighting reported here that the store's answer for the day doesn't
   * list, since it has been deleted or moved to another day.
   */
  #linkedSighting(date: string): Occurrence | null {
    const pinned = this.#permalinkOccurrence;
    const store = this.#storeDay.on(date);
    if (!pinned || pinned.contributor_id === null || !store || observedDate(pinned.observed_at).toString() !== date) return pinned;
    const saved = store.find(o => o.id === pinned.id);
    if (!saved) return null;
    return saved.revision === pinned.revision ? pinned : {...saved, observed_at_ms: Date.parse(saved.observed_at)};
  }

  /** `occurrences` with the linked sighting merged in, if it is selected, of this day, and not among them. */
  #withPinned(occurrences: Occurrence[], date: string): Occurrence[] {
    const pinned = this.#linkedSighting(date);
    return pinned
      && pinned.id === this.focusedOccurrenceId
      && observedDate(pinned.observed_at).toString() === date
      && !occurrences.some(o => o.id === pinned.id)
      ? [...occurrences, pinned].sort((a, b) => b.observed_at_ms - a.observed_at_ms)
      : occurrences;
  }

  /** Each minute, and when the tab comes back: the lines are made again, and the forecasts asked for. */
  #look = () => {
    this.minutes += 1;
    this.#askForecasts();
  };

  /**
   * Asks for the forecasts file while the page shows today's reports in a visible tab, so not for a
   * past day or a link to a past moment. It is asked on a tick of its own, because the manifest
   * does not wait for it (decision 149).
   */
  #askForecasts() {
    if (linked !== null || document.visibilityState !== 'visible' || this.#sightingsFor?.date !== observationToday().toString()) return;
    void fetchForecasts().then(file => { this.forecasts = file; });
  }

  protected willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changedAny(changed, LINES_FROM)) {
      this.#linesAtMs = now();
      this.#nowLines = linesToday(this.#sightingsFor?.date ?? '', this.sightings, this.stretchDay, this.stretchNames, this.#linesAtMs);
    }
    // The list's items before a line of the brief opens or closes: those still there after it don't move.
    this.#listBefore = changed.has('briefKey') ? new Set(this.panelRef.value?.children ?? []) : null;
    // Another subject's sightings, or none: the last one's go before its view sends these.
    if (changed.has('subject')) this.#subjectSightings = null;
    // A link, Back and Forward, a reload name a report, not a mark: they mean the head. A press that
    // named a mark means it only until the focused report changes (`selectsHead` in obs-map.ts).
    if (changed.has('focusedOccurrenceId')) {
      this.focusedMark = markFor(this.focusedOccurrenceId, this.#markNamed);
      // Once the focus has left the report the press named, the press is forgotten: Back to it means the head.
      if (this.#markNamed && this.#markNamed.id !== this.focusedOccurrenceId) this.#markNamed = null;
    }
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    // A brief's key that names no line of the loaded day (a link from before the reports
    // changed, a line not in this region) is dropped quietly, and the list shows the whole day.
    // Judged only on the day and region's own reports: Back to a line in another region sets
    // the key before that region's reports have arrived; nor on a day whose reports failed to
    // load, whose key waits for the retry.
    if (this.briefKey && this.#sightingsLoaded() && !this.#listFailed && !this.#briefSelection()) {
      this.#droppedBrief = this.briefKey;
      this.briefKey = null;
      setQueryParams({}, {remove: [BRIEF_PARAM], replace: true});
    }
    this.#slideSidebar(changed);
    // While a subject is open the map shows its sightings in place of the day's (decision 096).
    if (changedAny(changed, ['forecasts', 'subject', ...LINES_FROM]))
      this.mapRef.value?.setShade(this.subject ? null : shadePicture(this.forecasts, this.#nowLines, this.#linesAtMs, linked !== null));
    if (!changed.has('subject')) return;
    this.#drawMap();
    if (this.subject && this.#focusView) {
      // Opened by the visitor: focus moves into the view, to its Back button.
      this.#focusView = false;
      this.subjectViewRef.value?.updateComplete.then(() => this.subjectViewRef.value?.focusBack());
    } else if (!this.subject && changed.get('subject')) {
      // Gone back from: focus returns to the link it was opened from, if it's still there.
      const back = this.#restoreFocus ? this.#returnFocus : null;
      this.#returnFocus = null;
      this.#restoreFocus = false;
      if (back?.isConnected) back.focus();
    }
  }

  /** Set by Back or Forward for the update it causes: which way the browser moved, if it can tell. */
  #traversal: Traversal | null = null;
  /** The history entry's index after the last update, where the browser has the Navigation API, to tell Back from Forward. */
  #entryIndex: number | null = null;
  /** A line of the brief that named nothing and was let go quietly, which is no move of the visitor's, until the update that draws it. */
  #droppedBrief: string | null = null;
  /** The list's items before the update now drawing, when it opens or closes a line of the brief; null otherwise. */
  #listBefore: Set<Element> | null = null;
  /**
   * The day the visitor moved to, set when the day changes. The old day's list stays on screen
   * until the new day's reports arrive, so the slide waits for them: receiveOccurrences turns it
   * into {@link #slideDay}, from the side of the day on screen, for the drawing that shows them.
   */
  #dayMove: string | null = null;
  /** Whether the list on screen is for a day or region whose reports failed to load, until they do. */
  #listFailed = false;
  /**
   * The change of day under way, timed for Sentry from the date's change to the drawing that
   * shows the new day's list (salish-pice): how long the old day's list stays on screen.
   */
  #dayTiming: DayTiming | null = null;

  /** Starts timing a change of day to `date`, ending the one under way, if any, as superseded. */
  #timeDayChange(date: string) {
    this.#endDayTiming('superseded');
    // Back to the day on screen before the other loaded: nothing waits to be shown.
    if (date === this.#sightingsFor?.date) return;
    // A tab put in the background at any time before the list is drawn, even if it comes back.
    const onVisibility = () => { if (document.visibilityState === 'hidden' && timing) timing.hidden = true; };
    document.addEventListener('visibilitychange', onVisibility);
    const timing: DayTiming = {
      date,
      span: startInactiveSpan({name: 'day change', op: 'ui.day-change', forceTransaction: true}),
      started: performance.now(),
      hidden: document.visibilityState === 'hidden',
      stopWatching: () => document.removeEventListener('visibilitychange', onVisibility),
    };
    this.#dayTiming = timing;
  }

  /** How the change of day under way ended: its new list drawn, its reports failed, or another day pressed first. */
  #endDayTiming(outcome: 'shown' | 'failed' | 'superseded') {
    const timing = this.#dayTiming;
    if (!timing) return;
    this.#dayTiming = null;
    timing.stopWatching();
    timing.span.setAttribute('day.outcome', outcome);
    // A list drawn behind an animal's page, or in a tab put in the background, took as long as it
    // did for reasons other than the files.
    if (this.subject) timing.span.setAttribute('day.covered', true);
    if (timing.hidden || document.visibilityState === 'hidden') timing.span.setAttribute('day.hidden', true);
    timing.span.end();
  }
  /** The way the drawing now under way slides the new day's list in, set as its reports arrive. */
  #slideDay: Direction | null = null;
  /** The day and region the sidebar last drew, null before its first drawing, which is no move. */
  #drawnList: string | null = null;

  /**
   * The sidebar's view changed (an animal's or group's page opened or closed, a line of the brief
   * opened or closed): its new content slides in from the side it comes from (salish-gnrf.2). Not
   * on the first drawing. A line of the brief that opens or closes with a change of day or region
   * doesn't slide: that is a new list, not a move into or out of one. Leaving an animal's page
   * does, even for another day's report ("Last reported"): the visitor is coming back out of it.
   */
  #slideSidebar(changed: PropertyValues) {
    const traversal = this.#traversal;
    this.#traversal = null;
    this.#entryIndex = currentEntryIndex();
    // The drop sets the key in one update and is drawn in the next, so it is known by the key it let go.
    const briefDropped = changed.has('briefKey') && this.briefKey === null && this.#droppedBrief !== null
      && changed.get('briefKey') === this.#droppedBrief;
    if (briefDropped) this.#droppedBrief = null;
    // The day and region set themselves without telling Lit which changed, so compare them to the last drawing's.
    const list = `${this.date} ${this.region.slug}`;
    const sameList = this.#drawnList === list;
    const first = this.#drawnList === null;
    this.#drawnList = list;
    if (first) return;
    // A day's list arriving while an animal's page covers it, or with the page closing, has its own move or none.
    if (this.subject || changed.has('subject')) this.#dayMove = this.#slideDay = null;
    if (changed.has('sightings') && this.#dayTiming && this.#dayTiming.date === this.#sightingsFor?.date && !this.#listFailed)
      this.#endDayTiming('shown');
    if (this.#slideDay && changed.has('sightings')) {
      const direction = this.#slideDay;
      this.#slideDay = null;
      const panel = this.panelRef.value;
      if (panel) slideIn(() => panel.children, direction);
      return;
    }
    if (changed.has('subject') && changed.get('subject') !== undefined) {
      const was = changed.get('subject') as Subject | null;
      if (sameSubject(was, this.subject)) return;
      const direction = directionOf({gained: !!this.subject, lost: !!was, traversal});
      const view = this.subjectViewRef.value;
      if (this.subject && view)
        slideIn(() => drawnChildren(view), direction, view.updateComplete);
      else if (!this.subject && this.panelRef.value) {
        const panel = this.panelRef.value;
        slideIn(() => [...drawnChildren(panel), ...panel.children], direction);
      }
      return;
    }
    if (changed.has('briefKey') && !briefDropped && !this.subject && sameList) {
      const was = changed.get('briefKey') as string | null | undefined;
      if (was === undefined || was === this.briefKey) return;
      const panel = this.panelRef.value;
      if (!panel) return;
      // Only what changed moves (Peter, 2026-12-18): the brief, whose content is replaced, "Now", which a line hides, and the
      // cards new to the list. A card that was there before stays where it is.
      const before = this.#listBefore ?? new Set<Element>();
      slideIn(() => [...panel.children].filter(item => item.localName === 'day-brief' || item.localName === 'now-list' || !before.has(item)),
        directionOf({gained: !!this.briefKey, lost: !!was, traversal}));
    }
  }

  /** Close the subject without a history entry of its own, for an act that needs the day's list: editing, cloning. */
  #leaveSubject() {
    if (!this.subject) return;
    this.subject = null;
    // A fresh state: this entry no longer shows a subject, opened here or not.
    setQueryParams({}, {remove: [SUBJECT_PARAM], replace: true, state: {}});
  }

  #closeSubject = () => {
    if (this.#closing) return;
    this.#restoreFocus = true;
    const state = window.history.state as {subjectOpenedHere?: boolean, stepsBack?: number} | null;
    if (state?.subjectOpenedHere) {
      // Back to where the subject was opened, however many entries ago: deselecting a
      // sighting with the subject open adds one (setQueryParams counts them).
      this.#closing = true;
      window.history.go(-(state.stepsBack ?? 1));
    } else {
      // Opened from a link: there is nothing of ours to step back to, so the subject is
      // taken out of this entry, and the browser's Back still leaves the site.
      this.subject = null;
      setQueryParams({}, {remove: [SUBJECT_PARAM], replace: true, state: {}});
    }
  };

  // "Last reported" in a subject's view: the map moves to that day and selects the
  // sighting, which closes the subject. One history entry, so Back returns to it.
  // Only once the sighting is found: the URL and the screen must not disagree about the day.
  #goToOccurrence = (evt: Event) => {
    const {occurrenceId} = (evt as CustomEvent<OccurrenceTarget>).detail;
    this.hydrateFromOccurrenceId(occurrenceId)
      .then(result => {
        if (result === 'moved-on') return;
        if (result === 'missing') {
          reportError(this, "That sighting is no longer on the map.", {capture: false});
          return;
        }
        this.subject = null;
        // A brief's line that doesn't hold the sighting would hide it from the list: let it go,
        // as the lookup already has when the sighting is on another day.
        const keepBrief = !!this.briefKey && !!this.#briefSelection()?.ids.includes(occurrenceId);
        if (!keepBrief) this.briefKey = null;
        const leavingBrief = !keepBrief;
        // The day the sighting was found on, which can differ from the link's for a
        // sighting edited since the last build: the URL says what the screen shows.
        setQueryParams({d: this.date, o: occurrenceId}, {remove: [SUBJECT_PARAM, ...(leavingBrief ? [BRIEF_PARAM] : [])]});
        this.requestUpdate();
      })
      .catch(err => reportError(this, "Couldn't find that sighting.", {cause: err}));
  };

  /** The map's reference layers switched on (GH #453). Replaces the URL entry rather than adding one: it is a view setting, not a place to go Back to. */
  @state()
  private layers: ReadonlySet<ReferenceLayer> = initialParams.layers;

  #onLayersChange = (evt: Event) => {
    this.layers = (evt as CustomEvent<LayersChangeDetail>).detail;
    const value = layersParam(this.layers);
    if (value === null)
      setQueryParams({}, {remove: [LAYERS_PARAM], replace: true});
    else
      setQueryParams({[LAYERS_PARAM]: value}, {replace: true});
  };

  #handlePopState = () => {
    this.#closing = false;
    const index = currentEntryIndex();
    this.#traversal = index === null || this.#entryIndex === null || index === this.#entryIndex
      ? 'unknown'
      : index < this.#entryIndex ? 'back' : 'forward';
    // For the update this causes, which runs in a microtask; a Back that changes nothing Lit draws must not leave it for the next move.
    setTimeout(() => { this.#traversal = null; });
    // The browser's Back or Forward: if it takes the subject away, that is going back from it.
    if (this.subject && !parseSubject(new URLSearchParams(window.location.search).get(SUBJECT_PARAM))) this.#restoreFocus = true;
    this.#isRestoringFromHistory = true;
    if (this.#mapMoveDebounceTimer) {
      clearTimeout(this.#mapMoveDebounceTimer);
      this.#mapMoveDebounceTimer = null;
      this.#writeMapMove = null;
    }
    try {
      const params = parseUrlParams(new URLSearchParams(window.location.search));
      this.region = params.region;
      this.date = params.date;
      // After the date, whose change clears it.
      this.briefKey = params.brief;
      this.layers = params.layers;
      this.subject = params.subject;
      this.focusedOccurrenceId = params.occurrenceId;
      this.mapRef.value?.setView(
        params.mapPosition.x,
        params.mapPosition.y,
        params.mapPosition.z,
        {skipEvent: true}
      );
    } finally {
      this.#isRestoringFromHistory = false;
    }
  };

  constructor() {
    super();
    this.addEventListener('report-error', evt => {
      const {message, persist} = (evt as CustomEvent<ErrorReport>).detail;
      this.errorToastRef.value?.show(message, {persist});
    });
    this.addEventListener('log-in', this.doLogIn.bind(this));
    this.addEventListener('log-out', this.doLogOut.bind(this));
    this.addEventListener('brief-open', evt => this.#openBriefLine((evt as CustomEvent<string>).detail));
    this.addEventListener('brief-close', () => this.#closeBriefLine());
    this.addEventListener('focus-occurrence', evt => {
      const occurrence = (evt as CustomEvent<(Occurrence & {mark?: 'head' | 'dot'}) | null>).detail;
      // Which mark of the report was meant (the rule is `selectsHead` in obs-map.ts); the address names none.
      this.focusedMark = occurrence?.mark ?? 'head';
      this.#markNamed = occurrence ? {id: occurrence.id, mark: this.focusedMark} : null;
      // A card that opens in the list grows in place; one that brings another day or another
      // list, or closes the animal's page, has nothing to grow from.
      const day = this.date;
      if (this.#opensInPlace(occurrence)) animateCards(this, () => this.focusOccurrence(occurrence));
      else this.focusOccurrence(occurrence);
      // "My last observation" can be on this day and outside the region: reading the day again
      // brings it in, now that it is selected (`shownDay`). Another day is read in any case.
      if (occurrence && this.date === day && !this.sightings.some(o => o.id === occurrence.id))
        this.refetchOccurrences(day);
    });
    this.addEventListener('date-selected', (evt) => {
      const detail: unknown = evt instanceof CustomEvent ? evt.detail : undefined;
      if (typeof detail !== 'string')
        throw new Error(`date-selected carried ${typeof detail}, expected a YYYY-MM-DD date string`);
      this.date = detail;
    });
    this.addEventListener('go-to-extent', (evt) => {
      const extent = (evt as CustomEvent<Extent>).detail;
      if (!isExtent(extent))
        throw new Error(`Invalid extent: ${extent}`);
      this.mapRef.value!.zoomToExtent(extent);
    });
    this.addEventListener('region-selected', (evt) => {
      const slug = (evt as CustomEvent<string>).detail;
      const region = regionBySlug(slug);
      // Selecting a region still moves the map, as the Go-to bubbles did before
      // they became filters. Do this unconditionally — re-picking the current
      // region after panning away is a reasonable way to ask to go back.
      this.mapRef.value!.zoomToExtent([...region.zoomExtent]);
      this.region = region;
    });
    this.addEventListener('map-move', (evt) => {
      if (this.#isRestoringFromHistory)
        return;

      const {center: [x, y], zoom} = (evt as CustomEvent<MapMoveDetail>).detail;

      // Debounce map updates to avoid spamming history
      if (this.#mapMoveDebounceTimer)
        clearTimeout(this.#mapMoveDebounceTimer);

      const write = () => {
        setQueryParams({x: x.toFixed(), y: y.toFixed(), z: zoom.toFixed()}, {replace: true});
        this.#mapMoveDebounceTimer = null;
        this.#writeMapMove = null;
      };
      this.#writeMapMove = write;
      this.#mapMoveDebounceTimer = setTimeout(write, 500);
    });
    // The share button (src/share-button.ts) reads the address as it is pressed. A map move
    // still waiting on the timer is written first, so the link shows the view on screen.
    this.addEventListener('before-share', () => {
      if (!this.#writeMapMove) return;
      if (this.#mapMoveDebounceTimer) clearTimeout(this.#mapMoveDebounceTimer);
      this.#writeMapMove();
    });
    this.addEventListener('sighting-saved', (evt) => {
      const occurrence = (evt as CustomEvent<Occurrence>).detail;
      // A first sighting carries the contributor's agreement to the terms of use (#739).
      const agreed = (evt as CustomEvent<{agree_terms?: number}>).detail.agree_terms;
      if (agreed !== undefined && this.contributor) this.contributor = {...this.contributor, terms_version: agreed};
      this.#storeDay.overtake();
      this.focusOccurrence(occurrence);
      // focusOccurrence only triggers fetchOccurrences when the date changes.
      // Explicitly refresh so a newly saved sighting for the current date appears immediately.
      this.refetchOccurrences(this.date);
    });
    this.addEventListener('terms-agreed', (evt) => {
      this.contributor = (evt as CustomEvent<Me>).detail.contributor as Contributor;
    });
    this.addEventListener('sighting-deleted', (evt) => {
      const id = (evt as CustomEvent<string>).detail;
      // Drop the row now rather than waiting on the refetch behind it, so the
      // row's disappearance is a consequence of the click that asked for it.
      // The refetch reconciles the rest of the list.
      this.sightings = this.sightings.filter(sighting => sighting.id !== id);
      this.#storeDay.overtake(id);
      // A lookup of their last sighting still under way may have found this one.
      this.#ownChanges++;
      if (!this.subject) this.mapRef.value?.setOccurrences(this.sightings);
      if (this.focusedOccurrenceId === id)
        this.focusOccurrence(null);
      this.refetchOccurrences(this.date);
    });
    this.addEventListener('clone-sighting', (evt) => {
      const sighting = (evt as CloneSightingEvent).detail;
      // The form opens in the day's list, which the subject's view covers.
      this.#leaveSubject();
      const clone = {...sighting, id: v7()};
      this.panelRef.value!.editObservation(clone, {copy: true})
        .catch(err => reportError(this, "Couldn't open a copy of that sighting. Please try again.", {cause: err}));
    });
    this.addEventListener('edit-observation', (evt) => {
      const sighting = (evt as EditSightingEvent).detail;
      this.#leaveSubject();
      this.panelRef.value!.editObservation(sighting)
        .catch(err => reportError(this, "Couldn't open that sighting for editing. Please try again.", {cause: err}));
    });
  }

  /** Stops the read-path manifest watch. */
  #stopManifestWatch: (() => void) | undefined;

  connectedCallback(): void {
    super.connectedCallback();
    // Put back on the page after it left, the load it left behind was aborted, or never started:
    // the answer about who is signed in loads the day, or, if it fails, the day loads for whoever
    // was signed in before, as every later load would.
    const returning = this.hasUpdated;
    window.addEventListener('popstate', this.#handlePopState);
    this.#minute = setInterval(this.#look, 60_000);
    document.addEventListener('visibilitychange', this.#look);
    // A save, an edit or a delete by anyone is to show within three seconds (decision 158).
    this.#storePoll = setInterval(this.#pollStore, STORE_POLL_MS);
    document.addEventListener('visibilitychange', this.#askStoreOnReturn);
    // The write API's session is a cookie it set (decision 065): ask who it names.
    // Here and not in the constructor: a copy of this element that is never
    // attached to the page (a cloned DOM) never renders its map, and the refetch
    // that follows the answer would reach for it (SALISHSEA-IO-4X).
    fetchMe()
      .then(me => this.#signedInAs(me))
      .catch(err => {
        reportError(this, "Couldn't load your account. You may not be able to report a sighting.", {cause: err});
        if (returning) this.refetchOccurrences(this.date);
      });
    // The day comes from the read-path files, which change when a build lands; the
    // manifest says when one has (decision 056). What is saved here shows before that,
    // from the store (#pollStore); reports from other sources arrive with the build.
    this.#stopManifestWatch = watchManifest(async () => {
      this.panelRef.value?.revalidateCalendar();
      // A failed load is retried on the next poll rather than waiting for the
      // next build to come along.
      return this.fetchOccurrences(this.date).catch(err => {
        reportError(this, "Couldn't refresh sightings. The list may be out of date.", {cause: err, persist: true});
        return false;
      });
    });
    // Reflect the resolved date in the URL so a link shared while viewing the default
    // (today) is a permalink to that day, the way map coordinates already are, and so that an
    // address naming a day it can't show doesn't stay. replaceState adds no history entry; skip
    // when an occurrence permalink (?o=) already pins context.
    if (!addressHadDate && !initialParams.occurrenceId)
      setQueryParams({d: this.#date}, {replace: true});
    // Normalise the region the same way. A slug we don't recognise resolved to
    // the default above, so leaving it in the URL would keep advertising a
    // region that isn't the one on screen.
    if (rawRegionParam !== null && rawRegionParam !== this.#region.slug) {
      if (this.#region.slug === DEFAULT_REGION_SLUG)
        setQueryParams({}, {replace: true, remove: ['r']});
      else
        setQueryParams({r: this.#region.slug}, {replace: true});
    }
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('popstate', this.#handlePopState);
    clearInterval(this.#minute);
    document.removeEventListener('visibilitychange', this.#look);
    clearInterval(this.#storePoll);
    document.removeEventListener('visibilitychange', this.#askStoreOnReturn);
    if (this.#mapMoveDebounceTimer) {
      clearTimeout(this.#mapMoveDebounceTimer);
    }
    this.#stopManifestWatch?.();
    this.#stopManifestWatch = undefined;
    // The day's loading doesn't stop by itself when the page leaves (salish-7qce); a page put
    // back loads its day again.
    this.#day.abort();
    this.#cancelNeighbours?.();
    this.#cancelNeighbours = null;
    // A change of day still loading won't be drawn here: end it, and stop watching the tab.
    this.#endDayTiming('superseded');
  }

  protected render(): unknown {
    const {x: initialX, y: initialY, z: initialZ} = initialParams.mapPosition;
    // The brief of the reports on screen, which until a new day's arrive are the day just left's.
    const brief = this.#briefReady() ? this.#dayBrief() : null;
    const selected = this.#briefSelection();

    return html`
      ${renderSiteHeader('map', {lastOwnOccurrence: this.lastOwnOccurrence})}
      <main @open-subject=${this.#openSubject} @close-subject=${this.#closeSubject} @go-to-occurrence=${this.#goToOccurrence} @subject-sightings=${this.#onSubjectSightings}>
        <obs-map ${ref(this.mapRef)} centerX=${initialX} centerY=${initialY} zoom=${initialZ} focusedOccurrenceId=${this.focusedOccurrenceId} .focusedMark=${this.focusedMark} .focusedStretch=${this.focusedStretch} @focus-stretch=${this.#onFocusStretch} .maskArea=${this.region.area} .visibleLayers=${this.layers} @layers-change=${this.#onLayersChange}></obs-map>
        <obs-panel ${ref(this.panelRef)} @focus-stretch=${this.#onFocusStretch} ?hidden=${!!this.subject} date=${this.date} regionSlug=${this.region.slug} .lastOwnOccurrence=${this.lastOwnOccurrence}>
          <now-list .lines=${selected ? [] : this.#nowLines} .nowMs=${this.#linesAtMs}></now-list>
          <day-brief .brief=${brief} .selected=${selected}></day-brief>
          ${repeat(selected
              ? dayList(this.sightings.filter(s => selected.ids.includes(s.id)))
              : dayList(this.sightings, this.stretchDay.stretches), item => 'stretch' in item ? `${item.stretch.hydrophone}.${item.stretch.species}.${item.stretch.started_at}` : item.key, item => {
            if ('stretch' in item) {
              const focused = item.stretch === this.focusedStretch;
              return html`<stretch-card ?focused=${focused} ?short=${!focused} .stretch=${item.stretch} .day=${this.stretchDay}
                .names=${this.stretchNames}></stretch-card>`;
            }
            if (item.reports)
              return html`<segment-summary ?short=${!item.reports.some(r => r.id === this.focusedOccurrenceId)} .sightings=${item.reports} .links=${item.links} .focusedId=${this.focusedOccurrenceId}></segment-summary>`;
            const id = item.sighting.id;
            const classes = {focused: id === this.focusedOccurrenceId};
            return html`
              <obs-summary class=${classMap(classes)} id=${`summary-${id}`} ?focused=${classes.focused} ?short=${!classes.focused} .sighting=${item.sighting}></obs-summary>
            `;
          })}
        </obs-panel>
        <subject-view ${ref(this.subjectViewRef)} ?hidden=${!this.subject} .subject=${this.subject}
          back-label=${(window.history.state as {backTo?: string | null} | null)?.backTo
            ?? Temporal.PlainDate.from(this.date).toLocaleString('en-US', {weekday: 'short', month: 'short', day: 'numeric'})}></subject-view>
        <error-toast ${ref(this.errorToastRef)}></error-toast>
        <feedback-form></feedback-form>
        <terms-prompt ${ref(this.termsPromptRef)}></terms-prompt>
      </main>
    `;
  }

  doLogIn() {
    this.renderRoot.querySelector('account-menu')!.logIn((token, nonce) => {
      this.receiveIdToken(token, nonce).catch(err =>
        reportError(this, "Couldn't sign you in with Google. Please try again.", {cause: err}));
    }).catch(err => reportError(this, "Couldn't reach Google to sign in. An ad blocker may be blocking it.", {cause: err}));
  }

  /** The write API's answer to who is signed in, applied (decision 065). */
  #signedInAs(me: Me | null) {
    this.user = me ? {id: me.user_id} : undefined;
    // Before the refetch, which waits for the store's sightings when someone is signed in.
    const contributor = me ? me.contributor as Contributor : undefined;
    this.contributor = contributor;
    // Where the list comes from changes with who is signed in.
    const signIn = ++this.#ownChanges;
    this.refetchOccurrences(this.date);
    if (!contributor) {
      this.lastOwnOccurrence = null;
      return;
    }
    const now = new Date();
    fetchOwnSightings(new Date(now.getTime() - 399 * 24 * 60 * 60_000), new Date(now.getTime() + 24 * 60 * 60_000))
      .then(async own => {
        const last = own[0];
        if (!last) return null;
        return ownOccurrence(last, contributor, await fetchAnimalNames([last.entity_id]).catch(() => undefined));
      })
      // A sign-out or another sign-in since makes this answer someone else's.
      .then(occurrence => { if (signIn === this.#ownChanges) this.lastOwnOccurrence = occurrence; })
      .catch(err => reportError(this, "Couldn't find your last sighting.", {cause: err}));
  }

  async doLogOut() {
    try {
      await apiSignOut();
      this.#signedInAs(null);
    } catch (err) {
      reportError(this, "Couldn't sign you out. Please try again.", {cause: err});
    }
  }

  public async receiveIdToken(token: string, nonce: string) {
    try {
      const me = await apiSignIn(token, nonce);
      this.#signedInAs(me);
      // Asked once, as they sign in, if they haven't agreed to the terms of use (#739).
      if (!agreedToCurrent(me.contributor.terms_version)) this.termsPromptRef.value?.open();
    } catch (err) {
      reportError(this, "Couldn't sign you in with Google. Please try again.", {cause: err});
    }
  }

  protected async firstUpdated(_changedProperties: PropertyValues): Promise<void> {
    this.sightingDrafts = this.mapRef.value!.drafts;
    // Frame the active region whenever the URL does not say otherwise —
    // including the default one, with no ?r= at all.
    //
    // The viewport and the region are the same statement about what you are
    // looking at, so they should not be able to disagree. They did: the old
    // hardcoded default centre/zoom was tuned long before regions existed and
    // is wider than the Salish Sea, which nothing revealed until the mask
    // started drawing the difference. On a phone (default zoom 7, wider still)
    // that left roughly half the map shaded on first load, which reads as
    // "zoomed out and mostly disabled" rather than "here is the Salish Sea".
    //
    // An explicit x/y/z still wins, as does ?o=, which pins the map to an
    // occurrence.
    if (!hadMapPosition && !initialParams.occurrenceId)
      this.mapRef.value!.frameExtentWhenReady([...this.#region.zoomExtent]);
    if (initialParams.occurrenceId) {
      // Lit doesn't await firstUpdated's promise, so a rejection here is an
      // unhandled one. The link named a sighting; failing to reach it is worth
      // saying, because the map otherwise just sits on the default view.
      await this.hydrateFromOccurrenceId(initialParams.occurrenceId)
        .catch(err => reportError(this, "Couldn't open the sighting this link points to.", {cause: err}));
    }
  }

  /**
   * An occurrence named by `?o=` that the active region excludes.
   *
   * A permalink has to keep working whatever region the recipient lands in, so
   * this one is merged back into the region-filtered results — otherwise the
   * map centres on a point it has not drawn and the sidebar has nothing to
   * select. It stays outside the mask's clear window, which is the honest
   * picture: this sighting is real, and it is outside what you are looking at.
   *
   * Guarded on {@link focusedOccurrenceId} rather than cleared by hand, so it
   * stops applying the moment focus moves or the day changes.
   */
  #permalinkOccurrence: Occurrence | null = null;

  /** Counts sign-ins and outs and deletes, so the answer about one's last sighting doesn't outlive any of them. */
  #ownChanges = 0;

  /** Draws a day's reports, with its stretches when they came first (`stretches`); null or left out, they follow. */
  receiveOccurrences(occurrences: Occurrence[], forDate: string, forRegion: string, stretches: StretchDay | null = null) {
    // Both guards matter, and for different reasons. The date catches a day
    // change; the region catches a region change, which re-queries the SAME
    // date — so without it a slow in-flight request for the region you just
    // left can land last and repaint the map with out-of-region sightings that
    // the mask then shades over.
    if (forDate !== this.date || forRegion !== this.#region.slug)
      return;

    const merged = this.#withPinned(occurrences, forDate);

    // Another day's or region's list replaces the one on screen, with its detections: the ones
    // that came ahead of the reports, or none. A refresh of the same list keeps its own.
    const shownDay = this.#sightingsFor?.date;
    const newList = shownDay !== forDate || this.#sightingsFor!.region !== forRegion;
    this.#listFailed = false;
    this.sightings = merged;
    this.#sightingsFor = {date: forDate, region: forRegion};
    if (stretches || newList) {
      this.stretchDay = stretches ?? NO_STRETCHES;
      this.#drawStretches();
    }
    // The new day's list slides in on the drawing that shows it (salish-gnrf.4); a day left and
    // come back to before the other loaded was never replaced, so it doesn't.
    if (this.#dayMove === forDate) {
      // From the side of the day it replaces, which a quick run of presses may not have been
      // the day pressed from.
      if (newList && shownDay && shownDay !== forDate)
        this.#slideDay = Temporal.PlainDate.compare(Temporal.PlainDate.from(forDate), Temporal.PlainDate.from(shownDay)) > 0 ? 'forward' : 'back';
      this.#dayMove = null;
    }
    // While a subject is open the map shows its sightings; the day's wait for it to close.
    if (!this.subject) this.mapRef.value?.setOccurrences(merged);
    if (newList) this.#askForecasts();
  }

  /** The day in brief for the list on screen, worked out again only when what it reads has changed. */
  #briefCache: {sightings: Occurrence[], month: BriefMonth | null, date: string, region: string, brief: DayBrief} | null = null;

  /**
   * The brief of the reports on screen: the day and region they are for, which until a new day's
   * arrive is the day just left, so the brief stays with its cards (salish-gnrf.4).
   */
  #dayBrief(): DayBrief {
    const {date, region} = this.#sightingsFor ?? {date: this.date, region: this.#region.slug};
    const month = this.briefMonths.get(date.slice(0, 7)) ?? null;
    const c = this.#briefCache;
    if (c && c.sightings === this.sightings && c.month === month && c.date === date && c.region === region)
      return c.brief;
    const brief = dayBrief(this.sightings, month, date, region);
    this.#briefCache = {sightings: this.sightings, month, date, region, brief};
    return brief;
  }

  /**
   * Whether the brief can be drawn: once the reports on screen and their month's file have
   * loaded, or the file failed or was given up on (fetchOccurrences), so its lines are its day's
   * and don't move as reasons arrive.
   */
  #briefReady(): boolean {
    return !!this.#sightingsFor && this.briefMonths.has(this.#sightingsFor.date.slice(0, 7));
  }

  /** Whether the list's sightings are the current day's and region's, rather than those of the day or region just left. */
  #sightingsLoaded(): boolean {
    return this.#sightingsFor?.date === this.date && this.#sightingsFor.region === this.#region.slug;
  }

  /**
   * The line the list is narrowed to, if a key names one in the day's brief. None until the
   * day's reports have arrived: a key restored from history waits for them.
   */
  #briefSelection(): BriefLine | null {
    return this.briefKey && this.#sightingsLoaded() ? lineFor(this.#dayBrief(), this.briefKey) : null;
  }

  /**
   * The brief's month file for `date`, beside the day's occurrences: the list is right without
   * it. Kept by month, the last few, so the brief of a day still on screen keeps its reasons while
   * another month's file loads.
   */
  async #loadBrief(date: string) {
    const month = date.slice(0, 7);
    const request = (this.#briefRequests.get(month) ?? 0) + 1;
    this.#briefRequests.set(month, request);
    let data: BriefMonth | null = null;
    try {
      data = await fetchBriefMonth(date);
    } catch {
      // An addition to the day, like the stretches; without it the brief gives no reasons.
      // A refetch after a build keeps what it had rather than dropping the reasons.
      if (this.briefMonths.get(month)) return;
    }
    // An older answer is kept only where the month has no file: a newer request that failed,
    // or a wait that ran out, left it without one.
    if (request !== this.#briefRequests.get(month) && (!data || this.briefMonths.get(month))) return;
    this.#keepBriefMonth(month, data);
  }

  /** Keeps a month's file, letting go of the oldest, but never the month of the reports on screen. */
  #keepBriefMonth(month: string, data: BriefMonth | null) {
    const months = new Map(this.briefMonths);
    months.delete(month);
    months.set(month, data);
    const shown = this.#sightingsFor?.date.slice(0, 7);
    for (const old of [...months.keys()]) {
      if (months.size <= BRIEF_MONTHS_KEPT) break;
      if (old !== shown && old !== month) months.delete(old);
    }
    this.briefMonths = months;
  }

  /**
   * A line of the brief was pressed: narrow the list to its reports and frame them on the map, as
   * one step of history (`b=`). No report is selected, so the list opens at its top, under the
   * line's title and the way back, rather than scrolled to a card; one left selected from the
   * day, if not in the line, is let go in the same step.
   */
  #openBriefLine(key: string) {
    if (!this.#sightingsLoaded()) return;
    const line = lineFor(this.#dayBrief(), key);
    if (!line) return;
    // A sighting still being looked up ("Last reported") was asked for before this: it gives way.
    this.#openings++;
    const reports = this.sightings.filter(s => line.ids.includes(s.id));
    this.briefKey = line.key;
    this.focusedStretchKey = null;
    const keepFocus = !!this.focusedOccurrenceId && line.ids.includes(this.focusedOccurrenceId);
    if (!keepFocus) this.focusedOccurrenceId = null;
    setQueryParams({[BRIEF_PARAM]: line.key}, {remove: keepFocus ? [] : ['o'], state: {briefOpenedHere: true, briefStepsBack: 1}});
    this.mapRef.value?.frameReports(reports.flatMap(r =>
      typeof r.location?.lon === 'number' && typeof r.location?.lat === 'number' ? [[r.location.lon, r.location.lat] as [number, number]] : []));
    void this.updateComplete.then(() => this.#scrollBriefIntoView());
  }

  /** Scrolls the list up or down, never sideways, just far enough to show the brief (src/scroller.ts). */
  #scrollBriefIntoView() {
    const brief = this.shadowRoot?.querySelector('day-brief');
    const panel = this.panelRef.value;
    if (brief && panel) scrollWithin(panel, brief, 'nearest');
  }

  /**
   * Back to the day from a line: back in history to where the line was opened, however many
   * entries ago (selecting one of its reports adds one; setQueryParams counts them), else, for a
   * line opened from a link, the line's `b=` goes.
   */
  #closeBriefLine() {
    const state = window.history.state as {briefOpenedHere?: boolean, briefStepsBack?: number} | null;
    if (state?.briefOpenedHere) {
      window.history.go(-(state.briefStepsBack ?? 1));
      return;
    }
    this.briefKey = null;
    setQueryParams({}, {remove: [BRIEF_PARAM]});
  }

  /** Whether focusing this report only opens or closes a card of the list on screen: the same day, the same list, no subject over it. */
  #opensInPlace(occurrence: Occurrence | null): boolean {
    if (this.subject) return false;
    if (!occurrence) return true;
    if (this.briefKey && !this.#briefSelection()?.ids.includes(occurrence.id)) return false;
    return observedDate(occurrence.observed_at).toString() === this.date;
  }

  focusOccurrence(occurrence: Occurrence | null) {
    this.focusedOccurrenceId = occurrence?.id || null;
    // A sighting takes the focus from a stretch's card.
    if (occurrence) this.focusedStretchKey = null;
    // A sighting is shown in the day's list, so focusing one (a dot on the map, your last
    // sighting from the account menu) closes the subject the sidebar shows; one history entry.
    const leaving = !!occurrence && !!this.subject;
    if (leaving) this.subject = null;
    // A report outside the brief's line the list is narrowed to (a dot on the map) widens the
    // list to the day again, in the same history entry.
    const leavingBrief = !!occurrence && !!this.briefKey && !this.#briefSelection()?.ids.includes(occurrence.id);
    if (leavingBrief) this.briefKey = null;
    if (occurrence) {
      // Focusing may change the date; flag it so the date setter doesn't treat this as a
      // user day-change and clear the focus we just set.
      this.#isFocusingOccurrence = true;
      try {
        this.date = observedDate(occurrence.observed_at).toString();
      } finally {
        this.#isFocusingOccurrence = false;
      }
    }

    if (!this.#isRestoringFromHistory) {
      if (this.focusedOccurrenceId) {
        const remove = [...(leaving ? [SUBJECT_PARAM] : []), ...(leavingBrief ? [BRIEF_PARAM] : [])];
        setQueryParams({o: this.focusedOccurrenceId}, remove.length ? {remove} : {});
      } else {
        removeQueryParam('o');
      }
    }
  }

  /**
   * The current day's or region's reports failed to load. If the list on screen is another's, it
   * is emptied, its detections are the failed day's (if they have come), and the new day doesn't
   * slide in when a retry brings it.
   */
  #failList(date: string, region: string, stretches: StretchDay | null) {
    if (this.#dayMove === date) this.#dayMove = null;
    if (this.#dayTiming?.date === date) this.#endDayTiming('failed');
    if (this.#sightingsFor?.date === date && this.#sightingsFor.region === region) return;
    this.sightings = [];
    this.#sightingsFor = {date, region};
    this.#listFailed = true;
    this.stretchDay = stretches ?? NO_STRETCHES;
    this.#drawStretches();
    if (!this.subject) this.mapRef.value?.setOccurrences([]);
  }

  /** {@link fetchOccurrences} for the callers that don't wait: it reports its own failures. */
  private refetchOccurrences(date: string): void {
    void this.fetchOccurrences(date);
  }

  /**
   * The day's loading (salish-7qce): one run reads the day's reports and its stretches and draws
   * them. Every change of day or region, sign-in or out, save, delete and new build starts a run,
   * which aborts the one before, and a run draws and says nothing once it is aborted. So only the
   * newest run reaches the screen, which the hand-written request counters used to decide.
   * `@lit/task` doesn't abort a run when the element leaves the page: disconnectedCallback does.
   */
  #day = new Task<[string, Region, Viewer], void>(this, {
    autoRun: false,
    task: ([date, region, viewer], {signal}) => this.#loadDay(date, region, viewer, signal),
  });

  /**
   * How the newest run's reports went: true once drawn, false once failed, 'superseded' when a
   * newer run (or the page leaving) aborted it first. Set as a run starts.
   */
  #reports: Promise<boolean | 'superseded'> = Promise.resolve(true);

  /**
   * Loads the current day (`date` is always `this.date`: callers set the date first). Resolves
   * false when its reports failed to load (and said so), so a caller that can retry, the read-path
   * manifest watch, knows to; true once they are drawn, or once a newer run has drawn its own. It
   * doesn't wait for the stretches, which follow the reports.
   */
  async fetchOccurrences(date: string): Promise<boolean> {
    if (date !== this.#date) throw new Error(`fetchOccurrences(${date}) while the page is on ${this.#date}`);
    // Off the page, nothing would abort the run (an answer to who is signed in that comes after
    // the page left): a page put back loads its day again (connectedCallback).
    if (!this.isConnected) return true;
    void this.#day.run([date, this.#region, {user: this.user}]);
    for (;;) {
      const reports = this.#reports;
      const outcome = await reports;
      if (outcome !== 'superseded') return outcome;
      // Aborted with no run after it: the page left, and nothing failed.
      if (reports === this.#reports) return true;
    }
  }

  /** Cancels the neighbouring days' fetch while it waits for the page to be idle. */
  #cancelNeighbours: (() => void) | null = null;

  /**
   * Once a new day's list is drawn, while the page is idle, reads the days either side into
   * memory (`prefetchDay`), so a step with Previous day or Next day draws at once (salish-aa55,
   * decision 141). Not past today; not for a signed-in contributor, whose list waits for the store's
   * sightings anyway; not in a tab in the background, nor when the browser
   * asks to save data. Not on the redraw after a new build either, so an idle tab doesn't ask for
   * four more files every five minutes: after a build, a step to a neighbour checks it, as any
   * day kept from an older build is.
   */
  #fetchNeighbours(date: string, {user}: Viewer) {
    this.#cancelNeighbours?.();
    this.#cancelNeighbours = null;
    // Asked again when the page is idle: the visitor may have signed in, or hidden the tab, meanwhile.
    const wanted = (signedIn: boolean) => !signedIn && document.visibilityState !== 'hidden'
      && !(navigator as {connection?: {saveData?: boolean}}).connection?.saveData;
    if (!wanted(!!user)) return;
    const fetchThem = () => {
      this.#cancelNeighbours = null;
      if (date !== this.#date || !this.isConnected || !wanted(!!this.user)) return;
      const day = Temporal.PlainDate.from(date);
      prefetchDay(day.subtract({days: 1}).toString());
      const next = day.add({days: 1});
      if (Temporal.PlainDate.compare(next, observationToday()) <= 0) prefetchDay(next.toString());
    };
    // Safari has no requestIdleCallback.
    if (typeof requestIdleCallback === 'function') {
      const handle = requestIdleCallback(fetchThem, {timeout: NEIGHBOURS_WAIT});
      this.#cancelNeighbours = () => cancelIdleCallback(handle);
    } else {
      const handle = setTimeout(fetchThem, NEIGHBOURS_WAIT / 10);
      this.#cancelNeighbours = () => clearTimeout(handle);
    }
  }

  /** One run of {@link #day}. */
  async #loadDay(date: string, region: Region, viewer: Viewer, signal: AbortSignal): Promise<void> {
    let settle!: (outcome: boolean | 'superseded') => void;
    this.#reports = new Promise(resolve => { settle = resolve; });
    signal.addEventListener('abort', () => settle('superseded'), {once: true});
    // Every wait goes through this: once the run is aborted, whatever the wait brings, the run
    // ends there, so nothing after it is drawn or said. The run resumes a tick after the wait
    // settles, and a run started in that tick aborts this one, so each wait is checked again on
    // the line after it (`live`).
    const step = <T>(promise: Promise<T>): Promise<T> => promise.then(
      value => { signal.throwIfAborted(); return value; },
      (err: unknown) => { signal.throwIfAborted(); throw err; });
    const live = () => signal.throwIfAborted();
    try {
      // Beside the day's reports, not before them: most days have no detections, and the map and
      // the list are right without them (decision 125). Settled to a value as soon as it lands,
      // so a run aborted before waiting for it leaves no rejection unhandled.
      let stretchesIn: StretchResult | null = null;
      const stretches = this.#readStretches(date, region).then(result => stretchesIn = result);
      // The change of day this run is for, if any, and whether the page already had the month's
      // brief file when that change began: its times go on that change only, never on a later one's.
      const month = date.slice(0, 7);
      const timing = this.#dayTiming?.date === date ? this.#dayTiming : null;
      if (timing) timing.monthKept ??= this.briefMonths.has(month);
      const monthKept = timing?.monthKept ?? this.briefMonths.has(month);
      const brief = this.#loadBrief(date);

      let day: DayRead;
      try {
        day = await step(this.#readReports(date, viewer));
        live();
      } catch (err) {
        live();
        // Persist: an empty list is indistinguishable from a quiet day, so a message that times
        // out would leave the map lying about the water.
        reportError(this, "Couldn't load sightings. The list may be incomplete.", {cause: err, persist: true});
        // A new day or region that failed doesn't leave the last one's list under its name,
        // looking whole; a refresh of the list on screen that failed leaves it be.
        const early = stretchesIn ? this.#takeStretches(stretchesIn, true) : null;
        this.#failList(date, region.slug, early);
        settle(false);
        // The failed day's detections still come, under the message, and a refresh that failed
        // still draws its new ones.
        if (stretchesIn) {
          this.#drawLateStretches(early, date, region);
        } else {
          const late = await step(stretches);
          live();
          this.#drawLateStretches(this.#takeStretches(late, true), date, region);
        }
        return;
      }
      if (day.notBuiltYet)
        reportError(this, "Today's sightings from other sources arrive with the next update; those reported here are shown.", {capture: false});

      // A new month's reports wait a little for the month's brief file, so the brief comes with
      // its reports and gives its reasons from the start; one that comes later adds them when it does.
      const reportsArrived = performance.now();
      let monthWait: 'kept' | 'came_first' | 'waited' | 'ran_out';
      if (!this.briefMonths.has(month)) {
        await step(Promise.race([brief, new Promise(resolve => setTimeout(resolve, MONTH_WAIT))]));
        live();
        const ranOut = !this.briefMonths.has(month);
        monthWait = ranOut ? 'ran_out' : 'waited';
        if (ranOut) this.#keepBriefMonth(month, null);
      } else {
        // Kept from before, or its file came ahead of the reports.
        monthWait = monthKept ? 'kept' : 'came_first';
      }

      this.#fileRows = {date, rows: day.rows};
      const occurrences = this.#compose(day.rows, date, region);
      if (timing && timing === this.#dayTiming) {
        timing.span.setAttribute('day.reports_ms', Math.round(reportsArrived - timing.started));
        timing.span.setAttribute('day.month_wait', monthWait);
      }
      // Detections that came ahead of their reports come in with them.
      const early = stretchesIn ? this.#takeStretches(stretchesIn) : null;
      // A day whose reports failed before and come now is new to the visitor too.
      const newList = this.#listFailed || this.#sightingsFor?.date !== date || this.#sightingsFor.region !== region.slug;
      this.receiveOccurrences(occurrences, date, region.slug, early);
      settle(true);
      if (newList) this.#fetchNeighbours(date, viewer);
      if (!stretchesIn) {
        const late = await step(stretches);
        live();
        this.#drawLateStretches(this.#takeStretches(late), date, region);
      }
    } catch (err) {
      if (signal.aborted) throw signal.reason;
      // What is left after the reads' own failures: the code that reads the answer failing on
      // it, which would otherwise leave the list silently frozen on the previous day.
      reportError(this, "Couldn't refresh sightings. The list may be out of date.", {cause: err, persist: true});
      settle(false);
    }
  }

  /**
   * The day's reports as their file has them (decision 056), and a request for the store's
   * sightings of the day, which are laid over them as they are drawn (`#compose`, decision
   * 158). A signed-in tab waits for that answer, so that what its contributor has just saved,
   * changed or deleted is right on the first drawing (decision 055); a signed-out tab draws
   * the file at once, and the answer redraws the list if it differs. Draws and says nothing:
   * the run does.
   */
  async #readReports(date: string, {user}: Viewer): Promise<DayRead> {
    // Between Pacific midnight and the first build of the new day, the day has no file yet.
    // What has been reported here is in the store, so the file side reads as empty for now and
    // a notice says the rest is on its way. Not a failure of ours, so Sentry doesn't hear it
    // (salish-xv35.22). With no answer from the store either, there is nothing to show, and
    // the day fails to load.
    let notBuiltYet: NotBuiltYet | null = null;
    // The whole day: the region's groups are taken after the overlay (`shownDay`).
    const fileSide = fetchDayOccurrences<DayRow>(date, null).catch((err: unknown) => {
      if (!(err instanceof NotBuiltYet)) throw err;
      notBuiltYet = err;
      return [] as DayRow[];
    });
    const storeSide = this.#askStore(date);
    const rows = await fileSide;
    if (user || notBuiltYet) await storeSide;
    if (notBuiltYet && this.#storeDay.on(date) === null) throw notBuiltYet;
    return {rows, notBuiltYet: notBuiltYet !== null};
  }

  /** The day's stretches in the region, with names for their species; never rejects. */
  async #readStretches(date: string, region: Region): Promise<StretchResult> {
    try {
      const day = stretchesWithin(await fetchDayStretches(date), region.area);
      const entities = new Set([...Object.keys(day.species), ...Object.values(day.species)]);
      const names = day.stretches.length ? await fetchAnimalNames([...entities]).catch(() => undefined) : undefined;
      return {day, names};
    } catch (error) {
      return {error};
    }
  }

  /**
   * The stretches a run read, ready to draw, or null when they failed (which is said). When the
   * day's reports failed too, the message says both and stays, so the lasting one about the
   * reports isn't replaced by one that times out.
   */
  #takeStretches(result: StretchResult, reportsFailed = false): StretchDay | null {
    if ('error' in result) {
      if (reportsFailed)
        reportError(this, "Couldn't load sightings or what the hydrophones heard. The list may be incomplete.", {cause: result.error, persist: true});
      else
        reportError(this, "Couldn't load what the hydrophones heard. The map may be missing it.", {cause: result.error});
      return null;
    }
    // Added to, not replaced: a day whose names failed to load must not name its species by
    // another day's gaps, and what was known stays right.
    if (result.names) this.stretchNames = new Map([...this.stretchNames, ...result.names]);
    return result.day;
  }

  /** Stretches that came after their day's reports (or after they failed), drawn on the list they belong to. */
  #drawLateStretches(day: StretchDay | null, date: string, region: Region) {
    if (!day || this.#sightingsFor?.date !== date || this.#sightingsFor.region !== region.slug) return;
    try {
      this.stretchDay = day;
      this.#drawStretches();
    } catch (err) {
      // The reports are drawn already: this is the stretches' failure, not the list's.
      reportError(this, "Couldn't load what the hydrophones heard. The map may be missing it.", {cause: err});
    }
  }

  #drawStretches() {
    // The day of the reports on screen, which the stretches are for.
    this.mapRef.value?.setStretches(this.subject ? NO_STRETCHES : this.stretchDay, this.stretchNames, this.#sightingsFor?.date ?? this.date);
  }

  /** A hydrophone's mark, or its icon, was pressed: open the latest stretch's card, which the list scrolls to. In the page only: no address, no history entry. */
  #onFocusStretch = (evt: Event) => {
    const {hydrophone, species, started_at} = (evt as CustomEvent<Stretch>).detail;
    if (this.subject || this.briefKey) { this.#focusStretch(hydrophone, species, started_at); return; }
    animateCards(this, () => this.#focusStretch(hydrophone, species, started_at));
  };

  #focusStretch(hydrophone: string, species: string, started_at: string) {
    this.focusedOccurrenceId = null;
    // A stretch is not in a brief's line, so the list widens to the day again.
    this.briefKey = null;
    // The sighting's `o=` and the line's `b=` go, but not as a step of history: the entry is replaced.
    const params = new URLSearchParams(window.location.search);
    if (params.has('o') || params.has(BRIEF_PARAM)) setQueryParams({}, {remove: ['o', BRIEF_PARAM], replace: true});
    this.focusedStretchKey = {hydrophone, species, started_at};
  }

  /**
   * Open the app on the sighting a `?o=` link names: fetch it, move the day and
   * the map to it, and focus it. It runs before the first occurrence fetch so
   * that fetch is the first response that has to carry the sighting — the
   * active region may well exclude it, which is what {@link #permalinkOccurrence}
   * is for.
   *
   * Rejects when the lookup fails. Resolves `missing`, having done nothing, when
   * the id names no sighting we have, and `opened` once it has moved to the sighting.
   *
   * The lookup and the day's fetch can take seconds. It resolves `moved-on`, and
   * leaves the screen alone, if in the meantime the visitor has picked another day
   * or sighting, another link has started opening, or the page has been taken off
   * the document (SALISHSEA-IO-51: Lit then empties the map's reference, and there
   * is no map to move). The caller says nothing then: nothing went wrong.
   */
  private async hydrateFromOccurrenceId(id: string): Promise<'opened' | 'missing' | 'moved-on'> {
    // What the screen showed when this started, and which opening this is. Only the
    // newest opening acts, so an older one finishing first can't cancel it.
    const opening = ++this.#openings;
    let focused = this.focusedOccurrenceId;
    let day = this.#date;
    const stillWanted = () => opening === this.#openings && this.isConnected
      && this.focusedOccurrenceId === focused && this.#date === day;
    // From the read-path files: the id index says which day, and the day's file has
    // the sighting (decision 056). An error throws; an id we don't have resolves to null.
    let occurrence = await findOccurrence<Occurrence>(id);
    // A native sighting no file holds yet — saved since the last build, and shared at
    // once — is in the store, which the API answers for anyone (salish-9uu.5). Only a
    // bare uuid is asked about: an upstream id carries its source (`maplify:…`) and
    // comes with the build or not at all.
    if (!occurrence && !id.includes(':'))
      occurrence = await fetchPublicSighting(id);
    if (!stillWanted()) return 'moved-on';
    if (!occurrence) return 'missing'; // not found — silent fallback per decisions

    const date = observedDate(occurrence.observed_at).toString();
    // Set before fetching: the fetch's own response is the first one that has
    // to carry this occurrence, since the region may well exclude it.
    this.#permalinkOccurrence = {
      ...occurrence,
      observed_at_ms: Date.parse(occurrence.observed_at),
    };
    // The occurrence's own id, set before the fetch: an old-form Maplify link (decision 112)
    // found it under another id, and receiveOccurrences merges the pinned row only when
    // its id is the focused one.
    this.focusedOccurrenceId = focused = occurrence.id;
    // Another day's brief has none of this day's lines: let go of one now, before that day's
    // reports arrive and it is judged against them, which would take it out of the entry
    // still on screen. The caller writes the new entry without it.
    if (date !== this.#date) {
      this.briefKey = null;
      // Another day than the one a change was loading: that change is over.
      this.#endDayTiming('superseded');
    }
    // Bypass the date setter to avoid writing ?d= to history
    this.#date = day = date;
    await this.fetchOccurrences(date);
    // The day's fetch, like the lookup, leaves time to move on.
    const map = this.mapRef.value;
    if (!map || !stillWanted()) return 'moved-on';

    // Center map on occurrence location
    const {lon, lat} = occurrence.location as {lon: number; lat: number};
    const coord = fromLonLat([lon, lat]);
    map.setView(coord[0]!, coord[1]!, 12, {skipEvent: true});
    // The link is rewritten to the current form so that one shared again carries it.
    if (occurrence.id !== id && new URLSearchParams(window.location.search).get('o') === id)
      setQueryParams({o: occurrence.id}, {replace: true});
    return 'opened';
  }
}

/** Write the page's URL; exported for its tests. */
/** The current history entry's index, where the browser has the Navigation API; null elsewhere. */
function currentEntryIndex(): number | null {
  const index = (globalThis as {navigation?: {currentEntry?: {index?: number} | null}}).navigation?.currentEntry?.index;
  return typeof index === 'number' && index >= 0 ? index : null;
}

export function setQueryParams(params: {[k: string]: string}, options: {replace?: boolean, remove?: string[], state?: object} = {}) {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
    for (const k of options.remove ?? []) {
      url.searchParams.delete(k);
    }
    // An entry's state says where the sidebar's Back goes, for two things that can be open at
    // once: a subject, and a line of the day in brief (decision 138). Each is that given here
    // if the call names any of its fields; otherwise, while the thing opened here stays open
    // (deselecting a sighting, say), it is carried on, a new entry one step further from where
    // it was opened, so its Back still lands there.
    const current = (window.history.state ?? {}) as Record<string, unknown>;
    const given = options.state as Record<string, unknown> | undefined;
    const step = options.replace ? 0 : 1;
    const part = (keys: readonly string[], opened: string, steps: string, param: string): Record<string, unknown> => {
      const pick = (from: Record<string, unknown>) => Object.fromEntries(keys.filter(k => k in from).map(k => [k, from[k]]));
      if (given && keys.some(k => k in given)) return pick(given);
      if (!current[opened] || !url.searchParams.has(param)) return {};
      return {...pick(current), [steps]: ((current[steps] as number | undefined) ?? 1) + step};
    };
    const state = {
      ...part(['subjectOpenedHere', 'stepsBack', 'backTo'], 'subjectOpenedHere', 'stepsBack', SUBJECT_PARAM),
      ...part(['briefOpenedHere', 'briefStepsBack'], 'briefOpenedHere', 'briefStepsBack', BRIEF_PARAM),
    };
    if (options.replace) {
      // Replacing keeps the entry's own state unless given another: a map move rewrites
      // the URL, and must not forget that the subject on screen was opened here.
      window.history.replaceState(given ? state : window.history.state ?? {}, '', readableSubject(url));
    } else {
      window.history.pushState(state, '', readableSubject(url));
    }
}

function removeQueryParam(key: string) {
    setQueryParams({}, {remove: [key]});
}


declare global {
  interface HTMLElementTagNameMap {
    "salish-sea": SalishSea;
  }
}
