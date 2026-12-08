import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { src: fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.integration-test.ts'],
    setupFiles: ['./vitest.integration.setup.ts'],
    testTimeout: 120_000,
  },
});
