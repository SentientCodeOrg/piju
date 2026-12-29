/**
 * Is the pointer looking at this screen a COARSE one — a finger or a stylus?
 *
 * ⚠️ THIS EXISTS BECAUSE `@media (pointer: coarse)` HAS NO TIER A EQUIVALENT,
 * AND THE ALTERNATIVE WAS WRONG ON EVERY DESKTOP. The stylesheet grows nine
 * controls on this screen to a 40px target for a thumb —
 * `app-nav.css:138-142` for the tab pills, `app.css:11257-11366` for
 * `.nl-btn-sm`, `.uk-input/.uk-select.uk-form-small`, `.tasks-icon-button`,
 * `.tasks-member-remove` and `.tasks-label-name` — and says why in its own
 * comment: "The padding above gives a tab 28px with a mouse, which is a
 * density chosen for a pointer that lands where it is aimed." `useTokens()`
 * carries no pointer, and `StyleSheet.create` has no media query, so the first
 * port applied all nine unconditionally: at 1440px every tab pill grew 28 → 40,
 * every ▲ ▼ / done / delete / eye square 26 → 40 and every small button ~32 →
 * 40, which re-proportions the whole page against the before-shots.
 *
 * ⚠️ THE READER OF THE MEDIA QUERY IS TIER B, AND IT HAS TO BE. Deciding
 * whether a pointer is coarse means `window.matchMedia` on the web and
 * something else entirely on a phone (where the answer is simply yes) — the
 * same platform split `../../tokens.tsx` already draws between the portable
 * context and the web reader that fills it. This file is only the context;
 * `resources/js/web/screens/App/SpaceSettings.tsx` is what puts a value in it.
 *
 * ⚠️ THE DEFAULT IS `false`, WHICH IS THE FINE-POINTER GEOMETRY. A pane
 * rendered with no provider — every one of this directory's own `__tests__`,
 * and jsdom, which reports no pointer at all — draws the desktop density,
 * which is what `@media (pointer: coarse)` not matching means.
 */

import React, { createContext, useContext } from 'react';

const Context = createContext(false);

export function CoarsePointerProvider({
  coarse,
  children,
}: {
  coarse: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  return <Context.Provider value={coarse}>{children}</Context.Provider>;
}

/** True when `@media (pointer: coarse)` is in force. */
export function useCoarsePointer(): boolean {
  return useContext(Context);
}
