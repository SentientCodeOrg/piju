/**
 * What a long press on a card offers, wherever that card is drawn.
 *
 * ⚠️ ONE COMPONENT, FIVE SURFACES, FOR THE REASON `cards.ts` GIVES ABOUT THE
 * CARD ITSELF. My tasks, Home, a board, Search and the drawer's subtasks all
 * draw the same row; a menu written per screen would offer four different sets
 * of acts on one task, and the one that drifts is always the screen nobody
 * opened this week. It owns the sheets it opens too — When, Priority, Who,
 * Move — because those are the same sheets the drawer opens and there is no
 * reason for a caller to know that.
 *
 * ⚠️ A LONG PRESS OFFERS ONLY QUEUED COMMANDS. The drawer's own ⋯ adds its
 * "Add …" rows through `drawerAdds`, and — given `drawer` — the web's menu
 * (`resources/js/web/menu/row.ts` `itemsFor()`): duplicate, follow-up, convert,
 * add to space, share, each gated on `Drawer.canEdit`. Five of those run
 * online (`wire/online.ts`); they are inert with no connection, refused while
 * anything under the task is still queued, and one press is one request.
 *
 * ⚠️ `Move` IS SECTIONS; `Move to space` IS BOARDS (fix round, finding 13,
 * owner correction — supersedes this file's earlier "not boards" note).
 * `task.move`'s `space_id` sends the task to another board's own rank, no
 * section named — the reader's next "Move to…" there picks one once they
 * can see what the destination already holds, the same two-question shape
 * `DesktopTaskPanel.tsx`'s combined picker collapses into one.
 */

import React, { useContext, useEffect, useState } from 'react';
import { Alert, Platform, Share } from 'react-native';
import { NavigationContext } from '@react-navigation/native';

import { ActionSheet, type Action, type ActionSheetProps } from './sheets/ActionSheet';
import { ChoiceSheet, type Choice, type ChoiceSheetProps } from './sheets/ChoiceSheet';
import { CORNER, ChoiceMenu, ContextMenu, type Anchor, type MenuGroup, type MenuItem } from './sheets/ContextMenu';
import { WhenSheet, type WhenSheetProps } from './sheets/WhenSheet';
import { type MergeSheetProps } from './sheets/MergeSheet';
import { settleMergedDrawers, useControlledSheet, useSheet } from './sheets/host';
import { strings } from './strings';
import { once, priorityQuestion, sectionQuestion } from './rowPickers';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { mergeMoveLines } from '@piju/ui/components/app/task/taskDetailViewWords';
import { useApp, useView, type App } from './state';
import { deviceRandomBytes } from './platform';
import { completedTaskNews, useDone, useNotice, useOpenFocus } from './parts';
import { focusLabels } from '@piju/ui/focus-labels';
import { sections as storedSections, storedPeople } from '@piju/core/store/store';
import {
  PinLimitReached, assignTask, completeTask, convertType, deleteTask, editTask, linkSpace, moveTask, reopenTask, scheduleTask,
  setDayPriority, setHomeSpace, setTaskFlags, unlinkSpace,
} from '@piju/core/actions/write';
import { deletePreview, linkTargets, type DeletePreview, type Drawer, type DrawerLink } from '@piju/core/view/drawer';
import { forgetDepartedTask } from '@piju/core/store/apply';
import type { Db } from '@piju/core/store/db';
import {
  OnlineError, OnlineRefused, act, history, mergeOptions, mergePreview, parentOptions, spaceOptions,
  type ActResult, type ActVerb, type ParentOption, type TransferSpaceOption,
} from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { boardNotes, type NoteCard } from '@piju/core/view/notes';
import type { Card } from '@piju/core/view/cards';
import { clockLabel, datedDay } from '@piju/core/when/format';
import { pinWords } from './pinning';
import { flagsOf, snoozeDays } from '@piju/core/view/flags';
import { mineStrings } from '@piju/ui/generated/mine';
import { QUADRANTS, type Quadrant } from '@piju/core/view/matrix';

/** "Nobody" — a negative no real id can be. */
const NOBODY = -1;

/**
 * Tasks with an online verb on the wire, by `tenant:id`.
 *
 * ⚠️ MODULE STATE, BECAUSE THE MENU IS GONE BEFORE THE ANSWER. A row closes its
 * menu as it runs, so a re-opened menu is a new component; a guard held in it
 * would let a second press mint a second `X-Idempotency-Key`, and a second copy.
 */
const inFlight = new Set<string>();

/**
 * Whether the queue still has something to say about this task or anything
 * under it.
 *
 * ⚠️ `isPending` ASKS ABOUT THE ONE ROW. Duplicate and to-space copy the whole
 * branch off the server, so a sub-task's unsent edit would be copied stale.
 */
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

type Words = ReturnType<typeof taskDetailLabels>;
/** A menu row; `disabled` is drawn dimmed by the anchored menu. */
type Row = Action & { disabled?: boolean };
/** One picker's props, whichever of the two draws it. */
type Question = ChoiceSheetProps<string | number>;

/** `one|many` with `:count`, the web's `trans_choice` for the two-form locales. */
export function plural(text: string, count: number): string {
  const forms = text.split('|');

  return (forms[count === 1 ? 0 : forms.length - 1] ?? text).replaceAll(':count', String(count));
}

/** The server's own sentence when it sent one, else `save_failed`. */
function refusal(words: Words, error: unknown): string {
  if (error instanceof OnlineRefused) return words.waitForSync;

  const body = error instanceof OnlineError ? error.body : null;

  return typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
    ? (body as { error: string }).error
    : words.saveFailed;
}

/** One confirm, the web's `TasksConfirm.ask()` shape, as the platform's alert. */
function confirm(words: Words, title: string, lines: string[], go: string, then: () => void, danger = false): void {
  Alert.alert(title, lines.join('\n\n'), [
    { text: words.confirmCancel, style: 'cancel' },
    { text: go, style: danger ? 'destructive' : 'default', onPress: then },
  ]);
}

/**
 * `DeleteDialogHost`'s dialog: the bin first, then the sub-tasks question (`asked`), then who stays (`kept`);
 * with neither, a plain confirm that still names the bin. Shared with Home's stale review so a drop asks the same.
 */
export function confirmDelete(words: Words, known: DeletePreview | null | undefined, remove: (subtasks?: 'delete' | 'promote') => void): void {
  const asked = known?.asked?.length ?? 0;
  const kept = known?.kept?.length ?? 0;
  const keptNote = kept > 0 ? [plural(words.deleteKeptNote, kept)] : [];

  if (asked === 0) {
    confirm(words, words.deleteTitle, [words.deleteBinNote, ...keptNote], words.deleteGo, () => remove(), true);

    return;
  }

  Alert.alert(words.deleteTitle, [
    words.deleteBinNote,
    plural(words.deleteQuestion, asked),
    `${plural(words.deleteTake, asked)}: ${plural(words.deleteTakeNote, asked)}`,
    `${plural(words.deleteKeep, asked)}: ${plural(words.deleteKeepNote, asked)}`,
    ...keptNote,
  ].join('\n\n'), [
    { text: plural(words.deleteTake, asked), style: 'destructive', onPress: () => remove('delete') },
    { text: plural(words.deleteKeep, asked), onPress: () => remove('promote') },
    { text: words.confirmCancel, style: 'cancel' },
  ]);
}

/** What an online verb made, for the drawer to open (D10). */
export type Made = { kind: 'task'; id: number; clientToken?: string | null } | { kind: 'space'; id: number } | { kind: 'note'; note: NoteCard };

/** `merge_done`'s own `:count` — every counted kind `mergeMoveLines` lists, minutes/recurrence left out (a duration, not an item moved). */
function totalMerged(moved: Record<string, unknown>): number {
  const dropped = Number(moved.dependencies_dropped ?? 0);

  return ['comments', 'attachments', 'subtasks', 'labels', 'fields', 'followers', 'spaces']
    .reduce((sum, key) => sum + Number(moved[key] ?? 0), 0)
    + Math.max(0, Number(moved.dependencies ?? 0) - dropped);
}

/** Whether a row with this id has reached the store. */
async function holds(app: App, table: 'tasks' | 'spaces', tenantId: number, id: number): Promise<boolean> {
  return !!await app.db.get(`select 1 as n from ${table} where tenant_id = ? and id = ?`, [tenantId, id]);
}

/**
 * Fix round, finding 7: "Move to space" (`storedSpaces()`, the generic store
 * accessor — no role or archived filter at all) offered every board in the
 * workspace, archived ones and ones the reader can only view or comment on.
 * `linkTargets`'s own filter, ported (`drawer.ts:799-803` — `role in ('owner',
 * 'editor')`, `archived_at is null`) — never a MOVE destination the reader
 * cannot actually write to, or one nobody can see any more.
 */
export async function writableSpaces(db: Db, tenantId: number): Promise<{ id: number; name: string }[]> {
  return db.all<{ id: number; name: string }>(
    `select s.id, s.name
       from spaces s
       join space_roles r on r.tenant_id = s.tenant_id and r.space_id = s.id and r.role in ('owner', 'editor')
      where s.tenant_id = ? and s.archived_at is null
      order by s.name, s.id`,
    [tenantId]
  );
}

/** A note as the notes list draws it, read off the space it landed on. */
async function noteCard(app: App, tenantId: number, noteId: number): Promise<NoteCard | null> {
  const row = await app.db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [tenantId, noteId]);
  if (!row) return null;

  return (await boardNotes(app.db, tenantId, Number(row.space_id))).groups
    .flatMap((group) => group.notes)
    .find((one) => one.id === noteId) ?? null;
}

/**
 * D8: "Move up"/"Move down", when the caller has a well-ordered neighbour to
 * move against — never drawn on a list whose current order is not the one a
 * move would write (a due/priority sort, say), because writing `after_id`/
 * `before_id` off a sort the server never agreed to would reorder a list the
 * reader was not looking at.
 */
export interface MoveNeighbours {
  canUp: boolean;
  canDown: boolean;
  onUp: () => Promise<void>;
  onDown: () => Promise<void>;
}

/** The matrix's four quadrant names and "Move to…", read off the generated mine projection (`js.matrix_*`). */
export function matrixWords(locale: string) {
  const t = (key: string): string => mineStrings[locale]?.[key] ?? mineStrings.en?.[key] ?? key;

  return {
    moveTo: t('matrix_move_to'),
    name: { do: t('matrix_do'), plan: t('matrix_plan'), delegate: t('matrix_delegate'), drop: t('matrix_drop') } as Record<Quadrant, string>,
  };
}

/**
 * The matrix layout's "Move to…": a phone has no dragging, so this is the move. It replaces the section
 * "Move to…" there, which the matrix does not show.
 */
export interface MatrixMove {
  /** The quadrant the task is in now, ticked. */
  current: Quadrant;
  onMove: (to: Quadrant) => Promise<void>;
}

/**
 * Owner request (this round): the long-press menu's first-level rows, as a
 * hook — `useTaskActionGroups(props).groups` is exactly `MenuGroup[]`, the
 * shape `MoreMenu`/`ContextMenu` already take, so the drawer's own `⋯` can
 * draw its native menu from this later with no change here. `TaskActions`
 * itself is now a thin wrapper (`.render()`, below) — same component, same
 * behaviour, same hook-call order; nothing here changed but the split.
 *
 * ⚠️ FOLLOW-UP PICKERS ARE NOT PART OF THIS HOOK'S RETURN YET — When,
 * Priority, Who, Move, Convert, Add to space, the delete confirm — each is
 * still `render()`'s own job, keyed off `asking`/`question` (both returned
 * here too). A caller of the hook alone gets the first-level menu only; a
 * picker press still needs `render()` mounted somewhere to draw the next
 * page, anchored at that picker's own measured point. Wiring the drawer's
 * `⋯` to `<MoreMenu>` is future work (owner, this round) — not done here.
 */
export function useTaskActionGroups({
  card, at, onOpen, onClose: closeCaller, drawerAdds, opening, drawer, onMade, beforeOnline, move, matrix, onSelect, externalMenu,
}: {
  card: Card;
  /** The matrix layout's own "Move to…" (a quadrant). */
  matrix?: MatrixMove;
  /** D8: the row's own up/down, given by a caller that knows the visible order. */
  move?: MoveNeighbours;
  /**
   * Fix round item 1: "Select" — ticks this row and enters the CALLER's own
   * select mode (My tasks or a board). Absent draws no row at all (the
   * drawer's own ⋯, which has no list to select within, never gets one).
   */
  onSelect?: () => void;
  /**
   * Where the press that opened this landed, OR — for a caller drawing its
   * own first level (`externalMenu`, below) — a point measured from that
   * control instead: `MoreMenu`'s own `measureInWindow` on the ⋯ button, not
   * the press. Given, the menu and its pickers are anchored there, as the
   * platform's own are; absent — a caller with no point to give — they are
   * the bottom sheets they always were.
   */
  at?: Anchor;
  /** Opening the drawer, when the caller has one to open. */
  onOpen?: () => void;
  onClose: () => void;
  /**
   * The drawer's own ⋯ on the task it shows: these rows lead, and done, when
   * and priority are left out — its header and status line already draw them.
   */
  drawerAdds?: Action[];
  /**
   * Skip the menu and open one picker — the drawer's place switcher opens
   * Move, the eye's "Add to space" opens the same spaces step its own ⋯
   * row does.
   */
  opening?: 'move' | 'spaces';
  /**
   * The drawer this menu is the ⋯ of. Given, the web's rows join (see the
   * file's header); `canEdit` null is an old server, which keeps today's rows.
   */
  drawer?: Drawer;
  /** Open what an online verb made, once the pull has landed it (D10). */
  onMade?: (made: Made) => void;
  /**
   * Admit anything still being typed to the queue, before an online verb reads
   * the server's copy. False (a save that failed) sends nothing.
   */
  beforeOnline?: () => Promise<boolean>;
  /**
   * The caller already draws the first-level menu itself — the drawer's own
   * `⋯`, now `MoreMenu` (iOS: native SwiftUI `Menu`; Android: its own
   * `ContextMenu`, built from this hook's own `groups`). `render()` below
   * must then draw ONLY the follow-up pickers `asking` names, never its own
   * first-level `ContextMenu`/`ActionSheet` on top of a menu that is already
   * open elsewhere.
   */
  externalMenu?: boolean;
}): {
  /** The first-level menu — `ContextMenu`/`MoreMenu`'s own `MenuGroup[]`. */
  groups: MenuGroup[];
  asking: string | null;
  render: () => React.ReactElement | null;
} {
  const app = useApp();
  const sayDone = useDone();
  const notice = useNotice();
  const openFocus = useOpenFocus();
  const priorities = taskRowLabels(app.locale).priorities;
  const words = taskDetailLabels(app.locale);
  const [asking, setAsking] = useState<
    'when' | 'priority' | 'who' | 'move' | 'move-space' | 'delete' | 'gone' | 'convert' | 'spaces' | 'link' | 'parent' | 'snooze' | 'snooze-date' | 'quadrant' | null
  >(opening ?? null);
  const [link, setLink] = useState<DrawerLink | null>(null);
  const [parents, setParents] = useState<ParentOption[] | null>(null);
  const [transfers, setTransfers] = useState<TransferSpaceOption[] | null>(null);
  const [includeSubtasks, setIncludeSubtasks] = useState(true);
  // ⚠️ `externalMenu` LIVES AS LONG AS ITS ROW, so a close — a picker swiped
  // away included — returns it to rest itself; nothing unmounts it to do that.
  const onClose = externalMenu
    ? () => { setAsking(null); setLink(null); setParents(null); closeCaller(); }
    : closeCaller;

  // ⚠️ THE MENU CLOSES ITSELF BEFORE IT RUNS A ROW, and a row that opens a
  // picker must survive that. Both sheets call `onClose` then the row in one
  // batch, so `onClose` straight to the caller unmounted this before the
  // picker's own `setAsking` could draw it. `dismiss` only marks the menu gone;
  // a row's `setAsking` lands after it and wins.
  const dismiss = () => setAsking((now) => now ?? 'gone');

  useEffect(() => {
    if (asking === 'gone') onClose();
  }, [asking, onClose]);

  // Shared per read: a list of rows each holding this hook asks these once, not once a row.
  // ⚠️ THE TASK'S HOME BOARD — the assignee menu offers only who can see it
  // (`TaskService::assign`'s own `canView` check), matching the web's `/assignable`.
  const people = useView(
    (held) => once(held, `people:${card.tenantId}:${card.spaceId}`, () => storedPeople(held.db, card.tenantId, card.spaceId)),
    [card.tenantId, card.spaceId]
  ) ?? [];
  const sections = useView(
    (held) => once(held, `sections:${card.tenantId}:${card.spaceId}`, () => storedSections(held.db, card.tenantId, card.spaceId)),
    [card.tenantId, card.spaceId]
  ) ?? [];
  /**
   * D8 (fix round, finding 13): "Move to space" — every board in this task's
   * own workspace the reader can actually write to (fix round, finding 7).
   */
  const boards = useView((held) => once(held, `boards:${card.tenantId}`, () => writableSpaces(held.db, card.tenantId)), [card.tenantId]) ?? [];

  // The reader's own pin and hold on this task — the menu's Pin/Unpin and Snooze/Unsnooze.
  const flags = useView(
    (held) => once(held, `flags:${card.tenantId}:${card.id}`, () => flagsOf(held.db, card.tenantId, card.id, held.today)),
    [card.tenantId, card.id]
  );

  // `externalMenu` (a row's own hold menu) asks at Delete's press instead, not on every revision.
  const preview = useView(
    async (held) => (externalMenu ? null : deletePreview(held.db, card.tenantId, card.id)),
    [externalMenu, card.tenantId, card.id]
  );
  const targets = useView(
    async (held) => (drawer ? linkTargets(held.db, card.tenantId, card.id) : null),
    [drawer !== undefined, card.tenantId, card.id]
  ) ?? [];
  /** Null is an old server: today's rows stay, the new ones stay hidden. */
  const canEdit = drawer?.canEdit ?? null;
  const links = drawer?.links ?? [];
  const hasSubtasks = (drawer?.subtasks.length ?? 0) > 0;
  const offline = app.offline || app.transport === null;

  // The Join-workspace half of Add to space lives in other workspaces, so it is asked for.
  useEffect(() => {
    // iOS's own menu opens Add to space as a submenu, with no moment to ask in — so the drawer asks up front.
    // A task still waiting for its server id has nothing to ask about yet.
    const wanted = asking === 'spaces' || (Platform.OS === 'ios' && drawer !== undefined && canEdit === true && card.id > 0);
    if (!wanted || transfers !== null || offline || !app.manyWorkspaces || !app.transport) return;
    void spaceOptions(app.transport, card.tenantId, card.id)
      .then((options) => setTransfers(options.transfer_spaces))
      // Asked ahead (iOS) and refused: left unasked, so the next Add to space asks again.
      .catch(() => setTransfers(asking === 'spaces' ? [] : null));
  }, [asking, transfers, offline, app.manyWorkspaces, app.transport, card.tenantId, card.id, drawer !== undefined, canEdit]);

  /**
   * One online verb: refused while anything under the task is queued, one
   * request per press, the server's sentence on a refusal.
   */
  const online = <V extends ActVerb>(verb: V, body: Record<string, unknown>, then: (result: ActResult<V>) => Promise<void>) => {
    const key = `${card.tenantId}:${card.id}`;
    const transport = app.transport;

    if (inFlight.has(key) || app.offline || transport === null) return;
    inFlight.add(key);

    void (async () => {
      try {
        if (beforeOnline && !await beforeOnline()) return;

        if (await pendingUnder(app.db, card.tenantId, card.id)) {
          Alert.alert(words.waitForSync);

          return;
        }

        // ⚠️ A FRESH KEY PER PRESS: a retry of THIS press is the server's job.
        await then(await act(transport, app.db, card.tenantId, card.id, verb, body, mintIdempotencyKey(deviceRandomBytes)));
      } catch (error) {
        Alert.alert(refusal(words, error));
      } finally {
        inFlight.delete(key);
      }
    })();
  };

  /**
   * D10: the pull is the only way a row enters the store, so open it after one
   * — a pull that STARTED after the answer, and one more if that missed it.
   * Then it gives up quietly: the thing exists, the next sync brings it.
   */
  const follow = async (find: () => Promise<Made | null>) => {
    for (let tries = 0; tries < 2; tries += 1) {
      await app.syncAfter();
      const found = await find();

      if (found) {
        onMade?.(found);

        return;
      }
    }
  };
  const followTask = (id: number) => follow(async () => (await holds(app, 'tasks', card.tenantId, id) ? { kind: 'task', id } : null));

  // Asked when the menu opens, so the row says why before anybody presses it.
  const waiting = useView(
    async (held) => (drawer ? pendingUnder(held.db, card.tenantId, card.id) : false),
    [drawer !== undefined, card.tenantId, card.id]
  ) === true;
  /** Why an online row cannot act now, or null when it can. */
  const cannot = offline
    ? words.needsConnection
    : waiting
      ? words.waitForSync
      : inFlight.has(`${card.tenantId}:${card.id}`) ? '' : null;

  /** A row that needs the server: dimmed, and saying why, while it cannot act. */
  const onlineRow = (key: string, label: string, icon: Action['icon'], run: () => void): Row => ({
    key,
    label,
    icon,
    detail: cannot || undefined,
    disabled: cannot !== null,
    run: cannot !== null ? () => {} : run,
  });

  const wrote = () => {
    app.touch();
    setAsking(null);
    onClose();
  };

  /** One `task.flags` write. A thirteenth pin is refused on the device, before the queue, with the server's sentence. */
  const flag = async (changes: Parameters<typeof setTaskFlags>[3]) => {
    try {
      await setTaskFlags(app.db, card.tenantId, card.id, changes);
      wrote();
    } catch (error) {
      if (!(error instanceof PinLimitReached)) throw error;

      const said = pinWords(app.locale).limit;

      Alert.alert(said === 'pin_limit_reached' ? error.message : said);
      setAsking(null);
      onClose();
    }
  };

  const actions: Row[] = drawerAdds ? [...drawerAdds] : [
    {
      key: 'done',
      icon: card.done ? 'close' : 'tick',
      label: card.done ? strings.reopen : strings.markDone,
      run: async () => {
        await (card.done
          ? reopenTask(app.db, card.tenantId, card.id)
          : completeTask(app.db, card.tenantId, card.id));
        app.touch();
        if (!card.done) sayDone(await completedTaskNews(app, card));
      },
    },
    {
      key: 'when',
      icon: 'when',
      label: strings.when,
      // ⚠️ THE CURRENT VALUE ON THE ROW, so the menu says what it would be
      // changing rather than making somebody open a sheet to find out.
      detail: card.when ?? undefined,
      run: () => setAsking('when'),
    },
    {
      key: 'priority',
      icon: 'priority',
      label: strings.priority,
      detail: card.priority === 'medium' ? undefined : priorities[card.priority as keyof typeof priorities],
      run: () => setAsking('priority'),
    },
  ];

  // ⚠️ `row.ts`'s ORDER: the two that make a task, then what it is and where.
  if (drawer && canEdit === true) {
    actions.push(
      onlineRow('duplicate', words.duplicateTask, 'add', () => online('duplicate', {}, (made) => followTask(made.task_id))),
      onlineRow('follow-up', words.createFollowUp, 'forward', () => online('follow-up', {}, (made) => followTask(made.task_id))),
      { key: 'convert', icon: 'checklist', label: words.convertTo, run: () => setAsking('convert') },
      { key: 'spaces', icon: 'board', label: words.addToBoard, run: () => setAsking('spaces') },
      // A2 (D6): merge and history are online-only, `onlineRow`'s own offline
      // line while there is no connection — `MergeSheet` (`sheets/MergeSheet.tsx`)
      // hosts the shared Tier A `MergeDialog`: a live search re-querying
      // `mergeOptions()`, a preview, the bin note, "Keep 'X' instead" to merge
      // the other way, then the write.
      onlineRow('merge', words.merge, 'link', () => {
        const transport = app.transport;

        if (transport === null) return;

        // ⚠️ SURVIVOR/ABSORBED, NOT "CARD/PICKED" — swapping means the
        // CURRENT drawer's own task is the one that goes; every call below
        // takes the pair this way so the direction is never guessed from
        // which id happens to be `card.id`.
        const previewOf = (survivorId: number, absorbedId: number) => Promise.all([
          pendingUnder(app.db, card.tenantId, survivorId),
          pendingUnder(app.db, card.tenantId, absorbedId),
        ]).then(([survivorPending, absorbedPending]) => {
          if (survivorPending || absorbedPending) return { error: words.waitForSync };

          return mergePreview(transport, card.tenantId, survivorId, absorbedId)
            .then((result) => ({ moved: result.moved, survivor: result.survivor, absorbed: result.absorbed }))
            .catch((error: unknown) => ({ error: refusal(words, error) }));
        });

        // ⚠️ NOT `online()` — that helper always acts on `card.id`, and a
        // swapped merge's survivor is the OTHER task. Same guard shape
        // (module `inFlight`, both ids' `pendingUnder`, the refusal alert)
        // keyed by the ACTING id instead.
        const confirmMerge = async (survivorId: number, absorbedId: number, moved: Record<string, unknown>): Promise<boolean> => {
          const key = `${card.tenantId}:${survivorId}`;

          if (inFlight.has(key)) return false;
          inFlight.add(key);

          try {
            if (await pendingUnder(app.db, card.tenantId, survivorId) || await pendingUnder(app.db, card.tenantId, absorbedId)) {
              Alert.alert(words.waitForSync);

              return false;
            }

            await act(transport, app.db, card.tenantId, survivorId, 'merge', { from_task_id: absorbedId }, mintIdempotencyKey(deviceRandomBytes));
            // The absorbed task is gone — its own row and queue, `transfer`'s own local removal.
            await forgetDepartedTask(app.db, card.tenantId, absorbedId);
            app.touch();
            notice(words.mergeDone.replaceAll(':count', String(totalMerged(moved))));

            return true;
          } catch (error) {
            Alert.alert(refusal(words, error));

            return false;
          } finally {
            inFlight.delete(key);
          }
        };

        openMerge({
          currentId: card.id,
          title: words.merge,
          cancelLabel: words.confirmCancel,
          searchPlaceholder: words.mergeSearch,
          loadingLabel: words.loading,
          noMatch: words.mergeNoMatch,
          nothingMoves: words.mergeNothingMoves,
          binNote: words.mergeBinNote,
          backLabel: words.mergeBack,
          goLabel: words.mergeConfirm,
          sentenceFor: (absorbed, survivor) => words.mergeSentence.replaceAll(':absorbed', absorbed).replaceAll(':survivor', survivor),
          swapLabelFor: (title) => words.mergeSwap.replaceAll(':title', title),
          moveLinesFor: (moved) => mergeMoveLines(moved, taskDetailT(app.locale), (key, count) => plural(taskDetailT(app.locale)(key), count)),
          // Fix round, finding 3: a refused search (offline, a server refusal)
          // answers `{ error }` — the same shape `preview` already uses —
          // never a rejection `MergeSheet` would read back as "no match".
          search: (query) => mergeOptions(transport, card.tenantId, card.id, query)
            .then((answer) => answer.options)
            .catch((error: unknown) => ({ error: refusal(words, error) })),
          preview: previewOf,
          confirm: confirmMerge,
          onClose: () => {},
          // Fix round, finding 1: the CURRENT drawer's own task departed —
          // its route is replaced with the survivor's; a survivor elsewhere
          // in the stack stays put, and the absorbed task's own drawer, if
          // any, is dropped instead.
          onMerged: (survivorId, absorbedId) => settleMergedDrawers(
            { tenantId: card.tenantId, id: card.id },
            { tenantId: card.tenantId, id: survivorId, clientToken: null },
            { tenantId: card.tenantId, id: absorbedId },
          ),
        });
      }),
      onlineRow('history', words.history, 'time', () => {
        const transport = app.transport;

        if (transport === null) return;

        void history(transport, card.tenantId, card.id).then((answer) => {
          openChoice({
            title: words.history,
            // ⚠️ FIX ROUND, FINDING 6: `row.at` IS ALREADY 'Y-m-d H:i' IN THE
            // READER'S OWN ZONE (`TaskTimeline::inReaderZone()`), not an ISO
            // instant — `new Date(row.at)` (`localMoment`'s own contract)
            // would ask a SECOND, device-local zone conversion of a string
            // that carries no offset to convert, at the mercy of however the
            // engine parses a non-ISO, space-separated date. Sliced instead.
            choices: answer.timeline.map((row, index) => {
              // `row.at` is 'Y-m-d H:i', space-separated, never a single slice.
              const [datePart, timePart] = row.at ? row.at.split(' ') : ['', ''];

              return {
                value: index,
                label: row.text,
                detail: row.at ? `${row.actor} · ${datedDay(datePart, app.today)} ${clockLabel(timePart, app.clockFormat)}` : row.actor,
              };
            }),
            onChoose: () => {},
            onClose: () => {},
          });
        }).catch((error: unknown) => Alert.alert(refusal(words, error)));
      }),
    );
  }

  // ⚠️ OFFERED ONLY WHERE THERE IS SOMEBODY TO OFFER, like the composer's chip.
  // A workspace of one, or a device whose directory has not reconciled, would
  // get a row whose sheet is empty — the control-that-answers-nothing this app
  // refuses everywhere else.
  if (people.length > 1 && canEdit !== false) {
    actions.push({
      key: 'who',
      icon: 'person',
      label: strings.assignee,
      detail: card.assignee?.name,
      run: () => setAsking('who'),
    });
  }

  // ⚠️ AND ONLY WHERE THERE IS SOMEWHERE TO MOVE IT TO. A board with no
  // sections has one column, and "Move to…" on it is a sheet with one row that
  // does nothing.
  if (matrix && canEdit !== false) {
    actions.push({ key: 'quadrant', icon: 'board', label: matrixWords(app.locale).moveTo, run: () => setAsking('quadrant') });
  } else if (sections.length > 0 && canEdit !== false) {
    actions.push({ key: 'move', icon: 'board', label: words.moveTo, run: () => setAsking('move') });
  }

  // D8 (fix round, finding 13): "Move to board" — a queued `task.move` naming
  // the destination's `space_id`, dropped at the end with no section (the
  // reader can "Move to…" within it afterwards). Offered only where there is
  // another board to name.
  if (boards.filter((one) => one.id !== card.spaceId).length > 0 && canEdit !== false) {
    actions.push({ key: 'move-space', icon: 'workspace', label: words.moveToSpace, run: () => setAsking('move-space') });
  }

  // D8: reorder without a drag, over whichever neighbour the caller's own
  // visible order names — see `MoveNeighbours`'s own docblock on why this is
  // withdrawn (not merely disabled) the moment that order stops being one a
  // move could honestly write back.
  if (move) {
    actions.push(
      { key: 'move-up', icon: 'collapse', label: strings.moveUp, disabled: !move.canUp, run: move.canUp ? () => { void move.onUp().then(() => app.touch()); } : () => {} },
      { key: 'move-down', icon: 'expand', label: strings.moveDown, disabled: !move.canDown, run: move.canDown ? () => { void move.onDown().then(() => app.touch()); } : () => {} },
    );
  }

  // Fix round, item 1: "Select" — the row-menu entry point into the
  // caller's own select mode, alongside the screen's own ⋯ → "Select".
  if (onSelect) {
    actions.push({ key: 'select', icon: 'checklist', label: mineLabels(app.locale).bulkSelectShort, run: onSelect });
  }

  // ⚠️ THE READER'S OWN FLAGS (D1–D7), UNGATED BY `canEdit`: anybody who can see a task may pin or hold it.
  // Finished work has nothing to pin or hold back.
  if (!card.done) {
    const pins = pinWords(app.locale);

    actions.push(
      { key: 'pin', icon: flags?.pinned ? 'unpin' : 'pin', label: flags?.pinned ? pins.unpin : pins.pin, run: () => void flag({ pinned: !flags?.pinned }) },
      // Today's top priority, linked to this task. Only a SYNCED task (a negative id is not yet): the write queues under the default
      // workspace, and a temp id named there could not be re-aimed. The WHOLE title: core cuts it by characters. Never `priority`, the rank.
      ...(card.id > 0 ? [{
        key: 'day-priority', icon: 'priority' as const, label: pins.priority,
        // Nothing on a list or board changes, so the save says so (desktop's own "saved" flash).
        run: () => void setDayPriority(app.db, app.today, card.title, { tenantId: card.tenantId, id: card.id })
          .then(() => { app.touch(); notice(mobileLabels(app.locale).saved); }, () => notice(words.saveFailed)),
      }] : []),
      flags?.held
        ? { key: 'unsnooze', icon: 'time', label: pins.unsnooze, run: () => void flag({ snoozed_until: null, parked: false }) }
        : { key: 'snooze', icon: 'time', label: pins.snooze, run: () => setAsking('snooze') },
    );
  }

  if (onOpen) {
    actions.push({
      key: 'open',
      icon: 'forward',
      label: strings.openTask,
      run: () => {
        onClose();
        onOpen();
      },
    });
  }

  // ⚠️ UNGATED, LIKE THE WEB'S OWN ROW (`row.ts:1270-1284`) — a viewer can
  // start a run; `settleRun`/`reconcileRun` skip filing below commenter (D25)
  // rather than a menu row second-guessing who is allowed to focus.
  actions.push({
    key: 'open-focus',
    icon: 'focus',
    label: focusLabels(app.locale).openInFocus,
    run: () => {
      onClose();
      openFocus({ tenantId: card.tenantId, id: card.id });
    },
  });

  // D12: the platform's share sheet has Copy, and there is no clipboard dependency.
  // A task this phone made has no address on the server until its create lands.
  if (drawer && card.id > 0) {
    actions.push({
      key: 'share',
      icon: 'link',
      label: words.shareTaskLink,
      run: () => { void Share.share({ message: `${app.pairing?.baseUrl ?? app.serverUrl}/items/${card.id}/open` }); },
    });
  }

  const remove = async (subtasks?: 'delete' | 'promote') => {
    await deleteTask(app.db, card.tenantId, card.id, undefined, subtasks);
    app.touch();
  };

  /**
   * ⚠️ THE SUB-TASKS QUESTION, WHEN THERE IS ONE — `deletePreview`'s `asked`,
   * never a count of children: a child listed on a space of its own stays
   * whatever the answer, and is only mentioned.
   */
  const deleteRun = (known: typeof preview): (() => void) => (
    // ⚠️ ANCHORED, IT ASKS IN A SHEET — a menu row has no second tap to arm.
    (known?.asked?.length ?? 0) > 0 || (known?.kept?.length ?? 0) > 0 ? () => confirmDelete(words, known, remove)
      : at ? () => setAsking('delete') : () => void remove()
  );

  if (canEdit !== false) {
    actions.push({
      key: 'delete',
      icon: 'bin',
      label: words.deleteFile,
      destructive: true,
      run: externalMenu
        ? () => { void deletePreview(app.db, card.tenantId, card.id).then((known) => deleteRun(known)()); }
        : deleteRun(preview),
    });
  }


  /** One question: a menu at the press when there is one, the sheet when not. */
  const pick = <T extends string | number>(title: string, choices: Choice<T>[], chosen: T | undefined, choose: (value: T) => Promise<void>, close: () => void = onClose): Question => ({
    title, choices, chosen, onChoose: (value) => void choose(value as T), onClose: close,
  });

  /**
   * ⚠️ A PICKER THAT LEADS TO ANOTHER closes to `gone`, not to the caller: the
   * next picker's `setAsking` lands after it and wins, `dismiss`'s rule.
   */
  const leave = () => setAsking('gone');

  /**
   * What can be done to one of the task's spaces — the server's refusals left
   * out: a home must be a listed link (`homeBoardMustBeLinked`), and the home
   * or the last listed space cannot be taken off. An inherited link always can.
   */
  const choicesFor = (one: DrawerLink): Choice<'home' | 'remove'>[] => {
    const listed = links.filter((each) => each.isListed).length;

    return [
      ...(!one.isHome && one.isListed ? [{ value: 'home' as const, label: words.boardMakeHome }] : []),
      ...(!one.isHome && (!one.isListed || listed > 1) ? [{ value: 'remove' as const, label: words.boardRemove }] : []),
    ];
  };

  const priorityAsk = priorityQuestion(app.locale, card.priority, async (one) => {
    await editTask(app.db, card.tenantId, card.id, { priority: one });
    wrote();
  }, onClose);
  const whoAsk = pick(strings.assignee, [
    { value: NOBODY, label: strings.nobody },
    ...people.map((one) => ({ value: one.id, label: one.name, detail: one.initials })),
  ], card.assignedTo ?? NOBODY, async (id) => {
    await assignTask(app.db, card.tenantId, card.id, id === NOBODY ? null : id);
    wrote();
  });
  // `at: 'end'`: a menu says which list, never where in it.
  const moveAsk = sectionQuestion(app.locale, sections.map((one) => ({ id: Number(one.id), name: one.name })), async (sectionId) => {
    await moveTask(app.db, card.tenantId, card.id, { sectionId, at: 'end' });
    wrote();
  }, onClose, drawer?.homeSectionId);
  const moveSpaceAsk = pick(words.moveToSpace, boards.filter((one) => one.id !== card.spaceId).map((one) => ({ value: one.id, label: one.name })), undefined, async (id) => {
    // `space_id` only, no `section_id` — the destination's own
    // "Move to…" is the next press, once the reader can see what
    // is already there (`DesktopTaskPanel.tsx`'s combined picker
    // sends both at once; a menu offers one question at a time).
    await moveTask(app.db, card.tenantId, card.id, { spaceId: Number(id), at: 'end' });
    wrote();
  });

  const quadrantAsk = pick(matrixWords(app.locale).moveTo, QUADRANTS.map((one) => ({ value: one, label: matrixWords(app.locale).name[one] })), matrix?.current, async (to) => {
    await matrix?.onMove(to);
    wrote();
  });

  // Snooze's day choices, then Someday (`parked`, the date kept) — the web's Snooze… flyout.
  const snoozeAsk = ((): Question => {
    const pins = pinWords(app.locale);
    const days = snoozeDays(app.today, app.first);
    const dated = (day: string) => datedDay(day, app.today);

    return pick(pins.snooze, [
      { value: 'tomorrow', label: pins.tomorrow, detail: dated(days.tomorrow) },
      { value: 'weekend', label: pins.weekend, detail: dated(days.weekend) },
      { value: 'next-week', label: pins.nextWeek, detail: dated(days.nextWeek) },
      { value: 'pick', label: pins.pick },
      { value: 'someday', label: pins.someday },
    ], undefined, async (one) => {
      if (one === 'pick') return setAsking('snooze-date');
      if (one === 'someday') return flag({ parked: true });

      return flag({ snoozed_until: one === 'tomorrow' ? days.tomorrow : one === 'weekend' ? days.weekend : days.nextWeek });
    // `leave`, not the caller's close: "Pick a date…" opens the next sheet, which must outlive this one.
    }, leave);
  })();

  /** The picker `asking` names, or null — `parent` until the server has answered. */
  const question: Question | null = asking === 'parent'
    ? parents && pick(words.convertSubtask, parents.map((one) => ({ value: one.id, label: one.title })), undefined, async (id) => {
      // ⚠️ `at` IS REQUIRED BY `ReparentRequest`; `row.ts`'s applyConvert sends `end`.
      online('parent', { parent_task_id: id, at: 'end' }, () => app.syncNow());
      onClose();
    })
    : asking === 'link' && link
      ? pick(link.name, choicesFor(link), undefined, async (what) => {
        await (what === 'home'
          ? setHomeSpace(app.db, card.tenantId, card.id, link.spaceId)
          : unlinkSpace(app.db, card.tenantId, card.id, link.spaceId));
        wrote();
      })
      : asking === 'priority' ? priorityAsk
        : asking === 'who' ? whoAsk
          : asking === 'move' ? moveAsk
            : asking === 'move-space' ? moveSpaceAsk
              : asking === 'snooze' ? snoozeAsk
                : asking === 'quadrant' ? quadrantAsk
                  : null;


  const type = card.type || 'task';
  const become = async (wanted: 'task' | 'milestone' | 'approval') => {
    if (wanted === type) return;
    const send = async () => { await convertType(app.db, card.tenantId, card.id, wanted); app.touch(); };

    // ⚠️ ASKED BEFORE, NOT EXPLAINED AFTER: a milestone drops the start date.
    if (wanted === 'milestone') confirm(words, words.confirmMilestone, [words.confirmMilestoneCost], words.confirmMilestoneGo, () => void send());
    else await send();
  };
  const hang = async () => {
    setParents(null);
    setAsking('parent');
    try {
      const options = (await parentOptions(app.transport!, card.tenantId, card.id)).options;

      if (options.length === 0) {
        Alert.alert(words.noParentOptions);
        setAsking('gone');
      } else {
        setParents(options);
      }
    } catch (error) {
      Alert.alert(refusal(words, error));
      setAsking('gone');
    }
  };
  // `row.ts`'s `convertItems()`: the three kinds ticked, then the three verbs.
  const kinds = (['task', 'milestone', 'approval'] as const).map((one) => ({
    key: one,
    label: one === 'task' ? words.typeTask : one === 'milestone' ? words.typeMilestone : words.typeApproval,
    on: one === type,
    onPress: () => void become(one),
  }));
  const verb = (key: string, label: string, run: () => void) => ({
    key, label, detail: cannot || undefined, disabled: cannot !== null, onPress: cannot !== null ? () => {} : run,
  });
  /** `row.ts`'s `convertItems()`: the three kinds ticked, then the three verbs. */
  const convertItems = (): MenuItem[] => [
    ...kinds,
    verb('subtask', words.convertSubtask, () => void hang()),
    verb('note', words.convertNote, () => confirm(
      words, words.confirmNote, [words.confirmNoteBody, words.confirmNoteKeeps, words.confirmNoteLoses], words.confirmNoteGo,
      () => online('to-note', {}, (made) => follow(async () => {
        const note = await noteCard(app, card.tenantId, made.note_id);

        return note ? { kind: 'note', note } : null;
      })),
      true,
    )),
    verb('space', words.convertSpace, () => confirm(
      words, words.confirmSpace,
      [words.confirmSpaceBody, words.confirmSpaceSubtasks, words.confirmSpaceGrants, words.confirmSpaceLoses], words.confirmSpaceGo,
      () => online('to-space', {}, (made) => follow(async () => (
        await holds(app, 'spaces', card.tenantId, made.space_id) ? { kind: 'space', id: made.space_id } : null
      ))),
      true,
    )),
  ];
  const toTransfer = (one: TransferSpaceOption) => confirm(
    words, words.transferToWorkspace,
    // Where it is going, named, then the one-way door.
    [one.workspace ? `${one.name} · ${one.workspace}` : one.name, words.transferDisclaimer], words.transferToWorkspace,
    () => online('transfer', { space_id: one.id }, async () => {
      // ⚠️ THE TASK HAS LEFT THIS WORKSPACE, and its queued writes with it.
      await forgetDepartedTask(app.db, card.tenantId, card.id);
      app.touch();
      await app.syncNow();
    }),
  );
  const linkAct = async (one: DrawerLink, what: 'home' | 'remove') => {
    await (what === 'home'
      ? setHomeSpace(app.db, card.tenantId, card.id, one.spaceId)
      : unlinkSpace(app.db, card.tenantId, card.id, one.spaceId));
    wrote();
  };
  /** Add to space's rows; `native` (iOS's own menu) opens a link's choices as its submenu. */
  const spacesGroups = (native: boolean): MenuGroup[] => [
      // The ticked one is home; any other can be made home or taken off.
      ...(links.length > 0 ? [{ key: 'links', items: links.map((one) => ({
        key: `link-${one.spaceId}`,
        label: one.name,
        on: one.isHome,
        disabled: !one.isHome && choicesFor(one).length === 0,
        onPress: one.isHome || choicesFor(one).length === 0 ? () => {} : () => { setLink(one); setAsking('link'); },
        // iOS: Make home / Remove as the link's own submenu.
        submenu: native && !one.isHome && choicesFor(one).length > 0
          ? choicesFor(one).map((what) => ({ key: what.value, label: what.label, onPress: () => void linkAct(one, what.value) }))
          : undefined,
      })) }] : []),
      ...(targets.length > 0 ? [{ key: 'add', title: words.addToBoard, items: [
        // ⚠️ RE-OPENS THIS MENU TICKED THE OTHER WAY: a row press closes it.
        ...(hasSubtasks ? [{
          key: 'include',
          label: words.includeSubtasks,
          on: includeSubtasks,
          // Native: the menu closes on a press, so the toggle only flips — the next open shows it.
          onPress: () => { setIncludeSubtasks(!includeSubtasks); if (!native) setAsking('spaces'); },
        }] : []),
        ...targets.map((one) => ({
          key: `to-${one.spaceId}`,
          label: one.isPersonal ? words.personalSpace : one.name,
          onPress: () => void (async () => {
            await linkSpace(app.db, card.tenantId, card.id, one.spaceId, hasSubtasks ? { includeSubtasks } : {});
            wrote();
          })(),
        })),
      ] }] : []),
      ...(app.manyWorkspaces && (offline || (transfers?.length ?? 0) > 0) ? [{
        key: 'transfer',
        title: words.joinWorkspace,
        items: offline
          ? [{ key: 'transfer-offline', label: words.transferToWorkspace, detail: words.needsConnection, disabled: true, onPress: () => {} }]
          : (transfers ?? []).map((one) => ({
            key: `transfer-${one.id}`,
            label: one.name,
            detail: cannot || (one.workspace ?? undefined),
            disabled: cannot !== null,
            onPress: cannot !== null ? () => {} : () => toTransfer(one),
          })),
      }] : []),
  ];

  /**
   * iOS: a row whose answer is one pick (Priority, Assignee, Move to…, Move to
   * space) opens the system's own submenu, in Liquid Glass, ticked where the
   * current answer is known — rather than closing the menu for a JS picker.
   */
  const nested: Partial<Record<string, Question>> = Platform.OS === 'ios'
    ? { priority: priorityAsk, who: whoAsk, move: moveAsk, 'move-space': moveSpaceAsk, snooze: snoozeAsk, quadrant: quadrantAsk }
    : {};
  const submenuOf = (asked: Question | undefined): MenuItem[] | undefined => asked?.choices.map((one) => ({
    key: String(one.value),
    label: one.label,
    detail: one.detail,
    on: asked.chosen === undefined ? undefined : one.value === asked.chosen,
    onPress: () => asked.onChoose(one.value),
  }));

  /** `actions` (`Row[]`, `ActionSheet`'s own shape) as `MenuGroup[]` — the exact
   * transform the anchored `ContextMenu` below already applied inline. */
  const groups: MenuGroup[] = [{ key: 'acts', items: actions.map((one) => ({
    key: one.key,
    label: one.label,
    glyph: one.icon ?? 'forward',
    detail: one.detail,
    danger: one.destructive,
    disabled: one.disabled,
    // ⚠️ `onPress` STAYS: a menu that draws no submenu (Android's, or a build whose native hold menu predates submenus) still asks through it.
    onPress: () => void one.run(),
    // Convert to: the kinds, a break, then the verbs — as the JS menu reads them.
    ...(Platform.OS === 'ios' && one.key === 'convert' ? { submenu: convertItems(), submenuGroups: [{ key: 'kinds', items: convertItems().slice(0, kinds.length) }, { key: 'verbs', items: convertItems().slice(kinds.length) }] }
      : Platform.OS === 'ios' && one.key === 'spaces' && spacesGroups(true).length > 0 ? { submenu: spacesGroups(true).flatMap((group) => group.items), submenuGroups: spacesGroups(true) }
        : { submenu: submenuOf(nested[one.key]) }),
  })) }];

  /**
   * ⚠️ IN A SCREEN, THE SHEETS ARE ROOT-STACK ROUTES (D20, D23), opened from
   * effects rather than drawn here. OUTSIDE ONE — the drawer, an RN `Modal`
   * that no root-stack `formSheet` can present over until S2 makes it a route
   * — they stay the `Modal` sheets they were. Being inside a navigator is the
   * opt-in, so the drawer turns routed with no change here once it is one.
   *
   * The menu is CONTROLLED: `people` and `sections` land after it opens, and
   * its Assignee and Move rows with them. It opens once — `wrote()`'s return
   * to `null` is a close, not a reopen.
   */
  const routed = useContext(NavigationContext) !== undefined;
  const menu: ActionSheetProps = { title: card.title, actions, onClose: dismiss };
  const when: WhenSheetProps = {
    today: app.today,
    value: { due_date: card.dueDate, due_time: card.dueTime, duration_minutes: card.durationMinutes },
    onSet: async (schedule) => {
      await scheduleTask(app.db, card.tenantId, card.id, schedule);
      wrote();
    },
    onClose,
  };
  // "Pick a date…": the When sheet's calendar alone (`dateOnly`); the day is `snoozed_until`.
  const snoozeWhen: WhenSheetProps = {
    today: app.today,
    dateOnly: true,
    value: { due_date: null, due_time: null, duration_minutes: null },
    // Tomorrow at the earliest, as on web and desktop: a snooze to today (or before) hides nothing, and the server refuses it.
    onSet: async (schedule) => {
      if (!schedule.due_date) return onClose();
      if (schedule.due_date <= app.today) throw new Error('A snooze ends after today.');
      await flag({ snoozed_until: schedule.due_date });
    },
    onClose,
  };
  const openMenu = useControlledSheet<ActionSheetProps>('actionSheet', menu);
  const openChoice = useSheet<Question>('choiceSheet');
  const openWhen = useSheet<WhenSheetProps>('whenSheet');
  const openMerge = useSheet<MergeSheetProps>('mergeSheet');

  useEffect(() => {
    // `externalMenu`: the caller's own native menu IS the first level, so
    // mounting (a sub-task row's hold menu, one per row) opens nothing.
    if (routed && !at && asking === null && !externalMenu) openMenu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!routed) return;
    // No anchored When exists: this route is the picker either way.
    if (asking === 'when') openWhen(when);
    else if (asking === 'snooze-date') openWhen(snoozeWhen);
    else if (!at && question) openChoice(question);
    // ⚠️ ON `asking`, and on `parent`'s answer landing — never on each render's fresh `question`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking, question !== null]);

  /**
   * The menu and every follow-up picker — `asking`'s own state machine,
   * unchanged from before this hook existed. A caller of `useTaskActionGroups`
   * mounts this wherever the real menu belongs (`TaskActions`, below, is
   * exactly that: `render()` and nothing else).
   */
  const render = (): React.ReactElement | null => {
    // ⚠️ THE MENU IS HIDDEN WHILE ONE OF ITS OWN SHEETS IS UP, rather than
    // stacked under it. Two modals over each other on iOS is a scrim over a
    // scrim, and dismissing the top one lands the thumb on the bottom one.
    if (asking === 'gone') {
      return null;
    }

    if (asking === null) {
      // The caller's own `MoreMenu` already draws this level — see `externalMenu`'s own docblock.
      if (externalMenu) {
        return null;
      }

      return at
        ? <ContextMenu
          at={at}
          closeLabel={words.confirmCancel}
          // ⚠️ THE DRAWER'S ADD ROWS OPEN A MENU OR MOVE FOCUS, and routed, When
          // opens a `formSheet` — which iOS drops while this `Modal` still fades.
          afterDismiss={drawerAdds !== undefined || routed}
          groups={groups}
          onClose={dismiss}
        />
        : routed ? null : <ActionSheet {...menu} />;
    }

  if (question) {
    return at
      ? <ChoiceMenu at={at} closeLabel={words.confirmCancel} choices={question.choices} chosen={question.chosen} onChoose={question.onChoose} onClose={question.onClose} />
      : routed ? null : <ChoiceSheet {...question} />;
  }

  // Only ever reached anchored (see the `delete` row), and drawn in red like the row that armed it.
  if (asking === 'delete' && at) {
    return <ContextMenu
      at={at}
      closeLabel={words.confirmCancel}
      groups={[{ key: 'confirm', items: [{ key: 'delete', label: words.deleteFile, glyph: 'bin', danger: true, onPress: () => void remove() }] }]}
      onClose={onClose}
    />;
  }

  if (asking === 'convert') {

    return (
      <ContextMenu
        at={at ?? CORNER}
        closeLabel={words.confirmCancel}
        // Routed and unanchored, the next picker is a `formSheet`: the fade first.
        afterDismiss={routed && !at}
        onClose={leave}
        groups={[{ key: 'convert', title: words.convertTo, items: convertItems() }]}
      />
    );
  }

  if (asking === 'spaces') {

    return (
      <ContextMenu
        at={at ?? CORNER}
        closeLabel={words.confirmCancel}
        // Routed and unanchored, the next picker is a `formSheet`: the fade first.
        afterDismiss={routed && !at}
        onClose={leave}
        groups={spacesGroups(false)}
      />
    );
  }

    if (asking === 'snooze-date' && !routed) return <WhenSheet {...snoozeWhen} />;

    return asking === 'when' && !routed ? <WhenSheet {...when} /> : null;
  };

  return { groups, asking, render };
}

/**
 * The component every screen still renders — a thin wrapper now:
 * `useTaskActionGroups` owns the whole state machine (the menu, every
 * picker), `render()` draws it. No behaviour changed by the split.
 */
export function TaskActions(props: Parameters<typeof useTaskActionGroups>[0]): React.ReactElement | null {
  return useTaskActionGroups(props).render();
}

