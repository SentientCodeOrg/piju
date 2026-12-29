import { useCallback, useEffect, useRef, useSyncExternalStore, type DragEvent, type ReactNode } from 'react';

import { QuickAddBox } from '@piju/ui/components/app/quickAdd/QuickAddBox';
import type { Month, Parsed } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import type { QuickAddIcon } from '@piju/ui/components/app/quickAdd/quickAddView';
import {
  acceptQuickAddOption, activateQuickAddOption, addQuickAddFiles, changeQuickAddLine, changeQuickAddNote,
  changeQuickAddValue, clearQuickAdd, clearQuickAddDate, dismissQuickAddMenu,
  dropQuickAddLink, endQuickAddDrag, enterQuickAddDrag, leaveQuickAddDrag, moveQuickAddCaret, openQuickAddPanel, openQuickAddWhen, pasteIntoQuickAdd,
  pickQuickAddBoard, pickQuickAddDay, pickQuickAddLength, pickQuickAddPriority, pickQuickAddQuickDay,
  pickQuickAddRepeat, pickQuickAddSection, pickQuickAddTime, quickAddBoardGroups, quickAddCells,
  quickAddRepeatText, quickAddVocabulary, quickAddDestinationIsDefault, quickAddVocabularyKnown, readQuickAdd, rejectQuickAddMark,
  keepQuickAddText, pickQuickAddSuggestion, removeQuickAddFile, removeQuickAddLine, stepQuickAddMonth, stepQuickAddOption, submitQuickAdd, subscribeQuickAdd,
  toggleQuickAddLabel, type QuickAddState,
} from '@piju/ui/components/app/quickAdd/quickAddState';
import { listContinuation } from '@piju/ui/components/app/quickAdd/quickAddCalc';
import { quickAddChrome } from '@piju/ui/generated/quick-add';

import { desktopLocale } from '../screens/workLabels';
import { useRegion } from '../region';
import { label as dueLabel } from './dueLabel';
import { t } from '../../../../resources/js/web/t';
import { desktopQuickAddFiles, useDesktopQuickAdd, type DesktopQuickAddContext } from './quickAddPort';

/**
 * The quick-add modal, drawn inside the host `Shell.tsx` mounts once (see
 * that slot's own docblock for why). Q4's own contents, over the shared
 * engine (`@piju/ui/components/app/quickAdd/quickAddState`) and the desktop's
 * local port (`quickAddPort.ts`) — same box the web (`resources/js/web/chrome/
 * QuickAddHost.tsx`) and the phone (`apps/mobile/src/ui/sheets/CaptureSheet.tsx`)
 * draw, ported rather than re-invented: the DOM keydown/paste choreography
 * below is the web host's, trimmed to what a webview needs and with no
 * Inertia, no `document.documentElement.lang`-driven i18n seam and no
 * pasted-link title lookup (`holdPastedLink` — this desktop has no `seams.ts`
 * to ask; a pasted URL stays a plain paste, `ponytail`, upgrade path: a
 * `POST /links/title` seam once the desktop has one).
 *
 * ⚠️ NO `quickAdd` PROP IS A VALID STATE, deliberately — `Shell.test.tsx`
 * renders this with none and still expects the dialog wrapper (role, name,
 * Escape) to work. The engine and its box are only drawn once wired.
 *
 * ⚠️ WIRED, THE ENGINE'S `state.open` IS THE ONLY TRUTH — `QuickAddHost.tsx`'s
 * `isOpen = state.open`. Shell's triggers call `openQuickAdd()`, every close
 * (`onClose`, Escape, the backdrop, the ✕, "Open it") ends in
 * `closeQuickAdd()`, and this draws whatever the engine says. A local flag
 * beside it drifted: "Open it" closed the engine and left the dialog up.
 * `unwiredOpen` is the unwired preview's own flag, read only then.
 */
export function QuickAddSlot({ unwiredOpen = false, onClose, quickAdd }: {
  unwiredOpen?: boolean;
  onClose(): void;
  quickAdd?: DesktopQuickAddContext;
}) {
  const engineOpen = useQuickAdd().open;
  const open = quickAdd ? engineOpen : unwiredOpen;

  useDesktopQuickAdd(quickAdd);

  return (
    <QuickAddDialog open={open} onClose={onClose} wired={quickAdd !== undefined} />
  );
}

function useQuickAdd(): QuickAddState {
  return useSyncExternalStore(subscribeQuickAdd, readQuickAdd, readQuickAdd);
}

const icon: QuickAddIcon = (glyph: string) => <i className={glyph} aria-hidden="true" />;

/** Monday-first, two letters each — `resources/js/web/chrome/QuickAddHost.tsx`'s `weekdayHeads()`. */
/** @param first The reader's first day of the week (plan D10, ISO 1|6|7). Defaults to Monday. */
function weekdayHeads(first: 1 | 6 | 7 = 1): string[] {
  const heads: string[] = [];
  for (let day = 0; day < 7; day += 1) {
    // 2024-01-01 was a Monday, so `1 + iso` names that weekday's date in January.
    const iso = ((first - 1 + day) % 7) + 1;
    const date = new Date(2024, 0, iso);
    try {
      heads.push(date.toLocaleDateString(desktopLocale(), { weekday: 'short' }).slice(0, 2));
    } catch {
      heads.push(String(day));
    }
  }
  return heads;
}

function monthHeading(month: Month | null): string {
  if (month === null) return '';
  try {
    return new Date(month.year, month.month - 1, 1).toLocaleDateString(desktopLocale(), { month: 'long', year: 'numeric' });
  } catch {
    return `${month.month}/${month.year}`;
  }
}

/** `⌘↵` under a webview whose `navigator.platform` still says so. */
function submitChord(): string {
  const agent = (typeof navigator === 'undefined' ? {} : navigator) as Navigator & { userAgentData?: { platform?: string } };
  const named = agent.userAgentData?.platform || agent.platform || agent.userAgent || '';
  return /mac/i.test(named) ? '⌘↵' : 'Ctrl ↵';
}

/**
 * "Tomorrow", never "2026-09-18" — `QuickAddHost.tsx`'s `datePill()` over the
 * desktop's own copy of `web/dueLabel.ts`.
 */
function datePill(parsed: Parsed | null): string | null {
  const due = parsed?.dueDate ?? null;
  return due === null ? null : dueLabel(due, key => t(key)) || due;
}

/** A drag carrying files, not a selection — `QuickAddHost.tsx`'s `carriesFiles()`. */
function carriesFiles(event: DragEvent): boolean {
  const moved = event.dataTransfer as DataTransfer | null;
  return moved !== null && Array.prototype.indexOf.call(moved.types, 'Files') !== -1;
}

/**
 * Type into the description through the browser's own undo stack when it
 * will, and by the native value setter plus an `input` event when it will not
 * (jsdom, a refused `execCommand`) — `resources/js/web/chrome/quickAddStore.ts`'s
 * `typeIntoNote()`/`browserTypes()`, copied: that module is the web's DOM
 * store and Tier A cannot carry either.
 */
function typeIntoNote(field: HTMLTextAreaElement, back: number, insert: string): void {
  const caret = field.selectionStart;
  const from = Math.max(0, caret - Math.max(0, back));
  const wanted = field.value.slice(0, from) + insert + field.value.slice(caret);

  field.setSelectionRange(from, caret);
  if (typeof document.execCommand === 'function' && document.activeElement === field) {
    try {
      document.execCommand(insert === '' ? 'delete' : 'insertText', false, insert);
    } catch { /* the field below is the proof */ }
  }
  if (field.value === wanted) return;

  const landing = from + insert.length;
  const native = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (native) native.call(field, wanted); else field.value = wanted;
  field.setSelectionRange(landing, landing);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

const TITLE_ID = 'piju-quick-add-title';
const TEST_ID = 'piju-quick-add';
const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

function titleField(root: HTMLElement | null, name: string): HTMLInputElement | null {
  if (root === null) return null;
  const quoted = name.replace(/["\\]/g, '\\$&');
  return (quoted === '' ? null : root.querySelector<HTMLInputElement>(`input[aria-label="${quoted}"]`))
    ?? root.querySelector<HTMLInputElement>('input[type="text"]');
}

/**
 * `files: false` is a host that cannot attach (the quick window, Q1): no
 * Attachment row, no picker, and a drop is refused rather than held and lost.
 */
export function QuickAddDialog({ open, onClose: close, wired, files = true, extra }: { open: boolean; onClose(): void; wired: boolean; files?: boolean; extra?: ReactNode }) {
  const state = useQuickAdd();
  const region = useRegion();
  // ⚠️ NEVER WHILE A CREATE IS ON ITS WAY: the words are still in the box (and
  // its draft) until it lands, and sending them again would file it twice.
  const onClose = useCallback(() => { if (!readQuickAdd().sending) close(); }, [close]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const caretRef = useRef<number | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);

  const bundle = quickAddChrome[desktopLocale()] ?? quickAddChrome.en;
  const titleName = bundle.labels.title;

  const caretNow = useCallback((): number | null => {
    const field = titleField(boxRef.current, titleName);
    return field === null ? null : field.selectionStart;
  }, [titleName]);

  // A caret the box states wins — the web host's own rule (⋯ → Assignee).
  const onChangeValue = useCallback((value: string, caret: number | null) => changeQuickAddValue(value, caret ?? caretNow()), [caretNow]);

  // Escape closes — on `window`'s capture, ahead of react-native-web's
  // TextInput, which stops every keydown bubbling out of the field; and only
  // with no menu or panel up, which Escape puts away first (below).
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const now = readQuickAdd();
      if (event.key === 'Escape' && !event.isComposing && now.options.length === 0 && now.panel === null) onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  // The opener, captured before the caret effect below moves focus.
  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement;
  }, [open]);

  // The caret when the sentence field draws, and after any picker writes a
  // token into it — `QuickAddHost.tsx`'s own layout effect.
  useEffect(() => {
    if (!open || !wired || !state.open) return;
    const field = titleField(boxRef.current, titleName);
    if (field === null) return;
    const at = state.caret === null ? state.value.length : state.caret;
    if (document.activeElement !== field) field.focus();
    if (caretRef.current !== at || field.selectionStart !== at) {
      caretRef.current = at;
      field.setSelectionRange(at, at);
    }
  }, [open, wired, state.open, state.caret, state.value, titleName]);

  // The caret moved without the sentence changing — a press, an arrow key.
  useEffect(() => {
    if (!open || !wired) return;
    const root = boxRef.current;
    if (root === null) return () => undefined;
    const moved = (event: Event) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement) || field.getAttribute('aria-label') !== titleName) return;
      moveQuickAddCaret(field.selectionStart);
    };
    root.addEventListener('click', moved);
    root.addEventListener('keyup', moved);
    return () => {
      root.removeEventListener('click', moved);
      root.removeEventListener('keyup', moved);
    };
  }, [open, wired, titleName]);

  // Tab stays inside the dialog.
  useEffect(() => {
    if (!open || !wired) return;
    const box = boxRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || box === null) return;
      const focusable = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, wired]);

  // Everything beside the dialog is `inert` while it is up — the web's
  // `sweepInert()`, over this shell's own children rather than `<body>`'s:
  // the dialog is not portalled here, so its siblings ARE the page.
  useEffect(() => {
    const backdrop = backdropRef.current;
    if (!open || backdrop === null || backdrop.parentElement === null) return undefined;
    const marked = Array.from(backdrop.parentElement.children).filter(
      (child): child is HTMLElement => child !== backdrop && child instanceof HTMLElement && !child.hasAttribute('inert'),
    );
    marked.forEach((child) => child.setAttribute('inert', ''));
    return () => marked.forEach((child) => child.removeAttribute('inert'));
  }, [open]);

  // Focus back where the reader left it — AFTER the inert effect, whose
  // cleanup runs first: an element inside an `inert` subtree cannot take it.
  useEffect(() => {
    if (!open) return undefined;
    return () => {
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, [open]);

  // The keyboard and the paste — `QuickAddHost.tsx`'s own four native
  // listeners, ported down to the two this webview needs: `TextInput` has no
  // `onKeyDown` on its allow-list at all, and running ahead of
  // react-native-web's own handler is what makes `preventDefault()` the only
  // arbiter of Enter (see that file's own note on the "Draft the brief @ma"
  // defect it fixes).
  useEffect(() => {
    if (!open || !wired) return;
    const root = boxRef.current;
    const box = boxRef.current;
    if (root === null) return () => undefined;

    const isSentence = (node: EventTarget | null): node is HTMLInputElement =>
      node instanceof HTMLInputElement && node.getAttribute('aria-label') === titleName;
    const noteField = (): HTMLTextAreaElement | null => (box === null ? null : box.querySelector<HTMLTextAreaElement>('textarea'));
    const mine = (event: KeyboardEvent) => { event.preventDefault(); event.stopPropagation(); };

    const onPaste = (event: Event) => {
      const paste = event as ClipboardEvent;
      const field = paste.target;
      if (!(field instanceof HTMLInputElement)) return;
      const carried = paste.clipboardData ? paste.clipboardData.getData('text/plain') : '';
      const from = typeof field.selectionStart === 'number' ? field.selectionStart : 0;
      const to = typeof field.selectionEnd === 'number' ? field.selectionEnd : from;
      if (pasteIntoQuickAdd(carried, from, to)) event.preventDefault();
    };

    const onKeyDown = (event: Event) => {
      const key = event as KeyboardEvent;
      if (key.isComposing || key.keyCode === 229) return;
      const field = key.target;

      if (isSentence(field)) {
        const now = readQuickAdd();
        const menu = now.options.length > 0;

        if (menu && (key.key === 'ArrowDown' || key.key === 'ArrowUp')) {
          mine(key);
          stepQuickAddOption(key.key === 'ArrowDown' ? 1 : -1);
          return;
        }
        if (menu && (key.key === 'Enter' || key.key === 'Tab')) {
          mine(key);
          acceptQuickAddOption(now.activeOption);
          return;
        }
        if (key.key === 'Enter') {
          mine(key);
          submitQuickAdd();
          return;
        }
        if (key.key === 'Tab' && !key.shiftKey && !key.altKey && !key.metaKey && !key.ctrlKey) {
          const note = noteField();
          if (note !== null) {
            mine(key);
            note.focus();
          }
        }
        return;
      }

      if (!(field instanceof HTMLTextAreaElement)) return;

      if (key.key === 'Tab' && key.shiftKey && !key.altKey && !key.metaKey && !key.ctrlKey) {
        const sentence = titleField(box, titleName);
        if (sentence !== null) {
          mine(key);
          sentence.focus();
        }
        return;
      }
      if (key.key === 'Enter' && (key.metaKey || key.ctrlKey)) {
        mine(key);
        submitQuickAdd();
        return;
      }
      // A plain Enter continues a Markdown list — `QuickAddHost.tsx`'s own
      // rule: never over a selection, and `preventDefault()` only when there
      // was a list line to continue.
      if (key.key === 'Enter' && !key.shiftKey && !key.altKey && field.selectionStart === field.selectionEnd) {
        const next = listContinuation(field.value, field.selectionStart);
        if (next !== null) {
          typeIntoNote(field, next.back, next.insert);
          key.preventDefault();
        }
      }
    };

    root.addEventListener('paste', onPaste);
    root.addEventListener('keydown', onKeyDown);
    return () => {
      root.removeEventListener('paste', onPaste);
      root.removeEventListener('keydown', onKeyDown);
    };
  }, [open, wired, titleName]);

  // Escape puts the sigil menu away, then a panel, before it reaches the
  // dialog's own Escape (the `window` listener above) — the same
  // layering `QuickAddHost.tsx` gives the search box over the row menu.
  useEffect(() => {
    if (!open || !wired) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const now = readQuickAdd();
      if (now.options.length > 0) {
        event.stopPropagation();
        dismissQuickAddMenu();
      } else if (now.panel !== null) {
        event.stopPropagation();
        openQuickAddPanel(now.panel);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open, wired]);

  if (!open) return null;

  return (
    <div className="app-modal-backdrop" role="dialog" aria-modal="true" data-testid="quick-add-slot" ref={backdropRef}
      {...(wired ? { 'aria-labelledby': TITLE_ID } : { 'aria-label': titleName })}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      // ⚠️ THE DROP IS THE BACKDROP'S — `QuickAddHost.tsx`'s four handlers and
      // the engine's counter: a file let go anywhere over the box is for this
      // task, and a webview that is not told so navigates to the file.
      onDragEnter={(event) => {
        if (!wired || !files || !carriesFiles(event)) return;
        event.preventDefault();
        enterQuickAddDrag();
      }}
      onDragOver={(event) => {
        if (!wired || !carriesFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = files ? 'copy' : 'none';
      }}
      onDragLeave={(event) => {
        if (!wired || !files || !carriesFiles(event)) return;
        leaveQuickAddDrag();
      }}
      onDrop={(event) => {
        if (!wired || !carriesFiles(event)) return;
        event.preventDefault();
        if (!files) return;
        endQuickAddDrag();
        if (readQuickAdd().sending) return;
        void desktopQuickAddFiles(Array.from(event.dataTransfer.files)).then(addQuickAddFiles);
      }}
    >
      {/* ⚠️ NOT A SCROLL BOX — the pickers' panels and the + menu hang
          absolutely outside it, and `.app-modal`'s `overflow-y: auto` clipped
          every one to nothing. The web's dialog: `maxHeight: '100%'`, visible. */}
      <div className="app-modal" ref={boxRef} data-testid={TEST_ID} style={{ maxHeight: '100%', overflowY: 'visible' }}>
        {wired && (
          <>
            <span id={TITLE_ID} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}>
              {state.lines !== null && state.lines.length > 1 ? bundle.labels.titleMany : bundle.labels.title}
            </span>
            <QuickAddBox
              labels={bundle.labels}
              quickWords={bundle.quickWords}
              presentation="desktop"
              icon={icon}
              weekdays={weekdayHeads(region.first)}
              timeFormat={region.clock}
              monthLabel={monthHeading(state.month)}
              filePicker={files && (
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  tabIndex={-1}
                  aria-hidden="true"
                  data-testid={`${TEST_ID}-file`}
                  onChange={(event) => {
                    const chosen = event.currentTarget.files;
                    if (chosen !== null && chosen.length > 0) {
                      void desktopQuickAddFiles(Array.from(chosen)).then(addQuickAddFiles);
                    }
                    event.currentTarget.value = '';
                  }}
                  style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
                />
              )}
              onOpenFilePicker={files ? () => fileRef.current?.click() : undefined}
              value={state.value}
              caret={state.caret}
              parsed={state.parsed}
              note={state.note}
              lines={state.lines}
              linesEpoch={state.linesEpoch}
              datePillLabel={datePill(state.parsed)}
              keysChord={submitChord()}
              destination={state.destination}
              destinationIsDefault={quickAddDestinationIsDefault()}
              vocabularyKnown={quickAddVocabularyKnown()}
              boardGroups={quickAddBoardGroups()}
              sections={quickAddVocabulary().sections}
              availableLabels={quickAddVocabulary().labels}
              people={quickAddVocabulary().admins}
              panel={state.panel}
              when={state.when}
              month={state.month}
              cells={quickAddCells(state.month, region.first)}
              repeatText={quickAddRepeatText()}
              options={state.options}
              activeOption={state.activeOption}
              suggestions={state.suggestions}
              onPickSuggestion={pickQuickAddSuggestion}
              onKeepAsText={keepQuickAddText}
              files={state.files.map((held) => ({ key: held.key, name: held.file.name, size: (held.file as { size?: number }).size ?? 0 }))}
              link={state.link}
              status={state.status}
              dropped={state.dropped}
              sending={state.sending}
              dragging={state.dragging}
              onChangeValue={onChangeValue}
              onChangeNote={changeQuickAddNote}
              onChangeLine={changeQuickAddLine}
              onRemoveLine={removeQuickAddLine}
              onOpenPanel={openQuickAddPanel}
              onOpenWhen={openQuickAddWhen}
              onStepMonth={stepQuickAddMonth}
              onPickDay={pickQuickAddDay}
              onPickQuickDay={pickQuickAddQuickDay}
              onPickTime={pickQuickAddTime}
              onPickLength={pickQuickAddLength}
              onPickRepeat={pickQuickAddRepeat}
              onPickPriority={pickQuickAddPriority}
              onPickBoard={pickQuickAddBoard}
              onPickSection={pickQuickAddSection}
              onToggleLabel={toggleQuickAddLabel}
              onAcceptOption={acceptQuickAddOption}
              onActivateOption={activateQuickAddOption}
              onClearDate={clearQuickAddDate}
              onRejectMark={rejectQuickAddMark}
              onAddFiles={(files) => void desktopQuickAddFiles(files).then(addQuickAddFiles)}
              onRemoveFile={removeQuickAddFile}
              onDropLink={dropQuickAddLink}
              onClear={clearQuickAdd}
              onClose={onClose}
              onSubmit={submitQuickAdd}
            />
            {extra}
          </>
        )}
      </div>
    </div>
  );
}
