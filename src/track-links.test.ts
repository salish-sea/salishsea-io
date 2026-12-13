import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The card renderer can't import from src/ (infra compiles it as CommonJS and copies it flat into
// its bundle), so it holds a copy of the walk along links. The copy is the same file, byte for
// byte: a test of behaviour would pass while the two drift on a case no fixture has, and a byte
// comparison can't, since the module imports nothing whose behaviour could differ between the two.
describe("the card renderer's copy of src/track-links.ts", () => {
  it('is the same file, byte for byte', () => {
    const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)));
    expect(read('../infra/lib/card-renderer/track-links.ts').equals(read('./track-links.ts')),
      'infra/lib/card-renderer/track-links.ts differs from src/track-links.ts: edit src/track-links.ts and copy it over the other').toBe(true);
  });

  it('imports nothing, so the copy behaves as the original does', () => {
    const source = readFileSync(fileURLToPath(new URL('./track-links.ts', import.meta.url)), 'utf8');
    // Any import or re-export, including `export * as name from` and a dynamic `import(...)`.
    expect(source).not.toMatch(/^\s*import\b|\bimport\s*\(|^\s*export\b[^;]*\bfrom\s*['"]/m);
  });
});
