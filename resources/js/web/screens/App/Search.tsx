import type { NavigationSpace } from '@piju/core/view/spaceNavigation';
import { SpaceRows } from '@piju/ui/components/app/SpaceNavigation';
import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
import { locale as navigationLocale } from '../../../lang/store.js';
/**
 * Search — the container half. `SearchView` (Tier A, page 6b) draws the three
 * bodies — the prompt, the empty state, the grouped task tables and the note
 * and file lists; `SearchToolbar` and `SearchFilters` (Tier B, page 6c) draw
 * the field, its ✕, the three kind pills and the shared filter panel.
 * `App\Services\SearchScreen::for()` already built every sentence, count, date,
 * glyph and href this screen draws — see `<SCRATCH>/search-props-contract.md` —
 * so this file moves no data of its own. What is left is exactly the four
 * things a Tier A view cannot own: Inertia, the app bar, the **task drawer**,
 * and the one thing on this page that reacts to somebody else's write.
 *
 * ⚠️ THIS SCREEN WRITES NOTHING. Every act on a result belongs to the surface
 * that owns it: a task row opens the drawer, and the drawer writes; a note row
 * navigates; a file row downloads. There is no `useForm`, no `post`, no
 * `fetch` — `WorkSurfacesWriteWithFetchTest` stays green with no new entry, and
 * the dynamic `import()` behind `openDrawer` is neither a write nor a fetch.
 *
 * ⚠️ THE DRAWER IS FETCHED ON THE FIRST PRESS, NOT ON MOUNT. `Focus.tsx` and
 * `Files.tsx` load their one extra module (`web/cheer/`, `web/filePreview.ts`)
 * unconditionally in a mount effect, which is right for a module that costs a
 * few kB. The drawer's ecosystem is ~180 kB raw / 50 kB gzip of
 * `task-drawer` chunk plus `rich-editor`, and today **no Inertia page pays a
 * byte of either**. Paying it on every visit to `/search` — most of which never
 * open a row — would be the largest single regression this port could ship, so
 * `openDrawer()` (`web/seams.ts`) still calls `loadDrawer()` (`web/drawer.ts`)
 * only on the press, never in a mount effect.
 *
 * ⚠️ IT NO LONGER **AWAITS** THAT CALL, as of work-surfaces page 10 stage 2 —
 * this paragraph used to say it did, and that stopped being true the moment
 * `openDrawer` was repointed at `TaskPanelHost`'s panel instead of the vanilla
 * `TasksDrawer`. The panel this screen opens never touches `TasksDrawer`, so
 * there is nothing left here for an await to protect against a race with; the
 * call survives only as a warm-up for `filePreview()`'s benefit (a global only
 * `loadDrawer()`'s chunk puts on the document — see `seams.ts`'s own
 * `openDrawer` docblock for the full reasoning). The regression this
 * paragraph guards against — paying ~180 kB on every visit — is unaffected
 * either way: the fetch still happens only on the press, awaited or not.
 *
 * ⚠️ AND THE PANEL IS SHUT FROM A **LAYOUT** EFFECT'S CLEANUP.
 * `task-drawer.js` had no navigation awareness at all — `popstate`,
 * `pushState`, `history.` and `inertia` appeared nowhere in its 15,563 lines,
 * because before Inertia every navigation destroyed it — so a reader who
 * opened a task there and followed a `<Link>` to `/stats` would have kept a
 * fully interactive panel floating over a page they had left; round 5 deleted
 * the file outright (2026-09-18). A *passive* cleanup would not do here
 * either: a leaving page's passive cleanup runs AFTER the arriving page's
 * layout effects, so the panel would sit over the next screen for a frame.
 * This repository has already paid for that once, with `document.title`.
 *
 * ⚠️ THE ROW'S MARKUP CONTRACT IS `TaskRow`'s, NOT THIS FILE'S, and it is what
 * lets the product's real 5,870-line row menu work on a React row for free:
 * the row node carries `data-task-id` (plus `data-task-type` and
 * `data-can-edit`) and **no CSS class**, so `task-drawer.js`'s class-anchored
 * `OPENERS` could never have matched it, even before round 5 deleted the file
 * outright (2026-09-18) — the React press handler is the only opener and
 * there is no double-open to guard against — while `web/menu/row.ts`'s
 * `menuTargetOf()`, which walks up from a `data-row-menu-for` button looking
 * for `[data-task-id]`, matches exactly. `web/menu/row.ts` and
 * `web/noteMenu.ts` are already on every Inertia document
 * (`app-layouts-admin-2.js:22`, `app-layouts-admin-3.js:27`), so neither is
 * imported here and neither is in the drawer's loader. See the props contract
 * §5.5.
 *
 * ⚠️ NO `useLive`, NO `watch()`, AND NO EDIT TO `live.js`. Nothing on this page
 * re-renders from a live message: `live.js`'s `refresh()` is a no-op without
 * one of four ROOTS (`.tasks-calendar`, `#tasks-board`, `#tasks-list`,
 * `.tasks-gantt`) and this screen draws none of them. The socket exists here to
 * feed the DRAWER's quiet re-pull, which is why the boot ships in
 * `inertia.blade.php` and the hook does not ship at all — it is page 8's, where
 * a live message actually moves a row between cards. Props contract §6.
 *
 * ⚠️ WHAT DOES REACT TO A WRITE IS ONE LISTENER, AND IT ASKS THE SERVER RATHER
 * THAN PATCHING THE DOM. `TaskPanelHost.load()` dispatches `tasks:task-updated`
 * on every landed write now (`TaskPanelHost.tsx:1208`; see that file's own
 * docblock) — `task-drawer.js:5662` did the same, on every drawer write when
 * it had a view behind it, until round 5 deleted the file (2026-09-18) — so a
 * rename, a completion, a reopen, a due-date change and a deletion all arrive
 * as one event carrying the task's id. The vanilla write-back layer that
 * would otherwise have patched the row was deliberately blind to a React row
 * (§5.5), except `markGone()`, whose `is-gone` class was compound-scoped and
 * drew nothing — moot now that layer is gone too. Re-asking the server for
 * the result lists is strictly more than a patch would have been, and it is
 * the only shape that keeps React the owner of its own DOM.
 */

import { router } from '@inertiajs/react';
import React, { useEffect, useLayoutEffect, useRef } from 'react';

import { SearchView, type SearchProps, type TaskRowTask } from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { SearchFilters } from '../../app/SearchFilters';
import { SearchKindPills, SearchToolbar } from '../../app/SearchToolbar';
import type { AppScreenProps } from '../../app/types';
import { closeDrawer, openDrawer, openNoteMenu, openRowMenu } from '../../seams';
import { loadRowCursor } from '../../rowCursor';
import { useFlash } from '../../system/useFlash';

interface Props extends AppScreenProps, SearchProps {}

/**
 * How long the page waits after the FIRST `tasks:task-updated` before re-asking
 * for the results.
 *
 * ⚠️ 120 ms, AND IT IS NOT A GUESS — IT IS `home-live.js:73`'s OWN NUMBER. The
 * props contract proposed ~250 ms and said so; but the product already answers
 * this exact question, for this exact event, raised by this exact writer: the
 * front page's `askAgain()` coalesces `tasks:task-updated` (plus
 * `tasks:date-changed` and quick add's own) into one `TasksViewRefresh.refresh()`
 * on a 120 ms window. Two screens re-asking the server after the same drawer
 * write should not settle at different speeds, and the shipped number is the
 * measured one.
 *
 * ⚠️ AND IT IS A FIRST-EVENT-WINS WINDOW, NOT A TRAILING DEBOUNCE — also
 * `home-live.js`'s shape (`if (pending !== null) return;`), and the difference
 * is visible. A trailing debounce pushes the re-ask back on every further
 * event, so a reader making a second edit inside the window delays the answer
 * to BOTH; a first-wins window bounds the wait at 120 ms no matter how many
 * events a single write raises, and nothing is lost by firing early, because
 * what lands is a fresh ask for the whole answer and every write that raised an
 * event was already saved before it did.
 */
const REASK_AFTER_MS = 120;

/**
 * What the re-ask actually asks for: the four lists, the facts drawn from them,
 * and the three-way body branch — never `chrome`, never `settings`, never the
 * filter vocabulary, none of which a task rename can change.
 *
 * ⚠️ `router.visit`, NEVER `router.reload`. `reload()` forces `async: true`,
 * is uninterruptible, and its `shouldSetPage()` ignores the query string —
 * which on a page whose entire state IS the query is exactly wrong. The
 * repository's own note records this and page 5's contract pinned the shape.
 */
const REASK_ONLY = ['tasks', 'taskGroups', 'notes', 'files', 'chips', 'truncated', 'kindPills', 'state', 'empty'];

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

/**
 * The server's own flattened "everything this query already carries", as the
 * bag Inertia serialises.
 *
 * ⚠️ TWO CALLERS, ONE SHAPE, AND THEY ARE NOT THE SAME LIST. `search.hidden`
 * is every filter a typed word must not drop; `filters.apply.hidden` is
 * everything a filter change must not drop, `q` included. Both are built by
 * `SearchScreen`, neither is derived here, and the only reason this helper
 * exists is that an array of `{name, value}` is what a `<form>`'s hidden
 * inputs are and an object is what `data` takes.
 */
function kept(fields: Array<{ name: string; value: string }>): Record<string, string> {
  const bag: Record<string, string> = {};

  for (const field of fields) {
    bag[field.name] = field.value;
  }

  return bag;
}

export default function Search(props: Props): React.ReactElement {
  // ⚠️ THE REST IS EXACTLY `SearchProps`, WHICH IS WHY IT IS SPREAD RATHER
  // THAN REASSEMBLED. `SearchViewProps` takes the whole answer as one object
  // (contract §4.5) and listing its thirteen fields here a second time would
  // be a second place for a renamed prop to be forgotten. `Props` is
  // `AppScreenProps & SearchProps`, so removing the five framework fields
  // leaves the view's own — checked by the compiler, not by eye.
  const { title, url, flash, appShell, bodyClass, ...screen } = props;
  const { tasks } = screen;
  const spaceHits = (props as Props & { spaces?: NavigationSpace[] }).spaces ?? [];

  // See `Files.tsx`/`Spaces.tsx`: these ride through the props object
  // untouched — `inertia.blade.php` and `Shell.tsx` read them, no container
  // does.
  void appShell;
  void bodyClass;

  // ⚠️ `null`, NOT `'search'`. Naming nothing lets `chrome/lights.ts`'s path
  // rule light the rail's own pin from `url` — the same call `/spaces` makes,
  // and `/search` is a rail row exactly as it is.
  useChrome(url, title, null);
  useFlash(flash);

  // ⚠️ THE KEYBOARD ROW CURSOR (↑/↓/ENTER), FETCHED ON MOUNT. Page 6 shipped
  // without it: `web/drawer.ts` left `web/cursor/row.ts` out of its loader on the
  // theory that it "binds `[data-task-id]` over markup React now owns", which
  // was true of the module's OLD, class-anchored `ROWS` and became false the
  // moment `web/cursor/row.ts` learned the opt-in `[data-task-row]` mark
  // `web/menu/row.ts`'s `MENU_TARGETS` already uses. `loadRowCursor()` mirrors
  // `openDrawer()`'s shape (`web/rowCursor.ts`, a memoised dynamic `import()`)
  // but runs on mount rather than on a press: the cursor has to be live before
  // the first arrow key, not after it. Neither a write nor a `fetch` —
  // `WorkSurfacesWriteWithFetchTest` sees no new entry.
  useEffect(() => {
    void loadRowCursor();
  }, []);

  /**
   * Which task ids are on the page, read by the listener below through a ref.
   *
   * ⚠️ A REF, SO THE LISTENER IS BOUND ONCE. Re-binding it whenever `tasks`
   * changes would be harmless on its own, but the debounce's timer lives
   * across exactly those changes — a re-ask lands, the props change, and a
   * second event arriving in that window must extend the SAME timer rather
   * than find a listener that has just been replaced. Written from an effect
   * declared BEFORE that listener's, so it is filled on mount first and
   * re-filled on every visit that answers with different rows.
   */
  const onScreen = useRef<Set<number>>(new Set());

  useEffect(() => {
    onScreen.current = new Set(tasks.map((task) => task.id));
  }, [tasks]);

  const reask = useRef<number | null>(null);

  useEffect(() => {
    function changed(event: Event): void {
      const id = Number((event as CustomEvent).detail?.id);

      // ⚠️ AN ID NOT ON THIS PAGE IS NOTHING TO RE-ASK FOR. The drawer opens
      // from other surfaces in the same document — the quick-add dialog makes
      // a task and asks for the panel over whatever screen the reader is on —
      // and a search whose answer cannot contain that task would be re-fetched
      // for nothing. A deletion still lands: the row is on the page when the
      // event fires, and it is the ANSWER that stops containing it.
      if (!Number.isFinite(id) || !onScreen.current.has(id)) {
        return;
      }

      // Already asked for, inside the window. See `REASK_AFTER_MS`.
      if (reask.current !== null) {
        return;
      }

      reask.current = window.setTimeout(() => {
        reask.current = null;

        router.visit(window.location.href, {
          only: REASK_ONLY,
          preserveState: true,
          preserveScroll: true,
          preserveUrl: true,
        });
      }, REASK_AFTER_MS);
    }

    document.addEventListener('tasks:task-updated', changed);

    return () => {
      document.removeEventListener('tasks:task-updated', changed);

      if (reask.current !== null) {
        window.clearTimeout(reask.current);
        reask.current = null;
      }
    };
  }, []);

  // See this file's own docblock — a LAYOUT effect's cleanup, because a
  // passive one runs after the next screen's layout effects.
  useLayoutEffect(() => () => closeDrawer(), []);

  /** A React destination — a kind pill, the ✕, a filter change, the search submit. */
  const visit = (href: string): void => {
    router.visit(href, { preserveState: true, preserveScroll: true });
  };

  /**
   * A Blade destination — the "…or search the bin" hint, and only that. The
   * note and file rows used to come through here too; they are their own
   * anchors now (see the `SearchView` call below).
   *
   * ⚠️ THE BIN IS A FULL DOCUMENT LOAD, AND THAT IS PARITY. `/trash` is
   * Blade, and `search.blade.php`'s own hint was a plain `<a href>` — a full
   * load then, a full load now. It is not a regression to chase.
   *
   * ⚠️ NEVER `router.visit()` FOR ONE OF THESE, and page 5 shipped the bug
   * that proves it: `@inertiajs/core@3.7.0` answers a plain 200 with no
   * `X-Inertia` header by opening `#inertia-error-dialog` — the destination
   * rendered inside a sandboxed iframe over the page the reader was on —
   * because the full-page fallback needs 409 + `X-Inertia-Location`.
   */
  const leave = (href: string): void => {
    window.location.assign(href);
  };

  /**
   * A task row press.
   *
   * ⚠️ ONE OPEN PER PRESS, AND THE ROW HAS ONLY ONE OPENER. `task-drawer.js`'s
   * delegated `OPENERS` listener matched `.tasks-card, .tasks-row,
   * .tasks-calendar-item[data-task-id]` — all classes, and a Tier A row has
   * none, because `@piju/ui` exposes no `className` at all — so it could never
   * have matched this row, even before round 5 deleted the file outright
   * (2026-09-18). This handler is the only thing that opens the panel and
   * there is no double-open to guard against.
   */
  const onOpenTask = (task: TaskRowTask): void => {
    void openDrawer(task.id);
  };

  /**
   * A row's ⋯ — the second half of the inverted bridge, and the half that has
   * to touch the document.
   *
   * ⚠️ THE ROW HANDS UP AN ID AND NOTHING ELSE, ON PURPOSE. A Tier A row may
   * not measure a DOM node (`TierAStaysPortableTest` refuses the word
   * `HTMLElement` under `ui/`), and both vanilla menus want an element plus a
   * point — `web/menu/row.ts` and `web/noteMenu.ts:1031` each open at the ⋯'s
   * own `getBoundingClientRect()`, `left` and `bottom + 4`. So the measuring
   * lives here, where a container is allowed to know there is a document, and
   * the numbers are the modules' own rather than a second opinion about where
   * a menu belongs.
   *
   * ⚠️ AND THE HANDLES ARE THE ONES THE MODULES ALREADY LOOK FOR.
   * `web/menu/row.ts`'s `menuTargetOf()` reads `data-row-menu-for` off the button
   * and resolves `[data-task-id="{id}"]` around it; `web/noteMenu.ts`'s own
   * keyboard path reads `[data-note-menu-open]` and `closest('[data-note-row]')`.
   * `TaskRow`/`NoteRow` emit exactly those attributes, so this reproduces the
   * modules' own resolution instead of inventing a selector.
   */
  const onTaskMenu = (id: number): void => {
    const button = document.querySelector(`[data-row-menu][data-row-menu-for="${id}"]`);
    const row = button?.closest('[data-task-id]') ?? null;

    if (button === null || row === null) {
      return;
    }

    const box = button.getBoundingClientRect();

    openRowMenu(row, { x: box.left, y: box.bottom + 4 });
  };

  const onNoteMenu = (id: number): void => {
    const row = document.querySelector(`[data-note-row="${id}"]`);
    const dots = row?.querySelector('[data-note-menu-open]') ?? null;

    if (row === null || dots === null) {
      return;
    }

    const box = dots.getBoundingClientRect();

    openNoteMenu(row, box.left, box.bottom + 4);
  };

  /**
   * The search field's own submit — Enter, or the Search button.
   *
   * ⚠️ THE BROWSER COMPOSES NO URL, exactly as it composes none for a filter
   * change. `action` is the server's `/search` and `hidden` is every other
   * filter the query already carries, flattened by `SearchScreen` precisely so
   * that typing a word cannot widen the page on the way to narrowing it —
   * `search.blade.php:110-114` did the same thing with `<input type="hidden">`
   * per kept parameter, which is what a `<form method="get">` submits. Inertia
   * serialises `data` into the query itself, so this is that submission and
   * not a route named in the browser.
   */
  const onSearch = (value: string): void => {
    router.visit(screen.search.action, {
      data: { ...kept(screen.search.hidden), q: value },
      preserveState: true,
      preserveScroll: true,
    });
  };

  /**
   * Apply one filter change — §8.2's single `apply` bag, rather than an href
   * per option.
   *
   * ⚠️ THE BROWSER COMPOSES NO URL HERE. `action` is the server's own
   * `/search` and Inertia serialises `data` into the query itself, so nothing
   * under `resources/js/` builds a query string and no route is named in the
   * browser — what this assembles is a form submission, which is exactly what
   * `filters.blade.php`'s `<form method="get">` already made the browser
   * assemble. The alternative — an href per option, as `ActivityFilters` has —
   * is right for three selects and ~30 options and wrong for eleven dimensions
   * and ~200, where it is ~10 kB of near-duplicate query strings on the
   * heaviest page of the six.
   */
  const onApplyFilters = (changed: Record<string, string>): void => {
    router.visit(screen.filters.apply.action, {
      data: { ...kept(screen.filters.apply.hidden), ...changed },
      preserveState: true,
      preserveScroll: true,
    });
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={<Chips chips={screen.chips} />}
      />

      <div className="tasks-shell tasks-shell--page" data-testid="search-surface">
        {/*
          ⚠️ `--search`, THE MODIFIER `search.blade.php` DREW. `.tasks-filters`
          bare is a COLUMN — right inside the filter panel's 380px drop, and on
          a full-width page it stretched every child to the column: the submit
          button came out 1127px wide, a solid indigo bar across the screen.
          Here the toolbar is one row.
        */}
        <div className="tasks-toolbar tasks-toolbar--search" data-testid="search-toolbar">
          <SearchToolbar search={screen.search} labels={screen.labels} onSearch={onSearch} onVisit={visit} />

          <SearchFilters filters={screen.filters} onVisit={visit} onApply={onApplyFilters} />

          {/*
            The line the panels open under — `.tasks-toolbar-break` in
            tasks.css. Every toolbar in the product carries one; a page without
            it opens its panels beside the button that asked for them.
          */}
          <span className="tasks-toolbar-break" aria-hidden="true" />
        </div>

        {/*
          ⚠️ THE KIND PILLS ARE A SIBLING OF THE TOOLBAR, NOT A CHILD OF IT —
          `search.blade.php` closes `.tasks-toolbar` at `:171` and draws
          `.tasks-search-pills--page` at `:187-227`, outside. The first port
          had `SearchToolbar` return the row as a fragment sibling of its
          `<form>` and this container put the whole component INSIDE
          `.tasks-toolbar--search`, which made the pill row an ordinary flex
          item of a `flex-wrap: wrap; justify-content: flex-end` box with no
          `order` — i.e. `0`, the same slot as the form and ahead of both the
          filter button (`order: 4`) and the rule (`order: 10`). Measured
          against `measure6-blade.json` at 1280: Blade drew the row full width
          (`w 966.8`) on its own line under the rule (`top 130.4`); the
          fragment drew it right-aligned on the toolbar's first line at ~200px.
          A second `.tasks-toolbar-break` cannot fix that — the break is
          `order: 10` and the pills are `order: 0` — so the row has to leave
          the toolbar, which is what this is. `.tasks-toolbar`'s own
          `margin: 0 0 1rem` is the 17px gap Blade measured.

          ⚠️ AND THE ROW IS GATED HERE, NOT IN `SearchKindPills`. `kindPills`
          is always all three on the wire, whatever `state` is; Blade draws the
          row only under `@if ($filters->search !== null)` — three pills over a
          page nobody has typed into are three controls that narrow nothing.
          That gate is one reading of the server's own `state`, and the
          component asking `search.value === ''` instead would be a second copy
          of it.
        */}
        <SearchKindPills
          pills={screen.state === 'prompt' ? null : screen.kindPills}
          label={screen.labels.kindsGroup}
          onVisit={visit}
        />

        {/*
          ⚠️ `.tasks-pane`, WHICH IS WHERE THE GUTTER AND THE SCROLL LIVE UNDER
          THE NEW SHELL. `body.app .tasks-shell--page` zeroes its own padding
          and hands it to `.tasks-pane`, which is also the scroll container —
          page 5 shipped a screen without one and it took a browser pass to
          find. `search.blade.php` had no pane because it predates that shell,
          so this is a correction rather than a restoration, the same one
          `Files.tsx`, `Spaces.tsx` and `Activity.tsx` all make for this page
          shape.
        */}
        <div className="tasks-pane tasks-pane--stack">
          {/*
            ⚠️ NO `onOpenRow`. A note row and a file row are real `<a href>`s
            (`Pressable href`, `ui/app/NoteRow.tsx`), and react-native-web
            never `preventDefault()`s that anchor: pairing it with an
            `onPress` that ALSO navigated ran both. A file downloaded twice —
            `invoice.pdf` and `invoice (1).pdf`, two audit rows — and a
            ⌘-click opened the new tab AND took the tab the reader was on to
            the same place. `href` alone already gives navigation, download,
            ⌘-click and "copy link address", so the callback half is gone
            rather than guarded.
          */}
          {spaceHits.length > 0 && <SpaceRows icon={glyph => <i className={glyph} aria-hidden="true" />} spaces={spaceHits} labels={spaceNavigationLabels(navigationLocale())} onOpen={space => { if (space.href) visit(space.href); }} />}
          <SearchView
            props={spaceHits.length > 0 ? { ...screen, state: 'results', empty: null } : screen}
            icon={icon}
            onOpenTask={onOpenTask}
            onTaskMenu={onTaskMenu}
            onNoteMenu={onNoteMenu}
            onVisit={visit}
            onLeave={leave}
            testID="search-view"
          />
        </div>
      </div>
    </>
  );
}

/**
 * The app bar's chip row: four finished sentences, some of them null, joined
 * with the bar's own `·`.
 *
 * ⚠️ THIS IS THE ONE THING ON THE PAGE THE BROWSER COMPOSES, AND IT IS
 * PUNCTUATION. Every chip arrives said or null — `trans_choice('app.result_count', …)`
 * and its two siblings, `__('app.results_capped', ['limit' => 100])` — and the
 * rules about WHICH of them to say (a zero is worth saying once the reader
 * narrowed on purpose; "No tasks" must never appear over a page of notes) are
 * the server's, already applied. Blade drew exactly this with `@if` and a
 * literal `<span class="dot">`.
 *
 * ⚠️ AND THE CAP IS `<strong>`, as it was: a silently truncated list reads as
 * "that is everything", which is the one thing a search must not claim when it
 * is not true.
 *
 * ⚠️ PLAIN DOM, AND `ui/app`'s `SearchChips` IS DELIBERATELY NOT USED HERE —
 * REPORTED, NOT DECIDED ALONE. Page 6b exports a Tier A `SearchChips` with the
 * same `search-chip-{key}` testIDs, and one of the two should go. This one is
 * kept because the app bar is CHROME, not the screen: `.app-bar-chips` is a CSS
 * flex row with its own `gap`, and `.app-bar-chips .dot` is a real styled
 * element in `app-chrome.css` (it even has rules that hide a `.dot` next to a
 * hidden chip). Every crossed screen before this one hands `AppBarPage` plain
 * DOM for exactly that reason, and a react-native-web `View` — `flex-shrink: 0`
 * by default, drawing its own literal `·` at a hard-coded size — is the island
 * shape this repository has already been bitten by inside a CSS flex box.
 * `SearchView` does not render `SearchChips` itself, so nothing is drawn twice
 * either way.
 */
function Chips({ chips }: { chips: SearchProps['chips'] }): React.ReactElement {
  // ⚠️ THE ORDER IS BLADE'S, and `capped` is last because it is the only one
  // that is not a count. `prompt` and the three counts are mutually exclusive
  // in practice — the server sends `prompt` only where no term has been typed,
  // and the counts only where one has — but the join does not need to know
  // that, and a filter over a fixed order is one rule instead of two.
  const said = (['prompt', 'task', 'note', 'file'] as const)
    .map((key) => [key, chips[key]] as const)
    .filter((pair): pair is readonly [typeof pair[0], string] => pair[1] !== null);

  return (
    <>
      {said.map(([key, chip], index) => (
        <React.Fragment key={key}>
          {index > 0 && <span className="dot" />}
          <span data-testid={`search-chip-${key}`}>{chip}</span>
        </React.Fragment>
      ))}

      {chips.capped !== null && (
        <>
          {said.length > 0 && <span className="dot" />}
          <strong data-testid="search-chip-capped">{chips.capped}</strong>
        </>
      )}
    </>
  );
}
