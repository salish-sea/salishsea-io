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
