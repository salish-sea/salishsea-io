/**
 * /review?d=YYYY-MM-DD&r=<report> (decision 152): a day's Facebook reports, read here in the browser and
 * grouped by the post they came from, beside the day's published reports, on a table and a map.
 * For curators only, and read-only.
 *
 * What members wrote stays in this page: it loads no error reporting (no Sentry, as on the
 * bookmarklet's page), records no search typed on it, writes none of it to storage or the console,
 * puts only the day and the selected report's opaque name (`addressId`) in its address, and reloads after a sign-in so that Google's sign-in script
 * is never in the page beside it.
 */

import { css, html, LitElement, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { createRef, ref } from 'lit/directives/ref.js';
import { Temporal } from 'temporal-polyfill/implementation';

import { EARLIEST_OBSERVATION_DATE, observationToday } from './constants.ts';
import { formatDate } from './date-format.ts';
import type { Finder } from './facebook-reports.ts';
import { fetchRelease, release } from './release.ts';
import { recordNoSearches } from './search-log.ts';
import { loadFinderListsInBrowser } from './finder-lists-browser.ts';
import { drawGoogleButton } from './google-signin.ts';
import { linkStyles } from './icons.ts';
import { placeFinder, type FinderPlace } from './place-finder.ts';
import { fetchAnimalNames, fetchDayOccurrences, fetchManifest, NotBuiltYet } from './read-path.ts';
import { addressId, buildReviewDay, entitiesOf, mergePosts, readPosts, rowIds, type ReviewDay } from './review-day.ts';
import './review-map.ts';
import './review-table.ts';
import { renderSiteNav, siteNavStyles } from './site-nav.ts';
import './site-search.ts';
import type { Occurrence } from './types.ts';
import { ApiError, fetchMe, fetchReviewPosts, signIn, type Me } from './write-api.ts';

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

/** The report `?r=` names, or null. */
const reportOf = (search: string) => new URLSearchParams(search).get('r');

type Lists = {finder: Finder, places: FinderPlace[]};
let lists: Promise<Lists> | null = null;
/** The place finder and its lists, fetched once; a failure is asked again. */
const finderLists = () => lists ??= loadFinderListsInBrowser().then(
  ([places, abbreviations, routes]) => ({finder: placeFinder(places, abbreviations, routes), places}),
  error => { lists = null; throw error; });

async function loadDay(date: string): Promise<ReviewDay> {
  // The API answers by the day a line or comment was first sent, so what happened late on a day
  // and was sent after midnight is in the next day's answer.
  const next = Temporal.PlainDate.from(date).add({days: 1});
  const days = Temporal.PlainDate.compare(next, observationToday()) > 0 ? [date] : [date, next.toString()];
  const posts = mergePosts(...await Promise.all(days.map(fetchReviewPosts)));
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
  // Without the names no report would have a species, and the groups would fall apart: fail instead.
  const names = await fetchAnimalNames(entitiesOf(reads));
  return buildReviewDay({date, reads, others: others.map(o => ({...o, observed_at_ms: Date.parse(o.observed_at)})), places, names});
}

@customElement('review-page')
export class ReviewPage extends LitElement {
  static styles = [siteNavStyles, linkStyles, css`
    :host { display: flex; flex-direction: column; height: 100dvh; }
    /* One baseline for the day's title, the date, the guide's button and the counts: the space
       under them is the header's, since a margin on one of them would lift it off the line. */
    header {
      align-items: baseline;
      border-bottom: 1px solid var(--color-border);
      display: flex;
      flex-wrap: wrap;
      gap: 0 16px;
      padding: 0 16px 8px;
    }
    header nav.site-nav { flex: 1 0 100%; margin: 0 0 0 -10px; }
    h1 { font-size: var(--fs-h6); font-weight: 700; margin: 0; }
    input[type=date] {
      border: 1px solid var(--color-border-field);
      border-radius: 4px;
      font: inherit;
      font-size: var(--fs-body2);
      min-height: 44px;
      padding: 0 8px;
    }
    .guide { position: relative; }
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
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      box-shadow: var(--shadow-popover);
      box-sizing: border-box;
      font-size: var(--fs-body2);
      left: 0;
      max-height: calc(100dvh - 10rem);
      overflow-y: auto;
      padding: 8px 16px 16px;
      position: absolute;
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
    .problem { background: var(--color-warning-tint); border-left: 4px solid var(--color-warning-border); margin: 0; padding: 8px 16px; }
    .none { margin: 0; padding: 16px; }
    .split { display: grid; flex: 1; grid-template-columns: minmax(0, 62fr) minmax(0, 38fr); min-height: 0; }
    review-table { border-right: 1px solid var(--color-border); }
    @media (max-width: 60rem) {
      .split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 3fr) minmax(0, 2fr); }
    }
    main { box-sizing: border-box; margin: 0 auto; max-width: 42rem; padding: 16px; width: 100%; }
    main nav.site-nav { margin-bottom: 16px; }
    /* On a narrow screen the button can sit anywhere in its row, so hang the guide from the header. */
    @media (max-width: 60rem) {
      header { position: relative; }
      .guide { position: static; }
      .guide [role=dialog] { left: 16px; }
    }
  `];

  /** Undefined until the API says; null when signed out. */
  @state() private me: Me | null | undefined;
  @state() private date = dayOf(window.location.search);
  @state() private shown: ReviewDay | null = null;
  /** A newer reading of the day, with other rows than the shown one, waiting for a press. */
  @state() private pending: ReviewDay | null = null;
  @state() private problem: string | null = null;
  @state() private selected: string | null = null;
  /** Whether “How this page works” is open. */
  @state() private guideOpen = false;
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
    if (this.me?.contributor.curator) await this.load();
  }

  private async load() {
    const date = this.date;
    if (this.loading === date) return;
    this.loading = date;
    const load = ++this.loads;
    try {
      const day = await loadDay(date);
      if (load !== this.loads || date !== this.date) return;
      this.problem = null;
      const shown = this.shown;
      if (!shown || shown.date !== date || rowIds(shown).join('\n') === rowIds(day).join('\n')) {
        this.showReading(day);
        this.pending = null;
      } else this.pending = day;
    } catch (error) {
      if (load !== this.loads || date !== this.date) return;
      // Say what to do, never what was in the answer: it may hold what members wrote.
      if (error instanceof ApiError && error.status === 401) {
        this.me = null;
        this.shown = this.pending = null;
      } else if (error instanceof ApiError && error.status === 403 && this.me) {
        this.me = {...this.me, contributor: {...this.me.contributor, curator: false}};
        this.shown = this.pending = null;
      } else this.problem = 'We couldn’t read this day. We will try again shortly.';
    } finally {
      if (load === this.loads) this.loading = null;
    }
  }

  private poll() {
    if (document.hidden) return;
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

  private onPopState = () => this.show(dayOf(window.location.search));

  private show(date: string) {
    if (date === this.date) return;
    this.date = date;
    this.wanted = reportOf(window.location.search);
    this.shown = this.pending = null;
    this.selected = null;
    this.guideOpen = false;
    this.problem = null;
    if (this.me?.contributor.curator) this.load();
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
    if (this.pending) this.showReading(this.pending);
    this.pending = null;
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

  /** The curator's choice of a report, or of none. */
  private select(id: string | null) {
    this.wanted = null;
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

  /** Esc closes the guide, or else clears the selection; j and k: the next and previous report. */
  private onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape' && this.guideOpen) { this.closeGuide(); return; }
    if (!this.shown) return;
    const typing = event.composedPath()[0];
    if (typing instanceof HTMLElement && typing.matches('input, textarea, select, [contenteditable]')) return;
    if (event.key === 'Escape') { this.select(null); return; }
    if (event.key !== 'j' && event.key !== 'k') return;
    const ids = rowIds(this.shown);
    const at = this.selected ? ids.indexOf(this.selected) : -1;
    const next = ids[Math.min(ids.length - 1, Math.max(0, at + (event.key === 'j' ? 1 : -1)))];
    if (next) this.select(next);
  };

  private drawButton(parent: Element | undefined) {
    if (!parent || parent.childElementCount) return;
    drawGoogleButton(parent as HTMLElement, async (credential, nonce) => {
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

  private renderGuide() {
    return html`<div class="guide" ${ref(this.guide)}>
      <button type="button" aria-haspopup="dialog" aria-expanded=${this.guideOpen} ${ref(this.guideButton)}
          @click=${() => this.guideOpen ? this.closeGuide() : this.openGuide()}>How this page works</button>
      ${this.guideOpen ? html`<div role="dialog" aria-labelledby="guide-title" tabindex="-1" ${ref(this.guidePanel)}>
        <div class="guide-head">
          <h2 id="guide-title">How this page works</h2>
          <button type="button" @click=${this.closeGuide}>Close</button>
        </div>
        <p>A day’s reports from the Orca Network Facebook group, as the site reads them, grouped by post, beside the reports already published.</p>
        <p>For now you can only read: nothing can be approved or corrected.</p>
        <h3>Reading a row</h3>
        <dl>
          <dt>Time</dt><dd>and where it came from</dd>
          <dt>From</dt><dd>the source, and who reported</dd>
          <dt>Report</dt><dd>the text, places found underlined</dd>
          <dt>Read as</dt><dd>what the site understood</dd>
          <dt>Place</dt><dd>and its role, such as where the animals were</dd>
          <dt>Since the one before</dt><dd>measured in a straight line; the map’s Key explains the colours</dd>
        </dl>
        <p>What a post leaves out is folded under it.</p>
        <h3>Selecting a report</h3>
        <p>Click it, or press <kbd>j</kbd> (next) or <kbd>k</kbd> (previous); <kbd>Esc</kbd> clears. The map marks its point, area and other places, and thickens the line from the one before.</p>
        <h3>Sharing and new reports</h3>
        <p>The address names the day and selected report: reload it, or send it to another curator. New reports wait behind a “new reports” bar, so nothing moves while you read.</p>
      </div>` : nothing}
    </div>`;
  }

  private words(body: unknown) {
    return html`<main>${renderSiteNav(null)}<h1>Review of a day</h1>${body}
      ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}</main>`;
  }

  override render() {
    if (this.me === undefined) return this.words(nothing);
    if (this.me === null) return this.words(html`<p>Sign in to see the day’s reports. They are for curators only.</p><div ${ref(e => this.drawButton(e))}></div>`);
    if (!this.me.contributor.curator) return this.words(html`<p>This page is for curators, and your account isn’t one.</p>`);
    const day = this.shown;
    const title = formatDate(Temporal.PlainDate.from(this.date), {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
    const rows = day?.groups.flatMap(g => g.rows) ?? [];
    const otherDay = day?.groups.reduce((n, g) => n + g.otherDay.length, 0) ?? 0;
    const fresh = this.pending && day ? rowIds(this.pending).filter(id => !rowIds(day).includes(id)).length : 0;
    return html`
      <header>
        ${renderSiteNav(null)}
        <h1>${title}</h1>
        <input type="date" aria-label="Day" .value=${this.date} min=${EARLIEST_OBSERVATION_DATE.toString()} max=${observationToday().toString()}
            @change=${this.onDateChange} @blur=${this.onDateDone} @keydown=${this.onDateDone}>
        ${this.renderGuide()}
        <p class="counts">${day ? `${rows.filter(r => r.facebook).length} from Facebook · ${rows.filter(r => !r.facebook).length} published${otherDay ? ` · ${otherDay} of another day` : ''}` : 'Reading…'}</p>
      </header>
      ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}
      ${this.outdated ? html`<button type="button" class="bar" @click=${this.reload}>The page has been updated: reload</button>` : nothing}
      ${this.pending ? html`<button type="button" class="bar" @click=${this.takePending}>
        ${fresh ? `${fresh} new ${fresh === 1 ? 'report' : 'reports'}` : 'The day has changed'}: show</button>` : nothing}
      ${day && !rows.length ? html`<p class="none">No reports for this day.</p>` : nothing}
      <div class="split"
          @review-select=${(e: CustomEvent<string | null>) => this.select(e.detail)}
          @review-fit=${(e: CustomEvent<string>) => this.map.value?.fit(day?.groups.find(g => g.id === e.detail)?.rows ?? [])}>
        <review-table ${ref(this.table)} .day=${day} .selected=${this.selected}></review-table>
        <review-map ${ref(this.map)} .day=${day} .selected=${this.selected}></review-map>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'review-page': ReviewPage,
  }
}
