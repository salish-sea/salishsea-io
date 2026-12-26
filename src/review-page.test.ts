// @vitest-environment jsdom
/** /review: what each person sees, and how new reports arrive. The day is invented (review-fixture.ts). */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { resetRelease } from './release.ts';
import { comment, FIXTURE_DAY, FIXTURE_NAMES, FIXTURE_POSTS, FIXTURE_PUBLISHED, line, post } from './review-fixture.ts';
import { sendSearch } from './search-log.ts';

vi.mock('./review-map.ts', () => ({}));
let signInWith: ((token: string, nonce: string) => void) | undefined;
vi.mock('./google-signin.ts', () => ({drawGoogleButton: vi.fn(async (parent: HTMLElement, onCredential: typeof signInWith) => {
  signInWith = onCredential;
  parent.append(document.createElement('button'));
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
  test('signed out: says whose it is and offers to sign in, and asks for no posts', async () => {
    me = null;
    const page = await open();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('This page is for curators'));
    expect(page.shadowRoot!.querySelector('button')).not.toBeNull();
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

  test('j selects the first report and k goes back; only the day is in the address', async () => {
    const page = await open();
    await vi.waitFor(() => expect(table(page).querySelector('tr.row')).not.toBeNull());
    const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
    press('j');
    press('j');
    press('k');
    await vi.waitFor(() => expect(table(page).querySelector('tr.selected')).toBe(table(page).querySelector('tr.row')));
    expect(window.location.search).toBe(`?d=${FIXTURE_DAY}`);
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

  test.each([[401, 'This page is for curators'], [403, 'your account isn’t one']])('a %i mid-session clears the day', async (code, says) => {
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
    await vi.waitFor(() => expect(signInWith).toBeDefined());
    me = {user_id: 'u', contributor: {curator: true}};
    signInWith!('token', 'nonce');
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
  });

  test('the hover ends when the pointer leaves a report’s row', async () => {
    const page = await shown();
    const inner = page.shadowRoot!.querySelector('review-table')!;
    const row = table(page).querySelector('tr.row')!;
    row.dispatchEvent(new MouseEvent('mouseenter'));
    await vi.waitFor(() => expect(inner.hover).toBe(row.getAttribute('data-id')));
    row.dispatchEvent(new MouseEvent('mouseleave'));
    await vi.waitFor(() => expect(inner.hover).toBeNull());
  });

  test('records no search typed on it', async () => {
    await open();
    asked = [];
    sendSearch({query: 'wren', results: 0, chosen_kind: null, chosen_label: null, page: 'review'});
    expect(asked).not.toContain('/api/searches');
  });
});
