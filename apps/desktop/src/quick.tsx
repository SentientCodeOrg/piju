/**
 * The quick-add task window — Q1 of `dev-docs/2026-09-24-desktop-post-its.md`.
 *
 * `quick_open` builds it (label `quick-task`) when ⌃⌥T or the tray's New Task
 * is pressed; main stays hidden. It draws the web's own quick-add box (the
 * desktop's `QuickAddDialog`) over a relay port: boards, vocabulary, create
 * and undo go to main as `quick:call` (Rust's `quick_emit` stamps the label)
 * and come back as `quick:reply` — main owns the database (D4), and queues
 * the `task.create` offline as it always does. The window keeps its own
 * draft, locale and token; it offers no files (the post-its' rule) and has no
 * page board. A made task, Escape or the ✕ closes it; so does main, at a
 * sign-out or a profile switch (`quick:close`). It listens as itself, so it
 * never hears what main tells the post-its.
 */

import { StrictMode, useSyncExternalStore } from 'react';
import { t } from '../../../resources/js/lang/store.js';
import { createRoot } from 'react-dom/client';
import {
  changeQuickAddNote, changeQuickAddValue, closeQuickAdd, configureQuickAddPort, holdQuickAddLink, openQuickAdd,
  readQuickAdd, setQuickAddChrome, subscribeQuickAdd, type QuickAddPort,
} from '@piju/ui/components/app/quickAdd/quickAddState';
import { quickAddChrome } from '@piju/ui/generated/quick-add';
import { QuickAddDialog } from './chrome/QuickAddSlot';
import { QUICK_DRAFT_KEY as DRAFT_KEY } from './chrome/quickRelay';
import { capTitle, parsePrefill, type PrefillPayload } from './chrome/clipboardPrefill';
import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import { currentMonitor } from '@tauri-apps/api/window';
import { call, kept, listenToMain, win } from './quickCall';
import { DesktopTheme } from './DesktopTheme';
import { listenForFormatMenu } from './rich/formatMenu';
import { desktopLocale } from './screens/workLabels';
import { applyLocale, LOCALE_CHANGED, mirroredLocale } from './locale';
import { publishedRegion } from './region';
import './quick.css';

listenForFormatMenu();

/**
 * S3a / H1: the sentence and brief a clipboard prefill put in the box,
 * itself — while the box still reads exactly this, nothing the reader has
 * DONE, so `keepDraft()`'s own write must not persist it. `null` once the
 * reader edits (or there was never a prefill this session), and never reset
 * back: a coincidental return to the same words is still the reader's own
 * act, not the prefill's.
 *
 * ⚠️ A PASSWORD ON THE CLIPBOARD IS THE WHOLE REASON THIS EXISTS. Before it,
 * ⌃⌥V → Esc → ⌃⌥T could show the password again: `openQuickAdd()`/
 * `changeQuickAddValue()` write through to `keepDraft()` on every draw,
 * unconditionally, the instant a prefill is applied — long before Escape, and
 * with no keystroke of the reader's own in between.
 */
let prefillEcho: { value: string; note: string } | null = null;

const port: QuickAddPort = {
  loadBoards: () => call('loadBoards'),
  loadVocabulary: spaceId => call('loadVocabulary', spaceId),
  create: (board, payload) => call('create', board, payload),
  undo: taskId => call('undo', taskId),
  attach: async () => null,
  // The task is in main's queue: this window's work is done.
  notifyTaskCreated: () => closeQuickAdd(),
  notifyTaskUpdated: () => {},
  openTask: () => {},
  draft: {
    read: () => kept(store => store.getItem(DRAFT_KEY)),
    write: json => {
      const now = readQuickAdd();
      if (prefillEcho && now.value === prefillEcho.value && now.note === prefillEcho.note) return;
      prefillEcho = null;
      kept(store => store.setItem(DRAFT_KEY, json));
    },
    clear: () => { kept(store => store.removeItem(DRAFT_KEY)); },
  },
  locale: () => desktopLocale(),
  // Main's mirrored week start; its suggestions are asked of main's own store.
  weekStart: () => publishedRegion().first,
  suggest: term => call('suggest', term),
  newToken: () => crypto.randomUUID(),
  pageBoardId: () => null,
};

/** The window's own width (`lib.rs`'s `quick_window`), and the room a picker keeps under it. */
const WIDTH = 600;
const MARGIN = 20;

/**
 * The window fitted to its card (owner, 2026-09-24): Things / Raycast, not a
 * 600×420 sheet. Measured as the lowest edge of anything drawn — a picker, a
 * suggestion list or the + menu hangs absolutely below the box, which no
 * `ResizeObserver` on the box would see — so the window grows while one is
 * open and shrinks back after. Re-measured on any change to the page, a
 * resize of the card.
 */
/**
 * Where the window goes for content `need` tall, its top at `top` on a screen
 * whose usable part runs `screenTop` for `screenHeight` (M5): it grows down
 * from where it is, and moves up only by what the room below it lacks —
 * never above the screen's top, never taller than the screen.
 */
export function placement(need: number, top: number, screenTop: number, screenHeight: number): { height: number; top: number } {
  const floor = screenTop + screenHeight - MARGIN;
  const height = Math.min(need, screenHeight - 2 * MARGIN);
  return { height, top: top + height > floor ? Math.max(screenTop + MARGIN, floor - height) : top };
}

/**
 * The window is built hidden (M6): a transparent, always-on-top window must
 * not sit on screen empty. It is shown — and focused — once the card has
 * mounted and the window has been fitted to it. (Rust shows it anyway after
 * two seconds if this page never gets that far; `quick.css`'s opaque stand-in
 * background is on until `start()` marks the page `quick-task`.)
 */
let shown = false;
async function reveal(): Promise<void> {
  if (shown) return;
  shown = true;
  await win.show();
  await win.setFocus();
}

/**
 * Fit the window to content `need` tall. Rust placed it (the cursor's
 * monitor, centred, its top third); this only moves it up when a picker needs
 * the room below — reading where it is from Tauri, in the same logical units
 * it is moved in, never from `window.screenY` (0 in a hidden window).
 */
async function resize(need: number): Promise<void> {
  const [at, scale, monitor] = await Promise.all([win.outerPosition(), win.scaleFactor(), currentMonitor()]);
  const top = at.y / scale;
  const area = monitor?.workArea;
  const fits = area ? placement(need, top, area.position.y / scale, area.size.height / scale) : { height: need, top };
  // Up first, then taller: grown in place, it would run off the screen's foot.
  if (fits.top !== top) await win.setPosition(new LogicalPosition(at.x / scale, fits.top));
  await win.setSize(new LogicalSize(WIDTH, fits.height));
}

function fit(): void {
  let frame = 0;
  let height = 0;
  let watched: Element | null = null;
  let chain = Promise.resolve();
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => soon());
  const measure = () => {
    frame = 0;
    if (typeof document === 'undefined') return;
    const card = document.querySelector('.app-modal-backdrop');
    if (!card) return;
    if (sizes && watched !== card) { sizes.observe(card); watched = card; }
    // The card's own padding (and the grip drawn in it) moves the window,
    // Spotlight's way; its fields and chips are their own targets, untouched.
    card.querySelector('.app-modal:not([data-tauri-drag-region])')?.setAttribute('data-tauri-drag-region', '');
    const own = card.getBoundingClientRect().bottom;
    let bottom = own;
    // Whatever hangs out of the card keeps a margin under it.
    for (const one of Array.from(card.querySelectorAll('*'))) {
      const edge = one.getBoundingClientRect().bottom;
      if (edge > own) bottom = Math.max(bottom, edge + MARGIN);
    }
    const need = Math.ceil(bottom);
    if (need <= 0 || need === height) return;
    height = need;
    // One resize at a time, in order: each reads where the last one left it.
    chain = chain.then(() => resize(need)).then(reveal).catch(() => undefined);
  };
  // A frame later: layout settles after the change that asked.
  function soon(): void { if (!frame) frame = Number(setTimeout(measure, 16)); }
  new MutationObserver(soon).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  soon();
}

/** B3: main switched language — the box redraws in it (its words are read at render). */
const localeHeard = new Set<() => void>();
const onLocale = (listener: () => void) => { localeHeard.add(listener); return () => { localeHeard.delete(listener); }; };

/**
 * S3b: the NAMES of the files a Services "Add to PiJu" brought — drawn under
 * the box, each removable, so nothing is attached that the reader did not
 * see. Main reads only the kept ones, and only once the task is saved
 * (`quickRelay.ts`'s `keepFiles`); this window never holds a path or a byte.
 */
let serviceFiles: string[] = [];
const filesHeard = new Set<() => void>();
const onFiles = (listener: () => void) => { filesHeard.add(listener); return () => { filesHeard.delete(listener); }; };

function showFiles(names: unknown, tell = false): void {
  serviceFiles = Array.isArray(names) ? names.filter((name): name is string => typeof name === 'string') : [];
  filesHeard.forEach(listener => listener());
  if (tell) void call('keepFiles', serviceFiles).catch(() => undefined);
}

function ServiceFiles() {
  const files = useSyncExternalStore(onFiles, () => serviceFiles);
  useSyncExternalStore(onLocale, desktopLocale);
  if (files.length === 0) return null;
  return (
    <div className="quick-files" data-testid="quick-service-files">
      <span className="quick-files-label">{t('quick_service_files')}</span>
      {files.map((name, at) => (
        <span className="quick-file" key={`${at}:${name}`}>
          <span className="quick-file-name">{name}</span>
          <button type="button" aria-label={t('quick_service_file_remove', { name })} onClick={() => showFiles(files.filter((_, i) => i !== at), true)}>✕</button>
        </span>
      ))}
      {files.length > 1 && (
        <button type="button" className="quick-files-all" onClick={() => showFiles([], true)}>{t('quick_service_files_remove_all')}</button>
      )}
    </div>
  );
}

function Quick() {
  const open = useSyncExternalStore(subscribeQuickAdd, () => readQuickAdd().open);
  useSyncExternalStore(onLocale, desktopLocale);
  return <QuickAddDialog open={open} wired files={false} onClose={closeQuickAdd} extra={<ServiceFiles />} />;
}

/**
 * Open the box with what the pasteboard held, if anything — S3a's whole
 * "Clipboard shortcut" bullet. `raw` is main's own `takePrefill` answer (a
 * relayed call, not storage — see `quickRelay.ts`'s `pendingPrefill`) or a
 * `quick:prefill` event's payload, for a window already open.
 *
 * ⚠️ NEVER `closeQuickAdd()` HERE, EVEN FOR A REPEAT ⌃⌥V. `start()`'s own
 * `subscribeQuickAdd` closes the REAL window the instant the engine's `open`
 * goes false — a second capture is meant to restart the box in place, not
 * destroy and rebuild the window underneath it. `openQuickAdd()`'s own seed
 * is consumed only on a FRESH opening (`state.open` false); an already-open
 * box is reseeded directly, through the same setters typing would call.
 *
 * A URL is put in at once, pulsing, and its title is asked for through
 * main's transport ({@see QuickHost.linkTitle}); it replaces the URL only if
 * the reader has not since let go of this exact link — `holdQuickAddLink`
 * below mirrors `resources/js/web/chrome/QuickAddHost.tsx`'s own
 * `holdPastedLink`: read `readQuickAdd().link` FIRST, and do nothing further
 * once it is no longer this address (the reader typed over it, or a second
 * paste replaced it). Offline or refused, `found` is `null` and the bare URL
 * stays — and the link this box is already holding is never re-attached once
 * it is gone.
 */
export function applyPrefill(raw: PrefillPayload): void {
  // S3b: a selection's words WITH its link — the words are the title, the link held as is.
  const linked = raw !== null && typeof raw === 'object' ? raw : null;
  const prefill = parsePrefill(linked ? linked.title : raw as string | null);
  if (linked && prefill?.kind !== 'text') { applyPrefill(linked.url); return; }
  // A URL's own length is never touched by `parsePrefill` (it must reach
  // `linkTitle` and the link chip whole); it is capped only here, where it is
  // drawn as a title — same bound an ordinary long paste's first line gets.
  const value = prefill === null ? '' : prefill.kind === 'text' ? prefill.title : capTitle(prefill.url);
  const note = prefill?.kind === 'text' ? prefill.note : '';

  // ⚠️ SET BEFORE ANYTHING BELOW, NOT AFTER — `openQuickAdd()`'s own
  // `opened()` draws (and so calls `keepDraft()`, hence `write()` above)
  // SYNCHRONOUSLY on the way to seeding the sentence. An echo set afterwards
  // would miss that very first draw and let the untouched prefill through to
  // storage once.
  prefillEcho = { value, note: '' };

  if (readQuickAdd().open) {
    changeQuickAddValue(value, value.length);
  } else {
    openQuickAdd(value);
  }

  if (note !== '') {
    prefillEcho = { value, note };
    changeQuickAddNote(note);
  }

  if (linked) { holdQuickAddLink({ url: linked.url, title: value, asking: false }); return; }
  if (prefill === null || prefill.kind === 'text') return;

  const { url } = prefill;
  holdQuickAddLink({ url, title: value, asking: true });

  call<{ title: string | null; url: string | null } | null>('linkTitle', url)
    .catch(() => null)
    .then((found) => {
      // ⚠️ READ BEFORE ANYTHING BELOW WRITES — `QuickAddHost.tsx`'s own
      // `holdPastedLink` docblock. A second paste, or the reader typing over
      // the address, has already let go of it by the time this lands; there
      // is nothing here left to settle, and re-attaching a link the reader
      // removed would put back exactly what they took out.
      const kept = readQuickAdd().link;

      if (kept === null || kept.url !== url) return;

      const landedAt = found?.url ?? url;
      const title = found?.title ?? null;
      // Compared against the DRAWN (capped) value — what the box actually
      // still shows, not the full address this closure holds.
      const stillPasted = readQuickAdd().value === value;

      holdQuickAddLink({ url: landedAt, title: title ?? kept.title, asking: false });

      if (title !== null && stillPasted) {
        prefillEcho = { value: title, note: '' };
        changeQuickAddValue(title, title.length);
      }
    });
}

async function start(): Promise<void> {
  // Main's locale (B2), before a word is drawn; English when main never loaded one.
  await applyLocale(mirroredLocale(), { mirror: false }).catch(() => undefined);
  await listenToMain(DRAFT_KEY);
  await win.listen<string>(LOCALE_CHANGED, async ({ payload }) => {
    if (payload === desktopLocale()) return;
    await applyLocale(payload, { mirror: false }).catch(() => undefined);
    setQuickAddChrome(quickAddChrome[desktopLocale()] ?? quickAddChrome.en);
    localeHeard.forEach(listener => listener());
  });
  configureQuickAddPort(port);
  setQuickAddChrome(quickAddChrome[desktopLocale()] ?? quickAddChrome.en);
  // S3a/M3: what THIS window's opening was asked to carry — main's memory,
  // never storage (`quickRelay.ts`'s `pendingPrefill`).
  applyPrefill(await call<PrefillPayload>('takePrefill').catch(() => null));
  showFiles(await call<string[]>('takeFiles').catch(() => []));
  // A later ⌃⌥V while this window is already open: main cannot re-run
  // `start()`, so it tells this window directly instead.
  await win.listen<{ prefill: PrefillPayload; files?: string[] }>('quick:prefill', ({ payload }) => {
    applyPrefill(payload.prefill);
    showFiles(payload.files ?? []);
  });
  // Every close — a made task, the ✕, the backdrop, Escape — is the window's.
  // A box closed with files still listed (Escape, the ✕) keeps none: main
  // forgets them unread. After a save main has already taken them.
  subscribeQuickAdd(() => {
    if (readQuickAdd().open) return;
    if (serviceFiles.length > 0) showFiles([], true);
    void win.close();
  });
  // A rounded card on a transparent window (`lib.rs`'s `quick_open`).
  document.documentElement.classList.add('quick-task');
  createRoot(document.getElementById('root')!).render(
    <StrictMode><DesktopTheme><Quick /></DesktopTheme></StrictMode>,
  );
  fit();
}

export const started = start();
