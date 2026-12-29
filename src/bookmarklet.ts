/**
 * The Send to SalishSea bookmarklet (decision 117, bd salish-i1a.3.8), and the post it
 * hands to the window it opens.
 *
 * Its code, send-post.bookmarklet.js, runs in Facebook's page and can't be updated once
 * someone has installed it: signed in, Facebook's Cross-Origin-Opener-Policy cuts a window
 * off from the tab that opened it, and its Content Security Policy allows no request to
 * another server, so nothing passes from this site to that page. A change means that
 * everyone installs it again. So:
 *
 * - it is imported as text and shipped as written, not as the bundler would rewrite it;
 * - it does as little as it can, and leaves reading the post to the server (117);
 * - the address it opens, /bookmarklet, and the shape of what it sends must keep working.
 *   What it sends names its version, `v`, so a later window can tell an old one.
 *
 * What it does: asks for all comments where Facebook shows only the most relevant; opens
 * what Facebook hides, and scrolls to the "Loading..." placeholders at the end of a long
 * post, whose comments Facebook fetches only once they are in view, until nothing is left
 * and the count holds, or 30 seconds have brought nothing new, or five minutes have gone;
 * then offers a button that opens the window. That second click is needed because a window
 * may open only within a few seconds of a click. It takes the open post alone: the dialog
 * over the feed, or a post's own page, never the feed or the rest of the page, which
 * carries the sender's chats. Facebook shows other dialogs, such as the notifications, and
 * keeps the feed behind a post's dialog, so what it takes must be on the screen, and have comments in it
 * or, at a post's own address, the one "Actions for this post" button of a post without any.
 * On the screen, because Facebook also keeps panels that show nothing, some with a comment
 * in them, and because the feed behind a post is marked only as hidden, not as a feed. If the sender waits more than five minutes to click, it
 * takes the post again, since the API refuses one more than ten minutes old.
 *
 * There are no comments in that file, because its lines are joined into one here, where a
 * line comment would swallow the rest; bookmarklet.test.ts checks.
 */

import { EXPANDERS } from './facebook-expanders.ts';
import source from './send-post.bookmarklet.js?raw';

/** The bookmark's address, opening `receive`, this site's /bookmarklet, with the post after '#'. */
export const bookmarkletFor = (receive: string) =>
  'javascript:' + encodeURIComponent(`void (${source.trim()})(${JSON.stringify(EXPANDERS.source)},${JSON.stringify(receive)})`
    .replace(/\s*\n\s*/g, ' '));

/**
 * The oldest version of the button (the `v` it sends) that still works well. The window tells
 * whoever sends with an older one to replace it. Raise it to the new version when a change to
 * send-post.bookmarklet.js fixes something people need, and leave it when the change can wait.
 *
 * 1 and 2 left out most of a long post's comments (bd salish-i1a.3.34).
 */
export const OLDEST_GOOD_BUTTON = 3;

/** A post as the bookmarklet took it, which POST /api/facebook-posts takes as JSON, gzipped. */
export type TakenPost = {html: string, url: string, sent_at: string};

/** Whether an address's fragment carries a post. */
export const carriesPost = (hash: string) => hash.startsWith('#post=');

/**
 * The post in an address's fragment, the version of the button that took it, and the gzipped
 * bytes it arrived as, which are what is sent on. Throws if it is cut short or isn't one.
 */
export async function postIn(hash: string): Promise<TakenPost & {version: number, zipped: Uint8Array<ArrayBuffer>}> {
  const binary = atob(hash.slice('#post='.length).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const {html, url, sent_at, v} = JSON.parse(text) as Record<string, unknown>;
  if (typeof html !== 'string' || typeof url !== 'string' || typeof sent_at !== 'string') throw new Error('not a post');
  return {html, url, sent_at, version: typeof v === 'number' ? v : 0, zipped: bytes};
}
