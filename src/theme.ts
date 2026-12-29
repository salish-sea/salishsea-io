/**
 * Whether the page is light or dark (decision 155): the device's setting, or a visitor's choice over
 * it. The choice is on the page's root, in `data-theme`, and saved in this browser; the script that
 * vite.config.js puts in each page's head writes it there before anything is drawn, and again when
 * another tab changes it. Most of the site needs none of this, because it takes its colours from
 * the roles in src/site.css. This is for the switch, and for what CSS can't colour: the map and the
 * pictures drawn in its colours.
 */
import type { ReactiveController, ReactiveControllerHost } from 'lit';

export type Scheme = 'light' | 'dark';
export type Choice = 'device' | Scheme;

/** Where the choice is saved: the name the script in the page's head reads. */
export const THEME_KEY = 'theme';

/** The visitor's choice, `device` for none. */
export function currentChoice(): Choice {
  const theme = document.documentElement.dataset['theme'];
  return theme === 'light' || theme === 'dark' ? theme : 'device';
}

/** Make a choice, and remember it in this browser for every page. */
export function choose(choice: Choice) {
  const {dataset} = document.documentElement;
  if (choice === 'device') delete dataset['theme'];
  else dataset['theme'] = choice;
  try {
    if (choice === 'device') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch { /* A browser that refuses to save keeps the choice until the page is left. */ }
}

const device = () => globalThis.matchMedia?.('(prefers-color-scheme: dark)');

/** The scheme the page is in. */
export function currentScheme(): Scheme {
  const choice = currentChoice();
  return choice === 'device' ? device()?.matches ? 'dark' : 'light' : choice;
}

/** Draws its component again when the page turns light or dark, or the choice changes, and says which they are. */
export class SchemeController implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #observer: MutationObserver;
  readonly #device = device();
  scheme: Scheme = currentScheme();
  choice: Choice = currentChoice();

  constructor(host: ReactiveControllerHost) {
    this.#host = host;
    this.#observer = new MutationObserver(this.#read);
    host.addController(this);
  }

  readonly #read = () => {
    const scheme = currentScheme(), choice = currentChoice();
    if (scheme === this.scheme && choice === this.choice) return;
    this.scheme = scheme;
    this.choice = choice;
    this.#host.requestUpdate();
  };

  hostConnected() {
    this.#observer.observe(document.documentElement, {attributeFilter: ['data-theme']});
    this.#device?.addEventListener('change', this.#read);
    // It may have changed while the component was off the page.
    this.#read();
  }

  hostDisconnected() {
    this.#observer.disconnect();
    this.#device?.removeEventListener('change', this.#read);
  }
}
