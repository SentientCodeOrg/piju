/**
 * The Tier B host the shared schedule panel asks for.
 *
 * `SchedulePicker`'s own docblock: *"The draft, the baseline, the dirty flags,
 * the refusal and the transport all live in the Tier B host."* This is that
 * host for the desktop, read off `resources/js/web/app/schedule/SchedulePickerHost.tsx`
 * — its rules, not its thousand lines, almost all of which are popover
 * positioning and the vanilla seam, and this panel is neither: it opens inline
 * under the task's own Due row.
 *
 * ⚠️ THE DRAFT AND ITS BASELINE LIVE IN `DesktopWork`'s DRAFT MAP, NOT HERE.
 * A revision — a sync pull, or this device's own write landing — re-reads the
 * projection and momentarily unmounts every view under it, so state held in
 * this component would be thrown away mid-edit; and even mounted, a baseline
 * re-seeded from a changed `data` prop would diff the reader's half-finished
 * edit against somebody else's newer row. `WhenSheet`'s `baseline` ref answers
 * the same question on the phone. Here the map answers both halves at once:
 * it is keyed by task, it sits outside every projection, and `{@link
 * SchedulePanel}.base` is written exactly once — when the panel opens.
 *
 * ⚠️ AND THE PANEL'S OPENNESS *IS* THE DRAFT'S PRESENCE. One state, not two: a
 * second `open` flag could disagree with the draft it is meant to be showing,
 * and `DesktopWork` already closes the panel by clearing the draft the moment
 * the `task.schedule` it sent lands.
 *
 * ⚠️ NO RECURRENCE, AND NOT BECAUSE IT WAS SKIPPED. `packages/core` carries no
 * recurrence table, command or rule, so `desktopScheduleCalc` omits all five
 * repeat members and this passes `canRepeat: false`; the panel drops the row.
 * The four repeat callbacks below are unreachable and say so.
 */

import { useEffect, useMemo, useRef } from 'react';
import { View } from '@piju/ui';
import {
  SchedulePicker,
  type ScheduleDraftLike,
  type SchedulePickerHandle,
  type SchedulePickerProps,
  type ScheduleHint,
} from '@piju/ui/components/app/schedule/SchedulePicker';
import { schedulePickerChrome, schedulePickerWords, scheduleLabels } from '@piju/ui/schedule-labels';
import { addDays } from '@piju/core/when/day';
import { deviceClock } from '@piju/core/when/clock';
import { clockTime } from '@piju/core/when/format';
import { MIN_MINUTES, parseTypedTime } from '@piju/core/when/time';
import { scheduleChanges } from '@piju/core/when/draft';
import type { Drawer } from '@piju/core/view/drawer';
import type { Schedule } from '@piju/core/actions/write';
import type { DesktopCommand } from '../actions/commands';
import { ALL_DAY_HOUR, clampDuration, desktopScheduleCalc, durationFromEnd } from './scheduleCalc';
import { useRegion } from '../region';
import { Button, useWorkStyles } from './shared';
// The web's own panel glyphs — Font Awesome, which `styles.css` loads.
import { SCHEDULE_GLYPHS } from '../../../../resources/js/web/app/schedule/glyphs';

/** `picker.ts:195` — what "Tonight" means, even at seven. */
const EVENING = '18:00';

/** `SchedulePickerHost.tsx:155` — the clock All day puts back when it never had one. */
const FALLBACK_TIME = '09:00';

/**
 * The schedule panel while it is open: what the task said when it opened, what
 * it says now, and the two scraps of panel state that must outlive a revision.
 */
export interface SchedulePanel {
  /** ⚠️ WRITTEN ONCE, AT OPEN. See this file's own note on the baseline. */
  base: ScheduleDraftLike;
  draft: ScheduleDraftLike;
  /** What the panel refused, or the note it owes — `paintHint()`'s first claim. */
  hint: ScheduleHint | null;
  /** What the All day switch puts back — `picker.ts`'s own `lastTime`. */
  lastTime: string | null;
}

/**
 * The task's own schedule, as the panel's draft shape. Repeat is always absent here.
 *
 * ⚠️ `due_time` IS TRIMMED ON THE WAY IN. `Card.dueTime` is `tasks.due_time`
 * raw, and the feed promised `H:i` while sending `H:i:s` for a while — a build
 * on a desk meets whichever server it meets. `minutesOf` refuses `09:00:00`
 * outright, so an untrimmed value would draw the time correctly (`clockFace`
 * trims for display) and then hand the End time row an EMPTY list of ends.
 * Both halves come through here, so the baseline and the draft agree and no
 * change nobody made reaches the queue.
 */
export function scheduleOf(data: ScheduleData): ScheduleDraftLike {
  return {
    start_date: data.startDate,
    due_date: data.card.dueDate,
    due_time: clockTime(data.card.dueTime),
    duration_minutes: data.card.durationMinutes,
    // Never the panel's since R2: reminders are the cell beside Due.
    reminder_offset_minutes: null,
    repeat: null,
  };
}


/** All the panel reads of a task — a row (`Mine.tsx`) has no whole `Drawer`. */
export type ScheduleData = Pick<Drawer, 'card' | 'startDate' | 'reminderOffsetMinutes'>;

/** What the panel needs to open over one task, and what it writes. */
interface PanelArgs {
  data: ScheduleData;
  today: string;
  locale: string;
  busy?: boolean;
  /** Absent while nothing has been changed — the panel then reads the task as it stands. */
  panel?: SchedulePanel;
  onPanel(next: SchedulePanel | undefined): void;
  onCommand(command: DesktopCommand): void;
  /**
   * The web hook's `keep`: OK hands the draft here and writes nothing — the
   * sub-task composer's panel, for a line that has no task yet.
   */
  keep?(draft: ScheduleDraftLike): void;
}

/**
 * The shared panel's whole prop bag, for the row's popover ({@link TaskSchedule})
 * and the drawer's ({@link useTaskSchedule}) alike.
 *
 * ⚠️ A SHUT PANEL STILL ANSWERS. The drawer's popover is `TaskDetailView`'s own
 * state and opens without asking this host, so with no draft the panel reads
 * the task as it stands, and the first change writes the draft — baseline and
 * all — into `DesktopWork`'s map, where a revision cannot reach it.
 */
function useSchedulePanel({ data, today, locale, busy = false, panel: open, onPanel, onCommand, keep }: PanelArgs) {
  const said = scheduleLabels(locale);
  const region = useRegion();
  const zone = useMemo(() => deviceClock().zone, []);
  const chrome = useMemo(() => schedulePickerChrome(locale, zone, ALL_DAY_HOUR), [locale, zone]);
  const words = useMemo(() => schedulePickerWords(locale), [locale]);
  const calc = useMemo(() => desktopScheduleCalc(today, locale, region.first, region.clock), [today, locale, region.first, region.clock]);
  const inner = useRef<SchedulePickerHandle>(null);
  const target = { tenantId: data.card.tenantId, taskId: data.card.id };
  const held = scheduleOf(data);
  const panel: SchedulePanel = open ?? { base: held, draft: held, hint: null, lastTime: held.due_time };

  const draft = panel.draft;
  const changed = (next: ScheduleDraftLike, hint: ScheduleHint | null = null) =>
    onPanel({ ...panel, draft: next, hint });
  const refuse = (text: string) => onPanel({ ...panel, hint: { text, refusal: true } });

  /**
   * `setDueTime()` — writing a clock face also re-clamps the length against it,
   * and says so when the day was not long enough to keep it.
   */
  const setDueTime = (next: ScheduleDraftLike, value: string | null): ScheduleHint | null => {
    const wanted = next.duration_minutes;

    next.due_time = value;
    next.duration_minutes = clampDuration(value, wanted);

    return wanted !== null && next.duration_minutes !== null && next.duration_minutes < wanted
      ? { text: said.durationCapped, refusal: false }
      : null;
  };

  /**
   * `lengthForEnd()` — how long a block ending here would be, or nothing with
   * the reason already under the buttons. It REFUSES rather than clamps: a
   * five-minute block made out of an end typed four minutes after the start is
   * the field disagreeing with digits the reader can still see.
   */
  const lengthForEnd = (face: string): number | null => {
    const minutes = durationFromEnd(draft.due_time, face);

    if (minutes === null) {
      refuse(said.endBeforeStart);

      return null;
    }

    // The floor is READ, never retyped — the web asks its own calculator for it
    // (`clampDuration('00:00', 1)`) for the same reason.
    if (clampDuration(draft.due_time, minutes) !== minutes) {
      refuse(said.endTooSoon(MIN_MINUTES));

      return null;
    }

    return minutes;
  };

  const commit = (): boolean => {
    if (busy) return false;

    // ⚠️ REFUSED HERE RATHER THAN AT THE SERVER, which answers a start after
    // its due date with a 422 about a field the reader did not think they were
    // touching — and on this client that 422 would arrive after a sync, with
    // nothing on screen connecting it to the press.
    if (draft.start_date !== null && draft.due_date !== null && draft.start_date > draft.due_date) {
      refuse(said.endBeforeStart);

      return false;
    }

    if (keep) {
      keep(draft);
      onPanel(undefined);

      return true;
    }

    const patch: Schedule = scheduleChanges(panel.base, draft);

    // ⚠️ OK OVER AN UNTOUCHED PANEL IS HOW A READER CLOSES IT AFTER LOOKING.
    // Queueing a command nobody asked for is a claim about a write that did
    // not happen — and offline it would be a conflict waiting to be replayed.
    if (Object.keys(patch).length === 0) {
      onPanel(undefined);

      return true;
    }

    // ⚠️ THE PANEL STAYS OPEN UNTIL THE APPEND LANDS, and `DesktopWork` is what
    // shuts it — by clearing this draft when the patch it would now produce is
    // the one that was admitted. A refused write therefore leaves the edit on
    // screen instead of losing it behind a flash.
    onCommand({ ...target, type: 'task.schedule', schedule: patch });

    return true;
  };

  /**
   * ⚠️ THE ONE LINE UNDER THE BUTTONS, FIRST CLAIM WINS — `paintHint()`'s own
   * order: what the panel refused, then what it changed on the reader's
   * behalf, then what will not happen, then what needs explaining.
   */
  const hint: ScheduleHint | null = panel.hint
    ?? (draft.start_date !== null && draft.due_date !== null
        && draft.start_date < draft.due_date && draft.due_time !== null
        ? { text: said.timesOnDueDay, refusal: false }
        : null);

  const picker: Omit<SchedulePickerProps, 'testID'> = {
        calc: calc,
        draft: draft,
        today: today,
        firstDay: region.first,
        chrome: chrome,
        words: words,
        glyphs: SCHEDULE_GLYPHS,
        task: { canRepeat: false, milestone: data.card.type === 'milestone' },
        hint: hint,
        saving: busy,
        // A pointer and a keyboard: the caret in the box is the affordance here,
        // where on a phone it raises a keyboard over the list underneath.
        focusTypedField: true,
        handle: inner,
        onQuickPick: kind => {
          const next = { ...draft };
          let note: ScheduleHint | null = null;

          if (kind === 'today' || kind === 'tonight') next.due_date = today;
          else next.due_date = addDays(today, kind === 'tomorrow' ? 1 : 7);

          if (kind === 'tonight') note = setDueTime(next, EVENING);

          changed(next, note);
        },
        onPickDay: (which, ymd) => {
          const field = which === 'start' ? 'start_date' : 'due_date';
          const next = { ...draft };

          // Pick a day — or, on the day already picked, put it down.
          next[field] = next[field] === ymd ? null : ymd;

          // ⚠️ CLEARING A DATE CLEARS THE TIME WITH IT, which is what TaskService
          // does on the way in. The LENGTH survives, and so does the REMINDER
          // OFFSET: "half an hour early" is still true while nobody has said
          // early relative to WHAT.
          if (field === 'due_date' && next.due_date === null) next.due_time = null;

          changed(next);
        },
        onPickTime: (which, face) => {
          const next = { ...draft };

          if (which === 'end-time') {
            // Unreachable while `isStart` gates the "No time" head row, and
            // answered anyway — silently doing nothing is not a refusal.
            if (face === null) {
              next.duration_minutes = null;
              changed(next);

              return true;
            }

            const minutes = lengthForEnd(face);

            if (minutes === null) return false;

            next.duration_minutes = minutes;
            changed(next);

            return true;
          }

          changed(next, setDueTime(next, face));

          return true;
        },
        onTypedTime: (which, raw) => {
          const text = raw.trim();
          const next = { ...draft };

          // ⚠️ AN EMPTY BOX IS AN ANSWER — and on the END field it clears the
          // LENGTH, not the time: that row holds a clock face standing for where
          // a block finishes, so nothing to finish is a task with no length.
          if (text === '') {
            if (which === 'end-time') {
              next.duration_minutes = null;
              changed(next);

              return true;
            }

            changed(next, setDueTime(next, null));

            return true;
          }

          if (which === 'end-time') {
            // ⚠️ THE ONE FIELD WHERE MIDNIGHT-AT-THE-END IS A REAL ANSWER, spelled
            // out here rather than let into parseTypedTime, where it would make
            // `24:00` a legal START as well.
            const face = text === '24:00' || text === '2400' ? '24:00' : parseTypedTime(text);

            if (face === null) {
              refuse(words.timeNotUnderstood);

              return false;
            }

            const minutes = lengthForEnd(face);

            if (minutes === null) return false;

            next.duration_minutes = minutes;
            changed(next);

            return true;
          }

          // ⚠️ REFUSED IN PLACE, NOT CORRECTED. Turning `25:00` into `23:00` is
          // the field deciding what the reader meant.
          const picked = parseTypedTime(text);

          if (picked === null) {
            refuse(words.timeNotUnderstood);

            return false;
          }

          changed(next, setDueTime(next, picked));

          return true;
        },
        // ⚠️ NOT `changed()`. A half-typed time is not an edit to the draft until
        // it is committed; the refusal goes by hand, because a sentence that
        // stayed while the thing it complained about was being fixed is the panel
        // arguing with somebody who has already agreed.
        // ⚠️ THE REFUSAL ONLY. A note the panel owes about something else — a
        // length it shortened to fit the day — is not taken back by somebody
        // typing in the time box, which is `changed()`'s own split.
        onTyping: () => { if (panel.hint?.refusal === true) onPanel({ ...panel, hint: null }); },
        // The repeat row is absent — `canRepeat` is false and the calculator
        // carries none of the five members `ScheduleRepeat` calls.
        onPickRepeat: () => undefined,
        onCustomOpen: () => undefined,
        onToggleWeekday: () => undefined,
        onCustomField: () => undefined,
        onToggleAllDay: () => {
          const next = { ...draft };

          // ⚠️ THE LENGTH SURVIVES ALL DAY, and comes back with the clock: a task
          // that takes half an hour still takes half an hour on a day nobody has
          // put an hour to.
          if (next.due_time !== null) {
            const was = next.due_time;

            next.due_time = null;
            onPanel({ ...panel, draft: next, hint: null, lastTime: was });

            return;
          }

          changed(next, setDueTime(next, panel.lastTime ?? FALLBACK_TIME));
        },
        // ⚠️ CLEAR EMPTIES THE DRAFT, NOT THE TASK. Nothing reaches the queue
        // until OK.
        onClear: () => changed({
          start_date: null, due_date: null, due_time: null,
          duration_minutes: null, reminder_offset_minutes: null, repeat: null,
        }),
        onOk: commit,
  };

  return { picker, chrome, inner };
}

export function TaskSchedule({ data, today, locale, busy = false, bare = false, panel, onPanel, onCommand }: PanelArgs & {
  /** The panel alone, without its Due toggle — My Tasks' due cell opens it in a popover. */
  bare?: boolean;
}) {
  const styles = useWorkStyles();
  const { picker, chrome, inner } = useSchedulePanel({ data, today, locale, busy, panel, onPanel, onCommand });

  /**
   * ⚠️ ESCAPE CLOSES THE INNERMOST THING FIRST, and the handle is what says
   * whether the press was already spent — the custom pane, then whichever list
   * or calendar is out, then (this step) the panel itself. Capturing, because
   * the caret is usually inside the typed time box when somebody gives up on
   * it; `SchedulePickerHost.tsx:790-803` installs the identical listener.
   */
  const open = panel !== undefined;

  useEffect(() => {
    if (!open) return undefined;

    const dismiss = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;

      event.preventDefault();
      event.stopPropagation();

      if (!inner.current?.closeInnerLayer()) onPanel(undefined);
    };

    document.addEventListener('keydown', dismiss, true);

    return () => document.removeEventListener('keydown', dismiss, true);
    // `onPanel` is re-created on every render of the parent; the effect only
    // ever calls it, so re-subscribing on each one would be churn for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const start = () => {
    const held = scheduleOf(data);

    onPanel({ base: held, draft: { ...held }, hint: null, lastTime: held.due_time });
  };

  if (panel === undefined) {
    return <View style={styles.stack}>
      <Button label={chrome.labels.due} onPress={start}>{chrome.labels.due}: {data.card.when ?? '—'}</Button>
    </View>;
  }

  return <View style={styles.stack}>
    {!bare && <Button label={chrome.labels.due} onPress={() => onPanel(undefined)}>{chrome.labels.due}: {data.card.when ?? '—'}</Button>}
    <SchedulePicker {...picker} />
  </View>;
}

/**
 * The drawer's schedule — the web's `useTaskSchedule()` (`web/app/task/
 * TaskSchedule.ts`) answered from this device: the Due row's trigger, its ✕,
 * and the popover's props. `TaskDetailView` opens and shuts the popover
 * itself; OK shuts it, and a refused write puts the task's own schedule back
 * (the draft goes) after `DesktopWork`'s one toast — as every drawer write does.
 */
export function useTaskSchedule(args: Omit<PanelArgs, 'onCommand'> & { onCommand(command: DesktopCommand): void | Promise<boolean | void> }) {
  const { data, today, onPanel, onCommand } = args;
  const { picker } = useSchedulePanel({
    ...args,
    onCommand: command => { void Promise.resolve(onCommand(command)).then(ok => { if (ok === false) onPanel(undefined); }); },
  });
  const held = scheduleOf(data);

  return {
    trigger: { value: data.card.dueDate, said: data.card.when ?? '', overdue: data.card.dueDate !== null && data.card.dueDate < today },
    onClearDue: () => {
      const schedule = scheduleChanges(held, { ...held, due_date: null, due_time: null });

      if (Object.keys(schedule).length > 0) void onCommand({ tenantId: data.card.tenantId, taskId: data.card.id, type: 'task.schedule', schedule });
    },
    // Dismissed without OK: the draft goes, and the task says what it said.
    picker: { ...picker, onCancel: () => onPanel(undefined) },
  };
}
