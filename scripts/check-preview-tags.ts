/**
 * Fails the build when the built map page can't carry a link's preview (decision 129):
 * its link-preview tags must sit near the top of it, where a crawler that reads only the
 * start of a page finds them, and the preview handler (scripts/read-path/preview.ts) must
 * be able to rewrite them. Vite reformats index.html, so this reads the built file, not the
 * source, and applies a preview to it as the handler does, with a picture and without, and
 * for a sighting link (noindex).
 *
 *   node scripts/check-preview-tags.ts [dist/index.html]
 */

import { readFileSync } from 'node:fs';

import { applyPreview, misplacedTags } from './read-path/preview.ts';

const file = process.argv[2] ?? 'dist/index.html';
const html = readFileSync(file, 'utf8');
const preview = {title: 'Sample · July 27, 2026', description: 'A sample.', url: 'https://salishsea.io/?o=sample', image: 'https://example.com/sample.jpg', noindex: true};
try {
    const problem = misplacedTags(html);
    if (problem) throw new Error(`${problem}. Keep the Open Graph tags in index.html above the stylesheet and scripts`);
    for (const sample of [preview, {...preview, image: null}]) {
        const page = applyPreview(html, sample, true);
        if (!page.includes(`<title>${sample.title}</title>`) || !page.includes('name="robots" content="noindex"'))
            throw new Error('the preview handler did not write its tags into the page');
    }
    applyPreview(html, null, false);
} catch (error) {
    console.error(`${file}: ${(error as Error).message}`);
    process.exit(1);
}
