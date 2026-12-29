/**
 * The frame the web's task panel is drawn in, beside a list — the desktop's
 * half of `resources/js/web/app/task/TaskPanelHost.tsx`: the same markup and
 * classes (`task-panel.css`), the same width arithmetic (`place.ts`), the ✕,
 * Escape, the resize grip, and now the same four-choice place menu (split,
 * side, centred, open as page).
 *
 * ⚠️ NOT THE WEB'S HOST ITSELF: that file fetches over Inertia, portals into
 * `<body>` and reloads the page on close — Tier B through and through. What
 * is portable of it (`place.ts`) is imported, not copied.
 *
 * ⚠️ THE MENU IS THE WEB'S OWN MARKUP AND CLASSES, PORTED BY HAND —
 * `TaskPanelHost.tsx`'s `piju-task-panel-place*` structure, `task-panel.css`
 * (already the one sheet both `resources/css/app.css`'s Vite entry list and
 * this app's `styles.css:13` import — nothing new to add there). The stored
 * choice is this DEVICE's own, under `DRAWER_PLACE_KEY` below — the web's own
 * `app.drawer.place` (`place.ts`'s own docblock: "PER BROWSER, NOT PER
 * ACCOUNT") lives in a browser this webview is not, same reasoning as
 * `DRAWER_WIDTH_KEY` beside it.
 *
 * ⚠️ `.piju-task-panel-box` IS ON THE BOX IN EVERY PLACEMENT, UNCONDITIONALLY
 * — so `resources/js/web/cursor/row.ts`'s overlay fence
 * (`apps/desktop/src/views/rowCursor.ts`'s own
 * `[role="dialog"]:not(.piju-task-panel-box)`) and the whole-drawer drop zone
 * (`DesktopTaskPanel.tsx`'s `closest('.piju-task-panel-box')`) both already
 * see the centred sheet as the panel, with no change needed in either file.
 *
 * ⚠️ NO PHONE FOLD. The web hides the menu below a phone-width breakpoint
 * because every placement there draws the same full-bleed sheet
 * (`place.ts`'s own `PHONE_QUERY` docblock); this app's window has no
 * equivalent floor and nothing here claims one — out of this parity batch's
 * scope.
 *
 * ⚠️ IN FLOW, NOT `position: fixed`, IN `split`. The web pins the split
 * column under a measured `--tasks-chrome-h`; the desktop's `Shell` gives it
 * a row of its own (`.desktop-split`), so the list beside it scrolls on its
 * own and nothing has to be measured. `side` and `centre` are `position:
 * fixed` backdrops, exactly as the web draws them.
 */

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import {
  clampWidth, DEFAULT_WIDTH, effectivePlace, isWideNow, MAX_WIDTH, MIN_WIDTH, type Place, readStoredPlace, WIDE_QUERY, WIDTH_STEP, widthCeiling,
  writeStoredPlace,
} from '../../../../resources/js/web/app/task/place';
import { isOverlayExempt, releaseInert } from '../../../../resources/js/web/chrome/overlayInert';

/** This device's own key — the web's `app.drawer.split-width` lives in a browser this webview is not. */
export const DRAWER_WIDTH_KEY = 'desktop.drawer.width';
/** This device's own key — see this file's own top docblock on why it is not the web's `app.drawer.place`. */
export const DRAWER_PLACE_KEY = 'desktop.drawer.place';

function storedWidth(): number {
  try {
    const width = parseInt(window.localStorage.getItem(DRAWER_WIDTH_KEY) ?? '', 10);
    return Number.isNaN(width) ? DEFAULT_WIDTH : width;
  } catch {
    return DEFAULT_WIDTH;
  }
}

function storeWidth(width: number): void {
  try { window.localStorage.setItem(DRAWER_WIDTH_KEY, String(width)); } catch { /* storage refused: this session keeps it */ }
}

/** `TaskPanelHost.tsx`'s own `FOCUSABLE`. */
const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/** `TaskPanelHost.tsx`'s own `SWAP_SETTLE` — `task-panel.css`'s `.piju-task-panel-box--settling` .2s. */
const SWAP_SETTLE = 200;

/**
 * `overlayInert.ts`'s `sweepInert()`, climbing from `keep` to `<body>`: the
 * web portals its backdrop into `<body>`, so its siblings there ARE the page;
 * this frame is drawn in `Shell`'s tree (as `QuickAddSlot` is), so the page is
 * every ancestor's siblings on the way up. Same exemptions, same hand-back.
 */
function sweepAround(keep: HTMLElement): HTMLElement[] {
  const marked: HTMLElement[] = [];
  for (let node: HTMLElement = keep; node.parentElement && node !== document.body; node = node.parentElement) {
    for (const child of Array.from(node.parentElement.children)) {
      if (child === node || !(child instanceof HTMLElement) || child.hasAttribute('inert') || isOverlayExempt(child)) continue;
      child.setAttribute('inert', '');
      marked.push(child);
    }
  }
  return marked;
}

/** `TaskPanelHost.tsx`'s own `PLACE_GLYPHS`. */
const PLACE_GLYPHS: Record<Place, string> = {
  split: 'fas fa-table-columns',
  side: 'fas fa-window-restore',
  centre: 'fas fa-window-maximize',
};

/** The room the panel and the list share — `TaskPanelHost`'s `paneRoom()`. */
function room(): number {
  return document.querySelector<HTMLElement>('.desktop-split')?.clientWidth || document.documentElement.clientWidth || 0;
}

/** `isWideNow()`, kept current as the window is resized. */
function useWide(): boolean {
  const [wide, setWide] = useState(isWideNow);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(WIDE_QUERY);
    const on = () => setWide(query.matches);
    query.addEventListener?.('change', on);
    return () => query.removeEventListener?.('change', on);
  }, []);
  return wide;
}

export function DrawerFrame({ task, title, words, onClose, onFullScreen, onPlace, initialPlace, swapping = false, hideCloseButton = false, children }: {
  /** The open task's id — `data-panel-task`, what `web/cursor/row.ts` reads to know the panel is up and what it holds. */
  task: string;
  /** The open task's title — what the panel is called to a screen reader. */
  title: string;
  words: { close: string; openAsPage: string; resize: string; placeWhere: string; placeSplit: string; placeSide: string; placeCentre: string };
  onClose(): void;
  onFullScreen(): void;
  /** A place was chosen (and stored): the desktop's Centred is a window of its own (`chrome/taskWindows.ts`). */
  onPlace?(place: Place): void;
  /** A native task window starts centred without changing the main drawer preference. */
  initialPlace?: Place;
  /** The LAST task is still drawn while this one is read — `TaskPanelHost`'s `swapping`. */
  swapping?: boolean;
  /**
   * Defect 4: a task window (`taskWindow.tsx`) already has the OS's own
   * close control — this ✕ was a second one, doing the same `onClose`. Only
   * the button is gone; Escape (the `onKey` effect below) and the window's
   * own ⌘W are untouched, and main's drawer, which passes nothing, is unchanged.
   */
  hideCloseButton?: boolean;
  children: ReactNode;
}) {
  const [place, setPlace] = useState<Place>(() => initialPlace ?? readStoredPlace(DRAWER_PLACE_KEY));
  const effective = effectivePlace(place, useWide());
  const split = effective === 'split';
  const box = useRef<HTMLDivElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef(!split);
  overlayRef.current = !split;
  const wanted = useRef(storedWidth());
  const [width, setWidth] = useState(() => clampWidth(wanted.current, widthCeiling(room())));
  const widthNow = useRef(width);
  widthNow.current = width;
  const apply = (next: number, ceiling = widthCeiling(room())): number => {
    const applied = clampWidth(next, ceiling);
    setWidth(applied);
    return applied;
  };
  const close = useRef(onClose);
  close.current = onClose;

  // ── the place menu — `TaskPanelHost`'s `pickPlace()`/`placeMenuOpen` ────
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  // Read fresh inside the Escape effect below without re-running it on every open/close.
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const pickPlace = (next: Place): void => {
    writeStoredPlace(next, DRAWER_PLACE_KEY);
    setPlace(next);
    setMenuOpen(false);
    onPlace?.(next);
  };
  const placeLabel = (option: Place): string => (option === 'split' ? words.placeSplit : option === 'side' ? words.placeSide : words.placeCentre);

  // A press outside the popover (not on its own trigger) shuts it — `TaskPanelHost`'s own effect.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [menuOpen]);

  // Re-clamped from what was WANTED, never from what is drawn — `place.ts`'s `widthCeiling()`.
  useEffect(() => {
    const onResize = () => { apply(wanted.current); };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // ⚠️ ESCAPE SHUTS THE MENU FIRST, THEN THE PANEL — `TaskPanelHost`'s own
  // rule. A popover, the schedule panel or the rich editor's menus stop or
  // prevent the key when they spend it; another dialog up (quick add,
  // search, a delete confirm) keeps it for itself.
  //
  // ⚠️ FOCUS: `TaskPanelHost`'s four effects, in its order — the opener is
  // read before focus moves in; Tab wraps inside the box in side/centre only
  // (split is not modal); the page goes `inert` in side/centre only; and the
  // opener gets focus back AFTER the inert effect's cleanup has lifted it.
  const opener = useRef<Element | null>(null);
  useEffect(() => { opener.current = document.activeElement; }, []);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && overlayRef.current && box.current) {
        const focusable = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        return;
      }
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A parked dialog (the lightbox stays in `<body>`, `hidden`, between opens) is not one on top.
      if (Array.from(document.querySelectorAll('[role="dialog"]')).some(node => node !== box.current && node.closest('[hidden]') === null)) return;
      if (menuOpenRef.current) { setMenuOpen(false); event.stopPropagation(); return; }
      close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (split || !root.current) return undefined;
    const marked = sweepAround(root.current);
    return () => releaseInert(marked);
  }, [split]);
  useEffect(() => () => { if (opener.current instanceof HTMLElement) opener.current.focus(); }, []);

  // ⚠️ THE CENTRED BOX HOLDS ITS HEIGHT THROUGH A SWAP, then walks to the new
  // one — `TaskPanelHost`'s own layout effect, step for step (its docblock is
  // the argument): centre only, because only there is the height the content's.
  const settleTimer = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || effective !== 'centre') return;
    if (swapping) {
      if (settleTimer.current !== null) { window.clearTimeout(settleTimer.current); settleTimer.current = null; }
      el.classList.remove('piju-task-panel-box--settling');
      el.style.height = `${el.getBoundingClientRect().height}px`;
      return;
    }
    const from = el.style.height;
    if (from === '') return;
    el.style.height = '';
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - parseFloat(from)) < 1) return;
    el.style.height = from;
    void el.offsetHeight;
    el.classList.add('piju-task-panel-box--settling');
    el.style.height = `${to}px`;
    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = null;
      el.classList.remove('piju-task-panel-box--settling');
      el.style.height = '';
    }, SWAP_SETTLE);
  }, [swapping, effective, task]);
  useEffect(() => () => { if (settleTimer.current !== null) window.clearTimeout(settleTimer.current); }, []);

  // ── the grip — `TaskPanelHost`'s, pointer on the window, stored on release ──
  const drag = useRef<{ from: number; start: number; ceiling: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!dragging) return undefined;
    document.body.classList.add('piju-task-panel-resizing');
    const onMove = (event: PointerEvent) => {
      if (drag.current) apply(drag.current.start - (event.clientX - drag.current.from), drag.current.ceiling);
    };
    const settle = () => {
      drag.current = null;
      setDragging(false);
      wanted.current = widthNow.current;
      storeWidth(widthNow.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', settle);
    window.addEventListener('pointercancel', settle);
    return () => {
      document.body.classList.remove('piju-task-panel-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', settle);
      window.removeEventListener('pointercancel', settle);
    };
  }, [dragging]);
  const onGripDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    drag.current = { from: event.clientX, start: width, ceiling: widthCeiling(room()) };
    setDragging(true);
  };
  const settleOn = (next: number) => {
    const applied = apply(next);
    wanted.current = applied;
    storeWidth(applied);
  };
  /** The window-splitter keys — `TaskPanelHost`'s `onGripKeyDown`. */
  const onGripKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const next = event.key === 'ArrowLeft' ? width + WIDTH_STEP : event.key === 'ArrowRight' ? width - WIDTH_STEP
      : event.key === 'Home' ? MAX_WIDTH : event.key === 'End' ? MIN_WIDTH : event.key === 'Enter' ? DEFAULT_WIDTH : null;
    if (next === null) return;
    event.preventDefault();
    settleOn(next);
  };

  const panel = (
    <div ref={box} className={`piju-task-panel-box${split ? ' piju-task-panel-box--split' : ''}${effective === 'centre' ? ' piju-task-panel-box--centre' : ''}${swapping ? ' piju-task-panel-box--swapping' : ''}`}
      role={split ? 'region' : 'dialog'} aria-modal={split ? undefined : 'true'} aria-label={title}>
      {split && <div className="piju-task-panel-grip" role="separator" aria-orientation="vertical" aria-label={words.resize}
        aria-valuemin={MIN_WIDTH} aria-valuemax={widthCeiling(room())} aria-valuenow={width} tabIndex={0}
        onPointerDown={onGripDown} onDoubleClick={() => settleOn(DEFAULT_WIDTH)} onKeyDown={onGripKey} />}
      <div className="piju-task-panel-header">
        <div className="piju-task-panel-place">
          <button type="button" className="piju-task-panel-place-btn" aria-haspopup="true" aria-expanded={menuOpen}
            aria-label={words.placeWhere} data-tip={words.placeWhere} ref={triggerRef} onClick={() => setMenuOpen(open => !open)}>
            <i className={PLACE_GLYPHS[place]} aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="piju-task-panel-place-pop" role="menu" ref={menuRef}>
              {(['split', 'side', 'centre'] as const).map(option => (
                <button key={option} type="button" className="piju-task-panel-place-item" role="menuitemradio"
                  aria-checked={place === option} onClick={() => pickPlace(option)}>
                  <i className={PLACE_GLYPHS[option]} aria-hidden="true" />
                  <span>{placeLabel(option)}</span>
                  {place === option && <i className="fas fa-check piju-task-panel-place-tick" aria-hidden="true" />}
                </button>
              ))}
              <button type="button" className="piju-task-panel-place-item piju-task-panel-place-item--go" role="menuitem"
                onClick={() => { setMenuOpen(false); onFullScreen(); }}>
                <i className="fas fa-file-lines" aria-hidden="true" />
                <span>{words.openAsPage}</span>
                <i className="fas fa-arrow-right piju-task-panel-place-tick" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
        {!hideCloseButton && <button type="button" className="piju-task-panel-close" aria-label={words.close} title={words.close} onClick={onClose}>
          <i className="fas fa-xmark" aria-hidden="true" />
        </button>}
      </div>
      <div className="piju-task-panel-scroll">
        <div className="piju-task-panel-pane">{children}</div>
      </div>
    </div>
  );

  // Below `WIDE_QUERY` a stored `split` folds to the covering `side` sheet, same as the web.
  if (split) return <div ref={root} className="piju-task-panel-split" style={{ width }} data-task-panel="split" data-panel-task={task}>{panel}</div>;

  return (
    <div ref={root} className={`piju-task-panel-backdrop${effective === 'centre' ? ' piju-task-panel-backdrop--centre' : ''}`}
      data-task-panel={effective} data-panel-task={task}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>{panel}</div>
  );
}
