/**
 * Reading a batch's answer, and deciding what the queue does next.
 *
 * ⚠️ THE HTTP STATUS IS NOT THE VERDICT. A batch carrying a refusal is still a
 * 200 — the envelope succeeded, and each command's verdict is in its own slot.
 * A client that branches on the status alone drops the refusal on the floor and
 * tells the reader their edit was saved.
 */

import {
  REPLAY_HEADER,
  type CommandError,
  type CommandOk,
  type CommandResult,
  type CommandSkipped,
  type WireResponse,
} from './types';

export class ResultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResultError';
  }
}

/**
 * What the client should do with the batch it just sent.
 *
 * - `applied` — every command landed. Drop them from the queue.
 * - `refused` — at least one command was refused. The server stopped at the
 *   first refusal, so everything after it in `results` never ran.
 * - `requery` — the answer was a replay whose body the server could not keep.
 *   The work happened; which commands applied is unknown. Sync, then reconcile.
 * - `retry` — nothing was decided. Send the SAME request, key included.
 */
export type BatchVerdict = 'applied' | 'refused' | 'requery' | 'retry';

export interface BatchOutcome {
  verdict: BatchVerdict;
  /** Empty for `requery` and `retry`. */
  results: CommandResult[];
  /** The first refusal, which is where the queue stops. */
  refusal?: CommandError;
  /** temp_id → the real id the server minted. */
  minted: Map<string, number>;
  /** True when this answer came out of the idempotency table rather than from work done now. */
  replayed: boolean;
  /** Present for `retry`, so a caller can back off differently on 425 than on 503. */
  status?: number;
}

export function isError(result: CommandResult): result is CommandError {
  return result.status === 'error';
}

export function isOk(result: CommandResult): result is CommandOk {
  return result.status === 'ok';
}

export function isSkipped(result: CommandResult): result is CommandSkipped {
  return result.status === 'skipped';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * ⚠️ THE ECHO IS HOW A CREATE LEARNS ITS ID. `temp_id` comes back only when the
 * caller sent one, so an absent key means "this command minted nothing" — never
 * a missing field. Reading it as missing is how a client ends up with a local
 * row that never gets its server id.
 */
function mintedIds(results: CommandResult[]): Map<string, number> {
  const minted = new Map<string, number>();

  for (const result of results) {
    if (!isOk(result) || result.temp_id === undefined) {
      continue;
    }

    const id = result.data?.task_id;

    if (typeof id === 'number') {
      minted.set(result.temp_id, id);
    }
  }

  return minted;
}

/**
 * Read one batch response.
 *
 * @param response The whole wire response — the headers matter as much as the body.
 */
export function readBatch(response: WireResponse): BatchOutcome {
  const replayed = response.headers[REPLAY_HEADER] === '1' || response.headers[REPLAY_HEADER.toLowerCase()] === '1';
  const body = response.body;

  // ⚠️ 425 IS "COME BACK LATER", NOT A REFUSAL. Another tab holds this key and
  // is at this moment completing the write successfully. Dropping the entry
  // here reports a successful write to the reader as refused.
  if (response.status === 425) {
    return { verdict: 'retry', results: [], minted: new Map(), replayed, status: response.status };
  }

  if (response.status >= 500) {
    return { verdict: 'retry', results: [], minted: new Map(), replayed, status: response.status };
  }

  if (!isRecord(body)) {
    throw new ResultError(`A batch answers with a JSON object; got ${typeof body}.`);
  }

  // ⚠️ CHECKED BEFORE `results`, BECAUSE THE FLAG IS PRESENT INSTEAD OF THEM.
  // The status is 200 and `success` is true: read it as an error and the queue
  // retries a write that has already applied.
  if (body.replay_body_unavailable === true) {
    return { verdict: 'requery', results: [], minted: new Map(), replayed: true, status: response.status };
  }

  if (response.status >= 400) {
    // The envelope itself was refused — a malformed body, a duplicate id, a
    // temp_id that names nothing. Not retryable without changing the request,
    // so it is not `retry`.
    throw new ResultError(
      `The batch envelope was refused with ${response.status}: ${JSON.stringify(body.error ?? body)}`
    );
  }

  if (!Array.isArray(body.results)) {
    throw new ResultError('A batch answers with a results array; this one did not.');
  }

  const results = body.results as CommandResult[];
  const refusal = results.find(isError);

  return {
    verdict: refusal ? 'refused' : 'applied',
    results,
    refusal,
    minted: mintedIds(results),
    replayed,
    status: response.status,
  };
}

/**
 * Which commands never ran.
 *
 * ⚠️ READ FROM THE SERVER'S OWN `skipped` STATUS, NOT BY SLICING AFTER THE
 * REFUSAL. The two agree today, and only one of them is the contract: the
 * server reports every unreached command explicitly, and inferring the same
 * list from a position in the array would quietly go wrong the day a batch can
 * stop for a second reason.
 *
 * ⚠️ AND THEY MUST STAY QUEUED, IN ORDER. Re-sending them in a fresh batch
 * without the refused entry applies them out of order against the row the
 * refusal was about.
 */
export function unrun(outcome: BatchOutcome): CommandSkipped[] {
  return outcome.results.filter(isSkipped);
}

/**
 * Whether this refusal is one the reader has to answer.
 *
 * A 409 on an edit is a conflict: the tray shows both values and **Keep mine**
 * re-sends with `base` set to `theirs`. Everything else is the client's own
 * fault or the row's, and is not a question for anybody.
 */
export function needsTheReader(error: CommandError): boolean {
  // ⚠️ `needs_confirm` IS THE OTHER QUESTION, NOT A CONFLICT: an unlink that
  // would strand an assignee answers 409 with `assignees_at_risk` and no
  // `conflicts`, and the answer is `removeAnyway` (resend with `confirm:
  // true`), never a rewritten `base`. Named so the two are not read as one.
  if (error.error.code === 'needs_confirm') {
    return true;
  }

  return error.error.http_status === 409;
}
