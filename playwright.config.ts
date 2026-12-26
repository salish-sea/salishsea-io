import { defineConfig, devices } from '@playwright/test';

// Without BASE_URL, the tests that serve their own files run against a dev server started here,
// on a port of this project's block (workbench's hostess/ports.md). The smoke run sets BASE_URL
// and needs no server.
const LOCAL = 'http://127.0.0.1:8459';

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: process.env.BASE_URL ?? LOCAL,
  },
  webServer: process.env.BASE_URL ? undefined : {
    command: 'pnpm exec vite dev --host 127.0.0.1 --port 8459 --strictPort',
    url: LOCAL,
    reuseExistingServer: false,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
