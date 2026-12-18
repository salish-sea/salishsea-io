/**
 * Holds the header still between two of the site's pages only when it is in view on both
 * (salish-gnrf.3). A header given a name is drawn once and moved from where it was on the old
 * page to where it is on the new one; on a page scrolled down, where it was is above the screen,
 * and it slid down from the top (Peter, 2026-12-18). So each page, as it is left and as it is
 * shown, takes the name away when its own header is out of view, and the header then fades with
 * the rest of the page. src/site.css gives the name and takes it away by this class.
 *
 * Imported by src/site-search.ts, the one script every page loads.
 */
export const HEADER_AWAY = 'header-out-of-view';

/** The page's header: a plain page's own nav, or the nav in a page component's shadow root; not the map's. */
function header(): Element | null {
  const plain = document.querySelector('nav.site-nav');
  if (plain) return plain;
  for (const host of document.querySelectorAll('*')) {
    if (host.localName === 'salish-sea') continue;
    const nav = host.shadowRoot?.querySelector('nav.site-nav');
    if (nav) return nav;
  }
  return null;
}

/** Marks the page when its header is out of view, so a transition starting now leaves it unnamed. */
export function markHeaderAway(): void {
  const nav = header();
  const rect = nav?.getBoundingClientRect();
  const away = !!rect && (rect.bottom <= 0 || rect.top >= innerHeight);
  document.documentElement.classList.toggle(HEADER_AWAY, away);
}

// `pageswap` fires on the page being left, `pagereveal` on the page being shown, each before its
// picture is taken. A browser without transitions between pages fires neither with one.
const whenTransitioning = (event: Event) => {
  if ((event as Event & {viewTransition?: unknown}).viewTransition) markHeaderAway();
};
addEventListener('pageswap', whenTransitioning);
addEventListener('pagereveal', whenTransitioning);
