/**
 * The share button (decision 151), in the nav on every page, after the search button. A
 * site added to a home screen can be shown without an address bar, and then this is how a
 * visitor gets the link to what is in front of them.
 *
 * Where the browser has a share sheet (`navigator.share`) a press hands it the page's
 * title and address; elsewhere it copies the address and says so. If the sheet fails, the button says to press again, and from then on it copies. The address is read at
 * the press, after a `before-share` event that lets the page bring it up to date, so on the
 * map it carries the day and the view shown then.
 *
 * src/site-search.ts imports it, so it is defined wherever the nav's search button is.
 */

import { css, html, LitElement, nothing, svg } from 'lit';
import { customElement, state } from 'lit/decorators.js';

/** How long the note under the button stays: as long as a sighting card says "Copied!". */
const NOTE_MS = 1200;

/** heroicons' arrow-up-on-square, at the size of the nav's other icons. */
const shareIcon = html`<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" width="24" height="24" aria-hidden="true">${svg`<path stroke-linecap="round" stroke-linejoin="round" d="M9 8.25H7.5a2.25 2.25 0 0 0-2.25 2.25v9a2.25 2.25 0 0 0 2.25 2.25h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25H15m0-3-3-3m0 0-3 3m3-3V15"></path>`}</svg>`;

@customElement('share-button')
export class ShareButton extends LitElement {
  static styles = css`
    :host {
      align-items: center;
      display: flex;
      font: inherit;
      position: relative;
    }
    /* The search button's look (src/site-search.ts): a 44px target, dimmed. */
    button {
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
      opacity: 0.6;
      padding: 10px;
    }
    button:hover {
      opacity: 0.9;
    }
    /* Out of the row's flow, so saying something doesn't move the header, and hung from
       the button's right edge, so it stays on a phone's screen. */
    .status {
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      z-index: 1000;
    }
    .note {
      background: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      box-shadow: var(--shadow-popover);
      color: var(--color-text);
      display: block;
      font-size: var(--fs-caption);
      font-weight: 400;
      padding: 4px 8px;
      white-space: nowrap;
    }
  `;

  @state() private note = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The share sheet failed on this page, other than by being closed: presses copy from then on. */
  private sheetFailed = false;
  /** A share is under way: from the press until the sheet is done with. */
  private sheetOpen = false;

  disconnectedCallback() {
    super.disconnectedCallback();
    clearTimeout(this.timer);
    this.note = '';
  }

  private async share() {
    // A page that writes its address late (the map, half a second after a move) writes it
    // now, on hearing this, so the address read next is the one for what is on screen.
    this.dispatchEvent(new Event('before-share', { bubbles: true, composed: true }));
    const url = window.location.href;
    if (navigator.share && !this.sheetFailed) {
      // A press while the sheet is opening or open would fail as a second share, and
      // look like a sheet that doesn't work.
      if (this.sheetOpen) return;
      this.sheetOpen = true;
      try {
        await navigator.share({ title: document.title, url });
      } catch (error) {
        // The visitor closed the sheet, and wants nothing done.
        if ((error as Error).name === 'AbortError') return;
        // No copy now: Safari copies only straight from a press, and the sheet has used
        // this one up. The next press skips the sheet and copies, in every browser alike.
        this.sheetFailed = true;
        this.say('Press again to copy the link');
      } finally {
        this.sheetOpen = false;
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      this.say('Link copied');
    } catch {
      this.say("Couldn't copy the link");
    }
  }

  private say(note: string) {
    clearTimeout(this.timer);
    this.note = note;
    this.timer = setTimeout(() => { this.note = ''; }, NOTE_MS);
  }

  protected render() {
    // The status region is always there, empty or not, so a screen reader announces
    // what appears in it.
    return html`
      <button type="button" aria-label="Share this page" title="Share this page" @click=${this.share}>${shareIcon}</button>
      <div class="status" role="status">${this.note ? html`<span class="note">${this.note}</span>` : nothing}</div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'share-button': ShareButton;
  }
}
