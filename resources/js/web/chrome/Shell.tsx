import { rememberWebSpaceVisit, syncWebSpaceVisits } from './spaceVisits';
/**
 * The chrome around every React screen: the rail or a section's sidebar, the
 * phone's bar, the application bar, the page, the footer.
 *
 * ⚠️ THIS IS INERTIA'S PERSISTENT LAYOUT, MOUNTED ONCE AND KEPT ACROSS
 * VISITS. `resources/js/pages/inertia.tsx` sets it as every screen's `layout`,
 * so a visit from Trash to a system screen swaps the child and leaves this
 * tree — its collapsed state, its open menus, its fetched badge — where it
 * was. That is the whole reason Phase 3 exists: the Blade chrome was parsed
 * and executed again on every navigation, and then corrected after the fact
 * by `useChrome()` toggling classes on it.
 *
 * ⚠️ IT DRAWS THE SAME MARKUP THE BLADE CHROME DRAWS, CLASS FOR CLASS. The
 * stylesheets — app-sidebar.css, app-chrome.css, app-shell.css, user-menu.css,
 * app-section.css — are untouched, and `resources/views/inertia.blade.php`
 * paints the Blade chrome first, inside the root React then clears; the swap
 * is invisible only while the two agree. A class renamed here and not there
 * is a flash on every cold load. Tier B, deliberately: this is web chrome
 * (the phone has its own), it reuses 3,000 lines of existing CSS, and a Tier
 * A rewrite of the rail would buy nothing the phone could use.
 *
 * ⚠️ WHAT IS LIT COMES FROM THE SCREEN, THROUGH `here.ts`. A screen calls
 * `useChrome(url, title, keys)` in a layout effect; this subscribes and
 * recomputes `lightsFor()` before the paint. Before any screen has spoken the
 * server's own resolution (`chrome.active`) stands.
 *
 * ⚠️ THE MACHINERY USED TO BE ENTIRELY BLADE'S AND OUTSIDE THIS TREE, AND THE
 * EXCEPTIONS ARE NOW THE LIST AT THE BOTTOM OF THIS FILE. What is left on the
 * layout's `scripts` stack, mounting against an id at body level, is the
 * offline layer; that is a window this tree does not draw. Everything
 * else on that stack has crossed: the SETTINGS dialog
 * first, and it had to be first — it is React
 * (`resources/js/web/settings/Host.tsx`), and a second React root over an
 * Inertia page would be a second dialog and a second `<Appearance>` observer
 * on one document, so this tree renders it and the Blade layout excludes its
 * island whenever `reactShell` is set (plan §15, §20 and
 * dev-docs/2026-09-05-react-settings-dialog.md §3.1) — then the task panel,
 * "Plan with AI", the bug widget, the confirm dialog and the flash, and on
 * 2026-09-17 the prompt, the sub-task delete, the Google-event panel, the
 * block-repeat editor and the quick-search overlay, whose five Blade partials
 * `inertia.blade.php` stopped including in the same changes that mounted them
 * here, and on 2026-09-18 quick add (`QuickAddHost`, imported below and
 * mounted at the bottom of this file), whose own Blade partial went the same
 * way in that commit.
 *
 * ⚠️ A HOST ON THAT LIST IS MOUNTED EXACTLY ONCE, AND THE LIST IS WHERE THE
 * "ONCE" LIVES. Two of any of them on one document would each mark the
 * other's backdrop `inert` the moment either opened — a defect this product
 * has already shipped on a different dialog — and, for the four that publish
 * a `window.Tasks*` name, two would fight over the same global. That is why
 * they sit here, in Inertia's one persistent layout, rather than being
 * rendered by whichever screen happens to open them.
 */

import { usePage, router } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';

import { restoreAppearance } from '../settings/answers';
import { installSettingsCapture } from '../settings/capture';
import type { SettingsDialogBlob } from '../settings/Dialog';
import { Host as SettingsHost } from '../settings/Host';
import { closeSettings } from '../settings/open';

import { TaskPanelHost } from '../app/task/TaskPanelHost';
import { PlanWithAiHost } from '../app/plan/PlanWithAiHost';
import { BugReportHost } from '../bug-report/BugReportHost';
import { TourHost } from '../tour/TourHost';
import { endTour, startTour, whenTourEnds } from '../tour/tourStore';
import { post } from '../write';

import { AppBar } from './AppBar';
import { Banner } from './Banner';
import { BlockRepeatDialogHost } from './BlockRepeatDialogHost';
import { BottomBar } from './BottomBar';
import { ConfirmDialogHost } from './ConfirmDialogHost';
import { ConfirmEmailBanner } from './ConfirmEmailBanner';
import { ConfirmEmailDialogHost } from './ConfirmEmailDialogHost';
import { DeleteDialogHost } from './DeleteDialogHost';
import { EventDetailDialogHost } from './EventDetailDialogHost';
import { FlashHost } from './FlashHost';
import { Footer } from './Footer';
import { PromptDialogHost } from './PromptDialogHost';
import { QuickAddHost } from './QuickAddHost';
import { Rail } from './Rail';
import { SearchOverlayHost } from './SearchOverlayHost';
import { SectionSidebar } from './SectionSidebar';
import { InvitationBanner } from './InvitationBanner';
import { TimezoneBanner } from './TimezoneBanner';
import { useHere } from './here';
import { lightsFor } from './lights';
import { DIALOG_OVER_PAGE } from './overlayInert';
import type { ChromeProps } from './types';

/**
 * The sections that get chrome and no personal dialog raised over it — plan
 * §3.1. `/account/*` is the dialog's own contents shown as pages, and
 * `/system/*` is the product's, not a person's; a dialog over either is the
 * accidental open `app/layouts/admin.blade.php`'s own guard fixed once for
 * Blade, restated here for the host that has no Blade guard to obey.
 * `/workspace/*` is deliberately NOT here: a workspace admin's errand is not
 * a settings surface, so it keeps the dialog, and the Blade guard says the
 * same two words.
 */
const NO_DIALOG_SECTIONS = ['system', 'account'];

/**
 * The rail's collapsed state, remembered between pages.
 *
 * ⚠️ THE SAME KEY THE BLADE RAIL'S INLINE SCRIPT USES, so a reader who shut
 * the rail on a Blade page finds it shut on a React one and back again.
 * Read synchronously in the first render rather than in an effect: read
 * later, the rail would open and snap shut on every load, which is the
 * exact flicker that script exists to prevent.
 */
export const COLLAPSED_KEY = 'sentientos.app-rail.collapsed';

/** Whether this document has already started the first-run walkthrough. */
let tourOffered = false;

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    // A browser refusing storage is not a reason to fail to draw a rail.
    return false;
  }
}

function rememberCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    /* nothing to remember it with; the toggle still works */
  }
}

interface ShellPageProps {
  chrome: ChromeProps;
  /** The work-surface opt-in: one viewport, no document scroll, no footer. */
  appShell?: boolean;
  /** The screen's own body class, `tasks-page` on every screen so far. */
  bodyClass?: string;
  /**
   * The settings dialog's whole blob, shared on every Inertia visit by
   * `HandleInertiaRequests::share()` from the same
   * `App\Services\SettingsDialog::props()` the Blade island's partial
   * encodes. The type is `Dialog.tsx`'s own — imported, never restated, so
   * the two hosts cannot disagree about the shape of one server answer.
   */
  settings: SettingsDialogBlob;
}

/**
 * Keep `<body>`'s classes saying what the screen on stage is.
 *
 * ⚠️ THE BODY WAS CLASSED BY BLADE FOR THE FIRST DOCUMENT AND NEVER AGAIN.
 * `app/layouts/admin.blade.php` composes `bodyClass + app-chrome + [app] +
 * [tasks-section]`, and three stylesheets read the last two: `app-section.css`
 * hides the tab strip beside a section's sidebar and shows the phone's back
 * bar only under `body.tasks-section`; `app-chrome.css` and `app-shell.css`
 * make a work surface one viewport only under `body.app`. An Inertia visit
 * from Trash into the system section (the phone's sheet offers exactly that)
 * swapped the shell into section mode and left the body saying "work page",
 * so the tab strip stood beside the sidebar that already listed every tab.
 * Found in a browser; no suite renders a body.
 *
 * ⚠️ IT IS THE SAME KIND OF WRITE `useChrome()` MAKES TO `document.title`: a
 * class on an element Blade rendered, confined to the tokens the layout would
 * have composed — the screen's own class, `app`, `tasks-section`. Nothing
 * else on the body is touched, so `uk-offcanvas-container` and whatever the
 * machinery hangs there survive. A layout effect, so the paint that follows
 * the swap is already right.
 */
function syncBodyClass(bodyClass: string, appShell: boolean, section: boolean): () => void {
  if (typeof document === 'undefined') return () => {};

  const own = bodyClass.split(/\s+/).filter((token) => token !== '');
  const body = document.body.classList;

  body.add(...own, 'app-chrome');
  body.toggle('app', appShell);
  body.toggle('tasks-section', section);

  return () => {
    if (own.length > 0) body.remove(...own);
  };
}

export function Shell({ children }: { children: React.ReactNode }): React.ReactElement {
  const { chrome, appShell, bodyClass, settings } = usePage().props as unknown as ShellPageProps;
  const here = useHere();
  const navigation = chrome.spaceNavigation;
  useEffect(() => {
    if (!navigation) return;
    const path = here.url.split('?')[0];
    const space = navigation.spaces.find(space => space.href && (path === space.href || path.startsWith(space.href + '/')));
    if (space) rememberWebSpaceVisit(navigation.accountId, space.key);
    void syncWebSpaceVisits(navigation.accountId);
  }, [here.url, navigation?.accountId]);
  useEffect(() => {
    if (!navigation) return;
    const sync = () => { void syncWebSpaceVisits(navigation.accountId); };
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    return () => { window.removeEventListener('focus', sync); window.removeEventListener('online', sync); };
  }, [navigation?.accountId]);
  const lit = useMemo(() => lightsFor(chrome, here), [chrome, here]);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const section = chrome.section !== null;
  // The workspace section's sidebar has no collapse control. The remembered
  // work-rail state still applies on account and system, and still applies
  // again when the reader leaves /workspace.
  const railShut = collapsed && chrome.section?.key !== 'workspace';
  /**
   * ⚠️ BOTH STRIPS ABOVE `.app-shell`, NULLISH-COALESCED IN ONE PLACE. A page
   * object restored from `history.state` after a deploy carries the PRE-deploy
   * `chrome` against this bundle, so a key added since is `undefined` rather
   * than null and a `!== null` guard waves it through — see `types.ts` on
   * `timezone`, and the note beside each strip below.
   */
  const confirmEmail = chrome.confirmEmail ?? null;
  const timezone = chrome.timezone ?? null;
  const invitations = chrome.invitations ?? null;
  /**
   * ⚠️ NULLISH-COALESCED FOR THE SAME REASON AS THE TWO ABOVE, AND WHAT IT
   * BUYS IS DIFFERENT. Those two decide whether a strip is drawn; this one
   * decides whether `window.TasksBlockRepeat.ask` is PUBLISHED at all —
   * `BlockRepeatDialogHost` withdraws it whenever `labels` is null, and
   * `web/menu/row.ts` feature-detects it at press time. On a page object
   * restored from `history.state` after a deploy, that is one missing `⋯` row
   * rather than a chrome that threw in render. See `types.ts` on `dialogs`.
   */
  const blockRepeatLabels = chrome.dialogs?.blockRepeat ?? null;
  /**
   * ⚠️ NULLISH-COALESCED FOR THE REASON ABOVE, AND WITH ONE MORE WINDOW OF ITS
   * OWN. `dialogs` itself is absent on a page object restored from
   * `history.state` after a deploy — but `search` can also be missing from a
   * `dialogs` that IS there, on any page object saved between round 4a (which
   * added `dialogs`) and round 4b-i (which added this key). Either way
   * `SearchOverlayHost` is handed null, draws nothing, and
   * `window.TasksSearchModal.open()` answers `false` — so the rail's Search
   * row navigates to `/search` and the `S` key does nothing, which is exactly
   * what a Blade page with no `#tasks-search-modal` on it used to do.
   */
  const searchDialog = chrome.dialogs?.search ?? null;
  /**
   * ⚠️ NULLISH-COALESCED FOR THE REASON ABOVE, AND ITS WINDOW IS THE SAME
   * SHAPE. `dialogs` is absent altogether on a page object restored from
   * `history.state` after a deploy, and `quickAdd` can also be missing from a
   * `dialogs` that IS there, on any page object saved between round 4a (which
   * added `dialogs`) and round 4b-ii (which added this key). Either way
   * `QuickAddHost` is handed null, draws nothing and
   * `window.TasksQuickAdd.open()` answers `false` — which is exactly what a
   * Blade page carrying no `#tasks-quick-add` used to do, because
   * `box.ts`'s `wire()` returned before assigning `.open` at all. On such a
   * page the app bar's ✚, the `q` key and Home's own button do nothing rather
   * than throwing, until the next real visit re-sends the words.
   */
  const quickAddDialog = chrome.dialogs?.quickAdd ?? null;

  /**
   * ⚠️ THE DIALOG IS THIS TREE'S, NOT A SECOND REACT ROOT'S. `pages/
   * settings-dialog.tsx` refuses to mount over a page carrying `script
   * [data-page]`, and the Blade layout refuses to include its partial when
   * `reactShell` is set — so on an Inertia page the island below is the only
   * settings dialog on the document, drawn inside the shell that is already
   * running. The condition is the Blade guard's own, in the same two words.
   */
  const dialog = !(chrome.section !== null && NO_DIALOG_SECTIONS.includes(chrome.section.key));

  useLayoutEffect(() => syncBodyClass(bodyClass ?? '', appShell === true, section), [bodyClass, appShell, section]);

  /**
   * ⚠️ CAPTURE PHASE, AND RE-INSTALLED WHEN THE TAB LIST CHANGES. `capture.ts`
   * must beat React's own click handler on the rail's account row — which is
   * a `<Link>` now that `/account/*` is in `Chrome::REACT` — so it binds to
   * `document` rather than to any node this tree owns. `settings.tabs` is a
   * fresh array on every visit (Inertia re-serialises the shared prop), so
   * the effect rebinds per visit; the listener is idempotent and the cleanup
   * removes exactly the one it added.
   *
   * ⚠️ AND NOT AT ALL ON A SYSTEM OR ACCOUNT PAGE, for the reason the dialog
   * is not drawn there: a claimed click with nothing to open is a link that
   * silently does nothing.
   */
  useEffect(() => {
    if (!dialog) return undefined;

    return installSettingsCapture(settings.tabs);
  }, [dialog, settings.tabs]);

  /**
   * ⚠️ A DIALOG LEFT OPEN ACROSS A SHELL TRANSITION MUST NOT REOPEN ITSELF.
   * `dialog` going false unmounts `<SettingsHost>` below, but the store it
   * reads (`../settings/open`) is module state that outlives the unmount on
   * its own — nothing closes it just because nothing is rendering it any
   * more. Reachable with no click at all: open the dialog on `/trash`, press
   * the browser Back button into `/system/*` (`chrome.section.key === 'system'`
   * puts `dialog` false), then Forward, or reach a page that keeps the dialog
   * again from the rail — it stands open over the page with no click having
   * asked for it.
   *
   * ⚠️ `restoreAppearance()` RUNS TOO, NOT ONLY `closeSettings()`. The
   * dialog's own close (`Dialog.tsx`'s `closeAndRestore`) always restores an
   * unsaved appearance preview before it closes the store, so a shell
   * transition that closes the dialog out from under the reader must keep
   * that same guarantee — otherwise a preview started, then abandoned by
   * navigating rather than by using the dialog's own close, outlives the
   * page exactly the way Account/Appearance.tsx's own docblock describes.
   */
  useEffect(() => {
    if (!dialog) {
      restoreAppearance();
      closeSettings();
    }
  }, [dialog]);

  /**
   * The first-run walkthrough, once. ⚠️ SETTLED AS THE READER LEAVES IT, NOT AS
   * IT IS DRAWN: a reload in its first seconds would otherwise lose it for good.
   *
   * ⚠️ THE PROP IS REWRITTEN IN HISTORY TOO: Back into this page from another
   * document restores the page object as it was sent, still saying `true`.
   * `tourOffered` covers one built before the claim landed.
   */
  const tourOwed = chrome.tour === true;
  useEffect(() => {
    whenTourEnds(tourOwed ? () => {
      tourOffered = true;
      void post('/preferences/tour', { surface: 'web' });
      router.replaceProp('chrome.tour', false);
    } : null);
  }, [tourOwed]);

  // Back into a section page takes the rail away from under an open walkthrough.
  useEffect(() => { if (section) endTour(); }, [section]);
  useEffect(() => {
    if (!tourOwed || tourOffered || document.querySelector(DIALOG_OVER_PAGE) !== null) return;

    tourOffered = true;
    startTour();
  }, [tourOwed, here.url]);

  const toggle = useCallback((): void => {
    setCollapsed((was) => {
      rememberCollapsed(!was);

      return !was;
    });
  }, []);

  return (
    /*
     * ⚠️ A FRAGMENT, AND THE BANNER IS OUTSIDE `.app-shell`. The React root is
     * `#app` (resources/js/pages/inertia.tsx), so these two become its
     * children: the account's banner runs the full width of the window, over
     * the rail as well as the content column, and the shell takes the height
     * left under it — `#app:has(> #confirm-email-banner)` in
     * `resources/css/app.css` is what makes that column. It used to sit inside
     * `.app-page` beside `Banner`, which put an ACCOUNT-wide message inside
     * one page's content column and under the bar.
     *
     * `resources/views/inertia.blade.php` draws the same pair in the same
     * order for the first paint, before this tree replaces it.
     */
    <>
      {/*
       * ⚠️ `?? null`, BECAUSE `!== null` NEVER CAUGHT THE SHAPE THAT ACTUALLY
       * ARRIVES. This guard was written for a server that sends `null`, and it
       * reads true for the `undefined` a page object older than this bundle
       * carries — `types.ts` on `timezone` says how one gets here. The strip
       * then drew with no banner at all and `banner.tone` threw in render.
       * Exactly the defect the strip below it was reviewed for, one prop
       * along; fixed here rather than filed.
       */}
      {confirmEmail !== null && (
        <>
          <ConfirmEmailBanner banner={confirmEmail} />

          {/*
           * ⚠️ THE STRIP AND THE DIALOG ARE ONE SURFACE IN TWO STATES, which
           * is why they are drawn together rather than beside `SettingsHost`
           * below. It renders nothing until the banner's own button writes
           * `confirmEmailStore`, and it portals to `document.body` from
           * there, so its position in this tree costs nothing and says what
           * opens it. The Blade half is its own island —
           * `resources/js/pages/confirm-email-dialog.tsx` — because the
           * banner is drawn on pages the settings island is not.
           */}
          <ConfirmEmailDialogHost dialog={confirmEmail.dialog} host="inertia" />
        </>
      )}

      {/*
       * ⚠️ A SECOND, INDEPENDENT STRIP IN THE SAME SLOT, AFTER THE EMAIL ONE
       * SO THE TWO STACK IN A SENSIBLE ORDER WHEN BOTH SHOW AT ONCE — an
       * account errand before a display preference. Unlike `ConfirmEmailBanner`
       * this one decides FOR ITSELF whether to draw anything at all (it reads
       * the device's own zone, which `chrome` cannot carry) and has no Blade
       * twin — see `TimezoneBanner.tsx`'s own docblock. `resources/css/app.css`'s
       * `:has()` rules for `#confirm-email-banner` are written to match either
       * strip, or both, so a work surface still gets exactly the leftover
       * height and a scrolling page still reserves exactly the right space.
       *
       * ⚠️ GUARDED LIKE THE STRIP ABOVE IT, AND THROUGH `?? null` RATHER THAN
       * A BARE `!== null`, BECAUSE THE SHAPE THAT ACTUALLY ARRIVES IS
       * `undefined`. A page object restored from `history.state` after a
       * deploy carries the PRE-deploy `chrome` against this bundle —
       * `types.ts` says why — and `timezone` is then missing rather than null.
       * Dereferenced, it took the whole shell down inside `TimezoneBanner`'s
       * effect; nullish-coalesced, the strip sits out one Back press.
       */}
      {timezone !== null && <TimezoneBanner timezone={timezone} />}

      {/* Invitations waiting for this reader, last in the slot — `?? null` for
          the stale-page-object reason above. `app.css` and `AppBar.tsx` name
          `#invitation-banner` beside the other two strips. */}
      {invitations !== null && <InvitationBanner invitations={invitations} />}

      <div className={railShut ? 'app-shell is-rail-collapsed' : 'app-shell'}>
        {chrome.section !== null ? (
          <SectionSidebar
            section={chrome.section}
            brand={chrome.brand}
            lit={lit}
            user={chrome.user}
            collapsed={railShut}
          />
        ) : (
          chrome.rail !== null && (
            <Rail
              rail={chrome.rail}
              brand={chrome.brand}
              lit={lit}
              collapsed={collapsed}
              user={chrome.user}
            />
          )
        )}

        {chrome.section === null && chrome.bottom !== null && (
          <BottomBar bottom={chrome.bottom} lens={chrome.rail?.lens ?? null} lit={lit} addable={quickAddDialog !== null} />
        )}

        <div className="app-shell-main">
          {chrome.section !== null && (
            // ⚠️ THE WAY OUT OF A SECTION, ON A PHONE. The sidebar's first row
            // is the back link and the sidebar is not drawn below 960px;
            // app-section.css shows this one row there and nowhere else.
            <a className="tasks-section-backbar" href={chrome.section.backHref}>
              <i className="fas fa-arrow-left" aria-hidden="true" />
              {chrome.section.backLabel}
            </a>
          )}

          <div className="app-page">
            <AppBar
              brand={chrome.brand}
              bar={chrome.bar}
              user={chrome.user}
              lit={lit}
              railToggle={
                chrome.section === null && chrome.rail !== null
                  ? { collapsed, collapse: chrome.rail.labels.collapse, expand: chrome.rail.labels.expand, onToggle: toggle }
                  : null
              }
            />

            {chrome.banner !== null && <Banner banner={chrome.banner} />}

            <div className="app-section">{children}</div>
          </div>

          {appShell !== true && <Footer footer={chrome.footer} />}
        </div>

        {/* Renders null until the store says a tab is open; portals to document.body. */}
        {dialog && <SettingsHost settings={settings} host="inertia" />}

        {/*
         * ⚠️ UNCONDITIONALLY, UNLIKE `SettingsHost` ABOVE — work surfaces page
         * 10 stage 2. `/system/*` and `/account/*` refuse the SETTINGS dialog
         * because a person's own settings make no sense inside either; no
         * Inertia route gates the task panel the same way, so it mounts on all
         * of them. `Shell` is the one tree Inertia keeps mounted across every
         * visit it handles itself (`resources/js/pages/inertia.tsx:37, 74-86`),
         * which is exactly why the panel's own store and its published
         * `window.TaskDrawer`/`TasksDrawer` API live here rather than in any
         * one screen — see `TaskPanelHost.tsx`'s own docblock.
         *
         * ⚠️ THIS USED TO CLAIM MORE: "there is no section of this product
         * where opening a task in a panel over the page is the wrong answer."
         * `task-drawer.js:864-868` disagreed, for the task's own page: a panel
         * repainted with another task there "would leave a URL that disagrees
         * with what is drawn", which is why the vanilla gated `.open`/`.close`
         * behind `!isPage` — false only where `#tasks-drawer` carried
         * `is-page`. Recorded, not resolved, because `.is-page` had been
         * unstamped since stage 1 (no Blade page still applied it, and the
         * task's own page is `Task.tsx`, React, using neither this partial nor
         * this panel) — so the vanilla itself had been publishing `open`/
         * `.close` unconditionally too, on every page that still rendered
         * `#tasks-drawer`, since before this panel existed. Both sides were
         * true at once: the claim above was wider than what the vanilla's own
         * comment argued for in principle, and narrower than what the
         * vanilla's own gate actually did in practice, right up to the day
         * round 5 deleted `task-drawer.js` outright (2026-09-18) and ended the
         * comparison for good. This paragraph changed no behaviour — it only
         * stopped asserting the wider claim as settled fact.
         */}
        {/* ⚠️ MOUNTED, 2026-09-08 — work-surfaces page 10 stage 2 is ON for
            this host. `inertia.blade.php` no longer includes
            `app.partials.task-drawer`, so there is no `#tasks-drawer` on an
            Inertia document and `task-drawer.js` early-returned at its own
            `if (!drawer) return`; this host publishes `window.TaskDrawer` /
            `window.TasksDrawer` itself instead (see `TaskPanelHost.tsx`'s own
            docblock), and `seams.ts`'s `openDrawer`/`closeDrawer` write to
            `taskPanelStore.ts` rather than calling the vanilla module.
            ⚠️ THE VANILLA DRAWER IS NOW DELETED, NOT MERELY RETIRED, WHICH
            THIS USED TO SAY OTHERWISE TWICE OVER. It first named three Blade
            pages as still including the partial themselves —
            `my-tasks.blade.php`, `space.blade.php`, `plan.blade.php` — and
            none of the three exists on disk any more: `my-tasks.blade.php`
            went with the `react_mine` flag (`config/tasks.php`'s own "Work
            surfaces" block, now empty and says so), and
            `space.blade.php`/`plan.blade.php` had already stopped being
            reached by any route before that. It then said `task-drawer.js`'s
            own `if (!drawer) return` was therefore unreachable everywhere in
            this product — `#tasks-drawer` was on no document this product
            served, so `.open`/`.close` were never assigned by it — and this
            host was the only implementation left standing; that was still a
            claim about a file sitting dormant on disk. Round 5 deleted
            `resources/js/app/task-drawer.js` outright (2026-09-18), so there
            is no file left to reinstate — reviving it means `git show
            7347e24c:resources/js/app/task-drawer.js`, the last commit in
            which it stands, not un-deleting a dormant one. Reasoning kept
            rather than deleted, as the record of why this host is mounted
            unconditionally. */}
        <TaskPanelHost />
        <PlanWithAiHost />
        <BugReportHost />
        {/* Beside the rail it points at, so on no section page. */}
        {!section && chrome.rail !== null && <TourHost />}
        {/* ⚠️ EXACTLY ONCE, LIKE EVERY OTHER HOST ON THIS LIST — see
            `ConfirmDialogHost.tsx`'s own docblock: two mounted at once would
            each mark the other's backdrop `inert` the moment either opened,
            the defect this product has already shipped on a different
            dialog. Phase 8: React now owns the product's yes/no dialog; four
            other modules keep answering through the `window.TasksConfirm`
            shim — published by `confirmStore.ts` itself now, at import time,
            not by this host (see that file's own docblock). `web/planWithAi.ts`
            used to as well, until round 6 deleted it (2026-09-18);
            `task-drawer.js` used to as well, until round 5 deleted
            the file (2026-09-18). */}
        <ConfirmDialogHost />
        {/* ⚠️ EXACTLY ONCE, THE SAME RULE — Phase 8 seam #2: React now owns
            the product's own flash. `web/menu/row.ts`, `note-postit.js`,
            `web/noteMenu.ts` and `web/taskUndo.ts` keep answering through the
            `window.TasksFlash` shim, published by `flashStore.ts` itself at
            import time, not by this host (see that file's own docblock). */}
        <FlashHost />

        {/* ⚠️ THE FOUR BELOW LANDED TOGETHER, 2026-09-17 — phase 8 part 2b
            round 4a, and MOUNTING THEM AND DELETING THEIR BLADE HAD TO BE ONE
            CHANGE. Each of the four partials `resources/views/inertia.blade.php`
            used to include shipped its own driver beside its own markup, and
            each driver assigned the same `window.Tasks*` name these hosts'
            stores assign at import time. Mounted while the includes stood,
            `prompt-dialog.js` and `promptStore.ts` would both have written
            `window.TasksPrompt` and the winner would have been whichever
            deferred module the document happened to run last; `event-detail.js`
            and `EventDetailDialogHost` would each have bound a `document`
            listener over the identical chip selector, so one press opened two
            panels. The includes went in the same edit that added these lines.

            ⚠️ AND NOT MOUNTING THEM WAS ALREADY A LIVE DEFECT, WHICH IS THE
            OTHER HALF OF THE SAME ARGUMENT. `web/app/mine/useMineSections.ts`
            had already been re-pointed off `window.TasksPrompt` onto
            `promptStore.ts`'s own `askPrompt`, and `askPrompt` falls back to
            the browser's `window.prompt()` while nothing is subscribed — so
            with no host on the page, "Add section" on `/mine` opened the
            browser's grey box instead of the product's dialog. A re-pointed
            seam's own fallback becomes the live path in the interim; the flip
            is what ends it. */}

        {/* Six places ask the reader to TYPE something — a space, a team, a
            rename, a section, a comment, a link the clipboard would not take.
            `promptStore.ts` publishes `window.TasksPrompt` at import time for
            the vanilla callers that still read it; this host is what makes
            `askPrompt` open the product's dialog rather than fall back. */}
        <PromptDialogHost />

        {/* "This task is going. What about the sub-tasks under it?" — the one
            question `confirm()` cannot ask, because it has two destructive
            answers and they cost different things. `web/menu/row.ts`'s own
            `askAboutDelete()` reaches it through the `window.TasksDeleteDialog`
            shim `deleteDialogStore.ts` publishes; `task-drawer.js`'s ⌫ chord
            used to as well, until round 5 deleted the file (2026-09-18). The
            React task panel still draws its own confirmation for the TASK;
            this is the SUB-TASK row's. */}
        <DeleteDialogHost />

        {/* A Google event's chip is drawn on the month, the week, the day
            agenda's all-day band, the cross-space calendar and the undated
            pile, and the `⋯` panel that also opens it is `web/menu/row.ts`'s —
            so this is on every page rather than on the calendar screens, the
            include's own reason. `eventDetailStore.ts` publishes the write
            half of `window.TasksEventDetail` at import time and this host
            assigns `open` for as long as it is mounted; the menu's "Open the
            meeting" row is gated on exactly that. */}
        <EventDetailDialogHost />

        {/* ⚠️ THE ONE HOST ON THIS LIST THAT TAKES A PROP, AND `null` IS A
            REAL ANSWER RATHER THAN A MISSING ONE. Four of the nine words this
            editor is drawn with are ROOT-only lang keys the browser
            translator cannot reach at all, so they arrive from
            `App\Services\BlockRepeatChrome` through `chrome.dialogs` — see
            that class's own docblock. With `labels` null — which here means a
            page object restored from `history.state` that predates this
            bundle, NOT a guest screen (a guest screen is
            `pages/inertia-auth.tsx`, which mounts no shell at all) — the host
            WITHDRAWS `window.TasksBlockRepeat.ask`, and
            `web/menu/row.ts`'s `!!(win.TasksBlockRepeat && win.TasksBlockRepeat
            .ask)` draws no editor row — which is precisely what a Blade page
            with no `#tasks-block-repeat-modal` in it used to do. Defaulting
            the nine to empty strings would offer a signed-out reader an
            editor drawn with nothing. */}
        <BlockRepeatDialogHost labels={blockRepeatLabels} />

        {/* ⚠️ EXACTLY ONCE, AND MOUNTING IT WAS THE OTHER HALF OF DELETING
            `app.partials.search-modal` — round 4b-i, 2026-09-17. The partial's
            driver and `searchOverlayStore.ts` both assign
            `window.TasksSearchModal` bare, so with the include still standing
            the winner would have been whichever deferred module the document
            ran last: the same defect round 4a shipped against on four other
            dialogs, and the reason those four landed in one change too.

            ⚠️ AND IT TAKES A PROP FOR `BlockRepeatDialogHost`'s OWN REASON,
            only more so: twenty of this box's twenty-four words are ROOT-level
            lang keys `PijuT` renders as themselves, so they arrive from
            `App\Services\SearchChrome` through `chrome.dialogs` rather than
            from a `t()` call that would print the key on the idle hint in
            every locale. See that class's own docblock. */}
        <SearchOverlayHost search={searchDialog} />

        {/* ⚠️ EXACTLY ONCE, AND MOUNTING IT WAS THE OTHER HALF OF DELETING
            `app.partials.quick-add` AND `web/quickAdd/box.ts` — round 4b-ii,
            2026-09-18. That module's `wire()` and `quickAddStore.ts`'s
            `publishQuickAdd()` both assign `window.TasksQuickAdd` bare, so with
            the include still standing the winner would have been whichever
            deferred module the document ran last: round 4a's own defect, and
            round 4b-i's reason for landing the search overlay the same way.
            The global is published from `QuickAddHost.tsx`'s MODULE scope, so
            the import above is what puts it on the document — which is why
            there is no version of this commit that mounts without deleting.

            ⚠️ AND THE PROP CARRIES THE BLADE'S SECTION GUARD, WHICH IS WHY IT
            IS `section ? null : …` AND NOT PLAIN `quickAddDialog`.
            `inertia.blade.php` gated its `@include` behind
            `@if (empty($inertiaSection ?? ''))` — the guard the deleted
            `app/layouts/admin.blade.php` carried before it — because quick
            add is a window over WORK and `/workspace`, `/system` and
            `/account` are an errand away from the work. `$inertiaSection` and
            `chrome.section` are the same fact: both are
            `TasksNavigation::sectionFor()` of the request path
            (`inertia.blade.php:95`, `Chrome.php:361`). The tombstone the
            `@include` left behind says the same thing from the other side.
            Handed null the host
            draws nothing and `openQuickAdd()` answers `false` off its own
            `available` flag, so the `q` key does nothing — which is exactly
            what a section page did when it carried no `#tasks-quick-add` and
            that `wire()` returned before assigning `.open`. Dropping the
            guard would put the composer on `/account` for the first time, as a
            side effect of a move.

            ⚠️ AND IT TAKES A PROP FOR `BlockRepeatDialogHost`'s AND
            `SearchOverlayHost`'s OWN REASON, plus one that is quick add's
            alone: 26 of the box's 73 words are ROOT-level lang keys `PijuT`
            renders as themselves, and `quickWords` — the seventeen sigil
            spellings the parser matches against — had no writer left at all
            once the partial's closing `<script>` went. See
            `App\Services\QuickAddChrome`'s own docblock. */}
        <QuickAddHost quickAdd={section ? null : quickAddDialog} />
      </div>
    </>
  );
}
