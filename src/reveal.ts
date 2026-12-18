import { scroller } from './scroller.ts';
import { afterCardMotion } from './card-motion.ts';

/**
 * Scrolls a selected card to the middle of its list, then pulses its outline twice, so the eye
 * finds it among its neighbours (salish-6mxa). Photos above the card load as the smooth scroll
 * passes them, pushing it down after the browser has fixed where the scroll ends, so it could
 * stop with the card off the bottom: once the list stops moving the card is scrolled to the
 * middle again, up to four times, and the pulse waits for the last of those scrolls to stop.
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
    if (!visitorScrolled && card.isConnected && selected()) scrollToMiddle(card, selected);
  });
}

/** What a visitor does to scroll a list themselves. */
const INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

function scrollToMiddle(card: Element, selected: () => boolean): void {
  // Optional because jsdom, which the tests run in, has no scrollIntoView; every browser does.
  if (!card.scrollIntoView) return;
  card.scrollIntoView({block: 'center'});
  const box = scroller(card);
  if (!box) { pulse(card); return; }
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
      const off = (c.top + c.bottom) / 2 - (b.top + b.bottom) / 2;
      // Settled near the middle, or as near as the list's end allows.
      const canMove = off > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : box.scrollTop > 0;
      if (Math.abs(off) <= 24 || !canMove || ++tries > 4) { stop(); pulse(card); return; }
      card.scrollIntoView({block: 'center'});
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
