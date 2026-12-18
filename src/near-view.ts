import { scroller } from './scroller.ts';

/**
 * Calls `then` once, when `el` comes within one height of the visible part of the list that
 * scrolls it (or of the window, outside a list), so that what it will show can load before
 * it is needed (salish-9hjz.12). Returns a function that stops waiting. Where the browser has
 * no IntersectionObserver, `then` runs at once.
 */
export function whenNearView(el: Element, then: () => void): () => void {
  if (typeof IntersectionObserver !== 'function') { then(); return () => {}; }
  // The list may fit until a card grows, so its box is the root whether or not it scrolls yet.
  const root = scroller(el, {overflowing: false});
  let observer = root ? observers.get(root) : windowObserver;
  if (!observer) {
    observer = new IntersectionObserver(near, {root, rootMargin: '100% 0px'});
    if (root) observers.set(root, observer); else windowObserver = observer;
  }
  waiting.set(el, then);
  observer.observe(el);
  const watching = observer;
  return () => { waiting.delete(el); watching.unobserve(el); };
}

/** One observer for each list, shared by its cards. */
const observers = new WeakMap<Element, IntersectionObserver>();
/** The observer for elements outside a list. */
let windowObserver: IntersectionObserver | undefined;
/** What to call for each element being watched. */
const waiting = new WeakMap<Element, () => void>();

function near(entries: IntersectionObserverEntry[], observer: IntersectionObserver): void {
  for (const {isIntersecting, target} of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(target);
    const then = waiting.get(target);
    waiting.delete(target);
    then?.();
  }
}
