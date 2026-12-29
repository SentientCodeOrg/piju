import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// ⚠️ THE NATIVE NAVIGATORS THROW OFF-NATIVE, so they resolve to thin ones over
// the REAL routers — see `src/ui/__tests__/navigators.tsx`.
// `@react-navigation/*` is inlined so a test's `vi.mock('react-native')` reaches it.
const thin = fileURLToPath(new URL('./src/ui/__tests__/navigators.tsx', import.meta.url));
// Native keyboard frames and Reanimated worklets don't load off-native either.
const keyboard = fileURLToPath(new URL('./src/ui/__tests__/keyboardController.tsx', import.meta.url));
// `react-native-svg` doesn't load off-native either — see `svg.tsx`.
const svg = fileURLToPath(new URL('./src/ui/__tests__/svg.tsx', import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@react-navigation\/bottom-tabs\/unstable$/, replacement: thin },
      { find: /^@react-navigation\/native-stack$/, replacement: thin },
      { find: /^react-native-keyboard-controller$/, replacement: keyboard },
      { find: /^react-native-svg$/, replacement: svg },
    ],
  },
  test: {
    include: ['src/**/__tests__/**/*.test.ts', 'src/**/__tests__/**/*.test.tsx'],
    environment: 'node',
    server: { deps: { inline: [/@react-navigation\//] } },
  },
});
