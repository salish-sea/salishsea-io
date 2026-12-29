/**
 * The nearest box that scrolls `el`, across shadow roots and slots. With `{overflowing: false}`,
 * the nearest box set to scroll even if its content fits it for now.
 */
export function scroller(el: Element, {overflowing = true} = {}): Element | null {
  let at: Element | null = el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null;
  while (at) {
    const {overflowY} = getComputedStyle(at);
    if ((overflowY === 'auto' || overflowY === 'scroll') && (!overflowing || at.scrollHeight > at.clientHeight)) return at;
    at = at.assignedSlot ?? at.parentElement ?? ((at.getRootNode() as ShadowRoot).host ?? null);
  }
  return null;
}

/**
 * Scrolls `box` up or down, never sideways, to show `el`: its top at the box's top (`start`), its
 * middle at the box's middle (`center`), or just far enough to show it (`nearest`: its top if it
 * is above the box or taller than it, else its bottom). As `scrollIntoView({block})` would, except
 * that `nearest` shows the top of an element taller than the box even when it already covers it. Not scrollIntoView, which also scrolls sideways to an element that sticks out past
 * the box's edge, as one sliding in from the right does (src/sidebar-motion.ts): the whole list
 * moved left until the slide ended (Peter, 2026-12-18). Nor does it scroll any box around `box`.
 * The box's own `scroll-behavior` applies.
 */
export function scrollWithin(box: Element, el: Element, block: 'start' | 'center' | 'nearest'): void {
  const shown = el.getBoundingClientRect(), outer = box.getBoundingClientRect();
  // The part of the box the content scrolls in: inside its border.
  const top = outer.top + box.clientTop, height = box.clientHeight, bottom = top + height;
  let by: number;
  if (block === 'start') by = shown.top - top;
  else if (block === 'center') by = (shown.top + shown.bottom) / 2 - (top + bottom) / 2;
  else if (shown.top < top || shown.height > height) by = shown.top - top;
  else if (shown.bottom > bottom) by = shown.bottom - bottom;
  else return;
  if (Math.abs(by) < 1) return;
  box.scrollBy({top: by});
}
