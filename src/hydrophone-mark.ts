import { css, html, nothing, render } from 'lit';
import { ago, type MarkLine } from './stretches.ts';
import { speciesColour, type Names } from './stretches.ts';
import type { Stretch } from './types.ts';

/** What a hydrophone's mark is drawn from (decision 125). */
export type MarkData = {
  name: string;
  lines: MarkLine[];
  /** When the hydrophone last heard anything, if the day is today: the label says how long ago. */
  lastHeardMs: number | null;
  nowMs: number;
  names: Names;
  /** The stretch whose card is open, whose line shows as selected. */
  focused: Stretch | null;
};

/** The label's text for one line, for a screen reader and for a tooltip. */
export function lineDescription(line: MarkLine): string {
  const parts = [`${line.animals} ${line.clock}`];
  if (line.earlier) parts.push(`${line.earlier} earlier stretch${line.earlier === 1 ? '' : 'es'}`);
  parts.push(line.confirmed ? `${line.unconfirmed} unconfirmed` : 'unconfirmed');
  return parts.join(', ');
}

/**
 * Draw a hydrophone's label into `into`: its name, a line for each species heard (decision
 * 125), and on the current day how long ago it last heard anything. A line is a button that
 * opens its latest stretch's card; one with no confirmed detection is drawn as an
 * unconfirmed report's dot is (decision 080), outlined rather than faded, with its text at
 * full strength.
 */
export function renderMark(into: HTMLElement, data: MarkData, open: (stretch: Stretch) => void): void {
  render(html`
    <div class="hmark-name">${data.name}</div>
    ${data.lines.map(line => {
      const colour = speciesColour(data.names, line.species);
      const selected = data.focused?.hydrophone === line.stretch.hydrophone && data.focused.species === line.species;
      const meta = [line.earlier ? `${line.earlier} earlier` : '', line.unconfirmed ? `${line.unconfirmed} unconfirmed` : ''].filter(Boolean).join(' · ');
      return html`<button type="button" class="hmark-line ${line.confirmed ? '' : 'unconfirmed'} ${selected ? 'selected' : ''}"
          style="--species-color: ${colour}" aria-label=${lineDescription(line)} aria-current=${selected ? 'true' : 'false'}
          @click=${() => open(line.stretch)}>
        <span class="hmark-dot" style="background-color: ${line.confirmed ? colour : '#ffffff'}"></span>
        <span class="hmark-animals">${line.animals}</span>
        <span class="hmark-clock">${line.clock}</span>
        ${meta ? html`<span class="hmark-meta">${meta}</span>` : nothing}
      </button>`;
    })}
    ${data.lastHeardMs !== null ? html`<div class="hmark-foot">Heard ${ago(data.lastHeardMs, data.nowMs)}</div>` : nothing}
  `, into);
}

/**
 * The marks' styles, for the map's shadow root, which holds the markers. Set a step down
 * the scale, as a list of records is (rule 4). A line is as tall as a touch target needs
 * (rule 12), two rows of text, so the mark is no more crowded for a thumb than for a pointer.
 */
export const markStyles = css`
.hmark {
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  box-shadow: var(--shadow-float);
  box-sizing: border-box;
  color: var(--color-text);
  font-size: var(--fs-body2);
  line-height: 1.4;
  max-width: 17rem;
  min-width: 12rem;
  overflow: hidden;
}
.hmark[hidden] {
  display: none;
}
.hmark-name {
  font-weight: 400;
  padding: 0.25rem 0.5rem 0;
}
.hmark-line {
  align-items: baseline;
  background: none;
  border: 0;
  border-top: 1px solid var(--color-border);
  box-sizing: border-box;
  color: inherit;
  align-content: center;
  column-gap: 0.375rem;
  cursor: pointer;
  display: grid;
  font-family: inherit;
  font-size: var(--fs-body2);
  grid-template-columns: 0.75rem 1fr auto;
  line-height: inherit;
  min-height: 44px;
  padding: 0.25rem 0.5rem;
  text-align: left;
  width: 100%;
}
.hmark-line:first-of-type {
  margin-top: 0.25rem;
}
.hmark-line:hover {
  background: var(--color-surface-subtle);
}
.hmark-line:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}
.hmark-line.selected {
  background: var(--color-primary-tint);
}
/* The species' dot, as a report's is drawn (decisions 029, 080): filled when someone has
   confirmed a detection, white inside and edged in its colour when none has. */
.hmark-dot {
  align-self: center;
  border: 2px solid var(--species-color);
  border-radius: 50%;
  box-sizing: border-box;
  height: 0.75rem;
  width: 0.75rem;
}
.hmark-line:not(.unconfirmed) .hmark-dot {
  border-color: var(--color-surface);
  box-shadow: 0 0 0 1px var(--color-border-strong);
}
.hmark-clock {
  font-family: var(--font-mono);
  font-size: var(--fs-mono);
  white-space: nowrap;
}
.hmark-meta {
  color: var(--color-text-secondary);
  font-size: var(--fs-caption);
  font-weight: 400;
  grid-column: 2 / span 2;
}
.hmark-foot {
  border-top: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: var(--fs-caption);
  font-weight: 400;
  padding: 0.25rem 0.5rem;
}
`;
