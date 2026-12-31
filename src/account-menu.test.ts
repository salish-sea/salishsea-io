// @vitest-environment jsdom
import { ContextProvider } from '@lit/context';
import { afterEach, describe, expect, it, vi } from 'vitest';
import './account-menu.ts';
import { promptGoogleSignIn, type CredentialHandler } from './google-signin.ts';
import { choose } from './theme.ts';

vi.mock('./google-signin.ts', () => ({promptGoogleSignIn: vi.fn(async () => {})}));
import type { AccountMenu } from './account-menu.ts';
import { contributorContext, userContext } from './identity.ts';
import type { Contributor, Occurrence } from './types.ts';

/** The menu inside a provider of who is signed in, as `<salish-sea>` provides it. */
async function mount(signedIn: Partial<Contributor> | null, lastOwnOccurrence: Partial<Occurrence> | null = null) {
  const host = document.createElement('div');
  new ContextProvider(host, { context: userContext, initialValue: signedIn ? { id: 'u1' } : undefined });
  new ContextProvider(host, { context: contributorContext, initialValue: (signedIn ?? undefined) as Contributor | undefined });
  document.body.append(host);
  const menu = document.createElement('account-menu') as AccountMenu;
  menu.lastOwnOccurrence = lastOwnOccurrence as Occurrence | null;
  host.append(menu);
  await menu.updateComplete;
  return menu;
}

const $ = (menu: AccountMenu, selector: string) => menu.shadowRoot!.querySelector<HTMLElement>(selector);
const rows = (menu: AccountMenu) => [...menu.shadowRoot!.querySelectorAll('.row')].map(r => r.textContent!.replace(/\s+/g, ' ').trim());

async function open(menu: AccountMenu) {
  $(menu, '.account')!.click();
  await menu.updateComplete;
}

/** The next event of this type the menu raises. */
const next = (menu: AccountMenu, type: string) => new Promise<Event>(resolve => menu.addEventListener(type, resolve, { once: true }));

describe('account-menu (GH #644)', () => {
  afterEach(() => document.body.replaceChildren());

  it('signed out: an outline person, and a menu that offers to sign in, raising log-in', async () => {
    const menu = await mount(null);
    expect($(menu, '.account img')).toBeNull();
    expect($(menu, '.account')!.getAttribute('aria-label')).toBe('Account');
    expect($(menu, '.menu')).toBeNull();
    await open(menu);
    expect(rows(menu)).toEqual(['Sign in with Google']);
    const raised = next(menu, 'log-in');
    $(menu, '.row')!.click();
    expect((await raised).bubbles).toBe(true);
    await menu.updateComplete;
    expect($(menu, '.menu')).toBeNull();
  });

  it('signed in: your picture, your name, your last sighting, and sign out, raising log-out', async () => {
    const last = { id: 'native:1', observed_at: '2026-10-06T20:00:00+00:00' };
    const menu = await mount({ name: 'Peter', picture: 'https://example.org/p.jpg', editor: true }, last);
    expect($(menu, '.account img.avatar')!.getAttribute('src')).toBe('https://example.org/p.jpg');
    expect($(menu, '.account')!.getAttribute('aria-label')).toBe('Account: Peter');
    await open(menu);
    expect($(menu, '.identity')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Peter Editor');
    expect(rows(menu)).toEqual(['Your last sighting · Oct 6, 2026', 'Sign out']);
    const focused = next(menu, 'focus-occurrence');
    ($(menu, '.row') as HTMLButtonElement).click();
    expect((await focused as CustomEvent).detail).toBe(last);
    await open(menu);
    const out = next(menu, 'log-out');
    (menu.shadowRoot!.querySelectorAll('.row')[1] as HTMLButtonElement).click();
    await out;
  });

  it('a picture that will not load gives way to the outline person', async () => {
    const menu = await mount({ name: 'Peter', picture: 'https://example.org/gone.jpg', editor: false });
    $(menu, '.account img')!.dispatchEvent(new Event('error'));
    await menu.updateComplete;
    expect($(menu, '.account img')).toBeNull();
    expect($(menu, '.account svg')).not.toBeNull();
  });

  it('a new picture is tried even after another failed', async () => {
    const menu = await mount({ name: 'Peter', picture: 'https://example.org/gone.jpg', editor: false });
    $(menu, '.account img')!.dispatchEvent(new Event('error'));
    await menu.updateComplete;
    (menu as unknown as { contributor: Partial<Contributor> }).contributor = { name: 'Peter', picture: 'https://example.org/new.jpg' };
    await menu.updateComplete;
    expect($(menu, '.account img')!.getAttribute('src')).toBe('https://example.org/new.jpg');
  });

  it('a click elsewhere, or Escape, closes the menu', async () => {
    const menu = await mount(null);
    await open(menu);
    document.body.click();
    await menu.updateComplete;
    expect($(menu, '.menu')).toBeNull();
    await open(menu);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await menu.updateComplete;
    expect($(menu, '.menu')).toBeNull();
  });

  it.each([['signed out', null], ['signed in', {name: 'Ada'}]])('%s: offers light, dark or the device\'s own, and shows the choice', async (_, who) => {
    const menu = await mount(who);
    await open(menu);
    const choices = () => [...menu.shadowRoot!.querySelectorAll<HTMLButtonElement>('.choices button')];
    const chosen = () => choices().filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent);
    expect(choices().map(b => b.textContent)).toEqual(['Device', 'Light', 'Dark']);
    expect(chosen()).toEqual(['Device']);
    choices()[2]!.click();
    await new Promise(resolve => setTimeout(resolve));
    await menu.updateComplete;
    expect(document.documentElement.dataset['theme']).toBe('dark');
    // Still open, so the page can be seen to change and changed back.
    expect(chosen()).toEqual(['Dark']);
    choices()[0]!.click();
    await new Promise(resolve => setTimeout(resolve));
    await menu.updateComplete;
    expect(chosen()).toEqual(['Device']);
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });
});

describe('signing in from the menu', () => {
  afterEach(() => document.body.replaceChildren());

  /** The menu after `logIn`, with what it gave Google and got back. */
  async function asked() {
    // Google's library styles the button only in an element that is already in the document.
    const draw = vi.fn((parent: HTMLElement) => {
      expect(parent.isConnected).toBe(true);
      parent.append(document.createElement('button'));
    });
    vi.mocked(promptGoogleSignIn).mockResolvedValueOnce(draw);
    const menu = await mount(null);
    const onCredential = vi.fn();
    await menu.logIn(onCredential);
    const [credential, notDisplayed] = vi.mocked(promptGoogleSignIn).mock.lastCall as [CredentialHandler, () => void];
    return {menu, draw, onCredential, credential, notDisplayed};
  }

  it('has Google’s button where the row was at the next opening, though Google never reports', async () => {
    const {menu, draw, onCredential, credential} = await asked();
    await menu.updateComplete;
    expect($(menu, '.menu')).toBeNull();
    await open(menu);
    expect(draw).toHaveBeenCalledWith($(menu, '.google'), 'light');
    expect(rows(menu)).toEqual([]);
    credential('token', 'nonce');
    expect(onCredential).toHaveBeenCalledWith('token', 'nonce');
    // The spent button goes: another try asks Google again.
    await menu.updateComplete;
    expect($(menu, '.google')).toBeNull();
    expect(rows(menu)).toEqual(['Sign in with Google']);
  });

  it('draws Google’s button again, black, when the page turns dark while the menu is open', async () => {
    const {menu, draw} = await asked();
    await open(menu);
    expect(draw).toHaveBeenLastCalledWith($(menu, '.google'), 'light');
    try {
      choose('dark');
      await vi.waitFor(() => expect(draw).toHaveBeenLastCalledWith($(menu, '.google'), 'dark'));
      expect($(menu, '.google')!.childElementCount).toBe(1);
    } finally {
      choose('device');
    }
  });

  it('opens by itself when Google says it showed no prompt, and says so on the element', async () => {
    const {menu, notDisplayed} = await asked();
    expect(menu.hasAttribute('open')).toBe(false);
    notDisplayed();
    await menu.updateComplete;
    expect($(menu, '.google button')).not.toBeNull();
    expect(menu.hasAttribute('open')).toBe(true);
  });

  it('keeps Esc from the page while open', async () => {
    const menu = await mount(null);
    await open(menu);
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.removeEventListener('keydown', heard);
    expect(menu.open).toBe(false);
    expect(heard).not.toHaveBeenCalled();
  });

  it('says why this page would have you sign in', async () => {
    const menu = await mount(null);
    menu.signedOutNote = 'For curators.';
    await open(menu);
    expect($(menu, '.status')!.textContent).toBe('For curators.');
  });
});
