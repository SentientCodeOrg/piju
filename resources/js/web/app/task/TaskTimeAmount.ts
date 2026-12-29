/**
 * The task page's own port of the running-clock arithmetic `task-drawer.js:
 * 8338-8420`'s own `renderTimer()`/`paintClock()`/`clockText()`/`startedOn()`
 * keep — fixer-round batch F2, defect 4, `parseTimeAmount` onward;
 * `formatTimeAmount` added batch F3b, the same defect's own missing half
 * (`format()`, never ported).
 *
 * ⚠️ `parseTimeAmount`/`formatTimeAmount` NOW DELEGATE, rather than
 * duplicate (round 2, batch B). This file used to carry its own "ported
 * verbatim" copy of `time-amount.js`'s `parse()`/`format()` — a second
 * opinion about the same grammar, alongside the vanilla file's own — and a
 * literal/token diff of the two found no divergence, which is not a reason
 * to keep both. `resources/js/web/timeAmount.ts` is now the one copy (it
 * ports the vanilla file directly and still publishes
 * `window.TasksTimeAmount`); these two names are re-exports of its `parse`/
 * `format`, kept so nothing importing them FROM HERE had to change.
 *
 * ⚠️ READ, NOT REWRITTEN — for the three that stay. The clock `clockText`
 * draws and the local-day rule `startDayOf` follows are `task-drawer.js`
 * clock arithmetic, never time-amount's own grammar; see
 * `resources/js/web/timeAmount.ts` for that half's own transliteration notes.
 *
 * ⚠️ PLAIN FUNCTIONS, NO `setInterval`, NO `Date.now()` CALLED FOR ITS OWN
 * SAKE — `RunChip.tsx`'s own rule for this exact shape of clock: "the
 * arithmetic … belongs to the Tier B HOST", never to the Tier A view that
 * only ever prints a string it is handed. `Task.tsx` (the container) owns
 * the one `setInterval` that re-asks `elapsedSeconds`/`clockText` once a
 * second; `TaskDetailView`'s own `TimeSection` draws the finished string.
 */

export { format as formatTimeAmount, parse as parseTimeAmount } from '../../timeAmount';

/**
 * What the clock face says for the reader's one run — `runPayload()`'s own
 * rule, carried forward from the moment the payload was read: a PAUSED run
 * shows `elapsed_seconds` (the time accrued, which stands still), a running
 * one that plus the time since the read. `started_at` moves on every resume,
 * so it alone cannot say how long a paused-and-resumed run has gone.
 *
 * `elapsedSeconds` absent (an older payload): the span since `startedAt`.
 */
export function runSeconds(
  run: { startedAt: string; elapsedSeconds?: number | null; paused?: boolean },
  readAtMs: number,
  nowMs: number
): number {
  if (typeof run.elapsedSeconds !== 'number') {
    const started = Date.parse(run.startedAt);

    return Number.isNaN(started) ? 0 : Math.max(0, Math.round((nowMs - started) / 1000));
  }

  return run.paused === true ? run.elapsedSeconds : run.elapsedSeconds + Math.max(0, Math.round((nowMs - readAtMs) / 1000));
}

/** `clockText()` — hours only when there are any, so "4:11" never misreads as four hours. */
export function clockText(totalSeconds: number): string {
  const whole_ = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(whole_ / 3600);
  const minutes = Math.floor((whole_ % 3600) / 60);
  const rest = whole_ % 60;
  const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

/** `startedOn()` — the LOCAL day a run began, never the UTC one `toISOString()` would name. */
export function startDayOf(startedAt: string, fallback: string): string {
  const at = new Date(startedAt);

  if (Number.isNaN(at.getTime())) return fallback;

  const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}
