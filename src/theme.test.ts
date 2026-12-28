// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactiveControllerHost } from 'lit';
import { SchemeController, THEME_KEY } from './theme.ts';

const root = document.documentElement;
const settled = () => new Promise(resolve => setTimeout(resolve));
const following = () => {
  const requestUpdate = vi.fn();
  const controller = new SchemeController({addController() {}, requestUpdate} as unknown as ReactiveControllerHost);
  controller.hostConnected();
  return {controller, requestUpdate};
};

afterEach(() => { delete root.dataset['theme']; });

describe('the page\'s scheme (decision 155)', () => {
  it('is light unless the root says dark, and a component hears of a change', async () => {
    const {controller, requestUpdate} = following();
    expect(controller.scheme).toBe('light');
    root.dataset['theme'] = 'light';
    await settled();
    expect(requestUpdate).not.toHaveBeenCalled();
    root.dataset['theme'] = 'dark';
    await settled();
    expect(controller.scheme).toBe('dark');
    expect(requestUpdate).toHaveBeenCalledTimes(1);
  });

  it('is read again when a component comes back to the page', async () => {
    const {controller, requestUpdate} = following();
    controller.hostDisconnected();
    root.dataset['theme'] = 'dark';
    await settled();
    expect(requestUpdate).not.toHaveBeenCalled();
    controller.hostConnected();
    expect(controller.scheme).toBe('dark');
  });

  it('follows a choice made in another tab, and one taken back', () => {
    following();
    const tab = (key: string | null, newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', {key, newValue}));
    tab(THEME_KEY, 'dark');
    expect(root.dataset['theme']).toBe('dark');
    tab('something else', 'light');
    expect(root.dataset['theme']).toBe('dark');
    tab(THEME_KEY, 'neither');
    expect(root.dataset['theme']).toBeUndefined();
    tab(THEME_KEY, 'dark');
    tab(null, null);
    expect(root.dataset['theme']).toBeUndefined();
  });
});
