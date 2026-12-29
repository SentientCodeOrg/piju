/**
 * One sync: reconcile the memberships, then, for each of them, send what is
 * held and pull what has changed.
 *
 * ⚠️ THE STORE IS THE LAST PULL WITH THE QUEUE LAID OVER IT. That sentence is
 * this file's whole design, and both halves are load-bearing. A pull upserts
 * the server's opinion of a row the reader edited ten seconds ago and has not
 * sent yet, so `replayQueue()` puts the unsent writes back on top afterwards —
 * without it the edit visibly reverts while the pending marker cheerfully
 * reports that it is still queued, and the reader watches their own work
 * disappear and does it again.
 *
 * ⚠️ AND THE DRAIN COMES FIRST, WHICH IS NOT A PREFERENCE. Pulling first means
 * asking the server about tasks it is about to be told the truth of: every
 * write in the queue makes the answer stale before it arrives, and the reader
 * sees one round of old values for no reason. Draining first means the pull
 * comes back already describing what the reader did.
 *
 * ⚠️ ONE CURSOR PER MEMBERSHIP, EACH PULL CARRYING ITS OWN `X-Tenant-Id`.
 * `SyncCursor::decode()` refuses a cursor issued for another tenant, so one
 * cursor cannot span two workspaces — and a phone that sends no header at all
 * sees exactly one, which contradicts the product's own rule that a person has
 * ONE list of tasks across every workspace. The list of memberships comes from
 * `GET /api/v1/workspaces`, which is the only way to learn of a second.
 */

import { workspaces } from '../wire/workspaces';
import { appearance, chooseAppearance } from '../wire/appearance';
import { people } from '../wire/people';
import type { SyncRetentionWindow, WorkspaceRow } from '../wire/types';
import { PullError, pull } from '../wire/pull';
import type { RandomBytes } from '../wire/batch';
import type { Transport } from '../wire/types';
import type { Db } from '../store/db';
import { drain, type DrainReport } from '../store/drain';
import { abandon } from '../store/queue';
import {
  applyPull, clearUnsentLook, cursorFor, noteTemplatesSigFor, forgetWorkspace, knownHistoryRanges, knownWorkspaces, rememberAppearance, rememberHistoryRange, rememberMe,
  rememberPeople, rememberWorkspaces, unsentLook, type Applied, type HistoryRange,
} from '../store/store';

export class SyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncError';
  }
}

export interface SyncOptions {
  now?: () => number;
  random?: RandomBytes;
  /** Skip the drain — a first sync after pairing has nothing to send. */
  pullOnly?: boolean;
  /** Optional bounded completed history for desktop pulls. */
  retention?: SyncRetentionWindow;
  /** Take a note's files too (`note_files=1`) — a store at V43 or later whose screens can tell them apart. */
  noteFiles?: boolean;
  /** Take the workspace's note templates (echo `note_templates_sig`) — a store at V44 whose screens offer them. */
  noteTemplates?: boolean;
}

function calendarDay(value: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`Expected an ISO calendar day; received ${value}.`);
  }

  return date;
}

/** Build the desktop's rolling completed-history and calendar boundaries. */
export function windowFor(today: string): SyncRetentionWindow {
  const date = calendarDay(today);

  const shift = (days: number = 0, months: number = 0): string => {
    const shifted = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate() + days));

    return shifted.toISOString().slice(0, 10);
  };

  return {
    retainCompletedSince: shift(-90),
    calendarFrom: shift(0, -12),
    calendarTo: shift(0, 12),
  };
}

/** Build the bounded feed request that fills one explicit older-history range. */
export function historyWindowFor(from: string, to: string): SyncRetentionWindow {
  const start = calendarDay(from);
  const end = calendarDay(to);

  if (start > end) {
    throw new Error(`History range starts after it ends: ${from} > ${to}.`);
  }

  return { retainCompletedSince: from, calendarFrom: from, calendarTo: to };
}

/** Keep server-authoritative relationship sets complete for explicit history. */
export function includeHistory(window: SyncRetentionWindow, ranges: readonly HistoryRange[]): SyncRetentionWindow {
  return ranges.reduce((kept, range) => ({
    retainCompletedSince: range.from < kept.retainCompletedSince ? range.from : kept.retainCompletedSince,
    calendarFrom: range.from < kept.calendarFrom ? range.from : kept.calendarFrom,
    calendarTo: range.to > kept.calendarTo ? range.to : kept.calendarTo,
  }), { ...window });
}

export interface WorkspaceSync {
  tenantId: number;
  name: string;
  applied: Applied;
  drained: DrainReport | null;
  /** People reconciled for this workspace. -1 when the directory could not be read. */
  people: number;
}

export interface SyncReport {
  workspaces: WorkspaceRow[];
  results: WorkspaceSync[];
  /** Workspaces this device had never pulled before — the Phase 3 gate. */
  added: number[];
  /** Workspaces this account is no longer in. Their stores are gone; their queues are buried. */
  gone: number[];
  /** Writes buried because the workspace holding them became unreachable. */
  abandoned: number;
  /**
   * Workspaces that answered 403 this run. Their queues are INTACT.
   *
   * ⚠️ THIS IS THE NON-DESTRUCTIVE HALF OF `gone`, and the difference between
   * them is which question the server was answering. `gone` is absence from
   * `GET /api/v1/workspaces` — the account's own list of memberships, which is
   * the only authority on the matter. `refused` is a 403 from one endpoint of
   * one workspace, which a read-only token, a proxy and a deploy window all
   * produce, and which is not evidence of anything about a membership.
   */
  refused: number[];
  /** The credential lapsed. Nothing was sent and nothing was lost. */
  parked: boolean;
}

/**
 * Bring every workspace up to date.
 *
 * ⚠️ IT RECONCILES THE MEMBERSHIP LIST BEFORE IT TOUCHES ANY OF THEM, so a
 * workspace this account has left is cleaned up rather than drained into a
 * permanent 403. Doing it the other way round costs one refused round trip per
 * sync, for ever, on a queue that can never empty.
 */
export async function sync(db: Db, transport: Transport, options: SyncOptions = {}): Promise<SyncReport> {
  const now = options.now ?? Date.now;

  const rows = await workspaces(transport);
  const live = new Set(rows.map((row) => row.id));
  const known = await knownWorkspaces(db);

  const report: SyncReport = {
    workspaces: rows,
    results: [],
    added: rows.map((row) => row.id).filter((id) => !known.includes(id)),
    gone: known.filter((id) => !live.has(id)),
    abandoned: 0,
    refused: [],
    parked: false,
  };

  // ⚠️ THE DIRECTORY IS WRITTEN DOWN BEFORE ANYTHING IS PULLED, because it is
  // what every screen names a workspace by when there is no signal — and the
  // sync that has just proved there IS signal is the only moment the names are
  // in hand. A phone whose store is a fortnight old still draws "Gala" rather
  // than "3".
  await rememberWorkspaces(db, rows);

  for (const tenantId of report.gone) {
    // ⚠️ THE QUEUE IS BURIED, NOT DELETED. Those writes were the reader's, they
    // were never sent, and they now never can be. Deleting them quietly is the
    // one outcome that leaves nobody able to say what was lost.
    report.abandoned += await abandon(db, tenantId, now());
    await forgetWorkspace(db, tenantId);
  }

  // ⚠️ A QUEUED PIN ORDER IS SENT BEFORE ANY WORKSPACE IS PULLED. The rail is
  // one order across workspaces, and the server re-ranks every pin the reader
  // has — some the feed never sends — so a workspace pulled before the command
  // went would keep this device's ranks while the rest get the server's, and
  // the two scales interleave. Drained first, every pull in this pass carries
  // the server's ranks; unsent, `replayPinOrders` keeps the local order whole.
  const early = new Map<number, DrainReport>();

  if (!options.pullOnly) {
    const ordering = await db.all<{ tenant_id: number }>(
      "select distinct tenant_id from queue where type = 'space.reorder_pins'"
    );

    for (const row of rows.filter((one) => ordering.some((queued) => Number(queued.tenant_id) === one.id))) {
      const drained = await drain(db, transport, { tenantId: row.id, now, random: options.random });

      if (drained.parked) {
        report.parked = true;

        return report;
      }

      early.set(row.id, drained);
    }
  }

  for (const row of rows) {
    let drained: DrainReport | null = null;

    if (!options.pullOnly) {
      drained = early.get(row.id) ?? await drain(db, transport, { tenantId: row.id, now, random: options.random });

      if (drained.parked) {
        // ⚠️ THE WHOLE SYNC STOPS. Every other workspace carries the same dead
        // credential and would spend a request each to discover it, and the
        // pull below would 401 as well.
        report.parked = true;

        return report;
      }

      if (drained.forbidden) {
        // ⚠️ IT USED TO CALL `abandon()` HERE, AND THAT DESTROYED REAL WORK.
        // The reasoning was that a 403 from the drain must be a membership
        // that went away in the moments since the list — so the queue could
        // never be sent and had to be buried. It is not the only thing a 403
        // means, and on a real phone it was not what it meant: the pairing had
        // minted a read-only token, every write was refused, and every sync
        // buried the lot. Two days of the reader's edits went, under a
        // sentence — "you are no longer in that workspace" — that was false.
        //
        // ⚠️ SO THE LIST IS THE ONLY THING THAT MAY DESTROY A QUEUE. Fifteen
        // lines above, `GET /api/v1/workspaces` — the account's own membership
        // list, and the only authority on the question — named this workspace.
        // A 403 from one endpoint half a second later does not outrank it. If
        // the membership really has gone, the NEXT sync's list will say so and
        // `gone` above will bury the queue with a reason that is true.
        //
        // The writes stay queued. The pull below still runs, because a device
        // that may not write may still read perfectly well, and stopping its
        // reads too would turn a refusal into a dead app.
        report.refused.push(row.id);
      }
    }

    const history = await knownHistoryRanges(db, row.id);
    let walked;

    try {
      walked = await pull(transport, {
        tenantId: row.id,
        cursor: await cursorFor(db, row.id),
        retention: options.retention ? includeHistory(options.retention, history) : undefined,
        noteFiles: options.noteFiles,
        noteTemplatesSig: options.noteTemplates ? await noteTemplatesSigFor(db, row.id) : undefined,
      });
    } catch (error) {
      // ⚠️ A REFUSED FEED SKIPS THIS WORKSPACE AND NOTHING ELSE. Thrown, a 403
      // here takes the whole sync down and leaves every workspace after this
      // one unsynced — which is what the drain's `forbidden` branch used to be
      // buying its way out of, at the price of the queue. It buys the same
      // thing here for nothing: the rows, the cursor and the queue are all
      // left exactly as they were, and the next sync's membership list decides
      // whether this was a lapse or a leaving. Any other `PullError` is a feed
      // that broke, and that is still worth stopping for.
      if (!(error instanceof PullError) || error.status !== 403) {
        throw error;
      }

      if (!report.refused.includes(row.id)) {
        report.refused.push(row.id);
      }

      continue;
    }

    if (walked.actedIn !== null && walked.actedIn !== row.id) {
      // ⚠️ THE ECHO IS CHECKED, NOT ASSUMED. Merging a feed into the wrong
      // workspace's rows applies its tombstones to the wrong board, and every
      // row of it would then be deleted by the next pull of the workspace it
      // really belonged to.
      throw new SyncError(
        `Asked for workspace ${row.id} and the server answered for ${walked.actedIn}.`
      );
    }

    // ⚠️ `applyPull` REPLAYS THE QUEUE ITSELF NOW. It used to be a second call
    // here, which made every OTHER caller of that function wrong by omission:
    // the whole-set link replacement inside it wipes the links a locally
    // created task was drawn with, so a pull without a replay orphans every
    // offline card from its board while leaving the task row in place.
    const applied = await applyPull(db, row.id, walked, now());
    // A reset covered the extended window too. Restore its explicit coverage
    // only after that authoritative replacement committed successfully.
    if (walked.reset) {
      for (const range of history) await rememberHistoryRange(db, row.id, range);
    }

    // ⚠️ AFTER THE PULL AND IN ITS OWN try, BECAUSE A DIRECTORY IS NOT WORTH A
    // SYNC. Every task, every board and every pin has already been written by
    // the line above; a server too old to serve `/api/v1/people` (a real case —
    // this endpoint arrived after the first paired builds) would otherwise
    // throw here and take the whole sync down, including every workspace after
    // this one. What is lost when it fails is names on cards and the "mine"
    // filter, which is exactly what this client did without before the endpoint
    // existed.
    let named = -1;

    try {
      const directory = await people(transport, row.id);

      await rememberPeople(db, row.id, directory.people);
      await rememberMe(db, directory.me);
      named = directory.people.length;
    } catch (error) {
      // Kept as -1 rather than 0: "the directory could not be read" and "this
      // workspace has nobody in it" are different facts, and the Sync screen is
      // the one place somebody would want to tell them apart.
      if (error instanceof SyncError) {
        throw error;
      }
    }

    report.results.push({ tenantId: row.id, name: row.name, applied, drained, people: named });
  }

  // ⚠️ ONCE PER SYNC AND NOT PER WORKSPACE, because a look is a fact about the
  // PERSON: `task_preferences` is keyed by user, and it is the same row the
  // web's Appearance tab writes — which is the whole reason this client asks
  // the server rather than keeping its own answer.
  //
  // ⚠️ AND IN ITS OWN try, LIKE THE DIRECTORY ABOVE. Every task in every
  // workspace has already been written by the time this runs; a server too old
  // to serve `/api/v1/appearance` — which is every server before this week —
  // must not turn a good sync into a thrown one. What is lost is a theme, and
  // the app keeps the last one it stored.
  //
  // ⚠️ WHAT THIS PHONE CHOSE GOES FIRST, OR THE ASK UNDOES IT. A theme picked
  // with no signal is held in `appearance_unsent`, because its own PATCH got no
  // answer; asking the server before sending it would be told the desk's old
  // look and write it over the reader's — dark in the tunnel, light again on
  // the platform, nothing said. So: send what is held, and only once it has
  // landed ask what the server holds. No answer to the send means no ask
  // either, and the local look stands until there is one.
  try {
    const owed = await unsentLook(db);

    if (owed) {
      try {
        // ⚠️ EACH OPTIONAL FIELD OMITTED ENTIRELY WHEN THIS ROW NEVER SAID —
        // `owed.highContrast` (and its four siblings) is `undefined` for a
        // look held before that field existed at all, or one a partial tap
        // left untouched (`holdUnsentLook`'s own coalesce); sending a default
        // there would be this device inventing an answer nobody gave it.
        await chooseAppearance(transport, {
          theme: owed.theme, accent: owed.accent,
          ...(owed.highContrast !== undefined ? { high_contrast: owed.highContrast } : {}),
          ...(owed.density !== undefined ? { density: owed.density } : {}),
          ...(owed.muteColours !== undefined ? { mute_colours: owed.muteColours } : {}),
          ...(owed.reduceMotion !== undefined ? { reduce_motion: owed.reduceMotion } : {}),
          ...(owed.textSize !== undefined ? { text_size: owed.textSize } : {}),
          ...(owed.pureBlack !== undefined ? { pure_black: owed.pureBlack } : {}),
          ...(owed.postitColour !== undefined ? { postit_colour: owed.postitColour } : {}),
        });
        await clearUnsentLook(db);
      } catch (error) {
        if (error instanceof Error && error.name === 'TransportError') {
          return report;
        }

        // ⚠️ REFUSED IS NOT UNANSWERED. A read-only pairing, or an accent this
        // server has never heard of, is refused every time; holding it would
        // hold the ask hostage for ever. The server's answer wins below.
        await clearUnsentLook(db);
      }
    }

    const look = await appearance(transport);

    await rememberAppearance(db, {
      theme: look.theme, accent: look.accent, highContrast: look.highContrast,
      density: look.density, muteColours: look.muteColours, reduceMotion: look.reduceMotion, textSize: look.textSize,
      pureBlack: look.pureBlack, postitColour: look.postitColour,
    });
  } catch {
    // Nothing to report and nothing to retry: the next sync asks again.
  }

  return report;
}
