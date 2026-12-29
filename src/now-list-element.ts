/**
 * The "Now" list's element (decision 146), above the day in brief: the lines the page gives it,
 * which `linesToday` (now-list.ts) makes on the current day and the page makes again each minute,
 * since a line's words and its going away are the clock's doing. Hidden, so it takes no room,
 * when it has none: on any other day, and when nothing is happening.
 *
 * A hydrophone's line says how many people are listening there, once there are a few. The element
 * asks Orcasound each minute, only while such a line shows on a visible page.
 *
 * A press opens what the line is about: `focus-stretch` for a hydrophone's detections,
 * `focus-occurrence` for a report, the events a press on the map sends.
 */
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { linked } from './clock.ts';
import { observedClock } from './constants.ts';
import { lineStyles } from './day-brief-element.ts';
import { fetchListenerCounts, listeningAt, type ListenerCounts } from './listeners.ts';
import type { NowLine } from './now-list.ts';
import { taxonDotStyles } from './segment-summary.ts';
import { ago } from './stretches.ts';
import { animalColour } from './symbology.ts';

/** The list's heading: "Now", or the time a link asks for, "At 15:30 PST", since that isn't now. */
export const headingAt = (linkedMs: number | null): string =>
  linkedMs === null ? 'Now' : `At ${observedClock(new Date(linkedMs).toISOString())}`;

/** Fewer listeners than this are not worth saying: most of the time there are one or two. */
const A_FEW = 5;

/** The clock's minute, less what a timer may run early, so that each minute's look asks once. */
const ASK_EVERY_MS = 50_000;

@customElement('now-list')
export class NowListElement extends LitElement {
  static styles = [taxonDotStyles, lineStyles, css`
    :host { display: block; }
    :host([hidden]) { display: none; }
    .ago { color: var(--color-text-muted); font-size: var(--fs-caption); font-weight: 400; white-space: nowrap; }
  `];

  /** The lines as they stand at {@link nowMs}. */
  @property({attribute: false}) lines: readonly NowLine[] = [];
  /** The clock's moment the lines were made at, which their ages are counted to. */
  @property({attribute: false}) nowMs = 0;

  /** What Orcasound last said. After a failed ask it stays, until its counts are too old to stand. */
  @state() private counts: ListenerCounts = new Map();

  #askedMs = -Infinity;

  protected willUpdate(): void {
    this.hidden = !this.lines.length;
  }

  protected updated(): void {
    // A link to a past moment shows that moment, and Orcasound is asked only about this one.
    if (linked !== null || document.visibilityState !== 'visible' || !this.lines.some(line => line.hydrophone)) return;
    if (this.nowMs - this.#askedMs < ASK_EVERY_MS) return;
    this.#askedMs = this.nowMs;
    // The number is an extra: without it the list says all it said before, so a failure is not the visitor's to hear of.
    fetchListenerCounts().then(counts => { this.counts = counts; }, () => {});
  }

  /** "16 listening", with the hydrophone named when the line's place is where the whales were seen instead. */
  #listening({hydrophone, where}: NowLine): string | null {
    const count = hydrophone ? listeningAt(this.counts, hydrophone.slug, this.nowMs) : 0;
    if (!hydrophone || count < A_FEW) return null;
    return where === `at ${hydrophone.name}` ? `${count} listening` : `${count} listening at ${hydrophone.name}`;
  }

  protected render() {
    if (!this.lines.length) return nothing;
    const heading = headingAt(linked);
    return html`<section aria-label=${heading}>
      <h3>${heading}</h3>
      <ul>${repeat(this.lines, line => line.key, line => html`<li>
        <button type="button" @click=${() => this.#open(line)}>
          <span class=${line.unconfirmed ? 'dot unconfirmed' : 'dot'}
            style="background-color: ${line.unconfirmed ? 'var(--mark-inside)' : animalColour(line.animal)}; --taxon-color: ${animalColour(line.animal)}"></span>
          <span class="what">${line.title}${line.where ? html` <span class="where">${line.where}</span>` : nothing}
            <span class="why">${[line.likely ? 'likely still there' : 'may still be there', this.#listening(line)].filter(Boolean).join(' · ')}</span></span>
          <span class="ago">${line.verb} ${ago(line.atMs, this.nowMs)}</span>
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
