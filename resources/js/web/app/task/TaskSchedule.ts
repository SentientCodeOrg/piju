/**
 * The task page's own schedule section — Tier B, batch 10d.
 *
 * ⚠️ TaskDetailView.tsx RENDERS `<SchedulePicker>` INLINE, ITSELF, NOT THROUGH
 * `SchedulePickerHost`'s door. Every other crossed screen that shows a date —
 * Home's rows, through `DateCellHost`/`SchedulePickerHost` — reaches the ONE
 * shared floating panel through `useSchedulePicker()`; this page's own popover
 * is drawn directly inside `TaskDetailView`'s own JSX (`openPopover ===
 * 'schedule' && <SchedulePicker {...props.schedule.picker} />`), which the
 * frozen view owns and this batch may not edit. So the container supplies the
 * FULL `SchedulePickerProps` itself — draft, calculator, chrome, every
 * callback — the same shape `SchedulePickerHost.tsx` builds for a single open
 * panel, minus the parts that exist only to place a FLOATING panel over a
 * dozen rows (the anchor, the portal, the placement maths, the Escape/outside-
 * press stack): there is one panel on this page and `TaskDetailView` already
 * decides when it is open.
 *
 * ⚠️ `seedDraft`/`copyDraft`/`setDueTime`/`pointerIsFine` ARE
 * COPIED FROM `SchedulePickerHost.tsx`, NOT IMPORTED — that file exports only
 * `buildCalc` and `useSchedulePicker`/`SchedulePickerHost` themselves; the rest
 * are module-private helpers a few lines each. `buildCalc` IS reused wholesale
 * (imported), so the calculator itself is never a second implementation — only
 * these four small adapters are, and each is copied verbatim rather than
 * re-derived, for the reason §21 of `<SCRATCH>/home-props-contract-rev2.md`
 * gives: two of these existing already (the vanilla `web/schedule/picker.ts` and
 * this file's own sibling) is the bargain the product has already struck, and
 * a third small copy of four short functions is cheaper than teaching the
 * host file to export its own internals for a caller it was not written for.
 *
 * ⚠️ NO CLIENT-SIDE REFUSAL HINT. `SchedulePickerHost`'s own `hint` catches an
 * end before a start, a reminder already past, a length shortened to fit the
 * day — all BEFORE the network. This hook always answers `hint: null` and
 * leaves the server as the one place a bad combination is refused (a 422,
 * surfaced through `flash()`) — a deliberate simplification given this
 * batch's scope, reported rather than silently matched.
 *
 * ⚠️ EAGER ON MOUNT, NOT ON FIRST PRESS — unlike `SchedulePickerHost`, which
 * defers to the first date cell pressed because most visits to Home touch
 * none of its dozen rows. A task's own page has exactly one reason to be
 * open: working on that task, schedule included — the same bet `Focus.tsx`
 * and `Files.tsx` already make for `web/cheer/`/`filePreview` in their own
 * unconditional mount effects. Until the drawer's ecosystem resolves, a
 * `DUMMY_CALC` satisfies `SchedulePickerProps.calc`'s type with inert answers,
 * so a popover opened in the instant before it settles draws empty grids
 * rather than throwing.
 */

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { usePage } from '@inertiajs/react';

import type {
  RepeatRuleLike,
  ScheduleCalc,
  ScheduleDraftLike,
  ScheduleHint,
  SchedulePickerChrome,
  SchedulePickerGlyphs,
  SchedulePickerProps,
  SchedulePickerTask,
  SchedulePickerWords,
} from '../../../ui/app/schedule/SchedulePicker';
import type { ScheduleCustomField } from '../../../ui/app/schedule/ScheduleRepeat';
import { buildCalc } from '../schedule/SchedulePickerHost';
import { loadDueLabel, loadSchedulePicker } from '../schedule/load';
import { saveSchedule } from '../schedule/post';
import { flash, type SchedulePicker as SchedulePickerSeam } from '../../seams';
import { useTokens } from '../../../ui/tokens';
import { t } from '../../t';
import type { Json } from '../../write';

/**
 * ⚠️ THE SAME 0.6 `SchedulePickerHost.tsx` USES, AND IT IS NOT DECORATION.
 * `SchedulePicker`'s own `BODY_HEIGHT` fallback is a flat 360px, which on an
 * ordinary 900px window put the Time, Reminder and Repeat rows BELOW a scroll
 * inside a panel with 400px of room to spare — the vanilla's own popover
 * (`schedule-picker.blade.php`) grows to what it needs and drew all three.
 * Measured in a browser on 2026-09-08: React 458px tall against the vanilla's
 * 530px, on the same task, in the same window.
 */
const BODY_SHARE = 0.6;

const NOTHING: ScheduleDraftLike = {
  start_date: null,
  due_date: null,
  due_time: null,
  duration_minutes: null,
  reminder_offset_minutes: null,
  repeat: null,
};

/** `RecurrenceRule::MAX_INTERVAL`, said to the browser — copied from `SchedulePickerHost.tsx`. */
const MAX_INTERVAL = 365;
/** The recurrence endpoint's own `max:999` — copied from `SchedulePickerHost.tsx`. */
const MAX_OCCURRENCES = 999;
/** What All Day puts back when the task never had a clock — `toggleAllDay()`'s own. */
const FALLBACK_TIME = '09:00';

const DUMMY_CALC: ScheduleCalc = {
  monthGrid: () => [],
  focusCell: () => null,
  monthAround: () => ({ year: new Date().getFullYear(), month: new Date().getMonth() + 1 }),
  stepMonth: (year, month) => ({ year, month }),
  shiftYmd: () => null,
  isoWeekdayOf: () => null,
  monthName: () => '',
  weekdayName: () => '',
  dateWord: (value) => value ?? '',
  timeSlots: () => [],
  endSlots: () => [],
  narrow: () => [],
  clockFace: (face) => face ?? '',
  endFromDuration: () => null,
  repeatChoiceOf: () => 'none',
  repeatRuleFor: () => null,
  repeatLabel: () => '',
  ruleOf: (rule) => ({
    frequency: rule?.frequency ?? null,
    interval: Number(rule?.interval) || 1,
    weekdays: typeof rule?.weekdays === 'string' ? rule.weekdays : '',
    mode: rule?.mode ?? 'on_schedule',
    ends_on: rule?.ends_on ?? null,
    max_occurrences: rule?.max_occurrences === undefined ? null : Number(rule.max_occurrences) || null,
  }),
  weekdayList: () => [],
  reminderPast: () => false,
  REMINDER_OFFSETS: [],
  START_MINUTES: 0,
};

/** `render()`'s own six lines, copied — see this file's own docblock. */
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

/** Move the clock, keeping the block inside the day it now starts in. @returns `'capped'` when the length gave way. */
function setDueTime(picker: SchedulePickerSeam, next: ScheduleDraftLike, value: string | null): '' | 'capped' {
  const wanted = next.duration_minutes;

  next.due_time = value;
  next.duration_minutes = picker.clampDuration(value, wanted);

  return wanted !== null && next.duration_minutes !== null && next.duration_minutes < wanted ? 'capped' : '';
}

function pointerIsFine(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;

  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

const WORDS: SchedulePickerWords = {
  noTime: t('schedule_no_time'),
  timeNotUnderstood: t('schedule_time_not_understood'),
  repeatCustom: t('repeat_custom'),
};

export interface UseTaskScheduleResult {
  /** `task.due_date`, `said` (a full chip summary once the calculator has loaded) and whether it reads late. */
  trigger: { value: string | null; said: string; overdue: boolean };
  onClearDue: () => void;
  picker: Omit<SchedulePickerProps, 'testID'>;
}

/**
 * @param task The raw task, as `detailPayload()` sends it — the five schedule
 *        columns, `recurrence`, `parent`, `type` and `completed_at`.
 * @param chrome `HomeScreen::schedule()`'s twin — `TaskController::page()`'s
 *        own `schedule` prop.
 * @param glyphs The page's own icon set — see `Task.tsx`.
 * @param today The server's day (`Y-m-d`), never the browser's.
 * @param onSaved Called after a commit lands, so the container can re-ask
 *        Inertia for the fresh task. Never called on the `keep` path below —
 *        nothing was written, so there is nothing to re-ask for.
 * @param keep ⚠️ THE PANEL WITHOUT A TASK BEHIND IT. Supplied, OK hands the
 *        finished draft to the caller and writes NOTHING; absent (every caller
 *        but the sub-task composer), OK posts it, which is what this hook has
 *        always done. The composer's line has no task yet — the five schedule
 *        columns ride along on the create instead (`TaskRequest::baseRules()`
 *        accepts all five) — and the alternative was a second, cut-down panel
 *        drawn beside the real one, which is how two controls that must agree
 *        come to disagree. `task-drawer.js:13976-13981`'s own rule for the
 *        composer's date and assignee holds for the rest of the draft too: it
 *        is spent on submit, never left behind for the next sub-task.
 */
export function useTaskSchedule(
  task: {
    id: number;
    start_date: string | null;
    due_date: string | null;
    due_time: string | null;
    duration_minutes: number | null;
    reminder_offset_minutes?: number | null;
    recurrence: RepeatRuleLike | null;
    parent: unknown;
    type?: string;
    /**
     * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 2. `task-drawer.js:14048`'s own
     * `renderSchedule()`: `picker.render(task, { canRepeat: !!task.
     * viewer_can_edit && !task.parent })`. This hook's own `canRepeat` below
     * used to test `!hasParent` alone — a schedule with NO permission gate
     * at all, since `TaskDetailView` draws the popover unconditionally
     * regardless of the flag this hook computes. Required, not optional:
     * every caller already has this on the wire (`task.viewer_can_edit`).
     */
    viewer_can_edit: boolean;
  },
  chrome: SchedulePickerChrome,
  glyphs: SchedulePickerGlyphs,
  today: string,
  onSaved: () => void,
  keep?: (draft: ScheduleDraftLike) => void
): UseTaskScheduleResult {
  const tokens = useTokens();
  // ⚠️ `reader.region`, NEVER THE DOM — plan §5, the same read
  // `SchedulePickerHost.tsx` makes for the ONE shared floating panel; this
  // page's own inline popover (see this file's own top docblock) needs the
  // same `firstDay` so its calendar grid and its repeat weekday discs start
  // on the reader's own day rather than defaulting to Monday.
  const region = (usePage().props as unknown as { reader?: { region?: { weekStart: number; clock: '24h' | '12h' } } })
    .reader?.region;
  const firstDay = region?.weekStart ?? 1;
  const [kit, setKit] = useState<{ picker: SchedulePickerSeam; calc: ScheduleCalc } | null>(null);
  const kitRef = useRef<typeof kit>(null);

  useEffect(() => {
    let cancelled = false;

    void (async (): Promise<void> => {
      const [picker, words] = await Promise.all([loadSchedulePicker(), loadDueLabel()]);

      if (cancelled || picker === undefined || words === undefined) return;

      const built = { picker, calc: buildCalc(picker, words, firstDay) };

      kitRef.current = built;
      setKit(built);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstDay]);

  const seeded = useMemo(
    () => (kit === null ? NOTHING : seedDraft(kit.picker, task as unknown as Json)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      kit,
      task.start_date,
      task.due_date,
      task.due_time,
      task.duration_minutes,
      task.reminder_offset_minutes,
      task.recurrence,
    ]
  );

  const [draft, setDraft] = useState<ScheduleDraftLike>(seeded);
  const [seededFrom, setSeededFrom] = useState(seeded);
  const baseline = useRef<ScheduleDraftLike>(seeded);
  const [refusal, setRefusal] = useState('');
  const [capped, setCapped] = useState(false);
  const [saving, setSaving] = useState(false);
  const lastTime = useRef<string | null>(null);

  // Re-seed whenever the server's own idea of this task's schedule changes —
  // after this hook's own commit lands and the container re-asks Inertia, or
  // after some OTHER control on the page (the section picker, a bulk act)
  // changes it. Not an effect: doing it in render is what keeps a stale first
  // frame from ever painting, the same shape `Home.tsx`'s own mirrored state
  // uses for `layout`/`links`.
  if (seededFrom !== seeded) {
    setSeededFrom(seeded);
    setDraft(seeded);
    baseline.current = seeded;
    setRefusal('');
    setCapped(false);
  }

  const changed = (next: ScheduleDraftLike, note: '' | 'capped' = ''): void => {
    setDraft(next);
    setRefusal('');
    setCapped(note === 'capped');
  };

  const customField = (picker: SchedulePickerSeam, field: ScheduleCustomField, value: string): void => {
    const base = { ...picker.ruleOf(draft.repeat) };

    base.frequency = base.frequency ?? 'weekly';

    if (field === 'interval') {
      const wanted = Math.min(MAX_INTERVAL, Math.max(1, Number(value) || 1));

      changed({ ...draft, repeat: picker.ruleOf({ ...base, interval: wanted }) });

      return;
    }

    if (field === 'mode') {
      changed({ ...draft, repeat: picker.ruleOf({ ...base, mode: value === '' ? 'after_completion' : value }) });

      return;
    }

    if (field === 'ends') {
      changed({ ...draft, repeat: picker.ruleOf({ ...base, ends_on: value }) });

      return;
    }

    const read = picker.ruleOf({ ...base, max_occurrences: value }).max_occurrences;
    const cap = read === null ? null : Math.min(MAX_OCCURRENCES, Math.max(1, read));

    changed({ ...draft, repeat: picker.ruleOf({ ...base, max_occurrences: cap }) });
  };

  /**
   * Put the panel's own leftovers away — vanilla's `close()`
   * (`web/schedule/picker.ts:2087-2116`) clears exactly these three, and it is the
   * one door every dismissal and every commit goes through there. Here the
   * panel is unmounted by Tier A, which cannot reach this state, so the two
   * calls that END a visit (a committed OK and a cancel) clear it themselves.
   *
   * ⚠️ `lastTime` GOES WITH THEM, and `:2101-2106` says why: it exists so that
   * toggling All Day off and on inside ONE visit returns the time the task
   * had; kept across visits it would put back a time from a session the reader
   * has forgotten, on a task whose date may have moved since.
   */
  const forget = (): void => {
    setRefusal('');
    setCapped(false);
    lastTime.current = null;
  };

  /**
   * @returns Whether the panel may now be shut — see `SchedulePickerProps.
   *          onOk`. `false` means a refusal is on screen INSIDE the panel
   *          (`SchedulePicker.tsx:994-1000` draws `hint` right above OK), and
   *          shutting would be the reader's edit discarded with the sentence
   *          that explained why never painted.
   */
  const commit = (picker: SchedulePickerSeam): boolean => {
    // ⚠️ THE TWO GUARDS ARE VANILLA'S OWN, IN VANILLA'S OWN ORDER —
    // `web/schedule/picker.ts:2466-2468` and `:2470-2474`, both of them BEFORE
    // `close()` at `:2490`.
    if (saving) return false;

    if (draft.start_date !== null && draft.due_date !== null && draft.start_date > draft.due_date) {
      setRefusal(t('schedule_end_before_start'));

      return false;
    }

    // ⚠️ THE DRAFT-ONLY ARM — see `keep`'s own docblock in this function's
    // signature. It is placed AFTER both guards on purpose: a caller holding a
    // draft is not exempt from the one rule the panel enforces itself, and a
    // start after its due date must refuse there exactly as it does for a
    // saved task. Everything below this line is about the WRITE — the
    // dirty-check that decides whether one is worth making, and the request —
    // and there is no task to write to on this path.
    if (keep !== undefined) {
      forget();
      keep(draft);

      return true;
    }

    const said = copyDraft(picker, draft);
    const was = copyDraft(picker, baseline.current);
    const moved = {
      schedule: picker.scheduleDirty(draft, baseline.current),
      recurrence: picker.recurrenceDirty(draft.repeat, baseline.current.repeat),
    };

    // ⚠️ `true`, NOT `false` — THE ONE GUARD VANILLA DOES NOT HAVE IN FRONT OF
    // `close()`. It computes `moved` and closes regardless; the panel goes away
    // on an OK over an untouched draft there, so it must here. Nothing is
    // written either way.
    if (!moved.schedule && !moved.recurrence) {
      forget();

      return true;
    }

    setSaving(true);
    forget();

    void saveSchedule(task.id, said, was, moved, picker).then((write) => {
      setSaving(false);

      if (write.kind === 'refused') {
        flash(write.error ?? t('save_failed'), 'danger');

        return;
      }

      onSaved();
    });

    return true;
  };

  const calc = kit?.calc ?? DUMMY_CALC;
  const hasParent = task.parent !== null && task.parent !== undefined;

  const said = kit === null ? (draft.due_date ?? '') : kit.picker.chipSummary(draft, new Date(`${today}T00:00:00`));

  let hint: ScheduleHint | null = null;

  if (refusal !== '') {
    hint = { text: refusal, refusal: true };
  } else if (capped) {
    hint = { text: t('schedule_duration_capped'), refusal: false };
  }

  const scheduleTask: SchedulePickerTask = {
    // ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 2. `!hasParent` alone offered the
    // repeat row to a viewer with no edit right at all — see this
    // parameter's own docblock above.
    canRepeat: task.viewer_can_edit && !hasParent,
    milestone: task.type === 'milestone',
  };

  return {
    trigger: {
      value: draft.due_date,
      said,
      overdue: draft.due_date !== null && draft.due_date < today,
    },
    // ⚠️ IT WRITES, LIKE `SchedulePickerHost`'s own `clearFor()` — the ✕ next
    // to the trigger is not the same control as the popover's own "Clear"
    // (`picker.onClear`, which only empties the DRAFT until OK is pressed).
    // This one commits at once, the same two rules the panel's own OK does.
    onClearDue: () => {
      if (kit === null || saving) return;

      const next: ScheduleDraftLike = { ...draft, due_date: null, due_time: null };
      const moved = { schedule: kit.picker.scheduleDirty(next, baseline.current), recurrence: false };

      setSaving(true);

      void saveSchedule(task.id, next, baseline.current, moved, kit.picker).then((write) => {
        setSaving(false);

        if (write.kind === 'refused') {
          flash(write.error ?? t('save_failed'), 'danger');

          return;
        }

        onSaved();
      });
    },
    picker: {
      calc,
      draft,
      today,
      chrome,
      words: WORDS,
      glyphs,
      task: scheduleTask,
      hint,
      saving,
      focusTypedField: pointerIsFine(),
      firstDay,
      // ⚠️ THE PANEL SIZES ITSELF TO THE WINDOW, as it does on Home — see
      // `BODY_SHARE`'s own note above for what the flat 360px fallback did.
      bodyMaxHeight:
        typeof window === 'undefined' ? undefined : Math.round(window.innerHeight * BODY_SHARE),
      // ⚠️ A REAL DATE CONTROL, filling the slot Tier A leaves for one —
      // `ScheduleRepeat.tsx`'s own `endsOnPicker`, copied from
      // `SchedulePickerHost.tsx:979-1007`. `@piju/ui` has no date primitive
      // and its fallback is a bare `Y-m-d` TEXT field, so until now this
      // page's "Until" asked the reader to type a date by hand while the
      // vanilla (`schedule-picker.blade.php:261`, `type="date"`) and every
      // other React screen handed them the platform picker.
      // ⚠️ `createElement`, NOT JSX — this file is `.ts`, and renaming it to
      // `.tsx` would move a module three Vite entries name.
      // An empty date is how "never" is said, which no date control has a way
      // of showing, so the tooltip says it.
      endsOnPicker: createElement('input', {
        type: 'date',
        value: kit === null ? '' : (kit.picker.ruleOf(draft.repeat).ends_on ?? ''),
        'aria-label': chrome.labels.repeatEndsOn,
        title: chrome.labels.repeatEndsNever,
        onChange: (event: { target: { value: string } }) => {
          if (kit === null) return;

          customField(kit.picker, 'ends', event.target.value);
        },
        style: {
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
        },
        'data-testid': 'task-detail-schedule-picker-ends-date',
      }),
      onQuickPick: (kind) => {
        if (kit === null) return;

        const picked = kit.picker.quickPick(kind);

        if (picked === null) return;

        const next = { ...draft, due_date: picked.due_date };
        const note = picked.due_time === null ? '' : setDueTime(kit.picker, next, picked.due_time);

        changed(next, note);
      },
      onPickDay: (which, ymd) => {
        const field = which === 'start' ? 'start_date' : 'due_date';
        const next = { ...draft };

        next[field] = next[field] === ymd ? null : ymd;

        if (field === 'due_date' && next.due_date === null) next.due_time = null;

        changed(next);
      },
      onPickTime: (which, face) => {
        if (kit === null) return true;

        const { picker } = kit;
        const next = { ...draft };

        if (which === 'end-time') {
          if (face === null) {
            next.duration_minutes = null;
            changed(next);

            return true;
          }

          const minutes = picker.durationFromEnd(draft.due_time, face);

          if (minutes === null) {
            setRefusal(t('schedule_end_before_start'));

            return false;
          }

          next.duration_minutes = minutes;
          changed(next);

          return true;
        }

        changed(next, setDueTime(picker, next, face));

        return true;
      },
      onTypedTime: (which, raw) => {
        if (kit === null) return true;

        const { picker } = kit;
        const text = raw.trim();
        const next = { ...draft };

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
          const face = text === '24:00' || text === '2400' ? '24:00' : picker.parseTypedTime(text);

          if (face === null) {
            setRefusal(t('schedule_time_not_understood'));

            return false;
          }

          const minutes = picker.durationFromEnd(draft.due_time, face);

          if (minutes === null) {
            setRefusal(t('schedule_end_before_start'));

            return false;
          }

          next.duration_minutes = minutes;
          changed(next);

          return true;
        }

        const picked = picker.parseTypedTime(text);

        if (picked === null) {
          setRefusal(t('schedule_time_not_understood'));

          return false;
        }

        changed(next, setDueTime(picker, next, picked));

        return true;
      },
      onTyping: () => setRefusal(''),
      onPickRepeat: (choice) => {
        if (kit === null) return;

        const { picker } = kit;
        const was = picker.ruleOf(draft.repeat);
        const picked = picker.repeatRuleFor(choice, draft.due_date);

        if (picked === null) {
          changed({ ...draft, repeat: null });

          return;
        }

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
      },
      onCustomOpen: (open) => {
        if (kit === null) return;

        if (open && draft.repeat === null) {
          changed({ ...draft, repeat: kit.picker.ruleOf(kit.picker.repeatRuleFor('custom', draft.due_date)) });

          return;
        }

        changed({ ...draft });
      },
      onToggleWeekday: (iso) => {
        if (kit === null) return;

        const next = { ...kit.picker.ruleOf(draft.repeat) };

        next.weekdays = kit.picker.weekdaysToggle(next.weekdays, iso);
        next.frequency = next.frequency ?? 'weekly';

        changed({ ...draft, repeat: next });
      },
      onCustomField: (field, value) => {
        if (kit === null) return;

        customField(kit.picker, field, value);
      },
      onToggleAllDay: () => {
        if (kit === null) return;

        const next = { ...draft };

        if (next.due_time !== null) {
          lastTime.current = next.due_time;
          next.due_time = null;
          changed(next);

          return;
        }

        changed(next, setDueTime(kit.picker, next, lastTime.current ?? FALLBACK_TIME));
      },
      onClear: () => changed({ ...NOTHING }),
      /**
       * ⚠️ `false` WITH NO KIT, so the panel stays put. Nothing was committed —
       * the draft is still `NOTHING` until the modules land — and a panel that
       * shut on a press it did nothing with would be the same lie as one that
       * shuts on a refusal. The window is the drawer bundle's own load, and
       * the panel draws empty grids throughout it.
       */
      onOk: () => (kit === null ? false : commit(kit.picker)),
      /**
       * Vanilla's `cancel()` (`web/schedule/picker.ts:2291-2320`), minus the two
       * halves that are not this tier's: `close()` is Tier A's `openPopover`,
       * and `paintChip()`/`focus()` are a re-render and the container's own
       * Escape handling. What is left is the line that matters — *"draft =
       * copy(baseline)"* — and `forget()`, which is what its `close()` does to
       * the refusal, the capped note and the remembered clock.
       *
       * ⚠️ NO NETWORK, EVER — that function's own warning, quoted in
       * `SchedulePickerProps.onCancel`.
       *
       * ⚠️ `baseline.current`, NOT `seeded`. They are the same object on every
       * ordinary visit (the render-time re-seed above writes both), and the
       * baseline is the one vanilla names: it is what the panel was OPENED
       * against, which after a commit is still the last thing the SERVER
       * agreed to.
       */
      onCancel: () => {
        setDraft(baseline.current);
        forget();
      },
    },
  };
}
