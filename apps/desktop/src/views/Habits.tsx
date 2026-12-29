/**
 * `/habits` — the desktop's own Habits, mounted from the web's own Tier A
 * `HabitsView` over the phone's queued writers (H of
 * `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`).
 *
 * ⚠️ OFFLINE, LIKE `apps/mobile/src/ui/screens/HabitsScreen.tsx`, WHICH THIS
 * FILE MIRRORS FOR ITS WRITES. Every verb is a queued `habit.*` command
 * (`packages/core/actions/write.ts`) applied to the local store the instant
 * it is held (`store/apply.ts`'s own `habit.*` cases) — so, unlike the web's
 * `resources/js/web/screens/App/Habits.tsx`, there is no HTTP round trip to
 * overlay a reply on top of: a re-read of `habitsScreen(db)` after `touch()`
 * already carries the write. `statusOverrides`/`diaryOverrides` — the web
 * container's own HTTP-race plumbing — have no desktop equivalent, and a
 * `habit.note` write is never reflected locally at all (`apply.ts`: "a note
 * draws nothing here — the feed carries no notes"), same as the phone's
 * `todayNote: null` always.
 *
 * ⚠️ SELF-FETCHING, LIKE `Focus.tsx`/`Stats.tsx`. `DesktopWork.tsx` mounts this
 * with only `db`/`today`/`revision`; it reads `habitsScreen()` itself on every
 * `revision` bump, keyed the same way `Stats.tsx`'s own `stats` state is.
 *
 * ⚠️ THE READER'S TODAY IS THE FEED'S (`habitsScreen()`'s own `today`, `from`
 * + 42), NEVER THE DEVICE'S — falls back to the `today` prop only while no
 * habit has ever been pulled (`today === null`), the same fallback the phone
 * takes to `app.today`.
 *
 * ⚠️ QUOTES STAY ON THE WEB (`hideQuotes`): the feed carries no habit's quote
 * list, same reason the phone hides that editor.
 *
 * The rail row and its `HabitsWire.enabled` gate live in `DesktopWork.tsx` /
 * `chrome/buildChrome.ts`, not here.
 *
 * ⚠️ SHEET/PAUSE/NOTE DISMISSAL IS A TRIMMED COPY OF THE WEB'S OWN — Escape and
 * an outside `pointerdown` close each overlay (never the sheet on an outside
 * press, same "a twenty-field form is not a popover" rule), ranked sheet >
 * pause > note. Every close restores focus to whatever opened it — the web's
 * own `restoreFocus`/`overlayOpener` (`resources/js/web/screens/App/Habits.tsx`),
 * ported below.
 *
 * ⚠️ NO NOTE-DELETE UNDO TOAST. The web's only Undo is `onDeleteNote`'s
 * (`Habits.tsx`'s own `noteUndo`) — grepped for and it is the ONLY `Undo` in
 * that file, so there is nothing else here to port. It stays out: a note is
 * never reflected locally at all (see above), so there is nothing on this
 * screen an Undo could put back — a server feed change, which the phone
 * owns, would need to land first.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Db } from '@piju/core/store/db';
import {
  HabitsView, addDraftReminder, emptyHabitDraft, habitDraftFrom, habitDraftPayload, toggleDraftDay,
  type HabitDraft, type HabitsViewProps,
} from '@piju/ui/components/app/HabitsView';
import { habitsLabels } from '@piju/ui/generated/habits';
import {
  archiveHabit, checkInHabit, createHabit, noteHabit, pauseHabit, reorderHabits, skipHabit, updateHabit,
} from '@piju/core/actions/write';
import { habitsScreen, tapAmount, type HabitScreenRow } from '@piju/core/view/habits';
import { habitsCurrency } from '@piju/core/store/store';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { flash } from '../chrome/FlashHost';
import { desktopLocale } from '../screens/workLabels';

/** Fields sent together, so the server never reads one without its partner — the phone's own `TOGETHER`. */
const TOGETHER = [['frequency', 'schedule'], ['duration_kind', 'duration_days', 'ends_on']];

/** `habit.update`'s fields: every form field the reader changed — never `quotes` (see the header). */
export function changedFields(was: HabitDraft, now: HabitDraft): Record<string, unknown> {
  const before = habitDraftPayload(was);
  const after = habitDraftPayload(now);
  const changed = new Set(Object.keys(after).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key])));

  for (const group of TOGETHER) {
    if (group.some((key) => changed.has(key))) group.forEach((key) => changed.add(key));
  }
  changed.delete('quotes');

  return Object.fromEntries([...changed].map((key) => [key, after[key]]));
}

interface Sheet { mode: 'create' | 'edit'; id: number | null; opened: HabitDraft; draft: HabitDraft }

function icon(glyph: string): ReactNode {
  return <i className={glyph} aria-hidden="true" />;
}

/**
 * Focus restore, ported from the web's own `restoreFocus`/`overlayOpener`
 * (`resources/js/web/screens/App/Habits.tsx`:74/102) — an overlay closing
 * hands focus back to whatever opened it, never dropping it to `<body>`.
 */
function activeElement(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

function restoreFocus(ref: { current: HTMLElement | null }): void {
  const el = ref.current;
  ref.current = null;
  if (el !== null && document.contains(el)) el.focus();
}

/** See the web's own docblock: `RowMenu.tsx`'s `onClose()` unmounts the pressed item before this runs, so walk up to its still-mounted trigger. */
function overlayOpener(): HTMLElement | null {
  const active = activeElement();
  const root = active?.closest('[data-system-row-menu]') ?? null;
  return root?.querySelector<HTMLElement>('[role="button"]') ?? active;
}

/** Native date picker for "Pause until" — Tier A cannot draw `type="date"`. Copied from the web's own `renderPauseDateInput`. */
function renderPauseDateInput(field: { defaultValue: string; onChange: (value: string) => void; resetKey: string; label: string; min: string; testID: string }): ReactNode {
  return (
    <input
      key={field.resetKey}
      type="date"
      defaultValue={field.defaultValue}
      min={field.min}
      onChange={(event) => field.onChange(event.currentTarget.value)}
      aria-label={field.label}
      title={field.label}
      data-testid={field.testID}
      style={{
        width: '100%', boxSizing: 'border-box', paddingBlock: 8, paddingInline: 12, borderRadius: 8,
        borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--line)', backgroundColor: 'var(--surface)',
        fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--ink)', outline: 'none',
      }}
    />
  );
}

export function Habits({ db, today: deviceToday, revision, title, onChanged }: {
  db: Db;
  /** The device's own clock — only a fallback, while `habitsScreen()`'s own `today` is null (no habit ever pulled). */
  today: string;
  revision: number;
  /** `WorkLabels.habits` — `AppBarPage`'s masthead title, the same as every other screen's own `labels.*`. */
  title: string;
  onChanged?(): void;
}) {
  const labels = habitsLabels[desktopLocale()] ?? habitsLabels.en;
  const [localRevision, setLocalRevision] = useState(0);
  const touch = (): void => { setLocalRevision((value) => value + 1); onChanged?.(); };

  const [state, setState] = useState<{ db: Db; rows: HabitScreenRow[]; archived: HabitsViewProps['archived']; today: string | null; currency: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.all([habitsScreen(db), habitsCurrency(db)]).then(([screen, currency]) => {
      if (alive) setState({ db, rows: screen.rows, archived: screen.archived, today: screen.today, currency });
    }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, revision, localRevision]);

  const view = state?.db === db ? state : null;
  const rows = view?.rows ?? [];
  const today = view?.today ?? deviceToday;

  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [note, setNote] = useState<{ id: number; day: string | null } | null>(null);
  const [pauseId, setPauseId] = useState<number | null>(null);
  const draftPristineRef = useRef(true);
  // The opener refs `restoreFocus` returns focus to — the web's own trio (`Habits.tsx`'s own docblock).
  const sheetOpenerRef = useRef<HTMLElement | null>(null);
  const pauseOpenerRef = useRef<HTMLElement | null>(null);
  const noteOpenerRef = useRef<HTMLElement | null>(null);
  // The reader's write in flight per habit — feeds `HabitsView`'s own `busyIds`,
  // the web's own `claimHabit`/`releaseHabit` (`Habits.tsx`'s own `inFlightRef`).
  const inFlightRef = useRef<Set<number>>(new Set());
  const [busyIds, setBusyIds] = useState<number[]>([]);

  /**
   * Every write goes through here. `ids` is claimed for the round trip — a
   * second write on any of the same ids is refused rather than raced, the
   * way the web's `claimHabit` refuses and `onReorder` claims its whole
   * array (`Habits.tsx`:1180-1205) — and a rejection flashes `saveFailed`
   * rather than leaving the reader guessing why nothing changed.
   */
  const done = (ids: number | readonly number[] | null, written: Promise<unknown>): void => {
    const claimed = ids === null ? [] : Array.isArray(ids) ? ids : [ids];
    if (claimed.some((id) => inFlightRef.current.has(id))) return;
    claimed.forEach((id) => inFlightRef.current.add(id));
    if (claimed.length > 0) setBusyIds((was) => Array.from(new Set([...was, ...claimed])));

    void written.then(touch).catch(() => flash(labels.saveFailed, 'danger')).finally(() => {
      if (claimed.length === 0) return;
      claimed.forEach((id) => inFlightRef.current.delete(id));
      setBusyIds((was) => was.filter((x) => !claimed.includes(x)));
    });
  };
  const check = (id: number, day: string, amount: (row: HabitScreenRow) => number | null): void => {
    const row = rows.find((one) => one.id === id);
    const next = row === undefined ? null : amount(row);

    if (row === undefined || next === null) return;
    done(id, checkInHabit(db, row.tenantId, row.id, day, next));
  };
  const edit = (change: (draft: HabitDraft) => HabitDraft): void => setSheet((was) => (was === null ? was : { ...was, draft: change(was.draft) }));
  const open = (mode: Sheet['mode'], id: number | null, draft: HabitDraft): void => {
    sheetOpenerRef.current = overlayOpener();
    setSheet({ mode, id, opened: draft, draft });
  };
  const closeSheet = (): void => {
    setSheet(null);
    restoreFocus(sheetOpenerRef);
  };
  const closePause = (): void => {
    setPauseId(null);
    restoreFocus(pauseOpenerRef);
  };
  const closeNote = (): void => {
    setNote(null);
    restoreFocus(noteOpenerRef);
  };

  /**
   * The temp-id resolver item 6 wants: an edit/pause/note opened while its
   * habit was still `-seq` must survive that id settling to the server's
   * real one underneath it — `HabitsView` looks each overlay's habit up BY
   * ID (`props.habits.find`), so a stale id would make the whole overlay
   * disappear (or, for the sheet's own `sheet.id`, post an update nobody
   * reads: `apply.ts`'s `habit.update` finds no row for a dead id and
   * no-ops). A settle renames `id` but never `position`
   * (`adoptHabitWithin`/`storedHabits`'s own `order by position`), so a
   * vanished TEMP id (never a real, positive one — an archive elsewhere is a
   * genuine disappearance, not a settle, and must not be re-pointed at
   * whatever else now sits there) is re-pointed at whatever row now holds
   * the same position it held last time `rows` was read.
   *
   * ponytail: position, not `client_token` — habits carries no such column
   * (`packages/core`, out of this change's reach). A reorder landing in the
   * same tick as the settle could mis-point; add a `client_token` column if
   * that ever actually races.
   */
  const priorRowIdsRef = useRef<number[]>([]);
  useEffect(() => {
    const prior = priorRowIdsRef.current;
    const reindex = (id: number | null): number | null => {
      if (id === null || id >= 0 || rows.some((row) => row.id === id)) return id;
      const at = prior.indexOf(id);
      return at === -1 ? id : rows[at]?.id ?? id;
    };

    setSheet((was) => {
      if (was === null || was.id === null) return was;
      const next = reindex(was.id);
      return next === was.id ? was : { ...was, id: next };
    });
    setPauseId((was) => reindex(was));
    setNote((was) => {
      if (was === null) return was;
      const next = reindex(was.id);
      return next === was.id || next === null ? was : { ...was, id: next };
    });

    priorRowIdsRef.current = rows.map((row) => row.id);
  }, [rows]);

  /** True once written; a failed write says so and keeps the draft open (`HabitsView`'s own sheet stays). */
  const onSave = async (): Promise<boolean> => {
    if (sheet === null) return false;
    if (sheet.draft.title.trim() === '') {
      flash(labels.saveFailed, 'danger');
      return false;
    }

    const fields = changedFields(sheet.opened, sheet.draft);

    try {
      if (sheet.mode === 'create' || sheet.id === null) await createHabit(db, { ...habitDraftPayload(sheet.draft), starts_on: today });
      else if (Object.keys(fields).length > 0) await updateHabit(db, sheet.id, fields);
    } catch (error) {
      flash(labels.saveFailed + (error instanceof Error ? ` ${error.message}` : ''), 'danger');
      return false;
    }
    touch();
    closeSheet();

    return true;
  };
  /**
   * A note on a day with no check-in is refused right away, mirroring the
   * server's `noteDayRefused` (web `Habits.tsx`:582/771) — there, only a
   * genuine `success: false` earns it; here, with no round trip to answer,
   * the local row's own amount for that day IS the answer.
   */
  const onNote = (id: number, day: string | undefined, text: string | null): void => {
    const targetDay = day ?? today;
    const row = rows.find((one) => one.id === id);
    const cell = row?.week.find((one) => one.day === targetDay) ?? row?.month.find((one) => one.day === targetDay);

    if (row === undefined || cell === undefined || cell.amount === 0) {
      flash(labels.noteDayRefused, 'danger');
      return;
    }

    done(id, noteHabit(db, id, targetDay, text === null || text.trim() === '' ? null : text));
    closeNote();
  };

  // Escape / outside-click for the three overlays, ranked sheet > pause > note — the web's own precedence (Habits.tsx's own docblock).
  useEffect(() => {
    if (sheet === null) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && draftPristineRef.current) closeSheet();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sheet]);

  useEffect(() => {
    if (pauseId === null) return undefined;
    const inside = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest(`[data-testid="habit-pause-panel-content-${pauseId}"]`) !== null;
    const onPointerDown = (event: PointerEvent): void => { if (sheet === null && !inside(event.target)) closePause(); };
    const onKeyDown = (event: KeyboardEvent): void => { if (sheet === null && event.key === 'Escape') closePause(); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pauseId, sheet]);

  useEffect(() => {
    if (note === null) return undefined;
    const inside = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest(`[data-testid="habit-note-modal-content-${note.id}"]`) !== null;
    const onPointerDown = (event: PointerEvent): void => { if (sheet === null && pauseId === null && !inside(event.target)) closeNote(); };
    const onKeyDown = (event: KeyboardEvent): void => { if (sheet === null && pauseId === null && event.key === 'Escape') closeNote(); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [note, sheet, pauseId]);

  const common: HabitsViewProps = {
    today,
    habits: rows,
    archived: view?.archived ?? [],
    hideQuotes: true,
    hideLedger: true,
    preferences: { enabled: true, rewardCurrency: view?.currency ?? 'EUR', currencies: [] },
    urls: { store: '', update: '', archive: '', checkin: '', uncheck: '', note: '' },
    labels,
    sheetOpen: sheet !== null,
    sheetMode: sheet?.mode ?? 'create',
    editingId: sheet?.id ?? null,
    draft: sheet?.draft ?? emptyHabitDraft(),
    noteModalHabitId: note?.id ?? null,
    noteModalDay: note?.day ?? null,
    pauseHabitId: pauseId,
    onOpenPause: (habit) => { pauseOpenerRef.current = overlayOpener(); setPauseId(habit.id); },
    onClosePause: closePause,
    icon,
    busyIds,
    onToggleToday: (habit) => check(habit.id, today, (row) => tapAmount(row, today)),
    onToggleDay: (habit, day) => check(habit.id, day, (row) => tapAmount(row, day)),
    onAdjustToday: (habit, delta) => check(habit.id, today, (row) => Math.max(0, row.todayAmount + delta)),
    onSetAmount: (habit, amount) => check(habit.id, today, () => amount),
    onSkip: (habit) => done(habit.id, skipHabit(db, habit.id, today)),
    onOpenNote: (habit, day) => { noteOpenerRef.current = activeElement(); setNote({ id: habit.id, day: day ?? null }); },
    onSaveNote: (habit, text, day) => onNote(habit.id, day, text),
    onDeleteNote: (habit, day) => onNote(habit.id, day, null),
    onCloseNoteModal: closeNote,
    renderPauseDateInput,
    // The web's date input only ever says Y-m-d, as `habit.pause` validates.
    onPause: (habit, until) => { if (until === null || /^\d{4}-\d{2}-\d{2}$/.test(until)) done(habit.id, pauseHabit(db, habit.id, until)); },
    onResume: (habit) => done(habit.id, pauseHabit(db, habit.id, null)),
    onRestore: (id) => done(id, archiveHabit(db, id, false)),
    onReorder: (ids) => done(ids, reorderHabits(db, ids)),
    onOpenCreate: () => open('create', null, emptyHabitDraft()),
    onOpenEdit: (habit) => open('edit', habit.id, habitDraftFrom(habit)),
    onCloseSheet: closeSheet,
    onDraftPristineChange: (pristine) => { draftPristineRef.current = pristine; },
    onDraftChange: (field, value) => edit((draft) => ({ ...draft, [field]: value })),
    onToggleDraftDay: (day) => edit((draft) => toggleDraftDay(draft, day)),
    onAddReminder: (hhmm) => edit((draft) => addDraftReminder(draft, hhmm)),
    onRemoveReminder: (hhmm) => edit((draft) => ({ ...draft, reminders: draft.reminders.filter((one) => one !== hhmm) })),
    onSave: () => void onSave(),
    onArchive: () => {
      if (sheet?.id != null) done(sheet.id, archiveHabit(db, sheet.id, true));
      closeSheet();
    },
  };

  return (
    <>
      <AppBarPage
        title={title}
        heading={null}
        chips={<span>{labels.dateline}</span>}
        actions={
          <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => open('create', null, emptyHabitDraft())}>
            <i className="fas fa-plus" aria-hidden="true" />
            {labels.new}
          </button>
        }
      />
      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack tasks-habits">
          <HabitsView {...common} />
        </div>
      </div>
    </>
  );
}
