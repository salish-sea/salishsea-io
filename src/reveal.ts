/** The nearest box that scrolls `el`, across shadow roots and slots. */
function scroller(el: Element): Element | null {
  let at: Element | null = el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null;
  while (at) {
    const {overflowY} = getComputedStyle(at);
    if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight) return at;
    at = at.assignedSlot ?? at.parentElement ?? ((at.getRootNode() as ShadowRoot).host ?? null);
  }
  return null;
}

/**
 * Scrolls a selected card to the middle of its list, then pulses its outline twice, so the eye
 * finds it among its neighbours (salish-6mxa). Photos above the card load as the smooth scroll
 * passes them, pushing it down after the browser has fixed where the scroll ends, so it could
 * stop with the card off the bottom: once the list stops moving the card is scrolled to the
 * middle again, up to four times, and the pulse waits for the last of those scrolls to stop.
 */
export function revealCard(card: Element): void {
  // Optional because jsdom, which the tests run in, has no scrollIntoView; every browser does.
  if (!card.scrollIntoView) return;
  card.scrollIntoView({block: 'center'});
  const box = scroller(card);
  if (!box) { pulse(card); return; }
  let last = box.scrollTop, still = 0, tries = 0;
  const started = performance.now();
  const watch = () => {
    if (!card.isConnected) return;
    if (performance.now() - started > 4000) { pulse(card); return; }
    if (box.scrollTop !== last) { last = box.scrollTop; still = 0; }
    else if (++still >= 8) {
      const c = card.getBoundingClientRect(), b = box.getBoundingClientRect();
      const off = (c.top + c.bottom) / 2 - (b.top + b.bottom) / 2;
      // Settled near the middle, or as near as the list's end allows.
      const canMove = off > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : box.scrollTop > 0;
      if (Math.abs(off) <= 24 || !canMove || ++tries > 4) { pulse(card); return; }
      card.scrollIntoView({block: 'center'});
      still = 0;
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

function pulse(card: Element): void {
  // Optional because jsdom, which the tests run in, has neither; every browser does.
  if (!card.animate || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  card.animate([
    {boxShadow: '0 0 0 0 color-mix(in srgb, var(--color-primary) 55%, transparent)'},
    {boxShadow: '0 0 0 0.5rem color-mix(in srgb, var(--color-primary) 0%, transparent)'},
  ], {duration: 700, easing: 'ease-out', iterations: 2});
}
