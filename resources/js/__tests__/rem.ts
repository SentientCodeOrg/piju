/**
 * `rem(13.6)` → `'0.85rem'` — the exact string `remify()`
 * (`packages/ui/primitives.tsx`) produces for a numeric `fontSize`/
 * `lineHeight` at the product's default (16px) root, so a test asserts the
 * real arithmetic rather than a hand-computed string that can drift from it
 * (adversarial review, "text size": ~51 assertions across this tree expected
 * a bare px value that `remify()` now converts). The same helper as
 * `packages/ui/__tests__/rem.ts` — that package is a separate vitest project
 * and cannot import across the boundary, so this is the twin this tree's own
 * tests reach for.
 */
export function rem(px: number): string {
  return `${px / 16}rem`;
}
