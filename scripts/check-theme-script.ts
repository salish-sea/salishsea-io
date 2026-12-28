/**
 * Fails the build when a built page's inline script is not the one its content security policy
 * allows (decision 155). The browser would refuse the script without a word, and someone who chose
 * the dark would get a white page. vite.config.js writes both; this reads the files as built, in
 * case something after it changed a byte.
 *
 *   node scripts/check-theme-script.ts [dist]
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist';
const problems: string[] = [];
const pages = readdirSync(dir).filter(f => f.endsWith('.html'));
for (const page of pages) {
    const html = readFileSync(join(dir, page), 'utf8');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/);
    // The review page says which it is itself, and has no script to do it.
    const wanted = /<html[^>]*\sdata-theme=/.test(html) ? 0 : 1;
    if (scripts.length !== wanted) problems.push(`${page}: expected ${wanted} inline script, found ${scripts.length}`);
    for (const {1: script, index} of scripts) {
        const hash = createHash('sha256').update(script!).digest('base64');
        if (!policy?.[1]!.includes(`'sha256-${hash}'`)) problems.push(`${page}: its policy does not name its inline script's hash`);
        else if (index < policy.index!) problems.push(`${page}: its inline script comes before its policy`);
    }
}
if (!pages.length) problems.push(`no pages in ${dir}`);
if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
}
