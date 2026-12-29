/**
 * The day in brief's element (decision 138), at the top of the day's list: the lines
 * `dayBrief` makes, and, once one is pressed, its title with a way back to the day.
 *
 * Emits `brief-open` with the pressed line's key, and `brief-close` from the way back; the
 * page (salish-sea.ts) keeps the key in the address, as `b=`, and narrows the list to the line.
 */
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { observedClock } from './constants.ts';
import { taxonDotStyles } from './segment-summary.ts';
import { animalColour } from './symbology.ts';
import { lineText, restText, type BriefLine, type DayBrief } from './day-brief.ts';

/** A line of the brief, and of "Now" above it (now-list.ts): one button, set as a card's heading. */
export const lineStyles = css`
    section { display: flex; flex-direction: column; gap: 0.5rem; }
    h3 { font-size: var(--fs-body1); font-weight: 400; margin: 0; }
    ul { display: flex; flex-direction: column; list-style: none; margin: 0; padding: 0; }
    /* As a card's heading: the dot and the time on the first line of the name (taxonDotStyles). */
    li button {
      align-items: baseline; background: none; border: 0; border-bottom: 1px solid var(--color-border);
      color: var(--color-text); cursor: pointer; display: flex; font-family: inherit; font-size: var(--fs-body2);
      gap: 0.5rem; line-height: 1.5; min-height: 2.75rem; padding: 0.625rem 0; text-align: left; width: 100%;
    }
    li button:hover { background: var(--color-surface-subtle); }
    li button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 1px; }
    .what { flex: 1; }
    .where { color: var(--color-text-secondary); }
    .why { color: var(--color-text-secondary); display: block; font-size: var(--fs-caption); font-weight: 400; }
`;

@customElement('day-brief')
export class DayBriefElement extends LitElement {
  static styles = [taxonDotStyles, lineStyles, css`
    :host { display: block; }
    .back:focus-visible, .rest button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 1px; }
    .t { color: var(--color-text-muted); font-family: var(--font-mono); font-size: var(--fs-mono); white-space: nowrap; }
    .rest { color: var(--color-text-secondary); font-size: var(--fs-body2); font-weight: 300; line-height: 1.6; margin: 0; }
    /* A link in running text: underlined (style guide, rule 8). Its 44px target is the line it sits on. */
    .rest button {
      background: none; border: 0; color: var(--color-primary); cursor: pointer; font: inherit; font-weight: var(--link-weight, inherit); padding: 0;
      text-decoration: underline; text-underline-offset: 0.15em;
    }
    .rest button:hover { color: var(--color-primary-hover); }
    .back {
      align-items: center; align-self: flex-start; background: none; border: 0; border-radius: 4px; color: var(--color-primary);
      cursor: pointer; display: flex; font-family: inherit; font-size: var(--fs-body2); gap: 0.25rem; min-height: 2.75rem; padding: 0 0.5rem 0 0;
    }
    .back:hover { color: var(--color-primary-hover); }
    .selected { font-size: var(--fs-body1); font-weight: 400; margin: 0; }
  `];

  /** The day's brief; nothing is shown until the page has it. */
  @property({attribute: false}) brief: DayBrief | null = null;
  /** The line pressed, when the list is narrowed to it. */
  @property({attribute: false}) selected: BriefLine | null = null;

  /**
   * The key of the line the visitor pressed, or of the line they went back from: a press
   * replaces the button they pressed, so focus is put where they can carry on (the way back,
   * or the line again). Not set when the change comes from history or a link.
   */
  #pressed: {from: string | null} | null = null;

  protected updated(changed: PropertyValues<this>): void {
    if (!changed.has('selected') || !this.#pressed) return;
    const {from} = this.#pressed;
    this.#pressed = null;
    const root = this.shadowRoot!;
    if (this.selected) { (root.querySelector('.back') as HTMLElement | null)?.focus(); return; }
    const again = [...root.querySelectorAll<HTMLElement>('button[data-key]')].find(b => b.dataset['key'] === from);
    (again ?? root.querySelector<HTMLElement>('h3'))?.focus();
  }

  protected render() {
    if (this.selected)
      return html`<section>
        <button class="back" type="button" @click=${() => { this.#pressed = {from: this.selected?.key ?? null}; this.#emit('brief-close', null); }}>‹ Back to the day</button>
        <p class="selected">${lineText(this.selected)}</p>
      </section>`;
    const brief = this.brief;
    if (!brief) return nothing;
    const lines = [...brief.groups, ...brief.novel];
    if (!lines.length && !brief.rest.length) return nothing;
    return html`<section aria-label="The day in brief">
      <h3 tabindex="-1">The day in brief</h3>
      ${lines.length ? html`<ul>${lines.map(line => html`<li>${this.#lineButton(line)}</li>`)}</ul>` : nothing}
      ${brief.rest.length ? html`<p class="rest">${lines.length ? 'Also reported: ' : 'Reported: '}${brief.rest.map((line, i) =>
        html`${i ? ', ' : ''}<button type="button" data-key=${line.key} @click=${() => this.#open(line)}>${restText(line)}</button>`)}.</p>` : nothing}
    </section>`;
  }

  #lineButton(line: BriefLine) {
    return html`<button type="button" data-key=${line.key} @click=${() => this.#open(line)}>
      <span class=${line.unconfirmed ? 'dot unconfirmed' : 'dot'}
        style="background-color: ${line.unconfirmed ? 'var(--mark-inside)' : animalColour(line.animal)}; --taxon-color: ${animalColour(line.animal)}"></span>
      <span class="what">${line.title}${line.where ? html` <span class="where">${line.where}</span>` : nothing}${
        line.reason ? html`<span class="why">${line.reason}</span>` : nothing}</span>
      <span class="t">${observedClock(line.at)}</span>
    </button>`;
  }

  #open(line: BriefLine) {
    this.#pressed = {from: line.key};
    this.#emit('brief-open', line.key);
  }

  #emit(type: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(type, {bubbles: true, composed: true, detail}));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'day-brief': DayBriefElement;
  }
}
