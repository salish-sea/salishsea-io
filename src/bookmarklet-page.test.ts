// @vitest-environment jsdom
/** /bookmarklet: what each person sees, and what the window does with a post. */
import { Blob as NodeBlob } from 'node:buffer';
import { gunzipSync, gzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

let google: ((token: string, nonce: string) => void) | null = null;
const drawGoogleButton = vi.fn(async (parent: HTMLElement, onCredential: (token: string, nonce: string) => void) => {
  parent.textContent = 'Google button';
  google = onCredential;
});
vi.mock('./google-signin.ts', () => ({drawGoogleButton: (...args: Parameters<typeof drawGoogleButton>) => drawGoogleButton(...args)}));
vi.mock('./site-search.ts', () => ({}));
await import('./bookmarklet-page.ts');
const {OLDEST_GOOD_BUTTON} = await import('./bookmarklet.ts');

const person = (facebook_sender: boolean) => ({user_id: 'u', contributor: {id: 7, name: 'Pat Example', picture: null, editor: false,
  orcid: null, terms_version: null, facebook_sender, curator: false}});
const SENT = {send_id: 1, post_id: '9', lines: 6, comments: 16, collapsed: 0, sort: 'All comments', new_lines: 2, new_comments: 5, changed_comments: 1};

type Answer = [number, unknown] | 'no answer';
let answers: Record<string, Answer[]>;
const calls: {route: string, body: unknown, encoding?: string, query?: string}[] = [];
beforeEach(() => {
  answers = {};
  calls.length = 0;
  google = null;
  drawGoogleButton.mockClear();
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('matchMedia', () => ({matches: false}));
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const [pathname, query] = path.split('?');
    const route = `${init.method} ${pathname}`;
    // A post goes as the gzipped bytes it arrived as; everything else as JSON text.
    const encoding = (init.headers as Record<string, string>)['content-encoding'];
    const text = encoding === 'gzip' ? gunzipSync(await (init.body as Blob).arrayBuffer()).toString() : init.body as string | undefined;
    calls.push({route, body: text ? JSON.parse(text) : null, ...(encoding && {encoding}), ...(query && {query})});
    const queue = answers[route];
    if (!queue?.length) throw new Error(`unexpected ${route}`);
    const answer = queue.length > 1 ? queue.shift()! : queue[0]!; // the last one stands
    if (answer === 'no answer') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(answer[1]), {status: answer[0]});
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/bookmarklet');
});

const TAKEN = {html: '<div>🐋</div>', url: 'https://www.facebook.com/groups/1/posts/9/', sent_at: '2026-12-22T20:00:00.000Z'};
const ZONE = new URLSearchParams({time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone}).toString();
const hashFrom = (v?: number) => `#post=${gzipSync(JSON.stringify({v, ...TAKEN})).toString('base64url')}`;
const hash = hashFrom(OLDEST_GOOD_BUTTON);
const mount = (fragment = '') => {
  history.replaceState(null, '', `/bookmarklet${fragment}`);
  const page = document.createElement('bookmarklet-page');
  document.body.append(page);
  const root = page.shadowRoot!;
  return {
    root,
    text: () => root.querySelector('main')!.textContent!.replace(/\s+/g, ' ').trim(),
    heading: () => root.querySelector('h1')?.textContent,
    press: (label: string) => [...root.querySelectorAll('button')].find(b => b.textContent === label)!.click(),
  };
};
const posts = () => calls.filter(c => c.route === 'POST /api/facebook-posts');

describe('the page people install from', () => {
  test('an approved sender gets the button, which says to drag it when clicked', async () => {
    answers['GET /api/me'] = [[200, person(true)]];
    const {root, text} = mount();
    await vi.waitFor(() => expect(text()).toContain('Signed in as Pat Example. You can send posts.'));
    const button = root.querySelector<HTMLAnchorElement>('a.bookmarklet')!;
    expect(button.textContent).toBe('Send to SalishSea'); // the bookmark's name
    expect(decodeURIComponent(button.href)).toContain(`"${location.origin}/bookmarklet"`);
    button.click();
    await vi.waitFor(() => expect(text()).toContain('Drag it onto the bookmarks bar.'));
    expect(drawGoogleButton).not.toHaveBeenCalled();
  });

  test('signed out, it asks for a sign-in, and then gives the button', async () => {
    answers['GET /api/me'] = [[200, null]];
    answers['POST /api/session'] = [[401, {error: 'no'}], [200, person(true)]];
    const {root, text} = mount();
    await vi.waitFor(() => expect(drawGoogleButton).toHaveBeenCalledOnce());
    expect(root.querySelector('a.bookmarklet')).toBeNull();
    google!('token', 'nonce');
    await vi.waitFor(() => expect(text()).toContain("Couldn't sign you in with Google."));
    expect(drawGoogleButton).toHaveBeenCalledTimes(2); // a new nonce for the next try
    google!('token', 'nonce');
    await vi.waitFor(() => expect(root.querySelector('a.bookmarklet')).not.toBeNull());
    expect(posts()).toEqual([]);
  });

  test('when Google can\'t be reached, it says so and can try again', async () => {
    answers['GET /api/me'] = [[200, null]];
    drawGoogleButton.mockRejectedValueOnce(new Error('blocked'));
    const {text, press} = mount();
    await vi.waitFor(() => expect(text()).toContain('Couldn’t reach Google to sign in.'));
    expect(drawGoogleButton).toHaveBeenCalledOnce();
    press('Try again');
    await vi.waitFor(() => expect(text()).not.toContain('Couldn’t reach Google'));
    expect(drawGoogleButton).toHaveBeenCalledTimes(2);
  });

  test('an account that may not send is told whom to ask, and can change to another', async () => {
    answers['GET /api/me'] = [[200, person(false)]];
    answers['DELETE /api/session'] = [[200, {}]];
    const {root, text, press} = mount();
    await vi.waitFor(() => expect(text()).toContain('This account can’t send posts yet. Ask Peter Abrahamsen to add it.'));
    expect(root.querySelector('a.bookmarklet')).toBeNull();
    press('Use another account');
    await vi.waitFor(() => expect(drawGoogleButton).toHaveBeenCalledOnce());
  });

  test('on a phone it says to use a computer', async () => {
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    answers['GET /api/me'] = [[200, null]];
    const {root, text} = mount();
    await vi.waitFor(() => expect(text()).toContain('Open this page on a computer'));
    expect(root.querySelector('h2')).toBeNull();
  });
});

describe('the window the bookmarklet opens', () => {
  test('takes the post out of the address, sends it, and says how much was new', async () => {
    answers['GET /api/me'] = [[200, person(true)]];
    answers['POST /api/facebook-posts'] = [[201, SENT]];
    const {root, text, heading} = mount(hash);
    expect(location.hash).toBe('');
    await vi.waitFor(() => expect(heading()).toBe('Post sent'));
    expect(posts()).toEqual([{route: 'POST /api/facebook-posts', body: {v: OLDEST_GOOD_BUTTON, ...TAKEN}, encoding: 'gzip', query: ZONE}]);
    expect([...root.querySelectorAll('li')].map(li => li.textContent)).toEqual(['5 new comments', '1 edited comment', '2 new lines in the post']);
    expect(text()).toContain('The post has 16 comments and 6 lines.');
    expect(document.title).toBe('Post sent · SalishSea.io');
    expect(root.querySelector('nav')).toBeNull();
  });

  test('says when the button is out of date, whatever became of the post, and only then', async () => {
    const OLD = 'Your Send to SalishSea button is out of date';
    answers['GET /api/me'] = [[200, person(true)]];
    const outcomes: [Answer, string][] = [[[201, SENT], 'Post sent'], [[422, {error: 'x'}], 'We couldn’t read this post'], [[400, {error: 'x'}], 'Post not sent']];
    for (const [answer, heading] of outcomes) {
      answers['POST /api/facebook-posts'] = [answer];
      for (const [version, old] of [[undefined, true], [OLDEST_GOOD_BUTTON - 1, true], [OLDEST_GOOD_BUTTON, false], [OLDEST_GOOD_BUTTON + 1, false]] as const) {
        const page = mount(hashFrom(version));
        await vi.waitFor(() => expect(page.heading()).toBe(heading));
        expect(page.text().includes(OLD)).toBe(old);
        expect(page.root.querySelector('a[href="/bookmarklet"]') !== null).toBe(old);
      }
    }
    expect(posts().every(p => p.encoding === 'gzip' && p.query === ZONE)).toBe(true);
  });

  test('says when nothing was new, and when Facebook still hid some comments', async () => {
    answers['GET /api/me'] = [[200, person(true)]];
    answers['POST /api/facebook-posts'] = [[201, {...SENT, new_lines: 0, new_comments: 0, changed_comments: 0}]];
    const same = mount(hash);
    await vi.waitFor(() => expect(same.text()).toContain('Nothing was new since this post was last sent.'));
    for (const hid of [{collapsed: 2}, {sort: 'Most relevant'}]) {
      answers['POST /api/facebook-posts'] = [[201, {...SENT, ...hid}]];
      const partial = mount(hash);
      await vi.waitFor(() => expect(partial.heading()).toBe('Post sent, but not all of it'));
    }
  });

  test('keeps the post while the sender signs in, then sends it', async () => {
    answers['GET /api/me'] = [[200, null]];
    answers['POST /api/session'] = [[200, person(true)]];
    answers['POST /api/facebook-posts'] = [[201, SENT]];
    const {heading} = mount(hash);
    await vi.waitFor(() => expect(heading()).toBe('Sign in to send this post'));
    expect(posts()).toEqual([]);
    google!('token', 'nonce');
    await vi.waitFor(() => expect(heading()).toBe('Post sent'));
    expect(posts()).toHaveLength(1);
  });

  test('a session that ended since is asked for again, and the post is still sent', async () => {
    answers['GET /api/me'] = [[200, person(true)]];
    answers['POST /api/facebook-posts'] = [[401, {error: 'sign in first'}], [201, SENT]];
    answers['POST /api/session'] = [[200, person(true)]];
    const {heading} = mount(hash);
    await vi.waitFor(() => expect(heading()).toBe('Sign in to send this post'));
    google!('token', 'nonce');
    await vi.waitFor(() => expect(heading()).toBe('Post sent'));
  });

  test('an account that may not send is told so, and nothing is sent', async () => {
    answers['GET /api/me'] = [[200, person(false)]];
    const {text} = mount(hash);
    await vi.waitFor(() => expect(text()).toContain('Ask Peter Abrahamsen to add it.'));
    expect(posts()).toEqual([]);
  });

  test('a refusal that is not about the account gives its reason, and one that is says whom to ask', async () => {
    answers['GET /api/me'] = [[200, person(true)]];
    answers['POST /api/facebook-posts'] = [[403, {error: 'wrong origin'}]];
    const refused = mount(hash);
    await vi.waitFor(() => expect(refused.text()).toContain('Wrong origin.'));
    answers['GET /api/me'] = [[200, person(true)], [200, person(false)]];
    const stopped = mount(hash);
    await vi.waitFor(() => expect(stopped.text()).toContain('Ask Peter Abrahamsen to add it.'));
  });

  test('tells a post it can\'t read from one it can\'t take, and gives the reason', async () => {
    answers['GET /api/me'] = [[200, person(true)]];
    answers['POST /api/facebook-posts'] = [[422, {error: 'x'}]];
    const unreadable = mount(hash);
    await vi.waitFor(() => expect(unreadable.heading()).toBe('We couldn’t read this post'));
    answers['POST /api/facebook-posts'] = [[400, {error: 'this page shows more than one post: open the post itself, and send it again'}]];
    const refused = mount(hash);
    await vi.waitFor(() => expect(refused.text()).toContain('This page shows more than one post: open the post itself, and send it again.'));
    expect(refused.heading()).toBe('Post not sent');
  });

  test('with no answer, the same post can be tried again', async () => {
    answers['GET /api/me'] = ['no answer', [200, person(true)]];
    answers['POST /api/facebook-posts'] = ['no answer', [500, {error: 'internal error'}], [201, SENT]];
    const {heading, press} = mount(hash);
    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(heading()).toBe('Post not sent'));
      const before = calls.length;
      press('Try again');
      await vi.waitFor(() => expect(calls.length).toBeGreaterThan(before));
    }
    await vi.waitFor(() => expect(heading()).toBe('Post sent'));
    const sentAgain = {v: OLDEST_GOOD_BUTTON, ...TAKEN};
    expect(posts().map(p => p.body)).toEqual([sentAgain, sentAgain, sentAgain]);
  });

  test('a post cut short on the way is not sent', async () => {
    const {text} = mount(hash.slice(0, 40));
    await vi.waitFor(() => expect(text()).toContain("The post didn't arrive whole. Go back to it, and click Send to SalishSea again."));
    expect(calls).toEqual([]);
  });
});
