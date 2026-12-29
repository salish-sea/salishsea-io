// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { restingPlace, revealCard } from './reveal.ts';

/** A list 370px tall at the top of the page that scrolls, holding one card of the given height 600px down. */
function list(cardHeight: number) {
  const box = document.createElement('div');
  box.style.overflowY = 'auto';
  Object.defineProperty(box, 'clientHeight', {value: 370});
  Object.defineProperty(box, 'scrollHeight', {value: 4000});
  const scrolls: ScrollToOptions[] = [];
  box.scrollBy = ((options: ScrollToOptions) => { scrolls.push(options); }) as typeof box.scrollBy;
  const card = box.appendChild(document.createElement('div'));
  card.getBoundingClientRect = () => ({top: 600, bottom: 600 + cardHeight, height: cardHeight}) as DOMRect;
  document.body.append(box);
  return {card, scrolls};
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('restingPlace (salish-9hjz.13)', () => {
  it('puts a card that fits the list in the middle', () => {
    expect(restingPlace(300, 370)).toBe('center');
    expect(restingPlace(370, 370)).toBe('center');
  });

  it('puts a card taller than the list with its top at the list\'s top, so its heading shows', () => {
    expect(restingPlace(371, 370)).toBe('start');
    expect(restingPlace(900, 370)).toBe('start');
  });
});

describe('revealCard', () => {
  // The watching that follows runs frame by frame; these tests look only at the first scroll.
  const noFrames = () => vi.stubGlobal('requestAnimationFrame', () => 0);

  it('scrolls a card that fits to the middle of the list', () => {
    noFrames();
    const {card, scrolls} = list(200);
    revealCard(card, () => true);
    // Its middle, 700px down, to the list's middle, 185px down; up and down only.
    expect(scrolls).toEqual([{top: 515}]);
  });

  it('scrolls a card taller than the list so its top meets the list\'s top', () => {
    noFrames();
    const {card, scrolls} = list(870);
    revealCard(card, () => true);
    expect(scrolls).toEqual([{top: 600}]);
  });

  it('leaves a card that is no longer selected where it is', () => {
    noFrames();
    const {card, scrolls} = list(870);
    revealCard(card, () => false);
    expect(scrolls).toEqual([]);
  });
});
