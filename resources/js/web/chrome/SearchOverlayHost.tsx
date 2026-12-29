/**
 * The overlay around `SearchOverlay` — the portal, the fixed backdrop,
 * `role="dialog"` + `aria-modal`, the focus trap, Escape, the backdrop press,
 * the body scroll lock, the `inert` sweep, the caret's own journey between
 * the term and a picker's field, the navigation to the advanced page, the two
 * vanilla row menus a result's ⋯ opens, and the three `t()` calls composed per
 * row after an answer. `BlockRepeatDialogHost.tsx` is the template for the
 * overlay mechanics and for taking a dialog's words from a server prop; this
 * docblock states only where the search overlay's shape differs.
 *
 * ⚠️ MOUNTED BY `Shell.tsx`, ONCE, AND FED ITS `search` BUNDLE BY
 * `App\Services\Chrome::dialogs()` — phase 8 part 2b round 4b-i, in the same
 * change that deleted `resources/views/app/partials/search-modal.blade.php`
 * and `resources/js/web/searchModal.ts`. The prop rides on the shared `chrome`
 * prop rather than on the screens that open the box, for the reason the Blade
 * include sat in the layout: this window opens over EVERY screen in the
 * product, from the rail's Search row and from the `S` key, so a bundle sent
 * per surface is a bundle the third surface would have forgotten.
 *
 * ⚠️ MOUNTING THIS AND DELETING THE PARTIAL HAD TO BE ONE CHANGE. Both
 * `searchModal.ts` and `searchOverlayStore.ts` assign `window.TasksSearchModal`
 * bare, so with the include still standing the winner would have been whichever
 * deferred module the document ran last rather than anything anybody chose.
 * That is exactly what bit round 4a on four other dialogs.
 *
 * ⚠️ LAYER 1010, WHICH IS LOWER THAN EVERY OTHER DIALOG IN THE CHROME, AND
 * DELIBERATELY SO. A result row carries the product's own ⋯, and
 * `web/menu/row.ts`'s panel is `.tasks-menu { z-index: 1030 }` — a number this
 * unit may not change, because the same class draws that panel over every
 * other screen in the product. The Blade dialog this replaces was a UIkit
 * modal, and UIkit's own `.uk-modal` is 1010: the menu has always opened OVER
 * the search box, and sitting anywhere above 1030 would open it behind. The
 * chrome's own 1240/1250 dialogs are unaffected — a confirm raised FROM that
 * row menu still lands on top of both, which is the order it needs.
 *
 * ⚠️ ESCAPE IS TWO REGISTRATIONS, NOT ONE, AND THE ORDER IS THE WHOLE POINT.
 * Escape inside an open picker means "put the results back", not "throw away
 * the search" — the vanilla bought that with a `stopPropagation()` on the
 * picker element, which worked only because UIkit's own listener was on
 * `document`. `overlayInert.ts`'s stack is the shape that generalises: the
 * dialog takes its place while it is open and the picker takes another ON TOP
 * while it is, so the picker answers first and hands the top straight back
 * when it closes. The effects are declared in that order, which is the order
 * they push in.
 *
 * ⚠️ THE CARET MOVES ON OPEN AND ON EVERY PICKER, AND NEVER ON THE WAY OUT.
 * Focusing a field inside a dialog that is closing is how a page ends up
 * scrolled to a modal nobody can see any more, which is why every focus
 * effect below returns early while the box is shut rather than reacting to
 * `picking` alone.
 *
 * ⚠️ THE ⋯ IS DRAWN ONLY WHERE ITS MENU IS, READ PER RENDER. `web/menu/row.ts`
 * and `web/noteMenu.ts` are two separate modules the layout loads beside this
 * one, and this box opens over screens that load neither — so the two globals
 * are read at the moment the rows are drawn, exactly as `searchModal.ts` read
 * them at the moment each row was built.
 */

import { router, usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { paletteRows, type PaletteAction, type PaletteRow } from '@piju/core/view/palette';
import { SearchOverlay } from '@piju/ui/components/app/search/SearchOverlay';
import type { SearchChromeBundle, SearchResultRow } from '@piju/ui/components/app/search/searchSpec';

import { openNoteMenu, openRowMenu, quickAdd } from '../seams';
import { t } from '../t';
import type { ChromeProps, ChromeUser } from './types';
import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from './overlayInert';
import {
  closeSearchOverlay,
  closeSearchPicker,
  pickSearchFacet,
  readSearchOverlay,
  searchQuery,
  setSearchOverlayAvailable,
  setSearchPickTerm,
  setSearchTerm,
  subscribeSearchOverlay,
  toggleSearchKind,
  toggleSearchPicker,
  type SearchOverlayState,
} from './searchOverlayStore';

/** See this file's own top docblock. */
const LAYER = 1010;

/** One overlay at a time (the store holds one box), so a fixed id is safe. */
const TITLE_ID = 'piju-search-title';

const TEST_ID = 'piju-search';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

function useSearchOverlay(): SearchOverlayState {
  return useSyncExternalStore(subscribeSearchOverlay, readSearchOverlay, readSearchOverlay);
}

/**
 * Which row menus are actually on this document — see this file's own top
 * docblock. Only the PRESENCE of each is read: a seam is typed off the
 * publisher's export and never off a call site's idea of the shape, and
 * `web/seams.ts` owns the calls.
 */
function menuLabels(): Record<string, string> {
  if (typeof window === 'undefined') return {};

  const holder = window as unknown as { TasksMenu?: object; TasksNoteMenu?: object };
  const labels: Record<string, string> = {};

  // ⚠️ THE SAME WORD FOR BOTH, AND IT IS IN THE `js` GROUP IN EVERY LOCALE —
  // composed here rather than shipped in `SearchChrome::labels()` because it
  // is only ever needed once an answer has arrived. See that class's docblock.
  if (holder.TasksMenu) labels.task = t('row_menu');
  if (holder.TasksNoteMenu) labels.note = t('row_menu');

  return labels;
}

/**
 * The Theme row of the user menu, pressed from the keyboard: the same POST the
 * menu's segmented form sends, naming the theme after the current one.
 */
function switchTheme(user: ChromeUser): void {
  if (user.themes.length === 0) return;

  const next = user.themes[(user.themes.findIndex((one) => one.current) + 1) % user.themes.length];
  const form = document.createElement('form');

  form.method = 'POST';
  form.action = user.urls.theme;

  for (const [name, value] of [['_token', user.csrf], ['theme', next?.value ?? '']]) {
    const field = document.createElement('input');

    field.type = 'hidden';
    field.name = name;
    field.value = value;
    form.appendChild(field);
  }

  document.body.appendChild(form);
  form.submit();
}

export interface SearchOverlayHostProps {
  /**
   * `App\Services\SearchChrome`'s whole bundle, or `null` on a page object
   * restored from `history.state` that predates this bundle — see
   * `types.ts` on `ChromeProps.dialogs`. With `null` the box is not drawn and
   * `window.TasksSearchModal.open()` answers `false`, which is exactly what a
   * Blade document with no `#tasks-search-modal` in it used to do.
   */
  search: SearchChromeBundle | null;
}

export function SearchOverlayHost(props: SearchOverlayHostProps): React.ReactElement | null {
  const { search } = props;
  const state = useSearchOverlay();
  const isOpen = state.open;
  const picking = state.picking;

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);
  /** Which picker the last render had, so a close can hand the caret back. */
  const wasPicking = useRef<string | null>(null);

  const onClose = useCallback(() => {
    closeSearchOverlay();
  }, []);

  const onPickerClose = useCallback(() => {
    closeSearchPicker();
  }, []);

  /**
   * The box is offered for exactly as long as a mounted host has words to draw
   * it with — `searchOverlayStore.ts`'s `setSearchOverlayAvailable()`, and the
   * whole of what `window.TasksSearchModal.open()` answers off.
   *
   * ⚠️ KEYED ON THE BOOLEAN, NEVER ON `search` ITSELF. Withdrawing the offer
   * also CLOSES an open box (the store's own note on why: a host that stops
   * drawing must not leave a dialog nobody can close, with the scroll lock
   * still on the body) — so a dependency on the prop OBJECT would slam the box
   * shut on any re-render that handed over a fresh `chrome` with the same
   * words in it. `BlockRepeatDialogHost.tsx` can depend on its own prop
   * because its effect only publishes and withdraws a function.
   */
  const offered = search !== null;

  useEffect(() => {
    setSearchOverlayAvailable(offered);

    return () => setSearchOverlayAvailable(false);
  }, [offered]);

  /** The opener, captured before anything below moves focus. */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;
  }, [isOpen]);

  /**
   * A box up when the reader navigates does not survive it — the same answer
   * Escape, the backdrop and the ✕ give. See `ConfirmDialogHost.tsx`'s own
   * docblock for why `usePage()`'s reactivity and a layout effect's cleanup,
   * rather than `router.on('navigate')`, are both load-bearing.
   */
  const { url: pageUrl, props: pageProps } = usePage() as unknown as { url: string; props?: { chrome?: ChromeProps } };

  useLayoutEffect(() => () => onClose(), [pageUrl, onClose]);

  /** The page underneath does not scroll while the box is over it. */
  useEffect(() => {
    if (!isOpen) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  /**
   * The caret goes into the term, with what is already there SELECTED, so the
   * next keystroke replaces the last question rather than extending it. The
   * vanilla did exactly this from UIkit's own `shown` event.
   */
  useEffect(() => {
    if (!isOpen) return;

    const field = overlayRef.current?.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-term"]`);

    field?.focus();
    field?.select();
  }, [isOpen]);

  /**
   * Into a picker's own field when one opens, and back to the term when it
   * closes — never on the way out of the dialog, which is what the `isOpen`
   * guard is for.
   */
  useEffect(() => {
    if (!isOpen) {
      wasPicking.current = null;

      return;
    }

    const box = overlayRef.current;

    if (picking !== null) {
      box?.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-pick-filter"]`)?.focus();
    } else if (wasPicking.current !== null) {
      box?.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-term"]`)?.focus();
    }

    wasPicking.current = picking;
  }, [isOpen, picking]);

  /** Tab stays inside the box. */
  useEffect(() => {
    if (!isOpen) return;

    const box = overlayRef.current;

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Tab' || box === null) return;

      const focusable = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));

      if (focusable.length === 0) return;

      const first = focusable[0] as HTMLElement;
      const last = focusable[focusable.length - 1] as HTMLElement;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  /**
   * Escape, and this box's place at the top of the overlay stack for as long
   * as it is open.
   */
  useEffect(() => {
    if (!isOpen) return;

    // ⚠️ AND THE ROOT WITH IT, which is what lets `web/menu/row.ts` put this
    // box away when a result's ⋯ hands over to the page behind it —
    // `overlayInert.ts`'s `closeOverlayAround()`, the replacement for the
    // `UIkit.modal(…).hide()` that answered for the Blade dialog. It is THIS
    // entry that carries it and not the picker's below: the two share one
    // root, and the one that owns it is the one that opened first.
    return openOverlay(onClose, backdropRef.current);
  }, [isOpen, onClose]);

  /**
   * And the picker's place ON TOP of that while one is open — declared after
   * the effect above, which is the order the two push in. See this file's own
   * top docblock.
   */
  useEffect(() => {
    if (!isOpen || picking === null) return;

    // ⚠️ THE SAME ROOT AS THE EFFECT ABOVE, DELIBERATELY. `root` means "the
    // node this entry is drawn in", and the picker is drawn in the box —
    // which is what makes `closeOverlayAround()`'s oldest-first walk
    // load-bearing rather than incidental: a ⋯ pressed anywhere in here
    // reaches the entry that OPENED the box, never the picker on top of it.
    return openOverlay(onPickerClose, backdropRef.current);
  }, [isOpen, picking, onPickerClose]);

  /** Everything outside the box is `inert` while it is up. */
  useEffect(() => {
    if (!isOpen) return;

    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen]);

  /**
   * Focus back where the reader left it — declared AFTER the inert effect
   * above, `ConfirmDialogHost.tsx`'s own ordering: an element inside an
   * `inert` subtree is not focusable, so the reverse order would be a silent
   * no-op.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen || search === null) return null;

  const { labels, maxLength, urls } = search;

  /**
   * Enter in the field, and the way to the page that filters further.
   *
   * ⚠️ A REAL NAVIGATION, NOT AN INERTIA VISIT, which is what the vanilla did
   * (`window.location.href = page()`) and what the foot's own anchor does.
   * `/search` IS an Inertia screen, so a visit would be quicker — but the
   * whole query travels in the URL either way and this unit is a port, not a
   * re-plumb. Flagged rather than changed silently.
   */
  const advancedHref = `${urls.search}?${searchQuery()}`;

  /**
   * ⚠️ THE WAY OUT CARRIES THE TERM, AND IT IS THE ANSWERED ONE. Sending
   * somebody to an empty box and asking them to type the same words again is
   * the whole cost of the trip; `q` is the parameter the bin reads, the same
   * one the search page uses.
   */
  const binHref = `${urls.trash}?q=${encodeURIComponent(state.answeredTerm)}`;

  /**
   * A result row's ⋯ — the modules' own resolution, reproduced rather than a
   * selector invented here. `web/menu/row.ts`'s `menuTargetOf()` reads
   * `data-row-menu-for` off the button and resolves `[data-task-id]` around
   * it; `web/noteMenu.ts` reads `[data-note-menu-open]` inside
   * `[data-note-row]`. Both open at the ⋯'s own `getBoundingClientRect()`,
   * `left` and `bottom + 4`, which are the modules' numbers and not a second
   * opinion about where a menu belongs.
   *
   * ⚠️ A MISSING ROW OR BUTTON RETURNS, NEVER THROWS — the same silence
   * `openMenu()` itself falls into when it cannot resolve an id.
   *
   * ⚠️ AND IT LOOKS INSIDE THIS BOX, NEVER ACROSS THE DOCUMENT. Nine screens
   * in the product draw `[data-task-id]`/`[data-row-menu-for]` and
   * `[data-note-row]` with the SAME ids these results carry — `TaskRow.tsx`,
   * `MineListRow.tsx`, `MineCard.tsx`, `NoteRow.tsx`, `HomeNoteRow.tsx` and
   * the rest — and this box opens OVER all of them. The portal is appended to
   * `document.body` last, so a document-wide `querySelector` answers with the
   * PAGE's row every time it is showing the same task: the panel would open at
   * the coordinates of a row behind an `inert` backdrop, and — worse for a
   * note — `web/noteMenu.ts` would read `data-note-offers` off that row, which
   * is how a search result grows the "Delete" this box deliberately withholds
   * (see `SearchOverlay.tsx` on `data-note-offers="pin postit"`). The vanilla
   * could not have this bug: `searchModal.ts` armed each row in a closure that
   * already held it, so there was nothing to resolve.
   */
  const onRowMenu = (row: SearchResultRow): void => {
    const root: ParentNode = overlayRef.current ?? document;

    if (row.kind === 'note') {
      const item = root.querySelector(`[data-note-row="${row.id}"]`);
      const dots = item?.querySelector('[data-note-menu-open]') ?? null;

      if (item === null || dots === null) return;

      const box = dots.getBoundingClientRect();

      openNoteMenu(item, box.left, box.bottom + 4);

      return;
    }

    const button = root.querySelector(`[data-row-menu][data-row-menu-for="${row.id}"]`);
    const item = button?.closest('[data-task-id]') ?? null;

    if (button === null || item === null) return;

    const box = button.getBoundingClientRect();

    openRowMenu(item, { x: box.left, y: box.bottom + 4 });
  };

  const user = pageProps?.chrome?.user;
  const reachable: PaletteAction[] = ['home', 'mine', 'plan', 'held', 'settings', 'new-task', 'new-note'];

  if (user && user.themes.length > 0) reachable.push('theme');

  // The spaces here are the reader's pins; a typed term is answered by the
  // server, whose results already lead with the spaces that match it.
  const commands = paletteRows(
    state.term,
    state.term.trim() === '' ? pageProps?.chrome?.spaceNavigation?.spaces ?? [] : [],
    labels,
    reachable
  );

  const visit = (to: { href: string; inertia: boolean }): void => {
    onClose();

    if (to.inertia) router.visit(to.href);
    else window.location.href = to.href;
  };

  const onCommand = (row: PaletteRow): void => {
    if (row.space) {
      if (row.space.href) visit({ href: row.space.href, inertia: true });

      return;
    }

    const go = urls.go;

    switch (row.action) {
      case 'home': return visit(go.home);
      case 'mine': return visit(go.mine);
      case 'plan': return visit(go.plan);
      case 'held': return visit(go.held);
      case 'settings': return visit(go.settings);
      case 'new-note': return visit(go.newNote);
      case 'new-task':
        onClose();
        // After the close has put its own inert sweep away.
        window.setTimeout(() => quickAdd()?.open?.(), 0);

        return;
      case 'theme':
        if (user) switchTheme(user);

        return;
    }
  };

  return createPortal(
    <div
      ref={backdropRef}
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid={`${TEST_ID}-backdrop`}
      // `mousedown`, not `click`, and only when it landed on the backdrop
      // itself — `ConfirmDialogHost.tsx`'s own test.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        boxSizing: 'border-box',
        position: 'fixed',
        inset: 0,
        zIndex: LAYER,
        display: 'flex',
        // ⚠️ NEAR THE TOP RATHER THAN CENTRED — `.tasks-search-modal
        // .uk-modal-dialog { margin-top: 8vh }`. The reader is looking at a
        // list that grows downward, and a dialog that re-centres itself on
        // every keystroke is a dialog whose first result moves while you are
        // reading it.
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '8vh',
        paddingLeft: 12,
        paddingRight: 12,
        paddingBottom: 24,
        background: 'color-mix(in srgb, var(--shade-deep) 45%, transparent)',
      }}
    >
      <div
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        data-testid={`${TEST_ID}-dialog`}
        style={{
          boxSizing: 'border-box',
          // `.tasks-search-dialog { width: min(680px, 94vw) }`.
          width: 'min(680px, 94vw)',
          maxHeight: '100%',
          // ⚠️ CLIPPED, AND THE PICKER'S WHOLE SHAPE FOLLOWS FROM IT. The
          // rounded corners need this, and this is why the picker takes the
          // body over rather than hanging off its pill — see
          // `SearchOverlay.tsx`'s own docblock.
          overflow: 'hidden',
          borderRadius: 16,
          background: 'var(--surface)',
          boxShadow: 'var(--shadow-md)',
        }}
      >
        {/*
          The dialog's accessible name. `.tasks-search-head` draws no heading —
          the field IS the title — so this is a visually hidden one rather
          than a label invented on screen.
        */}
        <span
          id={TITLE_ID}
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            overflow: 'hidden',
            clipPath: 'inset(50%)',
            whiteSpace: 'nowrap',
          }}
        >
          {labels.search}
        </span>

        <SearchOverlay
          labels={labels}
          maxLength={maxLength}
          term={state.term}
          answeredTerm={state.answeredTerm}
          kinds={state.kinds}
          assignee={state.assignee}
          space={state.space}
          people={state.people}
          spaces={state.spaces}
          picking={picking}
          pickTerm={state.pickTerm}
          state={state.state}
          results={state.results}
          counts={state.counts}
          limit={state.limit}
          advancedHref={advancedHref}
          binHref={binHref}
          // Composed per row after an answer, and already in the `js` group in
          // every locale — see `App\Services\SearchChrome`'s own docblock on
          // why these three are the ones that do NOT ride on the chrome prop.
          // `result_kind_task` is in no group in any locale, which is as well:
          // a task draws no badge.
          resultKindLabels={{ space: search.labels.space, note: t('result_kind_note'), file: t('result_kind_file') }}
          rowMenuLabels={menuLabels()}
          icon={icon}
          onTermChange={setSearchTerm}
          onSubmit={() => {
            window.location.href = advancedHref;
          }}
          onToggleKind={toggleSearchKind}
          onPickerToggle={toggleSearchPicker}
          onPickerClose={onPickerClose}
          onPickTermChange={setSearchPickTerm}
          onPick={pickSearchFacet}
          onClose={onClose}
          onRowMenu={onRowMenu}
          commands={commands}
          onCommand={onCommand}
          testID={TEST_ID}
        />
      </div>
    </div>,
    document.body
  );
}
