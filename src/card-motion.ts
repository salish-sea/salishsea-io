/**
 * Shows a change to the day's list as motion: a card that opens grows in place, the card that
 * was open shrinks, and the cards below are pushed along, instead of everything jumping in one
 * frame (decision 140; decision 139 made cards grow and shrink).
 *
 * The cards themselves are animated, with the Web Animations API. Before a change the height of
 * every card in the list is noted; after it is drawn, each card whose height changed animates
 * its height from the old value to the new one, clipped while it runs. The cards below move
 * because layout moves them. The rules, with the reason for each, are in the Motion section of
 * docs/style-guide.md.
 */

/** The cards `salish-sea` draws in the day's list. */
const CARDS = 'obs-summary, stretch-card, segment-summary';

/** What a host needs to be waited for: Lit's own promise that its drawing is finished. */
interface Drawn {
  updateComplete: Promise<unknown>;
  shadowRoot: ShadowRoot | null;
}
type Card = HTMLElement & Partial<Pick<Drawn, 'updateComplete'>>;

/** Heights that differ by no more than this are the same height: no card is worth animating over a pixel. */
const NOTICEABLE = 1;

/** Settles when the latest change has been drawn and its cards have stopped moving; null when nothing is moving. */
let moving: Promise<void> | null = null;
/** The animations running now, so a later change can start from where they are and cut them off. */
const running = new Set<Animation>();
/** The newest animation of each card, so a cut-off one does not unclip a card that a newer one is clipping. */
const newest = new WeakMap<Card, Animation>();
/** Counts changes, so a change still waiting for its cards to draw gives way to a newer one. */
let changes = 0;

/** Whether the browser can animate an element and the visitor allows motion; the sidebar's slide (src/sidebar-motion.ts) asks too. */
export function motionAllowed(): boolean {
  return typeof Element.prototype.animate === 'function'
    && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** The page's `--motion-duration` and `--motion-easing` (src/site.css), read when a move starts. */
export function motionTiming(): {duration: number, easing: string} {
  const style = getComputedStyle(document.documentElement);
  return {
    duration: milliseconds(style.getPropertyValue('--motion-duration'), 200),
    easing: style.getPropertyValue('--motion-easing').trim() || 'ease',
  };
}

/** A time such as `200ms` or `0.2s` in milliseconds; `fallback` when the page sets none. */
function milliseconds(text: string, fallback: number): number {
  const value = text.trim();
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) return fallback;
  return value.endsWith('ms') ? number : value.endsWith('s') ? number * 1000 : fallback;
}

/**
 * Applies `change`, which alters what the cards show, and animates the cards whose height it
 * changed when the browser can and the visitor allows motion; otherwise just applies it. A
 * change made while cards are still moving starts from where they are now.
 */
export function animateCards(host: Drawn, change: () => void): void {
  if (!motionAllowed()) {
    change();
    return;
  }
  const cards = () => [...(host.shadowRoot?.querySelectorAll<Card>(CARDS) ?? [])];
  // A card's rect includes any animation in progress, so a card cut off midway starts from
  // the height it had drawn, not the one it was heading for.
  const before = new Map(cards().map(card => [card, card.getBoundingClientRect().height]));
  for (const animation of [...running]) animation.cancel();
  running.clear();
  const mine = ++changes;
  change();
  const run = (async () => {
    // Lit draws in a microtask after a change, and each card draws in its own after that.
    await host.updateComplete;
    await Promise.all(cards().map(card => card.updateComplete));
    // A newer change began while this one waited: it measured the cards and animates them itself.
    if (mine !== changes) return;
    const {duration, easing} = motionTiming();
    // Read every height first and only then start animations, so the reads share one layout.
    const grown = cards().flatMap(card => {
      const was = before.get(card);
      const now = card.getBoundingClientRect().height;
      return was !== undefined && Math.abs(now - was) > NOTICEABLE ? [{card, was, now}] : [];
    });
    const finished = grown.map(({card, was, now}) => {
      // The animation sets the height of the card's border box, which its padding and border are part of.
      // The list is a column that overflows, so by default its cards shrink to the height of their
      // text and a taller height would have no effect: while a card moves it keeps the height it is given.
      card.style.overflow = 'clip';
      card.style.boxSizing = 'border-box';
      card.style.flexShrink = '0';
      const animation = card.animate([{height: `${was}px`}, {height: `${now}px`}], {duration, easing});
      running.add(animation);
      newest.set(card, animation);
      const done = () => {
        running.delete(animation);
        if (newest.get(card) !== animation) return;
        card.style.removeProperty('overflow');
        card.style.removeProperty('box-sizing');
        card.style.removeProperty('flex-shrink');
      };
      return animation.finished.then(done, done);
    });
    await Promise.all(finished);
  })();
  // The animation is decoration: a failure to start it is not an error to report.
  const settled = run.catch(() => {}).then(() => { if (moving === settled) moving = null; });
  moving = settled;
}

/**
 * Runs `then` once the cards have stopped moving, at once if they are not moving. A card scrolls
 * itself to the middle of the list after it opens; doing that during the movement would fight it.
 */
export function afterCardMotion(then: () => void): void {
  if (!moving) { then(); return; }
  // A newer change cuts this movement off, and the cards keep moving for it: wait for that one too.
  void moving.then(() => afterCardMotion(then));
}
