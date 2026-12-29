/**
 * The tab-separated files the register publishes and the repository keeps under data/. Pure,
 * so the build, the scripts and the browser read them one way.
 */

/** Parse a published TSV. Empty string means NULL — the register writes no sentinel. */
export function parseTsv(text: string, columns: readonly string[]): (string | null)[][] {
    const lines = text.replace(/\n$/, '').split('\n');
    const header = lines[0]!.split('\t');
    if (header.length !== columns.length || columns.some((c, i) => header[i] !== c))
        throw new Error(
            `published columns changed: expected ${columns.join(',')}, got ${header.join(',')}`,
        );
    return lines.slice(1).map((line) => {
        const cells = line.split('\t');
        // A short row means an embedded tab or a dropped trailing column; either way the
        // fields after it are shifted and would load as plausible nonsense.
        if (cells.length !== columns.length)
            throw new Error(`ragged row (${cells.length} of ${columns.length}): ${line.slice(0, 120)}`);
        return cells.map((c) => (c === '' ? null : c));
    });
}
