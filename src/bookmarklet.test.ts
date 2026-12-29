// @vitest-environment jsdom
/**
 * The bookmarklet exactly as people install it, run in made-up pages in the shape of
 * Facebook's of December 2026. Nobody's installed copy can be fixed, so this checks what
 * is shipped, not a function like it.
 */
import { Blob as NodeBlob } from 'node:buffer';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { readFacebookPost } from '../api/facebook-post.ts';
import { bookmarkletFor, carriesPost, OLDEST_GOOD_BUTTON, postIn } from './bookmarklet.ts';

const RECEIVE = 'https://salishsea.io/bookmarklet';
const code = () => decodeURIComponent(bookmarkletFor(RECEIVE).replace(/^javascript:/, ''));
const POST = '/groups/564701038927716/posts/1490225183041959/';
const article = (id: number, text: string) => `<div role="article" aria-label="Comment by Pat Example 2 hours ago">
  <a href="https://www.facebook.com${POST}?comment_id=${id}">2h</a><div dir="auto">${text}</div></div>`;
const ACTIONS = '<div role="button" aria-label="Actions for this post by Orca Network"></div>';
const post = (inside: string, role = 'dialog') => `<div role="${role}">${ACTIONS}<div dir="auto">Monday, November 16th - ORCAS (Puget Sound) 🐋</div>${inside}</div>`;

vi.setConfig({testTimeout: 30_000});
/** Wait for what takes real time, long enough for a busy machine. */
const soon = (check: () => void) => vi.waitFor(check, {timeout: 10_000});

const run = () => { new Function(code())(); };
const box = () => {
  const boxes = document.querySelectorAll<HTMLElement>('body > [role=status]');
  if (boxes.length > 1) throw new Error('more than one box');
  return boxes[0];
};
const says = () => box() ? box()!.firstElementChild!.textContent : null;
const press = (label: string) => {
  const b = [...box()!.querySelectorAll('button')].find(x => x.textContent === label);
  if (!b) throw new Error(`no ${label} button in: ${box()!.textContent}`);
  b.click();
};

let open: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers({toFake: ['setTimeout', 'Date'], now: new Date('2026-12-22T20:00:00Z')});
  vi.stubGlobal('Blob', NodeBlob); // jsdom's has no stream()
  Element.prototype.scrollIntoView = () => {}; // jsdom has none
  // Nor does it lay anything out: what isn't marked data-empty is on the screen.
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return (this.closest('[data-empty]') ? {width: 0, height: 0} : {width: 700, height: 694}) as DOMRect;
  };
  open = vi.fn(() => ({}));
  vi.stubGlobal('open', open);
  history.replaceState(null, '', POST);
});
afterEach(() => {
  (window as unknown as {__salishseaStop?: () => void}).__salishseaStop?.();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/**
 * Let the page's timers run until the box offers to send, for two minutes of their time at
 * most. Compressing the post is real work, not a timer, and a busy machine can take longer
 * over it than those turns last, so then wait for it by the clock.
 */
const untilReady = async () => {
  const ready = () => box()?.textContent?.includes('Send this post');
  for (let i = 0; i < 80 && !ready(); i++) {
    await vi.advanceTimersByTimeAsync(1500);
    await new Promise(resolve => setImmediate(resolve));
  }
  await soon(() => { if (!ready()) throw new Error(`not ready to send: ${box()?.textContent}`); });
};
const sent = () => postIn(new URL(open.mock.calls.at(-1)![0] as string).hash);

describe('the bookmarklet', () => {
  test('is one line that compiles, with no comment to swallow the rest of it', () => {
    expect(bookmarkletFor(RECEIVE)).toMatch(/^javascript:void/);
    expect(code()).not.toMatch(/\n/);
    expect(() => new Function(code())).not.toThrow();
    expect(code()).toMatch(/,"https:\/\/salishsea\.io\/bookmarklet"\)$/);
    expect(code()).not.toMatch(/\/\*|\s\/\/\s/);
  });

  test('chooses All comments, opens what is hidden, and sends the post the server can read', async () => {
    document.body.innerHTML = post(`<div role="button" id="sort">Most relevant</div>${article(101, '1145 off Alki')}<div role="button" id="more">View 1 more comment</div>`)
      + '<div role="main">The feed, and PRIVATE chats</div>';
    const sort = document.getElementById('sort')!;
    sort.onclick = () => {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.textContent = 'All comments Show all comments, including potential spam.';
      item.onclick = () => { sort.textContent = 'All comments'; item.remove(); };
      document.body.append(item);
    };
    document.getElementById('more')!.onclick = e => { (e.target as Element).outerHTML = article(102, '3–4, including a male'); };
    run();
    expect(says()).toBe('Asking Facebook for all the comments…');
    await untilReady();
    expect(says()).toBe('2 comments and replies are open.');
    expect(open).not.toHaveBeenCalled();
    press('Send this post');
    await soon(() => expect(open).toHaveBeenCalledOnce());
    expect(box()).toBeUndefined();
    const [address] = open.mock.calls[0] as [string];
    expect(address.startsWith(`${RECEIVE}#post=`)).toBe(true);
    const {html, url, sent_at, version} = await sent();
    expect(version).toBeGreaterThanOrEqual(OLDEST_GOOD_BUTTON); // or the page would hand out a button it calls out of date
    expect(html).not.toContain('PRIVATE');
    expect(url).toBe(location.href);
    const read = readFacebookPost(html, Date.parse(sent_at) / 1000);
    expect(read).toMatchObject({lines: ['Monday, November 16th - ORCAS (Puget Sound) 🐋'], collapsed: 0, sort: 'All comments'});
    expect(read.comments.map(c => [c.id, c.text])).toEqual([['101', '1145 off Alki'], ['102', '3–4, including a male']]);
  });

  test('takes a post on its own page, but never the feed', async () => {
    document.body.innerHTML = post(article(101, 'x'), 'main');
    run();
    await untilReady();
    expect(says()).toBe('1 comment is open.');
    press('Cancel');
    expect(says()).toBeNull();
    history.replaceState(null, '', '/groups/564701038927716/');
    run();
    expect(says()).toMatch(/^Open the post you want to send, then click Send to SalishSea again\./);
    // It does as it says: once a post is open, another click starts, with no Close first.
    document.body.insertAdjacentHTML('beforeend', post(article(101, 'x')));
    run();
    await untilReady();
    expect(says()).toBe('1 comment is open.');
    expect(open).not.toHaveBeenCalled();
  });

  // Facebook keeps the group's feed behind a post's dialog, and puts the post's address in the address bar.
  const FEED = `<div role="main"><div role="feed">${ACTIONS}<div dir="auto">FEED one</div></div></div>`;

  // The panels of a real page, as Facebook had them on 2026-12-22: the feed, hidden but not
  // marked as a feed; the post, in a dialog inside a dialog; and after it two dialogs that
  // show nothing, with a comment and placeholders that never load.
  const loading = '<div role="status" aria-label="Loading..." data-visualcompletion="loading-state"></div>';
  const PANELS = (inside: string) => `<div aria-hidden="true"><div role="dialog" data-empty></div>
    <div role="main">${ACTIONS}<div dir="auto">FEED one</div>${article(901, 'FEED comment')}${loading.repeat(3)}</div></div>
    <div role="dialog">${post(inside)}</div>
    <div aria-hidden="true" data-empty><div role="main">${article(902, 'EMPTY')}${loading.repeat(8)}</div></div>
    <div role="dialog" data-empty><div role="dialog">${article(903, 'EMPTY')}${loading.repeat(2)}</div></div>`;

  test.each([['with comments', article(101, 'x') + article(102, 'y'), 2], ['with none', '', 0]])(
    'takes the post on the screen, %s, among the panels Facebook keeps out of sight', async (_, inside, count) => {
      document.body.innerHTML = PANELS(inside);
      run();
      await untilReady();
      expect(says()).toBe(`${count} comments and replies are open.`);
      press('Send this post');
      await soon(() => expect(open).toHaveBeenCalledOnce());
      const {html, sent_at} = await sent();
      expect(html).not.toMatch(/FEED|EMPTY/);
      expect(readFacebookPost(html, Date.parse(sent_at) / 1000)).toMatchObject({collapsed: 0, lines: ['Monday, November 16th - ORCAS (Puget Sound) 🐋']});
    });

  test('takes nothing when only the hidden panels are left', () => {
    document.body.innerHTML = PANELS('');
    document.querySelector('body > [role=dialog]')!.remove();
    run();
    expect(says()).toBe('Open the post you want to send, then click Send to SalishSea again.');
  });

  test('sends a post with no comments, not the feed behind it', async () => {
    document.body.innerHTML = FEED + post('');
    run();
    await untilReady();
    expect(says()).toBe('0 comments and replies are open.');
    press('Send this post');
    await soon(() => expect(open).toHaveBeenCalledOnce());
    const {html, sent_at} = await sent();
    expect(readFacebookPost(html, Date.parse(sent_at) / 1000)).toMatchObject({lines: ['Monday, November 16th - ORCAS (Puget Sound) 🐋'], comments: []});
  });

  test.each([
    ['the notifications', `<div role="dialog">PRIVATE <a href="https://www.facebook.com${POST}">Sam Sample posted</a></div>`],
    ['the feed', ''],
    ['a page of two posts', `<div role="main">${ACTIONS}one${ACTIONS}two</div>`],
  ])('takes neither %s nor the feed behind it for a post', (_, shown) => {
    document.body.innerHTML = (shown.includes('main') ? '' : FEED) + shown;
    for (const address of [POST, '/groups/564701038927716/']) {
      history.replaceState(null, '', address);
      run();
      expect(says()).toBe('Open the post you want to send, then click Send to SalishSea again.');
    }
  });

  test('scrolls to what Facebook loads only when it is seen, until all of a long post is there', async () => {
    document.body.innerHTML = post(`<div role="button">All comments</div>${article(100, 'first')}${loading}`);
    let n = 100, scrolls = 0;
    // Each time it is seen, ten more come after four seconds: longer than the wait that ends the loop.
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolls++;
      if (this.hasAttribute('data-asked')) return;
      this.setAttribute('data-asked', '');
      setTimeout(() => {
        const more = Array.from({length: 10}, () => article(++n, `number ${n}`)).join('');
        this.outerHTML = more + (n < 180 ? loading : '');
      }, 4000);
    };
    run();
    await untilReady();
    expect(says()).toBe('81 comments and replies are open.');
    expect(scrolls).toBeGreaterThanOrEqual(8);
    press('Send this post');
    await soon(() => expect(open).toHaveBeenCalledOnce());
    const {html, sent_at} = await sent();
    const read = readFacebookPost(html, Date.parse(sent_at) / 1000);
    expect([read.comments.length, read.collapsed]).toEqual([81, 0]);
  });

  test('Cancel while it takes the post again opens no window', async () => {
    document.body.innerHTML = post(article(101, 'x'));
    run();
    await untilReady();
    vi.setSystemTime(new Date('2026-12-22T20:30:00Z'));
    press('Send this post');
    press('Cancel');
    vi.useRealTimers();
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(open).not.toHaveBeenCalled();
  });

  test('gives up on a button that never opens anything after 30 seconds, and still offers to send', async () => {
    document.body.innerHTML = post(`${article(101, 'x')}<div role="button">View 2 replies</div>`);
    run();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(says()).toBe('Opening hidden comments: 1 so far…');
    await untilReady();
    expect(says()).toBe('1 comment is open.');
  });

  test('Stop ends it, and it can be started again', async () => {
    document.body.innerHTML = post(`${article(101, 'x')}<div role="button">View 2 replies</div>`);
    run();
    run(); // a second click while the box shows does nothing
    await vi.advanceTimersByTimeAsync(3000);
    press('Stop');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(says()).toBeNull();
    run();
    expect(says()).toBe('Opening hidden comments: 1 so far…');
  });

  test('says so when the post is closed under it, or the window is blocked, and sends on a second try', async () => {
    document.body.innerHTML = post(article(101, 'x'));
    history.replaceState(null, '', '/groups/564701038927716/');
    run();
    await untilReady();
    open.mockReturnValueOnce(null);
    press('Send this post');
    await soon(() => expect(says()).toMatch(/Allow pop-ups for facebook\.com/));
    press('Send this post');
    await soon(() => expect(open).toHaveBeenCalledTimes(2));
    expect(box()).toBeUndefined();

    document.body.innerHTML = post(`${article(101, 'x')}<div role="button">View 2 replies</div>`);
    run();
    document.querySelector('[role=dialog]')!.remove();
    await vi.advanceTimersByTimeAsync(3000);
    expect(says()).toMatch(/^Open the post you want to send/);
  });

  test('takes the post again if the sender waited, since the API refuses an old one', async () => {
    document.body.innerHTML = post(article(101, 'x'));
    run();
    await untilReady();
    vi.setSystemTime(new Date('2026-12-22T20:30:00Z'));
    document.querySelector('[role=article] div')!.textContent = 'edited since';
    press('Send this post');
    vi.useRealTimers();
    await soon(() => expect(open).toHaveBeenCalledOnce());
    const {html, sent_at} = await sent();
    expect(sent_at).toMatch(/^2026-12-22T20:30/);
    expect(html).toContain('edited since');
  });
});

describe('postIn', () => {
  test('refuses a post that was cut short, or is not one', async () => {
    expect(carriesPost('#post=abc')).toBe(true);
    expect(carriesPost('')).toBe(false);
    await expect(postIn('#post=H4sIAAAAAAAA')).rejects.toThrow();
    await expect(postIn('#post=%%%')).rejects.toThrow();
  });
});
