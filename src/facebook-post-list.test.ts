import { describe, expect, test } from 'vitest';
import { Temporal } from 'temporal-polyfill/implementation';

import { listPosts, type PostSummary } from './facebook-post-list.ts';

/** Noon on December 31 in Washington. */
const NOW = Temporal.Instant.from('2026-12-31T20:00:00Z');
/** A time on Washington's winter clock. */
const at = (time: string) => new Date(`2026-${time}:00-08:00`).toISOString();
let ids = 100;
const post = (title: string | null, lastSent: string, over: Partial<PostSummary> = {}): PostSummary => ({
  post_id: String(ids++), group_id: '1', first_line: title === null ? null : {text: title, first_seen_at: at(lastSent)},
  comments: 3, first_sent_at: at(lastSent), last_sent_at: at(lastSent), complete_at: at(lastSent),
  sent_by: {id: 1, name: 'Pat Example'}, ...over,
});
const days = (posts: PostSummary[], now = NOW) => listPosts(posts, now).filter(d => d.kind === 'day');
const stateOf = (p: PostSummary) => days([p]).flatMap(d => d.posts)[0]!.state;

describe('whether a post is to be sent again', () => {
  const title = 'Wednesday, December 30th - ORCAS (Port Susan)';
  test('not once a send after its day ended had every comment open', () => {
    expect(stateOf(post(title, '12-31T00:00'))).toBe('complete');
    // A later send that missed some comments takes nothing away.
    expect(stateOf(post(title, '12-31T09:00', {complete_at: at('12-31T08:00')}))).toBe('complete');
  });
  test('when its latest send was before its day ended, on Washington’s clock', () => {
    expect(stateOf(post(title, '12-30T23:59'))).toBe('sent too early');
  });
  test('when it was sent after its day ended but some comments were hidden, or nobody knows', () => {
    expect(stateOf(post(title, '12-31T08:00', {complete_at: at('12-30T17:00')}))).toBe('comments missing');
    expect(stateOf(post(title, '12-31T08:00', {complete_at: null}))).toBe('comments missing');
  });
  test('not yet while its day goes on', () => {
    expect(stateOf(post('Thursday, December 31st - ORCAS', '12-31T08:00'))).toBe('day not over');
  });
});

describe('the days', () => {
  test('newest first, with the runs of days that have no post, today’s among them', () => {
    const list = listPosts([
      post('Saturday, December 26th - ORCAS', '12-27T08:00'),
      post('Tuesday, December 29 - ORCAS', '12-30T08:00'),
    ], NOW);
    expect(list.map(d => d.kind === 'day' ? d.date : [d.from, d.to])).toEqual([
      ['2026-12-30', '2026-12-31'], '2026-12-29', ['2026-12-27', '2026-12-28'], '2026-12-26']);
  });
  test('nothing sent is no days', () => expect(listPosts([], NOW)).toEqual([]));
  test('a post is under the day its title names, or the day it was first sent', () => {
    const list = days([
      post('Wednesday, December 30th - ORCAS (Port Susan)', '12-31T08:00'),
      post('Our annual photo contest', '12-31T09:00'), post(null, '12-31T10:00'),
    ]);
    expect(list.map(d => [d.date, d.posts.map(p => p.label)])).toEqual([
      ['2026-12-31', ['Our annual photo contest', 'Post with no dated title']], ['2026-12-30', ['Orcas · Port Susan']]]);
  });
  test('a title dated after the day it was first seen is not believed, then or later', () => {
    const early = post('Thursday, December 31st - ORCAS', '12-30T08:00');
    for (const now of ['2026-12-30T20:00:00Z', '2027-12-04T20:00:00Z'])
      expect(days([early], Temporal.Instant.from(now)).map(d => d.date)).toEqual(['2026-12-30']);
  });
  test('a post first sent in January is under its own day in November', () => {
    const sent = '2027-01-03T18:00:00Z';
    const late = post(null, '12-31T08:00', {first_line: {text: 'Monday, November 30th - ORCAS', first_seen_at: sent}, first_sent_at: sent, last_sent_at: sent});
    expect(days([late], Temporal.Instant.from('2027-01-04T20:00:00Z')).map(d => d.date)).toEqual(['2026-11-30']);
  });
  test('a dated title that says nothing else is shown as written', () => {
    expect(days([post('Wednesday, December 30th', '12-31T08:00')])[0]!.posts[0]!.label).toBe('Wednesday, December 30th');
  });
  test('a post that opens with a paragraph is named by the start of it', () => {
    const paragraph = 'Thank you to everyone who came out to the shore this month to watch for whales with us. '.repeat(7);
    expect(days([post(paragraph, '12-31T08:00')])[0]!.posts[0]!.label).toBe('Thank you to everyone who came out to the shore this month…');
  });
  test('its posts are in the order they were made, each with its address on Facebook', () => {
    const list = days([
      post('Wednesday, December 30th - GROUP TWO ORCAS', '12-31T08:00', {post_id: '1000', group_id: '7'}),
      post('Wednesday, December 30th - ORCAS', '12-31T09:00', {post_id: '999', group_id: '7'}),
    ]);
    expect(list[0]!.posts.map(p => p.url)).toEqual([
      'https://www.facebook.com/groups/7/posts/999/', 'https://www.facebook.com/groups/7/posts/1000/']);
  });
});

describe('the numbered groups with no post', () => {
  const missing = (...rests: string[]) => days(rests.map(r => post(`Wednesday, December 30th - ${r}`, '12-31T08:00')))[0]!.missing;
  test.each([
    [[1, 3], ['GROUP TWO ORCAS (Port Susan)', 'GROUP FOUR ORCAS', 'Baleen whale post for today ~']],
    [[2], ['ORCAS (Hood Canal)', 'GROUP THREE ORCAS']],
    // The first group's post often has no number.
    [[], ['SOUTHERN RESIDENT ORCAS (Puget Sound)', 'GROUP TWO ORCAS']],
    [[], ['GROUP ONE ORCAS', 'GROUP TWO ORCAS']],
    [[], ['Baleen whale post for today ~']],
    [[], ['GROUP OTHER ORCAS']],
  ])('%j', (numbers, rests) => expect(missing(...rests)).toEqual(numbers));
});
