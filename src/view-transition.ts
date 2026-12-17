import { scroller } from './scroller.ts';

/**
 * Shows a change to the day's list as motion: a card that opens grows in place and the cards
 * below it slide, instead of everything jumping in one frame (decision 139 made cards grow and
 * shrink). It uses the browser's view transitions, which take a picture of the page before and
 * after a change and animate between the two.
 *
 * Which elements move is decided by names that only the page's own stylesheet can give, not a
 * component's: Firefox and Safari ignore a name set inside a shadow root. Just before a
 * transition, the cards to move are given `part="card"`, which `src/index.css` names; the part
 * is taken off again when the transition ends, because a named card is a layer of its own. The
 * rules, with the reason for each, are in the Motion section of docs/style-guide.md.
 */

/** The cards `salish-sea` draws in the day's list. */
const CARDS = 'obs-summary, stretch-card, segment-summary';

/** The class on the page's root element while a card transition runs; `src/index.css` turns the page's own cross-fade off under it. */
const RUNNING = 'card-transition';

/** What a host needs to be waited for: Lit's own promise that its drawing is finished. */
interface Drawn {
  updateComplete: Promise<unknown>;
  shadowRoot: ShadowRoot | null;
}

let latest: ViewTransition | null = null;
/** The cards carrying `part="card"` for the transition that runs. */
const marked = new Set<Element>();

function allowed(): boolean {
  return typeof document.startViewTransition === 'function'
    && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Applies `change`, which alters what the cards show, with a transition when the browser can
 * and the visitor allows motion; otherwise just applies it. A transition started while another
 * runs cuts the other off, so quick presses keep up and the last one wins.
 */
export function transitionCards(host: Drawn, change: () => void): void {
  const cards = () => [...(host.shadowRoot?.querySelectorAll<HTMLElement & Partial<Drawn>>(CARDS) ?? [])];
  if (!allowed()) {
    change();
    return;
  }
  // Whatever happens next, a transition still running is cut off. The cards it named may since
  // have scrolled under an edge of the list, so they lose their names before any are given.
  latest?.skipTransition();
  for (const card of marked) card.removeAttribute('part');
  marked.clear();
  // A transition draws its named cards in a flat layer above the whole page, not clipped by the
  // list's scroll box, so a card scrolled partly out of the top of the list would draw over the
  // header or the map. Only the cards whose top is inside the list's visible part are named. One
  // that runs past the bottom is named all the same: the list ends at the bottom of the page,
  // which clips it, and an open card on a phone is taller than the list, so it would never move.
  const before = cards();
  const box = before[0] && scroller(before[0]);
  const area = box?.getBoundingClientRect();
  const named = before.filter(card => {
    if (!area) return true;
    const {top} = card.getBoundingClientRect();
    return top >= area.top && top < area.bottom;
  });
  if (!named.length) {
    latest = null;
    document.documentElement.classList.remove(RUNNING);
    change();
    return;
  }
  const root = document.documentElement;
  root.classList.add(RUNNING);
  for (const card of named) { card.setAttribute('part', 'card'); marked.add(card); }
  const transition = document.startViewTransition(async () => {
    change();
    // The browser takes its picture of the new state when this resolves. Lit draws in a
    // microtask after a change, and each card draws in its own after that, so wait for all.
    await host.updateComplete;
    await Promise.all(cards().map(card => card.updateComplete));
    // A card pushed so that its top is above the list's visible part would draw over what is
    // above the list; it goes without a name and so without motion. One pushed past the bottom
    // is let be: the list ends at the edge of the page, which clips it.
    if (area) for (const card of named) if (card.getBoundingClientRect().top < area.top) card.removeAttribute('part');
  });
  latest = transition;
  // The transition ends, or is cut off, or is skipped by the browser; either way, clean up.
  // The animation is decoration: a transition that failed to start is not an error to report,
  // and an error in `change` itself reaches the console through `updateCallbackDone`.
  void transition.ready.catch(() => {});
  void transition.finished.catch(() => {}).then(() => {
    if (latest !== transition) return;
    latest = null;
    // Names left on would make every card a layer of its own while idle.
    for (const card of marked) card.removeAttribute('part');
    marked.clear();
    root.classList.remove(RUNNING);
  });
}

/**
 * Runs `then` once any card transition has finished, at once if none is running. A card scrolls
 * itself to the middle of the list after it opens; doing that during the transition would fight
 * the animation.
 */
export function afterCardTransition(then: () => void): void {
  const running = latest;
  if (!running) { then(); return; }
  void running.finished.catch(() => {}).then(then);
}
