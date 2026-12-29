import type { Db } from '@piju/core/store/db';
import { append, type Appended } from '@piju/core/store/queue';
import { realIdFor } from '@piju/core/store/store';
import { mintClientToken } from '@piju/core/wire/batch';
import type { ReminderSpec } from '@piju/core/store/reminders';
import { dependencyWalk, normaliseField, REFUSE, shareABoard } from '@piju/core/store/apply';
import { parse } from '@piju/ui/components/app/quickAdd/parse';
import { payloadFor } from '@piju/ui/components/app/quickAdd/quickAddCalc';
import type { Parsed } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import { quickAddChrome } from '@piju/ui/generated/quick-add';
import { mineLabels } from '@piju/ui/mine-labels';
import { sectionIdsWith } from '../../../../resources/js/web/app/mine/boardColumns';
import { t } from '../../../../resources/js/web/t';
import { publishedRegion } from '../region';
import { arrangeHome, assignTask, logTime, completeTask, completeTimeBlock, convertType, createNote, createTask, createTimeBlock, deleteComment, deleteNote, deleteTask, deleteTimeBlock, dependOn, editComment, editNote, editTask, followTask, linkSpace, moveTask, moveTimeBlock, pinNote, pinSpace, placeTask, reactToComment, removeAttachment, reopenTask, resetHome, resizeTimeBlock, sayOnTask, scheduleTask, setDayPriority, setHomeSpace, setMineLabels, setReminders, setTaskField, setTaskFlags, setTaskFollower, setWeekIntentions, unlinkSpace,
  type CreateBlockInput, type Edits, type Move, type NewNote, type NewTask, type NoteEdits, type Schedule } from '@piju/core/actions/write';

export type NewDesktopTask = Pick<NewTask, 'title' | 'spaceId'> & Partial<Omit<NewTask, 'title' | 'spaceId'>>;
type TaskTarget = { tenantId: number; taskId: number };
export type DesktopCommand =
  // `schedule`: what the create cannot carry (a start, a reminder) — queued on the new row right after it.
  | { type: 'task.create'; tenantId: number; task: NewDesktopTask; schedule?: Schedule }
  // `fork`: description text a live room never stored, refused, the server keeps it as a comment (`onForkKept`, never the tray; collab plan P6).
  | (TaskTarget & { type: 'task.update'; edits: Edits; base?: Record<string, string | null>; fork?: true })
  | (TaskTarget & { type: 'task.complete' | 'task.reopen' })
  // `subtasks` is the delete dialog's answer about the children
  // `deletePreview()` asks about; absent when there was nothing to ask.
  | (TaskTarget & { type: 'task.delete'; subtasks?: 'delete' | 'promote' })
  | (TaskTarget & { type: 'task.schedule'; schedule: Schedule })
  | (TaskTarget & { type: 'task.assign'; assigneeId: number | null })
  | (TaskTarget & { type: 'task.labels'; labelIds: number[] })
  | (TaskTarget & { type: 'task.move'; move: Move })
  // My tasks' own arrangement: a section of the reader's personal board (any
  // workspace's task may sit there; its board link never moves), and the
  // reader's own labels — core's `placeTask` / `setMineLabels`.
  | (TaskTarget & { type: 'task.place'; sectionId: number | null; afterId?: number | null; beforeId?: number | null })
  | (TaskTarget & { type: 'task.mine_labels'; labelIds: number[] })
  // The reader's own reminders, the whole set — core's `setReminders`.
  | (TaskTarget & { type: 'task.reminders'; reminders: ReminderSpec[] })
  // The reader's own pin, snooze or someday — core's `setTaskFlags` (throws
  // `PinLimitReached` past twelve live pins, before anything is queued).
  | (TaskTarget & { type: 'task.flags'; flags: { pinned?: boolean | null; snoozed_until?: string | null; parked?: boolean | null } })
  // One custom field's answer — core's `setTaskField`; '' clears it.
  | (TaskTarget & { type: 'task.field'; fieldId: number; value: string })
  // The row menu's "Convert to" kinds; Subtask/Note/Space are online verbs
  // (`actions/rowMenuPort.ts`), never queued.
  | (TaskTarget & { type: 'task.convert'; kind: 'task' | 'milestone' | 'approval' })
  // The row menu's "Add to space" — core's queued `linkSpace`.
  | (TaskTarget & { type: 'task.link'; spaceId: number; includeSubtasks?: boolean })
  // The drawer's spaces chip: make a board the home, or take the task off one.
  | (TaskTarget & { type: 'task.set_home' | 'task.unlink'; spaceId: number })
  // Followers and dependencies (2s): `on` is the wanted state, never a toggle.
  | (TaskTarget & { type: 'task.follow'; on: boolean })
  | (TaskTarget & { type: 'task.followers'; personId: number; on: boolean })
  // `taskId` waits for `blockerId` — the drawer's "Blocking" side names the other task as `taskId`.
  | (TaskTarget & { type: 'task.depend'; blockerId: number; on: boolean })
  // The drawer's Log row (`POST /items/{id}/time`) — one entry per press, its own token.
  | (TaskTarget & { type: 'task.log_time'; minutes: number; entryDate: string; note?: string })
  // An approval's decision (`POST /items/{id}/approve`) and a time entry withdrawn (`/time/{id}/delete`).
  | (TaskTarget & { type: 'task.approve'; outcome: 'approved' | 'changes_requested' | 'rejected' })
  | { type: 'time.delete'; tenantId: number; entryId: number }
  | (TaskTarget & { type: 'comment.create'; body: string; personal?: boolean })
  // ⚠️ NO `taskId`, THE SAME SHAPE `note.update`/`note.delete` TAKE. Neither
  // command names a task — `editComment`/`deleteComment` resolve by
  // `commentId` alone — so `TaskTarget` would ask for a field the write
  // never reads.
  | { type: 'comment.update'; tenantId: number; commentId: number; body: string }
  | { type: 'comment.delete'; tenantId: number; commentId: number }
  | { type: 'comment.react'; tenantId: number; commentId: number; emoji: string; on: boolean }
  // ⚠️ NO `taskId` HERE EITHER, `comment.update`'s OWN REASON. An attachment
  // id is the server's own — nothing this device could upload ever mints
  // one, so `removeAttachment` resolves by `attachmentId` alone.
  | { type: 'attachment.delete'; tenantId: number; attachmentId: number }
  | { type: 'space.pin'; tenantId: number; spaceId: number; pinned: boolean }
  | { type: 'block.create'; tenantId: number; block: CreateBlockInput }
  | { type: 'block.move'; tenantId: number; blockId: number; blockDate: string; startTime: string }
  | { type: 'block.resize'; tenantId: number; blockId: number; durationMinutes: number; startTime?: string }
  | { type: 'block.delete'; tenantId: number; blockId: number }
  | { type: 'block.complete'; tenantId: number; blockId: number; done: boolean }
  | { type: 'note.create'; tenantId: number; spaceId: number; note: Omit<NewNote, 'spaceId'> }
  // `from`: the body the editor started from — sent as the edit's base, so a body somebody else moved forks (notes D3).
  // `fork`: text a live room never stored, kept as a copy whatever the base says (collab plan §4.5).
  | { type: 'note.update'; tenantId: number; noteId: number; edits: NoteEdits; from?: { body: string }; fork?: true }
  | { type: 'note.delete'; tenantId: number; noteId: number }
  | { type: 'note.pin'; tenantId: number; noteId: number; pinned: boolean }
  | { type: 'home.arrange'; tenantId: number; stacks: string[][] }
  | { type: 'home.reset'; tenantId: number }
  // Person-scoped, queued under the default workspace whatever `tenantId` is (core's `dayFocusTenant`). `tenantId` only has to
  // name a stored workspace for `admit()`: the senders stamp it (`DesktopWork`'s `dayFocusCommand`), or the linked task's own.
  // `task` is a synced task (id > 0); `null` unlinks.
  | { type: 'day.priority'; tenantId: number; day: string; title: string | null; task: { tenantId: number; id: number } | null }
  | { type: 'week.intentions'; tenantId: number; monday: string; titles: string[] }
  // A board's sections (3c). A create appends; `place` also queues the reorder
  // that puts it beside `anchorId` — the list's "Add section above/below".
  // `isDone` — the web Sections pane's own checkbox (`section.create`'s
  // `is_done_section`, already read by the server's `CreateSection` command
  // handler); absent is `false`, exactly as an unticked checkbox would send.
  | { type: 'section.create'; tenantId: number; spaceId: number; name: string; isDone?: boolean; place?: { anchorId: number; before: boolean; sectionIds: number[] } }
  | { type: 'section.rename'; tenantId: number; sectionId: number; name: string }
  | { type: 'section.reorder'; tenantId: number; spaceId: number; sectionIds: number[] }
  | { type: 'section.delete'; tenantId: number; sectionId: number }
  | { type: 'section.limit'; tenantId: number; sectionId: number; limit: number | null }
  | { type: 'section.done'; tenantId: number; sectionId: number; isDone: boolean }
  | { type: 'section.colour'; tenantId: number; sectionId: number; color: string | null }
  | { type: 'section.description'; tenantId: number; sectionId: number; description: string | null }
  // `POST /sections/{id}/duplicate`'s own body (`mineSectionDuplicateBody()`).
  | { type: 'section.duplicate'; tenantId: number; sectionId: number; body: Record<string, unknown> };

/** What `DesktopWork`'s `dayFocusCommand` takes: the person-scoped writes, with the workspace it stamps still to come. */
export type DayFocusWrite = Omit<Extract<DesktopCommand, { type: 'day.priority' }>, 'tenantId'> | Omit<Extract<DesktopCommand, { type: 'week.intentions' }>, 'tenantId'>;

export function taskActionNames(): readonly DesktopCommand['type'][] {
  return [
    'task.create', 'task.update', 'task.complete', 'task.reopen', 'task.move', 'task.place', 'task.mine_labels', 'task.reminders', 'task.flags', 'task.field', 'task.convert', 'task.link',
    'task.set_home', 'task.unlink', 'task.follow', 'task.followers', 'task.depend', 'task.log_time', 'task.approve', 'time.delete',
    'task.schedule', 'task.assign', 'task.labels', 'comment.create', 'comment.update', 'comment.delete', 'comment.react', 'attachment.delete', 'space.pin',
    'task.delete', 'block.create', 'block.move', 'block.resize', 'block.delete', 'block.complete',
    'note.create', 'note.update', 'note.delete', 'note.pin',
    'home.arrange', 'home.reset', 'day.priority', 'week.intentions',
    'section.create', 'section.rename', 'section.reorder', 'section.delete', 'section.limit', 'section.colour',
    'section.description', 'section.done', 'section.duplicate',
  ];
}

/**
 * An admission refused in words meant for the reader — `DesktopWork`'s
 * `command()` toasts `message` itself rather than its generic sentence.
 */
export class Refused extends Error {}

const executed = new Set<(command: DesktopCommand) => void>();

/** Run `listener` after every admitted command — a local `note.delete` closes its post-it window. */
export function afterCommand(listener: (command: DesktopCommand) => void): () => void {
  executed.add(listener);
  return () => { executed.delete(listener); };
}

/** Only core append writes: its transaction owns both the durable queue and overlay. */
export function createTaskActions({ db, locked, locale = 'en' }: { db: Db; locked(): boolean; today: string; locale?: string }) {
  let tail: Promise<unknown> = Promise.resolve();
  async function admit(command: DesktopCommand): Promise<Appended> {
    if (locked()) throw new Error(t('desktop_sign_in_again'));
    const tenant = command.tenantId;
    if (!await db.get('select tenant_id from workspaces where tenant_id = ?', [tenant])) throw new Error(t('desktop_workspace_unavailable'));
    if ('taskId' in command && !await db.get('select id from tasks where tenant_id = ? and id = ?', [tenant, command.taskId])) {
      throw new Error(t('shared_task_unavailable'));
    }
    if ('blockId' in command && !await db.get('select id from time_blocks where tenant_id = ? and id = ?', [tenant, command.blockId])) {
      throw new Error(t('desktop_time_block_unavailable'));
    }
    if (command.type === 'block.create' && command.block.taskId && !await db.get('select id from tasks where tenant_id = ? and id = ?', [tenant, command.block.taskId])) {
      throw new Error(t('shared_task_unavailable'));
    }
    if ('noteId' in command && !await db.get('select id from notes where tenant_id = ? and id = ?', [tenant, command.noteId])) {
      throw new Error(t('desktop_note_unavailable'));
    }
    if ('commentId' in command && !await db.get('select id from comments where tenant_id = ? and id = ?', [tenant, command.commentId])) {
      throw new Error(t('desktop_comment_unavailable'));
    }
    if ('attachmentId' in command && !await db.get('select id from attachments where tenant_id = ? and id = ?', [tenant, command.attachmentId])) {
      throw new Error(t('desktop_attachment_unavailable'));
    }
    if (command.type.startsWith('section.') && 'sectionId' in command && !await db.get('select id from sections where tenant_id = ? and id = ?', [tenant, command.sectionId])) {
      throw new Error(t('desktop_section_unavailable'));
    }
    const spaceId = command.type === 'task.create' ? command.task.spaceId : command.type === 'space.pin' || command.type === 'section.create' || command.type === 'section.reorder' ? command.spaceId : command.type === 'note.create' ? command.spaceId : command.type === 'task.move' ? command.move.spaceId : command.type === 'task.link' || command.type === 'task.set_home' ? command.spaceId : undefined;
    if (command.type === 'task.depend' && !await db.get('select id from tasks where tenant_id = ? and id = ?', [tenant, command.blockerId])) {
      throw new Error(t('shared_task_unavailable'));
    }
    if (spaceId !== undefined && !await db.get('select id from spaces where tenant_id = ? and id = ? and archived_at is null', [tenant, spaceId])) {
      throw new Error(t('desktop_space_unavailable'));
    }
    // Check again after asynchronous reads: a rejected credential may have parked meanwhile.
    if (locked()) throw new Error(t('desktop_sign_in_again'));
    switch (command.type) {
      case 'task.create': {
        // ⚠️ `parsed` SKIPS THE READER. The quick-add box already ran the
        // same grammar as it typed — `label_ids`, `new_labels` and `repeat`
        // on `command.task` are ITS answer — and re-reading the title here
        // would eat the day/time/priority words a second time, off a title
        // the box may have already stripped them from.
        if (command.task.parsed) {
          const title = command.task.title.trim();
          if (!title) throw new Error(t('desktop_enter_task_title'));
          // The four fields the reader would otherwise have filled in are
          // `NewTask`'s required `CaptureValues` — absent here means "the
          // box did not resolve one", the same claim `null` makes.
          const made = await createTask(db, tenant, {
            ...command.task,
            title,
            due_date: command.task.due_date ?? null,
            due_time: command.task.due_time ?? null,
            duration_minutes: command.task.duration_minutes ?? null,
            priority: command.task.priority ?? null,
          });
          if (command.schedule && Object.keys(command.schedule).length > 0 && made.mintedLocalId !== null) {
            await scheduleTask(db, tenant, made.mintedLocalId, command.schedule);
          }
          return made;
        }
        // An unparsed title (Plan's `onCreate`) goes through quick add's own
        // grammar and payload, with no space vocabulary: `#x` is a label to
        // find-or-create, an `@`, `/` or `>` stays in the title.
        const words = (quickAddChrome[locale] ?? quickAddChrome.en).quickWords;
        const read = payloadFor(parse(command.task.title, { now: new Date(), locale, words, weekStart: publishedRegion().first }) as unknown as Parsed, null);
        const title = read.title.trim();
        if (!title) throw new Error(t('desktop_enter_task_title'));
        const made = await createTask(db, tenant, {
          ...command.task,
          title,
          due_date: read.due_date ?? null,
          due_time: read.due_time ?? null,
          duration_minutes: read.duration_minutes ?? null,
          priority: read.priority ?? null,
          ...(read.repeat ? { repeat: read.repeat } : {}),
          ...(read.new_labels ? { new_labels: read.new_labels } : {}),
        });
        if (read.reminders && made.mintedLocalId !== null) {
          await setReminders(db, tenant, made.mintedLocalId, read.reminders);
        }
        return made;
      }
      case 'task.update': {
        const edits = command.edits;
        // ⚠️ REFUSED HERE, NOT QUEUED — `TaskDetail.tsx`'s own Save button
        // disables on an empty title client-side; a row cell has no such
        // gate, so an empty or over-long title must fail admission itself,
        // the same "nothing queued" rule scheduleTask's own callers rely on.
        if (typeof edits.title === 'string') {
          const title = edits.title.trim();
          if (!title) throw new Error(t('desktop_enter_task_title'));
          if (title.length > 255) throw new Error(t('desktop_title_too_long'));
          return editTask(db, tenant, command.taskId, { ...edits, title }, undefined, command.base, command.fork);
        }
        return editTask(db, tenant, command.taskId, edits, undefined, command.base, command.fork);
      }
      case 'task.complete': return completeTask(db, tenant, command.taskId);
      case 'task.reopen': return reopenTask(db, tenant, command.taskId);
      case 'task.schedule': return scheduleTask(db, tenant, command.taskId, command.schedule);
      case 'task.assign': return assignTask(db, tenant, command.taskId, command.assigneeId);
      case 'task.move': return moveTask(db, tenant, command.taskId, command.move);
      case 'task.place': return placeTask(db, tenant, command.taskId, command.sectionId, undefined, command);
      case 'task.mine_labels': return setMineLabels(db, tenant, command.taskId, command.labelIds);
      case 'task.reminders': return setReminders(db, tenant, command.taskId, command.reminders);
      case 'task.flags': return setTaskFlags(db, tenant, command.taskId, command.flags);
      case 'task.field': {
        // Refused here, with the server's words, rather than queued to die:
        // `TaskFieldService::normalise()`'s two refusals.
        const field = await db.get<{ name: string; type: string; options: string | null }>(
          'select name, type, options from field_definitions where tenant_id = ? and id = ?', [tenant, command.fieldId]);
        if (field && normaliseField(field.type, field.options, command.value) === REFUSE) {
          const words = mineLabels(locale);
          throw new Refused(field.type === 'select' ? words.fieldChoiceNotOffered(field.name) : words.fieldTakesType(field.name, field.type));
        }
        return setTaskField(db, tenant, command.taskId, command.fieldId, command.value);
      }
      case 'task.convert': return convertType(db, tenant, command.taskId, command.kind);
      case 'task.link': return linkSpace(db, tenant, command.taskId, command.spaceId, { includeSubtasks: command.includeSubtasks });
      case 'task.set_home': return setHomeSpace(db, tenant, command.taskId, command.spaceId);
      case 'task.unlink': return unlinkSpace(db, tenant, command.taskId, command.spaceId);
      case 'task.follow': return followTask(db, tenant, command.taskId, command.on);
      case 'task.followers': return setTaskFollower(db, tenant, command.taskId, command.personId, command.on);
      case 'task.depend': {
        // Refused here, with the server's words, rather than queued to die:
        // `TaskDependencyService::link()`'s refusals, over the same helpers the
        // store draws the link with.
        if (command.on) {
          const [waiting, blocker] = [command.taskId, command.blockerId];
          if (waiting === blocker) throw new Refused(t('desktop_task_self_depend'));
          if (!await shareABoard(db, tenant, waiting, blocker)) throw new Refused(t('desktop_task_depend_cross_space'));
          const upstream = await dependencyWalk(db, tenant, blocker, 'blockers');
          if (upstream === null || upstream.has(waiting)) throw new Refused(t('desktop_task_depend_loop'));
        }
        return dependOn(db, tenant, command.taskId, command.blockerId, command.on);
      }
      case 'task.log_time': return logTime(db, tenant, { taskId: command.taskId, minutes: command.minutes, entryDate: command.entryDate, note: command.note, clientToken: mintClientToken() });
      // No local apply (`apply.ts` DRAWS false): the queue row is the local record, read back by the drawer.
      case 'task.approve': return append(db, { tenantId: tenant, type: 'task.approve', args: { task_id: command.taskId, outcome: command.outcome } });
      case 'time.delete': {
        // A second press on the same entry queues nothing: the server would 404 the replay as a refusal.
        const already = await db.get<{ seq: number }>(
          "select seq from queue where tenant_id = ? and type = 'time.delete' and json_extract(args, '$.entry_id') = ?", [tenant, command.entryId]);
        if (already) return { seq: already.seq, collapsedInto: already.seq, mintedLocalId: null, clientToken: null };
        return append(db, { tenantId: tenant, type: 'time.delete', args: { entry_id: command.entryId } });
      }
      case 'task.labels': return append(db, { tenantId: tenant, type: 'task.labels', args: { task_id: command.taskId, label_ids: command.labelIds } });
      case 'comment.create': {
        const body = command.body.trim();
        if (!body) throw new Error(t('desktop_enter_comment'));
        return sayOnTask(db, tenant, command.taskId, body, undefined, undefined, [], command.personal === true);
      }
      case 'comment.update': {
        const body = command.body.trim();
        if (!body) throw new Error(t('desktop_enter_comment'));
        return editComment(db, tenant, command.commentId, body);
      }
      case 'comment.delete': return deleteComment(db, tenant, command.commentId);
      case 'comment.react': return reactToComment(db, tenant, command.commentId, command.emoji, command.on);
      case 'attachment.delete': return removeAttachment(db, tenant, command.attachmentId);
      case 'task.delete': return deleteTask(db, tenant, command.taskId, undefined, command.subtasks);
      case 'space.pin': return pinSpace(db, tenant, command.spaceId, command.pinned);
      case 'block.create': return createTimeBlock(db, tenant, command.block);
      case 'block.move': return moveTimeBlock(db, tenant, command.blockId, command.blockDate, command.startTime);
      case 'block.resize': return resizeTimeBlock(db, tenant, command.blockId, command.durationMinutes, command.startTime);
      case 'block.delete': return deleteTimeBlock(db, tenant, command.blockId);
      case 'block.complete': return completeTimeBlock(db, tenant, command.blockId, command.done);
      // A blank title is refused HERE and not drawn as one: the server gives
      // an empty title the product's translated word for an untitled note, so
      // a local row carrying '' would be a title this device invented and the
      // next pull would silently replace.
      case 'note.create': {
        const title = command.note.title.trim();
        if (!title) throw new Error(t('desktop_enter_note_title'));
        return createNote(db, tenant, { ...command.note, spaceId: command.spaceId, title });
      }
      case 'note.update': {
        const title = command.edits.title?.trim();
        if (command.edits.title !== undefined && !title) throw new Error(t('desktop_enter_note_title'));
        // An absent `title` stays absent — `editNote` reads `undefined` as "no
        // claim", which is what keeps a body autosave from renaming the note.
        return editNote(db, tenant, command.noteId, { ...command.edits, title }, undefined, command.from, command.fork);
      }
      case 'note.delete': return deleteNote(db, tenant, command.noteId);
      case 'note.pin': return pinNote(db, tenant, command.noteId, command.pinned);
      case 'home.arrange': return arrangeHome(db, tenant, command.stacks);
      case 'home.reset': return resetHome(db, tenant);
      case 'day.priority': return setDayPriority(db, command.day, command.title, command.task);
      case 'week.intentions': return setWeekIntentions(db, command.monday, command.titles);
      case 'section.create': {
        const name = sectionName(command.name);
        const made = await append(db, { tenantId: tenant, type: 'section.create', args: { space_id: command.spaceId, name, is_done_section: command.isDone ?? false } });
        const ids = command.place && sectionIdsWith(command.place.sectionIds.map(String), String(command.place.anchorId), command.place.before, -made.seq);
        if (ids) await append(db, { tenantId: tenant, type: 'section.reorder', args: { space_id: command.spaceId, section_ids: ids } });
        return made;
      }
      case 'section.rename': return append(db, { tenantId: tenant, type: 'section.rename', args: { section_id: command.sectionId, name: sectionName(command.name) } });
      case 'section.reorder': return append(db, { tenantId: tenant, type: 'section.reorder', args: { space_id: command.spaceId, section_ids: command.sectionIds } });
      case 'section.delete': return append(db, { tenantId: tenant, type: 'section.delete', args: { section_id: command.sectionId } });
      case 'section.limit': return append(db, { tenantId: tenant, type: 'section.limit', args: { section_id: command.sectionId, limit: command.limit } });
      case 'section.colour': return append(db, { tenantId: tenant, type: 'section.colour', args: { section_id: command.sectionId, color: command.color } });
      case 'section.description': return append(db, { tenantId: tenant, type: 'section.description', args: { section_id: command.sectionId, description: command.description } });
      case 'section.done': return append(db, { tenantId: tenant, type: 'section.done', args: { section_id: command.sectionId, is_done_section: command.isDone } });
      case 'section.duplicate': return append(db, { tenantId: tenant, type: 'section.duplicate', args: { ...command.body, section_id: command.sectionId } });
    }
  }
  return {
    execute(command: DesktopCommand) {
      const result = tail.then(() => admit(command));
      tail = result.catch(() => undefined);
      result.then(() => { executed.forEach(listener => listener(command)); }, () => {});
      return result;
    },
    async resolveTask(tenantId: number, id: number, clientToken?: string | null) {
      return id < 0 && clientToken ? (await realIdFor(db, tenantId, clientToken)) ?? id : id;
    },
  };
}
export type TaskActions = ReturnType<typeof createTaskActions>;

/** `SectionRequest`'s rule, refused here rather than queued to die: a name, at most 120. */
function sectionName(raw: string): string {
  const name = raw.trim();
  if (!name) throw new Error(t('desktop_enter_section_name'));
  // Characters, as Laravel's `max:120` counts them — not UTF-16 units.
  if ([...name].length > 120) throw new Error(t('desktop_section_name_too_long'));
  return name;
}
export async function createTaskOffline(actions: TaskActions, tenantId: number, task: NewDesktopTask) {
  const admitted = await actions.execute({ type: 'task.create', tenantId, task });
  return { id: admitted.mintedLocalId!, clientToken: admitted.clientToken! };
}
