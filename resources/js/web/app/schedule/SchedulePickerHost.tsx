/**
 * The schedule panel's Tier B half: the draft, the baseline, the two dirty
 * flags, the refusal, the placement, the Escape stack and every write. The
 * React reading of `web/schedule/picker.ts`'s LIVE half (`render()`, `open()`,
 * `commit()`, `cancel()`, `changed()`, `applyQuick()`, `pickDay()`,
 * `applyRepeat()`, `applyTyped()`, `toggleAllDay()`, `place()`) and of
 * `schedule-cell.js`'s `open()`.
 *
 * ⚠️ THIS WAS THE SECOND IMPLEMENTATION AND THE FIRST WAS STILL SHIPPING.
 * `resources/js/web/schedule/picker.ts` + `resources/js/app/schedule-cell.js`
 * (the latter deleted in round 6, 2026-09-18) drove the drawer's singleton
 * popover, which was in the DOM of every Inertia page and retired at page 13.
 * If you fix something in here, check `picker.ts` too — the pair was named
 * in both files on purpose, the way `date-field.blade.php:11-13` already
 * names `date-field.js`. §21 of
 * `<SCRATCH>/home-props-contract-rev2.md` is the whole of that bargain, and
 * its answer is that the two share ONE calculator.
 *
 * ⚠️ THIS FILE DOES NOT TOUCH THAT SINGLETON. `window.TasksSchedulePicker`'s
 * `mount`, `render`, `open`, `openAt`, `cancel`, `isOpen` and `closeInnerLayer`
 * live past that module's DOM guard and are deliberately absent from
 * `web/seams.ts`'s type, so reaching for the vanilla panel from here is a
 * compile error rather than a judgment call. `[data-schedule-pop]` is never
 * queried, mounted, opened or borrowed. Only the arithmetic is read.
 *
 * ⚠️ NO SUM IS WRITTEN HERE EITHER, WITH EXACTLY SIX EXCEPTIONS. Every date,
 * time, duration, repeat, reminder and payload calculation is the seam's or
 * `@piju/core/when`'s — nine of `buildCalc()`'s members now come from core,
 * the six month ones and the three clock ones, so the panel and the phone's
 * own pickers run one implementation rather than two that agree today.
 * `buildCalc()` below adds the six members `ScheduleCalc` names and the seam
 * does not carry — `monthAround`, `stepMonth`, `shiftYmd`, `monthName`,
 * `weekdayName`, `dateWord` — and each is one line of `web/schedule/picker.ts`
 * reproduced, three of them built out of seam members (`ymd`, `shift`,
 * `TasksDueLabel.parse`, `TasksDueLabel.label`) rather than re-derived.
 *
 * ⚠️ B4 — `repeatLabel` AND `dateWord` TAKE NO TRANSLATOR. `web/schedule/picker.ts`
 * calls its translator as `(key, fallback, params)` while `web/t.ts`'s `t` is
 * `(key, params?)`; handing `t` straight over puts the fallback string where
 * `params` belongs and the reader is shown the literal "Every week (:day)".
 * That shipped on the vanilla arm as `4539c8c`. `schedulePicker()` pre-binds a
 * correct adapter for `repeatLabel`/`chipSummary`, and `dateWord` below binds
 * its own for `TasksDueLabel.label` — whose translator is a DIFFERENT shape
 * again, `(key, fallback)`, two arguments (`web/dueLabel.ts:143`). If anything
 * in here finds itself passing `t` to one of these, it has the wrong function.
 *
 * ⚠️ THE ESCAPE STACK IS BOUND ON `document` IN THE **CAPTURE** PHASE, AND
 * THAT IS NOT TIDINESS. react-native-web's `TextInput.handleKeyDown` calls
 * `stopPropagation()` on EVERY keydown, and React's synthetic
 * `stopPropagation` fires the native one at the root container — which for a
 * portalled panel is `<body>`, below `document`. So Escape typed into the
 * panel's time box or its "every N weeks" field never reaches a bubble-phase
 * document listener at all, and a React `onKeyDown` on an ancestor is stopped
 * by the same call. Capture runs from `document` DOWN to the target, before
 * the input can stop anything. This is `<SCRATCH>/gaps8-wave2.md`'s "new
 * wall", and every React screen with a text field and a document-level Escape
 * handler has it.
 *
 * ⚠️ THE PRESS-OUTSIDE IS `mousedown`, IN CAPTURE, AND IS NOT SWALLOWED —
 * `task-drawer.js:11611-11627`'s own two reasons, kept: by `click` the browser
 * has already focused what was pressed, so cancelling on `click` would take
 * the caret straight back out of whatever the reader had just aimed at; and
 * whatever the press landed on is a thing they asked for, so a first press
 * spent only on dismissing this would be one they have to make twice.
 *
 * ⚠️ ONE FETCH IN FLIGHT AT A TIME — `schedule-cell.js:47-54`'s `loading`
 * (round 6, 2026-09-18, deleted the file; the lines are history).
 * *"A second press while the first is in the air would open two panels over
 * each other, and the answer that landed second would be the one the reader
 * sees."*
 *
 * ⚠️ THE CALCULATOR IS FETCHED ON THE FIRST PRESS, NOT ON MOUNT.
 * `loadSchedulePicker()` goes through `loadDrawer()`'s one memoised promise —
 * fourteen modules in an order that IS the contract — and pulling that chunk
 * onto every Home load to save the first press a moment would be paying the
 * drawer's weight for every reader who never opens a date. `undefined` before
 * it settles is a press that does nothing, never a throw: the same bargain
 * `dueLabel()`, `filePreview()` and `richEditor()` already struck.
 *
 * ⚠️ IT IS A PROVIDER, AND THERE IS ONE PANEL FOR THE WHOLE PAGE. Every
 * `DateCellHost` under it opens THIS one through `useSchedulePicker()`, which
 * is what makes §16.11a's count — *"pressing a date cell leaves exactly one
 * panel open"* — true by construction rather than by luck. A cell rendered
 * outside a provider finds no door and does nothing, which is the safe
 * direction and is asserted by this batch's own suite.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { usePage } from '@inertiajs/react';

import {
  focusCell,
  isoWeekdayOf,
  monthAround,
  monthGrid,
  shiftYmd,
  stepMonth,
} from '@piju/core/when/calendar';
import { endFromDuration, endSlots, timeSlots } from '@piju/core/when/time';

import {
  SchedulePicker,
  type ScheduleCalc,
  type ScheduleDraftLike,
  type ScheduleHint,
  type SchedulePickerChrome,
  type SchedulePickerGlyphs,
  type SchedulePickerHandle,
  type SchedulePickerWords,
  type RepeatRuleLike,
} from '../../../ui/app/schedule/SchedulePicker';
import type {
  ScheduleCustomField,
  ScheduleRepeatCalc,
} from '../../../ui/app/schedule/ScheduleRepeat';
import { useTokens } from '../../../ui/tokens';
import { flash, type DueLabel, type SchedulePicker as SchedulePickerSeam } from '../../seams';
import { t } from '../../t';
import type { Json } from '../../write';
import { loadDueLabel, loadSchedulePicker } from './load';
import { saveSchedule, taskById } from './post';

/** `blank()` — a draft with nothing in it, and that is what "nothing chosen yet" is. */
const NOTHING: ScheduleDraftLike = {
  start_date: null,
  due_date: null,
  due_time: null,
  duration_minutes: null,
  reminder_offset_minutes: null,
  repeat: null,
};

/** A known Monday, so an ISO weekday number can be given a name — `web/schedule/picker.ts:242`. */
const MONDAY = new Date(2024, 0, 1);

/** `RecurrenceRule::MAX_INTERVAL`, said to the browser — `web/schedule/picker.ts:3659`. */
const MAX_INTERVAL = 365;

/** The recurrence endpoint's own `max:999` — `web/schedule/picker.ts:3675`. */
const MAX_OCCURRENCES = 999;

/** `.tasks-schedule-body`'s `max-height: 60vh`. */
const BODY_SHARE = 0.6;

/** What All Day puts back when the task never had a clock — `toggleAllDay()`'s own. */
const FALLBACK_TIME = '09:00';

export interface ScheduleOpenRequest {
  taskId: number;
  /**
   * The control the panel hangs off, measured against for `panelSpot()` and
   * handed the focus back when the panel shuts.
   */
  anchor: HTMLElement;
  /**
   * ⚠️ A SUB-TASK NEVER REPEATS — a series of orphans under a parent that does
   * not itself repeat is not something any screen could draw, and the service
   * refuses it regardless. `false` from the caller, or a fetched task with a
   * parent, and the row is absent rather than disabled.
   */
  canRepeat: boolean;
}

export interface ScheduleClearRequest {
  taskId: number;
}

/** What the row has to be told once a commit has landed. */
export interface ScheduleSaved {
  taskId: number;
  /**
   * ⚠️ THE SERVER'S ANSWER WHERE THERE IS ONE. `TaskService` clears a time
   * whose date has gone and keeps a date it never saw, so the read-back is the
   * only account of what the row now holds; the draft is what was asked for.
   */
  dueDate: string | null;
  /**
   * ⚠️ NOT DECORATION. `complete-toggle.js` reloads the page when a repeating
   * task is ticked off, because closing one spawns a successor that is not on
   * screen; a row still saying "no" after the panel turned repeating ON closes
   * the task with no sign of the one that replaced it.
   */
  repeats: boolean;
}

/** The door a `DateCellHost` reaches the one panel through. */
export interface SchedulePickerDoor {
  open: (request: ScheduleOpenRequest) => void;
  clear: (request: ScheduleClearRequest) => void;
}

const Door = createContext<SchedulePickerDoor | null>(null);

/**
 * The page's one schedule panel, or `null` outside a `SchedulePickerHost`.
 *
 * ⚠️ OPTIONAL BY DESIGN. A date cell whose provider is missing draws itself
 * and does nothing when pressed, exactly as it does while the drawer's chunk
 * is still in the air — never a throw in the middle of a row press.
 */
export function useSchedulePicker(): SchedulePickerDoor | null {
  return useContext(Door);
}

interface ScheduleKit {
  picker: SchedulePickerSeam;
  /** ⚠️ THE INTERSECTION — see {@link buildCalc}'s own note. The repeat half
   *  is not optional on this arm: the panel reads `ruleOf` on every open. */
  calc: ScheduleCalc & ScheduleRepeatCalc;
}

interface OpenPanel {
  taskId: number;
  anchor: HTMLElement;
  canRepeat: boolean;
  milestone: boolean;
  /**
   * ⚠️ ASKED ONCE PER OPEN, NOT PER RENDER. `matchMedia` is a layout question
   * and the panel re-renders on every keystroke; the answer can only change
   * between one press and the next anyway (a mouse plugged into a tablet).
   */
  focusTyped: boolean;
}

export interface SchedulePickerHostProps {
  /** `HomeScreen::schedule()` — the 27 `__()` calls and `TaskSettings::allDayHour()`. */
  chrome: SchedulePickerChrome;
  glyphs: SchedulePickerGlyphs;
  /** Today, as `Y-m-d`. The server's day, never the browser's. */
  today: string;
  /** Told once a commit has landed, so the row that was pressed can catch up. */
  onSaved?: (change: ScheduleSaved) => void;
  children: React.ReactNode;
}

/** @returns The page's language, for `Intl` — `web/schedule/picker.ts:1287-1291`. */
function locale(): string {
  const tag = typeof document === 'undefined' ? '' : (document.documentElement?.lang ?? '');

  return tag === '' ? 'en' : tag;
}

function pad2(value: number): string {
  return `0${value}`.slice(-2);
}

/**
 * The calculator Tier A draws with: the seam's relevant members, verbatim,
 * plus the six it does not carry.
 *
 * ⚠️ THE MONTH MATHS IS `@piju/core/when/calendar`'s, AND THAT IS THE WHOLE
 * POINT OF IT BEING THERE. `monthGrid`, `focusCell`, `monthAround`,
 * `stepMonth`, `shiftYmd` and `isoWeekdayOf` are one implementation the phone
 * draws its own date picker from too (batch 3 of
 * `dev-docs/2026-09-21-web-components-on-the-phone.md`); the module's own
 * header names the `web/schedule/picker.ts` line each rule was read off, and
 * the vanilla panel still calls its own copies until it goes. Nothing about
 * what this page draws changed: the six answer exactly what they answered.
 *
 * ⚠️ AND THE DAY'S OWN CLOCK IS `@piju/core/when/time`'s, FOR THE SAME REASON.
 * `timeSlots`, `endSlots` and `endFromDuration` are differentially-verified
 * ports of the three `web/schedule/picker.ts` functions of those names — one
 * implementation, two renderers, which is what §21.2 asks for and what the
 * file header's "NO SUM IS WRITTEN HERE" claims. `narrow` and `clockFace`
 * stay on the seam (the typed-time parser and the reader's own language), and
 * so does `reminderPast`, whose core port takes a `Clock` this host does not
 * plumb yet.
 *
 * ⚠️ THE OTHER THREE ARE NOT NEW ARITHMETIC EITHER. `monthName` and
 * `weekdayName` are the two `Intl` helpers `web/schedule/picker.ts` keeps
 * behind its DOM guard — labels, not sums, which is why they stay with the
 * host that knows the page's language — and `dateWord` is `wordFor()`'s
 * `TasksDueLabel.label` with the translator already bound.
 *
 * ⚠️ BUILT ONCE AND HELD. `ScheduleCalendar` lists `calc` in a `useMemo`'s
 * dependencies, so a calculator rebuilt per render would recompute every month
 * grid on every keystroke.
 *
 * ⚠️ IT RETURNS THE INTERSECTION, NOT `ScheduleCalc` ALONE. `ScheduleCalc` is
 * a union — all five repeat members or none — because a client built on
 * `packages/core`, which has no recurrence at all, can only supply none. The
 * seam has every one of them, so saying `ScheduleCalc` here would have thrown
 * away a fact this host relies on: `ruleOf` seeds the custom pane's "Ends on"
 * control on every open panel.
 *
 * ⚠️ EXPORTED FOR ITS OWN SUITE AND FOR NOTHING ELSE. The six are the whole of
 * what this batch adds to a calculator §21 exists to keep at one copy, so they
 * are pinned directly rather than inferred from a rendered month heading. No
 * screen calls this; the host builds it once and hands it down as a prop.
 */
export function buildCalc(
  picker: SchedulePickerSeam,
  words: DueLabel,
  /**
   * The reader's first day of the week, as an ISO weekday (1|6|7) — plan D10.
   * Defaults to Monday, which reproduces every existing caller's output
   * unchanged.
   */
  firstDay = 1
): ScheduleCalc & ScheduleRepeatCalc {
  /** ⚠️ `TasksDueLabel.label`'s translator is `(key, fallback)` — TWO arguments. */
  const say = (key: string, _fallback: string): string => t(key);

  return {
    monthGrid: (year, month, todayYmd) => monthGrid(year, month, todayYmd, firstDay),
    focusCell: (cells, wanted, here) => focusCell(cells, wanted, here),

    // ⚠️ THE READER'S OWN TODAY, READ AT CALL TIME — `seedMonth()`'s `new
    // Date()`, kept where it was. A month seeded once at build time would open
    // on yesterday's month for a page left open across midnight.
    monthAround: (value) => monthAround(value, picker.ymd(new Date())),
    stepMonth: (year, month, by) => stepMonth(year, month, by),
    shiftYmd: (from, days) => shiftYmd(from, days),
    isoWeekdayOf: (value) => isoWeekdayOf(value),

    monthName(year, month) {
      try {
        return new Date(year, month - 1, 1).toLocaleDateString(locale(), {
          month: 'long',
          year: 'numeric',
        });
      } catch {
        return `${year}-${pad2(month)}`;
      }
    },

    weekdayName(iso) {
      try {
        return picker
          .shift(MONDAY, (Number(iso) || 1) - 1)
          .toLocaleDateString(locale(), { weekday: 'short' });
      } catch {
        return String(iso);
      }
    },

    /**
     * ⚠️ NO TRANSLATOR ARGUMENT, AND `''` FOR NOTHING. `wordFor()` answers an
     * em dash for a null; Tier A draws its own `EMPTY` for that case and asks
     * this only about a real date, so the null branch here is the empty string
     * rather than a symbol Tier A would then have to recognise.
     */
    dateWord(value) {
      if (value === null) return '';

      const said = words.label(value, say);

      return said === '' ? String(value).slice(0, 10) : said;
    },

    timeSlots: (step) => timeSlots(step),
    endSlots: (startHhmm) => endSlots(startHhmm),
    narrow: (faces, query, offGrid) => picker.narrow(faces, query, offGrid),
    clockFace: (face) => picker.clockFace(face),
    endFromDuration: (startHhmm, minutes) => endFromDuration(startHhmm, minutes),
    repeatChoiceOf: (rule, dueYmd) => picker.repeatChoiceOf(rule, dueYmd),
    repeatRuleFor: (choice, dueYmd) => picker.repeatRuleFor(choice, dueYmd),
    repeatLabel: (rule, dueYmd) => picker.repeatLabel(rule, dueYmd),
    ruleOf: (rule) => picker.ruleOf(rule),
    weekdayList: (csv) => picker.weekdayList(csv),
    reminderPast: (state, offset, now, allDayHour) =>
      picker.reminderPast(state, offset, now, allDayHour),
    REMINDER_OFFSETS: picker.REMINDER_OFFSETS,
    START_MINUTES: picker.START_MINUTES,
  };
}

/**
 * The draft a fetched task starts as — `render()`'s own six lines.
 *
 * ⚠️ NORMALISED BY `schedulePayload()`, NOT BY HAND. `dateOf`, `timeOf`,
 * `lengthOf` and `offsetOf` are private to `web/schedule/picker.ts`; the payload
 * builder runs all four and, called with one argument, always yields all five
 * keys. Retyping them here would be a second answer to "is `09:30:00` a time".
 */
function seedDraft(picker: SchedulePickerSeam, task: Json): ScheduleDraftLike {
  const normal = picker.schedulePayload(task as unknown as ScheduleDraftLike);
  const recurrence = task.recurrence as RepeatRuleLike | null | undefined;

  return {
    start_date: normal.start_date,
    due_date: normal.due_date,
    due_time: normal.due_time,
    duration_minutes: normal.duration_minutes,
    reminder_offset_minutes: null,
    repeat:
      recurrence !== null && recurrence !== undefined && Boolean(recurrence.frequency)
        ? picker.ruleOf(recurrence)
        : null,
  };
}

/** `copy()` — the same draft with its rule in normal form. */
function copyDraft(picker: SchedulePickerSeam, state: ScheduleDraftLike): ScheduleDraftLike {
  return { ...state, repeat: state.repeat === null ? null : picker.ruleOf(state.repeat) };
}

/**
 * Move the clock, keeping the block inside the day it now starts in.
 *
 * ⚠️ A SPAN ACROSS MIDNIGHT IS UNREPRESENTABLE — one date, one time, one
 * length — so a task moved from nine in the morning to eleven at night is
 * SHORTENED rather than wrapped. It is worth a sentence: an hour that silently
 * became forty minutes is a number the reader did not choose.
 *
 * @returns `'capped'` when the length had to give way.
 */
function setDueTime(
  picker: SchedulePickerSeam,
  next: ScheduleDraftLike,
  value: string | null
): '' | 'capped' {
  const wanted = next.duration_minutes;

  next.due_time = value;
  next.duration_minutes = picker.clampDuration(value, wanted);

  return wanted !== null && next.duration_minutes !== null && next.duration_minutes < wanted
    ? 'capped'
    : '';
}

/** `Y-m-d` off a JSON field, or nothing. */
function dayOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value.slice(0, 10) : null;
}

/**
 * Whether opening a time row should put the caret in its box — `focusTyped()`'s
 * own question, asked here because it is a platform one and Tier A cannot ask.
 *
 * ⚠️ AND NOT ON A TOUCH SCREEN. There the focus raises the keyboard, which
 * covers the list underneath — so a reader who meant to pick a row is shown a
 * way to type instead, and has to dismiss it first. A browser with no
 * `matchMedia` at all is treated as a pointer, which is the vanilla's own
 * branch order.
 */
function pointerIsFine(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;

  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

export function SchedulePickerHost(props: SchedulePickerHostProps): React.ReactElement {
  const tokens = useTokens();

  // ⚠️ `reader.region`, NEVER THE DOM — plan §5: React Tier B reads the shared
  // prop, `web/schedule/picker.ts`'s vanilla twin reads `<html data-week-start
  // data-clock>` instead, because it has no props to be handed one through.
  const region = (usePage().props as unknown as { reader?: { region?: { weekStart: number; clock: '24h' | '12h' } } })
    .reader?.region;
  const firstDay = region?.weekStart ?? 1;

  const [kit, setKit] = useState<ScheduleKit | null>(null);
  const kitRef = useRef<ScheduleKit | null>(null);
  /** The id whose task is being fetched, if any. One at a time. */
  const loading = useRef<string | null>(null);

  const [panel, setPanel] = useState<OpenPanel | null>(null);
  const [draft, setDraft] = useState<ScheduleDraftLike>(NOTHING);
  const baseline = useRef<ScheduleDraftLike>(NOTHING);
  const [refusal, setRefusal] = useState('');
  const [capped, setCapped] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The clock All Day took away, so turning it back on returns the task's own time. */
  const lastTime = useRef<string | null>(null);

  const box = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState({ top: 0, left: 0 });
  const inner = useRef<SchedulePickerHandle | null>(null);

  const saidSaved = useRef(props.onSaved);

  useEffect(() => {
    saidSaved.current = props.onSaved;
  }, [props.onSaved]);

  /**
   * The calculator, fetched on demand. `loadDrawer()` memoises its own promise,
   * so two cells pressed together fetch one chunk between them.
   */
  const kitNow = useCallback(async (): Promise<ScheduleKit | null> => {
    if (kitRef.current !== null) return kitRef.current;

    const [picker, words] = await Promise.all([loadSchedulePicker(), loadDueLabel()]);

    if (picker === undefined || words === undefined) return null;

    const built: ScheduleKit = { picker, calc: buildCalc(picker, words, firstDay) };

    kitRef.current = built;
    setKit(built);

    return built;
  }, [firstDay]);

  // ⚠️ A CHANGED `firstDay` DROPS THE CACHED CALCULATOR, RATHER THAN KEEPING
  // WHATEVER MONTH GRID THE FIRST PRESS OF THE SESSION FETCHED. `kitNow()`
  // memoises through `kitRef` so the panel opens instantly after the first
  // fetch; a `week_start` saved mid-session would otherwise stay
  // Monday-first until a hard reload, which is exactly the staleness plan §5
  // asks a Profile save to close for every other reader of `reader.region`.
  // The next press rebuilds it — `words` (`DueLabel`) is memoised by its own
  // loader, so this costs no re-fetch.
  useEffect(() => {
    kitRef.current = null;
    setKit(null);
  }, [firstDay]);

  const shut = useCallback((): void => {
    setPanel(null);
    setRefusal('');
    setCapped(false);
    lastTime.current = null;
  }, []);

  /**
   * Told, then announced — see `ScheduleSaved` and `schedule-cell.js:350-365`
   * (round 6, 2026-09-18, deleted the file; the lines are history).
   */
  const announce = useCallback((taskId: number, stored: Json | null, said: ScheduleDraftLike): void => {
    const day = stored === null ? said.due_date : dayOf(stored.due_date);

    saidSaved.current?.({
      taskId,
      dueDate: day,
      repeats: said.repeat !== null && Boolean(said.repeat.frequency),
    });

    // ⚠️ AN EVENT AS WELL AS THE CALLBACK, for whoever else on the page is
    // holding a fact DERIVED from this date — `schedule-cell.js:350-361`'s own
    // reason, and its own spelling (round 6, 2026-09-18, deleted the file; the
    // lines are history). The vanilla fires it on the row and lets it
    // bubble; there is no row element to fire it on here, and every listener
    // that exists for it is bound on `document` anyway.
    document.dispatchEvent(
      new CustomEvent('tasks:date-changed', {
        bubbles: true,
        detail: { taskId: String(taskId), dueDate: day ?? '' },
      })
    );
  }, []);

  const openFor = useCallback(
    (request: ScheduleOpenRequest): void => {
      if (loading.current !== null) return;

      loading.current = String(request.taskId);

      void (async (): Promise<void> => {
        try {
          const built = await kitNow();

          if (built === null) return;

          const answer = await taskById(request.taskId);

          if (answer.kind === 'refused') {
            flash(answer.error ?? t('load_failed'), 'danger');

            return;
          }

          const task = answer.task;

          // `open()`'s own first guard. A reader who may not edit is answered
          // by the row's chip, not by a greyed panel.
          if (task.viewer_can_edit !== true) return;

          const seeded = seedDraft(built.picker, task);
          const hasParent = Boolean(task.parent);

          baseline.current = copyDraft(built.picker, seeded);
          lastTime.current = null;
          setDraft(seeded);
          setRefusal('');
          setCapped(false);
          setPanel({
            taskId: request.taskId,
            anchor: request.anchor,
            canRepeat: request.canRepeat !== false && !hasParent,
            milestone: task.type === 'milestone',
            focusTyped: pointerIsFine(),
          });
        } finally {
          loading.current = null;
        }
      })();
    },
    [kitNow]
  );

  /**
   * The ✕ on a filled cell.
   *
   * ⚠️ IT WRITES, AND THE BLADE ONE ON THIS PAGE DID NOT. `date-field.js:216-236`
   * (round 6, 2026-09-18, deleted the file; the lines are history) emptied the
   * hidden input and fired `change` for somebody else to save —
   * `list-inline.js` on the list, `task-drawer.js` in the drawer — and Home's
   * own include (`home-task-row.blade.php:168-177`) passes no `$name`, so the
   * row carries no `[data-inline]` and nothing was listening: the cell went
   * blank and the task kept its date until the next load. A control that says
   * it cleared something and did not is worse than one that is not drawn, so
   * this commits through the same two rules the panel's own OK does.
   *
   * ⚠️ AND THE TASK IS FETCHED HERE TOO. Same reason as the panel's: the row
   * knows a day, and `schedulePayload()` decides what to send by comparing the
   * draft against what the task SAID.
   *
   * ⚠️ CLEARING A DATE CLEARS THE TIME WITH IT — `pickDay()`'s own rule, which
   * is what `TaskService` does on the way in. The LENGTH and the REMINDER
   * survive, for the same reason the server keeps them.
   */
  const clearFor = useCallback(
    (request: ScheduleClearRequest): void => {
      if (loading.current !== null) return;

      loading.current = String(request.taskId);

      void (async (): Promise<void> => {
        try {
          const built = await kitNow();

          if (built === null) return;

          const answer = await taskById(request.taskId);

          if (answer.kind === 'refused') {
            flash(answer.error ?? t('load_failed'), 'danger');

            return;
          }

          const task = answer.task;

          if (task.viewer_can_edit !== true) return;

          const was = seedDraft(built.picker, task);
          const next: ScheduleDraftLike = { ...was, due_date: null, due_time: null };
          const write = await saveSchedule(
            request.taskId,
            next,
            was,
            { schedule: built.picker.scheduleDirty(next, was), recurrence: false },
            built.picker
          );

          if (write.kind === 'refused') {
            flash(write.error ?? t('save_failed'), 'danger');

            return;
          }

          announce(request.taskId, write.stored, next);
        } finally {
          loading.current = null;
        }
      })();
    },
    [announce, kitNow]
  );

  const door = useMemo<SchedulePickerDoor>(
    () => ({ open: openFor, clear: clearFor }),
    [openFor, clearFor]
  );

  // ------------------------------------------------------------- the placement

  const place = useCallback((): void => {
    const node = box.current;
    const built = kitRef.current;

    if (node === null || built === null || panel === null) return;

    const at = panel.anchor.getBoundingClientRect();
    const size = node.getBoundingClientRect();
    const to = built.picker.panelSpot(
      { top: at.top, bottom: at.bottom, left: at.left },
      { width: size.width, height: size.height },
      { width: window.innerWidth, height: window.innerHeight }
    );

    setSpot((was) => (was.top === to.top && was.left === to.left ? was : to));
  }, [panel]);

  // ⚠️ A LAYOUT EFFECT, SO NO FRAME SHOWS THE PANEL IN THE CORNER. It has to be
  // rendered before it can be measured — that is the only way to learn how tall
  // it is — so the first position is 0,0 and this corrects it before the paint.
  useLayoutEffect(() => {
    if (panel === null) return;

    place();
  }, [panel, place]);

  const cancel = useCallback((): void => {
    const built = kitRef.current;

    if (panel === null || built === null) return;

    const back = panel.anchor;

    // ⚠️ NO NETWORK, EVER. Outside-click and Escape both land here, and a
    // dismissal that saved would make "I did not mean that" impossible to say.
    setDraft(copyDraft(built.picker, baseline.current));
    shut();
    back.focus();
  }, [panel, shut]);

  /**
   * ⚠️ IT FOLLOWS RATHER THAN CLOSING. A reader who scrolls a list with the
   * panel open is looking for the row it is about, not dismissing it — and a
   * panel that vanished on the first scroll of a trackpad would be a control
   * nobody could keep still. ⚠️ CAPTURE, because a scroll event does not
   * bubble and the box the row is in is not the document.
   */
  useEffect(() => {
    if (panel === null) return;

    const follow = (): void => {
      // A row can be redrawn under an open panel. A detached node has no
      // rectangle, so the panel would walk to the corner of the window and sit
      // there pointing at a row that no longer exists. Gone is gone.
      if (!panel.anchor.isConnected) {
        cancel();

        return;
      }

      place();
    };

    window.addEventListener('resize', follow);
    document.addEventListener('scroll', follow, true);

    return () => {
      window.removeEventListener('resize', follow);
      document.removeEventListener('scroll', follow, true);
    };
  }, [panel, place, cancel]);

  /** The press outside — see this file's own docblock on `mousedown` and capture. */
  useEffect(() => {
    if (panel === null) return;

    const away = (event: MouseEvent): void => {
      const target = event.target;

      if (!(target instanceof Node)) return;
      if (box.current !== null && box.current.contains(target)) return;
      // A press on the cell that opened it is not a press outside: without
      // this the panel would shut in the same gesture that opened it.
      if (panel.anchor.contains(target)) return;

      cancel();
    };

    document.addEventListener('mousedown', away, true);

    return () => document.removeEventListener('mousedown', away, true);
  }, [panel, cancel]);

  /**
   * The Escape stack — the custom repeat pane, then whichever list or calendar
   * is out, then the panel. Every one of those is somebody pressing Escape once
   * and expecting one thing to close.
   *
   * ⚠️ CAPTURE ON `document`. See this file's own docblock: a bubble-phase
   * listener never sees an Escape typed into one of the panel's text fields.
   */
  useEffect(() => {
    if (panel === null) return;

    const dismiss = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;

      // ⚠️ SWALLOWED, unlike the press outside: the drawer behind this binds
      // Escape on the document too, and a key spent here must not also close
      // it. Three presses can be spent inside this control before a fourth
      // reaches anything else.
      event.stopPropagation();
      event.preventDefault();

      if (inner.current?.closeInnerLayer() === true) return;

      cancel();
    };

    document.addEventListener('keydown', dismiss, true);

    return () => document.removeEventListener('keydown', dismiss, true);
  }, [panel, cancel]);

  // ----------------------------------------------------------- the draft rules

  /** The draft has moved: forget any refusal, and say whether a length gave way. */
  const changed = (next: ScheduleDraftLike, note: '' | 'capped' = ''): void => {
    setDraft(next);
    setRefusal('');
    setCapped(note === 'capped');
  };

  /** `refuse()` — the sentence only; the draft is untouched and nothing is redrawn. */
  const refuse = (message: string): void => {
    setRefusal(message);
  };

  /**
   * How long a block ending here would be — or nothing, with the reason already
   * under the buttons.
   *
   * ⚠️ IT REFUSES RATHER THAN CLAMPS. `clampDuration()` would turn an end typed
   * four minutes after the start into a five-minute block, which is the field
   * quietly disagreeing with the digits the reader can still see in it.
   *
   * ⚠️ AND THE FLOOR IS ASKED OF THE CALCULATOR, NOT RETYPED. It is
   * `TasksAgenda.MIN_MINUTES` — `DayAgenda::MIN_MINUTES` said to the browser —
   * and `clampDuration` is `Math.max(MIN_MINUTES, …)`, so clamping one minute
   * from midnight IS the floor. Writing `5` here would be a fourth copy of a
   * number §21 exists to keep at one.
   */
  const lengthForEnd = (picker: SchedulePickerSeam, state: ScheduleDraftLike, face: string): number | null => {
    const minutes = picker.durationFromEnd(state.due_time, face);

    if (minutes === null) {
      refuse(t('schedule_end_before_start'));

      return null;
    }

    if (picker.clampDuration(state.due_time, minutes) !== minutes) {
      const floor = picker.clampDuration('00:00', 1);

      refuse(t('schedule_end_too_soon', { minutes: floor ?? '' }));

      return null;
    }

    return minutes;
  };

  /**
   * One field of the custom repeat pane.
   *
   * ⚠️ CLAMPED HERE. `min`/`max` on a number input are enforced by FORM
   * validation and this panel never submits a form, so a typed 9999 would reach
   * the draft untouched and be 422'd by `RecurrenceRequest` on a press about
   * something else. Everything else — an empty box, a `Y-m-d` that is not one,
   * `Number('')` — is normalised by `ruleOf()` rather than by hand, which is
   * where `dateOf()` and `lengthOf()` live.
   */
  const customField = (picker: SchedulePickerSeam, field: ScheduleCustomField, value: string): void => {
    const seeded = { ...picker.ruleOf(draft.repeat) };

    seeded.frequency = seeded.frequency ?? 'weekly';

    if (field === 'interval') {
      const wanted = Math.min(MAX_INTERVAL, Math.max(1, Number(value) || 1));

      changed({ ...draft, repeat: picker.ruleOf({ ...seeded, interval: wanted }) });

      return;
    }

    if (field === 'mode') {
      changed({
        ...draft,
        repeat: picker.ruleOf({ ...seeded, mode: value === '' ? 'after_completion' : value }),
      });

      return;
    }

    if (field === 'ends') {
      changed({ ...draft, repeat: picker.ruleOf({ ...seeded, ends_on: value }) });

      return;
    }

    // An empty box is "no cap", which is a real answer and not a zero.
    const read = picker.ruleOf({ ...seeded, max_occurrences: value }).max_occurrences;
    const cap = read === null ? null : Math.min(MAX_OCCURRENCES, Math.max(1, read));

    changed({ ...draft, repeat: picker.ruleOf({ ...seeded, max_occurrences: cap }) });
  };

  /** OK — `commit()`, read in full before it was written. */
  const commit = (picker: SchedulePickerSeam): void => {
    if (saving || panel === null) return;

    // ⚠️ REFUSED HERE RATHER THAN AT THE SERVER. `ScheduleRequest` answers a
    // start after its due date with a 422 whose message is about a field the
    // reader did not think they were touching; a sentence under the buttons is
    // the same refusal, in time to fix it.
    if (draft.start_date !== null && draft.due_date !== null && draft.start_date > draft.due_date) {
      refuse(t('schedule_end_before_start'));

      return;
    }

    // ⚠️ ALL FOUR READ BEFORE THE PANEL SHUTS.
    const said = copyDraft(picker, draft);
    const was = copyDraft(picker, baseline.current);
    const moved = {
      schedule: picker.scheduleDirty(draft, baseline.current),
      recurrence: picker.recurrenceDirty(draft.repeat, baseline.current.repeat),
    };
    const taskId = panel.taskId;
    const back = panel.anchor;

    shut();
    back.focus();

    // ⚠️ EACH ONLY IF IT MOVED. OK over an untouched panel is how a reader
    // closes it after looking, and answering "Saved" to a request nobody made
    // is a claim about a write that did not happen.
    if (!moved.schedule && !moved.recurrence) return;

    setSaving(true);

    void saveSchedule(taskId, said, was, moved, picker).then((write) => {
      setSaving(false);

      if (write.kind === 'refused') {
        flash(write.error ?? t('save_failed'), 'danger');

        return;
      }

      announce(taskId, write.stored, said);
    });
  };

  // ------------------------------------------------------------------ the draw

  const words = useMemo<SchedulePickerWords>(
    () => ({
      noTime: t('schedule_no_time'),
      timeNotUnderstood: t('schedule_time_not_understood'),
      repeatCustom: t('repeat_custom'),
    }),
    []
  );

  let panelNode: React.ReactNode = null;

  if (panel !== null && kit !== null && typeof document !== 'undefined') {
    const { picker, calc } = kit;
    const rule = calc.ruleOf(draft.repeat);

    /**
     * ⚠️ THE ONE LINE UNDER THE BUTTONS, AND THE FIRST CLAIM ON IT WINS —
     * `paintHint()`'s own order: what the panel refused, then what it changed on
     * the reader's behalf, then what will not happen, then what needs
     * explaining.
     */
    let hint: ScheduleHint | null = null;

    if (refusal !== '') {
      hint = { text: refusal, refusal: true };
    } else if (capped) {
      hint = { text: t('schedule_duration_capped'), refusal: false };
    } else if (
      draft.start_date !== null &&
      draft.due_date !== null &&
      draft.start_date < draft.due_date &&
      draft.due_time !== null
    ) {
      hint = { text: t('schedule_times_on_due_day'), refusal: false };
    }

    panelNode = createPortal(
      <div
        ref={box}
        // ⚠️ FIXED, AND HOISTED OUT OF EVERY CARD. The row it belongs to sits
        // inside a folded card inside a stack; a popover that obeyed either
        // would be clipped by it. The z-index is the drawer's own layer, so the
        // panel sits over the page and under a real modal.
        style={{ position: 'fixed', top: spot.top, left: spot.left, zIndex: 1010 }}
        data-testid="schedule-panel-host"
      >
        <SchedulePicker
          calc={calc}
          draft={draft}
          today={props.today}
          chrome={props.chrome}
          words={words}
          glyphs={props.glyphs}
          task={{
            canRepeat: panel.canRepeat,
            milestone: panel.milestone,
          }}
          hint={hint}
          saving={saving}
          focusTypedField={panel.focusTyped}
          bodyMaxHeight={
            typeof window === 'undefined' ? undefined : Math.round(window.innerHeight * BODY_SHARE)
          }
          firstDay={firstDay}
          endsOnPicker={
            // ⚠️ A REAL DATE CONTROL, filling the slot Tier A leaves for one.
            // `@piju/ui` has no date primitive and its fallback is a `Y-m-d`
            // text field; `RecurrenceRequest` validates a date string either
            // way, so the wire is identical and the reader keeps the platform
            // picker. An empty date is how "never" is said — which no date
            // control has a way of showing, so the tooltip says it.
            <input
              type="date"
              value={rule.ends_on ?? ''}
              aria-label={props.chrome.labels.repeatEndsOn}
              title={props.chrome.labels.repeatEndsNever}
              onChange={(event) => customField(picker, 'ends', event.target.value)}
              style={{
                width: '100%',
                minHeight: 30.4,
                padding: '2.4px 6.4px',
                backgroundColor: tokens.surface,
                border: `1px solid ${tokens.line}`,
                borderRadius: 8,
                fontFamily: tokens['font-sans'],
                fontSize: '0.8rem',
                lineHeight: '1.2rem',
                color: tokens.ink,
                outline: 'none',
                boxSizing: 'border-box',
              }}
              data-testid="schedule-panel-ends"
            />
          }
          handle={inner}
          onQuickPick={(kind) => {
            const picked = picker.quickPick(kind);

            if (picked === null) return;

            const next = { ...draft, due_date: picked.due_date };
            const note = picked.due_time === null ? '' : setDueTime(picker, next, picked.due_time);

            changed(next, note);
          }}
          onPickDay={(which, ymd) => {
            const field = which === 'start' ? 'start_date' : 'due_date';
            const next = { ...draft };

            // Pick a day — or, on the day that is already picked, put it down.
            next[field] = next[field] === ymd ? null : ymd;

            // ⚠️ CLEARING A DATE CLEARS THE TIME WITH IT, IMMEDIATELY. It is
            // what TaskService does on the way in. The LENGTH survives, and so
            // does the REMINDER OFFSET: "half an hour early" is still true of
            // the task while nobody has said early relative to WHAT.
            if (field === 'due_date' && next.due_date === null) next.due_time = null;

            changed(next);
          }}
          onPickTime={(which, face) => {
            const next = { ...draft };

            if (which === 'end-time') {
              // Nothing `endSlots()` offers can fail this — that is the point of
              // the list — but two paths writing the same field by two different
              // rules is how one of them drifts.
              // Unreachable while `isStart` gates the "No time" head row, and
              // answered anyway — silently doing nothing is not a refusal.
              if (face === null) {
                next.duration_minutes = null;
                changed(next);

                return true;
              }

              const minutes = lengthForEnd(picker, draft, face);

              if (minutes === null) return false;

              next.duration_minutes = minutes;
              changed(next);

              return true;
            }

            changed(next, setDueTime(picker, next, face));

            return true;
          }}
          onTypedTime={(which, raw) => {
            const text = raw.trim();
            const next = { ...draft };

            // ⚠️ AN EMPTY BOX IS AN ANSWER. A box that will not accept being
            // emptied is a box that can only ever be changed — and on the END
            // field it clears the LENGTH, not the time: that row holds a clock
            // face standing for where a block finishes, so nothing to finish is
            // a task with no length.
            if (text === '') {
              if (which === 'end-time') {
                next.duration_minutes = null;
                changed(next);

                return true;
              }

              changed(next, setDueTime(picker, next, null));

              return true;
            }

            if (which === 'end-time') {
              // ⚠️ THE ONE FIELD WHERE MIDNIGHT-AT-THE-END IS A REAL ANSWER, so
              // it is spelled out here rather than let into parseTypedTime,
              // where it would make `24:00` a legal START as well.
              const face =
                text === '24:00' || text === '2400' ? '24:00' : picker.parseTypedTime(text);

              if (face === null) {
                refuse(t('schedule_time_not_understood'));

                return false;
              }

              const minutes = lengthForEnd(picker, draft, face);

              if (minutes === null) return false;

              next.duration_minutes = minutes;
              changed(next);

              return true;
            }

            // ⚠️ REFUSED IN PLACE, NOT CORRECTED. Turning `25:00` into `23:00`
            // is the field deciding what the reader meant.
            const picked = picker.parseTypedTime(text);

            if (picked === null) {
              refuse(t('schedule_time_not_understood'));

              return false;
            }

            changed(next, setDueTime(picker, next, picked));

            return true;
          }}
          onTyping={() => {
            // ⚠️ NOT `changed()`. That is for edits to the DRAFT, and a
            // half-typed time is not one until it is committed — routing a
            // keystroke through it would arm the dirty state on characters the
            // reader may still delete. The refusal is cleared by hand for the
            // reason `changed()` clears it: a sentence that stayed while the
            // thing it complained about was being fixed is the panel arguing
            // with somebody who has already agreed.
            setRefusal('');
          }}
          onPickRepeat={(choice) => {
            const was = picker.ruleOf(draft.repeat);
            const picked = picker.repeatRuleFor(choice, draft.due_date);

            if (picked === null) {
              changed({ ...draft, repeat: null });

              return;
            }

            // ⚠️ THE MODE AND THE END SURVIVE A CHANGE OF ROW; a cap does not.
            // "Every day until December" is still until December; "every day,
            // five times" is not a row this menu has, so picking a row is how
            // you leave it behind.
            changed({
              ...draft,
              repeat: picker.ruleOf({
                frequency: picked.frequency,
                interval: picked.interval,
                weekdays: picked.weekdays,
                mode: was.mode,
                ends_on: was.ends_on,
                max_occurrences: null,
              }),
            });
          }}
          onCustomOpen={(open) => {
            // The pane seeds a rule on the way in and never on the way out.
            if (open && draft.repeat === null) {
              changed({
                ...draft,
                repeat: picker.ruleOf(picker.repeatRuleFor('custom', draft.due_date)),
              });

              return;
            }

            changed({ ...draft });
          }}
          onToggleWeekday={(iso) => {
            const next = { ...picker.ruleOf(draft.repeat) };

            next.weekdays = picker.weekdaysToggle(next.weekdays, iso);
            next.frequency = next.frequency ?? 'weekly';

            changed({ ...draft, repeat: next });
          }}
          onCustomField={(field, value) => customField(picker, field, value)}
          onToggleAllDay={() => {
            const next = { ...draft };

            // ⚠️ THE LENGTH SURVIVES ALL DAY, and comes back with the clock. A
            // task that takes half an hour still takes half an hour on a day
            // nobody has put an hour to.
            if (next.due_time !== null) {
              lastTime.current = next.due_time;
              next.due_time = null;
              changed(next);

              return;
            }

            changed(next, setDueTime(picker, next, lastTime.current ?? FALLBACK_TIME));
          }}
          // ⚠️ CLEAR EMPTIES THE DRAFT, NOT THE TASK. Nothing reaches the
          // network until OK.
          onClear={() => changed({ ...NOTHING })}
          onOk={() => commit(picker)}
        />
      </div>,
      document.body
    );
  }

  return (
    <Door.Provider value={door}>
      {props.children}
      {panelNode}
    </Door.Provider>
  );
}
