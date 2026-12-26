/**
 * The review page's table (decision 152): one row per report, grouped, newest first, with a line
 * down its left edge joining each group's reports in the colour of the speed they imply.
 */

import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import { observedZoneName } from './constants.ts';
import { hopText, SPEED_STEPS, type Hop, type Mark, type ReviewDay, type ReviewGroup, type ReviewRow } from './review-day.ts';
import { clockText, excerpt, marked, onTrack, sharedZone, trackLines, type TrackCell } from './review-text.ts';

const SPEED_WORDS = ['', 'up to twice their usual speed', 'up to three times their usual speed', 'beyond what the join rule allows'];

@customElement('review-table')
export class ReviewTable extends LitElement {
  static styles = css`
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
    tr.row.prior td { background: var(--color-warning-tint); }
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
    .prior .node { box-shadow: 0 0 0 4px var(--color-warning-border); }
    .time { font-family: var(--font-mono); font-size: var(--fs-mono); white-space: nowrap; }
    td.from { min-width: 5.5rem; }
    td.report { min-width: 12rem; }
    td.read { max-width: 10rem; min-width: 6rem; }
    td.place { max-width: 12rem; min-width: 8rem; }
    td.since { min-width: 7rem; }
    .name { font-weight: 400; }
    mark { background: var(--color-warning-tint); border-bottom: 2px solid var(--color-warning-border); color: inherit; }
    mark.other { background: var(--color-surface-subtle); border-bottom: 2px dotted var(--color-border-field); }
    .said { border-left: 2px solid var(--color-border); color: var(--color-text-secondary); display: block; margin-top: 4px; padding-left: 8px; }
    .far { color: var(--color-error); font-weight: 400; }
    ol { margin: 4px 0 0; padding-left: 20px; }
    tr.left-out td { color: var(--color-text-secondary); padding: 0 8px 0 32px; }
    summary { cursor: pointer; line-height: 44px; min-height: 44px; }
    .left-out ul { list-style: none; margin: 0; padding: 0 0 8px; }
    .left-out li { padding: 4px 0; }
  `;

  @property({attribute: false}) day: ReviewDay | null = null;
  @property({attribute: false}) selected: string | null = null;
  @property({attribute: false}) hover: string | null = null;

  /** The clock changes among the day's times, so each names its own. */
  private namedTimes = false;

  /** Scrolls a report's row into view, below the two headings that stay at the top. */
  reveal(id: string) {
    const row = [...this.renderRoot.querySelectorAll<HTMLTableRowElement>('tr.row')].find(r => r.dataset['id'] === id);
    if (!row) return;
    const top = row.getBoundingClientRect().top - this.getBoundingClientRect().top;
    if (top < 80 || top + row.offsetHeight > this.clientHeight) this.scrollTop += top - this.clientHeight / 3;
  }

  private emit(name: 'review-select' | 'review-hover' | 'review-fit', detail: string | null) {
    this.dispatchEvent(new CustomEvent(name, {detail, bubbles: true, composed: true}));
  }

  override render() {
    const day = this.day;
    if (!day) return nothing;
    const at = this.hover ?? this.selected;
    const prior = at ? day.hops.get(at)?.from : undefined;
    const times = new Map(day.groups.flatMap(g => g.rows.map(r => [r.id, r.at] as const)));
    const all = day.groups.flatMap(g => g.rows.flatMap(r => r.at === null ? [] : r.until === null ? [r.at] : [r.at, r.until]));
    const zone = all.length ? sharedZone(all) : observedZoneName(`${day.date}T20:00:00Z`);
    this.namedTimes = zone === null;
    return html`<table>
      <thead><tr>
        <th aria-label="Track"></th><th>${zone ? `Time (${zone})` : 'Time'}</th><th>From</th><th>Report</th><th>Read as</th><th>Place</th><th>Since the one before</th>
      </tr></thead>
      ${day.groups.map(group => this.renderGroup(group, day.hops, prior, times))}
    </table>`;
  }

  private renderGroup(group: ReviewGroup, hops: ReadonlyMap<string, Hop>, prior: string | undefined, times: ReadonlyMap<string, number | null>) {
    const lines = trackLines(group.rows, hops);
    const count = `${group.rows.length} ${group.rows.length === 1 ? 'report' : 'reports'}`;
    return html`<tbody>
      <tr class="group"><td colspan="7">
        <button type="button" @click=${() => this.emit('review-fit', group.id)}>
          <span class="swatch" style="background:${group.colour}"></span>${group.label}<span class="sub">${group.post ? 'Facebook post · ' : ''}${count}</span>
        </button>
      </td></tr>
      ${group.rows.map(row => this.renderRow(row, group, hops.get(row.id), lines.get(row.id)!, prior, times))}
      ${group.otherDay.length ? html`<tr class="left-out"><td colspan="7"><details>
        <summary>${group.otherDay.length} ${group.otherDay.length === 1 ? 'report' : 'reports'} of another day in this post</summary>
        <ul>${group.otherDay.map(r => html`<li>${r.author ? html`<span class="name">${r.author}</span>: ` : nothing}${r.text}</li>`)}</ul>
      </details></td></tr>` : nothing}
      ${group.leftOut.length ? html`<tr class="left-out"><td colspan="7"><details>
        <summary>${group.leftOut.length} ${group.leftOut.length === 1 ? 'line or comment' : 'lines and comments'} of this post left out</summary>
        <ul>${group.leftOut.map(l => html`<li><span class="name">${l.kind}</span>${l.author ? html` · ${l.author}` : nothing}: ${l.text}</li>`)}</ul>
      </details></td></tr>` : nothing}
    </tbody>`;
  }

  private renderRow(row: ReviewRow, group: ReviewGroup, hop: Hop | undefined, cell: TrackCell, prior: string | undefined, times: ReadonlyMap<string, number | null>) {
    const selected = row.id === this.selected;
    const line = (cls: 'up' | 'down', step: TrackCell['up']) => step === undefined ? nothing
      : html`<span class=${cls} style="border-left:4px ${step === 3 ? 'dashed' : 'solid'} ${step === null ? 'var(--color-border-strong)' : SPEED_STEPS[step].colour}"></span>`;
    const toggle = () => this.emit('review-select', selected ? null : row.id);
    return html`<tr class="row ${selected ? 'selected' : ''} ${row.id === prior ? 'prior' : ''}" data-id=${row.id} tabindex="0" aria-selected=${selected}
        @click=${toggle}
        @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') toggle(); }}
        @mouseenter=${() => this.emit('review-hover', row.id)}
        @mouseleave=${() => this.emit('review-hover', null)}>
      <td class="track">${line('up', cell.up)}${line('down', cell.down)}${onTrack(row)
        ? html`<span class="node" style="border-color:${group.colour};background:${row.facebook ? group.colour : 'var(--color-surface)'}"></span>` : nothing}</td>
      <td><span class="time">${row.at === null ? 'no time' : `${row.timeFrom === "Facebook's rough time" ? '~' : ''}${clockText(row.at, row.until, this.namedTimes)}`}</span>
        ${row.timeFrom ? html`<span class="sub">${row.timeFrom}</span>` : nothing}</td>
      <td class="from">${row.source}<span class="sub">${row.observer ?? (row.facebook ? 'in the post' : '')}</span></td>
      <td class="report">${this.renderText(row.text, row.marks)}
        ${row.answers ? html`<span class="said">In answer to ${row.answers.author}: ${excerpt(row.answers.text)}</span>` : nothing}
        ${row.replies.map(r => html`<span class="said"><span class="name">${r.author}</span>: ${excerpt(r.text)}</span>`)}</td>
      <td class="read">${row.read.join(' · ') || html`<span class="sub">nothing read</span>`}</td>
      <td class="place">${this.renderPlace(row, selected)}</td>
      <td class="since">${hop ? this.renderHop(hop, times) : nothing}</td>
    </tr>`;
  }

  private renderText(text: string, marks: readonly Mark[]) {
    return marked(text, marks).map(part => part.mark
      ? html`<mark class=${part.mark.animals ? '' : 'other'} title=${part.mark.role}>${part.text}</mark>`
      : part.text);
  }

  private renderPlace(row: ReviewRow, selected: boolean) {
    const {place, unknown, others} = row;
    const detail = place && [place.kind, place.near, place.role].filter(Boolean).join(' · ');
    return html`${place
      ? html`<span class="name">${place.name}</span>${detail ? html`<span class="sub">${detail}</span>` : nothing}`
      : html`<span class="sub">${row.facebook ? 'no place read' : 'no place'}</span>`}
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
