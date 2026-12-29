// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { directionOf, OFFSET, slideIn } from './sidebar-motion.ts';

describe('directionOf (salish-gnrf.2)', () => {
  it('goes in when a view opens, and comes back when it closes', () => {
    expect(directionOf({gained: true, lost: false, traversal: null})).toBe('forward');
    expect(directionOf({gained: false, lost: true, traversal: null})).toBe('back');
  });

  it('takes the way Back or Forward went, where the browser says', () => {
    // Forward to an animal's page goes in; Back to one, from the list it was left for, comes back.
    expect(directionOf({gained: true, lost: false, traversal: 'forward'})).toBe('forward');
    expect(directionOf({gained: true, lost: false, traversal: 'back'})).toBe('back');
    expect(directionOf({gained: true, lost: true, traversal: 'forward'})).toBe('forward');
  });

  it('swaps one view for another going in when a link did it, and coming back when the browser did without saying which way', () => {
    expect(directionOf({gained: true, lost: true, traversal: null})).toBe('forward');
    expect(directionOf({gained: true, lost: true, traversal: 'unknown'})).toBe('back');
  });

  it('judges a view gained or lost by itself when the browser can\'t tell which way it went', () => {
    expect(directionOf({gained: true, lost: false, traversal: 'unknown'})).toBe('forward');
    expect(directionOf({gained: false, lost: true, traversal: 'unknown'})).toBe('back');
  });
});

describe('slideIn', () => {
  const original = Element.prototype.animate;
  afterEach(() => {
    Element.prototype.animate = original;
    vi.unstubAllGlobals();
  });

  /** Elements whose animate() records its keyframes and returns an animation that can be cancelled. */
  function stubAnimate() {
    const calls: {element: Element, keyframes: Keyframe[], animation: {cancel: () => void, cancelled: boolean}}[] = [];
    Element.prototype.animate = function (this: Element, keyframes: Keyframe[]) {
      const animation = {cancelled: false, cancel() { this.cancelled = true; }, finished: new Promise(() => {})};
      calls.push({element: this, keyframes, animation});
      return animation as unknown as Animation;
    } as typeof Element.prototype.animate;
    vi.stubGlobal('matchMedia', (query: string) => ({matches: false, media: query}));
    return calls;
  }

  it('slides the view in from the right going in and from the left coming back, fading in', async () => {
    const calls = stubAnimate();
    const a = document.createElement('div'), b = document.createElement('div');
    slideIn(() => [a], 'forward');
    await Promise.resolve(); await Promise.resolve();
    slideIn(() => [b], 'back');
    await Promise.resolve(); await Promise.resolve();
    expect(calls.map(c => c.keyframes[0])).toEqual([
      {transform: `translateX(${OFFSET})`, opacity: 0},
      {transform: `translateX(-${OFFSET})`, opacity: 0},
    ]);
    // The second cut the first off.
    expect(calls[0]!.animation.cancelled).toBe(true);
  });

  it('waits for the view to draw, and gives way to a newer slide that came meanwhile', async () => {
    const calls = stubAnimate();
    let draw!: () => void;
    const drawn = new Promise<void>(resolve => { draw = resolve; });
    slideIn(() => [document.createElement('p')], 'forward', drawn);
    slideIn(() => [document.createElement('section')], 'back');
    draw();
    await new Promise(resolve => setTimeout(resolve));
    expect(calls.map(c => c.element.tagName)).toEqual(['SECTION']);
  });

  it('does nothing under reduced motion', async () => {
    const calls = stubAnimate();
    vi.stubGlobal('matchMedia', (query: string) => ({matches: query.includes('reduce'), media: query}));
    slideIn(() => [document.createElement('div')], 'forward');
    await new Promise(resolve => setTimeout(resolve));
    expect(calls).toHaveLength(0);
  });
});
