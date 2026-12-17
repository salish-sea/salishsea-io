/** The nearest box that scrolls `el`, across shadow roots and slots. */
export function scroller(el: Element): Element | null {
  let at: Element | null = el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null;
  while (at) {
    const {overflowY} = getComputedStyle(at);
    if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight) return at;
    at = at.assignedSlot ?? at.parentElement ?? ((at.getRootNode() as ShadowRoot).host ?? null);
  }
  return null;
}
