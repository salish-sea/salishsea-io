/**
 * The Facebook posts tab of the review (/review?view=posts, decision 152, bd salish-i1a.3.35):
 * every post someone has sent, by day, with a link to it on Facebook, when it was last sent and by
 * whom, and whether to send it again. It shows the posts' titles and none of their comments.
 */

import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { Temporal } from 'temporal-polyfill/implementation';

import { observationToday } from './constants.ts';
import { formatDate } from './date-format.ts';
import { listPosts, SEND_STATE_WORDS, toSendAgain, type ListedDays, type ListedPost } from './facebook-post-list.ts';
import { linkStyles } from './icons.ts';
import { changedWhen } from './review-decision.ts';
import { ApiError, fetchPostList } from './write-api.ts';

const COLUMNS = 5;
const REFRESH_MS = 5 * 60_000;
const inWords = (date: string) => formatDate(Temporal.PlainDate.from(date), {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});

@customElement('review-posts')
export class ReviewPosts extends LitElement {
  static styles = [linkStyles, css`
    :host { display: block; flex: 1; min-height: 0; overflow: auto; }
    .counts, .problem, .none { margin: 0; padding: 8px 16px; }
    .counts { color: var(--color-text-secondary); font-size: var(--fs-body2); }
    .problem { background: var(--color-warning-tint); border-left: 4px solid var(--color-warning-border); }
    table { border-collapse: separate; border-spacing: 0; font-size: var(--fs-body2); max-width: 64rem; width: 100%; }
    th {
      background: var(--color-surface-subtle);
      border-bottom: 1px solid var(--color-border);
      box-sizing: border-box;
      color: var(--color-text-secondary);
      font-size: var(--fs-caption);
      font-weight: 400;
      height: 32px;
      padding: 4px 8px;
      position: sticky;
      text-align: left;
      top: 0;
      z-index: 2;
    }
    td { border-bottom: 1px solid var(--color-border); overflow-wrap: break-word; padding: 0 8px; }
    th:first-child, td:first-child { padding-left: 16px; }
    .number { font-family: var(--font-mono); font-size: var(--fs-mono); text-align: right; }
    th.number { font-family: inherit; font-size: var(--fs-caption); font-weight: 400; }
    .time { font-family: var(--font-mono); font-size: var(--fs-mono); white-space: nowrap; }
    tr.day th {
      background: var(--color-surface);
      color: var(--color-text);
      font-size: var(--fs-body2);
      height: 52px;
      padding-bottom: 0;
      padding-top: 8px;
      top: 32px;
      /* Over the links' new-tab marks. */
      z-index: 1;
    }
    td a, tr.day a { align-items: center; display: inline-flex; min-height: 44px; }
    td a::after { flex-shrink: 0; }
    .quiet { color: var(--color-text-secondary); }
    td.quiet { height: 44px; }
    .again { font-weight: 400; }
  `];

  /** The signed-in curator's contributor number, whose own sends are "you". */
  @property({attribute: false}) me: number | null = null;
  @state() private days: ListedDays[] | null = null;
  @state() private problem: string | null = null;
  /** The latest load: an earlier one's answer that comes after it is dropped. */
  private loading = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  override connectedCallback() {
    super.connectedCallback();
    document.addEventListener('visibilitychange', this.onVisible);
    // A list left open past midnight has posts to send that it hadn't before.
    this.timer = setInterval(this.onVisible, REFRESH_MS);
    void this.load();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('visibilitychange', this.onVisible);
    clearInterval(this.timer);
  }

  // A curator sends a post in another tab and comes back to see it here.
  private onVisible = () => { if (!document.hidden) void this.load(); };

  private async load() {
    const loading = ++this.loading;
    try {
      const posts = await fetchPostList();
      if (loading !== this.loading) return;
      this.days = listPosts(posts);
      this.problem = null;
    } catch (error) {
      if (loading !== this.loading) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        this.days = null;
        this.problem = 'You are signed out, or your account is no longer a curator’s. Reload the page.';
      } else this.problem = 'We couldn’t read the list of posts. Reload the page to try again.';
    }
  }

  override render() {
    const posts = this.days?.flatMap(d => d.kind === 'day' ? d.posts : []) ?? [];
    return html`
      ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}
      ${!this.days ? this.problem ? nothing : html`<p class="counts">Reading…</p>` : html`
        <p class="counts">${posts.length} ${posts.length === 1 ? 'post' : 'posts'} sent · ${posts.filter(toSendAgain).length} to send again.
          A post that nobody has sent with the <a href="/bookmarklet">Send to SalishSea button</a> isn’t listed.</p>
        ${posts.length ? html`<table>
          <thead><tr><th>Post</th><th class="number">Comments</th><th>Last sent (Washington time)</th><th>By</th><th>Status</th></tr></thead>
          ${this.days.map(d => this.renderDay(d))}
        </table>` : nothing}`}`;
  }

  private renderDay(day: ListedDays) {
    if (day.kind === 'none') return html`<tbody>
      <tr class="day"><th colspan=${COLUMNS} scope="rowgroup">${day.from === day.to ? inWords(day.to) : `${inWords(day.from)} to ${inWords(day.to)}`}</th></tr>
      <tr><td class="quiet" colspan=${COLUMNS}>No posts sent</td></tr>
    </tbody>`;
    return html`<tbody>
      <tr class="day"><th colspan=${COLUMNS} scope="rowgroup"><a href=${`/review?${new URLSearchParams({d: day.date})}`}>${inWords(day.date)}</a></th></tr>
      ${day.posts.map(p => this.renderPost(p))}
      ${day.missing.map(n => html`<tr class="missing"><td class="quiet" colspan=${COLUMNS}>No post for group ${n}. It may not have been sent.</td></tr>`)}
    </tbody>`;
  }

  private renderPost(post: ListedPost) {
    return html`<tr class="post">
      <td><a href=${post.url} target="_blank" rel="noopener noreferrer">${post.label}</a></td>
      <td class="number">${post.comments}</td>
      <td class="time">${changedWhen(post.lastSentAt, observationToday().toString())}</td>
      <td class=${post.sentBy ? '' : 'quiet'}>${post.sentBy ? post.sentBy.id === this.me ? 'you' : post.sentBy.name : 'not recorded'}</td>
      <td class=${toSendAgain(post) ? 'again' : 'quiet'}>${SEND_STATE_WORDS[post.state]}</td>
    </tr>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'review-posts': ReviewPosts,
  }
}
