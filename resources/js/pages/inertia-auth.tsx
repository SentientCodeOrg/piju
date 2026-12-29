/**
 * The React tree, mounted into the guest document —
 * `resources/views/inertia-auth.blade.php`, never `inertia.blade.php`. See
 * that view and
 * `dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md` §3.3
 * for why the sign-in host needs a second entry rather than a second branch
 * in this file's sibling, `pages/inertia.tsx`.
 *
 * ⚠️ ONLY `web/screens/Auth/`, AND THE APP ENTRY EXCLUDES IT. This glob
 * string is pinned identical to `resources/js/ssr.tsx`'s own by
 * `TheSsrEntryAgreesWithTheGuestEntryTest` (0a, after this batch) — the two
 * must resolve the same screen the same way on both paths. `pages/
 * inertia.tsx`'s glob is eager and `**` would otherwise swallow every screen
 * here into the signed-in bundle too; its new negative pattern is what keeps
 * that from happening.
 *
 * ⚠️ AT STEP 0, `web/screens/Auth/` IS EMPTY, SO THIS GLOB MATCHES NOTHING.
 * That is expected — the eight screens land in later batches — and
 * `resolve()` below throws for every name until the first one exists.
 *
 * The locale layout adds context only; each guest screen draws its own
 * frame with `ui/auth/AuthCard`, without the signed-in `Shell`.
 *
 * ⚠️ `GuestAppearance`, NOT `Appearance`. Plan §3.5: the guest tree's tokens
 * are `var(--…)` strings resolved by the cascade, so a server render and the
 * client's first paint agree without measuring anything — importing
 * `Appearance` here by habit would compile, render, and be wrong only in
 * dark mode on a cold load.
 */

import { createInertiaApp, type ResolvedComponent } from '@inertiajs/react';
import { createRoot, hydrateRoot } from 'react-dom/client';

import { withLocale } from '../web/LocaleBoundary';
import type { ReactNode } from 'react';
import { GuestAppearance } from '../web/guest/GuestAppearance';
import { installLocaleSync } from '../web/localeSync';

const screens = import.meta.glob<{ default: ResolvedComponent }>(
  ['../web/screens/Auth/**/*.tsx', '!../web/screens/Auth/**/__tests__/**'],
  { eager: true }
);

void createInertiaApp({
  resolve: (name) => {
    const found = screens[`../web/screens/${name}.tsx`];

    if (found === undefined) {
      throw new Error(`No guest screen named ${name} under resources/js/web/screens/Auth/.`);
    }

    const screen = found.default as ResolvedComponent & { layout?: (page: ReactNode) => ReactNode };
    screen.layout ??= withLocale;
    return screen;
  },

  setup({ el, App, props }) {
    // ⚠️ INERTIA TYPES THE ELEMENT AS NULLABLE AND IT NEVER IS. `@inertiaHead`
    // and the hand-written script/div pair in the root view render the
    // element this mounts into, so an absent one means the root view is not
    // the one that answered — a broken deploy, not a state to render around.
    if (el === null) throw new Error('No Inertia root element: is resources/views/inertia-auth.blade.php in use?');
    installLocaleSync(props.initialPage.props.locale);

    const app = (
      <GuestAppearance>
        <App {...props} />
      </GuestAppearance>
    );

    // ⚠️ HYDRATE WHEN THE SERVER ALREADY PAINTED, CREATE OTHERWISE — AND THIS
    // IS NOT `ssr.tsx`'S OWN `setup`. That one (0a) has no `el` at all and
    // RETURNS the tree rather than mounting one; sharing this branch with it
    // would call `hydrateRoot`/`createRoot` with `el === null` on the server
    // and break every server render silently. See plan §3.3.
    if (el.hasAttribute('data-server-rendered')) hydrateRoot(el, app);
    else createRoot(el).render(app);
  },

  /** No progress bar here either — see `pages/inertia.tsx`'s own note. */
  progress: false,
});
