/**
 * Counting the people credited on an organisation's reports, for its page (decision 153).
 *
 * The names counted are the Darwin Core archive's `recordedBy`, which is wrong in places
 * (bd salish-ilbp): the same person is spelled several ways, and some credits name an
 * organisation. data/credit-corrections.json lists the corrections the page applies when it
 * counts. It changes nothing in the archive or on a sighting.
 */

/** data/credit-corrections.json. */
export type Corrections = {
    /** A credited name that is another spelling of a person, to the spelling to show. */
    spellings: Record<string, string>,
    /** Credited names that are not a person. */
    notPeople: string[],
};

export type Credits = {
    /** The people credited on `threshold` reports or more, in alphabetical order by the name as written. */
    listed: string[],
    /** How many other people are credited. */
    others: number,
};

const tidy = (name: string) => name.trim().replace(/\s+/g, ' ');
/** Names that differ only in letter case or spacing are one name. */
export const nameKey = (name: string) => tidy(name).toLowerCase();

/** One `name` per report, null where the report credits nobody. */
export function countCredits(names: Iterable<string | null>, corrections: Corrections, threshold: number): Credits {
    const notPeople = new Set(corrections.notPeople.map(nameKey));
    const spellings = new Map(Object.entries(corrections.spellings).map(([from, to]) => [nameKey(from), tidy(to)]));
    // For each person, their reports, and how often each way of writing their name appears.
    const people = new Map<string, {reports: number, written: Map<string, number>, shown?: string}>();
    for (const raw of names) {
        if (raw === null) continue;
        const name = tidy(raw);
        if (name === '' || notPeople.has(nameKey(name))) continue;
        const corrected = spellings.get(nameKey(name));
        const key = nameKey(corrected ?? name);
        let person = people.get(key);
        if (!person) people.set(key, person = {reports: 0, written: new Map()});
        person.reports++;
        if (corrected) person.shown = corrected;
        else person.written.set(name, (person.written.get(name) ?? 0) + 1);
    }
    const listed: string[] = [];
    let others = 0;
    for (const {reports, written, shown} of people.values()) {
        if (reports < threshold) {
            others++;
            continue;
        }
        // The corrected spelling, else the way the name is most often written.
        const usual = [...written].sort(([a, m], [b, n]) => n - m || a.localeCompare(b, 'en'))[0]?.[0];
        listed.push(shown ?? usual!);
    }
    return {listed: listed.sort((a, b) => a.localeCompare(b, 'en')), others};
}
