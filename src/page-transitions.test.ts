// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { HEADER_AWAY, ignoreCancellation, markHeaderAway } from './page-transitions.ts';

/** A page whose header's top is at `top`, in a window 800px tall; in a shadow root if `component`. */
function page(top: number, component = false) {
  const nav = document.createElement('nav');
  nav.className = 'site-nav';
  nav.getBoundingClientRect = () => ({top, bottom: top + 46}) as DOMRect;
  if (component) document.body.appendChild(document.createElement('individual-page')).attachShadow({mode: 'open'}).append(nav);
  else document.body.append(nav);
  Object.defineProperty(window, 'innerHeight', {value: 800, configurable: true});
}
const away = () => document.documentElement.classList.contains(HEADER_AWAY);

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.className = '';
});

describe('markHeaderAway (salish-gnrf.3)', () => {
  it('leaves a header in view named, so it holds still', () => {
    page(16);
    markHeaderAway('push');
    expect(away()).toBe(false);
  });

  it('unnames a header scrolled above the screen, which would slide in from the top', () => {
    page(-1484);
    markHeaderAway('push');
    expect(away()).toBe(true);
  });

  it('finds the header in a page component\'s shadow root too', () => {
    page(-1484, true);
    markHeaderAway('push');
    expect(away()).toBe(true);
  });

  it('unnames the header on Back and Forward, which return to wherever a page was scrolled', () => {
    page(16);
    markHeaderAway('traverse');
    expect(away()).toBe(true);
  });

  it('unnames the header on a link to a section of a page, which lands below the top', () => {
    page(16);
    markHeaderAway('push', 'https://salishsea.io/about.html#data');
    expect(away()).toBe(true);
    markHeaderAway('push', 'https://salishsea.io/animals');
    expect(away()).toBe(false);
  });

  it('names it again on the next move, once it is in view', () => {
    page(16);
    markHeaderAway('traverse');
    markHeaderAway('push');
    expect(away()).toBe(false);
  });
});

describe('ignoreCancellation (salish-fsaa)', () => {
  it('catches every promise of a transition the browser cancels, so none is reported unhandled', async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', record);
    try {
      const skipped = () => Promise.reject(new DOMException('Skipping view transition because skipTransition() was called.', 'AbortError'));
      ignoreCancellation({ready: skipped(), finished: skipped(), updateCallbackDone: skipped()});
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', record);
    }
  });

  it('accepts a transition without some of its promises', () => {
    expect(() => ignoreCancellation({})).not.toThrow();
  });
});
