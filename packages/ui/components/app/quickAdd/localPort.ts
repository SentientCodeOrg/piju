/**
 * Quick add over the local store — the {@link QuickAddPort} a host with no
 * server to ask builds (the phone's Expo app, the desktop's Tauri webview).
 * `resources/js/web/chrome/quickAddStore.ts` is the web's port; this is the
 * same shape answered out of `@piju/core`'s SQLite store and offline queue.
 *
 * ⚠️ A CREATE IS A QUEUE ROW, NOT A REQUEST. `create()` answers the moment
 * `createTask()` has held the write, with the NEGATIVE id it minted — the same
 * id every local screen draws the card under until a drain adopts the real
 * one. Everything that must act on the task later (undo, open, attach) finds
 * it again through the `client_token` kept beside that id, because `adopt()`
 * renames the row and the local id then names nothing. See `realIdFor()`.
 *
 * ⚠️ TIER A. No React, no DOM, no platform import: the host hands in the
 * store, the random source and the four things only it can do.
 */

import { createTask, deleteTask, setReminders, type NewTask } from '@piju/core/actions/write';
import type { Db } from '@piju/core/store/db';
import type { Appended } from '@piju/core/store/queue';
import { completedSuggestions } from '@piju/core/view/suggest';
import { defaultWorkspaceOf, realIdFor, storedComposePrefs, storedPeople, storedWorkspaces } from '@piju/core/store/store';
import { mintClientToken, type RandomBytes } from '@piju/core/wire/batch';

import type { Board, Payload } from './quickAddSpec';
import type { Answer, QuickAddFile, QuickAddPort } from './quickAddState';

export interface LocalQuickAddHost {
  db: Db;
  /** Hermes has no `crypto.randomUUID`; the host's own secure bytes. */
  random: RandomBytes;
  /** Defaults to `createTask()` against {@link db}. */
  write?(tenantId: number, task: NewTask): Promise<Appended>;
  openTask(ref: { tenantId: number; id: number; clientToken: string | null }): void;
  /** Absent: attaching is refused and the engine says so. */
  attach?(ref: { tenantId: number; localId: number; clientToken: string }, file: QuickAddFile): Promise<Answer | null>;
  /** A task was made or undone — ask the store again. */
  changed(): void;
  locale(): string;
  /** The reader's first day of the week, ISO (1|6|7) — what "next week" counts from. */
  weekStart?(): number;
  /**
   * The board the box was opened over, or null for "no board of its own".
   * `parentTaskId` presets Add subtask (S3, D24), with the parent's
   * `parentClientToken` — desktop and web leave both unset.
   */
  pageBoard(): PageBoard | null;
  /** Defaults to memory: a draft outlives a close, not a relaunch. */
  draft?: QuickAddPort['draft'];
}

type PageBoard = { spaceId: number; sectionId?: number | null; parentTaskId?: number | null; parentClientToken?: string | null };

/** What a create minted, by the local id the engine is handed back. */
interface Minted {
  tenantId: number;
  clientToken: string | null;
}

/**
 * The engine's payload as a `task.create`.
 *
 * ⚠️ `client_token` IS NOT FORWARDED. `append()` mints the create's own token
 * when the write is held — `createTask()`'s docblock is the rule — so the
 * engine's per-attempt idempotency key has nothing to guard here: a held
 * write cannot be sent twice.
 */
export function mapPayload(
  board: Board,
  payload: Payload,
  pageBoard: PageBoard | null
): NewTask {
  // ⚠️ THE PAGE'S SECTION ONLY ON THE PAGE'S BOARD. A capture from a section
  // view lands in that section; the same capture moved to another board does
  // not carry a column id that board has never heard of.
  const onPage = pageBoard !== null && Number(pageBoard.spaceId) === Number(board.spaceId);
  const pageSection = onPage ? pageBoard.sectionId ?? null : null;

  // Q3: `source_url` waits for `task.create` to take it (server and core);
  // until then it is dropped here rather than sent to a command that would
  // refuse the whole write. `parsed` is the host's to set, in its `write()`.
  return {
    spaceId: Number(board.spaceId),
    sectionId: payload.section_id ?? pageSection,
    // ⚠️ THE PARENT ONLY ON THE PARENT'S BOARD, like the section (D24): a
    // `/board` typed away from it files a task of its own — the server
    // refuses a parent in another space (`TaskService::reparent`).
    parentTaskId: onPage ? pageBoard.parentTaskId ?? null : null,
    title: payload.title,
    description: payload.description ?? null,
    assigned_to: payload.assigned_to ?? null,
    due_date: payload.due_date ?? null,
    due_time: payload.due_time ?? null,
    duration_minutes: payload.duration_minutes ?? null,
    priority: payload.priority ?? null,
    label_ids: payload.label_ids ?? null,
    // ⚠️ A NEW LABEL HAS NO LOCAL ROW UNTIL THE NEXT PULL. The server makes it
    // inside the create; this device draws its chip only once the feed brings
    // it back — there are no provisional local labels.
    new_labels: payload.new_labels ?? null,
    repeat: payload.repeat ?? null,
  };
}

export function localQuickAddPort(host: LocalQuickAddHost): QuickAddPort {
  const minted = new Map<number, Minted>();
  let held: string | null = null;

  const write = host.write ?? ((tenantId: number, task: NewTask) => createTask(host.db, tenantId, task, Date.now(), host.random));

  const failed = (error: unknown) => ({ ok: false, answer: { error: error instanceof Error ? error.message : undefined } });

  return {
    async loadBoards() {
      const workspaces = await storedWorkspaces(host.db);
      const home = await defaultWorkspaceOf(host.db);
      const named = new Map(workspaces.map((one) => [one.tenantId, one.name]));

      // ⚠️ ONLY WHERE THE READER MAY WRITE, AND EVERYWHERE WHILE `space_roles`
      // HAS NOTHING TO SAY. A workspace with no role rows is a server from
      // before the feed carried them — "cannot say", `linkTargets()`'s rule —
      // and offering nothing there would be a box that files nowhere.
      const rows = await host.db.all<{
        tenant_id: number; id: number; name: string; is_personal_mine: number | null; role: string | null; roled: number;
      }>(
        `select s.tenant_id, s.id, s.name, s.is_personal_mine, r.role,
                (select count(*) from space_roles any_role where any_role.tenant_id = s.tenant_id) as roled
           from spaces s
           left join space_roles r on r.tenant_id = s.tenant_id and r.space_id = s.id
          where s.archived_at is null
          order by s.name, s.id`
      );

      // ⚠️ THE DEFAULT WORKSPACE'S OWN BOARD FIRST, and any other personal
      // board only when it has none — one "My tasks", as the web answers it.
      //
      // ponytail: the web's first choice is the personal WORKSPACE's board, and
      // this store cannot name that workspace — `workspaces` holds a name and
      // `is_default`, nothing more. Nor is `personal_user_id` stored, so only
      // the reader's own personal boards (`is_personal_mine`) are dropped from
      // the list; somebody else's are in a workspace this reader does not pull.
      // Upgrade path: carry the workspace's personal owner on `/workspaces`.
      const personals = rows.filter((row) => row.is_personal_mine === 1);
      const personal = personals.find((row) => Number(row.tenant_id) === home?.tenantId) ?? personals[0] ?? null;

      // ⚠️ NO PERSONAL BOARD IS NOT NOWHERE TO FILE. A phone-only account has
      // none until the web makes one, and neither has a store whose server
      // never sent `personal_space_id`; the old composer landed those on
      // `captureTarget()` — the default workspace's first live board — and so
      // does this, in the personal row's place rather than beside it.
      //
      // ⚠️ NEVER A VIEWER'S BOARD. `captureTarget()`'s own query has no
      // `space_roles` join at all — it would hand back a viewer-only board as
      // readily as one this reader may write to. `rows` already carries the
      // same role columns `boards` below is filtered by, so the fallback is
      // answered from those instead of from `captureTarget()`, restricted to
      // the same pool it draws from (the default workspace, lowest id first).
      const writable = (row: (typeof rows)[number]) => Number(row.roled) === 0 || row.role === 'owner' || row.role === 'editor';
      const standInRow = personal || !home
        ? null
        : rows
          .filter((row) => Number(row.tenant_id) === home.tenantId && writable(row))
          .sort((a, b) => Number(a.id) - Number(b.id))[0] ?? null;
      const standIn = standInRow ? { spaceId: Number(standInRow.id), name: standInRow.name } : null;
      const first = personal
        ? { id: Number(personal.id), name: personal.name }
        : standIn ? { id: standIn.spaceId, name: standIn.name } : { id: null, name: '' };

      return {
        personal: first,
        boards: rows
          .filter((row) => row.is_personal_mine !== 1 && Number(row.id) !== standIn?.spaceId)
          .filter((row) => Number(row.roled) === 0 || row.role === 'owner' || row.role === 'editor')
          .map((row) => ({
            id: Number(row.id),
            name: row.name,
            // Named only for somebody in more than one — the server's own rule.
            workspace: workspaces.length > 1 ? named.get(Number(row.tenant_id)) ?? '' : '',
            tenant_id: Number(row.tenant_id),
          })),
        preferred: home?.tenantId ?? null,
        defaults: await storedComposePrefs(host.db),
      };
    },

    async loadVocabulary(spaceId) {
      const space = await host.db.get<{ tenant_id: number }>('select tenant_id from spaces where id = ? limit 1', [spaceId]);

      if (!space) {
        return { sections: [], labels: [], users: [] };
      }

      const tenantId = Number(space.tenant_id);
      const sections = await host.db.all<{ id: number; name: string; is_done_section: number }>(
        'select id, name, is_done_section from sections where tenant_id = ? and space_id = ? order by rank, id',
        [tenantId, spaceId]
      );
      // The same clause `facets()` and the server scope labels with: this
      // space's, and its workspace's own.
      const labels = await host.db.all<{ id: number; name: string; color: string | null }>(
        'select id, name, color from labels where tenant_id = ? and (space_id = ? or space_id is null) order by name, id',
        [tenantId, spaceId]
      );

      return {
        sections: sections.map((row) => ({ id: Number(row.id), name: row.name, is_done: !!row.is_done_section })),
        labels: labels.map((row) => ({ id: Number(row.id), name: row.name, color: row.color })),
        // ponytail: `people` carries no username, so `@handle` never matches —
        // only a name does. Upgrade path: carry `username` on the people feed.
        // ponytail: and the directory is the WORKSPACE's, where the web offers
        // `adminsWhoCanView()` for the board — an @person without access to it
        // makes the server refuse the whole create (`AssigneeHasNoAccess`).
        // Upgrade path: per-space membership on the feed.
        users: (await storedPeople(host.db, tenantId)).map((one) => ({ id: one.id, name: one.name })),
      };
    },

    async create(board, payload) {
      // ⚠️ A PERSONAL SPACE THAT DOES NOT EXIST YET CANNOT BE MADE FROM HERE.
      // The web's `/personal/items` makes it on the way past; the queue has no
      // command that does, so the write is refused rather than guessed at.
      if (board.spaceId === null) {
        return { ok: false, answer: { error: undefined } };
      }

      // ⚠️ READ BEFORE THE FIRST AWAIT: a box closed and reopened over another
      // parent mid-write must not hand this create the new one's parent.
      // ponytail: per create, not per submit — a multi-line send rereads it
      // between lines (a local write takes ms). Upgrade: snapshot in the engine.
      const page = host.pageBoard();

      try {
        const space = await host.db.get<{ tenant_id: number }>('select tenant_id from spaces where id = ? limit 1', [board.spaceId]);

        if (!space) {
          return { ok: false, answer: { error: undefined } };
        }

        const tenantId = Number(space.tenant_id);
        const task = mapPayload(board, payload, page);

        // ⚠️ A LOCAL PARENT IS RENAMED BY THE DRAIN (`adopt()`); its token finds it.
        if (task.parentTaskId != null && task.parentTaskId < 0 && page?.parentClientToken) {
          task.parentTaskId = await realIdFor(host.db, tenantId, page.parentClientToken) ?? task.parentTaskId;
        }

        const written = await write(tenantId, task);

        if (written.mintedLocalId === null) {
          return { ok: false, answer: { error: undefined } };
        }

        minted.set(written.mintedLocalId, { tenantId, clientToken: written.clientToken });

        // ⚠️ A `remind …` TOKEN IS A SECOND COMMAND, queued on the temp id the
        // way `commands.ts` and `remindersImport.ts` do — the create carries none.
        if (payload.reminders && payload.reminders.length > 0) {
          await setReminders(host.db, tenantId, written.mintedLocalId, payload.reminders);
        }

        return { ok: true, answer: { success: true, task_id: written.mintedLocalId } };
      } catch (error) {
        return failed(error);
      }
    },

    async undo(taskId) {
      const made = minted.get(taskId);

      if (!made) {
        return { ok: false, answer: {} };
      }

      try {
        // ⚠️ THE REAL ID ONCE A DRAIN HAS SETTLED THE CREATE, the local one
        // until then — a delete of `-seq` after `adopt()` deletes nothing.
        const real = made.clientToken === null ? null : await realIdFor(host.db, made.tenantId, made.clientToken);

        await deleteTask(host.db, made.tenantId, real ?? taskId);
        host.changed();

        return { ok: true, answer: { success: true } };
      } catch (error) {
        return failed(error);
      }
    },

    async attach(taskId, file) {
      const made = minted.get(taskId);

      // An absent `error` is the engine's own "Could not save", in the
      // reader's language — this module has no words of its own.
      if (!host.attach || !made || made.clientToken === null) {
        return { success: false };
      }

      return host.attach({ tenantId: made.tenantId, localId: taskId, clientToken: made.clientToken }, file);
    },

    notifyTaskCreated: () => host.changed(),
    notifyTaskUpdated: () => host.changed(),

    openTask(taskId) {
      const made = minted.get(taskId);

      if (made) {
        host.openTask({ tenantId: made.tenantId, id: taskId, clientToken: made.clientToken });
      }
    },

    draft: host.draft ?? {
      read: () => held,
      write: (json) => { held = json; },
      clear: () => { held = null; },
    },

    locale: () => host.locale(),
    weekStart: () => host.weekStart?.() ?? 1,
    suggest: (term) => completedSuggestions(host.db, term),
    newToken: () => mintClientToken(host.random),
    pageBoardId: () => host.pageBoard()?.spaceId ?? null,
  };
}
