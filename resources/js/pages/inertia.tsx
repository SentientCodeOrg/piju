/**
 * The React tree, mounted into the page the Blade layout drew.
 *
 * ⚠️ ONE ENTRY FOR EVERY INERTIA PAGE, WHICH IS NOT HOW THE REST OF THIS
 * DIRECTORY WORKS. The 10 files beside this one are one entry per page,
 * because they were `<script src>` tags and their import order is a contract.
 * An Inertia visit swaps a component inside a tree that is already running, so
 * there is exactly one bundle and `resolvePageComponent` decides what it draws.
 * Adding a screen is adding a file under `resources/js/screens/`, never a file
 * here.
 *
 * ⚠️ IT MOUNTS OVER THE BLADE CHROME AND REPLACES IT. `resources/views/
 * inertia.blade.php` draws the rail, the bar and the footer inside the root
 * element as the first paint; `createRoot().render()` clears them on its
 * first commit and the `Shell` layout below draws the same chrome from the
 * `chrome` prop. From then on the shell is persistent: a visit swaps the
 * screen inside it and touches nothing else. See plan §20.
 *
 * ⚠️ EVERY SCREEN GETS THE SHELL AS ITS LAYOUT, SET HERE, NOT IN EACH FILE.
 * Inertia keeps a layout mounted across visits only while consecutive pages
 * resolve the same layout; naming it in one place is what makes that true by
 * construction. A screen that must draw without the shell (none does today)
 * would set `layout = null` on its own component, and `??=` would respect it.
 */

import { createInertiaApp, type ResolvedComponent } from '@inertiajs/react';
import type React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';

/**
 * ⚠️ `web/viewRefresh.ts` IS ON EVERY INERTIA DOCUMENT AND ON NO OTHER PAGE
 * THAN THE THREE THAT ALREADY ASKED FOR IT — and where it goes was a real
 * decision, taken twice. (It was `app/view-refresh.js` until Phase 8 round 3
 * ported it; the two vanilla readers below still take it off `window`.)
 *
 * It has to be here because every write in `web/menu/row.ts` ends at
 * `thenReload()` (`:3313-3452`), which asks `window.TasksViewRefresh.refresh()`
 * and, finding nothing, falls through to `window.location.reload()`. On an
 * Inertia document that object did not exist at all, so Duplicate,
 * Follow-up, Convert and Mark complete each threw away the reader's scroll,
 * their folds and their selection. It is also what a React screen adopts
 * through (`TasksViewRefresh.adopt()`), and `live.js` will not join a channel
 * on a rootless page until something has adopted — so without this file, no
 * React screen is live either.
 *
 * ⚠️ AND NOT IN `app-layouts-admin-2.js`, WHERE IT WAS PUT FIRST. That entry
 * ships with `app/layouts/admin.blade.php`, which `plan.blade.php` extends —
 * and `/plan` is the one page in the product that documents an exemption from
 * this module, in two files: `app-plan.js:66` ("⚠️ AND NO view-refresh.js,
 * DELIBERATELY — the one decision on this page that could have broken the
 * clock") and `planner.js:2506` ("`canvas` above is resolved once, and a swap
 * of the clock would detach it under every drag on this page"). Putting it on
 * the shared layout handed `/plan` a working `refresh()` for the first time
 * and would have silently detached the planner's canvas after any row-menu
 * write. Found by review, 2026-09-10; this entry is the Inertia-only home
 * that keeps that exemption intact.
 */
import '../web/viewRefresh';
import '../web/live';

import { Appearance } from '../web/appearance';
import { installRegionSync } from '../web/regionSync';
import { installReaderFlags, type MineFlagsProp } from '../web/readerFlags';
import { installLocaleSync } from '../web/localeSync';
import { installTooltips } from '../web/tooltip';
import { LocaleBoundary } from '../web/LocaleBoundary';
import { Shell } from '../web/chrome/Shell';

interface Screen {
  layout?: ((page: React.ReactNode) => React.ReactNode) | null;
}

const withShell = (page: React.ReactNode): React.ReactNode => <LocaleBoundary><Shell>{page}</Shell></LocaleBoundary>;

/**
 * Every screen, by the path Inertia names it with.
 *
 * ⚠️ EAGER, NOT LAZY, AND THAT IS A DECISION RATHER THAN A DEFAULT. A dynamic
 * import per page would split the bundle and cost a round trip on the first
 * visit to each screen — which is exactly the cost this migration exists to
 * remove, since the whole complaint against the Blade pages is that every
 * navigation re-parses and re-executes the chrome. Revisit when
 * `resources/js/web/screens/` is large enough to measure.
 *
 * ⚠️ AT MODULE SCOPE, NOT INSIDE `resolve`. Every module here is imported when
 * this file is, whichever way it is written — so building the map per visit
 * bought nothing and merely hid where the cost is. It is one object, made once.
 *
 * ⚠️ AND THE NEGATIVE PATTERN IS NOT TIDINESS — WITHOUT IT THE TEST SUITE
 * SHIPS. `screens/__tests__/Trash.test.tsx` matches `**\/*.tsx`, so the entry
 * eagerly imported it and Rollup followed: Testing Library, vitest and a locale
 * module went into the production bundle, which went from 336 kB to 787 kB.
 * Nothing failed — the page worked, the tests passed, and the only symptom was
 * a number in the build output nobody had reason to read. `TheBundleKeepsTheTestsOutTest`
 * now reads that number so nobody has to.
 *
 * ⚠️ `!../web/screens/Auth/**` IS THE SAME KIND OF GUARD, FOR A DIFFERENT
 * COST. This glob is eager, and `**` matches `web/screens/Auth/` — left
 * alone, every application page's static graph would grow by the eight
 * sign-in-host screens, `ui/auth/` and whatever `web/guest/` they reach, none
 * of which a signed-in visit ever needs. `pages/inertia-auth.tsx` is the
 * entry that reaches them; this one must not. See
 * `dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md` §3.3.
 */
const screens = import.meta.glob<{ default: ResolvedComponent }>(
  ['../web/screens/**/*.tsx', '!../web/screens/**/__tests__/**', '!../web/screens/Auth/**'],
  { eager: true }
);

installTooltips();

void createInertiaApp({
  resolve: (name) => {
    const found = screens[`../web/screens/${name}.tsx`];

    if (found === undefined) {
      throw new Error(`No screen named ${name} under resources/js/web/screens/.`);
    }

    const screen = found.default as ResolvedComponent & Screen;
    screen.layout ??= withShell;

    return screen;
  },

  setup({ el, App, props }) {
    // ⚠️ INERTIA TYPES THE ELEMENT AS NULLABLE AND IT NEVER IS. `@inertia` in
    // the root view renders the div this mounts into, so an absent one means
    // the root view is not the one that answered — which is a broken deploy,
    // not a state to render around.
    if (el === null) throw new Error('No Inertia root element: is resources/views/inertia.blade.php in use?');
    installLocaleSync(props.initialPage.props.locale);

    // ⚠️ `props.initialPage.props.reader`, NEVER `props.reader` — `setup()`'s
    // own `props` is `InertiaAppProps` (`initialPage`, `resolveComponent`,
    // …), which carries no `reader` of its own; the shared props Blade wrote
    // for this visit live one level down, on `initialPage.props`.
    installRegionSync(
      (props.initialPage.props as { reader?: { region?: { weekStart: number; clock: string } } }).reader
    );
    installReaderFlags((props.initialPage.props as { mineFlags?: MineFlagsProp | null }).mineFlags);

    const app = (
      <Appearance>
        <App {...props} />
      </Appearance>
    );

    // ⚠️ INERT HERE, AND DELIBERATELY PRESENT ANYWAY. No app response is
    // ever server-rendered (Phase 7's SSR is for the sign-in host and the
    // public pages only — see `dev-docs/2026-09-06-pijuapp-phase7-sign-in-
    // host-and-public-pages.md` §3.2), so `inertia.blade.php` never writes
    // `data-server-rendered` and this branch never takes the `hydrateRoot`
    // path. It is here so this file's `setup` has the same shape as `pages/
    // inertia-auth.tsx`'s, which DOES need it — one comparable shape across
    // both client entries, rather than a second one this file would have to
    // keep in step with by hand.
    if (el.hasAttribute('data-server-rendered')) hydrateRoot(el, app);
    else createRoot(el).render(app);
  },

  /**
   * ⚠️ NO PROGRESS BAR. The product already draws its own navigation feedback
   * (`app-nav-transition.css`), and two of them racing is worse than either.
   */
  progress: false,
});
