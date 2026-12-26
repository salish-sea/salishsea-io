/**
 * /review?d=YYYY-MM-DD (decision 152): a day's Facebook reports, read here in the browser and
 * grouped by the post they came from, beside the day's published reports, on a table and a map.
 * For curators only, and read-only.
 *
 * What members wrote stays in this page: it loads no error reporting (no Sentry, as on the
 * bookmarklet's page), writes none of it to storage or the console, and puts only the day in its
 * address.
 */

import { css, html, LitElement, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { createRef, ref } from 'lit/directives/ref.js';
import { Temporal } from 'temporal-polyfill/implementation';

import { observationToday } from './constants.ts';
import { formatDate } from './date-format.ts';
import type { Finder } from './facebook-reports.ts';
import { loadFinderListsInBrowser } from './finder-lists-browser.ts';
import { drawGoogleButton } from './google-signin.ts';
import { linkStyles } from './icons.ts';
import { placeFinder, type FinderPlace } from './place-finder.ts';
import { fetchAnimalNames, fetchDayOccurrences, fetchManifest, NotBuiltYet } from './read-path.ts';
import { buildReviewDay, rowIds, type ReviewDay } from './review-day.ts';
import { REPORT_ENTITIES } from './review-occurrence.ts';
import './review-map.ts';
import './review-table.ts';
import { renderSiteNav, siteNavStyles } from './site-nav.ts';
import './site-search.ts';
import type { Occurrence } from './types.ts';
import { ApiError, fetchMe, fetchReviewPosts, signIn, type Me } from './write-api.ts';

export const POLL_MS = 30_000;

/** The day `?d=` names, or today in Washington. */
export function dayOf(search: string): string {
  const d = new URLSearchParams(search).get('d');
  if (d) {
    try {
      return Temporal.PlainDate.from(d, {overflow: 'reject'}).toString();
    } catch {
      // Not a date: today.
    }
  }
  return observationToday().toString();
}

type Lists = {finder: Finder, places: FinderPlace[]};
let lists: Promise<Lists> | null = null;
/** The place finder and its lists, fetched once; a failure is asked again. */
const finderLists = () => lists ??= loadFinderListsInBrowser().then(
  ([places, abbreviations, routes]) => ({finder: placeFinder(places, abbreviations, routes), places}),
  error => { lists = null; throw error; });

async function loadDay(date: string): Promise<ReviewDay> {
  const posts = await fetchReviewPosts(date);
  // Reading the manifest has a kept day file from an older build checked.
  await fetchManifest();
  const [others, names, {finder, places}] = await Promise.all([
    fetchDayOccurrences<Occurrence>(date, null).catch(error => {
      if (error instanceof NotBuiltYet) return [];
      throw error;
    }),
    fetchAnimalNames(REPORT_ENTITIES).catch(() => new Map()),
    finderLists(),
  ]);
  return buildReviewDay({date, posts, others: others.map(o => ({...o, observed_at_ms: Date.parse(o.observed_at)})), finder, places, names});
}

@customElement('review-page')
export class ReviewPage extends LitElement {
  static styles = [siteNavStyles, linkStyles, css`
    :host { display: flex; flex-direction: column; height: 100dvh; }
    header {
      align-items: center;
      border-bottom: 1px solid var(--color-border);
      display: flex;
      flex-wrap: wrap;
      gap: 0 16px;
      padding: 0 16px;
    }
    header nav.site-nav { flex: 1 0 100%; margin: 0 0 0 -10px; }
    h1 { font-size: var(--fs-h6); font-weight: 700; margin: 0; }
    input[type=date] {
      border: 1px solid var(--color-border-field);
      border-radius: 4px;
      font: inherit;
      font-size: var(--fs-body2);
      margin-bottom: 8px;
      min-height: 44px;
      padding: 0 8px;
    }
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
  `];

  /** Undefined until the API says; null when signed out. */
  @state() private me: Me | null | undefined;
  @state() private date = dayOf(window.location.search);
  @state() private shown: ReviewDay | null = null;
  /** A newer reading of the day, with other rows than the shown one, waiting for a press. */
  @state() private pending: ReviewDay | null = null;
  @state() private problem: string | null = null;
  @state() private selected: string | null = null;
  @state() private hover: string | null = null;

  private table = createRef<HTMLElementTagNameMap['review-table']>();
  private map = createRef<HTMLElementTagNameMap['review-map']>();
  private timer: ReturnType<typeof setInterval> | undefined;
  /** The date a load is under way for, so a poll doesn't start a second. */
  private loading: string | null = null;

  override connectedCallback() {
    super.connectedCallback();
    window.addEventListener('popstate', this.onPopState);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.onVisible);
    this.timer = setInterval(() => this.poll(), POLL_MS);
    this.identify();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('popstate', this.onPopState);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVisible);
    clearInterval(this.timer);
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
    try {
      const day = await loadDay(date);
      if (date !== this.date) return;
      this.problem = null;
      const shown = this.shown;
      if (!shown || shown.date !== date || rowIds(shown).join('\n') === rowIds(day).join('\n')) {
        this.shown = day;
        this.pending = null;
      } else this.pending = day;
    } catch (error) {
      if (date !== this.date) return;
      // Say what to do, never what was in the answer: it may hold what members wrote.
      if (error instanceof ApiError && error.status === 401) {
        this.me = null;
        this.shown = this.pending = null;
      } else if (error instanceof ApiError && error.status === 403 && this.me) {
        this.me = {...this.me, contributor: {...this.me.contributor, curator: false}};
        this.shown = this.pending = null;
      } else this.problem = 'We couldn’t read this day. We will try again shortly.';
    } finally {
      if (this.loading === date) this.loading = null;
    }
  }

  private poll() {
    if (!document.hidden && this.me?.contributor.curator) this.load();
  }

  private onVisible = () => this.poll();

  private onPopState = () => this.show(dayOf(window.location.search));

  private show(date: string) {
    if (date === this.date) return;
    this.date = date;
    this.shown = this.pending = null;
    this.selected = this.hover = null;
    this.problem = null;
    if (this.me?.contributor.curator) this.load();
  }

  private chooseDate(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    if (!value) return;
    const url = new URL(window.location.href);
    url.searchParams.set('d', value);
    window.history.pushState(null, '', url);
    this.show(dayOf(url.search));
  }

  private takePending() {
    this.shown = this.pending;
    this.pending = null;
  }

  private async select(id: string | null) {
    this.selected = id;
    if (!id) return;
    await this.updateComplete;
    await this.table.value?.updateComplete;
    this.table.value?.reveal(id);
  }

  /** j and k: the next and previous report in the table's order. */
  private onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !this.shown) return;
    const typing = event.composedPath()[0];
    if (typing instanceof HTMLElement && typing.matches('input, textarea, select, [contenteditable]')) return;
    if (event.key === 'Escape') { this.selected = null; return; }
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
        this.me = await signIn(credential, nonce);
      } catch {
        this.problem = 'Signing in failed. Reload the page to try again.';
        return;
      }
      if (this.me.contributor.curator) await this.load();
    }).catch(() => { this.problem = 'Google’s sign-in button couldn’t load. A content blocker may be stopping it.'; });
  }

  private words(body: unknown) {
    return html`<main>${renderSiteNav(null)}<h1>Review of a day</h1>${body}
      ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}</main>`;
  }

  override render() {
    if (this.me === undefined) return this.words(nothing);
    if (this.me === null) return this.words(html`<p>This page is for curators, who check a day’s reports.</p><div ${ref(e => this.drawButton(e))}></div>`);
    if (!this.me.contributor.curator) return this.words(html`<p>This page is for curators, and your account isn’t one.</p>`);
    const day = this.shown;
    const title = formatDate(Temporal.PlainDate.from(this.date), {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
    const rows = day?.groups.flatMap(g => g.rows) ?? [];
    const fresh = this.pending && day ? rowIds(this.pending).filter(id => !rowIds(day).includes(id)).length : 0;
    return html`
      <header>
        ${renderSiteNav(null)}
        <h1>${title}</h1>
        <input type="date" aria-label="Day" .value=${this.date} @change=${this.chooseDate}>
        <p class="counts">${day ? `${rows.filter(r => r.facebook).length} from Facebook · ${rows.filter(r => !r.facebook).length} published` : 'Reading…'}</p>
      </header>
      ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}
      ${this.pending ? html`<button type="button" class="bar" @click=${this.takePending}>
        ${fresh ? `${fresh} new ${fresh === 1 ? 'report' : 'reports'}` : 'The day has changed'}: show</button>` : nothing}
      ${day && !rows.length ? html`<p class="none">No reports for this day.</p>` : nothing}
      <div class="split"
          @review-select=${(e: CustomEvent<string | null>) => this.select(e.detail)}
          @review-hover=${(e: CustomEvent<string | null>) => { this.hover = e.detail; }}
          @review-fit=${(e: CustomEvent<string>) => this.map.value?.fit(day?.groups.find(g => g.id === e.detail)?.rows ?? [])}>
        <review-table ${ref(this.table)} .day=${day} .selected=${this.selected} .hover=${this.hover}></review-table>
        <review-map ${ref(this.map)} .day=${day} .selected=${this.selected} .hover=${this.hover}></review-map>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'review-page': ReviewPage,
  }
}
