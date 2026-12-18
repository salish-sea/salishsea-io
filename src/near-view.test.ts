// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

/** IntersectionObservers the stub made, each with what it watches and a way to report an element near or far. */
function stubObserver() {
  type Made = {root: Element | Document | null | undefined, rootMargin: string | undefined, watched: Set<Element>,
    report: (target: Element, isIntersecting: boolean) => void};
  const made: Made[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
      const watched = new Set<Element>();
      const record: Made = {root: options.root, rootMargin: options.rootMargin, watched,
        report: (target, isIntersecting) => callback([{target, isIntersecting} as IntersectionObserverEntry], this as unknown as IntersectionObserver)};
      made.push(record);
      Object.assign(this, {observe: (el: Element) => watched.add(el), unobserve: (el: Element) => watched.delete(el)});
    }
  });
  return made;
}

/** A list that scrolls, holding `count` cards. */
function list(count: number) {
  const box = document.createElement('div');
  box.style.overflowY = 'auto';
  const cards = Array.from({length: count}, () => box.appendChild(document.createElement('div')));
  document.body.append(box);
  return {box, cards};
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  document.body.innerHTML = '';
});

describe('whenNearView', () => {
  it('runs at once where the browser has no IntersectionObserver', async () => {
    const {whenNearView} = await import('./near-view.ts');
    const {cards: [card]} = list(1);
    const then = vi.fn();
    whenNearView(card!, then);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('runs once the element comes within a list-height of the list\'s visible part, and only once', async () => {
    const made = stubObserver();
    const {whenNearView} = await import('./near-view.ts');
    const {box, cards: [card]} = list(1);
    const then = vi.fn();
    whenNearView(card!, then);
    expect(made).toHaveLength(1);
    expect(made[0]!.root).toBe(box);
    expect(made[0]!.rootMargin).toBe('100% 0px');
    made[0]!.report(card!, false);
    expect(then).not.toHaveBeenCalled();
    made[0]!.report(card!, true);
    expect(then).toHaveBeenCalledTimes(1);
    expect(made[0]!.watched.has(card!)).toBe(false);
    made[0]!.report(card!, true);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('watches every card of a list with one observer', async () => {
    const made = stubObserver();
    const {whenNearView} = await import('./near-view.ts');
    const {cards} = list(3);
    for (const card of cards) whenNearView(card, () => {});
    expect(made).toHaveLength(1);
    expect(made[0]!.watched.size).toBe(3);
  });

  it('stops waiting when told to', async () => {
    const made = stubObserver();
    const {whenNearView} = await import('./near-view.ts');
    const {cards: [card]} = list(1);
    const then = vi.fn();
    const stop = whenNearView(card!, then);
    stop();
    expect(made[0]!.watched.has(card!)).toBe(false);
    made[0]!.report(card!, true);
    expect(then).not.toHaveBeenCalled();
  });
});
