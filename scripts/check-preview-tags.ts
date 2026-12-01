/**
 * Fails the build when the built map page's link-preview tags are not near the top of it
 * (decision 129): a crawler that reads only the start of a page must still find them, and
 * the preview handler (scripts/read-path/preview.ts) replaces them in place.
 *
 *   node scripts/check-preview-tags.ts [dist/index.html]
 */

import { readFileSync } from 'node:fs';

import { misplacedTags } from './read-path/preview.ts';

const file = process.argv[2] ?? 'dist/index.html';
const problem = misplacedTags(readFileSync(file, 'utf8'));
if (problem) {
    console.error(`${file}: ${problem}. Keep the Open Graph tags in index.html above the stylesheet and scripts.`);
    process.exit(1);
}
