/**
 * Setting time aside on `/plan`'s clock — the one place this page's React
 * half writes a block.
 *
 * Ported from `planner.js:1538`'s own `create()`, which is the function
 * EVERY write on the vanilla page ends in (the drag, the empty-hour
 * composer, "Plan the next slot") — and from the tail of `plan-at.js`'s own
 * submit, which posts the identical body to the identical endpoint. This
 * file is that shared tail, extracted so the two React callers
 * (`PlanAtHost.tsx` and `usePlanRowMenuSeams.ts`) cannot drift: they had two
 * copies of the token rule and would have had two copies of the in-flight
 * guard.
 *
 * ⚠️ ONE TOKEN MAP AND ONE IN-FLIGHT SET FOR BOTH CALLERS, WHICH VANILLA DID
 * NOT HAVE. `planner.js` and `plan-at.js` each kept their own, because they
 * were separate scripts; the consequence was that booking the same task at
 * the same minute through the keyboard window and then through the menu sent
 * two different `client_token`s and the server made two blocks. Sharing the
 * map here is a fix, not a port — disclosed rather than silent.
 *
 * ⚠️ IT DRAWS NOTHING. `ClockHost.tsx` owns the chip, `PlanBacklogRow.tsx`
 * owns the row's counters and `Plan.tsx` owns the head's figures; this file
 * announces the write as `tasks:block-created` and stops, the cross-container
 * contract `ClockHost.tsx`'s own listener already reads (batch 13d).
 */

import { clampLength } from '../../../ui/app/mine/agendaCalc';
import { mineAgendaBlockPlacement } from '../mine/useMineAgendaCompose';
import { post, type Json } from '../../write';

export interface PlanBookRequest {
  taskId: number;
  /** `Y-m-d`, the day the clock on screen is drawing — never built from a `Date` here. */
  day: string;
  /** Minutes from midnight. */
  start: number;
  /** How long, BEFORE the day's own clamp — `create()`'s own `wanted`. */
  wanted: number;
}

export type PlanBookResult =
  /** `start`/`minutes` are where the SERVER says the block is, which on a replay is not what was asked. */
  | { kind: 'ok'; blockId: number; start: number; minutes: number }
  /** The same `(task, minute)` is already on the wire — the caller says nothing and draws nothing. */
  | { kind: 'flying' }
  /**
   * The offline outbox took it — `write.ts`'s own `queued`, checked BEFORE
   * `refused` below so the two are never conflated. Batch B's own fix,
   * disclosed: this variant did not exist until 13c's clock needed it (routed
   * here per its own finding), and `post()`'s `queued` answer used to fall
   * into `refused` with `error: null` — a caller drew a red "Could not save"
   * over a write the outbox had actually accepted. No `blockId` to draw a
   * chip with yet; the caller says nothing and draws nothing, same as `flying`.
   */
  | { kind: 'queued' }
  | { kind: 'refused'; error: string | null };

/** `taskId@start` → the idempotency token that attempt was first sent with. */
const tokens = new Map<string, string>();
/** `taskId@start` keys with a request in flight — `create()`'s own `flying`. */
const flying = new Set<string>();

function newToken(): string {
  if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }

  return 'plan-at-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 12);
}

/**
 * The attempt's idempotency key — `plan-at.js`'s `tokenFor()` and
 * `planner.js`'s, which are the same rule said twice: a retry of the SAME
 * attempt (the same task at the same minute, pressed twice) must carry the
 * same token so the server answers with the one block it made; a different
 * minute is a different attempt and gets a fresh one.
 */
export function planBookToken(key: string): string {
  const held = tokens.get(key);

  if (held !== undefined) {
    return held;
  }

  const made = newToken();
  tokens.set(key, made);

  return made;
}

/** `H:i` from minutes-from-midnight — the shape `/blocks` takes. */
function clockOf(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return String(hours).padStart(2, '0') + ':' + String(rest).padStart(2, '0');
}

/**
 * Write one block, and announce it.
 *
 * ⚠️ THE ANSWER IS THE SERVER'S PLACEMENT, NOT THE ASK —
 * `mineAgendaBlockPlacement()`'s own rule, which is `agenda.js:508`'s
 * `blockPlacement()`: a retried request is answered with the FIRST attempt's
 * block, at THAT minute and length, and drawing the ask would put a chip
 * where no block is.
 */
export function bookBlock(request: PlanBookRequest): Promise<PlanBookResult> {
  const { taskId, day } = request;
  const minutes = clampLength(request.wanted, request.start);
  const key = `${taskId}@${request.start}`;

  if (flying.has(key)) {
    return Promise.resolve({ kind: 'flying' });
  }

  flying.add(key);

  return post('/blocks', {
    task_id: taskId,
    block_date: day,
    start_time: clockOf(request.start),
    duration_minutes: minutes,
    client_token: planBookToken(key),
  })
    .then((answer): PlanBookResult => {
      flying.delete(key);

      if (answer.kind === 'queued') {
        return { kind: 'queued' };
      }

      if (answer.kind !== 'ok') {
        return { kind: 'refused', error: answer.error };
      }

      const block = (answer.body.block ?? null) as Json | null;
      const blockId = block !== null && typeof block.id === 'number' ? block.id : null;

      if (blockId === null) {
        return { kind: 'refused', error: null };
      }

      const placed = mineAgendaBlockPlacement(block, request.start, minutes);

      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { taskId, blockId, day, start: placed.start, minutes: placed.minutes },
        }),
      );

      return { kind: 'ok', blockId, start: placed.start, minutes: placed.minutes };
    })
    .catch((error: unknown) => {
      flying.delete(key);

      throw error;
    });
}

/**
 * Move a task onto the clock — `POST /items/{id}/schedule` with a due time.
 * Same endpoint `agendaDrag.ts` uses for a bare chip move; kept here so the
 * clock drop's move (⌥, plan §11c) and its block book share one write module.
 */
export function scheduleTaskOnClock(request: {
  taskId: number;
  day: string;
  start: number;
}): Promise<{ kind: 'ok' } | { kind: 'queued' } | { kind: 'refused'; error: string | null }> {
  return post(`/items/${request.taskId}/schedule`, {
    due_date: request.day,
    due_time: clockOf(request.start),
  }).then((answer) => {
    if (answer.kind === 'queued') {
      return { kind: 'queued' as const };
    }

    if (answer.kind !== 'ok') {
      return { kind: 'refused' as const, error: answer.error };
    }

    return { kind: 'ok' as const };
  });
}

/** For tests: forget every token and in-flight key. */
export function _resetPlanBookForTests(): void {
  tokens.clear();
  flying.clear();
}
