/**
 * The browser translator's shape, for the TypeScript tree.
 *
 * ⚠️ A `.d.ts` BESIDE THE `.js` RATHER THAN `allowJs`. Turning that on would
 * pull all 199 browser modules into the TypeScript program — files written as
 * classic scripts, checked by `tests/js` and by nothing else — for the sake of
 * one import. TypeScript resolves `../lang/store.js` to this file when
 * `allowJs` is off, which is exactly the narrow answer wanted.
 *
 * ⚠️ AND THE MODULE IT DESCRIBES IS NOT GENERATED — `store.js` is committed;
 * the `{locale}.js` files beside it are the generated ones, and they export
 * nothing. Their declaration is `locale.d.ts`.
 */

export function t(key: string, params?: Record<string, string | number>): string;
export function load(locale: string, map: Record<string, string>): void;
export function locale(): string;
