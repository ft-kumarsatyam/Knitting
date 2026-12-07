import { defineConfig } from 'vitest/config';

// Run through `npm test` (scripts/run-vitest.ts), which fixes TMPDIR on this machine.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Integration files share one test database, so run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    globalSetup: ['test/helpers/global-setup.ts'],
  },
});
