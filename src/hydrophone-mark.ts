import { css, html, nothing, render } from 'lit';
import { ago, type MarkLine } from './stretches.ts';
import { speciesColour, type Names } from './stretches.ts';
import type { Stretch } from './types.ts';

/** What a hydrophone's mark is drawn from (decision 125). */
export type MarkData = {
  name: string;
  lines: MarkLine[];
  /** The stretch heard most recently there, which a press on the mark opens. */
  latest: Stretch;
  /** When the hydrophone last heard anything, if the day is today: the label says how long ago. */
  lastHeardMs: number | null;
  nowMs: number;
  names: Names;
  /** The stretch whose card is open, whose line shows as selected. */
  focused: Stretch | null;
};

/** What one line says, for a screen reader: "Killer whale: Southern Resident? 04:17–07:48, 27 unconfirmed". */
export function lineDescription(line: MarkLine): string {
  const unconfirmed = line.confirmed ? (line.unconfirmed ? `${line.unconfirmed} unconfirmed` : '') : (line.unconfirmed ? `${line.unconfirmed} unconfirmed, none confirmed` : 'none confirmed');
  return [`${line.animals} ${line.clock}`, unconfirmed].filter(Boolean).join(', ');
}

/**
 * Draw a hydrophone's label into `into`: its name, and a line for each species heard
 * (decision 125) giving the species, its ecotypes and the times of its latest stretch, with
 * a small hollow badge for how many of its detections are unconfirmed. On the current day
 * the head also says how long ago the hydrophone last heard anything.
 *
 * The whole label is one button, which opens the card of the stretch heard most recently
 * there: a row to touch for each species would be 44px tall (rule 12) and three of them
 * would cover the map, and the day's list already has a card for every stretch. A line with
 * no confirmed detection is drawn as an unconfirmed report's dot is (decision 080),
 * outlined rather than faded, with its text at full strength.
 */
export function renderMark(into: HTMLElement, data: MarkData, open: (stretch: Stretch) => void): void {
  const description = `${data.name}: ${data.lines.map(lineDescription).join('; ')}. Opens the latest stretch.`;
  render(html`
    <button type="button" class="hmark-target" aria-label=${description} @click=${() => open(data.latest)}>
      <span class="hmark-head">
        <span class="hmark-name">${data.name}</span>
        ${data.lastHeardMs !== null ? html`<span class="hmark-heard">heard ${ago(data.lastHeardMs, data.nowMs)}</span>` : nothing}
      </span>
      ${data.lines.map(line => {
        const selected = data.focused?.hydrophone === line.stretch.hydrophone && data.focused.species === line.species;
        const colour = speciesColour(data.names, line.species);
        return html`<span class="hmark-line ${line.confirmed ? '' : 'unconfirmed'} ${selected ? 'selected' : ''}" style="--species-color: ${colour}" aria-hidden="true">
          <span class="hmark-dot" style="background-color: ${line.confirmed ? colour : '#ffffff'}"></span>
          <span class="hmark-animals">${line.animals}</span>
          <time class="hmark-clock">${line.clock}</time>
          ${line.unconfirmed ? html`<span class="hmark-badge" title=${`${line.unconfirmed} unconfirmed`}>${line.unconfirmed}</span>` : nothing}
        </span>`;
      })}
    </button>
  `, into);
}

/**
 * The mark's styles, for the map's shadow root, which holds the markers. MapLibre's
 * container sets its own face (Helvetica Neue) and a marker inherits it, so the mark names
 * Work Sans through `--font-sans` as the rest of the page does, and sets its text as a
 * sighting's card does: a name in Regular at body2, a time in mono at its own step in the
 * muted grey and the card's Light, the small badge at caption (rules 1 to 6).
 */
export const markStyles = css`
.hmark {
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  box-shadow: var(--shadow-float);
  box-sizing: border-box;
  color: var(--color-text);
  font-family: var(--font-sans);
  font-size: var(--fs-body2);
  font-weight: 300;
  line-height: 1.5;
  max-width: 20rem;
  min-width: 11rem;
  overflow: hidden;
}
.hmark[hidden] {
  display: none;
}
.hmark-target {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  display: block;
  font: inherit;
  padding: 0.25rem 0.5rem;
  text-align: left;
  width: 100%;
}
.hmark-target:hover {
  background: var(--color-surface-subtle);
}
.hmark-target:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}
.hmark-head {
  align-items: baseline;
  display: flex;
  gap: 0.5rem;
  justify-content: space-between;
}
.hmark-name {
  font-weight: 400;
}
.hmark-heard {
  color: var(--color-text-muted);
  font-size: var(--fs-caption);
  font-weight: 400;
}
.hmark-line {
  align-items: baseline;
  display: flex;
  gap: 0.375rem;
}
.hmark-line.selected {
  background: var(--color-primary-tint);
  margin: 0 -0.5rem;
  padding: 0 0.5rem;
}
/* The species' dot, as a report's is drawn (decisions 029, 080): filled when someone has
   confirmed a detection, white inside and edged in its colour when none has. */
.hmark-dot {
  align-self: center;
  border: 2px solid var(--species-color);
  border-radius: 50%;
  box-sizing: border-box;
  flex: none;
  height: 0.75rem;
  width: 0.75rem;
}
.hmark-line:not(.unconfirmed) .hmark-dot {
  border-color: var(--color-surface);
  box-shadow: 0 0 0 1px var(--color-border-strong);
}
.hmark-animals {
  flex: 1;
  font-weight: 400;
}
.hmark-clock {
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--fs-mono);
  white-space: nowrap;
}
/* How many of its detections nobody has confirmed: a small badge, hollow as an unconfirmed dot is. */
.hmark-badge {
  background: var(--color-surface);
  border: 1px solid var(--species-color);
  border-radius: 999px;
  color: var(--color-text);
  font-size: var(--fs-caption);
  font-weight: 400;
  line-height: 16px;
  min-width: 16px;
  padding: 0 4px;
  text-align: center;
}
`;
