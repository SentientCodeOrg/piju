/**
 * The desktop's host of the web's own drawer — `TaskDetailView`, the Tier A
 * view `resources/js/web/app/task/TaskSurface.tsx` mounts — built from core's
 * `Drawer` and this device's queue instead of Inertia props and `post()`.
 *
 * ⚠️ A HOST, NOT A SECOND DRAWER. Every section, popover and dialog is the
 * view's; this file only answers its props: the words (`taskDetailViewWords`
 * over the generated projection), the glyphs (Font Awesome, as the web's), the
 * rows off SQLite, and one queued command per write. The two slots the view
 * leaves open — the description box and the comment boxes — are `RichBox`.
 *
 * ⚠️ WHAT ONLY A SERVER CAN ANSWER IS READ ONLINE (desktop 2e), the web
 * drawer's own `GET /items/{id}` as `GET /api/v1/tasks/{id}` through the row
 * port: the activity list, the time list and the reader's run, the source,
 * comment pins and move targets. The access eye, merge, a new label, the
 * timer and Stop's time-block offer are the web's own endpoints on `/api/v1`
 * too. A time entry is logged and withdrawn, and an approval decided, through
 * the queue (`task.log_time`, `time.delete`, `task.approve`) — offline too;
 * no local table holds them, so the queue rows are read back over the last
 * read (`RowPort.queued`). Offline the rest says "Needs a connection" or is
 * not offered, as before. The ⋯ menu's links open the
 * web's page in the system browser, and say so only while offline.
 *
 * ⚠️ THE ⋯'S ONLINE VERBS GO THROUGH MY TASKS' ROW PORT (`actions/rowMenuPort.ts`)
 * — duplicate, follow-up, make a sub-task of, to note, to space, and the
 * transfer rows Add to board offers from the personal board — and a sub-task
 * row's ⋯ is My Tasks' own row menu (`MineRowMenu`), as the web's is `row.ts`.
 * Offline each says "Needs a connection" and sends nothing.
 *
 * ⚠️ `viewerCanEdit` IS `Drawer.canEdit !== false` — My Tasks' `mayEdit`
 * rule: a server that never sent `space_roles` cannot say, so the drawer
 * offers the edit and the server's refusal is the backstop. The same "unknown
 * is yes" reading answers a board's own row, comment moderation and completion.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { reminderNames } from '@piju/ui/schedule-labels';
import { createPortal } from 'react-dom';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { t as globalT } from '../../../../resources/js/lang/store.js';
import {
  TaskDetailView, type TaskDetailPickerOption, type TaskDetailSubtask, type TaskDetailSubtaskStep,
} from '@piju/ui/components/app/task/TaskDetailView';
import { mergeMoveLines, taskDetailViewWords } from '@piju/ui/components/app/task/taskDetailViewWords';
import { useOlderHistory } from '@piju/ui/components/app/task/useOlderHistory';
import type { TaskDetailAccessSpace, TaskDetailTimeRun } from '@piju/ui/components/app/task/TaskDetailView';
import type { MergeOption, MergePhase } from '@piju/ui/components/app/task/TaskDialogs';
import type { CommentItem } from '@piju/ui/components/app/task/CommentThread';
import type { AttachmentItem } from '@piju/ui/components/app/task/AttachmentList';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { attachmentItem } from '@piju/ui/components/app/task/attachmentItem';
import type { DependencyDirection } from '@piju/ui/components/app/task/DependencyList';
import type { TaskKind } from '@piju/ui/components/app/TaskRow';
import { taskDetailStrings } from '@piju/ui/generated/task-detail';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import type { DeletePreview, Drawer, LinkTarget, TaskField } from '@piju/core/view/drawer';
import { clockLabel, dayLabel } from '@piju/core/when/format';
import type { AttachedFile } from '@piju/core/view/notes';
import { useRegion } from '../region';
import type { Pickable } from '@piju/core/wire/attachments';
import { label as dueLabel, parse as parseDay } from '../chrome/dueLabel';
import { flash } from '../chrome/FlashHost';
import { offerCompleteOpenSubtasks } from './completeToast';
import { desktopLocale } from '../screens/workLabels';
import type { OpenLabels } from '../platform/attachments';
import { previewableKind, previewBlob as showPreview, previewSource, PREVIEW_SIZE_CAP_BYTES, THUMBNAIL_SIZE_CAP_BYTES } from './filePreviewHost';
import type { Card } from '@piju/core/view/cards';
import { post as postOnline } from '@piju/core/wire/online';
import type { ActResult, ActVerb, TaskDetail } from '@piju/core/wire/online';
import type { RowPort } from '../actions/rowMenuPort';
import { MineRowMenu, RowMenuDialogs, becomeElsewhere, placeFor, useRowMenuDismiss, useRowMenuFacts, type MadeRef, type RowMenuState } from './MineRowMenu';
import { loadEditorModule } from '../../../../resources/js/web/editorBox';
import { AddPicker, type AddPickerOption } from '../../../../resources/js/web/app/task/AddPicker';
import { reportContent } from '../../../../resources/js/web/reportContent';
import { TaskDialogHost } from '../../../../resources/js/web/app/task/TaskDialogHost';
import { RichBox, type RichBoxHandle } from '../rich/RichBox';
import { setBoxUploads } from '../../../../resources/js/web/rich/uploads';
import { ProseHtml, type DesktopProse } from '../rich/ProseHtml';
import { assignablePeople, type Person } from './mineRowRules';
import { useTaskSchedule, type ScheduleData, type SchedulePanel } from './TaskSchedule';
import { useTaskLive, type OpenLive } from '../live/taskLive';
import { desktopRoom, outboxDrained, watchesRooms } from '../live/room';
import type { Db } from '@piju/core/store/db';
import type { FreshTask } from '@piju/core/store/freshNote';
import { onForkKept } from '@piju/core/store/queue';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import type { Transport } from '@piju/core/wire/types';
import { Button, DeleteConfirmHost, plural, useWorkStyles, type ActionChoices, type TaskGestures, type TaskNavigation, type TaskRef, type WorkLabels } from './shared';
import type { DesktopCommand } from '../actions/commands';
import { scheduleChanges } from '@piju/core/when/draft';
import { SCHEDULE_GLYPHS } from '../../../../resources/js/web/app/schedule/glyphs';
import { clockText, runSeconds, formatTimeAmount, parseTimeAmount, startDayOf } from '../../../../resources/js/web/app/task/TaskTimeAmount';
import { armSubtaskDrag } from '../../../../resources/js/web/app/task/subtaskDrag';
import { growTitle, usePopoverDismiss, useReactionPalette } from '../../../../resources/js/web/app/task/drawerHost';
import { DESKTOP_BASE_URL } from '../session/session';
import { contextPoint } from '../chrome/contextMenu';
import { usePersonPhotos, type FetchPersonPhoto } from '../chrome/personPhotos';

/**
 * Only touched fields are present; untouched fields follow each fresh projection.
 *
 * ⚠️ HELD BY `DesktopWork`, OUTSIDE EVERY PROJECTION, so no revision can take
 * a half-typed title, a comment, an open comment edit or the schedule panel's
 * draft with it. `schedule` is the whole open panel — see `TaskSchedule.tsx`.
 * `editComment` is one entry: one comment is open for editing at a time.
 */
export interface TaskDraft { title?: string; description?: string; schedule?: SchedulePanel; comment?: string; commentPersonal?: boolean; editComment?: { id: number; body: string } }

/**
 * The draft once `command` is admitted: only the values it actually carried
 * are cleared — typing while admission awaits SQLite must not erase a newer,
 * still-unsaved draft. Main's own admission (`DesktopWork`) and a task
 * window's (`taskWindow.tsx`) alike.
 */
export function admittedDraft<D extends TaskDraft & { body?: string; newNote?: string }>(remaining: D, command: DesktopCommand): D {
  if (command.type === 'task.update') {
    if (remaining.title?.trim() === command.edits.title) delete remaining.title;
    if (remaining.description !== undefined && (remaining.description || null) === command.edits.description) delete remaining.description;
  } else if (command.type === 'note.update') {
    // The note editor sends both boxes verbatim, so the comparison is
    // the plain one: `admit()` is where a title is trimmed.
    if (remaining.title === command.edits.title) delete remaining.title;
    if (remaining.body === command.edits.body) delete remaining.body;
  } else if (command.type === 'note.create') {
    if (remaining.newNote?.trim() === command.note.title) delete remaining.newNote;
    // ⚠️ THE BODY TOO — item 6 of the adversarial review. Left
    // uncleared, the NEXT compose (a fresh mount, `draftKey` back to
    // `notes:list`) seeded itself from the body the note JUST
    // WRITTEN had, because `RichBox`'s `draft` prop is this same
    // field and nothing had told it the create it belonged to had
    // already landed.
    if (remaining.body === command.note.body) delete remaining.body;
  } else if (command.type === 'comment.create') {
    if (remaining.comment?.trim() === command.body) { delete remaining.comment; delete remaining.commentPersonal; }
  } else if (command.type === 'comment.update') {
    // The edit box closes with the save it just admitted — never a
    // newer one typed while this awaited SQLite, `comment.create`'s
    // own guard above.
    if (remaining.editComment?.id === command.commentId && remaining.editComment.body.trim() === command.body) {
      delete remaining.editComment;
    }
  } else if (command.type === 'comment.delete') {
    // A binned comment cannot still be open for editing.
    if (remaining.editComment?.id === command.commentId) delete remaining.editComment;
  // Clearing the schedule draft is what SHUTS the panel, and it goes
  // only when the patch it would send now is still the one that was
  // admitted: a reader who kept editing while SQLite caught up keeps
  // both the panel and the newer edit. Key order agrees because both
  // sides are scheduleChanges()'s own output.
  } else if (command.type === 'task.schedule' && remaining.schedule !== undefined
    && JSON.stringify(scheduleChanges(remaining.schedule.base, remaining.schedule.draft)) === JSON.stringify(command.schedule)) {
    delete remaining.schedule;
  }
  return remaining;
}

/** The drawer's own reads beside `Drawer` — `localProjection.ts`'s `panel`. */
export interface TaskPanelReads {
  fields: TaskField[];
  /** Sub-task ids in sibling order. */
  order: number[];
  /** Where "Add to board" may put it. */
  targets: LinkTarget[];
  me: number | null;
  team: Person[];
  /** Whether the task's home is the reader's own board. */
  personal: boolean;
  /** What a dependency may name — `TaskController::dependencyOptions()`'s list, off the store. */
  blockers: { id: number; title: string; open: boolean; section: string | null }[];
  /** A board removal the server asked about (`needs_confirm`): the buried row, and who would lose sight. */
  unlinkAsk?: { deadId: number; names: string[] } | null;
}

/** The desktop's host extras beside the web's props: the connection, My Tasks, and the answer to a board removal's question. */
interface HostExtras {
  /** The ⋯'s online verbs and the sub-task rows' own menu — My Tasks' row port. Absent, neither is offered. */
  rowPort?: RowPort;
  onMade?(made: MadeRef): void;
  /** A transfer took this task out of this workspace: the drawer goes — if it still shows that task. */
  onLeave?(task: TaskRef): void;
  /** Whether the server is reachable — the ⋯ menu's browser links need it. */
  online?: boolean;
  /** A sync is running: the drawer's server read waits until it settles. */
  syncing?: boolean;
  /** "Personal task" — the web's `/mine`. */
  onOpenMine?(): void;
  /** `removeAnyway()` (true) or `leaveIt()` (false) on the buried unlink. */
  onUnlinkAnswer?(deadId: number, remove: boolean): Promise<void> | void;
  /** The socket for "is writing…" notices (`live/`); absent, none are drawn or sent. */
  openLive?: OpenLive;
  /**
   * The description's live room (collab plan P6): the account's transport asks for a ticket, and the
   * outbox must hold nothing of this task first — `db` is main's own store, `drained` a task window's
   * question to main. Absent either way, the box is today's editor.
   */
  transport?: Transport;
  db?: Db;
  drained?(): Promise<boolean>;
  /** A store of the room landed: the local row takes it, as a pull would (`writeFreshTask`). */
  takeFresh?(task: FreshTask): Promise<boolean>;
}

/** `lang/{locale}/app.php`'s `js` group, as far as the generated projection carries it. */
export function drawerWords(locale: string) {
  const strings = taskDetailStrings[locale] ?? taskDetailStrings.en;
  const t = (key: string, params: Record<string, string | number> = {}): string =>
    Object.entries(params).reduce((text, [name, value]) => text.replaceAll(`:${name}`, String(value)), strings[key] ?? key);
  return { t, tChoice: (key: string, count: number) => plural(t(key), count) };
}

/** The rich editor's module — the reaction grid reads its `EMOJI` (`useReactionPalette`). */
const loadEditor = loadEditorModule;

/** Font Awesome, as the web draws every drawer glyph — `TaskSurface.tsx`'s own `icon`. */
const icon = (glyph: string): ReactNode => <i className={glyph} aria-hidden="true" />;

type PickerKind = 'people' | 'assignee' | 'labels' | 'boards' | DependencyDirection;

export function DesktopTaskPanel({ data, panel, today, labels, inPanel = false, onOpenTask, onOpenSpace, onCommand, busy, choices, draft = {}, onDraftChange,
  attachments = null, locale = desktopLocale(), onAttachFile, onDropFiles, dropHintForced, onOpenAttachment, onPreviewAttachment, onCachePreviewAsset, onLoadAttachmentThumbnail, onUploadFile, onPickUpload,
  onLoadPersonPhoto, deletion = null, prose = null, ...extras }: TaskNavigation & TaskGestures & HostExtras & {
  data: Drawer | null; labels: WorkLabels; choices?: ActionChoices;
  /** Drawn in `DrawerFrame` — the row keeps clear of its ✕ and the bands reach its edges, as `TaskSurface`'s panel frame. */
  inPanel?: boolean;
  /** `localProjection.ts`'s drawer reads; absent, the sections that need them draw empty. */
  panel?: TaskPanelReads | null;
  onOpenSpace?(spaceId: number): void;
  /** Core's `deletePreview()` — the delete dialog asks about sub-tasks off it. */
  deletion?: DeletePreview | null;
  /** The reader's own day — the schedule panel's calendar and quick picks are about it. */
  today: string;
  attachments?: AttachedFile[] | null; locale?: string;
  draft?: TaskDraft; onDraftChange?(patch: TaskDraft): void;
  /** Multipart, outside the queue on purpose — see `packages/core/wire/attachments.ts`. */
  onAttachFile?(taskId: number): Promise<boolean>;
  /** The whole-drawer drop zone's own upload — one call per dropped batch, `dragDropEnabled: false` on the main window (`tauri.conf.json`) is what lets a drop reach here at all. */
  onDropFiles?(taskId: number, files: File[]): Promise<void>;
  /**
   * A task window's own drop hint: `undefined` leaves the ring to the DOM
   * `dragenter`/`dragleave` listeners below (main, `dragDropEnabled: false`);
   * `true`/`false` drives the SAME ring directly, because a task window has
   * `dragDropEnabled: true` (Tauri's own default) and the browser never sees
   * a `dragenter` there — Rust does, and forwards it as `task:dragenter`/
   * `task:dragleave` (`taskWindow.tsx`).
   */
  dropHintForced?: boolean;
  onOpenAttachment?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<void>;
  /** The in-page preview's own bytes — image and PDF only, the same port Home's file card uses. Absent falls back to the native open. */
  onPreviewAttachment?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<Blob | null>;
  /** A previewed PDF written to disk, read back as `asset://` — null falls back to a `blob:` URL. */
  onCachePreviewAsset?(attachmentId: number, name: string, blob: Blob): Promise<string | null>;
  /**
   * An image tile's own thumbnail bytes — the web's default `previewUri`
   * (`/attachments/{id}/preview`) is a session-cookie route this webview
   * cannot use. Absent, or a null result, leaves the tile on its icon.
   */
  onLoadAttachmentThumbnail?(tenantId: number, attachment: { id: number; name: string }): Promise<Blob | null>;
  /** The description box's own paperclip and Image — online only, see `RichBox`. */
  onUploadFile?(taskId: number, file: Pickable): Promise<{ id: number; name: string }>;
  /** A task window's paperclip and Image: main picks and uploads (`chrome/taskWindows.ts`); null when nothing was chosen. */
  onPickUpload?(taskId: number, image: boolean): Promise<{ id: number; name: string } | null>;
  /**
   * A person's avatar URL (`people.avatar` — `api.v1.people.photo`, bearer
   * gated), fetched with the token and turned into a `data:` URL — the CSP's
   * one remote scheme. This is `session/runtime.ts`'s own `attachments.workspaceImage`
   * handed a person's URL instead of a workspace's; absent, every face falls
   * back to initials, as before this seam existed.
   */
  onLoadPersonPhoto?: FetchPersonPhoto;
  /** Names, notes and the `/` search for this task's board; null until read, and no editor draws before it. */
  prose?: DesktopProse | null;
}) {
  const styles = useWorkStyles();
  return <View style={styles.stack}>
    {data === null ? <Text style={styles.text}>{labels.missingTask}</Text> : <>
      {/* ⚠️ THE CREATE'S TOKEN, NOT THE ID: a create settling renames -3 to a
          real id under the reader, and a key on the id would rebuild the
          editor mid-sentence. A different task is a different drawer. */}
      <Host key={`${data.card.tenantId}-${data.clientToken ?? data.card.id}`} data={data} panel={panel ?? null} today={today} labels={labels} inPanel={inPanel}
        onOpenTask={onOpenTask} onOpenSpace={onOpenSpace} onCommand={onCommand} busy={busy} choices={choices} draft={draft}
        onDraftChange={onDraftChange} attachments={attachments} locale={locale} onAttachFile={onAttachFile} onDropFiles={onDropFiles} dropHintForced={dropHintForced}
        onOpenAttachment={onOpenAttachment} onPreviewAttachment={onPreviewAttachment} onCachePreviewAsset={onCachePreviewAsset}
        onLoadAttachmentThumbnail={onLoadAttachmentThumbnail} onUploadFile={onUploadFile} onPickUpload={onPickUpload} onLoadPersonPhoto={onLoadPersonPhoto} deletion={deletion} prose={prose} {...extras} />
    </>}
  </View>;
}

function Host({ data, panel, today, labels, inPanel, onOpenTask, onOpenFocus, onOpenSpace, onCommand, busy, choices, draft, onDraftChange, attachments, locale,
  onAttachFile, onDropFiles, dropHintForced, onOpenAttachment, onPreviewAttachment, onCachePreviewAsset, onLoadAttachmentThumbnail, onUploadFile, onPickUpload, onLoadPersonPhoto, deletion, prose, online = false, syncing = false, onOpenMine, onUnlinkAnswer, rowPort, onMade, onLeave, openLive, transport, db, drained, takeFresh }: TaskNavigation & TaskGestures & HostExtras & {
  data: Drawer; panel: TaskPanelReads | null; today: string; labels: WorkLabels; inPanel: boolean; choices?: ActionChoices; locale: string;
  draft: TaskDraft; onDraftChange?(patch: TaskDraft): void; attachments: AttachedFile[] | null; deletion: DeletePreview | null;
  prose: DesktopProse | null; onOpenSpace?(spaceId: number): void;
  onAttachFile?(taskId: number): Promise<boolean>;
  onDropFiles?(taskId: number, files: File[]): Promise<void>;
  dropHintForced?: boolean;
  onOpenAttachment?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<void>;
  onPreviewAttachment?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<Blob | null>;
  onCachePreviewAsset?(attachmentId: number, name: string, blob: Blob): Promise<string | null>;
  onLoadAttachmentThumbnail?(tenantId: number, attachment: { id: number; name: string }): Promise<Blob | null>;
  onUploadFile?(taskId: number, file: Pickable): Promise<{ id: number; name: string }>;
  /** A task window's paperclip and Image: main picks and uploads (`chrome/taskWindows.ts`); null when nothing was chosen. */
  onPickUpload?(taskId: number, image: boolean): Promise<{ id: number; name: string } | null>;
  onLoadPersonPhoto?: FetchPersonPhoto;
}) {
  const { t, tChoice } = drawerWords(locale);
  const words = taskDetailLabels(locale);
  const region = useRegion();
  const card = data.card;
  const tenantId = card.tenantId;
  const target = { tenantId, taskId: card.id };
  const stable = `${tenantId}-${data.clientToken ?? card.id}`;
  // A view with no `onCommand` is a read: nothing is offered.
  const writes = onCommand !== undefined && onDraftChange !== undefined;
  const canEdit = writes && data.canEdit !== false;
  const canComment = writes && data.canComment !== false;
  const me = panel?.me ?? data.me ?? null;
  // `viewer_can_complete` (`TaskController.php:460-465`): an editor, or the person it is assigned to.
  // Live notices ask for rights KNOWN to be yes — "unknown is yes" is for drawing controls, not for joining or whispering.
  const mayEdit = writes && data.canEdit === true;
  const mayComment = writes && data.canComment === true;
  const doing = useTaskLive(openLive, online && me !== null && card.id > 0 && (data.canEdit === true || data.canComment === true)
    ? { spaceId: card.spaceId, taskId: card.id, viewerId: me } : null, by => panel?.team.find(person => person.id === by)?.name);
  // The text each box last held: `RichBox`'s `onDraft` also fires on blur, commit and restore, and only a change is a keystroke.
  const seen = useRef({ description: draft.description ?? data.description ?? '', comment: draft.comment ?? '' });
  // D9: a reader who may not write watches the description's room in a read-only box, where this device runs one.
  // The server kept this description's fork as a comment (collab P8 review S4): the box takes its text back.
  const [forkKept, setForkKept] = useState(0);
  useEffect(() => onForkKept((tenant, task) => { if (tenant === tenantId && task === card.id) setForkKept(n => n + 1); }), [tenantId, card.id]);
  const watches = !canEdit && Boolean(prose && online && transport && (db || drained) && card.id > 0 && watchesRooms());
  const canComplete = canEdit || (writes && me !== null && card.assignedTo === me);
  const needsConnection = t('mobile_needs_connection');
  /** One queued write; `false` is a refusal `DesktopWork` has already said out loud. */
  const send = (command: DesktopCommand): Promise<boolean> => Promise.resolve(onCommand?.(command)).then(ok => ok !== false);
  const offline = () => flash(needsConnection, 'danger');
  // `taskOpenLink()` — the web's own address for this task; a row this device made has none yet.
  const webLink = (path: string) => (card.id < 0 ? null : `${DESKTOP_BASE_URL}${path}`);
  const inBrowser = (path: string) => () => {
    if (!online) { offline(); return; }
    const url = webLink(path);
    if (url === null) flash(t('mobile_wait_for_sync'), 'danger');
    else void openUrl(url).catch(() => flash(t('save_failed'), 'danger'));
  };
  /** One online verb through the row port — "Needs a connection" offline, and nothing sent. */
  const viaServer = <V extends ActVerb>(on: Card, verb: V, body: Record<string, unknown> = {}): Promise<ActResult<V> | null> => {
    if (!online || !rowPort) { offline(); return Promise.resolve(null); }
    return rowPort.online(on, verb, body).then(made => { if (made) reread(); return made; });
  };
  /** The same for a write whose path names no task — a comment's pin, the reader's timer. */
  const viaPath = (path: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> => {
    if (!online || !rowPort) { offline(); return Promise.resolve(null); }
    return rowPort.post(card, path, body).then(made => { if (made) reread(); return made; });
  };
  // `TaskSurface`'s `onActs`: the copy, or the follow-up, opens.
  const onAct = (key: string) => {
    void viaServer(card, key === 'duplicate' ? 'duplicate' : 'follow-up').then(made => { if (made) onMade?.({ kind: 'task', tenantId, id: made.task_id }); });
  };
  // `onConvertToNote()`/`onConvertToSpace()`: asked first, then said, and on to what it became.
  const toElsewhere = (on: Card, verb: 'to-note' | 'to-space') => becomeElsewhere(viaServer, on, verb, onMade, locale);
  const copyLink = () => {
    const url = webLink(`/items/${card.id}/open`);
    if (url === null) { flash(t('mobile_wait_for_sync'), 'danger'); return; }
    void navigator.clipboard?.writeText(url).then(() => flash(t('link_copied'), 'success')).catch(() => {});
  };

  const [picker, setPicker] = useState<PickerKind | null>(null);
  // The ⋯'s online asks: the parent list, the note/space confirm, a transfer's confirm.
  const [parentPick, setParentPick] = useState<{ loading: boolean; options: AddPickerOption[] } | null>(null);
  const [converting, setConverting] = useState<'note' | 'space' | null>(null);
  const [transfers, setTransfers] = useState<TaskDetailPickerOption[]>([]);
  const [transferAsk, setTransferAsk] = useState<TaskDetailPickerOption | null>(null);
  const openParents = () => {
    if (!online || !rowPort) { offline(); return; }
    setParentPick({ loading: true, options: [] });
    rowPort.parents(card).then(
      options => setParentPick(was => was && { loading: false, options: options.map(option => ({ id: option.id, label: option.title })) }),
      () => setParentPick(was => was && { loading: false, options: [] }),
    );
  };
  // Add to board: the local boards, and — asked of the server, online — the company boards a personal task may transfer to.
  // Only the latest open's answer lands — an earlier, slower one would put stale rows under a newer list.
  const boardsAsked = useRef(0);
  const openBoards = () => {
    setPicker('boards');
    setTransfers([]);
    const asked = ++boardsAsked.current;
    if (!online || !rowPort) return;
    rowPort.spaces(card).then(answer => asked === boardsAsked.current && setTransfers(answer.transfer_spaces.map(option => ({
      id: option.id, label: option.name, transfer: true, workspace: option.workspace ?? null, workspaceId: option.workspace_id ?? null,
      teams: Array.isArray(option.teams) ? option.teams : [],
    }))), () => undefined);
  };
  const [includeSubtasks, setIncludeSubtasks] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [deletingComment, setDeletingComment] = useState<number | null>(null);
  const [deletingFile, setDeletingFile] = useState<number | null>(null);
  const [attaching, setAttaching] = useState(false);
  // ⚠️ THE WHOLE DRAWER IS THE DROP ZONE, ported (not imported) from the
  // web's `AttachmentUploader.tsx` — that component's own upload is a
  // session-cookie fetch this device has no cookie for, and its own React
  // tree is Tier B, web-only. `.piju-task-panel-box` is the SAME class
  // `DrawerFrame.tsx` already renders and `resources/css/task-panel.css`
  // (already imported by the desktop, `styles.css:13`) already styles
  // `.is-dropping` and `.piju-task-drop-ring` for — nothing new to draw, only
  // the listeners the web's own effect keeps.
  //
  // ⚠️ ONLY WHEN `inPanel` — the web's own rule (`AttachmentUploader.tsx`'s
  // own docblock: "the task's own page keeps its zone… nothing but the zone
  // takes a drop"). The full-page view draws its OWN dropzone instead, below.
  //
  // ⚠️ BOUND ONCE, NOT ON EVERY RENDER — `onDropFiles` is a fresh closure
  // from `DesktopWork.tsx` on every one of ITS renders (a sync tick, a
  // keystroke elsewhere), and re-running this effect on every one of those
  // tore the listeners down and rebuilt them, which read as the drag-over
  // ring flickering mid-drag. The deps below are the two things that
  // actually change what should be BOUND — whether a fetcher exists at all,
  // and whether this is the panel — never a per-render identity; everything
  // the handlers need that DOES change per render (`canComment`, `writes`,
  // `attaching`, the task id, `onDropFiles` itself) is read off `dropRef` at
  // drop time instead, the web's own "handlers in refs, bound once" shape.
  const dropRef = useRef({ onDropFiles, taskId: card.id, canComment, writes, attaching });
  useEffect(() => { dropRef.current = { onDropFiles, taskId: card.id, canComment, writes, attaching }; });
  const [dropRing, setDropRing] = useState<{ top: number; left: number; width: number; height: number; radius: string } | null>(null);
  const hasOnDropFiles = onDropFiles !== undefined;
  useEffect(() => {
    if (!hasOnDropFiles || !inPanel) return undefined;
    // A ref, not `document.querySelector` — this node sits inside the panel
    // box whichever of the two `DesktopTaskPanel` call sites drew it.
    const panelBox = subtaskList.current?.closest<HTMLElement>('.piju-task-panel-box') ?? null;
    if (panelBox === null) return undefined;

    let depth = 0;
    const hasFiles = (event: DragEvent): boolean =>
      Array.prototype.indexOf.call(event.dataTransfer?.types ?? [], 'Files') !== -1;

    const paint = (on: boolean): void => {
      panelBox.classList.toggle('is-dropping', on);
      if (!on) { setDropRing(null); return; }
      const at = panelBox.getBoundingClientRect();
      setDropRing({ top: at.top, left: at.left, width: at.width, height: at.height, radius: window.getComputedStyle(panelBox).borderRadius });
    };

    const onEnter = (event: DragEvent): void => { if (!hasFiles(event)) return; event.preventDefault(); depth += 1; paint(true); };
    const onOver = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (event: DragEvent): void => { if (!hasFiles(event)) return; depth = Math.max(0, depth - 1); if (depth === 0) paint(false); };
    const onDrop = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      paint(false);
      const { onDropFiles: current, taskId, canComment: allowed, writes: canWrite, attaching: busy } = dropRef.current;
      // Writes locked, no commenting right, or a batch already draining —
      // the same three gates the "Add files" button already keeps (`disabled={busy || attaching}`, `canComment`).
      if (!current || !allowed || !canWrite || busy) return;
      const files = event.dataTransfer?.files;
      if (files === undefined || files.length === 0) return;
      setAttaching(true);
      void current(taskId, Array.from(files)).finally(() => setAttaching(false));
    };

    panelBox.addEventListener('dragenter', onEnter);
    panelBox.addEventListener('dragover', onOver);
    panelBox.addEventListener('dragleave', onLeave);
    panelBox.addEventListener('drop', onDrop);

    return () => {
      setDropRing(null);
      panelBox.classList.remove('is-dropping');
      panelBox.removeEventListener('dragenter', onEnter);
      panelBox.removeEventListener('dragover', onOver);
      panelBox.removeEventListener('dragleave', onLeave);
      panelBox.removeEventListener('drop', onDrop);
    };
  }, [hasOnDropFiles, inPanel]);
  // A task window's own ring: `dropHintForced` drives the SAME `.is-dropping`
  // class and `dropRing` the effect above paints from `dragenter`/`dragleave`
  // — see `dropHintForced`'s own docblock on why the DOM listeners never fire there.
  useEffect(() => {
    if (dropHintForced === undefined || !inPanel) return undefined;
    const panelBox = subtaskList.current?.closest<HTMLElement>('.piju-task-panel-box') ?? null;
    if (panelBox === null) return undefined;
    panelBox.classList.toggle('is-dropping', dropHintForced);
    if (!dropHintForced) { setDropRing(null); return undefined; }
    const at = panelBox.getBoundingClientRect();
    setDropRing({ top: at.top, left: at.left, width: at.width, height: at.height, radius: window.getComputedStyle(panelBox).borderRadius });
    return () => { panelBox.classList.remove('is-dropping'); };
  }, [dropHintForced, inPanel]);
  // The full page's own dropzone (`!inPanel`) — a plain React drag handler
  // on the label itself, the same shape `AttachmentUploader.tsx`'s own
  // `!inPanel` branch keeps, not the whole-panel listener above.
  const [zoneDragOver, setZoneDragOver] = useState(false);
  const zoneDragDepth = useRef(0);
  const dropInputId = `task-attachment-input-${card.id}`;
  const hasFilesReact = (event: { dataTransfer: DataTransfer }): boolean =>
    Array.prototype.indexOf.call(event.dataTransfer.types, 'Files') !== -1;
  const runDrop = (fileList: File[]): void => {
    if (!onDropFiles || !canComment || !writes || attaching || fileList.length === 0) return;
    setAttaching(true);
    void onDropFiles(card.id, fileList).finally(() => setAttaching(false));
  };
  // One feed, oldest first like `TaskSurface`'s; the filter is the reader's saved one once the server has said it.
  const [newestFirst, setNewestFirst] = useState(false);
  const [filterChoice, setFilterChoice] = useState<'all' | 'comments' | null>(null);
  // The sub-task composer: the title is read at submit, the rest is drawn.
  // `when` is the rest of the line's schedule, `TaskSurface`'s `composerSchedule`.
  const composerTitle = useRef('');
  const unscheduled = { start_date: null, due_time: null, duration_minutes: null, reminder_offset_minutes: null };
  const [composer, setComposer] = useState<{
    due: string | null; when: { start_date: string | null; due_time: string | null; duration_minutes: number | null; reminder_offset_minutes: number | null };
    panel?: SchedulePanel; assignee: { id: number; label: string } | null; reset: number; busy: boolean;
  }>({ due: null, when: unscheduled, assignee: null, reset: 0, busy: false });

  // ── what only the server knows ─────────────────────────────────────────
  // The web drawer's own read. Asked again only when something it shows can
  // have changed — another task, the task's own `updated_at` (a pull), the
  // comments it pins, the queue for it draining, or this drawer's own online
  // act (`reads`) — never on a bare revision, never mid-sync, never while this
  // task still has writes queued (the server's copy is behind this device's).
  const [server, setServer] = useState<TaskDetail | null>(null);
  const readAt = useRef(0);
  const [reads, setReads] = useState(0);
  const reread = () => setReads(was => was + 1);
  const held = data.heldSince !== null && data.heldSince !== undefined;
  // The queue rows no local table applies — an approval and time entries withdrawn —
  // read back on every revision (a local query), and drawn over the last read.
  const [queued, setQueued] = useState<{ outcome: string | null; deletedEntries: number[] }>({ outcome: null, deletedEntries: [] });
  // ⚠️ AND WHAT HAS LEFT THE QUEUE BUT NOT YET COME BACK IN A READ. A drained row is
  // on the server; the last read predates it. Held until a read ASKED with nothing
  // queued has landed — or the old status and the withdrawn entry would flicker back.
  const [carried, setCarried] = useState<{ outcome: string | null; deletedEntries: number[] }>({ outcome: null, deletedEntries: [] });
  useEffect(() => {
    if (!rowPort) return undefined;
    let live = true;
    rowPort.queued(card).then(answer => {
      if (!live) return;
      setQueued(answer);
      setCarried(was => ({
        outcome: answer.outcome ?? was.outcome,
        deletedEntries: [...new Set([...was.deletedEntries, ...answer.deletedEntries])],
      }));
    }, () => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowPort, data]);
  // Once those rows have gone (the server has them), the read is asked again.
  const readKey = `${online}|${card.id}|${card.updatedAt ?? ''}|${data.comments.map(comment => comment.id).join(',')}|${reads}|${queued.outcome ?? ''}|${queued.deletedEntries.join(',')}`;
  const readFor = useRef<string | null>(null);
  useEffect(() => {
    if (!online || !rowPort || card.id < 0 || syncing || held || readFor.current === readKey) return undefined;
    readFor.current = readKey;
    let live = true;
    let landed = false;
    const askedEmpty = queued.outcome === null && queued.deletedEntries.length === 0;
    rowPort.detail(card).then(answer => {
      landed = true;
      if (!live) return;
      readAt.current = Date.now();
      setServer(answer);
      // This read was asked after every queued row had gone: it holds them now.
      if (askedEmpty) setCarried({ outcome: null, deletedEntries: [] });
    }, () => {
      landed = true;
      // A failed read draws nothing rather than the last one's timeline, list and targets.
      if (live) setServer(null);
      readFor.current = null;
    });
    // Dropped before it answered (a sync began, the queue took a write): asked again once it may be.
    return () => { live = false; if (!landed && readFor.current === readKey) readFor.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, rowPort, readKey, syncing, held]);
  const facts = online && server?.task ? server.task : null;
  const historyFilter = filterChoice ?? server?.history_filter ?? 'all';
  // What this device decided over what the server last said: the queue, then what it carried.
  const overlay = { outcome: queued.outcome ?? carried.outcome, deletedEntries: [...new Set([...queued.deletedEntries, ...carried.deletedEntries])] };
  // The time list and an approval's status keep the last read offline: both take queued writes.
  const lastRead = server?.task ?? null;
  const listed = <T,>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);
  // "Load older": online only, a read like `detail` (not write-guarded).
  const history = useOlderHistory({
    taskId: card.id,
    timeline: facts === null ? [] : listed(server?.timeline),
    more: server?.timeline_more === true,
    fetchPage: facts === null || !rowPort ? undefined : (before, beforeAt) => rowPort.history(card, before, beforeAt).then(page => ({ timeline: listed(page.timeline), timeline_more: page.timeline_more === true }), () => null),
    onFailed: () => flash(t('activity_load_failed'), 'danger'),
  });
  // `TaskSurface`'s `drawableSourceUrl()`/`sourceHost()`: only an http(s) address is a link.
  const sourceUrl = typeof facts?.source_url === 'string' && /^https?:\/\//i.test(facts.source_url.trim()) ? facts.source_url : null;
  const sourceHost = (() => { try { return sourceUrl && new URL(sourceUrl).hostname.replace(/^www\./i, ''); } catch { return sourceUrl; } })();

  // The access eye — `onOpenAccess()`: asked afresh every time it opens.
  const [access, setAccess] = useState<{ status: 'loading' | 'ready' | 'failed'; spaces: TaskDetailAccessSpace[] }>({ status: 'loading', spaces: [] });
  const openAccess = () => {
    if (!online || !rowPort || card.id < 0) { setAccess({ status: 'failed', spaces: [] }); return; }
    setAccess({ status: 'loading', spaces: [] });
    rowPort.access(card).then(body => setAccess({ status: 'ready', spaces: listed(body.spaces).map(row => {
      const ids = listed(row.readers);
      return {
        id: row.id, name: row.name, color: row.color ?? null, isHome: row.is_home,
        memberCountLabel: t('access_readers', { count: ids.length }), readerCount: ids.length,
        // An id the map does not name is dropped, never drawn blank.
        readers: ids.map(id => body.people?.[String(id)]).filter(person => person !== undefined),
      };
    }) }), () => setAccess({ status: 'failed', spaces: [] }));
  };

  // Merge a duplicate — `onMergeQueryChange()`/`onPickMerge()`/`onConfirmMerge()`.
  const [merging, setMerging] = useState<{ phase: MergePhase; options: MergeOption[]; state: string | null; from: number | null; sentence: string | null; moves: string[]; busy: boolean } | null>(null);
  const mergeTimer = useRef<number | null>(null);
  useEffect(() => () => { if (mergeTimer.current !== null) window.clearTimeout(mergeTimer.current); }, []);
  const openMerge = () => {
    if (!online || !rowPort) { offline(); return; }
    // A task the server has not seen yet has nothing to merge into.
    if (card.id < 0) { flash(t('mobile_wait_for_sync'), 'danger'); return; }
    setMerging({ phase: 'pick', options: [], state: null, from: null, sentence: null, moves: [], busy: false });
  };
  const onMergeQuery = (query: string) => {
    if (mergeTimer.current !== null) window.clearTimeout(mergeTimer.current);
    const trimmed = query.trim();
    if (trimmed === '' || !rowPort) { setMerging(was => was && { ...was, options: [], state: null }); return; }
    setMerging(was => was && { ...was, state: t('loading') });
    mergeTimer.current = window.setTimeout(() => {
      rowPort.mergeOptions(card, trimmed).then(
        options => setMerging(was => was && { ...was, options, state: options.length === 0 ? t('merge_no_match') : null }),
        () => setMerging(was => was && { ...was, state: t('merge_no_match') }),
      );
    }, 200);
  };
  const onPickMerge = (option: MergeOption) => {
    if (!rowPort) return;
    setMerging(was => was && { ...was, phase: 'confirm', from: option.id, sentence: null, moves: [], busy: true });
    rowPort.mergePreview(card, option.id).then(body => {
      const lines = mergeMoveLines(body.moved ?? {}, t, tChoice);
      setMerging(was => was && { ...was, busy: false, sentence: t('merge_sentence', { absorbed: String(body.absorbed ?? ''), survivor: String(body.survivor ?? '') }),
        moves: lines.length === 0 ? [t('merge_nothing_moves')] : lines });
    }, (error: { body?: { error?: unknown } }) => {
      flash(typeof error?.body?.error === 'string' ? error.body.error : t('merge_failed'), 'danger');
      setMerging(null);
    });
  };
  const confirmMerge = async () => {
    const from = merging?.from;
    if (from === null || from === undefined || !rowPort) return;
    setMerging(was => was && { ...was, busy: true });
    // The absorbed task runs against the server's copy too: refused while it has writes queued.
    if (await rowPort.pending(tenantId, from)) {
      flash(t('mobile_wait_for_sync'), 'danger');
      setMerging(was => was && { ...was, busy: false });
      return;
    }
    void viaServer(card, 'merge', { from_task_id: from }).then(done => {
      setMerging(null);
      if (done) flash(t('saved'), 'success');
    });
  };

  /**
   * Defect 3: `TaskDetailView`'s own delete/merge scrim is `position:
   * 'absolute'` over ITS root — Tier A's ceiling (`TaskDetailView.tsx`'s own
   * `dialogOverlay` docblock) — which inside this panel is the scroller's
   * content: a reader scrolled down opened it out of view. `TaskDialogHost`
   * is the web's own fix for the identical fault on `TaskSurface.tsx`
   * (`hoistDialog`, `position: fixed`, portalled to `document.body`) — reused
   * here verbatim rather than drawing a second modal shape, and it covers
   * both call sites `DesktopTaskPanel` has (main's drawer and a task window)
   * at once, so a task window opened Centred needs no fix of its own.
   */
  const onDismissDialog = useCallback(() => { setDeleting(false); setMerging(null); }, []);
  const hoistDialog = useMemo(
    () => (node: ReactNode) => <TaskDialogHost onDismiss={onDismissDialog}>{node}</TaskDialogHost>,
    [onDismissDialog],
  );

  // A label made from the picker — `onSubmitNewLabel()`: one endpoint makes it and puts it on.
  const newLabel = useRef({ name: '', color: '#667eea' });
  const [labelMaking, setLabelMaking] = useState({ busy: false, reset: 0 });
  const makeLabel = () => {
    const name = newLabel.current.name.trim();
    if (labelMaking.busy || name === '') return;
    setLabelMaking(was => ({ ...was, busy: true }));
    void viaServer(card, 'labels/create', { name, color: newLabel.current.color }).then(made => {
      if (made) newLabel.current = { name: '', color: '#667eea' };
      setLabelMaking(was => ({ busy: false, reset: made ? was.reset + 1 : was.reset }));
    });
  };

  // Time — the reader's one run ticks here, as `TaskSurface`'s `nowMs` does.
  const run = facts?.time_run ?? null;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (run === null) return undefined;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [run?.task_id, run?.started_at]);
  const clock = run === null ? '' : clockText(runSeconds({ startedAt: run.started_at ?? '', elapsedSeconds: run.elapsed_seconds, paused: run.paused }, readAt.current, nowMs));
  const timeRun: TaskDetailTimeRun = run === null ? { kind: 'none' }
    : Number(run.task_id) === card.id
      ? { kind: 'here', clockText: clock, unattended: run.unattended === true,
          proposedMinutes: run.proposed_minutes === undefined || run.proposed_minutes === null ? null : Number(run.proposed_minutes),
          startedOnDate: startDayOf(run.started_at ?? '', today) }
      : { kind: 'elsewhere', clockText: clock, unattended: run.unattended === true };
  const [discarding, setDiscarding] = useState(false);
  // Stop's offer to tick off the block the run sat in — `offerTimeBlock()`.
  const [blockOffer, setBlockOffer] = useState<{ id: number; label: string } | null>(null);
  const stopTimer = (minutes: number, note: string, entryDate: string) => {
    void viaPath('timer/stop', {
      minutes, entry_date: entryDate, note: note === '' ? null : note,
      // Names the run it stops — `stopTimer()` refuses one restarted since this read.
      ...(run?.started_at ? { started_at: run.started_at } : {}),
    }).then(result => {
      const block = result?.time_block as { id?: unknown; label?: unknown } | null | undefined;
      const blockId = Number(block?.id);
      if (block && Number.isInteger(blockId) && blockId > 0) setBlockOffer({ id: blockId, label: String(block.label ?? '') });
    });
  };

  // ── the title ──────────────────────────────────────────────────────────
  // ⚠️ THE FIELD IS UNCONTROLLED (`defaultValue`), so a pull that renames the
  // task reaches it here — only while nobody is in it and nothing is typed.
  const titleField = useRef<{ value: string } | null>(null);
  useEffect(() => {
    const field = titleField.current;
    if (!field || draft.title !== undefined || document.activeElement === (field as unknown as Element)) return;
    field.value = card.title;
  }, [card.title, draft.title]);
  // `TaskSurface`'s own measure: once, and after every rename that reaches the box.
  useEffect(() => { growTitle(titleField.current); }, [card.id, card.title]);
  const saveTitle = () => {
    const title = draft.title?.trim();
    if (title === undefined || title === card.title) {
      if (draft.title !== undefined && title === card.title) onDraftChange?.({ title: undefined });
      return;
    }
    // Refused: the draft goes, and the effect above puts the stored title back in the box.
    void send({ ...target, type: 'task.update', edits: { title } }).then(ok => { if (!ok) onDraftChange?.({ title: undefined }); });
  };
  // ⚠️ AND ON UNMOUNT, as `TaskSurface` does: a press on a sub-task or the
  // parent swaps this drawer before a blur would arrive.
  const saveTitleNow = useRef(saveTitle);
  saveTitleNow.current = saveTitle;
  useEffect(() => () => saveTitleNow.current(), []);

  // ── the schedule ───────────────────────────────────────────────────────
  const reminderName = useMemo(() => reminderNames(locale), [locale]);
  const schedule = useTaskSchedule({
    data, today, locale, busy, panel: draft.schedule,
    onPanel: next => onDraftChange?.({ schedule: next }), onCommand: command => send(command),
  });
  const datePicker = {
    calc: schedule.picker.calc, today,
    labels: { previousMonth: t('previous_month'), thisMonth: t('this_month'), nextMonth: t('next_month') },
    glyphs: { previousMonth: SCHEDULE_GLYPHS.previousMonth, thisMonth: SCHEDULE_GLYPHS.thisMonth, nextMonth: SCHEDULE_GLYPHS.nextMonth },
  };
  const todayDate = parseDay(today) ?? undefined;
  // ⚠️ THE SAME PANEL FOR THE COMPOSER'S LINE AND FOR ONE SUB-TASK ROW AT A
  // TIME — `TaskSurface`'s `composerScheduleHook` and `rowScheduleHook`. The
  // composer's OK keeps the draft for the create; a row's queues its own
  // `task.schedule`. With no row open the row hook reads the task, unused.
  const composerSchedule = useTaskSchedule({
    data: {
      card: { ...card, id: 0, type: 'task', dueDate: composer.due, dueTime: composer.when.due_time, durationMinutes: composer.when.duration_minutes },
      startDate: composer.when.start_date, reminderOffsetMinutes: composer.when.reminder_offset_minutes,
    },
    today, locale, busy, panel: composer.panel,
    onPanel: next => setComposer(was => ({ ...was, panel: next })),
    onCommand: () => undefined,
    keep: kept => setComposer(was => ({
      ...was, due: kept.due_date,
      when: { start_date: kept.start_date, due_time: kept.due_time, duration_minutes: kept.duration_minutes, reminder_offset_minutes: kept.reminder_offset_minutes },
    })),
  });
  const [scheduleRowId, setScheduleRowId] = useState<number | null>(null);
  const [rowPanel, setRowPanel] = useState<SchedulePanel | undefined>(undefined);
  const scheduleRow = data.subtasks.find(sub => sub.id === scheduleRowId);
  const rowData: ScheduleData = scheduleRow
    ? { card: scheduleRow, startDate: scheduleRow.startDate ?? null, reminderOffsetMinutes: scheduleRow.reminderOffsetMinutes ?? null }
    : data;
  const rowSchedule = useTaskSchedule({ data: rowData, today, locale, busy, panel: rowPanel, onPanel: setRowPanel, onCommand: command => send(command) });

  // ── the popovers' two dismissals ───────────────────────────────────────
  // `TaskSurface`'s own hook; Escape first spends itself on the schedule
  // panel's inner layer, which the web's `SchedulePickerHost` does itself.
  const popoverDismiss = useRef<(() => boolean) | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  usePopoverDismiss(popoverOpen, popoverDismiss, schedule.picker.handle as { current: { closeInnerLayer(): boolean } | null } | undefined);
  const dueSaid = (value: string | null) => (value === null ? '' : dueLabel(value, key => globalT(key), todayDate) || value);

  // ── who may be put on it ───────────────────────────────────────────────
  const assignable = assignablePeople(panel?.personal ?? false, panel?.me === null || panel === null ? null : { id: panel.me, name: panel.team.find(one => one.id === panel.me)?.name ?? '' }, panel?.team ?? []);
  // Every face this drawer could draw — the assignee chip, the people
  // stack, the two pickers and each sub-task row — resolved once through the
  // one seam (`chrome/personPhotos.ts`): a URL absent from the map is still
  // loading, offline, or there was never a photo, and `face()`/`avatarOf()`
  // below read that exactly as `Avatar`'s own "draw initials" fallback.
  const photos = usePersonPhotos(
    [...assignable.map(p => p.avatar), ...(data.people ?? []).map(p => p.avatar), ...data.subtasks.map(s => s.assignee?.avatar)],
    onLoadPersonPhoto,
    tenantId,
  );
  const avatarOf = (url?: string | null): string | null => (url ? photos.get(url) ?? null : null);
  const face = (person: Person) => ({ initials: person.initials ?? '', avatar: avatarOf(person.avatar) });
  const assignOptions: TaskDetailPickerOption[] = [
    { id: 'unassigned', label: t('unassigned') },
    ...assignable.map(person => ({ id: person.id, label: person.name, face: face(person) })),
  ];
  const people = data.people ?? [];
  const links = data.links ?? [];
  // Owner-approved change, fix round: `data.onlyMine` is `shapeDrawer`'s own
  // answer (`packages/core/view/drawer.ts`'s `onlyMine()`) — computed with
  // the followers and the assignee this device actually holds, which is the
  // hardening this round adds. Recomputing it here from `links` alone, as
  // this used to, would silently drop that half again.
  const isOnlyMine = data.onlyMine ?? false;
  const pickerOptions: TaskDetailPickerOption[] = picker === 'people'
    ? (isOnlyMine ? [] : (panel?.team ?? []).filter(person => !people.some(one => one.id === person.id)).map(person => ({ id: person.id, label: person.name, face: face(person) })))
    : picker === 'assignee' ? assignOptions
      : picker === 'labels' ? (choices?.labels ?? []).filter(label => !card.labels.some(one => one.id === label.id)).map(label => ({ id: label.id, label: label.name }))
        : picker === 'boards' ? [...(panel?.targets ?? []).map(board => ({ id: board.spaceId, label: board.isPersonal ? words.personalSpace : board.name })), ...transfers]
          : picker === 'blocked_by' || picker === 'blocking'
            ? (panel?.blockers ?? []).map(one => ({ id: one.id, label: one.title, hint: one.section ?? undefined }))
            : [];

  // ── sub-tasks ──────────────────────────────────────────────────────────
  const rank = new Map((panel?.order ?? []).map((id, index) => [id, index]));
  const subtasks: TaskDetailSubtask[] = [...data.subtasks]
    .sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER))
    .map(sub => ({
      id: sub.id, title: sub.title, subtasksCount: sub.subtasksCount ?? 0, completedAt: sub.completedAt ?? (sub.done ? today : null),
      dueDate: sub.dueDate, dueSaid: dueSaid(sub.dueDate), dueOverdue: sub.dueDate !== null && !sub.done && sub.dueDate < today,
      assignee: sub.assignee ? { name: sub.assignee.name, initials: sub.assignee.initials ?? '', avatar: avatarOf(sub.assignee.avatar) } : null,
      assignedTo: sub.assignedTo, type: sub.type, priority: sub.priority,
    }));
  const subtaskRef = (id: number) => ({ tenantId, taskId: id, clientToken: data.subtasks.find(sub => sub.id === id)?.clientToken });
  const subtaskList = useRef<HTMLDivElement | null>(null);
  // A sub-task row's ⋯ — the web opens `row.ts`'s own menu there; this is My Tasks' port of it.
  const [subMenu, setSubMenu] = useState<RowMenuState | null>(null);
  const subCard = subMenu === null ? undefined : data.subtasks.find(sub => String(sub.id) === subMenu.key);
  const subFacts = useRowMenuFacts(subMenu?.key ?? null, subCard, rowPort, () => setSubMenu(null), data);
  useRowMenuDismiss(subMenu !== null && ['menu', 'convert', 'parent', 'spaces'].includes(subMenu.stage), () => setSubMenu(null));
  const subMenuButton = (key: string) => subtaskList.current?.querySelector<HTMLElement>(`[data-row-menu-for="${key}"]`) ?? null;
  const openSubMenu = (id: number) => {
    const key = String(id);
    // A right-click opens the menu at the pointer, not under the ⋯.
    const at = contextPoint();
    const rect = subMenuButton(key)?.getBoundingClientRect();
    const anchor = at ? { left: at.x, right: at.x, top: at.y, bottom: at.y, pointer: true } : rect
      ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, pointer: false }
      : { left: 0, right: document.documentElement.clientWidth, top: 0, bottom: 0, pointer: false };
    setSubMenu(was => (was?.key === key && !at ? null : { key, stage: 'menu', place: placeFor(anchor, 380), anchor }));
  };
  const live = useRef({ send, tenantId });
  live.current = { send, tenantId };
  // ⚠️ THE WEB'S OWN DRAG (`web/app/task/subtaskDrag.ts`), armed once per list
  // and re-read on every drop; the drop is one queued `task.move` naming its
  // neighbours, `section_id` null — `subtaskMovePayload()`'s own shape.
  useEffect(() => {
    const list = subtaskList.current?.querySelector('[data-subtask-list]');
    if (!(list instanceof HTMLElement)) return;
    void armSubtaskDrag(list, {
      onDropped: drop => {
        const afterId = drop.afterId === null ? undefined : Number(drop.afterId);
        const beforeId = drop.beforeId === null ? undefined : Number(drop.beforeId);
        void live.current.send({
          tenantId: live.current.tenantId, taskId: drop.subtaskId, type: 'task.move',
          move: { sectionId: null, ...(afterId === undefined && beforeId === undefined ? { at: 'start' } : { afterId, beforeId }) },
        });
      },
    });
  });
  // `parsed`: the composer's own pickers say when and who — "tomorrow" in the title is a word.
  const subtaskCreate = (title: string) => ({ type: 'task.create' as const, tenantId, task: {
    title, spaceId: card.spaceId, parentTaskId: card.id, parsed: true,
    due_date: composer.due, due_time: composer.when.due_time, duration_minutes: composer.when.duration_minutes,
    assigned_to: composer.assignee?.id ?? null,
  }, schedule: {
    ...(composer.when.start_date === null ? {} : { start_date: composer.when.start_date }),
  } });
  // A typed line is never thrown away: leaving the task (closing the panel, swapping to another)
  // creates whatever the line holds — only Enter did, and readers lost the name, date and assignee.
  // The snapshot is set in a passive effect and read in an EARLIER one's cleanup: React runs every
  // passive cleanup before any setup, so a swap still reads the LEAVING task's parent and draft.
  // All of it is spent: a date left behind would land on the NEXT line typed here.
  const clearComposer = () => {
    composerTitle.current = '';
    setComposer(was => ({ due: null, when: unscheduled, assignee: null, reset: was.reset + 1, busy: false }));
  };
  const subtaskLeave = useRef(() => {});
  useEffect(() => {
    // `pagehide` too: closing a task's own window destroys the webview without unmounting React.
    // `piju:leave`: main is about to quit, restart or sign out (`session/runtime.ts`).
    const flush = () => { subtaskLeave.current(); clearComposer(); };
    window.addEventListener('pagehide', flush);
    window.addEventListener('piju:leave', flush);
    return () => { window.removeEventListener('pagehide', flush); window.removeEventListener('piju:leave', flush); flush(); };
  }, [card.id]);
  useEffect(() => {
    subtaskLeave.current = () => {
      const title = composerTitle.current.trim();
      if (composer.busy || title === '') return;
      composerTitle.current = '';
      void send(subtaskCreate(title));
    };
  });
  const submitSubtask = () => {
    const title = composerTitle.current.trim();
    if (composer.busy || title === '') return;
    setComposer(was => ({ ...was, busy: true }));
    void send(subtaskCreate(title)).then(ok => {
      if (ok) clearComposer();
      else setComposer(was => ({ ...was, busy: false }));
    });
  };

  const [stepsItems, setStepsItems] = useState<TaskDetailSubtaskStep[] | null>(null);
  const [stepsBusy, setStepsBusy] = useState(false);
  const stepsNextId = useRef(1);
  const stepsAvailable = canEdit && online && server?.ai_steps_enabled === true && !!rowPort;
  const askSteps = (more: boolean) => {
    if (!stepsAvailable || stepsBusy || !rowPort) return;
    setStepsBusy(true);
    void rowPort.post(card, `tasks/${card.id}/steps`, { description: draft.description ?? data.description ?? '' })
      .then(answer => {
        if (!answer) return;
        const fresh = (Array.isArray(answer.steps) ? answer.steps : []).map(title => ({
          id: stepsNextId.current++, title: String(title), kept: true,
        }));
        setStepsItems(current => more && current ? [...current, ...fresh] : fresh);
      })
      .catch(() => flash(t('steps_failed'), 'danger'))
      .finally(() => setStepsBusy(false));
  };
  const acceptSteps = () => {
    if (!stepsItems || stepsBusy) return;
    const titles = stepsItems.filter(item => item.kept).map(item => item.title.trim()).filter(Boolean);
    if (titles.length === 0) return;
    setStepsBusy(true);
    void (async () => {
      for (const title of titles) {
        if (!await send({ type: 'task.create', tenantId, task: { title, spaceId: card.spaceId, parentTaskId: card.id, parsed: true } })) {
          flash(t('steps_add_failed'), 'danger');
          return;
        }
      }
      setStepsItems(null);
    })().finally(() => setStepsBusy(false));
  };

  // ── comments ───────────────────────────────────────────────────────────
  const palette = useReactionPalette(loadEditor, () => window.TasksRichEditor);
  const pins = new Map(listed(facts?.comments).map(one => [one.id, one]));
  const threaded: CommentItem[] = data.comments.map(comment => ({
    id: comment.id,
    body: <ProseHtml markdown={comment.body} prose={prose} />,
    author: comment.who === null ? null : { id: 0, name: comment.who, initials: comment.initials ?? '', avatar: null },
    // The feed orders comments against activity by this instant.
    created_at: comment.at ?? '',
    // An unsent line says so, where its time would be — its clock is this device's guess.
    when_label: comment.when ? `${dayLabel(comment.when.day, today, locale)} · ${clockLabel(comment.when.time, region.clock)}` : '',
    mentions: [],
    personal: comment.personal === true,
    reactions: (comment.reactions ?? []).map(chip => ({
      emoji: chip.emoji, count: chip.count, mine: chip.mine,
      title: chip.who.length === 0 ? null : t('comment_reacted_by', {
        names: chip.more > 0 ? t('comment_reacted_and_more', { names: chip.who.join(', '), count: chip.more }) : chip.who.join(', '),
        emoji: chip.emoji,
      }),
    })),
    reactionPalette: palette,
    // The files it carried in, opened through the same port as the task's own.
    attachments: (comment.files ?? []).map(file => attachmentItem(file, writes && file.canDelete === true)),
    pinned: pins.get(comment.id)?.pinned === true, pinned_by_name: pins.get(comment.id)?.pinned_by_name ?? null,
    viewer_can_edit: writes && comment.mine === true,
    // The author, or an owner of a board it is on (`TaskCommentService::delete()`).
    viewer_can_delete: writes && (comment.mine === true || data.isOwner !== false),
    // A pin is the server's: only a comment it has, read online (`viewer_can_pin` is the commenter's right).
    viewer_can_pin: canComment && pins.has(comment.id),
    // The server reads the comment by its id, so one still waiting to be sent has nothing to report.
    viewer_can_report: comment.mine !== true && comment.id > 0,
    // NULL reactions is an old server: no react control at all.
    viewer_can_react: canComment && comment.reactions !== null && comment.reactions !== undefined,
  }));
  const editing = draft.editComment && data.comments.some(comment => comment.id === draft.editComment!.id) ? draft.editComment : undefined;

  // ── files ──────────────────────────────────────────────────────────────
  // NULL — a server that never said — reads as no, `canDelete`'s own rule.
  const files: AttachmentItem[] = (attachments ?? []).map(file => attachmentItem(file, writes && file.canDelete === true));
  const attachmentLabels = {
    unpaired: words.openFileUnpaired, refused: words.openFileRefused, gone: words.fileGone, failed: words.openFileFailed,
  };
  // ⚠️ PREVIEW OPENS THE SAME IN-PAGE LIGHTBOX HOME'S FILE CARD DOES — image,
  // PDF, text, audio, video (`previewableKind`'s own scope); the rest, and a
  // live fetch failure, falls back to the native open `onOpenAttachment`
  // already ran for every kind before this. `previewFileCache` is this
  // panel's own (not `RowMenus.tsx`'s LRU): one drawer holds far fewer
  // attachments than a whole session's worth of Home previews, so a plain
  // per-mount map is enough — cleared for free when `Host` remounts (its
  // `key` is the task's own clientToken/id, `DesktopTaskPanel`'s own note).
  const previewFileCache = useRef(new Map<string, string>()).current;
  const openFile = (item: AttachmentItem) => {
    const kind = previewableKind(item.original_name);
    // Over the cap — `RowMenus.tsx`'s own rule — the native open, never an in-page render.
    if (kind === null || !onPreviewAttachment || item.size_bytes > PREVIEW_SIZE_CAP_BYTES) {
      void onOpenAttachment?.(tenantId, { id: item.id, name: item.original_name }, attachmentLabels);
      return;
    }
    const key = `${item.id}:${item.size_bytes}`;
    const cached = previewFileCache.get(key);
    // The lightbox's Download (and a text over its cap): the native open, never the `blob:` link — `filePreview.ts`'s `downloadOverride`.
    const download = () => void onOpenAttachment?.(tenantId, { id: item.id, name: item.original_name }, attachmentLabels);
    if (cached !== undefined) { showPreview({ id: item.id, name: item.original_name }, kind, cached, download); return; }
    void (async () => {
      const blob = await onPreviewAttachment(tenantId, { id: item.id, name: item.original_name }, attachmentLabels);
      if (!blob) return; // Already flashed by the caller.
      const url = await previewSource(blob, item.original_name, onCachePreviewAsset && (forced => onCachePreviewAsset(item.id, item.original_name, forced)));
      if (url === null) { download(); return; } // Bytes that disagree with the name — `previewSource`'s own refusal.
      previewFileCache.set(key, url);
      showPreview({ id: item.id, name: item.original_name }, kind, url, download);
    })();
  };

  // ── thumbnails ─────────────────────────────────────────────────────────
  // `AttachmentList`'s own default `previewUri` is a session-cookie web
  // route (`/attachments/{id}/preview`) this webview has no cookie for; each
  // image tile's bytes come through `onLoadAttachmentThumbnail` instead
  // (`loadAttachmentThumbnail` in `DesktopWork.tsx` — the same bearer-token
  // seam Preview's `onPreviewAttachment` uses, but silent: no flash on a
  // failed or offline load). `thumbnailCache` is this panel's own, cleared
  // for free when `Host` remounts (its `key` is the task's own
  // clientToken/id — the same note `previewFileCache` above keeps); a
  // fetch's own failure is cached too (an empty string), so it is never
  // retried on every re-render.
  const thumbnailCache = useRef(new Map<number, string>()).current;
  // A fetch outstanding when `Host` unmounts (task switched, panel closed)
  // resolves into a stale closure after the cleanup below has already run —
  // without this guard it would createObjectURL a blob that then NEVER gets
  // revoked, leaking it for the rest of the session.
  const alive = useRef(true);
  const [, bumpThumbnails] = useState(0);
  // The description's `/` menu (or emoji/link panel) is open: its section is raised over Labels and the rest.
  const [descriptionPopoverOpen, setDescriptionPopoverOpen] = useState(false);
  useEffect(() => {
    // Re-armed on every run: StrictMode's dev-only unmount/remount runs the cleanup below once before the real mount.
    alive.current = true;
    if (!onLoadAttachmentThumbnail) return;
    for (const item of files) {
      // Over the cap the tile keeps its icon: no bearer route serves a thumbnail, only the whole file.
      if (previewableKind(item.original_name) !== 'image' || item.size_bytes > THUMBNAIL_SIZE_CAP_BYTES || thumbnailCache.has(item.id)) continue;
      const id = item.id;
      thumbnailCache.set(id, ''); // Claimed — never fetched twice, win or lose.
      void onLoadAttachmentThumbnail(tenantId, { id, name: item.original_name }).then(blob => {
        if (!blob || !alive.current) return;
        thumbnailCache.set(id, URL.createObjectURL(blob));
        bumpThumbnails(tick => tick + 1);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, tenantId, onLoadAttachmentThumbnail]);
  useEffect(() => () => { alive.current = false; for (const url of thumbnailCache.values()) { if (url) URL.revokeObjectURL(url); } }, []);
  const previewUri = (item: AttachmentItem): string | null => thumbnailCache.get(item.id) || null;

  // ── delete ─────────────────────────────────────────────────────────────
  const asked = deletion?.asked.length ?? 0;
  const confirmDelete = (subtasks?: 'delete' | 'promote') => {
    setDeleting(false);
    composerTitle.current = ''; // a line typed here must not be filed under the task being binned
    void send({ ...target, type: 'task.delete', ...(subtasks ? { subtasks } : {}) });
  };

  const priorities = ['low', 'medium', 'high', 'urgent'].map(value => ({ value, label: t(`priority_${value}`) }));
  const home = links.find(link => link.isHome);

  return <View>
    {dropRing !== null && typeof document !== 'undefined' && createPortal(
      <div className="piju-task-drop-ring" data-testid="task-drop-ring" aria-hidden="true"
        style={{ top: dropRing.top, left: dropRing.left, width: dropRing.width, height: dropRing.height, borderRadius: dropRing.radius }} />,
      document.body,
    )}
    <div ref={subtaskList}>
      <TaskDetailView
        title={draft.title ?? card.title}
        viewerCanEdit={canEdit}
        typingLine={doing.typingLine}
        editingLine={doing.editingLine}
        popoverDismiss={popoverDismiss}
        // `TaskPanelHost`'s numbers for its ✕ + one more button (88), and
        // `.piju-task-panel-pane`'s own gutters — no `.tasks-shell` here to add to them.
        headReserve={inPanel ? 88 : undefined}
        bandBleed={inPanel ? 16 : undefined}
        bandBleedTop={inPanel ? 14.4 : undefined}
        onPopoverOpenChange={setPopoverOpen}
        onTitleChange={title => { onDraftChange?.({ title }); growTitle(titleField.current); }}
        onTitleBlur={saveTitle}
        titleFieldRef={field => { titleField.current = field; growTitle(field); }}
        spaceLink={home === undefined || onOpenSpace === undefined ? null : {
          label: panel?.personal ? t('personal_task') : home.name,
          glyph: panel?.personal ? 'fas fa-user' : 'fas fa-table-columns',
          // The reader's own board lives at the web's `/mine`, not at its id.
          onPress: () => (panel?.personal && onOpenMine ? onOpenMine() : onOpenSpace(home.spaceId)),
        }}
        parent={data.parent ? { id: data.parent.id, title: data.parent.title } : null}
        onOpenParent={id => onOpenTask({ tenantId, taskId: id, clientToken: data.parent?.clientToken })}
        people={{
          // Owner-approved change: a personal-only task's follower chips are
          // hidden the same way the phone's `DrawerSheet` hides them — the
          // assignee is a different feature and stays.
          people: (isOnlyMine ? people.filter(person => person.assignee) : people)
            .map(person => ({ id: person.id, name: person.name, initials: person.initials, avatar: avatarOf(person.avatar), assignee: person.assignee, removeLabel: t('people_remove', { name: person.name }) })),
          unassignedLabel: t('unassigned'),
          // Fix round: `null` withholds the whole add/remove-follower
          // affordance on a personal-only task — there is no follower to add
          // or remove, matching the phone's hidden bell/chips/add-person.
          addLabel: isOnlyMine ? null : t('add_person'),
          reassignLabel: t('assignee_change'),
          onOpenPicker: () => setPicker('people'),
          onOpenAssigneePicker: () => setPicker('assignee'),
          onRemove: id => {
            if (people.find(person => person.id === id)?.assignee !== false) return;
            void send({ ...target, type: 'task.followers', personId: id, on: false });
          },
          pickerOptions, pickerSearchPlaceholder: t('search'), pickerEmptyLabel: t('people_no_match'),
          pickerSearchDisabled: isOnlyMine, pickerNotice: isOnlyMine ? t('collaborators_need_space') : undefined,
          onPick: option => { setPicker(null); void send({ ...target, type: 'task.followers', personId: Number(option.id), on: true }); },
          onPickAssignee: option => {
            setPicker(null);
            void send({ ...target, type: 'task.assign', assigneeId: option.id === 'unassigned' ? null : Number(option.id) });
          },
        }}
        description={canEdit || watches || !data.description ? null : <ProseHtml markdown={data.description} prose={prose} />}
        descriptionEditor={watches && prose && transport ? <RichBox key="watch" id={`desktop-${stable}-description`} kind="description" stored={data.description ?? ''} prose={prose} readOnly
          collab={desktopRoom(transport, () => (db ? outboxDrained(db, tenantId, 'task', card.id) : drained!()), 'task', card.id)}
          onStored={(markdown, updatedAt) => void takeFresh?.({ tenantId, id: card.id, description: markdown, updatedAt: updatedAt ?? new Date().toISOString() })} />
          : canEdit && prose ? <RichBox id={`desktop-${stable}-description`} kind="description"
          stored={data.description ?? ''} draft={draft.description} prose={prose} forkKept={forkKept}
          onPopout={setDescriptionPopoverOpen}
          onUpload={onUploadFile && (file => onUploadFile(card.id, file))} onPickUpload={onPickUpload && (image => onPickUpload(card.id, image))}
          onDraft={(description, base) => {
            onDraftChange?.({ description });
            const text = description ?? base;
            if (mayEdit && text !== seen.current.description) doing.say('editing');
            seen.current.description = text;
          }}
          onSave={(description, base, keep) => send({ ...target, type: 'task.update', edits: { description: description || null }, base: { description: base || null }, ...(keep ? { fork: true as const } : {}) })}
          {...(online && transport && (db || drained) && card.id > 0 ? {
            // The description's live room (P6): asked whenever the engine is prose, after this device's outbox.
            collab: desktopRoom(transport, () => (db ? outboxDrained(db, tenantId, 'task', card.id) : drained!()), 'task', card.id),
            // A store of the room is what the server holds: the local row takes it, stamped with the server's own clock.
            onStored: (markdown: string, updatedAt: string | null) => void takeFresh?.({ tenantId, id: card.id, description: markdown, updatedAt: updatedAt ?? new Date().toISOString() }),
          } : {})}
          // `parsed`: the selection is the title verbatim, as the web posts it —
          // "tomorrow" or "!1" in it are words, not a date or a priority.
          onSubtask={title => { void send({ type: 'task.create', tenantId, task: { title, spaceId: card.spaceId, parentTaskId: card.id, parsed: true } }); }} />
          : undefined}
        descriptionPopoverOpen={descriptionPopoverOpen}
        schedule={schedule}
        // The reader's own, so any writer gets them — edit rights on the task are not asked.
        reminders={writes ? {
          list: data.reminders ?? [],
          offsetName: reminderName,
          labels: { heading: t('reminders'), add: t('reminder_add'), remove: t('reminder_remove'), atTime: t('reminder_at_time'), needsDue: t('reminder_needs_due'), back: t('menu_back'), past: t('reminder_past') },
          onChange: reminders => { void send({ ...target, type: 'task.reminders', reminders }); },
        } : null}
        priority={{ value: card.priority, options: priorities, onChange: value => { void send({ ...target, type: 'task.update', edits: { priority: value } }); } }}
        boards={{
          memberships: links.map(link => ({
            // The web's `space.can_edit`: the reader's role on THIS board.
            id: link.spaceId, name: link.name, color: link.color ?? null, isHome: link.isHome, canEdit: writes && link.canEdit !== false,
            sections: link.sections ?? [], sectionId: link.sectionId ?? null,
          })),
          addLabel: words.addToBoard, homeLabel: words.boardMakeHome, removeLabel: words.boardRemove, homeBadgeLabel: t('board_home'),
          onSetHome: spaceId => { void send({ ...target, type: 'task.set_home', spaceId }); },
          onRemove: spaceId => { void send({ ...target, type: 'task.unlink', spaceId }); },
          onAdd: openBoards,
          sectionNoneLabel: t('unsectioned'), sectionUnknownLabel: t('section_unknown'), sectionLabel: t('section'),
          onPickSection: (spaceId, sectionId) => { void send({ ...target, type: 'task.move', move: { spaceId, sectionId, at: 'end' } }); },
          isSubtask: card.parentTaskId !== null,
          pickerOptions, pickerSearchPlaceholder: t('search'), pickerEmptyLabel: t('board_no_match'),
          pickerEmptyLabelNoOptions: t('board_none_left'), pickerNoTeamLabel: t('no_team'), pickerJoinWorkspaceLabel: words.joinWorkspace,
          onPick: option => {
            setPicker(null);
            // `onPickBoard`: a company board leaves My tasks for good, so it asks first.
            if (option.transfer === true) { setTransferAsk(option); return; }
            void send({ ...target, type: 'task.link', spaceId: Number(option.id), ...(data.subtasks.length > 0 ? { includeSubtasks } : {}) })
              .then(ok => { if (ok) flash(t('board_added', { name: option.label }), 'success'); });
          },
          // `TaskSurface`'s own gate: asked only with a same-workspace board to link — a transfer takes every sub-task.
          includeSubtasks: data.subtasks.length > 0 && pickerOptions.some(option => option.transfer !== true) ? { checked: includeSubtasks, onChange: setIncludeSubtasks, label: words.includeSubtasks } : null,
        }}
        kind={{
          value: (card.type ?? 'task') as TaskKind,
          options: [{ value: 'task', label: words.typeTask }, { value: 'milestone', label: words.typeMilestone }, { value: 'approval', label: words.typeApproval }],
          onChange: kind => { void send({ ...target, type: 'task.convert', kind: kind as 'task' | 'milestone' | 'approval' }); },
        }}
        source={{
          url: sourceUrl, host: sourceHost, removeLabel: t('source_remove'),
          onRemove: () => { void viaServer(card, 'update', { source_url: null }); },
          onOpen: () => { if (sourceUrl !== null) void openUrl(sourceUrl).catch(() => flash(t('save_failed'), 'danger')); },
        }}
        // An approval is decided on the server; a task is completed here.
        completion={!canComplete ? null : card.type === 'approval' ? {
          // `onDecideApproval()`, queued: the decision this device made leads until the server has it.
          // No read and no decision here: no status is claimed, only the choices (the heading draws).
          kind: 'approval', status: overlay.outcome ?? lastRead?.approval_status ?? '',
          outcomes: [
            { value: 'approved', label: t('approve') },
            { value: 'changes_requested', label: t('request_changes') },
            { value: 'rejected', label: t('reject') },
          ],
          onDecide: value => { void send({ ...target, type: 'task.approve', outcome: value as 'approved' | 'changes_requested' | 'rejected' }); },
        } : {
          kind: 'complete', done: card.done, label: card.done ? t('mark_incomplete') : t('mark_complete'),
          onToggle: () => {
            const completing = !card.done;
            void send({ ...target, type: completing ? 'task.complete' : 'task.reopen' }).then(ok => {
              if (ok && completing && onCommand) offerCompleteOpenSubtasks(card, rowPort && (c => rowPort.openChildren(c)), onCommand, locale);
            });
          },
        }}
        // Owner-approved change: withheld entirely on a personal-only task —
        // nobody else can ever see it, so there is no audience to follow.
        following={isOnlyMine ? null : data.following === true}
        onToggleFollow={() => { if (writes) void send({ ...target, type: 'task.follow', on: data.following !== true }); }}
        move={!canEdit || facts === null || listed(facts.move_targets).length === 0 ? null : {
          targets: facts.move_targets, triggerLabel: t('move_to_space'), searchPlaceholder: t('search'),
          onMove: id => { void viaServer(card, 'move-to-space', { space_id: id }); },
        }}
        merge={canEdit ? { label: t('merge_duplicate'), onPress: openMerge } : null}
        // `convertItems()`'s own rows and glyphs; Subtask/Note/Space are online verbs.
        convert={canEdit ? { label: words.convertTo, targets: [
          { key: 'subtask', label: words.convertSubtask, icon: 'fas fa-diagram-project', onPress: openParents },
          { key: 'note', label: words.convertNote, icon: 'fas fa-note-sticky', onPress: () => (online && rowPort ? setConverting('note') : offline()) },
          { key: 'space', label: words.convertSpace, icon: 'fas fa-folder-tree', onPress: () => (online && rowPort ? setConverting('space') : offline()) },
        ] } : null}
        links={{
          // ⚠️ FOCUS IS THE DESKTOP'S OWN ROUTE NOW (F of the desktop Focus
          // plan) — `onOpenFocus` lands ready, not running, same as the
          // web's `open-focus` (`web/menu/row.ts:4569`). No tabs on this
          // app, so the other two still open the web's page in the browser.
          copyLabel: t('copy_task_link'), onCopyLink: copyLink,
          openFocusLabel: t('open_in_focus'),
          onOpenFocus: onOpenFocus ? () => onOpenFocus({ tenantId, taskId: card.id }) : inBrowser(`/focus?task=${encodeURIComponent(String(card.id))}`),
          newTabLabel: t('open_in_new_tab'), onOpenNewTab: inBrowser(`/items/${card.id}/open`),
          newWindowLabel: t('open_in_new_window'), onOpenNewWindow: inBrowser(`/items/${card.id}/open`),
        }}
        deleteAct={canEdit ? { label: words.deleteTask, onPress: () => setDeleting(true) } : null}
        access={{
          status: access.status, titleLabel: t('access_title'), spaces: access.spaces, homeBadgeLabel: t('board_home'),
          loadingLabel: t('loading'), failedLabel: online ? t('access_failed') : needsConnection, emptyLabel: t('access_none'),
          noteLabel: t('access_partial'), copyLabel: t('copy_task_link'), onCopyLink: copyLink,
          addLabel: canEdit ? words.addToBoard : null, onAdd: openBoards, onOpen: openAccess,
        }}
        acts={{
          acts: !canEdit ? [] : [
            { key: 'duplicate', label: words.duplicateTask, tone: 'ghost', icon: 'fas fa-clone' },
            { key: 'follow_up', label: words.createFollowUp, tone: 'ghost', icon: 'fas fa-diagram-next' },
          ],
          onAct,
        }}
        aiSteps={stepsAvailable ? { label: t('break_into_steps'), onPress: () => askSteps(false) } : null}
        customFields={{
          fields: (panel?.fields ?? []).map(field => ({
            id: field.id, name: field.name, type: field.type, choices: field.choices, choice_colors: field.choiceColors,
            value: field.value,
            display: field.value === null ? '' : field.type === 'date' ? dueSaid(field.value) : field.value,
            color: field.value === null ? null : field.choiceColors[field.value] ?? null,
          })),
          onSetField: (fieldId, value) => { void send({ ...target, type: 'task.field', fieldId, value }); },
          datePicker,
          fieldSearchPlaceholder: t('search_fields'), fieldNoMatchLabel: t('no_field_matches'),
          choiceSearchPlaceholder: t('search'), clearDateLabel: t('clear_date'),
        }}
        attachments={{
          items: files,
          labels: { open: t('preview'), delete: words.deleteFile, empty: null },
          onOpen: openFile,
          onDelete: item => setDeletingFile(item.id),
          previewUri,
          uploader: !canComment ? undefined : inPanel
            ? (onAttachFile && <View style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 } as const}>
              {/* ⚠️ AN EXPLICIT COLUMN, NOT A BARE FRAGMENT — `foldBody`'s own
                  style (`TaskDetailView.tsx`) never states `flexDirection`, so
                  the two children here rode whatever the ambient default
                  turned out to be, which read on screen as the button and
                  the hint squeezed onto one row and the hint's text cut off.
                  `alignItems: 'flex-start'` keeps the button its own width
                  rather than stretched to the hint's. */}
              <Button disabled={busy || attaching} onPress={() => {
                setAttaching(true);
                void onAttachFile(card.id).finally(() => setAttaching(false));
              }}>{words.addAttachment}</Button>
              {/* `attachment_drop_anywhere` — the web's own key (`AttachmentUploader.tsx`'s panel-only hint), off the
                  global translator: this string has no curated entry in `taskDetailStrings` yet. While a batch
                  drains this swaps to `uploading`, the same substitution the web's own `lead` variable makes. */}
              {onDropFiles && <p className="piju-task-attach-hint" data-testid="task-attachment-hint">
                {attaching ? globalT('uploading') : globalT('attachment_drop_anywhere', { mb: 25 })}
              </p>}
            </View>)
            // ⚠️ THE FULL PAGE KEEPS ITS OWN ZONE — `AttachmentUploader.tsx`'s
            // `!inPanel` branch, ported: a real `<input type="file">`, hidden,
            // driven by the `<label>` beside it, which is both the drop
            // target and the picker (a label's own click opens its `htmlFor`
            // input). `tasks-drawer-dropzone`'s own class and markup, off
            // `resources/css/shared/attachment-dropzone.css` (now shared
            // with the desktop the same way `lightbox.css` is).
            : onDropFiles ? (<>
              <input id={dropInputId} className="tasks-drawer-file" type="file" multiple disabled={attaching}
                aria-label={globalT('attachment_drop_lead')} data-testid="task-attachment-input"
                onChange={event => {
                  const chosen = event.target.files;
                  event.target.value = '';
                  if (chosen && chosen.length > 0) runDrop(Array.from(chosen));
                }} />
              <label htmlFor={dropInputId} data-testid="task-attachment-dropzone"
                className={zoneDragOver ? 'tasks-drawer-dropzone is-dragover' : 'tasks-drawer-dropzone'}
                onDragEnter={event => { if (!hasFilesReact(event)) return; event.preventDefault(); zoneDragDepth.current += 1; setZoneDragOver(true); }}
                onDragOver={event => { if (!hasFilesReact(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }}
                onDragLeave={event => {
                  if (!hasFilesReact(event)) return;
                  zoneDragDepth.current = Math.max(0, zoneDragDepth.current - 1);
                  if (zoneDragDepth.current === 0) setZoneDragOver(false);
                }}
                onDrop={event => {
                  if (!hasFilesReact(event)) return;
                  event.preventDefault();
                  zoneDragDepth.current = 0;
                  setZoneDragOver(false);
                  runDrop(Array.from(event.dataTransfer.files));
                }}>
                <i className="fas fa-cloud-arrow-up tasks-drawer-dropzone-glyph" aria-hidden="true" />
                <span className="tasks-drawer-dropzone-lead">{attaching ? globalT('uploading') : globalT('attachment_drop_lead')}</span>
                <span className="tasks-drawer-dropzone-sub">{globalT('attachment_drop_sub', { mb: 25 })}</span>
              </label>
            </>)
            // A page rendered with no drop capability at all keeps the plain
            // button — `onAttachFile` and `onDropFiles` are independent
            // capabilities, and dropping one must not silently drop the other.
            : (onAttachFile && <Button disabled={busy || attaching} onPress={() => {
              setAttaching(true);
              void onAttachFile(card.id).finally(() => setAttaching(false));
            }}>{words.addAttachment}</Button>),
        }}
        subtasks={{
          taskId: card.id, subtasks, unassignedLabel: t('unassigned'), emptyLabel: t('no_subtasks'),
          viewerCanComplete: canComplete, viewerId: me,
          onOpen: id => onOpenTask(subtaskRef(id)),
          onToggleComplete: (id, done) => { void send({ tenantId, taskId: id, type: done ? 'task.complete' : 'task.reopen' }); },
          view: {
            menuLabel: t('subtask_view'), filterHeading: t('filter'), hideCompleted: t('hide_completed'), completedLast: t('completed_last'),
            assignedToMe: t('assigned_to_me'), sortHeading: t('sort'), manualOrder: t('sort_manual'), byAssignee: t('sort_assignee'),
            aToZ: t('sort_a_z'), zToA: t('sort_z_a'), byDeadline: t('sort_due'), oldest: t('sort_oldest'), newest: t('sort_newest'),
            noDragNotice: t('subtask_sorted_no_drag'), noMatchLabel: t('no_subtasks_match'),
          },
          composer: canEdit ? {
            titlePlaceholder: words.addSubtask,
            onTitleChange: title => { composerTitle.current = title; },
            onSubmit: submitSubtask, addLabel: t('subtask_add'), busy: composer.busy, resetKey: composer.reset,
            dueDate: composer.due, dueSaid: dueSaid(composer.due),
            onDueDateChange: due => setComposer(was => ({ ...was, due })),
            schedulePicker: composerSchedule.picker,
            dateOpenLabel: t('subtask_set_due'), clearDateLabel: t('clear_date'),
            assigneeLabel: composer.assignee?.label ?? null, assigneeOpenLabel: t('subtask_assign'),
            onOpenAssigneePicker: () => undefined,
            onPickAssignee: option => setComposer(was => ({
              ...was, assignee: option.id === 'unassigned' ? null : { id: Number(option.id), label: option.label },
            })),
          } : undefined,
          datePicker,
          assignOptions,
          onNeedAssignOptions: () => undefined,
          dateOpenLabel: t('subtask_set_due'), clearDateLabel: t('clear_date'),
          assigneeOpenLabel: t('subtask_assign'), assigneeSearchPlaceholder: t('search'),
          onSetSubtaskDue: canEdit ? (id, date) => {
            void send({ tenantId, taskId: id, type: 'task.schedule', schedule: date === null ? { due_date: null, due_time: null } : { due_date: date } });
          } : undefined,
          onSetSubtaskAssignee: canEdit ? (id, personId) => { void send({ tenantId, taskId: id, type: 'task.assign', assigneeId: personId }); } : undefined,
          viewerCanEdit: canEdit,
          rowSchedulePicker: canEdit && scheduleRow ? rowSchedule.picker : undefined,
          onOpenRowSchedule: id => { setScheduleRowId(id); setRowPanel(undefined); },
          openLabel: t('subtask_open'),
          openLabelFor: sub => labels.openTask(sub.title),
          nestedLabel: t('nested_subtasks'), dragHintLabel: t('drag_hint'), renameLabel: t('subtask_rename'),
          onRename: canEdit ? (id, title) => { void send({ tenantId, taskId: id, type: 'task.update', edits: { title } }); } : undefined,
          rowMenuLabel: t('row_menu'),
          onRowMenu: writes && rowPort ? openSubMenu : undefined,
          steps: stepsAvailable ? {
            triggerLabel: t('break_into_steps'), onAsk: () => askSteps(false), busy: stepsBusy,
            reviewHeading: t('steps_review'), note: t('steps_note'), keepLabel: t('steps_keep'), editLabel: t('steps_edit'),
            items: stepsItems,
            onToggleKeep: id => setStepsItems(current => current?.map(item => item.id === id ? { ...item, kept: !item.kept } : item) ?? null),
            onEditTitle: (id, title) => setStepsItems(current => current?.map(item => item.id === id ? { ...item, title } : item) ?? null),
            addLabel: t('steps_add'), onAccept: acceptSteps, discardLabel: t('steps_discard'), onDiscard: () => setStepsItems(null),
            moreLabel: t('steps_more'), onAskMore: () => askSteps(true),
          } : undefined,
        }}
        labelsWall={{
          labels: card.labels.map(label => ({ id: label.id, name: label.name, color: label.color ?? null })),
          addLabel: t('add_label'), removeLabel: t('remove_label'), emptyLabel: null,
          onOpenPicker: () => setPicker('labels'),
          onRemove: id => { void send({ ...target, type: 'task.labels', labelIds: card.labels.filter(label => label.id !== id).map(label => label.id) }); },
          pickerOptions, pickerSearchPlaceholder: t('search'), pickerEmptyLabel: t('label_no_match'),
          // "Add one below" only where the form is: making a label is the server's.
          pickerEmptyNoOptionsLabel: canEdit && online && rowPort ? t('no_labels_add_below') : t('label_no_match'),
          onPick: option => {
            setPicker(null);
            void send({ ...target, type: 'task.labels', labelIds: [...card.labels.map(label => label.id), Number(option.id)] });
          },
          // A new label is made on the server — online only, not offered offline.
          newLabel: canEdit && online && rowPort ? {
            namePlaceholder: t('label_name'), submitLabel: t('prompt_add'), onSubmit: makeLabel,
            onNameChange: name => { newLabel.current.name = name; },
            busy: labelMaking.busy, resetKey: labelMaking.reset,
            renderColorInput: () => <input key={`label-colour-${labelMaking.reset}`} type="color" defaultValue="#667eea"
              aria-label={t('colour')} title={t('colour')} data-testid="task-labels-wall-new-color-input"
              onChange={event => { newLabel.current.color = event.target.value; }} />,
          } : undefined,
        }}
        dependencies={{
          blockedBy: (data.waitingFor ?? []).map(one => ({ id: one.id, title: one.title, open: !one.done })),
          blocking: (data.waitingOnThis ?? []).map(one => ({ id: one.id, title: one.title, open: !one.done })),
          labels: {
            blockedByHeading: t('dependency_blocked_by'), blockingHeading: t('dependency_blocking'),
            add: t('dependency_add'), remove: t('dependency_remove'), emptyBlockedBy: t('blocked_by_none'), emptyBlocking: null,
            blockedByHint: t('blocked_by_hint'), blockingHint: t('blocking_hint'),
          },
          onOpen: id => onOpenTask({ tenantId, taskId: id }),
          // "Blocking" names the OTHER task as the one waiting.
          onRemove: (id, direction) => {
            void send(direction === 'blocked_by'
              ? { ...target, type: 'task.depend', blockerId: id, on: false }
              : { tenantId, taskId: id, type: 'task.depend', blockerId: card.id, on: false });
          },
          onAdd: direction => setPicker(direction),
          pickerOptions, pickerSearchPlaceholder: t('search'),
          onPick: (direction, option) => {
            setPicker(null);
            void send(direction === 'blocked_by'
              ? { ...target, type: 'task.depend', blockerId: Number(option.id), on: true }
              : { tenantId, taskId: Number(option.id), type: 'task.depend', blockerId: card.id, on: true });
          },
        }}
        history={{
          activityLabel: t('activity_tab'),
          filter: historyFilter,
          // The reader's own setting, not a write to this task: it skips the task's write guard and sync.
          // Saved when online; the choice stays on screen either way, and a refused save says nothing.
          onFilterChange: filter => {
            setFilterChoice(filter);
            if (online && transport) void postOnline(transport, null, 'account/task-history', { filter }, mintIdempotencyKey()).catch(() => undefined);
          },
          filterLabels: { all: t('task_history_all'), comments: words.comments },
          newestFirst,
          sortLabel: newestFirst ? t('newest_first') : t('oldest_first'),
          sortAccessibilityLabel: t('sort_order', { order: newestFirst ? t('newest_first') : t('oldest_first') }),
          onToggleSort: () => setNewestFirst(was => !was),
          comments: threaded,
          commentLabels: {
            edit: t('edit'), delete: words.deleteFile, pin: t('comment_pin'), unpin: t('comment_unpin'), pinned: t('comment_pinned'), personal: globalT('personal_note'), mentioned: t('comment_mentioned'),
            react: words.commentAddReaction, attachments: { open: t('preview'), delete: words.deleteFile, empty: null },
            empty: words.noComments, report: t('report'), unknownAuthor: words.somebody,
          },
          // The activity feed is the server's, read online; newest first on the wire.
          timeline: history.timeline,
          timelineEmptyLabel: !online ? needsConnection : facts === null ? t('loading') : t('no_activity'),
          // Offline or still loading is a status, not "nothing happened", beside the comments.
          timelineNotice: facts === null,
          timelineCappedLabel: facts !== null && history.more && server && server.timeline_limit > 0 ? t('timeline_capped', { count: server.timeline_limit }) : null,
          onLoadOlder: history.loadOlder,
          loadOlderLabel: t('task_history_load_older'),
          loadingOlder: history.loading,
          earlierLabel: surfaceLabels(locale).homeShowMore,
          moreChangesLabel: labels.activityMoreChanges,
          onEditComment: id => {
            const comment = data.comments.find(one => one.id === id);
            if (comment) onDraftChange?.({ editComment: { id, body: comment.body } });
          },
          commentEditingId: editing?.id ?? null,
          commentEditor: editing && prose && onCommand ? <CommentEditor labels={labels} words={{ cancel: t('comment_edit_cancel'), save: t('comment_edit_save') }}
            busy={busy} tenantId={tenantId} commentId={editing.id} seedBody={data.comments.find(one => one.id === editing.id)!.body}
            draft={editing.body} onDraft={patch => onDraftChange?.(patch)} send={send} prose={prose}
            onCancel={() => onDraftChange?.({ editComment: undefined })} /> : undefined,
          onDeleteComment: id => setDeletingComment(id),
          onReportComment: id => { if (online && rowPort) reportContent({ kind: 'comment', id }, body => viaPath('content-reports', { ...body })); else offline(); },
          onToggleCommentPin: (id, pinned) => { void viaPath(`comments/${id}/pin`, { pinned }); },
          onToggleReaction: (commentId, emoji, mine) => { void send({ type: 'comment.react', tenantId, commentId, emoji, on: !mine }); },
          onAddReaction: () => undefined,
          onOpenCommentAttachment: (_id, attachment) => openFile(attachment),
          onDeleteCommentAttachment: (_id, attachment) => setDeletingFile(attachment.id),
          composer: canComment && prose ? <CommentComposer id={`desktop-${stable}-comment`} prose={prose} label={t('post_comment')} busy={busy}
            onUpload={onUploadFile && (file => onUploadFile(card.id, file))} onPickUpload={onPickUpload && (image => onPickUpload(card.id, image))}
            failed={labels.commentFailed} draft={draft.comment} draftPersonal={draft.commentPersonal} onDraft={(patch, personal) => {
              onDraftChange?.(patch);
              // The switch alone moved: not a keystroke.
              if (!('comment' in patch)) return;
              const text = patch.comment ?? '';
              // A personal note announces nothing: a colleague must not learn somebody is writing what they will never read.
              if (mayComment && !personal && text !== '' && text !== seen.current.comment) doing.say('typing');
              seen.current.comment = text;
            }}
            onSend={(body, personal) => send({ type: 'comment.create', tenantId, taskId: card.id, body, ...(personal ? { personal: true } : {}) })} /> : undefined,
        }}
        time={{
          // Read online: offline the section draws nothing, as for a reader who may not log.
          viewerCanLog: writes && lastRead?.viewer_can_log_time === true, taskId: card.id,
          // A withdrawn entry leaves the list at once — its `time.delete` is still queued.
          entries: listed(lastRead?.time_entries).filter(entry => !overlay.deletedEntries.includes(entry.id)).map(entry => ({
            id: entry.id, minutes: entry.minutes, entryDate: entry.entry_date, note: entry.note, who: entry.who,
            viewerCanDelete: writes && entry.viewer_can_delete,
          })),
          totalMinutes: (lastRead?.time_total_minutes ?? 0)
            - listed(lastRead?.time_entries).filter(entry => overlay.deletedEntries.includes(entry.id)).reduce((sum, entry) => sum + entry.minutes, 0), formatMinutes: formatTimeAmount,
          emptyLabel: t('no_time_logged'), deleteLabel: t('delete'),
          notePlaceholder: t('time_note'), noteLabel: t('time_note'), minutesPlaceholder: t('time_placeholder'), minutesLabel: t('time_amount'),
          datePlaceholder: t('time_date_placeholder'), dateLabel: t('time_date'),
          renderDateInput: field => <input key={`time-date-${field.resetKey}`} type="date" defaultValue={field.defaultValue}
            onChange={event => field.onChange(event.target.value)} aria-label={field.label} title={field.label} data-testid="task-detail-time-date-input" />,
          logLabel: t('log_time'), startLabel: t('run_start'), stopLabel: t('run_stop'), discardLabel: t('run_discard'),
          unattendedLabel: t('timer_unattended'), elsewhereLabel: t('timer_elsewhere'), amountInvalidLabel: t('time_not_understood'),
          run: timeRun, defaultEntryDate: today, parseAmount: parseTimeAmount,
          // `onDeleteTimeEntry()`: no confirm on the web either.
          onDeleteEntry: id => { void send({ type: 'time.delete', tenantId, entryId: id }); },
          onStartTimer: () => { void viaServer(card, 'timer/start'); },
          // Queued; the list is read again once the queue has carried it (`reads`, then `held`).
          onLogTime: (minutes, note, entryDate) => { void send({ ...target, type: 'task.log_time', minutes, entryDate, ...(note === '' ? {} : { note }) }).then(ok => { if (ok) reread(); }); },
          onStopTimer: stopTimer,
          onDiscardTimer: () => setDiscarding(true),
        }}
        deleteDialog={{
          open: deleting,
          title: words.deleteTitle,
          body: [words.deleteBinNote, ...(deletion && deletion.kept.length > 0 ? [tChoice('delete_kept_note', deletion.kept.length)] : [])].join(' '),
          note: asked > 0 ? [tChoice('delete_question', asked), ...(deletion && deletion.subtree.length > 0 ? [tChoice('delete_take_note', deletion.subtree.length)] : [])].join(' ') : undefined,
          confirmLabel: asked > 0 ? tChoice('delete_take', asked) : words.deleteGo,
          cancelLabel: words.confirmCancel,
          keepLabel: asked > 0 ? tChoice('delete_keep', asked) : undefined,
          onKeep: asked > 0 ? () => confirmDelete('promote') : undefined,
          // ⚠️ SHUT BEFORE THE COMMAND FIRES, so a second press lands on no dialog.
          onConfirm: () => confirmDelete(asked > 0 ? 'delete' : undefined),
          onCancel: () => setDeleting(false),
        }}
        mergeDialog={{
          open: merging !== null, phase: merging?.phase ?? 'pick', title: t('merge_duplicate'), cancelLabel: words.confirmCancel,
          searchPlaceholder: t('search'), onQueryChange: onMergeQuery, state: merging?.state ?? null, options: merging?.options ?? [],
          onPick: onPickMerge, sentence: merging?.sentence ?? null, moves: merging?.moves ?? [], binNote: t('merge_bin_note'),
          swapLabel: null, onSwap: () => undefined, onBack: () => setMerging(was => was && { ...was, phase: 'pick' }),
          backLabel: words.confirmCancel, goLabel: t('merge_duplicate'), busy: merging?.busy ?? false,
          onConfirm: () => { void confirmMerge(); }, onCancel: () => setMerging(null),
        }}
        hoistDialog={hoistDialog}
        labels={taskDetailViewWords(t)}
        glyphs={{
          dateEmpty: icon('far fa-calendar'), datePlus: icon('fas fa-plus'), dateClear: icon('fas fa-xmark'),
          chevron: icon('fas fa-chevron-right'), add: icon('fas fa-plus'), remove: icon('fas fa-xmark'),
        }}
        icon={icon}
        testID="task-detail"
      />
    </div>
    {deletingComment !== null && <DeleteConfirmHost labels={labels} busy={Boolean(busy)}
      title={words.deleteFile} body={[t('confirm_delete_comment')]} confirmLabel={words.deleteGo} titleId="desktop-delete-comment-title"
      onConfirm={() => {
        const commentId = deletingComment;
        setDeletingComment(null);
        void send({ type: 'comment.delete', tenantId, commentId });
      }}
      onCancel={() => setDeletingComment(null)} />}
    {deletingFile !== null && <DeleteConfirmHost labels={labels} busy={Boolean(busy)}
      // `TaskSurface`'s `onDeleteAttachment` words.
      title={t('delete')} body={[t('confirm_delete_attachment')]} confirmLabel={words.deleteGo} titleId="desktop-delete-attachment-title"
      onConfirm={() => {
        const attachmentId = deletingFile;
        setDeletingFile(null);
        void send({ type: 'attachment.delete', tenantId, attachmentId });
      }}
      onCancel={() => setDeletingFile(null)} />}
    {discarding && <DeleteConfirmHost labels={labels} busy={Boolean(busy)}
      title={t('timer_discard')} body={[t('timer_discard_sure')]} confirmLabel={t('timer_discard')} titleId="desktop-timer-discard-title"
      onConfirm={() => { setDiscarding(false); void viaPath('timer/discard'); }}
      onCancel={() => setDiscarding(false)} />}
    {blockOffer && <DeleteConfirmHost labels={labels} busy={Boolean(busy)} danger={false}
      title={t('time_block_stop_confirm').replace(':label', blockOffer.label)} body={[t('time_block_stop_body')]}
      confirmLabel={t('time_block_mark_done')} icon={icon('fas fa-circle-check')} titleId="desktop-time-block-offer-title"
      onConfirm={() => { const offer = blockOffer; setBlockOffer(null); void viaPath(`blocks/${offer.id}/complete`, { done: true }); }}
      onCancel={() => setBlockOffer(null)} />}
    {parentPick && <AddPicker title={t('convert_subtask_title')} searchPlaceholder={t('search')} cancelLabel={words.confirmCancel}
      loading={parentPick.loading} options={parentPick.options} onClose={() => setParentPick(null)} testID="task-add-picker"
      onPick={option => { setParentPick(null); void viaServer(card, 'parent', { parent_task_id: option.id, at: 'end' }); }} />}
    <RowMenuDialogs stage={converting} card={card} facts={null} labels={labels} locale={locale}
      onOnline={verb => toElsewhere(card, verb)} onDone={() => setConverting(null)} onCancel={() => setConverting(null)} />
    {transferAsk && <DeleteConfirmHost labels={labels} busy={Boolean(busy)} danger={false}
      title={words.transferToWorkspace} body={[t('transfer_disclaimer', { workspace: transferAsk.workspace ?? '' })]} confirmLabel={words.transferToWorkspace}
      icon={icon('fas fa-right-from-bracket')} titleId="desktop-transfer-confirm-title"
      onConfirm={() => {
        const option = transferAsk;
        setTransferAsk(null);
        void viaServer(card, 'transfer', { space_id: option.id }).then(made => {
          if (!made) return;
          flash(t('board_added', { name: option.label }), 'success');
          composerTitle.current = ''; // nor into the space the task just left
          onLeave?.({ tenantId, taskId: card.id, clientToken: data.clientToken });
        });
      }}
      onCancel={() => setTransferAsk(null)} />}
    {subCard && writes && <MineRowMenu bare card={subCard} labels={labels} locale={locale} today={today} state={subMenu} facts={subFacts}
      online={online && rowPort !== undefined}
      loadParents={() => (rowPort ? rowPort.parents(subCard) : Promise.resolve([]))}
      onOpen={() => undefined}
      onStage={stage => setSubMenu(was => was && { ...was, stage })}
      onMeasure={height => setSubMenu(was => {
        if (!was?.anchor) return was;
        const place = placeFor(was.anchor, height);
        return JSON.stringify(place) === JSON.stringify(was.place) ? was : { ...was, place };
      })}
      onClose={restore => { const key = subMenu?.key; setSubMenu(null); if (restore && key) subMenuButton(key)?.focus(); }}
      onOpenTask={() => onOpenTask(subtaskRef(subCard.id))}
      onCommand={send}
      onOnline={(verb, body) => viaServer(subCard, verb, body)}
      onMade={onMade}
      testID="task-detail-subtask-menu" />}
    {subCard && <RowMenuDialogs stage={subMenu?.stage ?? null} card={subCard} facts={subFacts} labels={labels} locale={locale}
      onCommand={send} onOnline={verb => toElsewhere(subCard, verb)} onDone={() => setSubMenu(null)} onCancel={() => setSubMenu(null)} />}
    {/* `TaskSurface`'s `onRemoveBoard` confirm, asked once the server has sent the
        removal back as a question — the answer is `removeAnyway()` or dropping it. */}
    {panel?.unlinkAsk && onUnlinkAnswer && <DeleteConfirmHost labels={labels} busy={Boolean(busy)} danger={false}
      title={t('board_remove')} body={[t('board_confirm_assignee', { names: panel.unlinkAsk.names.join(', ') })]} confirmLabel={t('board_remove')}
      icon={icon('fas fa-right-from-bracket')} titleId="desktop-unlink-confirm-title"
      onConfirm={() => { void onUnlinkAnswer(panel.unlinkAsk!.deadId, true); }}
      onCancel={() => { void onUnlinkAnswer(panel.unlinkAsk!.deadId, false); }} />}
  </View>;
}

/**
 * The thread's composer slot — the web's `CommentComposer`, answered by
 * `RichBox`. The send reads the box at press time; a sent comment empties it
 * through `clear()` (no remount), and a refused one keeps what was typed. The
 * unsent text lives in `DesktopWork`'s draft map, which no revision unmounts.
 */
function CommentComposer({ id, prose, label, failed, busy, onSend, onUpload, onPickUpload, draft = '', draftPersonal = false, onDraft }: {
  id: string; prose: DesktopProse; label: string; failed: string; busy?: boolean; onSend(body: string, personal: boolean): Promise<boolean>;
  /** The box's paperclip — the task's attachments, as the web's composer island uploads. */
  onUpload?(file: Pickable): Promise<{ id: number; name: string }>;
  onPickUpload?(image: boolean): Promise<{ id: number; name: string } | null>;
  draft?: string; draftPersonal?: boolean; onDraft(patch: TaskDraft, personal: boolean): void;
}) {
  const [said, setSaid] = useState(draft);
  const [refused, setRefused] = useState(false);
  // The "Personal note" switch: what is written is for its writer alone, so no typing notice and no files.
  // Seeded from the draft, which keeps the switch with the text: coming back to the task must not post it in the open.
  const [personal, setPersonal] = useState(draftPersonal);
  const box = useRef<RichBoxHandle | null>(null);
  const personalNow = useRef(false);
  personalNow.current = personal;
  const styles = useWorkStyles();
  const canUpload = Boolean(onUpload || onPickUpload);
  // ⚠️ THE BOX IS BUILT ONCE, so the file routes are switched off in place: without `data-rich-uploads` the button,
  // the `/` menu's Image, a drop and a paste are all no-ops (`askForFiles()`); the two controls are hidden too.
  useLayoutEffect(() => {
    setBoxUploads(document.getElementById(`${id}-box`), canUpload && !personal);
  }, [personal, id, canUpload]);
  // A personal note says so where it is typed: the placeholder becomes the switch's hint.
  useLayoutEffect(() => {
    const field = document.getElementById(`${id}-box`)?.querySelector<HTMLElement>('[data-rich-input]');
    if (!field) return undefined;
    // The plain words are kept ON the field: a second run while the hint is up must not take the hint for them.
    const plain = field.dataset.placeholderPlain ?? field.getAttribute('data-placeholder') ?? '';
    field.dataset.placeholderPlain = plain;
    field.setAttribute('data-placeholder', personal ? globalT('personal_note_hint') : plain);
    return undefined;
  }, [personal, id]);
  async function send() {
    const body = (box.current?.value() ?? said).trim();
    if (!body || busy) return;
    setRefused(false);
    if (!await onSend(body, personal)) {
      setRefused(true);
      return;
    }
    setSaid('');
    setPersonal(false);
    onDraft({ commentPersonal: undefined }, false);
    box.current?.clear();
  }
  return <View style={styles.stack}>
    {/* `data-personal` is app-drawer.css's hook: the box takes the gold tint a personal row has. */}
    <div data-personal={personal ? 'true' : undefined}>
      <RichBox id={id} kind="comment" stored="" draft={draft || undefined} prose={prose} handle={box} onUpload={onUpload} onPickUpload={onPickUpload}
        onDraft={text => { setSaid(text ?? ''); onDraft({ comment: text }, personalNow.current); setRefused(false); }} />
    </div>
    <View style={[styles.row, { alignItems: 'center' }]}>
      {said.trim() !== '' && <Button disabled={busy} onPress={() => { void send(); }}>{label}</Button>}
      {/* Always drawn: the first keystroke sends the typing notice, so the switch must be reachable before any text. */}
      <Toggle label={globalT('personal_note')} hint={globalT('personal_note_hint')} value={personal}
        onChange={on => { setPersonal(on); onDraft({ commentPersonal: on || undefined }, on); }} testID="task-comment-personal" />
    </View>
    {refused ? <Text style={styles.meta}>{failed}</Text> : null}
  </View>;
}

/**
 * One comment rewritten in place — the thread's `commentEditor` slot.
 *
 * ⚠️ THE SEED IS READ ONCE, AT MOUNT, and the box CLOSES rather than empties:
 * `DesktopWork` clears `draft.editComment` once the save it admitted is still
 * the one on screen, so a keystroke landing during the await is never lost.
 */
function CommentEditor({ labels, words, busy, tenantId, commentId, seedBody, draft, onDraft, send, onCancel, prose }: {
  labels: WorkLabels; words: { cancel: string; save: string }; busy?: boolean; tenantId: number; commentId: number; seedBody: string;
  draft?: string; onDraft(patch: TaskDraft): void; prose: DesktopProse;
  send(command: DesktopCommand): Promise<boolean>; onCancel(): void;
}) {
  const styles = useWorkStyles();
  const [body, setBody] = useState(draft ?? seedBody);
  const [refused, setRefused] = useState(false);
  const box = useRef<RichBoxHandle | null>(null);
  async function save() {
    const trimmed = (box.current?.value() ?? body).trim();
    if (!trimmed || busy) return;
    setRefused(false);
    if (!await send({ type: 'comment.update', tenantId, commentId, body: trimmed })) setRefused(true);
  }
  return <View style={styles.stack}>
    {/* The draft is what keeps this box OPEN, so a clean box still names its body. */}
    <RichBox id={`desktop-${tenantId}-${commentId}-commentEdit`} kind="commentEdit" stored={seedBody} draft={draft} prose={prose} handle={box}
      onDraft={text => { setBody(text ?? seedBody); onDraft({ editComment: { id: commentId, body: text ?? seedBody } }); setRefused(false); }} />
    <View style={styles.row}>
      <Button disabled={busy} onPress={onCancel}>{words.cancel}</Button>
      <Button disabled={busy || !body.trim()} onPress={() => { void save(); }}>{words.save}</Button>
    </View>
    {refused ? <Text style={styles.meta}>{labels.commentFailed}</Text> : null}
  </View>;
}
