// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterCardMotion, animateCards } from './card-motion.ts';

type Card = HTMLElement & {updateComplete?: Promise<unknown>};
/** The first four items of a list, known to be there. */
type Four<T> = {0: T, 1: T, 2: T, 3: T};

/** A host shaped like `salish-sea`: a shadow root holding cards whose heights the test sets. */
function setup(heights: number[]) {
  const el = document.createElement('div');
  const shadowRoot = el.attachShadow({mode: 'open'});
  const cards = heights.map(height => {
    const card = document.createElement('obs-summary') as Card;
    card.updateComplete = Promise.resolve();
    (card as unknown as {height: number}).height = height;
    card.getBoundingClientRect = () => ({height: (card as unknown as {height: number}).height}) as DOMRect;
    shadowRoot.append(card);
    return card;
  });
  const height = (card: Card, value: number) => { (card as unknown as {height: number}).height = value; };
  // Indexing is checked in the tests' own setup: each test asks for as many cards as it uses.
  return {drawn: {shadowRoot, updateComplete: Promise.resolve()}, cards: cards as Card[] & Four<Card>, height};
}

/** Animations the stub made; each ends when told to, and records whether it was cut off. */
function stubAnimate() {
  type Made = {card: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions, cancelled: boolean, end: () => void};
  const made: Made[] & Four<Made> = [] as unknown as Made[] & Four<Made>;
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    let end!: () => void, cut!: (reason: unknown) => void;
    const finished = new Promise<Animation>((resolve, reject) => { end = () => resolve(animation); cut = reject; });
    const record = {card: this, keyframes, options, cancelled: false, end};
    const animation = {finished, cancel() { record.cancelled = true; cut(new Error('cancelled')); }} as unknown as Animation;
    made.push(record);
    return animation;
  } as typeof Element.prototype.animate;
  return made;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(() => {
  delete (Element.prototype as {animate?: unknown}).animate;
  document.documentElement.removeAttribute('style');
  vi.unstubAllGlobals();
});

describe('where the browser cannot animate an element', () => {
  it('applies the change at once and lets a card scroll at once', () => {
    const {drawn} = setup([40]);
    const change = vi.fn(), then = vi.fn();
    animateCards(drawn, change);
    afterCardMotion(then);
    expect(change).toHaveBeenCalledTimes(1);
    expect(then).toHaveBeenCalledTimes(1);
  });
});

describe('under prefers-reduced-motion: reduce', () => {
  it('applies the change and starts no animation', async () => {
    const made = stubAnimate();
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const {drawn, cards, height} = setup([40, 300]);
    const change = vi.fn(() => { height(cards[0], 300); height(cards[1], 40); });
    animateCards(drawn, change);
    await settle();
    expect(change).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(0);
  });
});

describe('where cards can animate', () => {
  it('animates, from old to new, only the cards whose height changed by more than a pixel', async () => {
    const made = stubAnimate();
    const {drawn, cards, height} = setup([40, 300, 40, 40]);
    document.documentElement.style.setProperty('--motion-duration', '0.5s');
    document.documentElement.style.setProperty('--motion-easing', 'linear');
    animateCards(drawn, () => { height(cards[0], 280); height(cards[1], 40); height(cards[2], 40.5); });
    await settle();
    expect(made.map(a => a.card)).toEqual([cards[0], cards[1]]);
    expect(made[0].keyframes).toEqual([{height: '40px'}, {height: '280px'}]);
    expect(made[1].keyframes).toEqual([{height: '300px'}, {height: '40px'}]);
    expect(made[0].options).toMatchObject({duration: 500, easing: 'linear'});
  });

  it('clips a card while it moves and lets go when it stops', async () => {
    const made = stubAnimate();
    const {drawn, cards, height} = setup([40]);
    animateCards(drawn, () => height(cards[0], 200));
    await settle();
    expect(cards[0].style.overflow).toBe('clip');
    expect(cards[0].style.flexShrink).toBe('0');
    made[0].end();
    await settle();
    expect(cards[0].style.overflow).toBe('');
    expect(cards[0].style.boxSizing).toBe('');
    expect(cards[0].style.flexShrink).toBe('');
  });

  it('waits for a card that draws after the host does', async () => {
    const made = stubAnimate();
    const {drawn, cards, height} = setup([40]);
    let draw!: () => void;
    cards[0].updateComplete = new Promise<void>(resolve => { draw = () => { height(cards[0], 200); resolve(); }; });
    animateCards(drawn, () => {});
    await settle();
    expect(made).toHaveLength(0);
    draw();
    await settle();
    expect(made).toHaveLength(1);
  });

  it('starts a change made during movement from the height the card has reached, and cuts the first animation off', async () => {
    const made = stubAnimate();
    const {drawn, cards, height} = setup([40]);
    animateCards(drawn, () => height(cards[0], 200));
    await settle();
    // Halfway: the card's rect reports where it has got to, and the next change sends it back.
    height(cards[0], 120);
    animateCards(drawn, () => height(cards[0], 40));
    await settle();
    expect(made[0].cancelled).toBe(true);
    expect(made[1].keyframes).toEqual([{height: '120px'}, {height: '40px'}]);
    expect(cards[0].style.overflow).toBe('clip');
    made[0].end();
    made[1].end();
    await settle();
    expect(cards[0].style.overflow).toBe('');
  });

  it('lets a card scroll only once the movement has ended', async () => {
    const made = stubAnimate();
    const {drawn, cards, height} = setup([40]);
    const then = vi.fn();
    animateCards(drawn, () => height(cards[0], 200));
    afterCardMotion(then);
    await settle();
    expect(then).not.toHaveBeenCalled();
    made[0].end();
    await settle();
    expect(then).toHaveBeenCalledTimes(1);
    const later = vi.fn();
    afterCardMotion(later);
    expect(later).toHaveBeenCalledTimes(1);
  });

  it('lets a card scroll only once a change that cut the movement off has ended too', async () => {
    const made = stubAnimate();
    const {drawn, cards, height} = setup([40]);
    const then = vi.fn();
    animateCards(drawn, () => height(cards[0], 200));
    afterCardMotion(then);
    await settle();
    height(cards[0], 120);
    animateCards(drawn, () => height(cards[0], 40));
    await settle();
    expect(made[0].cancelled).toBe(true);
    expect(then).not.toHaveBeenCalled();
    made[1].end();
    await settle();
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('leaves the animating to a newer change when one begins while the first waits for its cards to draw', async () => {
    const made = stubAnimate();
    const {drawn, cards, height} = setup([40, 40]);
    let draw!: () => void;
    cards[0].updateComplete = new Promise<void>(resolve => { draw = resolve; });
    animateCards(drawn, () => height(cards[0], 200));
    cards[0].updateComplete = Promise.resolve();
    animateCards(drawn, () => height(cards[1], 300));
    await settle();
    draw();
    await settle();
    expect(made.map(m => m.card)).toEqual([cards[1]]);
  });
});
