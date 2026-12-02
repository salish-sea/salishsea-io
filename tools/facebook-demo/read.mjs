// Reads a Facebook group's post, as the bookmarklet sends it, into the post's own lines and
// its comments (decision 117). It relies on what Facebook's markup gave on 2026-11-12:
// each comment is an element with role="article" and an aria-label such as "Comment by
// <name> 2 hours ago" or "Reply by <name> to <name>'s comment 1 hour ago"; its links carry
// comment_id, and a reply's also reply_comment_id; the post's text is the dir="auto"
// blocks outside every comment. Replies are not nested inside the comment they answer.
import { parseHTML } from 'linkedom';

// What hides part of a post: collapsed comments and replies, and a long comment cut short.
// The bookmarklet clicks the same buttons (server.mjs); keep the two in step.
export const EXPANDERS = /^(view ((more|all|previous) (\d+ )?|\d+ (more )?)(comments?|repl(y|ies))|\d+ (more )?repl(y|ies)|see more$)/i;
const LABEL = /^(Comment|Reply) by (.+?)(?: to (.+?)'s (?:comment|reply))? ((?:about )?(?:an?|\d+) (?:second|minute|hour|day|week|month|year)s? ago|just now|yesterday)$/i;

/** @param {string} html the post's element, as the bookmarklet sent it */
export function readPost(html) {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  // Only comments are labelled so; the post itself may be an article too, holding them.
  const articles = [...document.querySelectorAll('[role="article"]')].filter((a) => LABEL.test(a.getAttribute('aria-label') ?? ''));

  const comments = [];
  const posts = new Set(); // the posts the comments' own permalinks name
  for (const a of articles) {
    const m = LABEL.exec(a.getAttribute('aria-label'));
    const nested = articles.filter((x) => x !== a && a.contains(x));
    const inNested = (n) => nested.some((x) => x.contains(n));
    let commentId = null, replyId = null;
    for (const link of a.querySelectorAll('a[href*="comment_id="]')) {
      if (inNested(link)) continue;
      let u;
      try {
        u = new URL(link.getAttribute('href'), 'https://www.facebook.com');
      } catch {
        continue;
      }
      commentId ??= u.searchParams.get('comment_id');
      replyId ??= u.searchParams.get('reply_comment_id');
      // its permalink, beside its name, not a link to another comment pasted into its text
      const block = link.closest('div[dir="auto"]');
      if (u.searchParams.get('comment_id') && !(block && a.contains(block)) && postId(u.pathname)) posts.add(postId(u.pathname));
    }
    if (!commentId) continue;
    const media = mediaIn([...a.querySelectorAll('a[href]')].filter((n) => !inNested(n)));
    const blocks = [...a.querySelectorAll('div[dir="auto"]')].filter((n) => !inNested(n));
    const text = outermost(blocks).map(textOf).filter(Boolean).join('\n');
    comments.push({
      id: replyId ?? commentId,
      replyTo: replyId ? commentId : null,
      kind: m[1].toLowerCase() === 'reply' ? 'reply' : 'comment',
      author: m[2],
      ago: m[4],
      text,
      media,
    });
  }

  const loose = [...document.querySelectorAll('div[dir="auto"]')].filter((n) => !articles.some((a) => a.contains(n)));
  const lines = outermost(loose)
    .flatMap((n) => textOf(n).split('\n'))
    .map((l) => l.trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l));

  const buttons = [...document.querySelectorAll('[role="button"]')].map((b) => b.textContent.trim());
  return {
    lines,
    media: mediaIn([...document.querySelectorAll('a[href]')].filter((n) => !articles.some((a) => a.contains(n)))),
    comments,
    posts: [...posts],
    collapsed: buttons.filter((t) => EXPANDERS.test(t)).length,
    sort: buttons.find((t) => /^(most relevant|all comments|newest)$/i.test(t)) ?? null,
  };
}

/**
 * Links to the photos and videos among some links, on Facebook, without its tracking
 * parameters. SalishSea.io keeps no copy: the group's media permissions are Orca Network's.
 */
function mediaIn(links) {
  const out = new Set();
  for (const a of links) {
    let u;
    try {
      u = new URL(a.getAttribute('href'), 'https://www.facebook.com');
    } catch {
      continue; // a malformed link elsewhere on the page must not lose the send
    }
    if (!/(^|\.)facebook\.com$/.test(u.hostname)) continue;
    const fbid = u.searchParams.get('fbid');
    if (/^\/photo(\.php)?\/?$/.test(u.pathname) && fbid) out.add(`https://www.facebook.com/photo/?fbid=${fbid}`);
    else if (/\/(videos|reel)\/\d+/.test(u.pathname)) out.add(`https://www.facebook.com${u.pathname.replace(/\/$/, '')}`);
    else if (u.pathname === '/watch/' && u.searchParams.get('v')) out.add(`https://www.facebook.com/watch/?v=${u.searchParams.get('v')}`);
  }
  return [...out];
}

const outermost = (nodes) => nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));

// A block's text in document order, with a line break at each block inside it and at each
// <br>: each line of a post is a block inside the outer one, but text can sit between them.
const BLOCKS = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
function textOf(n) {
  let out = '';
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += c.textContent;
      else if (c.nodeType === 1) {
        if (c.tagName === 'BR') { out += '\n'; continue; }
        const block = BLOCKS.has(c.tagName);
        if (block) out += '\n';
        walk(c);
        if (block) out += '\n';
      }
    }
  };
  walk(n);
  return out.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

const UNITS = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 };

/** Facebook's "2 hours ago", from the time the post was sent, as epoch seconds; null when it says nothing usable. */
export function agoToTime(ago, sentAt) {
  if (/just now/i.test(ago)) return sentAt;
  if (/yesterday/i.test(ago)) return sentAt - 86400;
  const m = /(an?|\d+) (second|minute|hour|day|week|month|year)/i.exec(ago);
  if (!m) return null;
  const n = /^an?$/i.test(m[1]) ? 1 : Number(m[1]);
  return sentAt - n * UNITS[m[2].toLowerCase()];
}

// "am", "p.m."; and a correction in brackets after it ("3:15 AM [PM]"), which wins.
const MERIDIEM = String.raw`([ap])\.?m\.?(?![a-z])(?:\s*[\[(]\s*([ap])\.?m\.?\s*[\])])?`;
// Words after a number that say it counts or measures something, so it is not a time:
// "300 yards", "100 orcas", "500 m".
const NOT_A_TIME_AFTER = /^(?:yards?|yds?|feet|foot|ft|meters?|metres?|m|miles?|mi|nm|km|kilomet(?:er|re)s?|degrees?|deg|orcas?|whales?|humpbacks?|grays?|greys?|animals?|individuals?|dolphins?|porpoises?|seals?|sea lions?|boats?|vessels?|people|plus|or|to|and|of|times?|x)\b/i;
/**
 * One end of a range, its groups named with a prefix: "06:36", "14:16:30", four digits
 * ("0636"), or an hour that a meridiem follows ("11am"); each may take a meridiem and its
 * correction. Three digits alone are not an end, so "3:15 pm - 500 yards" is no range.
 */
const rangeEnd = (p) => String.raw`(?:(?<${p}h1>[01]?\d|2[0-3]):(?<${p}m1>[0-5]\d)(?::[0-5]\d)?|(?<${p}h2>[01]\d|2[0-3])(?<${p}m2>[0-5]\d)|(?<${p}h3>1[0-2]|0?[1-9])(?=\s*[ap]\.?m))(?![\d:])` +
  String.raw`(?:\s*(?<${p}mer>[ap])\.?m\.?(?![a-z])(?:\s*[\[(]\s*(?<${p}cor>[ap])\.?m\.?\s*[\])])?)?`;
// A range anywhere in the text, its two ends joined by a dash, "to", "until" or "till":
// "0636-0653", "10:15 to 10:40 am", "11am-12:15pm".
// An end that a count or distance word follows is that count or distance: "3:15 pm - 1600 yards".
const RANGE = new RegExp(String.raw`(?<![\w:.])${rangeEnd('a')}\s*(?:-|–|—|to|until|till)\s*${rangeEnd('b')}(?!\s+${NOT_A_TIME_AFTER.source.slice(1)})`, 'i');

/** Hours on the 24-hour clock from an hour and a meridiem letter ("a", "p") or none. */
function hours(h, mer) {
  if (mer && /^p/i.test(mer) && h < 12) return h + 12;
  if (mer && /^a/i.test(mer) && h === 12) return 0;
  return h;
}

const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The first clock time the patterns find, as {h, m, mer}: the hour as written, the minutes, and the meridiem letter if any. */
function firstTime(text) {
  const tries = [
    // "11:35", "12:55 pm", "14:16:30" (seconds are dropped)
    [new RegExp(String.raw`(?<![\d:])([01]?\d|2[0-3])[:.]([0-5]\d)(?::[0-5]\d)?(?![\d:])(?:\s*${MERIDIEM})?`, 'i'), (m) => m],
    // four digits starting the text: "1145Exiting Port Susan"
    [new RegExp(String.raw`^\W*([01]\d|2[0-3])([0-5]\d)(?!\d)(?:\s*${MERIDIEM})?`, 'i'), (m) => m],
    // three digits starting the text, followed by a word that does not make them a count or a
    // distance: "945 Viewing from…", "920 more closer"; not "300 yards", "100 orcas"
    [new RegExp(String.raw`^\W*([1-9])([0-5]\d)(?!\d)(?:\s*${MERIDIEM}|(?=\s+([\p{L}]+)))`, 'iu'),
      (m, text) => (m[3] || !NOT_A_TIME_AFTER.test(text.slice(m.index + m[0].length).trimStart())) ? m : null],
    // "11am", "2 pm", "614am"
    [new RegExp(String.raw`(?<![\w:.])(1[0-2]|0?[1-9])(?::?([0-5]\d))?\s*${MERIDIEM}`, 'i'), (m) => [m[0], m[1], m[2] ?? '00', m[3], m[4]]],
    // four or three digits ending the text: "Viewing from constellation 1055"
    [/(?<![\w:.])([01]?\d|2[0-3])([0-5]\d)\W*$/, (m) => m],
  ];
  for (const [re, check] of tries) {
    const m = re.exec(text);
    const got = m && check(m, text);
    if (!got) continue;
    // the meridiem's correction in brackets, if any, wins over the meridiem
    return { h: Number(got[1]), m: Number(got[2]), mer: got[4] ?? got[3] };
  }
  return null;
}

/** A range's end as {h, m, mer}, from RANGE's groups with prefix `p`; the correction wins over the meridiem. */
function endOf(g, p) {
  return { h: Number(g[`${p}h1`] ?? g[`${p}h2`] ?? g[`${p}h3`]), m: Number(g[`${p}m1`] ?? g[`${p}m2`] ?? 0), mer: g[`${p}cor`] ?? g[`${p}mer`] };
}

/**
 * The clock time a text gives for its sighting, as "HH:MM", or a range as "HH:MM–HH:MM".
 * A range is looked for first, anywhere: "0636-0653", "10:15 to 10:40 am". Then one time:
 * "11:35", "12:55 pm", "14:16:30", "3:15 AM [PM]" (the bracket corrects it), four digits at
 * the text's start ("1145Exiting Port Susan"), three digits at its start before a word that
 * does not make them a count or a distance ("945 Viewing from…"), "11am", "614am", and
 * four or three digits ending the text. Four digits elsewhere are too often other numbers.
 * A range's meridiem, written once, is the other end's when that keeps the start before
 * the end ("10:15-10:40 am", "11:30-1:15pm").
 */
export function clockTime(text) {
  const r = RANGE.exec(text);
  if (r) {
    const a = endOf(r.groups, 'a'), b = endOf(r.groups, 'b');
    const end = hours(b.h, b.mer ?? a.mer) * 60 + b.m;
    let start = hours(a.h, a.mer) * 60 + a.m;
    // A meridiem the start lacks may come with the end.
    if (!a.mer && b.mer && hours(a.h, b.mer) * 60 + a.m < end) start = hours(a.h, b.mer) * 60 + a.m;
    if (start < end) return `${hhmm(start)}–${hhmm(end)}`;
  }
  const t = firstTime(text);
  return t ? hhmm(hours(t.h, t.mer) * 60 + t.m) : null;
}

/** The post's id from its address: /groups/<group>/posts/<id> or /permalink/<id>. */
export function postId(url) {
  const m = /\/(?:posts|permalink)\/(\d+)/.exec(url ?? '');
  return m ? m[1] : null;
}

/** Whether the bookmarklet sent a post's dialog, not the page's main column. */
export const fromDialog = (html) => /^\s*<\w+[^>]*\brole="dialog"/.test(String(html));

/**
 * The post a sent page shows, or null, or 'several'. Its address names it on the post's own
 * page (/posts/<id>), or as the post pinned to the top of the group's feed
 * (?multi_permalinks=<id>); the comments' own permalinks (readPost's `posts`) name it
 * too, and must agree. Comments from more than one post are 'several', for the sender to
 * open the post on its own. A send of the whole feed, without the post's dialog, is
 * refused before this (fromDialog): its other posts' text would pass for this one's.
 */
export function sentPostId(url, posts) {
  let fromUrl = postId(url);
  if (!fromUrl) {
    try {
      const pinned = new URL(url).searchParams.get('multi_permalinks') ?? '';
      if (/^\d+$/.test(pinned)) fromUrl = pinned;
    } catch {}
  }
  const fromComments = new Set(posts);
  if (fromComments.size > 1 || (fromUrl && fromComments.size && !fromComments.has(fromUrl))) return 'several';
  return fromUrl ?? [...fromComments][0] ?? null;
}
