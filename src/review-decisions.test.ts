// @vitest-environment jsdom
/** /review's curator controls (decision 154), on the invented day (review-fixture.ts) and a stand-in API. */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { forgetKeptFiles } from './read-path.ts';
import { resetRelease } from './release.ts';
import type { ChangeRequest, Decision, ReaderSaid } from './review-decision.ts';
import { correctedReading, textHash } from './review-correction.ts';
import { moveByPointer } from './review-drag.ts';
import { at, comment, FIXTURE_DAY, FIXTURE_NAMES, FIXTURE_POSTS, FIXTURE_PUBLISHED, line, post } from './review-fixture.ts';

vi.mock('./review-map.ts', () => ({}));
vi.mock('./google-signin.ts', () => ({promptGoogleSignIn: vi.fn(async () => {})}));
vi.mock('./finder-lists-browser.ts', () => ({loadFinderListsInBrowser: async () => [[
  {name: 'Camano Head', kind: 'point', lon: -122.368, lat: 48.056, zoom: 11, otherNames: []},
  {name: 'Kayak Point', kind: 'point', lon: -122.367, lat: 48.133, zoom: 11, otherNames: []},
  {name: 'Hat Island', kind: 'island', lon: -122.32, lat: 48.02, zoom: 11, otherNames: []},
  {name: 'Mukilteo', kind: 'city', lon: -122.3045, lat: 47.9445, zoom: 11, otherNames: []},
  {name: 'Clinton', kind: 'town', lon: -122.356, lat: 47.979, zoom: 11, otherNames: []},
  {name: 'Point No Point', kind: 'point', lon: -122.527, lat: 47.912, zoom: 11, otherNames: []},
  {name: 'Double Bluff', kind: 'point', lon: -122.546, lat: 47.968, zoom: 11, otherNames: []},
], [], []]}));

const ME = 1;
let posts: typeof FIXTURE_POSTS;
let published: typeof FIXTURE_PUBLISHED;
let decisions: Decision[];
let sent: ChangeRequest[];
/** Answers a change; by default, saves it. */
let answer: (change: ChangeRequest) => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status});

const decision = (over: Partial<Decision> = {}): Decision => ({
  id: 'r1', post_id: '901', source: 'comment', comment_id: '1', line_text: null, line_nth: null, published_id: null, published_day: null, version: 1, status: 'withheld',
  note: null, corrections: {}, approval: null, approved: null, gone: false, changed_by: {id: 2, name: 'Scott'}, changed_at: `${FIXTURE_DAY}T18:42:00.000000Z`, stale: false,
  can_undo: false, ...over,
});

/** The corrections a change makes. */
const pick = ({place, time, animals, group}: ChangeRequest['change']) =>
  Object.fromEntries(Object.entries({place, time, animals, group}).filter(([, v]) => v !== undefined));

const madeCorrections = (held: Decision | undefined, change: ChangeRequest) =>
  Object.fromEntries(Object.entries({...held?.corrections, ...pick(change.change)}).filter(([, v]) => v));

/** Whether an approval stands through a correction: no move, and a place with the corrections in it, as the API asks. */
const placed = (held: Decision | undefined, change: ChangeRequest) =>
  change.change.group === undefined && !!change.approval && !!correctedReading(change.approval.reading, madeCorrections(held, change)).place;

const history = new Map<string, (Decision | undefined)[]>();
/** When the stand-in API saved its latest move, each a second after the last. */
const movedAt = () => new Date(Date.parse(`${FIXTURE_DAY}T20:00:00Z`) + sent.length * 1000).toISOString();

/** The stand-in API's own saving: enough of the real one's rules for the page. */
function save(change: ChangeRequest): Response {
  const id = typeof change.report === 'string' ? change.report : `new-${sent.length}`;
  const held = decisions.find(d => d.id === id);
  const key = typeof change.report === 'string' ? undefined : change.report;
  const moved = change.change.group;
  const made: Decision = {
    ...decision({id, changed_by: {id: ME, name: 'Curator'}, can_undo: !change.change.undo}),
    ...(held ?? {
      post_id: key!.source === 'published' ? null : key!.post_id, source: key!.source,
      published_id: key!.source === 'published' ? key!.published_id : null, published_day: key!.source === 'published' ? change.day! : null,
      comment_id: key!.source === 'comment' ? key!.comment_id : null,
      line_text: key!.source === 'line' ? key!.line_text : null, line_nth: key!.source === 'line' ? key!.line_nth : null,
    }),
    version: change.base_version + 1,
    ...((held ?? key!).source === 'published' && {said: change.reader_said}),
    status: (held?.approval && Object.keys(pick(change.change)).length && !placed(held, change))
      ? 'waiting' : change.change.status ?? held?.status ?? 'waiting',
    note: change.change.note !== undefined ? change.change.note : held?.note ?? null,
    corrections: {...madeCorrections(held, change), ...(moved && {group: {...moved, at: movedAt()}})},
    // As the API does: an approval stands, recorded again with a correction, unless that leaves no place.
    approval: change.change.status === 'approved' || (Object.keys(pick(change.change)).length && held?.approval && placed(held, change))
      // the corrections are applied to what was sent, as the API applies them
      ? {format: 1, ...change.approval!, reading: correctedReading(change.approval!.reading, madeCorrections(held, change)), by: ME, at: `${FIXTURE_DAY}T20:00:00.000000Z`} : null,
    approved: change.change.status === 'approved' ? {by: {id: ME, name: 'Curator'}, at: `${FIXTURE_DAY}T20:00:00.000000Z`} : null,
    changed_by: {id: ME, name: 'Curator'}, can_undo: !change.change.undo,
    ...(moved && {moved_by: {id: ME, name: 'Curator'}}),
  };
  if (change.change.undo) {
    // as the API does: the state before the latest change comes back
    const last = history.get(id)?.pop();
    Object.assign(made, {status: last?.status ?? 'waiting', note: last?.note ?? null, corrections: last?.corrections ?? {},
      approval: last?.approval ?? null, approved: last?.approved ?? null});
  } else history.set(id, [...history.get(id) ?? [], held]);
  decisions = [...decisions.filter(d => d.id !== id), made];
  return json({report: made});
}

beforeEach(() => {
  vi.setSystemTime(new Date(`${FIXTURE_DAY}T21:00:00Z`)); // the afternoon of the invented day
  window.history.replaceState(null, '', `/review?d=${FIXTURE_DAY}`);
  posts = [FIXTURE_POSTS[0]!];
  published = FIXTURE_PUBLISHED;
  decisions = [];
  history.clear();
  sent = [];
  answer = save;
  resetRelease();
  forgetKeptFiles();
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url === '/release.json') return json({release: 'one'});
    if (url === '/api/me') return json({user_id: 'u', contributor: {id: ME, name: 'Curator', curator: true}});
    if (url.startsWith('/api/review/posts')) return json({day: FIXTURE_DAY, posts, reports: decisions.filter(d => d.source !== 'published')});
    if (url === '/api/review/published') {
      const {day, ids} = JSON.parse(String(init!.body)) as {day: string, ids: string[]};
      return json({reports: decisions.filter(d => d.source === 'published' && (ids.includes(d.published_id!) || d.published_day === day))});
    }
    if (url === '/api/review/changes') {
      const change = JSON.parse(String(init!.body)) as ChangeRequest;
      sent.push(change);
      return answer(change);
    }
    if (url.endsWith('manifest.json')) return json({version: 1, snapshot_taken_at: '2026-11-12T20:00:00Z', covered_through: FIXTURE_DAY});
    if (url.includes('/days/')) return json(published);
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

  test('a, w and x decide and move to the next waiting report; u undoes one’s own change to the selected one', async () => {
    const page = await shown();
    row(page, 'facebook:1').click();
    const order = [...table(page).querySelectorAll<HTMLTableRowElement>('tr.row')].map(r => r.dataset['id']!).filter(id => id.startsWith('facebook'));
    press('w');
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('withheld'));
    const next = selected(page)!;
    expect(next).toBe(order[(order.indexOf('facebook:1') + 1) % order.length]);
    press('x');
    await vi.waitFor(() => expect(decisionCell(page, next)).toContain('not a sighting'));
    // the selection has moved on to a report nothing was done to
    press('u');
    await vi.waitFor(() => expect(text(notice(page))).toContain('Nothing of yours to undo'));
    expect(sent).toHaveLength(2);
    row(page, 'facebook:1').click();
    press('u');
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toMatchObject({change: {undo: true}, base_version: 1});
    expect(selected(page)).toBe('facebook:1');
  });

  test('another curator’s change can’t be undone', async () => {
    decisions = [decision()];
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    expect(controls(page)!.querySelector('[data-act="undo"]')).toBeNull();
    press('u');
    await vi.waitFor(() => expect(text(notice(page))).toContain('Nothing of yours to undo'));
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
    format: 1 as const, release: 'one', by: 2, at: `${FIXTURE_DAY}T18:42:00.000000Z`,
    wordings: [{kind: 'comment' as const, id: '1', text: wording}],
    reading: {time: {at: Date.parse(at('10:25')) / 1000, until: null, from: 'text' as const, exact: true},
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

  test('a decided report the reader no longer makes is listed under its post, after the groups', async () => {
    decisions = [decision({id: 'r2', comment_id: '6', status: 'withheld', note: 'only thanks'})];
    const page = await shown();
    const list = table(page).querySelector('details.no-longer')!;
    expect(text(list)).toContain('1 decided, no longer a report');
    expect(text(list)).toContain('withheld · Scott, 10:42: Thank you for posting!');
  });

  test('a fresh approval isn’t marked as read differently, and one with another place is', async () => {
    const page = await shown();
    row(page, 'facebook:1').click();
    press('a');
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you,'));
    poll();
    await new Promise(r => setTimeout(r, 20));
    expect(decisionCell(page, 'facebook:1')).not.toContain('read differently');
    const [made] = decisions;
    const reading = made!.approval!.reading;
    decisions = [{...made!, approval: {...made!.approval!, reading: {...reading, place: {...reading.place!, name: 'Elsewhere'}}}}];
    poll();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('read differently since approved'));
  });

  const reworded = () => [post('901', FIXTURE_POSTS[0]!.lines, FIXTURE_POSTS[0]!.comments.map(c =>
    c.id === '1' ? {...c, texts: [{...c.texts[0]!, text: '10:25 passing Camano Head, heading south'}]} : c))];

  test('other words under a row wait behind the bar, and an approval of the old ones is refused', async () => {
    const page = await shown();
    posts = reworded();
    poll();
    const bar = await vi.waitFor(() => {
      const found = page.shadowRoot!.querySelector<HTMLButtonElement>('.bar');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(text(row(page, 'facebook:1'))).toContain('they are passing Camano Head');
    answer = () => json({error: 'x', reason: 'wording', report: null}, 409);
    row(page, 'facebook:1').click();
    press('a');
    await vi.waitFor(() => expect(text(notice(page))).toContain('the words changed since you read them'));
    expect(sent[0]!.approval!.wordings[0]!.text).toContain('they are passing');
    bar.click();
    await vi.waitFor(() => expect(text(row(page, 'facebook:1'))).toContain('heading south'));
  });

  test.each([[401, 'Sign in to see the day’s reports'], [403, 'your account isn’t one']])('a %i on a change clears the day', async (status, says) => {
    const page = await shown();
    answer = () => json({error: 'x'}, status);
    row(page, 'facebook:1').click();
    press('w');
    await vi.waitFor(() => expect(text(page.shadowRoot!)).toContain(says));
    expect(page.shadowRoot!.querySelector('review-table')).toBeNull();
  });

  test.each([
    [422, 'an approval needs a time'], [404, 'no longer on its post'], [400, 'didn’t understand'], [500, 'couldn’t reach the server'],
    [409, 'the report has changed'],
  ])('a %i says what was refused', async (status, says) => {
    const page = await shown();
    answer = () => new Response('not JSON', {status});
    row(page, 'facebook:1').click();
    press('w');
    await vi.waitFor(() => expect(text(notice(page))).toContain(says));
  });

  test('a report gone from Facebook is listed without its words, with who decided', async () => {
    decisions = [decision({comment_id: '99', status: 'approved', gone: true, stale: true, approval: approval('secret words'),
      approved: {by: {id: 2, name: 'Scott'}, at: `${FIXTURE_DAY}T18:42:00.000000Z`}})];
    const page = await shown();
    const list = table(page).querySelector('details.no-longer')!;
    expect(text(list)).toContain('gone from Facebook · Scott, 10:42');
    expect(text(list)).not.toContain('secret words');
  });

  test('a queued change is made on the version the first makes, and is saved after the day changes', async () => {
    const page = await shown();
    let release!: () => void;
    answer = change => new Promise(r => { answer = save; release = () => r(save(change)); });
    row(page, 'facebook:1').click();
    press('w');
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    const field = controls(page)!.querySelector('textarea')!;
    field.value = 'and a note';
    field.dispatchEvent(new Event('change'));
    const date = page.shadowRoot!.querySelector<HTMLInputElement>('input[type=date]')!;
    date.value = '2026-11-11';
    date.dispatchEvent(new Event('blur'));
    release();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({base_version: 1, change: {note: 'and a note'}});
  });

  test('a queued change keeps the version the curator saw, whatever a poll brings meanwhile', async () => {
    decisions = [decision()];
    const page = await shown();
    let release!: () => void;
    answer = () => new Promise(r => { release = () => r(json({error: 'x', reason: 'version', report: decision({version: 2, status: 'not_sighting'})}, 409)); });
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    button(page, 'waiting').click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({report: 'r1', base_version: 1});
    decisions = [decision({version: 5})];
    poll();
    await new Promise(r => setTimeout(r, 20));
    release();
    // the late 409 is older than what the poll brought, and must not replace it
    await vi.waitFor(() => expect(notice(page)).not.toBeNull());
    expect(sent).toHaveLength(1);
    expect(decisionCell(page, 'facebook:1')).toContain('withheld');
  });

  test('a note that wasn’t saved stays in the field, and says so', async () => {
    const page = await shown();
    answer = () => new Response('', {status: 500});
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    const field = controls(page)!.querySelector('textarea')!;
    field.value = 'kept';
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(text(controls(page))).toContain('Your note isn’t saved.'));
    expect(field.value).toBe('kept');
  });

  test('of two days’ answers, the one with the later copy of a post says whether an approval is stale', async () => {
    vi.setSystemTime(new Date('2026-11-13T21:00:00Z')); // the day after, so both days are asked for
    const approved = decision({status: 'approved', approval: approval('10:25 off Camano')});
    const earlier = FIXTURE_POSTS[0]!;
    const later = {...earlier, lastSeenAt: at('17:00')};
    const fetched = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith('/api/review/posts')) return fetched(input, init);
      return url.endsWith(FIXTURE_DAY) ? json({posts: [later], reports: [{...approved, stale: true}]})
        : json({posts: [earlier], reports: [approved]});
    });
    const page = await shown();
    expect(decisionCell(page, 'facebook:1')).toContain('waiting');
  });

  test('an older load answering last doesn’t put back what a newer one replaced', async () => {
    const approved = decision({status: 'approved', approval: approval('10:25 off Camano')});
    decisions = [approved];
    const page = await shown();
    const fetched = globalThis.fetch;
    let release!: () => void, asked = 0;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (!String(input).startsWith('/api/review/posts')) return fetched(input, init);
      // The first load asked now is answered only later, with what was so when it was asked.
      if (asked++ === 0) return new Promise<Response>(r => { release = () => r(json({posts, reports: [approved]})); });
      return json({posts, reports: [{...approved, stale: true}]});
    });
    poll();
    await vi.waitFor(() => expect(asked).toBeGreaterThan(0));
    // a refusal for changed words asks for the day anew, while the poll's load is still out
    answer = () => json({error: 'x', reason: 'wording', report: null}, 409);
    row(page, 'facebook:4').click();
    press('w');
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('waiting'));
    release();
    await new Promise(r => setTimeout(r, 20));
    expect(decisionCell(page, 'facebook:1')).toContain('waiting');
  });

  const placeCell = (page: Element, id: string) => text(row(page, id).querySelector('td.place'));
  const since = (page: Element, id: string) => text(row(page, id).querySelector('td.since'));
  const menu = (page: Element) => table(page).querySelector<HTMLSelectElement>('tr.controls select.change')!;
  const why = (page: Element) => table(page).querySelector<HTMLSelectElement>('tr.controls select.why');
  const choose = (select: HTMLSelectElement, starting: string) => {
    select.value = [...select.options].find(o => o.textContent!.trim().replace('✓ ', '').startsWith(starting))!.value;
    select.dispatchEvent(new Event('change'));
  };
  const drag = (page: Element, id: string, lon = -122.5, lat = 48.2) => page.shadowRoot!.querySelector('review-map')!
    .dispatchEvent(new CustomEvent('review-move', {detail: {id, lon, lat}, bubbles: true, composed: true}));
  const mapRow = (page: Element, id: string) => page.shadowRoot!.querySelector('review-map')!.day!.groups.flatMap(g => g.rows).find(r => r.id === id)!;
  /** The row and the one above it, whose “since the one before” is measured from it. */
  const both = async () => {
    const page = await shown();
    row(page, 'facebook:4').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    return page;
  };
  const above = (page: Element, id: string) => [...page.shadowRoot!.querySelector('review-map')!.day!.hops]
    .find(([, hop]) => hop.from === id)![0];

  test('choosing another place sends it whole, moves the map point and measures from it', async () => {
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    expect([...menu(page).options].map(o => o.textContent!.trim())).toEqual(
      ['change…', expect.stringContaining('✓ Camano Head · point'), expect.stringContaining('Mukilteo'), 'No place']);
    const next = above(page, 'facebook:1');
    const before = since(page, next);
    choose(menu(page), 'Mukilteo');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({change: {place: {kind: 'place', place: {name: 'Mukilteo', lon: -122.3045, lat: 47.9445, kind: 'city',
      role: 'where the observer stood', radiusKm: expect.any(Number)}}}, approval: {reading: {place: {name: 'Camano Head'}}}});
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('you,'));
    expect(placeCell(page, 'facebook:1')).toContain('Mukilteo');
    expect(placeCell(page, 'facebook:1')).toContain('corrected');
    expect(mapRow(page, 'facebook:1').place).toMatchObject({lon: -122.3045, lat: 47.9445});
    expect(since(page, next)).not.toBe(before);
    expect(selected(page)).toBe('facebook:1');

    button(page, 'approved').click();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    // the reader's own reading goes: the API puts the stored correction in it
    expect(sent[1]!.approval!.reading.place).toMatchObject({name: 'Camano Head'});
  });

  test('“No place” takes it off the map and can’t be approved', async () => {
    const page = await both();
    choose(menu(page), 'No place');
    await vi.waitFor(() => expect(sent[0]!.change).toEqual({place: {kind: 'none'}}));
    expect(placeCell(page, 'facebook:4')).toContain('no place corrected');
    expect(mapRow(page, 'facebook:4').place).toBeNull();
    expect(button(page, 'approved').disabled).toBe(true);
    expect(text(controls(page))).toContain('It has no place, so it can’t be approved.');
  });

  test('a dragged point is saved at once, then asks why, and can’t be approved until told', async () => {
    const page = await both();
    drag(page, 'facebook:4', -122.500001, 48.2);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change).toEqual({place: {kind: 'dragged', lon: -122.5, lat: 48.2, radius_m: 1500, reason: null}});
    await vi.waitFor(() => expect(why(page)).not.toBeNull());
    expect(why(page)!.value).toBe('');
    expect(placeCell(page, 'facebook:4')).toContain('put there by hand');
    expect(placeCell(page, 'facebook:4')).toContain('Say why it moved');
    expect(button(page, 'approved').disabled).toBe(true);
    press('a');
    expect(sent).toHaveLength(1);
    choose(why(page)!, 'moved: what I know');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({base_version: 1, change: {place: {kind: 'dragged', reason: 'knowledge'}}});
    await vi.waitFor(() => expect(button(page, 'approved').disabled).toBe(false));
    expect(placeCell(page, 'facebook:4')).toContain('moved: what I know');
  });

  test('another field corrected while a move is held keeps the move, and sends none of it', async () => {
    const page = await both();
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:4')).toContain('approved you,'));
    row(page, 'facebook:4').click();
    drag(page, 'facebook:4');
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).toContain('Your move isn’t saved'));
    const field = table(page).querySelector<HTMLInputElement>('input.animals-field')!;
    field.value = 'T36Bs';
    field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.change).toEqual({animals: {text: 'T36Bs', identifiers: ['T36Bs'], entity: 'SSA:0000002'}});
    expect(sent[1]!.approval!.reading.place).toMatchObject({name: 'Hat Island'});
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).toContain('Your move isn’t saved'));
    expect(placeCell(page, 'facebook:4')).not.toContain('meanwhile');
  });

  test('“Put it back” returns to the reader’s place', async () => {
    const page = await both();
    drag(page, 'facebook:4');
    await vi.waitFor(() => expect(button(page, 'approved').disabled).toBe(true));
    const putBack = () => table(page).querySelector<HTMLButtonElement>('button[data-act="put-back"]');
    await vi.waitFor(() => expect(putBack()?.disabled).toBe(false));
    putBack()!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.change).toEqual({place: null});
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).toContain('Hat Island'));
    expect(placeCell(page, 'facebook:4')).not.toContain('corrected');
    expect(mapRow(page, 'facebook:4').place).toMatchObject({lat: 48.02});
  });

  test('a point moved on an approved report is sent only once there is a reason', async () => {
    const page = await both();
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:4')).toContain('approved you,'));
    row(page, 'facebook:4').click();
    drag(page, 'facebook:4');
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).toContain('Your move isn’t saved: say why it moved'));
    expect(decisionCell(page, 'facebook:4')).toContain('your move isn’t saved');
    expect(sent).toHaveLength(1);
    expect(mapRow(page, 'facebook:4').place).toMatchObject({lon: -122.5, lat: 48.2});
    expect(decisionCell(page, 'facebook:4')).not.toContain('read differently');
    choose(why(page)!, 'moved: the text says so');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({base_version: 1, change: {place: {reason: 'text'}}, approval: {reading: {place: {name: 'Hat Island'}}}});
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:4')).toContain('approved you,'));
    expect(decisionCell(page, 'facebook:4')).not.toContain('read differently');
  });

  test('another curator’s correction shows on a poll, moving no row', async () => {
    const page = await shown();
    const ids = () => [...table(page).querySelectorAll<HTMLTableRowElement>('tr.row')].map(r => r.dataset['id']);
    const before = ids();
    decisions = [decision({status: 'waiting', corrections: {place: {kind: 'dragged', lon: -122.5, lat: 48.2, radius_m: 1500, reason: 'context'}}})];
    poll();
    await vi.waitFor(() => expect(placeCell(page, 'facebook:1')).toContain('corrected · moved: the reports around it'));
    expect(mapRow(page, 'facebook:1').place).toMatchObject({lon: -122.5});
    expect(ids()).toEqual(before);
    expect(page.shadowRoot!.querySelector('.bar')).toBeNull();
  });

  test('a report with no place read is placed where the map says, and asks why', async () => {
    posts = [post('901', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [comment('7', 'Wren Example', '10:30', '10:25 orcas heading north')])];
    const page = await shown();
    row(page, 'facebook:7').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    drag(page, 'facebook:7');
    await vi.waitFor(() => expect(why(page)).not.toBeNull());
    expect(sent[0]!.change).toEqual({place: {kind: 'dragged', lon: -122.5, lat: 48.2, radius_m: 1500, reason: null}});
    expect(why(page)!.value).toBe('');
    expect(mapRow(page, 'facebook:7').place).toMatchObject({lon: -122.5, lat: 48.2});
  });

  const act = (page: Element, name: string) => table(page).querySelector<HTMLButtonElement>(`tr.controls button[data-act="${name}"]`);
  /** An approved report with its point moved, the move held for its reason. */
  const holding = async () => {
    const page = await both();
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:4')).toContain('approved you,'));
    row(page, 'facebook:4').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    drag(page, 'facebook:4');
    await vi.waitFor(() => expect(why(page)).not.toBeNull());
    return page;
  };
  const saved = () => decisions.find(d => d.comment_id === '4')!;

  test.each([['the u key', () => press('u')], ['the Undo button', (page: Element) => button(page, 'undo').click()],
    ['“Discard my move”', (page: Element) => act(page, 'discard-move')!.click()]])('%s drops a held move and sends nothing', async (_, undo) => {
    const page = await holding();
    undo(page);
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).not.toContain('isn’t saved'));
    expect(mapRow(page, 'facebook:4').place).toMatchObject({lat: 48.02});
    expect(sent).toHaveLength(1);
    expect(decisionCell(page, 'facebook:4')).toContain('approved you,');
  });

  test('a status change with a held move and no reason asks for the reason', async () => {
    const page = await holding();
    press('w');
    button(page, 'waiting').click();
    await vi.waitFor(() => expect(text(controls(page))).toContain('Say why it moved first, or discard your move.'));
    expect(sent).toHaveLength(1);
  });

  test('a refused save keeps the move, and a status change then sends it first', async () => {
    const page = await holding();
    answer = () => new Response('', {status: 500});
    choose(why(page)!, 'moved: what I know');
    await vi.waitFor(() => expect(text(controls(page))).toContain('Not saved: we couldn’t reach the server'));
    await vi.waitFor(() => expect(act(page, 'keep-move')?.textContent).toBe('Save my move'));
    expect(placeCell(page, 'facebook:4')).toContain('Your move isn’t saved');
    expect(mapRow(page, 'facebook:4').place).toMatchObject({lon: -122.5});
    answer = save;
    press('w');
    await vi.waitFor(() => expect(sent).toHaveLength(4));
    expect(sent[2]).toMatchObject({base_version: 1, change: {place: {reason: 'knowledge'}}});
    expect(sent[3]).toMatchObject({base_version: 2, change: {status: 'withheld'}});
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).not.toContain('isn’t saved'));
  });

  test('another’s correction met while a move is held is shown, and the move is kept until the curator decides', async () => {
    const page = await holding();
    const theirs = {kind: 'dragged', lon: -122.4, lat: 48.1, radius_m: 1500, reason: 'text'} as const;
    decisions = [{...saved(), version: 2, changed_by: {id: 2, name: 'Scott'}, corrections: {place: theirs}}];
    poll();
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).toContain('Scott changed this report meanwhile'));
    expect(mapRow(page, 'facebook:4').place).toMatchObject({lon: -122.4});
    press('w');
    await vi.waitFor(() => expect(text(controls(page))).toContain('Keep your move or discard it first.'));
    expect(sent).toHaveLength(1);
    act(page, 'keep-move')!.click();
    await vi.waitFor(() => expect(mapRow(page, 'facebook:4').place).toMatchObject({lon: -122.5}));
    choose(why(page)!, 'moved: what I know');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.base_version).toBe(2);
  });

  test('a held move is sent on the version it was made on, so another’s correction refuses it', async () => {
    const page = await holding();
    const theirs = {kind: 'none'} as const;
    answer = () => json({error: 'x', reason: 'version',
      report: {...saved(), version: 2, changed_by: {id: 2, name: 'Scott'}, corrections: {place: theirs}}}, 409);
    choose(why(page)!, 'moved: what I know');
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).toContain('Scott changed this report meanwhile'));
    expect(sent[1]!.base_version).toBe(1);
  });

  test('a note saved meanwhile is no conflict, and a held move is kept across a change of day', async () => {
    const page = await holding();
    const field = controls(page)!.querySelector('textarea')!;
    field.value = 'n';
    field.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:4')).toContain('has a note'));
    expect(placeCell(page, 'facebook:4')).not.toContain('meanwhile');
    const date = page.shadowRoot!.querySelector<HTMLInputElement>('input[type=date]')!;
    date.value = '2026-11-11';
    date.dispatchEvent(new Event('blur'));
    await vi.waitFor(() => expect(text(notice(page))).toContain('A move you made isn’t saved.'));
    date.value = FIXTURE_DAY;
    date.dispatchEvent(new Event('blur'));
    await vi.waitFor(() => expect(row(page, 'facebook:4')).toBeTruthy());
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).toContain('Your move isn’t saved'));
  });

  test('“Move it on the map” arms the map; a second press, Escape and a move disarm it', async () => {
    const page = await both();
    const map = () => page.shadowRoot!.querySelector('review-map') as unknown as {armed: boolean};
    const armed = async (want: boolean) => vi.waitFor(() => {
      expect(map().armed).toBe(want);
      expect(act(page, 'move')!.getAttribute('aria-pressed')).toBe(String(want));
    });
    const tap = () => act(page, 'move')!.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    tap();
    await armed(true);
    expect(text(controls(page))).toContain('Drag its point, or click the map where it was.');
    tap();
    await armed(false);
    tap();
    await armed(true);
    press('Escape');
    await armed(false);
    expect(selected(page)).toBe('facebook:4');
    tap();
    await armed(true);
    drag(page, 'facebook:4');
    await armed(false);
  });

  test('Escape during an armed drag cancels it and disarms, keeping the selection', async () => {
    const page = await both();
    act(page, 'move')!.click();
    const map = page.shadowRoot!.querySelector('review-map') as unknown as {armed: boolean};
    await vi.waitFor(() => expect(map.armed).toBe(true));
    // The map's own gestures, on a stand-in: the page's map is not drawn here.
    const element = document.createElement('div');
    const moved = vi.fn();
    const gesture = moveByPointer({element, pointsAt: () => ['facebook:4'], unproject: () => ({lng: 0, lat: 0}), pan: () => {}, cursor: () => {}},
      {selected: () => ({id: 'facebook:4', placed: true}), armed: () => map.armed, moving: () => {}, moved});
    const down = new MouseEvent('pointerdown', {button: 0, buttons: 1});
    Object.defineProperty(down, 'isPrimary', {value: true});
    element.dispatchEvent(down);
    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', cancelable: true}));
    await vi.waitFor(() => expect(map.armed).toBe(false));
    expect(selected(page)).toBe('facebook:4');
    expect(moved).not.toHaveBeenCalled();
    gesture.dispose();
  });

  const theirs = {kind: 'dragged', lon: -122.4, lat: 48.1, radius_m: 1500, reason: 'text'} as const;

  test('a failed “Save my move” keeps the move', async () => {
    const page = await holding();
    answer = () => new Response('', {status: 500});
    choose(why(page)!, 'moved: what I know');
    await vi.waitFor(() => expect(act(page, 'keep-move')?.disabled).toBe(false));
    act(page, 'keep-move')!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    await vi.waitFor(() => expect(act(page, 'keep-move')?.disabled).toBe(false));
    expect(placeCell(page, 'facebook:4')).toContain('Your move isn’t saved');
    expect(mapRow(page, 'facebook:4').place).toMatchObject({lon: -122.5});
  });

  test('a failed “Keep my move” on a report no longer approved keeps the move', async () => {
    const page = await holding();
    decisions = [{...saved(), version: 2, status: 'waiting', approval: null, approved: null, changed_by: {id: 2, name: 'Scott'},
      corrections: {place: theirs}}];
    poll();
    await vi.waitFor(() => expect(act(page, 'keep-move')).not.toBeNull());
    answer = () => new Response('', {status: 500});
    act(page, 'keep-move')!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    await vi.waitFor(() => expect(act(page, 'keep-move')?.disabled).toBe(false));
    expect(placeCell(page, 'facebook:4')).toContain('Your move isn’t saved');
    expect(mapRow(page, 'facebook:4').place).toMatchObject({lon: -122.5});
    answer = save;
    act(page, 'keep-move')!.click();
    await vi.waitFor(() => expect(placeCell(page, 'facebook:4')).not.toContain('isn’t saved'));
    expect(sent[2]).toMatchObject({base_version: 2, change: {place: {lon: -122.5}}});
  });

  test('a move waiting for its reason doesn’t hide that the report reads differently', async () => {
    const approved = approval(FIXTURE_POSTS[0]!.comments[0]!.texts[0]!.text); // heading north, without the milling now read
    decisions = [decision({status: 'approved', approval: approved})];
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    drag(page, 'facebook:1');
    await vi.waitFor(() => expect(why(page)).not.toBeNull());
    expect(decisionCell(page, 'facebook:1')).toContain('read differently since approved');
    expect(text(controls(page))).toContain('Approved as:');
    expect(button(page, 'approved').disabled).toBe(true);
  });

  test('choosing the reader’s place while a move is held puts back a saved correction too', async () => {
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    choose(menu(page), 'Mukilteo');
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('you,'));
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you,'));
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    drag(page, 'facebook:1');
    await vi.waitFor(() => expect(act(page, 'discard-move')).not.toBeNull());
    expect(act(page, 'put-back')).toBeNull();
    choose(menu(page), 'Camano Head');
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]!.change).toEqual({place: null});
    await vi.waitFor(() => expect(mapRow(page, 'facebook:1').place).toMatchObject({name: 'Camano Head'}));
  });

  test('a second correction made before the first is answered is sent after it, on its version', async () => {
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(menu(page)).toBeTruthy());
    let release!: () => void;
    answer = change => new Promise(r => { release = () => r(save(change)); });
    choose(menu(page), 'Mukilteo');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await vi.waitFor(() => expect(placeCell(page, 'facebook:1')).toContain('corrected'));
    choose(menu(page), 'No place');
    await vi.waitFor(() => expect(placeCell(page, 'facebook:1')).toContain('no place'));
    expect(sent).toHaveLength(1);
    const first = release;
    answer = save;
    first();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({base_version: 1, change: {place: {kind: 'none'}}});
    expect(placeCell(page, 'facebook:1')).toContain('no place');
  });
});

describe('the area of a place', () => {
  const area = (page: Element) => table(page).querySelector<HTMLSelectElement>('tr.controls select.area')!;
  const options = (page: Element) => [...area(page).options].map(o => o.textContent!.trim());
  const choose = (page: Element, value: string) => {
    area(page).value = value;
    area(page).dispatchEvent(new Event('change'));
  };
  const placeCell = (page: Element, id: string) => text(row(page, id).querySelector('td.place'));
  const circleKm = (page: Element) => {
    const map = page.shadowRoot!.querySelector('review-map')!;
    return map.day!.groups.flatMap(g => g.rows).find(r => r.id === 'facebook:1')!.place!.radiusKm;
  };
  const select = async (page: Element) => {
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(area(page)).toBeTruthy());
  };

  test('shows the reader’s area among the sizes; widening the reader’s place is a correction, and its own area puts it back', async () => {
    const page = await shown();
    await select(page);
    expect(options(page)).toEqual(['Area: 0.5 km', 'Area: 1.5 km', 'Area: 3 km', 'Area: 3.7 km', 'Area: 5 km']);
    expect(area(page).value).toBe('3700');
    choose(page, '5000');
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('waiting you,'));
    expect(sent[0]!.change).toEqual({place: {kind: 'place', radius_m: 5000, place: expect.objectContaining({name: 'Camano Head', radiusKm: 3.7})}});
    expect(sent[0]!.reader_said.places[0]).toMatchObject({name: 'Camano Head', radius_m: 3700, kind: 'point', chosen: true});
    expect(sent[0]!.reader_said.places.filter(p => p.chosen)).toHaveLength(1);
    expect(placeCell(page, 'facebook:1')).toContain('area widened to 5 km · was 3.7 km');
    expect(circleKm(page)).toBe(5);
    // Choosing the place already chosen keeps its area.
    const places = table(page).querySelector<HTMLSelectElement>('tr.controls select.change')!;
    places.value = '0';
    places.dispatchEvent(new Event('change'));
    expect(sent).toHaveLength(1);
    choose(page, '3700');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.change).toEqual({place: null});
    await vi.waitFor(() => expect(placeCell(page, 'facebook:1')).not.toContain('area '));
  });

  test('narrows another of the reader’s places, which keeps the choice when its own area returns', async () => {
    const page = await shown();
    await select(page);
    const places = table(page).querySelector<HTMLSelectElement>('tr.controls select.change')!;
    places.value = '1';
    places.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('waiting you,'));
    const {place} = sent[0]!.change.place as {place: {radiusKm: number, name: string}};
    choose(page, '500');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.change.place).toEqual({kind: 'place', radius_m: 500, place});
    await vi.waitFor(() => expect(placeCell(page, 'facebook:1')).toContain(`area narrowed to 0.5 km · was ${place.radiusKm} km`));
    choose(page, String(place.radiusKm * 1000));
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]!.change.place).toEqual({kind: 'place', place});
  });

  test('sets a moved point’s area, keeping its reason, and undo puts the area back', async () => {
    const moved = {kind: 'dragged' as const, lon: -122.5, lat: 48.2, radius_m: 1500, reason: 'context' as const};
    decisions = [decision({status: 'waiting', post_id: '901', corrections: {place: moved}})];
    const page = await shown();
    await select(page);
    expect(area(page).value).toBe('1500');
    choose(page, '3000');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change).toEqual({place: {...moved, radius_m: 3000, area_set: true}});
    await vi.waitFor(() => expect(placeCell(page, 'facebook:1')).toContain('area widened to 3 km · was 1.5 km'));
    expect(circleKm(page)).toBe(3);
    await vi.waitFor(() => expect(button(page, 'undo')?.disabled).toBe(false));
    button(page, 'undo').click();
    await vi.waitFor(() => expect(circleKm(page)).toBe(1.5));
    await vi.waitFor(() => expect(area(page).disabled).toBe(false));
    choose(page, '3000');
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    await vi.waitFor(() => expect(area(page).disabled).toBe(false));
    // A point moved again keeps the area set for it.
    page.shadowRoot!.querySelector('review-map')!.dispatchEvent(new CustomEvent('review-move', {detail: {id: 'facebook:1', lon: -122.4, lat: 48.1}, bubbles: true, composed: true}));
    await vi.waitFor(() => expect(sent).toHaveLength(4));
    expect(sent[3]!.change.place).toMatchObject({kind: 'dragged', radius_m: 3000, area_set: true, reason: null});
    // The default chosen again is no area set.
    await vi.waitFor(() => expect(area(page).disabled).toBe(false));
    choose(page, '1500');
    await vi.waitFor(() => expect(sent).toHaveLength(5));
    expect(sent[4]!.change.place).toEqual({kind: 'dragged', lon: -122.4, lat: 48.1, radius_m: 1500, reason: null});
  });

  test('puts back only for the area the reader gives now, not the one the saved place had', async () => {
    const place = {name: 'Camano Head', lon: -122.368, lat: 48.056, radiusKm: 3, kind: 'point', role: null};
    decisions = [decision({status: 'waiting', post_id: '901', corrections: {place: {kind: 'place', place, radius_m: 5000}}})];
    const page = await shown();
    await select(page);
    choose(page, '3000');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change.place).toEqual({kind: 'place', place, radius_m: 3000});
    expect(sent[0]!.reader_said.release).toEqual(expect.any(String));
  });

  test('an approved report stays approved, sent with what would be approved', async () => {
    const page = await shown();
    await select(page);
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you,'));
    await select(page);
    choose(page, '3000');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.approval).toBeDefined();
    await vi.waitFor(() => expect(placeCell(page, 'facebook:1')).toContain('area narrowed to 3 km'));
    expect(decisionCell(page, 'facebook:1')).toContain('approved');
    expect(decisions.find(d => d.post_id === '901')!.approval!.reading.place!.radiusKm).toBe(3);
  });

  test('names every wording the reading rests on, without its words', async () => {
    const page = await shown();
    await select(page);
    choose(page, '5000');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const {wordings} = sent[0]!.reader_said;
    expect(wordings.map(w => [w.kind, w.id])).toEqual(expect.arrayContaining([['comment', '1'], ['comment', '3'], ['title', '0']]));
    expect(wordings[0]).toEqual({kind: 'comment', id: '1', first_seen_at: at('10:30'),
      hash: textHash('10:25 they are passing Camano Head, heading north and milling')});
    expect(JSON.stringify(sent[0]!.reader_said)).not.toContain('passing');
  });

  test('a chosen place the reading no longer offers can still be widened', async () => {
    posts = [post('901', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [comment('1', 'Wren Example', '10:30', '10:25 orcas heading north')])];
    const place = {name: 'Camano Head', lon: -122.368, lat: 48.056, radiusKm: 3.7, kind: 'point', role: null};
    decisions = [decision({status: 'waiting', post_id: '901', corrections: {place: {kind: 'place', place, radius_m: 5000}}})];
    const page = await shown();
    await select(page);
    choose(page, '500');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change.place).toEqual({kind: 'place', place, radius_m: 500});
    await vi.waitFor(() => expect(area(page).disabled).toBe(false));
    choose(page, '3700');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.change.place).toEqual({kind: 'place', place});
  });

  test('a ferry route has no size menu, and is sent with its line', async () => {
    const route = {name: 'Mukilteo–Clinton ferry', lon: -122.33, lat: 47.96, radiusKm: 1, kind: 'ferry route', role: null,
      line: [[-122.3045, 47.9445], [-122.356, 47.975]] as [number, number][]};
    decisions = [decision({status: 'waiting', post_id: '901', corrections: {place: {kind: 'place', place: route}}})];
    const page = await shown();
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
    expect(area(page)).toBeNull();
  });

  test('a move not yet saved for want of its reason stays unsaved with its new area', async () => {
    const page = await shown();
    await select(page);
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you,'));
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(area(page)).toBeTruthy());
    page.shadowRoot!.querySelector('review-map')!.dispatchEvent(new CustomEvent('review-move', {detail: {id: 'facebook:1', lon: -122.4, lat: 48.1}, bubbles: true, composed: true}));
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('your move isn’t saved'));
    choose(page, '5000');
    await vi.waitFor(() => expect(circleKm(page)).toBe(5));
    expect(sent).toHaveLength(1);
  });
});

describe('correcting a time, the animals and the group', () => {
  const cell = (page: Element, id: string, name: 'read' | 'time-cell') =>
    row(page, id).querySelector<HTMLElement>(name === 'read' ? 'td.read' : 'td.when')!;
  const timeField = (page: Element) => table(page).querySelector<HTMLInputElement>('input.time-field')!;
  const aboutBox = (page: Element) => table(page).querySelector<HTMLInputElement>('label.about input')!;
  const animalsField = (page: Element) => table(page).querySelector<HTMLInputElement>('input.animals-field')!;
  const groupMenu = (page: Element) => table(page).querySelector<HTMLSelectElement>('select.group-menu')!;
  const epoch = (clock: string) => Date.parse(at(clock)) / 1000;
  const order = (page: Element) => [...table(page).querySelectorAll<HTMLTableRowElement>('tr.row')].map(r => r.dataset['id']!);
  const headingOf = (page: Element, id: string) => text(row(page, id).closest('tbody')!.querySelector('tr.group'));
  const select = async (page: Element, id: string) => {
    row(page, id).click();
    await vi.waitFor(() => expect(timeField(page)).not.toBeNull());
  };
  const enter = (field: HTMLInputElement, value: string) => {
    field.value = value;
    field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, composed: true}));
  };
  const act = (page: Element, name: string) => table(page).querySelector<HTMLButtonElement>(`button[data-act="${name}"]`)!;

  test('a time is sent as epoch seconds, shows what was read, and moves the row only once saved', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    const before = order(page);
    let release!: (r: Response) => void;
    answer = () => new Promise(r => { release = r; });
    expect(timeField(page).value).toBe('10:25');
    enter(timeField(page), '12:55');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change).toEqual({time: {at: epoch('12:55'), about: false}});
    expect(sent[0]!.approval!.reading.time).toMatchObject({at: epoch('10:25'), from: 'text'});
    expect(sent[0]!.reader_said.time).toMatchObject({at: epoch('10:25'), from: 'text'});
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'time-cell'))).toContain('12:55 corrected was 10:25'));
    expect(order(page)).toEqual(before);
    release(save(sent[0]!));
    await vi.waitFor(() => expect(order(page)[0]).toBe('facebook:1'));
    expect(selected(page)).toBe('facebook:1');
  });

  test('another curator’s time shows on a poll and moves nothing; a day first shown is in the corrected order', async () => {
    const page = await shown();
    const before = order(page);
    decisions = [decision({status: 'waiting', corrections: {time: {at: epoch('12:55'), about: false}}})];
    poll();
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'time-cell'))).toContain('12:55 corrected was 10:25'));
    expect(order(page)).toEqual(before);
    page.remove();
    const again = await shown();
    await vi.waitFor(() => expect(order(again)[0]).toBe('facebook:1'));
  });

  test('a corrected time measures the hops again, and a rough one gets no speed colour', async () => {
    const page = await shown();
    const since = () => text(row(page, 'facebook:1').querySelector('td.since'));
    const before = since();
    await select(page, 'facebook:1');
    // after the last report with a time of its own, and before one with only a rough time
    enter(timeField(page), '12:35');
    await vi.waitFor(() => expect(since()).not.toBe(before));
    expect(since()).not.toContain('time not known exactly');
    await vi.waitFor(() => expect(aboutBox(page).disabled).toBe(false));
    aboutBox(page).click();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.change).toEqual({time: {at: epoch('12:35'), about: true}});
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'time-cell'))).toContain('~12:35 corrected, about'));
    expect(since()).toContain('time not known exactly');
    expect(row(page, 'facebook:1').querySelector('td.since .swatch')).toBeNull();
  });

  test('leaving the field unchanged, or the box, sends nothing; put back returns the time and its place in order', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    const before = order(page);
    timeField(page).dispatchEvent(new FocusEvent('focusout', {bubbles: true}));
    expect(sent).toEqual([]);
    enter(timeField(page), '12:55');
    await vi.waitFor(() => expect(act(page, 'put-back-time')?.disabled).toBe(false));
    act(page, 'put-back-time').click();
    await vi.waitFor(() => expect(sent[1]!.change).toEqual({time: null}));
    await vi.waitFor(() => expect(order(page)).toEqual(before));
    expect(timeField(page).value).toBe('10:25');
  });

  test('animals typed are read as a post’s are, sent with the reading, and shown with what was read', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    enter(animalsField(page), 'T36Bs');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change).toEqual({animals: {text: 'T36Bs', identifiers: ['T36Bs'], entity: 'SSA:0000002'}});
    expect(sent[0]!.approval!.reading.animals).toEqual(['T137s', 'SSA:0000002']);
    expect(sent[0]!.reader_said.animals).not.toContain('T36Bs');
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'read'))).toContain('T36Bs · heading north · milling'));
    expect(text(cell(page, 'facebook:1', 'read'))).toContain('corrected · was T137s');
    await vi.waitFor(() => expect(act(page, 'put-back-animals').disabled).toBe(false));
    act(page, 'put-back-animals').click();
    await vi.waitFor(() => expect(sent[1]!.change).toEqual({animals: null}));
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'read'))).not.toContain('corrected'));
  });

  test('a name in which no animal is read is refused, and the species typed sets the speed', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    enter(animalsField(page), 'something big');
    await vi.waitFor(() => expect(text(controls(page))).toContain('No animal is read in “something big”'));
    expect(sent).toEqual([]);
    enter(animalsField(page), 'humpbacks');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change.animals).toEqual({text: 'humpbacks', identifiers: [], entity: 'SSA:0000901'});
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'read'))).toContain('Humpback whale'));
    expect(text(controls(page))).not.toContain('No animal is read');
  });

  const move = (page: Element, value: string) => {
    groupMenu(page).value = value;
    groupMenu(page).dispatchEvent(new Event('change'));
  };
  /** The value of the offered group whose label starts so. */
  const offered = (page: Element, label: string) => [...groupMenu(page).options].find(o => o.textContent!.trim().startsWith(label))!.value;
  const LINE = 'facebook:901:0:10:05 - Orcas off Kayak Point heading south.';
  const HUMPBACKS = ['facebook:12', 'facebook:11'];

  test('a report moved to another group is listed there, or in one of its own, and can go back', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    await select(page, 'facebook:1');
    const own = headingOf(page, 'facebook:1');
    expect([...groupMenu(page).options].map(o => o.textContent!.trim())).toEqual(
      [expect.stringMatching(/^Biggs · .+10:05/), expect.stringMatching(/^Humpback · Double Bluff.+09:40/), 'A group of its own']);
    move(page, offered(page, 'Humpback'));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    // It names the reports it is now with, and the ones it was with; a line by no word of it.
    const {group} = sent[0]!.change;
    expect(group!.with).toEqual(HUMPBACKS);
    expect(group!.not_with).toEqual(['maplify:2', 'facebook:4', 'maplify:1', expect.stringMatching(/^facebook:line:[0-9a-f]{8}$/)]);
    await vi.waitFor(() => expect(headingOf(page, 'facebook:1')).toContain('Double Bluff'));
    expect(text(cell(page, 'facebook:1', 'read'))).toContain('moved from Biggs');
    await vi.waitFor(() => expect(groupMenu(page).disabled).toBe(false));
    move(page, 'alone');
    await vi.waitFor(() => expect(sent[1]!.change).toEqual({group: {with: [], not_with: HUMPBACKS}}));
    await vi.waitFor(() => expect(headingOf(page, 'facebook:1')).toContain('1 report'));
    await vi.waitFor(() => expect(groupMenu(page).disabled).toBe(false));
    act(page, 'put-back-group').click();
    await vi.waitFor(() => expect(sent[2]!.change).toEqual({group: null}));
    await vi.waitFor(() => expect(headingOf(page, 'facebook:1')).toBe(own));
    expect(text(cell(page, 'facebook:1', 'read'))).not.toContain('moved from');
  });

  test('a report put in a group by a guess says so, and choosing that group confirms it', async () => {
    const page = await shown();
    expect(text(row(page, 'facebook:5').querySelector('.guess'))).toBe('in this group by when it was posted');
    await select(page, 'facebook:5');
    const [likely] = groupMenu(page).options;
    expect([text(likely!), likely!.disabled, likely!.selected]).toEqual(['Likely Biggs · Hat Island', true, true]);
    move(page, offered(page, 'Biggs'));
    await vi.waitFor(() => expect(sent[0]!.change.group!.with).toContain('facebook:4'));
    expect(sent[0]!.change.group!.not_with).toEqual([]);
    await vi.waitFor(() => expect(groupMenu(page).disabled).toBe(false));
    expect(row(page, 'facebook:5').querySelector('.guess')).toBeNull();
    expect(text(cell(page, 'facebook:5', 'read'))).not.toContain('moved from');
  });

  test('a move of an approved report says why it is back to waiting', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    await select(page, 'facebook:1');
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you'));
    await select(page, 'facebook:1');
    await vi.waitFor(() => expect(groupMenu(page).disabled).toBe(false));
    move(page, offered(page, 'Humpback'));
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('waiting'));
    expect(text(controls(page))).toContain('You moved this approved report, so it is back to waiting');
  });

  test('a report put with one that is then moved on says so, and is put in no group the curator didn’t choose', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    const settled = () => vi.waitFor(() => expect(groupMenu(page).disabled).toBe(false));
    await select(page, 'facebook:12');
    move(page, 'alone');
    await vi.waitFor(() => expect(headingOf(page, 'facebook:12')).toContain('1 report'));
    await select(page, 'facebook:4');
    await settled();
    move(page, 'own:facebook:12');
    await vi.waitFor(() => expect(headingOf(page, 'facebook:4')).toContain('2 reports'));
    expect(sent[1]!.change.group!.with).toEqual(['facebook:12']);
    await select(page, 'facebook:12');
    await settled();
    move(page, offered(page, 'Biggs'));
    await vi.waitFor(() => expect(text(cell(page, 'facebook:4', 'read'))).toContain('the reports it was moved to have since gone or changed group'));
    expect(text(cell(page, 'facebook:4', 'read'))).toContain('so it goes back to “Biggs');
    expect(text(cell(page, 'facebook:4', 'read'))).not.toMatch(/Double Bluff|by you/);
    page.remove();
    const again = await shown();
    expect(headingOf(again, 'facebook:4')).toBe(headingOf(again, 'maplify:2'));
    expect(text(cell(again, 'facebook:4', 'read'))).toContain('have since gone or changed group');
  });

  test('a report likely in a group with no other report to name can’t be confirmed there', async () => {
    // 77, with no place of its own, is likely with 12, the only other humpback.
    posts = [FIXTURE_POSTS[0]!, {...FIXTURE_POSTS[1]!, comments: FIXTURE_POSTS[1]!.comments.filter(c => c.id === '12')
      .flatMap(c => [c, {...c, id: '77', position: 77, texts: [{...c.texts[0]!, text: 'Still heading south'}]}])}];
    const page = await shown();
    await select(page, 'facebook:77');
    const options = () => [...groupMenu(page).options].map(o => text(o).trim());
    expect(options()).toEqual([expect.stringContaining('Likely Humpback'), expect.stringContaining('Biggs'), expect.stringContaining('Humpback'), 'A group of its own']);
    await select(page, 'facebook:12');
    move(page, offered(page, 'Biggs'));
    await vi.waitFor(() => expect(headingOf(page, 'facebook:12')).toBe(headingOf(page, 'facebook:4')));
    await select(page, 'facebook:77');
    await vi.waitFor(() => expect(options()).toEqual([expect.stringContaining('Likely Humpback'), expect.stringContaining('Biggs'), 'A group of its own']));
  });

  test('a corrected time keeps the animals an approval has, though its post has since lent them elsewhere', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    await select(page, 'facebook:1');
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you'));
    page.remove();
    // Another curator finds the post's other reports were of the humpbacks.
    const theirs = {with: HUMPBACKS, not_with: [], at: at('12:42')};
    decisions = [...decisions, ...['4', '5'].map(id => decision({id: `r${id}`, comment_id: id, status: 'waiting', corrections: {group: theirs}})),
      decision({id: 'line', source: 'line', comment_id: null, line_text: LINE.slice('facebook:901:0:'.length), line_nth: 0, status: 'waiting', corrections: {group: theirs}})];
    const again = await shown();
    expect(headingOf(again, LINE)).toBe(headingOf(again, 'facebook:11'));
    await select(again, 'facebook:1');
    expect(text(cell(again, 'facebook:1', 'read'))).toContain('T137s');
    enter(timeField(again), '10:20');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.approval!.reading.animals).toEqual(sent[0]!.approval!.reading.animals);
    expect(sent[1]!.approval!.wordings).toEqual(sent[0]!.approval!.wordings);
    await vi.waitFor(() => expect(text(cell(again, 'facebook:1', 'time-cell'))).toContain('corrected'));
    expect(decisionCell(again, 'facebook:1')).toContain('approved you');
    expect(text(cell(again, 'facebook:1', 'read'))).toContain('T137s');
  });

  test('a report’s thread is under it, and each other report in it can be gone to', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    const thread = table(page).querySelector('.thread')!;
    expect(text(thread)).toContain('Orcas · Port Susan');
    const ids = FIXTURE_POSTS[0]!.comments.filter(c => c.id === '1' || c.replyTo === '1').map(c => c.texts.at(-1)!.text.slice(0, 15));
    for (const words of ids) expect(text(thread)).toContain(words);
  });

  test('what was left out of the groups is listed after them, by post', async () => {
    const page = await shown();
    const last = [...table(page).querySelectorAll('tbody')].at(-1)!;
    expect(text(last)).toContain('Left out of the groups, by post');
    expect(text(last)).toContain('Orcas · Port Susan');
    expect(text(last)).toContain('Thank you for posting!');
  });

  test('u undoes a correction', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    enter(animalsField(page), 'J pod');
    await vi.waitFor(() => expect(button(page, 'undo')?.disabled).toBe(false));
    press('u');
    await vi.waitFor(() => expect(sent[1]).toMatchObject({change: {undo: true}, base_version: 1}));
  });

  test('a correction another curator got in first is refused and taken back', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    answer = () => json({error: 'x', reason: 'version', report: decision({status: 'waiting'})}, 409);
    enter(timeField(page), '12:55');
    await vi.waitFor(() => expect(text(notice(page))).toContain('Not saved: Scott changed this'));
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'time-cell'))).not.toContain('corrected'));
    expect(timeField(page).value).toBe('10:25');
  });

  test('a time corrected, undone and approved before the undo is saved approves the reader’s time', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    enter(timeField(page), '12:55');
    await vi.waitFor(() => expect(button(page, 'undo')?.disabled).toBe(false));
    let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    answer = async change => { if (change.change.undo) await held; return save(change); };
    press('u');
    press('a');
    await vi.waitFor(() => expect(message(page)).toContain('Wait until the undo is saved.'));
    release();
    await vi.waitFor(() => expect(timeField(page).value).toBe('10:25'));
    expect(sent).toHaveLength(2);
    await vi.waitFor(() => expect(button(page, 'approved').disabled).toBe(false));
    press('a');
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toMatchObject({change: {status: 'approved'}, base_version: 2});
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you'));
    expect(decisions[0]!.corrections.time).toBeUndefined();
    expect(decisions[0]!.approval!.reading.time).toEqual({at: epoch('10:25'), until: null, from: 'text', exact: true});
    expect(sent[2]!.approval!.reading.time).toEqual({at: epoch('10:25'), until: null, from: 'text', exact: true});
  });

  test('a correction of an approved report sends the reader’s reading, and it stays approved', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    button(page, 'approved').click();
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you'));
    row(page, 'facebook:1').click();
    await vi.waitFor(() => expect(animalsField(page)).not.toBeNull());
    enter(animalsField(page), 'T36Bs');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.approval!.reading.animals).toEqual(['T137s', 'SSA:0000002']);
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('approved you'));
    expect(decisionCell(page, 'facebook:1')).not.toContain('read differently');
  });

  test('a moved report’s animals are those its post lends to the group it is now in', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    await select(page, 'facebook:1');
    move(page, offered(page, 'Humpback'));
    await vi.waitFor(() => expect(headingOf(page, 'facebook:1')).toContain('Double Bluff'));
    expect(sent[0]!.reader_said.animals).toContain('T137s');
    // Its post's reports are of orcas, so there it has none of their names, nor their kind.
    expect(text(cell(page, 'facebook:1', 'read'))).not.toMatch(/T137|whale/i);
    await vi.waitFor(() => expect(button(page, 'approved').disabled).toBe(false));
    button(page, 'approved').click();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.approval!.reading.animals).toEqual([]);
    // nor does its approval rest on the line that names them, but it does on the title that dates it
    expect(sent[1]!.approval!.wordings.map(w => w.kind)).toEqual(['comment', 'comment', 'title']);
  });

  test('one’s own move takes the row only once it is saved', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    await select(page, 'facebook:1');
    const own = headingOf(page, 'facebook:1');
    let release!: (r: Response) => void;
    answer = () => new Promise(r => { release = r; });
    move(page, offered(page, 'Humpback'));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await vi.waitFor(() => expect(decisionCell(page, 'facebook:1')).toContain('saving group…'));
    expect(headingOf(page, 'facebook:1')).toBe(own);
    release(save(sent[0]!));
    await vi.waitFor(() => expect(headingOf(page, 'facebook:1')).toContain('Double Bluff'));
  });

  test('another curator’s move shows where the row is on a poll, and takes it when the day is next opened', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    const before = order(page), own = headingOf(page, 'facebook:1');
    decisions = [decision({status: 'waiting', corrections: {group: {with: HUMPBACKS, not_with: [], at: at('18:42')}}, moved_by: {id: 2, name: 'Scott'}})];
    poll();
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'read'))).toContain('moved to Humpback · Double Bluff by Scott'));
    expect(order(page)).toEqual(before);
    expect(headingOf(page, 'facebook:1')).toBe(own);
    expect(text(row(page, 'facebook:1').querySelector('td.since'))).toBe('');
    page.remove();
    const again = await shown();
    await vi.waitFor(() => expect(headingOf(again, 'facebook:1')).toContain('Double Bluff'));
    expect(text(cell(again, 'facebook:1', 'read'))).toContain('moved from Biggs');
  });

  test('a report moved to reports no longer on the day says so, where the join puts it, and can be put back', async () => {
    decisions = [decision({status: 'waiting', corrections: {group: {with: ['facebook:999'], not_with: []}}})];
    const page = await shown();
    await select(page, 'facebook:1');
    expect(headingOf(page, 'facebook:1')).toBe(headingOf(page, LINE));
    expect(text(cell(page, 'facebook:1', 'read'))).toContain('the reports it was moved to have since gone or changed group');
    act(page, 'put-back-group').click();
    await vi.waitFor(() => expect(sent[0]!.change).toEqual({group: null}));
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'read'))).not.toContain('moved to'));
  });

  const message = (page: Element) => text(controls(page)!.querySelector('.message'));

  test('a time is typed on the 24-hour clock or with pm, and what isn’t one is refused until put right', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    enter(timeField(page), '25:00');
    await vi.waitFor(() => expect(message(page)).toContain('isn’t read as a time'));
    enter(timeField(page), '10:25');
    await vi.waitFor(() => expect(message(page)).toBe(''));
    enter(timeField(page), '23:00');
    await vi.waitFor(() => expect(message(page)).toContain('That time hasn’t come yet.'));
    expect(sent).toEqual([]);
    enter(timeField(page), '12:55 pm');
    await vi.waitFor(() => expect(sent[0]).toMatchObject({change: {time: {at: epoch('12:55'), about: false}}, day: FIXTURE_DAY}));
    await vi.waitFor(() => expect(timeField(page).value).toBe('12:55'));
    expect(message(page)).toBe('');
  });

  test('a time the clocks went past is refused', async () => {
    vi.setSystemTime(new Date('2026-03-08T21:00:00Z'));
    window.history.replaceState(null, '', '/review?d=2026-03-08');
    const posted = '2026-03-08T11:00:00.000000Z';
    posts = [post('901', [line('Sunday, March 8th - ORCAS (Port Susan)', 0)],
      [comment('1', 'Wren Example', '10:30', '01:30 orcas off Camano Head', {postedAt: posted, firstSeenAt: posted})])];
    const page = await shown();
    await select(page, 'facebook:1');
    enter(timeField(page), '02:30');
    await vi.waitFor(() => expect(message(page)).toContain('the clocks went forward'));
    expect(sent).toEqual([]);
  });

  test('the time is saved when focus leaves its field, box and button together, and not before', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    enter(timeField(page), '12:55');
    await vi.waitFor(() => expect(act(page, 'put-back-time')).not.toBeNull());
    await vi.waitFor(() => expect(act(page, 'put-back-time').disabled).toBe(false));
    const group = table(page).querySelector('[data-field="time"]')!;
    const leave = (from: Element, to: Element | null) => from.dispatchEvent(new FocusEvent('focusout', {bubbles: true, relatedTarget: to}));
    timeField(page).value = '12:40';
    leave(timeField(page), aboutBox(page));
    leave(aboutBox(page), act(page, 'put-back-time'));
    expect(sent).toHaveLength(1);
    leave(act(page, 'put-back-time'), group.nextElementSibling);
    await vi.waitFor(() => expect(sent[1]!.change).toEqual({time: {at: epoch('12:40'), about: false}}));
  });

  test('another’s move is named for who made it, whoever changed the report last', async () => {
    posts = FIXTURE_POSTS;
    const page = await shown();
    decisions = [decision({status: 'waiting', note: 'n', corrections: {group: {with: HUMPBACKS, not_with: []}},
      moved_by: {id: 2, name: 'Scott'}, changed_by: {id: 3, name: 'Pat'}})];
    poll();
    await vi.waitFor(() => expect(text(cell(page, 'facebook:1', 'read'))).toContain('Double Bluff by Scott'));
    expect(text(cell(page, 'facebook:1', 'read'))).not.toContain('Pat');
  });

  test('a correction moves no row but the curator’s own, and the day is grouped again when it is next opened', async () => {
    const page = await shown();
    const before = order(page);
    // Another curator puts it far out in the strait.
    decisions = [decision({status: 'waiting', comment_id: '4', corrections: {place: {kind: 'dragged', lon: -123.2, lat: 48.5, radius_m: 1500, reason: 'text'}}})];
    poll();
    await vi.waitFor(() => expect(text(row(page, 'facebook:4').querySelector('td.place'))).toContain('put there by hand'));
    expect(order(page)).toEqual(before);
    page.remove();
    const again = await shown();
    expect(headingOf(again, 'facebook:4')).not.toBe(headingOf(again, LINE));
  });

  test('the animals are saved when focus leaves their field and its button, not before', async () => {
    const page = await shown();
    await select(page, 'facebook:1');
    enter(animalsField(page), 'T36Bs');
    await vi.waitFor(() => expect(act(page, 'put-back-animals')?.disabled).toBe(false));
    const leave = (from: Element, to: Element | null) => from.dispatchEvent(new FocusEvent('focusout', {bubbles: true, relatedTarget: to}));
    animalsField(page).value = 'J pod';
    leave(animalsField(page), act(page, 'put-back-animals'));
    expect(sent).toHaveLength(1);
    leave(act(page, 'put-back-animals'), groupMenu(page));
    await vi.waitFor(() => expect(sent[1]!.change).toMatchObject({animals: {text: 'J pod'}}));
  });

  test('codes that say no species keep the report’s', async () => {
    posts = [post('901', [line('Thursday, November 12th - GRAY WHALES (Port Susan)', 0)], [comment('1', 'Wren Example', '10:30', '10:25 gray whale off Camano Head')])];
    const page = await shown();
    await select(page, 'facebook:1');
    enter(animalsField(page), 'CRC53');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.change.animals).toEqual({text: 'CRC53', identifiers: ['CRC53'], entity: 'SSA:0000905'});
  });
});

describe('a report already published (160)', () => {
  const ID = 'maplify:1';
  const field = <T extends HTMLElement>(page: Element, selector: string) => controls(page)!.querySelector<T>(selector)!;
  const choose = async (page: Element, id = ID) => {
    row(page, id).click();
    await vi.waitFor(() => expect(row(page, id).classList).toContain('selected'));
    await vi.waitFor(() => expect(controls(page)).not.toBeNull());
  };
  const enter = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, composed: true}));
  };
  const drag = (page: Element, id: string) => page.shadowRoot!.querySelector('review-map')!
    .dispatchEvent(new CustomEvent('review-move', {detail: {id, lon: -122.5, lat: 48.2}, bubbles: true, composed: true}));
  /** What a curator decided on it while its source said what the fixture says, with these differences. */
  const noted = (said: Partial<ReaderSaid> = {}, over: Partial<Decision> = {}) => decision({id: 'p1', post_id: null, source: 'published', comment_id: null,
    published_id: ID, published_day: FIXTURE_DAY, status: 'waiting', note: 'seen twice', ...over, said: {
      time: {at: Date.parse(at('10:45')) / 1000, until: null, from: 'source', exact: true},
      places: [{name: 'x', lon: -122.36, lat: 48.06, roles: [], radius_m: null, kind: null, chosen: true}], animals: ['Orcinus orca rectipinnus', 'T137'], wordings: [],
      text_hash: textHash(FIXTURE_PUBLISHED[0]!.body!), ...said}});

  test('has the corrections and a note, and no buttons to approve or withhold it', async () => {
    const page = await shown();
    expect(decisionCell(page, ID).trim()).toBe('');
    await choose(page);
    expect(text(controls(page))).toContain('doesn’t change the map yet');
    for (const act of ['approved', 'withheld', 'not_sighting', 'waiting']) expect(button(page, act)).toBeNull();
    for (const key of ['a', 'w', 'x']) press(key);
    expect(sent).toEqual([]);

    const note = field<HTMLTextAreaElement>(page, 'textarea');
    note.value = 'seen twice';
    note.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({report: {source: 'published', published_id: ID}, base_version: 0, change: {note: 'seen twice'}, day: FIXTURE_DAY,
      reader_said: {time: {at: Date.parse(at('10:45')) / 1000, from: 'source'}, places: [{lon: -122.36, lat: 48.06, chosen: true}],
        animals: ['T137', 'Orcinus orca rectipinnus'], wordings: [], text_hash: textHash(FIXTURE_PUBLISHED[0]!.body!)}});
    expect(sent[0]!.approval).toBeUndefined();
    // its text is the source's, and isn't kept
    expect(JSON.stringify(sent[0])).not.toContain('Four orcas');
    await vi.waitFor(() => expect(decisionCell(page, ID)).toContain('published you,'));
    expect(decisionCell(page, ID)).not.toMatch(/waiting|differently/);
    expect(selected(page)).toBe(ID);
  });

  test('its time, animals and point are corrected as a Facebook report’s are, and undone', async () => {
    const page = await shown();
    await choose(page);
    enter(field<HTMLInputElement>(page, 'input.animals-field'), 'humpback');
    await vi.waitFor(() => expect(sent[0]?.change.animals).toEqual({text: 'humpback', identifiers: [], entity: 'SSA:0000901'}));
    await vi.waitFor(() => expect(text(row(page, ID))).toContain('Humpback whale'));
    drag(page, ID);
    await vi.waitFor(() => expect(sent[1]?.change.place).toMatchObject({kind: 'dragged', lon: -122.5, lat: 48.2}));
    enter(field<HTMLInputElement>(page, 'input.time-field'), '11:15');
    await vi.waitFor(() => expect(sent[2]?.change).toEqual({time: {at: Date.parse(at('11:15')) / 1000, about: false}}));
    // what was said is still the source's own, not what the corrections make of it
    expect(sent[2]!.reader_said).toEqual(sent[0]!.reader_said);
    await vi.waitFor(() => expect(text(row(page, ID).querySelector('td.when'))).toContain('corrected'));
    press('u');
    await vi.waitFor(() => expect(sent[3]?.change).toEqual({undo: true}));
    await vi.waitFor(() => expect(text(row(page, ID).querySelector('td.when'))).not.toContain('corrected'));
    expect(text(row(page, ID).querySelector('td.when'))).toContain('10:45');
    expect(text(row(page, ID).querySelector('td.place'))).toContain('put there by hand');
    expect(text(row(page, ID))).toContain('Humpback whale');
  });

  test('an area set where its source gave none says what was set', async () => {
    const page = await shown();
    await choose(page);
    const area = field<HTMLSelectElement>(page, 'select.area');
    area.value = '3000';
    area.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await vi.waitFor(() => expect(text(row(page, ID).querySelector('td.place'))).toContain('area set to 3 km · none was given'));
  });

  test('a time its source gave is no correction', async () => {
    const page = await shown();
    await choose(page);
    enter(field<HTMLInputElement>(page, 'input.time-field'), '10:45');
    await new Promise(r => setTimeout(r, 20));
    expect(sent).toEqual([]);
  });

  test('says what is published differently since the decision, and nothing once all of it is undone', async () => {
    decisions = [noted()];
    const page = await shown();
    expect(decisionCell(page, ID)).toContain('published Scott, 10:42');
    expect(decisionCell(page, ID)).not.toContain('since');
    decisions = [noted({text_hash: '00000000', time: {at: 1, until: null, from: 'source', exact: true}, places: []})];
    poll();
    await vi.waitFor(() => expect(decisionCell(page, ID)).toContain('published differently since: time, place, text'));
    // as when an observation is identified again
    decisions = [noted({animals: ['Orcinus orca']})];
    poll();
    await vi.waitFor(() => expect(decisionCell(page, ID)).toMatch(/published differently since: animals(?!,)/));
    decisions = [noted({text_hash: '00000000'}, {note: null})];
    poll();
    await vi.waitFor(() => expect(decisionCell(page, ID).trim()).toBe(''));
  });

  test('is never among the waiting reports', async () => {
    decisions = [noted()];
    const page = await shown();
    press('n');
    await vi.waitFor(() => expect(row(page, ID)).toBeNull());
  });

  test('once its source has taken it down, its decision is listed after the groups', async () => {
    decisions = [noted(), noted({}, {id: 'p2', published_id: 'maplify:77', note: null})];
    published = FIXTURE_PUBLISHED.slice(1);
    const page = await shown();
    const gone = table(page).querySelector('tr.unpublished')!;
    expect(text(gone)).toContain('1 report maplify:1 · 10:45 · x · changed by Scott, 10:42 Note: seen twice');
  });

  test('a seal a curator has noted is listed, and is not said to have left the day', async () => {
    decisions = [noted({}, {published_id: 'inaturalist:3'})];
    const page = await shown();
    expect(row(page, 'inaturalist:3')).not.toBeNull();
    expect(table(page).querySelector('tr.unpublished')).toBeNull();
  });

  test('a hydrophone bout has no time or place to correct', async () => {
    published = [...FIXTURE_PUBLISHED, {...FIXTURE_PUBLISHED[0]!, id: 'orcasound:b1:SSA:0000900', provider_slug: 'orcasound'}];
    const page = await shown();
    await choose(page, 'orcasound:b1:SSA:0000900');
    expect(field(page, 'input.animals-field')).not.toBeNull();
    for (const absent of ['input.time-field', 'select.change']) expect(field(page, absent)).toBeNull();
    drag(page, 'orcasound:b1:SSA:0000900');
    await new Promise(r => setTimeout(r, 20));
    expect(sent).toEqual([]);
  });
});
