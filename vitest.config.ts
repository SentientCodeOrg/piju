import { defineConfig } from 'vitest/config';

/**
 * The React tree's tests.
 *
 * ⚠️ NOT `tests/js`, AND THE TWO ARE NOT MERGING. That directory holds 44
 * `.test.mjs` files (not counting the five `.mjs` helpers under
 * `tests/js/helpers/`, which brings the directory to 49 `.mjs` files in
 * total — count by listing, the two numbers differ) that load a browser
 * module with `new Function(source)`, which is why those modules are classic
 * scripts. `readFileSync` + `new Function` never
 * consults `package.json`, which is also why removing `resources/js/package
 * .json`'s `"type": "commonjs"` pin left this untouched — the two files that
 * still needed a `require()`-shaped `module.exports` (`offline-outbox.js`,
 * `offline-store.js`) now get one from `tests/js/helpers/commonjs.mjs`
 * instead. None of that survives JSX, so the React tree gets its own runner
 * and the old one keeps running the old modules until Phase 8 removes them.
 * `npm test` is still theirs; `npm run test:web` is this.
 *
 * ⚠️ `jsdom`, BECAUSE A RULE ABOUT AN IRREVERSIBLE ACT MOVED INTO THE BROWSER.
 * Most of what a screen does is still asserted through its props in
 * `tests/Tasks/TaskTrashTest.php` — that is cheaper and closer to the server's
 * own rules. But "Empty the trash stands down while a search is on" is a
 * decision the SCREEN makes, and over three rows narrowed out of forty that
 * button would hard-delete the thirty-seven the reader cannot see. A rule like
 * that does not get to lose its test because the code moved renderer.
 */
export default defineConfig({
  /**
   * ⚠️ `@piju/ui` IS A SYMLINK (`file:packages/ui`). Its own `react` and
   * `react-dom` are deliberately not installed there — `packages/ui/.npmrc`
   * omits them so a plain `npm install` leaves Node's resolution to walk up to
   * this app's copy — because a second physical copy is a second React
   * instance ("Invalid hook call") the moment anything under `packages/ui`
   * renders. `dedupe` is the backstop for the day that omission lapses (a
   * forced local install, a tool that ignores `.npmrc`): it is what keeps a
   * stray duplicate from being *used* even if one gets installed.
   */
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  test: {
    include: ['resources/js/**/__tests__/**/*.test.ts', 'resources/js/**/__tests__/**/*.test.tsx', 'apps/mobile/editor/**/__tests__/**/*.test.ts', 'collab/__tests__/**/*.test.ts'],
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
  },
});
