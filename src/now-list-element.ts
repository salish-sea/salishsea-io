/**
 * The "Now" list's element (decision 146), above the day in brief: the lines `nowLines` makes on
 * the current day, worked out again each minute, since a line's words and its going away are the
 * clock's doing. Hidden, so it takes no room, on any other day and when nothing is happening.
 *
 * A press opens what the line is about: `focus-stretch` for a hydrophone's detections,
 * `focus-occurrence` for a report, the events a press on the map sends.
 */
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { linked, now } from './clock.ts';
import { observedClock, observedDate } from './constants.ts';
import { lineStyles } from './day-brief-element.ts';
import { nowLines, type NowLine } from './now-list.ts';
import { NO_STRETCHES } from './read-path.ts';
import { taxonDotStyles } from './segment-summary.ts';
import { ago, type Names } from './stretches.ts';
import type { Occurrence, StretchDay } from './types.ts';

/** The list's heading: "Now", or the time a link asks for, "At 15:30 PST", since that isn't now. */
export const headingAt = (linkedMs: number | null): string =>
  linkedMs === null ? 'Now' : `At ${observedClock(new Date(linkedMs).toISOString())}`;

@customElement('now-list')
export class NowListElement extends LitElement {
  static styles = [taxonDotStyles, lineStyles, css`
    :host { display: block; }
    :host([hidden]) { display: none; }
    .ago { color: var(--color-text-muted); font-size: var(--fs-caption); font-weight: 400; white-space: nowrap; }
  `];

  /** The day the reports and the detections are for; the list shows only on the clock's own day. */
  @property({type: String}) date = '';
  @property({attribute: false}) sightings: readonly Occurrence[] = [];
  @property({attribute: false}) day: StretchDay = NO_STRETCHES;
  @property({attribute: false}) names: Names = new Map();

  #lines: NowLine[] = [];
  #nowMs = 0;
  #clock: ReturnType<typeof setInterval> | undefined;

  connectedCallback(): void {
    super.connectedCallback();
    this.#clock = setInterval(() => this.requestUpdate(), 60_000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this.#clock);
  }

  protected willUpdate(): void {
    this.#nowMs = now();
    const today = observedDate(new Date(this.#nowMs).toISOString()).toString();
    this.#lines = this.date === today ? nowLines(this.sightings, this.day, this.names, this.#nowMs) : [];
    this.hidden = !this.#lines.length;
  }

  protected render() {
    if (!this.#lines.length) return nothing;
    const heading = headingAt(linked);
    return html`<section aria-label=${heading}>
      <h3>${heading}</h3>
      <ul>${repeat(this.#lines, line => line.key, line => html`<li>
        <button type="button" @click=${() => this.#open(line)}>
          <span class=${line.unconfirmed ? 'dot unconfirmed' : 'dot'}
            style="background-color: ${line.unconfirmed ? 'var(--color-surface)' : line.colour}; --taxon-color: ${line.colour}"></span>
          <span class="what">${line.title}${line.where ? html` <span class="where">${line.where}</span>` : nothing}
            <span class="why">${line.likely ? 'likely still there' : 'may still be there'}</span></span>
          <span class="ago">${line.verb} ${ago(line.atMs, this.#nowMs)}</span>
        </button></li>`)}</ul>
    </section>`;
  }

  #open({opens}: NowLine) {
    this.dispatchEvent('stretch' in opens
      ? new CustomEvent('focus-stretch', {bubbles: true, composed: true, detail: opens.stretch})
      : new CustomEvent('focus-occurrence', {bubbles: true, composed: true, detail: {...opens.report, mark: 'head'}}));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'now-list': NowListElement;
  }
}
