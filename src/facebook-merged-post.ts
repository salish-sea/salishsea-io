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
