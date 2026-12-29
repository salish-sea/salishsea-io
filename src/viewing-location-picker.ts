/**
 * The list of viewing locations that opens under the sighting form's observer location as a
 * name is typed (decision 157), as the site's search lists what it finds (src/site-search.ts):
 * an ARIA combobox in which arrows move through the list, Enter or a tap takes the one marked,
 * and Escape closes it. It is a controller and not an element of its own because the list and
 * its input must share a shadow root for `aria-controls` to join them.
 */

import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from 'lit';
import { reportError } from './report-error.ts';
import type { LonLat } from './sighting-drafts.ts';
import { findViewingLocations, loadViewingLocations, viewingLocationAt, viewingLocationNamed, type ViewingLocation } from './viewing-locations.ts';

export class ViewingLocationPicker implements ReactiveController {
  readonly #host: ReactiveControllerHost & HTMLElement;
  readonly #choose: (location: ViewingLocation) => void;
  #locations: ViewingLocation[] = [];
  #loading: Promise<void> | null = null;
  #found: ViewingLocation[] = [];
  #active = 0;

  constructor(host: ReactiveControllerHost & HTMLElement, choose: (location: ViewingLocation) => void) {
    this.#host = host;
    this.#choose = choose;
    host.addController(this);
  }

  hostDisconnected() {
    this.close();
  }

  /** Whether the names have arrived. */
  get loaded(): boolean {
    return this.#locations.length > 0;
  }

  /**
   * Fetch the names, once, when they are first needed. A failure is reported once, and not tried
   * again: every keystroke, and every step of a dragged marker, needs them.
   */
  load(): Promise<void> {
    return this.#loading ??= loadViewingLocations().then(locations => {
      this.#locations = locations;
      this.#host.requestUpdate();
    }, error => {
      reportError(this.#host, "Couldn't load the names of the viewing locations. You can still place yourself on the map.", {cause: error});
    });
  }

  /** The viewing location whose whole name `text` is. */
  named(text: string): ViewingLocation | null {
    return viewingLocationNamed(this.#locations, text);
  }

  /** The viewing location the point is at. */
  at(point: LonLat | null): ViewingLocation | null {
    return viewingLocationAt(this.#locations, point);
  }

  get open(): boolean {
    return this.#found.length > 0;
  }

  /** The id of the marked option, for the input's `aria-activedescendant`. */
  get activeId(): string | typeof nothing {
    return this.open ? `viewing-location-${this.#active}` : nothing;
  }

  close() {
    this.#found = [];
    this.#host.requestUpdate();
  }

  /** List what the input's text finds. Handles the input's `focus` and `input`. */
  readonly search = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    await this.load();
    // The names can arrive after the person has moved on.
    if (!input.matches(':focus'))
      return;
    this.#found = findViewingLocations(this.#locations, input.value);
    this.#active = 0;
    this.#host.requestUpdate();
  };

  /** Handles the input's `keydown`. */
  readonly onKeydown = (event: KeyboardEvent) => {
    // An input method's own Enter and arrows are its business.
    if (!this.open || event.isComposing)
      return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.#active = (this.#active + step + this.#found.length) % this.#found.length;
      this.#host.requestUpdate();
      void this.#host.updateComplete.then(() =>
        this.#host.shadowRoot?.getElementById(`viewing-location-${this.#active}`)?.scrollIntoView({block: 'nearest'}));
    } else if (event.key === 'Enter') {
      // Enter would otherwise send the form.
      event.preventDefault();
      this.#take(this.#found[this.#active]!);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  };

  #take(location: ViewingLocation) {
    this.close();
    this.#choose(location);
  }

  render() {
    if (!this.open)
      return nothing;
    // A press would take the focus from the input, and the list would close before the click landed.
    return html`<ul id="viewing-locations" class="viewing-locations" role="listbox" aria-label="Viewing locations" @mousedown=${(e: Event) => e.preventDefault()}>
      ${this.#found.map((location, i) => html`
        <li id=${`viewing-location-${i}`} role="option" aria-selected=${i === this.#active ? 'true' : 'false'}
          @mouseenter=${() => { this.#active = i; this.#host.requestUpdate(); }}
          @click=${(e: Event) => { e.preventDefault(); this.#take(location); }}>
          ${location.label}
          ${location.area ? html`<span class="area">${location.area}</span>` : nothing}
        </li>`)}
    </ul>`;
  }

  static readonly styles = css`
    .viewing-locations {
      background: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      box-shadow: var(--shadow-popover);
      box-sizing: border-box;
      color: var(--color-text);
      font-size: var(--fs-body2);
      left: 0;
      list-style: none;
      margin: 0;
      max-height: 16rem;
      overflow-y: auto;
      padding: 0.25rem 0;
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      z-index: 1;
    }
    .viewing-locations li {
      cursor: pointer;
      padding: 0.25rem 0.5rem;
    }
    .viewing-locations li[aria-selected="true"] {
      background: var(--color-primary-tint);
    }
    .viewing-locations .area {
      color: var(--color-text-muted);
      display: block;
      font-size: var(--fs-caption);
      font-weight: 400;
    }
    @media (pointer: coarse) {
      .viewing-locations li {
        box-sizing: border-box;
        min-height: 44px;
        padding: 0.5rem;
      }
    }
  `;
}
