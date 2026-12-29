import { Avatar } from '@piju/ui/components/app/Avatar';
import { TaskTitleInput } from '@piju/ui/components/app/task/TaskTitle';
import { TaskMetadata } from '@piju/ui/components/app/task/TaskMetadata';
import { SubtaskList } from '@piju/ui/components/app/task/SubtaskList';
import type { DependencyDirection } from '@piju/ui/components/app/task/DependencyList';
import { CustomFieldList } from '@piju/ui/components/app/task/CustomFieldList';
/**
 * The drawer: content first, facts as chips.
 *
 * ⚠️ A TASK IS NOT A SETTINGS SCREEN. Five identical grey rows say nothing is
 * more important than anything else; the title, the description and the
 * subtasks are what somebody opened this to read, and everything else is a chip
 * in the same vocabulary the composer produced when the task was typed —
 * opening the same sheet. TickTick's detail view and its composer are two
 * different interfaces; so are Asana's.
 *
 * ⚠️ AND `Held` IS ONE SMALL LINE, NOT A BANNER. It is the commonest state a
 * phone is in.
 */

import { DetailSectionHeading } from '@piju/ui/components/app/task/DetailSectionHeading';
import { scheduleLabels, reminderNames } from '@piju/ui/schedule-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { SharedTokens } from '../SharedTokens';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, AppState, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip, completedTaskNews, DoneBanner, GhostChip, NoticeBanner, NoticeContext, SendButton, useDone, useNoticeHost } from '../parts';
import { useReduceMotion } from '../reduceMotion';
import type { ChoiceSheetProps } from './ChoiceSheet';
import type { AccessSheetProps } from './AccessSheet';
import { useControlledSheet, useSheet } from './host';
import { openCapture } from './CaptureSheet';
import { useIsFocused, useNavigation, usePreventRemove, type NavigationAction } from '@react-navigation/native';
import { CORNER, ChoiceMenu, ContextMenu, pointOf, type Anchor, type MenuGroup } from './ContextMenu';
import { GlassButton } from './SheetHeader';
import type { WhenSheetProps } from './WhenSheet';
import { DAY_HEIGHT } from './WhenSheet';
import { TaskRow } from '../TaskRow';
import { TaskActions, useTaskActionGroups, type Made } from '../TaskActions';
import { HoldMenu, MoreMenu, TitleMenu } from '../MoreMenu';
import { NATIVE_HOLD } from '../TaskHold';
import { DropArea, useDragReorder } from '../dragReorder';
import { mineLabels } from '@piju/ui/mine-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { WorkspaceMark } from '../WorkspaceMark';
import type { Card } from '@piju/core/view/cards';
import { Glyph, ICON } from '../icons';
import { faGlyph } from '../faGlyph';
import { colour, muteColour, priorityStripe, radius, space, text, textFactor, themed } from '../theme';
import { strings } from '../strings';
import { useApp, useView } from '../state';
import { usePersonPhotos } from '../personPhotos';
import { drawer, subtaskOrder, taskFields, type Drawer } from '@piju/core/view/drawer';
import {
  approveTask, assignTask, completeTask, dependOn, editComment, deleteComment, deleteTimeEntry, editTask, followTask,
  moveTask, reactToComment, repeatTask, reopenTask, sayOnTask, scheduleTask, settleDrawerRun, setReminders, setTaskField, setTaskFollower, setTaskLabels,
} from '@piju/core/actions/write';
import { dependencyWalk } from '@piju/core/store/apply';
import { realIdFor, saveFocusRun, sections as storedSections, storedPeople } from '@piju/core/store/store';
import { DRAWER_CEILING_MINUTES, startRun } from '@piju/core/when/focusRun';
import { ruleOf } from '@piju/core/when/recurrence';
import { useFocusTimer } from '../focus-timer';
import { attach, attachForComment, commentFile, pickDocument, pickMedia } from '../attach';
import { deviceRandomBytes } from '../platform';
import { attachedTo, type AttachedFile, type NoteCard } from '@piju/core/view/notes';
import { removeAttachment } from '@piju/core/actions/write';
import { useFileOpener } from '../useFileOpener';
import { knock } from '../haptics';
import { focusCell, isoWeekdayOf, monthAround, monthGrid, shiftYmd, stepMonth } from '@piju/core/when/calendar';
import { AttachmentError, COMMENT_FILES_MAX, type CommentFile, type Pickable } from '@piju/core/wire/attachments';
import { PRIORITIES } from '@piju/core/capture/parse';
import { clockLabel, datedDay, dueTone, durationLabel, localMoment } from '@piju/core/when/format';
import { REMINDER_OFFSETS } from '@piju/core/when/pick';
import { narrow, timeSlots } from '@piju/core/when/time';
import { triggerAt } from '@piju/core/when/reminder';
import { ReminderPanel, MAX_REMINDERS, type ReminderSpec } from '@piju/ui/components/app/schedule/ReminderCell';
import { openReminderSettings, reminderEnvironment, type ReminderNote } from '../reminder-notify';
import { Prose } from '../Prose';
import { RichEditorView, belowFloor, type RichEditorHandle } from '../editor/RichEditorView';
import { useKeyboardShown } from '../editor/keyboard';
import { EditorToolbar } from '../editor/EditorToolbar';
import type { Command } from '../editor/bridge';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { notifiedLine, notifiedNames } from '../comment-notified';
import { toggleTaskItem } from '@piju/core/prose';
import { TaskAttachments, type AttachmentNotice } from '../TaskAttachments';
import { personalNoteWords, taskCommentStrings } from '../task-attachment-strings';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { TaskActivity } from '../TaskActivity';
import { reportContent } from '../reportContent';
import { useTaskPresence } from '../live/useTaskPresence';
import { clearSavedCommentDraft, submitCommentDraft } from '../task-comment-write';

type DrawerProps = {
  tenantId: number;
  taskId: number;
  /** The opener's card token, so a phone-made task is followable before the first read. */
  clientToken?: string | null;
  onClose: () => void;
  /** A subtask, the parent, or a task the ⋯ made: another drawer over this one (D21). */
  onOpenTask?: (task: { tenantId: number; id: number; clientToken: string | null }) => void;
  /** Open a space the ⋯ made (to-space), the task having gone. */
  onOpenBoard?: (board: { tenantId: number; spaceId: number }) => void;
  /** Open a note the ⋯ made (to-note), the task having gone. */
  onOpenNote?: (note: NoteCard) => void;
};

/**
 * ⚠️ A TYPED COMMENT OUTLIVES THE SHEET — IN MEMORY ONLY. The title and the
 * description are settled into the queue on close; a comment cannot be (closing
 * is not sending), so its words AND its picked files wait here, per task, for
 * the next open — the picker's cache copies live as long as the app does, which
 * is as long as this shelf. A file keeps its upload key and, once uploaded, its
 * id, so a later Send never uploads it twice. Keyed on the pairing object, so a
 * new account starts from nothing; an app kill loses them, as it always lost
 * the whole composer.
 */
type KeptComment = { said: string; files: CommentFile[]; personal?: boolean };
const keptSaid = new WeakMap<object, Map<string, KeptComment>>();
function saidShelf(pairing: object | null): Map<string, KeptComment> | null {
  if (pairing === null) return null;
  if (!keptSaid.has(pairing)) keptSaid.set(pairing, new Map());

  return keptSaid.get(pairing)!;
}
function keepSaid(pairing: object | null, key: string, kept: KeptComment): void {
  const shelf = saidShelf(pairing);
  if (kept.said === '' && kept.files.length === 0 && kept.personal !== true) shelf?.delete(key); else shelf?.set(key, kept);
}

/** How long a full-screen modal takes to slide away on iOS, before another sheet may present. */
const PREVIEW_GONE_MS = 500;

/**
 * ⚠️ A ROOT-STACK `task` ROUTE (D21, D22), one per task: a subtask, the parent
 * and a task the ⋯ made open ANOTHER drawer over this one (`onOpenTask`), so
 * this one stays mounted underneath, draft and all.
 */
export function DrawerSheet({ tenantId, taskId: opened, clientToken, onClose, onOpenTask, onOpenBoard, onOpenNote }: DrawerProps): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const sayDone = useDone();
  // L1 (fix round): `taskDetailLabels()` now wraps every one of these (labels,
  // followers, dependencies, custom fields) — widened rather than bypassed
  // with a second, English-falling-back reader of the same bundle.
  const detailLabels = taskDetailLabels(app.locale);
  const rowLabels = taskRowLabels(app.locale);
  const reminderName = reminderNames(app.locale);
  const scheduleWords = scheduleLabels(app.locale);
  const insets = useSafeAreaInsets();
  const quiet = useReduceMotion();
  // ⚠️ iOS's `pageSheet` already sits below the status bar; the inset again
  // was a ~70pt empty band over the back chevron. Android's full-screen modal needs it.
  const headTop = Platform.OS === 'ios' ? space.lg : insets.top + space.sm;

  /**
   * ⚠️ A TASK MADE ON THIS PHONE CHANGES ID UNDER THE SHEET. It is `-seq`
   * until the create settles, when `adoptWithin` renames it to the server's
   * id — and a read by the old id then answers null, which used to close the
   * sheet mid-sentence. Its `client_token` survives the rename, so the read
   * follows it (`realIdFor`) and the sheet carries on with the real id.
   */
  const [adopted, setAdopted] = useState<{ from: number; to: number } | null>(null);
  const taskId = adopted?.from === opened ? adopted.to : opened;
  const token = useRef<string | null>(clientToken ?? null);
  const loaded = useView(async (held) => {
    const task = await drawer(held.db, tenantId, taskId, held.today, held.clockFormat);
    const real = task === null && taskId < 0 && token.current !== null ? await realIdFor(held.db, tenantId, token.current) : null;

    return { task: real === null ? task : await drawer(held.db, tenantId, real, held.today, held.clockFormat), real };
  }, [tenantId, taskId]);
  const view = loaded?.task ?? null;
  if (view?.clientToken) token.current = view.clientToken;

  /**
   * Where the sheet's own top sits on screen. A press inside iOS's `pageSheet`
   * reports its point from the sheet's top — and so does `measureInWindow` —
   * while the menus it opens are drawn over the whole window, so without this
   * they open a sheet's offset too high. The sheet runs to the foot of the
   * screen, so the gap is the window's height less the sheet's.
   */
  const win = useWindowDimensions();
  // ⚠️ STATE, NOT A REF: `KeyboardAvoidingView` compares its sheet-relative
  // frame with the screen-relative keyboard, so it needs this as its
  // `keyboardVerticalOffset` — and only a re-render hands it the measured value.
  const [sheetTop, setSheetTop] = useState(0);
  /** The same offset as `here`, for a point `TaskRow` already computed; no point stays none. */
  const hereAt = (at?: Anchor): Anchor | undefined => at && { x: at.x, y: at.y + sheetTop };
  const here = (event?: GestureResponderEvent): Anchor | undefined => hereAt(pointOf(event));
  const measureSheet = (event: LayoutChangeEvent) => {
    if (Platform.OS === 'ios') setSheetTop(Math.max(0, win.height - event.nativeEvent.layout.height));
  };

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const draft = useRef({ title: '', note: '', titleDirty: false });
  const [draftError, setDraftError] = useState<string | null>(null);
  const [closingDraft, setClosingDraft] = useState(false);
  const closeBusy = useRef(false);
  /** The close in flight: a second `closing()` awaits it rather than returning at once. */
  const settling = useRef<Promise<void> | null>(null);
  /** The navigation a `beforeRemove` held, dispatched once `closing()` has saved. */
  const held = useRef<NavigationAction | null>(null);
  /** The chevron's own removal, after `closing()` saved: the guard lets it through. */
  const released = useRef(false);
  /** An inside open flushing this drawer's box before it pushes (`made`). */
  const pushing = useRef(false);
  const pendingDraft = useRef<Promise<boolean> | null>(null);
  /** This WebView lacks `:has()`: the composer is a plain Markdown field. */
  const [floor, setFloor] = useState(belowFloor);
  /** The docked composer's scroll, which keeps its caret clear of the keyboard. */
  const body = useRef<ScrollView>(null);
  const bodyOffset = useRef(0);

  /**
   * Seed identity includes the workspace; dirty values are preserved separately.
   * A blank description is a deliberate deletion. Re-seeding only clean fields
   * lets remote updates appear without replacing the person's unsaved text.
   */
  const seeded = useRef<string | null>(null);
  const [asking, setAsking] = useState<'priority' | 'assign' | 'file' | 'sayFile' | null>(null);
  /** Where the control that raised `asking` was pressed — its menu opens there. */
  const [at, setAt] = useState<Anchor>({ x: 0, y: 0 });
  const ask = (what: NonNullable<typeof asking>, event?: GestureResponderEvent) => { setAt(here(event) ?? CORNER); setAsking(what); };
  const [attaching, setAttaching] = useState<AttachmentNotice | null>(null);
  /**
   * A failed upload, held apart from `attaching` — that line is easy to miss
   * ("it is small and not clearly visible as feedback", the owner's own
   * words). This drives a banner at the attachments area instead: the same
   * sentence, the retry (only when `AttachmentError.retryable` says trying
   * again is honest advice) and a dismiss. `retry` re-sends the failed file
   * without asking the picker again — or, for a comment's files (`comment`,
   * drawn in the composer), the comment itself.
   */
  const [attachError, setAttachError] = useState<{ message: string; retryable: boolean; retry: () => void; comment?: boolean } | null>(null);

  const saidKey = `${tenantId}:${clientToken ?? opened}`;
  const [said, setSaid] = useState(() => saidShelf(app.pairing)?.get(saidKey)?.said ?? '');
  const saidNow = useRef(said);
  saidNow.current = said;
  const [saying, setSaying] = useState(false);
  const sayingRef = useRef(false);
  const [sayError, setSayError] = useState<string | null>(null);
  /** Whether the composer's web view is mounted — D4's placeholder-then-tap. */
  const [sayWriting, setSayWriting] = useState(false);
  const sayEditor = useRef<RichEditorHandle>(null);
  /** Files picked for the comment being written: uploaded on Send, before it is queued. */
  const [sayFiles, setSayFiles] = useState<CommentFile[]>(() => saidShelf(app.pairing)?.get(saidKey)?.files ?? []);
  const sayFilesNow = useRef(sayFiles);
  sayFilesNow.current = sayFiles;
  /** The "Personal note" switch: what is written is for its writer alone — no typing notice, no files, sent as `personal`. */
  // Shelved with the words, so reopening the task never turns a note into a public comment.
  const [personal, setPersonal] = useState(() => saidShelf(app.pairing)?.get(saidKey)?.personal === true);
  const personalWords = personalNoteWords(app.locale);
  // Chips are only a local pick until Send, so a note drops them: the server refuses a note that carries files.
  const switchPersonal = (on: boolean) => { setPersonal(on); if (on) setSayFiles([]); };
  useEffect(() => keepSaid(app.pairing, saidKey, { said, files: sayFiles, personal }), [said, sayFiles, personal, app.pairing, saidKey]);
  /** The latest `say`, for a banner's Retry raised by an older render. */
  const sayNow = useRef<() => Promise<void>>(async () => {});
  /** The formats the composer's caret stands in, for its bar. */
  const [sayActive, setSayActive] = useState<readonly Command[]>([]);
  const editorWords = richEditorChrome[app.locale] ?? richEditorChrome.en;
  /**
   * The task a hold or the place switcher opened the anchored menu for, and
   * where. `opening` skips straight to Move. The drawer's OWN ⋯ no longer
   * uses this — it is `MoreMenu`, its own dedicated `useTaskActionGroups`
   * call below, measured from the button rather than a press point.
   */
  const [acting, setActing] = useState<{ card: Card; at?: Anchor; opening?: 'move' | 'spaces' } | null>(null);
  /**
   * Whole-round review: the drawer's own ⋯ measured, `MoreMenu`'s own
   * Android pattern — `measureInWindow` on the button, {@link CORNER} as the
   * fallback while it has not landed yet. Every follow-up picker `render()`
   * below draws anchors here too, never at a press point, since `MoreMenu`
   * itself is the thing that was pressed.
   */
  const moreRef = useRef<View>(null);
  const [moreAnchor, setMoreAnchor] = useState<Anchor>(CORNER);
  const measureMore = () => {
    if (moreRef.current?.measureInWindow) {
      moreRef.current.measureInWindow((x, y, width, height) => setMoreAnchor({ x: x + width, y: y + height }));
    }
  };
  /**
   * The comment composer is pinned and always mounted now (second layout
   * round), so "Add comment" only refocuses it — through this ref rather
   * than a remount, which used to throw away whatever was half-typed.
   */
  const sayFieldRef = useRef<TextInput>(null);

  // D4: the dependency picker's own state — which direction is open, and the
  // same-board candidates it was opened with (fetched once, on open, never
  // held in a `useView` the sync tick would rebuild while the popover is up).
  const [depending, setDepending] = useState<{ direction: DependencyDirection; candidates: { id: number; title: string }[] } | null>(null);
  const [depError, setDepError] = useState<string | null>(null);
  // D3/D4: the anchored one-question menus this batch adds — a board label
  // to add, a person to follow, or which subtask row a ⋯ opened for reorder.
  const [labelling, setLabelling] = useState<Anchor | null>(null);
  const [following, setFollowing] = useState<Anchor | null>(null);
  /**
   * Owner feedback: the bell alone does not explain itself — a transient
   * notice. Fix round: B1's shared `useNotice()`/`NoticeBanner` (`parts.tsx`,
   * mounted in `Shell.tsx` beside `DoneBanner`) — never a second, local
   * banner. `DoneBanner`/`useDoneHost` stay unused here: they are shaped
   * around "Task completed · Undo", which this is not.
   */
  const localNotice = useNoticeHost();
  const notice = localNotice.say;

  // ⚠️ THE WORKSPACE'S DIRECTORY, WHICH IS THE ONE THE SERVER WILL ACCEPT.
  // Assignment does not grant access, so somebody outside this workspace's
  // roster is a choice `AssigneeHasNoAccess` refuses — offering them would be
  // a picker whose choice the server drops. Kept whole: an existing assignee,
  // follower or mention off the task's board still needs a name to resolve to.
  const people = useView((held) => storedPeople(held.db, tenantId), [tenantId]) ?? [];
  // ⚠️ THE TASK'S HOME BOARD, THE SAME SCOPE THE SERVER CHECKS
  // (`TaskService::assign` via `canView`). Assignee, follower and mention
  // OFFERS are narrowed to it; `people` above keeps naming whoever it does not.
  //
  // ⚠️ `undefined` (still loading — `useView` before its first read) MUST NOT
  // READ AS "nobody's on the board". Same fix as `NoteSheet.tsx`'s own
  // `boardPeople`: while this is unresolved, offer everyone unfiltered rather
  // than an empty list — the editor's mention seed is sent once, on mount, so
  // an @ list that opened empty here never gets a second chance to fill in.
  const boardPeopleRaw = useView(
    (held) => (view ? storedPeople(held.db, tenantId, view.card.spaceId) : Promise.resolve(null)),
    [tenantId, view?.card.spaceId]
  );
  const onBoard = (id: number): boolean => !boardPeopleRaw || boardPeopleRaw.some((one) => one.id === id);
  const boardPeople = boardPeopleRaw ? people.filter((one) => onBoard(one.id)) : people;

  // ⚠️ THE TWO LIVE NOTICES, JOINED ONLY FOR A READER WHO IS KNOWN TO MAY EDIT OR COMMENT (`=== true` — unknown is no,
  // unlike the `!== false` that shows a control), and only for a task the server has (a positive id, a board).
  const mayLive = view !== null && (view.canEdit === true || view.canComment === true) && taskId > 0 && view.card.spaceId > 0;
  const live = useTaskPresence(mayLive ? { spaceId: view.card.spaceId, taskId } : null, boardPeopleRaw);
  const typingNote = live.typingLine === '' ? null : <Text testID="task-drawer-typing" style={[text.small, styles.live]}>{live.typingLine}</Text>;
  /** Only a change of words is somebody writing: the box also posts `input` when a draft is put back. */
  const typed = (value: string) => {
    if (value !== said && value.trim() !== '' && view?.canComment === true && !personal) live.say('typing');
    setSaid(value);
  };
  const mentionPeople = people.map((one) => ({ ...one, onBoard: onBoard(one.id) }));

  // ⚠️ THE ASSIGNEE ALONE UNTIL A PICKER ASKS FOR MORE. The assignee field is
  // the only face this screen draws without one open — no follower chip and
  // no sub-task row has one yet — so fetching the WHOLE roster on every open
  // asked the network (and wrote a file) for every colleague in the
  // workspace whether or not this task, or this visit, ever drew them.
  // `cachePersonPhoto`'s own module-wide cache means opening a picker after
  // this still costs at most one fetch per person, never two.
  // The faces already on screen — assignee, follower chips, comment authors —
  // are always asked for; the whole roster only while a picker is open.
  const seen = [
    ...(view?.card.assignee ? [view.card.assignee] : []),
    ...(view?.people ?? []),
    ...(view?.comments ?? []).flatMap((one) => (one.authorId != null && one.avatar ? [{ id: one.authorId, avatar: one.avatar }] : [])),
  ];
  const photoTargets = asking === 'assign' || following !== null ? [...seen, ...boardPeople] : seen;

  // ⚠️ THE CACHED LOCAL FILE, NEVER THE BARE REMOTE URL — see
  // `usePersonPhotos`'s own docblock. Every place below that draws a face
  // (the assignee field, the assign picker, the add-person picker) reads
  // `photos[id]`, not `one.avatar`.
  const photos = usePersonPhotos(app.pairing, tenantId, photoTargets);

  // ⚠️ WHETHER THE BOARD HAS SOMEWHERE TO MOVE TO — the same rule
  // `TaskActions` follows for its own "Move to…" row. A board with one column
  // has nothing a switcher could offer.
  const drawerSections = useView(
    (held) => (view ? storedSections(held.db, tenantId, view.card.spaceId) : Promise.resolve([])),
    [tenantId, view?.card.spaceId]
  ) ?? [];

  // ⚠️ D3: THE BOARD'S EXISTING LABELS ONLY — no phone-side "create a label"
  // (out of scope; `TaskSurface.tsx:2403`'s own `/labels/create` waits on a
  // label temp-id path `TempIdMap` does not have). The same clause the web
  // scopes `Facets.labels` with for one chosen board: this board's own labels,
  // plus its workspace's shared ones.
  const boardLabels = useView(
    (held) => (view ? held.db.all<{ id: number; name: string; color: string | null }>(
      'select id, name, color from labels where tenant_id = ? and (space_id = ? or space_id is null) order by name, id',
      [tenantId, view.card.spaceId]
    ) : Promise.resolve([])),
    [tenantId, view?.card.spaceId]
  ) ?? [];

  // D4: a subtask's sibling order — `task.move`'s own `after_id`/`before_id`
  // neighbours, the rank `subtaskOrder()` reads off `links`. H3 (2nd fix
  // round) put the drawer's OWN display order on the identical rank too
  // (`view/drawer.ts`'s own join), so the two now agree; this read stays a
  // second query rather than reusing `view.subtasks`' own order because that
  // one still carries the full `Card` shape a bare id list does not need.
  const subtaskIds = useView(
    (held) => (view ? subtaskOrder(held.db, tenantId, taskId) : Promise.resolve([])),
    [tenantId, taskId, view?.subtasks.length]
  ) ?? [];

  // Long-press, then move — My tasks' own lift-and-drag (`useDragReorder`),
  // over the checklist as one lane: the menu on the let-go, a drag once the
  // finger moves. The web's drawer reorders siblings only (`subtaskDrag.ts`,
  // one zone), so a drop is `task.move` among them, anchored as Move up/down.
  // ⚠️ ABOVE `!view`'S EARLY RETURN: it is a hook.
  const subtaskPool = new Map((view?.subtasks ?? []).map((child) => [String(child.id), child]));
  const subtaskDrag = useDragReorder({
    enabled: view?.canEdit !== false,
    lanes: [{ key: 'subtasks', ids: [...subtaskPool.keys()] }],
    version: view,
    words: mineLabels(app.locale),
    onDrop: async ({ id, ids }) => {
      const at = ids.indexOf(id);

      await moveTask(app.db, tenantId, Number(id), at === 0 ? { beforeId: Number(ids[1]) } : { afterId: Number(ids[at - 1]) });
      app.touch();
    },
  });

  // D4: the home board's custom fields and this task's own answers.
  const fields = useView(
    (held) => (view ? taskFields(held.db, tenantId, taskId) : Promise.resolve([])),
    [tenantId, taskId]
  ) ?? [];

  /**
   * Fix round: the six sums and two labels a `date` custom field's calendar
   * needs — `WhenSheet.tsx`'s own identical `calc`, narrowed the same way
   * (`ScheduleCalendarCalc`, never the whole repeat-and-reminder `ScheduleCalc`
   * — packages/ui's `CustomFieldDatePicker.calc` is that narrow type now).
   */
  const fieldCalc = useMemo(() => {
    const said = scheduleLabels(app.locale);

    return {
      // ⚠️ BOUND TO THE READER'S FIRST DAY (D10), same as `WhenSheet.tsx`'s own identical calc.
      monthGrid: (year: number, month: number, todayYmd: string | null) => monthGrid(year, month, todayYmd, app.first),
      focusCell, monthAround: (ymd: string | null) => monthAround(ymd, app.today), stepMonth, shiftYmd, isoWeekdayOf,
      monthName: said.monthName, weekdayName: said.weekdayName,
    };
  }, [app.today, app.locale, app.first]);

  /**
   * R2p: the Reminders panel's own calendar-and-clock calculator —
   * `fieldCalc` above plus the two sums `ScheduleTimeList` needs (`narrow`,
   * `clockFace`) and the faces themselves (`timeSlots`), the exact bundle
   * `ReminderPanelProps.calc` asks for and no more.
   */
  const reminderPanelCalc = useMemo(() => ({
    ...fieldCalc,
    // ⚠️ `hour12` IS THE ACCOUNT'S OWN `clockFormat`, NOT THE DEVICE'S —
    // `scheduleCalc.ts`'s own rule: left to `narrow`'s default `Intl` read,
    // a typed `9` would match `9:00 PM` in a list this calculator labels `21:00`.
    narrow: (faces: string[], query: string, offGrid: boolean) => narrow(faces, query, offGrid, app.clockFormat === '12h'),
    clockFace: (face: string | null) => clockLabel(face, app.clockFormat),
    timeSlots,
  }), [fieldCalc, app.clockFormat]);

  /**
   * Local reminders (dev-docs/2026-09-25-phone-local-reminders.md): the note
   * under the reader's own reminders — the same read `WhenSheet` used to run
   * itself, moved here now that the reminders live on the drawer instead.
   */
  const [reminderEnv, setReminderEnv] = useState<{ note: ReminderNote | null; zone: string | null; allDayHour: number | null }>(
    { note: null, zone: null, allDayHour: null },
  );

  useEffect(() => {
    let alive = true;
    const read = (): void => {
      void reminderEnvironment(app.db).then((env) => { if (alive) setReminderEnv(env); }, () => {});
    };

    read();
    const watch = AppState.addEventListener('change', (next) => { if (next === 'active') read(); });

    return () => { alive = false; watch.remove(); };
  }, [app.db]);

  /** Whether the Reminders panel is open — its own toggle, apart from `asking`'s anchored menus. */
  const [remindersOpen, setRemindersOpen] = useState(false);
  /** The head's room for the trail — the iOS menu's label sizes to its content, so it is bounded by hand. */
  const [trailRoom, setTrailRoom] = useState<number | undefined>(undefined);

  /**
   * R2p fix round: a hook, so declared above the `!view` early return below
   * (`onChangeReminders` itself is an ordinary closure and stays by
   * `reminderPast`, past the return, same as before).
   */
  const reminderBusy = useRef(false);

  // D4: every other open task on this task's home board — the same-board
  // rule `shareABoard()` enforces server-side, applied here so the picker
  // never even offers a cross-board or a done task.
  // L4: every task sharing this board, home OR link — `shareABoard()`'s own
  // rule, widened from a bare `space_id` match so a task only LINKED to this
  // board (not homed here) is offered too. No search box yet (LOW, this
  // round): `ChoiceMenu`/`ChoiceSheet` (shared, out of this batch's files)
  // have none to add one to — see the phase report.
  const dependencyCandidates = useView(
    (held) => (view ? held.db.all<{ id: number; title: string }>(
      `select distinct t.id, t.title
         from tasks t
         left join links l on l.tenant_id = t.tenant_id and l.task_id = t.id
        where t.tenant_id = ? and t.id <> ? and t.completed_at is null
          and (t.space_id = ? or l.space_id = ?)
        order by t.title, t.id limit 300`,
      [tenantId, taskId, view.card.spaceId, view.card.spaceId]
    ) : Promise.resolve([])),
    [tenantId, view?.card.spaceId, taskId]
  ) ?? [];

  // ⚠️ THE BOTTOM BAR'S PADDING FOLLOWS THE KEYBOARD, NOT WHICH FIELD IS
  // FOCUSED. A field can blur (the title, on `onSubmitEditing`) while the
  // keyboard is still up, and the focus flag alone then drew the safe-area gap
  // under an on-screen keyboard — 34pt of dead space above it.
  const keyboardShown = useKeyboardShown();

  // Every pull replaces attachment metadata with the complete visible set.
  // Read that synced snapshot, keeping an unread store distinct from empty.
  // The bytes are fetched a row at a time, by `openFile` below.
  const files = useView((held) => attachedTo(held.db, tenantId, taskId), [tenantId, taskId]);

  // ⚠️ THE PICKERS ARE ROOT-STACK ROUTES NOW (D21), presented OVER this one.
  const openChoice = useSheet<ChoiceSheetProps<string>>('choiceSheet');
  const openWhen = useSheet<WhenSheetProps>('whenSheet');
  // ONE panel behind the header's Following control (owner decision): the
  // reader's follow switch, the followers with ✕ and "+ Follower", and who can
  // see the task, all at once. Controlled, so a toggle or a ✕ redraws it live.
  const panelFollowers = (view?.people ?? []).filter((one) => !one.assignee);
  const openFollowing = useControlledSheet<AccessSheetProps>('accessSheet', {
    tenantId,
    taskId,
    // Same gate as the ⋯ menu's own "Add to space" row (`TaskActions.tsx`'s `canEdit === true`).
    canEdit: view?.canEdit === true,
    onAddToSpace: () => {
      // Mirrors `MergeSheet`'s own post-`settle` `onMerged`: one tick so the
      // access sheet's pop commits before `TaskActions` opens its "spaces" step.
      if (view) setTimeout(() => setActing({ card: view.card, opening: 'spaces' }), 0);
    },
    following: {
      on: view?.onlyMine ? null : view?.following === true,
      onToggle: (next) => {
        knock('light');
        notice(next ? FOLLOW_NOTICE : UNFOLLOW_NOTICE);
        void followTask(app.db, tenantId, taskId, next).then(() => app.touch());
      },
      people: panelFollowers.map((one) => ({ id: one.id, name: one.name ?? '', initials: one.initials })),
      photos,
      onRemove: view?.canEdit === false ? undefined : (id) => void setTaskFollower(app.db, tenantId, taskId, id, false).then(() => app.touch()),
      onAdd: view && !view.onlyMine && view.canEdit !== false
        && boardPeople.some((one) => !panelFollowers.some((already) => already.id === one.id) && one.id !== view.card.assignee?.id)
        ? () => setFollowing(CORNER)
        : undefined,
    },
    onClose: () => {},
  });
  // E: the Time section's own clock, `useFocusTimer`'s reconcile shared with
  // the Focus screen — `focus_run` is one row database-wide, so `owner`
  // names which task it belongs to (`focus-timer.ts`'s own `RunOwner`).
  const { running: drawerRun, owner: drawerRunOwner } = useFocusTimer((_event) => app.touch());
  const runningHere = drawerRunOwner !== null && drawerRunOwner.tenantId === tenantId && drawerRunOwner.taskId === taskId;
  const timerBusy = useRef(false);
  /** The file a swipe has proposed taking off the task, waiting to be confirmed. */
  const [removing, setRemoving] = useState<AttachedFile | null>(null);
  /** The removal was proposed by the preview, whose full-screen modal is still going. */
  const fromPreview = useRef(false);
  /** The file a long press is offering the whole menu for, and where it was held. */
  const [holding, setHolding] = useState<{ file: AttachedFile; at: { x: number; y: number } } | null>(null);
  // The hold menu's rows — the native iOS menu (`TaskAttachments`' `menu`) and the fallback `ContextMenu` alike.
  // ⚠️ ONE UNTITLED RUN: a menu about one file does one thing. Remove only where the server allows the act.
  const fileMenu = (file: AttachedFile): MenuGroup[] => [{
    key: 'file',
    items: [
      // The row's own tap, here too: a hold should never be the only way to a verb.
      { key: 'open', label: detailLabels.openFile, glyph: 'reveal', onPress: () => void openFile(file) },
      { key: 'share', label: detailLabels.shareFile, glyph: 'share', onPress: () => void shareFile(file) },
      ...(file.canDelete === true
        ? [{ key: 'remove', label: detailLabels.removeFile, glyph: 'bin' as const, danger: true, onPress: () => setRemoving(file) }]
        : []),
    ],
  }];

  /**
   * Take a file off the task — the swipe and the preview sheet's own control
   * both end here.
   *
   * ⚠️ QUEUED, NOT SENT. The command survives a dead connection, and the list
   * stops drawing the file the moment it is queued — see `attachedTo`, which
   * reads the queue rather than the mirror.
   */
  const remove = (going: AttachedFile): void => {
    void removeAttachment(app.db, tenantId, going.id)
      .then(() => app.touch())
      .catch(() => setAttaching({ kind: 'error', message: detailLabels.removeFileFailed }));
  };

  // ⚠️ CLOSE FIRST, THEN ASK: the preview's route pops, and the effect below
  // asks once this drawer is on top again — never a sheet over the preview.
  const { openFile, shareFile } = useFileOpener({
    tenantId,
    say: setAttaching,
    onRemove: (file) => { fromPreview.current = true; setRemoving(file); },
  });

  /**
   * Upload one picked file, and say so throughout: `attaching` carries the
   * "Uploading …" and "Attached …" lines the attachments list already draws;
   * a refusal instead becomes `attachError`, the banner below.
   *
   * ⚠️ ANNOUNCED, NOT JUST DRAWN. `accessibilityLiveRegion` only reaches
   * Android (`DoneBanner`'s own note); iOS needs VoiceOver told directly.
   */
  const runAttach = async (file: Pickable): Promise<void> => {
    setAttachError(null);
    setAttaching({ kind: 'pending', message: strings.uploading(file.name) });

    try {
      const { name } = await attach(app, tenantId, taskId, file);

      setAttaching({ kind: 'success', message: `${strings.attachedOne.replace(':name', name)}  ${strings.attachElsewhere}` });
      app.touch();
    } catch (error) {
      setAttaching(null);
      showAttachError(error, () => void runAttach(file));
    }
  };
  const showAttachError = (error: unknown, retry: () => void, comment = false): void => {
    const message = error instanceof AttachmentError ? error.message : strings.attachFailed;
    const retryable = error instanceof AttachmentError && error.retryable;

    setAttachError({ message, retryable, retry, comment });
    // ⚠️ iOS ONLY: the banner's own `accessibilityLiveRegion` (Android) would
    // double-announce it there — see `DoneBanner`'s identical split.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  };
  const retryAttach = (): void => {
    attachError?.retry();
  };

  // ⚠️ ASKED ONLY WHILE THIS DRAWER IS ON TOP: a removal proposed from the
  // preview waits for the preview's route to go first.
  const focused = useIsFocused();
  //
  // ⚠️ AND ONLY ONCE THE PREVIEW HAS SLID AWAY (iOS drops a sheet presented
  // while a full-screen modal is still dismissing), and KEPT until the confirm
  // is actually pushed: a refused open asks again on the next focus.
  useEffect(() => {
    if (!removing || !focused) return;
    const going = removing;
    const wait = fromPreview.current && Platform.OS === 'ios' ? PREVIEW_GONE_MS : 0;
    const timer = setTimeout(() => {
      const asked = openChoice({
        title: going.name,
        choices: [{ value: 'remove', label: detailLabels.removeFile, detail: detailLabels.removeFileConfirm }],
        onChoose: () => remove(going),
        onClose: () => {},
      });

      if (asked) { fromPreview.current = false; setRemoving(null); }
    }, wait);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [removing, focused]);

  useEffect(() => {
    if (!loaded?.real) return;
    setAdopted({ from: opened, to: loaded.real });
    // ⚠️ ON THE ROUTE TOO, so `showTask` finds this drawer by its real id (D21).
    // Not `id`: that is the identity this drawer's draft is seeded under.
    (navigation.setParams as unknown as (params: object) => void)({ real: loaded.real });
  }, [loaded, opened]);

  /**
   * ⚠️ GONE, NOT "MISSING". Once `loaded` has answered at all, a null task
   * means the row left the local store — most often the ⋯ menu's own Delete,
   * queued a moment ago and already applied — and a sheet still open over a
   * task that no longer exists is a dead end with only a close button on it.
   * `loaded === null` is still "hasn't answered yet"; that branch keeps its
   * own loading text below.
   *
   * ⚠️ BUT NEVER OVER UNSAVED WORDS. A remote delete while somebody is typing
   * keeps the sheet, says the task is gone, and leaves the draft on screen to
   * copy; the native gesture (iOS swipe-down, Android back) closes it. Only a
   * clean sheet closes itself.
   */
  const gone = loaded !== null && view === null;

  // ⚠️ A LOCAL TASK THE SHEET NEVER READ, OPENED WITHOUT ITS CARD'S TOKEN (a
  // notification tap), IS NOT PROVEN GONE: its create may have settled before
  // the first read, so the null is "cannot follow", not "deleted". It says so
  // and waits for the native gesture rather than vanishing under the thumb.
  const unfollowable = taskId < 0 && token.current === null;

  useEffect(() => {
    if (gone && !unfollowable && !draft.current.titleDirty && said === '') {
      onClose();
    }
  }, [gone, unfollowable, onClose, said]);

  // Clean fields follow sync; a dirty field belongs to the person typing.
  useEffect(() => {
    if (!view) return;
    // The id the sheet OPENED with: an adoption is the same task, not a new one.
    const identity = `${tenantId}:${opened}`;
    if (seeded.current !== identity) {
      seeded.current = identity;
      draft.current = { title: view.card.title, note: view.description ?? '', titleDirty: false };
      setTitle(draft.current.title);
      setNote(draft.current.note);
      return;
    }
    if (!draft.current.titleDirty) { draft.current.title = view.card.title; setTitle(view.card.title); }
    // The description is written on its own page (D4), so here it always follows the store.
    draft.current.note = view.description ?? ''; setNote(view.description ?? '');
  }, [view, tenantId, opened]);

  /**
   * ⚠️ SAVE-THEN-CLOSE ON EVERY WAY OUT (D22): back, Android's back, the iOS
   * swipe (`preventNativeDismiss`), a replace from outside, a pop past this
   * drawer. Held while anything is unsaved or saving; `closing()` dispatches
   * the held action only once the save lands, and a refused save keeps the
   * drawer. Not over a gone task: its gesture closes without saving, as it always did.
   * The description never holds it: its page saves or discards on its own.
   */
  const leave = useRef<(action: NavigationAction) => void>(() => {});
  usePreventRemove(
    view !== null && (sayWriting || closingDraft || draft.current.titleDirty),
    ({ data }) => leave.current(data.action),
  );

  const changeTitle = (value: string) => { draft.current.title = value; draft.current.titleDirty = true; setTitle(value); };

  // ⚠️ THE SAME SHELL AS THE LOADED SHEET, NOT A SCRIM OVER BARE TEXT. This
  // used to draw its own transparent modal with no head, which was a flash of
  // one kind of sheet before the real one. `loaded === null` draws the loading
  // line; `gone` with a dirty draft draws `missingTask` over the words, as
  // selectable text, so they can be copied out before the swipe.
  if (!view) {
    return (
        <View style={styles.screen}>
          {/* OWNER CHANGE (redesign): no back/close control here either — the
              native gesture (iOS swipe-down, Android back) is the only way
              out now, same as the loaded sheet below. A gone task with a
              dirty draft still shows its words; there is nothing left to
              save, so there is nothing the gesture would need to wait for. */}
          <View style={[styles.head, { paddingTop: headTop }]} />
          {gone ? (
            <ScrollView style={styles.body}>
              <Text accessibilityRole="alert" style={[text.small, styles.goneLine]}>{detailLabels.missingTask}</Text>
              <Text selectable testID="task-drawer-gone-title" style={[text.heading, styles.goneTitle]}>{title}</Text>
              <Text selectable testID="task-drawer-gone-description" style={[text.body, styles.descriptionProse]}>{note}</Text>
              {said !== '' ? <Text selectable testID="task-drawer-gone-comment" style={[text.body, styles.descriptionProse]}>{said}</Text> : null}
            </ScrollView>
          ) : (
            <View style={styles.loadingBody}>
              <Text style={text.small}>{detailLabels.loading}</Text>
            </View>
          )}
        </View>
    );
  }

  const stripe = priorityStripe(view.card.priority);
  const due = dueTone(view.card.dueDate, app.today);
  const attachFrom = (event?: GestureResponderEvent) => ask('file', event);
  // Fix round, finding 2: the pinned bar's own paperclip attaches to the
  // COMMENT being written (`pickForSay`, `EditorToolbar`'s own say-photo/
  // say-file), never the task — that stays the ⋯ menu's `attachFrom`.
  const attachForSayFrom = (event?: GestureResponderEvent) => ask('sayFile', event);
  // Fix round, finding 5: a repeat rule is the SERIES' own — a sub-task has no
  // series of its own to carry one (`TaskRecurrenceService::firstRunDate()`
  // anchors a top-level task), and a viewer offered the row would write to a
  // command that is `canEdit`-gated on the server anyway.
  const canRepeat = view.parent === null && view.canEdit !== false;
  const askWhen = () => openWhen({
    today: app.today,
    value: {
      start_date: view.startDate,
      due_date: view.card.dueDate,
      due_time: view.card.dueTime,
      duration_minutes: view.card.durationMinutes,
      repeat: view.recurrence ?? null,
    },
    onSet: async (schedule) => {
      await scheduleTask(app.db, tenantId, taskId, schedule);
      app.touch();
    },
    onRepeat: canRepeat ? async (rule) => {
      // A `RepeatRuleLike` draft normalised to the wire's own `RecurrenceRule`
      // shape — `frequency` guaranteed a real string, never the draft's
      // optional/nullable one, `task.repeat`'s own args.
      const normalized = rule === null || !rule.frequency ? null : { ...ruleOf(rule), frequency: String(rule.frequency) };

      await repeatTask(app.db, tenantId, taskId, normalized);
      app.touch();
    } : undefined,
    onClose: () => {},
  });

  /**
   * R2p: an offset whose moment has gone — `WhenSheet`'s own `past()`, ported
   * onto the drawer's own view of the due day rather than a `WhenSheet` draft.
   */
  const reminderPast = (offset: number): boolean => {
    const zone = reminderEnv.zone ?? app.clock?.zone ?? 'UTC';
    const at = triggerAt(view.card.dueDate, view.card.dueTime, offset, reminderEnv.allDayHour ?? 9, zone);

    return at !== null && at < Date.now();
  };
  /**
   * R2p, moved from `ReminderCell`'s own `nameOf()` now that the phone draws
   * each reminder as a plain-text line rather than that cell's chips — "30
   * minutes early" for an offset, day-and-face for an exact instant, on this
   * device's clock (`localMoment`/`clockLabel`, the same pair `ReminderCell`
   * itself reads).
   */
  const reminderNameOf = (spec: ReminderSpec): string => {
    if ('offset' in spec) return reminderName(spec.offset);
    const moment = localMoment(spec.at);

    return moment === null ? spec.at : `${datedDay(moment.day, app.today)} ${clockLabel(moment.time, app.clockFormat)}`;
  };
  /** `ReminderCell`'s own `dormant()`: an offset with no due date, or a moment already gone. */
  const reminderDormant = (spec: ReminderSpec): boolean =>
    'offset' in spec ? view.card.dueDate === null || reminderPast(spec.offset) : !(Date.parse(spec.at) > Date.now());
  /**
   * R2p fix round: two quick ✕/picks both close over the same `view.reminders`
   * — the async write+re-read that would refresh it has not landed yet — so a
   * second press computes its "next set" from the same stale list the first
   * one just edited, and undoes it. Ignoring a press while one write is still
   * in flight is shorter than threading a last-sent ref through, and correct:
   * the ignored press's chip is still on screen to press again once `view`
   * catches up.
   */
  const onChangeReminders = async (next: ReminderSpec[]): Promise<void> => {
    if (reminderBusy.current) return;
    reminderBusy.current = true;
    try {
      await setReminders(app.db, tenantId, taskId, next);
      app.touch();
    } catch {
      setDraftError(scheduleLabels(app.locale).saveFailed);
    } finally {
      reminderBusy.current = false;
    }
  };
  /** The note under the reminders row — only while the reader actually holds one. */
  const remindersNote = (view.reminders ?? []).length > 0 ? reminderEnv.note : null;

  /**
   * E: start the drawer's own clock on this task — `startRun()`, `FocusScreen`'s
   * own call, `kind: 'drawer'` (fix round). No break phase (`breakMinutes: 0`);
   * `DRAWER_CEILING_MINUTES` (24h) is only `phaseAt`'s own deadline-model
   * backstop, never auto-filed — `reconcileRun`'s own fix. What Stop actually
   * files is capped at the much shorter `RUNAWAY_MINUTES` (six hours,
   * `TaskTimeService::RUNAWAY_HOURS`), through {@link settleDrawerRun}.
   */
  const onStartRun = async (): Promise<void> => {
    if (timerBusy.current) return;

    timerBusy.current = true;
    try {
      const run = startRun({
        tenantId, taskId, minutes: DRAWER_CEILING_MINUTES, breakMinutes: 0, now: Date.now(), random: deviceRandomBytes, kind: 'drawer',
      });

      await saveFocusRun(app.db, run);
      app.touch();
    } finally {
      timerBusy.current = false;
    }
  };

  const onStopRun = async (): Promise<void> => {
    if (timerBusy.current) return;

    timerBusy.current = true;
    try {
      const { unattended } = await settleDrawerRun(app.db, app.clock, Date.now(), '');

      if (unattended) {
        Alert.alert(detailLabels.timerUnattended);
      }

      app.touch();
    } finally {
      timerBusy.current = false;
    }
  };

  // D3: the board's existing labels this task does not already wear —
  // creating one from the drawer is out of scope (see `boardLabels`'s own
  // docblock above).
  const pickableLabels = boardLabels.filter((one) => !view.card.labels.some((worn) => worn.id === one.id));
  const setLabels = (ids: number[]) => {
    setLabelling(null);
    void setTaskLabels(app.db, tenantId, taskId, ids).then(() => app.touch());
  };

  // D4: the reader's own follow, and the roster of everybody else already on
  // the task — `view.people` is the assignee first, then the followers,
  // nobody twice (`peopleOn()`'s rule); the assignee is not a follower to
  // remove here, `TaskActions`'s own reassign row already owns that fact.
  const followers = (view.people ?? []).filter((one) => !one.assignee);
  const followable = boardPeople.filter((one) => !followers.some((already) => already.id === one.id) && one.id !== view.card.assignee?.id);

  /**
   * iOS: the drawer's one-question pickers are the system's own menu, morphing
   * out of the control pressed in Liquid Glass (`TitleMenu`); the control is
   * drawn as before, deaf to touches inside the menu's label. Android keeps the
   * control's own press and the anchored `ChoiceMenu` below.
   */
  const nativeMenu = (groups: MenuGroup[], label: string, control: React.ReactElement, enabled = true): React.ReactElement => (
    Platform.OS === 'ios' && enabled ? <TitleMenu groups={groups} accessibilityLabel={label}>{control}</TitleMenu> : control
  );
  const pickGroup = <T extends string | number>(choices: { value: T; label: string }[], choose: (value: T) => void, chosen?: T): MenuGroup[] => [{
    key: 'choices',
    items: choices.map((one) => ({ key: String(one.value), label: one.label, on: chosen === undefined ? undefined : one.value === chosen, onPress: () => choose(one.value) })),
  }];
  const priorityMenu = pickGroup(
    PRIORITIES.map((one) => ({ value: one, label: rowLabels.priorities[one] })),
    (one) => void editTask(app.db, tenantId, taskId, { priority: one }).then(() => app.touch()),
    view.card.priority,
  );
  const assignMenu = pickGroup(
    [{ value: NOBODY, label: strings.nobody }, ...boardPeople.map((one) => ({ value: one.id, label: one.name }))],
    (id) => void assignTask(app.db, tenantId, taskId, id === NOBODY ? null : id).then(() => app.touch()),
    view.card.assignedTo ?? NOBODY,
  );
  const labelMenu = pickGroup(pickableLabels.map((one) => ({ value: one.id, label: one.name })), (id) => setLabels([...view.card.labels.map((one) => one.id), id]));
  const followMenu = pickGroup(
    followable.map((one) => ({ value: one.id, label: one.name })),
    (id) => void setTaskFollower(app.db, tenantId, taskId, id, true).then(() => app.touch()),
  );
  /**
   * The head's trail: the space gives way first, so the section — what a Move
   * changes — always shows, in ink, however long the space's name is.
   */
  const placeText = (
    <>
      <Text style={[text.small, styles.trailText]} numberOfLines={1}>{view.homeSpaceName}</Text>
      {view.homeSectionName ? <Text style={[text.small, styles.trailSection]} numberOfLines={1}>{`· ${view.homeSectionName}`}</Text> : null}
    </>
  );
  const attachChoices = (): { value: 'media' | 'file'; label: string }[] => [
    { value: 'media', label: strings.attachMedia },
    { value: 'file', label: strings.attachFile },
  ];

  /** D4: the fa-glyph names {@link DependencyList} and {@link CustomFieldList} draw, mapped onto this app's own set. */
  const sharedIcon = (glyph: string): React.ReactNode => <Glyph name={faGlyph(glyph)} size={ICON.tiny} color={colour.inkSoft} />;

  // D4: same-board candidates only — the same rule `shareABoard()` enforces
  // server-side; a cycle is refused too, mirroring the desktop container's
  // own guard (`commands.ts`'s own `task.depend` case) rather than queuing a
  // write the server can only undo.
  const askDependency = (direction: DependencyDirection) => {
    setDepError(null);
    const linked = direction === 'blocked_by' ? (view.waitingFor ?? []) : (view.waitingOnThis ?? []);

    setDepending({ direction, candidates: dependencyCandidates.filter((row) => !linked.some((one) => one.id === row.id)) });
  };
  const pickDependency = async (direction: DependencyDirection, otherId: number) => {
    setDepending(null);

    if (direction === 'blocked_by') {
      const upstream = await dependencyWalk(app.db, tenantId, otherId, 'blockers');

      // L3: refused whenever the walk cannot say too — "cannot verify" is
      // not "safe", the same reading the desktop container's own guard gives
      // `dependencyWalk`'s null (`apps/desktop/src/actions/commands.ts`'s
      // own `task.depend` case).
      if (upstream === null || upstream.has(taskId)) { setDepError(DEPENDENCY_CYCLE); return; }

      await dependOn(app.db, tenantId, taskId, otherId, true);
    } else {
      const upstream = await dependencyWalk(app.db, tenantId, taskId, 'blockers');

      if (upstream === null || upstream.has(otherId)) { setDepError(DEPENDENCY_CYCLE); return; }

      await dependOn(app.db, tenantId, otherId, taskId, true);
    }

    app.touch();
  };
  const removeDependency = (id: number, direction: DependencyDirection): void => {
    void (direction === 'blocked_by'
      ? dependOn(app.db, tenantId, taskId, id, false)
      : dependOn(app.db, tenantId, id, taskId, false)
    ).then(() => app.touch());
  };

  /**
   * One dependency direction, drawn on its own — see the section that calls
   * this for why `DependencyList` itself is no longer hosted here.
   * `testIdBase` matches that component's own scheme (`${testID}-add`,
   * `${testID}-${id}`, `${testID}-${id}-remove`) so nothing downstream had
   * to change name.
   */
  const dependencySection = (direction: DependencyDirection, heading: string, links: readonly { id: number; title: string; done: boolean }[], testIdBase: string): React.ReactElement => (
    <View style={styles.subtasks} testID={testIdBase}>
      <View style={styles.dependencyHead}>
        <SharedTokens><DetailSectionHeading label={heading} count="" /></SharedTokens>
        {view.canEdit !== false ? (
          <Pressable
            testID={`${testIdBase}-add`}
            accessibilityRole="button"
            accessibilityLabel={detailLabels.dependencyAdd}
            hitSlop={8}
            onPress={() => askDependency(direction)}
          >
            <Glyph name="add" size={ICON.tiny} color={colour.faint} />
          </Pressable>
        ) : null}
      </View>
      {links.map((link) => (
        <View key={link.id} style={styles.dependencyRow} testID={`${testIdBase}-${link.id}`}>
          <Text aria-hidden style={[text.small, styles.dependencyGlyph, link.done ? styles.dependencyGlyphDone : null]}>
            {link.done ? '✓' : '○'}
          </Text>
          <Pressable
            testID={`${testIdBase}-${link.id}-open`}
            accessibilityRole="link"
            style={styles.dependencyTitleWrap}
            onPress={() => void made({ kind: 'task', id: link.id, clientToken: null })}
          >
            <Text style={[text.body, styles.dependencyTitle, link.done ? styles.dependencyTitleDone : null]} numberOfLines={1}>
              {link.title}
            </Text>
          </Pressable>
          {/* L5: an EXPLICIT ✕, its own a11y label saying "remove", never a
              press on the whole row. */}
          {view.canEdit !== false ? (
            <Pressable
              testID={`${testIdBase}-${link.id}-remove`}
              accessibilityRole="button"
              accessibilityLabel={`${detailLabels.dependencyRemove} ${link.title}`}
              hitSlop={8}
              onPress={() => removeDependency(link.id, direction)}
            >
              <Glyph name="close" size={ICON.tiny} color={colour.faint} />
            </Pressable>
          ) : null}
        </View>
      ))}
    </View>
  );

  // D4: Move up / Move down, `task.move` against the real sibling rank
  // (`subtaskIds`) — H3 (2nd fix round) put the drawer's own display order on
  // that identical rank, but this still reads the separate, bare-id list
  // rather than re-deriving neighbours from `view.subtasks`' `Card` shape.
  // The drag is `subtaskDrag` above, writing the same `task.move`.
  // OWNER FIX ROUND: no separate ⋯ — a subtask's long press already opens the
  // same `TaskActions` any row's hold does (`onLongPress` below); `move` is
  // handed to it there, so Move up/Move down are ITS rows now. This stays a
  // small, reusable pair (`neighbourMove` takes no JSX, `moveSubtask` no
  // menu state) because B1's own `MoveNeighbours` is the only caller of
  // either, and a later drag-and-drop batch can call `moveSubtask` too.
  const moveSubtask = (childId: number, delta: -1 | 1): Promise<void> => {
    const move = neighbourMove(subtaskIds, childId, delta);

    if (!move) return Promise.resolve();

    return moveTask(app.db, tenantId, childId, move).then(() => { app.touch(); });
  };

  /** A sub-task's Move up/Move down, for its long-press menu — none when it is not a sub-task here or nothing is editable. */
  const subtaskMove = (id: number) => (subtaskIds.includes(id) && view.canEdit !== false ? {
    canUp: subtaskIds.indexOf(id) > 0,
    canDown: subtaskIds.indexOf(id) < subtaskIds.length - 1,
    onUp: () => moveSubtask(id, -1),
    onDown: () => moveSubtask(id, 1),
  } : undefined);

  // D24: the inline composer is gone — Add subtask opens the full quick add
  // OVER this drawer (a `capture` route above `task`), preset to this task.
  // The parent stays mounted underneath; the new row appears in its list once
  // the create lands, same as any other write reaching this drawer's `view`.
  const addSubtask = () => openCapture({ spaceId: view.card.spaceId }, { id: taskId, clientToken: token.current });
  // Second layout round: the composer is pinned at the foot of the sheet now
  // (always mounted for a reader who may comment), so a tap on it only needs
  // to focus — the ref for the plain field below the floor, or the box.
  const addComment = () => {
    if (sayWriting) { sayFieldRef.current?.focus(); sayEditor.current?.focus(); } else setSayWriting(true);
  };
  /**
   * `addSubtask`/`addComment`: reachable from both the ⋯ menu and the
   * bottom bar. Fix round, finding 2 (corrected): the bar's own paperclip is
   * no longer the SAME act as the ⋯ menu's attach — it attaches to the
   * comment (`attachForSayFrom`), the ⋯'s own row attaches to the task
   * (`attachFrom`) — but both still share the timing note below.
   *
   * ⚠️ NOT DEFERRED HERE. Reached from the ⋯ they would run while iOS is
   * still fading that menu away, and a Modal presented then never shows (Fabric
   * marks it presented anyway, and the paperclip went dead). `TaskActions`
   * hands a menu carrying these rows `afterDismiss`, which waits for the fade
   * itself; `InteractionManager` did not cover it.
   */
  /**
   * Fix round, decision 4: the Time section itself only draws once there is
   * something to show it for — an entry, or this task's own run. When
   * neither holds, Start has to stay reachable some other way, so `adds`
   * below carries it too, the same "add it from the ⋯/bar" pattern the
   * dependency directions already use for their own empty state; gone the
   * instant the section would draw it itself (an entry lands, or a run
   * starts on this task), and never offered while a run is going on some
   * OTHER task (`drawerRunOwner !== null` and not `runningHere` — the same
   * case the section's own "elsewhere" row already refuses Start for).
   */
  const timeEntries = view.timeEntries ?? [];
  // Fix round, finding 10: a run live on ANOTHER task also draws the section
  // — its own "timer running elsewhere" line below — even with no entries
  // here yet; only true silence (no entries, no run anywhere) hides it.
  const showTimeSection = view.canComment !== false && (timeEntries.length > 0 || runningHere || drawerRunOwner !== null);
  const offerStartElsewhere = view.canComment !== false && !showTimeSection && drawerRunOwner === null;

  /**
   * Second layout round (Todoist's own chip row): one outlined pill per
   * detail this task does NOT have yet — the field it stands for is hidden
   * (see the field rows and the status line below) so the fact lives in
   * exactly one place on screen. `add-attachment` and `add-comment` are gone
   * from here: the paperclip on the pinned composer and that composer itself
   * now own those two (see the bar at the foot of the sheet). Reordering,
   * a subtask, is always offered its own row now (see Subtasks below), so it
   * carries no chip either.
   *
   * ⚠️ GATED LIKE THE WEB'S: null (an old server) keeps every gate below.
   */
  const chips = [
    // Fix round, finding 4: description/when/priority/assign are edits, gated
    // like every other chip below on `canEdit` — a viewer offered them would
    // open a sheet that writes nowhere it is let to.
    ...(view.canEdit !== false && note.trim() === '' ? [{ key: 'add-description', icon: 'note' as const, label: detailLabels.description, run: () => void openNote() }] : []),
    // `view.when` (never `card.dueDate` directly) is the same "is there a day
    // to show" read the status line itself used before this chip existed.
    ...(view.canEdit !== false && !view.when ? [{ key: 'add-when', icon: 'when' as const, label: detailLabels.addWhen, run: askWhen }] : []),
    // Fix round, finding 9: anchored at the pressed chip when the event is
    // available (`Chip`'s own `onPress(event)`), the same `ask(kind, event)`
    // pattern the header's rows already anchor from — never a fixed corner.
    ...(view.canEdit !== false && view.card.priority === 'medium' ? [{ key: 'add-priority', icon: 'priority' as const, label: detailLabels.priority, run: (event?: GestureResponderEvent) => ask('priority', event), menu: priorityMenu }] : []),
    ...((view.reminders ?? []).length === 0 ? [{ key: 'add-notify', icon: 'alarm' as const, label: mobileLabels(app.locale).remindMe, run: () => setRemindersOpen((was) => !was) }] : []),
    // `assignedTo` (the id, always there), not `assignee` (the resolved
    // person — null when the assignee left the directory too): the chip is
    // about whether anyone is assigned, not whether the directory found them.
    ...(view.canEdit !== false && view.card.assignedTo == null ? [{ key: 'add-assign', icon: 'person' as const, label: detailLabels.assignee, run: (event?: GestureResponderEvent) => ask('assign', event), menu: assignMenu }] : []),
    // Chip row wording (item 4): the singular "Label"/"Follower" — never
    // `labels`/`addPerson`, the row's own heading and the web/desktop's
    // shared "+ Add person" ghost.
    ...(view.canEdit !== false && view.card.labels.length === 0 && pickableLabels.length > 0 ? [{ key: 'add-labels', icon: 'label' as const, label: detailLabels.chipLabel, run: (event?: GestureResponderEvent) => setLabelling(here(event) ?? CORNER), menu: labelMenu }] : []),
    ...(view.canEdit !== false ? [
      // OWNER FIX ROUND: the same "add it from the chip row, exactly like
      // subtasks and files used to before they exist" pattern, for a
      // dependency direction that has nothing yet — gone the instant one
      // does, when the direction's own section (and its own "+") takes over.
      ...((view.waitingFor ?? []).length === 0 ? [{ key: 'add-blocked-by', icon: 'waitingFor' as const, label: detailLabels.waitingFor, run: () => askDependency('blocked_by' as DependencyDirection) }] : []),
      ...((view.waitingOnThis ?? []).length === 0 ? [{ key: 'add-blocking', icon: 'waitingOnThis' as const, label: detailLabels.waitingOnThis, run: () => askDependency('blocking' as DependencyDirection) }] : []),
    ] : []),
    ...(offerStartElsewhere ? [{ key: 'add-time', icon: 'time' as const, label: detailLabels.runStart, run: onStartRun }] : []),
  ];

  const saveDraft = (requested: { title?: string }): Promise<boolean> => {
    const previous = pendingDraft.current;
    const write = async (): Promise<boolean> => {
      if (previous && !await previous) return false;
      // A blur may already have admitted these fields. Re-read dirty state
      // after the previous write, and take newer typing rather than its snapshot.
      const edits: { title?: string } = {};
      if (requested.title !== undefined && draft.current.titleDirty && draft.current.title.trim()) edits.title = draft.current.title.trim();
      if (Object.keys(edits).length === 0) return true;
      setDraftError(null);
      try {
        await editTask(app.db, tenantId, taskId, edits);
        // ⚠️ A REFUSED SAVE MOVES NOTHING: the draft stays, so it retries.
        if (edits.title !== undefined && draft.current.title.trim() === edits.title) draft.current.titleDirty = false;
        app.touch();
        return true;
      } catch {
        setDraftError(scheduleLabels(app.locale).saveFailed);
        return false;
      }
    };
    const running = write();
    pendingDraft.current = running;
    void running.then(() => { if (pendingDraft.current === running) pendingDraft.current = null; });
    return running;
  };

  const saveTitle = async () => {
    if (closeBusy.current) return pendingDraft.current ?? undefined;
    const wanted = title.trim();

    if (draft.current.titleDirty && wanted !== '' && (wanted !== view.card.title || pendingDraft.current !== null)) {
      return saveDraft({ title: wanted });
    }
    if (wanted === view.card.title) draft.current.titleDirty = false;
  };

  /**
   * The description opens on its own page (D4, `descriptionEditor`), saved or
   * discarded there; `app.touch()` re-reads `view`, and the seeding effect
   * above puts the new prose here.
   *
   * ⚠️ ONE WEB VIEW ACROSS THE WHOLE STACK: the composer's box, if up, is
   * flushed and unmounted first — its draft moves into `said`, never sent.
   * The identity is this drawer's: the real id once adopted, and the token
   * the page follows a local id by.
   */
  const openNote = async () => {
    await closeSay();
    if (navigation.isFocused()) {
      (navigation.navigate as unknown as (name: string, params: object) => void)('descriptionEditor', { tenantId, id: taskId, clientToken: token.current });
    }
  };
  const closeSay = async () => {
    if (sayWriting) {
      const flushed = sayEditor.current ? await sayEditor.current.flush() : null;
      if (flushed !== null) setSaid(flushed);
      // An unmounted page posts no `blur`: run its half here, or the composer's bar stays up for a box that is gone.
      setSayWriting(false);
    }
  };

  /**
   * A tap on a read-mode checklist box — `Prose`'s own `onToggleTask`.
   *
   * ⚠️ OPTIMISTIC, AND NEVER DIRTY. This is not somebody typing a description;
   * it is one character flipped by `toggleTaskItem` (`@piju/core/prose`, the
   * same rule the web's `TaskChecklist::flip()` follows), so it draws the tick
   * at once and writes it straight through rather than waiting on a blur that
   * will never come in read mode. The seeding effect above keeps following
   * the view as it always does — and because
   * `editTask` commits to the local store before `app.touch()` re-reads it,
   * that effect sees the same text this set rather than reverting the tick.
   *
   * ⚠️ CHAINED AFTER `pendingDraft`, LIKE `saveDraft` — two fast ticks land
   * in order, each on the text the one before it wrote.
   */
  const toggleChecklist = (index: number): void => {
    // ⚠️ THE DRAFT, NOT THIS RENDER'S `note`: two fast ticks both close over
    // one render, and the second would rebuild from text without the first.
    const next = toggleTaskItem(draft.current.note, index);

    if (next === null) {
      return;
    }

    draft.current.note = next;
    setNote(next);

    const previous = pendingDraft.current;
    const running = (async (): Promise<boolean> => {
      if (previous) await previous;
      setDraftError(null);
      try {
        await editTask(app.db, tenantId, taskId, { description: next });
        app.touch();
        return true;
      } catch {
        setDraftError(scheduleLabels(app.locale).saveFailed);
        return false;
      }
    })();

    pendingDraft.current = running;
    void running.then(() => { if (pendingDraft.current === running) pendingDraft.current = null; });
  };

  /**
   * Close, having first written down whatever is in the two fields.
   *
   * ⚠️ `onBlur` DOES NOT FIRE WHEN A MODAL UNMOUNTS, AND THAT IS THE WHOLE BUG.
   * Both fields saved on blur alone, which is right for every way of leaving
   * them EXCEPT the commonest one: type, then tap back. React Native tears the
   * modal down without blurring anything inside it, so the edit went nowhere —
   * silently, on a screen that had just been given an editable description, and
   * on a title that had been losing edits the same way since it was written.
   *
   * Blur and close share pendingDraft: close waits for the blur admission,
   * then saves only fields still dirty. Queue coalescing is not a substitute
   * for avoiding duplicate local writes.
   */
  /** The draft stays visible until SQLite has durably accepted the command.
   * Network absence cannot reject this write, but a local transaction can; in
   * that case the words remain available for a retry and the drawer says why. */
  const say = async () => {
    if (sayingRef.current) {
      return;
    }

    // ⚠️ THE GUARD BEFORE THE FLUSH, and Send disabled with it: a second tap
    // inside the flush window queued the comment twice.
    sayingRef.current = true;
    setSaying(true);
    setSayError(null);
    setAttachError((was) => (was?.comment ? null : was));
    // ⚠️ THE BOX FIRST: an `input` a moment ago may not have reached `said`
    // yet. `flush()` never hangs.
    const flushed = sayEditor.current ? await sayEditor.current.flush() : null;
    if (flushed !== null) setSaid(flushed);
    const words = flushed ?? saidNow.current;
    // ⚠️ THE FILES FIRST, ONLINE, THEN THE QUEUE (`uploadForComment`): the
    // comment names only real ids. A failure sends nothing and keeps the words
    // and the chips; the banner says why (no signal, a task not yet synced).
    // `body` is required (`CreateComment`), so no words means no upload either.
    const files = sayFilesNow.current;
    let ids: number[] = [];
    if (words.trim() !== '' && files.length > 0) {
      try {
        ids = await attachForComment(app, tenantId, taskId, files);
      } catch (error) {
        sayingRef.current = false;
        setSaying(false);
        showAttachError(error, () => void sayNow.current(), true);
        return;
      }
    }
    // `submitCommentDraft` takes the guard again itself, in this same tick.
    sayingRef.current = false;
    setSaying(false);
    const saved = await submitCommentDraft({
      draft: words,
      inFlight: sayingRef,
      pending: setSaying,
      enqueue: (body) => sayOnTask(app.db, tenantId, taskId, body, undefined, deviceRandomBytes, ids, personal),
      // ⚠️ THE BOX IS CLEARED ONLY WITH THE STATE — typing that landed while
      // the send was in flight is neither sent silently nor wiped by `clear`.
      // ⚠️ THE SHELF IS WRITTEN HERE TOO, not only by the effect: the uploads
      // can outlast the drawer, and a `setSaid` on an unmounted sheet is a
      // no-op — the sent words would come back as a draft on the next open.
      clear: (savedDraft) => {
        const next = clearSavedCommentDraft(saidNow.current, savedDraft);
        const left = sayFilesNow.current.filter((one) => !files.includes(one));
        keepSaid(app.pairing, saidKey, { said: next, files: left, personal: false });
        setSaid(next);
        if (next === '') sayEditor.current?.clear();
        setSayFiles(left);
        setPersonal(false);
      },
      fail: () => setSayError(taskCommentStrings.saveFailed),
    });
    if (saved) app.touch();
  };

  sayNow.current = say;

  /**
   * Everything typed, admitted to the queue — the close path without the close.
   * ⚠️ ALSO BEFORE AN ONLINE VERB: the verb reads the server's copy.
   */
  const settleDraft = async (): Promise<boolean> => {
    if (pendingDraft.current && !await pendingDraft.current) return false;
    const edits: { title?: string } = {};
    if (draft.current.titleDirty && draft.current.title.trim()) edits.title = draft.current.title.trim();
    return Object.keys(edits).length === 0 || saveDraft(edits);
  };

  const made = async (one: Made) => {
    if (one.kind === 'task') {
      // ⚠️ ONLY FROM THE DRAWER ON TOP, AND ONE AT A TIME: a follow-up lands
      // after a sync, when this drawer may be gone or covered, and a second
      // tap on another subtask would stack two.
      if (pushing.current || !navigation.isFocused()) return;
      pushing.current = true;
      try {
        // ⚠️ ONE WEB VIEW ACROSS THE WHOLE STACK (D4): this drawer's box, if
        // up, is flushed and unmounted before another drawer mounts its own.
        await closeSay();
        if (navigation.isFocused()) onOpenTask?.({ tenantId, id: one.id, clientToken: one.clientToken ?? null });
      } finally {
        pushing.current = false;
      }

      return;
    }

    onClose();
    if (one.kind === 'space') onOpenBoard?.({ tenantId, spaceId: one.id });
    else onOpenNote?.(one.note);
  };

  /**
   * ⚠️ A SECOND CALL AWAITS THE FIRST and settles with it, so a caller like
   * `beforeRemove` never lets the screen go while a settle it cannot see is
   * still running — or refused. `action` is a held navigation (D22): the
   * latest one asked for is dispatched in place of `onClose` once saved.
   */
  const closing = (action?: NavigationAction): Promise<void> => {
    if (action) held.current = action;
    if (settling.current) return settling.current;
    closeBusy.current = true;
    setClosingDraft(true);
    const run = (async () => {
      let saved = false;
      try {
        saved = await settleDraft();
      } finally {
        closeBusy.current = false;
        settling.current = null;
        setClosingDraft(false);
      }
      const then = held.current;
      held.current = null;
      if (!saved) return;
      if (then) {
        navigation.dispatch(then);

        return;
      }
      // ⚠️ SAVED ALREADY: the guard, still up from the last render, lets
      // this removal through rather than settling a second time.
      released.current = true;
      try { onClose(); } finally { released.current = false; }
    })();
    settling.current = run;

    return run;
  };
  leave.current = (action) => { if (released.current) navigation.dispatch(action); else void closing(action); };

  /** Photo or file for the comment: a chip until Send uploads it; the box comes back after the picker took the focus. */
  const pickForSay = async (media: boolean): Promise<void> => {
    if (personal) return;
    // `TaskCommentService::MAX_CARRIED`: refused here, before the picker, not at Send.
    if (sayFilesNow.current.length >= COMMENT_FILES_MAX) {
      setSayError(editorWords.composer.filesMax.replace(':count', String(COMMENT_FILES_MAX)));

      return;
    }
    try {
      const file = await (media ? pickMedia() : pickDocument());

      if (file) setSayFiles((was) => [...was, commentFile(file)]);
    } catch (error) {
      setSayError(error instanceof AttachmentError ? error.message : strings.attachFailed);
    }
    setSayWriting(true);
  };
  const sayChips = sayFiles.length > 0 ? (
    <View style={styles.sayChips}>
      {sayFiles.map((one, index) => (
        <Pressable key={one.key} testID={`task-drawer-say-file-${index}`} accessibilityRole="button"
          accessibilityLabel={editorWords.composer.removeFile.replace(':name', one.file.name)} disabled={saying}
          onPress={() => setSayFiles((was) => was.filter((other) => other !== one))} style={styles.sayChip}>
          <Text style={[text.chip, styles.sayChipText]} numberOfLines={1}>{one.file.name}</Text>
          <Glyph name="close" size={ICON.tiny} color={colour.inkSoft} />
        </Pressable>
      ))}
    </View>
  ) : null;
  const notified = view?.followerIds ? notifiedLine(notifiedNames(view.followerIds, view.me ?? null, said, people), editorWords.composer) : null;

  /** A failed upload — a file's at the attachments, a comment's in the composer. */
  const attachBanner = attachError ? (
    <View testID="task-drawer-attach-error" accessibilityLiveRegion="assertive" style={styles.attachBanner}>
      <View style={styles.attachBannerBadge}>
        <Text style={styles.attachBannerBadgeText} aria-hidden>!</Text>
      </View>
      <Text style={[text.body, styles.attachBannerText]}>{attachError.message}</Text>
      <View style={styles.attachBannerActs}>
        {attachError.retryable ? (
          <Pressable
            testID="task-drawer-attach-retry"
            accessibilityRole="button"
            accessibilityLabel={strings.retry}
            onPress={retryAttach}
            hitSlop={8}
            style={styles.attachBannerAction}
          >
            <Text style={[text.body, styles.attachBannerActionText]}>{strings.retry}</Text>
          </Pressable>
        ) : null}
        <Pressable
          testID="task-drawer-attach-dismiss"
          accessibilityRole="button"
          accessibilityLabel={strings.dismiss}
          onPress={() => setAttachError(null)}
          hitSlop={8}
          style={styles.attachBannerAction}
        >
          <Glyph name="close" size={ICON.tiny} color={colour.brickInk} />
        </Pressable>
      </View>
    </View>
  ) : null;

  return (
    // ⚠️ NO `Modal`: the `task` route IS the sheet — `pageSheet` on iOS, a
    // modal on Android (D20) — and D22's guard above owns every way out.
    //
    // ⚠️ ITS OWN `NoticeContext.Provider` (whole-round review, item 11). Shell
    // mounts its own `NoticeBanner` on the SAME context the drawer used to
    // read — both alive at once while this sheet is open, both wired to
    // `AccessibilityInfo.announceForAccessibility`, so VoiceOver said the
    // follow notice twice. A fresh `useNoticeHost()` here shadows Shell's for
    // every descendant, this component's own `notice()` call included, so
    // only the drawer's own `<NoticeBanner>` below ever hears it.
    <NoticeContext.Provider value={localNotice}>
      {/* ⚠️ ANDROID: `Modal` USED TO RELY ON `SOFT_INPUT_ADJUST_RESIZE` RESIZING
          THE WINDOW, with `behavior` left undefined. Edge-to-edge
          (`android/gradle.properties`'s `edgeToEdgeEnabled=true`) stops that
          resize on Android 15+ (`WindowCompat.setDecorFitsSystemWindows` is
          false), so nothing was pushing the bottom bar above the keyboard —
          `behavior="height"` does the pushing itself, the same as iOS's
          `padding` but shrinking the tree's height instead of padding it. */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={sheetTop}
        style={styles.screen}
        onLayout={measureSheet}
        {...subtaskDrag.handlers}
      >
        <View style={[styles.head, { paddingTop: headTop }]}>
          {/* OWNER, later: an ✕ at the top-left (a chevron read as the section caret). It
              is the same save-then-close every gesture takes (`closing`). */}
          <GlassButton testID="task-drawer-dismiss" glyph="close" label={detailLabels.close} onPress={() => void closing()} />
          {/* OWNER REDESIGN (item 1), before the chevron above: the native
              gesture (iOS swipe-down on the `pageSheet`, Android back) is
              the other way out, `usePreventRemove` below guards both
              exactly as it always guarded the ✕. A stacked drawer (a
              sub-task opened over its parent) is just another `task` route
              on the same stack, so the same swipe/back pops only the top one
              and uncovers the parent underneath — the ✕'s old job, for free.

              The workspace name, the " · " and the trail (which board, which
              section, or a sub-task's parent) are now ONE muted line, so the
              trail's own row below the head is gone too. */}
          <View style={styles.headTrail} onLayout={(event) => setTrailRoom(event.nativeEvent.layout.width)}>
            {app.manyWorkspaces && !view.onlyMine && view.card.workspaceName ? (
              // O15: the workspace's picture (its initial when it has none), the name kept as the accessible label.
              <WorkspaceMark testID="task-drawer-workspace" tenantId={view.card.tenantId} size={22} label={view.card.workspaceName} />
            ) : null}
            {app.manyWorkspaces && !view.onlyMine && view.card.workspaceName && (view.parent || view.homeSpaceName) ? (
              <Text aria-hidden style={[text.small, styles.trailDot]}>·</Text>
            ) : null}
            {/* ⚠️ A SUB-TASK'S TRAIL NAMES ITS PARENT, NOT ITS SPACE (owner
                decision) — same content and press behaviour this always had,
                just merged onto the header's own line now. */}
            {view.parent ? (
              <Pressable
                testID="task-drawer-parent"
                accessibilityRole="button"
                accessibilityLabel={strings.openParentTask(view.parent.title)}
                onPress={() => void made({ kind: 'task', id: view.parent!.id, clientToken: view.parent!.clientToken })}
                style={styles.trailPressable}
              >
                <Text style={[text.small, styles.trailText]} numberOfLines={1}>{mineLabels(app.locale).subtaskOf(view.parent.title)}</Text>
              </Pressable>
            ) : view.homeSpaceName ? (
              /* Where the task lives, as TickTick's list switcher: a press is
                 Move to…, the same anchored section picker a row's long press
                 offers. Pressable only where there is somewhere to move to —
                 same rule `TaskActions` follows for its own "Move to…" row. */
              drawerSections.length > 0 ? Platform.OS === 'ios' ? (
                // iOS: the system's own menu, morphing out of the trail in Liquid Glass (`TitleMenu`).
                <TitleMenu
                  accessibilityLabel={`${view.homeSpaceName}${view.homeSectionName ? ` · ${view.homeSectionName}` : ''}, ${detailLabels.moveTo}`}
                  // Headed by the space's whole name (the trail may cut it); the section it is in ticked.
                  groups={[{ key: 'move', title: view.homeSpaceName, items: [{ id: null, name: mineLabels(app.locale).unsectioned }, ...drawerSections].map((one) => ({
                    key: String(one.id),
                    label: one.name,
                    on: view.homeSectionId === undefined ? undefined : (one.id === null ? null : Number(one.id)) === view.homeSectionId,
                    onPress: () => void moveTask(app.db, view.card.tenantId, view.card.id, { sectionId: one.id === null ? null : Number(one.id), at: 'end' }).then(() => app.touch()),
                  })) }]}
                >
                  <View testID="task-drawer-place" style={[styles.trailMenu, trailRoom !== undefined && { maxWidth: trailRoom - (app.manyWorkspaces && !view.onlyMine && view.card.workspaceName ? 40 : 0) }]}>
                    {placeText}
                    <Glyph name="expand" size={ICON.tiny} color={colour.muted} weight="bold" />
                  </View>
                </TitleMenu>
              ) : (
                <Pressable
                  testID="task-drawer-place"
                  accessibilityRole="button"
                  accessibilityLabel={`${view.homeSpaceName}${view.homeSectionName ? ` · ${view.homeSectionName}` : ''}, ${detailLabels.moveTo}`}
                  onPress={(event) => setActing({ card: view.card, at: here(event), opening: 'move' })}
                  style={styles.trailPressable}
                >
                  {placeText}
                  <Glyph name="expand" size={ICON.tiny} color={colour.muted} weight="bold" />
                </Pressable>
              ) : (
                <View testID="task-drawer-place" style={styles.trailPressable}>
                  {placeText}
                </View>
              )
            ) : null}
          </View>

          <View style={styles.headRight}>
            {/* ONE "Following" CONTROL (owner decision O4): the bell, the eye and the
                "+ Follower" chip are merged into one panel (`openFollowing`)
                that shows the follow switch, the followers and who can see the
                task at a glance. Muted ink always — the fill alone says "following". */}
            <GlassButton
              testID="task-drawer-following"
              glyph="follow"
              weight={view.following ? 'fill' : 'regular'}
              word={view.following ? detailLabels.following : detailLabels.follow}
              label={view.following ? detailLabels.following : detailLabels.follow}
              selected={view.following === true}
              onPress={openFollowing}
            />

            {/* OWNER REDESIGN (item 1): the priority flag leaves the header —
                it lives on the date row now (see the field rows below),
                the SAME picker the chip row's own `add-priority` opens.
                Fix round, nit: not the ⋯ any more either — the drawer's own
                (`drawerAdds`, `TaskActions.tsx`'s own docblock) leaves
                priority out entirely once the date row already draws it. */}

            {/* The native ⋯ (`DrawerMore`): trimmed to the acts nothing else
                on this screen reaches — duplicate, follow-up, convert, move,
                merge, history, delete, share… Second layout round: every
                "Add …" row it used to lead with is gone, now that the chip
                row, the always-open Subtasks section and the pinned comment
                composer reach the same acts directly — a near-empty
                `drawerAdds` here (not `undefined`) keeps `useTaskActionGroups`
                from falling back to its own done/when/priority rows, which
                the header and status line already draw. Fix round, finding
                2: "Add attachment" (task-level, `attachFrom`) is the one
                exception — the pinned bar's paperclip now attaches to the
                COMMENT instead, so this is its only way back in. */}
            <View ref={moreRef} onLayout={measureMore} collapsable={false}>
              <DrawerMore
                view={view}
                at={moreAnchor}
                adds={[{ key: 'add-attachment', icon: 'attach', label: detailLabels.addAttachment, run: () => attachFrom() }]}
                label={detailLabels.moreActions}
                onMade={(one) => void made(one)}
                beforeOnline={() => settleDraft()}
              />
            </View>
          </View>
        </View>
        <View style={styles.sectionHairline} />

        <ScrollView
          {...subtaskDrag.scroll}
          style={styles.body}
          // Fix round, finding 7: no pinned bar at all for a reader who can't
          // comment (neither the composer nor its collapsed dock render below)
          // — the scroll's own content needs the home-indicator clearance
          // nothing else here supplies.
          contentContainerStyle={view.canComment === false ? { paddingBottom: insets.bottom } : undefined}
          keyboardShouldPersistTaps="handled"
        >
          {draftError ? <Text accessibilityRole="alert" style={[text.small, { color: colour.brick }]}>{draftError}</Text> : null}

          {/* OWNER REDESIGN (item 2): title first — the largest text on the
              sheet — the completion box on its own row, then the
              description directly under it (muted), then one hairline
              closing the block off from the field rows below. The old
              status line (approval bar / due date) moves below the
              description: the approval bar keeps its own block, the due
              date and the header's own priority flag merge onto the first
              field row (item 3). */}
          <View style={[styles.titleField, styles.titleRow]}>
            {/* ⚠️ ON THE TITLE'S OWN LINE (Todoist's card): approval has no
                plain check — its three-chip bar below is the whole verb. */}
            {view.card.type === 'approval' ? null : (
              <Pressable
                testID="task-drawer-completion-toggle"
                accessibilityRole="checkbox"
                accessibilityLabel={view.card.title}
                accessibilityState={{ checked: view.card.done }}
                hitSlop={12}
                style={[styles.check, styles.checkOnTitle, stripe ? { borderColor: stripe } : null, view.card.done ? styles.checkDone : null]}
                onPress={async () => {
                  await (view.card.done
                    ? reopenTask(app.db, tenantId, taskId)
                    : completeTask(app.db, tenantId, taskId));
                  app.touch();
                  if (!view.card.done) sayDone(await completedTaskNews(app, { tenantId, id: taskId, clientToken: view.clientToken, openSubtasks: view.card.openSubtasks }));
                }}
              >
                {view.card.done ? <Glyph name="tick" size={ICON.tiny} color={colour.onAccent} weight="bold" />
                  : view.card.openSubtasks > 0 ? <Glyph name="subtasks" size={ICON.tick} color={stripe ?? colour.muted} weight="bold" /> : null}
              </Pressable>
            )}
            <View style={styles.titleInputWrap}>
              <SharedTokens><TaskTitleInput input={TextInput}
                editable={!closingDraft}
                testID="task-drawer-title"
                value={title}
                onChangeText={changeTitle}
                onBlur={() => void saveTitle()}
                multiline
                style={styles.title}
              /></SharedTokens>
            </View>
          </View>

          {/* The description, directly under the title now — same
              always-there-when-non-empty, chip-when-empty field as before,
              just relocated (its own hairline folded into the one below). */}
          {note.trim() === '' ? null : (
            <Pressable testID="task-drawer-description-read" disabled={view.canEdit === false} onPress={() => void openNote()} style={styles.descriptionRead}
              accessibilityRole="button" accessibilityLabel={detailLabels.description}>
              <Prose source={note} style={styles.descriptionProse} onToggleTask={toggleChecklist} />
            </Pressable>
          )}
          {live.editingLine === '' ? null : <Text testID="task-drawer-editing" style={[text.small, styles.live]}>{live.editingLine}</Text>}
          {/* Fix round, finding 14 (kept): the title always draws, so this closing hairline is unconditional. */}
          <View style={styles.sectionHairline} />

          {/* ⚠️ A QUIET LINE, NOT A CHIP. Which OTHER boards also show it is a
              fact read once and never pressed — `TaskMetadata` draws it as
              plain text for that reason. */}
          {view.alsoOn.length > 0 ? (
            <SharedTokens><TaskMetadata items={view.alsoOn.map((name) => ({ label: `${strings.alsoOn} ${name}` }))} /></SharedTokens>
          ) : null}

          {/* A2 (D5): the web's approval bar, gated the same way as before —
              hidden entirely rather than shown disabled, `viewer_can_complete`'s
              rule (`TaskSurface.tsx`'s `completion` prop) — now its own block,
              ahead of the icon-led field rows. */}
          {view.card.type === 'approval' && view.canComplete !== false ? (
            <View style={styles.approvalBar} testID="task-drawer-approval-bar">
              {(['approved', 'changes_requested', 'rejected'] as const).map((outcome) => (
                <Chip
                  key={outcome}
                  testID={`task-drawer-approval-${outcome}`}
                  label={outcome === 'approved' ? detailLabels.approve : outcome === 'rejected' ? detailLabels.reject : detailLabels.requestChanges}
                  tone={(view.approvalStatus ?? 'changes_requested') === outcome ? 'accent' : 'plain'}
                  onPress={async () => {
                    await approveTask(app.db, tenantId, taskId, outcome);
                    app.touch();
                    if (outcome !== 'changes_requested') sayDone({ tenantId, id: taskId, clientToken: view.clientToken });
                  }}
                />
              ))}
            </View>
          ) : null}

          {/* OWNER REDESIGN (item 3): icon-led field rows replace the old
              uppercase label column — a leading 18pt muted glyph and the
              value, 44pt min height, a hairline between rows. Date (with
              priority at its end) is the first of them when it draws;
              `firstRow` (no top border) goes on whichever row actually
              draws first — any of them can be hidden. The wrapper itself is
              skipped when none draw at all (or the reminders panel is not
              open either) — there is nothing to open or close a hairline
              against. */}
          {(() => {
            // Todoist rule: hidden when there is neither a date nor a
            // priority away from the default ('medium') — its "Date" chip
            // (below) offers to set one; a set-but-unusual priority stays
            // reachable here even with no date, so nothing the header's old
            // flag reached is lost now that the flag itself is gone.
            const showDate = view.when !== null || view.card.priority !== 'medium';
            const showAssignee = view.card.assignee !== null;
            const showNotify = (view.reminders ?? []).length > 0;
            const showLabels = view.card.labels.length > 0;
            const showFollowers = !view.onlyMine && followers.length > 0;
            const firstRow = showDate ? 'date' : showAssignee ? 'assignee' : showNotify ? 'notify' : showLabels ? 'labels' : showFollowers ? 'followers' : null;

            // `remindersOpen` too: opening the panel to add a FIRST reminder
            // draws it here even with every named row otherwise hidden.
            if (firstRow === null && !remindersOpen) return null;

            return (
          <View style={styles.fields}>
            {/* Date + priority: the old status line and the header's own
                flag, merged onto one row — the calendar glyph opens the same
                When sheet, the flag opens the same priority picker. */}
            {showDate ? (
              <View style={[styles.fieldRow, styles.dateFieldRow, firstRow === 'date' && styles.fieldRowFirst]} testID="task-drawer-field-date">
                {/* Fix round, item 2: the label used to be "addWhen" always,
                    which hid an actual date from VoiceOver behind "Add a
                    date". "When" now names only the empty chip. */}
                <Pressable
                  testID="task-drawer-when"
                  accessibilityRole="button"
                  accessibilityLabel={view.when ? (due.late > 0 && !view.card.done ? `${view.when} · ${detailLabels.daysLate(due.late)}` : view.when) : detailLabels.addWhen}
                  onPress={askWhen}
                  disabled={view.canEdit === false}
                  hitSlop={8}
                  style={styles.dateLeft}
                >
                  <Glyph name="when" size={ICON.inline} color={colour.muted} />
                  {view.when ? (
                    <Text
                      numberOfLines={1}
                      style={[text.body, styles.dateText, { color: view.card.done ? colour.faint : due.tone === 'late' ? colour.brick : due.tone === 'soon' ? colour.accentDeep : colour.inkSoft }]}
                    >
                      {due.late > 0 && !view.card.done ? `${view.when} · ${detailLabels.daysLate(due.late)}` : view.when}
                    </Text>
                  ) : null}
                </Pressable>
                {/* For no/medium priority: just a muted flag, no word — a set
                    priority draws its own colour and name. */}
                {nativeMenu(priorityMenu, `${detailLabels.priority}, ${rowLabels.priorities[view.card.priority as keyof typeof rowLabels.priorities]}`, (
                <Pressable
                  testID="task-drawer-priority"
                  accessibilityRole="button"
                  accessibilityLabel={detailLabels.priority}
                  accessibilityValue={{ text: rowLabels.priorities[view.card.priority as keyof typeof rowLabels.priorities] }}
                  onPress={(event) => ask('priority', event)}
                  disabled={view.canEdit === false}
                  hitSlop={8}
                  style={styles.dateRight}
                >
                  <Glyph name="priority" size={ICON.inline} color={stripe ?? colour.muted} weight={stripe ? 'fill' : 'regular'} />
                  {/* "no/medium" ('medium' IS the unset default, `theme.ts`'s own
                      `priorityStripe` doc) draws the flag alone; every other
                      priority — 'low' included, though it carries no stripe
                      colour either — names itself too. */}
                  {view.card.priority !== 'medium' ? <Text style={[text.body, { color: stripe ?? colour.muted }]}>{rowLabels.priorities[view.card.priority as keyof typeof rowLabels.priorities]}</Text> : null}
                </Pressable>
                ), view.canEdit !== false)}
              </View>
            ) : null}

            {/* Assigned to — first whenever there is one (or the row above
                it is hidden). Second layout round (Todoist rule): no
                assignee means no row — "Assign" is a chip above instead,
                same as every other missing detail. */}
            {view.card.assignee ? (
              <View style={[styles.fieldRow, firstRow === 'assignee' && styles.fieldRowFirst]} testID="task-drawer-field-assignee">
                {/* Fix round, item 2: a row's own `accessibilityLabel` is
                    ignored by iOS on a non-accessible View — `accessible`
                    plus the label on the icon box is what VoiceOver reads. */}
                <View style={styles.fieldIcon} accessible accessibilityLabel={detailLabels.assignedTo}><Glyph name="person" size={ICON.inline} color={colour.muted} /></View>
                <View style={styles.fieldValueCol}>
                  {/* ⚠️ A NAME, NOT AN ID, AND NOTHING AT ALL WHEN THE DIRECTORY
                      CANNOT SAY. `assignee` is null for somebody who has left the
                      last board they shared with this reader — the task goes on
                      naming them and this client can no longer say who. */}
                  {nativeMenu(assignMenu, `${detailLabels.assignedTo} ${view.card.assignee.name}`, (
                  <AssigneeField
                    name={view.card.assignee.name}
                    initials={view.card.assignee.initials}
                    avatar={photos[view.card.assignee.id] ?? null}
                    label={detailLabels.assignedTo}
                    onPress={(event?: GestureResponderEvent) => ask('assign', event)}
                  />
                  ))}
                </View>
              </View>
            ) : null}

            {/* Notify me — the reader's OWN reminders, one plain-text line
                each, never gated on `view.canEdit` (`ReminderCell`'s own
                docblock, still true), a small ✕ removing a line. Muted text
                is the same past/dormant rule as before (`reminderDormant`
                above): an offset with no due date, or a moment already gone.
                Second layout round (Todoist rule): no reminder means no row
                — "Notify me" is a chip above instead. OWNER REDESIGN (item
                3): "+ Add a reminder" is a muted TEXT action now, not a
                dashed pill — it stays INSIDE the row, for a second/third
                reminder, only once the row is already shown for a first
                one. */}
            {(view.reminders ?? []).length > 0 ? (
              <View style={[styles.fieldRow, firstRow === 'notify' && styles.fieldRowFirst]} testID="task-drawer-field-notify">
                <View style={styles.fieldIcon} accessible accessibilityLabel={detailLabels.notifyMe}><Glyph name="alarm" size={ICON.inline} color={colour.muted} /></View>
                <View style={styles.fieldValueCol}>
                  {(view.reminders ?? []).map((spec, index) => {
                    const gone = reminderDormant(spec);
                    const name = reminderNameOf(spec);

                    return (
                      // Fix round, finding 5: the LINE is not a tap target any
                      // more — only the ✕, and small — the whole row used to
                      // delete on a stray tap, overlapping the next line.
                      <View key={index} style={styles.reminderLine}>
                        <Text
                          style={[text.body, { flexShrink: 1 }, gone ? { color: colour.faint } : null]}
                          accessibilityHint={gone ? detailLabels.reminderPast : undefined}
                          numberOfLines={1}
                          testID={`task-drawer-reminders-line-${index}`}
                        >
                          {name}
                        </Text>
                        <Pressable
                          onPress={() => void onChangeReminders((view.reminders ?? []).filter((_, other) => other !== index))}
                          testID={`task-drawer-reminders-remove-${index}`}
                          accessibilityRole="button"
                          accessibilityLabel={`${detailLabels.reminderRemove}: ${name}`}
                          hitSlop={{ top: 8, bottom: 8, left: 15, right: 15 }}
                        >
                          <Glyph name="close" size={ICON.tiny} color={colour.faint} />
                        </Pressable>
                      </View>
                    );
                  })}

                  {(view.reminders ?? []).length < MAX_REMINDERS ? (
                    <Pressable testID="task-drawer-reminders-add" onPress={() => setRemindersOpen((was) => !was)} hitSlop={8} style={styles.addTextRow}>
                      <Text style={[text.body, styles.addTextRowText]}>{`+ ${detailLabels.reminderAdd}`}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Fix round, finding 13: a tap anywhere else closes the panel —
                the same scrim idiom `ContextMenu`'s own Modal uses, without
                actually going through a `Modal` (which would cover the panel
                too): a plain sibling `Pressable`, absolutely filling this
                whole section, stacked BELOW the panel (`zIndex`) and above
                everything else here, so it eats the tap rather than letting
                it reach whatever row is under it. */}
            {remindersOpen ? (
              <Pressable
                testID="task-drawer-reminders-scrim"
                accessibilityRole="button"
                accessibilityLabel={detailLabels.close}
                style={[StyleSheet.absoluteFill, styles.remindersScrim]}
                onPress={() => setRemindersOpen(false)}
              />
            ) : null}

            {/* R2p: the Reminders panel — the drawer's own inline expansion
                under its row, the same idiom the Time/Repeat rows in
                `WhenSheet` already use, rather than a second popover system. */}
            {remindersOpen ? (
              <SharedTokens>
                <View style={styles.remindersPanelAbove}>
                <ReminderPanel
                  reminders={view.reminders ?? []}
                  offsets={REMINDER_OFFSETS}
                  offsetName={reminderName}
                  dated={view.card.dueDate !== null}
                  past={reminderPast}
                  onChange={onChangeReminders}
                  onDone={() => setRemindersOpen(false)}
                  calc={reminderPanelCalc}
                  today={app.today}
                  dayHeight={DAY_HEIGHT}
                  labels={{
                    atTime: detailLabels.reminderAtTime,
                    needsDue: detailLabels.reminderNeedsDue,
                    back: detailLabels.back,
                    past: detailLabels.reminderPast,
                    time: scheduleWords.dueTime,
                    noTime: scheduleWords.noTime,
                    notUnderstood: scheduleWords.timeNotUnderstood,
                    previousMonth: scheduleWords.previousMonth,
                    thisMonth: scheduleWords.thisMonth,
                    nextMonth: scheduleWords.nextMonth,
                  }}
                  glyphs={{
                    tick: <Text>✓</Text>,
                    previousMonth: <Glyph name="back" size={ICON.tiny} color={colour.accentDeep} />,
                    thisMonth: <Glyph name="when" size={ICON.tiny} color={colour.accentDeep} />,
                    nextMonth: <Glyph name="forward" size={ICON.tiny} color={colour.accentDeep} />,
                  }}
                  testID="task-drawer-reminders-panel"
                />
                </View>
              </SharedTokens>
            ) : null}

            {remindersNote ? (
              <View style={[styles.reminderNote, remindersOpen && styles.reminderNoteUnderPanel]}>
                <Text style={[text.body, styles.reminderNoteText]}>
                  {remindersNote === 'notifications' ? scheduleWords.reminderNotificationsOff : remindersNote === 'push' ? scheduleWords.reminderPushOff : scheduleWords.reminderExactOff}
                </Text>
                {remindersNote !== 'push' ? (
                  <Chip
                    label={remindersNote === 'notifications' ? scheduleWords.reminderOpenSettings : scheduleWords.reminderExactAllow}
                    onPress={() => openReminderSettings(remindersNote)}
                  />
                ) : null}
              </View>
            ) : null}

            {/* Labels — the existing chips + "Add a label…" ghost, as the
                row's value. Second layout round (Todoist rule): no label worn
                means no row — "Labels" is a chip above instead (only where
                there is a board label left to pick; nothing to add draws
                neither). The ghost stays INSIDE the row for a further label,
                only once the row is already shown for a first one. */}
            {view.card.labels.length > 0 ? (
              <View style={[styles.fieldRow, firstRow === 'labels' && styles.fieldRowFirst]} testID="task-drawer-field-labels">
                <View style={styles.fieldIcon} accessible accessibilityLabel={detailLabels.labels}><Glyph name="label" size={ICON.inline} color={colour.muted} /></View>
                <View style={[styles.fieldValueCol, styles.fieldChipsWrap]}>
                  {/* D3: a tap REMOVES — `task.labels` sent with this one taken out
                      of the whole set, `TaskSurface.tsx`'s own `onRemoveLabel`.
                      `swatch()` mirrors `taskRowModel.ts`'s own (duplicated rather
                      than exported — this batch may not touch that file). */}
                  {view.card.labels.map((label) => (
                    <LabelChip
                      key={label.id}
                      name={label.name}
                      color={muteColour(label.color)}
                      removeLabel={detailLabels.removeLabel}
                      onPress={view.canEdit === false ? undefined : () => setLabels(view.card.labels.filter((one) => one.id !== label.id).map((one) => one.id))}
                    />
                  ))}

                  {/* D3: pick from the board's EXISTING labels only — a minted one
                      waits on a label temp-id path (see `boardLabels`'s docblock). */}
                  {view.canEdit !== false && pickableLabels.length > 0 ? (
                    nativeMenu(labelMenu, detailLabels.addLabel, <GhostChip label={detailLabels.addLabel} onPress={(event) => setLabelling(here(event) ?? CORNER)} />)
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Followers — the reader's own follow moved to the header bell
                (owner change); this row is EDIT-ONLY, everybody else on the
                task besides the assignee (`task.followers`), a tap removing
                one. Owner-approved option (a): a personal-only task hides
                the follower chips and "add person" entirely. Second layout
                round (Todoist rule): no OTHER follower means no row either —
                "Follower" is a chip above instead (only where there is
                somebody left to add). The ghost stays INSIDE the row for a
                further follower, once the row is already shown for a first
                one. */}
            {view.onlyMine || followers.length === 0 ? null : (
              <View style={[styles.fieldRow, firstRow === 'followers' && styles.fieldRowFirst]} testID="task-drawer-field-followers">
                <View style={styles.fieldIcon} accessible accessibilityLabel={detailLabels.followersLabel}><Glyph name="people" size={ICON.inline} color={colour.muted} /></View>
                <View style={[styles.fieldValueCol, styles.fieldChipsWrap]}>
                  {followers.map((person) => (
                    <FollowerChip
                      key={person.id}
                      name={person.name}
                      initials={person.initials}
                      avatar={photos[person.id] ?? null}
                      removeLabel={detailLabels.peopleRemove(person.name)}
                      onPress={view.canEdit === false ? undefined : () => void setTaskFollower(app.db, tenantId, taskId, person.id, false).then(() => app.touch())}
                    />
                  ))}

                  {view.canEdit !== false && followable.length > 0 ? (
                    nativeMenu(followMenu, detailLabels.chipFollower, <GhostChip label={detailLabels.chipFollower} onPress={(event) => setFollowing(here(event) ?? CORNER)} />)
                  ) : null}
                </View>
              </View>
            )}
          </View>
            );
          })()}

          {/* Second layout round: the chip row — one outlined pill per detail
              this task does not have yet (see `chips`' own docblock above),
              after the field rows and before every section below. A fade or
              partial next chip signals the row scrolls: the horizontal
              `ScrollView` already clips a longer row at its own bounds, so a
              cut-off chip peeks past the edge with no extra chrome needed. */}
          {chips.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll} contentContainerStyle={styles.chips}>
              {chips.map((one) => {
                const chip = <Chip key={one.key} testID={`task-drawer-chip-${one.key}`} tone="outline" icon={one.icon} label={one.label} onPress={one.run} />;

                return 'menu' in one && one.menu ? <React.Fragment key={one.key}>{nativeMenu(one.menu, one.label, chip)}</React.Fragment> : chip;
              })}
            </ScrollView>
          ) : null}

          {/* ⚠️ DRAWN IN THE APP FIRST, AND OFFERED TO THE OS SECOND. The
              bytes arrive over `GET /api/v1/attachments/{id}` — the
              bearer-token route this capability added, because the web's own
              download sits inside a session guard a device token cannot pass —
              and `FilePreviewSheet` shows the copy it wrote: a picture as a
              picture, a PDF as its pages, text as text. Handing it to the share
              sheet is a row somebody presses, not what opening does.

              ⚠️ AND REMOVING ONE LIVES IN THAT SHEET, NOT ON THIS ROW. The feed
              answers `viewer_can_delete` per file and the control is drawn only
              where it is true; `attachment.delete` is a queued command like any
              other, so pressing it on a train still ends with the file gone. */}
          {/* ⚠️ A BANNER, NOT THE SMALL LINE `TaskAttachments` DRAWS — the owner's
              own complaint about a failed upload. It stands apart from that
              quiet line (still there for pending/success) and shows even
              before a first file lands, since the failure is what somebody
              needs to see right then. */}
          {attachError?.comment ? null : attachBanner}

          {/* ⚠️ ONLY ONCE THERE IS A FILE, OR AN UPLOAD SAYING SOMETHING.
              Attaching to the TASK is the ⋯ menu's now (fix round, finding
              2); the bottom bar's own paperclip attaches to the comment
              instead — two different flows, not one moved twice. */}
          {files?.length || attaching ? (
            <TaskAttachments
              locale={app.locale}
              files={files}
              heading={detailLabels.attachments}
              notice={attaching}
              // Owner: shut until asked for, the heading and its count still showing.
              fold
              onOpen={(file) => void openFile(file)}
              onHold={(file, point) => setHolding({ file, at: { x: point.x, y: point.y + sheetTop } })}
              menu={fileMenu}
            />
          ) : null}

          {/* Second layout round (Todoist's own always-open Sub-tasks
              section): drawn whenever this reader may add one, even with
              none yet — the same `view.canEdit !== false` gate the inline
              add row below already used; a reader who cannot edit sees the
              section only once something is already in it.

              ⚠️ AND THE COUNT ONLY APPEARS WHEN THERE IS SOMETHING TO COUNT.
              "Subtasks 0 of 0" is a heading doing arithmetic about nothing. */}
          {view.subtasks.length > 0 || view.canEdit !== false ? <View style={styles.subtasks}>
            {/* OWNER REDESIGN (item 5): normal-case "Sub-tasks" + "done/total"
                + a thin progress bar in the success colour, replacing the
                bold "N of M complete" badge — `DetailSectionHeading` stays
                the shared component for every OTHER section (uppercase
                tracked label + pill count), so this one draws its own. */}
            <SubtaskHeading
              label={detailLabels.subtasks}
              done={view.subtasks.filter(one => one.done).length}
              total={view.subtasks.length}
            />
            <DropArea zone={subtaskDrag.zone}>
            <SharedTokens><SubtaskList items={subtaskDrag.arrange('subtasks', view.subtasks, subtaskPool)} emptyLabel={detailLabels.noSubtasks}
              itemKey={child => `${child.tenantId}:${child.id}`} renderItem={child => (
              <Animated.View {...subtaskDrag.row(String(child.id))}>
              <SubtaskHold
                card={child}
                move={subtaskMove(child.id)}
                onMade={(one) => void made(one)}
                beforeOnline={settleDraft}
                drag={subtaskDrag.hold(String(child.id))}
              >
              <TaskRow
                card={child}
                // ⚠️ A CHECKLIST, NOT A LIST OF CARDS: the tick and the title.
                // Its date, priority and space are one tap away, on the subtask.
                bare
                // ⚠️ A DRAWER OVER THIS ONE, the way a duplicate opens (`made`);
                // its parent link pops back here (D21).
                onOpen={() => void made({ kind: 'task', id: child.id, clientToken: child.clientToken })}
                // NO SEPARATE ⋯: the long press opens the row's menu, with Move
                // up/Move down in it. iOS: `SubtaskHold`'s native menu (and its
                // drag), so no JS long press here; elsewhere the lift, then the
                // `acting` `TaskActions` below on the let-go.
                {...(NATIVE_HOLD ? {} : subtaskDrag.press(String(child.id), (at) => setActing({ card: child, at: hereAt(at) })))}
                onToggle={async () => {
                  await (child.done
                    ? reopenTask(app.db, tenantId, child.id)
                    : completeTask(app.db, tenantId, child.id));
                  app.touch();
                  // ⚠️ THE SAME BANNER, ON THE SAME UNDO. A subtask finished
                  // in the drawer said nothing — the sheet's own status line
                  // is the whole task above it, and it drew no news about a
                  // row two sections down that had just vanished.
                  if (!child.done) sayDone(await completedTaskNews(app, child));
                }}
              />
              </SubtaskHold>
              </Animated.View>
            )} /></SharedTokens>
            </DropArea>
            {/* OWNER FIX ROUND: the web's own inline add row, directly under
                the last sub-task — `add_subtask` (`add_subtask`,
                `TaskSurface.tsx:5605`'s own `titlePlaceholder`), reused rather
                than a second string. The SAME path as the bottom bar's own
                "Add subtask" (D24): the full quick add, preset to this task —
                never a second, inline-field path. */}
            {view.canEdit !== false ? (
              <Pressable testID="task-drawer-add-subtask-inline" accessibilityRole="button" onPress={addSubtask} style={styles.addSubtaskRow}>
                <Glyph name="add" size={ICON.tiny} color={colour.faint} />
                <Text style={[text.body, styles.addSubtaskText]}>{detailLabels.addSubtask}</Text>
              </Pressable>
            ) : null}
          </View> : null}

          {/* OWNER FIX ROUND: each direction hides ENTIRELY when it has
              nothing — adding one then goes through the chip row now
              (`chips`' own `add-blocked-by`/`add-blocking`, second layout
              round), never an always-drawn empty heading.
              Once a link exists, its OWN section carries the "+" again, as
              before. The shared `DependencyList` draws its `blocked_by`
              heading unconditionally (`DependencyList.tsx`'s own `section()`
              call has no gate at all) — the one prop shape that would make
              THIS direction-independent hide/show possible, so this batch
              stopped hosting it and drew the two sections itself instead;
              see the phase report. */}
          {(view.waitingFor ?? []).length > 0 ? dependencySection('blocked_by', detailLabels.waitingFor, view.waitingFor!, 'task-drawer-dependencies-blocked_by') : null}
          {(view.waitingOnThis ?? []).length > 0 ? dependencySection('blocking', detailLabels.waitingOnThis, view.waitingOnThis!, 'task-drawer-dependencies-blocking') : null}
          {depError ? <Text accessibilityRole="alert" style={[text.small, styles.dependencyError]}>{depError}</Text> : null}

          {/* D4: the home board's custom fields, editable — `task.field`. */}
          {fields.length > 0 ? (
            <View style={styles.subtasks}>
              <SharedTokens><DetailSectionHeading label={detailLabels.customFields} count="" /></SharedTokens>
              <SharedTokens>
                <CustomFieldList
                  fields={fields.map((field) => ({
                    id: field.id, name: field.name, type: field.type, choices: field.choices,
                    // Row 7b: the web mutes a custom field's own choice
                    // colours (`app.css`'s `--choice-color` rule) — every
                    // value in the map, not only the one currently chosen.
                    choice_colors: Object.fromEntries(
                      Object.entries(field.choiceColors).map(([choice, hex]) => [choice, muteColour(hex) ?? hex])
                    ),
                    value: field.value,
                    // `taskFields()` carries no server-formatted sentence (only the raw
                    // `value` `TaskFieldService::forTask()` answers) — a `date` is the
                    // one type `CustomFieldList`'s closed state reads this for, so it is
                    // the only one worth formatting; every other type reads `value` itself.
                    display: field.type === 'date' && field.value ? datedDay(field.value, app.today) : (field.value ?? ''),
                    color: null,
                  }))}
                  empty={null}
                  viewerCanEdit={view.canEdit !== false}
                  onSetField={(fieldId, value) => void setTaskField(app.db, tenantId, taskId, fieldId, value).then(() => app.touch())}
                  // Fix round: `CustomFieldDatePicker.calc` is now the narrow
                  // `ScheduleCalendarCalc` (packages/ui, this round's own
                  // narrowing) — the identical six-sums-and-two-labels
                  // calculator `WhenSheet`'s own `calc` builds, so a `date`
                  // field opens the real calendar too.
                  datePicker={{
                    calc: fieldCalc,
                    today: app.today,
                    labels: { previousMonth: scheduleLabels(app.locale).previousMonth, thisMonth: scheduleLabels(app.locale).thisMonth, nextMonth: scheduleLabels(app.locale).nextMonth },
                    glyphs: {
                      previousMonth: <Glyph name="back" size={ICON.tiny} color={colour.accentDeep} />,
                      thisMonth: <Glyph name="when" size={ICON.tiny} color={colour.accentDeep} />,
                      nextMonth: <Glyph name="forward" size={ICON.tiny} color={colour.accentDeep} />,
                    },
                  }}
                  fieldSearchPlaceholder={detailLabels.searchFields}
                  fieldNoMatchLabel={detailLabels.noFieldMatches}
                  choiceSearchPlaceholder={detailLabels.search}
                  clearDateLabel={detailLabels.clearDate}
                  icon={sharedIcon}
                  testID="task-drawer-fields"
                />
              </SharedTokens>
            </View>
          ) : null}

          {/* E: the drawer's Time section — the web's own list, mirrored:
              logged entries newest day first, each deletable through
              `time.delete` when this device may (`viewerCanDelete`), and the
              one clock a reader may have, drawn only from `focus_run`
              (`useFocusTimer`'s `owner`) rather than a second timer.
              ⚠️ FIX ROUND (decision 4): shown once this device MAY log time
              AND there is something to show — an entry, or this task's own
              run (`showTimeSection` above) — the same "drawn only once it has
              content" rule Subtasks/Comments/Attachments already follow.
              Starting the clock with nothing shown yet stays reachable
              through `adds` (the ⋯/bar) instead — see its own docblock. */}
          {showTimeSection ? (
            <View style={styles.subtasks}>
              <SharedTokens>
                <DetailSectionHeading
                  label={detailLabels.timeSection}
                  count={timeEntries.length ? String(timeEntries.length) : ''}
                />
              </SharedTokens>

              {runningHere ? (
                // ⚠️ FIX ROUND, FINDING 2: STOP IS OFFERED EVEN WITH NO TICKING
                // CLOCK. `drawerRunOwner` still names this task once the run's
                // 24h ceiling passes, though `drawerRun` (the live countdown)
                // reads null past it — the ceiling is a backstop, not an
                // auto-stop, so Stop must stay reachable either way.
                <View style={styles.timeRunRow} testID="task-drawer-run-here">
                  <Text style={[text.body, { color: colour.accentDeep }]}>{drawerRun?.clock ?? detailLabels.timerUnattended}</Text>
                  <Pressable testID="task-drawer-run-stop" accessibilityRole="button" onPress={onStopRun} hitSlop={8}>
                    <Text style={[text.body, styles.timeRunAction]}>{detailLabels.runStop}</Text>
                  </Pressable>
                </View>
              ) : drawerRunOwner !== null ? (
                <View style={styles.timeRunRow} testID="task-drawer-run-elsewhere">
                  <Text style={[text.small, { color: colour.faint }]}>{detailLabels.timerElsewhere}</Text>
                </View>
              ) : (
                <Pressable testID="task-drawer-run-start" accessibilityRole="button" onPress={onStartRun} hitSlop={8} style={styles.timeRunRow}>
                  <Glyph name="time" size={ICON.inline} color={colour.accentDeep} />
                  <Text style={[text.body, styles.timeRunAction]}>{detailLabels.runStart}</Text>
                </Pressable>
              )}

              {timeEntries.length === 0 ? (
                <Text style={[text.small, { color: colour.faint }]}>{detailLabels.noTimeLogged}</Text>
              ) : timeEntries.map((entry) => (
                <View key={entry.id} style={styles.timeEntryRow} testID={`task-drawer-time-entry-${entry.id}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={text.body}>
                      {durationLabel(entry.minutes)} · {entry.who ?? detailLabels.formerMember}
                    </Text>
                    <Text style={[text.small, { color: colour.faint }]}>
                      {entry.entryDate ? datedDay(entry.entryDate, app.today) : ''}{entry.note ? ` · ${entry.note}` : ''}
                    </Text>
                  </View>
                  {entry.viewerCanDelete ? (
                    <Pressable
                      testID={`task-drawer-time-entry-${entry.id}-delete`}
                      accessibilityRole="button"
                      accessibilityLabel={detailLabels.timeEntryDelete}
                      hitSlop={8}
                      onPress={() => void deleteTimeEntry(app.db, tenantId, entry.id).then(() => app.touch())}
                    >
                      <Glyph name="close" size={ICON.tiny} color={colour.faint} />
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {/* ⚠️ ONE FEED, OLDEST FIRST BY DEFAULT: the comments and, online, the
              task's changes (`TaskActivity`). The composer is no longer what
              reveals this section — it is pinned at the foot of the sheet
              (below). It draws itself only once there is a comment to read or a
              connection to read the changes over. */}
          <TaskActivity
            key={taskId}
            tenantId={tenantId}
            taskId={taskId}
            comments={view.comments}
            thread={{
              locale: app.locale,
              today: app.today,
              clock: app.clockFormat,
              canComment: view.canComment,
              isOwner: view.isOwner,
              tenantId,
              spaceId: view.card.spaceId,
              people: mentionPeople,
              photos,
              onOpenFile: (file) => void openFile(file),
              onReact: (commentId, emoji, mine) => {
                void reactToComment(app.db, tenantId, commentId, emoji, !mine)
                  .then(() => app.touch())
                  .catch(() => setSayError(taskCommentStrings.saveFailed));
              },
              onEdit: (commentId, body) => editComment(app.db, tenantId, commentId, body).then(() => app.touch()),
              onDelete: (commentId) => deleteComment(app.db, tenantId, commentId).then(() => app.touch()),
              onReport: (comment) => reportContent(app.transport, tenantId, { kind: 'comment', id: comment.id, author: comment.who, text: comment.body }),
            }}
          />
        </ScrollView>

        <DoneBanner label={detailLabels.doneNote} undoLabel={detailLabels.undo} style={styles.done} />
        {/* Fix round: the follow bell's notice is now B1's shared `useNotice()`
            (`parts.tsx`) — same context Shell's own `NoticeBanner` reads, drawn
            again here because the drawer is its own modal over Shell, exactly
            as `DoneBanner` above already is. */}
        <NoticeBanner style={styles.done} />

        {/* ⚠️ ONE BAR, IN THE SHEET, UNDER THE SCROLL — so the avoiding view
            carries it above the keyboard on both platforms. The composer's
            own bar while a comment is being written; its collapsed,
            always-pinned line otherwise (second layout round) — a reader who
            may not comment gets no bar at all, same gate `showTimeSection`
            and the old "add-comment" row already used.

            ⚠️ THE SAFE-AREA PADDING FOLLOWS THE KEYBOARD, NOT THE FOCUS.
            The title field blurs itself on submit while the keyboard is still
            up (and a comment can lose focus without the keyboard going
            anywhere), so the focus flag alone drew the
            bottom-inset gap — a 34pt strip — UNDER an open keyboard rather
            than only once it was gone. */}
        {sayWriting ? (
          // ⚠️ THE COMPOSER DOCKS ON THE KEYBOARD, top to bottom: who will be
          // told, the box, its bar (hide keyboard, photo, file, @, link, B |
          // Send). One web view at a time still holds: it mounts here only.
          <View testID="task-drawer-composer" style={personal ? [styles.composer, styles.composerPersonal] : styles.composer}>
            {attachError?.comment ? attachBanner : null}
            {notified && !personal ? <Text testID="task-drawer-notified" style={[text.small, styles.notified]}>{notified}</Text> : null}
            <ScrollView
              ref={body}
              style={{ maxHeight: win.height * 0.4 }}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={32}
              onScroll={(event) => { bodyOffset.current = event.nativeEvent.contentOffset.y; }}
            >
              {floor ? (
                <TextInput
                  ref={sayFieldRef}
                  testID="task-drawer-say"
                  autoFocus
                  value={said}
                  onChangeText={typed}
                  onBlur={() => setSayWriting(false)}
                  editable={!saying}
                  placeholder={personal ? personalWords.hint : editorWords.composer.placeholder}
                  placeholderTextColor={colour.faint}
                  style={[text.body, styles.sayField]}
                  multiline
                />
              ) : (
              <RichEditorView
                key={token.current ?? `task-${opened}`}
                ref={sayEditor}
                kind="comment"
                nativeBar
                tinted={personal}
                placeholder={editorWords.composer.placeholder}
                tenantId={tenantId}
                spaceId={view.card.spaceId || null}
                stored=""
                draft={said || null}
                cover={said.trim() === ''
                  ? <Text style={[text.body, { color: colour.faint }]}>{editorWords.composer.placeholder}</Text>
                  : <Prose source={said} style={styles.descriptionProse} />}
                people={mentionPeople}
                onSeeded={() => {}}
                onInput={typed}
                onCommit={setSaid}
                onFocus={() => {}}
                onActive={setSayActive}
                // ⚠️ GONE AFTER THE BLUR (D4): `said`
                // already holds its words (`input` precedes `blur`), and a
                // later "Add comment" remounts and focuses it.
                onBlur={() => setSayWriting(false)}
                onFloor={() => setFloor(true)}
                onCaret={(y) => body.current?.getNativeScrollRef()?.measureInWindow((_x, top, _width, height) => {
                  const over = y + space.xl - (top + height);
                  if (over > 0) body.current?.scrollTo({ y: bodyOffset.current + over, animated: !quiet });
                })}
                say={setSayError}
              />
              )}
            </ScrollView>
            {sayChips}
            {sayError ? <Text style={[text.small, styles.commentError]}>{sayError}</Text> : null}
            {typingNote}
            <Toggle testID="task-drawer-say-personal" label={personalWords.label} hint={personalWords.hint} value={personal} onChange={switchPersonal} />
          </View>
        ) : null}
        {sayWriting ? (
          <EditorToolbar
            labels={editorWords.labels}
            hideKeyboardLabel={editorWords.page.hideKeyboard}
            active={sayActive}
            // Below the floor there is no box: the plain field's own bar keeps what makes sense.
            buttons={floor ? [] : SAY_COMMANDS}
            onCommand={(what) => sayEditor.current?.command(what)}
            // ⚠️ THE ONLY WAY OUT OF WRITING BUT THE BACK CHEVRON: RN's keyboard
            // dismissal never blurs a web view, iOS's accessory bar is hidden,
            // and Android's back key leaves the page focused. The box's own
            // blur commits, and the draft stays in `said`, unsent.
            onHideKeyboard={() => { if (sayEditor.current) sayEditor.current.blur(); else Keyboard.dismiss(); }}
            leading={personal ? [] : [
              { key: 'say-photo', icon: 'photo', label: editorWords.composer.photo, onPress: () => void pickForSay(true) },
              { key: 'say-file', icon: 'attach', label: editorWords.composer.file, onPress: () => void pickForSay(false) },
            ]}
            trailing={
              <Pressable
                testID="task-drawer-say-send"
                accessibilityRole="button"
                accessibilityLabel={editorWords.composer.send}
                accessibilityState={{ disabled: said.trim() === '' || saying }}
                disabled={said.trim() === '' || saying}
                onPress={() => void say()}
                style={[styles.sayDockSend, said.trim() === '' || saying ? styles.sayDockSendOff : null]}
              >
                <Glyph name={personal ? 'lock' : 'send'} size={ICON.inline} color={colour.onAccent} weight="fill" />
              </Pressable>
            }
          />
        ) : view.canComment !== false ? (
          // OWNER REDESIGN (item 6): one rounded pill — hairline border,
          // surface ground — with the paperclip INSIDE on the left and the
          // send button INSIDE on the right, mounted only once there is
          // text to send (never just dimmed). Pinned here instead of living
          // inside the (now list-only) Comments section; keyboard avoidance,
          // safe-area, draft persistence and the paperclip's own
          // comment-attachment behaviour (`pickForSay`) are all unchanged —
          // fix round, finding 2: it attaches to the COMMENT
          // (`attachForSayFrom` → `pickForSay`), same as the docked
          // toolbar's own say-photo/say-file; the task-level attach
          // (`attachFrom`, `ask('file')`) stays the ⋯ menu's.
          <View testID="task-drawer-bar" style={[styles.bar, keyboardShown ? null : { paddingBottom: insets.bottom }]}>
            {attachError?.comment ? attachBanner : null}
            {typingNote}
            <View style={personal ? [styles.commentPill, styles.commentPillPersonal] : styles.commentPill}>
              {personal ? (
              // A note carries no files: the lock says so, and a press puts the pill back.
              <Pressable
                testID="task-drawer-bar-personal"
                accessibilityRole="button"
                accessibilityLabel={personalWords.label}
                accessibilityState={{ selected: true }}
                style={styles.commentPillButton}
                hitSlop={4}
                onPress={() => switchPersonal(false)}
              >
                <Glyph name="lock" size={ICON.inline} color={colour.goldInk} />
              </Pressable>
              ) : nativeMenu(pickGroup(attachChoices(), (pick) => void pickForSay(pick === 'media')), detailLabels.addAttachment, (
              <Pressable
                testID="task-drawer-bar-add-attachment"
                accessibilityRole="button"
                accessibilityLabel={detailLabels.addAttachment}
                style={styles.commentPillButton}
                // Nit: commentPillButton's own 36×36 box is short of a 44pt target.
                hitSlop={4}
                onPress={attachForSayFrom}
              >
                <Glyph name="attach" size={ICON.inline} color={colour.inkSoft} />
              </Pressable>
              ))}
              <Pressable testID="task-drawer-say-open" onPress={addComment} style={styles.commentPillField}
                accessibilityRole="button" accessibilityLabel={detailLabels.commentPlaceholder}>
                {said.trim() === ''
                  ? <Text style={[text.body, { color: colour.faint }]}>{detailLabels.commentPlaceholder}</Text>
                  : <Prose source={said} style={styles.descriptionProse} />}
              </Pressable>
              {said.trim() !== '' ? (
                <SendButton
                  label={editorWords.composer.send}
                  enabled={!saying}
                  onPress={() => void say()}
                />
              ) : null}
            </View>
            {sayChips}
            {sayError ? <Text style={[text.small, styles.commentError]}>{sayError}</Text> : null}
          </View>
        ) : null}
      </KeyboardAvoidingView>

      {acting ? (
        <TaskActions
          card={acting.card}
          at={acting.at}
          opening={acting.opening}
          // The eye's "Add to space" needs the drawer's own `links`/`targets`
          // (`useTaskActionGroups`'s own `spaces` step) — given only there, so
          // a sub-task's own long press (`acting.card` a child, no `opening`)
          // keeps drawing exactly the menu it always has.
          drawer={acting.opening === 'spaces' ? view : undefined}
          // OWNER FIX ROUND: a sub-task's own ⋯ (this same menu, over its own
          // long press) draws Move up/Move down when handed real neighbours
          // — `subtaskIds` is the rank `task.move` writes (H3, 2nd fix round:
          // the same rank the drawer's own display order now follows too).
          move={subtaskMove(acting.card.id)}
          onMade={(one) => void made(one)}
          beforeOnline={settleDraft}
          onClose={() => setActing(null)}
        />
      ) : null}

      {holding ? (
        <ContextMenu
          // ⚠️ EVERY ROW PRESENTS SOMETHING — the preview, the share sheet, the confirm
          // route — which iOS drops while this menu still fades.
          afterDismiss
          at={holding.at}
          closeLabel={detailLabels.close}
          // ⚠️ ONE UNTITLED RUN. A menu about one file does one thing, and a
          // heading over a two-row list would be chrome explaining itself.
          groups={fileMenu(holding.file)}
          onClose={() => setHolding(null)}
        />
      ) : null}

      {asking === 'file' ? (
        <ChoiceMenu
          afterDismiss
          at={at}
          closeLabel={detailLabels.close}
          choices={attachChoices()}
          onChoose={async (pick) => {
            setAsking(null);
            setAttaching(null);
            setAttachError(null);

            try {
              const file = await (pick === 'media' ? pickMedia() : pickDocument());

              if (!file) {
                return;
              }

              await runAttach(file);
            } catch (error) {
              // ⚠️ THE PICKER'S OWN REFUSAL (no library permission, say) — there
              // is no file to retry, so this stays the small line, not the banner.
              setAttaching({ kind: 'error', message: error instanceof AttachmentError ? error.message : strings.attachFailed });
            }
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}

      {asking === 'sayFile' ? (
        <ChoiceMenu
          afterDismiss
          at={at}
          closeLabel={detailLabels.close}
          choices={attachChoices()}
          onChoose={(pick) => {
            setAsking(null);
            void pickForSay(pick === 'media');
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}

      {asking === 'assign' ? (
        <ChoiceMenu
          at={at}
          closeLabel={detailLabels.close}
          chosen={view.card.assignedTo ?? NOBODY}
          choices={[
            // ⚠️ "NOBODY" IS AN OPTION, NOT AN ABSENCE. `AssignTask` takes
            // `assigned_to` as `present, nullable` precisely so unassigning is
            // something a person can say; a picker with no way back makes the
            // first mis-tap permanent.
            { value: NOBODY, label: strings.nobody },
            ...boardPeople.map((one) => ({ value: one.id, label: one.name, avatar: { initials: one.initials, avatar: photos[one.id] ?? null } })),
          ]}
          onChoose={async (id) => {
            await assignTask(app.db, tenantId, taskId, id === NOBODY ? null : id);
            app.touch();
            setAsking(null);
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}

      {asking === 'priority' ? (
        <ChoiceMenu
          at={at}
          closeLabel={detailLabels.close}
          chosen={view.card.priority}
          choices={PRIORITIES.map((one) => ({ value: one, label: rowLabels.priorities[one] }))}
          onChoose={async (one) => {
            setAsking(null);
            await editTask(app.db, tenantId, taskId, { priority: one });
            app.touch();
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}

      {/* D3: one of the board's existing labels, added to the whole set. */}
      {labelling ? (
        <ChoiceMenu
          at={labelling}
          closeLabel={detailLabels.close}
          choices={pickableLabels.map((one) => ({ value: one.id, label: one.name }))}
          onChoose={(id) => setLabels([...view.card.labels.map((one) => one.id), id])}
          onClose={() => setLabelling(null)}
        />
      ) : null}

      {/* D4: somebody from the workspace's directory, followed. */}
      {following ? (
        <ChoiceMenu
          at={following}
          closeLabel={detailLabels.close}
          choices={followable.map((one) => ({ value: one.id, label: one.name, avatar: { initials: one.initials, avatar: photos[one.id] ?? null } }))}
          onChoose={(id) => { setFollowing(null); void setTaskFollower(app.db, tenantId, taskId, id, true).then(() => app.touch()); }}
          onClose={() => setFollowing(null)}
        />
      ) : null}

      {/* D4: a same-board task to depend on, either direction. */}
      {/* L4 (2nd fix round): a search field, filtering `depending.candidates`
          as the reader types — built here rather than in the shared
          `ChoiceMenu`/`ChoiceSheet` (out of this batch's files), which have
          no search box to add one to. */}
      {depending ? (
        <DependencyPicker
          candidates={depending.candidates}
          searchPlaceholder={detailLabels.search}
          closeLabel={detailLabels.close}
          onChoose={(id) => pickDependency(depending.direction, id)}
          onClose={() => setDepending(null)}
        />
      ) : null}

    </NoticeContext.Provider>
  );
}

/**
 * "Nobody" as a choice value.
 *
 * ⚠️ A NEGATIVE, WHICH NO PERSON CAN EVER BE. `users.id` is a bigint identity
 * starting at 1, so this cannot collide with a real id — and `ChoiceMenu` keys on the value, which null would stringify to the same as an absent one.
 */
const NOBODY = -1;

/**
 * The same hex-to-swatch rule `taskRowModel.ts` uses for a row's own label
 * chips — duplicated rather than imported, since exporting it there is
 * outside this batch's file list. Anything not a real hex colour draws no
 * background at all, same as there.
 */
function swatch(color: string | null): string | null {
  return color && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color) ? color : null;
}

/** The composer bar's formatting, the owner's three: @, link, B. */
const SAY_COMMANDS: readonly Command[] = ['mention', 'link', 'bold'];

/**
 * `id` moved by `delta` places within `order` (the real sibling rank,
 * `subtaskOrder()`'s own), as a single-neighbour `task.move` anchor — never
 * both `after_id` and `before_id` together, matching `moveTask`'s own shape.
 * `null` when there is nowhere to move to (`id` missing, or already at that
 * end); a caller reads that as "disabled", not as a write to skip silently.
 */
function neighbourMove(order: readonly number[], id: number, delta: -1 | 1): { afterId: number } | { beforeId: number } | null {
  const from = order.indexOf(id);
  const to = from + delta;

  if (from === -1 || to < 0 || to >= order.length) return null;

  const next = order.filter((one) => one !== id);
  next.splice(to, 0, id);
  const at = next.indexOf(id);

  return at === 0 ? { beforeId: next[1]! } : { afterId: next[at - 1]! };
}

/**
 * L2 (fix round): `lang/en/app.php`'s own `js.depends_cycle` (`:5252`) —
 * "That would make a loop", verbatim. Not in any generated bundle yet
 * (`packages/ui/generated/*.ts` carries neither it nor `blocked_by_add`,
 * the dependency picker's own "+"'s label there) — a literal here, flagged
 * in the phase report, rather than the desktop container's own longer,
 * un-keyed sentence this used to copy.
 */
const DEPENDENCY_CYCLE = 'That would make a loop';

/**
 * Owner feedback: no key anywhere (`lang/en/app.php`'s own `follow`/
 * `following` are just the two words, and `event_follower_added`/`_removed`
 * are the ACTIVITY LOG's third-person lines, not a first-person confirm) —
 * flagged in the phase report as two new keys, `task_follow_notice` /
 * `task_unfollow_notice`, with an it/es attempt for the translation pass.
 */
const FOLLOW_NOTICE = "You'll be notified about changes to this task";
const UNFOLLOW_NOTICE = "You won't be notified about this task anymore";

/** A label, read-only — this build has no phone-side picker for setting them. */
/** D3: `onPress` removes it (the whole `task.labels` set, less this one); `undefined` (a reader who may not edit) keeps it a plain chip. */
/**
 * L5 (fix round): an EXPLICIT ✕, its own a11y label saying "remove" — the
 * chip's own name is still read out first (the label a reader is removing),
 * never a bare press on the whole chip standing for both "what is this" and
 * "take it off".
 */
/**
 * The drawer's own ⋯, natively: `MoreMenu` draws the first level (iOS:
 * SwiftUI `Menu`; Android: its own `ContextMenu`, off `groups`), and
 * `externalMenu: true` tells `render()` never to draw a second, JS one on top.
 * Every follow-up picker still comes from `render()` — each a `Modal`, so
 * drawing it here in the head changes nothing — anchored at `at`, the button's
 * own measured position.
 *
 * ⚠️ ITS OWN COMPONENT BECAUSE `useTaskActionGroups` IS A HOOK and needs the
 * loaded task: called in `DrawerSheet` it sat below the `!view` early return,
 * and the first render with a task threw "Rendered more hooks than during the
 * previous render".
 */
function DrawerMore({ view, at, adds, label, onMade, beforeOnline }: {
  view: Drawer;
  at: Anchor;
  adds: Parameters<typeof useTaskActionGroups>[0]['drawerAdds'];
  label: string;
  onMade: (one: Made) => void;
  beforeOnline: () => Promise<boolean>;
}): React.ReactElement {
  const more = useTaskActionGroups({
    card: view.card, at, drawerAdds: adds, drawer: view, externalMenu: true, onMade, beforeOnline, onClose: () => {},
  });

  return (
    <>
      <MoreMenu groups={more.groups} accessibilityLabel={label} testID="task-drawer-more" />
      {more.render()}
    </>
  );
}

/**
 * A sub-task row's long-press menu: the same rows as any task's hold
 * (`useTaskActionGroups`, Move up/Move down included), drawn by `HoldMenu` —
 * natively on iOS. Elsewhere `HoldMenu` draws the row alone and its own
 * `onLongPress` opens the `acting` menu. Follow-up pickers are bottom sheets
 * (no `at`): a native menu gives no press point.
 */
function SubtaskHold({ card, move, onMade, beforeOnline, drag, children }: {
  card: Card;
  move: Parameters<typeof useTaskActionGroups>[0]['move'];
  drag?: React.ComponentProps<typeof HoldMenu>['drag'];
  onMade: (one: Made) => void;
  beforeOnline: () => Promise<boolean>;
  children: React.ReactElement;
}): React.ReactElement {
  const menu = useTaskActionGroups({ card, move, externalMenu: true, onMade, beforeOnline, onClose: () => {} });

  return (
    <>
      <HoldMenu groups={menu.groups} drag={drag}>{children}</HoldMenu>
      {menu.render()}
    </>
  );
}

/**
 * OWNER REDESIGN (item 5): the Sub-tasks section's own heading — normal
 * case, a "done/total" fraction and a thin progress bar, in place of the
 * shared `DetailSectionHeading`'s uppercase label and bold pill count (every
 * OTHER section here keeps that one unchanged).
 */
function SubtaskHeading({ label, done, total }: { label: string; done: number; total: number }): React.ReactElement {
  const pct = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;

  return (
    <View style={styles.subtaskHeading} testID="task-drawer-subtasks-heading">
      <View style={styles.subtaskHeadingRow}>
        <Text accessibilityRole="header" style={styles.subtaskHeadingLabel}>{label}</Text>
        {total > 0 ? <Text style={styles.subtaskHeadingCount}>{`${done}/${total}`}</Text> : null}
      </View>
      {total > 0 ? (
        <View style={styles.subtaskProgressTrack}>
          <View style={[styles.subtaskProgressFill, { width: `${pct * 100}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

function LabelChip({ name, color, removeLabel, onPress }: { name: string; color: string | null; removeLabel?: string; onPress?: () => void }): React.ReactElement {
  // Owner, device check: a FILL in the label's colour put light ink on lime
  // in dark mode. The colour goes on the outline and the name instead, over
  // the surface — the shared `LabelChip`'s own rule (`.tasks-label`).
  const hue = swatch(color);

  return (
    <View style={[styles.labelChip, hue ? { borderColor: hue } : null]}>
      <Text style={[text.chip, styles.labelChipText, hue ? { color: hue } : null]}>{name}</Text>
      {onPress ? <ChipRemoveButton testID={`task-drawer-label-${name}-remove`} label={`${removeLabel ?? ''} ${name}`} onPress={onPress} /> : null}
    </View>
  );
}

/**
 * L5/L6 (2nd fix round): a follower chip, the same explicit-✕ shape
 * `LabelChip` now has — a bare tap on the whole chip removed the person
 * before, no different from the label chip's own fixed defect.
 */
/**
 * Whole-round review, item 10: `removeLabel` now arrives ALREADY composed —
 * `detailLabels.peopleRemove(name)`, "Take :name off" with the name filled
 * in — never `dependencyRemove` (a DIFFERENT feature's own label) with the
 * name appended after it.
 */
function FollowerChip({ name, initials, avatar, removeLabel, onPress }: { name: string; initials: string; avatar: string | null; removeLabel: string; onPress?: () => void }): React.ReactElement {
  return (
    <View style={styles.labelChip}>
      <Avatar initials={initials} avatar={avatar} size={18} />
      <Text style={[text.chip, styles.labelChipText]}>{name}</Text>
      {onPress ? <ChipRemoveButton testID={`task-drawer-follower-${name}-remove`} label={removeLabel} onPress={onPress} /> : null}
    </View>
  );
}

/**
 * The assignee chip, two rows beside the disc — `label` ("Assigned to",
 * `lang/{locale}/app.php`'s `js.assigned_to`, the drawer's own generated
 * projection — never a native `strings.ts` literal, which is English-only)
 * over the name. `avatar` is a LOCAL file uri already (`usePersonPhotos`'s
 * own cache), never the bare remote URL `/api/v1/people/{id}/photo` answers
 * with — `Avatar` falls back to the initials disc whenever there is none yet
 * or the fetch failed, exactly as it does for anybody with no photo at all.
 */
function AssigneeField({ name, initials, avatar, label, onPress }: { name: string; initials: string; avatar: string | null; label: string; onPress: (event?: GestureResponderEvent) => void }): React.ReactElement {
  return (
    <Pressable
      testID="task-drawer-assignee"
      accessibilityRole="button"
      accessibilityLabel={`${label} ${name}`}
      onPress={onPress}
      style={({ pressed }) => [styles.assigneeChip, { opacity: pressed ? 0.75 : 1 }]}
    >
      <Avatar initials={initials} avatar={avatar} size={24} />
      {/* OWNER CHANGE: the "Assigned to" word used to repeat here, above the
          name — now the field row's own label column says it once, so this
          draws the name alone. `label` stays a prop, read only for the
          accessibility label above. */}
      <Text style={[text.chip, styles.assigneeName]}>{name}</Text>
    </Pressable>
  );
}

/**
 * L6 (2nd fix round): a REAL 44×44 target, not `hitSlop` padding a visually
 * tiny glyph — a control this small (the ✕ alone is 14px) needs its box
 * grown, not just its catch area.
 */
function ChipRemoveButton({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }): React.ReactElement {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.chipRemove}>
      <Glyph name="close" size={ICON.tiny} color={colour.faint} />
    </Pressable>
  );
}

/**
 * L4 (2nd fix round): the dependency add picker — a search field over
 * `candidates`, live-filtered by title as the reader types. A small sheet of
 * this file's own rather than a change to the shared `ChoiceMenu`/
 * `ChoiceSheet` (B1's files this round), which have no search box at all.
 */
function DependencyPicker({ candidates, searchPlaceholder, closeLabel, onChoose, onClose }: {
  candidates: readonly { id: number; title: string }[];
  searchPlaceholder: string;
  closeLabel: string;
  onChoose: (id: number) => void;
  onClose: () => void;
}): React.ReactElement {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const matches = candidates.filter((one) => needle === '' || one.title.toLowerCase().includes(needle));
  const quiet = useReduceMotion();

  return (
    <Modal transparent animationType={quiet ? 'none' : 'fade'} onRequestClose={onClose}>
      <Pressable style={styles.scrim} accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} />
      <View style={styles.dependencyPicker}>
        <TextInput
          testID="task-drawer-depend-search"
          autoFocus
          value={query}
          onChangeText={setQuery}
          placeholder={searchPlaceholder}
          placeholderTextColor={colour.faint}
          style={[text.body, styles.dependencyPickerSearch]}
        />
        <ScrollView style={styles.dependencyPickerList} keyboardShouldPersistTaps="handled">
          {matches.map((one) => (
            <Pressable
              key={one.id}
              testID={`task-drawer-depend-option-${one.id}`}
              accessibilityRole="button"
              onPress={() => onChoose(one.id)}
              style={styles.dependencyPickerRow}
            >
              <Text style={text.body} numberOfLines={1}>{one.title}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** The first line of every field row: the glyph is centred on it (owner device check). */
const FIELD_LINE = 28;

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  loadingBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  commentError: { color: colour.brick },
  live: { color: colour.faint, fontStyle: 'italic', marginBottom: space.sm },
  // OWNER REDESIGN (item 6): the collapsed comment bar's own rounded pill —
  // hairline border, surface ground, the paperclip and (once there is text)
  // Send drawn INSIDE it either side of the field.
  commentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.line,
    backgroundColor: colour.surface,
    paddingHorizontal: space.xs,
    paddingVertical: space.xs,
  },
  // A personal note: the same gold tint and accent a personal row in the thread wears.
  commentPillPersonal: { backgroundColor: colour.goldTint, borderColor: colour.gold },
  commentPillButton: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  commentPillField: { flex: 1, minHeight: 36, justifyContent: 'center', paddingHorizontal: space.xs },
  // ⚠️ BORDERLESS: the old inline subtask field had no frame either, and this
  // box was the one place in the sheet that still put one around typing.
  sayField: {
    flex: 1,
    minHeight: 40,
    paddingVertical: space.xs,
    paddingHorizontal: space.sm,
  },
  composer: { backgroundColor: colour.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colour.line, paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.xs },
  composerPersonal: { backgroundColor: colour.goldTint, borderTopColor: colour.gold },
  notified: { color: colour.muted },
  sayChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  sayChip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%', paddingVertical: space.xs, paddingHorizontal: space.sm, borderRadius: radius.pill, backgroundColor: colour.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: colour.line },
  sayChipText: { flexShrink: 1, color: colour.inkSoft },
  // A rounded square in the accent, faded while there is nothing to send.
  sayDockSend: { width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.accent },
  sayDockSendOff: { opacity: 0.4 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // The ✕'s glass circle must not touch the breadcrumb beside it.
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  // OWNER REDESIGN (item 1): the workspace name, the " · " and the trail
  // (which board/section, or a sub-task's parent) are one muted line now —
  // `flex: 1` so it still pushes the bell/eye/⋯ right, ellipsised so a long
  // name never crowds them.
  headTrail: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.xs, marginEnd: space.md },
  trailDot: { color: colour.muted },
  trailPressable: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  trailMenu: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minWidth: 0 },
  trailSection: { flexShrink: 0, maxWidth: '60%', color: colour.ink, fontWeight: '600' },
  trailText: { flexShrink: 1, color: colour.muted },
  // Second layout round: also the pinned comment composer's own bar now —
  // the pill's own horizontal breathing room; `composer`'s own padding, reused.
  bar: {
    backgroundColor: colour.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colour.line,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    gap: space.xs,
  },
  done: { marginHorizontal: space.md, marginBottom: space.sm },
  body: { flex: 1, paddingHorizontal: space.lg },
  // ⚠️ ONE RHYTHM DOWN THE SHEET: `space.md` between the blocks above the
  // sections (title, description, place line, chips), `space.xl` before each
  // section. The place line, chips and ATTACHMENTS used to touch.
  titleField: { marginBottom: space.md },
  // Second layout round (Todoist's own card): the circle sits on the
  // title's own line now, so this row is the two of them side by side —
  // `flex-start` so the circle sits with the title's FIRST line rather than
  // centring on a multi-line title's whole block.
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  titleInputWrap: { flex: 1, minWidth: 0 },
  // OWNER REDESIGN (item 2): the largest text on the sheet — bumped from the
  // shared `TaskTitle`/`TaskTitleInput` base (18.4/800, `@piju/ui`'s own,
  // unchanged for web/desktop) rather than edited there.
  title: { padding: 0, fontSize: 21, lineHeight: 27 },
  // The row's own check (`TaskRowContent`'s `tick`), a little larger.
  check: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colour.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // A small nudge down from the title's own top edge, so the box's centre
  // lines up with the first line of text rather than its cap height.
  checkOnTitle: { marginTop: 3 },
  checkDone: { backgroundColor: colour.forest, borderColor: colour.forest },
  // A2 (D5): the approval bar's three chips, in place of the plain check.
  approvalBar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, flexShrink: 1 },
  // E: the Time section's own clock row and each logged entry.
  timeRunRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  timeRunAction: { color: colour.accentDeep, fontWeight: '600' },
  timeEntryRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  goneLine: { color: colour.brickInk, marginBottom: space.md },
  goneTitle: { marginBottom: space.md },
  descriptionRead: { marginBottom: space.md },
  descriptionProse: { color: colour.inkSoft },
  // Fix round, finding 14: the same hairline the field rows use, between the
  // trail/status/title/description blocks — only inserted where the block
  // above it actually drew something.
  sectionHairline: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colour.line },
  // Fix round, finding 13: transparent (the panel is drawn over it, not the
  // other way round) and stacked between the rest of the sheet (default,
  // untouched zIndex) and the panel itself (`remindersPanelAbove`, below).
  remindersScrim: { zIndex: 1 },
  remindersPanelAbove: { zIndex: 2 },
  // OWNER CHANGE: one labelled row per field, the way the web drawer's own
  // `propRow`/`propLabelCol`/`propValueCol` read (`TaskDetailView.tsx`) — a
  // muted label column on the left, the value on the right, a hairline
  // between rows. `fields` is the whole list's own container, `chips` below
  // still serves the one row (followers) that stayed chip-only.
  // Owner, device check: a hairline closes the block too, so the last row
  // (reminders, often) does not run straight into the chips.
  fields: { marginTop: space.md, marginBottom: space.xl, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colour.line },
  // OWNER REDESIGN (item 3): icon-led rows replace the uppercase label
  // column — a leading 18pt glyph, 44pt min height, a hairline between rows.
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    minHeight: 44,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colour.line,
  },
  fieldRowFirst: { borderTopWidth: 0 },
  // The leading glyph's own box — a fixed width so every row's value column
  // starts at the same left edge, `paddingTop` nudging it onto the first
  // line's cap height rather than the row's own vertical centre.
  // Owner, device check: the glyph sat off the first line's centre. Every
  // row's first line is now FIELD_LINE tall (the assignee's avatar, a
  // reminder line, the add row), and the glyph is centred in the same box.
  fieldIcon: { width: ICON.inline, height: FIELD_LINE, justifyContent: 'center' },
  fieldValueCol: { flex: 1, minWidth: 0 },
  fieldChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  // The date + priority row: two independent presses sharing one line, the
  // date taking whatever room the priority does not need.
  dateFieldRow: { alignItems: 'center', justifyContent: 'space-between' },
  dateLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dateRight: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  dateText: { flexShrink: 1 },
  // OWNER REDESIGN (item 3): "+ Add a reminder" as a muted TEXT action, not
  // a dashed pill — the row's own leading glyph already says what it is.
  addTextRow: { minHeight: FIELD_LINE, justifyContent: 'center' },
  addTextRowText: { color: colour.muted },
  // R2p (moved from the old chip row): one reminder per line, a small ✕
  // beside it rather than the chip's own icon-button.
  // Fix round, finding 5: 15 top/bottom matches the ✕'s own `hitSlop` — its
  // ~44pt tap target then exactly fills this row, never the next one's.
  reminderLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, minHeight: FIELD_LINE, marginBottom: space.sm },
  // Second layout round: the add-details chip row — a horizontal scroller,
  // never wrapped, so a long list of missing details scrolls sideways
  // instead of pushing every section below it down the page.
  //
  // ⚠️ NO `marginBottom` HERE (item 5, tightened) — the next section drawn
  // (attachments or `subtasks`, which carries its own `marginTop: xl`) was
  // doubling that gap into an empty band nothing sat in.
  chipsScroll: {},
  chips: { flexDirection: 'row', gap: space.sm, paddingRight: space.lg },
  // R2p: the reminder permission note, moved here from `WhenSheet`'s own
  // identical row.
  reminderNote: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginTop: -space.md, marginBottom: space.xl },
  // R2p fix round: the negative margin above pulls the note up against the
  // reminder chips — into the open panel when there is one.
  reminderNoteUnderPanel: { marginTop: space.sm },
  reminderNoteText: { flex: 1, minWidth: '60%', color: colour.muted },
  subtasks: {
    marginTop: space.xl,
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colour.line,
    paddingTop: space.lg,
  },
  // OWNER REDESIGN (item 5): "Sub-tasks" in normal case (not the uppercase
  // tracked `DetailSectionHeading` every OTHER section still uses) + a
  // "done/total" fraction + a thin progress bar, replacing the bold
  // "N of M complete" badge.
  subtaskHeading: { gap: space.xs },
  subtaskHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  subtaskHeadingLabel: { ...text.body, fontWeight: '600' },
  subtaskHeadingCount: { ...text.small, fontVariant: ['tabular-nums'] },
  subtaskProgressTrack: { height: 3, borderRadius: 1.5, backgroundColor: colour.line, overflow: 'hidden' },
  subtaskProgressFill: { height: 3, borderRadius: 1.5, backgroundColor: colour.forest },
  dependencyError: { color: colour.brick, marginTop: space.sm },
  dependencyHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dependencyRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 2 },
  dependencyGlyph: { color: colour.accent, width: 14 },
  dependencyGlyphDone: { color: colour.forestInk },
  dependencyTitleWrap: { flex: 1, minWidth: 0 },
  dependencyTitle: { color: colour.inkSoft },
  dependencyTitleDone: { color: colour.faint, textDecorationLine: 'line-through' },
  addSubtaskRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  addSubtaskText: { color: colour.faint },
  // Owner, device check: the chip stood ~38pt tall beside a 28pt glyph line —
  // `paddingVertical` on top of the remove button's 44pt target (which the
  // -8 margins only shrink to 28). One FIELD_LINE tall, no vertical padding:
  // level with the glyph, and the target keeps its 44pt.
  labelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: FIELD_LINE,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colour.line,
    backgroundColor: colour.surface2,
  },
  // The assignee field: the disc vertically centred beside its own two text
  // rows, "Assigned to" over the name — `labelChip`'s pill, taller for it.
  // Owner, device check: no pill — the avatar and the name on the row, as
  // in the approved mock; the row itself is the target.
  assigneeChip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: FIELD_LINE },
  assigneeName: { color: colour.ink },
  // L6: the real target, not `hitSlop` around a 14px glyph.
  chipRemove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -8, marginHorizontal: -8 },
  // L4: the dependency add picker's own small sheet.
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)' },
  dependencyPicker: {
    position: 'absolute', left: space.lg, right: space.lg, top: '20%', maxHeight: '60%',
    backgroundColor: colour.surface, borderRadius: radius.md, overflow: 'hidden',
  },
  dependencyPickerSearch: {
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colour.line,
    paddingHorizontal: space.lg, paddingVertical: space.md,
  },
  dependencyPickerList: { flexGrow: 0 },
  dependencyPickerRow: { paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colour.line },
  labelChipText: { color: colour.inkSoft },
  // ⚠️ THE BRICK TINT, LIKE `Chip`'s OWN `tone="brick"` (parts.tsx) — the same
  // background/ink pairing the app already uses for a destructive or failed
  // state, not a new colour.
  attachBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    backgroundColor: colour.brickTint,
    borderRadius: radius.md,
    padding: space.md,
    marginBottom: space.md,
  },
  attachBannerBadge: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colour.brickInk,
    marginTop: 1,
  },
  attachBannerBadgeText: { color: colour.paper, fontWeight: '700', fontSize: 13 * textFactor(), lineHeight: 16 * textFactor() },
  attachBannerText: { flex: 1, color: colour.brickInk },
  attachBannerActs: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  attachBannerAction: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  attachBannerActionText: { color: colour.brickInk, fontWeight: '700' },
}));
