/**
 * Scores a grouping of a day's reports into tracks against the hand labels in
 * scripts/read-path/fixtures/tracks/ (salish-2rki.1). A label names the travelling
 * party a report is about, and after a slash, where the party was in parts, which
 * part. Two reports with the same label belong on one track. Two reports of
 * different parties must not share one. Two parts of one party are not scored
 * against each other, except while the day's labels record the party as divided
 * (decision 133): then a track that holds reports of two of its parts mixes them.
 * A report with no label is not scored at all.
 */
export type Labelled = {id: string, track: string | null, observed_at?: string};

/**
 * A party recorded as divided into its parts from `from` until `until` (ISO times;
 * null is the start or the end of the day). A division is `from` with no `until`;
 * two parts meeting is `until` with no `from`.
 */
export type Division = {party: string, from: string | null, until: string | null, note?: string};

export type DayScore = {
    /** Labels whose reports the grouping put on more than one track, with how many. */
    split: Record<string, number>,
    /**
     * For each track that holds reports of more than one party, those parties; and
     * where it holds reports of two parts of a party while the party was divided,
     * those parts in place of the party.
     */
    mixed: string[][],
};

/** The party a label names: the part before the slash. */
export const partyOf = (track: string): string => track.split('/')[0]!;

/** Whether the report is of one part of a party at a time the party was divided. */
function apart(track: string, observedAt: string | undefined, divisions: readonly Division[]): boolean {
    if (!track.includes('/')) return false;
    const at = observedAt === undefined ? NaN : Date.parse(observedAt);
    return divisions.some(d => {
        if (d.party !== partyOf(track)) return false;
        if (Number.isNaN(at)) throw new Error(`${track} has no time to compare with the division of ${d.party}`);
        return (d.from === null || at >= Date.parse(d.from)) && (d.until === null || at < Date.parse(d.until));
    });
}

export function scoreDay(rows: readonly Labelled[], segmentOf: ReadonlyMap<string, string>, divisions: readonly Division[] = []): DayScore {
    const segmentsOfLabel = new Map<string, Set<string>>();
    // For each track, each party on it, and the parts of that party seen on it while it was divided.
    const partiesOfSegment = new Map<string, Map<string, Set<string>>>();
    for (const {id, track, observed_at} of rows) {
        if (track === null) continue;
        const segment = segmentOf.get(id);
        if (segment === undefined) throw new Error(`the grouping has no track for ${id}`);
        if (!segmentsOfLabel.has(track)) segmentsOfLabel.set(track, new Set());
        segmentsOfLabel.get(track)!.add(segment);
        if (!partiesOfSegment.has(segment)) partiesOfSegment.set(segment, new Map());
        const parties = partiesOfSegment.get(segment)!;
        if (!parties.has(partyOf(track))) parties.set(partyOf(track), new Set());
        if (apart(track, observed_at, divisions)) parties.get(partyOf(track))!.add(track);
    }
    const split: Record<string, number> = {};
    for (const [track, segments] of [...segmentsOfLabel].sort(([a], [b]) => a < b ? -1 : 1))
        if (segments.size > 1) split[track] = segments.size;
    const mixed = [...partiesOfSegment.values()]
        .map(parties => [...parties].flatMap(([party, parts]) => parts.size > 1 ? [...parts] : [party]).sort())
        .filter(units => units.length > 1)
        .sort((a, b) => a.join() < b.join() ? -1 : 1);
    return {split, mixed};
}
