/**
 * Habits — personal streaks and an optional play-money stash. The Tier A view
 * `resources/js/web/screens/App/Habits.tsx` hands props and callbacks; this
 * file prints what it is given and fires those callbacks, never transport.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `resources/js/ui/system/` (plus the
 * settings `Toggle`) only. Every sentence arrived finished from
 * `HabitsController::show()` — this file asks no lang key of its own.
 *
 * ⚠️ ONLY TODAY TOGGLES ON THE WEB. Past and future week cells are
 * decoration there; the server already set `canToggle` false for them.
 * Pressing a non-toggleable day is a no-op. The phone marks past days
 * toggleable and takes them through `onToggleDay`. Count goals honour `checkMode` in the container (auto /
 * complete_all / manual amount), not here. Auto +1 uses a − / + stepper so
 * a second tap no longer undoes the first — you can climb to the target.
 *
 * ⚠️ THE SHEET IS LOCAL STATE, NOT A ROUTE. Create and edit share one form;
 * the container owns the writes. Closing the sheet clears the draft without
 * asking the server.
 *
 * ⚠️ REWARD MODE IS A GOLD PANEL, NOT ANOTHER FIELD. Currency lives in
 * Account › Habits settings — this panel is unit / aim / target only.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type Style } from '@piju/ui';
import { clockLabel } from '@piju/core/when/format';

import { useTokens } from '@piju/ui/tokens';
import { Button, RowMenu, type RowMenuItem } from '../system/index';
import { Field } from '@piju/ui/components/system/Field';
import { Meter } from './Meter';
import { Toggle } from '@piju/ui/components/settings/Toggle';

export type HabitFrequency = 'daily' | 'weekly' | 'interval';
export type HabitGoalKind = 'binary' | 'count';
export type HabitCheckMode = 'auto' | 'manual' | 'complete_all';
export type HabitDurationPreset = 'forever' | '7' | '21' | '30' | '100' | '365' | 'custom';

export interface HabitWeekDay {
  day: string;
  expected: boolean;
  kept: boolean;
  met?: boolean;
  amount?: number;
  note?: string | null;
  isToday: boolean;
  canToggle: boolean;
  skipped?: boolean;
}

export interface HabitMonthDay {
  day: string;
  kept: boolean;
  met?: boolean;
  amount?: number;
  isToday: boolean;
}

export interface HabitReward {
  enabled: boolean;
  unit: number;
  aim: string | null;
  target: number | null;
  balance: number;
  balanceLabel: string;
  /** 0–1 from the server; drawn as a percentage on `Meter`. */
  progress: number | null;
}

export interface HabitCountProgress {
  amount: number;
  target: number;
  label: string;
}

export interface HabitQuote {
  id: number;
  source: 'stock' | 'custom' | string;
  stockKey: string | null;
  body: string;
  enabled: boolean;
  position: number;
}

export interface HabitDiaryEntry {
  day: string;
  /** Localised full day from the server, e.g. "Sunday 14 September 2026". */
  dayLabel?: string;
  note: string;
  kept: boolean;
  skipped: boolean;
  amount: number;
}

export interface HabitQuoteDraft {
  source: 'stock' | 'custom';
  stockKey?: string | null;
  body: string;
  enabled: boolean;
}

export interface HabitQuoteCatalogueEntry {
  key: string;
  body: string;
}

export interface HabitRow {
  id: number;
  title: string;
  color: string | null;
  frequency: HabitFrequency;
  schedule: { days?: number[]; times_per_week?: number; every?: number };
  goalKind: HabitGoalKind;
  goalTarget: number | null;
  goalUnitName: string | null;
  checkMode: HabitCheckMode;
  durationKind: 'forever' | 'days' | 'custom';
  durationDays: number | null;
  startsOn: string | null;
  endsOn: string | null;
  reminders: string[];
  streak: number;
  streakLongest: number;
  week: HabitWeekDay[];
  month: HabitMonthDay[];
  todayAmount: number;
  todayNote: string | null;
  todayMet: boolean;
  todaySkipped?: boolean;
  pausedUntil?: string | null;
  archivedAt?: string | null;
  endsReason?: string | null;
  countProgress: HabitCountProgress | null;
  reward: HabitReward;
  quotes?: HabitQuote[];
  quoteToday?: string | null;
  diary?: HabitDiaryEntry[];
  /** Per-habit url map may include `note` with `__ID__`; container resolves it. */
  urls?: { note?: string };
}

export interface HabitsUrls {
  store: string;
  update: string;
  archive: string;
  checkin: string;
  uncheck: string;
  note: string;
  skip?: string;
  pause?: string;
  restore?: string;
  reorder?: string;
}

export interface HabitsLabels {
  dateline: string;
  empty: string;
  emptyHint: string;
  new: string;
  edit: string;
  archive: string;
  title: string;
  frequency: string;
  frequencyDaily: string;
  frequencyWeekly: string;
  frequencyInterval: string;
  schedule: string;
  timesPerWeek: string;
  everyDays: string;
  goal: string;
  goalBinary: string;
  goalCount: string;
  goalTarget: string;
  goalUnit: string;
  checkMode: string;
  checkAuto: string;
  checkManual: string;
  checkCompleteAll: string;
  duration: string;
  durationForever: string;
  durationCustom: string;
  endsOn: string;
  reminders: string;
  remindersAdd: string;
  remindersHint: string;
  note: string;
  noteSave: string;
  amountPrompt: string;
  reward: string;
  rewardHint: string;
  rewardUnit: string;
  rewardAim: string;
  rewardTarget: string;
  streak: string;
  checkIn: string;
  uncheck: string;
  amountSave: string;
  save: string;
  cancel: string;
  saveFailed: string;
  skip: string;
  skipAlreadyKept: string;
  pause: string;
  pauseUntil: string;
  resume: string;
  pausedUntil: string;
  restore: string;
  archived: string;
  reorderUp: string;
  reorderDown: string;
  colour: string;
  ledger: string;
  ledgerEmpty: string;
  ledgerReasons: Record<string, string>;
  quotes: string;
  quotesHint: string;
  quotesAddStock: string;
  quotesAddCustom: string;
  quotesCustomPlaceholder: string;
  quotesAnother: string;
  diary: string;
  diaryEmpty: string;
  diaryOpen: string;
  diaryBack: string;
  /** Diary meta for a kept day — distinct from `skip`'s "Skip today" tense. */
  diaryKept: string;
  /** Diary meta for a skipped day — distinct from `skip`'s "Skip today" tense. */
  diarySkipped: string;
  month: string;
  noteModalTitle: string;
  noteModalSave: string;
  noteModalLater: string;
  /** Row menu: open the note modal on a day that has no note yet. */
  noteAdd: string;
  /** Row menu, and the modal's own heading, when today already has a note. */
  noteEdit: string;
  /** Why the row menu's note entry is disabled — `setNote` needs a check-in. */
  noteNeedsCheckIn: string;
  /** Accessibility label for a diary entry's own edit-note control (no `title` is set). */
  diaryEdit: string;
  /**
   * A `:day` template, composed on the canvas with the diary entry's own
   * `dayLabel` via `.replace(':day', dayLabel)` — for the note modal's
   * heading when it is editing a PAST day rather than today. The controller
   * hands this over as a fixed string carrying a literal `:day` placeholder
   * and no Laravel-side substitution: only the browser knows which day's
   * modal is open, so only the browser can fill it in.
   */
  noteDayHeading: string;
  /** The note modal's flash when a past-day save answers `success: false` — that day has no check-in row to write the note onto. */
  noteDayRefused: string;
  /** The note modal's destructive button — shown only when the day it is editing already has a stored note (never a reader's unsaved draft). */
  noteDelete: string;
  /** The toast after a successful delete, paired with `noteUndo` as its pressable action. */
  noteDeleted: string;
  /** That toast's own Undo word. */
  noteUndo: string;
  rowMenu: string;
  pauseUntilAction: string;
  /** `:done of :total done today` — the list's head line; absent, it is not drawn. */
  todaySummary?: string;
  /** The quote editor's enabled toggle. */
  quoteOn: string;
  quoteOff: string;
  /** ISO weekdays 1–7 (Mon–Sun), already translated. */
  weekdays: string[];
}

export interface HabitsPreferences {
  enabled: boolean;
  rewardCurrency: string;
  currencies: string[];
  remindersRespectQuietHours?: boolean;
}

export interface HabitArchived {
  id: number;
  title: string;
  endsOn: string | null;
  archivedAt: string | null;
  ended: boolean;
}

export interface HabitLedgerEntry {
  habitId: number;
  habitTitle: string;
  day: string;
  reason: string;
  kind: string;
  amount: number;
  signedAmount: number;
  label: string;
}

/** Wire shape from `HabitsController` / `HabitService::forScreen`. */
export interface HabitsProps {
  today: string;
  habits: HabitRow[];
  archived?: HabitArchived[];
  ledger?: HabitLedgerEntry[];
  quoteCatalogue?: HabitQuoteCatalogueEntry[];
  /** Leaves the form's quotes editor out: the phone, whose feed carries no quotes. */
  hideQuotes?: boolean;
  /** Leaves the reward ledger panel out: a host (the desktop) whose feed carries no ledger. */
  hideLedger?: boolean;
  /**
   * Draws ONLY the create/edit form's fields, flat — no list, no card, no head
   * and no Save/Cancel: the phone hosts them in its own native sheet, whose
   * head is ✕ / title / ✓ (edit keeps Archive, at the foot). The web leaves it off.
   */
  formOnly?: boolean;
  preferences?: HabitsPreferences;
  urls: HabitsUrls;
  labels: HabitsLabels;
}

export interface HabitDraft {
  title: string;
  frequency: HabitFrequency;
  days: number[];
  timesPerWeek: string;
  everyDays: string;
  goalKind: HabitGoalKind;
  goalTarget: string;
  goalUnitName: string;
  checkMode: HabitCheckMode;
  durationPreset: HabitDurationPreset;
  endsOn: string;
  reminders: string[];
  rewardEnabled: boolean;
  rewardUnit: string;
  rewardAim: string;
  rewardTarget: string;
  color: string | null;
  quotes: HabitQuoteDraft[];
}

/**
 * ⚠️ THE FORM'S DRAFT, SHARED BY EVERY CONTAINER. The web's `/habits` and the
 * phone's Habits tab open, fill and send the same sheet; these are the web
 * container's own helpers, moved here so both say the same payload.
 */
export function emptyHabitDraft(): HabitDraft {
  return {
    title: '',
    frequency: 'daily',
    days: [1, 2, 3, 4, 5, 6, 7],
    timesPerWeek: '3',
    everyDays: '2',
    goalKind: 'binary',
    goalTarget: '1',
    goalUnitName: '',
    checkMode: 'auto',
    durationPreset: 'forever',
    endsOn: '',
    reminders: [],
    rewardEnabled: false,
    rewardUnit: '10',
    rewardAim: '',
    rewardTarget: '',
    color: null,
    quotes: [],
  };
}

function durationPresetFrom(habit: HabitRow): HabitDurationPreset {
  if (habit.durationKind === 'forever') return 'forever';
  if (habit.durationKind === 'custom') return 'custom';
  const days = habit.durationDays;
  if (days === 7 || days === 21 || days === 30 || days === 100 || days === 365) {
    return String(days) as HabitDurationPreset;
  }
  return 'custom';
}

function quotesFrom(habit: HabitRow): HabitQuoteDraft[] {
  return (habit.quotes ?? []).map((quote) => ({
    source: quote.source === 'custom' ? 'custom' : 'stock',
    stockKey: quote.stockKey,
    body: quote.body,
    enabled: quote.enabled,
  }));
}

export function habitDraftFrom(habit: HabitRow): HabitDraft {
  return {
    title: habit.title,
    frequency: habit.frequency ?? 'daily',
    days: [...(habit.schedule.days ?? [1, 2, 3, 4, 5, 6, 7])],
    timesPerWeek: String(habit.schedule.times_per_week ?? 3),
    everyDays: String(habit.schedule.every ?? 2),
    goalKind: habit.goalKind ?? 'binary',
    goalTarget: habit.goalTarget !== null ? String(habit.goalTarget) : '1',
    goalUnitName: habit.goalUnitName ?? '',
    checkMode: habit.checkMode ?? 'auto',
    durationPreset: durationPresetFrom(habit),
    endsOn: habit.endsOn ?? '',
    reminders: [...(habit.reminders ?? [])],
    rewardEnabled: habit.reward.enabled,
    rewardUnit: String(habit.reward.unit),
    rewardAim: habit.reward.aim ?? '',
    rewardTarget: habit.reward.target !== null ? String(habit.reward.target) : '',
    color: habit.color,
    quotes: quotesFrom(habit),
  };
}

export function habitDraftPayload(draft: HabitDraft): Record<string, unknown> {
  const frequency = draft.frequency;
  let schedule: Record<string, unknown>;
  if (frequency === 'weekly') {
    schedule = { times_per_week: Math.max(1, Math.min(7, parseInt(draft.timesPerWeek, 10) || 1)) };
  } else if (frequency === 'interval') {
    schedule = { every: Math.max(1, parseInt(draft.everyDays, 10) || 1) };
  } else {
    schedule = { days: draft.days };
  }

  let duration_kind: string = 'forever';
  let duration_days: number | null = null;
  let ends_on: string | null = null;
  if (draft.durationPreset === 'custom') {
    duration_kind = 'custom';
    ends_on = draft.endsOn.trim() === '' ? null : draft.endsOn.trim();
  } else if (draft.durationPreset !== 'forever') {
    duration_kind = 'days';
    duration_days = parseInt(draft.durationPreset, 10);
  }

  return {
    title: draft.title.trim(),
    frequency,
    schedule,
    goal_kind: draft.goalKind,
    goal_target:
      draft.goalKind === 'count'
        ? Math.max(1, parseInt(draft.goalTarget, 10) || 1)
        : null,
    goal_unit_name:
      draft.goalKind === 'count'
        ? draft.goalUnitName.trim() === ''
          ? null
          : draft.goalUnitName.trim()
        : null,
    check_mode: draft.goalKind === 'count' ? draft.checkMode : 'auto',
    duration_kind,
    duration_days,
    ends_on,
    reminders: draft.reminders.slice(0, 5),
    reward_enabled: draft.rewardEnabled,
    reward_unit: Math.max(1, parseInt(draft.rewardUnit, 10) || 10),
    reward_aim: draft.rewardAim.trim() === '' ? null : draft.rewardAim.trim(),
    reward_target:
      draft.rewardTarget.trim() === '' ? null : Math.max(1, parseInt(draft.rewardTarget, 10) || 1),
    color: draft.color,
    quotes: draft.quotes.map((quote) => ({
      source: quote.source,
      stock_key: quote.source === 'stock' ? (quote.stockKey ?? null) : null,
      body: quote.body,
      enabled: quote.enabled,
    })),
  };
}

/** Toggle a weekday in the draft's schedule; the last one stays. */
export function toggleDraftDay(draft: HabitDraft, isoDay: number): HabitDraft {
  const has = draft.days.includes(isoDay);
  const days = has ? draft.days.filter((d) => d !== isoDay) : [...draft.days, isoDay].sort((a, b) => a - b);
  return { ...draft, days: days.length === 0 ? [isoDay] : days };
}

/** Add a reminder time, at most five and no repeats. */
export function addDraftReminder(draft: HabitDraft, hhmm: string): HabitDraft {
  if (draft.reminders.includes(hhmm) || draft.reminders.length >= 5) return draft;
  return { ...draft, reminders: [...draft.reminders, hhmm].sort() };
}

export interface HabitStatusPatch {
  kept: boolean;
  balance: number;
  balanceLabel: string;
  streak: number;
  amount?: number;
  note?: string | null;
  countProgressLabel?: string | null;
  skipped?: boolean;
}

export interface HabitsViewProps extends HabitsProps {
  /**
   * The reader's first day of the week, as an ISO weekday (1|6|7) — plan D10.
   * Reorders the daily-schedule discs for DISPLAY only; `onToggleDraftDay`
   * still takes the ISO number and `draft.days` still stores it. Defaults to
   * Monday, which reproduces every existing caller's output unchanged.
   */
  firstDay?: number;
  /**
   * `24h` or `12h` (plan D9/D10) — the reminder chips' own clock. Defaults to
   * `24h`, which reproduces every existing caller's output unchanged.
   */
  timeFormat?: '24h' | '12h';
  /** Optional overlays from the container after a check-in / uncheck. */
  statusOverrides?: Readonly<Record<number, HabitStatusPatch>>;
  busyIds?: readonly number[];
  sheetOpen: boolean;
  sheetMode: 'create' | 'edit';
  editingId: number | null;
  draft: HabitDraft;
  /** Habit whose post-check-in note modal is open; owned by the container. */
  noteModalHabitId: number | null;
  /**
   * The day the open note modal is editing — `null`/absent means today, same
   * as `onOpenNote`'s own optional `day`. Owned by the container alongside
   * `noteModalHabitId`, for the same reason: this view cannot remember which
   * day it was opened for across the container's own re-renders any better
   * than it can remember whether it is open at all.
   */
  noteModalDay?: string | null;
  /**
   * Habit whose "Pause until" panel is open; owned by the container, same as
   * `sheetOpen` / `noteModalHabitId` — a container cannot dismiss on Escape
   * or an outside click state it cannot see, and this view may not add its
   * own `document` listeners (Tier A).
   */
  pauseHabitId: number | null;
  onOpenPause: (habit: HabitRow) => void;
  onClosePause: () => void;
  /**
   * Product or OS "reduce motion" — container reads `tasks-reduce-motion` /
   * `prefers-reduced-motion`. Diary then swaps faces at once instead of a 3D flip.
   */
  reduceMotion?: boolean;
  icon: (glyph: string) => React.ReactNode;
  onToggleToday: (habit: HabitRow) => void;
  /**
   * A past week cell the container marked `canToggle` (the phone, D15 of the
   * mobile web-parity plan). Absent — the web — only today toggles.
   */
  onToggleDay?: (habit: HabitRow, day: string) => void;
  /** Auto count: −1 / +1 without the day-cell toggle eating progress. */
  onAdjustToday: (habit: HabitRow, delta: 1 | -1) => void;
  onSetAmount: (habit: HabitRow, amount: number) => void;
  onSkip?: (habit: HabitRow) => void;
  /**
   * Open the note modal for a habit from the row menu, so today's note can be
   * read, rewritten or emptied after the check-in that first offered it — the
   * modal itself is the same one the check-in opens, and the container owns
   * both through `noteModalHabitId`. Also fired from a diary entry's own edit
   * control, with that entry's `day` — an absent `day` (the row-menu path)
   * still means today.
   */
  onOpenNote?: (habit: HabitRow, day?: string) => void;
  onPause?: (habit: HabitRow, until: string | null) => void;
  onResume?: (habit: HabitRow) => void;
  /**
   * ⚠️ A REAL DATE PICKER, HANDED IN BY THE CONTAINER. `@piju/ui`'s
   * `TextInput` has no `type="date"`, and Tier A may not reach the DOM — so
   * the web container supplies `<input type="date">` here, the same hole
   * `TaskDetailView` uses for the time-log day. Absent, the plain
   * `YYYY-MM-DD` text field stays (tests / a native host without a picker).
   */
  renderPauseDateInput?: (field: {
    defaultValue: string;
    onChange: (value: string) => void;
    resetKey: string;
    label: string;
    min: string;
    testID: string;
  }) => React.ReactNode;
  onRestore?: (id: number) => void;
  onReorder?: (habitIds: number[]) => void;
  /**
   * `day` mirrors `onOpenNote`'s own: absent when the modal opened through
   * the row-menu's today entry, otherwise exactly the `noteModalDay` the
   * modal opened with (which a diary entry for today's own date would still
   * carry, spelled out — this view never collapses that case back to
   * "absent" on the container's behalf).
   */
  onSaveNote: (habit: HabitRow, note: string, day?: string) => void;
  /**
   * Empty the note for `day` (same "absent means today" convention as
   * `onSaveNote`/`onOpenNote`) from the modal's own destructive button —
   * never fired for a day whose stored note is already empty, since this
   * view only renders that button when `storedNoteFor` answers non-empty.
   */
  onDeleteNote?: (habit: HabitRow, day?: string) => void;
  onCloseNoteModal: () => void;
  onOpenCreate: () => void;
  onOpenEdit: (habit: HabitRow) => void;
  onCloseSheet: () => void;
  /**
   * ⚠️ FINDING 4's CONTRACT. The sheet's Escape / outside-click dismissal is
   * wired in the container, same as `pauseHabitId`'s own note explains for
   * why dismissal lives there and not here — but the container's `draft`
   * cannot tell it whether the reader has typed anything worth protecting;
   * only this view sees the not-yet-added reminder text below, and only this
   * view knows what `draft` looked like the instant the sheet opened.
   *
   * Fired whenever that answer changes, for as long as `sheetOpen` stays
   * true: `pristine` is `true` only when `draft` still matches what the
   * sheet opened with (create or edit, whichever) AND the reminder-adder's
   * own text field is empty. The container is expected to let Escape close
   * the sheet only while the last value it received here is `true`, and to
   * stop treating an outside press as a dismissal for the sheet at all — a
   * 20-field form is not `FocusView`'s "Not now" popover, and closing it by
   * accident with no confirmation is a data-loss bug, not a convenience.
   */
  onDraftPristineChange?: (pristine: boolean) => void;
  onDraftChange: <K extends keyof HabitDraft>(field: K, value: HabitDraft[K]) => void;
  onToggleDraftDay: (isoDay: number) => void;
  onAddReminder: (hhmm: string) => void;
  onRemoveReminder: (hhmm: string) => void;
  onSave: () => void;
  onArchive: () => void;
  testID?: string;
}

const DURATION_PRESETS: HabitDurationPreset[] = ['forever', '7', '21', '30', '100', '365', 'custom'];
const HABIT_COLOURS = [
  '#667eea',
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
] as const;

function parseUnit(raw: string): number {
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

/** Mirrors `HabitReward::SYMBOLS` — play-money labels, not FX. */
const REWARD_SYMBOLS: Readonly<Record<string, string>> = {
  EUR: '€',
  USD: '$',
  GBP: '£',
  CHF: 'CHF ',
  JPY: '¥',
  CAD: 'C$',
  AUD: 'A$',
};

function rewardSymbol(currency: string | undefined): string {
  const code = (currency ?? 'EUR').trim().toUpperCase();
  return REWARD_SYMBOLS[code] ?? '€';
}

/** Keep/miss preview: `+€10` / `−€20`. */
function formatRewardDelta(amount: number, currency: string | undefined, sign: '+' | '−'): string {
  return `${sign}${rewardSymbol(currency)}${amount}`;
}

/** `#rrggbb` + alpha channel — soft washes for habit colour without a second paint. */
function withAlpha(hex: string, alpha: number): string {
  const raw = hex.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return hex;
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${raw}${a}`;
}

function Segmented<T extends string>(props: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  testID: string;
  // ⚠️ `Style`, NOT `object`. Every one of these is handed straight to a
  // `style` prop, and `object` is not assignable to `StyleProp` — five of the
  // errors `npx tsc --noEmit` has been reporting on this file came from this
  // one declaration. Nothing in the normal loop typechecks, so they sat here.
  styles: {
    dayToggles: Style;
    dayChip: Style;
    dayChipOn: Style;
    dayChipText: Style;
    dayChipTextOn: Style;
  };
}): React.ReactElement {
  return (
    <View style={props.styles.dayToggles} testID={props.testID}>
      {props.options.map((option) => {
        const on = props.value === option.value;
        return (
          <Pressable
            key={option.value}
            style={[props.styles.dayChip, on && props.styles.dayChipOn]}
            onPress={() => props.onChange(option.value)}
            testID={`${props.testID}-${option.value}`}
          >
            <Text style={[props.styles.dayChipText, on && props.styles.dayChipTextOn]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function HabitsView(props: HabitsViewProps): React.ReactElement {
  const tokens = useTokens();
  const labels = props.labels;
  const weekdays = labels.weekdays;
  const firstDay = props.firstDay ?? 1;
  const timeFormat = props.timeFormat ?? '24h';
  // Seven ISO weekdays, starting from the reader's own first day — display
  // order only; `weekdays[iso - 1]` and `onToggleDraftDay(iso)` still read
  // and write the ISO number.
  const weekOrder = Array.from({ length: 7 }, (_, i) => ((firstDay - 1 + i) % 7) + 1);
  const unit = parseUnit(props.draft.rewardUnit);
  const miss = unit * 2;
  const currency = props.preferences?.rewardCurrency;
  const [reminderDraft, setReminderDraft] = useState('');
  // ⚠️ KEYED BY HABIT ID *AND* DAY, NOT HABIT ID ALONE. The note modal now
  // edits any day in the diary, not only today; a plain `Record<number,
  // string>` would let a draft typed for one day leak onto another the next
  // time the modal opened for the same habit (`noteValue` reads this map
  // before it reads either `habit.todayNote` or the diary). `noteDraftKey`
  // below is the one place that builds the composite key, so every reader
  // and writer agrees on its shape.
  const [noteDrafts, setNoteDrafts] = useState<Readonly<Record<string, string>>>({});
  const [amountDrafts, setAmountDrafts] = useState<Readonly<Record<number, string>>>({});
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [pauseUntilDraft, setPauseUntilDraft] = useState('');
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [flippedHabitId, setFlippedHabitId] = useState<number | null>(null);
  const [cardHeights, setCardHeights] = useState<Readonly<Record<number, number>>>({});
  const [quoteRotation, setQuoteRotation] = useState<Readonly<Record<number, number>>>({});
  const [stockPickerOpen, setStockPickerOpen] = useState(false);
  const reduceMotion = props.reduceMotion === true;

  const styles = StyleSheet.create({
    root: {
      gap: 20,
      position: 'relative',
      flexGrow: 1,
    },
    empty: {
      alignItems: 'center',
      paddingBlock: 72,
      paddingInline: 24,
      gap: 0,
    },
    emptyIconWrap: {
      width: 56,
      height: 56,
      borderRadius: 16,
      backgroundColor: tokens['accent-tint'],
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 18,
    },
    emptyIcon: {
      fontSize: 22,
      color: tokens.accent,
      lineHeight: 22,
    },
    emptyTitle: {
      fontFamily: tokens['font-display'],
      fontSize: 22,
      fontWeight: '600',
      color: tokens.ink,
      textAlign: 'center',
      marginBottom: 8,
      lineHeight: 28,
    },
    emptyHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      color: tokens.muted,
      textAlign: 'center',
      maxWidth: 380,
      lineHeight: 21,
      marginBottom: 22,
    },
    list: {
      gap: 14,
    },
    /**
     * Outer flip stage — no card chrome. The painted card lives on each face
     * so Diary rotates the whole habit card, not an inset panel.
     */
    rowShell: {
      position: 'relative',
      overflow: 'visible',
      zIndex: 0,
      // Web 3D stage — RN ignores unknown keys.
      perspective: '1400px' as unknown as number,
    },
    rowRaised: {
      // Above the reward ledger (a later sibling) while the menu or diary is open.
      zIndex: 20,
    },
    card: {
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 16,
      padding: 16,
      paddingLeft: 14,
      gap: 14,
      backgroundColor: tokens.surface,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.08,
      shadowRadius: 6,
      // Menus hang below the head — overflow must not clip them.
      overflow: 'visible',
      position: 'relative',
      borderLeftWidth: 5,
    },
    /**
     * Streak + ⋯ sit on the FRONT face (last in DOM so week/month cannot
     * paint over the open panel). They flip away with the card; the menu
     * closes before Diary opens.
     */
    menuChrome: {
      position: 'absolute',
      top: 12,
      right: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      zIndex: 50,
    },
    flipInner: {
      position: 'relative',
      width: '100%',
      overflow: 'visible',
      // Pivot in place — edge origins make the card slide while it turns.
      transformOrigin: 'center center',
      transitionProperty: 'transform',
      transitionDuration: '420ms',
      transitionTimingFunction: 'cubic-bezier(0.4, 0.0, 0.2, 1)',
      // Needed at rest too: without it the back's rotateY(180) just mirrors
      // diary text onto the front instead of facing away.
      transformStyle: 'preserve-3d' as unknown as undefined,
    },
    flipInnerReduced: {
      // No 3D stage when motion is off — faces swap by opacity only.
      transformStyle: 'flat' as unknown as undefined,
      transitionDuration: '0ms',
    },
    flipInnerFlipped: {
      transform: [{ rotateY: '180deg' }],
    },
    flipFace: {
      width: '100%',
      gap: 14,
      overflow: 'visible',
      backfaceVisibility: 'hidden',
    },
    /**
     * Once the front has been measured, BOTH faces leave the flow and fill
     * this box. A rotated in-flow front with `backface-visibility: hidden`
     * collapses to a hairline in the browser — the card then slips under the
     * reward ledger. An explicit height on the flip stage stops that.
     */
    flipFacePinned: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
    flipFront: {
      // In flow only until the first onLayout measurement.
    },
    flipFrontHidden: {
      opacity: 0,
    },
    flipBack: {
      gap: 12,
      overflow: 'hidden',
      flexDirection: 'column',
    },
    flipBackRotated: {
      transform: [{ rotateY: '180deg' }],
    },
    // RN-web often ignores StyleSheet `backfaceVisibility`; without this the
    // rotated diary face paints mirrored on the resting card.
    flipBackResting: {
      opacity: 0,
    },
    diaryBackHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      flexShrink: 0,
    },
    diaryBackTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '700',
      color: tokens.ink,
      flexShrink: 1,
    },
    diaryScroll: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },
    diaryEntry: {
      gap: 4,
      paddingBlock: 10,
      borderBottomWidth: 1,
      borderBottomColor: tokens['line-soft'],
    },
    diaryEntryHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    diaryEditButton: {
      width: 24,
      height: 24,
      borderRadius: 6,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    diaryEditIcon: {
      fontSize: 12,
      lineHeight: 14,
      color: tokens.muted,
    },
    rowBody: {
      flex: 1,
      minWidth: 0,
      gap: 14,
    },
    rowSelected: {
      borderColor: tokens.accent,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 18,
    },
    rowHead: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
    },
    titleBlock: {
      flexShrink: 1,
      gap: 4,
      flex: 1,
      minWidth: 0,
      // Room for the absolute streak + ⋯ chrome on the right.
      paddingRight: 128,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '700',
      color: tokens.ink,
      flexShrink: 1,
    },
    quoteText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontStyle: 'italic',
      color: tokens.muted,
      lineHeight: 18,
      flexShrink: 1,
    },
    quoteRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 2,
    },
    quoteAnother: {
      alignSelf: 'flex-start',
      paddingBlock: 1,
    },
    quoteAnotherText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: '600',
      color: tokens.accent,
    },
    progressLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
      color: tokens.muted,
    },
    streak: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingInline: 10,
      paddingBlock: 4,
      borderRadius: 999,
      backgroundColor: tokens['brick-tint'],
    },
    streakText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens['brick-ink'],
    },
    // No streak yet: a quiet pill, no flame — a red "0" reads as a scolding.
    streakNone: {
      backgroundColor: tokens['paper-deep'],
    },
    streakNoneText: {
      color: tokens.muted,
    },
    today: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    todayText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      fontWeight: '600',
      color: tokens.muted,
      flexShrink: 0,
    },
    todayMeter: {
      flex: 1,
      minWidth: 0,
    },
    week: {
      flexDirection: 'row',
      gap: 4,
    },
    day: {
      flex: 1,
      alignItems: 'center',
      gap: 6,
      paddingBlock: 4,
      borderRadius: 10,
    },
    dayLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 12,
      fontWeight: '700',
      color: tokens.muted,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
    },
    dayLabelToday: {
      color: tokens.accent,
    },
    dayDate: {
      fontWeight: '500',
      letterSpacing: 0,
    },
    sectionLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens.muted,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      marginBottom: 8,
    },
    cell: {
      width: 32,
      height: 32,
      borderRadius: 10,
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens.line,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens.paper,
    },
    cellKept: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    cellToday: {
      borderColor: tokens.ink,
      borderWidth: 2,
    },
    cellOff: {
      opacity: 0.28,
    },
    // Not happened yet — dashed, so it never reads as a missed day.
    cellFuture: {
      borderStyle: 'dashed',
      backgroundColor: 'transparent',
      opacity: 0.6,
    },
    cellInvite: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      lineHeight: 16,
      fontWeight: '600',
    },
    cellMark: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 13,
      fontWeight: '800',
      color: tokens['on-accent'],
    },
    cellSkipped: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens.muted,
    },
    pausedBadge: {
      alignSelf: 'flex-start',
      paddingInline: 8,
      paddingBlock: 3,
      borderRadius: 999,
      backgroundColor: tokens['paper-deep'],
    },
    pausedBadgeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '700',
      color: tokens.muted,
    },
    cellAmount: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens.ink,
    },
    amountRow: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'flex-end',
    },
    amountField: {
      flex: 1,
      minWidth: 0,
    },
    reward: {
      gap: 8,
      padding: 12,
      borderRadius: 12,
      backgroundColor: tokens['gold-tint'],
    },
    rewardRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 8,
    },
    balance: {
      fontFamily: tokens['font-display'],
      fontSize: 26,
      lineHeight: 39,
      fontWeight: '700',
      color: tokens['gold-ink'],
    },
    aim: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      fontWeight: '600',
      color: tokens['gold-ink'],
      flexShrink: 1,
      textAlign: 'right',
      opacity: 0.85,
    },
    month: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: tokens['line-soft'],
    },
    monthLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '700',
      color: tokens.muted,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      width: '100%',
      marginBottom: 4,
    },
    monthDot: {
      width: 9,
      height: 9,
      borderRadius: 999,
      backgroundColor: tokens.line,
    },
    monthKept: {
      backgroundColor: tokens.accent,
    },
    monthToday: {
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens.ink,
      backgroundColor: tokens.surface,
    },
    actions: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 2,
      flexWrap: 'wrap',
    },
    countStepper: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 4,
    },
    stepBtn: {
      width: 36,
      height: 36,
      borderRadius: 10,
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens.line,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens.paper,
    },
    stepBtnDisabled: {
      opacity: 0.35,
    },
    stepBtnText: {
      fontFamily: tokens['font-sans'],
      fontSize: 18,
      fontWeight: '700',
      color: tokens.ink,
      lineHeight: 20,
    },
    stepValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '700',
      color: tokens.ink,
      minWidth: 48,
      textAlign: 'center',
    },
    noteBlock: {
      gap: 8,
    },
    sheetBackdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      // ⚠️ AN 8-DIGIT HEX WASH, NOT `color-mix()` — RNW and React Native both
      // drop a `color-mix()` backgroundColor silently, so the tint never
      // reached the DOM/native view and the overlay behind it was clear. `73`
      // is 45% opacity (`SpaceCard.tsx`'s own convention — no scrim/overlay
      // token exists in `palette.ts` to reuse instead).
      backgroundColor: tokens['shade-deep'] + '73',
      zIndex: 40,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 20,
    },
    sheet: {
      width: '100%',
      maxWidth: 440,
      // vh, not % — the backdrop's parent is the page pane, whose height is
      // content-sized, so `maxHeight: 92%` collapsed to a short card and
      // `overflow: hidden` clipped the form with no scrollbar.
      maxHeight: '90vh',
      flexDirection: 'column',
      backgroundColor: tokens.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      overflow: 'hidden',
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.18,
      shadowRadius: 28,
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBlock: 16,
      paddingInline: 18,
      borderBottomWidth: 1,
      borderBottomColor: tokens['line-soft'],
      flexShrink: 0,
    },
    sheetTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexShrink: 1,
    },
    sheetIconWrap: {
      width: 34,
      height: 34,
      borderRadius: 10,
      backgroundColor: tokens['accent-tint'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetIcon: {
      fontSize: 15,
      color: tokens.accent,
      lineHeight: 15,
    },
    sheetTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      lineHeight: 26,
      fontWeight: '700',
      color: tokens.ink,
    },
    sheetClose: {
      width: 32,
      height: 32,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetCloseIcon: {
      fontSize: 18,
      color: tokens.muted,
      lineHeight: 18,
    },
    sheetBody: {
      paddingBlock: 18,
      paddingInline: 18,
      gap: 16,
    },
    sheetScroll: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },
    dayToggles: {
      flexDirection: 'row',
      gap: 6,
      flexWrap: 'wrap',
    },
    dayChip: {
      flexGrow: 1,
      flexBasis: 0,
      minWidth: 48,
      alignItems: 'center',
      justifyContent: 'center',
      paddingBlock: 10,
      paddingInline: 8,
      borderRadius: 10,
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.paper,
    },
    dayChipOn: {
      backgroundColor: tokens['accent-tint'],
      borderColor: tokens.accent,
    },
    dayChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens.muted,
      textAlign: 'center',
    },
    dayChipTextOn: {
      color: tokens.accent,
    },
    flatChips: {
      alignItems: 'flex-start',
    },
    flatChip: {
      flexBasis: 'auto',
      minWidth: 0,
    },
    flatDays: {
      flexWrap: 'nowrap',
      gap: 4,
    },
    flatDay: {
      flexShrink: 1,
      minWidth: 0,
      paddingInline: 0,
    },
    flatForm: {
      gap: 16,
    },
    reminderList: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: 8,
    },
    reminderChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingInline: 10,
      paddingBlock: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.paper,
    },
    reminderChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '700',
      color: tokens.ink,
    },
    reminderRemove: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      fontWeight: '700',
      color: tokens.muted,
      lineHeight: 14,
    },
    reminderAddRow: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'flex-end',
    },
    reminderField: {
      flex: 1,
      minWidth: 0,
    },
    rewardPanel: {
      gap: 12,
      padding: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['gold'],
      backgroundColor: tokens['gold-tint'],
    },
    rewardPanelOff: {
      gap: 4,
      padding: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.paper,
    },
    rewardPreview: {
      flexDirection: 'row',
      gap: 8,
      flexWrap: 'wrap',
    },
    rewardPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingInline: 10,
      paddingBlock: 6,
      borderRadius: 999,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    rewardPillKeep: {
      borderColor: tokens.forest,
      backgroundColor: tokens['forest-tint'],
    },
    rewardPillMiss: {
      borderColor: tokens.brick,
      backgroundColor: tokens['brick-tint'],
    },
    rewardPillText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens.ink,
    },
    rewardPillKeepText: {
      color: tokens['forest-ink'],
    },
    rewardPillMissText: {
      color: tokens['brick-ink'],
    },
    rewardFields: {
      gap: 12,
    },
    rewardPair: {
      flexDirection: 'row',
      gap: 10,
    },
    rewardHalf: {
      flex: 1,
      minWidth: 0,
    },
    sheetActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      justifyContent: 'flex-end',
      paddingBlock: 14,
      paddingInline: 18,
      borderTopWidth: 1,
      borderTopColor: tokens['line-soft'],
      backgroundColor: tokens.paper,
      flexShrink: 0,
    },
    colourSwatches: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    colourSwatch: {
      width: 28,
      height: 28,
      borderRadius: 999,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    colourSwatchOn: {
      borderColor: tokens.ink,
    },
    pauseRow: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'flex-end',
      flexWrap: 'wrap',
    },
    pauseField: {
      flex: 1,
      minWidth: 120,
      gap: 6,
    },
    pauseLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: 600,
      color: tokens.muted,
    },
    panel: {
      gap: 10,
      padding: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.paper,
      // Stay under a raised / flipped habit card.
      position: 'relative',
      zIndex: 0,
    },
    panelTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '700',
      color: tokens.ink,
    },
    ledgerRow: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'baseline',
      flexWrap: 'wrap',
    },
    ledgerDay: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens.muted,
      minWidth: 72,
    },
    ledgerHabit: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      fontWeight: '600',
      color: tokens.ink,
      flexShrink: 1,
    },
    ledgerAmount: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '700',
      color: tokens['gold-ink'],
    },
    ledgerReason: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      color: tokens.muted,
      flexBasis: '100%',
    },
    archivedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingBlock: 8,
    },
    archivedTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 21,
      fontWeight: '600',
      color: tokens.muted,
      flexShrink: 1,
    },
    emptyPanel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.muted,
    },
    diaryMeta: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 13,
      color: tokens.muted,
      opacity: 0.75,
    },
    diaryNote: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      color: tokens.ink,
      lineHeight: 20,
    },
    quoteDraftRow: {
      gap: 8,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.paper,
    },
    quoteDraftHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    quoteDraftBody: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
      lineHeight: 18,
      flexShrink: 1,
    },
    stockPickList: {
      gap: 6,
    },
    stockPickItem: {
      paddingBlock: 10,
      paddingInline: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.paper,
    },
    stockPickText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
      lineHeight: 18,
    },
  });

  // ⚠️ ON THE PHONE A WRAPPED `flexBasis: 0` CHIP IS MEASURED AT ZERO WIDTH:
  // Yoga stood its label a letter per line (tall, text at the bottom) and a
  // lone chip on a wrapped row overran the next heading. There a wrapping row
  // sizes each chip to its label, and the seven days share one row equally.
  const flat = props.formOnly === true;
  const chipStyles = {
    dayToggles: flat ? { ...styles.dayToggles, ...styles.flatChips } : styles.dayToggles,
    dayChip: flat ? { ...styles.dayChip, ...styles.flatChip } : styles.dayChip,
    dayChipOn: styles.dayChipOn,
    dayChipText: styles.dayChipText,
    dayChipTextOn: styles.dayChipTextOn,
  };
  const dayStyles = flat
    ? { ...chipStyles, dayToggles: { ...styles.dayToggles, ...styles.flatDays }, dayChip: { ...styles.dayChip, ...styles.flatDay } }
    : chipStyles;

  const archived = props.archived ?? [];
  const ledger = props.ledger ?? [];
  const catalogue = props.quoteCatalogue ?? [];
  const pauseHabit = props.habits.find((h) => h.id === props.pauseHabitId) ?? null;
  const noteModalHabit = props.habits.find((h) => h.id === props.noteModalHabitId) ?? null;
  /** `null` means today, matching `noteModalDay`'s own absent/`null` contract. */
  const noteModalDay = props.noteModalDay ?? null;

  useEffect(() => {
    setPauseUntilDraft(pauseHabit?.pausedUntil ?? '');
  }, [pauseHabit?.id, pauseHabit?.pausedUntil]);

  useEffect(() => {
    if (!props.sheetOpen) {
      setStockPickerOpen(false);
      // A leftover half-typed reminder from a PRIOR sheet session would
      // otherwise make the NEXT sheet report itself dirty before the reader
      // has touched anything in it.
      setReminderDraft('');
    }
  }, [props.sheetOpen]);

  /**
   * Snapshots `draft` the instant `sheetOpen` turns true. `onOpenCreate` and
   * `onOpenEdit` both set `draft` and `sheetOpen` together in the same
   * container event handler, so by the time this view re-renders with
   * `sheetOpen: true`, `props.draft` already holds that sheet's starting
   * values — comparing later changes back against THIS is what tells create
   * and edit apart without reconstructing either `emptyDraft()` or
   * `draftFrom()`, which live in the container and would only drift from a
   * copy kept here.
   */
  const sheetOpenDraftRef = useRef<HabitDraft | null>(null);

  useEffect(() => {
    // ⚠️ `props.sheetOpen` ONLY. Adding `props.draft` here would re-snapshot
    // on every keystroke — the LATEST draft compared against itself is
    // always "pristine", which is exactly the bug this view exists to avoid.
    sheetOpenDraftRef.current = props.sheetOpen ? props.draft : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.sheetOpen]);

  useEffect(() => {
    if (!props.sheetOpen) return;
    const openedWith = sheetOpenDraftRef.current;
    const pristine =
      openedWith !== null &&
      reminderDraft.trim() === '' &&
      JSON.stringify(props.draft) === JSON.stringify(openedWith);
    props.onDraftPristineChange?.(pristine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.sheetOpen, props.draft, reminderDraft]);

  const patchFor = (habit: HabitRow): HabitStatusPatch | null =>
    props.statusOverrides?.[habit.id] ?? null;

  const isSkippedToday = (habit: HabitRow): boolean => {
    const patch = patchFor(habit);
    if (patch?.skipped !== undefined) return patch.skipped;
    return habit.todaySkipped ?? false;
  };

  const isDaySkipped = (habit: HabitRow, day: HabitWeekDay): boolean => {
    if (day.isToday) return isSkippedToday(habit);
    return day.skipped === true;
  };

  const enabledQuoteBodies = (habit: HabitRow): string[] => {
    const quotes = (habit.quotes ?? []).filter((q) => q.enabled && q.body.trim() !== '');
    return quotes.map((q) => q.body);
  };

  const displayedQuote = (habit: HabitRow): string | null => {
    const bodies = enabledQuoteBodies(habit);
    if (bodies.length === 0) return null;

    const rotation = quoteRotation[habit.id];
    if (rotation !== undefined) {
      return bodies[rotation % bodies.length] ?? bodies[0] ?? null;
    }

    if (habit.quoteToday !== null && habit.quoteToday !== undefined && habit.quoteToday !== '') {
      return habit.quoteToday;
    }

    return bodies[0] ?? null;
  };

  const rotateQuote = (habit: HabitRow): void => {
    const bodies = enabledQuoteBodies(habit);
    if (bodies.length <= 1) return;

    setQuoteRotation((was) => {
      const current = was[habit.id];
      let index: number;
      if (current !== undefined) {
        index = current;
      } else if (habit.quoteToday) {
        const found = bodies.indexOf(habit.quoteToday);
        index = found >= 0 ? found : 0;
      } else {
        index = 0;
      }
      return { ...was, [habit.id]: (index + 1) % bodies.length };
    });
  };

  const reorderIds = (habitId: number, direction: 'up' | 'down'): number[] => {
    const ids = props.habits.map((h) => h.id);
    const index = ids.indexOf(habitId);
    if (index === -1) return ids;
    const swapWith = direction === 'up' ? index - 1 : index + 1;
    if (swapWith < 0 || swapWith >= ids.length) return ids;
    const next = [...ids];
    [next[index], next[swapWith]] = [next[swapWith], next[index]];
    return next;
  };

  const ledgerReason = (reason: string): string =>
    labels.ledgerReasons[reason] ?? reason;

  const balanceLabel = (habit: HabitRow): string =>
    patchFor(habit)?.balanceLabel ?? habit.reward.balanceLabel;

  const streakValue = (habit: HabitRow): number =>
    patchFor(habit)?.streak ?? habit.streak;

  const todayKept = (habit: HabitRow): boolean => {
    const patch = patchFor(habit);
    if (patch !== null) return patch.kept;
    const today = habit.week.find((d) => d.isToday);
    return today?.kept ?? habit.todayMet;
  };

  const todayAmount = (habit: HabitRow): number => {
    const patch = patchFor(habit);
    if (patch?.amount !== undefined) return patch.amount;
    return habit.todayAmount;
  };

  const wouldUndo = (habit: HabitRow): boolean => {
    // Auto count uses the stepper; the day cell only adds.
    if (habit.goalKind === 'count' && habit.checkMode === 'auto') return false;
    return todayKept(habit);
  };

  const dayAmount = (habit: HabitRow, day: HabitWeekDay): number =>
    day.isToday ? todayAmount(habit) : (day.amount ?? 0);

  const amountValue = (habit: HabitRow): string => {
    if (Object.prototype.hasOwnProperty.call(amountDrafts, habit.id)) {
      return amountDrafts[habit.id] ?? '';
    }
    return String(todayAmount(habit));
  };

  const cellContent = (habit: HabitRow, day: HabitWeekDay, kept: boolean): React.ReactNode => {
    if (isDaySkipped(habit, day)) {
      return <Text style={styles.cellSkipped}>–</Text>;
    }
    if (kept) {
      return <Text style={styles.cellMark}>✓</Text>;
    }
    if (habit.goalKind === 'count') {
      const amount = dayAmount(habit, day);
      if (amount > 0) {
        return <Text style={styles.cellAmount}>{String(amount)}</Text>;
      }
    }
    return null;
  };

  const progressLabel = (habit: HabitRow): string | null => {
    const patch = patchFor(habit);
    if (patch?.countProgressLabel !== undefined) return patch.countProgressLabel;
    if (habit.countProgress !== null) return habit.countProgress.label;
    return null;
  };

  const rewardProgress = (habit: HabitRow): number | null => {
    if (!habit.reward.enabled || habit.reward.target === null || habit.reward.target <= 0) {
      return null;
    }
    const balance = patchFor(habit)?.balance ?? habit.reward.balance;
    return Math.max(0, Math.min(1, balance / habit.reward.target));
  };

  /** The one place that builds `noteDrafts`' composite key — see its own docblock. */
  const noteDraftKey = (habitId: number, day?: string | null): string =>
    day !== undefined && day !== null ? `${habitId}:${day}` : `${habitId}:today`;

  /**
   * ⚠️ AN ABANDONED DRAFT MUST NOT OUTLIVE THE MODAL IT WAS TYPED IN. Closing
   * with X, Escape or an outside click never calls `onSaveNote` — all three
   * just null out `props.noteModalHabitId` in the container — so without
   * this, `noteValue()` below would keep answering with the unsaved
   * keystrokes the next time this exact habit/day's modal opened, instead of
   * the server's own text. `closedNoteRef` remembers which key was open so
   * the ONE draft belonging to it can be dropped the moment the id goes back
   * to `null`, never the whole map (a different habit's still-open draft, or
   * one for a day never visited, must survive). A successful save closes the
   * same way, and clearing the draft there is harmless: the source of truth
   * (`habit.diary` / `todayNote`) now matches what was just typed.
   */
  const closedNoteRef = useRef<{ habitId: number; day: string | null } | null>(null);
  useEffect(() => {
    if (props.noteModalHabitId !== null) {
      closedNoteRef.current = { habitId: props.noteModalHabitId, day: noteModalDay };
      return;
    }
    const wasOpen = closedNoteRef.current;
    closedNoteRef.current = null;
    if (wasOpen === null) return;
    const key = noteDraftKey(wasOpen.habitId, wasOpen.day);
    setNoteDrafts((was) => {
      if (!Object.prototype.hasOwnProperty.call(was, key)) return was;
      const next = { ...was };
      delete next[key];
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.noteModalHabitId]);

  /**
   * The SERVER's note for `day` (today when absent/`null`) — never the
   * reader's unsaved keystrokes. `noteValue` below layers `noteDrafts` on
   * top of this; the delete button reads THIS directly (skipping the draft
   * layer on purpose), because offering "Delete note" for text that only
   * exists as an unsaved draft would be a control that either no-ops (the
   * day truly has no stored note) or claims to delete text the server never
   * saw.
   */
  const storedNoteFor = (habit: HabitRow, day?: string | null): string => {
    if (day !== undefined && day !== null) {
      // A PAST DAY'S NOTE LIVES IN THE DIARY, NOT IN TODAY'S FIELDS.
      // `patchFor`/`todayNote` only ever describe today's check-in; an older
      // day's note is whatever `habit.diary` says for that `day`, and an
      // untouched day (no note ever written) reads as empty, same as today's
      // own fallback below.
      return habit.diary?.find((entry) => entry.day === day)?.note ?? '';
    }
    // ⚠️ `null` IS AN ANSWER, NOT A MISS. Emptying the note saves `null`, and
    // reading through to `habit.todayNote` on that patch put the deleted text
    // back on screen the next time the modal opened — only an ABSENT key
    // (`undefined`) means the container has nothing to say about this habit.
    const patch = patchFor(habit);
    if (patch !== null && patch.note !== undefined) return patch.note ?? '';
    return habit.todayNote ?? '';
  };

  const noteValue = (habit: HabitRow, day?: string | null): string => {
    const draftKey = noteDraftKey(habit.id, day);
    if (Object.prototype.hasOwnProperty.call(noteDrafts, draftKey)) {
      return noteDrafts[draftKey] ?? '';
    }
    return storedNoteFor(habit, day);
  };

  const durationLabel = (preset: HabitDurationPreset): string => {
    if (preset === 'forever') return labels.durationForever;
    if (preset === 'custom') return labels.durationCustom;
    return preset;
  };

  const tryAddReminder = (): void => {
    const trimmed = reminderDraft.trim();
    if (!/^\d{2}:\d{2}$/.test(trimmed)) return;
    if (props.draft.reminders.includes(trimmed)) {
      setReminderDraft('');
      return;
    }
    if (props.draft.reminders.length >= 5) return;
    props.onAddReminder(trimmed);
    setReminderDraft('');
  };

  const setDraftQuotes = (quotes: HabitQuoteDraft[]): void => {
    props.onDraftChange('quotes', quotes);
  };

  const addStockQuote = (entry: HabitQuoteCatalogueEntry): void => {
    const used = new Set(
      props.draft.quotes
        .filter((q) => q.source === 'stock' && q.stockKey)
        .map((q) => q.stockKey as string),
    );
    if (used.has(entry.key)) return;
    setDraftQuotes([
      ...props.draft.quotes,
      { source: 'stock', stockKey: entry.key, body: entry.body, enabled: true },
    ]);
    setStockPickerOpen(false);
  };

  const addCustomQuote = (): void => {
    setDraftQuotes([
      ...props.draft.quotes,
      { source: 'custom', stockKey: null, body: '', enabled: true },
    ]);
  };

  const updateDraftQuote = (index: number, patch: Partial<HabitQuoteDraft>): void => {
    setDraftQuotes(
      props.draft.quotes.map((quote, i) => (i === index ? { ...quote, ...patch } : quote)),
    );
  };

  const removeDraftQuote = (index: number): void => {
    setDraftQuotes(props.draft.quotes.filter((_, i) => i !== index));
  };

  const unusedCatalogue = catalogue.filter(
    (entry) =>
      !props.draft.quotes.some((q) => q.source === 'stock' && q.stockKey === entry.key),
  );

  const rowMenuItems = (habit: HabitRow): RowMenuItem[] => {
    const todayCell = habit.week.find((d) => d.isToday);
    const skippedToday = isSkippedToday(habit);
    const keptToday = todayKept(habit);
    const canOfferSkip =
      todayCell !== undefined && todayCell.expected && !skippedToday && props.onSkip !== undefined;
    const canUnskip = skippedToday;
    const isPaused = habit.pausedUntil !== null && habit.pausedUntil !== undefined && habit.pausedUntil !== '';
    const items: RowMenuItem[] = [];

    if (canOfferSkip) {
      items.push({
        key: 'skip',
        label: labels.skip,
        disabled: keptToday,
        title: keptToday
          ? labels.skipAlreadyKept
          : undefined,
        onPress: keptToday ? undefined : () => props.onSkip?.(habit),
        testID: `habit-menu-skip-${habit.id}`,
      });
    } else if (canUnskip) {
      items.push({
        key: 'unskip',
        label: labels.uncheck,
        onPress: () => props.onToggleToday(habit),
        testID: `habit-menu-unskip-${habit.id}`,
      });
    }

    if (isPaused && props.onResume !== undefined) {
      items.push({
        key: 'resume',
        label: labels.resume,
        onPress: () => props.onResume?.(habit),
        testID: `habit-menu-resume-${habit.id}`,
      });
    } else if (props.onPause !== undefined) {
      items.push({
        key: 'pause',
        label: labels.pauseUntilAction,
        onPress: () => props.onOpenPause(habit),
        testID: `habit-menu-pause-${habit.id}`,
      });
    }

    if (props.onOpenNote !== undefined) {
      // ⚠️ THE SERVER REFUSES A NOTE ON A DAY WITH NO CHECK-IN ROW.
      // `HabitService::setNote()` finds today's `habit_checkins` row or
      // answers `saved: false`; a kept day, a skipped day and a part-counted
      // day all have one, and an untouched day does not. Offering the entry
      // anyway would open a modal whose Save can only ever fail, so it is
      // disabled with the reason on it instead of hidden — hiding it would
      // read as "this habit has no notes".
      const noteNow = noteValue(habit);
      const canNote = keptToday || skippedToday || todayAmount(habit) > 0 || noteNow !== '';

      items.push({
        key: 'note',
        label: noteNow !== '' ? labels.noteEdit : labels.noteAdd,
        disabled: !canNote,
        title: canNote ? undefined : labels.noteNeedsCheckIn,
        onPress: canNote
          ? () => {
              setOpenMenuId(null);
              props.onOpenNote?.(habit);
            }
          : undefined,
        testID: `habit-menu-note-${habit.id}`,
      });
    }

    items.push({
      key: 'diary',
      label: labels.diaryOpen,
      onPress: () => {
        setOpenMenuId(null);
        setFlippedHabitId(habit.id);
      },
      testID: `habit-menu-diary-${habit.id}`,
    });

    items.push({
      key: 'edit',
      label: labels.edit,
      onPress: () => props.onOpenEdit(habit),
      testID: `habit-menu-edit-${habit.id}`,
    });

    // Reordering is rare: it lives here, not as a button row on every card.
    const index = props.habits.findIndex((h) => h.id === habit.id);
    const busy = props.busyIds?.includes(habit.id) ?? false;
    if (props.onReorder !== undefined && index > 0) {
      items.push({
        key: 'reorder-up',
        label: labels.reorderUp,
        disabled: busy,
        onPress: busy ? undefined : () => props.onReorder?.(reorderIds(habit.id, 'up')),
        testID: `habit-reorder-up-${habit.id}`,
      });
    }
    if (props.onReorder !== undefined && index < props.habits.length - 1) {
      items.push({
        key: 'reorder-down',
        label: labels.reorderDown,
        disabled: busy,
        onPress: busy ? undefined : () => props.onReorder?.(reorderIds(habit.id, 'down')),
        testID: `habit-reorder-down-${habit.id}`,
      });
    }

    return items;
  };

  const formFields = (
    <>
    <Field
      key={`title-${props.sheetMode}-${props.editingId ?? 'new'}`}
      label={labels.title}
      defaultValue={props.draft.title}
      maxLength={200}
      autoFocus={props.sheetMode === 'create'}
      onChangeText={(next) => props.onDraftChange('title', next)}
      testID="habits-field-title"
    />

    <View>
      <Text style={styles.sectionLabel}>{labels.colour}</Text>
      <View style={styles.colourSwatches} testID="habits-colour-swatches">
        {HABIT_COLOURS.map((hex) => {
          const on =
            props.draft.color !== null &&
            props.draft.color.toLowerCase() === hex.toLowerCase();
          return (
            <Pressable
              key={hex}
              style={[
                styles.colourSwatch,
                { backgroundColor: hex },
                on && styles.colourSwatchOn,
              ]}
              onPress={() => props.onDraftChange('color', hex)}
              testID={`habits-colour-${hex}`}
              accessibilityLabel={hex}
            />
          );
        })}
      </View>
    </View>

    <View>
      <Text style={styles.sectionLabel}>{labels.frequency}</Text>
      <Segmented
        testID="habits-frequency"
        styles={chipStyles}
        value={props.draft.frequency}
        onChange={(next) => props.onDraftChange('frequency', next)}
        options={[
          { value: 'daily', label: labels.frequencyDaily },
          { value: 'weekly', label: labels.frequencyWeekly },
          { value: 'interval', label: labels.frequencyInterval },
        ]}
      />
    </View>

    {props.draft.frequency === 'daily' ? (
      <View>
        <Text style={styles.sectionLabel}>{labels.schedule}</Text>
        <View style={dayStyles.dayToggles}>
          {weekOrder.map((iso) => {
            const on = props.draft.days.includes(iso);
            return (
              <Pressable
                key={iso}
                style={[dayStyles.dayChip, on && styles.dayChipOn]}
                onPress={() => props.onToggleDraftDay(iso)}
                testID={`habits-draft-day-${iso}`}
              >
                <Text style={[styles.dayChipText, on && styles.dayChipTextOn]}>
                  {weekdays[iso - 1] ?? String(iso)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    ) : null}

    {props.draft.frequency === 'weekly' ? (
      <Field
        key={`tpw-${props.editingId ?? 'new'}`}
        label={labels.timesPerWeek}
        defaultValue={props.draft.timesPerWeek}
        inputMode="numeric"
        onChangeText={(next) => props.onDraftChange('timesPerWeek', next)}
        testID="habits-field-times-per-week"
      />
    ) : null}

    {props.draft.frequency === 'interval' ? (
      <Field
        key={`every-${props.editingId ?? 'new'}`}
        label={labels.everyDays}
        defaultValue={props.draft.everyDays}
        inputMode="numeric"
        onChangeText={(next) => props.onDraftChange('everyDays', next)}
        testID="habits-field-every-days"
      />
    ) : null}

    <View>
      <Text style={styles.sectionLabel}>{labels.goal}</Text>
      <Segmented
        testID="habits-goal-kind"
        styles={chipStyles}
        value={props.draft.goalKind}
        onChange={(next) => props.onDraftChange('goalKind', next)}
        options={[
          { value: 'binary', label: labels.goalBinary },
          { value: 'count', label: labels.goalCount },
        ]}
      />
    </View>

    {props.draft.goalKind === 'count' ? (
      <View style={{ gap: 12 }}>
        <View style={styles.rewardPair}>
          <View style={styles.rewardHalf}>
            <Field
              key={`target-goal-${props.editingId ?? 'new'}`}
              label={labels.goalTarget}
              defaultValue={props.draft.goalTarget}
              inputMode="numeric"
              onChangeText={(next) => props.onDraftChange('goalTarget', next)}
              testID="habits-field-goal-target"
            />
          </View>
          <View style={styles.rewardHalf}>
            <Field
              key={`unit-name-${props.editingId ?? 'new'}`}
              label={labels.goalUnit}
              defaultValue={props.draft.goalUnitName}
              maxLength={64}
              onChangeText={(next) => props.onDraftChange('goalUnitName', next)}
              testID="habits-field-goal-unit"
            />
          </View>
        </View>
        <View>
          <Text style={styles.sectionLabel}>{labels.checkMode}</Text>
          <Segmented
            testID="habits-check-mode"
            styles={chipStyles}
            value={props.draft.checkMode}
            onChange={(next) => props.onDraftChange('checkMode', next)}
            options={[
              { value: 'auto', label: labels.checkAuto },
              { value: 'manual', label: labels.checkManual },
              { value: 'complete_all', label: labels.checkCompleteAll },
            ]}
          />
        </View>
      </View>
    ) : null}

    <View>
      <Text style={styles.sectionLabel}>{labels.duration}</Text>
      <View style={chipStyles.dayToggles}>
        {DURATION_PRESETS.map((preset) => {
          const on = props.draft.durationPreset === preset;
          return (
            <Pressable
              key={preset}
              style={[chipStyles.dayChip, on && styles.dayChipOn]}
              onPress={() => props.onDraftChange('durationPreset', preset)}
              testID={`habits-duration-${preset}`}
            >
              <Text style={[styles.dayChipText, on && styles.dayChipTextOn]}>
                {durationLabel(preset)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>

    {props.draft.durationPreset === 'custom' ? (
      <Field
        key={`ends-${props.editingId ?? 'new'}`}
        label={labels.endsOn}
        defaultValue={props.draft.endsOn}
        placeholder="YYYY-MM-DD"
        onChangeText={(next) => props.onDraftChange('endsOn', next)}
        testID="habits-field-ends-on"
      />
    ) : null}

    <View>
      <Text style={styles.sectionLabel}>{labels.reminders}</Text>
      <View style={styles.reminderList} testID="habits-reminders">
        {props.draft.reminders.map((hhmm) => (
          <Pressable
            key={hhmm}
            style={styles.reminderChip}
            onPress={() => props.onRemoveReminder(hhmm)}
            testID={`habits-reminder-${hhmm}`}
          >
            <Text style={styles.reminderChipText}>{clockLabel(hhmm, timeFormat)}</Text>
            <Text style={styles.reminderRemove}>×</Text>
          </Pressable>
        ))}
      </View>
      {props.draft.reminders.length < 5 ? (
        <View style={styles.reminderAddRow}>
          <View style={styles.reminderField}>
            <Field
              key={`reminder-new-${props.draft.reminders.join(',')}`}
              label={labels.remindersHint}
              defaultValue={reminderDraft}
              placeholder="09:00"
              maxLength={5}
              onChangeText={setReminderDraft}
              testID="habits-field-reminder"
            />
          </View>
          <Button
            label={labels.remindersAdd}
            onPress={tryAddReminder}
            tone="ghost"
            testID="habits-reminder-add"
          />
        </View>
      ) : null}
    </View>

    {props.hideQuotes ? null : (<View>
      <Text style={styles.sectionLabel}>{labels.quotes}</Text>
      {labels.quotesHint ? (
        <Text style={styles.emptyPanel}>{labels.quotesHint}</Text>
      ) : null}
      <View style={{ gap: 10 }} testID="habits-quotes-editor">
        {props.draft.quotes.map((quote, index) => (
          <View
            key={`quote-draft-${index}-${quote.stockKey ?? 'custom'}`}
            style={styles.quoteDraftRow}
            testID={`habits-quote-draft-${index}`}
          >
            <View style={styles.quoteDraftHead}>
              <Toggle
                label={quote.enabled ? labels.quoteOn : labels.quoteOff}
                value={quote.enabled}
                onChange={(next) => updateDraftQuote(index, { enabled: next })}
                testID={`habits-quote-enabled-${index}`}
              />
              <Button
                label="×"
                onPress={() => removeDraftQuote(index)}
                tone="ghost"
                testID={`habits-quote-remove-${index}`}
              />
            </View>
            {quote.source === 'custom' ? (
              <Field
                key={`quote-body-${props.editingId ?? 'new'}-${index}`}
                label={labels.quotesCustomPlaceholder}
                defaultValue={quote.body}
                maxLength={500}
                multiline
                onChangeText={(next) => updateDraftQuote(index, { body: next })}
                testID={`habits-quote-body-${index}`}
              />
            ) : (
              <Text style={styles.quoteDraftBody}>{quote.body}</Text>
            )}
          </View>
        ))}
        <View style={styles.actions}>
          {unusedCatalogue.length > 0 ? (
            <Button
              label={labels.quotesAddStock}
              onPress={() => setStockPickerOpen((was) => !was)}
              tone="ghost"
              testID="habits-quotes-add-stock"
            />
          ) : null}
          <Button
            label={labels.quotesAddCustom}
            onPress={addCustomQuote}
            tone="ghost"
            testID="habits-quotes-add-custom"
          />
        </View>
        {stockPickerOpen && unusedCatalogue.length > 0 ? (
          <View style={styles.stockPickList} testID="habits-quotes-stock-picker">
            {unusedCatalogue.map((entry) => (
              <Pressable
                key={entry.key}
                style={styles.stockPickItem}
                onPress={() => addStockQuote(entry)}
                testID={`habits-quotes-stock-${entry.key}`}
              >
                <Text style={styles.stockPickText}>{entry.body}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </View>)}

    <View style={props.draft.rewardEnabled ? styles.rewardPanel : styles.rewardPanelOff}>
      <Toggle
        label={labels.reward}
        hint={labels.rewardHint}
        value={props.draft.rewardEnabled}
        onChange={(next) => props.onDraftChange('rewardEnabled', next)}
        testID="habits-reward-toggle"
      />

      {props.draft.rewardEnabled ? (
        <View style={styles.rewardFields}>
          <View style={styles.rewardPreview} testID="habits-reward-preview">
            <View style={[styles.rewardPill, styles.rewardPillKeep]}>
              <Text style={[styles.rewardPillText, styles.rewardPillKeepText]}>
                {formatRewardDelta(unit, currency, '+')}
              </Text>
            </View>
            <View style={[styles.rewardPill, styles.rewardPillMiss]}>
              <Text style={[styles.rewardPillText, styles.rewardPillMissText]}>
                {formatRewardDelta(miss, currency, '−')}
              </Text>
            </View>
          </View>

          <View style={styles.rewardPair}>
            <View style={styles.rewardHalf}>
              <Field
                key={`unit-${props.editingId ?? 'new'}`}
                label={labels.rewardUnit}
                defaultValue={props.draft.rewardUnit}
                inputMode="numeric"
                onChangeText={(next) => props.onDraftChange('rewardUnit', next)}
                testID="habits-field-unit"
              />
            </View>
            <View style={styles.rewardHalf}>
              <Field
                key={`target-${props.editingId ?? 'new'}`}
                label={labels.rewardTarget}
                defaultValue={props.draft.rewardTarget}
                inputMode="numeric"
                onChangeText={(next) => props.onDraftChange('rewardTarget', next)}
                testID="habits-field-target"
              />
            </View>
          </View>

          <Field
            key={`aim-${props.editingId ?? 'new'}`}
            label={labels.rewardAim}
            defaultValue={props.draft.rewardAim}
            maxLength={200}
            onChangeText={(next) => props.onDraftChange('rewardAim', next)}
            testID="habits-field-aim"
          />
        </View>
      ) : null}
    </View>
    </>
  );

  if (flat) {
    return (
      <View style={styles.flatForm} testID="habits-form">
        {formFields}
        {props.sheetMode === 'edit' ? (
          <Button label={labels.archive} onPress={props.onArchive} tone="danger" testID="habits-archive" />
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.root} testID={props.testID ?? 'habits-surface'}>
      {props.habits.length === 0 ? (
        <View style={styles.empty} testID="habits-empty">
          <View style={styles.emptyIconWrap}>
            <Text style={styles.emptyIcon}>{props.icon('fas fa-calendar-check')}</Text>
          </View>
          <Text style={styles.emptyTitle}>{labels.empty}</Text>
          <Text style={styles.emptyHint}>{labels.emptyHint}</Text>
          <Button label={labels.new} onPress={props.onOpenCreate} tone="primary" testID="habits-empty-new" />
        </View>
      ) : (
        <View style={styles.list} testID="habits-list">
          {(() => {
            // Today at a glance: habits due today and how many are kept. `expected`
            // already folds in a pause. Weekly habits are left out: they read as
            // expected every day, so they would hold the meter open all week.
            const due = props.habits.filter((h) => {
              const cell = h.week.find((d) => d.isToday);
              return h.frequency !== 'weekly' && cell?.expected === true && !isSkippedToday(h);
            });
            if (labels.todaySummary === undefined || due.length === 0) return null;
            const done = due.filter(todayKept).length;
            return (
              <View style={styles.today} testID="habits-today">
                <Text style={styles.todayText}>
                  {labels.todaySummary.replace(':done', String(done)).replace(':total', String(due.length))}
                </Text>
                <View style={styles.todayMeter}>
                  <Meter share={Math.round((done / due.length) * 100)} tone={done === due.length ? 'met' : 'accent'} />
                </View>
              </View>
            );
          })()}
          {props.habits.map((habit, habitIndex) => {
            const keptToday = todayKept(habit);
            const amountNow = todayAmount(habit);
            const busy = props.busyIds?.includes(habit.id) ?? false;
            const countLabel = progressLabel(habit);
            const todayCell = habit.week.find((d) => d.isToday);
            const skippedToday = isSkippedToday(habit);
            const isPaused = habit.pausedUntil !== null && habit.pausedUntil !== undefined && habit.pausedUntil !== '';

            const flipped = flippedHabitId === habit.id;
            const menuOpen = openMenuId === habit.id;
            const diaryEntries = habit.diary ?? [];
            const accent = habit.color && habit.color.trim() !== '' ? habit.color : tokens.accent;
            const wash = withAlpha(accent, 0.1);
            const lockedHeight = cardHeights[habit.id];
            const facesPinned = lockedHeight !== undefined && lockedHeight > 0;

            return (
              <View
                key={habit.id}
                style={[styles.rowShell, (menuOpen || flipped) && styles.rowRaised]}
                testID={`habit-row-${habit.id}`}
                dataSet={flipped || menuOpen ? { habitRaised: 'true' } : undefined}
              >
                <View
                  style={[
                    styles.flipInner,
                    reduceMotion && styles.flipInnerReduced,
                    // Rotate only once the stage has a locked height — otherwise
                    // the in-flow front collapses under backface-visibility.
                    !reduceMotion && flipped && facesPinned && styles.flipInnerFlipped,
                    facesPinned ? { height: lockedHeight } : null,
                  ]}
                  testID={`habit-flip-${habit.id}`}
                >
                  <View
                    style={[
                      styles.flipFace,
                      styles.flipFront,
                      styles.card,
                      {
                        borderLeftColor: accent,
                        backgroundColor: wash,
                      },
                      facesPinned && styles.flipFacePinned,
                      reduceMotion && flipped && styles.flipFrontHidden,
                    ]}
                    pointerEvents={flipped ? 'none' : 'auto'}
                    testID={`habit-front-${habit.id}`}
                    onLayout={(event) => {
                      // A pinned absolute face reports 0 — never let that
                      // overwrite the lock or the card shrinks to a hairline.
                      if (facesPinned) return;
                      const next = Math.round(event.nativeEvent.layout.height);
                      if (next <= 0) return;
                      setCardHeights((prev) =>
                        prev[habit.id] === next ? prev : { ...prev, [habit.id]: next },
                      );
                    }}
                  >
                  <View style={styles.rowHead} testID={`habit-head-${habit.id}`}>
                    <View style={styles.titleBlock}>
                      <Text style={styles.title}>{habit.title}</Text>
                      {(() => {
                        const quote = displayedQuote(habit);
                        if (quote === null) return null;
                        const bodies = enabledQuoteBodies(habit);
                        return (
                          <View style={styles.quoteRow} testID={`habit-quote-${habit.id}`}>
                            <Text style={styles.quoteText}>{quote}</Text>
                            {bodies.length > 1 ? (
                              <Pressable
                                onPress={() => rotateQuote(habit)}
                                accessibilityLabel={labels.quotesAnother}
                                style={styles.quoteAnother}
                                testID={`habit-quote-another-${habit.id}`}
                              >
                                <Text style={styles.quoteAnotherText}>
                                  {labels.quotesAnother}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        );
                      })()}
                      {countLabel !== null ? (
                        <Text style={styles.progressLabel} testID={`habit-progress-${habit.id}`}>
                          {countLabel}
                        </Text>
                      ) : null}
                      {isPaused ? (
                        <View style={styles.pausedBadge} testID={`habit-paused-${habit.id}`}>
                          <Text style={styles.pausedBadgeText}>
                            {labels.pausedUntil.replace(
                              ':date',
                              habit.pausedUntil ?? '',
                            )}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  <View style={styles.week} testID={`habit-week-${habit.id}`}>
                    {habit.week.map((day, index) => {
                      const skipped = isDaySkipped(habit, day);
                      const kept = skipped ? false : day.isToday ? keptToday : day.kept;
                      const label = weekdays[index] ?? '';
                      const toggleLabel = wouldUndo(habit) ? labels.uncheck : labels.checkIn;
                      const future = day.day > props.today;
                      const content = cellContent(habit, day, kept);

                      return (
                        <Pressable
                          key={day.day}
                          style={styles.day}
                          disabled={!day.canToggle || busy}
                          onPress={() => {
                            if (!day.canToggle) return;
                            if (day.isToday || props.onToggleDay === undefined) props.onToggleToday(habit);
                            else props.onToggleDay(habit, day.day);
                          }}
                          testID={`habit-day-${habit.id}-${day.day}`}
                          accessibilityLabel={!day.canToggle ? label : day.isToday ? toggleLabel : kept ? labels.uncheck : labels.checkIn}
                        >
                          <Text style={[styles.dayLabel, day.isToday && styles.dayLabelToday]} numberOfLines={1}>
                            {label} <Text style={styles.dayDate}>{Number(day.day.slice(8))}</Text>
                          </Text>
                          <View
                            style={[
                              styles.cell,
                              future && styles.cellFuture,
                              kept && { backgroundColor: accent, borderColor: accent },
                              day.isToday && styles.cellToday,
                              day.isToday && !kept && { borderColor: accent },
                              !day.expected && !skipped && styles.cellOff,
                            ]}
                          >
                            {/* Manual count takes its amount in the field below; a tap there does nothing. */}
                            {content === null && day.isToday && day.canToggle &&
                            !(habit.goalKind === 'count' && habit.checkMode === 'manual') ? (
                              <Text style={[styles.cellInvite, { color: accent }]}>+</Text>
                            ) : content}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={styles.month} testID={`habit-month-${habit.id}`}>
                    <Text style={styles.monthLabel}>{labels.month}</Text>
                    {habit.month.map((day) => {
                      const kept = day.isToday ? keptToday : day.kept;

                      return (
                        <View
                          key={day.day}
                          style={[
                            styles.monthDot,
                            kept && { backgroundColor: accent },
                            day.isToday && styles.monthToday,
                          ]}
                          accessibilityLabel={day.day}
                        />
                      );
                    })}
                  </View>

                  {habit.goalKind === 'count' &&
                  habit.checkMode === 'auto' &&
                  todayCell?.canToggle &&
                  !skippedToday ? (
                    <View style={styles.countStepper} testID={`habit-stepper-${habit.id}`}>
                      <Pressable
                        style={[
                          styles.stepBtn,
                          (amountNow <= 0 || busy) && styles.stepBtnDisabled,
                        ]}
                        disabled={amountNow <= 0 || busy}
                        onPress={() => props.onAdjustToday(habit, -1)}
                        accessibilityLabel={labels.uncheck}
                        testID={`habit-step-minus-${habit.id}`}
                      >
                        <Text style={styles.stepBtnText}>−</Text>
                      </Pressable>
                      <Text style={styles.stepValue} testID={`habit-step-value-${habit.id}`}>
                        {amountNow}/{habit.goalTarget ?? 1}
                      </Text>
                      <Pressable
                        style={[
                          styles.stepBtn,
                          (keptToday || busy) && styles.stepBtnDisabled,
                        ]}
                        disabled={keptToday || busy}
                        onPress={() => props.onAdjustToday(habit, 1)}
                        accessibilityLabel={labels.checkIn}
                        testID={`habit-step-plus-${habit.id}`}
                      >
                        <Text style={styles.stepBtnText}>+</Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {habit.goalKind === 'count' && habit.checkMode === 'manual' ? (
                    <View style={styles.amountRow} testID={`habit-amount-row-${habit.id}`}>
                      <View style={styles.amountField}>
                        <Field
                          key={`amount-${habit.id}-${todayAmount(habit)}`}
                          label={labels.amountPrompt}
                          defaultValue={amountValue(habit)}
                          inputMode="numeric"
                          onChangeText={(next) =>
                            setAmountDrafts((was) => ({ ...was, [habit.id]: next }))
                          }
                          testID={`habits-field-amount-${habit.id}`}
                        />
                      </View>
                      <Button
                        label={labels.amountSave}
                        onPress={() => {
                          const raw = amountValue(habit).trim();
                          const amount = parseInt(raw, 10);
                          if (!Number.isFinite(amount) || amount < 0) return;
                          props.onSetAmount(habit, amount);
                        }}
                        tone="ghost"
                        disabled={busy}
                        testID={`habit-amount-save-${habit.id}`}
                      />
                    </View>
                  ) : null}

                  {habit.reward.enabled ? (
                    <View style={styles.reward} testID={`habit-reward-${habit.id}`}>
                      <View style={styles.rewardRow}>
                        <Text style={styles.balance} testID={`habit-balance-${habit.id}`}>
                          {balanceLabel(habit)}
                        </Text>
                        {habit.reward.aim !== null && habit.reward.aim !== '' ? (
                          <Text style={styles.aim}>{habit.reward.aim}</Text>
                        ) : null}
                      </View>
                      {(() => {
                        const progress = rewardProgress(habit);
                        if (progress === null) return null;

                        return (
                          <Meter
                            share={Math.round(Math.max(0, Math.min(1, progress)) * 100)}
                            tone={progress >= 1 ? 'met' : 'accent'}
                            testID={`habit-meter-${habit.id}`}
                          />
                        );
                      })()}
                    </View>
                  ) : null}

                    <View style={styles.menuChrome} testID={`habit-menu-chrome-${habit.id}`}>
                      <View
                        style={[styles.streak, streakValue(habit) === 0 && styles.streakNone]}
                        testID={`habit-streak-${habit.id}`}
                      >
                        {streakValue(habit) > 0 ? props.icon('fas fa-fire') : null}
                        <Text style={[styles.streakText, streakValue(habit) === 0 && styles.streakNoneText]}>
                          {streakValue(habit)} {labels.streak.toLowerCase()}
                        </Text>
                      </View>
                      <RowMenu
                        label={labels.rowMenu}
                        items={rowMenuItems(habit)}
                        open={menuOpen}
                        onOpen={() => setOpenMenuId(habit.id)}
                        onClose={() => setOpenMenuId(null)}
                        dropUp={habitIndex >= props.habits.length - 1 && props.habits.length > 1}
                        testID={`habit-menu-${habit.id}`}
                      />
                    </View>
                  </View>

                  <View
                    style={[
                      styles.flipFace,
                      styles.flipBack,
                      styles.card,
                      styles.flipFacePinned,
                      {
                        borderLeftColor: accent,
                        backgroundColor: wash,
                      },
                      !reduceMotion && styles.flipBackRotated,
                      !flipped && styles.flipBackResting,
                    ]}
                    pointerEvents={flipped ? 'auto' : 'none'}
                    testID={`habit-diary-back-${habit.id}`}
                  >
                      <View style={styles.diaryBackHead}>
                        <Text style={styles.diaryBackTitle} numberOfLines={1}>
                          {labels.diary} · {habit.title}
                        </Text>
                        <Button
                          label={labels.diaryBack}
                          onPress={() => setFlippedHabitId(null)}
                          tone="ghost"
                          testID={`habit-diary-back-close-${habit.id}`}
                        />
                      </View>
                      <ScrollView
                        style={styles.diaryScroll}
                        contentContainerStyle={{ gap: 0 }}
                        testID={`habit-diary-list-${habit.id}`}
                      >
                        {diaryEntries.length === 0 ? (
                          <Text style={styles.emptyPanel}>
                            {labels.diaryEmpty}
                          </Text>
                        ) : (
                          diaryEntries.map((entry) => (
                            <View
                              key={`${entry.day}-${entry.note}`}
                              style={styles.diaryEntry}
                              testID={`habit-diary-entry-${habit.id}-${entry.day}`}
                            >
                              <View style={styles.diaryEntryHead}>
                                <Text style={styles.ledgerDay}>
                                  {entry.dayLabel ?? entry.day}
                                </Text>
                                {props.onOpenNote !== undefined ? (
                                  <Pressable
                                    style={styles.diaryEditButton}
                                    // ⚠️ TODAY'S OWN DIARY ROW TAKES THE
                                    // TODAY PATH, END TO END. The diary is
                                    // ordered day-DESC with no upper bound, so
                                    // today's own check-in is its first row;
                                    // passing its literal `entry.day` here would
                                    // seed the field from this stale `habit.diary`
                                    // snapshot instead of `statusOverrides`/
                                    // `todayNote`, and the container's `isPastDay`
                                    // would come out false — patching
                                    // `statusOverrides` without ever reloading —
                                    // so a save here would silently overwrite a
                                    // newer today's-note edit with old text.
                                    onPress={() =>
                                      props.onOpenNote?.(
                                        habit,
                                        entry.day === props.today ? undefined : entry.day,
                                      )
                                    }
                                    accessibilityLabel={entry.note !== '' ? labels.noteEdit : labels.noteAdd}
                                    testID={`habit-diary-edit-${habit.id}-${entry.day}`}
                                  >
                                    <Text style={styles.diaryEditIcon}>
                                      {props.icon('fas fa-pen')}
                                    </Text>
                                  </Pressable>
                                ) : null}
                              </View>
                              {entry.note !== '' ? (
                                <Text style={styles.diaryNote}>{entry.note}</Text>
                              ) : null}
                              <Text style={styles.diaryMeta}>
                                {[
                                  entry.skipped ? labels.diarySkipped : null,
                                  entry.kept ? labels.diaryKept : null,
                                  entry.amount > 0 ? String(entry.amount) : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Text>
                            </View>
                          ))
                        )}
                      </ScrollView>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {!props.hideLedger && (ledger.length > 0 || props.habits.some((h) => h.reward.enabled)) ? (
        <View style={styles.panel} testID="habits-ledger">
          <Text style={styles.panelTitle}>{labels.ledger}</Text>
          {ledger.length === 0 ? (
            <Text style={styles.emptyPanel}>{labels.ledgerEmpty}</Text>
          ) : (
            ledger.map((entry, index) => (
              <View key={`${entry.habitId}-${entry.day}-${entry.reason}-${index}`} style={styles.ledgerRow}>
                <Text style={styles.ledgerDay}>{entry.day}</Text>
                <Text style={styles.ledgerHabit}>{entry.habitTitle}</Text>
                <Text style={styles.ledgerAmount}>{entry.label}</Text>
                <Text style={styles.ledgerReason}>{ledgerReason(entry.reason)}</Text>
              </View>
            ))
          )}
        </View>
      ) : null}

      {archived.length > 0 ? (
        <View style={styles.panel} testID="habits-archived">
          <Pressable onPress={() => setArchivedOpen((was) => !was)} testID="habits-archived-toggle">
            <Text style={styles.panelTitle}>
              {labels.archived} ({archived.length})
            </Text>
          </Pressable>
          {archivedOpen
            ? archived.map((item) => (
                <View key={item.id} style={styles.archivedRow} testID={`habit-archived-${item.id}`}>
                  <Text style={styles.archivedTitle}>{item.title}</Text>
                  {props.onRestore !== undefined ? (
                    <Button
                      label={labels.restore}
                      onPress={() => props.onRestore?.(item.id)}
                      tone="ghost"
                      testID={`habit-restore-${item.id}`}
                    />
                  ) : null}
                </View>
              ))
            : null}
        </View>
      ) : null}

      {props.sheetOpen ? (
        <View style={styles.sheetBackdrop} dataSet={{ habitOverlay: 'true' }} testID="habits-sheet">
          <View style={styles.sheet} testID="habits-sheet-content">
            <View style={styles.sheetHeader}>
              <View style={styles.sheetTitleRow}>
                <View style={styles.sheetIconWrap}>
                  <Text style={styles.sheetIcon}>{props.icon('fas fa-calendar-check')}</Text>
                </View>
                <Text style={styles.sheetTitle}>
                  {props.sheetMode === 'create' ? labels.new : labels.edit}
                </Text>
              </View>
              <Pressable
                style={styles.sheetClose}
                onPress={props.onCloseSheet}
                accessibilityLabel={labels.cancel}
                testID="habits-sheet-close"
              >
                <Text style={styles.sheetCloseIcon}>{props.icon('fas fa-xmark')}</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody} testID="habits-sheet-scroll">
              {formFields}
            </ScrollView>

            <View style={styles.sheetActions}>
              {props.sheetMode === 'edit' ? (
                <Button label={labels.archive} onPress={props.onArchive} tone="danger" testID="habits-archive" />
              ) : null}
              <Button label={labels.cancel} onPress={props.onCloseSheet} tone="ghost" testID="habits-cancel" />
              <Button label={labels.save} onPress={props.onSave} tone="primary" testID="habits-save" />
            </View>
          </View>
        </View>
      ) : null}

      {pauseHabit !== null ? (
        <View
          style={styles.sheetBackdrop}
          dataSet={{ habitOverlay: 'true' }}
          testID={`habit-pause-panel-${pauseHabit.id}`}
        >
          <View style={styles.sheet} testID={`habit-pause-panel-content-${pauseHabit.id}`}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{labels.pauseUntil}</Text>
              <Pressable
                style={styles.sheetClose}
                onPress={() => props.onClosePause()}
                accessibilityLabel={labels.cancel}
                testID="habit-pause-close"
              >
                <Text style={styles.sheetCloseIcon}>{props.icon('fas fa-xmark')}</Text>
              </Pressable>
            </View>
            <View style={styles.sheetBody}>
              <View style={styles.pauseRow} testID={`habit-pause-block-${pauseHabit.id}`}>
                <View style={styles.pauseField}>
                  {props.renderPauseDateInput !== undefined ? (
                    <>
                      <Text style={styles.pauseLabel}>{labels.pauseUntil}</Text>
                      {props.renderPauseDateInput({
                        defaultValue: pauseUntilDraft,
                        onChange: setPauseUntilDraft,
                        resetKey: `pause-${pauseHabit.id}-${pauseHabit.pausedUntil ?? ''}`,
                        label: labels.pauseUntil,
                        min: props.today,
                        testID: `habits-field-pause-${pauseHabit.id}`,
                      })}
                    </>
                  ) : (
                    <Field
                      key={`pause-${pauseHabit.id}-${pauseHabit.pausedUntil ?? ''}`}
                      label={labels.pauseUntil}
                      defaultValue={pauseUntilDraft}
                      placeholder="YYYY-MM-DD"
                      onChangeText={setPauseUntilDraft}
                      testID={`habits-field-pause-${pauseHabit.id}`}
                    />
                  )}
                </View>
              </View>
            </View>
            <View style={styles.sheetActions}>
              <Button
                label={labels.cancel}
                onPress={() => props.onClosePause()}
                tone="ghost"
                testID="habit-pause-cancel"
              />
              {pauseHabit.pausedUntil && props.onResume !== undefined ? (
                <Button
                  label={labels.resume}
                  onPress={() => {
                    props.onResume?.(pauseHabit);
                    props.onClosePause();
                  }}
                  tone="primary"
                  testID={`habit-resume-${pauseHabit.id}`}
                />
              ) : (
                <Button
                  label={labels.pause}
                  onPress={() => {
                    const trimmed = pauseUntilDraft.trim();
                    if (trimmed === '') return;
                    props.onPause?.(pauseHabit, trimmed);
                    props.onClosePause();
                  }}
                  tone="primary"
                  testID={`habit-pause-${pauseHabit.id}`}
                />
              )}
            </View>
          </View>
        </View>
      ) : null}

      {noteModalHabit !== null ? (
        <View
          style={styles.sheetBackdrop}
          dataSet={{ habitOverlay: 'true' }}
          testID={`habit-note-modal-${noteModalHabit.id}`}
        >
          <View style={styles.sheet} testID={`habit-note-modal-content-${noteModalHabit.id}`}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {noteModalDay !== null
                  ? // ⚠️ A `:day` TEMPLATE, FILLED IN HERE — see `noteDayHeading`'s
                    // own docblock. The diary entry's `dayLabel` is the
                    // localised full date ("Sunday 13 September 2026"); a
                    // habit whose diary has since lost that entry (a reload
                    // raced the modal open) falls back to the raw ISO day
                    // rather than showing nothing.
                    labels.noteDayHeading.replace(
                      ':day',
                      noteModalHabit.diary?.find((entry) => entry.day === noteModalDay)?.dayLabel ??
                        noteModalDay,
                    )
                  : noteValue(noteModalHabit) !== ''
                    ? labels.noteEdit
                    : labels.noteModalTitle}
              </Text>
              <Pressable
                style={styles.sheetClose}
                onPress={props.onCloseNoteModal}
                accessibilityLabel={labels.noteModalLater}
                testID="habit-note-modal-close"
              >
                <Text style={styles.sheetCloseIcon}>{props.icon('fas fa-xmark')}</Text>
              </Pressable>
            </View>
            <View style={[styles.sheetBody, styles.noteBlock]}>
              <Field
                // ⚠️ THE REMOUNT KEY READS THE SOURCE OF TRUTH, NEVER
                // `noteValue()` — `noteValue()` reads `noteDrafts` first, which
                // changes on every keystroke; keying off it would remount this
                // field (and reset the cursor) as the reader types.
                //
                // ⚠️ AND IT READS `storedNoteFor`, NEVER THE RAW
                // `todayNote`/diary lookup directly — a delete or an Undo
                // patches `statusOverrides`/`diaryOverrides` (what
                // `storedNoteFor` reads), not `habit.todayNote`/`habit.diary`
                // themselves, which a reload never touches for this. Keying
                // off the raw fields meant a restore landing WHILE this modal
                // was still open left the key unchanged (the raw fields never
                // moved), so this field never remounted — the textarea kept
                // showing empty text while `noteValue()` (and a Save press)
                // would have answered with the just-restored note, a field
                // lying about what Save is about to post.
                key={`note-modal-${noteModalHabit.id}-${noteModalDay ?? 'today'}-${storedNoteFor(noteModalHabit, noteModalDay)}`}
                label={labels.note}
                defaultValue={noteValue(noteModalHabit, noteModalDay)}
                maxLength={2000}
                multiline
                onChangeText={(next) =>
                  setNoteDrafts((was) => ({
                    ...was,
                    [noteDraftKey(noteModalHabit.id, noteModalDay)]: next,
                  }))
                }
                testID={`habits-field-note-${noteModalHabit.id}`}
              />
            </View>
            <View style={styles.sheetActions}>
              {
                // ⚠️ RENDERED ONLY WHEN THIS DAY ACTUALLY HAS A STORED NOTE —
                // `storedNoteFor`, never `noteValue`. `noteValue` answers the
                // reader's unsaved draft first; a fresh draft typed over an
                // empty day would then offer "Delete note" for text the
                // server has never seen, and a day whose stored note was
                // already emptied would offer a press that can only no-op.
                //
                // ⚠️ AND ONLY WHEN THE CONTAINER ACTUALLY SUPPLIED A HANDLER —
                // mirrors the diary pencil's own `props.onOpenNote !==
                // undefined` gate above. `onDeleteNote` is optional; without
                // this, a caller that omits it (any Tier A test or host that
                // does not wire it) still draws a live-looking red button
                // whose press is `props.onDeleteNote?.(...)` — silently
                // nothing.
                props.onDeleteNote !== undefined && storedNoteFor(noteModalHabit, noteModalDay) !== '' ? (
                  <Button
                    label={labels.noteDelete}
                    onPress={() =>
                      props.onDeleteNote?.(noteModalHabit, noteModalDay !== null ? noteModalDay : undefined)
                    }
                    tone="danger"
                    disabled={props.busyIds?.includes(noteModalHabit.id) ?? false}
                    testID="habit-note-modal-delete"
                  />
                ) : null
              }
              <Button
                label={labels.noteModalLater}
                onPress={props.onCloseNoteModal}
                tone="ghost"
                testID="habit-note-modal-later"
              />
              <Button
                label={labels.noteModalSave}
                onPress={() => {
                  // ⚠️ THE CONTAINER CLOSES THIS MODAL, NOT THIS PRESS. The
                  // note endpoint can answer `success: false` when the day's
                  // check-in was undone elsewhere while this was open (or,
                  // for a past day, when it never had one) — the note was NOT
                  // saved, and the container needs to keep this open (with
                  // the draft above intact) to say so. Closing here,
                  // unconditionally, would hide that failure.
                  //
                  // ⚠️ NO THIRD ARGUMENT FOR TODAY. `onSaveNote`'s `day` mirrors
                  // `onOpenNote`'s own "absent means today" — passing
                  // `undefined` explicitly here would still WORK, but every
                  // existing caller of `onSaveNote` (and its tests) expects
                  // exactly two arguments for the row-menu's today path.
                  if (noteModalDay !== null) {
                    props.onSaveNote(noteModalHabit, noteValue(noteModalHabit, noteModalDay), noteModalDay);
                  } else {
                    props.onSaveNote(noteModalHabit, noteValue(noteModalHabit, noteModalDay));
                  }
                }}
                tone="primary"
                // ⚠️ THE ONLY SIGN THE PRESS DID ANYTHING. Because the press no
                // longer closes the modal (see above), a reader on a slow link
                // sees nothing change for the whole round trip, presses Save
                // twice more, and both are swallowed silently by the
                // container's in-flight claim. Disabling on the habit's own
                // busy flag is what turns that silence into feedback.
                disabled={props.busyIds?.includes(noteModalHabit.id) ?? false}
                testID="habit-note-modal-save"
              />
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
