// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactiveControllerHost } from 'lit';
import { choose, currentChoice, currentScheme, SchemeController, THEME_KEY } from './theme.ts';

const root = document.documentElement;
const settled = () => new Promise(resolve => setTimeout(resolve));

/** A device whose setting a test can change. */
function device(dark: boolean) {
  const query = Object.assign(new EventTarget(), {matches: dark});
  vi.stubGlobal('matchMedia', () => query);
  return (now: boolean) => { query.matches = now; query.dispatchEvent(new Event('change')); };
}

const following = () => {
  const requestUpdate = vi.fn();
  const controller = new SchemeController({addController() {}, requestUpdate} as unknown as ReactiveControllerHost);
  controller.hostConnected();
  return {controller, requestUpdate};
};

afterEach(() => {
  delete root.dataset['theme'];
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("the page's scheme (decision 155)", () => {
  it("is the device's until a choice is made, and the device's again when it is taken back", () => {
    device(true);
    expect([currentChoice(), currentScheme()]).toEqual(['device', 'dark']);
    choose('light');
    expect([currentChoice(), currentScheme(), localStorage.getItem(THEME_KEY)]).toEqual(['light', 'light', 'light']);
    choose('device');
    expect([currentChoice(), currentScheme(), localStorage.getItem(THEME_KEY)]).toEqual(['device', 'dark', null]);
  });

  it('changes with the device under a component, but not under a choice', async () => {
    const turn = device(false);
    const {controller, requestUpdate} = following();
    turn(true);
    expect(controller.scheme).toBe('dark');
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    choose('dark');
    await settled();
    // The same colours, but the switch has to show the new choice.
    expect([controller.scheme, controller.choice]).toEqual(['dark', 'dark']);
    expect(requestUpdate).toHaveBeenCalledTimes(2);
    turn(false);
    expect(controller.scheme).toBe('dark');
    expect(requestUpdate).toHaveBeenCalledTimes(2);
  });

  it('is read again when a component comes back to the page', async () => {
    const turn = device(false);
    const {controller, requestUpdate} = following();
    controller.hostDisconnected();
    turn(true);
    await settled();
    expect(requestUpdate).not.toHaveBeenCalled();
    controller.hostConnected();
    expect(controller.scheme).toBe('dark');
  });

  it('holds until the page is left in a browser that refuses to save it', () => {
    device(false);
    vi.stubGlobal('localStorage', {setItem() { throw new Error('refused'); }, clear() {}});
    expect(() => choose('dark')).not.toThrow();
    expect(currentScheme()).toBe('dark');
  });
});
