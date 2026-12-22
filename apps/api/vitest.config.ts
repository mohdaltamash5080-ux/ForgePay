import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 20_000,
    hookTimeout: 90_000,
    // The files share one test database and one Redis database, so they take turns.
    fileParallelism: false,
  },
});
