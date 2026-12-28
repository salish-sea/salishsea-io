import { css, html, nothing, render } from 'lit';
import { ago, type MarkLine } from './stretches.ts';
import { speciesGroup, type Names } from './stretches.ts';
import { animalColour } from './symbology.ts';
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

/** What one line says, for a screen reader: "Killer whale: Southern Resident? 04:17–07:48, none confirmed". */
export function lineDescription(line: MarkLine): string {
  return `${line.animals} ${line.clock}${line.confirmed ? '' : ', none confirmed'}`;
}

/**
 * Draw a hydrophone's label into `into`: its name, and a line for each species heard
 * (decision 125) giving the species, its ecotypes and the times of its latest stretch, the
 * times in a column of their own so they start at the same place on every line. How many
 * detections are unconfirmed is on the card, not here. On the current day the head also
 * says how long ago the hydrophone last heard anything.
 *
 * The whole label is one button, which opens the card of the stretch heard most recently
 * there: a row to touch for each species would be 44px tall (rule 12) and three of them
 * would cover the map, and the day's list already has a card for every stretch. A line with
 * no confirmed detection is drawn as an unconfirmed report's dot is (decision 080),
 * outlined rather than faded, with its text at full strength.
 */
export function renderMark(into: HTMLElement, data: MarkData, open: (stretch: Stretch) => void): void {
  const heard = data.lastHeardMs !== null ? `; heard ${ago(data.lastHeardMs, data.nowMs)}` : '';
  const description = `${data.name}: ${data.lines.map(lineDescription).join('; ')}${heard}. Opens the latest stretch.`;
  render(html`
    <button type="button" class="hmark-target" aria-label=${description} @click=${() => open(data.latest)}>
      <span class="hmark-head">
        <span class="hmark-name">${data.name}</span>
        ${data.lastHeardMs !== null ? html`<span class="hmark-heard">heard ${ago(data.lastHeardMs, data.nowMs)}</span>` : nothing}
      </span>
      ${data.lines.map(line => {
        const selected = data.focused?.hydrophone === line.stretch.hydrophone && data.focused.species === line.species;
        const colour = animalColour(speciesGroup(data.names, line.species));
        return html`<span class="hmark-line ${line.confirmed ? '' : 'unconfirmed'} ${selected ? 'selected' : ''}" style="--species-color: ${colour}" aria-hidden="true">
          <span class="hmark-dot" style="background-color: ${line.confirmed ? colour : 'var(--mark-inside)'}"></span>
          <span class="hmark-animals">${line.animals}</span>
          <time class="hmark-clock">${line.clock}</time>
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
 * muted grey and the card's Light (rules 1 to 6).
 */
export const markStyles = css`
.hmark {
  background: var(--color-surface-raised);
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
  /* Three columns, the dot, the animals and the times, which every line shares (a subgrid),
     so the times begin at the same place down the label. */
  column-gap: 0.375rem;
  display: grid;
  font: inherit;
  grid-template-columns: 0.75rem auto auto;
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
  grid-column: 1 / -1;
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
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
}
.hmark-line.selected {
  background: var(--color-primary-tint);
  box-shadow: -0.5rem 0 0 var(--color-primary-tint), 0.5rem 0 0 var(--color-primary-tint);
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
  border-color: var(--color-surface-raised);
  box-shadow: 0 0 0 1px var(--color-border-strong);
}
.hmark-animals {
  font-weight: 400;
}
.hmark-clock {
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--fs-mono);
  white-space: nowrap;
}
`;
