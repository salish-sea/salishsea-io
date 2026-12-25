// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import './share-button.ts';
import type { ShareButton } from './share-button.ts';

async function mount() {
  const button = document.createElement('share-button') as ShareButton;
  document.body.append(button);
  await button.updateComplete;
  return button;
}

const status = (button: ShareButton) => button.shadowRoot!.querySelector('[role="status"]')!.textContent!.trim();

/** Press the button, and let the share or the copy it starts finish. */
async function press(button: ShareButton) {
  button.shadowRoot!.querySelector('button')!.click();
  await vi.advanceTimersByTimeAsync(0);
  await button.updateComplete;
}

/** jsdom has neither a share sheet nor a clipboard; give it the ones a test needs. */
function browser({ share, writeText }: { share?: (data: ShareData) => Promise<void>, writeText?: (text: string) => Promise<void> }) {
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText && { writeText } });
}

const rejects = (name: string) => () => Promise.reject(new DOMException('no', name));

describe('share-button (decision 150)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.title = 'The map';
    window.history.replaceState(null, '', '/?d=2026-12-25');
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('is a button named for what it does, with an empty status region beside it', async () => {
    const button = await mount();
    expect(button.shadowRoot!.querySelector('button')!.getAttribute('aria-label')).toBe('Share this page');
    expect(status(button)).toBe('');
  });

  it('hands the share sheet the title and the address the page has when pressed', async () => {
    const share = vi.fn(() => Promise.resolve());
    const writeText = vi.fn(() => Promise.resolve());
    browser({ share, writeText });
    const button = await mount();
    window.history.replaceState(null, '', '/?d=2026-12-24&o=abc');
    await press(button);
    expect(share).toHaveBeenCalledWith({ title: 'The map', url: `${window.location.origin}/?d=2026-12-24&o=abc` });
    expect(writeText).not.toHaveBeenCalled();
    expect(status(button)).toBe('');
  });

  it('lets the page bring its address up to date before reading it', async () => {
    const share = vi.fn(() => Promise.resolve());
    browser({ share });
    const button = await mount();
    // As the map does with a move it hasn't written yet.
    const write = () => window.history.replaceState(null, '', '/?d=2026-12-25&x=1&y=2&z=9');
    document.addEventListener('before-share', write, { once: true });
    await press(button);
    expect(share).toHaveBeenCalledWith({ title: 'The map', url: `${window.location.origin}/?d=2026-12-25&x=1&y=2&z=9` });
  });

  it('does nothing more when the visitor closes the share sheet', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    browser({ share: rejects('AbortError'), writeText });
    const button = await mount();
    await press(button);
    expect(writeText).not.toHaveBeenCalled();
    expect(status(button)).toBe('');
  });

  it('when the share sheet fails, says to press again, and the next press copies without the sheet', async () => {
    const share = vi.fn(rejects('DataError'));
    const writeText = vi.fn(() => Promise.resolve());
    browser({ share, writeText });
    const button = await mount();
    await press(button);
    // Not copied on the press the sheet used up: Safari would refuse it.
    expect(writeText).not.toHaveBeenCalled();
    expect(status(button)).toBe('Press again to copy the link');
    await press(button);
    expect(share).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(status(button)).toBe('Link copied');
  });

  it('after the share sheet has failed, a copy that fails says so', async () => {
    browser({ share: rejects('DataError'), writeText: rejects('NotAllowedError') });
    const button = await mount();
    await press(button);
    await press(button);
    expect(status(button)).toBe("Couldn't copy the link");
  });

  it('ignores a press while the share sheet is open', async () => {
    let close = () => {};
    const share = vi.fn(() => new Promise<void>(resolve => { close = resolve; }));
    const writeText = vi.fn(() => Promise.resolve());
    browser({ share, writeText });
    const button = await mount();
    await press(button);
    await press(button);
    expect(share).toHaveBeenCalledTimes(1);
    expect(writeText).not.toHaveBeenCalled();
    close();
    await vi.advanceTimersByTimeAsync(0);
    await press(button);
    expect(share).toHaveBeenCalledTimes(2);
  });

  it('without a share sheet, copies the address and says so for a moment', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    browser({ writeText });
    const button = await mount();
    await press(button);
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(status(button)).toBe('Link copied');
    await vi.advanceTimersByTimeAsync(1199);
    expect(status(button)).toBe('Link copied');
    await vi.advanceTimersByTimeAsync(1);
    await button.updateComplete;
    expect(status(button)).toBe('');
  });

  it.each([
    ['refuses', rejects('NotAllowedError')],
    ['is missing', undefined],
  ])('says so when the clipboard %s', async (_, writeText) => {
    browser({ writeText });
    const button = await mount();
    await press(button);
    expect(status(button)).toBe("Couldn't copy the link");
  });
});
