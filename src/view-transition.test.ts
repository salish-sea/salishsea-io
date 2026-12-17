// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterCardTransition, transitionCards } from './view-transition.ts';

/** A host shaped like `salish-sea`: a shadow root holding a card that draws in its own time. */
function host() {
  const el = document.createElement('div');
  const shadowRoot = el.attachShadow({mode: 'open'});
  const card = document.createElement('obs-summary') as HTMLElement & {updateComplete?: Promise<unknown>};
  card.updateComplete = Promise.resolve();
  shadowRoot.append(card);
  return {drawn: {shadowRoot, updateComplete: Promise.resolve()}, card};
}

/** A stand-in for the browser's transition that runs the update and ends when told to. */
function fakeTransitions() {
  const made: {skipped: boolean, end: () => void, updated: Promise<void>}[] = [];
  (document as unknown as {startViewTransition: unknown}).startViewTransition = (update: () => Promise<void>) => {
    let end!: () => void;
    const finished = new Promise<void>(resolve => { end = resolve; });
    const transition = {
      skipped: false,
      end,
      updated: update(),
      ready: Promise.resolve(),
      finished,
      skipTransition() { transition.skipped = true; end(); },
    };
    made.push(transition);
    return transition;
  };
  return made;
}

afterEach(() => {
  delete (document as unknown as {startViewTransition?: unknown}).startViewTransition;
  document.documentElement.className = '';
  vi.unstubAllGlobals();
});

describe('where the browser has no view transitions', () => {
  it('applies the change at once', () => {
    const change = vi.fn();
    transitionCards(host().drawn, change);
    expect(change).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains('card-transition')).toBe(false);
  });

  it('lets a card scroll at once', () => {
    const then = vi.fn();
    afterCardTransition(then);
    expect(then).toHaveBeenCalledTimes(1);
  });
});

describe('where the visitor asks for less motion', () => {
  it('applies the change without a transition', () => {
    const made = fakeTransitions();
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const change = vi.fn();
    transitionCards(host().drawn, change);
    expect(change).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(0);
  });
});

describe('with view transitions', () => {
  it('names the card, applies the change inside the transition, and tidies up when it ends', async () => {
    const made = fakeTransitions();
    const {drawn, card} = host();
    const change = vi.fn();
    transitionCards(drawn, change);
    expect(card.getAttribute('part')).toBe('card');
    expect(document.documentElement.classList.contains('card-transition')).toBe(true);
    await made[0]!.updated;
    expect(change).toHaveBeenCalledTimes(1);
    made[0]!.end();
    await made[0]!.updated;
    await new Promise(r => setTimeout(r));
    expect(card.hasAttribute('part')).toBe(false);
    expect(document.documentElement.classList.contains('card-transition')).toBe(false);
  });

  it('holds a card back until the transition has ended', async () => {
    const made = fakeTransitions();
    transitionCards(host().drawn, () => {});
    const then = vi.fn();
    afterCardTransition(then);
    expect(then).not.toHaveBeenCalled();
    made[0]!.end();
    await new Promise(r => setTimeout(r));
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('cuts off a transition that is still running when another starts, and the last change wins', async () => {
    const made = fakeTransitions();
    const {drawn, card} = host();
    const order: number[] = [];
    transitionCards(drawn, () => order.push(1));
    transitionCards(drawn, () => order.push(2));
    expect(made[0]!.skipped).toBe(true);
    await Promise.all(made.map(m => m.updated));
    expect(order).toEqual([1, 2]);
    // The first one ending must not tidy up under the second.
    await new Promise(r => setTimeout(r));
    expect(card.getAttribute('part')).toBe('card');
    expect(document.documentElement.classList.contains('card-transition')).toBe(true);
    made[1]!.end();
    await new Promise(r => setTimeout(r));
    expect(card.hasAttribute('part')).toBe(false);
  });

  it('takes the names off the cards of a transition it cuts off, before naming its own', async () => {
    const made = fakeTransitions();
    const {drawn, card} = host();
    transitionCards(drawn, () => {});
    expect(card.getAttribute('part')).toBe('card');
    // The card leaves the list (in the page: scrolls under its edge) before the next press.
    card.remove();
    transitionCards(drawn, () => {});
    expect(made[0]!.skipped).toBe(true);
    expect(card.hasAttribute('part')).toBe(false);
  });
});
