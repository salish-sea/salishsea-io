// @vitest-environment jsdom
/** The review's Facebook posts tab: every name and title here is invented. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { PostSummary } from './facebook-post-list.ts';

vi.mock('./review-map.ts', () => ({}));

let asked: string[];
let status: number;
let posts: PostSummary[];
let curator: boolean;
/** Held answers to the list's requests, when a test wants to give them out of order. */
let held: ((answer: Response) => void)[] | null;

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2026-11-14T20:00:00Z')});
  window.history.replaceState(null, '', '/review?view=posts&d=2026-11-12');
  asked = [];
  status = 200;
  curator = true;
  held = null;
  posts = [
    {post_id: '901', group_id: '7', first_line: {text: 'Thursday, November 12th - ORCAS (Port Susan)', first_seen_at: '2026-11-12T18:00:00.000000Z'},
      comments: 12, first_sent_at: '2026-11-12T18:00:00.000000Z', last_sent_at: '2026-11-13T17:05:00.000000Z',
      complete_at: '2026-11-13T17:05:00.000000Z', sent_by: {id: 2, name: 'Wren Example'}},
    {post_id: '902', group_id: '7', first_line: {text: 'Thursday, November 12th - GROUP THREE ORCAS (Hood Canal)', first_seen_at: '2026-11-12T19:00:00.000000Z'},
      comments: 4, first_sent_at: '2026-11-12T19:00:00.000000Z', last_sent_at: '2026-11-12T19:00:00.000000Z',
      complete_at: null, sent_by: null},
  ];
  vi.stubGlobal('fetch', async (input: string) => {
    const url = String(input);
    asked.push(url);
    if (url === '/api/me') return new Response(JSON.stringify({user_id: 'u', contributor: {id: 1, name: 'Curator', curator}}));
    if (url === '/api/review/post-list' && held) return new Promise<Response>(answer => held!.push(answer));
    if (url === '/api/review/post-list') return new Response(JSON.stringify(status === 200 ? {posts} : {error: 'no'}), {status});
    return new Response('{}', {status: 404});
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const text = (e: Element | ShadowRoot) => e.textContent!.replace(/\s+/g, ' ').trim();
async function open() {
  await import('./review-page.ts');
  const page = document.createElement('review-page');
  document.body.append(page);
  return page.shadowRoot!;
}
async function openList() {
  const page = await open();
  return vi.waitFor(() => {
    const list = page.querySelector('review-posts')?.shadowRoot;
    expect(list?.querySelector('tr.post, .problem')).toBeTruthy();
    return {page, list: list!};
  });
}

test('lists each post with its link, last send, sender and status, and reads no day', async () => {
  const {page, list} = await openList();
  expect(page.querySelector('.tabs [aria-current=page]')!.textContent).toBe('Facebook posts');
  expect([...page.querySelectorAll('.tabs a')].map(a => a.getAttribute('href'))).toEqual(['/review?d=2026-11-12', '/review?view=posts&d=2026-11-12']);
  expect([...list.querySelectorAll('tr.post')].map(row => [...row.children].map(text))).toEqual([
    ['Orcas · Port Susan', '12', 'Nov 13, 09:05', 'Wren Example', 'Sent after the day ended'],
    ['Group three · Orcas · Hood Canal', '4', 'Nov 12, 11:00', 'not recorded', 'Send again: last sent before the day ended'],
  ]);
  expect(list.querySelector('tr.post a')!.getAttribute('href')).toBe('https://www.facebook.com/groups/7/posts/901/');
  expect(text(list.querySelector('.counts')!)).toContain('2 posts sent · 1 to send again');
  expect(text(list.querySelector('tr.missing')!)).toBe('No post for group 2. It may not have been sent.');
  expect([...list.querySelectorAll('tr.day')].map(text)).toEqual([
    'Friday, November 13, 2026 to Saturday, November 14, 2026', 'Thursday, November 12, 2026']);
  expect(list.querySelector('tr.day a')!.getAttribute('href')).toBe('/review?d=2026-11-12');
  expect(asked.filter(url => url.startsWith('/api/review/'))).toEqual(['/api/review/post-list']);
});

test('coming back to the page reads the list again', async () => {
  const {list} = await openList();
  posts = posts.map(p => ({...p, last_sent_at: '2026-11-14T19:59:00.000000Z', complete_at: '2026-11-14T19:59:00.000000Z', sent_by: {id: 1, name: 'Curator'}}));
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => expect(text(list.querySelector('.counts')!)).toContain('0 to send again'));
  expect(text(list.querySelectorAll('tr.post')[1]!)).toContain('11:59 you');
});

test('a list left open past midnight says what is now to be sent again', async () => {
  // vi.waitFor moves faked timers on, so the wait below may pass more than the one refresh.
  posts = [{...posts[0]!, first_line: {text: 'Saturday, November 14th - ORCAS', first_seen_at: '2026-11-14T18:00:00.000000Z'},
    first_sent_at: '2026-11-14T18:00:00.000000Z', last_sent_at: '2026-11-14T18:00:00.000000Z', complete_at: '2026-11-14T18:00:00.000000Z'}];
  const {list} = await openList();
  expect(text(list.querySelector('tr.post')!)).toContain('Send again when the day is over');
  vi.setSystemTime(new Date('2026-11-15T08:01:00Z'));
  vi.advanceTimersByTime(5 * 60_000);
  await vi.waitFor(() => expect(text(list.querySelector('tr.post')!)).toContain('Send again: last sent before the day ended'));
});

test('an answer it can’t use leaves a sentence, and none of the list to someone no longer a curator', async () => {
  const {list} = await openList();
  status = 500;
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => expect(text(list.querySelector('.problem')!)).toContain('couldn’t read the list'));
  expect(list.querySelectorAll('tr.post')).toHaveLength(2);
  status = 403;
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => expect(list.querySelector('tr.post')).toBeNull());
});

test('an earlier request answered after a later one changes nothing', async () => {
  const {list} = await openList();
  held = [];
  document.dispatchEvent(new Event('visibilitychange'));
  document.dispatchEvent(new Event('visibilitychange'));
  held[1]!(new Response('{"error": "no"}', {status: 403}));
  await vi.waitFor(() => expect(list.querySelector('.problem')).not.toBeNull());
  held[0]!(new Response(JSON.stringify({posts})));
  await new Promise(done => setTimeout(done, 20));
  expect(list.querySelector('.problem')).not.toBeNull();
  expect(list.querySelector('tr.post')).toBeNull();
});

test('someone who is no curator gets no list', async () => {
  curator = false;
  const page = await open();
  await vi.waitFor(() => expect(text(page)).toContain('your account isn’t one'));
  expect(page.querySelector('review-posts')).toBeNull();
  expect(asked).not.toContain('/api/review/post-list');
});
