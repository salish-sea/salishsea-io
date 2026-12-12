import type { IControl } from "maplibre-gl";
import { locateMeIcon } from "./icons.ts";
import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { geolocationMessage } from "./geolocation-message.ts";
import { watchLocation, type GiveUpDetails } from "./watch-location.ts";

type Options = {
  onLocationUpdated: (coordinates: {longitude: number; latitude: number}) => void;
  onLocationInactive: () => void;
  /**
   * The control is a MapLibre control, not a Lit component, and its
   * element is grafted into the map's control container rather than rendered
   * from a template — so it hands the failure back to `<obs-map>`, which is a
   * component and can report it. The tooltip below still carries the reason for
   * anyone who comes back to the reddened button later. Called only once the
   * watch has given up (`watch-location.ts`), not at every error on the way.
   */
  onLocationError: (error: GeolocationPositionError, details: GiveUpDetails) => void;
};
type State = {
  state: 'inactive'
} | {
  /** Watching, with no position yet. */
  state: 'searching';
  stop: () => void;
} | {
  state: 'active';
  stop: () => void;
} | {
  state: 'error';
  error: string
};
export default class UserLocationControl implements IControl {
  readonly #container = document.createElement('div');
  /** Stops watching, if it is: what taking the control off the map has to do. */
  readonly #stop: () => void;

  constructor({onLocationUpdated, onLocationInactive, onLocationError}: Options) {
    let state: State = {state: 'inactive'};
    const element = document.createElement('user-location-control');
    element.stateObject = state;
    this.#container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.#container.append(element);

    element.addEventListener('click', () => {
      if (state.state === 'active') {
        state.stop();
        state = element.stateObject = {state: 'inactive'};
        onLocationInactive();
        return;
      }
      // A second tap while searching is what someone does when nothing seems
      // to happen, not a request to stop, so it starts the search again rather
      // than ending it. That is also the way out when nothing will ever happen:
      // Firefox leaves the request pending, with no callback, if its permission
      // prompt is closed unanswered, and a new watch asks again.
      if (state.state === 'searching')
        state.stop();
      const stop = watchLocation({
        onPosition: (coords) => {
          if (state.state === 'searching')
            state = element.stateObject = {state: 'active', stop};
          onLocationUpdated(coords);
        },
        onGiveUp: (error, details) => {
          state = element.stateObject = {state: 'error', error: geolocationMessage(error, 'show your location')};
          onLocationInactive();
          onLocationError(error, details);
        },
      });
      // The browser calls back only after this returns, so the state is set
      // before either callback can read it.
      state = element.stateObject = {state: 'searching', stop};
    });

    this.#stop = () => {
      if (state.state !== 'active' && state.state !== 'searching') return;
      state.stop();
      state = element.stateObject = {state: 'inactive'};
      onLocationInactive();
    };
  }

  onAdd() {
    return this.#container;
  }

  onRemove() {
    this.#stop();
    this.#container.remove();
  }
}

@customElement('user-location-control')
class UserLocationControlElement extends LitElement {
  @property({attribute: true, reflect: true, type: String})
  state!: State['state']

  @property({attribute: true, reflect: true, type: String})
  error: string | undefined

  set stateObject(value: State) {
    this.state = value.state;
    this.error = value.state === 'error' ? value.error : undefined;
    this.className = value.state;
  }

  protected override createRenderRoot() { return this; }

  protected render() {
    // `aria-label` as well as `title`: a phone never shows a tooltip, and the
    // button has no text of its own.
    const label = this.error ?? (
      this.state === 'searching' ? 'Finding your location…'
      : this.state === 'active' ? 'Stop showing my location'
      : 'Show my location');
    return html`
      <button title=${label} aria-label=${label} aria-busy=${this.state === 'searching' ? 'true' : 'false'} type="button">
        <svg class="inline-icon" stroke="currentColor" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960">${locateMeIcon}</svg>
      </button>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "user-location-control": UserLocationControlElement;
  }
}
