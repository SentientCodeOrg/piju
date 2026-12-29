/**
 * What My Tasks' row menu needs from the database and the server, behind one
 * port so the view (`views/MineRowMenu.tsx`) holds neither — `shared.tsx`'s
 * "no database, native binding, or transport enters a view".
 *
 * ⚠️ THE ONLINE HALF IS THE PHONE'S `online()` (`apps/mobile/src/ui/
 * TaskActions.tsx`), ported: one request per task in flight, refused while
 * anything under the task is still queued, a fresh idempotency key per press,
 * then a sync so what the verb made arrives by the one road rows ever take.
 */

import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import type { Card } from '@piju/core/view/cards';
import { openChildIds } from '@piju/core/view/cards';
import { flagsOf } from '@piju/core/view/flags';
import { storedMe, storedPeople } from '@piju/core/store/store';
import { deletePreview, linkTargets, taskRoles, type DeletePreview, type LinkTarget } from '@piju/core/view/drawer';
import { assignablePeople, canEditFrom } from '../views/mineRowRules';
import {
  OnlineError, OnlineRefused, access, act, detail, history, mergeOptions, mergePreview, parentOptions, post, spaceOptions,
  type AccessResult, type ActResult, type MergeOption, type ActVerb, type ParentOption, type SpaceOptionsResult, type TaskDetail,
} from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { t } from '../../../../resources/js/web/t';

export interface RowFacts {
  /** From `space_roles`; null is a server that never sent them — nothing is hidden then. */
  canEdit: boolean | null;
  /** Who the row's assignee cell offers besides Unassigned — `assignablePeople()`. */
  people: { id: number; name: string }[];
  /** "Add to space" — core's `linkTargets()`, empty when it cannot say. */
  targets: LinkTarget[];
  preview: DeletePreview;
  /** Online verbs wait: the task or something under it is queued, unsent, or already on the wire. */
  pending: boolean;
  /** The reader's own `mine_flags` row for the task; absent when a hand-built fact has none. */
  flags?: { pinned: boolean; snoozedUntil: string | null; parked: boolean };
}

export interface RowPort {
  facts(card: Card): Promise<RowFacts>;
  parents(card: Card): Promise<ParentOption[]>;
  /** Add to board's server list — the drawer reads `transfer_spaces` off it. */
  spaces(card: Card): Promise<SpaceOptionsResult>;
  /** The two schedule columns a `Card` does not carry — what the due panel opens holding. */
  schedule(card: Card): Promise<{ startDate: string | null; reminderOffsetMinutes: number | null }>;
  /** The server's answer; null when nothing was sent (offline, in flight, pending) or the server refused. */
  online<V extends ActVerb>(card: Card, verb: V, body: Record<string, unknown>): Promise<ActResult<V> | null>;
  /** The same, for a write whose path names no task — a comment's pin, the reader's timer (`POST /api/v1/{path}`). */
  post(card: Card, path: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  /** The drawer's server-only reads (desktop 2e); each rejects with no transport. */
  detail(card: Card): Promise<TaskDetail>;
  /** The page of the activity timeline older than event `before` (its `stamp` is `beforeAt`). */
  history(card: Card, before: number, beforeAt?: string | null): Promise<Awaited<ReturnType<typeof history>>>;
  access(card: Card): Promise<AccessResult>;
  mergeOptions(card: Card, query: string): Promise<MergeOption[]>;
  mergePreview(card: Card, from: number): Promise<{ moved: Record<string, unknown>; survivor: string; absorbed: string }>;
  /**
   * What this device has decided but the server has not yet heard, where no
   * local table holds it (`apply.ts` DRAWS false): the latest queued approval
   * outcome for the task, and every time entry queued for deletion.
   */
  queued(card: Card): Promise<{ outcome: string | null; deletedEntries: number[] }>;
  /** Whether another task still waits on the queue — unsent, or with writes under it: a merge's absorbed task. */
  pending(tenantId: number, taskId: number): Promise<boolean>;
  /**
   * The "still open" toast's own read — direct children with `completed_at is
   * null`, minus a child the actor cannot edit ({@link openChildIds}'s own
   * rule). One local select; no transport, so it answers offline too.
   */
  openChildren(card: Card): Promise<number[]>;
}

/** Module state, the phone's reason: the menu is gone before the answer comes back. */
const inFlight = new Set<string>();

/** Whether the queue still holds a write for this task or anything under it — the phone's `pendingUnder()`. */
export async function pendingUnder(db: Db, tenantId: number, taskId: number): Promise<boolean> {
  const row = await db.get<{ n: number }>(
    `with recursive tree(id) as (
       select ?
       union
       select t.id from tasks t join tree on t.parent_task_id = tree.id where t.tenant_id = ?
     )
     select count(*) as n from queue where tenant_id = ? and target_task_id in (select id from tree)`,
    [taskId, tenantId, tenantId]
  );

  return Number(row?.n ?? 0) > 0;
}

export function createRowPort({ db, transport, isOnline, onChanged, say, words }: {
  db: Db;
  transport: Transport | null;
  isOnline(): boolean;
  /** Re-read the screen and wake a sync. */
  onChanged(): void;
  say(message: string, tone: 'success' | 'danger'): void;
  words: { waitForSync: string; saveFailed: string };
}): RowPort {
  const keyOf = (card: Card) => `${card.tenantId}:${card.id}`;

  /** One online write about `card` — one in flight per task, refused while anything under it is queued. */
  async function guarded<T>(card: Card, send: () => Promise<T>): Promise<T | null> {
    const key = keyOf(card);
    if (!isOnline() || transport === null) return null;
    // Another act on this task is still on the wire: said, as a queued write is below.
    if (inFlight.has(key)) { say(words.waitForSync, 'danger'); return null; }
    inFlight.add(key);
    try {
      if (await pendingUnder(db, card.tenantId, card.id)) {
        say(words.waitForSync, 'danger');
        return null;
      }
      // ⚠️ A FRESH KEY PER PRESS: a retry of THIS press is the server's job.
      const made = await send();
      onChanged();
      // What follows is the caller's: the row menu says a follow-up, the drawer opens it.
      return made;
    } catch (error) {
      const body = error instanceof OnlineError ? error.body as { error?: unknown } | null : null;
      say(error instanceof OnlineRefused ? words.waitForSync
        : typeof body?.error === 'string' ? body.error : words.saveFailed, 'danger');
      return null;
    } finally {
      inFlight.delete(key);
    }
  }

  return {
    async facts(card) {
      const [roles, preview, queued, home, me, team, targets, flag] = await Promise.all([
        taskRoles(db, card.tenantId, card.id, card.spaceId),
        deletePreview(db, card.tenantId, card.id),
        pendingUnder(db, card.tenantId, card.id),
        db.get<{ is_personal_mine: number | null }>('select is_personal_mine from spaces where tenant_id = ? and id = ?', [card.tenantId, card.spaceId]),
        storedMe(db),
        storedPeople(db, card.tenantId, card.spaceId),
        linkTargets(db, card.tenantId, card.id),
        flagsOf(db, card.tenantId, card.id, ''),
      ]);
      return {
        canEdit: canEditFrom(roles),
        people: assignablePeople(Number(home?.is_personal_mine) === 1, me, team),
        targets: targets ?? [],
        preview,
        pending: card.id < 0 || queued || inFlight.has(keyOf(card)),
        flags: { pinned: flag.pinned, snoozedUntil: flag.snoozedUntil, parked: flag.parked },
      };
    },

    async schedule(card) {
      const row = await db.get<{ start_date: string | null; reminder_offset_minutes: number | null }>(
        'select start_date, reminder_offset_minutes from tasks where tenant_id = ? and id = ?', [card.tenantId, card.id]);
      return { startDate: row?.start_date ?? null, reminderOffsetMinutes: row?.reminder_offset_minutes ?? null };
    },

    parents: (card) => (transport ? parentOptions(transport, card.tenantId, card.id).then((answer) => answer.options) : Promise.resolve([])),

    spaces: (card) => (transport ? spaceOptions(transport, card.tenantId, card.id) : Promise.reject(new Error(t('desktop_no_transport')))),

    online: (card, verb, body) => guarded(card, () => act(transport!, db, card.tenantId, card.id, verb, body, mintIdempotencyKey())),

    post: (card, path, body) => guarded(card, () => post(transport!, card.tenantId, path, body, mintIdempotencyKey())),

    detail: (card) => (transport ? detail(transport, card.tenantId, card.id) : Promise.reject(new Error(t('desktop_no_transport')))),
    history: (card, before, beforeAt) => (transport ? history(transport, card.tenantId, card.id, before, beforeAt) : Promise.reject(new Error(t('desktop_no_transport')))),
    access: (card) => (transport ? access(transport, card.tenantId, card.id) : Promise.reject(new Error(t('desktop_no_transport')))),
    mergeOptions: (card, query) => (transport ? mergeOptions(transport, card.tenantId, card.id, query).then((answer) => answer.options) : Promise.resolve([])),
    async queued(card) {
      const rows = await db.all<{ type: string; args: string; target_task_id: number | null }>(
        "select type, args, target_task_id from queue where tenant_id = ? and type in ('task.approve', 'time.delete') order by seq", [card.tenantId]);
      let outcome: string | null = null;
      const deletedEntries: number[] = [];
      for (const row of rows) {
        const args = JSON.parse(row.args) as { task_id?: number; outcome?: string; entry_id?: number };
        if (row.type === 'task.approve' && Number(args.task_id) === card.id && typeof args.outcome === 'string') outcome = args.outcome;
        if (row.type === 'time.delete' && typeof args.entry_id === 'number') deletedEntries.push(args.entry_id);
      }
      return { outcome, deletedEntries };
    },
    pending: async (tenantId, taskId) => taskId < 0 || await pendingUnder(db, tenantId, taskId),
    mergePreview: (card, from) => (transport ? mergePreview(transport, card.tenantId, card.id, from) : Promise.reject(new Error(t('desktop_no_transport')))),
    openChildren: (card) => openChildIds(db, card.tenantId, card.id),
  };
}
