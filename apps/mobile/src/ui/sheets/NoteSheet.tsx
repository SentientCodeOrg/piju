/**
 * One note, read and — D21 — written.
 *
 * ⚠️ NOTES ARE WRITABLE. The earlier cut of this file read "a sheet rather
 * than a screen, and read-only, for the reason `NotesScreen` gives: the feed
 * carries notes and the command vocabulary does not." That premise was
 * stale: `note.create`/`note.update`/`note.delete` are registered
 * (`TaskCommandRegistry.php:135-137`), wrapped in core
 * (`actions/write.ts`'s own `createNote`/`editNote`/`deleteNote`) and already
 * sent by the desktop (`apps/desktop/src/actions/commands.ts:225-234`).
 * Writing one was UI-only work; this sheet is that UI.
 *
 * ⚠️ SAVE-ON-CLOSE, LIKE THE TASK DRAWER — not a separate Save button. The
 * ✕ is the one way out this sheet has ever had, and it now flushes the body
 * and saves whatever changed before calling `onClose`, the same shape
 * `DrawerSheet`'s own `closing()` uses for its title.
 *
 * ⚠️ A BODY SAVE CARRIES ITS BASE, AND A STALE ONE FORKS (dev-docs/
 * 2026-09-30-notes-improvements.md D1, D3). `from` is the stored body the
 * editor was seeded from — captured once, so a pull moving the store under
 * the open sheet does not move it. When someone else saved first, the server
 * keeps their text and puts this one in a copy; settle fires `onNoteAdopted`
 * with the original's (positive) id, and the sheet follows the copy before
 * it saves again and says so. No conflict dialog.
 *
 * ⚠️ IN A LIVE ROOM THE ROOM STORES THE BODY (`dev-docs/2026-10-06-phone-live-editing-plan.md` M4, M5): the ✕
 * saves a renamed title and leaves, the ✓ saves the title alone, and a body goes out only as the page's `left`
 * or the relay's receipt says Node lacks it (`useRoomDraft`).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Clipboard, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useNavigation, usePreventRemove, type NavigationAction } from '@react-navigation/native';

import { Glyph, ICON, type IconName } from '../icons';
import { ApplyButton, GlassButton } from './SheetHeader';
import { colour, radius, space, text, themed } from '../theme';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { useApp, useView } from '../state';
import { datedDay } from '@piju/core/when/format';
import { createNote, deleteNote, editNote, pinNote, removeAttachment } from '@piju/core/actions/write';
import { storedPeople } from '@piju/core/store/store';
import { onNoteAdopted } from '@piju/core/store/apply';
import { backlinks } from '@piju/core/view/backlinks';
import { renderWithHeadings } from '@piju/core/prose/html';
import { openHref } from '../openHref';
import { useNotice } from '../parts';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { RichEditorView, belowFloor, type Left, type RichEditorHandle } from '../editor/RichEditorView';
import { useRoomDraft } from '../editor/useRoomDraft';
import { EditorToolbar } from '../editor/EditorToolbar';
import { useKeyboardState } from 'react-native-keyboard-controller';
import type { Command } from '../editor/bridge';
import { noteFiles, type AttachedFile } from '@piju/core/view/notes';
import type { Db } from '@piju/core/store/db';
import { entries } from '@piju/core/store/queue';
import { PRESENCE_EVERY, later, writeFreshNote } from '@piju/core/store/freshNote';
import { notePresence, post, read, type SpaceOption } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { NoteHistory, useNoteHistory, type NoteHistoryPort, type NoteHistoryVersion } from '@piju/ui/components/app/NoteHistory';
import { NoteAiPanel, noteAiMenu, useNoteAi, type NoteAiKind, type NoteAiPort } from '@piju/ui/components/app/NoteAiPanel';
import { embedsAttachmentImage } from '@piju/core/prose/attachmentImages';
import { SharedTokens } from '../SharedTokens';
import { shareExport, sharePublicly, type ExportFormat, type Host } from '../noteShare';
import { reportContent } from '../reportContent';
import { strings } from '../strings';
import { MoreMenu, TitleMenu } from '../MoreMenu';
import { attachToNote } from '../attach';
import { deviceRandomBytes } from '../platform';
import { useSheet } from './host';
import type { ChoiceSheetProps } from './ChoiceSheet';
import { CORNER, ContextMenu, pointOf, type Anchor, type MenuGroup, type MenuItem } from './ContextMenu';
import { useFileOpener } from '../useFileOpener';
import type { AttachmentNotice } from '../TaskAttachments';
import type { JournalDraft, NoteRoute } from '../journal';
import { NoteJournalHeader } from './NoteJournalHeader';

/**
 * H1 (fix round): a fresh note's `body` is a real SQL `NULL`, not an empty
 * string — `notes.body` takes no default. Answering `null` for THAT (rather
 * than for "no such row") read as "still loading" downstream forever, and no
 * editor ever mounted. `{ text, spaceId }` also carries M3's own read: the
 * note's board, off the SAME row, for the rich editor's mentions/wiki-link
 * pickers — a second query for one column nobody asked to see loading twice.
 */
interface NoteBody {
  text: string;
  spaceId: number | null;
  /** `Y-m-d`: this is the reader's note for that day (daily-note plan D1) — the sheet draws the day's header. */
  journalDay: string | null;
}

async function bodyOf(db: Db, tenantId: number, id: number): Promise<NoteBody | null> {
  const row = await db.get<{ body: string | null; space_id: number | null; journal_day: string | null }>(
    'select body, space_id, journal_day from notes where tenant_id = ? and id = ?',
    [tenantId, id]
  );

  return row ? { text: row.body ?? '', spaceId: row.space_id, journalDay: row.journal_day ?? null } : null;
}

/**
 * No `Modal` of its own: the root-stack `note` route is a `formSheet` (D20).
 *
 * ⚠️ `canEdit` IS OPTIONAL AND DEFAULTS TRUE — the per-board Notes screen
 * has never set it (every note it opens comes off a board this screen
 * assumed writable), and the `notes` tab's spanning screen is the one caller
 * that ever sends `false`, for a row on a board it may only view.
 */
/** What a note's "Make tasks" hands Plan with AI (D6): the note's text, and its board when it has one. */
export interface MakeTasksSeed { text: string; tenantId: number; spaceId: number | null }

/** The server's sentence off a refused online call, else `fallback`. */
function said(error: unknown, fallback: string): string {
  const body = (error as { body?: { message?: unknown; error?: unknown } } | null)?.body;
  const text = typeof body?.message === 'string' ? body.message : typeof body?.error === 'string' ? body.error : '';

  return text !== '' ? text : fallback;
}

/** How long a full-screen modal takes to slide away on iOS, before an Alert may present (`DrawerSheet`'s own). */
const PREVIEW_GONE_MS = 500;

export function NoteSheet({ note: opened, onClose, onMakeTasks, onOpenJournal }: {
  /**
   * `draft`: a day with no note yet (daily-note plan D1) — the sheet shows its title and template, WRITES NOTHING, and
   * the first change makes the note (`createNote` with `journalDay`, never a folder); from then on it is that note's sheet.
   */
  note: NoteRoute;
  onClose: () => void;
  /** A note's "Make tasks" (D6): the sheet closes, saved, and the host opens Plan with AI seeded. Absent: no row. */
  onMakeTasks?: (seed: MakeTasksSeed) => void;
  /** A day note's arrows: the neighbour day's note, or its draft (`Shell.openJournal`). Absent: a day note draws no header. */
  onOpenJournal?: (day: string) => void;
}): React.ReactElement {
  // ⚠️ A NOTE MADE ON THIS DEVICE OPENS BY ITS LOCAL `-seq`, and the push
  // that follows renames it (`adoptNoteWithin`): every read and write after
  // that names the server's id, or the save goes out against a note that no
  // longer exists and is refused (desktop's `Notes.tsx` follows it the same way).
  // A FORK ARRIVES THE SAME WAY with a positive `local` (the original's id):
  // the person's text now lives in the copy, so the sheet moves there too.
  const [id, setId] = useState(opened.id);
  const [forked, setForked] = useState(false);
  const app = useApp();
  const navigation = useNavigation();
  useEffect(() => onNoteAdopted((tenantId, local, real) => {
    if (tenantId !== opened.tenantId || local !== id) return;
    setId(real);
    // The route too, or a later `openJournal` answering the real id matches no open route and stacks a second sheet.
    if (local < 0) { navigation.setParams({ id: real } as never); return; }
    setForked(true);
    // The copy's own title ("… (‹writer›'s version)"), unless one is being typed.
    void app.db.get<{ title: string }>('select title from notes where tenant_id = ? and id = ?', [tenantId, real])
      .then((row) => { if (row && !titleDirty.current) { savedTitle.current = row.title; setTitle(row.title); } });
  }), [opened.tenantId, id, app.db, navigation]);
  const note = id === opened.id ? opened : { ...opened, id };
  // A day with no note yet, until its first change makes one (`create` below, which moves `id` on).
  const drafting = opened.draft !== undefined && id === opened.id;
  const draftBody = useMemo<NoteBody | null>(
    () => (opened.draft ? { text: opened.draft.body, spaceId: opened.draft.spaceId, journalDay: opened.draft.day } : null),
    [opened.draft],
  );
  const detailLabels = taskDetailLabels(app.locale);
  const noteWords = surfaceLabels(app.locale).notes;
  const [full, setFull] = useState(false);
  // Full screen is the route's own top detent alone (Shell's `note` route: [0.6, 1]).
  const toggleFull = () => {
    navigation.setOptions({ sheetAllowedDetents: full ? [0.6, 1] : [1] });
    setFull(!full);
  };
  const canEdit = note.canEdit !== false;
  // Owner: pinning lives in the head, a press away — not a mark beside the title.
  const [pinned, setPinned] = useState(note.pinned);
  useEffect(() => setPinned(note.pinned), [note.pinned]);
  const togglePin = (): void => {
    const next = !pinned;
    setPinned(next);
    void pinNote(app.db, note.tenantId, note.id, next).then(() => app.touch(), () => { setPinned(!next); setError(words.saveFailed); });
  };
  // The keyboard's real height, as the OS reports it for any keyboard (Apple,
  // Gboard, a third party's; Android's navigation bar included) —
  // react-native-keyboard-controller. The sheet ends at the screen's bottom,
  // so padding it by that height sets the format bar on the keyboard's top.
  const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  const keyboardUp = keyboard > 0;
  // Owner: the format bar is for editing, not reading — it comes up with the
  // keyboard, and not for the title, which it does not format.
  const [inTitle, setInTitle] = useState(false);
  const formatting = keyboardUp && !inTitle;
  const row = useView((held) => bodyOf(held.db, note.tenantId, note.id), [note.tenantId, note.id]);
  // ⚠️ A DRAFT KEEPS ITS OWN BODY UNTIL THE NEW ROW IS READ: `null` here would unmount the editor mid-word.
  const stored = row ?? draftBody;
  // M3: the workspace directory, for the rich editor's @-mention and `/`
  // pickers — the same read `DrawerSheet`'s own composer already does. Kept
  // whole: an existing mention off the note's board still needs a name.
  const people = useView((held) => storedPeople(held.db, note.tenantId), [note.tenantId]) ?? [];
  // ⚠️ THE NOTE'S OWN BOARD — @-mention OFFERS are narrowed to who can see it
  // (`TaskService::assign`'s `canView`); a boardless note (`stored.spaceId`
  // null) offers everybody, same as an older server's row.
  const boardPeople = useView(
    (held) => (stored?.spaceId != null ? storedPeople(held.db, note.tenantId, stored.spaceId) : Promise.resolve(null)),
    [note.tenantId, stored?.spaceId]
  );
  // Loading, same as a boardless note: no filter yet, rather than everyone briefly vanishing.
  const mentionPeople = people.map((one) => ({ ...one, onBoard: !boardPeople || boardPeople.some((p) => p.id === one.id) }));
  const words = richEditorChrome[app.locale] ?? richEditorChrome.en;
  const mine = mobileLabels(app.locale);
  // D7: what points here, and the note's own headings (≥ 2, the desktop's rule).
  const linkedFrom = useView((held) => backlinks(held.db, note.tenantId, note.id), [note.tenantId, note.id]) ?? [];
  // Owner: shut until asked for — the phone's screen is the note's.
  // R16: the note's own files — the phone has no Files screen, so a removal lives here.
  const files = useView((held) => noteFiles(held.db, note.tenantId, note.id), [note.tenantId, note.id]) ?? [];
  const online = !app.offline && !!app.transport && note.id > 0;

  const [title, setTitle] = useState(note.title);
  /** The title as last written — the opened one, then each save's. A rename back to it after a ✓ is a change too. */
  const savedTitle = useRef(note.title);
  const titleDirty = useRef(false);
  const editor = useRef<RichEditorHandle>(null);
  const [floor, setFloor] = useState(belowFloor);
  const [baseline, setBaseline] = useState<string | null>(null);
  /** The stored body the editor started from — every body save's `from` (see the docblock). */
  const from = useRef('');
  const [markdown, setMarkdown] = useState('');
  /** M4, M5: the live room this box may be bound to, and what Node may lack of it. */
  const room = useRoomDraft();
  /** The last `stored`'s stamp: the ping's `seen` (M5). */
  const storedAt = useRef<string | null>(null);
  // While bound `markdown` is the display text, a peer's `text` too (§3.2): the headings and the RTF offer follow it.
  const source = baseline !== null ? markdown : stored?.text ?? '';
  const headings = useMemo(() => {
    const { headings: found } = renderWithHeadings(source, { mention: () => null, unknown: '', anchorPrefix: 'n-' });

    return found.length < 2 ? [] : found;
  }, [source]);
  const [active, setActive] = useState<readonly Command[]>([]);
  /** The editor's key: bumped to re-seed it from the store (a restore, fresh text, an AI insert). */
  const [generation, setGeneration] = useState(0);
  const focused = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The head's line after an explicit Save: `Saving…`, then `Saved` for a moment. */
  const [saveState, setSaveState] = useState<'saving' | 'saved' | null>(null);
  const savingNow = useRef(false);
  const [error, setError] = useState<string | null>(null);
  /** H2: a navigation this sheet held back (swipe, Android back) — dispatched once `save()` lands, `DrawerSheet.tsx`'s own `closing()` shape. */
  const pendingNav = useRef<NavigationAction | null>(null);
  const released = useRef(false);

  // Below the floor the plain field opens on the stored text, which is its baseline.
  useEffect(() => {
    if (floor && stored !== null && baseline === null) {
      from.current = stored.text;
      setBaseline(stored.text);
      setMarkdown(stored.text);
    }
  }, [floor, stored, baseline]);

  /**
   * Re-seed from the store once it holds `text`: the editor remounts on it and
   * `from` becomes that text, so the next save's base is what is shown. Only
   * on that exact text — a pull landing later never throws away typing.
   */
  const wantText = useRef<string | null>(null);
  const remount = (): void => {
    // ⚠️ NEVER WHILE BOUND: the room folds a restore or fresh text in itself (M4), and a new box would join again.
    if (room.now.current.bound) return;
    setBaseline(null);
    setMarkdown('');
    setGeneration((at) => at + 1);
  };
  useEffect(() => {
    if (wantText.current === null || stored?.text !== wantText.current) return;
    wantText.current = null;
    remount();
  }, [stored?.text]);
  const reload = (text: string): void => {
    if (stored?.text === text) {
      remount();

      return;
    }
    wantText.current = text;
    app.touch();
  };

  /**
   * 2nd fix round, HIGH: `released` must be set on BOTH ways out. Only the
   * held-navigation branch set it before; a bare ✕ (`pendingNav.current ===
   * null`) saved, then `usePreventRemove` — still armed, since `released`
   * stayed false — intercepted `onClose()`'s OWN removal a moment later and
   * held it forever (nothing left to dispatch, `savingNow` never released
   * either since that removal never reached here again).
   */
  const finish = (): void => {
    const action = pendingNav.current;
    pendingNav.current = null;
    released.current = true;

    if (action) navigation.dispatch(action); else onClose();
  };

  /**
   * H2 (2nd fix round: widened): held whenever the editor has seeded at all
   * (`baseline !== null`) — even before a single keystroke reached
   * `markdown` — or the title is dirty. A swipe in the gap between the
   * webview mounting and its first `input` used to slip through this guard
   * and lose whatever landed there; `save()` already closes at once when it
   * finds nothing actually changed, so holding a touch more often costs
   * nothing.
   */
  const changed = titleDirty.current || baseline !== null;
  // ⚠️ ANDROID CANNOT HOLD THE SHEET: its bottom sheet is always draggable
  // and hideable (react-native-screens' SheetDelegate), so a swipe removes it
  // natively and a held removal left JS state behind ("removed natively but
  // didn't get removed from JS state"). There, nothing is held — the leaving
  // write below goes out as the sheet goes.
  const holds = Platform.OS !== 'android';
  usePreventRemove(holds && !released.current && changed, ({ data }) => {
    pendingNav.current = data.action;
    void save();
  });

  /**
   * Android's way out (see `holds`): whatever changed is written as the sheet
   * leaves, from the text the editor has already reported — no flush, since
   * the webview is going with it. The queue write outlives the sheet.
   */
  const latest = useRef({ title, markdown, baseline });
  latest.current = { title, markdown, baseline };
  useEffect(() => {
    if (holds) return undefined;

    return navigation.addListener('beforeRemove', () => {
      if (released.current) return;
      const { title: typed, markdown: now, baseline: was } = latest.current;
      const trimmed = typed.trim();
      const wantTitle = titleDirty.current && trimmed !== '' && trimmed !== savedTitle.current ? trimmed : undefined;
      // ⚠️ BOUND, NO BODY HERE: the box's unmount closes its sockets, and the receipt saves the draft only if Node lacks it (M12).
      const wantBody = was !== null && now !== was && !room.now.current.bound ? now : undefined;

      if (wantTitle === undefined && wantBody === undefined) return;
      // A page that came back holds its draft until its own room: this body carries it, the receipt must not (M12).
      if (wantBody !== undefined) room.take();
      void target(wantTitle, wantBody).then((at) => editNote(app.db, note.tenantId, at, {
        ...(wantTitle !== undefined ? { title: wantTitle } : {}),
        ...(wantBody !== undefined ? { body: wantBody } : {}),
      }, undefined, { body: from.current })).then(() => app.touch());
    });
  }, [navigation, holds, app, note.tenantId, note.id, note.title, drafting]);

  /**
   * A draft's one write (daily-note plan D1): the first change makes the day's note with what is typed so far — title,
   * body and `journalDay`, never a folder (the server files it in Journal). Once, however often it is asked. Answers
   * the note's local id, and the sheet is that note's from here on — the route too, so a second `openJournal(day)` pops
   * back to this sheet instead of stacking another over it.
   */
  const made = useRef<Promise<number> | null>(null);
  const create = (name: string, body: string): Promise<number> => {
    const draft = opened.draft as JournalDraft;

    if (made.current === null) {
      made.current = createNote(app.db, note.tenantId, { spaceId: draft.spaceId, title: name, body, journalDay: draft.day }, Date.now(), deviceRandomBytes)
        .then(({ seq }) => {
          savedTitle.current = name;
          from.current = body;
          latest.current.baseline = body;
          setBaseline(body);
          setId(-seq);
          navigation.setParams({ id: -seq, draft: undefined } as never);
          app.touch();

          return -seq;
        }, (failure: unknown) => { made.current = null; throw failure; });
    }

    return made.current;
  };
  /** Where a write goes: a draft's first write makes the note (a save that beats the effect below to it does too). */
  const target = (name?: string, body?: string): Promise<number> =>
    (drafting ? create(name ?? opened.title, body ?? latest.current.baseline ?? '') : Promise.resolve(note.id));
  // The first change: a typed title (not blank, not the day it opened on) or a body the editor reports differently from its seed.
  useEffect(() => {
    if (!drafting || baseline === null || made.current !== null) return;
    const typed = title.trim();

    if (markdown !== baseline || (titleDirty.current && typed !== '' && typed !== opened.title)) {
      void create(typed || opened.title, markdown).catch(() => setError(words.saveFailed));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafting, title, markdown, baseline]);

  /** A body save with its base; `fork`: text a room never stored, kept as a copy unless the note already says it. */
  const saveBody = (text: string, base: string, fork?: boolean) => (fork
    ? editNote(app.db, note.tenantId, note.id, { body: text }, undefined, { body: base }, true)
    : editNote(app.db, note.tenantId, note.id, { body: text }, undefined, { body: base }));

  /**
   * The room's answers (M4, M5). `stored` is the server's word: the base of the next local edit, the local row
   * (with the row's own title), and the ping's `seen`. A room Node ended (`room{bound:false}` with no `leave` of
   * ours) hands the base back to the classic save, and text it never stored goes as a copy now.
   */
  const onRoom = (on: boolean, now?: string, keep?: boolean): void => {
    room.room(on);
    if (on || now === undefined) return;
    const text = latest.current.markdown;

    from.current = now;
    latest.current.baseline = now;
    setBaseline(now);
    if (!keep || room.now.current.leaving || !canEdit) return;
    from.current = text;
    latest.current.baseline = text;
    setBaseline(text);
    void saveBody(text, now, true).then(() => app.touch());
  };
  const onStored = (markdown: string, updatedAt: string | null): void => {
    from.current = markdown;
    storedAt.current = later(storedAt.current, updatedAt);
    const { tenantId, id } = note;

    void app.db.get<{ title: string }>('select title from notes where tenant_id = ? and id = ?', [tenantId, id])
      .then((row) => row && writeFreshNote(app.db, { tenantId, id, title: row.title, body: markdown, updatedAt: updatedAt ?? new Date().toISOString() }));
  };
  /** The receipt says Node may lack the draft (M12), or a page that came back asks its first ticket (M11): a based save on its own base. */
  const undelivered = async (): Promise<unknown> => {
    const was = room.take();

    if (was === null) return undefined;
    from.current = was.markdown;
    latest.current.baseline = was.markdown;
    setBaseline(was.markdown);

    return saveBody(was.markdown, was.base).then(() => app.touch());
  };
  // A viewer's box keeps its key while bound: a store writes the row, and a remount would join again (M4).
  const viewKey = useRef('');
  if (!room.bound && stored !== null) viewKey.current = stored.text;

  const save = async (): Promise<void> => {
    if (savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    setError(null);
    // A ✓ still landing: wait for it, then read what it left (the ref, not this render's state), or the same text goes twice.
    await inflight.current?.catch(() => undefined);
    const base = latest.current.baseline;
    // An emptied title is not an instruction to blank it — `CreateNote`'s own
    // rule (`title` is `required`). Leaving it as-typed keeps the words on
    // screen for a retry rather than reverting them silently.
    const trimmedTitle = title.trim();
    const wantTitle = titleDirty.current && trimmedTitle !== '' && trimmedTitle !== savedTitle.current ? trimmedTitle : undefined;

    // ⚠️ BOUND (M4): the room stores the body. The title alone, then `leave`, and the page's `left` says what is news.
    if (room.now.current.bound) {
      let left: Left | null | undefined = null;

      try {
        if (wantTitle !== undefined) await editNote(app.db, note.tenantId, note.id, { title: wantTitle });
        room.now.current.leaving = true;
        left = await editor.current?.leave();

        // Held for Node and not acknowledged: a copy (the desktop's `kept`). Left while not synced: a based save.
        // Null (no answer by `SETTLE_WAIT` + 0.5 s): the draft stays, and the unmount's receipt decides (M12).
        if (left) room.take();
        if (left?.fork || left?.keep) await saveBody(left.text, left.stored, left.fork);
        app.touch();
        finish();
      } catch {
        room.now.current.leaving = false;
        // The page took its box back at `left`: draw it again on the words to keep, a draft on their base, as the
        // old path kept the text on a failed save. The ✕ retries them; a box that joins again queues them first (M11).
        if (left?.fork || left?.keep) {
          room.typed(left.text, left.stored);
          from.current = left.stored;
          latest.current.baseline = left.stored;
          setBaseline(left.stored);
          setMarkdown(left.text);
          setGeneration((at) => at + 1);
        }
        setError(words.saveFailed);
        savingNow.current = false;
        setSaving(false);
        pendingNav.current = null;
      }

      return;
    }

    const now = base === null ? null : ((floor ? null : await editor.current?.flush()) ?? latest.current.markdown);
    const wantBody = now !== null && now !== base ? now : undefined;

    if (wantTitle === undefined && wantBody === undefined) {
      savingNow.current = false;
      setSaving(false);
      finish();

      return;
    }

    try {
      if (wantBody !== undefined) room.take();
      await editNote(app.db, note.tenantId, await target(wantTitle, wantBody), {
        ...(wantTitle !== undefined ? { title: wantTitle } : {}),
        ...(wantBody !== undefined ? { body: wantBody } : {}),
      }, undefined, { body: from.current });
      app.touch();
      finish();
    } catch {
      setError(words.saveFailed);
      savingNow.current = false;
      setSaving(false);
      pendingNav.current = null;
    }
  };

  const confirmDelete = (): void => {
    Alert.alert(noteWords.confirmDelete, undefined, [
      { text: words.page.cancel, style: 'cancel' },
      {
        text: noteWords.delete,
        style: 'destructive',
        onPress: () => {
          released.current = true;
          // Bound, the unmount's receipt would queue the draft onto a deleted note.
          room.take();
          void deleteNote(app.db, note.tenantId, note.id).then(() => { app.touch(); onClose(); });
        },
      },
    ]);
  };

  /** Whether this note's own edit still waits in the queue — the server would read the older text. */
  const queued = async (): Promise<boolean> =>
    (await entries(app.db, note.tenantId)).some((entry) => entry.type === 'note.update' && entry.args.note_id === note.id);

  /**
   * Before the server reads or replaces the body (History's restore, AI): the
   * sheet's own text is saved first, with its base, and pushed. Answers that
   * text, and whether anything of this note is still queued — then the act
   * says "syncing" rather than working on an older copy (the desktop's rule).
   */
  const settle = async (): Promise<{ body: string; ok: boolean }> => {
    const now = baseline === null ? stored?.text ?? '' : ((floor ? null : await editor.current?.flush()) ?? markdown);
    // ⚠️ BOUND, NO BODY SAVE (M4): Node acknowledges it, and the server flushes the room before it reads (§5.3).
    const inRoom = room.now.current.bound;
    const wantBody = !inRoom && baseline !== null && now !== baseline;
    // A renamed title goes too — Make tasks closes the sheet past its own close-save, and a template copies the title.
    const typed = title.trim();
    const wantTitle = titleDirty.current && typed !== '' && typed !== savedTitle.current;

    if (wantBody || wantTitle) {
      if (wantBody) room.take();
      await editNote(app.db, note.tenantId, await target(wantTitle ? typed : undefined, wantBody ? now : undefined), {
        ...(wantTitle ? { title: typed } : {}),
        ...(wantBody ? { body: now } : {}),
      }, undefined, { body: from.current });
      if (wantTitle) {
        titleDirty.current = false;
        savedTitle.current = typed;
      }
      if (wantBody) {
        from.current = now;
        latest.current.baseline = now;
        setBaseline(now);
      }
      app.touch();
    }
    if (inRoom) await room.settled();
    if (await queued()) await app.syncAfter().catch(() => undefined);

    return { body: now, ok: !(await queued()) };
  };

  /** Owner: an explicit Save that keeps the sheet open — the ✕ still saves on the way out. */
  // Bound, the body is the room's: the ✓ saves a title alone (M4).
  const dirty = canEdit && ((titleDirty.current && title.trim() !== '' && title.trim() !== savedTitle.current) || (!room.bound && baseline !== null && markdown !== baseline));
  const inflight = useRef<Promise<unknown> | null>(null);
  const saveNow = async (): Promise<void> => {
    setSaveState('saving');
    setError(null);
    const run = settle();
    inflight.current = run;
    try {
      await run;
      setSaveState('saved');
      setTimeout(() => setSaveState((was) => (was === 'saved' ? null : was)), 2000);
    } catch {
      setSaveState(null);
      setError(words.saveFailed);
    } finally {
      inflight.current = null;
    }
  };

  // Ports read the sheet as it is NOW: the hooks below keep one port for the sheet's life.
  const acts = useRef({ settle, reload, setError, setNotice });
  acts.current = { settle, reload, setError, setNotice };

  /** History (D2): online reads; a restore saves this sheet's text first, then pulls and re-seeds. */
  const historyPort = useMemo<NoteHistoryPort<string>>(() => ({
    list: async (id) => (app.transport ? (await read<{ versions: NoteHistoryVersion[] }>(app.transport, `notes/${id}/versions`)).versions : []),
    show: async (id, version) => {
      if (!app.transport) throw new Error('offline');

      return (await read<{ body: string }>(app.transport, `notes/${id}/versions/${version}`)).body;
    },
    restore: async (id, version) => {
      const { settle: settleNow, reload: reloadNow, setError: fail, setNotice: tell } = acts.current;

      if (!app.transport) return false;
      if (!(await settleNow()).ok) { fail(mine.syncing); return false; }
      try {
        await post(app.transport, note.tenantId, `notes/${id}/versions/${version}/restore`, {}, mintIdempotencyKey(deviceRandomBytes));
      } catch (failure) {
        fail(said(failure, words.saveFailed));
        return false;
      }
      await app.syncAfter().catch(() => undefined);
      const restored = await bodyOf(app.db, note.tenantId, id);
      if (restored) reloadNow(restored.text);
      tell(mine.noteVersionRestored);
      return true;
    },
  }), [app, note.tenantId]);
  const history = useNoteHistory(historyPort);
  const historyOpen = online && history.noteId === note.id;

  /** AI (D6): the note's workspace's two switches decide what the menu draws; online only. */
  const [aiOn, setAiOn] = useState<{ id: number; notes: boolean; tasks: boolean } | null>(null);
  useEffect(() => {
    if (!online || !app.transport) return undefined;
    let live = true;
    const id = note.id;
    void app.transport({ method: 'GET', path: `/api/v1/notes/${id}/ai`, headers: { Accept: 'application/json' } })
      .then((answer) => {
        const body = answer.body as { notes?: unknown; tasks?: unknown } | null;
        if (live && answer.status === 200 && body !== null) setAiOn({ id, notes: body.notes === true, tasks: body.tasks === true });
      })
      .catch(() => undefined);

    return () => { live = false; };
  }, [online, app.transport, note.id]);
  const aiPort = useMemo<NoteAiPort>(() => ({
    ask: async (id: number, kind: NoteAiKind, mode?: string) => {
      if (!app.transport) throw new Error(mine.needsConnection);
      try {
        const answer = await post(app.transport, note.tenantId, `notes/${id}/ai/${kind}`, kind === 'rewrite' ? { mode: mode ?? 'improve' } : {}, mintIdempotencyKey(deviceRandomBytes));

        return { text: String(answer.text ?? ''), base: String(answer.base ?? '') };
      } catch (failure) {
        throw new Error(said(failure, words.saveFailed));
      }
    },
  }), [app.transport, note.tenantId]);
  const ai = useNoteAi(aiPort);
  const aiOpen = online && ai.state?.noteId === note.id;
  /** Every AI act reads the saved text: settle first, or say the note is still syncing. */
  const aiAsk = (run: (body: string) => void): void => {
    void settle().then(({ body, ok }) => (ok ? run(body) : setError(mine.syncing)));
  };
  /** Insert / Replace: the ordinary note save, with the answer's base — a newer write forks, History undoes. */
  const aiSave = async (text: string, base: string, at: 'top' | 'all'): Promise<boolean> => {
    // ⚠️ BOUND, ONE LOCAL TRANSACTION (M4, the desktop's `prose:write`): it merges with the others' typing.
    if (room.now.current.bound) {
      const done = await editor.current?.write(text, at) ?? false;

      if (!done) setError(words.saveFailed);
      return done;
    }
    if (!(await settle()).ok) { setError(mine.syncing); return false; }
    const body = at === 'top' ? `${text}\n\n${base}` : text;
    await editNote(app.db, note.tenantId, note.id, { body }, undefined, { body: base });
    reload(body);
    return true;
  };
  const makeTasks = (body: string): void => {
    released.current = true;
    onClose();
    onMakeTasks?.({ text: body, tenantId: note.tenantId, spaceId: stored?.spaceId ?? null });
  };
  const aiMenu = online && aiOn?.id === note.id
    ? noteAiMenu(onMakeTasks ? aiOn : { ...aiOn, tasks: false }, canEdit, mine.noteAi, {
      summarise: () => aiAsk(() => ai.start(note.id, 'summary')),
      rewrite: (mode) => aiAsk(() => ai.start(note.id, 'rewrite', mode)),
      makeTasks: () => aiAsk(makeTasks),
    })
    : undefined;

  /**
   * Presence and fresh text (D5): every 10 s while the sheet is open and the
   * app in front, say whether the box has focus and ask whether the note was
   * saved since. Text the sheet already holds is adopted; other text goes into
   * a clean, unfocused sheet (the one row, as a pull writes it); otherwise the
   * sheet keeps its text and says so — a typed one's save forks.
   */
  const [editors, setEditors] = useState<string[]>([]);
  const [heldLine, setHeldLine] = useState<{ text: string; bad: boolean } | null>(null);
  const look = useRef({ title, markdown, baseline, stored: stored?.text ?? null });
  look.current = { title, markdown, baseline, stored: stored?.text ?? null };
  useEffect(() => {
    if (!online || !app.transport) return undefined;
    const transport = app.transport;
    const id = note.id;
    let gone = false;
    let seen: string | null = note.updatedAt;
    let heldAt: string | null = null;
    const state = () => {
      const now = look.current;
      const dirty = titleDirty.current || (now.baseline !== null && now.markdown !== now.baseline);

      return { ...now, dirty, focused: focused.current };
    };
    const ping = async (): Promise<void> => {
      if (AppState.currentState !== 'active') return;
      // M5: the room's stores say what the server holds, so a beat asks only for what came after the last one.
      seen = later(seen, storedAt.current);
      const before = state();
      const answer = await notePresence(transport, id, before.focused, heldAt !== null && (before.focused || before.dirty) ? heldAt : seen);
      if (gone) return;
      setEditors(answer.editors.map((one) => mine.noteEditingNow(one.name)));
      if (typeof answer.body !== 'string') { if (heldAt === null) seen = later(seen, answer.updated_at); return; }
      // ⚠️ A BOUND BOX'S ROW IS WRITTEN BY THE ROOM'S STORES (`onStored`), never by this ping, and nothing is held (M5).
      // `seen` stays: only a `stored` moves it while bound, so a body the room ends before storing is still adopted.
      if (room.now.current.bound) { heldAt = null; setHeldLine(null); return; }
      const now = state();
      const freshTitle = answer.title ?? now.title;
      const settled = (): void => { seen = later(seen, answer.updated_at); heldAt = null; setHeldLine(null); };
      // Already what the sheet holds — its own save, here or on another device.
      if ([now.markdown, now.baseline, now.stored].includes(answer.body) && freshTitle === now.title) { settled(); return; }
      const took = !now.focused && !now.dirty
        && await writeFreshNote(app.db, { tenantId: note.tenantId, id, title: freshTitle, body: answer.body, updatedAt: answer.updated_at, updatedBy: answer.updated_by });
      if (gone) return;
      if (!took) {
        heldAt = answer.updated_at;
        const forks = now.dirty || !now.focused;
        setHeldLine({ text: forks ? mine.noteChangedElsewhere(answer.updated_by_name) : mine.noteChangedIdle, bad: forks });
        return;
      }
      settled();
      savedTitle.current = freshTitle;
      setTitle(freshTitle);
      acts.current.reload(answer.body);
    };
    // A failed ping is a missed beat, never an error the reader sees.
    const beat = (): void => { void ping().catch(() => undefined); };
    beat();
    const timer = setInterval(beat, PRESENCE_EVERY);
    const front = AppState.addEventListener('change', (now) => { if (now === 'active') beat(); });

    return () => {
      gone = true;
      clearInterval(timer);
      front.remove();
      setEditors([]);
      setHeldLine(null);
    };
    // The sheet's note alone: what it holds is read through `look` at each beat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, app.transport, note.id, note.tenantId]);

  /**
   * Save as template (D3): the note's title and body as they are, under a name
   * — everyone in the workspace sees it. The sheet's text lands first, so the
   * server copies what is on screen. Rename and delete stay on web and desktop.
   */
  const [naming, setNaming] = useState<string | null>(null);
  const saveTemplate = async (name: string): Promise<void> => {
    const trimmed = name.trim();

    if (trimmed === '' || !app.transport) return;
    if (!(await settle()).ok) { setError(mine.syncing); return; }
    try {
      await post(app.transport, note.tenantId, 'notes/templates', { note_id: note.id, name: trimmed }, mintIdempotencyKey(deviceRandomBytes));
    } catch (failure) {
      setError(said(failure, words.saveFailed));
      return;
    }
    setNaming(null);
    setNotice(mine.noteTemplateSaved);
    void app.syncAfter().catch(() => undefined);
  };

  /**
   * Duplicate, Move to space and Convert to task (`NoteController::duplicate/move/toTask`): the server works on its
   * own copy, so the sheet's text lands first (Save as template's rule) and only one press is in the air at a time.
   * The task's twin is `TaskActions`' `online()`, which is bound to a task id and the queue; a note posts through `post`.
   */
  const acting = useRef(false);
  const openChoice = useSheet<ChoiceSheetProps<number>>('choiceSheet');
  const sayNotice = useNotice();
  const act = async (verb: 'duplicate' | 'move' | 'to-task', body: Record<string, unknown>, then: (answer: Record<string, unknown>) => Promise<void>): Promise<void> => {
    if (acting.current || !app.transport) return;
    acting.current = true;
    try {
      if (!(await settle()).ok) { setError(mine.syncing); return; }
      let answer: Record<string, unknown>;
      try {
        answer = await post(app.transport, note.tenantId, `notes/${note.id}/${verb}`, body, mintIdempotencyKey(deviceRandomBytes));
      } catch (failure) {
        setError(said(failure, words.saveFailed));
        return;
      }
      await then(answer);
    } finally {
      acting.current = false;
    }
  };
  /** Close this sheet and open what the verb made, once a pull has landed it (`followTask`'s shape: two tries, then quietly give up). */
  const follow = async (table: 'notes' | 'tasks', id: number, url: string): Promise<void> => {
    for (let tries = 0; tries < 2; tries += 1) {
      await app.syncAfter().catch(() => undefined);
      if (await app.db.get(`select 1 as n from ${table} where id = ?`, [id])) {
        released.current = true;
        onClose();
        openHref(url, app.serverUrl, app.db);

        return;
      }
    }
  };
  const duplicate = (): Promise<void> => act('duplicate', {}, (made) => follow('notes', Number(made.note_id), `/notes/${Number(made.note_id)}/open`));
  const toTask = (): Promise<void> => act('to-task', {}, (made) => follow('tasks', Number(made.task_id), `/t/${Number(made.task_id)}`));
  const moveToSpace = async (): Promise<void> => {
    if (!app.transport) return;
    try {
      const { spaces } = await read<{ spaces: SpaceOption[] }>(app.transport, `notes/${note.id}/space-options`);

      if (spaces.length === 0) { setNotice(mine.noteNoOtherSpaces); return; }
      openChoice({
        title: mine.noteMoveToSpaceTitle,
        choices: spaces.map((one) => ({ value: one.id, label: one.name, detail: one.teams.map((team) => team.name).join(', ') || undefined })),
        // The note is another space's now: this sheet's board-scoped pickers and writes would name the old one, so it lets go
        // (as web and desktop do) and Shell's banner, which outlives it, says so.
        onChoose: (spaceId) => void act('move', { space_id: spaceId }, async () => {
          await app.syncAfter().catch(() => undefined);
          released.current = true;
          onClose();
          sayNotice(mine.noteMoved);
        }),
        onClose: () => {},
      });
    } catch (failure) {
      setError(said(failure, words.saveFailed));
    }
  };

  /** A file's line — `Opening…` and why it failed — and, off iOS, the row menu a chip opened. */
  const [fileNotice, setFileNotice] = useState<AttachmentNotice | null>(null);
  const [chipMenu, setChipMenu] = useState<{ groups: MenuGroup[]; at: Anchor } | null>(null);
  // A file's rows — its submenu in the Attachments chip.
  const fileMenu = (file: AttachedFile): MenuGroup[] => [{
    key: 'file',
    items: [
      { key: 'open', label: detailLabels.openFile, glyph: 'reveal', onPress: () => void openFile(file) },
      { key: 'share', label: detailLabels.shareFile, glyph: 'share', onPress: () => void shareFile(file) },
      ...(canEdit && file.canDelete === true
        ? [{ key: 'remove', label: detailLabels.removeFile, glyph: 'bin' as const, danger: true, onPress: () => removeFile(file) }]
        : []),
    ],
  }];
  // The drawer's own opener: a tap previews the file, as it does on a task.
  // ⚠️ REMOVE FROM THE PREVIEW: its route pops first, and iOS swallows an Alert raised while it is still
  // sliding away — so the ask waits, as the drawer's does (`PREVIEW_GONE_MS`).
  const { openFile, shareFile } = useFileOpener({
    tenantId: note.tenantId,
    say: setFileNotice,
    onRemove: canEdit ? (file) => { setTimeout(() => removeFile(file), Platform.OS === 'ios' ? PREVIEW_GONE_MS : 0); } : undefined,
  });
  /** R16: a note's file comes off it here — a queued `attachment.delete`, like the drawer's. */
  const removeFile = (file: AttachedFile): void => {
    if (file.canDelete !== true) return;
    Alert.alert(file.name, undefined, [
      { text: words.page.cancel, style: 'cancel' },
      { text: detailLabels.deleteFile, style: 'destructive', onPress: () => void removeAttachment(app.db, note.tenantId, file.id).then(() => app.touch()) },
    ]);
  };

  /**
   * Share (online only): a file for the share sheet, or a public link. A download waits for
   * this note's own queued edit to land — the server would export the older text.
   */
  // Only the board's owner may publish: the share read answers 200 to them and a refusal to the rest.
  const [ownerOf, setOwnerOf] = useState<number | null>(null);
  const checkOwner = (): void => {
    if (!online || !app.transport) return;
    const id = note.id;
    void read(app.transport, `notes/${id}/share`).then(() => setOwnerOf(id), () => setOwnerOf(null));
  };
  useEffect(checkOwner, [online, app.transport, note.id]);
  const host = (): Host => ({
    transport: app.transport as NonNullable<typeof app.transport>,
    serverUrl: app.serverUrl,
    token: app.pairing?.token ?? null,
    tenantId: note.tenantId,
    tell: (message) => setNotice(message === '' ? null : message),
    fail: setError,
    cancel: detailLabels.confirmCancel,
    failed: detailLabels.openFileFailed,
    offline: mine.needsConnection,
    busy: detailLabels.openingFile,
    revoked: mine.noteShareRevoked,
    changed: () => { checkOwner(); void app.syncAfter().catch(() => undefined); },
    labels: { unpaired: detailLabels.openFileUnpaired, refused: detailLabels.openFileRefused, gone: detailLabels.fileGone, failed: detailLabels.openFileFailed },
  });
  const download = async (format: ExportFormat): Promise<void> => {
    const settled = await settle();
    if (!settled.ok) { setError(mine.noteDownloadPending); return; }
    // RTF cannot carry an image the note embeds; the row was drawn from the last render, this is the live text.
    if (format === 'rtf' && embedsAttachmentImage(settled.body)) { setError(detailLabels.openFileFailed); return; }
    await shareExport(host(), `notes/${note.id}/download?format=${format}`, title.trim() || note.title, format);
  };
  const share: MenuItem = {
    key: 'share', label: mine.noteShare, glyph: 'share', onPress: () => {},
    disabled: !online, detail: online ? undefined : mine.needsConnection,
    submenu: [
      ...(ownerOf === note.id ? [{ key: 'share-public', label: mine.noteSharePublicly, onPress: () => void sharePublicly(host(), 'note', note.id) }] : []),
      { key: 'share-md', label: mine.noteDownloadMd, onPress: () => void download('md') },
      { key: 'share-docx', label: mine.noteDownloadDocx, onPress: () => void download('docx') },
      { key: 'share-odt', label: mine.noteDownloadOdt, onPress: () => void download('odt') },
      // RTF cannot carry an image the note embeds from its own attachments.
      ...(embedsAttachmentImage(source) ? [] : [{ key: 'share-rtf', label: mine.noteDownloadRtf, onPress: () => void download('rtf') }]),
    ],
  };

  // The facts row's menus: a heading reveals itself; a file opens its own Open/Share/Remove; a backlink opens.
  // Indented from the shallowest heading the note has, so an all-`##` note does not open every row with a gap.
  const top = Math.min(...headings.map((one) => one.level));
  const contents: MenuItem[] = canEdit && !floor
    ? headings.map((one, index) => ({ key: `h${index}`, label: `${'\u2003'.repeat(one.level - top)}${one.text}`, onPress: () => editor.current?.reveal(index) }))
    : [];
  const fileRows: MenuItem[] = files.map((file) => ({ key: `f${file.id}`, label: file.name, glyph: 'attach' as const, onPress: () => void openFile(file), submenu: fileMenu(file)[0]?.items }));
  const backRows: MenuItem[] = linkedFrom.map((one) => ({ key: `${one.kind}-${one.id}`, label: one.title, glyph: one.kind === 'note' ? 'note' as const : 'tick' as const, onPress: () => void openHref(one.url, app.serverUrl, app.db) }));

  // Owner (HIG): the head keeps ✕, ⋯ and a ✓ only while something is unsaved — pin and full screen live here.
  const menu: MenuGroup[] = [
    { key: 'sheet', items: [
      ...(canEdit && !drafting ? [{ key: 'pin', label: pinned ? mine.swipeUnpin : mine.swipePin, glyph: pinned ? 'unpin' as const : 'pin' as const, onPress: togglePin }] : []),
      { key: 'full-screen', label: full ? detailLabels.noteExitFullScreen : detailLabels.noteFullScreen, glyph: full ? 'exitFullScreen' as const : 'fullScreen' as const, onPress: toggleFull },
      // The internal link members open; a note this phone made has no address until its create lands.
      ...(note.id > 0 ? [{ key: 'copy-link', label: mine.noteCopyLink, glyph: 'link' as const, onPress: () => { Clipboard.setString(`${app.pairing?.baseUrl ?? app.serverUrl}/notes/${note.id}/open`); setNotice(mine.linkCopied); } }] : []),
    ] },
    ...(online ? [{ key: 'note', items: [
      { key: 'history', label: mine.noteHistory, glyph: 'restore' as const, onPress: () => history.open(note.id) },
      ...(canEdit ? [{ key: 'template', label: mine.noteSaveAsTemplate, glyph: 'copy' as const, onPress: () => setNaming(title.trim() || note.title) }] : []),
    ] }] : []),
    // Writers only; online only, like Share: dimmed and saying why, never gone.
    ...(canEdit && !drafting && note.id > 0 ? [{ key: 'note-acts', items: [
      { key: 'duplicate', label: mine.noteDuplicate, glyph: 'copy' as const, onPress: () => void duplicate() },
      // A day note stays in the journal: the server refuses its move, so it is not offered.
      ...(stored?.journalDay ? [] : [{ key: 'move-space', label: mine.noteMoveToSpace, glyph: 'board' as const, onPress: () => void moveToSpace() }]),
      { key: 'to-task', label: mine.noteToTask, glyph: 'tick' as const, onPress: () => void toTask() },
    ].map((item) => ({ ...item, disabled: !online, detail: online ? undefined : mine.needsConnection })) }] : []),
    { key: 'share', items: [share] },
    ...(aiMenu ? [{
      key: 'ai',
      title: `\u2728 ${aiMenu.label}`,
      items: [
        ...(aiMenu.summarise ? [{ key: 'ai-summary', label: aiMenu.summarise.label, glyph: 'ai' as const, onPress: aiMenu.summarise.onPress }] : []),
        ...(aiMenu.rewrite ? [{
          key: 'ai-rewrite', label: aiMenu.rewrite.label, onPress: () => {},
          submenu: aiMenu.rewrite.modes.map((mode): MenuItem => ({ key: `ai-rewrite-${mode.key}`, label: mode.label, onPress: () => aiMenu.rewrite?.onPick(mode.key) })),
        }] : []),
        ...(aiMenu.makeTasks ? [{ key: 'ai-tasks', label: aiMenu.makeTasks.label, onPress: aiMenu.makeTasks.onPress }] : []),
      ],
    }] : []),
    // A note does not say who wrote it, so it is offered wherever the workspace has somebody else in it.
    ...(online && people.length > 1 ? [{ key: 'report', items: [{ key: 'report', label: strings.report, danger: true, onPress: () => reportContent(app.transport, note.tenantId, { kind: 'note', id: note.id, text: `${title}\n\n${source}` }) }] }] : []),
    // Owner: Delete lives last in ⋯, not as its own head button.
    ...(canEdit && !drafting ? [{ key: 'delete', items: [{ key: 'delete', label: noteWords.delete, glyph: 'bin' as const, danger: true, onPress: confirmDelete }] }] : []),
  ];

  return (
      // ⚠️ NOT FLATTENED: a formSheet lays out at most 2 direct subviews
      // (RNScreens' "FormSheet with ScrollView" warning). Flattened, this
      // box's head, body and toolbar reach it as 5–7, and it draws the title
      // over the ✕ and gives the editor no height — `DisplaySheet`'s own fix.
      // ⚠️ NOT A KeyboardAvoidingView: both RN's and keyboard-controller's
      // measure this sheet's frame, and the sheet moves (0.6 → full detent)
      // as the keyboard opens — RN's under-counted, the controller's
      // `automaticOffset` over-counted by a stale position (a gap on iOS).
      <View
        collapsable={false}
        style={[styles.screen, { paddingBottom: keyboard }]}
      >
        <View style={styles.head}>
          {/* L6 (2nd fix round): NOT "Cancel" — this button SAVES, the same "no discard here" rule the whole sheet follows; `detailLabels.back` is the drawer's own identical close-that-saves label. */}
          <GlassButton testID="note-sheet-close" glyph="close" label={detailLabels.back} onPress={() => void save()} disabled={saving} />
          <View style={styles.tools}>
            {pinned ? <Glyph name="pin" size={ICON.tiny} color={colour.accentDeep} weight="fill" /> : null}
            {saveState !== null
              ? <Text testID="note-sheet-save-state" style={text.small}>{saveState === 'saving' ? mine.saving : mine.saved}</Text>
              : note.updatedAt
                ? <Text style={text.small}>{datedDay(note.updatedAt.slice(0, 10))}</Text>
                : null}
          </View>
          <View style={styles.tools}>
            <MoreMenu groups={menu} accessibilityLabel={detailLabels.moreActions} testID="note-sheet-menu" />
            {/* Owner: the sheet's ✓, only while something is unsaved (Notes' own Done) — ✕ saves too. */}
            {canEdit && (dirty || saveState === 'saving')
              ? <ApplyButton testID="note-sheet-save" label={words.page.save} disabled={saveState === 'saving'} onPress={() => void saveNow()} />
              : null}
          </View>
        </View>

        {error !== null ? <Text testID="note-sheet-error" style={[text.body, styles.error]}>{error}</Text> : null}
        {forked ? <Text testID="note-sheet-forked" style={[text.body, styles.notice]}>{mobileLabels(app.locale).noteForked}</Text> : null}
        {notice !== null ? <Text testID="note-sheet-notice" style={[text.body, styles.notice]}>{notice}</Text> : null}
        {heldLine !== null ? <Text testID="note-sheet-held" style={[text.body, heldLine.bad ? styles.error : styles.notice]}>{heldLine.text}</Text> : null}
        {editors.length > 0 ? <Text testID="note-sheet-editors" style={[text.small, styles.editors]}>{editors.join(' \u00b7 ')}</Text> : null}

        <ScrollView style={styles.body} contentContainerStyle={styles.bodyInner} keyboardShouldPersistTaps="handled">
          {/* ⚠️ ABOVE THE EDITOR, NEVER INSTEAD OF IT (the desktop's rule): the box stays mounted, its text kept. */}
          {aiOpen && ai.state ? (
            <SharedTokens>
              <NoteAiPanel
                title={ai.state.kind === 'summary' ? mine.noteAiSummarise : mine.noteAiRewrite}
                state={ai.state}
                busy={ai.busy}
                working={mine.noteAiWorking}
                actions={ai.state.kind === 'summary'
                  ? [
                    ...(canEdit ? [{ label: mine.noteAiInsertTop, onPress: () => ai.act(({ answer }) => aiSave(answer.text, answer.base, 'top')) }] : []),
                    // React Native's own clipboard module, in every shipped binary — no new native code.
                    { label: mine.noteAiCopy, tone: 'ghost' as const, onPress: () => { Clipboard.setString(ai.state?.answer?.text ?? ''); setNotice(mine.noteAiCopied); } },
                  ]
                  : canEdit ? [{ label: mine.noteAiReplace, onPress: () => ai.act(({ answer }) => aiSave(answer.text, answer.base, 'all')) }] : []}
                closeLabel={mine.close}
                onClose={ai.close}
                testID="note-sheet-ai"
              />
            </SharedTokens>
          ) : null}
          {naming !== null && online ? (
            <View testID="note-sheet-template" style={styles.panel}>
              <Text style={text.body}>{mine.noteSaveAsTemplate}</Text>
              <Text style={text.small}>{mine.noteTemplateHint}</Text>
              <TextInput
                testID="note-sheet-template-name"
                defaultValue={naming}
                onChangeText={setNaming}
                maxLength={120}
                accessibilityLabel={mine.noteTemplateName}
                placeholder={mine.noteTemplateName}
                placeholderTextColor={colour.faint}
                style={[text.body, styles.nameInput]}
              />
              <View style={styles.tools}>
                <Pressable testID="note-sheet-template-cancel" accessibilityRole="button" onPress={() => setNaming(null)}>
                  <Text style={text.body}>{words.page.cancel}</Text>
                </Pressable>
                <Pressable testID="note-sheet-template-save" accessibilityRole="button" disabled={naming.trim() === ''} onPress={() => void saveTemplate(naming)}>
                  <Text style={[text.body, styles.go]}>{mine.promptGo}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {historyOpen ? (
            <SharedTokens>
              <NoteHistory
                versions={history.versions}
                selectedId={history.selected?.id ?? null}
                selected={history.selected?.shown == null ? null : <Text style={[text.body, styles.prose]}>{history.selected.shown}</Text>}
                canRestore={canEdit}
                busy={history.busy}
                labels={{ title: mine.noteHistory, empty: mine.noteHistoryEmpty, restore: mine.noteVersionRestore, close: mine.close }}
                onSelect={history.select}
                onRestore={history.restore}
                onClose={history.close}
                testID="note-sheet-history"
              />
            </SharedTokens>
          ) : null}
          <View style={styles.title}>
            <TextInput
              testID="note-sheet-title"
              editable={canEdit}
              value={title}
              // Owner: a title is one line — it wraps, but Return moves to the body and a paste loses its breaks.
              onChangeText={(next) => { titleDirty.current = true; setTitle(next.replace(/\s*\n+\s*/g, ' ')); }}
              onFocus={() => setInTitle(true)}
              onBlur={() => setInTitle(false)}
              style={[text.title, styles.titleInput]}
              placeholder={noteWords.titlePlaceholder}
              placeholderTextColor={colour.faint}
              multiline
              submitBehavior="blurAndSubmit"
              returnKeyType="next"
              onSubmitEditing={() => editor.current?.focus(true)}
            />
          </View>

          {/* A day note's facts and arrows (daily-note plan D1), under its title and above what it holds. */}
          {stored?.journalDay && onOpenJournal ? <NoteJournalHeader day={stored.journalDay} onOpenJournal={onOpenJournal} /> : null}

          {/* Owner: what the note holds, one line under its title — each a native menu, so nothing pushes the text down. */}
          {note.folderName || contents.length > 0 || files.length > 0 || linkedFrom.length > 0 ? (
            <View testID="note-sheet-facts" style={styles.facts}>
              {note.folderName ? (
                <View style={styles.fact}>
                  <Glyph name="folder" size={ICON.tiny} color={colour.faint} />
                  <Text style={[text.small, styles.folder]} numberOfLines={1}>{note.folderName}</Text>
                </View>
              ) : null}
              {contents.length > 0 ? <FactMenu testID="note-sheet-contents" glyph="list" label={mine.noteContents} count={contents.length} groups={[{ key: 'contents', items: contents }]} open={setChipMenu} /> : null}
              {files.length > 0 ? <FactMenu testID="note-sheet-files" glyph="attach" label={mine.noteFiles} count={files.length} groups={[{ key: 'files', items: fileRows }]} open={setChipMenu} /> : null}
              {linkedFrom.length > 0 ? <FactMenu testID="note-sheet-backlinks" glyph="link" label={mine.noteBacklinks} count={linkedFrom.length} groups={[{ key: 'backlinks', items: backRows }]} open={setChipMenu} /> : null}
            </View>
          ) : null}
          {fileNotice ? (
            <Text testID={`note-sheet-file-${fileNotice.kind}`} style={[text.small, fileNotice.kind === 'error' ? styles.fileError : fileNotice.kind === 'pending' ? styles.filePending : null]}>
              {fileNotice.message}
            </Text>
          ) : null}

          {/* ponytail: a view-only board's note reads its stored text as
              plain words, no markdown — the cost of skipping a read-only
              renderer for the rich editor. Upgrade to a real read-only
              render if a board's note leans on formatting often. */}
          {/* A view-only note reads in the same page, not editable — its pictures draw as the editor's do.
              Below the floor (or until seeded) its stored words, plain. */}
          {!canEdit ? (
            stored === null ? null : floor ? <Text testID="note-sheet-body" style={[text.body, styles.prose]}>{stored.text}</Text> : (
              <RichEditorView
                // A pull or a colleague's fresh text re-seeds it: nothing here is ever typed.
                key={viewKey.current}
                readOnly
                kind="description"
                tenantId={note.tenantId}
                spaceId={stored.spaceId}
                noteId={note.id}
                stored={stored.text}
                draft={null}
                people={mentionPeople}
                cover={<Text testID="note-sheet-body" style={[text.body, styles.prose]}>{stored.text}</Text>}
                onSeeded={() => {}}
                onInput={() => {}}
                onCommit={() => {}}
                onFocus={() => {}}
                onBlur={() => {}}
                onFloor={() => setFloor(true)}
                say={setError}
                room={note.id > 0 ? { doc: 'note', id: note.id, undelivered: async () => undefined } : undefined}
                onRoom={(on) => room.room(on)}
                onStored={onStored}
              />
            )
          ) : stored !== null && !floor ? (
            <RichEditorView
              key={generation}
              ref={editor}
              bare
              kind="description"
              tenantId={note.tenantId}
              spaceId={stored.spaceId}
              noteId={note.id}
              stored={stored.text}
              // Bound, a page that comes back is seeded with the draft on its own base, else the last `stored` (M4).
              baseline={() => (room.now.current.bound ? room.now.current.draft?.base ?? from.current : baseline)}
              draft={room.bound ? room.draft?.markdown ?? null : baseline !== null && markdown !== baseline ? markdown : null}
              people={mentionPeople}
              onSeeded={(spelled) => {
                if (baseline === null) { from.current = stored.text; setBaseline(spelled); setMarkdown(spelled); return; }
                // A page that came back: a classic save before its own room is based on the draft's base (M4).
                const was = room.reseeded();

                if (was) from.current = was.base;
              }}
              onInput={(text, sent) => { setMarkdown(text); if (sent !== undefined) room.typed(text, from.current); }}
              onCommit={setMarkdown}
              onFocus={() => { focused.current = true; }}
              onBlur={() => { focused.current = false; }}
              onFloor={() => setFloor(true)}
              // A1: a file goes into the note's prose — a picture inline, anything else as a link. Online, a note the server has.
              onUpload={online ? (file) => attachToNote(app, note.tenantId, note.id, file) : undefined}
              inlineUploads
              onActive={setActive}
              say={setError}
              room={note.id > 0 ? { doc: 'note', id: note.id, undelivered } : undefined}
              onRoom={onRoom}
              onStored={onStored}
              onAcked={room.acked}
              onText={setMarkdown}
            />
          ) : stored !== null && floor ? (
            <TextInput
              key={generation}
              testID="note-sheet-body"
              multiline
              onFocus={() => { focused.current = true; }}
              onBlur={() => { focused.current = false; }}
              value={markdown}
              onChangeText={setMarkdown}
              placeholder={words.specs.description.placeholder}
              placeholderTextColor={colour.faint}
              style={[text.body, styles.prose]}
              textAlignVertical="top"
            />
          ) : null}

          {/* ⚠️ INSIDE THE SCROLL, NOT BESIDE IT: the sheet's root lays out at
              most two subviews (see its own note), and a Modal is one. */}
          {chipMenu ? (
            <ContextMenu
              afterDismiss
              at={chipMenu.at}
              closeLabel={detailLabels.close}
              groups={chipMenu.groups}
              onClose={() => setChipMenu(null)}
            />
          ) : null}
        </ScrollView>

        {canEdit && stored !== null && !floor && formatting ? (
          <EditorToolbar
            onKeyboard
            labels={words.labels}
            hideKeyboardLabel={words.page.hideKeyboard}
            active={active}
            onCommand={(what) => editor.current?.command(what)}
            onHideKeyboard={() => {
              if (editor.current && !floor) editor.current.blur();
              if (floor || !editor.current || Platform.OS === 'android') Keyboard.dismiss();
            }}
          />
        ) : null}
      </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    // ⚠️ A SHEET WITH A GRABBER, NOT A FULL-SCREEN MODAL: nothing to clear.
    paddingTop: space.xl,
    paddingBottom: space.sm,
  },
  body: { flex: 1 },
  // ⚠️ GROWS: a `bare` RichEditorView is `flex: 1` and scrolls itself — in a
  // content box sized to its children it gets no height and draws nothing.
  bodyInner: { padding: space.lg, gap: space.md, flexGrow: 1 },
  title: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  titleInput: { flex: 1, padding: 0 },
  prose: { color: colour.inkSoft, lineHeight: 23, minHeight: 200 },
  panel: { gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, marginVertical: -space.sm },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44, flexShrink: 1 },
  folder: { color: colour.inkSoft, flexShrink: 1 },
  factLabel: { color: colour.accentDeep, fontWeight: '600' },
  factCount: { color: colour.faint, fontVariant: ['tabular-nums'] },
  filePending: { color: colour.goldInk },
  fileError: { color: colour.brick },
  nameInput: { borderWidth: 1, borderColor: colour.lineStrong, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: space.sm, color: colour.ink },
  go: { color: colour.accentDeep, fontWeight: '700' },
  editors: { color: colour.accentDeep, marginHorizontal: space.lg, marginBottom: space.sm },
  notice: {
    color: colour.ink,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colour.surface2,
  },
  error: {
    color: colour.brickInk,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colour.surface2,
  },
}));

/**
 * One fact under a note's title — a word and its count that opens a menu:
 * iOS's own SwiftUI menu (`TitleMenu`, morphing out of the word), elsewhere
 * `ContextMenu` at the touch, drawn by the sheet.
 */
function FactMenu({ testID, glyph, label, count, groups, open }: {
  testID: string;
  glyph: IconName;
  label: string;
  count: number;
  groups: MenuGroup[];
  open: (menu: { groups: MenuGroup[]; at: Anchor }) => void;
}): React.ReactElement {
  // `TitleMenu` redraws on words, not acts: the live ref hands a press this render's (a renamed note's id included).
  const live = useRef(groups);
  live.current = groups;
  const face = (
    <View style={styles.fact}>
      <Glyph name={glyph} size={ICON.tiny} color={colour.accentDeep} />
      <Text style={[text.small, styles.factLabel]}>{label}</Text>
      <Text style={[text.small, styles.factCount]}>{count}</Text>
    </View>
  );

  if (Platform.OS === 'ios') return <TitleMenu groups={groups} live={live} accessibilityLabel={`${label}, ${count}`} testID={testID}>{face}</TitleMenu>;

  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}, ${count}`} onPress={(event) => open({ groups, at: pointOf(event) ?? CORNER })}>
      {face}
    </Pressable>
  );
}
