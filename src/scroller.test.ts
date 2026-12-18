// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { scrollWithin } from './scroller.ts';

/** A list 400px tall, 100px down the page, and an element at the given place in it. */
function list(top: number, height: number, left = 0) {
  const box = document.createElement('div');
  Object.defineProperty(box, 'clientHeight', {value: 400});
  box.getBoundingClientRect = () => ({top: 100, bottom: 500, height: 400, left: 0, right: 300}) as DOMRect;
  const scrolls: ScrollToOptions[] = [];
  box.scrollBy = ((options: ScrollToOptions) => { scrolls.push(options); }) as typeof box.scrollBy;
  const el = box.appendChild(document.createElement('div'));
  el.getBoundingClientRect = () => ({top, bottom: top + height, height, left, right: left + 300}) as DOMRect;
  return {box, el, scrolls};
}

describe('scrollWithin', () => {
  it('scrolls up and down only, even to an element sliding in from past the right edge', () => {
    const {box, el, scrolls} = list(700, 100, 48);
    scrollWithin(box, el, 'nearest');
    expect(scrolls).toEqual([{top: 300}]);
  });

  it("puts the element's top at the list's top, or its middle at the list's middle", () => {
    const {box, el, scrolls} = list(700, 100);
    scrollWithin(box, el, 'start');
    scrollWithin(box, el, 'center');
    expect(scrolls).toEqual([{top: 600}, {top: 450}]);
  });

  it('as nearest, shows the top of an element above the list or taller than it, and leaves one in view', () => {
    const above = list(20, 50), tall = list(300, 600), shown = list(200, 100);
    scrollWithin(above.box, above.el, 'nearest');
    scrollWithin(tall.box, tall.el, 'nearest');
    scrollWithin(shown.box, shown.el, 'nearest');
    expect(above.scrolls).toEqual([{top: -80}]);
    expect(tall.scrolls).toEqual([{top: 200}]);
    expect(shown.scrolls).toEqual([]);
  });
});
