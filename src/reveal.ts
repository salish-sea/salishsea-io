import { scroller, scrollWithin } from './scroller.ts';
import { afterCardMotion } from './card-motion.ts';

/**
 * Scrolls a selected card to the middle of its list, then pulses its outline twice, so the eye
 * finds it among its neighbours (salish-6mxa). A card taller than the list's visible part, as an
 * open card often is on a phone, is scrolled so its top meets the list's top instead: centred,
 * its heading would be above the list, and the visitor would see the middle of a card with no
 * name (salish-9hjz.13). Photos above the card load as the smooth scroll
 * passes them, pushing it down after the browser has fixed where the scroll ends, so it could
 * stop with the card off the bottom: once the list stops moving the card is scrolled into place
 * again, up to four times, and the pulse waits for the last of those scrolls to stop.
 * The watching stops, leaving the list where it is, when the visitor scrolls it themselves,
 * when another card in the list is revealed, or when `selected` says this card no longer is.
 */
export function revealCard(card: Element, selected: () => boolean): void {
  // Moving the card while the cards are still sliding into place would fight that motion. A
  // visitor who scrolls the list meanwhile has chosen where it rests, so it isn't moved after.
  // The list may fit until the card has grown, so listen on it whether or not it scrolls yet.
  const box = scroller(card, {overflowing: false});
  let visitorScrolled = false;
  const onInput = () => { visitorScrolled = true; };
  for (const type of INPUTS) box?.addEventListener(type, onInput, {passive: true});
  afterCardMotion(() => {
    for (const type of INPUTS) box?.removeEventListener(type, onInput);
    if (!visitorScrolled && card.isConnected && selected()) scrollIntoPlace(card, selected);
  });
}

/** What a visitor does to scroll a list themselves. */
const INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Where a card rests in a list whose visible part is `box` tall: in the middle if it fits, or
 * with its top at the list's top if it is taller, so its heading shows.
 */
export function restingPlace(card: number, box: number): 'center' | 'start' {
  return card > box ? 'start' : 'center';
}

function scrollIntoPlace(card: Element, selected: () => boolean): void {
  const box = scroller(card);
  if (!box) { pulse(card); return; }
  const place = () => restingPlace(card.getBoundingClientRect().height, box.clientHeight);
  // Within the list only, and never sideways: a card sliding in from the right with a new day
  // sticks out past the list's edge (src/scroller.ts).
  scrollWithin(box, card, place());
  const reveal = {};
  revealing.set(box, reveal);
  let visitorScrolled = false;
  const onInput = () => { visitorScrolled = true; };
  for (const type of INPUTS) box.addEventListener(type, onInput, {passive: true});
  const stop = () => { for (const type of INPUTS) box.removeEventListener(type, onInput); };
  let last = box.scrollTop, still = 0, tries = 0;
  const started = performance.now();
  const watch = () => {
    if (!card.isConnected || !selected() || revealing.get(box) !== reveal) { stop(); return; }
    if (visitorScrolled || performance.now() - started > 4000) { stop(); pulse(card); return; }
    if (box.scrollTop !== last) { last = box.scrollTop; still = 0; }
    else if (++still >= 8) {
      const c = card.getBoundingClientRect(), b = box.getBoundingClientRect();
      // The card's height may have changed as it drew, so where it belongs is decided again.
      const block = place();
      // How far the card is from where it belongs. Its top must be close, or the heading is cut.
      const off = block === 'start' ? c.top - b.top : (c.top + c.bottom) / 2 - (b.top + b.bottom) / 2;
      const near = block === 'start' ? 2 : 24;
      // Settled in place, or as near as the list's end allows.
      const canMove = off > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : box.scrollTop > 0;
      if (Math.abs(off) <= near || !canMove || ++tries > 4) { stop(); pulse(card); return; }
      scrollWithin(box, card, block);
      still = 0;
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

/** The latest reveal in each list, so an earlier one stops watching. */
const revealing = new WeakMap<Element, object>();

function pulse(card: Element): void {
  // Optional because jsdom, which the tests run in, has neither; every browser does.
  if (!card.animate || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  card.animate([
    {boxShadow: '0 0 0 0 color-mix(in srgb, var(--color-primary) 55%, transparent)'},
    {boxShadow: '0 0 0 0.5rem color-mix(in srgb, var(--color-primary) 0%, transparent)'},
  ], {duration: 700, easing: 'ease-out', iterations: 2});
}
