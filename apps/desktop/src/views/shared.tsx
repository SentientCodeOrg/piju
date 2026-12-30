import { desktopLocale } from '../screens/workLabels';
import { useEffect, useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTokens } from '@piju/ui/tokens';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';
import { ConfirmDialog } from '@piju/ui/components/app/ConfirmDialog';
import { DeleteTaskDialog } from '@piju/ui/components/app/task/TaskDialogs';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import type { DeletePreview } from '@piju/core/view/drawer';
import { TaskRowContent } from '@piju/ui/components/app/task/TaskRowContent';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { taskRowModel } from './taskRowModel';
import { offerCompleteOpenSubtasks } from './completeToast';
import type { Card } from '@piju/core/view/cards';
import type { DesktopCommand } from '../actions/commands';

/** Portable render contracts. No database, native binding, or transport enters a view. */
export interface TaskRef { tenantId: number; taskId: number; clientToken?: string | null }
export interface ActionChoices {
  people: { id: number; name: string; initials: string }[];
  labels: { id: number; name: string }[];
  boards: { id: number; name: string; sections: { id: number; name: string }[] }[];
}
export interface TaskNavigation {
  locale?: string;
  onOpenTask(task: TaskRef): void;
  /** "Open in focus" (row menus, `web/menu/row.ts`'s `open-focus`) — absent draws no such row. */
  onOpenFocus?(task: TaskRef): void;
}
export interface TaskGestures {
  onCommand?: (command: DesktopCommand) => void | Promise<boolean>;
  /** The same write, unsaid: `null` when held, else the refusal's words — for a web engine that raises its own toast. */
  onQuietCommand?: (command: DesktopCommand, opts?: { onAdmitted?(mintedLocalId: number | null, clientToken: string | null): void }) => Promise<string | null>;
  busy?: boolean;
}
export interface WorkLabels {
  home: string; mine: string; boards: string; search: string; appearance: string; notes: string; plan: string; focus: string; stats: string; habits: string; activity: string; trash: string;
  // ── Activity (A) — `lang/en/app.php`'s own `activity_*` words, reused verbatim.
  activityFilterBoard: string; activityFilterKind: string; activityFilterWindow: string;
  activityAllBoards: string; activityAllKinds: string;
  activityKindDone: string; activityKindSaid: string; activityKindWhen: string; activityKindWho: string; activityKindWhere: string; activityKindNew: string;
  activityWindow(days: number): string;
  activityLastLooked(at: string): string;
  activityOnlyPerson: string; activityOnlyNamed(name: string): string; activityShowEveryone: string;
  activityEmpty(days: number): string; activityEmptyFiltered(days: number): string;
  activitySomeone: string;
  /** `app.activity_more_changes` — a bundle's own "N more changes" line. */
  activityMoreChanges(count: number): string;
  emptyTasks: string; emptyBoards: string; emptySection: string; emptyNotes: string;
  searchLabel: string; searchNotesLabel: string; searchFilesLabel: string; searchWaiting: string; searchNotesWaiting: string; searchFilesWaiting: string;
  searchEmpty: string; searchNotesEmpty: string; searchFilesEmpty: string; searchCapped: string; searchTasks: string; searchFiles: string; searchFilesHint: string;
  back: string; missingTask: string; missingNote: string; noDescription: string; subtasks: string; comments: string;
  noComments: string; somebody: string; pending: string; done: string; open: string; unassigned: string;
  loadHistory: string; loadingHistory: string;
  historyOffline: string; historyMissing: string;
  complete: string; reopen: string; newTitle: string; addTask: string; pin: string; unpin: string; pinned: string;
  taskTitle: string; description: string; saveDetails: string;
  assign: string; labels: string; move: string; noSection: string; deleteTask: string; confirmDelete: string; cancel: string;
  commentPlaceholder: string; sendComment: string; commentFailed: string;
  editComment: string; editCommentPlaceholder: string; saveComment: string; deleteComment: string;
  noteEmpty: string; newNote: string; addNote: string; noteTitle: string; noteBody: string;
  deleteNote: string; noteFailed: string;
  // ⚠️ THE SPANNING `/notes` SCREEN'S OWN VOCABULARY IS NOT HERE — every word
  // `Notes.tsx` draws (the toolbar, the pager, the pane's placeholders) comes
  // from `t()` (`resources/js/lang/{locale}.js`, the `js` group), the same
  // route `t('note_menu')` already took, never an English literal on this
  // object — AGENTS.md's own rule, and this screen's words already exist in
  // `lang/{locale}/app.php` because the web says the same sentences.
  attachFile: string;
  rescheduleBlurb: string; rescheduleAction: string; oldest: string; lastLands: string; todaysPlan: string; waitingOnYou: string; waitingForApproval: string;
  nothingToday: string; orderRecent: string; noPins: string;
  late(count: number): string; moves(count: number): string;
  openTask(title: string): string; openBoard(name: string, workspace: string): string;
  section(name: string): string;
  // ── Home: Customise (hide/restore/reset the sections that can be put away) ──
  yourSpaces: string; customise: string; customiseDone: string; customiseHint: string;
  cardsHeading: string; cardsNone: string; cardsHow: string; hideCard: string;
  resetCards: string; resetCardsHint: string;
  resetConfirmTitle: string; resetConfirmBody: string; resetConfirmGo: string;
  // ── The words other screens still borrow from the old toolbar (Search's
  // filter row, the group headings). The panels' own words are
  // `mineLabels(locale).toolbar`.
  mineSortWhen: string;
  mineFilterPriority: string;
  mineAnyPriority: string; mineAnyLabel: string;
  mineUnassigned: string; mineNoLabel: string;
  // `window_overdue`, `window_next_week`.
  mineQuickOverdue: string; mineQuickWeek: string;
  mineClear: string;
  // ── My tasks' bulk bar — the web's own `bulk_*`/`mark_*`/`select_task`
  // words (`lang/en/app.php`), read here rather than re-invented on screen.
  mineBulkRegion: string;
  mineBulkSelected: string;
  mineBulkSelectAll: string;
  mineBulkSelectNone: string;
  mineBulkMarkComplete: string;
  mineBulkMarkIncomplete: string;
  mineBulkPriority: string;
  mineBulkAssignee: string;
  mineBulkSections: string;
  mineBulkUnsectioned: string;
  mineBulkDelete: string;
  mineBulkClear: string;
  mineSelectTask: string;
  mineBulkDeleteConfirmTitle: string;
  mineBulkDeleteConfirmBody: string;
  mineBulkDeleteConfirmCost: string;
  mineBulkDeleteConfirmGo: string;
  mineBulkDone(count: number): string;
  mineBulkPartial(done: number, missed: number): string;
  mineBulkNone: string;
  // ── The search page's own filter row (`SearchFilters` in `views/Search.tsx`)
  // — dimensions the quick-search modal has no room for. `task_kind`/
  // `files_type_all`/`type_task` are reused rather than invented (M10); the
  // desktop's own Type dimension has no web precedent at all, since `/search`
  // carries no such filter — see that file's own docblock.
  searchFilterType: string; searchFilterAnyType: string; searchFilterTaskKind: string;
  // `app.completion_status`/`app.hide_completed` — a caption and a switch,
  // never one word for both (`SearchScreen::controlDefinitions()`'s own note
  // on why the port used to draw "Completion status / Completion status").
  searchFilterCompletionStatus: string; searchFilterHideCompleted: string;
  // `app.any_due` — the due-window picker's own "any" row; `mineQuickOverdue`/
  // `mineQuickWeek` already carry `window_overdue`/`window_next_week` and are
  // reused for its other two.
  searchFilterAnyDue: string;
  // `app.result_kind_note`/`app.result_kind_file` — the quick-search modal's
  // own row badges (`SearchSlot.tsx`'s `resultKindLabels`), already in the
  // `js` group in every locale on the web (`SearchOverlayHost.tsx`) but
  // reached here the same way every other word in this file is: the English
  // value, copied, for the desktop's one shipped locale.
  searchResultKindNote: string; searchResultKindFile: string;
  // ── My tasks' row menu (⋯ / right-click). `mineRowMenu` through
  // `mineRowTypeApproval` port `lang/en/app.php`'s `row_menu`/`mark_complete`/
  // `mark_incomplete`/`open_task_details`/`convert_to`/`type_*`
  // (`resources/js/web/menu/row.ts`'s `itemsFor()`). The rest of the menu's words (Approve, Follow-up created, duplicate, the confirms, the delete dialog) come
  // from `taskDetailLabels()`, the generated table the phone reads.
  mineRowMenu: string;
  mineRowMarkComplete: string; mineRowMarkIncomplete: string;
  mineRowOpenDetails: string;
  mineRowConvertTo: string; mineRowTypeTask: string; mineRowTypeMilestone: string; mineRowTypeApproval: string;
  // ── The shared My Tasks row's own words — `visibility_only_me`, `on_boards`, `repeat`.
  mineRowOnlyMe: string; mineRowOnBoards(count: number): string; mineRowRepeats: string;
}

export function Heading({ children }: { children: ReactNode }) {
  const styles = useWorkStyles();
  return <Text role="heading" style={styles.heading}>{children}</Text>;
}

export function Button({ children, label, onPress, selected, disabled }: {
  children: ReactNode; label?: string; onPress(): void; selected?: boolean; disabled?: boolean;
}) {
  const styles = useWorkStyles();
  return <Pressable role="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
    accessibilityState={{ selected, disabled }} style={({ hovered, focused }) => [styles.button, hovered && styles.hovered, selected && styles.selected, focused && styles.focused, disabled && { opacity: 0.5 }]}>
    <Text style={styles.text}>{children}</Text>
  </Pressable>;
}

export function Cards({ cards, labels, onOpenTask, onCommand, busy, locale = desktopLocale(), openChildren }: TaskNavigation & TaskGestures & {
  cards: readonly Card[]; labels: WorkLabels; locale?: string;
  /** {@link RowPort.openChildren} — the "still open" toast's read, off this list's own tick. Absent: no toast. */
  openChildren?(card: Card): Promise<number[]>;
}) {
  const styles = useWorkStyles();
  const rowLabels = { ...taskRowLabels(locale), complete: labels.complete, reopen: labels.reopen, pending: labels.pending, done: labels.done, unassigned: labels.unassigned };
  return <View style={styles.taskList}>{cards.map(card => <View key={`${card.tenantId}:${card.id}`} style={styles.taskRow}>
    <TaskRowContent task={taskRowModel(card, rowLabels)} labels={rowLabels} toggleDisabled={busy} icon={glyph => <i className={glyph} aria-hidden="true" />}
      openLabel={labels.openTask(card.title)} onOpen={() => onOpenTask({ tenantId: card.tenantId, taskId: card.id })}
      onToggle={onCommand ? () => {
        const completing = !card.done;
        void Promise.resolve(onCommand({ type: completing ? 'task.complete' : 'task.reopen', tenantId: card.tenantId, taskId: card.id })).then(ok => {
          if (ok !== false && completing) offerCompleteOpenSubtasks(card, openChildren, onCommand, locale);
        });
      } : undefined} />
  </View>)}</View>;
}

/**
 * Thin host: backdrop + Escape. Focus trap stays web ConfirmDialogHost's job.
 *
 * ⚠️ IT LIVES HERE RATHER THAN IN `TaskDetail.tsx` BECAUSE SEVERAL SCREENS
 * CONFIRM. A second copy would be a second Escape handler, a second backdrop
 * and a second answer to "what does confirming look like here".
 */
export function ModalLayer({ labels, onCancel, children, maxWidth = 420 }: { labels: WorkLabels; onCancel(): void; children: ReactNode; maxWidth?: number }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCancel();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onCancel]);
  // ⚠️ ON <body>, ABOVE THE POST-IT LAYER (`postit.css`'s 1010, the last body child):
  // drawn where it is asked for, a page's RNW stacking contexts held it under every post-it.
  //
  // ⚠️ AND `OVERLAY_ATTR` (L3) — without it, the settings modal's own sweep
  // (`Settings.tsx`'s `sweepInert`) marked this portalled root `inert` too: a
  // `<body>` child wearing neither this mark nor `data-piju-confirm`, so a
  // Confirm/Prompt raised from inside a web container Settings hosts (A5) went
  // dead — unclickable, unfocusable, skipped by a screen reader — the moment
  // Settings was open over it.
  return createPortal(<View
    testID="desktop-delete-host"
    dataSet={{ pijuOverlay: '' }}
    // ponytail: StyleSheet refuses position:fixed; plain object for the modal layer.
    style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1015,
      alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15, 23, 42, 0.45)' } as const}
  >
    <Pressable role="button" accessibilityLabel={labels.cancel}
      onPress={onCancel} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const} />
    <View style={{ zIndex: 1, maxWidth, width: '90%' } as const}>{children}</View>
  </View>, document.body);
}

export function DeleteConfirmHost({ labels, busy, title, titleId, body, costs, confirmLabel, icon, danger = true, otherLabel, onOther, onConfirm, onCancel }: {
  labels: WorkLabels; busy: boolean; title: string; titleId: string;
  /** Extra note paragraph and cost lines — absent is the plain confirm this host always drew. */
  body?: string[]; costs?: string[];
  /** Overrides `labels.confirmDelete` — the bulk bar's own "Delete", not "Confirm delete". */
  confirmLabel?: string;
  icon?: ReactNode;
  /** False for a confirm that loses nothing to the bin — the milestone one. */
  danger?: boolean;
  /** A second way to say yes — `ConfirmDialogOptions.other`. */
  otherLabel?: string; onOther?(): void;
  onConfirm(): void; onCancel(): void;
}) {
  return <ModalLayer labels={labels} onCancel={onCancel}>
    <ConfirmDialog
      titleId={titleId}
      title={title}
      body={body ?? []}
      question={null}
      costs={costs ?? []}
      confirmLabel={confirmLabel ?? labels.confirmDelete}
      cancelLabel={labels.cancel}
      icon={icon ?? null}
      danger={danger}
      closeLabel={labels.cancel}
      otherLabel={otherLabel}
      onOther={onOther}
      onConfirm={onConfirm}
      onCancel={onCancel}
      busy={busy}
      testID="desktop-delete-confirm"
    />
  </ModalLayer>;
}

/** `one|many` with `:count` — the web's `tChoice` for the two-form locales. */
export function plural(text: string, count: number): string {
  const forms = text.split('|');
  return (forms[count === 1 ? 0 : forms.length - 1] ?? text).replaceAll(':count', String(count));
}

/**
 * Deleting one task — the web's `DeleteDialogHost.tsx` over core's
 * `deletePreview()`: the bin note, the sub-task question with its two answers
 * only when there is something to ask, and who stays whatever the answer.
 * `onDelete` gets the answer — `'delete'`/`'promote'`, or nothing to send.
 */
export function TaskDeleteHost({ labels, locale = desktopLocale(), preview, busy = false, icon, onDelete, onCancel }: {
  labels: WorkLabels; locale?: string; preview: DeletePreview; busy?: boolean; icon?: ReactNode;
  onDelete(subtasks?: 'delete' | 'promote'): void; onCancel(): void;
}) {
  const words = taskDetailLabels(locale);
  const asked = preview.asked.length;
  const costs = [
    ...(asked > 0 ? [plural(words.deleteKeepNote, asked)] : []),
    ...(preview.subtree.length > 0 ? [plural(words.deleteTakeNote, preview.subtree.length)] : []),
  ];
  return <ModalLayer labels={labels} onCancel={onCancel}>
    <DeleteTaskDialog
      open
      title={words.deleteTitle}
      body={words.deleteBinNote}
      keptNote={preview.kept.length > 0 ? plural(words.deleteKeptNote, preview.kept.length) : undefined}
      note={asked > 0 ? plural(words.deleteQuestion, asked) : undefined}
      costs={costs.length > 0 ? costs : undefined}
      confirmLabel={asked > 0 ? plural(words.deleteTake, asked) : words.deleteGo}
      cancelLabel={words.confirmCancel}
      keepLabel={asked > 0 ? plural(words.deleteKeep, asked) : undefined}
      onKeep={asked > 0 ? () => onDelete('promote') : undefined}
      icon={icon}
      busy={busy}
      onConfirm={() => onDelete(asked > 0 ? 'delete' : undefined)}
      onCancel={onCancel}
      testID="desktop-task-delete"
    />
  </ModalLayer>;
}

export function useWorkStyles() {
  const t = useTokens();
  return useMemo(() => StyleSheet.create({
    stack: { gap: 18 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    heading: { fontFamily: t['font-sans'], fontSize: 22, lineHeight: 30, fontWeight: '600', color: t.ink },
    text: { fontFamily: t['font-sans'], fontSize: 14, lineHeight: 22, color: t.ink },
    meta: { fontFamily: t['font-sans'], fontSize: 12, lineHeight: 19, color: t.muted },
    button: { alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 14, borderWidth: 1, borderColor: t.line, borderRadius: 8, backgroundColor: t.surface },
    hovered: { backgroundColor: t['surface-2'] },
    selected: { backgroundColor: t['accent-tint'], borderColor: t.accent },
    focused: { borderColor: t.accent, borderWidth: 2 },
    card: { padding: 20, gap: 8, borderWidth: 1, borderColor: t.line, borderRadius: 12, backgroundColor: t.surface },
    input: { padding: 12, borderWidth: 1, borderColor: t['line-strong'], borderRadius: 8, fontFamily: t['font-sans'], fontSize: 14, lineHeight: 22, color: t.ink, backgroundColor: t.surface },
    taskList: { gap: 0, borderWidth: 1, borderColor: t.line, borderRadius: 12, overflow: 'hidden', backgroundColor: t.surface },
    taskRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: t.line },
  }), [t]);
}
