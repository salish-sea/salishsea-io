/**
 * A Facebook post as merged over every send of it: what the write API keeps
 * (api/facebook-merge.ts, whose store migrations 006 and 007 say what each column means) and
 * what a browser reads posts from (facebook-reports.ts). Every time is ISO 8601, UTC, with
 * six decimals, so that text order is time order.
 */

export type Seen = {firstSeenAt: string, lastSeenAt: string};

/** A line of the post's own text, known by its text; `nth` tells identical lines apart. */
export type SeenLine = Seen & {text: string, nth: number, position: number};

/** A wording a comment has had; `cutShort` if seen only in sends where "See more" cut something short. */
export type SeenWording = Seen & {text: string, cutShort: boolean};

export type SeenComment = Seen & {
    id: string, replyTo: string | null, replyToName: string, author: string, position: number,
    /** Exact to the minute if `exact`, and otherwise counted back from the "2 hours ago" in `ago`. */
    postedAt: string, exact: boolean, ago: string, media: string[],
    texts: SeenWording[],
};

/** A post as one send, or several, saw it. */
export type SeenPost = Seen & {
    postId: string, groupId: string, media: string[],
    /** The latest send with nothing cut short, and the latest with every comment open. */
    linesSeenAt: string | null, commentsSeenAt: string | null,
    lines: SeenLine[], comments: SeenComment[],
};

/**
 * The wording a comment has now: the one seen last, but one that may have been cut short by
 * "See more" only if there is no whole one. Between two seen last at once, the greater text,
 * as the merge breaks its ties. So an edit seen only cut short is not yet read; no send has
 * had a "See more" so far.
 */
export function currentWording(comment: Pick<SeenComment, 'texts'>): SeenWording | undefined {
    const whole = comment.texts.filter(t => !t.cutShort);
    return (whole.length ? whole : comment.texts).reduce<SeenWording | undefined>((best, t) =>
        !best || t.lastSeenAt > best.lastSeenAt || (t.lastSeenAt === best.lastSeenAt && t.text > best.text) ? t : best, undefined);
}

/**
 * A sender's clock may be up to ten minutes slow or fast (api/facebook-sends.ts), so a line
 * or comment can look gone from the post when it isn't: it is gone only if it was last seen
 * more than twice that before the latest send that would have carried it.
 */
export const CLOCK_ALLOWANCE = 10 * 60;
export const isGone = (lastSeenAt: string, wholeAt: string | null) =>
    wholeAt !== null && (Date.parse(wholeAt) - Date.parse(lastSeenAt)) / 1000 > 2 * CLOCK_ALLOWANCE;

/**
 * Where a post is on Facebook, or one of its comments or replies, which Facebook names by the
 * comment at the head of its thread and, for a reply, by the reply's own id too.
 */
export function facebookUrl(groupId: string, postId: string, comment?: {id: string, replyTo: string | null}): string {
    const post = `https://www.facebook.com/groups/${encodeURIComponent(groupId)}/posts/${encodeURIComponent(postId)}/`;
    if (!comment) return post;
    const {id, replyTo} = comment;
    return `${post}?${new URLSearchParams(replyTo === null ? {comment_id: id} : {comment_id: replyTo, reply_comment_id: id})}`;
}
