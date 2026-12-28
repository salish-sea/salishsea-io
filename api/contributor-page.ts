/**
 * A contributor's page (decision 153): who may read it, the switch that makes it public,
 * and the figures the build wrote for it (scripts/read-path/contributor-figures.ts).
 *
 * The page is a page of figures about one named person. It is private until that person
 * makes it public; until then only they and curators may read it. Whether it is public is
 * read from the store on every request and kept nowhere else, so making it private again
 * takes effect on the next request.
 */

import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import type { ContributorFigures, Figures } from '../scripts/read-path/contributor-figures.ts';
import type { Me } from './users.ts';

/** Why someone may read a page. */
export type Viewer = 'owner' | 'curator' | 'public';

/**
 * Whether `asker` (null when signed out) may read a contributor's page, and as what; null
 * when they may not. Every account that shares the contributor is its owner.
 */
export function viewerOf(asker: Me | null, page: {contributorId: number, published: boolean}): Viewer | null {
    if (asker !== null && asker.contributor.id === page.contributorId) return 'owner';
    if (asker !== null && asker.contributor.curator) return 'curator';
    return page.published ? 'public' : null;
}

/**
 * The figures without the name and ORCID iD, which the answer takes from the store: the
 * store has a correction at once, the file only after the next build.
 *
 * Every other field of a contributor's entry in the file is sent as it is, to anyone once
 * the page is public. A field added to ContributorFigures is therefore published unless it
 * is taken out here too.
 */
export type PageFigures = Omit<ContributorFigures, 'name' | 'orcid'>;

/** What GET /api/contributors/<id> answers. */
export type ContributorPage = {
    name: string,
    orcid: string | null,
    published: boolean,
    viewer: Viewer,
    /** Null when the build has written none for this contributor. */
    figures: PageFigures | null,
};

/** One contributor's entry in the figures file, or null if there is none to be had. */
export type FiguresLookup = (contributorId: number) => ContributorFigures | null;

/**
 * A lookup over `<privateDir>/contributor-figures.json`, cached by the file's modification
 * time. A file that can't be read or doesn't parse counts as missing until it is written
 * again. The log then says so once, never with the error, which can quote the file: it
 * names people.
 */
export function contributorFigures(privateDir: string): FiguresLookup {
    const file = join(privateDir, 'contributor-figures.json');
    let seen = -1;
    let contributors: Figures['contributors'] | null = null;
    return id => {
        let mtime: number;
        try {
            mtime = statSync(file).mtimeMs;
        } catch {
            return null;
        }
        if (mtime !== seen) {
            seen = mtime;
            contributors = null;
            let text: string;
            try {
                text = readFileSync(file, 'utf8');
            } catch {
                console.error('api: contributor-figures.json could not be read');
                return null;
            }
            try {
                const parsed = (JSON.parse(text) as Figures | null)?.contributors;
                if (typeof parsed !== 'object' || parsed === null) throw new Error();
                contributors = parsed;
            } catch {
                console.error('api: contributor-figures.json is not the figures the build writes');
            }
        }
        return contributors?.[String(id)] ?? null;
    };
}

/**
 * The page of the contributor whose id is `id` (a number with no leading zero, so each
 * page has one address), as `asker` may see it, or null:
 * no such contributor, one nobody signs in as, or a private page that isn't theirs to see.
 * The caller can't tell those apart, so neither can whoever asked.
 */
export function contributorPage(
    store: DatabaseSync, figuresOf: FiguresLookup | undefined, asker: Me | null, id: string,
): ContributorPage | null {
    if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) return null;
    const row = store.prepare(`
        SELECT id, name, orcid, page_published_at FROM contributors c
        WHERE id = ? AND EXISTS (SELECT 1 FROM users u WHERE u.contributor_id = c.id)`).get(Number(id)) as
        {id: number, name: string, orcid: string | null, page_published_at: string | null} | undefined;
    if (!row) return null;
    const published = row.page_published_at !== null;
    const viewer = viewerOf(asker, {contributorId: row.id, published});
    if (viewer === null) return null;
    const entry = figuresOf?.(row.id) ?? null;
    let figures: PageFigures | null = null;
    if (entry !== null) {
        const {name: _name, orcid: _orcid, ...rest} = entry;
        figures = rest;
    }
    return {name: row.name, orcid: row.orcid, published, viewer, figures};
}

/**
 * Make the signed-in person's own page public or private; there is no way to change
 * another's. `contributorId` says whose page the person meant, and when that is not their
 * own, nothing changes and the answer is false: a tab still showing one contributor's page
 * after the browser has signed in as another must not change the second's page and report
 * the first's as changed. It is never looked up, so the refusal says nothing about it.
 *
 * Publishing a page that is public already keeps the first time and account, the ones
 * from when it stopped being private.
 */
export function publishPage(
    store: DatabaseSync, who: Pick<Me, 'user_id' | 'contributor'>, contributorId: number, published: boolean, now = new Date(),
): boolean {
    if (contributorId !== who.contributor.id) return false;
    if (published) {
        store.prepare(`UPDATE contributors SET page_published_at = ?, page_published_by = ?
            WHERE id = ? AND page_published_at IS NULL`).run(now.toISOString(), who.user_id, who.contributor.id);
    } else {
        store.prepare('UPDATE contributors SET page_published_at = NULL, page_published_by = NULL WHERE id = ?')
            .run(who.contributor.id);
    }
    return true;
}
