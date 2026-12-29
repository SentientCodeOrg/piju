/**
 * Plan my day's free time and mid-day folds (plan §11) — the pure half, shared by the
 * web's `ClockHost.tsx`, the desktop's `PlanAgenda` and the phone's `PlanClock`.
 *
 * Busy = blocks, timed meetings and BOOKED timed tasks, for their drawn length
 * (owner, 2026-09-29): `taskIsBooked()` — open, with a duration, and no block of
 * its own that day. Frame = the reader's work window stretched to the first and
 * last busy item outside it, floored at now on today — so on a stretched day the
 * labels can sum past the head's `free`, which stays window-bound. Folds never
 * close over anything drawn, booked or not. Recomputed from the drawn blocks
 * every render, so the labels move with a drag.
 */
import { frame, gaps, taskIsBooked } from '@piju/core/when/freeTime';
import { agendaRowTops, durationLabel, quietHours, quietRuns, type AgendaBand } from '../mine/agendaCalc';
import type { MineAgendaTimedBlock } from '../mine/MineAgendaGrid';
import type { MineCalendarChipShape } from '../mine/MineCalendarChip';

/** A gap shorter than this gets no label. */
const LABEL_MINUTES = 30;

type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface PlanFreeTimeInput {
  hours: readonly AgendaBand[];
  /** The reader's work window, minutes. Absent (a past day, or not Plan): nothing is drawn or folded. */
  workWindow?: { start: number; end: number };
  blocks: readonly MineAgendaTimedBlock[];
  /** A drawn task chip's stored duration and whether it has a block of its own that day. Absent, or `undefined` for a chip: that task is not booked. */
  taskFacts?: (chip: MineCalendarChipShape) => { durationMinutes: number | null; ownBlock: boolean } | undefined;
  /** The reader's minute on today, `null` on any other day. */
  now: number | null;
  hourHeightPx: number;
  earlyOpen: boolean;
  lateOpen: boolean;
  t: Translate;
}

export interface PlanFreeTime {
  /** `hours` with each closed fold marked `'quiet'` — what the grid draws. */
  hours: AgendaBand[];
  /** `agendaRowTops()` of those hours — every pixel↔minute site passes it. */
  rows: number[] | undefined;
  free: { start: number; end: number; label: string }[];
  runs: [number, number][];
}

/**
 * `frozen`: the fold runs to keep instead of recomputing them — a live drag or
 * resize passes the runs from before it began, so the grid never re-folds
 * under the pointer; only the labels follow the drawn blocks.
 */
export function planFreeTime(input: PlanFreeTimeInput, opened: readonly [number, number][], frozen?: readonly [number, number][]): PlanFreeTime {
  const work = input.workWindow;
  const hours = quietHours(input.hours, [], []);

  if (work === undefined) return { hours, rows: undefined, free: [], runs: [] };

  const booked = input.blocks.filter(({ chip }) => {
    if (chip.taskId === null) return true;
    const facts = input.taskFacts?.(chip);
    return facts !== undefined && taskIsBooked({ done: chip.done, durationMinutes: facts.durationMinutes }, facts.ownBlock);
  });
  const busy = booked.map((block): [number, number] => [block.start, Math.min(1440, block.start + block.minutes)]);
  const [from, until] = frame(work.start, work.end, busy);
  const floor = input.now === null ? from : Math.max(from, input.now);
  const free = gaps(floor, until, busy);
  // Mid-day only: a gap ending at a busy item and starting at one — or at now, folded from the
  // hour after now on. One touching the frame's edge is the early/late folds' business, and an
  // empty day to plan must stay a grid to drop onto.
  const middle = free.flatMap(([start, end]): [number, number][] => (end === until || start === from ? [] : start !== input.now ? [[start, end]] : start + 60 < end ? [[start + 60, end]] : []));
  const runs = frozen ? [...frozen] : quietRuns(middle, hours, input.now, input.blocks.map((block): [number, number] => [block.start, block.start + block.minutes]));
  const folded = quietHours(hours, runs, opened);
  const units = { hour: input.t('duration_unit_hour'), minute: input.t('duration_unit_minute') };

  return {
    hours: folded,
    rows: agendaRowTops(folded, input.hourHeightPx, input.earlyOpen, input.lateOpen),
    free: free.filter(([start, end]) => end - start >= LABEL_MINUTES).map(([start, end]) => ({ start, end, label: input.t('plan_free_time', { time: durationLabel(end - start, units) }) })),
    runs,
  };
}
