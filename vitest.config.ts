import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
    test: {
        // mode defines what ".env.{mode}" file to choose if exists
        env: loadEnv(mode, process.cwd(), ''),
        // .claude/: agents' worktrees, each a whole checkout of its own.
        exclude: ['e2e/**', 'infra/**', 'node_modules/**', '.claude/**'],
        // Far longer than vitest's defaults (5 s for a test, 10 s for a hook), so that a busy
        // machine or a slow CI runner doesn't fail a test that is only slow. In December 2026 the
        // slowest tests with no limit of their own took about 4 s on the development machine, and
        // one build on GitHub ran several times slower than usual and failed the required check
        // (salish-3gxg, salish-4l59, salish-w783, salish-idmg). A test that needs longer
        // than this sets a limit of its own.
        testTimeout: 30_000,
        hookTimeout: 30_000,
    },
}));
