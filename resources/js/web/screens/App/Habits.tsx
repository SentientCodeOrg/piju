/**
 * Habits — the container half. Everything between the app bar and the page
 * edge is `HabitsView`, imported from the barrel at `../../../ui/app` rather
 * than from its own file (see that barrel's own docblock for why) — a Tier A
 * component that takes props and callbacks and knows nothing below, mirroring
 * `Stats.tsx` and `Focus.tsx` next door. `HabitsController::show()` and
 * `HabitService::forScreen()` already built every sentence and number this
 * page draws, so this file moves no data of its own; it is Inertia, the sheet
 * state, and the writes.
 *
 * ⚠️ THE MASTHEAD STAYS HERE, ON PURPOSE, THE WAY IT STAYS IN `Stats.tsx`.
 * `AppBarPage` portals into anchors the shell's bar draws —
 * `ReactDOM.createPortal` has no native counterpart.
 *
 * ⚠️ ONE WRITE HELPER, `../../write`, FOR EVERY MUTATION. Check-in and
 * uncheck return a status payload the view overlays; store / update / archive
 * reload the page so the week and month strips stay honest.
 *
 * ⚠️ `__ID__` IS REPLACED HERE, NEVER IN TIER A. `HabitService` stamps that
 * placeholder into the url map so one prop serves every habit; the container
 * is the only place that knows a concrete id.
 *
 * ⚠️ `void appShell; void bodyClass;` — READ BY THE LAYOUT, NOT THE SCREEN.
 */

import { prefersReducedMotion } from '@piju/ui/reducedMotion';
import { router, usePage } from '@inertiajs/react';
import React, { useEffect, useRef, useState } from 'react';

// The form's pure draft helpers, from the view's own module: the phone's
// screen uses the same ones, and a test stubbing the view keeps them real.
import {
  addDraftReminder, emptyHabitDraft, habitDraftFrom, habitDraftPayload, toggleDraftDay,
} from '@piju/ui/components/app/HabitsView';
import {
  HabitsView,
  type HabitDraft,
  type HabitRow,
  type HabitStatusPatch,
  type HabitsProps,
} from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { AppScreenProps } from '../../app/types';
import { dismissFlash, flash as say, flashSay, setFlashActionBusy } from '../../seams';
import { useFlash } from '../../system/useFlash';
import { post } from '../../write';

interface Props extends AppScreenProps, HabitsProps {}

function urlFor(template: string, id: number): string {
  return template.replace('__ID__', String(id));
}

/**
 * The control that opened an overlay, captured via `document.activeElement`
 * at the moment it opened — see the opener refs below. `.focus()` back on it
 * once the overlay closes, whether that close came from its own button, an
 * outside click, or Escape; a no-op if that element is no longer mounted.
 */
function restoreFocus(ref: React.RefObject<HTMLElement | null>): void {
  const el = ref.current;
  ref.current = null;
  if (el !== null && document.contains(el)) el.focus();
}

function activeElement(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

/**
 * The durable stand-in for a `RowMenu` item as an overlay opener.
 *
 * ⚠️ `RowMenu.tsx` (shared — not this file's to edit) calls `props.onClose()`
 * BEFORE `item.onPress?.()` in one batched handler. React batches both state
 * updates from a single synchronous event, so at the moment `item.onPress?.()`
 * runs — and therefore at the moment `onOpenEdit` / `onOpenPause` below runs —
 * the item is still mounted and still focused: `document.activeElement` reads
 * as the item, not the trigger. React unmounts it on the NEXT commit, once
 * `onClose()`'s state update lands, and by then `restoreFocus` finds it
 * detached (`document.contains(el) === false`) and does nothing — focus falls
 * to `<body>`. The trigger survives the menu closing, so this walks up from
 * whatever is focused to the row's own `[data-system-row-menu]` root (the
 * attribute `RowMenu.tsx` puts on it) and returns the trigger inside it —
 * `role="button"`, where every item is `role="menuitem"` — instead of the
 * item itself. Called from outside a row menu (the app-bar "New" button has
 * no such ancestor), it falls back to the plain active element unchanged.
 */
function overlayOpener(): HTMLElement | null {
  const active = activeElement();
  const root = active?.closest('[data-system-row-menu]') ?? null;
  return root?.querySelector<HTMLElement>('[role="button"]') ?? active;
}

function countProgressLabel(habit: HabitRow, amount: number): string | null {
  if (habit.goalKind !== 'count' || habit.goalTarget === null) return null;
  const unit = habit.goalUnitName ? ` ${habit.goalUnitName}` : '';
  return `${amount}/${habit.goalTarget}${unit}`;
}

function patchFromBody(
  habit: HabitRow,
  body: Record<string, unknown>,
  currency: string | undefined,
): HabitStatusPatch {
  const amount = typeof body.amount === 'number' ? body.amount : 0;
  const symbol =
    ({ EUR: '€', USD: '$', GBP: '£', CHF: 'CHF ', JPY: '¥', CAD: 'C$', AUD: 'A$' } as const)[
      (currency ?? 'EUR').trim().toUpperCase()
    ] ?? '€';
  return {
    kept: body.kept === true || body.met === true,
    balance: typeof body.balance === 'number' ? body.balance : 0,
    balanceLabel: typeof body.balanceLabel === 'string' ? body.balanceLabel : `${symbol}0`,
    streak: typeof body.streak === 'number' ? body.streak : 0,
    amount,
    note: typeof body.note === 'string' || body.note === null ? (body.note as string | null) : undefined,
    countProgressLabel: countProgressLabel(habit, amount),
    skipped: body.skipped === true,
  };
}

export default function Habits({
  title,
  url,
  flash,
  appShell,
  bodyClass,
  today,
  habits,
  archived,
  ledger,
  quoteCatalogue,
  preferences,
  urls,
  labels,
}: Props): React.ReactElement {
  void appShell;
  void bodyClass;

  useChrome(url, title, 'habits');
  useFlash(flash);

  const currency = preferences?.rewardCurrency;
  // Habits stays ISO Monday everywhere ELSE (plan D13), but the daily
  // schedule's seven discs are display only — the reminder chips' clock
  // follows the reader same as everywhere.
  const region = (usePage().props as unknown as { reader?: { region?: { weekStart: number; clock: '24h' | '12h' } } })
    .reader?.region;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<'create' | 'edit'>('create');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<HabitDraft>(emptyHabitDraft);
  const [busyIds, setBusyIds] = useState<readonly number[]>([]);
  // ⚠️ `busyIds` IS FOR RENDERING ONLY — NEVER GUARD A WRITE WITH IT.
  // It is state, so every handler closes over the value from ITS render. Two
  // calls in one tick (a double-tap, or two controls firing before React
  // re-renders) both read the same stale array, both pass, and two writes for
  // the same habit go out. `inFlightRef` is a ref: the add is visible to the
  // very next call in the same tick, which is the only thing that can hold.
  const inFlightRef = useRef<Set<number>>(new Set());
  // ⚠️ AND THE CLAIM IS ALSO WHAT ORDERS THE REPLIES. Because a habit can have
  // only one write in flight, there is never a second response to arrive out
  // of order and overwrite a newer amount with an older one. That bug was real
  // while the guard was `busyIds`: two same-tick taps both passed, and then
  // whichever reply landed last won, stranding the row on a value the server
  // had already moved past. Ordering is not defended separately — it falls out
  // of the claim, so do not weaken the claim without replacing it.
  //
  // ⚠️ THIS USED TO BE FALSE FOR `onSave` / `onArchive` — they wrote through
  // their own `saving` flag and never called `claimHabit`, so opening Edit
  // over an in-flight check-in could fire a second write for the same row:
  // the check-in's stale closure would land last and overwrite the
  // just-saved target with numbers computed against the pre-edit habit (see
  // `patchFromBody`, called from a closure over the ORIGINAL `habit` object).
  // Both now claim `editingId` before posting — see `onSave` / `onArchive`
  // below — so the invariant holds for every per-habit write. `onReorder`
  // claims every id it moves, for the same reason at list-wide scope: it is a
  // write that can touch any row's position, so a second reorder before the
  // first lands is refused the same way `claimHabit` refuses a second
  // check-in. `onRestore` claims too, though its write is idempotent enough
  // that losing that particular race would not corrupt anything.
  const [statusOverrides, setStatusOverrides] = useState<Readonly<Record<number, HabitStatusPatch>>>(
    {},
  );
  /**
   * ⚠️ WHY A PAST-DAY NOTE PATCHES INSTEAD OF RELOADING. It must not
   * `reload()` —
   * that remounts the whole screen, throws the reader out of the open diary
   * back to the card front, resets `statusOverrides`/`noteDrafts`/`sheetOpen`,
   * and leaves `restoreFocus` aiming at a pencil about to be destroyed (focus
   * falls to `<body>`). Keyed habit id → day → the day's own saved note, one
   * level deeper than `statusOverrides` because a habit's diary holds many
   * days at once. `onSaveNote` is the only writer, from the answer's own
   * `day`/`dayNote` fields (never `body.note`, which always means TODAY's
   * note); the render below folds this into patched `habits` objects for
   * `HabitsView`, which keeps reading `habit.diary` unchanged.
   */
  const [diaryOverrides, setDiaryOverrides] = useState<
    Readonly<Record<number, Readonly<Record<string, string>>>>
  >({});
  const [saving, setSaving] = useState(false);
  const [noteModalHabitId, setNoteModalHabitId] = useState<number | null>(null);
  /**
   * The day the open note modal is editing — `null` means today, the same
   * contract `HabitsView`'s own `noteModalDay` prop and `onOpenNote`'s `day`
   * argument share. Set alongside `noteModalHabitId` everywhere that state
   * is, including the deferred path below (`pendingNoteDayRef`) and every
   * close path, so the two never drift apart.
   */
  const [noteModalDay, setNoteModalDay] = useState<string | null>(null);
  /**
   * ⚠️ THE PAUSE PANEL'S OPEN STATE LIVES HERE, NOT IN THE VIEW — same reason
   * `sheetOpen` and `noteModalHabitId` already do (see `HabitsView`'s own
   * docblock on `pauseHabitId`): dismissing it on an outside click or Escape
   * needs a `document`-level listener, which is this container's job, and a
   * container cannot own the dismissal of state it cannot see.
   */
  const [pauseHabitId, setPauseHabitId] = useState<number | null>(null);

  /**
   * The control that opened each overlay, so closing it — by its own button,
   * an outside click, or Escape — can hand focus back. One ref per overlay
   * since only `restoreFocus` ever clears the one it used.
   */
  // Whether dismissing the sheet right now would throw away typed input.
  // Fed by `HabitsView`'s `onDraftPristineChange`; see the sheet's own effect.
  const draftPristineRef = useRef<boolean>(true);
  const sheetOpenerRef = useRef<HTMLElement | null>(null);
  const pauseOpenerRef = useRef<HTMLElement | null>(null);
  const noteOpenerRef = useRef<HTMLElement | null>(null);

  /**
   * ⚠️ MIRRORS `sheetOpen`, SYNCHRONOUSLY — a ref, not a read of the state
   * variable, because `postStatus` / `onSetAmount`'s `.then()` runs from
   * whichever render was current when the request was FIRED, and that
   * closure's own `sheetOpen` is stale by the time the reply lands (see
   * `openNoteModalOrDefer` below, and finding 1's own writeup: check in, then
   * open the create sheet before the reply arrives). Set next to every
   * `setSheetOpen` call so a `.then()` from any render reads the CURRENT
   * value.
   */
  const sheetOpenRef = useRef(false);
  /** A check-in's note modal, held back while `sheetOpenRef.current` is true. Flushed by `closeSheet()`. */
  const pendingNoteHabitIdRef = useRef<number | null>(null);
  /** The day paired with `pendingNoteHabitIdRef` — a check-in's own defer is always today (`null`); carried anyway so `flushPendingNote` never has to assume. */
  const pendingNoteDayRef = useRef<string | null>(null);

  /**
   * ⚠️ THE UNDO-OVERWRITE GUARD (adversarial review, "Undo can overwrite a
   * newer note"). Keyed `${habitId}:${day ?? 'today'}` → the id of the toast
   * `onDeleteNote` is currently offering Undo through for that habit+day.
   * The toast lives ~6s (`flashStore.ts`'s own `AUTO_DISMISS_MS`), and inside
   * that window the reader can save NEW text for the SAME habit+day — the
   * row menu, or the diary pencil — before pressing Undo. Without this, Undo
   * still reposts `previousNote`, the text captured at DELETE time, silently
   * overwriting whatever the reader just saved.
   *
   * ⚠️ CHECKED AND CLEARED AT THE WRITE, NEVER AT THE PRESS. A guard living
   * inside the Undo button's own `onPress` closure only has DELETE-TIME
   * state to read — that closure is built once, when the toast is created —
   * so it cannot know a LATER write happened. Instead, every successful note
   * write for a key reads and updates THIS ref the moment its own response
   * actually lands: `onSaveNote` and a fresh `writeNoteAndPatch` call (the
   * delete itself) always win and dismiss whatever offer was pending for
   * their key; the Undo's own repost (the one `writeNoteAndPatch` call that
   * carries an `ownToastId`) instead checks whether it is STILL the pending
   * entry before applying anything, and refuses to patch at all once
   * something else has already claimed the key. See `writeNoteAndPatch`'s
   * own docblock for the mechanics. `resources/js/web/app/mine/
   * childMoveUndo.ts`'s own `pending` is the same shape, one offer at a
   * time; this is keyed because more than one habit/day can have a pending
   * delete-undo offer at once.
   */
  const pendingNoteUndoRef = useRef<Record<string, number>>({});

  /** The one place that builds `pendingNoteUndoRef`'s own composite key — see that ref's own docblock. */
  const noteUndoKey = (habitId: number, day: string | undefined): string => `${habitId}:${day ?? 'today'}`;

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

  /**
   * Native date picker for "Pause until" — Tier A cannot draw `type="date"`.
   * Styled like `Field`'s box (padding / radius / border) so it sits next to
   * Pause without looking like a foreign control. `min` is today so a past
   * day is not offerable; empty still means "pick a day before Pause".
   */
  const renderPauseDateInput = (field: {
    defaultValue: string;
    onChange: (value: string) => void;
    resetKey: string;
    label: string;
    min: string;
    testID: string;
  }): React.ReactElement => (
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
        width: '100%',
        boxSizing: 'border-box',
        paddingBlock: 8,
        paddingInline: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: 'var(--line)',
        backgroundColor: 'var(--surface)',
        fontFamily: 'var(--font-sans)',
        fontSize: '0.8125rem',
        color: 'var(--ink)',
        outline: 'none',
      }}
    />
  );

  const reload = (): void => {
    router.visit(window.location.href, { replace: true });
  };

  const onToggleToday = (habit: HabitRow): void => {
    if (inFlightRef.current.has(habit.id)) return;

    const todayCell = habit.week.find((d) => d.isToday);
    if (todayCell === undefined || !todayCell.canToggle) return;

    const skippedToday =
      statusOverrides[habit.id]?.skipped ?? habit.todaySkipped ?? todayCell.skipped ?? false;

    if (skippedToday) {
      postStatus(habit, urls.uncheck);
      return;
    }

    // Auto count: day cell only adds; − / + stepper handles both directions.
    if (habit.goalKind === 'count' && habit.checkMode === 'auto') {
      onAdjustToday(habit, 1);
      return;
    }

    const currentlyKept = statusOverrides[habit.id]?.kept ?? todayCell.kept;

    if (currentlyKept) {
      postStatus(habit, urls.uncheck);
      return;
    }

    if (habit.goalKind === 'count' && habit.checkMode === 'manual') {
      return;
    }

    postStatus(habit, urls.checkin);
  };

  /**
   * Claim a habit for one write. Returns the send's sequence number, or null
   * when a write for it is already in flight.
   *
   * ⚠️ EVERY per-habit write goes through this, NOT through its own
   * `setBusyIds`. The claim is a ref, so it is visible to the next call in the
   * same tick; `setBusyIds` is state and is only for rendering.
   */
  const claimHabit = (id: number): boolean => {
    if (inFlightRef.current.has(id)) return false;

    inFlightRef.current.add(id);
    setBusyIds((was) => (was.includes(id) ? was : [...was, id]));

    return true;
  };

  /** Release a claim, in the response handler of the write that took it. */
  const releaseHabit = (id: number): void => {
    inFlightRef.current.delete(id);
    setBusyIds((was) => was.filter((x) => x !== id));
  };

  /**
   * Open the note modal for `habitId`, unless the sheet is covering the
   * screen — a check-in's reply landing mid-create/edit must not stack a
   * second overlay under the sheet (finding 1): both `keydown` listeners
   * would then be live with no precedence between them, and one Escape would
   * close both, discarding whatever the sheet's form held. Deferred, not
   * dropped — `pendingNoteHabitIdRef` is flushed by `closeSheet()` the moment
   * the sheet is gone, matching the note modal's own "keep the reader's typed
   * text, never lose a reply silently" bargain (see `onSaveNote`).
   *
   * `day` mirrors `HabitsView`'s own `onOpenNote` — absent (or `null`) means
   * today, exactly like a check-in's own call here (this function's only
   * other caller) never names one.
   */
  const openNoteModalOrDefer = (habitId: number, day?: string | null): void => {
    if (sheetOpenRef.current) {
      pendingNoteHabitIdRef.current = habitId;
      pendingNoteDayRef.current = day ?? null;
      return;
    }

    noteOpenerRef.current = activeElement();
    setNoteModalHabitId(habitId);
    setNoteModalDay(day ?? null);
  };

  /** The deferred half of `openNoteModalOrDefer` — see that function's own docblock. */
  const flushPendingNote = (): void => {
    const pendingId = pendingNoteHabitIdRef.current;
    if (pendingId === null) return;

    const pendingDay = pendingNoteDayRef.current;
    pendingNoteHabitIdRef.current = null;
    pendingNoteDayRef.current = null;
    noteOpenerRef.current = activeElement();
    setNoteModalHabitId(pendingId);
    setNoteModalDay(pendingDay);
  };

  /**
   * The one path every way out of the sheet now shares — Cancel/✕, Escape, an
   * outside press, and a successful Save or Archive (which used to call
   * `setSheetOpen(false)` directly, taking neither of the two steps below).
   * `restoreFocus` here is what closes finding 3's other gap: `onSave` /
   * `onArchive` never called it at all, so the sheet's own opener — captured
   * correctly by `overlayOpener()` — was captured for nothing.
   */
  const closeSheet = (): void => {
    sheetOpenRef.current = false;
    setSheetOpen(false);
    restoreFocus(sheetOpenerRef);
    flushPendingNote();
  };

  const postStatus = (habit: HabitRow, path: string, body: Record<string, unknown> = {}): void => {
    const wasMet = statusOverrides[habit.id]?.kept ?? habit.todayMet;
    const isCheckin = path === urls.checkin;

    if (!claimHabit(habit.id)) return;

    void post(urlFor(path, habit.id), body).then((result) => {
      releaseHabit(habit.id);

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      if (result.kind !== 'ok') return;

      const patch = patchFromBody(habit, result.body as Record<string, unknown>, currency);
      setStatusOverrides((was) => ({
        ...was,
        [habit.id]: patch,
      }));

      if (isCheckin && patch.kept && !wasMet) {
        openNoteModalOrDefer(habit.id);
      }
    });
  };

  const onAdjustToday = (habit: HabitRow, delta: 1 | -1): void => {
    if (inFlightRef.current.has(habit.id)) return;

    const todayCell = habit.week.find((d) => d.isToday);
    if (todayCell === undefined || !todayCell.canToggle) return;

    if (delta < 0) {
      const todayAmount = statusOverrides[habit.id]?.amount ?? habit.todayAmount;
      if (todayAmount <= 0 && !(statusOverrides[habit.id]?.kept ?? todayCell.kept)) return;
      postStatus(habit, urls.uncheck);
      return;
    }

    const currentlyKept = statusOverrides[habit.id]?.kept ?? todayCell.kept;
    if (currentlyKept) return;

    postStatus(habit, urls.checkin);
  };

  const onSetAmount = (habit: HabitRow, amount: number): void => {
    if (inFlightRef.current.has(habit.id)) return;
    if (!Number.isFinite(amount) || amount < 0) {
      say(labels.saveFailed, 'danger');
      return;
    }

    const wasMet = statusOverrides[habit.id]?.kept ?? habit.todayMet;

    if (!claimHabit(habit.id)) return;

    void post(urlFor(urls.checkin, habit.id), { amount }).then((result) => {
      releaseHabit(habit.id);

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      if (result.kind !== 'ok') return;

      const patch = patchFromBody(habit, result.body as Record<string, unknown>, currency);
      setStatusOverrides((was) => ({
        ...was,
        [habit.id]: patch,
      }));

      if (patch.kept && !wasMet) {
        openNoteModalOrDefer(habit.id);
      }
    });
  };

  /**
   * `day` mirrors `HabitsView`'s own contract: absent means today (the
   * row-menu path), otherwise the exact day a diary entry's edit control
   * named. The server-side note endpoint takes the same optional `day`.
   *
   * ⚠️ A PAST DAY NEVER TOUCHES `statusOverrides` — that map is today's own
   * truth (the week strip, the streak, the reward balance), and a past day's
   * note changes none of it. It patches `diaryOverrides` instead (see that
   * state's own docblock), never `reload()` — which used to remount the whole
   * screen for this, throwing the reader out of the open diary back to the
   * card front, resetting `statusOverrides`/`noteDrafts`/`sheetOpen`, and
   * leaving `restoreFocus` aiming at a pencil about to be destroyed. The
   * response's `body.note` still means TODAY's note (the contract's own
   * words); `body.dayNote` is the one that means the day just written, so
   * `diaryOverrides` reads THAT, never `body.note` — patching from `body.note`
   * here would silently overwrite today's note with whatever it happened to
   * be when editing an unrelated older day.
   */
  const onSaveNote = (habit: HabitRow, note: string, day?: string): void => {
    if (inFlightRef.current.has(habit.id)) return;

    if (!claimHabit(habit.id)) return;

    const isPastDay = day !== undefined && day !== today;
    const body: Record<string, unknown> = { note };
    if (day !== undefined) body.day = day;

    void post(urlFor(urls.note, habit.id), body).then((result) => {
      releaseHabit(habit.id);

      // ⚠️ THIS IS ALSO WHERE `success: false` LANDS — the day's check-in can
      // be undone elsewhere while this modal is still open (today's path), or
      // never existed at all (a past day with no check-in row) — and the
      // note endpoint answers a 200 with `success: false` either way.
      // `write.ts`'s `send()` only classifies a response `ok` when BOTH
      // `response.ok` AND `payload.success === true` hold, so that body
      // reaches this `refused` branch, never the `ok` one below — an
      // `if (body.success === false)` guard after the `ok`-only line below
      // would be dead code (it was, until this comment replaced it: nothing
      // could ever call it). Flash a message and leave the modal open with
      // the reader's text exactly as they left it (it lives in the view's
      // own `noteDrafts`, untouched by this branch) rather than closing over
      // a write that did not happen. Do not "fix" this branch to close the
      // modal — that is precisely the write that did not happen.
      //
      // ⚠️ AND ONLY A GENUINE `success: false` EARNS `noteDayRefused`. Three
      // unrelated shapes all land in this same `refused` branch — offline (no
      // `Response` at all), a lapsed session (an HTML sign-in page), a
      // 419/422/500 — and none of them carries `body.success === false`; only
      // the endpoint's own explicit refusal does. Reading `isPastDay` alone
      // used to flash "that day has no check-in" for every one of those,
      // which lies about what actually happened. Anything else falls back to
      // exactly what the today path already does.
      if (result.kind === 'refused') {
        const dayRefused = isPastDay && result.body.success === false;
        say(dayRefused ? labels.noteDayRefused : (result.error ?? labels.saveFailed), 'danger');
        return;
      }

      if (result.kind !== 'ok') return;

      // ⚠️ THE UNDO-OVERWRITE GUARD'S OWN MIRROR — see `pendingNoteUndoRef`'s
      // docblock and `writeNoteAndPatch`'s own copy of this. This save is
      // always the newest truth for this exact habit+day; it outdates
      // whatever Undo offer `onDeleteNote` still has pending for the SAME
      // key, so that offer's toast comes down HERE, the moment this write
      // lands — not left on screen promising to restore text this save has
      // just superseded.
      const noteUndoKeyForSave = noteUndoKey(habit.id, day);
      const pendingUndoIdForSave = pendingNoteUndoRef.current[noteUndoKeyForSave];
      if (pendingUndoIdForSave !== undefined) {
        delete pendingNoteUndoRef.current[noteUndoKeyForSave];
        dismissFlash(pendingUndoIdForSave);
      }

      const responseBody = result.body as Record<string, unknown>;

      // The answer always carries `day` (the day written) and `dayNote`
      // (the stored note for it, string or null) — trust those over the
      // locally-sent `note`/`day`, but fall back to them if a response ever
      // omits either.
      const savedDay = typeof responseBody.day === 'string' ? responseBody.day : day ?? today;
      const savedNote =
        typeof responseBody.dayNote === 'string'
          ? responseBody.dayNote
          : responseBody.dayNote === null
            ? ''
            : note;

      // ⚠️ THE DIARY IS PATCHED ON BOTH PATHS, NOT ONLY THE PAST-DAY ONE.
      // `diaryNotesByHabit()` has no upper day bound, so TODAY has a diary row
      // of its own — the first one — as soon as the day has a check-in. A note
      // rewritten through the row menu patches `statusOverrides`, which the
      // diary does not read: without this, the reader who opens the diary is
      // shown the text the page was SERVED with, not the one they just saved.
      if (savedDay !== undefined) {
        setDiaryOverrides((was) => ({
          ...was,
          [habit.id]: { ...(was[habit.id] ?? {}), [savedDay]: savedNote },
        }));
      }

      if (isPastDay) {
        // ⚠️ A PAST DAY'S WRITE STILL MOVES THE HABIT-WIDE BALANCE.
        // `HabitService::setNote()` removes/adds the day's own `REASON_NOTE`
        // reward credit on ANY day, past or present, and corrects
        // `balance`/`balanceLabel` in the response to match — but `kept`,
        // `amount`, `streak` and `note` describe TODAY specifically (the week
        // strip, the streak, today's own field), and a past day's write says
        // nothing about any of them, so only the two habit-wide figures cross
        // here; everything else keeps whatever `statusOverrides` already held
        // (or the habit's own served values, on a habit with no override yet
        // — never re-derived from THIS response, which is a past day's, not
        // today's). Gated on the response actually carrying them, never
        // invented from a fallback, so a response that omits them — this
        // endpoint's shape until the server change lands — leaves
        // `statusOverrides` exactly as untouched as it was before this fix.
        const hasBalance = typeof responseBody.balance === 'number';
        const hasBalanceLabel = typeof responseBody.balanceLabel === 'string';
        if (hasBalance || hasBalanceLabel) {
          setStatusOverrides((was) => {
            const prior = was[habit.id];
            return {
              ...was,
              [habit.id]: {
                kept: prior?.kept ?? habit.todayMet,
                balance: hasBalance ? (responseBody.balance as number) : (prior?.balance ?? habit.reward.balance),
                balanceLabel: hasBalanceLabel
                  ? (responseBody.balanceLabel as string)
                  : (prior?.balanceLabel ?? habit.reward.balanceLabel),
                streak: prior?.streak ?? habit.streak,
                amount: prior?.amount,
                note: prior?.note,
                countProgressLabel: prior?.countProgressLabel,
              },
            };
          });
        }

        setNoteModalHabitId(null);
        setNoteModalDay(null);
        restoreFocus(noteOpenerRef);
        return;
      }

      setStatusOverrides((was) => {
        const prior = was[habit.id];
        return {
          ...was,
          [habit.id]: {
            kept: prior?.kept ?? habit.todayMet,
            balance:
              typeof responseBody.balance === 'number'
                ? responseBody.balance
                : prior?.balance ?? habit.reward.balance,
            balanceLabel:
              typeof responseBody.balanceLabel === 'string'
                ? responseBody.balanceLabel
                : prior?.balanceLabel ?? habit.reward.balanceLabel,
            streak:
              typeof responseBody.streak === 'number' ? responseBody.streak : prior?.streak ?? habit.streak,
            amount:
              typeof responseBody.amount === 'number'
                ? responseBody.amount
                : prior?.amount ?? habit.todayAmount,
            note:
              typeof responseBody.note === 'string' || responseBody.note === null
                ? (responseBody.note as string | null)
                : note,
            countProgressLabel:
              prior?.countProgressLabel ??
              countProgressLabel(
                habit,
                typeof responseBody.amount === 'number' ? responseBody.amount : habit.todayAmount,
              ),
          },
        };
      });

      setNoteModalHabitId(null);
      setNoteModalDay(null);
      restoreFocus(noteOpenerRef);
    });
  };

  /**
   * The stored note for `day` (today when absent) — never `noteDrafts`,
   * which lives only in `HabitsView` (Tier A) and never reaches this file.
   * Reads the same override precedence `onSaveNote`'s own success branch
   * WRITES to: `statusOverrides` for today, `habit.diary` (already folded
   * with `diaryOverrides` by the time `habit` reaches here as one of
   * `habitsForView`'s own rows) for a past day. `onDeleteNote` calls this
   * BEFORE posting the delete, so it captures the text about to be cleared —
   * exactly what Undo needs to put back.
   */
  const storedNoteFor = (habit: HabitRow, day?: string): string => {
    if (day !== undefined) {
      return habit.diary?.find((entry) => entry.day === day)?.note ?? '';
    }
    const patch = statusOverrides[habit.id];
    if (patch !== undefined && patch.note !== undefined) return patch.note ?? '';
    return habit.todayNote ?? '';
  };

  /**
   * The one write behind `onDeleteNote` and Undo's own repost — same
   * endpoint, same claim/`busyIds` discipline, and the identical patch
   * surface and refusal wording `onSaveNote` above already carries (today →
   * `statusOverrides`'s `note`, a past day → `diaryOverrides`, and since FIX
   * 2 `statusOverrides`'s `balance`/`balanceLabel` too; only the endpoint's
   * own `200 {"success": false}` earns `noteDayRefused`, anything else keeps
   * `result.error ?? labels.saveFailed`). Kept apart from `onSaveNote`
   * itself, rather than routed through it, so that function — already the
   * most heavily tested path in this file — stays byte-for-byte unchanged
   * apart from the superseded-Undo guard and the balance patch; the two are meant to keep
   * the same shape by inspection, not by a shared call stack. Resolves
   * `true` once the patch has actually landed in state so a caller knows
   * whether to treat this as a success.
   *
   * `ownToastId` is set ONLY by the Undo action's own repost (`onDeleteNote`
   * below passes its toast's own id) — see `pendingNoteUndoRef`'s own
   * docblock for the guard this drives.
   */
  const writeNoteAndPatch = (
    habit: HabitRow,
    note: string,
    day: string | undefined,
    ownToastId?: number,
  ): Promise<boolean> => {
    if (!claimHabit(habit.id)) return Promise.resolve(false);

    const isPastDay = day !== undefined && day !== today;
    const body: Record<string, unknown> = { note };
    if (day !== undefined) body.day = day;

    return post(urlFor(urls.note, habit.id), body).then((result) => {
      releaseHabit(habit.id);

      // ⚠️ SAME REFUSAL WORDING AS `onSaveNote` — see that function's own
      // docblock for why only a genuine `success: false` earns
      // `noteDayRefused` and every other shape (offline, a lapsed session, a
      // 419/422/500) falls back to `result.error ?? labels.saveFailed`.
      if (result.kind === 'refused') {
        const dayRefused = isPastDay && result.body.success === false;
        say(dayRefused ? labels.noteDayRefused : (result.error ?? labels.saveFailed), 'danger');
        return false;
      }

      if (result.kind !== 'ok') return false;

      const key = noteUndoKey(habit.id, day);

      if (ownToastId !== undefined) {
        // ⚠️ THE SUPERSEDED-UNDO GUARD, EVALUATED HERE — AT THE WRITE, NOT AT THE
        // PRESS. This call is an Undo's own repost. `pendingNoteUndoRef` is a
        // ref, so this reads whichever toast is CURRENT the instant the
        // response actually lands — which can differ from what was current
        // when Undo was pressed, because the round trip takes time. If a
        // fresh write for this same key landed in between (a save from the
        // row menu or diary pencil, or a second delete), it already claimed
        // the key in the `else` branch below and dismissed THIS toast — so
        // this repost is stale and must not apply `previousNote` on top of
        // text the reader supplied more recently, even though the POST
        // itself came back ok. The request still went out (there was no way
        // to know it was stale before the response arrived); only the PATCH
        // below is refused.
        if (pendingNoteUndoRef.current[key] !== ownToastId) return false;
        delete pendingNoteUndoRef.current[key];
      } else {
        // A fresh write — the delete itself, or `onSaveNote`'s own mirror of
        // this — is always the newest truth and always applies below. It
        // also outdates whatever Undo offer was still pending for this exact
        // key: left alone, that toast would sit on screen promising to
        // restore text this write has just superseded. Dismissing it here,
        // at the write, is what makes the guard above hold in practice — the
        // stale offer's own toast is taken off screen the moment it stops
        // being true, not left for a reader to press.
        const pendingId = pendingNoteUndoRef.current[key];
        if (pendingId !== undefined) {
          delete pendingNoteUndoRef.current[key];
          dismissFlash(pendingId);
        }
      }

      const responseBody = result.body as Record<string, unknown>;
      const savedDay = typeof responseBody.day === 'string' ? responseBody.day : (day ?? today);
      const savedNote =
        typeof responseBody.dayNote === 'string'
          ? responseBody.dayNote
          : responseBody.dayNote === null
            ? ''
            : note;

      if (savedDay !== undefined) {
        setDiaryOverrides((was) => ({
          ...was,
          [habit.id]: { ...(was[habit.id] ?? {}), [savedDay]: savedNote },
        }));
      }

      if (isPastDay) {
        // ⚠️ SEE `onSaveNote`'s OWN COMMENT ON THE SAME SPLIT, WHICH
        // THIS MIRRORS. Only the two habit-wide reward figures cross for a
        // past day (kept/amount/streak/note describe TODAY, which this write
        // says nothing about), and only when the response actually carries
        // them — never invented from a fallback.
        const hasBalance = typeof responseBody.balance === 'number';
        const hasBalanceLabel = typeof responseBody.balanceLabel === 'string';
        if (hasBalance || hasBalanceLabel) {
          setStatusOverrides((was) => {
            const prior = was[habit.id];
            return {
              ...was,
              [habit.id]: {
                kept: prior?.kept ?? habit.todayMet,
                balance: hasBalance ? (responseBody.balance as number) : (prior?.balance ?? habit.reward.balance),
                balanceLabel: hasBalanceLabel
                  ? (responseBody.balanceLabel as string)
                  : (prior?.balanceLabel ?? habit.reward.balanceLabel),
                streak: prior?.streak ?? habit.streak,
                amount: prior?.amount,
                note: prior?.note,
                countProgressLabel: prior?.countProgressLabel,
              },
            };
          });
        }
      } else {
        setStatusOverrides((was) => {
          const prior = was[habit.id];
          return {
            ...was,
            [habit.id]: {
              kept: prior?.kept ?? habit.todayMet,
              balance:
                typeof responseBody.balance === 'number'
                  ? responseBody.balance
                  : (prior?.balance ?? habit.reward.balance),
              balanceLabel:
                typeof responseBody.balanceLabel === 'string'
                  ? responseBody.balanceLabel
                  : (prior?.balanceLabel ?? habit.reward.balanceLabel),
              streak:
                typeof responseBody.streak === 'number'
                  ? responseBody.streak
                  : (prior?.streak ?? habit.streak),
              amount:
                typeof responseBody.amount === 'number'
                  ? responseBody.amount
                  : (prior?.amount ?? habit.todayAmount),
              note:
                typeof responseBody.note === 'string' || responseBody.note === null
                  ? (responseBody.note as string | null)
                  : note,
              countProgressLabel:
                prior?.countProgressLabel ??
                countProgressLabel(
                  habit,
                  typeof responseBody.amount === 'number' ? responseBody.amount : habit.todayAmount,
                ),
            },
          };
        });
      }

      return true;
    });
  };

  /**
   * The note modal's destructive button — the same empty-note write
   * `onSaveNote` already sends when a reader selects the text and presses
   * Save, given its own control and an Undo. `day` mirrors `onSaveNote`'s
   * own contract (absent means today).
   *
   * ⚠️ `previousNote` IS CAPTURED BEFORE THE WRITE. `writeNoteAndPatch`
   * overwrites the very override this reads from (`statusOverrides` /
   * `diaryOverrides`), so reading it after would answer with the empty note
   * the delete just wrote — Undo would then "restore" nothing.
   */
  const onDeleteNote = (habit: HabitRow, day?: string): void => {
    if (inFlightRef.current.has(habit.id)) return;

    const previousNote = storedNoteFor(habit, day);
    const key = noteUndoKey(habit.id, day);

    void writeNoteAndPatch(habit, '', day).then((ok) => {
      if (!ok) return;

      setNoteModalHabitId(null);
      setNoteModalDay(null);
      restoreFocus(noteOpenerRef);

      const toastId = flashSay(labels.noteDeleted, 'success', {
        label: labels.noteUndo,
        onPress: () => {
          // Same claim `writeNoteAndPatch` itself checks — this guard just
          // avoids starting a second repost while the first still has the
          // habit claimed, matching every other action's own pre-check in
          // this file.
          if (inFlightRef.current.has(habit.id)) return;

          // ⚠️ A SECOND PRESS DURING THE ROUND TRIP MUST NOT READ AS
          // A SILENT NO-OP. The guard above already refuses it (the habit is
          // still claimed), but refusing with no visible change is exactly
          // the bug named in review: a toast that looks live, does nothing,
          // then quietly auto-dismisses on its own 6s timer with the note
          // still gone and no Undo ever having actually run.
          // `setFlashActionBusy` greys the word for the round trip — the
          // same signal `childMoveUndo.ts`'s own Undo gives; see that file's
          // docblock for the two-jobs split (`inFlightRef` refuses the
          // second write, this is only the paint).
          setFlashActionBusy(toastId, true);

          // ⚠️ NO DISMISS UNTIL THE REPOST ACTUALLY LANDS. Dismissing here,
          // unconditionally, would be the exact bug the note names: a
          // refusal leaves this toast on screen (still true — the note is
          // still deleted) while `writeNoteAndPatch`'s own refusal branch
          // says so through the same danger flash `onSaveNote` uses. Only a
          // genuine success — the note is actually back — takes this toast
          // down.
          //
          // ⚠️ `toastId` IS PASSED AS `ownToastId` — the superseded-Undo guard. See
          // `writeNoteAndPatch`'s own docblock: it is what lets a repost that
          // has been superseded by a newer write (a save elsewhere for the
          // same habit+day, landed during this round trip) refuse to apply
          // `previousNote` on top of it.
          void writeNoteAndPatch(habit, previousNote, day, toastId).then((undone) => {
            if (undone) {
              dismissFlash(toastId);
              return;
            }

            // A genuine refusal — a supersede already dismissed this toast
            // itself, from the write that won, so this branch only runs for
            // the "still up, still retryable" case. The word goes pressable
            // again, the same "drawn again, not un-flagged" bargain
            // `childMoveUndo.ts` keeps, done here with a plain un-busy since
            // this toast's own message never needs to change for a retry.
            setFlashActionBusy(toastId, false);
          });
        },
      });

      pendingNoteUndoRef.current[key] = toastId;
    });
  };

  const onDraftChange = <K extends keyof HabitDraft>(field: K, value: HabitDraft[K]): void => {
    setDraft((was) => ({ ...was, [field]: value }));
  };

  const onToggleDraftDay = (isoDay: number): void => {
    setDraft((was) => toggleDraftDay(was, isoDay));
  };

  const onAddReminder = (hhmm: string): void => {
    setDraft((was) => addDraftReminder(was, hhmm));
  };

  const onRemoveReminder = (hhmm: string): void => {
    setDraft((was) => ({
      ...was,
      reminders: was.reminders.filter((r) => r !== hhmm),
    }));
  };

  const onOpenCreate = (): void => {
    sheetOpenerRef.current = overlayOpener();
    setSheetMode('create');
    setEditingId(null);
    setDraft(emptyHabitDraft());
    sheetOpenRef.current = true;
    setSheetOpen(true);
  };

  const onOpenEdit = (habit: HabitRow): void => {
    sheetOpenerRef.current = overlayOpener();
    setSheetMode('edit');
    setEditingId(habit.id);
    setDraft(habitDraftFrom(habit));
    sheetOpenRef.current = true;
    setSheetOpen(true);
  };

  const onCloseSheet = (): void => {
    if (saving) return;
    closeSheet();
  };

  const onOpenPause = (habit: HabitRow): void => {
    pauseOpenerRef.current = overlayOpener();
    setPauseHabitId(habit.id);
  };

  const onClosePause = (): void => {
    setPauseHabitId(null);
    restoreFocus(pauseOpenerRef);
  };

  const onSave = (): void => {
    if (saving) return;
    if (draft.title.trim() === '') {
      say(labels.saveFailed, 'danger');
      return;
    }

    // ⚠️ CLAIMED LIKE ANY OTHER PER-HABIT WRITE, EDIT MODE ONLY. `create` has
    // no id yet — nothing existing can collide with a habit that does not
    // exist — but `edit` writes the same row a check-in / skip / pause might
    // already be mid-flight on (⋯ → Edit carries no busy guard of its own).
    // Without this claim, both replies land: the edit's `reload()` brings the
    // new target, then the check-in's stale closure computes `patchFromBody`
    // against the PRE-EDIT habit and overwrites it with a progress label for
    // the old target — see the docblock on `inFlightRef` above.
    const claimedId = editingId;
    if (claimedId !== null && !claimHabit(claimedId)) {
      say(labels.saveFailed, 'danger');
      return;
    }

    setSaving(true);
    const payload = habitDraftPayload(draft);
    const endpoint =
      sheetMode === 'create' || editingId === null ? urls.store : urlFor(urls.update, editingId);

    void post(endpoint, payload).then((result) => {
      setSaving(false);
      if (claimedId !== null) releaseHabit(claimedId);

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      closeSheet();
      reload();
    });
  };

  const onSkip = (habit: HabitRow): void => {
    if (inFlightRef.current.has(habit.id) || urls.skip === undefined) return;

    if (!claimHabit(habit.id)) return;

    void post(urlFor(urls.skip, habit.id), {}).then((result) => {
      releaseHabit(habit.id);

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      if (result.kind !== 'ok') return;

      setStatusOverrides((was) => ({
        ...was,
        [habit.id]: patchFromBody(habit, result.body as Record<string, unknown>, currency),
      }));
    });
  };

  const onPause = (habit: HabitRow, until: string | null): void => {
    if (inFlightRef.current.has(habit.id) || urls.pause === undefined) return;

    if (!claimHabit(habit.id)) return;

    void post(urlFor(urls.pause, habit.id), { paused_until: until }).then((result) => {
      releaseHabit(habit.id);

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      reload();
    });
  };

  const onResume = (habit: HabitRow): void => {
    onPause(habit, null);
  };

  /** Claimed the same as every other per-habit write — see `inFlightRef`'s own docblock. Idempotent, so losing this particular race would not corrupt anything, but there is no reason to leave it the one write that skips the claim. */
  const onRestore = (id: number): void => {
    if (urls.restore === undefined) return;
    if (!claimHabit(id)) return;

    void post(urlFor(urls.restore, id), {}).then((result) => {
      releaseHabit(id);

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      reload();
    });
  };

  /**
   * ⚠️ CLAIMS EVERY ID IN THE MOVE, NOT JUST ONE — a reorder is a write that
   * can change ANY row's position, so "one row busy" is the wrong grain for
   * it. Without this, habits [A,B,C,D]: Down on A posts [B,A,C,D]; before that
   * reload lands, Down on C reads the same stale `props.habits` and posts
   * [A,B,D,C] — last write wins, and one of the two moves silently vanishes.
   * Claiming the whole `habitIds` array up front means a second reorder
   * refuses here (some id it touches is already claimed) before it ever
   * calls `post`, exactly like a second check-in on a busy row. It also gives
   * `HabitsView`'s own `disabled={busy}` on every Up/Down button something
   * true to read for the whole round-trip — `busyIds` reaching it as `[]`
   * always was the reason those buttons could never disable.
   */
  const onReorder = (habitIds: number[]): void => {
    if (urls.reorder === undefined) return;
    if (habitIds.some((id) => inFlightRef.current.has(id))) return;

    habitIds.forEach((id) => inFlightRef.current.add(id));
    setBusyIds((was) => Array.from(new Set([...was, ...habitIds])));

    void post(urls.reorder, { habit_ids: habitIds }).then((result) => {
      habitIds.forEach((id) => inFlightRef.current.delete(id));
      setBusyIds((was) => was.filter((id) => !habitIds.includes(id)));

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      reload();
    });
  };

  const onArchive = (): void => {
    if (saving || editingId === null) return;

    // See `onSave`'s own comment on the same claim, immediately above it.
    const claimedId = editingId;
    if (!claimHabit(claimedId)) {
      say(labels.saveFailed, 'danger');
      return;
    }

    setSaving(true);
    void post(urlFor(urls.archive, editingId), {}).then((result) => {
      setSaving(false);
      releaseHabit(claimedId);

      if (result.kind === 'refused') {
        say(result.error ?? labels.saveFailed, 'danger');
        return;
      }

      closeSheet();
      reload();
    });
  };

  const onCloseNoteModal = (): void => {
    setNoteModalHabitId(null);
    setNoteModalDay(null);
    restoreFocus(noteOpenerRef);
  };

  // ⚠️ ESCAPE / OUTSIDE-CLICK FOR THE THREE OVERLAYS — `FocusView`'s own
  // "Not now" panel established the pattern this mirrors (see `Focus.tsx`'s
  // own docblock): the open state lives here, not in the Tier A view, so
  // dismissal on a `document`-level event is this container's job. Each
  // effect is registered only while its own overlay is open and torn down
  // the moment it closes or this screen unmounts.
  //
  // ⚠️ `pointerdown`, NEVER `click` — react-native-web's `Pressable` eats a
  // click (and Enter/Space) before it reaches a `document` listener in the
  // bubble phase; `pointerdown` fires ahead of that swallow.
  //
  // ⚠️ OVERLAY PRECEDENCE — SHEET > PAUSE PANEL > NOTE MODAL, EXPLICITLY,
  // because more than one CAN end up open at once (`openNoteModalOrDefer`
  // stops a check-in's reply from stacking the note modal under the sheet,
  // but nothing stops the sheet or the pause panel opening OVER an
  // already-open note modal, and the pause panel and the sheet are each
  // reachable without the other's own control being disabled). Without an
  // order, a single Escape or outside press reaches every listener that is
  // currently attached — not just the one the reader can see — and each acts
  // independently: two overlays would both close on one keystroke, which is
  // how finding 1's Escape lost a half-typed create-sheet draft to a note
  // modal it could not even see (`z-index` made it invisible underneath).
  // The sheet holds the most state (a whole habit's fields) so it ranks
  // highest and never defers to the other two — its own effect checks
  // nothing beyond `sheetOpen`. The pause effect also reads `sheetOpen`, and
  // the note effect also reads `sheetOpen` AND `pauseHabitId`, each listed in
  // that effect's own dependency array so the closure is never stale — the
  // same reasoning `sheetOpenRef` exists for outside a render, where a plain
  // state read WOULD be stale. Each no-ops on a higher-ranked overlay rather
  // than acting, leaving that single keystroke to whichever effect actually
  // ranks highest right now.
  useEffect(() => {
    if (!sheetOpen) return undefined;

    // ⚠️ THE SHEET NEVER DISMISSES ON AN OUTSIDE PRESS, AND THAT IS DELIBERATE.
    // The Escape/outside-click pattern the other two overlays use came from a
    // small popover; the sheet is a twenty-field data-entry form, and
    // `onOpenCreate`/`onOpenEdit` reset the draft, so a dismissal is
    // unrecoverable. A reader clicking the dim area beside the card to get rid
    // of a browser autofill dropdown would lose a title, a schedule, a goal,
    // three reminders and two quotes with no confirmation. Escape still works,
    // but ONLY while nothing has been typed — `HabitsView` reports that
    // through `onDraftPristineChange`, and it is read from a ref because this
    // listener is a stable closure and a state read here would be stale.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && draftPristineRef.current) onCloseSheet();
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetOpen, saving]);

  useEffect(() => {
    if (pauseHabitId === null) return undefined;

    const inside = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      target.closest(`[data-testid="habit-pause-panel-content-${pauseHabitId}"]`) !== null;

    const onPointerDown = (event: PointerEvent): void => {
      if (sheetOpen) return; // OVERLAY PRECEDENCE — see this file's docblock above the sheet's own effect.
      if (!inside(event.target)) onClosePause();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (sheetOpen) return;
      if (event.key === 'Escape') onClosePause();
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pauseHabitId, sheetOpen]);

  useEffect(() => {
    if (noteModalHabitId === null) return undefined;

    const inside = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      target.closest(`[data-testid="habit-note-modal-content-${noteModalHabitId}"]`) !== null;

    const onPointerDown = (event: PointerEvent): void => {
      if (sheetOpen || pauseHabitId !== null) return; // OVERLAY PRECEDENCE — see this file's docblock above the sheet's own effect.
      if (!inside(event.target)) onCloseNoteModal();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (sheetOpen || pauseHabitId !== null) return;
      if (event.key === 'Escape') onCloseNoteModal();
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteModalHabitId, sheetOpen, pauseHabitId]);

  /**
   * `diaryOverrides` applied to `habits` — never mutated, rebuilt every
   * render. Only the habit/day pairs a past-day note save actually touched
   * get a new `diary` array; every other habit object keeps its identity.
   * `HabitsView` reads `habit.diary` exactly as it always has (see the
   * note on `diaryOverrides` above) — this is the one place the override
   * map ever gets read.
   */
  const habitsForView: HabitRow[] =
    Object.keys(diaryOverrides).length === 0
      ? habits
      : habits.map((habit) => {
          const overrides = diaryOverrides[habit.id];
          if (overrides === undefined || habit.diary === undefined) return habit;
          return {
            ...habit,
            diary: habit.diary.map((entry) =>
              Object.prototype.hasOwnProperty.call(overrides, entry.day)
                ? { ...entry, note: overrides[entry.day] }
                : entry,
            ),
          };
        });

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span>{labels.dateline}</span>}
        actions={
          <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={onOpenCreate}>
            <i className="fas fa-plus" aria-hidden="true" />
            {labels.new}
          </button>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack tasks-habits">
          <HabitsView
            today={today}
            habits={habitsForView}
            archived={archived}
            ledger={ledger}
            quoteCatalogue={quoteCatalogue}
            preferences={preferences}
            urls={urls}
            labels={labels}
            firstDay={region?.weekStart}
            timeFormat={region?.clock}
            statusOverrides={statusOverrides}
            busyIds={busyIds}
            sheetOpen={sheetOpen}
            sheetMode={sheetMode}
            editingId={editingId}
            draft={draft}
            noteModalHabitId={noteModalHabitId}
            noteModalDay={noteModalDay}
            pauseHabitId={pauseHabitId}
            onOpenPause={onOpenPause}
            onClosePause={onClosePause}
            reduceMotion={prefersReducedMotion()}
            icon={icon}
            onToggleToday={onToggleToday}
            onAdjustToday={onAdjustToday}
            onSetAmount={onSetAmount}
            onSkip={onSkip}
            onOpenNote={(habit, day) => openNoteModalOrDefer(habit.id, day)}
            onPause={onPause}
            onResume={onResume}
            renderPauseDateInput={renderPauseDateInput}
            onRestore={onRestore}
            onReorder={onReorder}
            onSaveNote={onSaveNote}
            onDeleteNote={onDeleteNote}
            onCloseNoteModal={onCloseNoteModal}
            onOpenCreate={onOpenCreate}
            onOpenEdit={onOpenEdit}
            onCloseSheet={onCloseSheet}
            onDraftPristineChange={(pristine) => {
              draftPristineRef.current = pristine;
            }}
            onDraftChange={onDraftChange}
            onToggleDraftDay={onToggleDraftDay}
            onAddReminder={onAddReminder}
            onRemoveReminder={onRemoveReminder}
            onSave={onSave}
            onArchive={onArchive}
          />
        </div>
      </div>
    </>
  );
}
