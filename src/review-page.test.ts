// @vitest-environment jsdom
/** /review: what each person sees, and how new reports arrive. The day is invented (review-fixture.ts). */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { resetRelease } from './release.ts';
import { comment, FIXTURE_DAY, FIXTURE_NAMES, FIXTURE_POSTS, FIXTURE_PUBLISHED, line, post } from './review-fixture.ts';
import { promptGoogleSignIn } from './google-signin.ts';
import { sendSearch } from './search-log.ts';

vi.mock('./review-map.ts', () => ({}));
let signInWith: ((token: string, nonce: string) => void) | undefined;
vi.mock('./google-signin.ts', () => ({promptGoogleSignIn: vi.fn(async (onCredential: typeof signInWith) => {
  signInWith = onCredential;
})}));
vi.mock('./finder-lists-browser.ts', () => ({loadFinderListsInBrowser: async () => [[
  {name: 'Camano Head', kind: 'point', lon: -122.368, lat: 48.056, zoom: 11, otherNames: []},
  {name: 'Kayak Point', kind: 'point', lon: -122.367, lat: 48.133, zoom: 11, otherNames: []},
], [], []]}));

let me: unknown;
let posts: typeof FIXTURE_POSTS;
/** Every address fetched. */
let asked: string[];
/** The status /api/review/posts answers with, and the release the site says it serves. */
let status: number;
let served: string;
const askedPosts = () => asked.filter(url => url.startsWith('/api/review/posts'));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status});

beforeEach(() => {
  window.history.replaceState(null, '', `/review?d=${FIXTURE_DAY}`);
  posts = [FIXTURE_POSTS[0]!];
  asked = [];
  status = 200;
  served = 'one';
  resetRelease();
  signInWith = undefined;
  me = {user_id: 'u', contributor: {id: 1, name: 'Curator', curator: true}};
  vi.stubGlobal('fetch', async (input: string) => {
    const url = String(input);
    asked.push(url);
    if (url === '/release.json') return json({release: served});
    if (url === '/api/session') return json(me);
    if (url === '/api/me') return json(me);
    if (url.startsWith('/api/review/posts')) return status === 200 ? json({day: FIXTURE_DAY, posts}) : json({error: 'no'}, status);
    if (url === '/api/review/published') return json({reports: []});
    if (url.endsWith('manifest.json')) return json({version: 1, snapshot_taken_at: '2026-11-12T20:00:00Z', covered_through: FIXTURE_DAY});
    if (url.includes('/days/')) return json(FIXTURE_PUBLISHED);
    if (url.endsWith('animal-names.json')) return json(FIXTURE_NAMES);
    return json({}, 404);
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function open() {
  await import('./review-page.ts');
  const page = document.createElement('review-page') as HTMLElementTagNameMap['review-page'];
  document.body.append(page);
  return page;
}
const text = (root: ShadowRoot | Element) => root.textContent!.replace(/\s+/g, ' ');
const table = (page: Element) => page.shadowRoot!.querySelector('review-table')!.shadowRoot!;

describe('the review page', () => {
  test('signed out: asks to sign in, and asks for no posts', async () => {
    me = null;
    const page = await open();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('Sign in to see the day’s reports. They are for curators only.'));
    expect(page.shadowRoot!.querySelector('review-table')).toBeNull();
    expect(askedPosts()).toEqual([]);
  });

  test('signed in but no curator: one sentence', async () => {
    me = {user_id: 'u', contributor: {curator: false}};
    const page = await open();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('your account isn’t one'));
    expect(page.shadowRoot!.querySelector('review-table')).toBeNull();
    expect(askedPosts()).toEqual([]);
  });

  test('a curator sees the day’s reports, and new ones wait behind a bar', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelectorAll('tr.row').length).toBeGreaterThan(0));
    const before = table(page).querySelectorAll('tr.row').length;
    expect(text(table(page))).toContain('Orcas · Port Susan');
    expect(page.shadowRoot!.querySelector('.bar')).toBeNull();

    posts = FIXTURE_POSTS;
    document.dispatchEvent(new Event('visibilitychange'));
    const bar = await vi.waitFor(() => {
      const found = page.shadowRoot!.querySelector<HTMLButtonElement>('.bar');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(text(bar)).toContain('2 new reports');
    expect(table(page).querySelectorAll('tr.row')).toHaveLength(before);
    bar.click();
    await vi.waitFor(() => expect(table(page).querySelectorAll('tr.row')).toHaveLength(before + 2));
  });

  test('j selects the first report and k goes back, and the address follows', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
    press('j');
    press('j');
    press('k');
    await vi.waitFor(() => expect(table(page).querySelector('tr.selected')).toBe(table(page).querySelector('tr.row')));
    expect(named()).toBe(table(page).querySelector('tr.row')!.getAttribute('data-id'));
    press('Escape');
    expect(window.location.search).toBe(`?d=${FIXTURE_DAY}`);
  });

  test('each report and post links to Facebook in a new tab, and a press on the link selects nothing', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    const links = [...table(page).querySelectorAll<HTMLAnchorElement>('td.from a, tr.left-out a')];
    expect(links.length).toBeGreaterThan(1);
    for (const link of links) {
      expect(link.href).toContain('https://www.facebook.com/groups/1/posts/901/');
      expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);
    }
    const link = table(page).querySelector<HTMLAnchorElement>('td.from a')!;
    // jsdom would try to follow it.
    link.addEventListener('click', e => e.preventDefault());
    link.click();
    link.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    await page.updateComplete;
    expect(table(page).querySelector('tr.selected')).toBeNull();
  });

  const named = () => new URLSearchParams(window.location.search).get('r');
  const selectedRow = (page: Element) => table(page).querySelector('tr.selected')?.getAttribute('data-id') ?? null;
  const rowOf = (page: Element, id: string) => table(page).querySelector<HTMLTableRowElement>(`tr.row[data-id="${id}"]`)!;
  /** Stands in for the table's scrolling, which jsdom has none of. */
  const watchReveal = async () => {
    const {ReviewTable} = await import('./review-table.ts');
    return vi.spyOn(ReviewTable.prototype, 'reveal');
  };
  const openAt = (r: string) => window.history.replaceState(null, '', `/review?d=${FIXTURE_DAY}&r=${encodeURIComponent(r)}`);

  test('the report the address names is selected and scrolled to on load', async () => {
    const reveal = await watchReveal();
    openAt('facebook:4');
    const page = await shown();
    await vi.waitFor(() => expect(selectedRow(page)).toBe('facebook:4'));
    await vi.waitFor(() => expect(reveal).toHaveBeenCalledWith('facebook:4'));
    poll();
    await vi.waitFor(() => expect(askedPosts().length).toBeGreaterThan(2));
    expect(reveal).toHaveBeenCalledTimes(1);
    reveal.mockRestore();
  });

  test('an address that names only a report gets its day too, so the link keeps the day', async () => {
    try {
      vi.setSystemTime(new Date(`${FIXTURE_DAY}T20:00:00Z`)); // noon in Washington on the invented day, which the page takes as today
      window.history.replaceState(null, '', `/review?r=${encodeURIComponent('facebook:4')}`);
      const page = await shown();
      await vi.waitFor(() => expect(selectedRow(page)).toBe('facebook:4'));
      const params = new URLSearchParams(window.location.search);
      expect(params.get('d')).toBe(FIXTURE_DAY);
      expect(params.get('r')).toBe('facebook:4');
    } finally {
      vi.useRealTimers();
    }
  });

  test('selecting replaces the address, and a chosen date drops the report', async () => {
    const page = await shown();
    const before = window.history.length;
    rowOf(page, 'facebook:4').click();
    expect(named()).toBe('facebook:4');
    rowOf(page, 'maplify:1').click();
    expect(named()).toBe('maplify:1');
    expect(window.history.length).toBe(before);
    const field = page.shadowRoot!.querySelector<HTMLInputElement>('input[type=date]')!;
    field.value = '2026-11-11';
    field.dispatchEvent(new Event('blur'));
    expect(window.location.search).toBe('?d=2026-11-11');
  });

  test('a line of a post is named without any of its words, and found again by that name', async () => {
    const page = await shown();
    const line = [...table(page).querySelectorAll<HTMLTableRowElement>('tr.row')].find(r => r.dataset['id']!.includes('Kayak Point'))!;
    line.click();
    expect(named()).toMatch(/^facebook:line:[0-9a-f]{8}$/);
    const address = window.location.search;
    page.remove();
    window.history.replaceState(null, '', `/review${address}`);
    const again = await shown();
    await vi.waitFor(() => expect(selectedRow(again)).toBe(line.dataset['id']));
  });

  test('a report that isn’t on the day selects nothing', async () => {
    openAt('facebook:999');
    const page = await shown();
    await page.updateComplete;
    expect(selectedRow(page)).toBeNull();
  });

  test.each([false, true])('a report a later poll brings is selected only if nothing else is (%s)', async chose => {
    const reveal = await watchReveal();
    openAt('facebook:11');
    const page = await shown();
    if (chose) {
      rowOf(page, 'facebook:4').click();
      await vi.waitFor(() => expect(reveal).toHaveBeenCalled());
    }
    reveal.mockClear();
    posts = FIXTURE_POSTS;
    poll();
    const bar = await vi.waitFor(() => {
      const found = page.shadowRoot!.querySelector<HTMLButtonElement>('.bar');
      expect(found).not.toBeNull();
      return found!;
    });
    bar.click();
    await vi.waitFor(() => expect(rowOf(page, 'facebook:11')).not.toBeNull());
    await vi.waitFor(() => expect(selectedRow(page)).toBe(chose ? 'facebook:4' : 'facebook:11'));
    expect(reveal).not.toHaveBeenCalled();
    reveal.mockRestore();
  });

  const guideButton = (page: Element) => page.shadowRoot!.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!;
  const guide = (page: Element) => page.shadowRoot!.querySelector<HTMLElement>('[role="dialog"]');
  const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));

  test('the guide opens with focus, names the keys, and Esc closes it without clearing the selection', async () => {
    const page = await shown();
    rowOf(page, 'facebook:4').click();
    guideButton(page).click();
    const open = await vi.waitFor(() => {
      expect(guide(page)).not.toBeNull();
      expect(page.shadowRoot!.activeElement).toBe(guide(page));
      return guide(page)!;
    });
    expect(page.shadowRoot!.getElementById(open.getAttribute('aria-labelledby')!)!.textContent).toBe('How this page works');
    expect([...open.querySelectorAll('kbd')].map(k => k.textContent)).toEqual(['j', 'k', 'Esc', 'a', 'w', 'x', 'u', 'n', 'Esc', 'Option', 'Alt', 'Option', 'u', 'Enter']);
    escape();
    await vi.waitFor(() => expect(guide(page)).toBeNull());
    expect(page.shadowRoot!.activeElement).toBe(guideButton(page));
    expect(selectedRow(page)).toBe('facebook:4');
  });

  test.each(['its close button', 'a click outside'])('the guide closes on %s and returns focus', async how => {
    const page = await shown();
    guideButton(page).click();
    await vi.waitFor(() => expect(page.shadowRoot!.activeElement).toBe(guide(page)));
    guide(page)!.querySelector('p')!.click();
    await page.updateComplete;
    expect(guide(page)).not.toBeNull();
    if (how === 'a click outside') {
      (page.shadowRoot!.activeElement as HTMLElement).blur(); // as a browser does on a press elsewhere
      document.body.click();
    } else guide(page)!.querySelector('button')!.click();
    await vi.waitFor(() => expect(guide(page)).toBeNull());
    expect(page.shadowRoot!.activeElement).toBe(guideButton(page));
  });

  test('pointing at a report marks no other, and selecting marks only that one', async () => {
    const page = await shown();
    const marks = () => [...table(page).querySelectorAll('tr.row')].map(r => r.getAttribute('class')!.trim().replace(/\s+/g, ' '));
    const measured = rowOf(page, 'facebook:4'); // measured from an earlier report
    measured.dispatchEvent(new MouseEvent('mouseenter'));
    await page.updateComplete;
    expect(new Set(marks())).toEqual(new Set(['row']));
    measured.click();
    await vi.waitFor(() => expect(marks().filter(m => m !== 'row')).toEqual(['row selected']));
    expect(selectedRow(page)).toBe('facebook:4');
  });

  /** The account menu, opened. */
  const openMenu = async (page: Element) => {
    const menu = page.shadowRoot!.querySelector('account-menu')!;
    await menu.updateComplete;
    menu.shadowRoot!.querySelector<HTMLButtonElement>('.account')!.click();
    await menu.updateComplete;
    return menu.shadowRoot!;
  };
  const menuRow = (menu: ShadowRoot, words: string) => [...menu.querySelectorAll('button')].find(b => b.textContent!.trim() === words)!;

  test('says when sign-in can’t load', async () => {
    me = null;
    vi.mocked(promptGoogleSignIn).mockRejectedValueOnce(new Error('blocked'));
    const page = await open();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('press the account button'));
    const menu = await openMenu(page);
    expect(menu.textContent).toContain('For curators. Sign in to review a day.');
    menuRow(menu, 'Sign in with Google').click();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('Sign-in couldn’t load. An ad blocker may be blocking it.'));
  });

  test.each([['signed out', null], ['signed in', {user_id: 'u', contributor: {id: 1, name: 'Curator', curator: true}}]])(
    '%s: has the site’s header, with no page marked and the account menu at its end', async (_, who) => {
      me = who;
      const page = await open();
      await vi.waitFor(() => expect(page.shadowRoot!.querySelector(who ? 'review-table' : 'main p')).not.toBeNull());
      const header = page.shadowRoot!.querySelector('header.site-header')!;
      expect(header.querySelector('img')!.alt).toBe('SalishSea.io');
      expect([...header.querySelectorAll('nav.site-nav a')].map(a => a.getAttribute('aria-current'))).toEqual(['false', 'false', 'false']);
      expect(header.lastElementChild!.localName).toBe('account-menu');
      expect(page.shadowRoot!.querySelectorAll('h1')).toHaveLength(1);
    });

  test('the account menu’s Dark puts the choice on the page, and a key pressed in the menu decides nothing', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    const menu = await openMenu(page);
    menuRow(menu, 'Dark').click();
    expect(document.documentElement.dataset['theme']).toBe('dark');
    menuRow(menu, 'Dark').dispatchEvent(new KeyboardEvent('keydown', {key: 'j', bubbles: true, composed: true}));
    await page.updateComplete;
    expect(table(page).querySelector('tr.selected')).toBeNull();
    menuRow(menu, 'Device').click();
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });

  test('signing out from the account menu leaves nothing of the day', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    menuRow(await openMenu(page), 'Sign out').click();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('Sign in to see the day’s reports'));
    expect(asked).toContain('/api/session');
    expect(page.shadowRoot!.querySelector('review-table')).toBeNull();
  });

  /** The very same elements, not ones that look alike. */
  const same = (now: (Element | null)[], before: (Element | null)[]) => now.forEach((element, i) => {
    expect(element).not.toBeNull();
    expect(element).toBe(before[i]);
  });

  const tab = (page: Element, label: string) =>
    [...page.shadowRoot!.querySelectorAll<HTMLAnchorElement>('nav.tabs a')].find(a => a.textContent === label)!;
  /** A click on a link; says whether the page took it, so that the browser loads none. */
  const click = (link: HTMLAnchorElement, extra: MouseEventInit = {}) => {
    const event = new MouseEvent('click', {bubbles: true, composed: true, cancelable: true, button: 0, ...extra});
    let taken = false;
    // Read after the page's own listener, and then stopped: jsdom can't load a page.
    window.addEventListener('click', e => { taken = e.defaultPrevented; e.preventDefault(); }, {once: true});
    link.dispatchEvent(event);
    return taken;
  };

  test('a press on a tab switches inside the page, keeping what the tabs share, and Back returns', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'j', bubbles: true}));
    await page.updateComplete;
    const selected = () => table(page).querySelector('tr.selected')?.getAttribute('data-id');
    const chosen = selected();
    const shared = () => ['header.site-header', 'nav.tabs', 'review-table', 'review-map'].map(s => page.shadowRoot!.querySelector(s));
    const before = shared();

    const inert = () => page.shadowRoot!.querySelector('.curate')!.hasAttribute('inert');
    expect(inert()).toBe(false);
    expect(click(tab(page, 'ONCG Posts'))).toBe(true);
    await vi.waitFor(() => expect(page.shadowRoot!.querySelector('review-posts')).not.toBeNull());
    expect(new URLSearchParams(window.location.search).get('view')).toBe('posts');
    same(shared(), before);
    expect(page.shadowRoot!.querySelector('.curate.away')).not.toBeNull();
    // Nothing of the table or the map shows, takes a press or takes focus, whatever their own styles say.
    expect(page.shadowRoot!.querySelector('.curate')!.hasAttribute('inert')).toBe(true);
    expect((customElements.get('review-page') as unknown as {styles: {cssText: string}[]}).styles.map(s => s.cssText).join(''))
      .toMatch(/\.curate\.away \{[^}]*opacity: 0;/);
    // No key decides a report that isn't shown.
    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'j', bubbles: true}));
    await page.updateComplete;
    expect(selected()).toBe(chosen);

    window.history.back();
    await vi.waitFor(() => expect(page.shadowRoot!.querySelector('review-posts')).toBeNull());
    expect(window.location.search).not.toContain('view=posts');
    expect(page.shadowRoot!.querySelector('.curate.away')).toBeNull();
    expect(inert()).toBe(false);
    same(shared(), before);
    expect(selected()).toBe(chosen);
  });

  const addressOf = (page: Element, id: string) => {
    rowOf(page, id).click();
    return vi.waitFor(() => {
      const found = named();
      expect(found).not.toBeNull();
      expect(selectedRow(page)).toBe(id);
      return found!;
    });
  };
  const posted = (page: Element) => vi.waitFor(() => expect(page.shadowRoot!.querySelector('review-posts')).not.toBeNull());
  const curating = (page: Element) => vi.waitFor(() => {
    expect(page.shadowRoot!.querySelector('review-posts')).toBeNull();
    expect(page.shadowRoot!.querySelector('.curate.away')).toBeNull();
  });

  test('Back to an address naming another report of the shown day selects it', async () => {
    const page = await shown();
    const first = await addressOf(page, 'facebook:4');
    // A second entry of the same day, naming no report until one is chosen on it.
    window.history.pushState(null, '', `/review?d=${FIXTURE_DAY}`);
    const other = [...table(page).querySelectorAll('tr.row')].map(r => r.getAttribute('data-id')!).find(id => id !== 'facebook:4' && id.startsWith('facebook:'))!;
    await addressOf(page, other);
    window.history.back();
    await vi.waitFor(() => expect(selectedRow(page)).toBe('facebook:4'));
    expect(named()).toBe(first);
  });

  test('Back to an address of the shown day naming no report selects none', async () => {
    const page = await shown();
    window.history.pushState(null, '', `/review?d=${FIXTURE_DAY}`);
    await addressOf(page, 'facebook:4');
    window.history.back();
    await vi.waitFor(() => expect(named()).toBeNull());
    await vi.waitFor(() => expect(selectedRow(page)).toBeNull());
  });

  test('Back over a change of day on the other tab selects the report again', async () => {
    const page = await shown();
    const chosen = await addressOf(page, 'facebook:4');
    click(tab(page, 'ONCG Posts'));
    await posted(page);
    window.history.pushState(null, '', '/review?d=2026-11-11');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await curating(page);
    expect(page.shadowRoot!.querySelector<HTMLInputElement>('input[type=date]')!.value).toBe('2026-11-11');
    window.history.back();
    await posted(page);
    window.history.back();
    await curating(page);
    expect(named()).toBe(chosen);
    await vi.waitFor(() => expect(selectedRow(page)).toBe('facebook:4'));
  });

  test('a popstate that changes the day reads that day', async () => {
    const page = await shown();
    asked = [];
    window.history.pushState(null, '', '/review?d=2026-11-11');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await vi.waitFor(() => expect(askedPosts()).toContain('/api/review/posts?day=2026-11-11'));
    expect(page.shadowRoot!.querySelector<HTMLInputElement>('input[type=date]')!.value).toBe('2026-11-11');
  });

  test('a notice’s “Show it” goes from the other tab to its report on Curate', async () => {
    const page = await shown();
    click(tab(page, 'ONCG Posts'));
    await posted(page);
    Object.assign(page, {notice: {row: 'facebook:4', text: 'A move isn’t saved.'}});
    await page.updateComplete;
    const press = await vi.waitFor(() => {
      const found = [...page.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent!.trim() === 'Show it')!;
      expect(found).toBeDefined();
      return found;
    });
    press.click();
    await curating(page);
    await vi.waitFor(() => expect(selectedRow(page)).toBe('facebook:4'));
    expect(window.location.search).not.toContain('view=posts');
    expect(named()).not.toBeNull();
  });

  test('a tab whose address differs only in the order of its parameters adds no history entry', async () => {
    window.history.replaceState(null, '', `/review?d=${FIXTURE_DAY}&view=posts`);
    const page = await open();
    await posted(page);
    const link = tab(page, 'ONCG Posts');
    link.href = `/review?view=posts&d=${FIXTURE_DAY}`;
    const before = window.history.length;
    expect(click(link)).toBe(true);
    expect(window.history.length).toBe(before);
  });

  test('keys pressed while the account menu is open decide nothing, though focus stayed outside it', async () => {
    const page = await shown();
    await addressOf(page, 'facebook:4');
    await openMenu(page);
    const menu = page.shadowRoot!.querySelector('account-menu')!;
    const press = (key: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
    asked = [];
    for (const key of ['j', 'a', 'w', 'x', 'n']) press(key);
    await page.updateComplete;
    expect(selectedRow(page)).toBe('facebook:4');
    expect(asked).toEqual([]);
    press('Escape');
    expect(menu.open).toBe(false);
    expect(selectedRow(page)).toBe('facebook:4');
    expect(named()).not.toBeNull();
  });

  test('the Curate tab reads the day when the page opened on the other', async () => {
    window.history.replaceState(null, '', `/review?view=posts&d=${FIXTURE_DAY}`);
    const page = await open();
    await vi.waitFor(() => expect(page.shadowRoot!.querySelector('review-posts')).not.toBeNull());
    expect(page.shadowRoot!.querySelector('review-map')).toBeNull();
    expect(askedPosts()).toEqual([]);
    click(tab(page, 'Curate'));
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
  });

  test('a tab pressed with a key held is left to the browser', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    expect(click(tab(page, 'ONCG Posts'), {metaKey: true})).toBe(false);
    expect(window.location.search).not.toContain('view=posts');
  });

  test('a day that fails to load says so without the answer’s words', async () => {
    const fetched = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string) => String(input).startsWith('/api/review') ? new Response('{"error":"Wren wrote this"}', {status: 500}) : fetched(input));
    const log = vi.spyOn(console, 'error');
    const page = await open();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('We couldn’t read this day'));
    expect(text(page.shadowRoot!)).not.toContain('Wren');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  const poll = () => document.dispatchEvent(new Event('visibilitychange'));
  const shown = async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    return page;
  };

  test.each([[401, 'Sign in to see the day’s reports'], [403, 'your account isn’t one']])('a %i mid-session clears the day', async (code, says) => {
    const page = await shown();
    status = code;
    poll();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain(says));
    expect(page.shadowRoot!.querySelector('review-table')).toBeNull();
    expect(text(page.shadowRoot!)).not.toContain('Camano');
  });

  test('a chosen date is loaded with the day after it, and put in the address once', async () => {
    const page = await shown();
    const field = page.shadowRoot!.querySelector<HTMLInputElement>('input[type=date]')!;
    const before = window.history.length;
    asked = [];
    // A year half typed is before the earliest day.
    field.value = '0002-11-11';
    field.dispatchEvent(new Event('change'));
    field.value = '2026-11-11';
    field.dispatchEvent(new Event('change'));
    expect(window.location.search).toBe(`?d=${FIXTURE_DAY}`);
    field.dispatchEvent(new Event('blur'));
    expect(window.location.search).toBe('?d=2026-11-11');
    expect(window.history.length).toBe(before + 1);
    await vi.waitFor(() => expect(askedPosts()).toEqual(['/api/review/posts?day=2026-11-11', '/api/review/posts?day=2026-11-12']));
  });

  test('a post first sent after Pacific midnight is on the day its reports happened', async () => {
    const night = post('909', [line('Wednesday, November 11th - ORCAS (Port Susan)', 0)], [comment('91', 'Wren Example', '00:10', '23:40 orcas off Camano Head')]);
    const fetched = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string) => String(input).startsWith('/api/review/posts')
      ? json({posts: String(input).endsWith('2026-11-12') ? [night] : []}) : fetched(input));
    window.history.replaceState(null, '', '/review?d=2026-11-11');
    const page = await shown();
    expect(table(page).querySelector('tr.row[data-id="facebook:91"]')).not.toBeNull();
  });

  test('says when the site has been deployed since the page loaded', async () => {
    const page = await shown();
    const reload = vi.fn();
    page.reload = reload;
    served = 'two';
    poll();
    const bar = await vi.waitFor(() => {
      const found = [...page.shadowRoot!.querySelectorAll<HTMLButtonElement>('.bar')].find(b => text(b).includes('has been updated'));
      expect(found).toBeDefined();
      return found!;
    });
    page.requestUpdate();
    bar.click();
    expect(reload).toHaveBeenCalled();
  });

  test('reloads after signing in, to leave Google’s script behind', async () => {
    me = null;
    const page = await open();
    const reload = vi.fn();
    page.reload = reload;
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('press the account button'));
    menuRow(await openMenu(page), 'Sign in with Google').click();
    await vi.waitFor(() => expect(signInWith).toBeDefined());
    me = {user_id: 'u', contributor: {curator: true}};
    signInWith!('token', 'nonce');
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
  });

  test('records no search typed on it', async () => {
    await open();
    asked = [];
    sendSearch({query: 'wren', results: 0, chosen_kind: null, chosen_label: null, page: 'review'});
    expect(asked).not.toContain('/api/searches');
  });
});
