/**
 * The account button at the end of the map's header, and its menu (GH #644): BeeAtlas's
 * account menu (its bee-header.ts, `_renderAuth` and `_renderMenu`), in place of the
 * "Log in" text button.
 *
 * The button is the nav's 44px icon button, at full strength rather than dimmed, since
 * it says who you are: your picture when you are signed in and we have one, an outline
 * person otherwise. The menu hangs from the header's right edge on the search popover's
 * surface. Its rows follow BeeAtlas's: one treatment for links and actions alike, a 44px
 * target with a hover; the identity at the top is not a row.
 *
 * Signing in is Google's One Tap prompt, as it was from the old button: the menu's row
 * raises the same `log-in` event, and the page calls `logIn`. From then on the menu has Google's
 * own button where the row was, because Google may show no prompt and not say so; the menu opens
 * by itself when Google does say.
 *
 * Under the rows, signed in or not, is the choice of light or dark (decision 155).
 */

import { consume } from '@lit/context';
import { css, html, LitElement, nothing, svg } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { formatDate } from './date-format.ts';
import { promptGoogleSignIn, type CredentialHandler, type DrawButton } from './google-signin.ts';
import { contributorContext, userContext, type User } from './identity.ts';
import type { Contributor, Occurrence } from './types.ts';
import { observedDate } from './constants.ts';
import { choose, SchemeController, type Choice } from './theme.ts';

const APPEARANCES: [Choice, string][] = [['device', 'Device'], ['light', 'Light'], ['dark', 'Dark']];

const outline = (paths: ReturnType<typeof svg>, size = 24) =>
  html`<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" width=${size} height=${size} aria-hidden="true">${paths}</svg>`;

// BeeAtlas's glyphs (heroicons): the signed-out account, the door for signing in and out,
// and a map pin for your last sighting.
const personIcon = outline(svg`<path stroke-linecap="round" stroke-linejoin="round" d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"></path>`);
const doorIcon = outline(svg`<path stroke-linecap="round" stroke-linejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9"></path>`, 16);
const pinIcon = outline(svg`<path stroke-linecap="round" stroke-linejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"></path><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z"></path>`, 16);

@customElement('account-menu')
export class AccountMenu extends LitElement {
  static styles = css`
    :host {
      align-items: center;
      display: flex;
      position: relative;
    }
    /* The nav's icon button, at full strength: identity should read clearly. */
    .account {
      align-items: center;
      background: transparent;
      border: 0;
      border-bottom: 2px solid transparent;
      box-sizing: border-box;
      color: inherit;
      cursor: pointer;
      display: flex;
      justify-content: center;
      min-height: 44px;
      min-width: 44px;
      padding: 10px;
    }
    .account[aria-expanded="true"] {
      border-bottom-color: var(--account-menu-accent, var(--color-primary));
    }
    /* A small ring in the header's white around your picture. */
    .avatar {
      border: 1.5px solid var(--color-on-chrome);
      border-radius: 50%;
      box-sizing: border-box;
      display: block;
      height: 26px;
      object-fit: cover;
      width: 26px;
    }
    /* The search popover's surface, rows full-bleed. */
    .menu {
      background: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      box-shadow: var(--shadow-popover);
      box-sizing: border-box;
      color: var(--color-text);
      max-width: min(22rem, calc(100vw - 1rem));
      min-width: 240px;
      width: max-content;
      padding: 8px 0;
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      z-index: 1000;
    }
    .identity {
      align-items: center;
      display: flex;
      font-size: var(--fs-body1);
      font-weight: 400;
      gap: 8px;
      line-height: 1.4;
      padding: 6px 16px 10px;
    }
    .identity img {
      border-radius: 50%;
      height: 28px;
      object-fit: cover;
      width: 28px;
    }
    .badge {
      border: 1px solid var(--color-border);
      border-radius: 999px;
      color: var(--color-text-muted);
      font-size: var(--fs-caption);
      font-weight: 400;
      padding: 0.1rem 0.5rem;
    }
    .row {
      align-items: center;
      background: transparent;
      border: 0;
      box-sizing: border-box;
      color: var(--color-text);
      cursor: pointer;
      display: flex;
      font: inherit;
      font-size: var(--fs-body2);
      gap: 8px;
      line-height: 1.5;
      min-height: 44px;
      padding: 10px 16px;
      text-align: left;
      text-decoration: none;
      width: 100%;
    }
    .row:hover {
      background: var(--color-fill);
    }
    .row:active {
      background: var(--color-fill-strong);
    }
    .row:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: -2px;
    }
    .row svg {
      flex: none;
    }
    /* Where Google's button stands in for the sign-in row. */
    .google {
      align-items: center;
      display: flex;
      min-height: 44px;
      padding: 0 16px;
    }
    /* As site.css does for the prompt: Google's frame is a light page's. */
    .google iframe {
      color-scheme: light;
    }
    .status {
      color: var(--color-text-muted);
      font-size: var(--fs-caption);
      font-weight: 400;
      line-height: 1.4;
      padding: 2px 16px 6px;
    }
    /* The choice of light or dark: a pill of three, as the open animal's two spans of time are
       (subject-view.ts), under a line, because it isn't about the account. */
    .appearance {
      align-items: center;
      border-top: 1px solid var(--color-border);
      display: flex;
      font-size: var(--fs-body2);
      gap: 12px;
      justify-content: space-between;
      margin-top: 8px;
      padding: 12px 16px 4px;
    }
    .choices {
      border: 1px solid var(--color-border-strong);
      border-radius: 999px;
      display: flex;
      overflow: hidden;
    }
    .choices button {
      background: transparent;
      border: 0;
      color: var(--color-text);
      cursor: pointer;
      font: inherit;
      font-size: var(--fs-body2);
      min-height: 44px;
      padding: 0 12px;
    }
    .choices button:hover:not([aria-pressed="true"]) {
      background: var(--color-fill);
    }
    .choices button[aria-pressed="true"] {
      background: var(--color-primary-fill);
      color: var(--color-on-primary);
      font-weight: 400;
    }
    .choices button:focus-visible {
      border-radius: 999px;
      outline: 2px solid var(--color-primary);
      outline-offset: -2px;
    }
    /* On the filled choice the ring would be the fill's own colour. */
    .choices button[aria-pressed="true"]:focus-visible {
      outline-color: var(--color-on-primary);
    }
  `;

  @consume({ context: userContext, subscribe: true })
  @state() private user: User | undefined;

  @consume({ context: contributorContext, subscribe: true })
  @state() private contributor: Contributor | undefined;

  /** Your most recent sighting, which the menu can take you to; `<salish-sea>` finds it. */
  @property({ attribute: false })
  lastOwnOccurrence: Occurrence | null = null;

  readonly #theme = new SchemeController(this);

  /** The line under “Sign in with Google”: why a visitor to this page would. */
  @property({ attribute: false })
  signedOutNote = 'Sign in to report a sighting and add photos.';

  /** Reflected, so that a page can leave the keys alone while the menu is open. */
  @property({ type: Boolean, reflect: true }) open = false;
  /** Draws Google's own button, once Google has been asked to sign the visitor in. */
  @state() private drawGoogle: DrawButton | null = null;
  /** The picture that failed to load, so the outline person stands in for it and not for another. */
  @state() private failedPicture: string | null = null;

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener('click', this.onDocumentClick);
    document.addEventListener('keydown', this.onDocumentKeydown);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('click', this.onDocumentClick);
    document.removeEventListener('keydown', this.onDocumentKeydown);
  }

  private onDocumentClick = (event: MouseEvent) => {
    if (this.open && !event.composedPath().includes(this)) this.open = false;
  };

  private onDocumentKeydown = (event: KeyboardEvent) => {
    if (this.open && event.key === 'Escape') {
      // Esc closes the menu and nothing else: the page's own listeners don't see it.
      event.preventDefault();
      event.stopPropagation();
      this.open = false;
      this.shadowRoot?.querySelector<HTMLButtonElement>('.account')?.focus();
    }
  };

  /**
   * Draw Google's button once its place is in the document: the library copies its styles into
   * this shadow root only if the element is already in it.
   */
  protected updated() {
    const place = this.renderRoot.querySelector<HTMLElement>('.google');
    if (!place || !this.drawGoogle) return;
    // Drawn again when the page changes between light and dark: Google's button is white or black.
    const {scheme} = this.#theme;
    if (place.childElementCount && place.dataset['scheme'] === scheme) return;
    place.replaceChildren();
    place.dataset['scheme'] = scheme;
    this.drawGoogle(place, scheme);
  }

  /**
   * Ask Google to sign the visitor in, for the page that answered `log-in`. Rejects if Google's
   * script can't load.
   */
  async logIn(onCredential: CredentialHandler): Promise<void> {
    this.drawGoogle = await promptGoogleSignIn((token, nonce) => {
      // The button's nonce is spent with this credential, so a later try asks again.
      this.drawGoogle = null;
      onCredential(token, nonce);
    }, () => { this.open = true; });
  }

  /** Close the menu and hand the act to `<salish-sea>`, which signs in and out and moves the map. */
  private act(event: Event) {
    this.open = false;
    this.dispatchEvent(event);
  }

  protected render() {
    const signedIn = !!this.user;
    const own = signedIn ? this.contributor?.picture ?? null : null;
    const picture = own !== this.failedPicture ? own : null;
    const name = this.contributor?.name;
    return html`
      <button class="account" type="button" aria-haspopup="dialog" aria-expanded=${this.open ? 'true' : 'false'}
        aria-label=${signedIn ? `Account${name ? `: ${name}` : ''}` : 'Account'} title="Account"
        @click=${() => { this.open = !this.open; }}>
        ${picture
          ? html`<img class="avatar" src=${picture} alt="" referrerpolicy="no-referrer" @error=${() => { this.failedPicture = own; }}>`
          : personIcon}
      </button>
      ${this.open ? this.renderMenu(signedIn, picture ?? null, name) : nothing}
    `;
  }

  private renderMenu(signedIn: boolean, picture: string | null, name: string | undefined) {
    const last = this.lastOwnOccurrence;
    return html`
      <div class="menu" role="dialog" aria-label="Account">
        ${signedIn ? html`
          <div class="identity">
            ${picture ? html`<img src=${picture} alt="" referrerpolicy="no-referrer">` : nothing}
            ${name ?? 'Signed in'}
            ${this.contributor?.editor ? html`<span class="badge">Editor</span>` : nothing}
          </div>
          ${last ? html`
            <button class="row" type="button"
              @click=${() => this.act(new CustomEvent('focus-occurrence', { bubbles: true, composed: true, detail: last }))}>
              ${pinIcon}Your last sighting · ${formatDate(observedDate(last.observed_at), { month: 'short', day: 'numeric', year: 'numeric' })}
            </button>` : nothing}
          <button class="row" type="button" @click=${() => this.act(new Event('log-out', { bubbles: true, composed: true }))}>
            ${doorIcon}Sign out
          </button>
        ` : html`
          ${this.drawGoogle
            ? html`<div class="google"></div>`
            : html`<button class="row" type="button" @click=${() => this.act(new Event('log-in', { bubbles: true, composed: true }))}>
                ${doorIcon}Sign in with Google
              </button>`}
          <div class="status">${this.signedOutNote}</div>
        `}
        <div class="appearance">
          <span id="appearance">Appearance</span>
          <div class="choices" role="group" aria-labelledby="appearance">
            ${APPEARANCES.map(([choice, name]) => html`
              <button type="button" aria-pressed=${choice === this.#theme.choice ? 'true' : 'false'} @click=${() => choose(choice)}>${name}</button>`)}
          </div>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'account-menu': AccountMenu;
  }
}
