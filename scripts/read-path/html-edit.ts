/**
 * The two small helpers that put a page's own text into a built HTML shell: used by the
 * prerendered profile pages (profile-document.ts) and by the preview handler for map links
 * (preview.ts). They sit apart from profile-document.ts so that the preview handler, which
 * runs beside the write API on a machine whose memory is budgeted (decision 091), does not
 * load the server-side renderer that file needs.
 */

/** A value made safe for the inside of a double-quoted attribute, or for element text. */
export function escapeAttr(value: string): string {
    // & first, or the entities the others introduce would be escaped again.
    return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * Replace the one place `pattern` matches in `html`. A shell that has changed shape, so
 * that the pattern matches nowhere or twice, throws rather than quietly producing a page
 * with the generic tags. `what` names the pattern in that error.
 */
export function replaceOnce(html: string, pattern: RegExp, replacement: string, what: string): string {
    const matches = html.match(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'));
    if (matches?.length !== 1)
        throw new Error(`page shell: expected exactly one ${what}, found ${matches?.length ?? 0}`);
    // A function, not a string: a string replacement treats `$&` and `$1` in the
    // content — a name, a description — as patterns.
    return html.replace(pattern, () => replacement);
}
