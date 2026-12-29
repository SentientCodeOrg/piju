/**
 * The browser half of Plan my day's free time: the fold dwell and click on top of the pure
 * `planFreeTime()` (`@piju/ui/components/app/plan/planFreeTime`), re-exported for the two callers.
 */
import { useEffect, useRef, useState } from 'react';
import { planFreeTime, type PlanFreeTime, type PlanFreeTimeInput } from '@piju/ui/components/app/plan/planFreeTime';

export { planFreeTime, type PlanFreeTime, type PlanFreeTimeInput };

/** list-dnd's own hover dwell (`rowDrag.ts` `dwellMs: 350`): a fold opens under a drag held this long over it. */
export const PLAN_FOLD_DWELL_MS = 350;

/** A drag or resize is live on Plan: every gesture there marks `body.tasks-dragging`. */
function dragging(): boolean {
  return typeof document !== 'undefined' && document.body.classList.contains('tasks-dragging');
}

/**
 * `planFreeTime()` plus the dwell: while `body.tasks-dragging` (every drag on
 * Plan marks it — block, chip or backlog row), a pointer held over a closed
 * fold's strip for `PLAN_FOLD_DWELL_MS` opens it; so does a click on one.
 * Never on drag start: the fold runs are frozen for the whole gesture and
 * recomputed on the first render after it. Opened folds are kept as hour
 * ranges and stay open for the day on screen.
 */
export function usePlanFreeTime(scope: Element | null, day: string, input: PlanFreeTimeInput): PlanFreeTime {
  const [opened, setOpened] = useState<{ day: string; ranges: [number, number][] }>({ day, ranges: [] });
  // The runs as they stood before the gesture — read during render, like `latest` below.
  const idle = useRef<{ day: string; runs: [number, number][] } | null>(null);
  const live = dragging();
  const result = planFreeTime(input, opened.day === day ? opened.ranges : [], live && idle.current?.day === day ? idle.current.runs : undefined);
  const latest = useRef(result);

  latest.current = result;
  if (!live) idle.current = { day, runs: result.runs };

  useEffect(() => {
    if (scope === null) return undefined;

    let timer = 0;
    let pending: number | null = null;
    const open = (run: [number, number]): void => {
      setOpened((was) => ({ day, ranges: [...(was.day === day ? was.ranges : []), run] }));
    };
    const clear = (): void => {
      window.clearTimeout(timer);
      pending = null;
    };
    const move = (event: PointerEvent): void => {
      const { rows, runs, hours } = latest.current;

      const canvas = scope.querySelector('[data-mine-agenda-canvas]');

      if (canvas === null || rows === undefined || !dragging()) {
        clear();
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const y = event.clientY - rect.top;
      const inside = event.clientX >= rect.left && event.clientX <= rect.right;
      const run = inside ? runs.find(([from]) => hours[from] === 'quiet' && y >= rows[from] && y < rows[from + 1]) : undefined;
      const start = run === undefined ? null : run[0] * 60;

      if (start === pending) return;
      clear();
      if (run === undefined || start === null) return;
      pending = start;
      timer = window.setTimeout(() => {
        pending = null;
        // A drag released or cancelled inside the dwell opens nothing.
        if (dragging()) open(run);
      }, PLAN_FOLD_DWELL_MS);
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') clear();
    };
    // A click on a closed strip opens its fold — never the composer at a hidden minute (`agendaGridPress` skips it).
    const click = (event: Event): void => {
      const strip = event.target instanceof Element ? event.target.closest('[data-mine-agenda-quiet]') : null;
      const run = strip === null ? undefined : latest.current.runs.find(([from]) => from * 60 === Number(strip.getAttribute('data-mine-agenda-quiet')));

      if (run !== undefined) open(run);
    };

    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', clear, true);
    document.addEventListener('pointercancel', clear, true);
    document.addEventListener('keydown', key, true);
    scope.addEventListener('click', click);

    return () => {
      clear();
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', clear, true);
      document.removeEventListener('pointercancel', clear, true);
      document.removeEventListener('keydown', key, true);
      scope.removeEventListener('click', click);
    };
  }, [scope, day]);

  return result;
}
