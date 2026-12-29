/**
 * Free time on one day — the TS port of `PlannerWeek::merged()`/`freeGaps()`, DB-free so the web
 * bundle can draw Plan's free-time labels without pulling the store. Spans are [start, end) minutes.
 */
export function merged(spans: [number, number][]): [number, number][] {
  const result: [number, number][] = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else result.push([start, end]);
  }
  return result;
}

/** The free stretches of [from, until) that no span covers. */
export function gaps(from: number, until: number, spans: [number, number][]): [number, number][] {
  const free: [number, number][] = [];
  let cursor = from;
  for (const [start, end] of merged(spans)) {
    if (end <= cursor) continue;
    if (start >= until) break;
    if (start > cursor) free.push([cursor, Math.min(start, until)]);
    cursor = Math.max(cursor, end);
    if (cursor >= until) return free;
  }
  if (cursor < until) free.push([cursor, until]);
  return free;
}

/** [from, until) stretched to the first and last span outside it — a day's frame ends with its last busy item. */
export function frame(from: number, until: number, spans: [number, number][]): [number, number] {
  return spans.reduce<[number, number]>(([start, end], [spanStart, spanEnd]) => [Math.min(start, spanStart), Math.max(end, spanEnd)], [from, until]);
}

/**
 * Plan's booked-time rule (owner, 2026-09-29) — `PlannerWeek::bookedTasks()`'s twin, and the one TS
 * copy: a timed task is booked only while open and with a duration (a bare due time is a deadline),
 * and a task with a block of its own that day is booked by the block alone.
 */
export function taskIsBooked(task: { done: boolean; durationMinutes: number | null | undefined }, ownBlock: boolean): boolean {
  return !task.done && (task.durationMinutes ?? 0) > 0 && !ownBlock;
}

/** A booked task's drawn stretch — `DayAgenda::lengthOf()`: at least five minutes, clipped at midnight. */
export function bookedSpan(start: number, durationMinutes: number): [number, number] {
  return [start, start + Math.max(5, Math.min(durationMinutes, 1440 - start))];
}
