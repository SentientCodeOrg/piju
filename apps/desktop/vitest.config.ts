import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['vitest.setup.ts'],
    // Half the cores, not all but one: 44 files mount the whole screen in
    // jsdom, and nine at once on this host's four performance cores ran slower
    // (132 s against 83 s at five) and timed out ~100 tests.
    maxWorkers: '50%',
  },
});
