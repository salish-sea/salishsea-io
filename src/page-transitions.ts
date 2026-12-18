/**
 * Holds the header still between two of the site's pages only when it is in view on both
 * (salish-gnrf.3). A header given a name is drawn once and moved from where it was on the old
 * page to where it is on the new one; on a page scrolled down, where it was is above the screen,
 * and it slid down from the top (Peter, 2026-12-18). So each page, as it is left and as it is
 * shown, takes the name away when its own header is out of view, and the header then fades with
 * the rest of the page. Back and Forward return to a page wherever it was scrolled, and a link to a
 * section (a `#` in its address) lands below the top; the page shown may not know that when its
 * picture is taken (Safari restores the scroll after, and on a fresh load this script can run
 * after the picture), so the page being left, which knows where it is going, never holds the
 * header still on those. src/site.css gives the name and takes it away by this class.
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

/**
 * Marks the page when its header is out of view, or the move is Back or Forward or to a section
 * of a page, so a transition starting now leaves the header unnamed.
 */
export function markHeaderAway(navigationType: string | undefined, destination?: string | null): void {
  const rect = header()?.getBoundingClientRect();
  const outOfView = !!rect && (rect.bottom <= 0 || rect.top >= innerHeight);
  const toSection = !!destination && new URL(destination, location.href).hash.length > 1;
  document.documentElement.classList.toggle(HEADER_AWAY, outOfView || navigationType === 'traverse' || toSection);
}

type TransitionEvent = Event & {viewTransition?: unknown, activation?: {navigationType?: string, entry?: {url?: string | null}}};
type WithNavigation = {navigation?: {activation?: {navigationType?: string}}};

// `pageswap` fires on the page being left, `pagereveal` on the page being shown, each before its
// picture is taken; the first says how the page is being left, and the Navigation API, where the
// browser has it, how the second was reached. A browser without transitions between pages fires
// neither with one.
addEventListener('pageswap', event => {
  const {viewTransition, activation} = event as TransitionEvent;
  if (viewTransition) markHeaderAway(activation?.navigationType, activation?.entry?.url);
});
addEventListener('pagereveal', event => {
  if ((event as TransitionEvent).viewTransition)
    markHeaderAway((globalThis as WithNavigation).navigation?.activation?.navigationType);
});
