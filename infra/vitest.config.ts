import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // tsc emits .js beside each source (the card renderer's bundle is built from it),
    // so name the sources: a stale compiled test must never run in a source's place.
    include: ['test/**/*.test.ts', 'lib/**/*.test.ts'],
  },
});
