/**
 * /contributors/<id>/<slug> and /contributors/me (decision 153): a shell that asks the write
 * API for a contributor's page, since only the API knows who is asking. The slug is never read.
 *
 * A page is private until its contributor makes it public, so the figures in it must go
 * nowhere else: this page loads no error reporting (no Sentry), writes nothing to storage or
 * the console, and reloads after a sign-in so that Google's sign-in script is never in the
 * page beside them. The templates are src/contributor-profile.ts.
 */

import { css, html, LitElement, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { ref } from 'lit/directives/ref.js';

import type { ContributorPage } from '../api/contributor-page.ts';
import { observationToday } from './constants.ts';
import { contributorPath, contributorProfileStyles, renderContributorProfile } from './contributor-profile.ts';
import { drawGoogleButton } from './google-signin.ts';
import { profileStyles, renderProfileFrame } from './profile-shared.ts';
import './site-search.ts';
import { ApiError, fetchContributorPage, fetchMe, publishContributorPage, signIn, type Me } from './write-api.ts';

type State =
  | {is: 'loading'}
  | {is: 'page', page: ContributorPage}
  /** The API has no page for this person to see; `me` is who asked, if anyone is signed in. */
  | {is: 'private', me: Me | null}
  /** /contributors/me, with nobody signed in. */
  | {is: 'signed-out'}
  | {is: 'unreachable'};

const TITLE = 'Contributor page · SalishSea.io';

@customElement('contributor-page')
export class ContributorPageElement extends LitElement {
  static styles = [profileStyles, contributorProfileStyles, css`
    /* Who can see the page: grey while only some can, teal once anyone with the link can. */
    .visibility {
      background: var(--color-surface-subtle);
      border-left: 4px solid var(--color-border-strong);
      margin: 0 0 2rem;
      padding: 12px 16px;
    }
    .visibility.public {
      background: var(--color-primary-tint);
      border-color: var(--color-primary);
    }
    .visibility p {
      margin: 0;
    }
    .visibility button {
      margin-top: 8px;
    }
    .visibility .problem {
      margin-top: 8px;
    }
    button {
      background: var(--color-surface);
      border: 1px solid var(--color-border-strong);
      border-radius: 4px;
      color: var(--color-primary);
      cursor: pointer;
      font: inherit;
      font-size: var(--fs-body2);
      font-weight: 400;
      min-height: 44px;
      padding: 0 16px;
    }
    button:disabled {
      color: var(--color-text-disabled);
      cursor: default;
    }
    .problem {
      color: var(--color-error);
    }
    .sign-in {
      margin-top: 1rem;
      min-height: 44px;
    }
  `];

  @state() private shown: State = {is: 'loading'};
  /** A change of who can see the page is on its way to the API. */
  @state() private saving = false;
  @state() private problem: string | null = null;
  /** Set while a change's outcome is unknown, so that nothing says who can see the page. */
  @state() private unconfirmed: 'checking' | 'unanswered' | null = null;
  @state() private signInProblem: string | null = null;

  /** Methods of its own so a test can stand in for them. */
  reload = () => window.location.reload();
  goTo = (address: string) => window.location.replace(address);

  /** The address's second part: a contributor's number, or "me". */
  private readonly who = /^\/contributors\/([^/]+)/.exec(window.location.pathname)?.[1] ?? '';

  override connectedCallback() {
    super.connectedCallback();
    this.load();
  }

  private async load() {
    try {
      if (this.who === 'me') await this.loadMine();
      else await this.loadPage();
    } catch {
      this.show({is: 'unreachable'});
    }
  }

  private async loadMine() {
    const me = await fetchMe();
    if (me) this.goTo(contributorPath(me.contributor.id, me.contributor.name));
    else this.show({is: 'signed-out'});
  }

  private async loadPage() {
    if (/^[0-9]+$/.test(this.who)) {
      try {
        const page = await fetchContributorPage(this.who);
        // An answer that isn't a page is a broken one, not a private page.
        if (!page?.name) throw new Error('not a page');
        this.show({is: 'page', page});
        return;
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    }
    // Saying who is signed in is a help, not a need.
    this.show({is: 'private', me: await fetchMe().catch(() => null)});
  }

  private show(state: State) {
    this.shown = state;
    // Only a page the API answered with names anyone.
    document.title = state.is === 'page' ? `${state.page.name} · SalishSea.io`
      : state.is === 'signed-out' ? 'Your contributor page · SalishSea.io'
      : TITLE;
  }

  private async setPublished(published: boolean) {
    if (this.saving || this.shown.is !== 'page') return;
    const {page} = this.shown;
    this.saving = true;
    this.problem = null;
    try {
      // The page on show, which the API answered for, never whoever is signed in by now.
      const answer = await publishContributorPage(Number(this.who), published);
      this.show({is: 'page', page: {...page, published: answer.published}});
    } catch (error) {
      // Only the API's two refusals say for certain that nothing changed.
      const status = error instanceof ApiError ? error.status : null;
      if (status === 401) this.problem = 'You are signed out, so nothing changed. Sign in on the map, then reload this page.';
      else if (status === 409) this.problem = 'This browser is now signed in as someone else, so nothing changed. Reload the page.';
      else await this.askAgain();
    } finally {
      this.saving = false;
    }
  }

  /** After a change that may or may not have been made: what the API says now, asked once. */
  private async askAgain() {
    this.unconfirmed = 'checking';
    try {
      const page = await fetchContributorPage(this.who);
      // Anyone but the owner means the browser's session changed under us.
      if (page?.viewer !== 'owner') throw new Error('not the owner’s page');
      this.show({is: 'page', page});
      this.problem = 'We didn’t hear back, so your change may not have gone through. The line above shows who can see this page now.';
      this.unconfirmed = null;
    } catch {
      this.unconfirmed = 'unanswered';
    }
  }

  private drawButton = (parent: Element | undefined) => {
    if (!parent || parent.childElementCount) return;
    drawGoogleButton(parent as HTMLElement, async (credential, nonce) => {
      let me: Me;
      try {
        me = await signIn(credential, nonce);
      } catch {
        this.signInProblem = 'Signing in failed. Reload the page to try again.';
        return;
      }
      // A fresh page, which never loads Google's script beside the figures.
      if (this.who === 'me') this.goTo(contributorPath(me.contributor.id, me.contributor.name));
      else this.reload();
    }).catch(() => { this.signInProblem = 'Google sign-in couldn’t load. An ad blocker may be blocking it.'; });
  };

  private renderSignIn() {
    return html`
      <div class="sign-in" ${ref(this.drawButton)}></div>
      ${this.signInProblem ? html`<p class="problem" role="alert">${this.signInProblem}</p>` : nothing}
    `;
  }

  private renderVisibility({published, viewer}: ContributorPage) {
    if (viewer === 'curator') {
      return published ? nothing : html`
        <div class="visibility"><p>This page is private. You can see it because you are a curator.</p></div>`;
    }
    if (viewer !== 'owner') return nothing;
    if (this.unconfirmed) {
      return html`
        <div class="visibility"><p role="status">${this.unconfirmed === 'checking'
          ? 'Checking who can see this page…'
          : 'We couldn’t find out who can see this page. Reload the page to check.'}</p></div>`;
    }
    return html`
      <div class="visibility ${published ? 'public' : ''}">
        <p role="status">${published ? 'Anyone with the link can see this page.' : 'Only you and SalishSea.io’s curators can see this page.'}</p>
        <button type="button" ?disabled=${this.saving} @click=${() => this.setPublished(!published)}>${published ? 'Make it private again' : 'Make this page public'}</button>
        ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}
      </div>`;
  }

  private renderContent() {
    const shown = this.shown;
    switch (shown.is) {
      case 'loading':
        return html`<p class="placeholder">Loading…</p>`;
      case 'page':
        return html`${this.renderVisibility(shown.page)}${renderContributorProfile(shown.page, observationToday().year)}`;
      case 'private':
        return html`
          <h1>This page is not public</h1>
          <p>It may not exist, or it may be private.</p>
          <p>${shown.me
            ? `You are signed in as ${shown.me.contributor.name}, and that account can’t see it. If this is your page, or you are a curator, sign in with your other account.`
            : 'If it is yours, or you are a curator, sign in to see it.'}</p>
          ${this.renderSignIn()}`;
      case 'signed-out':
        return html`
          <h1>Your contributor page</h1>
          <p>Sign in to see the page about your sightings.</p>
          ${this.renderSignIn()}`;
      case 'unreachable':
        return html`
          <h1>We couldn’t load this page</h1>
          <p>SalishSea.io didn’t answer. Reload the page to try again.</p>`;
    }
  }

  override render() {
    return renderProfileFrame(this.renderContent());
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'contributor-page': ContributorPageElement;
  }
}
