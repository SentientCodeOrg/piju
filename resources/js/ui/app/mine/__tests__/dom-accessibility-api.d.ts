/**
 * `dom-accessibility-api` ships real types (`dist/index.d.ts`), but its
 * `package.json` `exports` map has no `types` condition — `bundler`
 * resolution (this program's `moduleResolution`) refuses to fall back to
 * them, so the import resolves to `any` and `tsc --noEmit` flags it as
 * TS7016. Declared here, narrowed to the two functions
 * `MineListRow.chrome.test.tsx` actually imports, copied from that shipped
 * `.d.ts` rather than widened to `any`.
 */
declare module 'dom-accessibility-api' {
  export function computeAccessibleDescription(root: Element, options?: unknown): string;
  export function computeAccessibleName(root: Element, options?: unknown): string;
}
