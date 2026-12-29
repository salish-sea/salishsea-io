/**
 * /bookmarklet (decision 117, bd salish-i1a.3.8): where a sender installs the Send to
 * SalishSea bookmarklet, and, when its address carries a post, the window the bookmarklet
 * opens, which sends that post to the write API.
 *
 * The window tells the sender how much was new and never shows what was read, since what
 * is sent is visible to no user. It keeps the post in memory while the sender signs in,
 * and takes it out of the address before doing anything else.
 */

import { css, html, LitElement, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';

import { bookmarkletFor, carriesPost, OLDEST_GOOD_BUTTON, postIn } from './bookmarklet.ts';
import { drawGoogleButton } from './google-signin.ts';
import { linkStyles } from './icons.ts';
import { renderSiteNav, siteNavStyles } from './site-nav.ts';
import './site-search.ts';
import { ApiError, fetchMe, sendFacebookPost, signIn, signOut, type Me, type SentPost } from './write-api.ts';

type Outcome =
  | {is: 'sending'}
  | {is: 'sent', sent: SentPost}
  | {is: 'unreadable'}
  /** Not a post we can take, and why, in the API's words; or one that didn't arrive whole. */
  | {is: 'refused', why: string}
  /** No answer: the same post can be tried again. */
  | {is: 'failed'};

const NAME = 'Send to SalishSea';

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The API's reason as a sentence. */
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.?!]$/.test(text) ? '' : '.'}`;

@customElement('bookmarklet-page')
export class BookmarkletPage extends LitElement {
  static styles = [siteNavStyles, linkStyles, css`
    main {
      box-sizing: border-box;
      margin: 0 auto;
      max-width: 42rem;
      padding: 16px;
    }
    /* The header's place on every page but the map, as src/site.css sets it on the plain pages, whose rule stops at this shadow root. */
    nav.site-nav {
      --reach: clamp(0px, (100vw - 42rem) / 2, 2rem);
      margin-left: calc(-10px - var(--reach));
      margin-right: calc(-1 * var(--reach));
    }
    h1 {
      font-size: var(--fs-h4);
      font-weight: 700;
      line-height: 1.2;
      margin: 0 0 16px;
    }
    main.window h1 {
      font-size: var(--fs-h5);
    }
    h2 {
      font-size: var(--fs-h6);
      font-weight: 400;
      margin: 24px 0 8px;
    }
    b {
      font-weight: 400;
    }
    li {
      margin-bottom: 8px;
    }
    kbd {
      border: 1px solid var(--color-border-strong);
      border-radius: 4px;
      font: inherit;
      font-weight: 400;
      padding: 0 6px;
    }
    .status {
      background: var(--color-surface-subtle);
      border-left: 4px solid var(--color-border-strong);
      margin: 16px 0;
      padding: 12px 16px;
    }
    .status.ok {
      background: var(--color-primary-tint);
      border-color: var(--color-primary);
    }
    .status.warning {
      background: var(--color-warning-tint);
      border-color: var(--color-warning-border);
    }
    .status p {
      margin: 0;
    }
    .status p + *, .status slot {
      display: block;
      margin-top: 12px;
    }
    .quiet {
      color: var(--color-text-secondary);
      font-size: var(--fs-body2);
    }
    button, .bookmarklet {
      align-items: center;
      border-radius: 4px;
      box-sizing: border-box;
      cursor: pointer;
      display: inline-flex;
      font: inherit;
      font-weight: 400;
      min-height: 44px;
      padding: 0 20px;
    }
    button {
      background: var(--color-surface);
      border: 1px solid var(--color-border-field);
      color: var(--color-text);
    }
    button.main, a.bookmarklet, a.bookmarklet:hover {
      background: var(--color-button);
      border: 1px solid var(--color-button);
      color: var(--color-on-button);
      text-decoration: none;
    }
    .bookmarklet {
      margin: 8px 0;
    }
    a.bookmarklet {
      cursor: grab;
    }
    span.bookmarklet {
      background: var(--color-surface-subtle);
      border: 1px dashed var(--color-border-field);
      color: var(--color-text-secondary);
      cursor: default;
    }
  `];

  /** Who is signed in; null when nobody is, undefined until we know. */
  @state() private me: Me | null | undefined = undefined;
  /** What to say about a sign-in, or about finding who is signed in, that failed. */
  @state() private signInError = '';
  /** Google's library didn't load, so there is no button to sign in with. */
  @state() private googleFailed = false;
  @state() private outcome: Outcome = {is: 'sending'};
  /** The button was clicked here rather than dragged. */
  @state() private clickedHere = false;

  /** Whether this is the window the bookmarklet opened. */
  readonly #isWindow = carriesPost(location.hash);
  #post: Uint8Array<ArrayBuffer> | null = null;
  /** The post came from a button that should be replaced. */
  #oldButton = false;
  /** Where Google draws its button: in the page rather than this component's shadow root, where Google's styles don't reach. */
  readonly #google = document.createElement('div');
  #drawn = false;

  connectedCallback() {
    super.connectedCallback();
    this.#google.slot = 'google';
    this.append(this.#google);
    void (this.#isWindow ? this.#openWindow() : this.#findMe());
  }

  async #openWindow() {
    const {hash} = location;
    // Out of the address, and so of the browser's history, before anything can go wrong.
    history.replaceState(null, '', location.pathname);
    try {
      const {version, zipped} = await postIn(hash);
      this.#post = zipped;
      this.#oldButton = version < OLDEST_GOOD_BUTTON;
    } catch {
      this.outcome = {is: 'refused', why: `the post didn't arrive whole. Go back to it, and click ${NAME} again`};
      return;
    }
    await this.#findMe();
    await this.#send();
  }

  async #findMe() {
    this.signInError = '';
    try {
      this.me = await fetchMe();
    } catch {
      if (this.#isWindow) this.outcome = {is: 'failed'};
      else this.signInError = "SalishSea.io didn't answer, so we can't tell whether you're signed in. Reload the page to try again.";
    }
  }

  async #send() {
    if (!this.#post || !this.me?.contributor.facebook_sender) return;
    this.outcome = {is: 'sending'};
    try {
      this.outcome = {is: 'sent', sent: await sendFacebookPost(this.#post)};
    } catch (error) {
      if (!(error instanceof ApiError) || error.status >= 500) this.outcome = {is: 'failed'};
      else if (error.status === 401) this.me = null; // signed out somewhere else since we asked
      else if (error.status === 403) {
        await this.#findMe();
        // Refused for something other than who is signed in: say what, rather than go on "sending".
        if (this.me?.contributor.facebook_sender && this.outcome.is === 'sending') this.outcome = {is: 'refused', why: error.message};
      } else if (error.status === 422) this.outcome = {is: 'unreadable'};
      else this.outcome = {is: 'refused', why: error.message};
    }
  }

  #retry = async () => {
    this.outcome = {is: 'sending'};
    if (!this.me) await this.#findMe();
    await this.#send();
  };

  async #signedIn(token: string, nonce: string) {
    this.signInError = '';
    try {
      this.me = await signIn(token, nonce);
    } catch {
      this.signInError = "Couldn't sign you in with Google. Please try again.";
      this.#draw(); // the nonce was for that one attempt
      return;
    }
    if (this.#isWindow) await this.#send();
  }

  #switchAccount = async () => {
    try {
      await signOut();
      this.me = null;
    } catch {
      this.signInError = "Couldn't sign you out. Please try again.";
    }
  };

  #draw() {
    this.googleFailed = false;
    drawGoogleButton(this.#google, (token, nonce) => void this.#signedIn(token, nonce)).catch(() => {
      this.googleFailed = true;
    });
  }

  updated() {
    const wanted = this.me === null;
    if (wanted && !this.#drawn) this.#draw();
    this.#drawn = wanted;
    if (this.#isWindow) document.title = `${this.renderRoot.querySelector('h1')?.textContent ?? NAME} · SalishSea.io`;
  }

  render() {
    return this.#isWindow ? this.#renderWindow() : this.#renderInstall();
  }

  #renderSignInError() {
    return html`${this.signInError ? html`<p role="alert">${this.signInError}</p>` : nothing}
      ${this.me === null && this.googleFailed ? html`<p role="alert">Couldn’t reach Google to sign in. An ad blocker may be blocking it.</p>
        <button type="button" @click=${() => this.#draw()}>Try again</button>` : nothing}`;
  }

  #renderNotAllowed(me: Me) {
    return html`<div class="status warning">
      <p>Signed in as ${me.contributor.name}. This account can’t send posts yet. Ask Peter Abrahamsen to add it.</p>
      <button type="button" @click=${this.#switchAccount}>Use another account</button>
      ${this.#renderSignInError()}
    </div>`;
  }

  // --- the page people install the bookmarklet from ---

  #renderInstall() {
    const heading = html`${renderSiteNav(null)}
      <h1>Send Facebook posts to SalishSea.io</h1>
      <p>Send a post from the Orca Network Community Group, with all its comments, to SalishSea.io. It takes two clicks and needs a computer with Chrome or Firefox.</p>`;
    if (matchMedia('(hover: none) and (pointer: coarse)').matches) return html`<main>${heading}
      <div class="status warning"><p>Open this page on a computer, in Chrome or Firefox. The button can’t be added on a phone or tablet.</p></div>
    </main>`;
    return html`<main>${heading}
      ${this.#renderStatus()}
      <h2>Set it up, once</h2>
      <ol>
        <li>Show your bookmarks bar: <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>, or <kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> on a Mac.</li>
        <li>If the bar already has a <b>${NAME}</b> button, delete it, so that you don’t use an old one by mistake.</li>
        <li>Drag this button onto the bar:<br>${this.#renderBookmarklet()}</li>
      </ol>
      <h2>Send a post</h2>
      <ol>
        <li>In the group, open the post you want to send.</li>
        <li>Click <b>${NAME}</b> in your bookmarks bar. A box on the post shows it opening all the comments, which can take a minute on a busy post.</li>
        <li>When the comments are open, click <b>Send this post</b> in the box. A small window tells you what was new.</li>
      </ol>
      <p>Send the same post again as often as you like. Only what is new is added.</p>
      <h2>What is sent</h2>
      <p>The post and its comments, with the names of the people who wrote them and the times Facebook shows. Photos and videos are not copied. Your messages, your notifications and everything else outside the post stay on Facebook.</p>
      <p>SalishSea.io keeps what you send. None of it is shown on the site or published yet.</p>
    </main>`;
  }

  #renderStatus() {
    if (this.me === undefined) return this.signInError ? html`<div class="status warning">${this.#renderSignInError()}</div>` : nothing;
    if (this.me === null) return html`<div class="status">
      <p>Sign in first, so that we know who sent each post.</p>
      <slot name="google"></slot>
      ${this.#renderSignInError()}
    </div>`;
    if (!this.me.contributor.facebook_sender) return this.#renderNotAllowed(this.me);
    return html`<div class="status ok"><p>Signed in as ${this.me.contributor.name}. You can send posts.</p></div>`;
  }

  #renderBookmarklet() {
    if (!this.me) return html`<span class="bookmarklet">Sign in to get your button</span>`;
    if (!this.me.contributor.facebook_sender) return html`<span class="bookmarklet">Not available for this account</span>`;
    return html`<a class="bookmarklet" href=${bookmarkletFor(`${location.origin}/bookmarklet`)}
        @click=${(e: Event) => { e.preventDefault(); this.clickedHere = true; }}>${NAME}</a>
      ${this.clickedHere ? html`<br><span role="status">Drag it onto the bookmarks bar. It works only from there, on a Facebook post.</span>` : nothing}`;
  }

  // --- the window the bookmarklet opens ---

  #renderWindow() {
    const close = html`${this.#oldButton ? html`<div class="status warning">
        <p>Your <b>${NAME}</b> button is out of date, and may miss some comments. <a href="/bookmarklet" target="_blank" rel="noopener">Get the new one</a></p>
      </div>` : nothing}
      <button class="main" type="button" @click=${() => window.close()}>Close this window</button>`;
    const {outcome} = this;
    // Set before anyone is signed in, or whoever is.
    if (outcome.is === 'refused') return html`<main class="window"><h1>Post not sent</h1><p>${sentence(outcome.why)}</p>${close}</main>`;
    if (outcome.is === 'failed') return html`<main class="window"><h1>Post not sent</h1>
      <p>SalishSea.io didn’t answer. The post is still here, so you can try again.</p>
      <button class="main" type="button" @click=${this.#retry}>Try again</button></main>`;
    if (this.me === null) return html`<main class="window"><h1>Sign in to send this post</h1>
      <p>Your post is ready. It will be sent as soon as you sign in.</p>
      <slot name="google"></slot>${this.#renderSignInError()}</main>`;
    if (this.me && !this.me.contributor.facebook_sender) return html`<main class="window"><h1>Post not sent</h1>${this.#renderNotAllowed(this.me)}</main>`;
    if (outcome.is === 'unreadable') return html`<main class="window"><h1>We couldn’t read this post</h1>
      <p>Facebook has probably changed how its pages are built. SalishSea.io has been told, and sending the post again won’t help until we have fixed it.</p>${close}</main>`;
    if (outcome.is === 'sent') return this.#renderSent(outcome.sent, close);
    return html`<main class="window"><h1>Sending the post…</h1></main>`;
  }

  #renderSent(sent: SentPost, close: unknown) {
    const news = [
      sent.new_comments && counted(sent.new_comments, 'new comment', 'new comments'),
      sent.changed_comments && counted(sent.changed_comments, 'edited comment', 'edited comments'),
      sent.new_lines && counted(sent.new_lines, 'new line in the post', 'new lines in the post'),
    ].filter(Boolean);
    // Facebook leaves comments out under any other sort, and says so nowhere else.
    const partial = sent.collapsed > 0 || (sent.sort !== null && !/^all comments$/i.test(sent.sort));
    return html`<main class="window">
      <h1>${partial ? 'Post sent, but not all of it' : 'Post sent'}</h1>
      ${news.length ? html`<ul>${news.map(n => html`<li>${n}</li>`)}</ul>` : html`<p>Nothing was new since this post was last sent.</p>`}
      ${partial
        ? html`<div class="status warning"><p>Facebook was still hiding some comments. On the post, choose <b>All comments</b>, then click <b>${NAME}</b> again. What you sent has been kept.</p></div>`
        : html`<p class="quiet">The post has ${counted(sent.comments, 'comment', 'comments')} and ${counted(sent.lines, 'line', 'lines')}.</p>`}
      ${close}
    </main>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'bookmarklet-page': BookmarkletPage;
  }
}
