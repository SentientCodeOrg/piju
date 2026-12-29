/**
 * Sending what is held, oldest first, stopping at the first thing that cannot go.
 *
 * ⚠️ THE HEAD-OF-LINE RULE IS HALF THIS FILE'S AND HALF THE SERVER'S. This end
 * sends one batch at a time in seq order and will not start a second while one
 * is claimed; the far end applies a batch in order and STOPS at the first
 * refusal, reporting everything behind it as `skipped`. Neither half is
 * sufficient alone: without the server's stop, a refusal in the middle of fifty
 * commands would let the forty-nine after it apply against a row the refusal
 * was about; without this end's, two batches would race and land out of order.
 *
 * ⚠️ AND A REJECTED PROMISE IS NOT A FAILURE. It is this whole subsystem's
 * reason to exist — the request never got an answer, so the batch stays exactly
 * where it is, keyed, and goes out again. Only an ANSWER decides anything.
 */

import { Batch, BatchError } from '../wire/batch';
import { ResultError, readBatch } from '../wire/results';
import type { RandomBytes } from '../wire/batch';
import type { Transport } from '../wire/types';
import type { Db } from './db';
import { claim, condemn, settle, unclaim, waiting, type Claim, type Settlement } from './queue';

/**
 * Statuses that mean the credential, not the write.
 *
 * ⚠️ THE WHOLE QUEUE STOPS, NOT THIS BATCH. Every entry behind it carries the
 * same dead token and would spend a try each to learn it. 419 is Laravel's
 * expired-session page, which a bearer token should never see and which costs
 * nothing to recognise; 403 is deliberately NOT here — that is an answer about
 * this write, and retrying it for ever is how a queue never empties.
 */
const AUTH = new Set([401, 419]);

export interface DrainOptions {
  tenantId: number;
  now?: () => number;
  /** Commands per batch. Capped at `MAX_COMMANDS` by `claim`. */
  limit?: number;
  random?: RandomBytes;
  /** A ceiling on batches per call, so one drain cannot run for ever. */
  maxBatches?: number;
}

export interface DrainReport {
  batches: number;
  sent: number;
  refused: number;
  skipped: number;
  /** The session lapsed. Nothing was sent; nothing was lost. */
  parked: boolean;
  /** The batch is waiting on a backoff and is still claimed. */
  retrying: boolean;
  /** A write applied whose per-command answer the server could not keep. Sync before trusting the store. */
  requery: boolean;
  exhausted: boolean;
  /** The server answered without naming a single command it was sent. */
  stalled: boolean;
  /** A batch this device should never have sent, buried rather than retried for ever. */
  condemned: number;
  /** This device may not write to that workspace. The batch is unclaimed and still queued. */
  forbidden: boolean;
  minted: Map<string, number>;
}

const empty = (): DrainReport => ({
  batches: 0, sent: 0, refused: 0, skipped: 0,
  parked: false, retrying: false, requery: false, exhausted: false, stalled: false,
  forbidden: false, condemned: 0, minted: new Map(),
});

function fold(report: DrainReport, settlement: Settlement): void {
  report.sent += settlement.sent;
  report.refused += settlement.refused;
  report.skipped += settlement.skipped;
  report.retrying = settlement.retrying;
  report.requery = report.requery || settlement.requery;
  report.exhausted = report.exhausted || settlement.exhausted;

  for (const [name, id] of settlement.minted) {
    report.minted.set(name, id);
  }
}

function requestFor(claimed: Claim, random?: RandomBytes) {
  // ⚠️ REBUILT THROUGH `Batch` RATHER THAN HAND-ASSEMBLED, so a resumed batch
  // is validated by the same rules a fresh one is: fifty at most, unique ids,
  // a `temp_id` only on a command that mints, and never one that is all digits.
  // A queue row that has gone wrong is then refused here, by this device, and
  // not by a server answering 422 about a body it should never have been sent.
  const batch = new Batch({ tenantId: claimed.tenantId, key: claimed.key, random });

  for (const command of claimed.commands) {
    batch.add(command);
  }

  return batch.request();
}

/**
 * Drain one workspace's queue.
 *
 * @returns what happened, whatever happened — this never throws for a network
 *          that was not there.
 */
export async function drain(db: Db, transport: Transport, options: DrainOptions): Promise<DrainReport> {
  const now = options.now ?? Date.now;
  const ceiling = options.maxBatches ?? 100;
  const report = empty();

  for (let round = 0; round < ceiling; round += 1) {
    const claimed = await claim(db, {
      tenantId: options.tenantId,
      now: now(),
      limit: options.limit,
      random: options.random,
    });

    if (!claimed) {
      return report;
    }

    report.batches += 1;

    // ⚠️ BUILT SEPARATELY, BECAUSE A MALFORMED BATCH IS NOT A DEAD NETWORK.
    // Caught alongside the send it would be read as "no answer" and the same
    // impossible body would be rebuilt for ever; thrown, it wedges the queue
    // just as permanently, because the rows keep their key and the next claim
    // resumes the same batch. It is a defect in what was queued, so it is
    // buried with the reason and the queue moves on.
    let request;

    try {
      request = requestFor(claimed, options.random);
    } catch (error) {
      if (!(error instanceof BatchError)) {
        throw error;
      }

      report.condemned += await condemn(db, claimed, error.message, null, now());

      return report;
    }

    let response;

    try {
      response = await transport(request);
    } catch {
      // ⚠️ THE BATCH IS LEFT CLAIMED AND KEYED. The request never got an
      // answer, so it may have reached the server and lost its reply on the way
      // back — the one case a fresh key would turn into a second execution.
      // Sending the same bytes again is what `IdempotentWrite` is for.
      report.retrying = true;

      return report;
    }

    if (AUTH.has(response.status)) {
      await unclaim(db, claimed);
      report.parked = true;

      return report;
    }

    // ⚠️ 403 IS "NOT FROM THIS DEVICE", AND IT IS NOT A DEATH SENTENCE. It used
    // to be read as "the membership was taken away", and `sync()` answered it
    // by burying every write held for the workspace — which destroyed real
    // work on a real phone: the pairing had minted a READ-ONLY token, every
    // write 403'd, and each sync buried the lot under "you are no longer in
    // that workspace", which was not true. A token that may not write, a proxy,
    // a deploy window and a lost membership all answer 403, and only the
    // workspace LIST can tell them apart — so this says what it saw and
    // nothing more. `readBatch` throws for any other 4xx, which is right:
    // those are bodies this device should never have built.
    //
    // The batch goes back unclaimed and keyed-off, so it is sent again next
    // time. That costs one refused round trip per sync for as long as the
    // refusal lasts, which is the price of not destroying the reader's work.
    if (response.status === 403) {
      await unclaim(db, claimed);
      report.forbidden = true;

      return report;
    }

    let outcome;

    try {
      outcome = readBatch(response);
    } catch (error) {
      if (!(error instanceof ResultError)) {
        throw error;
      }

      // ⚠️ THE ENVELOPE ITSELF WAS REFUSED — a 422 for a duplicate id, a body
      // the server will not parse, an answer that is not JSON at all. Retrying
      // cannot fix it, and leaving the batch claimed means every sync from now
      // on rebuilds it and throws in the same place, with everything behind it
      // stuck. The 425 and 403 above are the two 4xx that ARE about timing and
      // access rather than about the body.
      report.condemned += await condemn(db, claimed, error.message, response.status, now());

      return report;
    }

    const settlement = await settle(db, claimed, outcome, now());

    fold(report, settlement);

    if (settlement.retrying || settlement.requery || settlement.exhausted) {
      return report;
    }

    // ⚠️ AN ANSWER THAT MENTIONED NOTHING IN THE BATCH STOPS THE DRAIN. The
    // rows are back, unclaimed and unharmed; sending them again would get the
    // same answer, and the only thing a loop would achieve is the ceiling.
    if (settlement.matched === 0) {
      report.stalled = true;

      return report;
    }
  }

  return report;
}

/** Every workspace with work waiting, drained in turn. */
export async function drainAll(
  db: Db,
  transport: Transport,
  options: Omit<DrainOptions, 'tenantId'> = {}
): Promise<Map<number, DrainReport>> {
  const now = options.now ?? Date.now;
  const reports = new Map<number, DrainReport>();

  for (const tenantId of await waiting(db, now())) {
    reports.set(tenantId, await drain(db, transport, { ...options, tenantId }));
  }

  return reports;
}
