/**
 * The review page's table (decisions 152 and 159): one row per report, grouped, newest first, with
 * a line down its left edge joining each group's reports in the colour of the speed they imply,
 * and at its end what each post holds that is in no group.
 */

import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';

import { observationToday, observedZoneName } from './constants.ts';
import { linkStyles } from './icons.ts';
import { isBout } from './review-correction.ts';
import { AREAS_M, cannotApprove, changedSince, changedWhen, decidedOn, needsReason, readDifferently, readingPlace, REASONS, standing, STATUS_WORDS, type Change,
  type Decision, type Reading, type Reason } from './review-decision.ts';
import { addressId, BY_HAND, hopText, isOwn, NONE, OWN_GROUP_LABEL, ROUGH_TIME, samePoint, SPEED_STEPS, type Guess, type Hop, type Mark,
  type PlaceView, type PostFold, type ReviewDay, type ReviewGroup, type ReviewRow } from './review-day.ts';
import { STAFF_PLACED_M } from './reading-margins.ts';
import { readAnimals, reportEntity } from './review-occurrence.ts';
import { clockText, excerpt, fieldTime, marked, onTrack, parseTime, sharedZone, timeOn, trackLines, type TrackCell } from './review-text.ts';

const metres = (km: number) => Math.round(km * 1000);
const kilometres = (m: number) => `${m / 1000} km`;

/** As many reports of a group as the API takes in a move (api/review-store.ts). */
const MOST_NAMED = 500;

const SPEED_WORDS = ['', 'up to twice their usual speed', 'up to three times their usual speed', 'beyond what the join rule allows'];

/** What a report listed in a group only as likely says of why. */
const GUESS_WORDS: Record<Guess, string> = {
  time: 'in this group by when it was posted',
  thread: 'in this group by its thread',
  post: 'in this group by its post and time',
};

/** The reports of a group that say what the group is: not those only likely of it, nor one moved away, nor `row` itself. */
const membersBeside = (group: ReviewGroup | undefined, row: ReviewRow): ReviewRow[] =>
  !group || group.id === NONE ? [] : group.rows.filter(r => r.id !== row.id && !r.guess && !r.movingTo);

/** Whether focus is leaving a field's group: from its input to its box or “Put it back” is not. */
const leaves = (e: FocusEvent) =>
  !(e.relatedTarget instanceof Node && (e.currentTarget as HTMLElement).contains(e.relatedTarget));

@customElement('review-table')
export class ReviewTable extends LitElement {
  static styles = [linkStyles, css`
    :host { display: block; min-height: 0; overflow: auto; }
    table { border-collapse: separate; border-spacing: 0; font-size: var(--fs-body2); width: 100%; }
    th {
      background: var(--color-surface-subtle);
      border-bottom: 1px solid var(--color-border);
      box-sizing: border-box;
      color: var(--color-text-secondary);
      font-size: var(--fs-caption);
      font-weight: 400;
      height: 32px;
      padding: 4px;
      position: sticky;
      text-align: left;
      top: 0;
      white-space: nowrap;
      z-index: 3;
    }
    td { border-bottom: 1px solid var(--color-border); overflow-wrap: break-word; padding: 8px 4px; vertical-align: top; }
    tr.row { cursor: pointer; }
    tr.row:hover td { background: var(--color-surface-subtle); }
    tr.row.selected td { background: var(--color-primary-tint); }
    /* The group's heading stays under the column headings while its rows scroll past. */
    tr.group td {
      background: var(--color-surface);
      padding: 0 8px;
      position: sticky;
      top: 32px;
      z-index: 2;
    }
    tr.group button {
      background: none;
      border: 0;
      color: var(--color-text);
      cursor: pointer;
      font: inherit;
      font-weight: 400;
      min-height: 44px;
      padding: 0;
      text-align: left;
    }
    .swatch { border-radius: 50%; display: inline-block; height: 12px; margin-right: 8px; width: 12px; }
    .sub { color: var(--color-text-secondary); display: block; font-size: var(--fs-caption); font-weight: 400; }
    .group .sub { display: inline; margin-left: 8px; }
    td.track { min-width: 24px; padding: 0; position: relative; width: 24px; }
    .up, .down { left: 10px; position: absolute; width: 0; }
    .up { height: 16px; top: 0; }
    .down { bottom: -1px; top: 16px; }
    .node { border: 2px solid; border-radius: 50%; box-sizing: border-box; height: 12px; left: 6px; position: absolute; top: 12px; width: 12px; }
    .time { font-family: var(--font-mono); font-size: var(--fs-mono); white-space: nowrap; }
    td.from { min-width: 5.5rem; }
    td.report { min-width: 12rem; }
    td.read { max-width: 10rem; min-width: 6rem; }
    td.place { max-width: 12rem; min-width: 9.5rem; }
    td.since { min-width: 7rem; }
    .needs-reason { color: var(--color-error); }
    /* The selected report's corrections, each under its label with room for what it holds. */
    .edit { align-items: flex-start; display: flex; flex-wrap: wrap; gap: 8px 24px; margin-bottom: 8px; }
    .field { display: flex; flex-direction: column; gap: 4px; max-width: 100%; }
    .field > .label { font-size: var(--fs-caption); font-weight: 400; margin-top: 8px; }
    .field .line { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; }
    .edit select, .edit button, .edit input:not([type=checkbox]) {
      background: var(--color-surface);
      border: 1px solid var(--color-border-field);
      border-radius: 4px;
      box-sizing: border-box;
      color: var(--color-text);
      cursor: pointer;
      font: inherit;
      max-width: 100%;
      min-height: 44px;
      padding: 0 8px;
    }
    .edit button:disabled { color: var(--color-text-secondary); cursor: default; }
    .edit input:not([type=checkbox]) { cursor: text; }
    .edit input.time-field { width: 8rem; }
    .edit input.animals-field { width: 18rem; }
    .edit select { min-width: 16rem; }
    .edit select.area { min-width: 0; }
    .edit label.about { align-items: center; cursor: pointer; display: flex; gap: 4px; margin: 0; min-height: 44px; }
    .edit button[aria-pressed="true"] { background: var(--color-primary-tint); border-color: var(--color-primary); color: var(--color-primary); }
    /* Unset: it asks to be chosen. */
    .edit select.unset { border: 2px solid var(--color-error); }
    .name { font-weight: 400; }
    mark { background: var(--color-warning-tint); border-bottom: 2px solid var(--color-warning-border); color: inherit; }
    mark.other { background: var(--color-surface-subtle); border-bottom: 2px dotted var(--color-border-field); }
    .said { border-left: 2px solid var(--color-border); color: var(--color-text-secondary); display: block; margin-top: 4px; padding-left: 8px; }
    .far { color: var(--color-error); font-weight: 400; }
    ol { margin: 4px 0 0; padding-left: 20px; }
    tr.left-out td { color: var(--color-text-secondary); padding: 0 8px 0 32px; }
    td.decision { min-width: 6rem; max-width: 9rem; }
    .state-approved { color: var(--color-primary); font-weight: 400; }
    .state-withheld, .state-not_sighting, .state-gone { color: var(--color-text-secondary); font-weight: 400; }
    tr.controls td { background: var(--color-primary-tint); padding: 0 8px 8px 32px; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .buttons button {
      background: var(--color-surface);
      border: 1px solid var(--color-border-field);
      border-radius: 4px;
      color: var(--color-text);
      cursor: pointer;
      font: inherit;
      min-height: 44px;
      padding: 0 16px;
    }
    .buttons button:disabled { color: var(--color-text-secondary); cursor: default; }
    .buttons kbd { color: var(--color-text-secondary); font-family: var(--font-mono); font-size: var(--fs-mono); margin-left: 8px; }
    .controls p { margin: 8px 0 0; }
    .controls .message { color: var(--color-error); }
    .controls label { display: block; margin-top: 8px; }
    .controls textarea {
      background: var(--color-surface);
      color: var(--color-text);
      border: 1px solid var(--color-border-field);
      border-radius: 4px;
      box-sizing: border-box;
      display: block;
      font: inherit;
      max-width: 32rem;
      min-height: 44px;
      padding: 8px;
      resize: vertical;
      width: 100%;
    }
    summary { cursor: pointer; line-height: 44px; min-height: 44px; }
    tr.folds td { line-height: 44px; }
    .left-out ul { list-style: none; margin: 0; padding: 0 0 8px; }
    .left-out li { padding: 4px 0; }
    .thread { padding-top: 8px; }
    .thread > .label { font-size: var(--fs-caption); font-weight: 400; }
    .thread ul { list-style: none; margin: 4px 0 0; max-width: 44rem; padding: 0; }
    .thread li { border-left: 2px solid var(--color-border); padding: 4px 8px; }
    .thread li.reply { margin-left: 24px; }
    .thread li.here { background: var(--color-surface); border-left: 4px solid var(--color-primary); }
    .thread button { background: none; border: 0; color: var(--color-primary); cursor: pointer; font: inherit; text-decoration: underline; }
    /* A 44px target (rule 12) that makes no row or heading taller. */
    td.from a, .left-out td > a, .thread a, .thread button { display: inline-block; margin: -12px -4px; padding: 12px 4px; }
  `];

  @property({attribute: false}) day: ReviewDay | null = null;
  @property({attribute: false}) selected: string | null = null;
  @property({attribute: false}) records: ReadonlyMap<string, Decision> = new Map();
  @property({attribute: false}) sending: ReadonlyMap<string, Change> = new Map();
  @property({attribute: false}) messages: ReadonlyMap<string, string> = new Map();
  /** The signed-in curator's contributor id. */
  @property({attribute: false}) me: number | null = null;
  /** While only the waiting reports are shown, the rows to list; null for all. */
  @property({attribute: false}) listed: ReadonlySet<string> | null = null;
  /** The report whose “Move it on the map” is pressed. */
  @property({attribute: false}) arming: string | null = null;
  /** Moves not saved, by row id. */
  @property({attribute: false}) held: ReadonlyMap<string, {conflicting: boolean, reason: boolean, approved: boolean}> = new Map();
  /** What was decided about published reports that have since left the day. */
  @property({attribute: false}) unpublished: readonly Decision[] = [];
  /** Notes typed and not yet saved, by row id. */
  private drafts = new Map<string, string>();
  /** The note each row last sent and hasn't had answered. */
  private submitted = new Map<string, string>();
  /** Rows whose note was answered with something else than what was sent. */
  private unsaved = new Set<string>();

  /** The fields, as "row:field", whose typed value was refused and not saved. */
  private refused = new Set<string>();

  /** The clock changes among the day's times, so each names its own. */
  private namedTimes = false;

  /** Scrolls a report's row into view, below the two headings that stay at the top. */
  reveal(id: string) {
    const row = [...this.renderRoot.querySelectorAll<HTMLTableRowElement>('tr.row')].find(r => r.dataset['id'] === id);
    if (!row) return;
    const top = row.getBoundingClientRect().top - this.getBoundingClientRect().top;
    if (top < 80 || top + row.offsetHeight > this.clientHeight) this.scrollTop += top - this.clientHeight / 3;
  }

  private emit(name: 'review-select' | 'review-fit' | 'review-decide' | 'review-undo' | 'review-arm' | 'review-keep' | 'review-say'
    | 'review-area', detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, {detail, bubbles: true, composed: true}));
  }

  override render() {
    const day = this.day;
    if (!day) return nothing;
    const times = new Map(day.groups.flatMap(g => g.rows.map(r => [r.id, r.at] as const)));
    const all = day.groups.flatMap(g => g.rows.flatMap(r => r.at === null ? [] : r.until === null ? [r.at] : [r.at, r.until]));
    const zone = all.length ? sharedZone(all) : observedZoneName(`${day.date}T20:00:00Z`);
    this.namedTimes = zone === null;
    return html`<table>
      <thead><tr>
        <th aria-label="Track"></th><th>${zone ? `Time (${zone})` : 'Time'}</th><th>Decision</th><th>From</th><th>Report</th><th>Read as</th><th>Place</th><th>Since the one before</th>
      </tr></thead>
      ${repeat(day.groups, g => g.id, group => this.renderGroup(group, day.hops, times))}
      ${this.listed ? nothing : html`${this.renderFolds(day.posts)}${this.renderUnpublished()}`}
    </table>`;
  }

  /** What each post holds that is listed in no group, folded: lines and comments, other days' reports, and decisions on what is no longer a report. */
  private renderFolds(posts: readonly PostFold[]) {
    const folds = posts.map(post => ({post, gone: [...this.records].filter(([id, d]) => d.post_id === post.id && !post.reportIds.includes(id))}))
      .filter(({post, gone}) => post.leftOut.length || post.otherDay.length || gone.length);
    if (!folds.length) return nothing;
    return html`<tbody>
      <tr class="group folds"><td colspan="8">Left out of the groups, by post</td></tr>
      ${folds.map(({post, gone}) => html`<tr class="left-out"><td colspan="8">
        <a href=${post.url} target="_blank" rel="noopener noreferrer" title="Open this post on Facebook">${post.label}</a>
        ${gone.length ? this.renderNoLongerReports(post, gone) : nothing}
        ${post.otherDay.length ? html`<details>
          <summary>${post.otherDay.length} ${post.otherDay.length === 1 ? 'report' : 'reports'} of another day</summary>
          <ul>${post.otherDay.map(r => html`<li>${r.author ? html`<span class="name">${r.author}</span>: ` : nothing}${r.text}</li>`)}</ul>
        </details>` : nothing}
        ${post.leftOut.length ? html`<details>
          <summary>${post.leftOut.length} ${post.leftOut.length === 1 ? 'line or comment' : 'lines and comments'} left out</summary>
          <ul>${post.leftOut.map(l => html`<li><span class="name">${l.kind}</span>${l.author ? html` · ${l.author}` : nothing}: ${l.text}</li>`)}</ul>
        </details>` : nothing}
      </td></tr>`)}
    </tbody>`;
  }

  /** What was decided about published reports that their sources have since taken down, or moved to another day (decision 160). */
  private renderUnpublished() {
    const gone = this.unpublished;
    if (!gone.length) return nothing;
    const was = ({said, corrections: {time}}: Decision) => {
      const at = time?.at ?? said?.time?.at;
      return [at !== undefined && clockText(at, null, this.namedTimes), said?.places[0]?.name].filter(x => !!x).join(' · ');
    };
    return html`<tbody>
      <tr class="group folds"><td colspan="8">Decided on, and no longer published on this day</td></tr>
      <tr class="left-out unpublished"><td colspan="8"><details>
        <summary>${gone.length} ${gone.length === 1 ? 'report' : 'reports'}</summary>
        <ul>${gone.map(d => html`<li><span class="name">${d.published_id}</span> · ${was(d)} · changed by ${this.whoWhen(d)}
          ${d.note ? html`<span class="sub">Note: ${d.note}</span>` : nothing}</li>`)}</ul>
      </details></td></tr>
    </tbody>`;
  }

  private renderGroup(group: ReviewGroup, hops: ReadonlyMap<string, Hop>, times: ReadonlyMap<string, number | null>) {
    const lines = trackLines(group.rows, hops);
    const rows = this.listed ? group.rows.filter(r => this.listed!.has(r.id)) : group.rows;
    if (this.listed && !rows.length) return nothing;
    const count = `${group.rows.length} ${group.rows.length === 1 ? 'report' : 'reports'}`;
    return html`<tbody>
      <tr class="group"><td colspan="8">
        <button type="button" @click=${() => this.emit('review-fit', group.id)}>
          <span class="swatch" style="background:${group.colour}"></span>${group.label}<span class="sub">${count}</span>
        </button>
      </td></tr>
      ${repeat(rows, row => row.id, row => html`${this.renderRow(row, group, hops.get(row.id), lines.get(row.id)!, times)}
        ${row.id === this.selected ? this.renderControls(row) : nothing}`)}
    </tbody>`;
  }

  private renderRow(row: ReviewRow, group: ReviewGroup, hop: Hop | undefined, cell: TrackCell, times: ReadonlyMap<string, number | null>) {
    const selected = row.id === this.selected;
    const line = (cls: 'up' | 'down', step: TrackCell['up']) => step === undefined ? nothing
      : html`<span class=${cls} style="border-left:4px ${step === 3 ? 'dashed' : 'solid'} ${step === null ? 'var(--color-border-strong)' : SPEED_STEPS[step].colour}"></span>`;
    // A press on the row's link, or Enter on it, follows the link and selects nothing.
    const toggle = (e: Event) => { if (!(e.target as Element).closest('a')) this.emit('review-select', selected ? null : row.id); };
    return html`<tr class="row ${selected ? 'selected' : ''}" data-id=${row.id} tabindex="0" aria-selected=${selected}
        @click=${toggle}
        @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') toggle(e); }}>
      <td class="track">${line('up', cell.up)}${line('down', cell.down)}${onTrack(row)
        ? html`<span class="node" style="border-color:${group.colour};background:${row.facebook ? group.colour : 'var(--color-surface)'}"></span>` : nothing}</td>
      <td class="when"><span class="time">${row.at === null ? 'no time'
          : `${row.timeFrom === ROUGH_TIME || row.corrections.time?.about ? '~' : ''}${clockText(row.at, row.until, this.namedTimes)}`}</span>
        ${row.timeFrom ? html`<span class="sub">${row.timeFrom}</span>` : nothing}
        ${this.renderWasTime(row)}</td>
      <td class="decision">${this.renderDecision(row)}</td>
      <td class="from">${row.url ? html`<a href=${row.url} target="_blank" rel="noopener noreferrer"
          title=${row.facebookReport?.report.row === 'line' ? 'Open its post on Facebook' : 'Open this comment on Facebook'}>${row.source}</a>` : row.source}<span class="sub">${row.observer ?? (row.facebook ? 'in the post' : '')}</span>${row.post
          ? html`<span class="sub">on <a href=${row.post.url} target="_blank" rel="noopener noreferrer" title="Open its post on Facebook">${row.post.label}</a></span>` : nothing}</td>
      <td class="report">${this.renderText(row.text, row.marks)}
        ${row.answers && !selected ? html`<span class="said">In answer to ${row.answers.author}: ${excerpt(row.answers.text)}</span>` : nothing}
        ${(selected ? [] : row.replies).map(r => html`<span class="said"><span class="name">${r.author}</span>: ${excerpt(r.text)}</span>`)}</td>
      <td class="read">${row.read.join(' · ') || html`<span class="sub">nothing read</span>`}
        ${row.corrections.animals ? html`<span class="sub corrected">corrected · was ${row.was?.animals?.join(' · ') || 'nothing read'}</span>` : nothing}
        ${this.renderMoved(row)}</td>
      <td class="place">${this.renderPlace(row, selected)}${row.guess ? html`<span class="sub guess">${GUESS_WORDS[row.guess]}</span>` : nothing}</td>
      <td class="since">${hop ? this.renderHop(hop, times) : nothing}</td>
    </tr>`;
  }

  private renderWasTime({was, corrections}: ReviewRow) {
    const read = was?.at;
    if (!corrections.time || !read) return nothing;
    return html`<span class="sub was">was ${read.rough ? ROUGH_TIME : read.at === null ? 'no time' : clockText(read.at, read.until, this.namedTimes)}</span>`;
  }

  /** That a curator moved the report to the group it is listed in, or to another. */
  private renderMoved(row: ReviewRow) {
    // The latest change may be another's note, so it doesn't say who moved it.
    const by = this.records.get(row.id)?.moved_by;
    return html`${row.movedFrom ? html`<span class="sub moved-from">moved from ${row.movedFrom}</span>` : nothing}
      ${row.movingTo && !row.moveLost && !this.sending.has(row.id)
        ? html`<span class="sub moving-to">moved to ${row.movingTo.label}${by ? ` by ${by.id === this.me ? 'you' : by.name}` : nothing}</span>` : nothing}
      ${row.moveLost ? html`<span class="sub moving-to">the reports it was moved to have since gone or changed group${row.movingTo
        ? `, so it goes back to “${row.movingTo.label}”` : nothing}</span>` : nothing}`;
  }

  /** Says why a field's value was not saved, or takes that back once the field is read again. */
  private refuse(row: ReviewRow, field: 'time' | 'animals', text: string | null) {
    const key = `${row.id}:${field}`;
    if (text) this.refused.add(key);
    else if (!this.refused.delete(key)) return;
    this.emit('review-say', {id: row.id, text});
  }

  private putBack(row: ReviewRow, field: 'time' | 'animals' | 'group') {
    return row.corrections[field] ? html`<button type="button" data-act="put-back-${field}" ?disabled=${!!this.sending.get(row.id)?.status}
        @click=${() => this.emit('review-decide', {id: row.id, change: {[field]: null}})}>Put it back</button>` : nothing;
  }

  /**
   * Saves what the time field and its box now say, if it differs from what shows: asked when
   * they are left or Enter is pressed.
   */
  private correctTime(row: ReviewRow, from: Element) {
    const fields = from.closest('.field')!;
    const text = fields.querySelector<HTMLInputElement>('input.time-field')!.value.trim();
    const about = fields.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked;
    this.refuse(row, 'time', null);
    if (!text) return;
    const typed = parseTime(text);
    if (!typed) return this.refuse(row, 'time', `“${text}” isn’t read as a time. Write it as 13:05, or 1:05 pm.`);
    const shown = row.at === null ? '' : fieldTime(row.at);
    if (typed === shown && about === (row.corrections.time?.about ?? false)) return;
    const at = typed === shown ? Math.floor(row.at!) : timeOn(this.day!.date, typed);
    if (at === null) return this.refuse(row, 'time', 'That time didn’t happen on this day: the clocks went forward.');
    if (at > Date.now() / 1000) return this.refuse(row, 'time', 'That time hasn’t come yet.');
    // The time the report's own words, its observer or its source gave is no correction of them.
    const read = row.facebookReport?.report.time, source = row.was?.at ?? row;
    const time = !row.facebookReport ? source : read && read.from !== 'posted' ? read : null;
    const asRead = !about && !!time && time.at !== null && time.until === null && fieldTime(time.at) === typed;
    if (asRead && !row.corrections.time) return;
    this.emit('review-decide', {id: row.id, change: {time: asRead ? null : {at, about}}});
  }

  // The fields stay enabled while a change saves: a field disabled with the focus in it can report
  // that it was left, and the change would be made twice. A further change waits its turn.
  private renderTimeField(row: ReviewRow) {
    const left = (e: FocusEvent) => { if (leaves(e)) this.correctTime(row, e.currentTarget as HTMLElement); };
    return html`<div class="field" data-field="time" @focusout=${left}>
      <span class="label">Time</span>
      <span class="line">
        <input type="text" class="time-field" aria-label="Time of the sighting" placeholder="13:05" autocomplete="off"
            .value=${row.at === null ? '' : fieldTime(row.at)}
            @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') this.correctTime(row, e.target as Element); }}>
        <label class="about"><input type="checkbox" .checked=${live(row.corrections.time?.about ?? false)}
            @change=${(e: Event) => this.correctTime(row, e.target as Element)}> about</label>
        ${this.putBack(row, 'time')}
      </span></div>`;
  }

  private correctAnimals(row: ReviewRow, field: HTMLInputElement) {
    const typed = field.value.trim(), had = row.corrections.animals;
    this.refuse(row, 'animals', null);
    if (typed === (had?.text ?? '')) return;
    if (!typed) {
      this.emit('review-decide', {id: row.id, change: {animals: null}});
      return;
    }
    const {facebookReport: read, occurrence} = row;
    const animals = readAnimals(typed, read ? reportEntity(read.report, read.title) : occurrence!.taxon.entity_id);
    if (!animals) return this.refuse(row, 'animals', `No animal is read in “${typed}”. Try a code, a pod or a kind of whale.`);
    this.emit('review-decide', {id: row.id, change: {animals}});
  }

  /**
   * Moves a report to a group, by the reports that say what that group is, and away from those it
   * was listed with (159).
   */
  private moveGroup(row: ReviewRow, value: string) {
    const groups = this.day!.groups, from = groups.find(g => g.rows.includes(row)), to = groups.find(g => g.id === value);
    const names = (rows: ReviewRow[]) => rows.map(addressId).slice(0, MOST_NAMED);
    this.emit('review-decide', {id: row.id, change: {group: {
      with: names(membersBeside(to, row)), not_with: to === from ? [] : names(membersBeside(from, row)),
    }}});
  }

  private renderAnimalsField(row: ReviewRow) {
    const left = (e: FocusEvent) => {
      if (leaves(e)) this.correctAnimals(row, (e.currentTarget as HTMLElement).querySelector('input')!);
    };
    return html`<div class="field" data-field="animals" @focusout=${left}>
      <span class="label">Animals</span>
      <span class="line">
        <input type="text" class="animals-field" aria-label="Animals" maxlength="200" placeholder="e.g. T137s, J pod" autocomplete="off"
            .value=${row.corrections.animals?.text ?? ''}
            @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') this.correctAnimals(row, e.target as HTMLInputElement); }}>
        ${this.putBack(row, 'animals')}
      </span></div>`;
  }

  /** " · 13:05–15:20", which tells apart two groups with one heading. */
  private hoursOf(group: ReviewGroup): string {
    const times = group.rows.flatMap(r => r.at === null || r.movingTo ? [] : [r.at]);
    if (!times.length) return '';
    const [first, last] = [Math.min(...times), Math.max(...times)];
    return ` · ${clockText(first, last === first ? null : last, this.namedTimes)}`;
  }

  private renderGroupMenu(row: ReviewRow) {
    const busy = !!this.sending.get(row.id)?.status;
    const groups = this.day!.groups, listed = groups.find(g => g.rows.includes(row))!;
    const target = row.movingTo?.id ?? listed.id;
    // Its group is only likely, or it has none: nothing is chosen, so that the likely one can be,
    // if it holds a report to say this one is with.
    const unsure = !row.movingTo && (row.guess || target === NONE);
    const offered = groups.filter(g => membersBeside(g, row).length || (!unsure && g.id === target && !isOwn(g.id)));
    const current = unsure ? '' : offered.some(g => g.id === target) ? target : 'alone';
    return html`<div class="field" data-field="group">
      <span class="label">Group</span>
      <span class="line">
        <select class="group-menu" aria-label="Group" ?disabled=${busy} .value=${live(current)}
            @change=${(e: Event) => this.moveGroup(row, (e.target as HTMLSelectElement).value)}>
          ${unsure ? html`<option value="" disabled ?selected=${current === ''}>${row.guess ? `Likely ${listed.label}` : 'Choose its group'}</option>` : nothing}
          ${repeat(offered, g => g.id, g => html`<option value=${g.id} ?selected=${g.id === current}>${g.label}${this.hoursOf(g)}</option>`)}
          <option value="alone" ?selected=${current === 'alone'}>${OWN_GROUP_LABEL}</option>
        </select>
        ${this.putBack(row, 'group')}
      </span></div>`;
  }

  /** Who made a record's latest change, and when; for an approval, who approved it. */
  private whoWhen(d: Decision) {
    const {by, at} = d.status === 'approved' && d.approved ? d.approved : {by: d.changed_by, at: d.changed_at};
    return `${by.id === this.me ? 'you' : by.name}, ${changedWhen(at, observationToday().toString())}`;
  }

  private renderDecision(row: ReviewRow) {
    const d = this.records.get(row.id);
    const pending = this.sending.get(row.id);
    // A published report is not waiting for anyone: it says only what has been decided of it.
    if (!row.facebook && !pending && !decidedOn(d) && !this.held.has(row.id)) return nothing;
    const state = standing(d), since = decidedOn(d) ? changedSince(row, d) : [];
    const word = !pending ? row.facebook ? STATUS_WORDS[state] : 'published' : pending.undo ? 'undoing…' : pending.status ? `saving: ${STATUS_WORDS[pending.status]}`
      : pending.place !== undefined ? 'saving place…' : pending.time !== undefined ? 'saving time…'
      : pending.animals !== undefined ? 'saving animals…' : pending.group !== undefined ? 'saving group…' : 'saving note…';
    return html`<span class="state-${state}">${word}</span>
      <span class="sub">${d ? this.whoWhen(d) : nothing}</span>
      ${this.held.has(row.id) ? html`<span class="sub needs-reason">your move isn’t saved</span>` : nothing}
      ${d?.status === 'approved' && d.stale ? html`<span class="sub changed">${this.changedWords(row, d).own
        ? 'the observer edited it since it was approved' : 'what it rests on was edited since it was approved'}</span>` : nothing}
      ${!pending && readDifferently(row, d) ? html`<span class="sub changed">read differently since approved</span>` : nothing}
      ${!pending && since.length ? html`<span class="sub changed">its source has since changed its ${new Intl.ListFormat('en').format(since)}</span>` : nothing}
      ${d?.note ? html`<span class="sub" title=${d.note}>has a note</span>` : nothing}`;
  }

  /** The approved wordings the report no longer rests on, and whether its own is one. */
  private changedWords(row: ReviewRow, d: Decision) {
    const now = row.facebookReport!.report.restsOn;
    const old = d.approval!.wordings.filter(w => !now.some(n => n.kind === w.kind && n.id === w.id && n.text === w.text));
    const {key} = row.facebookReport!.report;
    return {old, own: old.some(w => w.kind === 'comment' && w.id === key)};
  }

  private approvedAs({time, place, animals, heading}: Reading) {
    return [time && clockText(time.at, time.until, this.namedTimes), place?.byHand ? BY_HAND : place?.name, ...animals.filter(a => !a.startsWith('SSA:')), heading]
      .filter(x => !!x).join(' · ');
  }

  private submitNote(id: string, value: string) {
    const note = value.trim();
    // Against what was last sent, not what is saved: typing it back before the answer is a change too.
    if (note === (this.submitted.get(id) ?? this.records.get(id)?.note ?? '')) return;
    this.submitted.set(id, note);
    this.unsaved.delete(id);
    this.emit('review-decide', {id, change: {note: note || null}});
  }

  /** Once a row's save is answered: the draft is done with if it was saved, and kept, and said so, if not. */
  private settleNote(id: string, saved: string) {
    if (this.sending.has(id)) return;
    const sent = this.submitted.get(id);
    if (sent !== undefined) {
      this.submitted.delete(id);
      if (sent !== saved) this.unsaved.add(id);
    }
    if (this.drafts.get(id)?.trim() === saved) {
      this.drafts.delete(id);
      this.unsaved.delete(id);
    }
  }

  /** The report's thread as it is on Facebook, each other report in it linked to its row and saying its group. */
  private renderThread(row: ReviewRow) {
    const entries = row.thread ?? [], post = row.post!;
    const groups = new Map(this.day!.groups.flatMap(g => g.rows.map(r => [r.id, g] as const)));
    const words = row.facebookReport!.report.row === 'line' ? 'A line of the post'
      : entries.length > 1 ? 'Its thread on Facebook, under' : 'A comment with no replies, under';
    const where = (id: string) => {
      const group = groups.get(id)!;
      return group === groups.get(row.id) ? 'a report in this group' : group.id === NONE ? 'a report not in a group yet' : `a report in ${group.label}`;
    };
    return html`<div class="thread">
      <span class="label">${words} <a href=${post.url} target="_blank" rel="noopener noreferrer">${post.label}</a></span>
      ${entries.length > 1 ? html`<ul>${entries.map(e => html`<li class="${e.reply ? 'reply' : ''} ${e.id === row.id ? 'here' : ''}">
          <span class="sub">${[
            e.author && html`<span class="name">${e.author}</span>`,
            e.at !== null && `posted ${e.rough ? '~' : ''}${clockText(e.at, null, this.namedTimes)}`,
            e.id === row.id ? 'this report' : groups.has(e.id)
              && html`<button type="button" aria-label=${[where(e.id), e.author && `by ${e.author}`, e.at !== null && `posted ${clockText(e.at, null, this.namedTimes)}`].filter(Boolean).join(', ')}
                  @click=${() => this.emit('review-select', e.id)}>${where(e.id)}</button>`,
          ].filter(part => !!part).map((part, i) => html`${i ? ' · ' : ''}${part}`)}</span>
          ${e.text || html`<span class="sub">no words</span>`}</li>`)}</ul>` : nothing}
    </div>`;
  }

  private renderControls(row: ReviewRow) {
    const d = this.records.get(row.id);
    const state = standing(d);
    const busy = !!this.sending.get(row.id)?.status;
    const changed = readDifferently(row, d);
    const no = row.facebook ? cannotApprove(row) : null;
    const message = this.messages.get(row.id);
    this.settleNote(row.id, d?.note ?? '');
    const button = (status: 'approved' | 'withheld' | 'not_sighting' | 'waiting', label: string, key: string, disabled: boolean) =>
      html`<button type="button" data-act=${status} ?disabled=${disabled || busy}
          @click=${() => this.emit('review-decide', {id: row.id, change: {status}})}>${label}${key ? html`<kbd>${key}</kbd>` : nothing}</button>`;
    return html`<tr class="controls"><td colspan="8">
      ${row.facebook ? this.renderThread(row)
        : html`<p>This report is already published. What you change here doesn’t change the map yet.</p>`}
      <div class="edit">${isBout(row.id) ? nothing : this.renderTimeField(row)}${this.renderAnimalsField(row)}${this.renderGroupMenu(row)}${
        isBout(row.id) ? nothing : this.renderCorrecting(row)}</div>
      <div class="buttons">
        ${!row.facebook ? nothing : html`${button('approved', 'Approve', 'a', !!no || (state === 'approved' && !changed))}
        ${button('withheld', 'Withhold', 'w', state === 'withheld')}
        ${button('not_sighting', 'Not a sighting', 'x', state === 'not_sighting')}
        ${button('waiting', 'Back to waiting', '', (d?.status ?? 'waiting') === 'waiting')}`}
        ${d?.can_undo || this.held.has(row.id) ? html`<button type="button" data-act="undo" ?disabled=${this.sending.has(row.id)}
            @click=${() => this.emit('review-undo', row.id)}>Undo<kbd>u</kbd></button>` : nothing}
      </div>
      ${no ? html`<p class="why">${no}</p>` : nothing}
      ${message && message !== no ? html`<p class="message" role="alert">${message}</p>` : nothing}
      ${d?.status === 'approved' && d.stale ? this.changedWords(row, d).old.map(w => html`<p class="approved-words">
        Approved wording: ${w.text === null ? 'a comment since deleted' : html`<span class="said">${w.text}</span>`}</p>`) : nothing}
      ${changed ? html`<p class="approved-words">Approved as: ${this.approvedAs(d!.approval!.reading)}</p>` : nothing}
      ${this.unsaved.has(row.id) ? html`<p class="message unsaved" role="alert">Your note isn’t saved.${
        d?.note ? html` The saved note is “${d.note}”.` : nothing}</p>` : nothing}
      <label>Note
        <textarea rows="1" maxlength="2000" .value=${live(this.drafts.get(row.id) ?? d?.note ?? '')}
            @input=${(e: Event) => this.drafts.set(row.id, (e.target as HTMLTextAreaElement).value)}
            @change=${(e: Event) => this.submitNote(row.id, (e.target as HTMLTextAreaElement).value)}></textarea></label>
    </td></tr>`;
  }

  /** The post's decided reports that the reader no longer makes (decision 154). */
  private renderNoLongerReports(post: PostFold, gone: readonly (readonly [string, Decision])[]) {
    // What it says now, for one that is still on the post; a deleted comment's words are not shown.
    const words = (d: Decision) => d.line_text ?? post.leftOut.find(l => l.key === d.comment_id)?.text ?? 'no longer on the post';
    return html`<details class="no-longer">
      <summary>${gone.length} decided, no longer ${gone.length === 1 ? 'a report' : 'reports'}</summary>
      <ul>${gone.map(([, d]) => html`<li><span class="name">${STATUS_WORDS[standing(d)]}</span> · ${this.whoWhen(d)}${d.gone ? nothing : `: ${words(d)}`}
        ${d.note ? html`<span class="sub">Note: ${d.note}</span>` : nothing}</li>`)}</ul>
    </details>`;
  }

  private renderText(text: string, marks: readonly Mark[]) {
    return marked(text, marks).map(part => part.mark
      ? html`<mark class=${part.mark.animals ? '' : 'other'} title=${part.mark.role}>${part.text}</mark>`
      : part.text);
  }

  private correctPlace(row: ReviewRow, value: string) {
    const chosen: PlaceView | undefined = row.readerPlaces[Number(value)];
    // The place already chosen keeps the area set for it.
    const had = row.corrections.place;
    if (chosen && had?.kind === 'place' && samePoint(chosen, had.place)) return;
    // The reader's own choice is no correction.
    const place = value === 'none' ? {kind: 'none'} as const
      : chosen && chosen !== row.readerPlaces[0] ? {kind: 'place', place: readingPlace(chosen)} as const : null;
    if (place === null && !row.corrections.place && !this.held.has(row.id)) return;
    this.emit('review-decide', {id: row.id, change: {place}});
  }

  /** The selected report's ways to correct its place, and the reason a moved point needs (152). */
  private renderCorrecting(row: ReviewRow) {
    const {place} = row, correction = row.corrections.place;
    const busy = !!this.sending.get(row.id)?.status;
    const current = (p: PlaceView) => !!place && p.name === place.name && p.lon === place.lon && p.lat === place.lat;
    const hold = this.held.get(row.id);
    const armed = this.arming === row.id;
    const button = (act: string, label: string, press: () => void) =>
      html`<button type="button" data-act=${act} ?disabled=${busy} @click=${press}>${label}</button>`;
    return html`<div class="field" data-field="place">
      <span class="label">Place</span>
      <span class="line">
      ${correction?.kind === 'dragged' && !hold?.conflicting ? html`<select class="why ${correction.reason ? '' : 'unset'}"
          aria-label="Why it moved" ?disabled=${busy} .value=${live(correction.reason ?? '')}
          @change=${(e: Event) => this.emit('review-decide',
            {id: row.id, change: {place: {...correction, reason: (e.target as HTMLSelectElement).value as Reason}}})}>
        <option value="" disabled ?selected=${!correction.reason}>Why did it move?</option>
        ${Object.entries(REASONS).map(([id, words]) => html`<option value=${id} ?selected=${correction.reason === id}>moved: ${words}</option>`)}
      </select>` : nothing}
      ${hold?.conflicting ? button('keep-move', 'Keep my move', () => this.emit('review-keep', row.id))
        : hold && (hold.reason || !hold.approved) ? button('keep-move', 'Save my move', () => this.emit('review-keep', row.id)) : nothing}
      ${hold ? button('discard-move', 'Discard my move', () => this.emit('review-undo', row.id)) : nothing}
      <button type="button" data-act="move" aria-pressed=${armed} ?disabled=${busy} @click=${() => this.emit('review-arm', row.id)}
          title="Or hold Option (Alt) and drag its point, or Option-click the map when it has no place">Move it on the map</button>
      <select class="change" aria-label="Change the place" ?disabled=${busy} .value=${live('')}
          @change=${(e: Event) => {
            const menu = e.target as HTMLSelectElement;
            this.correctPlace(row, menu.value);
            menu.value = '';
          }}>
        <option value="" disabled selected>change…</option>
        ${row.readerPlaces.map((p, i) => html`<option value=${i}>${current(p) ? '✓ ' : ''}${[p.name, p.kind, p.near, p.role].filter(Boolean).join(' · ')}</option>`)}
        <option value="none">${correction?.kind === 'none' ? '✓ ' : ''}No place</option>
      </select>
      ${hold?.conflicting ? nothing : this.renderArea(row, busy)}
      ${correction && !hold ? button('put-back', 'Put it back', () => this.emit('review-decide', {id: row.id, change: {place: null}})) : nothing}
      </span>
      ${armed ? html`<span class="sub">${place ? 'Drag its point, or click' : 'Click'} the map where it was. Esc cancels.</span>` : nothing}
    </div>`;
  }

  /** The area the place shown has before any a curator set: its own, or for a moved point the staff's figure. */
  private ownArea({corrections: {place: correction}, readerPlaces}: ReviewRow): number | null {
    if (correction?.kind === 'dragged') return STAFF_PLACED_M;
    const km = correction?.kind === 'place' ? correction.place.radiusKm : readerPlaces[0]?.radiusKm;
    return km == null ? null : metres(km);
  }

  /** The size menu: the four sizes, with the place's own and the one shown where they are others. */
  private renderArea(row: ReviewRow, busy: boolean) {
    // A ferry route is drawn as its line, with no circle to size.
    if (!row.place || row.place.line) return nothing;
    const shown = row.place.radiusKm === null ? null : metres(row.place.radiusKm);
    const sizes = [...new Set([...AREAS_M, this.ownArea(row), shown])].filter(m => m !== null).sort((a, b) => a - b);
    return html`<select class="area" aria-label="Area" ?disabled=${busy} .value=${live(String(shown ?? ''))}
        @change=${(e: Event) => this.emit('review-area', {id: row.id, radius_m: Number((e.target as HTMLSelectElement).value)})}>
      ${shown === null ? html`<option value="" disabled selected>Area: not known</option>` : nothing}
      ${sizes.map(m => html`<option value=${m} ?selected=${m === shown}>Area: ${kilometres(m)}</option>`)}
    </select>`;
  }

  /** That a curator has widened or narrowed the area, or set one where the source gave none. */
  private renderAreaChange(row: ReviewRow) {
    const own = this.ownArea(row), km = row.place?.radiusKm;
    if (!row.corrections.place || km == null || metres(km) === own) return nothing;
    if (own === null) return html`<span class="sub corrected">area set to ${kilometres(metres(km))} · none was given</span>`;
    return html`<span class="sub corrected">area ${metres(km) > own ? 'widened' : 'narrowed'} to ${kilometres(metres(km))} · was ${kilometres(own)}</span>`;
  }

  /** That a moved point lacks its reason, or that a move of this curator's isn't saved. */
  private renderUnsaved(row: ReviewRow) {
    const hold = this.held.get(row.id);
    const words = hold?.conflicting ? `Your move isn’t saved: ${this.records.get(row.id)?.changed_by.name} changed this report meanwhile`
      : hold ? `Your move isn’t saved${hold.reason ? '' : ': say why it moved'}`
      : needsReason(row) ? 'Say why it moved' : null;
    return words ? html`<span class="sub needs-reason">${words}</span>` : nothing;
  }

  private renderPlace(row: ReviewRow, selected: boolean) {
    const {place, unknown, others} = row, correction = row.corrections.place;
    const moved = correction?.kind === 'dragged' ? correction : null;
    const detail = place && [place.kind, place.near, place.role].filter(Boolean).join(' · ');
    return html`${place
      ? html`<span class="name">${place.name}</span>${detail ? html`<span class="sub">${detail}</span>` : nothing}`
      : html`<span class="sub">${correction ? 'no place' : row.facebook ? 'no place read' : 'no place'}</span>`}
      ${correction ? html`<span class="sub corrected">corrected${moved?.reason ? ` · moved: ${REASONS[moved.reason]}` : ''}</span>` : nothing}
      ${this.renderAreaChange(row)}
      ${this.renderUnsaved(row)}
      ${unknown.map(name => html`<span class="sub">“${name}” is in none of our lists</span>`)}
      ${selected && others.length
        ? html`<ol>${others.map(o => html`<li>${o.name}<span class="sub">${[o.kind, o.near, o.role].filter(Boolean).join(' · ')}</span></li>`)}</ol>`
        : others.length ? html`<span class="sub">${others.length} other ${others.length === 1 ? 'place' : 'places'}</span>` : nothing}`;
  }

  private renderHop(hop: Hop, times: ReadonlyMap<string, number | null>) {
    const from = times.get(hop.from);
    const step = hop.step;
    return html`<span class=${step === 3 ? 'far' : ''}>${step ? html`<span class="swatch" style="background:${SPEED_STEPS[step].colour}"></span>` : nothing}${hopText(hop)}</span>
      <span class="sub">${from === null || from === undefined ? nothing : html`from <span class="time">${clockText(from, null, this.namedTimes)}</span>, `}in a straight line</span>
      ${hop.approximate ? html`<span class="sub">time not known exactly</span>` : nothing}
      ${step ? html`<span class="sub">${SPEED_WORDS[step]}</span>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'review-table': ReviewTable,
  }
}
