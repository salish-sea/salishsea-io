import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { recordFullBuild } from './record-full-build.ts';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'full-build-')); });
afterEach(() => rmSync(dir, {recursive: true, force: true}));

test("records the release file's commit, the time and the exit status, leaving no temporary file", () => {
    const release = join(dir, 'release.json');
    writeFileSync(release, '{"release":"abc123"}\n');
    const out = join(dir, 'mirrors', 'last-full-build.json');

    recordFullBuild(release, out, 1, new Date('2026-12-29T12:00:00Z'));

    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual({release: 'abc123', finished_at: '2026-12-29T12:00:00.000Z', exit_status: 1});
    expect(readdirSync(join(dir, 'mirrors'))).toEqual(['last-full-build.json']);
});
