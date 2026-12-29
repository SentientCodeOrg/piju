/**
 * Declarations for `typescript.mjs`, so a vitest under `resources/js` can use
 * the SAME stripper the `tests/js` harnesses do.
 *
 * ⚠️ THIS EXISTS INSTEAD OF A SECOND COPY. Four vitests drive a ported module
 * under `new Function` against a window and a document they built themselves —
 * `web/app/mine/__tests__/boardComposerMenu.test.ts`, `boardDeletionMenu.test
 * .ts`, `mineCalendarRowMenu.test.ts` and `web/app/plan/__tests__/
 * planRowMenuEndToEnd.test.tsx` — and a ported module is TypeScript, so they
 * need what `browserScript()` does, and since round 4b-i `preludeOf()` too:
 * `web/menu/row.ts` imports two names from `web/chrome/overlayInert.ts` and a
 * blanked import is a `ReferenceError` at the first `openMenu()`. `tsconfig
 * .json` pins `allowJs: false` and `types: ["vite/client"]`, so importing the
 * `.mjs` from a `.ts` is `TS7016` and the `.mjs`'s own `node:module` import is
 * `TS2591`. Both are answered here rather than by copying five lines into the
 * React tree, which is the thing that would then drift.
 *
 * ⚠️ AND `"node"` IS DELIBERATELY NOT ADDED TO `tsconfig.json`'s `types`. That
 * would put `process`, `Buffer` and `__dirname` in scope for every file in the
 * browser tree — a boundary `TierAStaysPortableTest` exists to hold — to type
 * one function in one test helper.
 */
export declare function browserScript(source: string): string;

export declare function preludeOf(source: string, names: string[]): string;
