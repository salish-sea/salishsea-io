/**
 * Temporal is imported from `temporal-polyfill/implementation`, which always uses the polyfill,
 * so that the build on Node, the tests and every browser run the same code (decision 143). The
 * package's main entry point would hand back Node's or the browser's own Temporal where there is one.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('no file imports Temporal from the main entry point of temporal-polyfill', () => {
    const files = execFileSync('git', ['ls-files', '*.ts', '*.mjs', '*.js'], {encoding: 'utf8'})
        .split('\n')
        .filter(file => file && !file.startsWith('tools/'));
    const bare = /from\s+['"]temporal-polyfill['"]|import\(\s*['"]temporal-polyfill['"]\s*\)/;
    const offending = files.filter(file => bare.test(readFileSync(file, 'utf8')));
    expect(offending).toEqual([]);
});
