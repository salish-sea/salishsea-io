/**
 * The bar across the top of the pages that fill the window, the map and the curators' review:
 * the lockup, the site's nav (site-nav.ts) and the account button (account-menu.ts). The pages
 * provide `userContext` and `contributorContext` (identity.ts) and answer the menu's `log-in`
 * and `log-out`.
 */

import { css, html } from 'lit';

import './account-menu.ts';
import lockupUrl from './assets/lockup-dark.svg?url';
import { renderSiteNav, type NavPage } from './site-nav.ts';
import type { Occurrence } from './types.ts';

/**
 * `current` is the page the nav marks. The lockup is the page's heading on the map; a page with a
 * title of its own says `heading: false`. `signedOutNote` is the account menu's.
 */
export function renderSiteHeader(current: NavPage | null,
  {heading = true, lastOwnOccurrence = null, signedOutNote}:
    {heading?: boolean, lastOwnOccurrence?: Occurrence | null, signedOutNote?: string} = {}) {
  const lockup = html`<img src=${lockupUrl} alt="SalishSea.io">`;
  return html`<header class="site-header">
    ${heading ? html`<h1 class="lockup">${lockup}</h1>` : html`<div class="lockup">${lockup}</div>`}
    ${renderSiteNav(current)}
    ${signedOutNote === undefined
      ? html`<account-menu .lastOwnOccurrence=${lastOwnOccurrence}></account-menu>`
      : html`<account-menu .lastOwnOccurrence=${lastOwnOccurrence} .signedOutNote=${signedOutNote}></account-menu>`}
  </header>`;
}

export const siteHeaderStyles = css`
  /* The site's nav (src/site-nav.ts) on the header's dark blue: BeeAtlas's header
     items, white and dimmed, the current page full strength over the lockup's teal. */
  .site-header nav.site-nav {
    align-items: center;
    align-self: stretch;
    display: flex;
    flex: 1;
    gap: 4px;
    margin: 0 0 0 1rem;
    min-width: 0;
  }
  .site-header nav.site-nav a {
    align-items: center;
    align-self: stretch;
    border-bottom: 2px solid transparent;
    box-sizing: border-box;
    color: var(--color-on-chrome);
    display: inline-flex;
    font-size: var(--fs-body1);
    font-weight: 400;
    gap: 6px;
    justify-content: center;
    min-width: 44px;
    opacity: 0.6;
    padding: 0 10px;
    text-decoration: none;
  }
  /* A label centred in the header puts Work Sans's baseline 0.25em below the middle,
     measured; it drops the rest of the way to the wordmark's. The icon stays centred. */
  .site-header nav.site-nav .nav-label {
    position: relative;
    top: calc(var(--wordmark-drop) - 0.25em);
  }
  .site-header nav.site-nav a:hover {
    opacity: 0.9;
  }
  .site-header nav.site-nav a[aria-current="page"] {
    border-bottom-color: var(--color-chrome-accent);
    opacity: 1;
  }
  .site-header nav.site-nav site-search {
    align-self: stretch;
    color: var(--color-on-chrome);
    margin-left: auto;
    --site-search-accent: var(--color-chrome-accent);
  }
  .site-header nav.site-nav share-button {
    align-self: stretch;
    color: var(--color-on-chrome);
  }
  /* The account button and its menu (src/account-menu.ts), last in the row: the
     nav's icon button at full strength, underlined in the teal while its menu is open. */
  .site-header account-menu {
    align-self: stretch;
    color: var(--color-on-chrome);
    flex-shrink: 0;
    --account-menu-accent: var(--color-chrome-accent);
  }
  /* A phone: the lockup's mark without its wordmark, and the nav's icons without
     their names, so the mark, three links, search, share and the account button share
     360 pixels. */
  @media (max-width: 40rem) {
    .site-header .lockup img {
      height: 1.75rem;
      object-fit: cover;
      object-position: left center;
      width: calc(1.75rem * 600 / 386.57);
    }
    .site-header nav.site-nav {
      gap: 0;
      margin-left: 0.25rem;
    }
    .site-header nav.site-nav .nav-label {
      display: none;
    }
  }

  header.site-header {
    align-items: center;
    background-color: var(--color-chrome);
    box-sizing: border-box;
    color: var(--color-on-chrome);
    display: flex;
    justify-content: space-between;
    /* No vertical padding: the nav's items fill the header's height, so the current
       page's underline is its bottom edge, as BeeAtlas's is. */
    min-height: 3rem;
    /* How far below the header's middle the lockup's wordmark sits on its baseline:
       the lockup is centred, 1.75rem tall, and the wordmark's baseline (the foot of its
       "l") is at 291.95 of its 386.57 units. Every text in the header sits there. */
    --wordmark-drop: calc(1.75rem * (291.95 / 386.57 - 0.5));
    padding: 0 0.5rem;
    width: 100%;
  }
  /* The narrowest phones, where the row is otherwise 7 pixels short and the share and
     account buttons would overlap: the header gives up some of its own space, and every
     button keeps its 44. After the header's rule, whose padding this replaces. */
  @media (max-width: 21.5rem) {
    header.site-header {
      padding: 0 0.25rem;
    }
    .site-header nav.site-nav {
      margin-left: 0;
    }
  }

  .site-header .lockup {
    align-items: center;
    display: flex;
    font-size: var(--fs-h6);
    gap: 0.5rem;
    margin: 0;
  }
  .site-header .lockup img {
    display: block;
    height: 1.75rem;
  }
`;
