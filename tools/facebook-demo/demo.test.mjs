// Run with `pnpm test` here (node --test). The post below is made up, in the shape of
// Facebook's markup on 2026-11-12; real posts are not checked in, because they carry
// members' names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockTime } from '../../src/clock-time.ts';
import { readPost, agoToTime, postId, sentPostId, fromDialog, EXPANDERS } from './read.mjs';
import { openStore, recordSend, rereadAll } from './store.mjs';
// The place finder's own tests are in src/place-finder.rules.test.ts, and its lists' in
// scripts/read-path/finder-lists.test.ts.
// The rules for reading a post are the site's (src/facebook-*.ts, src/clock-time.ts), and
// tested there; a test here that needs one imports it.
import { stripMention } from '../../src/facebook-classify.ts';
import { bookmarkletFor } from './bookmarklet.mjs';

const link = (c, r) => `<a href="https://www.facebook.com/groups/1/posts/2/?comment_id=${c}${r ? `&amp;reply_comment_id=${r}` : ''}&amp;__cft__=x">1h</a>`;
const post = ({ extraLine = '', commentText = '1145 Exiting Port Susan close to Camano. Currently SB.', collapsed = true } = {}) => `
<div role="dialog"><div>
  <div dir="auto"><div dir="auto">Thursday, November 12th - ORCAS (Port Susan)</div><div dir="auto">.</div>
    <div dir="auto">10:30 - Orcas, Tillicum Beach [Camano] heading south.</div><div dir="auto">.</div>${extraLine}</div>
  <div role="button">All comments</div>
  <div role="article" aria-label="Comment by Pat Example 2 hours ago">${link(101)}<div dir="auto">${commentText}</div></div>
  <div role="article" aria-label="Reply by Orca Network to Pat Example's comment about an hour ago">${link(101, 102)}<div dir="auto">How many were there?</div></div>
  <div role="article" aria-label="Reply by Pat Example to Orca Network's reply 45 minutes ago">${link(101, 103)}<div dir="auto">3-4. Including a male.</div></div>
  <div role="article" aria-label="Comment by Sam Sample a day ago">${link(104)}<div dir="auto">T137s currently westbound here 11:50</div></div>
  ${collapsed ? '<div role="button">View 2 replies</div>' : ''}
</div></div>`;

test('reads the post\'s lines, comments and replies', () => {
  const r = readPost(post());
  assert.deepEqual(r.lines, ['Thursday, November 12th - ORCAS (Port Susan)', '10:30 - Orcas, Tillicum Beach [Camano] heading south.']);
  assert.deepEqual(r.comments.map((c) => [c.kind, c.id, c.replyTo, c.author, c.ago]), [
    ['comment', '101', null, 'Pat Example', '2 hours ago'],
    ['reply', '102', '101', 'Orca Network', 'about an hour ago'],
    ['reply', '103', '101', 'Pat Example', '45 minutes ago'],
    ['comment', '104', null, 'Sam Sample', 'a day ago'],
  ]);
  assert.equal(r.comments[0].text, '1145 Exiting Port Susan close to Camano. Currently SB.');
  assert.equal(r.collapsed, 1);
  assert.equal(r.sort, 'All comments');
});

test('photos and videos, in the post and in a comment, as links to Facebook', () => {
  const html = `<div role="dialog"><div dir="auto">10:30 Orcas</div>
    <a href="https://www.facebook.com/photo/?fbid=111&amp;set=gm.1&amp;__cft__=x"><img src="https://scontent.xx.fbcdn.net/a.jpg"></a>
    <div role="article" aria-label="Comment by Pat Example 5 minutes ago">${link(7)}<div dir="auto">Here they are</div>
      <a href="https://www.facebook.com/photo.php?fbid=222&amp;set=p.222&amp;__tn__=x"><img src="https://scontent.xx.fbcdn.net/b.jpg"></a>
      <a href="https://www.facebook.com/Someone/videos/333/?__cft__=x">video</a></div></div>`;
  const r = readPost(html);
  assert.deepEqual(r.media, ['https://www.facebook.com/photo/?fbid=111']);
  assert.deepEqual(r.comments[0].media, ['https://www.facebook.com/photo/?fbid=222', 'https://www.facebook.com/Someone/videos/333']);
});

test('a malformed link does not lose the send', () => {
  const r = readPost(`<div role="main"><div dir="auto">10:30 Orcas</div><a href="http://[">x</a>
    <div role="article" aria-label="Comment by Pat Example 5 minutes ago"><a href="http://[?comment_id=1">x</a>${link(8)}<div dir="auto">Still there</div></div></div>`);
  assert.deepEqual([r.lines, r.comments.map((c) => c.id), r.media], [['10:30 Orcas'], ['8'], []]);
});

test('a page with no comments or lines reads as empty, not as an error', () => {
  const r = readPost('<div role="main"><p>Something else</p></div>');
  assert.deepEqual([r.lines, r.comments, r.collapsed, r.sort, r.media], [[], [], 0, null, []]);
});

test('Facebook\'s relative times', () => {
  const sent = 1_000_000;
  assert.equal(agoToTime('2 hours ago', sent), sent - 7200);
  assert.equal(agoToTime('about an hour ago', sent), sent - 3600);
  assert.equal(agoToTime('a day ago', sent), sent - 86400);
  assert.equal(agoToTime('just now', sent), sent);
});

test('post ids', () => {
  assert.equal(postId('https://www.facebook.com/groups/564701038927716/permalink/1490225183041959/'), '1490225183041959');
  assert.equal(postId('https://www.facebook.com/groups/564701038927716/posts/1489227859808358'), '1489227859808358');
  assert.equal(postId('https://www.facebook.com/groups/564701038927716'), null);
});

test('repeated sends add only what is new, and notice edits', () => {
  const db = openStore(':memory:');
  const enrich = (text) => ({ clock: clockTime(text), reading: {}, places: [] });
  const send = (at, html) => recordSend(db, { at, sender: 'Test', postId: '2', url: 'u', title: 't', bytes: html.length, read: readPost(html), agoToTime, enrich });

  assert.deepEqual(pick(send(100, post())), { added: 6, changed: 0, gone: 0 });
  assert.deepEqual(pick(send(200, post())), { added: 0, changed: 0, gone: 0 });

  // Staff add a line to the post, and a commenter corrects theirs.
  const edited = post({ extraLine: '<div dir="auto">EDIT W/ IDs - T137s</div>', commentText: '1145 Exiting Port Susan. Currently SB.' });
  assert.deepEqual(pick(send(300, edited)), { added: 1, changed: 1, gone: 0 });
  const added = db.prepare("SELECT first_seen FROM items WHERE text = 'EDIT W/ IDs - T137s'").get();
  assert.equal(added.first_seen, 300);

  // The line is edited away again.
  assert.deepEqual(pick(send(400, post({ commentText: '1145 Exiting Port Susan. Currently SB.' }))), { added: 0, changed: 0, gone: 1 });
  assert.equal(db.prepare('SELECT count(*) AS n FROM sends').get().n, 4);
});

test('two identical lines in one post are kept apart by their order', () => {
  const db = openStore(':memory:');
  const html = '<div role="main"><div dir="auto"><div dir="auto">WSF</div><div dir="auto">10:00 orcas</div><div dir="auto">WSF</div></div></div>';
  const r = recordSend(db, { at: 1, sender: 'T', postId: '9', url: 'u', title: 't', bytes: 1, read: readPost(html), agoToTime, enrich: () => ({ clock: null, reading: {}, places: [] }) });
  assert.equal(r.added, 3);
});

test('reading stored rows again updates their results and clears marks on the ones that change', () => {
  const db = openStore(':memory:');
  const html = '<div role="main"><div dir="auto"><div dir="auto">BCY0141 off Richmond Beach</div><div dir="auto">12:00 T137s</div></div></div>';
  recordSend(db, { at: 1, sender: 'T', postId: '5', url: 'u', title: 't', bytes: 1, read: readPost(html), agoToTime, enrich: (t) => ({ clock: null, reading: { claims: [] }, places: [] }) });
  db.prepare("UPDATE items SET mark = 'wrong'").run();
  const better = (t) => ({ clock: null, reading: { claims: t.startsWith('BCY') ? [{ code: 'BCY141' }] : [] }, places: [] });
  assert.equal(rereadAll(db, better), 1);
  assert.deepEqual(db.prepare('SELECT text, mark FROM items ORDER BY seq').all().map((r) => [r.text, r.mark]),
    [['BCY0141 off Richmond Beach', null], ['12:00 T137s', 'wrong']]);
});

test('the buttons that hide comments', () => {
  for (const t of ['View more comments', 'View all comments', 'View previous comments', 'View 2 replies', 'View all 5 replies', 'View 3 more replies', '4 replies', 'See more'])
    assert.ok(EXPANDERS.test(t), t);
  for (const t of ['All comments', 'Most relevant', 'Reply', 'See more photos']) assert.ok(!EXPANDERS.test(t), t);
});

test('a post that is itself an article keeps its lines', () => {
  const html = `<div role="main"><div role="article"><div dir="auto">10:30 Orcas off Camano</div>
    <div role="article" aria-label="Comment by Pat Example 5 minutes ago">${link(7)}<div dir="auto">Still there</div></div></div></div>`;
  const r = readPost(html);
  assert.deepEqual(r.lines, ['10:30 Orcas off Camano']);
  assert.deepEqual(r.comments.map((c) => c.text), ['Still there']);
});

test('text beside a nested block is kept, once, in order', () => {
  const r = readPost('<div role="main"><div dir="auto">10:30 Orcas<div dir="auto">off Camano</div>heading south<br>WSF</div></div>');
  assert.deepEqual(r.lines, ['10:30 Orcas', 'off Camano', 'heading south', 'WSF']);
});

test('an edited comment loses the mark made on its old wording', () => {
  const db = openStore(':memory:');
  const enrich = () => ({ clock: null, reading: {}, places: [] });
  const send = (at, html) => recordSend(db, { at, sender: 'T', postId: '2', url: 'u', title: 't', bytes: 1, read: readPost(html), agoToTime, enrich });
  send(1, post());
  db.prepare("UPDATE items SET mark = 'right', note = 'ok', marked_by = 'Scott' WHERE key = 'c:101'").run();
  send(2, post());
  assert.equal(db.prepare("SELECT mark FROM items WHERE key = 'c:101'").get().mark, 'right');
  send(3, post({ commentText: '1145 Exiting Port Susan. Currently NB.' }));
  assert.deepEqual({ ...db.prepare("SELECT mark, note, marked_by FROM items WHERE key = 'c:101'").get() }, { mark: null, note: null, marked_by: null });
});

test('a send that adds a name to the thread reads the thread again', () => {
  const db = openStore(':memory:');
  const enrich = (text, names) => ({ clock: null, reading: {}, places: stripMention(text, names).startsWith('Dana') ? [{ name: 'Dana Passage' }] : [] });
  const reply = `<div role="article" aria-label="Reply by Orca Network to Pat Example's comment 5 minutes ago">${link(1, 2)}<div dir="auto">Dana Smith thanks</div></div>`;
  const first = `<div role="main">${reply}</div>`;
  const later = `<div role="main"><div role="article" aria-label="Comment by Dana Smith 9 minutes ago">${link(3)}<div dir="auto">nice</div></div>${reply}</div>`;
  recordSend(db, { at: 1, sender: 'T', postId: '4', url: 'u', title: 't', bytes: 1, read: readPost(first), agoToTime, enrich });
  assert.equal(db.prepare("SELECT places FROM items WHERE key = 'c:2'").get().places, '[{"name":"Dana Passage"}]');
  recordSend(db, { at: 2, sender: 'T', postId: '4', url: 'u', title: 't', bytes: 1, read: readPost(later), agoToTime, enrich });
  assert.equal(db.prepare("SELECT places FROM items WHERE key = 'c:2'").get().places, '[]');
});

const pick = ({ added, changed, gone }) => ({ added, changed, gone });

test('the bookmarklet is one line of JavaScript that compiles', () => {
  const href = bookmarkletFor('https://example.org/fb-demo/receive#s=secret');
  const src = decodeURIComponent(href.replace(/^javascript:/, ''));
  assert.doesNotMatch(src, /\n/);
  // A line comment inside sendPost would swallow the rest of the line, and so of the bookmarklet.
  assert.doesNotThrow(() => new Function(src));
  assert.match(src, /"https:\/\/example\.org\/fb-demo\/receive#s=secret"\)$/);
});

test('the post a sent page shows: its own page, pinned to the feed, or only its comments', () => {
  const article = (post, text = 'x') => `<div role="article" aria-label="Comment by Pat Example 2 hours ago"><a href="https://www.facebook.com/groups/564701038927716/posts/${post}/?comment_id=1&amp;__cft__=x">2h</a><div dir="auto">${text}</div></div>`;
  const posts = (...articles) => readPost(`<div role="main"><div dir="auto">Monday - ORCAS</div>${articles.join('')}</div>`).posts;
  const pinned = 'https://www.facebook.com/groups/564701038927716/?multi_permalinks=1498803798850764&hoisted_section_header_type=recently_seen';
  assert.equal(sentPostId('https://www.facebook.com/groups/564701038927716/posts/1489227859808358', []), '1489227859808358');
  assert.equal(sentPostId(pinned, posts(article('1498803798850764'))), '1498803798850764');
  assert.equal(sentPostId(pinned, []), '1498803798850764');
  assert.equal(sentPostId('https://www.facebook.com/groups/564701038927716/', posts(article('77'))), '77');
  // the feed below the pinned post: other posts' comments
  assert.equal(sentPostId(pinned, posts(article('1498803798850764'), article('77'))), 'several');
  assert.equal(sentPostId('https://www.facebook.com/groups/564701038927716/posts/5', posts(article('77'))), 'several');
  assert.equal(sentPostId('https://www.facebook.com/groups/564701038927716/', []), null);
  // a link to another post's comment, pasted into a comment's text, is not that comment's post
  const pasted = article('5', 'same group as <a href="https://www.facebook.com/groups/564701038927716/posts/77/?comment_id=9">this</a>');
  assert.equal(sentPostId('https://www.facebook.com/groups/564701038927716/posts/5', posts(pasted)), '5');
});

test('a send from a dialog, which holds one post, not the feed\'s main column', () => {
  assert.equal(fromDialog('<div role="dialog"><div dir="auto">x</div></div>'), true);
  assert.equal(fromDialog('  <div class="a" role="dialog">'), true);
  assert.equal(fromDialog('<div role="main"><div role="dialog"></div></div>'), false);
});
