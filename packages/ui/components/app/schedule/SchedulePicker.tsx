/**
 * When a task is — the whole of it, in one panel: two tabs, four quick picks, a
 * month grid, a time, a repeat rule, a span, a zone note, a hint
 * line and two buttons. The React reading of `resources/views/app/partials/
 * schedule-picker.blade.php` and of `web/schedule/picker.ts`'s live half.
 *
 * ⚠️ THIS IS THE SECOND IMPLEMENTATION AND THE FIRST IS STILL SHIPPING. The
 * drawer's singleton popover (`schedule-picker.blade.php`, mounted by
 * `task-detail.blade.php`, driven by `web/schedule/picker.ts`) is in the DOM of
 * every Inertia page and retires at page 13 with the drawer. The two coexist in
 * one document; §21 of `dev-docs/…/home-props-contract-rev2.md` is how they
 * stay in step, and its answer is that they share ONE calculator. If you are
 * fixing something in here, fix it in `web/schedule/picker.ts` too, and the reverse
 * — the pair is named in both files on purpose, the way
 * `date-field.blade.php:11-13` already names `date-field.js`.
 *
 * ⚠️ THIS FILE DOES NOT TOUCH THAT SINGLETON. `window.TasksSchedulePicker`'s
 * `mount`, `render`, `open`, `openAt`, `cancel`, `isOpen` and `closeInnerLayer`
 * live PAST that module's DOM guard and are deliberately absent from the seam's
 * type, so a React picker cannot reach for the vanilla panel even by accident.
 * Only the pure half — the arithmetic — is read, and it arrives here as
 * `ScheduleCalc`, a prop object of plain functions.
 *
 * ⚠️ NO SUM IS WRITTEN HERE. Every date, time, duration, repeat, reminder and
 * payload calculation is `ScheduleCalc`'s. Two renderers over one calculator
 * cannot disagree about what a date means; two calculators would, and that is
 * the drift §21.5's first guard exists to stop. The calculator is a PROP rather
 * than an import so that Tier A cannot reach the browser global even if it
 * wanted to.
 *
 * ⚠️ IT IS CONTROLLED AND IT HOLDS ALMOST NOTHING — `FacePicker.tsx`'s shape
 * exactly. The draft, the baseline, the dirty flags, the refusal and the
 * transport all live in the Tier B host. What this file owns is which tab is
 * showing, which inner layer is open, whether the custom repeat pane is
 * unfolded, and the roving focus cell inside each calendar: nothing a caller
 * would ever want to read back, and nothing that survives the panel closing.
 *
 * ⚠️ THE PANEL WEARS `data-schedule-panel-react`, AND THE COEXISTENCE DECISION
 * RESTS ON IT. §16.11a asserts that pressing a date cell leaves exactly ONE
 * panel open, counted as
 * `[data-schedule-pop]:not([hidden]), [data-schedule-panel-react]` — the first
 * half of which is the drawer's singleton, in the DOM of every Inertia page.
 * Without this attribute that check counts zero on a working page.
 *
 * ⚠️ THE TAB STRIP GOES AWAY ENTIRELY ON A MILESTONE, rather than losing one
 * tab. The server nulls a milestone's start date on every write, so a Duration
 * tab there would offer two fields whose values are discarded — and one tab on
 * its own is not a choice, it is a heading pretending to be one.
 *
 * ⚠️ THE TWO TABS ARE ONE MODEL DRAWN TWICE, so there is no syncing between
 * them to get wrong. "End date" IS the due date the other tab's calendar sets,
 * "Start time" IS its time, and "End time" is that time plus the length. There
 * is only what the draft currently says.
 *
 * ⚠️ THE HINT IS IN THE FOOTER, not inside the tab whose rules it is about.
 * Both tabs can produce one — a due date moved before the start belongs to one,
 * a length capped at midnight to the other — and a refusal that is only visible
 * on the tab you are not on is a refusal nobody reads. Which sentence, and
 * whether it is a refusal, is the host's answer; this file draws it.
 *
 * ⚠️ ESCAPE CLOSES THE INNERMOST THING FIRST, and the host drives it through
 * `SchedulePickerHandle.closeInnerLayer()` — the custom repeat pane, then
 * whichever list or calendar is out, then (the host's own step) the panel, then
 * the drawer. Every one of those is somebody pressing Escape once and expecting
 * one thing to close. The handle returns whether anything closed, which is what
 * tells the host whether the press was already spent.
 */

import React, { useImperativeHandle, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '../../../index';

import { useTokens } from '../../../tokens';
import { ScheduleCalendar, type ScheduleCalendarName } from './ScheduleCalendar';
import { ScheduleRepeat, type ScheduleCustomField, type ScheduleRepeatCalc } from './ScheduleRepeat';
import { ScheduleTimeList, type ScheduleTimeRow } from './ScheduleTimeList';

/** What a row with nothing in it shows. A symbol, not a sentence — `paintRows()`'s own. */
const EMPTY = '—';

/** `.tasks-schedule-body`'s `max-height: 60vh`, in pixels, when nobody measures one. */
const BODY_HEIGHT = 360;

export type ScheduleTab = 'date' | 'duration';

/** Every row of the panel, named exactly as `data-schedule-row` names them. */
export type ScheduleRow = 'time' | 'repeat' | 'start-date' | 'start-time' | 'end-date' | 'end-time';

/** A day on the month grid — `monthGrid()`'s own element shape. */
export interface ScheduleMonthCell {
  ymd: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

/**
 * A recurrence rule as the calculator reads and writes one — loose on purpose,
 * because three different shapes reach these functions: the server's
 * `task.recurrence`, `repeatRuleFor()`'s three-key answer and `ruleOf()`'s
 * six-key normal form.
 */
export interface RepeatRuleLike {
  frequency?: string | null;
  interval?: number | string | null;
  weekdays?: string | number[] | null;
  mode?: string | null;
  ends_on?: string | null;
  max_occurrences?: number | string | null;
}

/** `ruleOf()`'s own six-key normal form. */
export interface NormalRepeatRule {
  frequency: string | null;
  interval: number;
  weekdays: string;
  mode: string;
  ends_on: string | null;
  max_occurrences: number | null;
}

/**
 * The draft a schedule commit is built from — `blank()`'s own shape. Every
 * field nullable: all-nulls is what "nothing chosen yet" is.
 */
export interface ScheduleDraftLike {
  start_date: string | null;
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  reminder_offset_minutes: number | null;
  repeat: RepeatRuleLike | null;
}

/**
 * The half of the calculator EVERY host has — see {@link ScheduleCalc}, which
 * is this plus the recurrence arithmetic a host may not be able to do. ONE
 * PROP OBJECT OF PLAIN FUNCTIONS, portable by construction: no DOM, no
 * globals, and the reason Tier A cannot re-derive a sum even by accident.
 *
 * ⚠️ ALL BUT SIX OF THESE ARE `window.TasksSchedulePicker`'s pure half, member
 * for member, reachable through `web/seams.ts`'s `schedulePicker()`. The six
 * the seam does not already give are named in this batch's report and each one
 * has a source line in `web/schedule/picker.ts` it must reproduce exactly:
 * `monthAround` is `seedMonth()`'s body, `stepMonth` is `stepMonth()`'s own
 * line, `shiftYmd` is `onKeydown()`'s `ymd(shift(parseYmd(from), days))`,
 * `monthName` and `weekdayName` are the two `Intl` helpers the module keeps
 * behind its DOM guard, and `dateWord` is `wordFor()`'s `TasksDueLabel.label`
 * with the translator already bound.
 *
 * ⚠️ `repeatLabel` AND `dateWord` TAKE NO TRANSLATOR, AND THAT IS NOT AN
 * OVERSIGHT. `web/schedule/picker.ts` calls its translator as
 * `(key, fallback, params)` while `web/t.ts`'s `t` is `(key, params)`; handing
 * `t` straight over puts the fallback string where `params` belongs and the
 * reader is shown the literal "Every week (:day)". That shipped on the vanilla
 * arm as `4539c8c`. The seam pre-binds a correct adapter, so if a caller finds
 * itself passing a translator to one of these, it has the wrong function
 * (rev3's B4).
 */
interface ScheduleBaseCalc {
  /** Always 42 cells, always six rows, Monday first. `month` is 1-12. */
  monthGrid(year: number, month: number, todayYmd: string | null): ScheduleMonthCell[];
  /** Which cell of a grid holds the one tab stop. Never a leading day of the month before. */
  focusCell(cells: ScheduleMonthCell[], wanted: string | null, here: string | null): string | null;
  /** `seedMonth()`: the month a date sits in, or the month it is now. */
  monthAround(ymd: string | null): { year: number; month: number };
  /** `stepMonth()`: a month moved by `by`, normalised across a year boundary. */
  stepMonth(year: number, month: number, by: number): { year: number; month: number };
  /** `ymd(shift(parseYmd(from), days))` — a day walked, as a `Y-m-d`. */
  shiftYmd(from: string, days: number): string | null;
  /** Monday is 1, Sunday is 7 — `task_recurrences.weekdays`'s own count. */
  isoWeekdayOf(ymd: string | null): number | null;
  /** The month, said in the page's language. */
  monthName(year: number, month: number): string;
  /** A short weekday name in the page's language. Sliced to two here, as the vanilla does. */
  weekdayName(iso: number): string;
  /** A date, said the way the chip and every list row say it. Pre-bound translator. */
  dateWord(ymd: string | null): string;
  /** Every clock face on offer, from midnight. */
  timeSlots(stepMinutes?: number): string[];
  /** Every end a block starting here could have. `24:00` last, when it fits. */
  endSlots(startHhmm: string | null): string[];
  /** The faces still worth showing while somebody types. */
  narrow(faces: string[], query: string, offGrid: boolean): string[];
  /** A clock face as the reader's own language writes it. The label, never the value. */
  clockFace(face: string | null): string;
  /** Where a block starting here and lasting this long finishes. `24:00` at midnight. */
  endFromDuration(startHhmm: string | null, minutes: number | null): string | null;
  /** Whether a reminder at this offset would already have gone off. */
  reminderPast(
    draft: ScheduleDraftLike | null,
    offset: number | null,
    now?: Date,
    allDayHour?: number
  ): boolean;
  /** The seven offsets `TaskReminder::OFFSETS` also lists. Read, never retyped. */
  REMINDER_OFFSETS: readonly number[];
  /** The step the two start lists are drawn at. */
  START_MINUTES: number;
}

/**
 * The other arm: a calculator with no recurrence in it at all. Every member
 * is `undefined` rather than absent so that the union below discriminates on
 * any one of them — `calc.repeatLabel !== undefined` narrows `ScheduleCalc`
 * to `ScheduleRepeatCalc`, which is the only way any of the five is reached
 * in this file.
 */
interface ScheduleCalcWithoutRepeat {
  repeatChoiceOf?: undefined;
  repeatRuleFor?: undefined;
  repeatLabel?: undefined;
  ruleOf?: undefined;
  weekdayList?: undefined;
}

/**
 * ⚠️ ALL FIVE REPEAT MEMBERS OR NONE, AND THE TYPE IS WHAT SAYS SO. An audit
 * of `packages/core` found no recurrence anywhere — no table, no write
 * command — so a client built on it (the Tauri desktop is the live case) has
 * nothing to make `repeatChoiceOf`, `repeatRuleFor`, `repeatLabel`, `ruleOf`
 * or `weekdayList` out of and hands over a calculator carrying none of them.
 * The web's seam carries all five and satisfies the first arm structurally,
 * so no web caller changed.
 *
 * ⚠️ AND A HALF-BUILT ONE IS A COMPILE ERROR. Four of the five matches
 * neither arm — which matters because `ScheduleRepeat` calls every one of
 * them, so a caller who had stopped at `repeatLabel` would have drawn the
 * repeat row and thrown inside it.
 *
 * ⚠️ `canRepeat` IS NOT THE SAME QUESTION, AND IT IS NOT A MILESTONE ONE.
 * Every producer computes it from edit rights and parenthood alone
 * (`web/schedule/picker.ts:2008`, `web/app/task/TaskSchedule.ts:444`,
 * `web/screens/App/Home.tsx:997`), so an editable top-level MILESTONE has
 * `canRepeat: true` — the tab strip goes away on a milestone, the repeat row
 * does not. The row therefore needs BOTH facts: the task may repeat, and this
 * host can do the arithmetic. `repeatCalc` inside the component is the one
 * place they are put together.
 */
export type ScheduleCalc = ScheduleBaseCalc & (ScheduleRepeatCalc | ScheduleCalcWithoutRepeat);

/**
 * The 27 `__()` calls the two partials make between them, plus the hour an
 * all-day reminder fires at — `HomeScreen::schedule()`, one bundle for the
 * page and not one per row.
 */
export interface SchedulePickerChrome {
  /** `TaskSettings::allDayHour()`. Never assumed to be 9, never read off a browser global. */
  allDayHour: number;
  labels: {
    due: string;
    start: string;
    end: string;
    dueTime: string;
    /**
     * `app.schedule_zone_note`, with the reader's own zone already in it —
     * "Times are your own clock, Europe/Rome (UTC+02:00). A task due at nine
     * is due at nine wherever you are."
     *
     * ⚠️ FINISHED BY `ScheduleChrome`, NEVER COMPOSED HERE. It names a zone
     * only the server knows — `users.timezone`, falling back to
     * `piju.timezone` — and it cannot change before the server speaks again,
     * which is the handbook's read-mostly rule. A browser building it would
     * be naming the DEVICE's zone, which is the very thing the sentence is
     * there to distinguish itself from.
     */
    zoneNote: string;
    allDay: string;
    tabDate: string;
    tabDuration: string;
    quickToday: string;
    quickTomorrow: string;
    quickNextWeek: string;
    quickTonight: string;
    previousMonth: string;
    thisMonth: string;
    nextMonth: string;
    reminder: string;
    clear: string;
    ok: string;
    repeat: string;
    repeatEvery: string;
    repeatOnDays: string;
    repeatMode: string;
    repeatOnSchedule: string;
    repeatAfterCompletion: string;
    repeatEndsNever: string;
    repeatEndsOn: string;
    repeatMaxOccurrences: string;
  };
}

/**
 * The panel's COMPOSED sentences — the `js` group's proper business, read
 * through `web/t.ts` by the host and handed down finished. Tier A composes
 * none of them, and this batch adds no key to `lang/`.
 */
export interface SchedulePickerWords {
  /** `schedule_no_time` — the head of a start list. */
  noTime: string;
  /** `schedule_time_not_understood` — the empty-list sentence. */
  timeNotUnderstood: string;
  /** `repeat_custom` — the one repeat row that names itself. */
  repeatCustom: string;
}

export interface SchedulePickerGlyphs {
  quickToday: React.ReactNode;
  quickTomorrow: React.ReactNode;
  quickNextWeek: React.ReactNode;
  quickTonight: React.ReactNode;
  previousMonth: React.ReactNode;
  thisMonth: React.ReactNode;
  nextMonth: React.ReactNode;
  time: React.ReactNode;
  reminder: React.ReactNode;
  repeat: React.ReactNode;
  startDate: React.ReactNode;
  endDate: React.ReactNode;
  allDay: React.ReactNode;
  chevron: React.ReactNode;
  tick: React.ReactNode;
}

/** The three facts about the task that decide which rows exist at all. */
export interface SchedulePickerTask {
  /**
   * A sub-task never repeats — a series of orphans under a parent that does not
   * itself repeat is not something any screen could draw, and the service
   * refuses it regardless. The row is absent, not disabled.
   */
  canRepeat: boolean;
  /** No Duration tab, and then no tab strip either. */
  milestone: boolean;
}

/** The one line under the buttons. Which sentence, and whether it is a refusal, is the host's. */
export interface ScheduleHint {
  text: string;
  /** Refusals are red; a note is not. */
  refusal: boolean;
}

/**
 * What the host may ask of the panel. One member, and it is the Escape stack's.
 *
 * ⚠️ AN IMPERATIVE HANDLE RATHER THAN A PROP, because the answer is a QUESTION
 * about state this file owns and the host has to know it synchronously: it is
 * deciding, inside one keypress, whether the Escape it just saw was spent here
 * or should go on to close the panel. `window.TasksSchedulePicker.
 * closeInnerLayer()` has exactly this signature for exactly this reason.
 */
export interface SchedulePickerHandle {
  /** @returns Whether anything closed. */
  closeInnerLayer: () => boolean;
}

/** The handle react-native-web attaches `focus()` to, named by the one method used. */
interface Focusable {
  focus?: () => void;
}

export interface SchedulePickerProps {
  calc: ScheduleCalc;
  /** The draft the host is holding. This file never writes to it. */
  draft: ScheduleDraftLike;
  /** Today, as `Y-m-d`. The server's day, never the browser's. */
  today: string;
  chrome: SchedulePickerChrome;
  words: SchedulePickerWords;
  glyphs: SchedulePickerGlyphs;
  task: SchedulePickerTask;
  hint: ScheduleHint | null;
  /**
   * A commit is in flight. ⚠️ ONLY OK STANDS DOWN: Clear touches the draft and
   * nothing else, so a reader who pressed OK and wants to start again should
   * not have to wait for a round trip to be allowed to empty a panel that has
   * not been written back yet.
   */
  saving: boolean;
  /**
   * Whether opening a time row should put the caret in its box —
   * `focusTyped()`'s own question, asked of the host because it is a platform
   * one. On a touch screen the focus raises the keyboard, which covers the list
   * underneath.
   */
  focusTypedField: boolean;
  /** `.tasks-schedule-body`'s cap. The host measures a viewport; Tier A cannot. */
  bodyMaxHeight?: number;
  /**
   * The reader's first day of the week, as an ISO weekday (1|6|7) — plan D10,
   * passed straight to `ScheduleRepeat`'s own weekday discs (the panel's
   * calendars need no such prop: their `calc.monthGrid` already comes bound
   * to it). Defaults to Monday, which reproduces every existing caller's
   * output unchanged.
   */
  firstDay?: number;
  /** A real date control for the custom pane's "Ends on", if the host has one. */
  endsOnPicker?: React.ReactNode;
  handle?: React.Ref<SchedulePickerHandle>;
  onQuickPick: (kind: 'today' | 'tomorrow' | 'week' | 'tonight') => void;
  onPickDay: (which: ScheduleCalendarName, ymd: string) => void;
  /** @returns Whether the pick was taken. False leaves the layer open for the refusal. */
  onPickTime: (which: ScheduleTimeRow, face: string | null) => boolean;
  /** @returns Whether the typed text was taken. False reverts the box and keeps the layer. */
  onTypedTime: (which: ScheduleTimeRow, raw: string) => boolean;
  /** Somebody is typing: the refusal on screen dies before they have finished fixing it. */
  onTyping: () => void;
  onPickRepeat: (choice: string) => void;
  /** The custom pane was unfolded or folded away — the host seeds a rule on the way in. */
  onCustomOpen: (open: boolean) => void;
  onToggleWeekday: (iso: number) => void;
  onCustomField: (field: ScheduleCustomField, value: string) => void;
  onToggleAllDay: () => void;
  /** ⚠️ CLEAR EMPTIES THE DRAFT, NOT THE TASK. Nothing reaches the network until OK. */
  onClear: () => void;
  /**
   * ⚠️ AND IT SAYS WHETHER IT COMMITTED, because the host is what shuts the
   * panel and a host that shuts on a REFUSAL hides the refusal. Vanilla's
   * `commit()` (`web/schedule/picker.ts:2465-2522`) owns both halves — it returns
   * at `:2466-2468` (a save already in flight) and at `:2470-2474` (an end
   * before its start, `refuse()` and nothing else) and only reaches `close()`
   * at `:2490` past both — so "OK closed the panel" has always MEANT "OK got
   * past the guards". Split across two tiers here, this boolean is the half
   * that crosses: `true` when the panel may go away (a write is on its way, or
   * nothing had moved — vanilla closes on that one too, since its own
   * dirty check comes AFTER `close()`), `false` when a refusal is now on
   * screen and the reader has to see it.
   *
   * `void` is still allowed for a host that shuts the panel ITSELF and has
   * nothing to report — `SchedulePickerHost` closes inside its own `onOk`.
   */
  onOk: () => boolean | void;
  /**
   * Give up: put the draft back the way the task had it.
   *
   * ⚠️ NOT CALLED BY THIS COMPONENT — the panel has no dismissal of its own;
   * whoever decides it is open decides when it is given up. Vanilla's own
   * `cancel()` (`web/schedule/picker.ts:2291-2320`) is reached from Escape, from
   * an outside click and from a second press on the control that opened it,
   * and its docblock is the whole rule: *"Give up: put the draft back the way
   * the task had it, and say so. ⚠️ NO NETWORK, EVER. Outside-click and
   * Escape both land here, and a dismissal that saved would make 'I did not
   * mean that' impossible to say."*
   *
   * ⚠️ AND A DISMISSAL THAT ONLY CLOSED WOULD BE A THIRD THING: not a save,
   * not a give-up, but an edit that survives out of sight — the trigger goes
   * on stating a draft (`chipSummary(draft, …)`) the task does not have.
   * Optional, because a host whose draft dies with the panel has nothing to
   * put back.
   */
  onCancel?: () => void;
  testID?: string;
}

export function SchedulePicker(props: SchedulePickerProps): React.ReactElement {
  const tokens = useTokens();
  const { calc, draft } = props;

  const [chosenTab, setTab] = useState<ScheduleTab>('date');
  const [layer, setLayer] = useState<ScheduleRow | null>(null);
  const [custom, setCustom] = useState(false);
  // Bumped by a quick pick, which is the one change that moves the Date tab's
  // calendar to another month — `applyQuick()`'s `view.months.due = null`.
  const [dueReset, setDueReset] = useState(0);
  // ⚠️ HOVER STATE FOR FIVE OF THIS PANEL'S OWN CONTROLS — `@piju/ui`'s
  // `Pressable` style callback reaches only the Pressable's own box, and each
  // of these also recolours a child `Text`/icon on `:hover`, which
  // `packages/ui/primitives.tsx`'s `onHoverIn`/`onHoverOut` docblock names as
  // exactly the case the style callback cannot reach.
  const [hoveredTab, setHoveredTab] = useState<ScheduleTab | null>(null);
  const [hoveredQuick, setHoveredQuick] = useState<'today' | 'tomorrow' | 'week' | 'tonight' | null>(null);
  const [hoveredToggle, setHoveredToggle] = useState(false);
  const [hoveredClear, setHoveredClear] = useState(false);
  const [hoveredOk, setHoveredOk] = useState(false);

  const tab: ScheduleTab = props.task.milestone ? 'date' : chosenTab;
  const rowRefs = useRef(new Map<ScheduleRow, Focusable>());
  const tabRefs = useRef(new Map<ScheduleTab, Focusable>());

  function shut(which: ScheduleRow | null): void {
    setLayer(null);

    // Put the focus back on the row it came out of, or a keyboard reader is
    // returned to the top of the panel every time they answer a question.
    if (which !== null) rowRefs.current.get(which)?.focus?.();
  }

  useImperativeHandle(
    props.handle,
    () => ({
      closeInnerLayer(): boolean {
        if (custom) {
          setCustom(false);

          return true;
        }

        if (layer !== null) {
          shut(layer);

          return true;
        }

        return false;
      },
    }),
    [custom, layer]
  );

  function toggleLayer(which: ScheduleRow): void {
    const opening = layer !== which;

    setLayer(opening ? which : null);
    // The custom pane lives INSIDE the repeat layer, so opening any other row
    // is also folding it away — a state that draws nothing and that the Escape
    // stack would then have to unwind in the wrong order.
    setCustom(opening && which === 'repeat' && custom);

    if (!opening) rowRefs.current.get(which)?.focus?.();
  }

  function stepTab(from: ScheduleTab, key: string): boolean {
    const strip: ScheduleTab[] = ['date', 'duration'];
    const at = strip.indexOf(from);
    let to: number | null = null;

    if (key === 'ArrowRight') to = (at + 1) % strip.length;
    else if (key === 'ArrowLeft') to = (at - 1 + strip.length) % strip.length;
    else if (key === 'Home') to = 0;
    else if (key === 'End') to = strip.length - 1;

    if (to === null) return false;

    setTab(strip[to]);
    // The same reset the press makes: a layer belongs to the row it was opened
    // from, and that row is on the tab being left.
    setLayer(null);
    tabRefs.current.get(strip[to])?.focus?.();

    return true;
  }

  const dated = draft.due_date !== null;
  const end = calc.endFromDuration(draft.due_time, draft.duration_minutes);
  const timeFaces = calc.timeSlots(calc.START_MINUTES);
  // ⚠️ THE REPEAT ROW'S WHOLE EXISTENCE, IN ONE VALUE — and it answers two
  // questions at once, because the row needs both. `canRepeat` is the TASK's
  // (edit rights and parenthood: an editable top-level milestone has it, so
  // this is not the tab strip's milestone question); the narrowing is the
  // HOST's, and a host built on `packages/core` — which has no recurrence
  // anywhere — hands over a calculator with none of the five. Non-null is
  // what turns `ScheduleCalc` into `ScheduleRepeatCalc` for the rest of this
  // file: no `!`, and nothing below can reach one of the five without it.
  const repeatCalc = props.task.canRepeat && calc.repeatLabel !== undefined ? calc : null;
  // ⚠️ READ EVEN WHEN THE ROW IS GONE. A JSX prop expression runs whether or
  // not `ScheduleRowShell` goes on to draw the row behind its own `gone`, so
  // this may not be a call the row's absence was supposed to prevent.
  const repeatValue =
    repeatCalc === null ? EMPTY : repeatCalc.repeatLabel(draft.repeat, draft.due_date);

  const styles = StyleSheet.create({
    // `.tasks-schedule-pop` — `width: min(20rem, 100%)`, radius 12, `--shadow-md`.
    panel: {
      width: 320,
      maxWidth: '100%',
      minWidth: 0,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      overflow: 'hidden',
      // ⚠️ THE DOMINANT LAYER OF `--shadow-md`, NOT THE STRING. `@piju/ui`'s
      // `Style` refuses `boxShadow` outright (React Native has no such
      // property) and the token is a two-layer CSS string with a `color-mix()`
      // in each layer. `0 18px 40px -14px` at 22% is the layer that does the
      // lifting; the spread has no React Native spelling and is lost.
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 18 },
      shadowOpacity: 0.22,
      shadowRadius: 40,
    },
    // `.tasks-schedule-tabs` — `margin: .5rem .55rem .1rem`, radius 9.
    tabs: {
      flexDirection: 'row',
      gap: 2,
      marginTop: 8,
      marginBottom: 1.6,
      marginHorizontal: 8.8,
      padding: 2,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 9,
    },
    tab: { flex: 1, alignItems: 'center', paddingVertical: 5.6, paddingHorizontal: 8, borderRadius: 7 },
    tabOn: { backgroundColor: tokens.surface },
    tabText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.muted,
    },
    // `.tasks-schedule-tab:hover` (`app-drawer.css:3378`) — colour only, and
    // `tabTextOn` still wins on the active tab because it is applied after
    // this in the array, the same way `.is-active` (`:3380`) outranks `:hover`
    // by coming later in the sheet at equal specificity.
    tabTextHovered: { color: tokens['ink-soft'] },
    tabTextOn: { color: tokens.ink },
    // `.tasks-schedule-body` — where the scrolling happens, and it has to happen
    // here rather than in whatever is behind it.
    body: { paddingVertical: 5.6, paddingHorizontal: 8.8 },
    gone: { display: 'none' },
    // `.tasks-schedule-quick` — four equal columns, `margin: .25rem 0 .5rem`.
    quick: { flexDirection: 'row', gap: 4.8, marginTop: 4, marginBottom: 8 },
    quickButton: {
      flex: 1,
      minWidth: 0,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3.2,
      paddingVertical: 5.6,
      paddingHorizontal: 3.2,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      borderRadius: 9,
    },
    // `.tasks-schedule-quick-btn:hover` (`app-drawer.css:3435`) — border and
    // background on the button, `:hover i` (`:3441`) on the glyph, and the
    // label following the same inherited-colour reasoning as the row shell's
    // own label below.
    quickButtonHovered: { borderColor: tokens.accent, backgroundColor: tokens['accent-tint'] },
    quickGlyph: { fontFamily: tokens['font-sans'], fontSize: 13.12, lineHeight: 18, color: tokens.muted },
    quickGlyphHovered: { color: tokens.accent },
    quickLabel: {
      maxWidth: '100%',
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      lineHeight: 14,
      fontWeight: 700,
      color: tokens['ink-soft'],
    },
    quickLabelHovered: { color: tokens['accent-deep'] },
    // `.tasks-schedule-toggle` and `.tasks-schedule-switch`.
    toggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      minHeight: 40,
      paddingHorizontal: 5.6,
      borderRadius: 8,
    },
    // `.tasks-schedule-toggle:hover` (`app-drawer.css:3872`) — the icon keeps
    // `--faint` regardless, per `.tasks-schedule-toggle > i:first-child`'s own
    // higher-specificity colour, so only the background and the label change.
    toggleHovered: { backgroundColor: tokens['surface-2'] },
    toggleGlyph: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.faint,
    },
    toggleLabel: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    toggleLabelHovered: { color: tokens.ink },
    toggleDisabled: { color: tokens.faint, fontWeight: 500 },
    switch: { width: 32, height: 17.6, borderRadius: 999, backgroundColor: tokens['line-strong'] },
    switchOn: { backgroundColor: tokens.accent },
    // ⚠️ THE KNOB MOVES BY ITS OWN `left`, NOT BY A TRANSFORM. `@piju/ui`'s
    // `Style` is `Record<string, string | number | ShadowOffset>`, so the array
    // form React Native's `transform` takes cannot be written in Tier A at all.
    knob: {
      position: 'absolute',
      top: 2,
      width: 13.6,
      height: 13.6,
      borderRadius: 6.8,
      backgroundColor: tokens.surface,
    },
    // `.tasks-schedule-hint` — `padding: .3rem .75rem 0`.
    hint: {
      paddingTop: 4.8,
      paddingHorizontal: 12,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 15.12,
      color: tokens.muted,
    },
    hintRefusal: { color: tokens.brick },
    // `.tasks-schedule-foot`.
    foot: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingTop: 7.2,
      paddingBottom: 8.8,
      paddingHorizontal: 8.8,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    button: {
      flex: 1,
      minHeight: 34,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 9.6,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 9,
    },
    // `.tasks-schedule-btn:hover` (`app-drawer.css:3944`) — border and text.
    buttonHovered: { borderColor: tokens['ink-soft'] },
    buttonPrimary: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    // `.tasks-schedule-btn--primary:hover` (`:3953`) — a darker fill; the text
    // stays `--on-accent` either way, so `buttonTextPrimary` needs no hover twin.
    buttonPrimaryHovered: { backgroundColor: tokens['accent-deep'], borderColor: tokens['accent-deep'] },
    buttonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 700,
      color: tokens['ink-soft'],
    },
    buttonTextHovered: { color: tokens.ink },
    buttonTextPrimary: { color: tokens['on-accent'] },
    buttonTextOff: { color: tokens.faint },
  });

  const at = props.testID ?? 'schedule-panel';
  const labels = props.chrome.labels;
  const calendarLabels = {
    previousMonth: labels.previousMonth,
    thisMonth: labels.thisMonth,
    nextMonth: labels.nextMonth,
  };
  const calendarGlyphs = {
    previousMonth: props.glyphs.previousMonth,
    thisMonth: props.glyphs.thisMonth,
    nextMonth: props.glyphs.nextMonth,
  };
  function timeList(which: ScheduleTimeRow): React.ReactElement {
    const isStart = which !== 'end-time';

    return (
      <ScheduleTimeList
        calc={calc}
        which={which}
        faces={isStart ? timeFaces : calc.endSlots(draft.due_time)}
        chosen={isStart ? draft.due_time : end}
        isStart={isStart}
        labels={{
          field: which === 'end-time' ? labels.end : labels.dueTime,
          noTime: props.words.noTime,
          notUnderstood: props.words.timeNotUnderstood,
          placeholder: which === 'end-time' ? '10:30' : '09:30',
        }}
        tick={props.glyphs.tick}
        focusField={props.focusTypedField}
        onPick={(face) => {
          if (props.onPickTime(which, face)) shut(which);
        }}
        onTyped={(raw) => {
          const taken = props.onTypedTime(which, raw);

          if (taken) shut(which);

          return taken;
        }}
        onTyping={props.onTyping}
        testID={`${at}-times-${which}`}
      />
    );
  }

  const quicks: Array<['today' | 'tomorrow' | 'week' | 'tonight', string, React.ReactNode]> = [
    ['today', labels.quickToday, props.glyphs.quickToday],
    ['tomorrow', labels.quickTomorrow, props.glyphs.quickTomorrow],
    ['week', labels.quickNextWeek, props.glyphs.quickNextWeek],
    // ⚠️ TONIGHT IS TODAY AT SIX, EVEN AT SEVEN — `quickPick()`'s own rule, and
    // an honest overdue beats a "Tonight" that means the night after this one.
    ['tonight', labels.quickTonight, props.glyphs.quickTonight],
  ];

  const tabsStrip: Array<[ScheduleTab, string]> = [
    ['date', labels.tabDate],
    ['duration', labels.tabDuration],
  ];

  return (
    <View
      role="dialog"
      accessibilityLabel={labels.due}
      dataSet={{ schedulePanelReact: '' }}
      style={styles.panel}
      testID={at}
    >
      {!props.task.milestone && (
        <View role="tablist" accessibilityLabel={labels.due} style={styles.tabs} testID={`${at}-tabs`}>
          {tabsStrip.map(([name, label]) => (
            <Pressable
              key={name}
              ref={(node) => {
                if (node === null) tabRefs.current.delete(name);
                else tabRefs.current.set(name, node);
              }}
              role="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: tab === name }}
              aria-controls={`${at}-panel-${name}`}
              // Only the selected tab is in the tab order, which is the standard
              // pattern — and the standard pattern is a pair of halves. Without
              // the arrows below, Tab steps PAST the strip into the panel and
              // the second tab has no key that reaches it at all.
              tabIndex={tab === name ? 0 : -1}
              onKeyDown={(event) => {
                if (stepTab(name, event.key)) event.preventDefault();
              }}
              onPress={() => {
                setTab(name);
                setLayer(null);
              }}
              onHoverIn={() => setHoveredTab(name)}
              onHoverOut={() => setHoveredTab((current) => (current === name ? null : current))}
              style={[styles.tab, tab === name && styles.tabOn]}
              testID={`${at}-tab-${name}`}
            >
              <Text
                style={[styles.tabText, hoveredTab === name && styles.tabTextHovered, tab === name && styles.tabTextOn]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <ScrollView style={{ maxHeight: props.bodyMaxHeight ?? BODY_HEIGHT }} testID={`${at}-body`}>
        {/* ⚠️ BOTH PANELS STAY MOUNTED. The partial hides one with `hidden` and
            keeps the other's state; unmounting would throw away the month each
            calendar is showing, which is the reader's own place in the year. */}
        <View
          id={`${at}-panel-date`}
          role="tabpanel"
          style={tab !== 'date' && styles.gone}
          testID={`${at}-panel-date`}
        >
          {/* ⚠️ ICONS IN A ROW, NOT FOUR MENU LINES. Four full-width rows would
              be taller than the calendar under them, for four answers that are
              one press each. */}
          <View style={styles.quick} testID={`${at}-quick`}>
            {quicks.map(([kind, label, glyph]) => (
              <Pressable
                key={kind}
                role="button"
                accessibilityLabel={label}
                onPress={() => {
                  props.onQuickPick(kind);
                  setDueReset((count) => count + 1);
                }}
                onHoverIn={() => setHoveredQuick(kind)}
                onHoverOut={() => setHoveredQuick((current) => (current === kind ? null : current))}
                style={[styles.quickButton, hoveredQuick === kind && styles.quickButtonHovered]}
                testID={`${at}-quick-${kind}`}
              >
                <Text style={[styles.quickGlyph, hoveredQuick === kind && styles.quickGlyphHovered]} aria-hidden>
                  {glyph}
                </Text>
                <Text style={[styles.quickLabel, hoveredQuick === kind && styles.quickLabelHovered]} numberOfLines={1}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>

          <ScheduleCalendar
            which="due"
            calc={calc}
            chosen={draft.due_date}
            paired={draft.start_date}
            today={props.today}
            labels={calendarLabels}
            glyphs={calendarGlyphs}
            resetToken={dueReset}
            onPick={(ymd) => props.onPickDay('due', ymd)}
            testID={`${at}-cal-due`}
          />

          <ScheduleRowShell
            which="time"
            label={labels.dueTime}
            // ⚠️ NO DATE, NO TIME. Every screen in this product places a task by
            // its day, so a time on one with none is invisible and TaskService
            // clears it on the way in — but a row that vanished would leave the
            // reader wondering what they had done, where a greyed one says
            // "pick a day first".
            value={draft.due_time === null ? EMPTY : calc.clockFace(draft.due_time)}
            glyph={props.glyphs.time}
            chevron={props.glyphs.chevron}
            open={layer === 'time'}
            locked={!dated}
            onToggle={() => toggleLayer('time')}
            register={rowRefs.current}
            testID={`${at}-row-time`}
          >
            {layer === 'time' && timeList('time')}
          </ScheduleRowShell>

          {/* The reminders left this panel for their own cell beside Due (R2 of
              dev-docs/2026-09-25-multiple-task-reminders.md).
              ⚠️ NEVER DISABLED BY A MISSING DATE, unlike the time row above it.
              A rule with no date still starts somewhere —
              TaskRecurrenceService::firstRunDate() anchors it to today — so
              refusing to set one until a day is picked would be this panel
              inventing a rule the service does not have. */}
          <ScheduleRowShell
            which="repeat"
            label={labels.repeat}
            value={repeatValue}
            glyph={props.glyphs.repeat}
            chevron={props.glyphs.chevron}
            open={layer === 'repeat'}
            gone={repeatCalc === null}
            onToggle={() => toggleLayer('repeat')}
            register={rowRefs.current}
            testID={`${at}-row-repeat`}
          >
            {layer === 'repeat' && repeatCalc !== null && (
              <ScheduleRepeat
                calc={repeatCalc}
                rule={draft.repeat}
                dueYmd={draft.due_date}
                custom={custom}
                labels={labels}
                customLabel={props.words.repeatCustom}
                tick={props.glyphs.tick}
                endsOnPicker={props.endsOnPicker}
                firstDay={props.firstDay}
                onChoose={(choice) => {
                  if (choice === 'custom') {
                    const opening = !custom;

                    setCustom(opening);
                    props.onCustomOpen(opening);

                    return;
                  }

                  setCustom(false);
                  props.onPickRepeat(choice);
                  shut('repeat');
                }}
                onToggleWeekday={props.onToggleWeekday}
                onCustomField={props.onCustomField}
                testID={`${at}-repeat`}
              />
            )}
          </ScheduleRowShell>
        </View>

        <View
          id={`${at}-panel-duration`}
          role="tabpanel"
          style={tab !== 'duration' && styles.gone}
          testID={`${at}-panel-duration`}
        >
          <ScheduleRowShell
            which="start-date"
            label={labels.start}
            value={draft.start_date === null ? EMPTY : calc.dateWord(draft.start_date)}
            glyph={props.glyphs.startDate}
            chevron={props.glyphs.chevron}
            open={layer === 'start-date'}
            keepMounted
            onToggle={() => toggleLayer('start-date')}
            register={rowRefs.current}
            testID={`${at}-row-start-date`}
          >
            <ScheduleCalendar
              which="start"
              calc={calc}
              chosen={draft.start_date}
              paired={draft.due_date}
              today={props.today}
              labels={calendarLabels}
              glyphs={calendarGlyphs}
              onPick={(ymd) => props.onPickDay('start', ymd)}
              testID={`${at}-cal-start`}
            />
          </ScheduleRowShell>

          <ScheduleRowShell
            which="start-time"
            label={labels.dueTime}
            value={draft.due_time === null ? EMPTY : calc.clockFace(draft.due_time)}
            glyph={props.glyphs.time}
            chevron={props.glyphs.chevron}
            open={layer === 'start-time'}
            locked={!dated}
            onToggle={() => toggleLayer('start-time')}
            register={rowRefs.current}
            testID={`${at}-row-start-time`}
          >
            {layer === 'start-time' && timeList('start-time')}
          </ScheduleRowShell>

          <ScheduleRowShell
            which="end-date"
            label={labels.end}
            value={draft.due_date === null ? EMPTY : calc.dateWord(draft.due_date)}
            glyph={props.glyphs.endDate}
            chevron={props.glyphs.chevron}
            open={layer === 'end-date'}
            keepMounted
            onToggle={() => toggleLayer('end-date')}
            register={rowRefs.current}
            testID={`${at}-row-end-date`}
          >
            {/* ⚠️ THE "END DATE" CALENDAR SETS THE DUE DATE. It is the same
                field the other tab's grid sets — one draft asked twice. */}
            <ScheduleCalendar
              which="end"
              calc={calc}
              chosen={draft.due_date}
              paired={draft.start_date}
              today={props.today}
              labels={calendarLabels}
              glyphs={calendarGlyphs}
              onPick={(ymd) => props.onPickDay('end', ymd)}
              testID={`${at}-cal-end`}
            />
          </ScheduleRowShell>

          {/* ⚠️ "TIME", NOT "DURATION", AND THE VALUE IS WHY. This row holds a
              clock face — where the block ENDS — and a length is what the two
              times are subtracted to give. Labelled "Duration" it would read
              "Duration 10:30", a wrong noun for a right number. */}
          <ScheduleRowShell
            which="end-time"
            label={labels.dueTime}
            value={end === null ? EMPTY : calc.clockFace(end)}
            glyph={props.glyphs.time}
            chevron={props.glyphs.chevron}
            open={layer === 'end-time'}
            locked={!dated || draft.due_time === null}
            onToggle={() => toggleLayer('end-time')}
            register={rowRefs.current}
            testID={`${at}-row-end-time`}
          >
            {layer === 'end-time' && timeList('end-time')}
          </ScheduleRowShell>

          {/* ⚠️ THE LENGTH SURVIVES ALL DAY, and comes back with the clock. A
              task that takes half an hour still takes half an hour on a day
              nobody has put an hour to — TaskService keeps `duration_minutes`
              through exactly this. */}
          <Pressable
            role="button"
            accessibilityLabel={labels.allDay}
            aria-pressed={draft.due_time === null}
            disabled={!dated}
            onPress={props.onToggleAllDay}
            onHoverIn={() => setHoveredToggle(true)}
            onHoverOut={() => setHoveredToggle(false)}
            style={[styles.toggle, dated && hoveredToggle && styles.toggleHovered]}
            testID={`${at}-allday`}
          >
            <Text style={styles.toggleGlyph} aria-hidden>
              {props.glyphs.allDay}
            </Text>
            <Text
              style={[
                styles.toggleLabel,
                dated && hoveredToggle && styles.toggleLabelHovered,
                !dated && styles.toggleDisabled,
              ]}
              numberOfLines={1}
            >
              {labels.allDay}
            </Text>
            <View
              style={[styles.switch, draft.due_time === null && styles.switchOn]}
              aria-hidden
            >
              <View style={[styles.knob, { left: draft.due_time === null ? 16.4 : 2 }]} />
            </View>
          </Pressable>
        </View>
      </ScrollView>

      {/* ⚠️ UNDER THE BODY RATHER THAN BESIDE ONE TIME FIELD, FOR THE REASON
          THE HINT ABOVE THE BUTTONS IS THERE. Times live on BOTH tabs — Time
          on Date, Start time and End time on Duration — and this sentence is
          about all three; a note that is only visible on the tab you are not
          on is a note nobody reads, which is this file's own stated argument
          for where the hint sits. One line in the DOM, always drawn, in the
          same muted `hint` idiom — never `hintRefusal`, because nothing here
          is being refused.

          ⚠️ AND IT IS WHY THE PANEL SAYS ANYTHING ABOUT ZONES AT ALL. Every
          time this panel writes is a FLOATING wall clock — `tasks.due_time`
          is a `time` column, never converted — so nine o'clock stays nine
          o'clock wherever its reader goes, and the reminder derived from it
          follows them too. Nothing on any screen said so. */}
      <Text style={styles.hint} testID={`${at}-zone-note`}>
        {labels.zoneNote}
      </Text>

      {props.hint !== null && (
        <Text
          style={[styles.hint, props.hint.refusal && styles.hintRefusal]}
          testID={`${at}-hint`}
        >
          {props.hint.text}
        </Text>
      )}

      <View style={styles.foot}>
        <Pressable
          role="button"
          accessibilityLabel={labels.clear}
          onPress={() => {
            props.onClear();
            setLayer(null);
            setCustom(false);
          }}
          onHoverIn={() => setHoveredClear(true)}
          onHoverOut={() => setHoveredClear(false)}
          style={[styles.button, hoveredClear && styles.buttonHovered]}
          testID={`${at}-clear`}
        >
          <Text style={[styles.buttonText, hoveredClear && styles.buttonTextHovered]}>{labels.clear}</Text>
        </Pressable>

        <Pressable
          role="button"
          accessibilityLabel={labels.ok}
          disabled={props.saving}
          onPress={props.onOk}
          onHoverIn={() => setHoveredOk(true)}
          onHoverOut={() => setHoveredOk(false)}
          style={[styles.button, styles.buttonPrimary, !props.saving && hoveredOk && styles.buttonPrimaryHovered]}
          testID={`${at}-ok`}
        >
          <Text style={[styles.buttonText, styles.buttonTextPrimary, props.saving && styles.buttonTextOff]}>
            {labels.ok}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * One row of the panel: an icon, a word, the value it is holding, a chevron
 * that says there is a layer under it — and the layer.
 *
 * ⚠️ THE LAYER IS NESTED IN PLACE, NOT FLOWN OUT. Indented and ruled off, so a
 * list of 48 times reads as the detail of the row above it rather than as a
 * second panel — which off a 480px drawer would open off the screen.
 *
 * ⚠️ `keepMounted` IS FOR THE TWO CALENDARS AND NOTHING ELSE. A month is where
 * the reader has got to in the year, and it lives inside the calendar; a layer
 * that unmounted its grid would send them back to the due date's own month
 * every time they closed the row. The lists have no such state — `view.query`
 * is cleared by both doors of a layer — so they are built on opening, exactly
 * as `fillList()` rebuilds them.
 */
function ScheduleRowShell(props: {
  which: ScheduleRow;
  label: string;
  value: string;
  glyph: React.ReactNode;
  chevron: React.ReactNode;
  open: boolean;
  locked?: boolean;
  gone?: boolean;
  keepMounted?: boolean;
  onToggle: () => void;
  register: Map<ScheduleRow, Focusable>;
  children?: React.ReactNode;
  testID: string;
}): React.ReactElement | null {
  const tokens = useTokens();
  const [hovered, setHovered] = useState(false);

  if (props.gone === true) return null;

  const locked = props.locked === true;

  const styles = StyleSheet.create({
    // `.tasks-schedule-rowbtn` — 40px, the target this product gives a finger
    // everywhere else.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      minHeight: 40,
      paddingHorizontal: 5.6,
      borderRadius: 8,
    },
    // `.tasks-schedule-rowbtn:hover` (`app-drawer.css:3631`) — background and
    // (via inheritance in the Blade markup) the label's colour; `:disabled:hover`
    // (`:3644`) cancels the background, which is why the JSX gates this on
    // `!locked` rather than trusting `disabled` alone to withhold the hover.
    rowHovered: { backgroundColor: tokens['surface-2'] },
    // The icons line up as a column of their own, or the words start at four
    // different places down the panel — the actions menu's rule.
    glyph: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.faint,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    labelHovered: { color: tokens.ink },
    labelLocked: { color: tokens.faint },
    // The value, pushed to the far end and given whatever is left.
    value: {
      flex: 1,
      minWidth: 0,
      textAlign: 'right',
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 700,
      color: tokens.ink,
    },
    // Nothing chosen yet reads as an invitation rather than as a value.
    valueEmpty: { color: tokens.faint, fontWeight: 500 },
    valueLocked: { color: tokens.faint, fontWeight: 500 },
    chevron: { fontFamily: tokens['font-sans'], fontSize: 9.6, lineHeight: 14, color: tokens.faint },
    // `.tasks-schedule-layer` — indented and ruled off.
    layer: {
      marginTop: 1.6,
      marginBottom: 5.6,
      marginLeft: 15.2,
      paddingLeft: 8,
      borderLeftWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    gone: { display: 'none' },
  });

  return (
    <View testID={props.testID}>
      <Pressable
        ref={(node) => {
          if (node === null) props.register.delete(props.which);
          else props.register.set(props.which, node);
        }}
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ expanded: props.open, disabled: locked }}
        disabled={locked}
        onPress={props.onToggle}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={[styles.row, !locked && hovered && styles.rowHovered]}
        testID={`${props.testID}-open`}
      >
        <Text style={styles.glyph} aria-hidden>
          {props.glyph}
        </Text>
        <Text style={[styles.label, !locked && hovered && styles.labelHovered, locked && styles.labelLocked]}>
          {props.label}
        </Text>
        <Text
          style={[styles.value, props.value === EMPTY && styles.valueEmpty, locked && styles.valueLocked]}
          numberOfLines={1}
          testID={`${props.testID}-value`}
        >
          {props.value}
        </Text>
        <Text style={styles.chevron} aria-hidden>
          {props.chevron}
        </Text>
      </Pressable>

      {(props.open || props.keepMounted === true) && (
        <View style={[styles.layer, !props.open && styles.gone]} testID={`${props.testID}-layer`}>
          {props.children}
        </View>
      )}
    </View>
  );
}
