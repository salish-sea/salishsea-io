/**
 * A line or comment of a Facebook post as the rules that read posts take it
 * (facebook-classify.ts, facebook-context.ts, facebook-thread.ts), with what the reader of
 * sighting text and the place finder make of its text. facebook-reports.ts makes these from
 * the merged record of a post, and the demo (tools/facebook-demo) from the rows it stores.
 */

import type { Reading } from './sighting-text.ts';

/** What these rules use of a reading: any of it may be missing. */
export type RowReading = Partial<Pick<Reading, 'claims' | 'taxa' | 'direction' | 'behaviour'>>;

export type Row<P extends {name: string} = {name: string}> = {
    key: string,
    kind: 'line' | 'comment' | 'reply',
    text: string,
    author: string | null,
    commentId: string | null,
    /** For a reply, the id of the comment at the head of its thread. */
    replyTo: string | null,
    /** For a line or comment no longer on the post. */
    gone: boolean,
    /** Its place in the post, and, before that, when it was first seen (epoch seconds). */
    seq: number,
    firstSeen: number,
    /** The clock time its text gives (clock-time.ts). */
    clock: string | null,
    reading: RowReading,
    places: readonly P[],
};

/** The order a thread's rows were written in, as near as is known: first seen, then position. */
export const byTime = (a: Pick<Row, 'firstSeen' | 'seq'>, b: Pick<Row, 'firstSeen' | 'seq'>) => a.firstSeen - b.firstSeen || a.seq - b.seq;
