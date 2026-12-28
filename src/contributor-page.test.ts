// @vitest-environment jsdom
/** /contributors/…: what each person sees. Every person and figure is invented (contributor-fixture.ts). */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { PAGE } from './contributor-fixture.ts';
import { drawGoogleButton } from './google-signin.ts';

let signInWith: ((token: string, nonce: string) => void) | undefined;
vi.mock('./google-signin.ts', () => ({drawGoogleButton: vi.fn(async (parent: HTMLElement, onCredential: typeof signInWith) => {
  signInWith = onCredential;
  parent.append(document.createElement('button'));
})}));

const ME = {user_id: 'u', contributor: {id: 7, name: 'Ada Example', curator: false}};
let me: unknown;
/** What GET /api/contributors/<id> answers: a page, or a status. */
let answer: typeof PAGE | number;
/** The status PUT /api/me/page answers with. */
let putStatus: number;
/** Every request, as "METHOD address". */
let asked: string[];
/** The bodies sent to PUT /api/me/page. */
let sent: unknown[];
let offline: boolean;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status});

beforeEach(() => {
  me = null;
  answer = PAGE;
  putStatus = 200;
  asked = [];
  sent = [];
  offline = false;
  signInWith = undefined;
  document.title = 'Contributor page · SalishSea.io';
  vi.mocked(drawGoogleButton).mockClear();
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    asked.push(`${init?.method ?? 'GET'} ${url}`);
    if (offline) throw new TypeError('offline');
    if (url === '/api/me') return json(me);
    if (url === '/api/session') return json(ME);
    if (url.startsWith('/api/contributors/')) return typeof answer === 'number' ? json({error: 'no such page'}, answer) : json(answer);
    if (url === '/api/me/page') {
      // A status of 0 is a request that never got an answer.
      if (putStatus === 0) throw new TypeError('offline');
      const body = JSON.parse(String(init!.body));
      sent.push(body);
      return putStatus === 200 ? json({published: body.published}) : json({error: 'no'}, putStatus);
    }
    return json({}, 404);
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function open(address: string) {
  window.history.replaceState(null, '', address);
  await import('./contributor-page.ts');
  const page = document.createElement('contributor-page') as HTMLElementTagNameMap['contributor-page'];
  page.reload = vi.fn();
  page.goTo = vi.fn();
  document.body.append(page);
  return page;
}
type Page = Awaited<ReturnType<typeof open>>;
const text = (page: Page) => page.shadowRoot!.querySelector('main')!.textContent!.replace(/\s+/g, ' ');
const settled = (page: Page, words: string) => vi.waitFor(() => expect(text(page)).toContain(words));
const button = (page: Page) => page.shadowRoot!.querySelector<HTMLButtonElement>('.visibility button');
const visibility = (page: Page) => page.shadowRoot!.querySelector('.visibility')?.textContent!.replace(/\s+/g, ' ').trim() ?? null;

const PRIVATE_LINE = 'Only you and SalishSea.io’s curators can see this page. Make this page public';
const PUBLIC_LINE = 'Anyone with the link can see this page. Make it private again';

describe('a page the visitor may see', () => {
  test.each([
    ['owner', false, PRIVATE_LINE],
    ['owner', true, PUBLIC_LINE],
    ['curator', false, 'This page is private. You can see it because you are a curator.'],
    ['curator', true, null],
    ['public', true, null],
  ] as const)('as %s, published %s', async (viewer, published, line) => {
    answer = {...PAGE, viewer, published};
    const page = await open('/contributors/7/ada-example');
    await settled(page, 'Animals reported');
    expect(visibility(page)).toBe(line);
    expect(document.title).toBe('Ada Example · SalishSea.io');
    expect(drawGoogleButton).not.toHaveBeenCalled();
    expect(asked).toEqual(['GET /api/contributors/7']);
  });

  test.each([
    '/contributors/7', '/contributors/7/', '/contributors/7/someone-else', '/contributors/7/ada-example/more?x=1#y',
  ])('%s is contributor 7’s', async address => {
    const page = await open(address);
    await settled(page, 'Ada Example');
    expect(asked).toEqual(['GET /api/contributors/7']);
  });
});

describe('a page the visitor may not see', () => {
  test('a 404 offers sign-in and names nobody', async () => {
    answer = 404;
    const page = await open('/contributors/7/ada-example');
    await settled(page, 'This page is not public');
    expect(text(page)).toContain('It may not exist, or it may be private.');
    expect(text(page)).toContain('If it is yours, or you are a curator, sign in to see it.');
    expect(text(page)).not.toContain('Ada');
    expect(document.title).toBe('Contributor page · SalishSea.io');
    await vi.waitFor(() => expect(drawGoogleButton).toHaveBeenCalledOnce());
  });

  test('signed in as someone else, it says who, and offers another account', async () => {
    answer = 404;
    me = {user_id: 'u', contributor: {id: 8, name: 'Bram Invented'}};
    const page = await open('/contributors/7');
    await settled(page, 'You are signed in as Bram Invented, and that account can’t see it.');
    await vi.waitFor(() => expect(drawGoogleButton).toHaveBeenCalledOnce());
  });

  test('signing in reloads the page', async () => {
    answer = 404;
    const page = await open('/contributors/7');
    await vi.waitFor(() => expect(signInWith).toBeDefined());
    signInWith!('token', 'nonce');
    await vi.waitFor(() => expect(page.reload).toHaveBeenCalledOnce());
    expect(page.goTo).not.toHaveBeenCalled();
  });

  test('a sign-in that fails says so', async () => {
    answer = 404;
    const page = await open('/contributors/7');
    await vi.waitFor(() => expect(signInWith).toBeDefined());
    offline = true;
    signInWith!('token', 'nonce');
    await settled(page, 'Signing in failed. Reload the page to try again.');
    expect(page.reload).not.toHaveBeenCalled();
  });

  test.each(['/contributors/', '/contributors/ada', '/contributors/7abc', '/contributors/-1'])(
    '%s names no contributor, so none is asked for', async address => {
      const page = await open(address);
      await settled(page, 'This page is not public');
      expect(asked).toEqual(['GET /api/me']);
    });
});

describe('the API out of reach', () => {
  test.each(['/contributors/7', '/contributors/me'])('%s says so, and names nobody', async address => {
    offline = true;
    const page = await open(address);
    await settled(page, 'We couldn’t load this page');
    expect(document.title).toBe('Contributor page · SalishSea.io');
    expect(drawGoogleButton).not.toHaveBeenCalled();
  });

  test.each([500, 502])('a %s is not a private page', async status => {
    answer = status;
    const page = await open('/contributors/7');
    await settled(page, 'We couldn’t load this page');
  });
});

describe('the switch', () => {
  test('makes the page public and private again, and the line changes when the API has answered', async () => {
    const page = await open('/contributors/7');
    await settled(page, 'Animals reported');
    button(page)!.click();
    expect(visibility(page)).toBe(PRIVATE_LINE);
    await vi.waitFor(() => expect(visibility(page)).toBe(PUBLIC_LINE));
    button(page)!.click();
    await vi.waitFor(() => expect(visibility(page)).toBe(PRIVATE_LINE));
    expect(asked.filter(a => a === 'PUT /api/me/page')).toHaveLength(2);
  });

  test('names the page on show, by the number in its address, not whoever is signed in', async () => {
    const page = await open('/contributors/7/someone-else');
    await settled(page, 'Animals reported');
    // Another tab has since signed in as contributor 8.
    me = {user_id: 'v', contributor: {id: 8, name: 'Bram Invented'}};
    button(page)!.click();
    await vi.waitFor(() => expect(visibility(page)).toBe(PUBLIC_LINE));
    expect(sent).toEqual([{published: true, contributor: 7}]);
    expect(asked).not.toContain('GET /api/me');
  });

  test('a 409 leaves a public page shown as public', async () => {
    answer = {...PAGE, published: true};
    putStatus = 409;
    const page = await open('/contributors/7');
    await settled(page, 'Animals reported');
    button(page)!.click();
    await settled(page, 'This browser is now signed in as someone else, so nothing changed. Reload the page.');
    expect(visibility(page)).toContain('Anyone with the link can see this page. Make it private again');
    expect(text(page)).not.toContain('Only you');
  });

  test.each([
    [409, 'This browser is now signed in as someone else, so nothing changed. Reload the page.'],
    [401, 'You are signed out, so nothing changed. Sign in on the map, then reload this page.'],
  ])('a %s says so, and the line stays', async (status, words) => {
    putStatus = status;
    const page = await open('/contributors/7');
    await settled(page, 'Animals reported');
    button(page)!.click();
    await settled(page, words);
    expect(visibility(page)).toContain('Only you and SalishSea.io’s curators can see this page.');
    expect(button(page)!.disabled).toBe(false);
  });
});

describe('a change whose answer is lost', () => {
  const HEARD_NOTHING = 'We didn’t hear back, so your change may not have gone through. The line above shows who can see this page now.';
  const UNKNOWN = 'We couldn’t find out who can see this page. Reload the page to check.';

  /** Click the switch on a private page, with the API's next reading of the page set first. */
  async function lose(status: number, after: typeof answer) {
    putStatus = status;
    const page = await open('/contributors/7');
    await settled(page, 'Animals reported');
    answer = after;
    button(page)!.click();
    return page;
  }

  test.each([0, 500, 502])('%s, and the page was made public: the line says so', async status => {
    const page = await lose(status, {...PAGE, published: true});
    await settled(page, HEARD_NOTHING);
    expect(visibility(page)).toBe(`${PUBLIC_LINE} ${HEARD_NOTHING}`);
    expect(button(page)!.disabled).toBe(false);
    expect(asked.filter(a => a === 'GET /api/contributors/7')).toHaveLength(2);
  });

  test('and the change was not made: the line says the page is private', async () => {
    const page = await lose(0, PAGE);
    await settled(page, HEARD_NOTHING);
    expect(visibility(page)).toBe(`${PRIVATE_LINE} ${HEARD_NOTHING}`);
  });

  test.each([500, 404, {...PAGE, viewer: 'public' as const, published: true}])(
    'and asking again doesn’t tell (%#): no claim about who can see it, and no button', async after => {
      const page = await lose(0, after);
      await settled(page, UNKNOWN);
      expect(visibility(page)).toBe(UNKNOWN);
      expect(button(page)).toBeNull();
      expect(text(page)).not.toMatch(/Only you|Anyone with the link/);
      expect(text(page)).toContain('Animals reported');
    });

  test.each([401, 409])('a %s asks for nothing again', async status => {
    const page = await lose(status, {...PAGE, published: true});
    await settled(page, 'so nothing changed');
    expect(visibility(page)).toContain(PRIVATE_LINE);
    expect(asked.filter(a => a === 'GET /api/contributors/7')).toHaveLength(1);
  });
});

describe('/contributors/me', () => {
  test('signed in: goes to their own address, and asks for no page here', async () => {
    me = ME;
    const page = await open('/contributors/me');
    await vi.waitFor(() => expect(page.goTo).toHaveBeenCalledWith('/contributors/7/Ada-Example'));
    expect(asked).toEqual(['GET /api/me']);
  });

  test('signed out: offers sign-in, then goes there', async () => {
    const page = await open('/contributors/me');
    await settled(page, 'Sign in to see the page about your sightings.');
    expect(document.title).toBe('Your contributor page · SalishSea.io');
    await vi.waitFor(() => expect(signInWith).toBeDefined());
    signInWith!('token', 'nonce');
    await vi.waitFor(() => expect(page.goTo).toHaveBeenCalledWith('/contributors/7/Ada-Example'));
    expect(page.reload).not.toHaveBeenCalled();
  });
});
