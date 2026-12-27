// @vitest-environment jsdom
/** /review's curator controls (decision 154), on the invented day (review-fixture.ts) and a stand-in API. */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { resetRelease } from './release.ts';
import type { ChangeRequest, Decision } from './review-decision.ts';
import { at, comment, FIXTURE_DAY, FIXTURE_NAMES, FIXTURE_POSTS, FIXTURE_PUBLISHED, line, post } from './review-fixture.ts';

vi.mock('./review-map.ts', () => ({}));
vi.mock('./google-signin.ts', () => ({drawGoogleButton: vi.fn(async () => {})}));
vi.mock('./finder-lists-browser.ts', () => ({loadFinderListsInBrowser: async () => [[
  {name: 'Camano Head', kind: 'point', lon: -122.368, lat: 48.056, zoom: 11, otherNames: []},
  {name: 'Kayak Point', kind: 'point', lon: -122.367, lat: 48.133, zoom: 11, otherNames: []},
  {name: 'Hat Island', kind: 'island', lon: -122.32, lat: 48.02, zoom: 11, otherNames: []},
], [], []]}));

const ME = 1;
let posts: typeof FIXTURE_POSTS;
let decisions: Decision[];
let sent: ChangeRequest[];
/** Answers a change; by default, saves it. */
let answer: (change: ChangeRequest) => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status});

const decision = (over: Partial<Decision> = {}): Decision => ({
  id: 'r1', post_id: '901', source: 'comment', comment_id: '1', line_text: null, line_nth: null, version: 1, status: 'withheld',
  note: null, approval: null, changed_by: {id: 2, name: 'Scott'}, changed_at: `${FIXTURE_DAY}T18:42:00.000000Z`, stale: false,
  can_undo: false, ...over,
});

/** The stand-in API's own saving: enough of the real one's rules for the page. */
function save(change: ChangeRequest): Response {
  const id = typeof change.report === 'string' ? change.report : `new-${sent.length}`;
  const held = decisions.find(d => d.id === id);
  const key = typeof change.report === 'string' ? undefined : change.report;
  const made: Decision = {
    ...decision({id, changed_by: {id: ME, name: 'Curator'}, can_undo: !change.change.undo}),
    ...(held ?? {
      post_id: key!.post_id, source: key!.source,
      comment_id: key!.source === 'comment' ? key!.comment_id : null,
      line_text: key!.source === 'line' ? key!.line_text : null, line_nth: key!.source === 'line' ? key!.line_nth : null,
    }),
    version: change.base_version + 1,
    status: change.change.undo ? 'waiting' : change.change.status ?? held?.status ?? 'waiting',
    note: change.change.note !== undefined ? change.change.note : held?.note ?? null,
    approval: change.change.status === 'approved' ? {format: 1, ...change.approval!} : null,
    changed_by: {id: ME, name: 'Curator'}, can_undo: !change.change.undo,
  };
  decisions = [...decisions.filter(d => d.id !== id), made];
  return json({report: made});
}

beforeEach(() => {
  vi.setSystemTime(new Date(`${FIXTURE_DAY}T21:00:00Z`)); // the afternoon of the invented day
  window.history.replaceState(null, '', `/review?d=${FIXTURE_DAY}`);
  posts = [FIXTURE_POSTS[0]!];
  decisions = [];
  sent = [];
  answer = save;
  resetRelease();
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url === '/release.json') return json({release: 'one'});
    if (url === '/api/me') return json({user_id: 'u', contributor: {id: ME, name: 'Curator', curator: true}});
    if (url.startsWith('/api/review/posts')) return json({day: FIXTURE_DAY, posts, reports: decisions});
    if (url === '/api/review/changes') {
      const change = JSON.parse(String(init!.body)) as ChangeRequest;
      sent.push(change);
      return answer(change);
    }
    if (url.endsWith('manifest.json')) return json({version: 1, snapshot_taken_at: '2026-11-12T20:00:00Z', covered_through: FIXTURE_DAY});
    if (url.includes('/days/')) return json(FIXTURE_PUBLISHED);
    if (url.endsWith('animal-names.json')) return json(FIXTURE_NAMES);
    return json({}, 404);
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function shown() {
  await import('./review-page.ts');
  const page = document.createElement('review-page') as HTMLElementTagNameMap['review-page'];
  document.body.append(page);
  await vi.waitFor(() => expect(table(page)?.querySelector('tr.row')).toBeTruthy());
  return page;
}
const table = (page: Element) => page.shadowRoot!.querySelector('review-table')?.shadowRoot!;
const text = (root: Element | ShadowRoot | null | undefined) => root?.textContent!.replace(/\s+/g, ' ') ?? '';
const row = (page: Element, id: string) => table(page).querySelector<HTMLTableRowElement>(`tr.row[data-id="${id}"]`)!;
const decisionCell = (page: Element, id: string) => text(row(page, id).querySelector('td.decision'));
const controls = (page: Element) => table(page).querySelector('tr.controls');
const button = (page: Element, act: string) => controls(page)!.querySelector<HTMLButtonElement>(`button[data-act="${act}"]`)!;
const selected = (page: Element) => table(page).querySelector('tr.selected')?.getAttribute('data-id') ?? null;
const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
const notice = (page: Element) => page.shadowRoot!.querySelector('.notice');
const poll = () => document.dispatchEvent(new Event('visibilitychange'));

describe('a curator’s controls', () => {
  test('approve sends the wordings and reading, shows as saving, then approved, and moves on', async () => {
    const page = await shown();
    let release!: (r: Response) => void;
    answer = () => new Promise(r => { release = r; });
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('saving: approved'));
    expect(selected(page)).not.toBe('facebook:1');
    const [change] = sent;
    expect(change).toMatchObject({report: {post_id: '901', source: 'comment', comment_id: '1'}, base_version: 0, change: {status: 'approved'}});
    expect(change!.approval!.wordings.map(w => [w.kind, w.id])).toEqual(expect.arrayContaining([['comment', '1'], ['title', '0']]));
    expect(change!.approval!.reading.place).toMatchObject({name: 'Camano Head'});
    expect(change!.approval!.release).toBe('one');
    expect(change!.reader_said.places.map(p => p.name)).toContain('Camano Head');
    expect(JSON.stringify(change!.reader_said)).not.toContain('passing');
    release(save(change!));
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you,'));
  });

  test('a change another curator got in first shows theirs, and is not sent again', async () => {
    const page = await shown();
    answer = () => json({error: 'x', reason: 'version', report: decision({status: 'approved'})}, 409);
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    button(page, 'withheld').click();
    await vi.waitFor(() => expect(text(notice(page))).toContain('Not saved: Scott approved this at 10:42.'));
    expect(decisionCell(page, 'facebook:1')).toContain('approved Scott, 10:42');
    poll();
    await new Promise(r => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    notice(page)!.querySelector<HTMLButtonElement>('button')!.click();
    await vi.waitFor(() => expect(selected(page)).toBe('facebook:1'));
  });

  test('a, w and x decide and move to the next waiting report; u undoes the latest of one’s own', async () => {
    const page = await shown();
    row(page, 'facebook:1').click();
    const order = [...table(page).querySelectorAll<HTMLTableRowElement>('tr.row')].map(r => r.dataset['id']!).filter(id => id.startsWith('facebook'));
    press('w');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('withheld'));
    const next = selected(page)!;
    expect(next).toBe(order[(order.indexOf('facebook:1') + 1) % order.length]);
    press('x');
    await vi.waitFor(() => expect(decisionCell(page, next)).toContain('not a sighting'));
    press('u');
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toMatchObject({change: {undo: true}, base_version: 1});
    await vi.waitFor(() => expect(selected(page)).toBe(next));
    press('u');
    await vi.waitFor(() => expect(sent).toHaveLength(4));
    await vi.waitFor(() => expect(selected(page)).toBe('facebook:1'));
  });

  test('another curator’s change can’t be undone', async () => {
    decisions = [decision()];
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    expect(controls(page)!.querySelector('[data-act="undo"]')).toBeNull();
    press('u');
    await vi.waitFor(() => expect(text(notice(page))).toContain('Nothing of yours to undo.'));
    expect(sent).toEqual([]);
  });

  test('a report without a place can’t be approved, and says why', async () => {
    posts = [post('901', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [comment('7', 'Wren Example', '10:30', '10:25 orcas heading north')])];
    const page = await shown();
    row(page, 'facebook:7').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    expect(button(page, 'approved').disabled).toBe(true);
    expect(text(controls(page))).toContain('No place was read, so it can’t be approved.');
    press('a');
    expect(sent).toEqual([]);
  });

  test('a note is kept while a poll arrives, and saved when it is finished with', async () => {
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    const field = controls(page)!.querySelector('textarea')!;
    field.value = 'seen from the shore';
    field.dispatchEvent(new Event('input'));
    decisions = [decision({note: 'Scott was here'})];
    poll();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('has a note'));
    expect(field.value).toBe('seen from the shore');
    field.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change).toEqual({note: 'seen from the shore'});
  });

  test('another curator’s change shows in its row on a poll, moving nothing', async () => {
    const page = await shown();
    const ids = () => [...table(page).querySelectorAll<HTMLTableRowElement>('tr.row')].map(r => r.dataset['id']);
    const before = ids();
    decisions = [decision()];
    poll();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('withheld Scott, 10:42'));
    expect(ids()).toEqual(before);
    expect(page.shadowRoot!.querySelector('.bar')).toBeNull();
  });

  test('n lists only the waiting reports, keeping the one in hand', async () => {
    decisions = [decision()];
    const page = await shown();
    const ids = () => [...table(page).querySelectorAll<HTMLTableRowElement>('tr.row')].map(r => r.dataset['id']!);
    press('n');
    await vi.waitFor(() => expect(ids()).not.toContain('facebook:1'));
    expect(ids().every(id => id.startsWith('facebook'))).toBe(true);
    const first = ids()[0]!;
    row(page, first).click();
    press('w');
    await vi.waitFor(() => expect(ids()).not.toContain(first));
    press('n');
    await vi.waitFor(() => expect(ids()).toContain('facebook:1'));
  });

  const approval = (wording: string) => ({
    format: 1 as const, release: 'one',
    wordings: [{kind: 'comment' as const, id: '1', text: wording}],
    reading: {time: {at: Date.parse(at('10:25')) / 1000, until: null, from: 'text', exact: true},
      place: {name: 'Camano Head', lon: -122.368, lat: 48.056, radiusKm: 3, kind: 'point', role: null},
      animals: [], heading: 'north', behaviour: [], credit: 'Wren Example'},
  });

  test('an approval whose words changed counts as waiting, beside the words approved', async () => {
    decisions = [decision({status: 'approved', stale: true, approval: approval('10:25 off Camano')})];
    const page = await shown();
    expect(decisionCell(page, 'facebook:1')).toContain('waiting Scott, 10:42 the observer edited it since it was approved');
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(text(controls(page))).toContain('Approved wording: 10:25 off Camano'));
    expect(button(page, 'approved').disabled).toBe(false);
  });

  test('an approval the reader now reads differently stays approved, and says so', async () => {
    decisions = [decision({status: 'approved', approval: approval(FIXTURE_POSTS[0]!.comments[0]!.texts[0]!.text)})];
    const page = await shown();
    expect(decisionCell(page, 'facebook:1')).toContain('approved Scott, 10:42 read differently since approved');
  });

  test('a decided report the reader no longer makes is listed under its post', async () => {
    decisions = [decision({id: 'r2', comment_id: '6', status: 'withheld', note: 'only thanks'})];
    const page = await shown();
    const list = table(page).querySelector('tr.no-longer')!;
    expect(text(list)).toContain('1 decided, no longer a report');
    expect(text(list)).toContain('withheld · Scott, 10:42: Thank you for posting!');
  });
});
