/**
 * Whether the page is light or dark now (decision 155), for what CSS can't colour: the map and
 * the pictures drawn in its colours. Everything else takes its colours from the roles in
 * src/site.css. The page's root says which, in `data-theme`; the script that vite.config.js puts
 * in each page's head writes a saved choice there before anything is drawn.
 */
import type { ReactiveController, ReactiveControllerHost } from 'lit';

export type Scheme = 'light' | 'dark';

/** The scheme the page is in. */
export const currentScheme = (): Scheme => document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';

/** Where the choice is saved: the name the script in the page's head reads. */
export const THEME_KEY = 'theme';

/** Another tab saved a choice, or took it back: this one follows. */
function followOtherTab({key, newValue}: StorageEvent) {
  // A null key: that tab cleared everything it had saved.
  if (key !== THEME_KEY && key !== null) return;
  const root = document.documentElement;
  if (newValue === 'light' || newValue === 'dark') root.dataset['theme'] = newValue;
  else delete root.dataset['theme'];
}

/** Draws its component again when the page turns light or dark, and says which it is. */
export class SchemeController implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #observer: MutationObserver;
  scheme: Scheme = currentScheme();

  constructor(host: ReactiveControllerHost) {
    this.#host = host;
    this.#observer = new MutationObserver(() => this.#read());
    host.addController(this);
  }

  #read() {
    const scheme = currentScheme();
    if (scheme === this.scheme) return;
    this.scheme = scheme;
    this.#host.requestUpdate();
  }

  hostConnected() {
    this.#observer.observe(document.documentElement, {attributeFilter: ['data-theme']});
    // The same function every time, so the browser keeps one, for as long as the page is open.
    window.addEventListener('storage', followOtherTab);
    // It may have changed while the component was off the page.
    this.#read();
  }

  hostDisconnected() {
    this.#observer.disconnect();
  }
}
