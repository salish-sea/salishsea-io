/**
 * The reader of a sent Facebook post, on made-up posts in the shape of Facebook's markup of
 * November 2026. Real posts are not checked in, because they carry members' names.
 */
import { describe, expect, test } from 'vitest';

import { EXPANDERS } from '../src/facebook-expanders.ts';
import { agoToTime, exactTime, NotOnePost, permalinkAddress, postAddress, postId, readFacebookPost, UnreadablePost } from './facebook-post.ts';

const SENT = 1_794_000_000;
const link = (c: number, r?: number) =>
    `<a href="https://www.facebook.com/groups/1/posts/2/?comment_id=${c}${r ? `&amp;reply_comment_id=${r}` : ''}&amp;__cft__=x">1h</a>`;
const comment = (label: string, links: string, text: string) =>
    `<div role="article" aria-label="${label}">${links}<div dir="auto">${text}</div></div>`;
const post = (comments: string, {collapsed = true} = {}) => `
<div role="dialog"><div>
  <div dir="auto"><div dir="auto">Thursday, November 12th - ORCAS (Port Susan)</div><div dir="auto">.</div>
    <div dir="auto">10:30 - Orcas, Tillicum Beach [Camano] heading south.</div><div dir="auto">.</div></div>
  <div role="button">All comments</div>
  ${comments}
  ${collapsed ? '<div role="button">View 2 replies</div>' : ''}
</div></div>`;
const day = post([
    comment('Comment by Pat Example 2 hours ago', link(101), '1145 Exiting Port Susan close to Camano. Currently SB.'),
    comment('Reply by Orca Network to Pat Example\'s comment about an hour ago', link(101, 102), 'How many were there?'),
    comment('Reply by Pat Example to Orca Network\'s reply 45 minutes ago', link(101, 103), '3-4. Including a male.'),
    comment('Comment by Sam Sample a day ago', link(104), 'T137s currently westbound here 11:50'),
].join('\n'));

describe('readFacebookPost', () => {
    test('reads the post\'s lines, then its comments and replies in order', () => {
        const r = readFacebookPost(day, SENT);
        expect(r.lines).toEqual(['Thursday, November 12th - ORCAS (Port Susan)', '10:30 - Orcas, Tillicum Beach [Camano] heading south.']);
        expect(r.comments.map(c => [c.kind, c.id, c.replyTo, c.author, c.ago, SENT - c.at])).toEqual([
            ['comment', '101', null, 'Pat Example', '2 hours ago', 7200],
            ['reply', '102', '101', 'Orca Network', 'about an hour ago', 3600],
            ['reply', '103', '101', 'Pat Example', '45 minutes ago', 2700],
            ['comment', '104', null, 'Sam Sample', 'a day ago', 86400],
        ]);
        expect(r.comments[0]!.text).toBe('1145 Exiting Port Susan close to Camano. Currently SB.');
        expect(r.comments.map(c => c.replyToName)).toEqual([null, 'Pat Example', 'Orca Network', null]);
        expect([r.collapsed, r.cutShort, r.sort]).toEqual([1, 0, 'All comments']);
        expect(r.address).toEqual({group: '1', post: '2'});
    });

    // Facebook's "2h" names a hidden element that says when, which pointing at it shows
    const dated = (c: number, when: string) => `<a aria-describedby="_r_${c}_" aria-label="2h, 2 hours ago, view comment"
        href="https://www.facebook.com/groups/1/posts/2/?comment_id=${c}">2h</a><div aria-hidden="true" id="_r_${c}_">${when}</div>`;
    const times = (...comments: string[]) => readFacebookPost(post(comments.join('')), SENT).comments
        .map(c => [new Date(c.at * 1000).toISOString().slice(0, 16), c.exact]);

    test('a comment\'s time is the one its link shows when pointed at, or else counted back', () => {
        expect(new Date(SENT * 1000).toISOString()).toBe('2026-11-06T21:20:00.000Z'); // 1:20 PM in Seattle
        expect(times(
            comment('Comment by Pat Example 2 hours ago', dated(101, 'Friday, November 6, 2026 at 10:41\u202fAM'), 'Off Alki'),
            comment('Comment by Pat Example 6 days ago', dated(102, 'Saturday, October 31, 2026 at 12:05\u202fPM'), 'Off Alki'),
            comment('Comment by Pat Example 2 hours ago', link(103), 'Off Alki'),
            comment('Comment by Pat Example 2 hours ago', dated(104, '6 novembre 2026, 10:41'), 'Off Alki'),
            comment('Comment by Pat Example 2 hours ago', link(105), `See ${dated(101, 'Friday, November 6, 2026 at 9:00\u202fAM')}`),
        )).toEqual([['2026-11-06T18:41', true], ['2026-10-31T19:05', true], ['2026-11-06T19:20', false], ['2026-11-06T19:20', false], ['2026-11-06T19:20', false]]);
    });

    test('its zone is the one the sender\'s browser gave', () => {
        const html = post(comment('Comment by Pat Example 2 hours ago', dated(101, 'Friday, November 6, 2026 at 1:41\u202fPM'), 'Off Alki'));
        expect(readFacebookPost(html, SENT, 'America/New_York').comments[0]).toMatchObject({at: Date.parse('2026-11-06T18:41Z') / 1000, exact: true});
    });

    test('times shown in a zone further east are not used, even those that could be Pacific', () => {
        expect(times(
            comment('Comment by Pat Example 2 hours ago', dated(101, 'Friday, November 6, 2026 at 1:41\u202fPM'), 'Off Alki'),
            comment('Comment by Pat Example a day ago', dated(102, 'Thursday, November 5, 2026 at 9:00\u202fAM'), 'Off Alki'),
        )).toEqual([['2026-11-06T19:20', false], ['2026-11-05T21:20', false]]);
    });

    test('a time after the post was sent is not used, however loose the relative time', () => {
        const at = (when: string) => times(comment('Comment by Pat Example about an hour ago', dated(101, `Friday, November 6, 2026 at ${when}`), 'Off Alki'));
        expect(at('3:00 PM')).toEqual([['2026-11-06T20:20', false]]);
        expect(at('12:35 PM')).toEqual([['2026-11-06T20:35', true]]);
    });

    test('counts what "See more" cuts short, among what is collapsed', () => {
        const r = readFacebookPost(post(comment('Comment by Pat Example 5 minutes ago', link(7), 'A long report… <div role="button">See more</div>')), SENT);
        expect([r.collapsed, r.cutShort]).toEqual([2, 1]);
    });

    test('counts comments Facebook has not loaded yet among what is hidden', () => {
        const loading = '<div role="status" aria-label="Loading..." data-visualcompletion="loading-state"></div>';
        const r = readFacebookPost(post(comment('Comment by Pat Example 5 minutes ago', link(7), 'Off Alki') + loading.repeat(3), {collapsed: false}), SENT);
        expect([r.comments.length, r.collapsed, r.cutShort]).toEqual([1, 3, 0]);
    });

    test('refuses a feed, and a page of two posts, even with no comments to tell them apart', () => {
        const actions = '<div role="button" aria-label="Actions for this post by Orca Network"></div>';
        expect(readFacebookPost(`<div role="main">${actions}<div dir="auto">10:30 Orcas</div></div>`, SENT).lines).toEqual(['10:30 Orcas']);
        for (const html of [`<div role="main"><div role="feed"><div dir="auto">10:30 Orcas</div></div></div>`,
            `<div role="main">${actions}<div dir="auto">10:30 Orcas</div>${actions}<div dir="auto">Grays</div></div>`])
            expect(() => readFacebookPost(html, SENT)).toThrow(NotOnePost);
    });

    test('a post with no comments yet is read', () => {
        const r = readFacebookPost(post('', {collapsed: false}), SENT);
        expect([r.lines.length, r.comments, r.collapsed, r.address]).toEqual([2, [], 0, null]);
    });

    test('a comment\'s line breaks and <br>s become lines; a photo-only comment has no text', () => {
        const r = readFacebookPost(post([
            comment('Comment by Pat Example 5 minutes ago', link(7), 'Off Alki<br>heading north<div>11:05</div>'),
            `<div role="article" aria-label="Comment by Sam Sample just now">${link(8)}<a href="https://www.facebook.com/photo/?fbid=9"><img></a></div>`,
        ].join('')), SENT);
        expect(r.comments.map(c => [c.text, c.at])).toEqual([['Off Alki\nheading north\n11:05', SENT - 300], ['', SENT]]);
    });

    test('photos and videos, in the post and in a comment, as links to Facebook without tracking', () => {
        const html = `<div role="dialog"><div dir="auto">10:30 Orcas</div>
            <a href="https://www.facebook.com/photo/?fbid=111&amp;set=gm.1&amp;__cft__=x"><img src="https://scontent.xx.fbcdn.net/a.jpg"></a>
            <div role="article" aria-label="Comment by Pat Example 5 minutes ago">${link(7)}<div dir="auto">Here they are</div>
              <a href="https://www.facebook.com/photo.php?fbid=222&amp;set=p.222&amp;__tn__=x"><img></a>
              <a href="https://www.facebook.com/Someone/videos/333/?__cft__=x">video</a>
              <a href="https://www.facebook.com/watch/?v=444&amp;x=1">watch</a>
              <a href="https://example.com/photo/?fbid=555">elsewhere</a></div></div>`;
        const r = readFacebookPost(html, SENT);
        expect(r.media).toEqual(['https://www.facebook.com/photo/?fbid=111']);
        expect(r.comments[0]!.media).toEqual([
            'https://www.facebook.com/photo/?fbid=222',
            'https://www.facebook.com/Someone/videos/333',
            'https://www.facebook.com/watch/?v=444',
        ]);
    });

    test('a malformed link does not lose the send', () => {
        const r = readFacebookPost(`<div role="main"><div dir="auto">10:30 Orcas</div><a href="http://[">x</a>
            <div role="article" aria-label="Comment by Pat Example 5 minutes ago"><a href="http://[?comment_id=1">x</a>${link(8)}<div dir="auto">Still there</div></div></div>`, SENT);
        expect([r.lines, r.comments.map(c => c.id), r.media]).toEqual([['10:30 Orcas'], ['8'], []]);
    });

    test('a comment nested inside another keeps its own text, links and media', () => {
        const r = readFacebookPost(post(
            `<div role="article" aria-label="Comment by Pat Example 2 hours ago">${link(1)}<div dir="auto">Mine</div>
               ${comment('Reply by Sam Sample to Pat Example\'s comment an hour ago', link(1, 2), 'Theirs')}</div>`), SENT);
        expect(r.comments.map(c => [c.id, c.replyTo, c.text])).toEqual([['1', null, 'Mine'], ['2', '1', 'Theirs']]);
    });

    test('a link to another comment in a comment\'s text is not its own id', () => {
        const r = readFacebookPost(post(comment('Comment by Pat Example 2 hours ago', link(101),
            `Same group as <a href="https://www.facebook.com/groups/1/posts/2/?comment_id=999">this one</a>`)), SENT);
        expect(r.comments.map(c => [c.id, c.text])).toEqual([['101', 'Same group as this one']]);
    });

    test('a comment inside a block of another\'s text is not part of that text', () => {
        const r = readFacebookPost(post(
            `<div role="article" aria-label="Comment by Pat Example 2 hours ago">${link(1)}<div dir="auto">Mine
               ${comment('Reply by Sam Sample to Pat Example\'s comment an hour ago', link(1, 2), 'Theirs')}</div></div>`), SENT);
        expect(r.comments.map(c => [c.id, c.text])).toEqual([['1', 'Mine'], ['2', 'Theirs']]);
    });

    test('comments from two posts are the sender\'s mistake, not a change to Facebook\'s markup', () => {
        const other = '<a href="https://www.facebook.com/groups/1/posts/3/?comment_id=9">1h</a>';
        expect(() => readFacebookPost(post(comment('Comment by Pat Example 2 hours ago', link(1), 'x')
            + comment('Comment by Sam Sample 2 hours ago', other, 'y')), SENT)).toThrow(NotOnePost);
        // even when a label on the page can't be read
        expect(() => readFacebookPost(post(comment('Kommentar von Pat', link(1), 'x')
            + comment('Comment by Sam Sample 2 hours ago', other, 'y')), SENT)).toThrow(NotOnePost);
    });

    test('the post most permalinks name, read from text the reader may not be able to read', () => {
        const unreadable = '<div role="article" aria-label="Kommentar">' + link(1) + link(2)
            + '<a href="https://www.facebook.com/groups/1/posts/7/?comment_id=3">pasted</a></div>';
        expect(permalinkAddress(unreadable)).toEqual({group: '1', post: '2'});
        expect(permalinkAddress('<div>nothing</div>')).toBeNull();
    });

    describe('fails loudly when Facebook\'s markup has changed', () => {
        test('every comment reads as empty', () => {
            const html = post([1, 2].map(n => `<div role="article" aria-label="Comment by Pat Example 2 hours ago">${link(n)}<p>11:45 off Alki</p></div>`).join(''));
            expect(() => readFacebookPost(html, SENT)).toThrow(/no text in any comment/);
        });

        test('a comment whose permalinks disagree', () => {
            expect(() => readFacebookPost(post(comment('Comment by Pat Example 2 hours ago', link(1) + link(2), 'x')), SENT))
                .toThrow(/links to more than one comment_id/);
        });

        test('a page with no post text', () => {
            expect(() => readFacebookPost('<div role="main"><p>Something else</p></div>', SENT)).toThrow(UnreadablePost);
        });

        test('an article whose label is not a comment\'s, without naming the member', () => {
            const html = post(comment('Comment by Pat Example 2 hrs', link(1), 'x'));
            expect(() => readFacebookPost(html, SENT)).toThrow(UnreadablePost);
            expect(() => readFacebookPost(html, SENT)).toThrow(/^an article's label isn't a comment's or a reply's: "Comment by …", 6 words, ending "2 hrs"$/);
            const indic = post(comment('Reply by देवनागरी नाम to Pat Example\'s comment 2 hrs', link(1, 2), 'x'));
            expect(() => readFacebookPost(indic, SENT)).toThrow(/: "Reply by …", 10 words, ending "2 hrs"$/);
            // a name made of words labels use is still a name
            const plain = post(comment('Comment by An Day', link(1), 'x'));
            expect(() => readFacebookPost(plain, SENT)).toThrow(/: "Comment by …", 4 words, with no time at its end$/);
        });

        test('a comment without its comment_id', () => {
            expect(() => readFacebookPost(post(comment('Comment by Pat Example 2 hours ago', '<a href="/x">1h</a>', 'x')), SENT))
                .toThrow(/comment has no link with its comment_id/);
        });

        test('a reply without its own id', () => {
            expect(() => readFacebookPost(post(comment('Reply by Sam Sample to Pat Example\'s comment an hour ago', link(1), 'x')), SENT))
                .toThrow(/reply has no link with its reply_comment_id/);
        });
    });
});

test('Facebook\'s relative times count back from the send', () => {
    expect(agoToTime('2 hours ago', SENT)).toBe(SENT - 7200);
    expect(agoToTime('about an hour ago', SENT)).toBe(SENT - 3600);
    expect(agoToTime('a day ago', SENT)).toBe(SENT - 86400);
    expect(agoToTime('3 weeks ago', SENT)).toBe(SENT - 3 * 604800);
    expect(agoToTime('yesterday', SENT)).toBe(SENT - 86400);
    expect(agoToTime('just now', SENT)).toBe(SENT);
    expect(() => agoToTime('2h', SENT)).toThrow(UnreadablePost);
});

test('the buttons that still hide comments or replies', () => {
    for (const t of ['View more comments', 'View 2 replies', 'View all 3 replies', '5 replies', 'View previous comments', 'See more'])
        expect(t).toMatch(EXPANDERS);
    for (const t of ['Reply', 'Like', 'All comments', 'See more of this group']) expect(t).not.toMatch(EXPANDERS);
});

test('post ids from the post\'s address', () => {
    expect(postId('https://www.facebook.com/groups/564701038927716/permalink/1490225183041959/')).toBe('1490225183041959');
    expect(postId('https://www.facebook.com/groups/564701038927716/posts/1489227859808358')).toBe('1489227859808358');
    expect(postId('https://www.facebook.com/groups/564701038927716')).toBeNull();
});

test('the group and post an address names, on Facebook only', () => {
    expect(postAddress('https://web.facebook.com/groups/564701038927716/posts/1489227859808358/?__cft__=x'))
        .toEqual({group: '564701038927716', post: '1489227859808358'});
    expect(postAddress('https://m.facebook.com/groups/orca.network/permalink/14/')).toEqual({group: 'orca.network', post: '14'});
    for (const url of ['http://www.facebook.com/groups/1/posts/2', 'https://facebook.com.example/groups/1/posts/2',
        'https://www.facebook.com/groups/1/', 'https://www.facebook.com/groups/1/posts/2/photos', 'not an address'])
        expect(postAddress(url)).toBeNull();
});

test('exactTime reads Facebook\'s date and time in a zone, and nothing else', () => {
    const iso = (s: string) => { const t = exactTime(s, 'America/Los_Angeles'); return t === null ? null : new Date(t * 1000).toISOString().slice(0, 16); };
    expect(iso('Thursday, December 17, 2026 at 9:37\u202fAM')).toBe('2026-12-17T17:37');
    expect(iso('Friday, July 3, 2026 at 12:00 AM')).toBe('2026-07-03T07:00');
    expect(iso('Friday, July 3, 2026 at 12:30 PM')).toBe('2026-07-03T19:30');
    expect(exactTime('Friday, July 3, 2026 at 12:30 PM', 'Pacific/Honolulu')).toBe(Date.parse('2026-07-03T22:30Z') / 1000);
    for (const s of ['', '2 hours ago', 'Monday, February 30, 2026 at 9:00 AM', 'Monday, Foo 3, 2026 at 9:00 AM', 'Monday, July 6, 2026 at 9:75 AM', 'Monday, July 6, 2026 at 13:00 AM', 'Monday, July 6, 2026 at 0:30 AM',
        'Sunday, November 1, 2026 at 1:30 AM'])
        expect(iso(s)).toBe(null);
});
