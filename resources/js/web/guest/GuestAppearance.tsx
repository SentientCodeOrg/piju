/**
 * The token provider for every screen on the sign-in host —
 * `resources/js/web/appearance.tsx`'s twin for a reader with no session yet.
 *
 * ⚠️ `var(--…)` STRINGS, NOT RESOLVED COLOURS — see
 * `dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md` §3.5
 * for the whole argument. `Appearance` reads `data-theme` and a media query
 * and hands Tier A the resolved hex pair for the theme in force; there is no
 * pre-auth cookie to read from here, deliberately, so this hands Tier A a
 * `var()` string per token instead and lets `partials/theme-tokens` —
 * already in the guest document's head, already carrying the dark media
 * query — decide what it resolves to. The server-rendered HTML and the
 * client's first paint say the identical string, so there is no flash and no
 * hydration mismatch, and no JavaScript in the theme at all.
 *
 * ⚠️ THE NAME LIST COMES FROM `resources/js/tokens.ts`, NEVER A COPY. `light`'s
 * keys are generated from `config/theme.php` by `php artisan theme:css`, the
 * same source `resources/css/tokens.css` projects from — so a token renamed
 * there cannot leave this file naming a `var()` the stylesheet never
 * declares.
 *
 * ⚠️ TIER B, AND HAS TO BE — the `var(--` strings below are exactly what
 * `TierAStaysPortableTest` refuses under `resources/js/ui/`. It is Tier A's
 * `TokensProvider` that makes the *component* tree portable; nothing in this
 * file runs on a phone, which is why there is no native equivalent of it and
 * does not need one — a phone has no pre-auth cookie problem to solve.
 *
 * ⚠️ NO `useBreakpoint()` HERE EITHER, AND NONE OF ITS CALLERS MAY REACH FOR
 * ONE — see plan §3.5. This file only supplies tokens; the "one column at
 * every width" rule belongs to each screen and to `ui/auth/AuthCard`.
 */

import React from 'react';

import { TokensProvider, type Tokens } from '../../ui/tokens';
import { light } from '../../tokens';

const guestTokens = Object.fromEntries(
  Object.keys(light).map((name) => [name, `var(--${name})`])
) as Tokens;

export function GuestAppearance({ children }: { children: React.ReactNode }): React.ReactElement {
  return <TokensProvider tokens={guestTokens}>{children}</TokensProvider>;
}
