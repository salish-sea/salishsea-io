// @vitest-environment jsdom
/** /review: what each person sees, and how new reports arrive. The day is invented (review-fixture.ts). */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { FIXTURE_DAY, FIXTURE_NAMES, FIXTURE_POSTS, FIXTURE_PUBLISHED } from './review-fixture.ts';

vi.mock('./review-map.ts', () => ({}));
vi.mock('./google-signin.ts', () => ({drawGoogleButton: vi.fn(async (parent: HTMLElement) => { parent.append(document.createElement('button')); })}));
vi.mock('./finder-lists-browser.ts', () => ({loadFinderListsInBrowser: async () => [[
  {name: 'Camano Head', kind: 'point', lon: -122.368, lat: 48.056, zoom: 11, otherNames: []},
  {name: 'Kayak Point', kind: 'point', lon: -122.367, lat: 48.133, zoom: 11, otherNames: []},
], [], []]}));

let me: unknown;
let posts: typeof FIXTURE_POSTS;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status});

beforeEach(() => {
  window.history.replaceState(null, '', `/review?d=${FIXTURE_DAY}`);
  posts = [FIXTURE_POSTS[0]!];
  me = {user_id: 'u', contributor: {id: 1, name: 'Curator', curator: true}};
  vi.stubGlobal('fetch', async (input: string) => {
    const url = String(input);
    if (url === '/api/me') return json(me);
    if (url.startsWith('/api/review/posts')) return json({day: FIXTURE_DAY, posts});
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
  });

  test('signed in but no curator: one sentence', async () => {
    me = {user_id: 'u', contributor: {curator: false}};
    const page = await open();
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain('your account isn’t one'));
    expect(page.shadowRoot!.querySelector('review-table')).toBeNull();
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
});
