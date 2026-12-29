import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/__tests__/**/*.test.ts'],
    // Every worker spawn costs ~140ms of startup and nothing in here shares
    // mutable module state — each store test opens its own database file.
    isolate: false,
    // The sweeps take 2 to 3 s alone: on a busy Mac the default 5 s failed them, not the code.
    testTimeout: 20_000,
  },
});
