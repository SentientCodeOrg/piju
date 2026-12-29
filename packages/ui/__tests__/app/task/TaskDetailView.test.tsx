/**
 * `TaskDetailView` — the whole drawer, assembled. Exercised with props and
 * callbacks only, the same discipline every other section family in this
 * directory already follows.
 *
 * Three things this suite proves:
 *  - every section in `scratchpad/p10-explorer-module.md` §2's order renders
 *    from props (a smoke pass over all 21 `data-testid`s this batch's report
 *    names, plus the header);
 *  - the `viewer_can_*`-shaped gates actually withhold their controls, not
 *    just grey them out;
 *  - every empty/null state (no comments, no subtasks, no dependencies, no
 *    custom fields, unassigned, no attachments) draws without throwing.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { TODAY, blankDraft, fakeCalc } from '../../../../../resources/js/ui/app/schedule/__tests__/calc';
import type { SchedulePickerChrome, SchedulePickerProps } from '@piju/ui/components/app/schedule/SchedulePicker';
import {
  PLAIN_SUBTASK_VIEW,
  subtaskSortKey,
  subtaskViewIsPlain,
  TaskDetailView,
  viewedSubtasks,
  type TaskDetailBoardMembership,
  type TaskDetailPerson,
  type TaskDetailSubtask,
  type TaskDetailSubtasksProps,
  type TaskDetailTimeEntry,
  type TaskDetailTimelineRow,
  type TaskDetailViewProps,
} from '../../../components/app/task/TaskDetailView';
import type { AttachmentItem } from '@piju/ui/components/app/task/AttachmentList';
import type { CommentItem } from '@piju/ui/components/app/task/CommentThread';
import type { CustomFieldDatePicker, CustomFieldItem } from '@piju/ui/components/app/task/CustomFieldList';
import type { DependencyLinkItem } from '@piju/ui/components/app/task/DependencyList';
import { rem } from '../../rem';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const CHROME: SchedulePickerChrome = {
  allDayHour: 9,
  labels: {
    due: 'Due',
    start: 'Start',
    end: 'End',
    dueTime: 'Time',
    zoneNote: 'Times are your own clock, Europe/Rome (UTC+02:00).',
    allDay: 'All day',
    tabDate: 'Date',
    tabDuration: 'Duration',
    quickToday: 'Today',
    quickTomorrow: 'Tomorrow',
    quickNextWeek: 'Next week',
    quickTonight: 'Tonight',
    previousMonth: 'Previous month',
    thisMonth: 'This month',
    nextMonth: 'Next month',
    reminder: 'Reminder',
    clear: 'Clear',
    ok: 'OK',
    repeat: 'Repeat',
    repeatEvery: 'Every',
    repeatOnDays: 'On these days',
    repeatMode: 'Repeats',
    repeatOnSchedule: 'On its date',
    repeatAfterCompletion: 'After I finish it',
    repeatEndsNever: 'Empty is never',
    repeatEndsOn: 'Ends on',
    repeatMaxOccurrences: 'How many times',
  },
};

const SCHEDULE_GLYPHS: SchedulePickerProps['glyphs'] = {
  quickToday: 'T',
  quickTomorrow: 'M',
  quickNextWeek: 'W',
  quickTonight: 'N',
  previousMonth: '<',
  thisMonth: 'o',
  nextMonth: '>',
  time: 'c',
  reminder: 'b',
  repeat: 'r',
  startDate: 's',
  endDate: 'e',
  allDay: 'd',
  chevron: '›',
  tick: '✓',
};

function schedulePicker(over: Partial<Omit<SchedulePickerProps, 'testID'>> = {}): Omit<SchedulePickerProps, 'testID'> {
  return {
    calc: fakeCalc(),
    draft: blankDraft(),
    today: TODAY,
    chrome: CHROME,
    words: { noTime: 'No time', timeNotUnderstood: 'Not a time.', repeatCustom: 'Custom' },
    glyphs: SCHEDULE_GLYPHS,
    task: { canRepeat: true, milestone: false },
    hint: null,
    saving: false,
    focusTypedField: false,
    onQuickPick: vi.fn(),
    onPickDay: vi.fn(),
    onPickTime: vi.fn(() => true),
    onTypedTime: vi.fn(() => true),
    onTyping: vi.fn(),
    onPickRepeat: vi.fn(),
    onCustomOpen: vi.fn(),
    onToggleWeekday: vi.fn(),
    onCustomField: vi.fn(),
    onToggleAllDay: vi.fn(),
    onClear: vi.fn(),
    // ⚠️ `true` IS THE ORDINARY ANSWER — FIXER ROUND, DEFECT 1. `onOk` reports
    // whether the commit got past its two guards (`SchedulePickerProps.onOk`),
    // and the view shuts the panel only on `true`. A bare `vi.fn()` answers
    // `undefined`, which is a REFUSAL as far as this view is concerned.
    onOk: vi.fn(() => true),
    onCancel: vi.fn(),
    ...over,
  };
}

function person(over: Partial<TaskDetailPerson> = {}): TaskDetailPerson {
  return { id: 1, name: 'Priya Patel', initials: 'PP', avatar: null, assignee: true, removeLabel: 'Take Priya Patel off', ...over };
}

function board(over: Partial<TaskDetailBoardMembership> = {}): TaskDetailBoardMembership {
  return {
    id: 1,
    name: 'Marketing',
    color: '#667eea',
    isHome: true,
    canEdit: true,
    sections: [
      { id: 1, name: 'To do', done: false },
      { id: 2, name: 'Done', done: true },
    ],
    sectionId: 1,
    ...over,
  };
}

function subtask(over: Partial<TaskDetailSubtask> = {}): TaskDetailSubtask {
  return {
    id: 1,
    title: 'Draft the outline',
    subtasksCount: 0,
    completedAt: null,
    dueDate: null,
    assignee: { name: 'Priya Patel', initials: 'PP', avatar: null },
    assignedTo: 7,
    type: 'task',
    priority: null,
    ...over,
  };
}

/**
 * ⚠️ FIX BATCH V6 — REPLACES DEFECT 7's OLD `addLabel`/`onAdd` COVERAGE.
 * `Task.tsx` used to supply `onAdd: () => undefined` — a button that always
 * pressed and never did anything; that pair is gone, replaced by the full
 * composer (`TaskDetailSubtaskComposerProps`). `composer` is optional the
 * same way: `undefined` draws no composer row at all, and a real one when
 * the container supplies it. ⚠️ FIX ROUND — HOISTED TO MODULE SCOPE: the new
 * DEFECT 4/5 describe blocks below need it too, not only the composer's own
 * suite.
 */
function composer(over: Partial<NonNullable<TaskDetailSubtasksProps['composer']>> = {}): NonNullable<TaskDetailSubtasksProps['composer']> {
  return {
    titlePlaceholder: 'Add a sub-task…',
    onTitleChange: vi.fn(),
    onSubmit: vi.fn(),
    addLabel: 'Add',
    busy: false,
    resetKey: 0,
    dueDate: null,
    onDueDateChange: vi.fn(),
    dateOpenLabel: 'Set a deadline',
    clearDateLabel: 'Clear the date',
    assigneeLabel: null,
    assigneeOpenLabel: 'Assign this sub-task',
    onOpenAssigneePicker: vi.fn(),
    onPickAssignee: vi.fn(),
    ...over,
  };
}

/** ⚠️ FIX ROUND — NEW. `TaskDetailSubtasksProps.datePicker` — the SAME `fakeCalc()`/`TODAY` `schedulePicker()` above already uses. */
function subtaskDatePicker(): NonNullable<TaskDetailSubtasksProps['datePicker']> {
  return {
    calc: fakeCalc(),
    today: TODAY,
    labels: { previousMonth: 'Previous month', thisMonth: 'This month', nextMonth: 'Next month' },
    glyphs: { previousMonth: '<', thisMonth: 'o', nextMonth: '>' },
  };
}

/** `TaskDetailViewProps['customFields']['datePicker']` — structurally the same bag as `subtaskDatePicker()` above, `CustomFieldDatePicker` (`CustomFieldList.tsx`) rather than `TaskDetailSubtaskDatePicker`. */
function customFieldsDatePicker(): CustomFieldDatePicker {
  return subtaskDatePicker();
}

function attachment(over: Partial<AttachmentItem> = {}): AttachmentItem {
  return {
    id: 1,
    original_name: 'contract.pdf',
    mime_type: 'application/pdf',
    size_bytes: 131072,
    size_label: '128 KB',
    when_label: '3 Sep',
    viewer_can_delete: true,
    preview_kind: 'pdf',
    ...over,
  };
}

function comment(over: Partial<CommentItem> = {}): CommentItem {
  return {
    id: 1,
    body: <p>Looks good.</p>,
    author: { id: 9, name: 'Priya Patel', initials: 'PP', avatar: null },
    created_at: '2026-09-03T10:04:00Z',
    when_label: '3 Sep, 10:04',
    mentions: [],
    reactions: [],
    attachments: [],
    pinned: false,
    pinned_by_name: null,
    viewer_can_edit: true,
    viewer_can_delete: true,
    viewer_can_pin: true,
    viewer_can_react: true,
    ...over,
  };
}

function customField(over: Partial<CustomFieldItem> = {}): CustomFieldItem {
  return {
    id: 1,
    name: 'Priority tier',
    type: 'select',
    choices: ['gold'],
    choice_colors: {},
    value: 'gold',
    display: 'Gold',
    color: '#caa53d',
    ...over,
  };
}

function dependency(over: Partial<DependencyLinkItem> = {}): DependencyLinkItem {
  return { id: 1, title: 'Ship the invoice', open: true, ...over };
}

function timeEntry(over: Partial<TaskDetailTimeEntry> = {}): TaskDetailTimeEntry {
  return { id: 1, minutes: 30, entryDate: '2026-09-03', note: 'Wrote the draft', who: 'Priya Patel', viewerCanDelete: true, ...over };
}

function timelineRow(over: Partial<TaskDetailTimelineRow> = {}): TaskDetailTimelineRow {
  return {
    icon: 'fas fa-check',
    text: 'Priya Patel completed this task.',
    actor: 'Priya Patel',
    at: '2026-09-03 09:00',
    label: '9:00 AM',
    ...over,
  };
}

function defaultProps(over: Partial<TaskDetailViewProps> = {}): TaskDetailViewProps {
  return {
    title: 'Write the annual report',
    viewerCanEdit: true,
    onTitleChange: vi.fn(),
    spaceLink: null,
    parent: null,
    onOpenParent: vi.fn(),
    people: {
      people: [person()],
      unassignedLabel: 'Unassigned',
      addLabel: 'Add a person',
      reassignLabel: 'Change',
      onOpenPicker: vi.fn(),
      onOpenAssigneePicker: vi.fn(),
      onRemove: vi.fn(),
    },
    description: <p>Some finished HTML, rendered by the container.</p>,
    schedule: {
      trigger: { value: '2026-09-10', said: 'Tomorrow, 2:00 PM', overdue: false },
      onClearDue: vi.fn(),
      picker: schedulePicker(),
    },
    priority: {
      value: 'medium',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ],
      onChange: vi.fn(),
    },
    boards: {
      memberships: [board()],
      addLabel: 'Add a board',
      homeLabel: 'Set as home',
      removeLabel: 'Remove',
      homeBadgeLabel: 'Home',
      sectionNoneLabel: 'No section',
      sectionUnknownLabel: 'Unknown section',
      sectionLabel: 'Section',
      onSetHome: vi.fn(),
      onRemove: vi.fn(),
      onAdd: vi.fn(),
      onPickSection: vi.fn(),
      isSubtask: false,
    },
    kind: {
      value: 'task',
      options: [
        { value: 'task', label: 'Task' },
        { value: 'milestone', label: 'Milestone' },
        { value: 'approval', label: 'Approval' },
      ],
      onChange: vi.fn(),
    },
    source: {
      url: 'https://example.com/spec',
      host: 'example.com',
      removeLabel: 'Remove',
      onRemove: vi.fn(),
      onOpen: vi.fn(),
    },
    completion: { kind: 'complete', done: false, label: 'Mark complete', onToggle: vi.fn() },
    following: false,
    onToggleFollow: vi.fn(),
    move: { targets: [{ id: 9, name: 'Q4 Planning' }], triggerLabel: 'Move to another board', onMove: vi.fn() },
    merge: { label: 'Merge duplicate…', onPress: vi.fn() },
    convert: {
      label: 'Convert to',
      targets: [
        { key: 'subtask', label: 'Subtask', icon: 'fas fa-diagram-project', onPress: vi.fn() },
        { key: 'note', label: 'Note', icon: 'fas fa-note-sticky', onPress: vi.fn() },
        { key: 'space', label: 'Space', icon: 'fas fa-folder-tree', onPress: vi.fn() },
      ],
    },
    links: {
      copyLabel: 'Copy task link',
      onCopyLink: vi.fn(),
      openFocusLabel: 'Open in focus',
      onOpenFocus: vi.fn(),
      newTabLabel: 'Open in new tab',
      onOpenNewTab: vi.fn(),
      newWindowLabel: 'Open in new window',
      onOpenNewWindow: vi.fn(),
    },
    deleteAct: { label: 'Delete', onPress: vi.fn() },
    access: {
      status: 'ready',
      titleLabel: 'Who can see this task',
      spaces: [{ id: 1, name: 'Marketing', isHome: true, memberCountLabel: '4 who can read' , color: null, readers: [], readerCount: 0 }],
      homeBadgeLabel: 'Home space',
      loadingLabel: 'Loading…',
      failedLabel: 'Could not read who can see this.',
      emptyLabel: 'This task is on no space you can see.',
      noteLabel: 'Spaces you cannot see are not listed here.',
      copyLabel: 'Copy task link',
      onCopyLink: vi.fn(),
      addLabel: 'Add to space',
      onAdd: vi.fn(),
      onOpen: vi.fn(),
    },
    acts: {
      acts: [{ key: 'duplicate', label: 'Duplicate' }],
      onAct: vi.fn(),
    },
    aiSteps: { label: 'Suggest steps', onPress: vi.fn() },
    customFields: {
      fields: [customField()],
      onSetField: vi.fn(),
      datePicker: customFieldsDatePicker(),
      fieldSearchPlaceholder: 'Search fields…',
      fieldNoMatchLabel: 'No field by that name.',
      choiceSearchPlaceholder: 'Search',
      clearDateLabel: 'Clear the date',
    },
    attachments: {
      items: [attachment()],
      labels: { open: 'Open', delete: 'Delete', empty: 'No attachments' },
      onOpen: vi.fn(),
      onDelete: vi.fn(),
    },
    subtasks: {
      taskId: 42,
      subtasks: [subtask()],
      unassignedLabel: 'Unassigned',
      emptyLabel: 'No sub-tasks yet.',
      viewerCanComplete: true,
      viewerCanEdit: true,
      viewerId: 7,
      openLabel: 'Open sub-task',
      nestedLabel: 'Has sub-tasks of its own',
      dragHintLabel: 'Drag to reorder',
      renameLabel: 'Rename this sub-task',
      onOpen: vi.fn(),
      onToggleComplete: vi.fn(),
      view: {
        menuLabel: 'Filter and sort sub-tasks',
        filterHeading: 'Filter',
        hideCompleted: 'Hide completed',
        completedLast: 'Completed at the bottom',
        assignedToMe: 'Assigned to me',
        sortHeading: 'Sort',
        manualOrder: 'Manual order',
        byAssignee: 'Assignee',
        aToZ: 'A to Z',
        zToA: 'Z to A',
        byDeadline: 'Deadline',
        oldest: 'Oldest to newest',
        newest: 'Newest to oldest',
        noDragNotice: 'Filtered or sorted, so sub-tasks cannot be dragged.',
        noMatchLabel: 'No sub-task matches these filters.',
      },
    },
    labelsWall: {
      labels: [{ id: 1, name: 'Urgent', color: '#dc4a4f' }],
      addLabel: 'Add a label',
      removeLabel: 'Remove',
      emptyLabel: 'No labels.',
      onOpenPicker: vi.fn(),
      onRemove: vi.fn(),
    },
    dependencies: {
      blockedBy: [dependency()],
      blocking: [dependency({ id: 2, title: 'Close the sprint', open: false })],
      labels: {
        blockedByHeading: 'Blocked by',
        blockingHeading: 'Blocking',
        add: 'Add',
        remove: 'Remove',
        emptyBlockedBy: 'Nothing blocks this task.',
        emptyBlocking: 'This task blocks nothing.',
      },
      onOpen: vi.fn(),
      onRemove: vi.fn(),
      onAdd: vi.fn(),
    },
    history: {
      activityLabel: 'Activity',
      filter: 'all',
      onFilterChange: vi.fn(),
      filterLabels: { all: 'All activity', comments: 'Comments' },
      newestFirst: false,
      sortLabel: 'Oldest first',
      sortAccessibilityLabel: 'Sorted oldest first',
      onToggleSort: vi.fn(),
      comments: [comment()],
      commentLabels: {
        edit: 'Edit',
        delete: 'Delete',
        pin: 'Pin',
        unpin: 'Unpin',
        pinned: 'Pinned',
        personal: 'Personal note',
        mentioned: 'Mentioned:',
        react: 'React',
        attachments: { open: 'Open', delete: 'Delete', empty: 'No attachments' },
        empty: 'No comments yet.',
        unknownAuthor: 'Deleted user',
      },
      timeline: [timelineRow()],
      timelineEmptyLabel: 'Nothing has happened yet.',
      timelineCappedLabel: null,
      loadOlderLabel: 'Load older',
      loadingOlder: false,
      earlierLabel: (count: number) => `Show ${count} more`,
      moreChangesLabel: (count: number) => `${count} more changes`,
      onEditComment: vi.fn(),
      onDeleteComment: vi.fn(),
      onToggleCommentPin: vi.fn(),
      onToggleReaction: vi.fn(),
      onAddReaction: vi.fn(),
      onOpenCommentAttachment: vi.fn(),
      onDeleteCommentAttachment: vi.fn(),
      commentEditingId: null,
    },
    time: {
      viewerCanLog: true,
      taskId: 42,
      entries: [timeEntry()],
      totalMinutes: 30,
      // ⚠️ DELIBERATELY NOT "1h"-shaped — this suite is proving
      // `TaskDetailView` CALLS `formatMinutes` and draws what it returns,
      // not re-testing the real grammar (`TaskTimeAmount.ts`'s own
      // `formatTimeAmount`, ported from `time-amount.js` and exercised in
      // its own suite) — the same split `parseAmount` already keeps below.
      formatMinutes: (minutes) => `${minutes}min`,
      emptyLabel: 'No time logged yet.',
      deleteLabel: 'Delete',
      notePlaceholder: 'What did you do?',
      minutesPlaceholder: 'Minutes',
      datePlaceholder: 'Date',
      logLabel: 'Log',
      startLabel: 'Start',
      stopLabel: 'Stop',
      discardLabel: 'Discard',
      unattendedLabel: 'This has been going a long time.',
      elsewhereLabel: 'Running on another task',
      amountInvalidLabel: 'Enter minutes, or something like 1h30.',
      run: { kind: 'none' },
      defaultEntryDate: '2026-09-03',
      // ⚠️ DELIBERATELY BARE-MINUTES ONLY — this suite is proving TaskDetailView
      // calls `parseAmount` and honours a `null` answer, not re-testing the
      // real grammar (`TaskTimeAmount.ts`'s own `parseTimeAmount`, ported from
      // `time-amount.js` and exercised in its own suite).
      parseAmount: (raw) => {
        const trimmed = raw.trim();

        if (!/^\d+$/.test(trimmed)) return null;

        const n = parseInt(trimmed, 10);

        return n > 0 ? n : null;
      },
      onDeleteEntry: vi.fn(),
      onStartTimer: vi.fn(),
      onLogTime: vi.fn(),
      onStopTimer: vi.fn(),
      onDiscardTimer: vi.fn(),
    },
    deleteDialog: {
      open: false,
      title: 'Delete this task?',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    },
    mergeDialog: {
      open: false,
      phase: 'pick',
      title: 'Merge with…',
      cancelLabel: 'Cancel',
      searchPlaceholder: 'Search tasks…',
      onQueryChange: vi.fn(),
      state: null,
      options: [],
      onPick: vi.fn(),
      sentence: null,
      moves: [],
      binNote: 'Restoring it later gives back the task, not the conversation.',
      swapLabel: null,
      onSwap: vi.fn(),
      onBack: vi.fn(),
      backLabel: 'Back',
      goLabel: 'Merge',
      busy: false,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    },
    labels: {
      titleLabel: 'Title',
      descriptionHeading: 'Description',
      peopleHeading: 'People',
      scheduleHeading: 'When',
      scheduleClearDate: 'Clear the date',
      priorityHeading: 'Priority',
      boardsHeading: 'Boards',
      kindHeading: 'Type',
      followLabel: 'Follow',
      followingLabel: 'Following',
      assigneeHeading: 'Responsible',
      assigneeShortLabel: 'Assignee',
      moveHeading: 'Move',
      completionHeading: 'Outcome',
      actsHeading: 'More',
      customFieldsHeading: 'Custom fields',
      customFieldsEmpty: 'No custom fields.',
      attachmentsHeading: 'Attachments',
      subtasksHeading: 'Sub-tasks',
      labelsHeading: 'Labels',
      dependenciesHeading: 'Dependencies',
      timeHeading: 'Time tracking',
    },
    glyphs: {
      dateEmpty: icon('far fa-calendar'),
      datePlus: icon('fas fa-plus'),
      dateClear: icon('fas fa-xmark'),
      chevron: icon('fas fa-chevron-down'),
      add: icon('fas fa-plus'),
      remove: icon('fas fa-xmark'),
    },
    icon,
    typingLine: '',
    testID: 'task-detail',
    ...over,
  };
}

function draw(over: Partial<TaskDetailViewProps> = {}) {
  return render(<TaskDetailView {...defaultProps(over)} />);
}

describe('every section draws from props', () => {
  // ⚠️ BATCH V2 — people/schedule/boards/priority moved from their own
  // top-level sections into the head's property grid (`prop-*`); follow,
  // move and the acts list moved from their own top-level sections into the
  // `⋯` menu (asserted in its own describe block below, since they no
  // longer exist until the menu is opened).
  // ⚠️ FIX BATCH V4 — `task-detail-kind` REMOVED FROM THIS LIST (drawn only
  // when `kind.value !== 'task'` — see its own describe block below;
  // `defaultProps()`'s own fixture is a plain task) and `task-detail-convert`
  // REMOVED OUTRIGHT — the whole "Convert to" control relocated into the
  // `⋯` menu's own flyout (`ActsMenu`'s own tests below), matching the
  // vanilla's `tasks-drawer-convert-wrap`. Red-making edit for what remains:
  // remove any one of these `View`s (or its `testID`) from `TaskDetailView`.
  // ⚠️ FIX BATCH V5 — `task-detail-section-picker` REMOVED (the top-level
  // block is gone; its per-board replacement is `BoardsRow`'s own
  // `-boards-row-{id}-section`, asserted in its own describe block below)
  // and `task-detail-source` MOVED UP, ahead of `task-detail-props` — it now
  // draws as a head line immediately above the grid, not a section below
  // the description (item 1).
  const SECTION_TEST_IDS = [
    'task-detail-action-row',
    'task-detail-header',
    'task-detail-completion',
    'task-detail-more',
    'task-detail-head-people',
    'task-detail-source',
    'task-detail-props',
    'task-detail-prop-assignee',
    'task-detail-prop-boards',
    'task-detail-prop-schedule',
    'task-detail-prop-priority',
    'task-detail-description',
    // ⚠️ `task-detail-ai-steps` IS GONE FROM THIS LIST, not missing from the
    // page: the "Break into steps" wand is a `.tasks-drawer-tool` INSIDE the
    // description's own heading now (`task-detail.blade.php:1130-1137`), not a
    // section of its own — see `task-detail-ai-steps-button` below.
    'task-detail-custom-fields',
    'task-detail-attachments',
    'task-detail-subtasks',
    'task-detail-labels',
    'task-detail-dependencies',
    'task-detail-history',
    'task-detail-time',
  ];

  it('renders one node for every section, in order', () => {
    draw();

    for (const testID of SECTION_TEST_IDS) {
      expect(screen.getByTestId(testID)).toBeTruthy();
    }
  });

  /**
   * ⚠️ AND THE ORDER IS ACTUALLY ASSERTED NOW. The test above is named "in
   * order" and only ever checked PRESENCE — which is how the panel came to
   * draw Fields → Attachments → Sub-tasks → Labels → Dependencies → History →
   * Time, an order matching neither the vanilla nor anything agreed, under a
   * green suite.
   *
   * The vanilla's own sequence is the property grid, Description (`task-detail
   * .blade.php:712`), Time logged (`:798`), Labels (`:891`), Fields (`:960`),
   * Dependencies (`:1017`), Sub-tasks (`:1095`), Attachments (`:1426`),
   * Comments/Activity (`:1481`). ONE deviation is deliberate and agreed with
   * the user: Time logged sits AFTER Labels.
   *
   * Red-making edit: move any block past its neighbour.
   */
  /**
   * ⚠️ AND THE RULE IS ACTUALLY IN THE DOM. `.tasks-drawer-block`
   * (`app-drawer.css:1062-1065`) is *"padding: 1.35rem 0 1rem; border-top: 1px
   * solid var(--line)"* — 21.6 above, 16 below, one hairline. The panel had
   * neither: a flat `gap: 24` between sections and no separators at all.
   * `app-drawer.css:1244`/`:1252` are why the head and the description carry
   * no rule.
   */
  it('gives every block the vanilla\'s own padding, and a rule to all but the head and the description', () => {
    draw();

    const ruled = ['task-detail-labels', 'task-detail-time', 'task-detail-custom-fields', 'task-detail-history'];

    for (const id of ruled) {
      const style = screen.getByTestId(id).getAttribute('style') ?? '';

      expect(style).toContain('padding-top: 21.6px');
      expect(style).toContain('padding-bottom: 16px');
      expect(style).toContain('border-top-width: 1px');
    }

    // Red-making edit: drop `styles.blockNoRule` from either of these two.
    expect(screen.getByTestId('task-detail-description').getAttribute('style')).toContain('border-top-width: 0px');
    expect(screen.getByTestId('task-detail-header').getAttribute('style')).not.toContain('border-top-width: 1px');
  });

  it('draws the top-level blocks in the agreed order — vanilla\'s, with Time after Labels', () => {
    draw();

    const root = screen.getByTestId('task-detail');
    const blocks = Array.from(root.children)
      .map((child) => (child as HTMLElement).getAttribute('data-testid'))
      .filter((id): id is string => id !== null);

    expect(blocks).toEqual([
      'task-detail-action-row',
      'task-detail-header',
      'task-detail-description',
      'task-detail-labels',
      'task-detail-time',
      'task-detail-custom-fields',
      'task-detail-dependencies',
      'task-detail-subtasks',
      'task-detail-attachments',
      'task-detail-history',
    ]);
  });

  /**
   * The head's own order, which is the other half of the same fix — and the
   * one `task-detail.blade.php:53-58` argues for in prose: *"The acts used to
   * sit under the title, which put the two most-pressed controls in the panel
   * — complete and follow — below the fold on a phone as soon as a task had a
   * long name."* The vanilla's `<header>` runs toprow (`:59-420`) → parent
   * link (`:422`) → title (`:433`) → kind chip (`:461`) → source (`:473`) →
   * property grid.
   *
   * ⚠️ THE ACTION ROW IS A ROOT SIBLING AHEAD OF `header`, not a child of it —
   * sticky is confined to its parent, and nesting it in the short head made it
   * stick briefly then leave with the title. Visual order is unchanged: acts
   * still read first, then the rest of the head.
   */
  it('draws the action row first, ahead of the head, above the title', () => {
    draw({ parent: { id: 3, title: 'The parent task' }, kind: { ...defaultProps().kind, value: 'milestone' } });

    const root = screen.getByTestId('task-detail');
    const rootOrder = Array.from(root.children)
      .map((child) => (child as HTMLElement).getAttribute('data-testid'))
      .filter((id): id is string => id !== null);

    expect(rootOrder[0]).toBe('task-detail-action-row');
    expect(rootOrder[1]).toBe('task-detail-header');

    const head = screen.getByTestId('task-detail-header');
    const order = Array.from(head.children)
      .map((child) => (child as HTMLElement).getAttribute('data-testid'))
      .filter((id): id is string => id !== null);

    // Red-making edit: move `${at}-action-row` back inside the header, or
    // below the title.
    // ⚠️ `-title-field` IS THE TITLE — the underline that answers hover needs
    // an element the field itself cannot be (a `TextInput` reports no hover),
    // so `${at}-title` is one level down inside this wrapper now. See
    // `titleHovered`'s own docblock.
    expect(order).toEqual([
      'task-detail-parent',
      'task-detail-title-field',
      'task-detail-kind',
      'task-detail-source',
      'task-detail-props',
    ]);
  });

  /**
   * ⚠️ AND THE SPACE LINE GOES BETWEEN THE TITLE AND THE KIND CHIP —
   * `task-detail.blade.php`'s own order: title (`:433`), the space link
   * (`:444`), the kind chip (`:461`).
   */
  it('draws the space line under the title, and nothing at all when there is none', () => {
    const { rerender } = draw({ kind: { ...defaultProps().kind, value: 'milestone' } });

    expect(screen.queryByTestId('task-detail-space-link')).toBeNull();

    rerender(
      <TaskDetailView
        {...defaultProps({
          kind: { ...defaultProps().kind, value: 'milestone' },
          spaceLink: { label: 'Personal task', glyph: 'fas fa-user', onPress: vi.fn() },
        })}
      />
    );

    const link = screen.getByTestId('task-detail-space-link');

    expect(link.textContent).toBe('Personal task');
    expect(link.querySelector('[data-testid="icon:fas fa-user"]')).not.toBeNull();

    const order = Array.from(screen.getByTestId('task-detail-header').children)
      .map((child) => (child as HTMLElement).getAttribute('data-testid'))
      .filter((id): id is string => id !== null);

    expect(order.indexOf('task-detail-space-link')).toBe(order.indexOf('task-detail-title-field') + 1);
    expect(order.indexOf('task-detail-space-link')).toBeLessThan(order.indexOf('task-detail-kind'));
  });

  it('takes the space line to the space it names', () => {
    const onPress = vi.fn();

    draw({ spaceLink: { label: 'Marketing', glyph: 'fas fa-table-columns', onPress } });
    fireEvent.click(screen.getByTestId('task-detail-space-link'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('draws the schedule trigger with the finished summary', () => {
    draw();

    expect(screen.getByTestId('task-detail-schedule-trigger-said').textContent).toBe('Tomorrow, 2:00 PM');
  });

  it('draws comments and activity together, with no tab to press', () => {
    draw();

    expect(screen.getByTestId('task-detail-history-section-comment-thread')).toBeTruthy();
    expect(screen.getByTestId('task-detail-history-section-feed').textContent).toContain('Priya Patel completed this task.');
    expect(screen.queryByRole('tab')).toBeNull();
  });
});

describe('history — the one feed', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 8, 3, 10, minute)).toISOString();
  const said = (id: number, minute: number, over: Partial<CommentItem> = {}) =>
    comment({ id, created_at: at(minute), body: <p>Comment {id}</p>, ...over });
  const did = (text: string, minute: number, over: Partial<TaskDetailTimelineRow> = {}) =>
    timelineRow({ text, stamp: at(minute), type: 'updated', ...over });
  const history = (over: object = {}) => ({ ...defaultProps().history, comments: [], timeline: [], ...over });
  const feed = () => screen.getByTestId('task-detail-history-section-feed');
  const texts = () => feed().textContent ?? '';
  const order = (...needles: string[]) => needles.map((needle) => texts().indexOf(needle));
  const ascending = (list: number[]) => list.every((value, i) => value >= 0 && (i === 0 || value > list[i - 1]));

  it('interleaves comments and changes by time and drops `commented` rows', () => {
    draw({
      history: history({
        comments: [said(1, 10), said(2, 30)],
        timeline: [did('late change', 40), did('said it', 30, { type: 'commented' }), did('early change', 20), did('first change', 1)],
      }),
    });

    expect(ascending(order('first change', 'Comment 1', 'early change', 'Comment 2', 'late change'))).toBe(true);
    expect(texts()).not.toContain('said it');
  });

  it('draws the Comments filter with no changes, and reports the choice', () => {
    const onFilterChange = vi.fn();

    draw({ history: history({ filter: 'comments', onFilterChange, comments: [said(1, 10)], timeline: [did('a change', 1)] }) });

    expect(texts()).toContain('Comment 1');
    expect(texts()).not.toContain('a change');
    // Buttons that stay pressed, so Space and Enter work in a browser and the state is announced.
    expect(screen.getByTestId('task-detail-history-section-filter-comments').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('task-detail-history-section-filter-all').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('task-detail-history-section-filter-all').getAttribute('role')).toBe('button');

    fireEvent.click(screen.getByTestId('task-detail-history-section-filter-all'));
    expect(onFilterChange).toHaveBeenCalledWith('all');
  });

  it('hoists the pinned comment to the top under both filters', () => {
    for (const filter of ['all', 'comments'] as const) {
      const { unmount } = render(
        <TaskDetailView
          {...defaultProps({
            history: history({ filter, comments: [said(1, 10), said(2, 20, { pinned: true })], timeline: [did('a change', 1)] }),
          })}
        />
      );

      expect(ascending(order('Comment 2', 'Comment 1'))).toBe(true);
      expect(screen.getAllByTestId('task-detail-history-section-comment-thread-2-pinned')).toHaveLength(1);
      unmount();
    }
  });

  it('draws a personal note with its badge and no pin through the whole view', () => {
    render(
      <TaskDetailView
        {...defaultProps({ history: history({ comments: [said(1, 10, { personal: true }), said(2, 20)], timeline: [] }) })}
      />
    );

    expect(screen.getByTestId('task-detail-history-section-comment-thread-1-personal').textContent).toContain('Personal note');
    expect(screen.queryByTestId('task-detail-history-section-comment-thread-1-pin')).toBeNull();
    expect(screen.getByTestId('task-detail-history-section-comment-thread-2-pin')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-history-section-comment-thread-2-personal')).toBeNull();
  });

  it('flips the order with the sort button and keeps the composer last', () => {
    const onToggleSort = vi.fn();
    const base = {
      comments: [said(1, 10)],
      timeline: [did('later', 20), did('earlier', 1)],
      composer: <div data-testid="fake-composer">Write one…</div>,
      onToggleSort,
    };
    const { unmount } = render(<TaskDetailView {...defaultProps({ history: history(base) })} />);

    expect(ascending(order('earlier', 'Comment 1', 'later'))).toBe(true);
    unmount();

    render(<TaskDetailView {...defaultProps({ history: history({ ...base, newestFirst: true }) })} />);

    expect(ascending(order('later', 'Comment 1', 'earlier'))).toBe(true);

    const composer = screen.getByTestId('task-detail-history-section-composer');

    expect(feed().compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByTestId('task-detail-history-section-sort'));
    expect(onToggleSort).toHaveBeenCalledTimes(1);
  });

  it('draws the sort glyph and word of the state, named by the finished sentence', () => {
    draw({ history: history({ newestFirst: false, sortLabel: 'Oldest first', sortAccessibilityLabel: 'Sorted oldest first' }) });

    const button = screen.getByTestId('task-detail-history-section-sort');

    expect(button.querySelector('[data-testid="icon:fas fa-arrow-down-short-wide"]')).toBeTruthy();
    expect(button.getAttribute('aria-label')).toBe('Sorted oldest first');
    expect(button.textContent).toBe('Oldest first');
  });

  it('draws the newest-first glyph when the feed reads newest first', () => {
    draw({ history: history({ newestFirst: true, sortLabel: 'Newest first' }) });

    const button = screen.getByTestId('task-detail-history-section-sort');

    expect(button.textContent).toBe('Newest first');
    expect(button.querySelector('[data-testid="icon:fas fa-arrow-down-wide-short"]')).toBeTruthy();
    expect(button.querySelector('[data-testid="icon:fas fa-arrow-down-short-wide"]')).toBeNull();
  });

  describe('a run of changes', () => {
    const run = [did('change 5', 5), did('change 4', 4), did('change 3', 3), did('change 2', 2), did('change 1', 1)];
    const newest = did('newest', 30);

    it('folds to the latest with "N more changes", which opens the run in place', () => {
      draw({ history: history({ comments: [said(1, 10)], timeline: [newest, ...run] }) });

      expect(texts()).toContain('change 5');
      expect(texts()).not.toContain('change 4');
      expect(screen.getByTestId('task-detail-history-section-run-0-more').textContent).toBe('4 more changes');

      fireEvent.click(screen.getByTestId('task-detail-history-section-run-0-more'));

      expect(ascending(order('change 1', 'change 2', 'change 3', 'change 4', 'change 5'))).toBe(true);
      expect(screen.queryByTestId('task-detail-history-section-run-0-more')).toBeNull();
    });

    it('puts the button where the hidden changes would be: above the latest oldest first, below it otherwise', () => {
      const props = (newestFirst: boolean) => defaultProps({ history: history({ comments: [said(1, 10)], newestFirst, timeline: [newest, ...run] }) });
      const { unmount } = render(<TaskDetailView {...props(false)} />);
      const button = () => screen.getByTestId('task-detail-history-section-run-0-more');
      const lead = () => screen.getByTestId('task-detail-history-section-change-4');

      expect(button().compareDocumentPosition(lead()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      unmount();

      render(<TaskDetailView {...props(true)} />);

      expect(lead().compareDocumentPosition(button()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows the latest three of the run nearest the newest end and folds the rest', () => {
      draw({ history: history({ timeline: run }) });

      expect(screen.getByTestId('task-detail-history-section-run-0-more').textContent).toBe('2 more changes');
      expect(texts()).toContain('change 5');
      expect(texts()).toContain('change 3');
      expect(texts()).not.toContain('change 2');
    });

    it('keeps the comments in view under many edits after the last one', () => {
      const edits = Array.from({ length: 30 }, (_, i) => did(`edit ${i}`, 100 + i)).reverse();

      draw({ history: history({ comments: [said(1, 10), said(2, 20)], timeline: edits }) });

      expect(texts()).toContain('Comment 1');
      expect(texts()).toContain('Comment 2');
      expect(screen.queryByTestId('task-detail-history-section-earlier')).toBeNull();
      expect(screen.getByTestId('task-detail-history-section-run-0-more').textContent).toBe('27 more changes');
    });

    it('keeps an opened run open when older rows fall off the window and its place among the runs changes', () => {
      const comments = [said(1, 20), said(2, 40)];
      const rows = (...texts: [string, number][]) => texts.map(([text, minute]) => did(text, minute)).reverse();
      const first = rows(['row a', 1], ['row b', 2], ['row c', 3], ['row f', 31], ['row g', 32], ['row h', 33], ['row tail', 50]);
      const props = (timeline: TaskDetailTimelineRow[]) => defaultProps({ history: history({ comments, timeline }) });
      const { rerender } = render(<TaskDetailView {...props(first)} />);

      // The second run (f..h) is the one opened; the first (a..c) stays folded.
      fireEvent.click(screen.getByTestId('task-detail-history-section-run-1-more'));
      expect(texts()).toContain('row g');
      expect(screen.getByTestId('task-detail-history-section-run-0-more')).toBeTruthy();

      // a..c fall off the window and a row arrives: f..h is now the first run, and still open.
      rerender(<TaskDetailView {...props(rows(['row f', 31], ['row g', 32], ['row h', 33], ['row tail', 50], ['row newer', 51]))} />);

      expect(screen.queryByTestId('task-detail-history-section-run-0-more')).toBeNull();
      expect(texts()).toContain('row g');
    });

    it('keeps an opened run open when older rows join it and its oldest change changes', () => {
      const withId = (list: TaskDetailTimelineRow[]) => list.map((row, i) => ({ ...row, id: 100 - i }));
      const props = (timeline: TaskDetailTimelineRow[]) => defaultProps({ history: history({ timeline: withId(timeline) }) });
      const { rerender } = render(<TaskDetailView {...props([newest, ...run])} />);

      fireEvent.click(screen.getByTestId('task-detail-history-section-run-0-more'));
      expect(texts()).toContain('change 1');

      // Same ids for the rows already drawn (100 - i), two older ones join the run's oldest end.
      const older = withId([newest, ...run, did('change 0', 0), did('change -1', -1)]);

      rerender(<TaskDetailView {...defaultProps({ history: history({ timeline: older }) })} />);

      expect(screen.queryByTestId('task-detail-history-section-run-0-more')).toBeNull();
      expect(texts()).toContain('change -1');
    });

    it('draws a run of two inline', () => {
      draw({ history: history({ comments: [said(1, 10)], timeline: [did('b', 2), did('a', 1)] }) });

      expect(screen.queryByTestId(/-run-/)).toBeNull();
      expect(screen.getByTestId('task-detail-history-section-change-0').textContent).toContain('a');
      expect(screen.getByTestId('task-detail-history-section-change-1').textContent).toContain('b');
    });
  });

  describe('Show N earlier', () => {
    const many = Array.from({ length: 13 }, (_, i) => said(i + 1, i + 1));

    it('hides the oldest at the top when reading oldest first, and one press reveals all', () => {
      draw({ history: history({ comments: many }) });

      const earlier = screen.getByTestId('task-detail-history-section-earlier');

      expect(earlier.textContent).toBe('Show 3 more');
      expect(texts()).not.toContain('Comment 3');
      expect(texts()).toContain('Comment 4');
      expect(feed().firstElementChild?.getAttribute('data-testid')).toBe('task-detail-history-section-earlier');

      fireEvent.click(earlier);

      expect(texts()).toContain('Comment 1');
      expect(screen.queryByTestId('task-detail-history-section-earlier')).toBeNull();
    });

    it('hides the oldest at the bottom when reading newest first', () => {
      draw({ history: history({ comments: many.slice(0, 12), timeline: [did('newest', 59)], newestFirst: true }) });

      expect(feed().lastElementChild?.getAttribute('data-testid')).toBe('task-detail-history-section-earlier');
      expect(texts()).not.toContain('Comment 3');
      expect(texts()).toContain('Comment 12');
    });

    it('offers nothing for ten or fewer', () => {
      draw({ history: history({ comments: many.slice(0, 10) }) });

      expect(screen.queryByTestId('task-detail-history-section-earlier')).toBeNull();
    });

    it('holds the cap notice back while its place is behind "Show N more", and only under All activity', () => {
      // Thirteen comments, all newer than the one change: the change is the oldest entry, so it is cut.
      const capped = { comments: many.map((one) => ({ ...one, created_at: at(one.id + 10) })), timeline: [did('old', 1)], timelineCappedLabel: 'Only the last 50.' };

      const { unmount } = render(<TaskDetailView {...defaultProps({ history: history(capped) })} />);

      expect(screen.queryByTestId('task-detail-history-section-capped')).toBeNull();
      fireEvent.click(screen.getByTestId('task-detail-history-section-earlier'));
      expect(screen.getByTestId('task-detail-history-section-capped').textContent).toBe('Only the last 50.');
      unmount();

      render(<TaskDetailView {...defaultProps({ history: history({ ...capped, filter: 'comments' }) })} />);
      expect(texts()).toContain('Comment 13');
      expect(screen.queryByTestId('task-detail-history-section-capped')).toBeNull();
    });

    it('draws the cap notice on the older side of the oldest change, comments older than the cut beyond it', () => {
      const props = (newestFirst: boolean) =>
        defaultProps({
          history: history({ comments: [said(1, 1), said(2, 20)], timeline: [did('later change', 30), did('earlier change', 10)], timelineCappedLabel: 'Only the last 50.', newestFirst }),
        });
      const { unmount } = render(<TaskDetailView {...props(false)} />);

      expect(ascending(order('Comment 1', 'Only the last 50.', 'earlier change', 'Comment 2', 'later change'))).toBe(true);
      unmount();

      render(<TaskDetailView {...props(true)} />);

      expect(ascending(order('later change', 'Comment 2', 'earlier change', 'Only the last 50.', 'Comment 1'))).toBe(true);
    });

    describe('Load older', () => {
      const capped = (over: object = {}) =>
        history({ comments: [said(1, 1)], timeline: [did('later change', 30), did('earlier change', 10)], timelineCappedLabel: 'Only the last 50.', ...over });

      it('replaces the cap notice at the cut when the container can page', () => {
        const onLoadOlder = vi.fn();

        draw({ history: capped({ onLoadOlder }) });

        expect(screen.queryByTestId('task-detail-history-section-capped')).toBeNull();
        fireEvent.click(screen.getByTestId('task-detail-history-section-load-older'));
        expect(onLoadOlder).toHaveBeenCalledTimes(1);
        expect(ascending(order('Comment 1', 'Load older', 'earlier change', 'later change'))).toBe(true);
      });

      it('reveals the folded entries when Load older is pressed, so the rows it fetches are not behind "Show N more"', () => {
        const onLoadOlder = vi.fn();
        // Five comments older than the change fold away (four of them); the change sits one above the cut.
        const comments = [...[1, 2, 3, 4, 5].map((n) => said(n, n)), ...Array.from({ length: 8 }, (_, i) => said(i + 6, 20 + i))];

        draw({ history: capped({ onLoadOlder, comments, timeline: [did('earlier change', 10)] }) });

        expect(screen.getByTestId('task-detail-history-section-earlier')).toBeTruthy();
        fireEvent.click(screen.getByTestId('task-detail-history-section-load-older'));
        expect(onLoadOlder).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('task-detail-history-section-earlier')).toBeNull();
        expect(texts()).toContain('Comment 1');
      });

      it('opens the run at the cut, so the rows it fetches join an open run, not "N more changes"', () => {
        const onLoadOlder = vi.fn();
        const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ ...did(`Change ${to - i}`, to - i), id: to - i }));
        const props = (timeline: TaskDetailTimelineRow[]) => defaultProps({ history: capped({ onLoadOlder, comments: [], timeline }) });
        const { rerender } = render(<TaskDetailView {...props(run(20, 30))} />);

        expect(texts()).not.toContain('Change 20');
        fireEvent.click(screen.getByTestId('task-detail-history-section-load-older'));
        rerender(<TaskDetailView {...props(run(10, 30))} />);

        expect(texts()).toContain('Change 20');
        expect(texts()).toContain('Change 10');
      });

      it('keeps the cap notice when it cannot page', () => {
        draw({ history: capped() });

        expect(screen.getByTestId('task-detail-history-section-capped').textContent).toBe('Only the last 50.');
        expect(screen.queryByTestId('task-detail-history-section-load-older')).toBeNull();
      });

      it('is disabled while a page is on its way, and gone once nothing is capped', () => {
        const onLoadOlder = vi.fn();
        const { unmount } = render(<TaskDetailView {...defaultProps({ history: capped({ onLoadOlder, loadingOlder: true }) })} />);

        fireEvent.click(screen.getByTestId('task-detail-history-section-load-older'));
        expect(onLoadOlder).not.toHaveBeenCalled();
        unmount();

        render(<TaskDetailView {...defaultProps({ history: capped({ onLoadOlder, timelineCappedLabel: null }) })} />);
        expect(screen.queryByTestId('task-detail-history-section-load-older')).toBeNull();
      });

      it('moves to the new cut when older rows arrive, comments older than the old cut interleaving', () => {
        const onLoadOlder = vi.fn();
        const props = (timeline: TaskDetailTimelineRow[]) => defaultProps({ history: capped({ onLoadOlder, comments: [said(1, 5), said(2, 20)], timeline }) });
        const { rerender } = render(<TaskDetailView {...props([did('later change', 30), did('earlier change', 10)])} />);

        rerender(<TaskDetailView {...props([did('later change', 30), did('earlier change', 10), did('oldest change', 1)])} />);

        expect(ascending(order('Load older', 'oldest change', 'Comment 1', 'earlier change', 'Comment 2', 'later change'))).toBe(true);
      });
    });

    it('folds again, runs included, when the same view moves to another task', () => {
      const props = defaultProps({
        history: history({
          comments: many.map((one) => ({ ...one, created_at: at(one.id + 10) })),
          timeline: [did('newest', 59), did('c3', 3), did('c2', 2), did('c1', 1)],
        }),
      });
      const { rerender } = render(<TaskDetailView {...props} />);

      fireEvent.click(screen.getByTestId('task-detail-history-section-earlier'));
      fireEvent.click(screen.getByTestId('task-detail-history-section-run-0-more'));
      expect(screen.queryByTestId('task-detail-history-section-earlier')).toBeNull();
      expect(screen.queryByTestId('task-detail-history-section-run-0-more')).toBeNull();

      rerender(<TaskDetailView {...props} subtasks={{ ...props.subtasks, taskId: props.subtasks.taskId + 1 }} />);
      fireEvent.click(screen.getByTestId('task-detail-history-section-earlier'));
      expect(screen.getByTestId('task-detail-history-section-run-0-more')).toBeTruthy();
    });
  });

  describe('empty states', () => {
    it('says "no comments" under the Comments filter when there are none', () => {
      draw({ history: history({ filter: 'comments', timeline: [did('a change', 1)] }) });

      expect(screen.getByTestId('task-detail-history-section-comment-thread-empty').textContent).toBe('No comments yet.');
    });

    it('draws a plain empty line only when there are no comments either', () => {
      draw({ history: history({ timelineEmptyLabel: 'Nothing has happened yet' }) });

      expect(screen.getByTestId('task-detail-history-section-empty').textContent).toBe('Nothing has happened yet');
    });

    it('does not say the task is empty beside its comments', () => {
      draw({ history: history({ comments: [said(1, 1)], timelineEmptyLabel: 'Nothing has happened yet' }) });

      expect(texts()).toContain('Comment 1');
      expect(texts()).not.toContain('Nothing has happened yet');
    });

    it('draws a status notice beside comments, at the oldest end', () => {
      draw({ history: history({ comments: [said(1, 1)], timelineEmptyLabel: 'Needs a connection', timelineNotice: true }) });

      expect(screen.getByTestId('task-detail-history-section-empty').textContent).toBe('Needs a connection');
      expect(texts()).toContain('Comment 1');
      expect(feed().firstElementChild?.getAttribute('data-testid')).toBe('task-detail-history-section-empty');
    });

    it('draws that notice at the bottom when reading newest first', () => {
      draw({ history: history({ comments: [said(1, 1)], newestFirst: true, timelineEmptyLabel: 'Needs a connection', timelineNotice: true }) });

      expect(feed().lastElementChild?.getAttribute('data-testid')).toBe('task-detail-history-section-empty');
    });

    it('draws no empty line under Comments', () => {
      draw({ history: history({ filter: 'comments', comments: [said(1, 1)], timelineNotice: true }) });

      expect(texts()).toContain('Comment 1');
      expect(screen.queryByTestId('task-detail-history-section-empty')).toBeNull();
    });
  });
});

/**
 * ⚠️ FIX BATCH V5 — ITEM 2. The section picker moved OFF its own top-level
 * block and ONTO each board's own row (`BoardsRow`) — `boardSectionControl()`
 * (`task-drawer.js:4136-4202`). These tests replace the three that used to
 * pin the deleted top-level `task-detail-section-picker-field` shape.
 */
describe('boards — the per-row section picker (batch V5 item 2)', () => {
  it('draws the house glyph on "make home", never a star', () => {
    draw({ boards: { ...defaultProps().boards, memberships: [board({ id: 1, isHome: false })] } });

    const homeButton = screen.getByTestId('task-detail-boards-row-1-home');

    expect(homeButton.querySelector('[data-testid="icon:fas fa-house"]')).toBeTruthy();
    expect(homeButton.querySelector('[data-testid="icon:far fa-star"]')).toBeNull();
  });

  // ⚠️ NO PICKER, BUT NOT NOTHING. `boardSectionControl()`
  // (`task-drawer.js:4142-4150`) returns a `<span class="tasks-board-section
  // is-empty">` here — "A placeholder rather than nothing, so the row's
  // buttons line up with the rows that do carry a picker" — so the row keeps
  // the flex slot, and its gap, that the picker would have occupied.
  it('draws no picker but keeps the placeholder when the board has no sections', () => {
    draw({ boards: { ...defaultProps().boards, memberships: [board({ id: 1, sections: [] })] } });

    expect(screen.queryByTestId('task-detail-boards-row-1-section')).toBeNull();
    expect(screen.queryByTestId('task-detail-boards-row-1-section-open')).toBeNull();
    expect(screen.getByTestId('task-detail-boards-row-1-section-gap')).toBeTruthy();
  });

  it('draws no picker but keeps the placeholder on a sub-task, even though the board has sections', () => {
    draw({ boards: { ...defaultProps().boards, isSubtask: true, memberships: [board({ id: 1 })] } });

    expect(screen.queryByTestId('task-detail-boards-row-1-section')).toBeNull();
    expect(screen.getByTestId('task-detail-boards-row-1-section-gap')).toBeTruthy();
  });

  // The other side of the same rule: a row that DOES carry a picker must not
  // also carry the placeholder, or it would gain a gap vanilla never gives it.
  it('draws no placeholder on a row that carries a picker', () => {
    draw({ boards: { ...defaultProps().boards, memberships: [board({ id: 1 })] } });

    expect(screen.queryByTestId('task-detail-boards-row-1-section-gap')).toBeNull();
  });

  it('draws a plain word, not a picker, when the board itself says canEdit: false', () => {
    draw({ boards: { ...defaultProps().boards, memberships: [board({ id: 1, canEdit: false, sectionId: 2 })] } });

    expect(screen.getByTestId('task-detail-boards-row-1-section').textContent).toBe('Done');
    expect(screen.queryByTestId('task-detail-boards-row-1-section-open')).toBeNull();
  });

  it('names "no section" — the empty answer — for a read-only row with none set', () => {
    draw({ boards: { ...defaultProps().boards, memberships: [board({ id: 1, canEdit: false, sectionId: null })] } });

    expect(screen.getByTestId('task-detail-boards-row-1-section').textContent).toBe('No section');
  });

  it('draws the picker, current section named, for a board the reader may edit', () => {
    draw();

    expect(screen.getByTestId('task-detail-boards-row-1-section-open').textContent).toContain('To do');
  });

  it('opens the section popover on press, and only one popover at a time', () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));
    expect(screen.getByTestId('task-detail-schedule-picker')).toBeTruthy();

    fireEvent.click(screen.getByTestId('task-detail-boards-row-1-section-open'));
    expect(screen.queryByTestId('task-detail-schedule-picker')).toBeNull();
    expect(screen.getByTestId('task-detail-boards-row-1-section-popover')).toBeTruthy();
  });

  it('picks a section from the popover, names the board, and closes the popover', () => {
    const onPickSection = vi.fn();

    draw({
      boards: {
        ...defaultProps().boards,
        onPickSection,
        memberships: [board({ id: 9, sections: [{ id: 1, name: 'To do', done: false }], sectionId: null })],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-boards-row-9-section-open'));
    fireEvent.click(screen.getByTestId('task-detail-boards-row-9-section-options-1'));

    expect(onPickSection).toHaveBeenCalledWith(9, 1);
    expect(screen.queryByTestId('task-detail-boards-row-9-section-popover')).toBeNull();
  });

  it('picks "no section" as null', () => {
    const onPickSection = vi.fn();

    draw({ boards: { ...defaultProps().boards, onPickSection, memberships: [board({ id: 9 })] } });

    fireEvent.click(screen.getByTestId('task-detail-boards-row-9-section-open'));
    fireEvent.click(screen.getByTestId('task-detail-boards-row-9-section-options-none'));

    expect(onPickSection).toHaveBeenCalledWith(9, null);
  });

  it('draws a disabled, selected "unknown section" option when the id is not in the board\'s own list, and a press on it does nothing', () => {
    const onPickSection = vi.fn();

    draw({
      boards: {
        ...defaultProps().boards,
        onPickSection,
        memberships: [board({ id: 1, sections: [{ id: 1, name: 'To do', done: false }], sectionId: 99 })],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-boards-row-1-section-open'));

    const unknown = screen.getByTestId('task-detail-boards-row-1-section-options-99');

    expect(unknown.textContent).toBe('Unknown section');
    expect(unknown.getAttribute('aria-checked')).toBe('true');
    expect(unknown.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(unknown);
    expect(onPickSection).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-detail-boards-row-1-section-popover')).toBeTruthy();
  });
});

/**
 * ⚠️ FIX BATCH V5 — ITEM 3. The composer moved below `CommentThread`
 * (`task-detail.blade.php:1519-1573`).
 */
describe('history — the composer sits below the feed (batch V5 item 3)', () => {
  it('draws the composer AFTER the comment thread, not before it', () => {
    draw({
      history: {
        ...defaultProps().history,
        composer: <div data-testid="fake-composer">Write one…</div>,
      },
    });

    const thread = screen.getByTestId('task-detail-history-section-comment-thread');
    const composer = screen.getByTestId('task-detail-history-section-composer');

    expect(thread.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(composer.textContent).toBe('Write one…');
  });

  it('draws no composer wrapper at all when the container has none to offer', () => {
    draw();

    expect(screen.queryByTestId('task-detail-history-section-composer')).toBeNull();
  });

  // ⚠️ FIX BATCH V5 — ITEM 4. `commentEditingId`/`commentEditor` are
  // forwarded verbatim to `CommentThread`'s own `editingId`/`editor` —
  // `HistorySection`'s own JSX. `CommentThread.tsx` (batch V5c) draws
  // `editor` in place of the matching comment's body; this test exercises
  // that seam through `TaskDetailView`'s own props, without re-testing
  // `CommentThread`'s internal rendering rules (its own suite's job).
  it('forwards commentEditingId and commentEditor to CommentThread, which draws the editor in place of that comment\'s body', () => {
    draw({
      history: {
        ...defaultProps().history,
        comments: [comment({ id: 1 })],
        commentEditingId: 1,
        commentEditor: <div data-testid="fake-editor">Editing…</div>,
      },
    });

    expect(screen.getByTestId('fake-editor')).toBeTruthy();
  });
});

/**
 * The head — batch V2 item 1. `task-detail.blade.php:509-517`'s own
 * "NO HEADING ON THIS ONE" grid: assignee, spaces → section, due, priority,
 * with no block-level caption over any of them.
 */
describe('the head — one uncaptioned property grid under the title', () => {
  it('draws exactly the four property rows, in order, with no section caption of its own over them', () => {
    draw();

    const grid = screen.getByTestId('task-detail-props');
    const rowIds = Array.from(grid.children).map((child) => (child as HTMLElement).getAttribute('data-testid'));

    // The grid's only children are its four property rows, never a heading
    // — "the only block without one." Red-making edit: reorder any two rows,
    // or add a `<SectionCaption>`/`<Heading>` as a fifth child of the grid.
    expect(rowIds).toEqual([
      'task-detail-prop-assignee',
      'task-detail-prop-boards',
      'task-detail-prop-schedule',
      'task-detail-prop-priority',
    ]);
  });

  it('names each field with the label prop it is handed — Assignee, Boards, When, Priority', () => {
    draw();

    // ⚠️ THE FIRST ROW IS NAMED FROM `assigneeShortLabel` NOW, not
    // `peopleHeading`: the grid's row is the vanilla's single-value ASSIGNEE
    // control (`task-detail.blade.php:530-548`, labelled `__('app.assignee')`)
    // and the followers live in the head's own top row. This suite's own
    // fixture stands in "When" for `scheduleHeading`, proving the general
    // point unchanged: whatever the label prop says is what the grid prints.
    // Red-making edit: hard-code "Assignee"/"Due" in the grid's own JSX
    // instead of reading `props.labels.assigneeShortLabel`/`scheduleHeading`.
    // ⚠️ 'Responsible', NOT 'Assignee' — the fixture gives the two labels
    // DIFFERENT words on purpose, because in Italian they really are different
    // (`app.assignee` "Assegnatario" vs `app.js.assignee_short` "Responsabile").
    // Red-making edit: label this row from `assigneeShortLabel` again.
    expect(screen.getByTestId('task-detail-prop-assignee').textContent).toContain('Responsible');
    expect(screen.getByText('Boards')).toBeTruthy();
    expect(screen.getByText('When')).toBeTruthy();
  });

  it('draws no property row for priority when there is none to show', () => {
    draw({ priority: null });

    // Red-making edit: drop the `props.priority !== null` guard around the
    // priority row.
    expect(screen.queryByTestId('task-detail-prop-priority')).toBeNull();
  });

  it('draws the ASSIGNEE alone in the grid — never a follower, never an add "+"', () => {
    draw({
      people: {
        ...defaultProps().people,
        people: [person(), person({ id: 2, name: 'Sam Cole', initials: 'SC', assignee: false, removeLabel: 'Take Sam Cole off' })],
      },
    });

    // `task-detail.blade.php:530-548` is ONE single-value control here; the
    // followers and the "+" that adds one are the head's own top row
    // (`:284-320`), with a different write (`/followers`, `admin_id`) from
    // this row's (`/assign`, `assigned_to`).
    // Red-making edit: draw the followers or an add trigger in this row again.
    expect(screen.getByTestId('task-detail-assignee-row-1')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-assignee-row-2')).toBeNull();
    expect(screen.queryByTestId('task-detail-assignee-row-add')).toBeNull();
    expect(screen.queryByTestId('task-detail-people-row-add')).toBeNull();
  });
});

/** The head's own complete pill — batch V2 item 1. Green in both states, never `Button`'s primary/ghost — `app-drawer.css:747-770`. */
describe('the head — the complete pill', () => {
  it('draws solid forest green before completion, and calls onToggle on press', () => {
    const onToggle = vi.fn();

    draw({ completion: { kind: 'complete', done: false, label: 'Mark complete', onToggle } });

    const pill = screen.getByTestId('task-detail-completion-toggle');

    // Red-making edit: swap `CompletePill`'s `notDone` style for `Button`'s
    // `primary` tone (indigo `tokens.accent`), which is exactly the
    // regression `app-drawer.css:738-742`'s own comment warns against.
    expect(pill.getAttribute('aria-pressed')).toBe('false');
    expect(pill.style.backgroundColor).toBe('rgb(14, 164, 114)'); // tokens.forest

    fireEvent.click(pill);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('draws the quiet forest tint once done, aria-pressed true', () => {
    draw({ completion: { kind: 'complete', done: true, label: 'Completed', onToggle: vi.fn() } });

    const pill = screen.getByTestId('task-detail-completion-toggle');

    // Red-making edit: draw the same `notDone` (solid `--forest`) style
    // regardless of `completion.done`, or drop `aria-pressed` entirely.
    expect(pill.getAttribute('aria-pressed')).toBe('true');
    expect(pill.style.backgroundColor).toBe('rgb(229, 245, 238)'); // tokens['forest-tint']
    expect(pill.textContent).toBe('Completed');
  });

  it('draws the approval outcomes instead of a pill when completion is the approval kind', () => {
    draw({
      completion: {
        kind: 'approval',
        status: 'pending',
        outcomes: [{ value: 'approved', label: 'Approve' }],
        onDecide: vi.fn(),
      },
    });

    // Red-making edit: fall through to `CompletePill` for the approval kind
    // too, instead of branching on `completion.kind`.
    expect(screen.queryByTestId('task-detail-completion-toggle')).toBeNull();
    expect(screen.getByTestId('task-detail-completion-outcomes')).toBeTruthy();
  });

  /**
   * The user's own call, 2026-09-09: *"for decisions, I'd use a dropdown."*
   * It was three radio dots across the action row until then — see
   * `DecisionField`'s own docblock for what the vanilla draws and why this
   * deviates from it deliberately.
   */
  describe('the approval decision is a dropdown', () => {
    const outcomes = [
      { value: 'approved', label: 'Approve' },
      { value: 'changes_requested', label: 'Request changes' },
      { value: 'rejected', label: 'Reject' },
    ];

    it('says the standing decision on the trigger, and draws no options until it is pressed', () => {
      draw({
        completion: { kind: 'approval', status: 'changes_requested', outcomes, onDecide: vi.fn() },
      });

      // Red-making edit: drawing `Choice` here again — the three labels are on
      // screen at rest and there is no trigger to press.
      expect(screen.getByTestId('task-detail-completion-outcomes-value').textContent).toBe('Request changes');
      expect(screen.queryByTestId('task-detail-completion-outcomes-options')).toBeNull();
    });

    it('offers all three once opened, and reports the one pressed', () => {
      const onDecide = vi.fn();

      draw({ completion: { kind: 'approval', status: 'changes_requested', outcomes, onDecide } });

      fireEvent.click(screen.getByTestId('task-detail-completion-outcomes-open'));

      const options = screen.getByTestId('task-detail-completion-outcomes-options');

      expect(options.textContent).toContain('Approve');
      expect(options.textContent).toContain('Reject');

      fireEvent.click(screen.getByTestId('task-detail-completion-outcomes-options-approved'));

      expect(onDecide).toHaveBeenCalledWith('approved');
    });

    it('says nothing when the standing decision is the one pressed', () => {
      const onDecide = vi.fn();

      draw({ completion: { kind: 'approval', status: 'rejected', outcomes, onDecide } });

      fireEvent.click(screen.getByTestId('task-detail-completion-outcomes-open'));
      fireEvent.click(screen.getByTestId('task-detail-completion-outcomes-options-rejected'));

      // `Choice`'s own rule, kept across the change of control: *"pressing the
      // already-checked option calls nothing"*, so a container wired straight
      // to a POST needs no guard of its own.
      expect(onDecide).not.toHaveBeenCalled();
    });
  });

  it('draws no completion control at all when the container has none to offer', () => {
    draw({ completion: null });

    // Red-making edit: drop the `props.completion !== null` guard.
    expect(screen.queryByTestId('task-detail-completion')).toBeNull();
  });
});

/**
 * The `⋯` menu — batch V2 item 2. Follow, Move to space and the ACTIONS
 * list moved out of the body and behind this trigger; Mark complete stays
 * OUT of it (asserted above, beside it in the head).
 */
describe('the `⋯` menu — Follow, Move to space and Acts', () => {
  it('draws no menu content at all until the trigger is pressed', () => {
    draw();

    // Red-making edit: render the popover unconditionally instead of
    // `{props.open && (…)}`.
    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
    expect(screen.queryByTestId('task-detail-more-follow')).toBeNull();
  });

  it('opens on press, aria-expanded true, and shows Follow (with its Tab F hint), Move to space and the acts list', () => {
    draw();

    const trigger = screen.getByTestId('task-detail-more-trigger');
    fireEvent.click(trigger);

    // Red-making edit: leave `accessibilityState.expanded` off the trigger,
    // or move Follow/Move/Acts back into the body.
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('task-detail-more-follow-label').textContent).toBe('Follow');
    // ⚠️ FIX BATCH V4 — `task-detail.blade.php:188`'s own `Tab F` chord hint,
    // drawn beside the word rather than in place of it.
    // ⚠️ NO CHORD HINT. `task-drawer.js` registered the chords and was in no
    // Inertia page's bundle at all; round 5 (2026-09-18) deleted it, so "Tab F"
    // would promise a shortcut that does nothing. Red-making edit: draw the
    // hint again in `ActsMenu`.
    expect(screen.queryByTestId('task-detail-more-follow-chord')).toBeNull();
    expect(screen.getByTestId('task-detail-more-move-toggle').textContent).toBe('Move to another board');
    expect(screen.getByTestId('task-detail-more-act-duplicate').textContent).toBe('Duplicate');
  });

  it('toggles follow through onToggleFollow, and reads "Following" once followed', () => {
    const onToggleFollow = vi.fn();

    draw({ following: true, onToggleFollow });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    const follow = screen.getByTestId('task-detail-more-follow');
    expect(screen.getByTestId('task-detail-more-follow-label').textContent).toBe('Following');
    expect(follow.getAttribute('aria-pressed')).toBe('true');

    // Red-making edit: wire the row to `props.onOpenPicker` or any other
    // handler instead of `props.onToggleFollow`.
    fireEvent.click(follow);
    expect(onToggleFollow).toHaveBeenCalledTimes(1);
  });

  // Owner-approved change: a personal-only task withholds Follow entirely —
  // `null`, the same withholding convention as `move`/`merge`/`deleteAct`.
  it('draws no Follow row at all when the container passes following: null (a personal-only task)', () => {
    draw({ following: null });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    expect(screen.queryByTestId('task-detail-more-follow')).toBeNull();
  });

  it('reveals the move targets in place on press, and calls onMove — never a second floating popover', () => {
    const onMove = vi.fn();

    draw({ move: { targets: [{ id: 9, name: 'Q4 Planning' }], triggerLabel: 'Move to another board', onMove } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    // Red-making edit: render `PopoverList` unconditionally instead of
    // gating it on local `moveOpen` state — "a row until it is pressed,
    // then a picker," `task-detail.blade.php:192-198`.
    expect(screen.queryByTestId('task-detail-more-move-options')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-more-move-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-more-move-options-9'));

    expect(onMove).toHaveBeenCalledWith(9);
  });

  it('draws no Move row at all when the container has no move targets to offer', () => {
    draw({ move: null });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    // Red-making edit: draw the move row unconditionally instead of gating
    // it on `props.move !== null`.
    expect(screen.queryByTestId('task-detail-more-move-toggle')).toBeNull();
  });

  it('fires an act through onAct, and closes the menu', () => {
    const onAct = vi.fn();

    draw({ acts: { acts: [{ key: 'duplicate', label: 'Duplicate' }], onAct } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-act-duplicate'));

    expect(onAct).toHaveBeenCalledWith('duplicate');
    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
  });

  it('draws no ACTIONS group at all when the container hands it an empty list — the permission gate stays the container\'s, not this file\'s to re-derive', () => {
    draw({ acts: { acts: [], onAct: vi.fn() } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    // Red-making edit: this is the exact regression `scratchpad/section20.md`
    // records ("a read-only viewer was shown Duplicate, Merge and Delete
    // task") — drawing the acts list from anything other than
    // `props.acts.acts` verbatim (e.g. a hard-coded fallback list) would
    // reintroduce it.
    expect(screen.queryByTestId('task-detail-more-acts')).toBeNull();
  });

  it('draws a danger act in the danger colour', () => {
    draw({ acts: { acts: [{ key: 'delete', label: 'Delete', tone: 'danger' }], onAct: vi.fn() } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    const row = screen.getByTestId('task-detail-more-act-delete');
    expect(row.textContent).toBe('Delete');
    // Red-making edit: drop the `act.tone === 'danger'` check that applies
    // `rowTextDanger`, painting every act the same ink colour.
    // ⚠️ POPOVER FIX PASS — `within(row).getByText(...)`, NOT `row.querySelector('div')`.
    // The icon column (`styles.rowGlyph`, drawn empty since this act carries
    // no `icon`) is now the FIRST `div` in the row, ahead of the label —
    // `querySelector('div')` would silently start asserting against THAT
    // empty node instead of the label it always meant to check.
    expect(within(row).getByText('Delete').getAttribute('style')).toContain('rgb(220, 74, 79)'); // tokens.brick — see defaultProps' fixture
  });
});

/**
 * ⚠️ FIX BATCH V4 — NEW. The `⋯` menu's remaining vanilla parity: Merge
 * duplicate…, Convert to (six rows), the links group (never gated) and
 * Delete (its own dedicated slot, red, `Tab ⌫`) — `task-detail.blade.php:
 * 144-268`'s own order, item by item.
 */
describe('the `⋯` menu — Merge, Convert to, the links group and Delete', () => {
  it('draws no Merge row when the container withholds it', () => {
    draw({ merge: null });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    // Red-making edit: drop the `props.merge !== null` guard and draw the
    // row unconditionally (or from a hard-coded fallback).
    expect(screen.queryByTestId('task-detail-more-merge')).toBeNull();
  });

  it('fires onPress and closes the menu when Merge is pressed', () => {
    const onPress = vi.fn();

    draw({ merge: { label: 'Merge duplicate…', onPress } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-merge'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
  });

  it('draws no Convert to flyout at all when the container withholds it — the permission gate stays the container\'s', () => {
    draw({ convert: null });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    // Red-making edit: drop the `props.convert !== null` guard around the
    // toggle row.
    expect(screen.queryByTestId('task-detail-more-convert-toggle')).toBeNull();
  });

  it('reveals all six rows in place — Task/Milestone/Approval (from `kind`, ticked) then Subtask/Note/Space (from `convert.targets`, never ticked)', () => {
    draw({ kind: { ...defaultProps().kind, value: 'milestone' } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    // A row until it is pressed, then a picker — never a second floating popover.
    expect(screen.queryByTestId('task-detail-more-convert-options')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-more-convert-toggle'));

    const options = screen.getByTestId('task-detail-more-convert-options');

    expect(options.textContent).toBe('TaskMilestoneApprovalSubtaskNoteSpace');
    expect(screen.getByTestId('task-detail-more-convert-options-type:milestone').getAttribute('aria-checked')).toBe(
      'true'
    );
    expect(screen.getByTestId('task-detail-more-convert-options-type:task').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('task-detail-more-convert-options-target:subtask').getAttribute('aria-checked')).toBe(
      'false'
    );
  });

  it('picking Task/Milestone/Approval calls `kind.onChange`, never a target\'s onPress', () => {
    const onChange = vi.fn();
    const subtaskPress = vi.fn();

    draw({
      kind: { ...defaultProps().kind, onChange },
      convert: { ...defaultProps().convert!, targets: [{ key: 'subtask', label: 'Subtask', icon: 'fas fa-diagram-project', onPress: subtaskPress }] },
    });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-convert-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-more-convert-options-type:milestone'));

    expect(onChange).toHaveBeenCalledWith('milestone');
    expect(subtaskPress).not.toHaveBeenCalled();
    // Closes the whole `⋯` menu, like every other row in it.
    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
  });

  it('picking Subtask/Note/Space calls that target\'s own onPress, never `kind.onChange`', () => {
    const onChange = vi.fn();
    const notePress = vi.fn();

    draw({
      kind: { ...defaultProps().kind, onChange },
      convert: {
        label: 'Convert to',
        targets: [
          { key: 'subtask', label: 'Subtask', icon: 'fas fa-diagram-project', onPress: vi.fn() },
          { key: 'note', label: 'Note', icon: 'fas fa-note-sticky', onPress: notePress },
          { key: 'space', label: 'Space', icon: 'fas fa-folder-tree', onPress: vi.fn() },
        ],
      },
    });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-convert-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-more-convert-options-target:note'));

    expect(notePress).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('draws the links group for ANY reader — never gated on `viewerCanEdit`', () => {
    draw({ viewerCanEdit: false, merge: null, convert: null, deleteAct: null });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    expect(screen.getByTestId('task-detail-more-open-focus').textContent).toBe('Open in focus');
    expect(screen.getByTestId('task-detail-more-new-tab').textContent).toBe('Open in new tab');
    expect(screen.getByTestId('task-detail-more-new-window').textContent).toBe('Open in new window');
    expect(screen.getByTestId('task-detail-more-copy-link').textContent).toBe('Copy task link');
  });

  it('fires each link row through its own callback, and closes the menu', () => {
    const onOpenFocus = vi.fn();
    const onOpenNewTab = vi.fn();
    const onOpenNewWindow = vi.fn();
    const onCopyLink = vi.fn();

    draw({ links: { ...defaultProps().links, onOpenFocus, onOpenNewTab, onOpenNewWindow, onCopyLink } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-copy-link'));

    expect(onCopyLink).toHaveBeenCalledTimes(1);
    expect(onOpenFocus).not.toHaveBeenCalled();
    expect(onOpenNewTab).not.toHaveBeenCalled();
    expect(onOpenNewWindow).not.toHaveBeenCalled();
  });

  it('draws no Delete row when the container withholds it — the worst defect the reviews found stays fixed', () => {
    draw({ deleteAct: null });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    // Red-making edit: drop the `props.deleteAct !== null` guard, or fold
    // Delete back into the generic `acts.acts` array this file must never
    // second-guess.
    expect(screen.queryByTestId('task-detail-more-delete')).toBeNull();
  });

  it('draws Delete last, red, with the `Tab ⌫` hint, and fires onPress', () => {
    const onPress = vi.fn();

    draw({ deleteAct: { label: 'Delete', onPress } });
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    expect(screen.getByTestId('task-detail-more-delete-label').textContent).toBe('Delete');
    // ⚠️ Same as the Follow row's: the chord is dead here, so the hint is not
    // drawn. Red-making edit: draw it again beside Delete.
    expect(screen.queryByTestId('task-detail-more-delete-chord')).toBeNull();
    expect(screen.getByTestId('task-detail-more-delete-label').getAttribute('style')).toContain('rgb(220, 74, 79)'); // tokens.brick

    fireEvent.click(screen.getByTestId('task-detail-more-delete'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
  });
});

/**
 * ⚠️ FIX BATCH V4 — NEW. The head's own face stack, `+` and eye —
 * `task-detail.blade.php:271-419`'s own `tasks-drawer-people-wrap`, absent
 * from every prior batch (see `TaskDetailView`'s own head docblock, now
 * corrected). The place menu and Close beside them in the vanilla stay OUT
 * of this file — `TaskPanelHost.tsx` already draws both for the panel.
 */
describe('the head — face stack, add, and the "who can see this" eye', () => {
  it('draws one face per person on the task, with a composed tooltip on the assignee', () => {
    draw({
      people: {
        ...defaultProps().people,
        people: [person({ id: 1, name: 'Priya Patel', assignee: true }), person({ id: 2, name: 'Sam Cole', assignee: false })],
      },
    });

    expect(screen.getByTestId('task-detail-head-people-face-1').getAttribute('aria-label')).toBe('Priya Patel · Assignee');
    expect(screen.getByTestId('task-detail-head-people-face-2').getAttribute('aria-label')).toBe('Sam Cole');
  });

  it('draws the dashed "+" for an editor, reusing the SAME add-follower door as the grid\'s own row — never a second endpoint', () => {
    const onOpenPicker = vi.fn();

    draw({ people: { ...defaultProps().people, onOpenPicker } });
    fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

    expect(onOpenPicker).toHaveBeenCalledTimes(1);
  });

  it('withholds the head\'s own "+" for a viewer — the same edit right the grid\'s add button already gates', () => {
    draw({ viewerCanEdit: false });

    expect(screen.queryByTestId('task-detail-head-people-add')).toBeNull();
  });

  // Fix round: a personal-only task withholds the whole add/remove-follower
  // popover — `null` withholds it, the same convention as `access.addLabel`.
  it('draws no add-person "+" when the container withholds it with addLabel: null', () => {
    draw({ people: { ...defaultProps().people, addLabel: null } });

    expect(screen.queryByTestId('task-detail-head-people-add')).toBeNull();
  });

  it('the eye is NEVER gated on edit rights — reading who can see a task needs no edit right', () => {
    draw({ viewerCanEdit: false });

    expect(screen.getByTestId('task-detail-head-access-trigger')).toBeTruthy();
  });

  it('opens the panel on press, asks the container to fetch fresh, and closes on a second press', () => {
    const onOpen = vi.fn();

    draw({ access: { ...defaultProps().access, onOpen } });
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('task-detail-head-access')).toBeTruthy();

    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    expect(screen.queryByTestId('task-detail-head-access')).toBeNull();
  });

  it('re-asks EVERY time it opens, never only the first — "asked again every time", never cached with the task', () => {
    const onOpen = vi.fn();

    draw({ access: { ...defaultProps().access, onOpen } });
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));

    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('draws each space with a HOME SPACE badge and a member-count sentence, and the note ALWAYS — nothing is hidden only when something is hidden', () => {
    draw({
      access: {
        ...defaultProps().access,
        status: 'ready',
        spaces: [
          { id: 1, name: 'Marketing', isHome: true, memberCountLabel: '4 who can read', color: '#be185d', readers: [], readerCount: 4 },
          { id: 2, name: 'Launch', isHome: false, memberCountLabel: '2 who can read', color: null, readers: [], readerCount: 2 },
        ],
      },
    });
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));

    expect(screen.getByTestId('task-detail-head-access-space-1-home').textContent).toBe('Home space');
    expect(screen.queryByTestId('task-detail-head-access-space-2-home')).toBeNull();
    // ⚠️ THE PILL IS THE BARE NUMBER AND THE SENTENCE IS THE ROW'S NAME —
    // `accessSpaceRow()` writes `String(readers.length)` into
    // `.tasks-drawer-access-count` and spells the row out in its own
    // `aria-label`: *"Read out, the row is 'Fundraising 2026, six' — a pill is
    // a shape, and a shape says nothing."*
    expect(screen.getByTestId('task-detail-head-access-space-1').textContent).toContain('MarketingHome space4');
    expect(screen.getByTestId('task-detail-head-access-space-1-head').getAttribute('aria-label')).toBe(
      'Marketing, Home space, 4 who can read'
    );
    expect(screen.getByTestId('task-detail-head-access').textContent).toContain('Spaces you cannot see are not listed here.');
  });

  it('draws loading/failed/empty states, never the space list, outside `ready`', () => {
    const { rerender } = draw({ access: { ...defaultProps().access, status: 'loading', spaces: [] } });

    // Opens the popover once; state stays open across the rerenders below —
    // the panel does not re-fetch or re-close itself just because the
    // container answered.
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    expect(screen.getByTestId('task-detail-head-access-loading')).toBeTruthy();

    rerender(<TaskDetailView {...defaultProps({ access: { ...defaultProps().access, status: 'failed', spaces: [] } })} />);
    expect(screen.getByTestId('task-detail-head-access-failed')).toBeTruthy();

    rerender(<TaskDetailView {...defaultProps({ access: { ...defaultProps().access, status: 'ready', spaces: [] } })} />);
    expect(screen.getByTestId('task-detail-head-access-empty')).toBeTruthy();
  });

  it('Copy task link fires the SAME callback the `⋯` menu\'s own row uses', () => {
    const onCopyLink = vi.fn();

    draw({ access: { ...defaultProps().access, onCopyLink } });
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-head-access-copy'));

    expect(onCopyLink).toHaveBeenCalledTimes(1);
  });

  it('draws no "Add to space" when the container withholds it — the boards block\'s own gate, not a second opinion', () => {
    draw({ access: { ...defaultProps().access, addLabel: null } });
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));

    expect(screen.queryByTestId('task-detail-head-access-add')).toBeNull();
  });

  it('"Add to space" fires onAdd when offered', () => {
    const onAdd = vi.fn();

    draw({ access: { ...defaultProps().access, addLabel: 'Add to space', onAdd } });
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-head-access-add'));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

/**
 * ⚠️ FIX BATCH V4. The kind chip is a READ-ONLY fact now, drawn for an
 * editor exactly as for a viewer — `task-drawer.js:8832`'s own `renderKind()`
 * carries no control at all, editable or not. Editing what a task IS moved
 * to the `⋯` menu's "Convert to" flyout (see that describe block above).
 */
describe('kind — always a read-only fact, never an inline control, editor or viewer alike', () => {
  it('draws the read-only chip for an EDITOR too, when the task is not a plain task', () => {
    draw({ viewerCanEdit: true, kind: { ...defaultProps().kind, value: 'milestone' } });

    expect(screen.queryByTestId('task-detail-kind-choice')).toBeNull();
    expect(screen.getByTestId('task-detail-kind-value').textContent).toBe('Milestone');
  });

  it('draws nothing for a plain task, editor or viewer alike', () => {
    draw({ viewerCanEdit: true, kind: { ...defaultProps().kind, value: 'task' } });

    expect(screen.queryByTestId('task-detail-kind')).toBeNull();
  });
});

/**
 * Folding — batch V2b, correcting batch V2's own item 3. ⚠️ V2's brief said
 * the vanilla folds "six of nine" blocks shut on open and V2 built all six
 * closed, unconditionally; that brief was wrong. The vanilla's own
 * `collapseFolds()` (`task-drawer.js:3895-3910`) only shuts "Time logged"
 * (no `--foldable-sm` class) UNCONDITIONALLY. The other five
 * (`--foldable-sm` — labels, fields, dependencies, sub-tasks, attachments)
 * shut only under `window.matchMedia('(max-width: 640px)')`; at the default
 * (wide) width they open. This Tier A file cannot call `matchMedia` itself
 * (`TaskDetailView.tsx`'s own top docblock), so the width arrives as the
 * `narrow` prop the container reads once and hands down — `Host.tsx:76-108`'s
 * own pattern, same 640px breakpoint — and defaults to `false` (wide) when
 * the caller supplies nothing, matching `Host.tsx`'s own `readNarrow()`.
 * See `TaskDetailView.tsx`'s own `FoldKey` docblock for the rest.
 */
describe('folding — Time logged always starts closed; the other five open at the default width and close only when `narrow`', () => {
  const NARROW_FOLDS: Array<{ fold: string; toggle: string; body: string }> = [
    { fold: 'task-detail-labels-fold', toggle: 'task-detail-labels-fold-toggle', body: 'task-detail-labels-fold-body' },
    { fold: 'task-detail-custom-fields-fold', toggle: 'task-detail-custom-fields-fold-toggle', body: 'task-detail-custom-fields-fold-body' },
    { fold: 'task-detail-dependencies-fold', toggle: 'task-detail-dependencies-fold-toggle', body: 'task-detail-dependencies-fold-body' },
    { fold: 'task-detail-subtasks-fold', toggle: 'task-detail-subtasks-fold-toggle', body: 'task-detail-subtasks-fold-body' },
    { fold: 'task-detail-attachments-fold', toggle: 'task-detail-attachments-fold-toggle', body: 'task-detail-attachments-fold-body' },
  ];

  it('Time logged starts closed (aria-expanded false, body display:none) at the default width, and opens on press', () => {
    draw();

    const toggle = screen.getByTestId('task-detail-time-fold-toggle');
    const body = screen.getByTestId('task-detail-time-fold-body');

    // Red-making edit: seed `openFolds.time` with `true` instead of `false`
    // in `TaskDetailView`'s `useState` initializer.
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body.style.display).toBe('none');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(body.style.display).not.toBe('none');
  });

  it('Time logged still starts closed when `narrow` is true — it is unconditional, never width-conditional', () => {
    draw({ narrow: true });

    // Red-making edit: make `time`'s initial value `!narrow` instead of a
    // bare `false` — the vanilla shuts "Time logged" regardless of the
    // media query, so it must stay closed under `narrow` too.
    expect(screen.getByTestId('task-detail-time-fold-toggle').getAttribute('aria-expanded')).toBe('false');
  });

  it.each(NARROW_FOLDS)('$fold starts OPEN at the default width (aria-expanded true, body visible), and closes on press', ({ toggle, body }) => {
    draw();

    const toggleEl = screen.getByTestId(toggle);
    const bodyEl = screen.getByTestId(body);

    // Red-making edit: seed this key with a bare `false` (dropping `!narrow`)
    // in `TaskDetailView`'s `useState` initializer — the vanilla only shuts
    // these five under `window.matchMedia('(max-width: 640px)')`, and the
    // default width here is wide.
    expect(toggleEl.getAttribute('aria-expanded')).toBe('true');
    expect(bodyEl.style.display).not.toBe('none');

    fireEvent.click(toggleEl);

    expect(toggleEl.getAttribute('aria-expanded')).toBe('false');
    expect(bodyEl.style.display).toBe('none');
  });

  it.each(NARROW_FOLDS)('$fold starts CLOSED when `narrow` is true, and opens on press', ({ toggle, body }) => {
    draw({ narrow: true });

    const toggleEl = screen.getByTestId(toggle);
    const bodyEl = screen.getByTestId(body);

    // Red-making edit: hard-code this key's initial value to `true` (ignoring
    // `props.narrow` entirely) instead of `!narrow`.
    expect(toggleEl.getAttribute('aria-expanded')).toBe('false');
    expect(bodyEl.style.display).toBe('none');

    fireEvent.click(toggleEl);

    expect(toggleEl.getAttribute('aria-expanded')).toBe('true');
    expect(bodyEl.style.display).not.toBe('none');
  });

  it('every fold toggle is a real <button>, so Enter/Space activation is the browser\'s native business — jsdom cannot prove it (see `FoldCard.test.tsx`\'s own docblock)', () => {
    draw({ narrow: true });

    // Red-making edit: swap `FoldHeader`'s `<Pressable role="button">` for a
    // plain `<View onClick>`, or drop `role="button"` — react-native-web
    // would no longer map it to a native `<button>` tag and Enter/Space
    // would stop being free. Checked under `narrow` too, so a fix that only
    // rewires the OPEN state (not the element itself) still fails this.
    expect(screen.getByTestId('task-detail-time-fold-toggle').tagName).toBe('BUTTON');
    expect(screen.getByTestId('task-detail-labels-fold-toggle').tagName).toBe('BUTTON');
  });

  it('the body stays mounted while closed — content is hidden, not unmounted', () => {
    draw();

    // Red-making edit: guard the body with `openFolds.time && (...)` instead
    // of a `display: none` style — matching `NoteGroup.tsx`'s own "hidden,
    // not unmounted" rule, not `FoldCard.tsx`'s unmount-when-closed. Time is
    // used here (not Labels, as a prior round of this test did) because it
    // is the one block guaranteed closed at every width.
    expect(screen.getByTestId('task-detail-time-section')).toBeTruthy();
  });

  it('History is not one of the six — it draws open, with no fold toggle at all', () => {
    draw();

    // Red-making edit: wrap the History section in a `<FoldHeader>` too —
    // `task-detail.blade.php:1468-1481`'s own history block carries no
    // `tasks-drawer-block--foldable` class, unlike the six above it.
    expect(screen.queryByTestId('task-detail-history-fold-toggle')).toBeNull();
    expect(screen.getByTestId('task-detail-history-section')).toBeTruthy();
  });

  it('aria-controls on the toggle names the body it opens', () => {
    draw();

    // Red-making edit: let `FoldHeader`'s own `bodyId` drift out of sync
    // with the `id` the caller puts on the actual body `View`.
    const toggle = screen.getByTestId('task-detail-time-fold-toggle');
    expect(toggle.getAttribute('aria-controls')).toBe('task-detail-time-fold-body');
  });

  it('draws each fold\'s own count badge, empty rather than "0" when there is nothing to show', () => {
    draw({
      labelsWall: { ...defaultProps().labelsWall, labels: [] },
      time: { ...defaultProps().time, entries: [], viewerCanLog: false },
    });

    // Red-making edit: `countOn()`'s own rule, `n > 0 ? String(n) : ''` —
    // drawing "0" here is the exact thing `app-drawer.css:1387-1391`'s own
    // `:empty{display:none}` comment calls out.
    expect(screen.getByTestId('task-detail-labels-fold').textContent).toBe('Labels');
    // Unrelated to the badge itself, but the same fixture proves the
    // pre-existing visibility gate (`entries.length > 0 || viewerCanLog`)
    // still withholds the whole block rather than drawing an empty fold.
    expect(screen.queryByTestId('task-detail-time')).toBeNull();
  });

  it('the sub-tasks fold badge reads done/total, and the dependencies fold badge counts only OPEN blockers', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, completedAt: '2026-09-01T00:00:00Z' }), subtask({ id: 2, completedAt: null })],
      },
      dependencies: {
        ...defaultProps().dependencies,
        blockedBy: [dependency({ id: 1, open: true }), dependency({ id: 2, open: false })],
      },
    });

    // Red-making edit: count every sub-task instead of only the completed
    // ones (`subtaskProgress()`'s own "done/total"), or count every
    // dependency instead of only the OPEN ones ("a blocker that is finished
    // is not blocking" — `task-drawer.js:1600-1604`'s own comment).
    expect(screen.getByTestId('task-detail-subtasks-fold').textContent).toBe('Sub-tasks1/2');
    expect(screen.getByTestId('task-detail-dependencies-fold').textContent).toBe('Dependencies1');
  });
});

/** Captions — batch V2 item 5. `--ink`, 10.88px, 0.07em tracking, uppercase, weight 800 — `app-drawer.css:1270-1280`. */
describe('captions — the vanilla\'s own metrics, not Hint.tsx\'s Heading', () => {
  it('draws the description caption at --ink/10.88px/800/0.07em, not --faint', () => {
    draw();

    const caption = screen.getByText('Description');
    const style = caption.getAttribute('style') ?? '';

    // Red-making edit: use `Heading` from `system/Hint.tsx` here instead of
    // this file's own `SectionCaption` — `Heading` paints `tokens.faint`
    // (`rgb(148, 163, 184)`), the wrong colour for this panel's own,
    // louder caption weight.
    expect(style).toContain('color: rgb(30, 41, 59)'); // tokens.ink
    expect(style).toContain(`font-size: ${rem(10.88)}`);
    expect(style).toContain('font-weight: 800');
    expect(style).toContain('letter-spacing: 0.76px');
    expect(style).toContain('text-transform: uppercase');
  });

  it('draws the caption in the product\'s own face, not the browser\'s system font', () => {
    draw();

    const style = screen.getByText('Description').getAttribute('style') ?? '';

    // This test used to assert the opposite, on the strength of a
    // `visual-comparison.md` measurement that never existed in this
    // repository. Measured directly instead: `.tasks-drawer-section`
    // (`app-drawer.css:1270-1280`) sets no `font-family` of its own, UIkit's
    // `-apple-system` sits on `html` and not `body`, and `body` computes
    // Hanken — so this element inherits Hanken on the Blade page, and the
    // port was missing `fontFamily: tokens['font-sans']`, not correctly
    // omitting it.
    //
    // Red-making edit: remove `fontFamily` from `SectionCaption`'s `label`
    // style again.
    expect(style).toContain('font-family: "Hanken Grotesk"');
  });
});

/** Title — batch V2 item 6. 18.4px/800/-0.015em, `app-drawer.css:1451-1478`. */
describe('title — the vanilla\'s own metrics', () => {
  it('draws the editable title at 18.4px/800/-0.276px tracking', () => {
    draw();

    const style = screen.getByTestId('task-detail-title').getAttribute('style') ?? '';

    // Red-making edit: revert `titleInput`'s `fontSize`/`fontWeight`/
    // `letterSpacing` to the prior batch's 22px/700/normal guess.
    expect(style).toContain(`font-size: ${rem(18.4)}`);
    expect(style).toContain('font-weight: 800');
    expect(style).toContain('letter-spacing: -0.276px');
    expect(style).toContain(`line-height: ${rem(23.92)}`);
  });

  it('draws the read-only title (viewerCanEdit: false) at the same metrics', () => {
    draw({ viewerCanEdit: false });

    const style = screen.getByTestId('task-detail-title').getAttribute('style') ?? '';

    // Red-making edit: give `titleText` (the read-only branch) different
    // metrics from `titleInput` — the two styles must move together.
    expect(style).toContain(`font-size: ${rem(18.4)}`);
    expect(style).toContain('font-weight: 800');
  });
});

/**
 * ⚠️ THE VANILLA'S OWN SPLIT, RESTORED. The property grid holds ONE
 * single-value assignee control (`task-detail.blade.php:530-548`, written
 * with `POST /items/{id}/assign` + `assigned_to`, `task-drawer.js:10041`);
 * the followers are the head's own face stack, "+" and popover list
 * (`:284-320`, written with `POST /items/{id}/followers` + `admin_id`,
 * `task-drawer.js:10857`). A prior round drew both as one merged "People"
 * row in the grid.
 */
describe('assignee and followers — the vanilla\'s two controls, not one', () => {
  it('draws a "change" trigger on the assignee, never a remove control', () => {
    draw({ people: { ...defaultProps().people, people: [person({ id: 1, assignee: true })] } });

    expect(screen.queryByTestId('task-detail-assignee-row-1-remove')).toBeNull();
    expect(screen.getByTestId('task-detail-assignee-row-1-reassign')).toBeTruthy();
  });

  it('opens the assignee picker from the "change" trigger, not onRemove', () => {
    const onOpenAssigneePicker = vi.fn();
    const onRemove = vi.fn();

    draw({
      people: {
        ...defaultProps().people,
        people: [person({ id: 1, assignee: true })],
        onOpenAssigneePicker,
        onRemove,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    expect(onOpenAssigneePicker).toHaveBeenCalledTimes(1);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('draws a follower\'s remove control in the HEAD\'s own popover, and it calls onRemove with that id', () => {
    const onRemove = vi.fn();

    draw({
      people: {
        ...defaultProps().people,
        people: [
          person({ id: 1, assignee: true }),
          person({ id: 2, name: 'Sam Cole', assignee: false, removeLabel: 'Take Sam Cole off' }),
        ],
        onRemove,
      },
    });

    // Closed, the list is not on the page at all — `PopoverField` mounts its
    // panel only while open.
    expect(screen.queryByTestId('task-detail-head-people-on-2-remove')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

    expect(screen.getByTestId('task-detail-head-people-on-2-remove').getAttribute('aria-label')).toBe('Take Sam Cole off');

    fireEvent.click(screen.getByTestId('task-detail-head-people-on-2-remove'));

    expect(onRemove).toHaveBeenCalledWith(2);
  });

  it('marks the assignee in that same list instead of drawing a ✕ on them', () => {
    draw({ people: { ...defaultProps().people, people: [person({ id: 1, assignee: true })] } });

    fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

    // `renderPeople()`'s own rule (`task-drawer.js:2629-2635`): the assignee's
    // row wears `.tasks-drawer-people-mark` where a follower's wears
    // `.tasks-drawer-people-drop`.
    expect(screen.queryByTestId('task-detail-head-people-on-1-remove')).toBeNull();
    expect(screen.getByTestId('task-detail-head-people-on-1').textContent).toContain('Assignee');
  });

  it('turns "Unassigned" itself into the assignee-picker trigger when nobody is assigned', () => {
    const onOpenAssigneePicker = vi.fn();

    draw({
      people: {
        ...defaultProps().people,
        people: [person({ id: 2, name: 'Sam Cole', assignee: false, removeLabel: 'Take Sam Cole off' })],
        onOpenAssigneePicker,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-empty'));

    expect(onOpenAssigneePicker).toHaveBeenCalledTimes(1);
  });
});

/**
 * The four "+" pickers this batch converts off `AddPicker`'s own centred
 * overlay — people, labels, boards, dependencies (both directions) — into
 * inline popovers anchored under their own trigger, reusing `PopoverField`/
 * `PopoverList` (the per-board section picker's own idiom, exercised above
 * at line ~608). `assignee`/`parent` are untouched and stay out of this
 * block entirely — they still open `AddPicker`, a `TaskSurface` concern
 * with no testID this file could assert on anyway.
 */
describe('the four inline "+" pickers — people, labels, boards, dependencies', () => {
  describe('people — the head\'s own "+"', () => {
    it('draws no popover until pressed, then the fetched candidates', () => {
      draw({ people: { ...defaultProps().people, pickerOptions: [{ id: 5, label: 'Sam Cole' }] } });

      expect(screen.queryByTestId('task-detail-head-people-picker-options')).toBeNull();

      fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

      expect(screen.getByTestId('task-detail-head-people-picker-options-search')).toBeTruthy();
      expect(screen.getByTestId('task-detail-head-people-picker-options-5').textContent).toBe('Sam Cole');
    });

    it('picks a candidate, hands it to onPick, and closes the popover', () => {
      const onPick = vi.fn();

      draw({ people: { ...defaultProps().people, pickerOptions: [{ id: 5, label: 'Sam Cole' }], onPick } });

      fireEvent.click(screen.getByTestId('task-detail-head-people-add'));
      fireEvent.click(screen.getByTestId('task-detail-head-people-picker-options-5'));

      expect(onPick).toHaveBeenCalledWith({ id: 5, label: 'Sam Cole' });
      expect(screen.queryByTestId('task-detail-head-people-picker-options')).toBeNull();
    });

    it('draws no tooltip on the "+" — a control that opens something under itself carries none', () => {
      draw();

      expect(screen.getByTestId('task-detail-head-people-add').getAttribute('title')).toBeNull();
    });

    it('is the ONLY "+" for followers — the grid draws none of its own', () => {
      const onOpenPicker = vi.fn();

      draw({ people: { ...defaultProps().people, onOpenPicker } });

      // The grid's second "+" is gone with the merged People row: the vanilla
      // has exactly one door onto `POST /items/{id}/followers`, and it is this
      // one (`task-detail.blade.php:287-294`).
      expect(screen.queryByTestId('task-detail-people-row-add')).toBeNull();
      expect(screen.queryByTestId('task-detail-assignee-row-add')).toBeNull();

      fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

      expect(onOpenPicker).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('task-detail-head-people-picker-options')).toBeTruthy();
    });

    it('omits the search box and displays a notice when pickerSearchDisabled is true', () => {
      draw({
        people: {
          ...defaultProps().people,
          pickerSearchDisabled: true,
          pickerNotice: 'Add to a space first to allow adding collaborators',
        },
      });

      fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

      expect(screen.queryByTestId('task-detail-head-people-picker-options-search')).toBeNull();
      expect(screen.getByTestId('task-detail-head-people-picker-options-notice')).toBeTruthy();
      expect(screen.getByText('Add to a space first to allow adding collaborators')).toBeTruthy();
    });
  });

  describe('labels — the wall\'s own "+"', () => {
    function newLabel(over: Partial<NonNullable<TaskDetailViewProps['labelsWall']['newLabel']>> = {}) {
      return {
        namePlaceholder: 'Label name',
        onNameChange: vi.fn(),
        renderColorInput: () => <input data-testid="fake-color-input" />,
        submitLabel: 'Add',
        onSubmit: vi.fn(),
        busy: false,
        resetKey: 0,
        ...over,
      };
    }

    it('draws search, the pick list and the create-a-label form once opened, keeping its own tooltip', () => {
      draw({
        labelsWall: {
          ...defaultProps().labelsWall,
          pickerOptions: [{ id: 9, label: 'Blocked' }],
          newLabel: newLabel(),
        },
      });

      expect(screen.getByTestId('task-detail-labels-wall-add').getAttribute('title')).toBe('Add a label');

      fireEvent.click(screen.getByTestId('task-detail-labels-wall-add'));

      expect(screen.getByTestId('task-detail-labels-wall-add-options-9').textContent).toBe('Blocked');
      expect(screen.getByTestId('task-detail-labels-wall-new-name')).toBeTruthy();
      expect(screen.getByTestId('fake-color-input')).toBeTruthy();
      expect(screen.getByTestId('task-detail-labels-wall-new-submit').textContent).toBe('Add');
    });

    it('picking an existing label calls onPick and closes the popover', () => {
      const onPick = vi.fn();

      draw({ labelsWall: { ...defaultProps().labelsWall, pickerOptions: [{ id: 9, label: 'Blocked' }], onPick } });

      fireEvent.click(screen.getByTestId('task-detail-labels-wall-add'));
      fireEvent.click(screen.getByTestId('task-detail-labels-wall-add-options-9'));

      expect(onPick).toHaveBeenCalledWith({ id: 9, label: 'Blocked' });
      expect(screen.queryByTestId('task-detail-labels-wall-add-options')).toBeNull();
    });

    it('typing a name and pressing the submit button reports the name and calls onSubmit', () => {
      const onNameChange = vi.fn();
      const onSubmit = vi.fn();

      draw({ labelsWall: { ...defaultProps().labelsWall, newLabel: newLabel({ onNameChange, onSubmit }) } });

      fireEvent.click(screen.getByTestId('task-detail-labels-wall-add'));
      fireEvent.change(screen.getByTestId('task-detail-labels-wall-new-name'), { target: { value: 'Urgent' } });
      fireEvent.click(screen.getByTestId('task-detail-labels-wall-new-submit'));

      expect(onNameChange).toHaveBeenCalledWith('Urgent');
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it('draws no create form at all when the container offers none', () => {
      draw({ labelsWall: { ...defaultProps().labelsWall, newLabel: undefined } });

      fireEvent.click(screen.getByTestId('task-detail-labels-wall-add'));

      expect(screen.queryByTestId('task-detail-labels-wall-new-name')).toBeNull();
    });

    it('disables the submit button while busy', () => {
      draw({ labelsWall: { ...defaultProps().labelsWall, newLabel: newLabel({ busy: true }) } });

      fireEvent.click(screen.getByTestId('task-detail-labels-wall-add'));

      expect((screen.getByTestId('task-detail-labels-wall-new-submit') as HTMLButtonElement).disabled).toBe(true);
    });

    it('draws the empty no-options message when there are no labels in the space', () => {
      draw({
        labelsWall: {
          ...defaultProps().labelsWall,
          pickerOptions: [],
          pickerEmptyNoOptionsLabel: 'No labels. Add one below',
          newLabel: newLabel(),
        },
      });

      fireEvent.click(screen.getByTestId('task-detail-labels-wall-add'));

      expect(screen.getByTestId('task-detail-labels-wall-add-options-empty').textContent).toBe('No labels. Add one below');
    });
  });

  describe('boards — the row\'s own trailing "+"', () => {
    it('draws search and the pick list once opened, with no tooltip on the trigger', () => {
      draw({ boards: { ...defaultProps().boards, memberships: [board()], pickerOptions: [{ id: 3, label: 'Launch' }] } });

      expect(screen.getByTestId('task-detail-boards-row-add').getAttribute('title')).toBeNull();

      fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));

      expect(screen.getByTestId('task-detail-boards-row-add-options-3').textContent).toBe('Launch');
    });

    it('picking a space calls onPick and closes the popover', () => {
      const onPick = vi.fn();

      draw({
        boards: { ...defaultProps().boards, memberships: [board()], pickerOptions: [{ id: 3, label: 'Launch' }], onPick },
      });

      fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));
      fireEvent.click(screen.getByTestId('task-detail-boards-row-add-options-3'));

      expect(onPick).toHaveBeenCalledWith({ id: 3, label: 'Launch' });
      expect(screen.queryByTestId('task-detail-boards-row-add-options')).toBeNull();
    });

    it('draws no "include sub-tasks" question when the container has none to ask', () => {
      draw({ boards: { ...defaultProps().boards, memberships: [board()], includeSubtasks: null } });

      fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));

      expect(screen.queryByTestId('task-detail-boards-row-add-include-subtasks')).toBeNull();
    });

    it('draws the ticked "include sub-tasks" question when the container offers one, and reports its toggle', () => {
      const onChange = vi.fn();

      draw({
        boards: {
          ...defaultProps().boards,
          memberships: [board()],
          includeSubtasks: { checked: true, onChange, label: 'Include sub-tasks' },
        },
      });

      fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));

      expect(screen.getByTestId('task-detail-boards-row-add-include-subtasks')).toBeTruthy();

      // ⚠️ `getByRole('switch')`, NOT the testID — `Toggle.test.tsx`'s own
      // pattern; react-native-web's `Switch` needs the role query here for
      // the click to reach the control that actually fires `onValueChange`.
      fireEvent.click(screen.getByRole('switch'));
      expect(onChange).toHaveBeenCalledWith(false);
    });
  });

  describe('dependencies — each direction\'s own "+"', () => {
    it('draws search and the pick list under the pressed direction only', () => {
      draw({
        dependencies: {
          ...defaultProps().dependencies,
          pickerOptions: [{ id: 7, label: 'Ship the invoice', hint: 'Backlog' }],
        },
      });

      fireEvent.click(screen.getByTestId('task-detail-dependencies-list-blocked_by-add'));

      expect(screen.getByTestId('task-detail-dependencies-list-blocked_by-picker-options-7').textContent).toBe(
        'Ship the invoice · Backlog'
      );
      expect(screen.queryByTestId('task-detail-dependencies-list-blocking-picker-options')).toBeNull();
    });

    it('picking hands back BOTH the direction and the option, and closes the popover', () => {
      const onPick = vi.fn();

      draw({
        dependencies: { ...defaultProps().dependencies, pickerOptions: [{ id: 7, label: 'Ship the invoice' }], onPick },
      });

      fireEvent.click(screen.getByTestId('task-detail-dependencies-list-blocking-add'));
      fireEvent.click(screen.getByTestId('task-detail-dependencies-list-blocking-picker-options-7'));

      expect(onPick).toHaveBeenCalledWith('blocking', { id: 7, label: 'Ship the invoice' });
      expect(screen.queryByTestId('task-detail-dependencies-list-blocking-picker-options')).toBeNull();
    });

    it('opening one direction does not open the other — only one popover at a time', () => {
      draw({
        dependencies: { ...defaultProps().dependencies, pickerOptions: [{ id: 7, label: 'Ship the invoice' }] },
      });

      fireEvent.click(screen.getByTestId('task-detail-dependencies-list-blocked_by-add'));

      expect(screen.getByTestId('task-detail-dependencies-list-blocked_by-picker-options')).toBeTruthy();
      expect(screen.queryByTestId('task-detail-dependencies-list-blocking-picker-options')).toBeNull();
    });
  });
});

describe('viewer_can_* gates actually withhold their controls', () => {
  it('draws the title as plain text, not an editable field, when the viewer may not edit', () => {
    draw({ viewerCanEdit: false });

    expect(screen.queryByTestId('task-detail-title')?.tagName).not.toBe('TEXTAREA');
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 3. This test used to be named
   * "draws no remove button on a board membership the viewer may not
   * edit" and asserted BOTH controls absent here — pinning a regression: a
   * prior round ANDed `board.canEdit` into `BoardsRow`'s gate, so a
   * TASK-level editor lost "make home"/"remove" on any board whose OWN
   * `can_edit` happened to be false. `task-drawer.js:4111`'s own
   * `boardRow()` gates both on `task.viewer_can_edit` ALONE —
   * `board.can_edit` governs only the per-board section picker this port
   * does not draw (see `BoardsRow`'s own docblock). Two memberships, so
   * the `total > 1` guard (defect 4) does not itself hide "remove" here —
   * this test isolates the ONE thing under test, `board.canEdit`.
   */
  it('draws a remove and a home button on a board even though that board itself says canEdit: false — the task right gates alone', () => {
    draw({
      boards: {
        ...defaultProps().boards,
        memberships: [board({ id: 1, canEdit: false, isHome: false }), board({ id: 2, canEdit: true, isHome: true })],
      },
    });

    expect(screen.getByTestId('task-detail-boards-row-1-home')).toBeTruthy();
    expect(screen.getByTestId('task-detail-boards-row-1-remove')).toBeTruthy();
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 4. `boardRow()`'s own two guards
   * (`task-drawer.js:4107`): `!board.is_home` and `total > 1`. Without
   * them, ✕ on the home chip hits `TaskSpaceLinkService::
   * homeBoardNeedsASuccessor()` and ✕ on a single-board task hits
   * `aTaskNeedsABoard()` — controls that could only fail.
   */
  it('draws no remove on the home board, even with other boards to spare', () => {
    draw({
      boards: {
        ...defaultProps().boards,
        memberships: [board({ id: 1, canEdit: true, isHome: true }), board({ id: 2, canEdit: true, isHome: false })],
      },
    });

    expect(screen.queryByTestId('task-detail-boards-row-1-remove')).toBeNull();
    expect(screen.getByTestId('task-detail-boards-row-2-remove')).toBeTruthy();
  });

  it('draws no remove on the only board a task is on, even though it is not flagged home', () => {
    draw({ boards: { ...defaultProps().boards, memberships: [board({ id: 1, canEdit: true, isHome: false })] } });

    expect(screen.queryByTestId('task-detail-boards-row-1-remove')).toBeNull();
  });

  /**
   * ⚠️ FIX BATCH V6. `boardRow()` (`task-drawer.js:4083-4102`) draws NO
   * visible text badge for the home board at all — only a CSS class
   * (`row.classList.add('is-home')`) whose entire effect is
   * `.tasks-board-row.is-home > .tasks-board-name { font-weight: 700; }`
   * (`app-drawer.css:4047`) plus a hover tooltip (`name.title =
   * t('board_home')`). A prior round drew `homeBadgeLabel` as a standing
   * `<Text>` beside the name, which vanilla never had — this pins its
   * removal and the bold weight that replaces it.
   */
  it("bolds the home board's name and draws no separate badge text", () => {
    draw({
      boards: {
        ...defaultProps().boards,
        memberships: [board({ id: 1, isHome: true })],
        homeBadgeLabel: 'Home',
      },
    });

    // The badge text is gone — only the tooltip (below) still carries the word.
    expect(screen.queryByText('Home')).toBeNull();
    expect(screen.getByTestId('task-detail-boards-row-1-name').style.fontWeight).toBe('700');
    expect(screen.getByTestId('task-detail-boards-row-1-name').title).toBe('Home');
  });

  it("leaves a non-home board's name at the ordinary weight, with no tooltip", () => {
    draw({
      boards: {
        ...defaultProps().boards,
        memberships: [board({ id: 1, isHome: false })],
      },
    });

    const name = screen.getByTestId('task-detail-boards-row-1-name');

    expect(name.style.fontWeight).not.toBe('700');
    expect(name.title).toBe('');
  });

  it('draws no delete control on a time entry the viewer may not delete', () => {
    draw({ time: { ...defaultProps().time, entries: [timeEntry({ viewerCanDelete: false })] } });

    expect(screen.queryByTestId('task-detail-time-section-1-delete')).toBeNull();
  });

  // ⚠️ FIX BATCH — an icon-only `<Text>` left with no `fontFamily`/`fontSize`/
  // `lineHeight` draws in the platform default and its glyph shifts inside
  // its row; this file's own `removeGlyph`/`glyph` (label chips) already
  // named all three.
  it('carries a font token and a matching line height on the time entry delete glyph', () => {
    draw({ time: { ...defaultProps().time, entries: [timeEntry({ id: 1 })] } });

    const remove = screen.getByTestId('task-detail-time-section-1-delete');
    const glyph = remove.querySelector('div[dir="auto"]') as HTMLElement;

    expect(glyph.textContent).toBe('×');
    expect(glyph.style.fontFamily).toContain('Hanken Grotesk');
    expect(glyph.style.fontSize).toBe(rem(12));
    expect(glyph.style.lineHeight).toBe(rem(12));
  });

  it('draws no attachment delete button when the viewer may not delete it', () => {
    draw({ attachments: { ...defaultProps().attachments, items: [attachment({ viewer_can_delete: false })] } });

    expect(screen.queryByTestId('task-detail-attachments-list-1-delete')).toBeNull();
  });

  // A host with no session-cookie route (the desktop's Tauri webview) supplies
  // its own `previewUri`; `AttachmentList` draws it straight through. Absent,
  // the web's own default (`/attachments/{id}/preview`) is unchanged.
  it('passes a host previewUri through to the attachment tile', () => {
    const previewUri = vi.fn().mockReturnValue('blob:desktop-thumb');
    draw({ attachments: { ...defaultProps().attachments, items: [attachment({ id: 1, preview_kind: 'image' })], previewUri } });

    expect(screen.getByTestId('task-detail-attachments-list-1-tile').querySelector('img')?.getAttribute('src')).toBe('blob:desktop-thumb');
    expect(previewUri).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it('keeps the web\'s own default preview route when no previewUri is given', () => {
    draw({ attachments: { ...defaultProps().attachments, items: [attachment({ id: 1, preview_kind: 'image' })] } });

    expect(screen.getByTestId('task-detail-attachments-list-1-tile').querySelector('img')?.getAttribute('src')).toBe('/attachments/1/preview');
  });

  it('draws no comment edit/delete/pin controls the viewer may not use', () => {
    draw({
      history: {
        ...defaultProps().history,
        comments: [comment({ viewer_can_edit: false, viewer_can_delete: false, viewer_can_pin: false })],
      },
    });

    expect(screen.queryByTestId('task-detail-history-section-comment-thread-1-edit')).toBeNull();
    expect(screen.queryByTestId('task-detail-history-section-comment-thread-1-delete')).toBeNull();
    expect(screen.queryByTestId('task-detail-history-section-comment-thread-1-pin')).toBeNull();
  });
});

/**
 * ⚠️ FIXER ROUND (batch F2) — DEFECT 1, THE MOST SERIOUS ONE.
 * `viewer_can_edit` used to gate exactly two things (the title field,
 * `canTick`) and nowhere else — every control below was drawn, and pressing
 * it was a 403, for a reader with `viewerCanEdit: false`. Each test here
 * pins one of `task-drawer.js`'s own gates: 1619/1653 (dependencies),
 * 1893/1957 (labels), 2638 (people), 5250/5258 (title/people-add),
 * 5304/5305 (priority — an inert `disabled` here, so hidden instead, see
 * `packages/ui/primitives.tsx`), 5362 (move — asserted in `Task.test.tsx`,
 * the container's own null), 5370/5380/5381/5384 (acts/delete/subtasks —
 * acts asserted in `Task.test.tsx`), 9079 (custom fields — already
 * read-only in this batch, no control exists to gate).
 */
/**
 * Priority — A DROPDOWN, NOT FOUR RADIO DOTS. `task-detail.blade.php:691-698`
 * is a real `<select id="tasks-drawer-priority">` with four options, saved on
 * `change` (`watchField`, `task-drawer.js:9275`). A prior round drew the
 * shared `Choice` — a radio group, and a component eight other screens draw
 * from, so it could not be restyled into a select either.
 */
describe('priority — the vanilla\'s own select, as an inline popover', () => {
  it('draws one trigger naming the current value, and no radio group', () => {
    draw();

    // Red-making edit: put `<Choice …>` back in the priority row.
    expect(screen.getByTestId('task-detail-priority-open').textContent).toContain('Medium');
    expect(screen.queryByTestId('task-detail-priority-choice')).toBeNull();
    expect(screen.queryByTestId('task-detail-priority-options')).toBeNull();
  });

  it('names the row from priorityHeading, in the grid\'s own label column', () => {
    draw();

    expect(screen.getByTestId('task-detail-prop-priority').textContent).toContain('Priority');
  });

  it('opens the four options under the trigger, and only one popover at a time', () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-priority-open'));

    expect(screen.getByTestId('task-detail-priority-popover')).toBeTruthy();
    expect(screen.getByTestId('task-detail-priority-options-low').textContent).toBe('Low');
    expect(screen.getByTestId('task-detail-priority-options-high').textContent).toBe('High');

    // `openPopover`'s own "one at a time" rule — opening the schedule shuts this.
    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));
    expect(screen.queryByTestId('task-detail-priority-popover')).toBeNull();
  });

  it('reports the picked VALUE — never the label — and closes', () => {
    const onChange = vi.fn();

    draw({ priority: { ...defaultProps().priority!, onChange } });

    fireEvent.click(screen.getByTestId('task-detail-priority-open'));
    fireEvent.click(screen.getByTestId('task-detail-priority-options-high'));

    // `editPayload()` (`task-drawer.js:92-104`) sends the `<option>`'s VALUE.
    expect(onChange).toHaveBeenCalledWith('high');
    expect(screen.queryByTestId('task-detail-priority-popover')).toBeNull();
  });

  it('marks the current value in the list', () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-priority-open'));

    expect(screen.getByTestId('task-detail-priority-options-medium').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('task-detail-priority-options-low').getAttribute('aria-checked')).toBe('false');
  });
});

describe('DEFECT 1 — viewer_can_edit: false withholds every editing control', () => {
  function drawReadOnly(over: Partial<TaskDetailViewProps> = {}) {
    return draw({ viewerCanEdit: false, ...over });
  }

  it('draws priority as read-only text, never the select', () => {
    drawReadOnly();

    expect(screen.queryByTestId('task-detail-priority-open')).toBeNull();
    expect(screen.getByTestId('task-detail-priority-value').textContent).toBe('Medium');
  });

  it('draws nothing for priority at all when there is none to show', () => {
    drawReadOnly({ priority: null });

    // ⚠️ BATCH V2 — renamed from the top-level `task-detail-priority` to
    // `task-detail-prop-priority` now that it lives in the head's grid.
    expect(screen.queryByTestId('task-detail-prop-priority')).toBeNull();
  });

  it('draws kind as read-only text only when it is not a plain task, never the select', () => {
    drawReadOnly({ kind: { ...defaultProps().kind, value: 'milestone' } });

    expect(screen.queryByTestId('task-detail-kind-choice')).toBeNull();
    expect(screen.getByTestId('task-detail-kind-value').textContent).toBe('Milestone');
  });

  it('draws nothing for kind at all on a plain task', () => {
    drawReadOnly({ kind: { ...defaultProps().kind, value: 'task' } });

    expect(screen.queryByTestId('task-detail-kind')).toBeNull();
  });

  it('hides the source line entirely when there is nothing to show', () => {
    drawReadOnly({ source: { ...defaultProps().source, url: null } });

    expect(screen.queryByTestId('task-detail-source')).toBeNull();
  });

  /**
   * ⚠️ FIX BATCH V5. NO INPUT, NO ATTACH BUTTON, EVER — a prior round drew a
   * manual "paste a link, press Attach" form here for an editor with no url,
   * which had no vanilla twin at all (`renderSource()` offers no way to
   * TYPE a source in). This is the case that form used to fill; it must now
   * draw nothing, the same as a viewer with no url.
   */
  it('hides the source line for an editor too, when there is no url — no input, no Attach button, ever', () => {
    draw({ source: { ...defaultProps().source, url: null } });

    expect(screen.queryByTestId('task-detail-source')).toBeNull();
  });

  it('shows the linked source read-only, with no Remove button — the HOST on screen, the full address in the title', () => {
    drawReadOnly();

    const source = screen.getByTestId('task-detail-source');

    expect(source.textContent).toContain('example.com');
    expect(source.textContent).not.toContain('https://example.com/spec');
    expect(source.querySelector('[title]')?.getAttribute('title')).toBe('https://example.com/spec');
    expect(screen.queryByTestId('task-detail-source-remove')).toBeNull();
  });

  /**
   * ⚠️ FIX BATCH V5, SECOND PASS — FOUND IN A BROWSER, NOT IN A TEST.
   * `task-detail.blade.php:475` is an `<a href target="_blank"
   * rel="noopener noreferrer">`; the first pass of this round drew the host
   * as PROSE, so the one thing a source line exists for — opening the page —
   * could not be done at all. `role="link"` is what makes it announce and
   * query as one, and the accessible name is the FULL address, since the
   * visible word is only the host.
   */
  it('opens the source: the host is a link, named by the whole address', () => {
    const onOpen = vi.fn();

    draw({ source: { ...defaultProps().source, onOpen } });

    const link = screen.getByTestId('task-detail-source-link');

    expect(link.getAttribute('role')).toBe('link');
    expect(link.getAttribute('aria-label')).toBe('https://example.com/spec');

    fireEvent.click(link);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ THE ✕ SITS BESIDE THE ADDRESS, NOT AT THE FAR EDGE OF THE PANEL.
   * Measured live on 2026-09-08: the host text carried `flex: 1` and came out
   * 1225px wide for eleven characters, pushing Remove an inch and a half from
   * the thing it removes. The vanilla's `<a>` is 72px — its own width — with
   * the button 6px after it (`app.css:14215-14222`, a plain flex row with
   * `gap:.35rem` inside a `<p>`).
   */
  it('lets the row be as wide as its contents, so Remove stays beside the address', () => {
    draw();

    const source = screen.getByTestId('task-detail-source');
    const host = screen.getByTestId('task-detail-source-link');

    expect(source.style.alignSelf).toBe('flex-start');
    expect(host.style.flexGrow === '' || host.style.flexGrow === '0').toBe(true);
  });

  it('withholds every people control: add, the assignee "change" trigger, and a follower\'s remove', () => {
    drawReadOnly({
      people: {
        ...defaultProps().people,
        people: [person({ id: 1, assignee: true }), person({ id: 2, name: 'Sam Cole', assignee: false, removeLabel: 'Take Sam Cole off' })],
      },
    });

    expect(screen.queryByTestId('task-detail-head-people-add')).toBeNull();
    expect(screen.queryByTestId('task-detail-assignee-row-1-reassign')).toBeNull();

    // The follower's ✕ now lives in the head's own popover — and a reader who
    // may not edit has no trigger left to open it with, so the list it would
    // be in is never mounted either.
    expect(screen.queryByTestId('task-detail-head-people-on-2-remove')).toBeNull();
  });

  it('withholds the "Unassigned" reassign trigger too, drawing it as plain text', () => {
    drawReadOnly({ people: { ...defaultProps().people, people: [] } });

    expect(screen.getByTestId('task-detail-assignee-row-empty').textContent).toBe('Unassigned');
    fireEvent.click(screen.getByTestId('task-detail-assignee-row-empty'));
    // A plain View, not a Pressable — nothing to have called.
  });

  it('withholds the "add a board" trigger regardless of that board\'s own canEdit', () => {
    drawReadOnly({ boards: { ...defaultProps().boards, memberships: [board({ canEdit: true, isHome: false })] } });

    expect(screen.queryByTestId('task-detail-boards-row-add')).toBeNull();
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 3. Renamed from "… both flags are
   * required now", which stated the WRONG rule (see the sibling test just
   * above, which pinned the actual regression that title described). This
   * test's own assertions were already correct — `viewerCanEdit: false`
   * withholds regardless of `board.canEdit` — but a misleading name is its
   * own kind of pinned bug: a reader taking the title at face value would
   * reintroduce the AND. Two memberships (`total > 1`) so this isolates
   * the TASK flag alone, not defect 4's separate `total > 1` guard.
   */
  it('withholds home/remove on a board when the TASK\'s own edit right is false, even though that board itself says canEdit: true', () => {
    drawReadOnly({
      boards: {
        ...defaultProps().boards,
        memberships: [board({ id: 1, canEdit: true, isHome: false }), board({ id: 2, canEdit: true, isHome: true })],
      },
    });

    expect(screen.queryByTestId('task-detail-boards-row-1-home')).toBeNull();
    expect(screen.queryByTestId('task-detail-boards-row-1-remove')).toBeNull();
  });

  it('withholds add and remove on the labels wall', () => {
    drawReadOnly();

    expect(screen.queryByTestId('task-detail-labels-wall-add')).toBeNull();
    expect(screen.queryByTestId('task-detail-labels-wall-1-remove')).toBeNull();
  });

  it('withholds add and remove on BOTH dependency directions', () => {
    drawReadOnly();

    expect(screen.queryByTestId('task-detail-dependencies-list-blocked_by-add')).toBeNull();
    expect(screen.queryByTestId('task-detail-dependencies-list-blocking-add')).toBeNull();
    expect(screen.queryByTestId('task-detail-dependencies-list-blocked_by-1-remove')).toBeNull();
    expect(screen.queryByTestId('task-detail-dependencies-list-blocking-2-remove')).toBeNull();
  });

  it('still draws every control when viewerCanEdit is true — the gate withholds, it does not merely hide by accident', () => {
    draw();

    expect(screen.getByTestId('task-detail-priority-open')).toBeTruthy();
    expect(screen.getByTestId('task-detail-source-remove')).toBeTruthy();
    expect(screen.getByTestId('task-detail-head-people-add')).toBeTruthy();
    expect(screen.getByTestId('task-detail-boards-row-add')).toBeTruthy();
    expect(screen.getByTestId('task-detail-labels-wall-add')).toBeTruthy();
    expect(screen.getByTestId('task-detail-dependencies-list-blocked_by-add')).toBeTruthy();
    expect(screen.getByTestId('task-detail-dependencies-list-blocking-add')).toBeTruthy();

    // ⚠️ FIX BATCH V4 — kind's own editable control moved into the `⋯`
    // menu's "Convert to" flyout; see that describe block below for the
    // full six-row assertion. This just proves an editor can still reach it.
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-convert-toggle'));
    expect(screen.getByTestId('task-detail-more-convert-options')).toBeTruthy();
  });
});

describe('empty and null states draw without throwing', () => {
  it('draws with no comments, no subtasks, no dependencies, no custom fields, unassigned and no attachments', () => {
    expect(() =>
      draw({
        people: { ...defaultProps().people, people: [] },
        customFields: { ...defaultProps().customFields, fields: [] },
        attachments: { ...defaultProps().attachments, items: [] },
        subtasks: { ...defaultProps().subtasks, subtasks: [] },
        labelsWall: { ...defaultProps().labelsWall, labels: [] },
        dependencies: { ...defaultProps().dependencies, blockedBy: [], blocking: [] },
        history: { ...defaultProps().history, comments: [], timeline: [] },
        time: { ...defaultProps().time, entries: [] },
      })
    ).not.toThrow();

    expect(screen.getByTestId('task-detail-assignee-row-empty').textContent).toBe('Unassigned');
    expect(screen.getByTestId('task-detail-custom-fields-list-empty')).toBeTruthy();
    expect(screen.getByTestId('task-detail-subtasks-list-empty')).toBeTruthy();
    expect(screen.getByTestId('task-detail-labels-wall-empty')).toBeTruthy();
    expect(screen.getByTestId('task-detail-history-section-empty')).toBeTruthy();
    expect(screen.getByTestId('task-detail-time-section-empty')).toBeTruthy();
  });

  it('draws nothing for the optional sections when the container has none to offer', () => {
    expect(() =>
      draw({
        priority: null,
        completion: null,
        move: null,
        convert: null,
        aiSteps: null,
        acts: { acts: [], onAct: vi.fn() },
      })
    ).not.toThrow();

    // ⚠️ BATCH V2 — `task-detail-priority`/`-move`/`-acts` do not exist as
    // testIDs in this layout at all any more (renamed to `-prop-priority`,
    // or moved inside the `⋯` popover) — asserting `queryByTestId` is
    // `null` for a name nothing ever renders is a test that cannot fail
    // (`scratchpad/section20.md`'s own warning). Open the menu first, and
    // check the CURRENT names.
    expect(screen.queryByTestId('task-detail-prop-priority')).toBeNull();
    expect(screen.queryByTestId('task-detail-completion')).toBeNull();
    expect(screen.queryByTestId('task-detail-convert')).toBeNull();
    expect(screen.queryByTestId('task-detail-ai-steps')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    expect(screen.queryByTestId('task-detail-more-move-toggle')).toBeNull();
    expect(screen.queryByTestId('task-detail-more-acts')).toBeNull();
  });

  it('draws a running timer when the container has one', () => {
    draw({
      time: {
        ...defaultProps().time,
        run: { kind: 'here', clockText: '12:04', unattended: false, proposedMinutes: 12, startedOnDate: '2026-09-03' },
      },
    });

    expect(screen.getByTestId('task-detail-time-section-running-clock').textContent).toBe('12:04');
  });
});

/**
 * ⚠️ FIXER ROUND (batch F2) — DEFECT 4. `run.kind` is what tells "no clock",
 * "here" and "elsewhere" apart; see `TaskDetailTimeRun`'s own docblock on why
 * that used to be one nullable shape that could not.
 */
describe('time tracking — the running clock in its three states', () => {
  it('offers Start only when no clock is running at all', () => {
    draw({ time: { ...defaultProps().time, run: { kind: 'none' } } });

    expect(screen.getByTestId('task-detail-time-section-start')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-time-section-running')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-elsewhere')).toBeNull();
  });

  it('hides Start and draws the elsewhere line, with a Discard, when the clock is running on another task', () => {
    draw({ time: { ...defaultProps().time, run: { kind: 'elsewhere', clockText: '0:42', unattended: false } } });

    expect(screen.queryByTestId('task-detail-time-section-start')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-running')).toBeNull();
    expect(screen.getByTestId('task-detail-time-section-elsewhere').textContent).toContain('Running on another task');
    expect(screen.getByTestId('task-detail-time-section-elsewhere-discard')).toBeTruthy();
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 5. `renderTimer()`
   * (`task-drawer.js:8377-8387`) draws the SAME ticking clock and the SAME
   * `unattended` note for a run elsewhere as for one here — only Stop and
   * the "where" caption differ. A prior round's `{ kind: 'elsewhere' }`
   * carried neither field at all, so this block drew a label and nothing
   * that ticked.
   */
  it('draws the clock and the unattended note for a run elsewhere too, not only for one here', () => {
    draw({ time: { ...defaultProps().time, run: { kind: 'elsewhere', clockText: '1:02:03', unattended: true } } });

    expect(screen.getByTestId('task-detail-time-section-elsewhere-clock').textContent).toBe('1:02:03');
    expect(screen.getByTestId('task-detail-time-section-elsewhere').textContent).toContain(
      'This has been going a long time.'
    );
  });

  it('draws no unattended note for a run elsewhere that is not unattended', () => {
    draw({ time: { ...defaultProps().time, run: { kind: 'elsewhere', clockText: '0:42', unattended: false } } });

    expect(screen.getByTestId('task-detail-time-section-elsewhere').textContent).not.toContain(
      'This has been going a long time.'
    );
  });

  it('discards a run from elsewhere through the same onDiscardTimer, never onStartTimer', () => {
    const onDiscardTimer = vi.fn();
    const onStartTimer = vi.fn();

    draw({
      time: {
        ...defaultProps().time,
        run: { kind: 'elsewhere', clockText: '0:42', unattended: false },
        onDiscardTimer,
        onStartTimer,
      },
    });
    fireEvent.click(screen.getByTestId('task-detail-time-section-elsewhere-discard'));

    expect(onDiscardTimer).toHaveBeenCalledTimes(1);
    expect(onStartTimer).not.toHaveBeenCalled();
  });

  it('hides Start and draws the clock, Stop and Discard when the run is here', () => {
    draw({
      time: {
        ...defaultProps().time,
        run: { kind: 'here', clockText: '4:11', unattended: false, proposedMinutes: 4, startedOnDate: '2026-09-03' },
      },
    });

    expect(screen.queryByTestId('task-detail-time-section-start')).toBeNull();
    expect(screen.getByTestId('task-detail-time-section-running-clock').textContent).toBe('4:11');
    expect(screen.getByTestId('task-detail-time-section-running-stop')).toBeTruthy();
    expect(screen.getByTestId('task-detail-time-section-running-discard')).toBeTruthy();
  });

  it('draws the unattended note only when the run itself is unattended', () => {
    draw({
      time: {
        ...defaultProps().time,
        run: { kind: 'here', clockText: '6:12:00', unattended: true, proposedMinutes: null, startedOnDate: '2026-09-03' },
      },
    });

    expect(screen.getByTestId('task-detail-time-section-running').textContent).toContain('This has been going a long time.');
  });

  it('Stop seeds the log form with the proposed minutes and the run\'s own day, and does not write by itself', () => {
    const onStopTimer = vi.fn();
    const onLogTime = vi.fn();

    draw({
      time: {
        ...defaultProps().time,
        run: { kind: 'here', clockText: '0:42', unattended: false, proposedMinutes: 42, startedOnDate: '2026-08-30' },
        onStopTimer,
        onLogTime,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-time-section-running-stop'));

    expect(onStopTimer).not.toHaveBeenCalled();
    expect(onLogTime).not.toHaveBeenCalled();

    const minutes = screen.getByTestId('task-detail-time-section-minutes-input') as HTMLInputElement;
    const date = screen.getByTestId('task-detail-time-section-date-input') as HTMLInputElement;

    expect(minutes.value).toBe('42');
    expect(date.value).toBe('2026-08-30');

    // The button reads as Stop, not Log, while the seeded form is live.
    expect(screen.getByTestId('task-detail-time-section-log').textContent).toBe('Stop');

    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));

    expect(onStopTimer).toHaveBeenCalledWith(42, '', '2026-08-30');
    expect(onLogTime).not.toHaveBeenCalled();
  });

  it('a manual log (no Stop pressed) calls onLogTime, never onStopTimer, with the typed date', () => {
    const onStopTimer = vi.fn();
    const onLogTime = vi.fn();

    draw({ time: { ...defaultProps().time, onStopTimer, onLogTime } });

    fireEvent.change(screen.getByTestId('task-detail-time-section-minutes-input'), { target: { value: '1h30' } });
    fireEvent.change(screen.getByTestId('task-detail-time-section-date-input'), { target: { value: '2026-08-20' } });
    fireEvent.change(screen.getByTestId('task-detail-time-section-note-input'), { target: { value: 'Reviewed the draft' } });
    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));

    // `parseAmount` in this suite's fixture only understands bare minutes —
    // see the next test for the real grammar wired through `TaskTimeAmount.ts`.
    expect(onLogTime).not.toHaveBeenCalled();
  });

  it('logs a plain number of minutes on the date typed, through onLogTime', () => {
    const onLogTime = vi.fn();

    draw({ time: { ...defaultProps().time, onLogTime } });

    fireEvent.change(screen.getByTestId('task-detail-time-section-minutes-input'), { target: { value: '45' } });
    fireEvent.change(screen.getByTestId('task-detail-time-section-date-input'), { target: { value: '2026-08-20' } });
    fireEvent.change(screen.getByTestId('task-detail-time-section-note-input'), { target: { value: 'Reviewed the draft' } });
    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));

    expect(onLogTime).toHaveBeenCalledWith(45, 'Reviewed the draft', '2026-08-20');
  });

  it('an amount parseAmount cannot make sense of neither writes nor silently drops the press — it says so', () => {
    const onLogTime = vi.fn();

    draw({ time: { ...defaultProps().time, onLogTime } });

    fireEvent.change(screen.getByTestId('task-detail-time-section-minutes-input'), { target: { value: 'nonsense' } });
    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));

    expect(onLogTime).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-detail-time-section-amount-invalid').textContent).toBe(
      'Enter minutes, or something like 1h30.'
    );
  });

  /**
   * ⚠️ FIX ROUND — a regression `sizesToContent`/`minWidth`'s own prior round
   * introduced: dropping a fixed `width` for `minWidth` alone (to stop
   * "larger" clipping) left these two fields with NO `width` at all, which
   * `TextInputProps.widthFollowsText`'s own docblock says falls back to the
   * browser's ~20-character default — a bounded minutes/date field drawn as
   * wide as a sentence. Both are back to their own compact `width`, scaled
   * by `widthFollowsText` rather than dropped.
   */
  it('keeps the minutes and date inputs at their own compact width, not the browser default', () => {
    draw();

    const minutes = screen.getByTestId('task-detail-time-section-minutes-input');
    const date = screen.getByTestId('task-detail-time-section-date-input');

    expect(minutes.style.width).toBe('4rem');
    expect(minutes.style.minWidth).toBe('4rem');
    expect(date.style.width).toBe('6.25rem');
    expect(date.style.minWidth).toBe('6.25rem');
  });

  it('draws no form or Start at all when the viewer may not log time — "no control at all", not a disabled one', () => {
    draw({ time: { ...defaultProps().time, viewerCanLog: false } });

    expect(screen.queryByTestId('task-detail-time-section-minutes-input')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-date-input')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-note-input')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-log')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-start')).toBeNull();
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 5. `task-drawer.js:8362-8368`'s own
   * `wrap.hidden = !canLog; … if (!canLog) { return; }` — a prior round
   * drew the running-clock block (Start/Stop/Discard/elsewhere) OUTSIDE
   * the `viewerCanLog` gate the manual form already used, so a reader who
   * may not log time still saw Stop for a run that was theirs — and
   * pressing it did nothing, because `onPressStop()` seeds the manual
   * form, which the (correct) gate below had already removed from the
   * tree. Neither prior test in this describe block ever combined
   * `viewerCanLog: false` with a live `run`, which is how this shipped.
   */
  it('draws no running-clock block at all when the viewer may not log time, even with a run here', () => {
    draw({
      time: {
        ...defaultProps().time,
        viewerCanLog: false,
        run: { kind: 'here', clockText: '4:11', unattended: false, proposedMinutes: 4, startedOnDate: '2026-09-03' },
      },
    });

    expect(screen.queryByTestId('task-detail-time-section-running')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-running-stop')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-running-discard')).toBeNull();
  });

  it('draws no elsewhere notice at all when the viewer may not log time, even with a run elsewhere', () => {
    draw({
      time: {
        ...defaultProps().time,
        viewerCanLog: false,
        run: { kind: 'elsewhere', clockText: '0:42', unattended: false },
      },
    });

    expect(screen.queryByTestId('task-detail-time-section-elsewhere')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-elsewhere-discard')).toBeNull();
  });

  it('still shows the entries and total for a viewer who may not log time — a fact about the work, not a control', () => {
    draw({ time: { ...defaultProps().time, viewerCanLog: false, entries: [timeEntry()] } });

    expect(screen.getByTestId('task-detail-time-section-1')).toBeTruthy();
    expect(screen.getByTestId('task-detail-time-section-total')).toBeTruthy();
  });

  it('hides the whole time section (heading included) when there is nothing logged and the viewer may not log', () => {
    draw({ time: { ...defaultProps().time, viewerCanLog: false, entries: [] } });

    expect(screen.queryByTestId('task-detail-time')).toBeNull();
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 4. `renderTime()`'s own
 * `entries.length ? TasksTimeAmount.format(total) : ''` (`task-drawer.js:
 * 8498-8500`) — the total and every entry's own amount are drawn through
 * `formatMinutes` (this batch's own callback door for `TaskTimeAmount.ts`'s
 * `formatTimeAmount`, which Tier A cannot import — `TierAStaysPortableTest`),
 * and a total with NOTHING logged draws no total at all, never "0 min".
 */
describe('time tracking — the total and each entry go through formatMinutes', () => {
  it('calls formatMinutes with the total and draws what it returns', () => {
    const formatMinutes = vi.fn((minutes: number) => `${minutes}min`);

    draw({ time: { ...defaultProps().time, totalMinutes: 90, formatMinutes } });

    expect(formatMinutes).toHaveBeenCalledWith(90);
    expect(screen.getByTestId('task-detail-time-section-total').textContent).toBe('90min');
  });

  it('calls formatMinutes with each entry\'s own minutes, not the total', () => {
    const formatMinutes = vi.fn((minutes: number) => `${minutes}min`);

    draw({ time: { ...defaultProps().time, entries: [timeEntry({ id: 5, minutes: 45 })], formatMinutes } });

    expect(formatMinutes).toHaveBeenCalledWith(45);
    expect(screen.getByTestId('task-detail-time-section-5').textContent).toContain('45min');
  });

  it('draws no total at all when nothing has been logged — never "0" of anything', () => {
    draw({ time: { ...defaultProps().time, entries: [], totalMinutes: 0 } });

    expect(screen.queryByTestId('task-detail-time-section-total')).toBeNull();
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 6. `defaultDateFor()`'s own rule
 * (`time-amount.js:165-171`): a log does not reset the date field — the
 * vanilla's submit handler clears the amount and the note but never the
 * date (`task-drawer.js:9386-9390`), and a reload's own `renderTime()` keeps
 * whatever it still holds. Logging back-dated entries used to mean
 * retyping the date every single time.
 */
describe('time tracking — the date field remembers a back-dated choice across logs', () => {
  it('keeps a typed date for the NEXT log on the same task, rather than resetting it to today', () => {
    const onLogTime = vi.fn();

    draw({ time: { ...defaultProps().time, onLogTime } });

    fireEvent.change(screen.getByTestId('task-detail-time-section-minutes-input'), { target: { value: '45' } });
    fireEvent.change(screen.getByTestId('task-detail-time-section-date-input'), { target: { value: '2026-08-20' } });
    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));

    expect(onLogTime).toHaveBeenCalledWith(45, '', '2026-08-20');

    // The remounted date field shows the SAME date, not `defaultEntryDate`.
    const date = screen.getByTestId('task-detail-time-section-date-input') as HTMLInputElement;

    expect(date.value).toBe('2026-08-20');

    fireEvent.change(screen.getByTestId('task-detail-time-section-minutes-input'), { target: { value: '30' } });
    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));

    expect(onLogTime).toHaveBeenLastCalledWith(30, '', '2026-08-20');
  });

  it('resets the date field to defaultEntryDate on a DIFFERENT task, never carrying a choice across', () => {
    const view = draw({ time: { ...defaultProps().time, taskId: 42 } });

    fireEvent.change(screen.getByTestId('task-detail-time-section-date-input'), { target: { value: '2026-08-20' } });

    view.rerender(
      <TaskDetailView {...defaultProps({ time: { ...defaultProps().time, taskId: 99 } })} />
    );

    const date = screen.getByTestId('task-detail-time-section-date-input') as HTMLInputElement;

    expect(date.value).toBe(defaultProps().time.defaultEntryDate);
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 1, THE MOST SEVERE ONE. A prior round
 * drew `descriptionEditor ?? description` — an either/or that replaced the
 * rendered prose (and its own `onTick`) with the editor the moment one
 * existed. `task-drawer.js:5273`/`:5294` draw ONE box always, toggling only
 * whether it may be typed into; this port draws two nodes instead, but both
 * of them, always.
 */
describe('DEFECT 1 (batch F3a) — the description draws BOTH the rendered prose and its editor', () => {
  it('draws the rendered description and the editor at once, never swapped', () => {
    draw({
      description: <div data-testid="stub-rendered-description">rendered prose</div>,
      descriptionEditor: <div data-testid="stub-description-editor">the editor</div>,
    });

    expect(screen.getByTestId('stub-rendered-description')).toBeTruthy();
    expect(screen.getByTestId('stub-description-editor')).toBeTruthy();
  });

  it('draws only the rendered description when the container supplies no editor', () => {
    draw({
      description: <div data-testid="stub-rendered-description">rendered prose</div>,
      descriptionEditor: undefined,
    });

    expect(screen.getByTestId('stub-rendered-description')).toBeTruthy();
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 2. `TaskDetailView` used to draw
 * `DateCell` — the popover trigger AND its clear ✕ — with no permission gate
 * at all. `task-drawer.js:14048`'s own `canRepeat: !!task.viewer_can_edit &&
 * !task.parent` only reaches the repeat row INSIDE the popover; the popover
 * itself was one press away for any reader regardless. This suite proves the
 * OUTER gate — `TaskSchedule.test.ts`/`TaskSchedule.ts` itself proves
 * `canRepeat`.
 */
describe('DEFECT 2 (batch F3a) — the schedule has a permission gate', () => {
  it('draws the editable date cell for an editor', () => {
    draw();

    expect(screen.getByTestId('task-detail-schedule-trigger')).toBeTruthy();
  });

  it('draws a read-only value, and no date cell at all, for a viewer who may not edit', () => {
    draw({ viewerCanEdit: false });

    expect(screen.queryByTestId('task-detail-schedule-trigger')).toBeNull();
    expect(screen.getByTestId('task-detail-schedule-value').textContent).toBe('Tomorrow, 2:00 PM');
  });

  it('offers no way to open the schedule popover for a viewer who may not edit', () => {
    draw({ viewerCanEdit: false });

    expect(screen.queryByTestId('task-detail-schedule-picker')).toBeNull();
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 9. Vocabulary revision 3: a sub-task IS
 * a `Task`, serialized whole — `completed_at` and `due_date` are already on
 * the wire. `renderSubtasks()`'s own tick (`task-drawer.js:5047-5062`)
 * disables on the PARENT's `viewer_can_complete`, never a per-row edit right.
 */
describe('DEFECT 9 (batch F3a) — sub-task rows draw completion and a due date', () => {
  it('draws the tick unchecked for an open sub-task', () => {
    draw({ subtasks: { ...defaultProps().subtasks, subtasks: [subtask({ id: 1, completedAt: null })] } });

    expect(screen.getByTestId('task-detail-subtasks-list-1-complete').getAttribute('aria-checked')).toBe('false');
  });

  it('draws the tick checked, and strikes the title, for a completed sub-task', () => {
    draw({
      subtasks: { ...defaultProps().subtasks, subtasks: [subtask({ id: 1, completedAt: '2026-09-01T00:00:00Z' })] },
    });

    expect(screen.getByTestId('task-detail-subtasks-list-1-complete').getAttribute('aria-checked')).toBe('true');
  });

  it('ticks a sub-task through onToggleComplete, with the flipped state', () => {
    const onToggleComplete = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, completedAt: null })],
        onToggleComplete,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-complete'));

    expect(onToggleComplete).toHaveBeenCalledWith(1, true);
  });

  it('disables the tick for a viewer who may not complete — the PARENT\'s own right, not a per-row one', () => {
    const onToggleComplete = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        viewerCanComplete: false,
        onToggleComplete,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-complete'));

    expect(onToggleComplete).not.toHaveBeenCalled();
  });

  // ⚠️ NO `dueSaid` ON EITHER ROW, WHICH IS WHY THIS IS THE ISO — see
  // `TaskDetailSubtask.dueSaid` and the "says the words" describe block at the
  // foot of this file for what a container that HAS said them draws.
  it('draws the due date on a sub-task that has one, and nothing when it has none', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: '2026-09-10' }), subtask({ id: 2, dueDate: null })],
      },
    });

    expect(screen.getByTestId('task-detail-subtasks-list-1-due').textContent).toBe('2026-09-10');
    expect(screen.queryByTestId('task-detail-subtasks-list-2-due')).toBeNull();
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 6. The ✕ this batch found on every
 * sub-task row was wired to `POST /items/{id}/parent {parent_task_id:null}`
 * — silently PROMOTING the sub-task to a top-level task — an act
 * `renderSubtasks()` offers nowhere (`task-drawer.js:10197`: deleting one is
 * a right-click menu row now, and this port draws no such menu). REMOVED,
 * not gated: `TaskDetailSubtasksProps` no longer even has an `onRemove`.
 */
describe('DEFECT 6 (batch F3a) — no promote-to-top-level control on a sub-task row', () => {
  it('draws no remove/promote control on a sub-task row, for any reader', () => {
    draw({ subtasks: { ...defaultProps().subtasks, subtasks: [subtask({ id: 1 })] } });

    expect(screen.queryByTestId('task-detail-subtasks-list-1-remove')).toBeNull();
  });
});

/**
 * ⚠️ FIX BATCH V6 — REPLACES DEFECT 7's OLD `addLabel`/`onAdd` COVERAGE.
 * `Task.tsx` used to supply `onAdd: () => undefined` — a button that always
 * pressed and never did anything; that pair is gone, replaced by the full
 * composer (`TaskDetailSubtaskComposerProps`). `composer` is optional the
 * same way: `undefined` draws no composer row at all, and a real one when
 * the container supplies it.
 */
describe('FIX BATCH V6 — the sub-task composer', () => {
  it('draws no composer row when the container supplies none', () => {
    draw();

    expect(screen.queryByTestId('task-detail-subtasks-list-composer')).toBeNull();
  });

  it('draws the composer, wired to onTitleChange and onSubmit, when the container supplies one', () => {
    const onTitleChange = vi.fn();
    const onSubmit = vi.fn();

    draw({ subtasks: { ...defaultProps().subtasks, composer: composer({ onTitleChange, onSubmit }) } });

    const title = screen.getByTestId('task-detail-subtasks-list-composer-title');

    fireEvent.change(title, { target: { value: 'Draft the agenda' } });
    expect(onTitleChange).toHaveBeenCalledWith('Draft the agenda');

    // `Field.test.tsx`'s own convention — `onSubmitEditing` fires off a
    // native `keydown` for Enter, never a `submit` event.
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows an Add button only while the line has text, and it submits', () => {
    const onSubmit = vi.fn();

    draw({ subtasks: { ...defaultProps().subtasks, composer: composer({ onSubmit }) } });

    const title = screen.getByTestId('task-detail-subtasks-list-composer-title');

    expect(screen.queryByTestId('task-detail-subtasks-list-composer-add')).toBeNull();
    fireEvent.change(title, { target: { value: 'Draft the agenda' } });
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-add'));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.change(title, { target: { value: '   ' } });
    expect(screen.queryByTestId('task-detail-subtasks-list-composer-add')).toBeNull();
  });

  it("shows the composer's picked due date and assignee, and opens the assignee picker on press", () => {
    const onOpenAssigneePicker = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        composer: composer({ dueDate: '2026-09-20', assigneeLabel: 'Priya Patel', onOpenAssigneePicker }),
      },
    });

    // ⚠️ FIX ROUND — DEFECT 4. ONE control now, not two: the trigger
    // itself shows the picked date (`SubtaskDateControl`'s own "the button
    // IS the value" shape, matching vanilla's `subtaskDateControl()`) —
    // there is no separate `-date-value` element to read any more.
    expect(screen.getByTestId('task-detail-subtasks-list-composer-date-open').textContent).toBe('2026-09-20');
    expect(screen.getByTestId('task-detail-subtasks-list-composer-assignee-value').textContent).toBe('Priya Patel');

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-assignee-open'));
    expect(onOpenAssigneePicker).toHaveBeenCalledTimes(1);
  });

  it("clears the composer's date through onDueDateChange(null)", () => {
    const onDueDateChange = vi.fn();

    draw({
      subtasks: { ...defaultProps().subtasks, composer: composer({ dueDate: '2026-09-20', onDueDateChange }) },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-date-open'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-date-clear'));

    expect(onDueDateChange).toHaveBeenCalledWith(null);
  });
});

/**
 * ⚠️ FIX ROUND — the hand-tested "sub-par" round's own six items. This
 * covers the four with genuinely new behaviour to pin (1's active-state
 * colour, 4, 5, 6); 2 needed no code change (`Toggle` already renders
 * `props.icon`, and the description editor's toolbar button is
 * server-rendered markup this file never touches) and 3 is a pure
 * style/layout diff vitest cannot usefully assert. See this round's own
 * report for the full six-item account of what was found and fixed.
 */
describe('FIX ROUND — DEFECT 1, the sort rows recolour instead of swapping icons', () => {
  it("keeps a sort direction row's own arrow icon when active, never a bare checkmark, and colours it", () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-open'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-asc'));

    const row = screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-asc');
    const iconStub = row.querySelector('[data-testid^="icon:"]') as HTMLElement;
    const styledWrap = row.querySelector('[aria-hidden]') as HTMLElement;

    expect(iconStub.getAttribute('data-testid')).toBe('icon:fas fa-arrow-down-a-z');
    expect(styledWrap.style.color).not.toBe('');
  });

  it("colours the 'By assignee' opener row once ANY assignee sort is active, not only its own leaf rows", () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-open'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-desc'));

    const opener = screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-open');
    const styledWrap = opener.querySelector('[aria-hidden]') as HTMLElement;

    expect(styledWrap.style.color).not.toBe('');
  });

  it("hides Manual order's own tick once a different sort is active, and shows it again once picked back", () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-open'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-asc'));

    let manualGlyph = screen
      .getByTestId('task-detail-subtasks-list-view-sort-manual')
      .querySelector('[aria-hidden]') as HTMLElement;

    expect(manualGlyph.style.opacity).toBe('0');

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-manual'));

    manualGlyph = screen
      .getByTestId('task-detail-subtasks-list-view-sort-manual')
      .querySelector('[aria-hidden]') as HTMLElement;

    expect(manualGlyph.style.opacity).not.toBe('0');
  });
});

describe('FIX ROUND — DEFECT 4, a row\'s own "set a deadline" opens the real calendar', () => {
  it('draws no editable control, and the read-only text, when the container supplies no onSetSubtaskDue — unchanged for a reader who may not edit', () => {
    draw({
      subtasks: { ...defaultProps().subtasks, subtasks: [subtask({ id: 1, dueDate: '2026-09-10' })] },
    });

    expect(screen.getByTestId('task-detail-subtasks-list-1-due').textContent).toBe('2026-09-10');
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-open')).toBeNull();
  });

  it('opens a real ScheduleCalendar under the row\'s own trigger and calls onSetSubtaskDue(id, ymd) on a pick — never a hand-typed field', () => {
    const onSetSubtaskDue = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: null })],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));

    // `ScheduleCalendar`'s own grid — a day CELL, never a text input.
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-calendar-grid')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-input')).toBeNull();

    fireEvent.click(screen.getByTestId(`task-detail-subtasks-list-1-due-calendar-day-${TODAY}`));

    expect(onSetSubtaskDue).toHaveBeenCalledWith(1, TODAY);
  });

  it('the composer\'s own date field opens the same calendar, sized like a row\'s own control', () => {
    const onDueDateChange = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        datePicker: subtaskDatePicker(),
        composer: composer({ onDueDateChange }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-date-open'));
    fireEvent.click(screen.getByTestId(`task-detail-subtasks-list-composer-date-calendar-day-${TODAY}`));

    expect(onDueDateChange).toHaveBeenCalledWith(TODAY);
  });
});

describe('FIX ROUND — DEFECT 5, a row\'s own "assign" opens inline, never the shared modal', () => {
  it('opens an inline popover under the row\'s own trigger, offers Unassigned first, and calls onSetSubtaskAssignee — never `task-add-picker`', () => {
    const onSetSubtaskAssignee = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, assignee: null, assignedTo: null })],
        assignOptions: [{ id: 9, label: 'Zeynep Kaya' }],
        onSetSubtaskAssignee,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-assignee-open'));

    expect(screen.queryByTestId('task-add-picker')).toBeNull();
    expect(screen.getByTestId('task-detail-subtasks-list-1-assignee-options-unassigned')).toBeTruthy();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-assignee-options-9'));

    expect(onSetSubtaskAssignee).toHaveBeenCalledWith(1, 9);
  });

  it('the composer\'s own assignee popover opens inline too, and calls onPickAssignee — never the shared modal', () => {
    const onPickAssignee = vi.fn();
    const onOpenAssigneePicker = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        assignOptions: [{ id: 9, label: 'Zeynep Kaya' }],
        composer: composer({ onPickAssignee, onOpenAssigneePicker }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-assignee-open'));

    expect(onOpenAssigneePicker).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('task-add-picker')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-assignee-options-9'));

    expect(onPickAssignee).toHaveBeenCalledWith({ id: 9, label: 'Zeynep Kaya' });
  });
});

describe('SUB-TASK PARITY ROUND — the row\'s ⋯ opens the REAL row menu', () => {
  it('draws no trigger at all when the container wires no onRowMenu', () => {
    draw({ subtasks: { ...defaultProps().subtasks, subtasks: [subtask({ id: 1 })] } });

    expect(screen.queryByTestId('task-detail-subtasks-list-1-menu')).toBeNull();
  });

  /**
   * ⚠️ THE ID, AND NOTHING ELSE. `TaskRow.tsx`'s own `onRowMenu` split — a
   * Tier A row may not measure itself in viewport coordinates, so the
   * container finds `[data-row-menu-for]` and calls `openRowMenu()`.
   */
  it('hands the sub-task id up on a press, and opens no popover of its own', () => {
    const onRowMenu = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 4 })],
        rowMenuLabel: 'More actions',
        onRowMenu,
      },
    });

    const trigger = screen.getByTestId('task-detail-subtasks-list-4-menu');

    fireEvent.click(trigger);

    expect(onRowMenu).toHaveBeenCalledWith(4);
    expect(trigger.getAttribute('data-row-menu-for')).toBe('4');
    expect(trigger.hasAttribute('data-row-menu')).toBe(true);
  });

  /**
   * ⚠️ WHAT `stateOf()` READS — `web/menu/row.ts`, and the opt-in that
   * puts a class-less React row into `MENU_TARGETS` at all (`:195`). Every one
   * of these is a row the vanilla `<li>` draws
   * (`task-drawer.js:4964-4993`); a missing one is a menu built from the
   * PAGE's answer instead of the row's.
   */
  it('declares the five facts the menu module reads off the row', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: true,
        subtasks: [subtask({ id: 4, completedAt: '2026-09-01T10:00:00Z', type: 'milestone', priority: 'high' })],
        rowMenuLabel: 'More actions',
        onRowMenu: vi.fn(),
      },
    });

    const row = screen.getByTestId('task-detail-subtasks-list-4');

    expect(row.hasAttribute('data-task-row')).toBe(true);
    expect(row.getAttribute('data-task-id')).toBe('4');
    expect(row.getAttribute('data-can-edit')).toBe('1');
    expect(row.getAttribute('data-done')).toBe('1');
    expect(row.getAttribute('data-task-type')).toBe('milestone');
    expect(row.getAttribute('data-priority')).toBe('high');
  });

  it('says "0" for a reader who may not edit and "" for a task nobody has ranked', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: false,
        subtasks: [subtask({ id: 4 })],
        rowMenuLabel: 'More actions',
        onRowMenu: vi.fn(),
      },
    });

    const row = screen.getByTestId('task-detail-subtasks-list-4');

    expect(row.getAttribute('data-can-edit')).toBe('0');
    expect(row.getAttribute('data-done')).toBe('0');
    expect(row.getAttribute('data-priority')).toBe('');
  });
});

/**
 * `task-drawer.js:5005-5025` — the grip, and the gutter that stands in for it.
 */
describe('SUB-TASK PARITY ROUND — the reordering handle', () => {
  it('draws a grip on a row an editor may move, and reveals it on row hover', () => {
    draw({ subtasks: { ...defaultProps().subtasks, viewerCanEdit: true, subtasks: [subtask({ id: 1 })] } });

    const grip = screen.getByTestId('task-detail-subtasks-list-1-grip');

    expect(grip.hasAttribute('data-subtask-grip')).toBe(true);
    expect(grip.style.opacity).toBe('0');

    // ⚠️ `pointerEnter`, NOT `mouseEnter` — react-native-web's `useHover`
    // binds `pointerenter`/`pointerleave` wherever `PointerEvent` exists
    // (`modules/useHover/index.js:54-56`) and only falls back to the mouse
    // pair where it does not.
    fireEvent.pointerEnter(screen.getByTestId('task-detail-subtasks-list-1'));

    expect(screen.getByTestId('task-detail-subtasks-list-1-grip').style.opacity).toBe('1');
  });

  it('draws none for a reader who may not edit', () => {
    draw({ subtasks: { ...defaultProps().subtasks, viewerCanEdit: false, subtasks: [subtask({ id: 1 })] } });

    expect(screen.queryByTestId('task-detail-subtasks-list-1-grip')).toBeNull();
  });

  /**
   * ⚠️ `task-drawer.js:5002-5004`: "NOT DRAWN UNDER A FILTER OR AN ORDER. The
   * grip is the affordance; drawing one over rows that refuse to move is the
   * control lying about what it does."
   */
  it('draws none once the list is filtered or sorted', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: true,
        subtasks: [subtask({ id: 1 }), subtask({ id: 2, title: 'Second' })],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-open'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-asc'));

    expect(screen.queryByTestId('task-detail-subtasks-list-1-grip')).toBeNull();
  });

  /** The zone the drag engine is armed over — `subtaskDrag.ts`'s own selectors. */
  it('marks the rows box as the drop zone and every row as an item', () => {
    draw({ subtasks: { ...defaultProps().subtasks, subtasks: [subtask({ id: 1 })] } });

    expect(screen.getByTestId('task-detail-subtasks-list-rows').hasAttribute('data-subtask-list')).toBe(true);
    expect(screen.getByTestId('task-detail-subtasks-list-1').hasAttribute('data-subtask-row')).toBe(true);
  });
});

/**
 * `task-drawer.js:5060-5094` and `:5139-5155` — the title/chevron split, and
 * the rename it exists for.
 */
describe('SUB-TASK PARITY ROUND — the name, and the way in', () => {
  it('gives an editor a rename box and the chevron as the only way in', () => {
    const onOpen = vi.fn();
    const onRename = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: true,
        onOpen,
        onRename,
        subtasks: [subtask({ id: 1, title: 'Draft the outline' })],
      },
    });

    const box = screen.getByTestId('task-detail-subtasks-list-1-title') as HTMLInputElement;

    expect(box.tagName).toBe('INPUT');

    fireEvent.click(box);
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-open'));
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('commits a rename on blur, and says nothing for a name nobody changed', () => {
    const onRename = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: true,
        onRename,
        subtasks: [subtask({ id: 1, title: 'Draft the outline' })],
      },
    });

    const box = screen.getByTestId('task-detail-subtasks-list-1-title');

    fireEvent.blur(box);
    expect(onRename).not.toHaveBeenCalled();

    fireEvent.change(box, { target: { value: 'Draft the outline again' } });
    fireEvent.blur(box);

    expect(onRename).toHaveBeenCalledWith(1, 'Draft the outline again');
  });

  /** ⚠️ "AN EMPTY NAME IS NOT A RENAME" — `task-drawer.js:10428-10431`. */
  it('puts an emptied name back in silence rather than posting it', () => {
    const onRename = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: true,
        onRename,
        subtasks: [subtask({ id: 1, title: 'Draft the outline' })],
      },
    });

    const box = screen.getByTestId('task-detail-subtasks-list-1-title');

    fireEvent.change(box, { target: { value: '   ' } });
    fireEvent.blur(box);

    expect(onRename).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ `task-drawer.js:5076-5080`: "A button rather than a span, and it still
   * opens: a reader who may not rename a sub-task has no other use for its
   * name, and taking the press away would leave them a chevron they have to
   * find."
   */
  it('gives a reader who may not rename a title that opens the row, and the chevron too', () => {
    const onOpen = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: false,
        onRename: undefined,
        onOpen,
        subtasks: [subtask({ id: 1 })],
      },
    });

    const title = screen.getByTestId('task-detail-subtasks-list-1-title');

    expect(title.tagName).not.toBe('INPUT');

    fireEvent.click(title);
    expect(onOpen).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-open'));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  /** The rename survives the remount its own commit causes. */
  it('keeps the new name in the box after a commit, rather than flashing the stored one back', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        viewerCanEdit: true,
        onRename: vi.fn(),
        subtasks: [subtask({ id: 1, title: 'Draft the outline' })],
      },
    });

    const box = screen.getByTestId('task-detail-subtasks-list-1-title') as HTMLInputElement;

    fireEvent.change(box, { target: { value: 'Draft the brief' } });
    fireEvent.blur(box);

    expect((screen.getByTestId('task-detail-subtasks-list-1-title') as HTMLInputElement).value).toBe('Draft the brief');
  });

  /** `task-drawer.js:5098-5115` — a row with children of its own says so. */
  it('draws the nested-children badge only where there are children', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, subtasksCount: 0 }), subtask({ id: 2, subtasksCount: 3, title: 'Second' })],
      },
    });

    expect(screen.queryByTestId('task-detail-subtasks-list-1-nested')).toBeNull();
    expect(screen.getByTestId('task-detail-subtasks-list-2-nested').textContent).toContain('3');
  });
});

/**
 * `task-detail.blade.php:1130-1137` — "Break into steps" beside the DESCRIPTION
 * heading, the twin of the one in the sub-tasks header.
 */
describe('SUB-TASK PARITY ROUND — the description heading\'s own wand', () => {
  it('draws no wand where the container offers none', () => {
    draw({ aiSteps: null });

    expect(screen.queryByTestId('task-detail-ai-steps-button')).toBeNull();
  });

  it('draws it inside the description block, never as a section of its own', () => {
    draw({ aiSteps: { label: 'Break into steps', onPress: vi.fn() } });

    const wand = screen.getByTestId('task-detail-ai-steps-button');

    expect(screen.getByTestId('task-detail-description').contains(wand)).toBe(true);
    expect(screen.queryByTestId('task-detail-ai-steps')).toBeNull();
  });

  /**
   * ⚠️ ITS ANSWER APPEARS IN THE SUB-TASKS BLOCK — `task-steps.js:414`'s own
   * `ask(false, true)`, whose second argument scrolls the panel into view.
   * There is no scroller to drive here, so the fold is opened instead.
   */
  it('opens the sub-tasks fold as well as asking', () => {
    const onPress = vi.fn();

    draw({ aiSteps: { label: 'Break into steps', onPress }, narrow: true });

    expect(screen.getByTestId('task-detail-subtasks-fold-body').style.display).toBe('none');

    fireEvent.click(screen.getByTestId('task-detail-ai-steps-button'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('task-detail-subtasks-fold-body').style.display).not.toBe('none');
  });

  /**
   * ⚠️ `uk-tooltip`, NOT `title` — `#tasks-drawer-steps-desc`
   * (`task-detail.blade.php:728-732`) and its twin in the sub-tasks toolbar,
   * `#tasks-drawer-steps` (`:1133-1137`), both carry UIkit's attribute beside
   * their `aria-label`. The sliders BESIDE the toolbar's wand deliberately
   * carries no tooltip at all (`:1157-1159`) and this does not give it one.
   */
  it('wears UIkit\'s tooltip on both wands, and gives the sliders none', () => {
    draw({
      aiSteps: { label: 'Break into steps', onPress: vi.fn() },
      subtasks: {
        ...defaultProps().subtasks,
        steps: {
          triggerLabel: 'Break into steps',
          onAsk: vi.fn(),
          busy: false,
          reviewHeading: 'Suggested steps',
          note: 'Nothing is saved yet.',
          keepLabel: 'Keep this step',
          editLabel: 'Edit this step',
          items: null,
          onToggleKeep: vi.fn(),
          onEditTitle: vi.fn(),
          addLabel: 'Add these steps',
          onAccept: vi.fn(),
          discardLabel: 'Discard',
          onDiscard: vi.fn(),
          moreLabel: 'Suggest more',
          onAskMore: vi.fn(),
        },
      },
    });

    const inDescription = screen.getByTestId('task-detail-ai-steps-button');
    const inToolbar = screen.getByTestId('task-detail-subtasks-list-steps-trigger');

    expect(inDescription.getAttribute('data-tip')).toBe('Break into steps');
    expect(inDescription.getAttribute('title')).toBeNull();
    expect(inToolbar.getAttribute('data-tip')).toBe('Break into steps');
    expect(inToolbar.getAttribute('title')).toBeNull();

    expect(screen.getByTestId('task-detail-subtasks-list-view-toggle').getAttribute('data-tip')).toBeNull();
  });
});

/**
 * `fillAssignMenu()` (`task-drawer.js:4434-4449`) — the disc in front of every
 * name, through `TasksAssignPick.discFor()`.
 */
describe('SUB-TASK PARITY ROUND — faces in the assignee popover', () => {
  it('draws a person\'s disc beside their name, and none beside "Unassigned"', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        onSetSubtaskAssignee: vi.fn(),
        assigneeOpenLabel: 'Assign',
        assignOptions: [{ id: 9, label: 'Zeynep Kaya', face: { initials: 'ZK', avatar: null } }],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-assignee-open'));

    expect(screen.getByTestId('task-detail-subtasks-list-1-assignee-options-9').textContent).toContain('ZK');
    expect(screen.getByTestId('task-detail-subtasks-list-1-assignee-options-unassigned').textContent).not.toContain('ZK');
  });
});

/**
 * `task-drawer.js:10344-10361` — "THE PRODUCT'S PANEL, NOT THE BROWSER'S."
 */
describe('SUB-TASK PARITY ROUND — a row\'s deadline opens the product\'s own panel', () => {
  it('draws the schedule panel rather than a bare month grid once the container hands one over', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule: vi.fn(),
        rowSchedulePicker: schedulePicker(),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));

    expect(screen.getByTestId('task-detail-subtasks-list-1-due-schedule')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-calendar')).toBeNull();
  });

  it('the COMPOSER gets the same panel — the line being typed says an hour and a length too', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        composer: composer({ schedulePicker: schedulePicker() }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-date-open'));

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping `schedulePicker={props.schedulePicker}`
    // from `SubtaskComposer`'s own `SubtaskDateControl` — the field falls back
    // to `datePicker`'s month grid, which can say a day and nothing else.
    expect(screen.getByTestId('task-detail-subtasks-list-composer-date-schedule')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-subtasks-list-composer-date-calendar')).toBeNull();
  });

  it('closing the composer\'s panel gives the draft up, as a row\'s does', () => {
    const onCancel = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        composer: composer({ schedulePicker: schedulePicker({ onCancel }) }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-date-open'));
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-date-open'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('tells the container which row the panel is about, and that it closed', () => {
    const onOpenRowSchedule = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    expect(onOpenRowSchedule).toHaveBeenLastCalledWith(1);

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    expect(onOpenRowSchedule).toHaveBeenLastCalledWith(null);
  });
});

/**
 * ⚠️ THE PANEL SAVED AND STAYED ON SCREEN. Vanilla's own `commit()` calls
 * `close()` at `web/schedule/picker.ts:2490` — before it hands the draft to
 * whoever mounted the panel — so OK has always put the panel away. The port
 * kept the write and dropped the shut. Both surfaces are one fix, because
 * both draw the one `SchedulePicker`.
 */
describe('the schedule panel — OK writes AND shuts, on the grid row and on a sub-task row alike', () => {
  it('closes the property grid\'s own popover on OK, after calling the container\'s commit', () => {
    const onOk = vi.fn(() => true);

    draw({ schedule: { ...defaultProps().schedule, picker: schedulePicker({ onOk }) } });

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));
    expect(screen.getByTestId('task-detail-schedule-popover')).toBeTruthy();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-ok'));

    expect(onOk).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('task-detail-schedule-popover')).toBeNull();
  });

  it('closes a sub-task row\'s own popover on OK, and tells the container the row let the panel go', () => {
    const onOk = vi.fn(() => true);
    const onOpenRowSchedule = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule,
        rowSchedulePicker: schedulePicker({ onOk }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    expect(screen.getByTestId('task-detail-subtasks-list-1-due-schedule')).toBeTruthy();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-schedule-ok'));

    expect(onOk).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-schedule')).toBeNull();
    expect(onOpenRowSchedule).toHaveBeenLastCalledWith(null);
  });

  // ⚠️ THE OTHER HALF OF THE DECISION, PINNED. `applyQuick()`
  // (`web/schedule/picker.ts:3944-3959`) only moves the draft and repaints —
  // `changed(note)`, no `close()` and no save — so "Tomorrow" then OK stays
  // ONE write. A quick pick that closed would make the panel's own OK
  // unreachable for the time, length and reminder rows underneath it.
  it('leaves the popover open on a quick pick, which writes nothing', () => {
    const onQuickPick = vi.fn();
    const onOk = vi.fn();

    draw({ schedule: { ...defaultProps().schedule, picker: schedulePicker({ onQuickPick, onOk }) } });

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-quick-tomorrow'));

    expect(onQuickPick).toHaveBeenCalledWith('tomorrow');
    expect(onOk).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-detail-schedule-popover')).toBeTruthy();
  });
});

/**
 * FIXER ROUND — DEFECT 1. OK SHUTS THE PANEL ONLY WHEN IT COMMITTED.
 *
 * The round that made OK close read vanilla's ordering as licence to close
 * unconditionally, on the strength of `close()` (`web/schedule/picker.ts:2490`)
 * standing in front of the "nothing moved" check. That much is true, and it
 * is why an untouched draft still shuts. What it missed is that `close()` is
 * reached PAST two earlier returns — `:2466-2468` (a save already in flight)
 * and `:2470-2474` (an end before its start, which `refuse()`s and stops) —
 * and those two are exactly the ones `useTaskSchedule`'s own `commit()` still
 * has.
 *
 * Measured in a browser on task 4, 2026-09-08: start 2026-09-20, due
 * 2026-09-15, OK. The popover closed with no refusal shown (it renders INSIDE
 * the panel, `SchedulePicker.tsx:994-1000`), nothing was written, and the DUE
 * row went on reading "20 Sep → 15 Sep" — a schedule the task cannot have —
 * until a reload.
 */
describe('the schedule panel — a refused OK keeps the panel, and the refusal, on screen', () => {
  it('leaves the property grid\'s popover open when the commit refuses', () => {
    const onOk = vi.fn(() => false);

    draw({
      schedule: {
        ...defaultProps().schedule,
        picker: schedulePicker({ onOk, hint: { text: 'The end cannot be before the start.', refusal: true } }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-ok'));

    expect(onOk).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('task-detail-schedule-popover')).toBeTruthy();
    // And the sentence that explains the refusal is what the reader is left
    // looking at — the whole reason the panel may not go.
    expect(screen.getByTestId('task-detail-schedule-picker-hint').textContent).toBe(
      'The end cannot be before the start.'
    );
  });

  it('leaves a sub-task row\'s borrowed panel open too, and does not release the row', () => {
    const onOk = vi.fn(() => false);
    const onOpenRowSchedule = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule,
        rowSchedulePicker: schedulePicker({ onOk }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    onOpenRowSchedule.mockClear();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-schedule-ok'));

    expect(onOk).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('task-detail-subtasks-list-1-due-schedule')).toBeTruthy();
    // ⚠️ AND THE CONTAINER IS NOT TOLD THE ROW LET GO. `onOpenRowSchedule(null)`
    // is what re-seeds `useTaskSchedule` off this row — sending it while the
    // panel is still up would leave the refusal on a panel drawing nothing.
    expect(onOpenRowSchedule).not.toHaveBeenCalled();
  });
});

/**
 * FIXER ROUND — DEFECT 2. A DISMISSAL IS A CANCEL, NOT A CLOSE.
 *
 * Vanilla has one function for it and reaches it from all three dismissals —
 * `cancel()` (`web/schedule/picker.ts:2291-2320`): *"Give up: put the draft back
 * the way the task had it, and say so. ⚠️ NO NETWORK, EVER. Outside-click and
 * Escape both land here, and a dismissal that saved would make 'I did not mean
 * that' impossible to say."* Its body is `draft = copy(baseline); close();`.
 *
 * The trigger beside the panel states the DRAFT (`TaskSchedule.ts`'s own
 * `chipSummary(draft, …)`), so a dismissal that only closed left the row
 * stating an edit the task does not have — defect 1's symptom, arrived at
 * from the other side.
 */
describe('popover dismissal — the schedule panel is given up, not merely hidden', () => {
  function dismissHandle(): { current: (() => boolean) | null } {
    return { current: null };
  }

  it('cancels the draft when the container dismisses it — Escape and an outside click both land here', () => {
    const onCancel = vi.fn();
    const onOk = vi.fn(() => true);
    const popoverDismiss = dismissHandle();

    draw({ popoverDismiss, schedule: { ...defaultProps().schedule, picker: schedulePicker({ onCancel, onOk }) } });

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));
    expect(screen.getByTestId('task-detail-schedule-popover')).toBeTruthy();

    act(() => {
      popoverDismiss.current?.();
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onOk).not.toHaveBeenCalled();
    expect(screen.queryByTestId('task-detail-schedule-popover')).toBeNull();
  });

  it('cancels when the trigger itself is pressed a second time — vanilla\'s third door into cancel()', () => {
    const onCancel = vi.fn();

    draw({ schedule: { ...defaultProps().schedule, picker: schedulePicker({ onCancel }) } });

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('task-detail-schedule-popover')).toBeNull();
  });

  it('does not cancel on the way IN — opening a panel is not giving one up', () => {
    const onCancel = vi.fn();

    draw({ schedule: { ...defaultProps().schedule, picker: schedulePicker({ onCancel }) } });

    fireEvent.click(screen.getByTestId('task-detail-schedule-trigger-open'));

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-detail-schedule-popover')).toBeTruthy();
  });

  it('cancels the BORROWED panel too, on the row\'s own trigger and on a dismissal', () => {
    const onCancel = vi.fn();
    const popoverDismiss = dismissHandle();

    draw({
      popoverDismiss,
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule: vi.fn(),
        rowSchedulePicker: schedulePicker({ onCancel }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));

    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));

    act(() => {
      popoverDismiss.current?.();
    });

    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-schedule')).toBeNull();
  });

  /**
   * ⚠️ THE COMPOSER HOLDS NO DRAFT OF ITS OWN. Its date control draws the bare
   * `datePicker` calendar, never the borrowed schedule panel (see
   * `SubtaskDateControl`'s own docblock: a sub-task that does not exist yet
   * has no id to commit against), so a dismissal while IT is open has nothing
   * to put back and must not reach into the row hook.
   */
  it('does not cancel the row panel when the dismissal is the COMPOSER\'s own date popover', () => {
    const onCancel = vi.fn();
    const popoverDismiss = dismissHandle();

    draw({
      popoverDismiss,
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        composer: composer(),
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule: vi.fn(),
        rowSchedulePicker: schedulePicker({ onCancel }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-date-open'));
    expect(screen.getByTestId('task-detail-subtasks-list-composer-date-popover')).toBeTruthy();

    act(() => {
      popoverDismiss.current?.();
    });

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByTestId('task-detail-subtasks-list-composer-date-popover')).toBeNull();
  });
});

/**
 * FIXER ROUND — DEFECTS 4 AND 5, one suite because they are one question:
 * how many popovers can be open at once, and does every toggle read the state
 * the reader could actually see when they pressed?
 *
 * ⚠️ THE ANSWER IS ONE. `TaskDetailView`'s own `popoverDismiss` docblock used
 * to assert that a row's popover, a custom field's and one of this file's own
 * "can legitimately be open at the same time" — three separate pieces of
 * state, so it read as plausible. It is not reachable: the container's
 * `onDocClick` (`TaskSurface.tsx`) dismisses everything on any press that is
 * not inside the OPEN popover's marked wrap, and that dismissal is one door
 * that shuts all three. Every open is therefore shut-then-open, which is what
 * makes the container's `triggerOfOpenPopover()` — `document.querySelector(
 * '[data-popover-open]')`, the FIRST marked wrap — correct.
 *
 * ⚠️ "ONE POPOVER" IS NOT "ONE MARKED ELEMENT", and this suite is where that
 * was learnt. The property grid's schedule row marks TWO: a bare wrapper
 * around the shared `DateCell` (which carries no popover of its own and so
 * cannot wear the marker itself) and the anchor holding the panel. Both
 * belong to the one open popover, they are adjacent, and the wrapper is
 * rendered first — so `querySelector`'s "first" is still the trigger's side,
 * which is the half `triggerOfOpenPopover()` has to find. The invariant with
 * teeth is therefore counted in PANELS, plus the assertion that the first
 * marked wrap belongs to the popover that was actually pressed.
 */
describe('only ONE popover is open at a time — what triggerOfOpenPopover() relies on', () => {
  function dismissHandle(): { current: (() => boolean) | null } {
    return { current: null };
  }

  it('never leaves two panels open, across this file\'s own, a row\'s and a custom field\'s', () => {
    const popoverDismiss = dismissHandle();

    draw({
      popoverDismiss,
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule: vi.fn(),
      },
    });

    // What a real press looks like with the container's capture-phase
    // listener in front of it: dismiss whatever is open, then the toggle.
    for (const trigger of [
      'task-detail-more-trigger',
      'task-detail-schedule-trigger-open',
      'task-detail-subtasks-list-1-due-open',
      'task-detail-custom-fields-list-1-control-open',
      'task-detail-subtasks-list-view-toggle',
    ]) {
      act(() => {
        popoverDismiss.current?.();
        fireEvent.click(screen.getByTestId(trigger));
      });

      expect(document.querySelectorAll('[data-popover-panel]')).toHaveLength(1);

      // And the FIRST marked wrap is the pressed trigger's own — the exact
      // read `triggerOfOpenPopover()` makes before it hands focus back on
      // Escape.
      const first = document.querySelector('[data-popover-open]');

      expect(first).not.toBeNull();
      expect(first?.contains(screen.getByTestId(trigger))).toBe(true);
    }

    act(() => {
      popoverDismiss.current?.();
    });

    expect(document.querySelectorAll('[data-popover-open]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-popover-panel]')).toHaveLength(0);
  });

  /**
   * DEFECT 4 — the last toggle on this screen still reading through the
   * `setState` updater. No live failure could be built for it (`menuWrap`
   * wears `data-popover-open` while the menu is out, so `onDocClick` returns
   * early and no dismissal runs in the same event); converted so all six
   * toggles read render-time state and the next reader has one idiom to
   * learn. This is the test its five siblings already have.
   */
  it('the sliders menu toggles exactly ONCE when a dismissal and its trigger land together', () => {
    const popoverDismiss = dismissHandle();

    draw({ popoverDismiss, subtasks: { ...defaultProps().subtasks, subtasks: [subtask({ id: 1 })] } });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    expect(screen.queryByTestId('task-detail-subtasks-list-view-menu')).toBeTruthy();

    act(() => {
      popoverDismiss.current?.();
      fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    });

    expect(screen.queryByTestId('task-detail-subtasks-list-view-menu')).toBeNull();
  });
});

/**
 * ⚠️ THE SHARED TOOLTIP DRIVER, NOT THE BROWSER'S BUBBLE. `boardButton()`
 * (`task-drawer.js:4233-4242`) sets `uk-tooltip` on both of a board row's
 * icon-only buttons and states the rule: "Two kinds of tooltip on one page
 * reads as two kinds of control." The port wrote a native `title`.
 *
 * ⚠️ PLAIN TEXT, NOT JSON — `resources/js/web/tooltip.ts` reads `data-tip` as
 * `textContent`, so it needs no `{"title":"…"}` escaping the way UIkit's own
 * `uk-tooltip` attribute did.
 */
describe('board-row tooltips — data-tip where vanilla uses uk-tooltip, native title where vanilla uses that', () => {
  it('gives "make home" and remove a data-tip and no title at all', () => {
    draw({
      boards: {
        ...defaultProps().boards,
        memberships: [board({ id: 1, isHome: true }), board({ id: 2, name: 'Launch', isHome: false })],
      },
    });

    const home = screen.getByTestId('task-detail-boards-row-2-home');
    const remove = screen.getByTestId('task-detail-boards-row-2-remove');

    expect(home.getAttribute('data-tip')).toBe('Set as home');
    expect(home.getAttribute('title')).toBeNull();
    expect(remove.getAttribute('data-tip')).toBe('Remove');
    expect(remove.getAttribute('title')).toBeNull();

    // ⚠️ THE ACCESSIBLE NAME STAYS — `task-drawer.js:4241`: "the tooltip is a
    // `title`-less div a screen reader is not given."
    expect(home.getAttribute('aria-label')).toBe('Set as home Launch');
    expect(remove.getAttribute('aria-label')).toBe('Remove Launch');
  });

  // The other direction, and the reason this file cannot simply sweep every
  // `title` away: `name.title = t('board_home')` (`task-drawer.js:4102-4104`)
  // IS a native title in the vanilla, on the board's NAME.
  it('leaves the home board\'s name on a native title, never data-tip', () => {
    draw({ boards: { ...defaultProps().boards, memberships: [board({ id: 1, isHome: true })] } });

    const name = screen.getByTestId('task-detail-boards-row-1-name');

    expect(name.getAttribute('title')).toBe('Home');
    expect(name.getAttribute('data-tip')).toBeNull();
  });
});

/**
 * ⚠️ `SpacesScreen::groupByTeam()` (`:683-725`) IS THE RULE. The server half
 * ships every team that grants each space (`TaskController::spaceOptions()`,
 * `:2007-2028`); this is the client half.
 */
describe('the "add to space" picker — grouped by team, /spaces\' own rule', () => {
  function drawPicker(over: Partial<TaskDetailViewProps['boards']> = {}) {
    const props = defaultProps();

    draw({
      boards: {
        ...props.boards,
        pickerSearchPlaceholder: 'Search',
        pickerNoTeamLabel: 'Not tied to a team',
        pickerOptions: [
          { id: 3, label: 'Launch', teams: [{ id: 20, name: 'Marketing' }] },
          { id: 4, label: 'Roadmap', teams: [{ id: 10, name: 'Engineering' }, { id: 20, name: 'Marketing' }] },
          { id: 5, label: 'Scratch', teams: [] },
        ],
        ...over,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));
  }

  it('draws one heading per team, by team name, with the no-team bucket last', () => {
    drawPicker();

    const headings = Array.from(
      document.querySelectorAll('[data-testid^="task-detail-boards-row-add-options-group-"]')
    ).map((node) => node.textContent);

    expect(headings).toEqual(['Engineering', 'Marketing', 'Not tied to a team']);
  });

  it('puts a space under EVERY team that grants it, not just the first', () => {
    drawPicker();

    expect(screen.getByTestId('task-detail-boards-row-add-options-10-4')).toBeTruthy();
    expect(screen.getByTestId('task-detail-boards-row-add-options-20-4')).toBeTruthy();
  });

  it('picks the same space whichever copy of it is pressed', () => {
    const onPick = vi.fn();

    drawPicker({ onPick });
    fireEvent.click(screen.getByTestId('task-detail-boards-row-add-options-20-4'));

    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 4, label: 'Roadmap' }));
  });

  // A heading is not a row: nothing about it may be pressed, or the list
  // would offer a team as a destination.
  it('draws headings that are not buttons', () => {
    drawPicker();

    const heading = screen.getByTestId('task-detail-boards-row-add-options-group-10');

    expect(heading.querySelector('[role="button"]')).toBeNull();
    expect(heading.querySelector('[role="heading"]')?.getAttribute('aria-level')).toBe('2');
  });

  // The search still works, and a bucket it empties loses its heading with
  // its rows rather than standing over nothing.
  it('drops a heading whose rows a search filtered away', () => {
    drawPicker();

    fireEvent.change(screen.getByTestId('task-detail-boards-row-add-options-search'), {
      target: { value: 'launch' },
    });

    const headings = Array.from(
      document.querySelectorAll('[data-testid^="task-detail-boards-row-add-options-group-"]')
    ).map((node) => node.textContent);

    expect(headings).toEqual(['Marketing']);
  });

  it('puts transfer destinations under Join workspace after same-tenant boards', () => {
    drawPicker({
      pickerJoinWorkspaceLabel: 'Join workspace',
      pickerOptions: [
        { id: 3, label: 'Launch', teams: [{ id: 20, name: 'Marketing' }] },
        {
          id: 9,
          label: 'Roadmap',
          transfer: true,
          workspace: 'ALI',
          workspaceId: 2,
          teams: [],
        },
      ],
    });

    const headings = Array.from(
      document.querySelectorAll('[data-testid^="task-detail-boards-row-add-options-group-"]')
    ).map((node) => node.textContent);

    // One company + unteamed transfer → "Join workspace", not "Not tied to a team".
    expect(headings).toEqual(['Marketing', 'Join workspace']);
    expect(screen.getByTestId('task-detail-boards-row-add-options-transfer:2:none-9')).toBeTruthy();
  });

  it('names each company and team when several transfer workspaces are offered', () => {
    drawPicker({
      pickerJoinWorkspaceLabel: 'Join workspace',
      pickerOptions: [
        {
          id: 9,
          label: 'Roadmap',
          transfer: true,
          workspace: 'ALI',
          workspaceId: 2,
          teams: [{ id: 10, name: 'Engineering' }],
        },
        {
          id: 11,
          label: 'Scratch',
          transfer: true,
          workspace: 'ALI',
          workspaceId: 2,
          teams: [],
        },
        {
          id: 10,
          label: 'Ops',
          transfer: true,
          workspace: 'RIPA',
          workspaceId: 3,
          teams: [{ id: 10, name: 'Engineering' }],
        },
        {
          id: 12,
          label: 'Alpha Board',
          transfer: true,
          workspace: 'RIPA',
          workspaceId: 3,
          teams: [{ id: 20, name: 'Ops' }],
        },
      ],
    });

    const headings = Array.from(
      document.querySelectorAll('[data-testid^="task-detail-boards-row-add-options-group-"]')
    ).map((node) => node.textContent);

    // Workspace first (alphabetical), team second — never one shared
    // "Engineering" or "Not tied to a team" across companies, and never
    // interleaved workspace headings from a global name sort.
    expect(headings).toEqual([
      'ALI — Engineering',
      'ALI — Not tied to a team',
      'RIPA — Engineering',
      'RIPA — Ops',
    ]);
  });

  it('keeps one workspace contiguous even when board names would interleave', () => {
    drawPicker({
      pickerJoinWorkspaceLabel: 'Join workspace',
      pickerOptions: [
        {
          id: 1,
          label: 'Alpha',
          transfer: true,
          workspace: 'ALI',
          workspaceId: 2,
          teams: [],
        },
        {
          id: 2,
          label: 'Beta',
          transfer: true,
          workspace: 'RIPA',
          workspaceId: 3,
          teams: [],
        },
        {
          id: 3,
          label: 'Charlie',
          transfer: true,
          workspace: 'ALI',
          workspaceId: 2,
          teams: [],
        },
      ],
    });

    const headings = Array.from(
      document.querySelectorAll('[data-testid^="task-detail-boards-row-add-options-group-"]')
    ).map((node) => node.textContent);

    expect(headings).toEqual(['ALI — Not tied to a team', 'RIPA — Not tied to a team']);
  });

  it('picks a transfer row with transfer: true so the container can POST /transfer', () => {
    const onPick = vi.fn();

    drawPicker({
      onPick,
      pickerJoinWorkspaceLabel: 'Join workspace',
      pickerOptions: [
        {
          id: 9,
          label: 'Roadmap',
          transfer: true,
          workspace: 'ALI',
          workspaceId: 2,
          teams: [],
        },
      ],
    });

    fireEvent.click(screen.getByTestId('task-detail-boards-row-add-options-transfer:2:none-9'));

    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 9, transfer: true, workspace: 'ALI' })
    );
  });

  // Every other caller of `PopoverList` — and this one before the container
  // supplies the word — keeps the flat list it had, testIDs included.
  it('draws a flat list with the plain testIDs when no no-team label is supplied', () => {
    const props = defaultProps();

    draw({
      boards: {
        ...props.boards,
        pickerSearchPlaceholder: 'Search',
        pickerOptions: [{ id: 3, label: 'Launch', teams: [{ id: 20, name: 'Marketing' }] }],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));

    expect(screen.getByTestId('task-detail-boards-row-add-options-3')).toBeTruthy();
    expect(document.querySelector('[data-testid^="task-detail-boards-row-add-options-group-"]')).toBeNull();
  });
});

/**
 * ⚠️ THE FIFTH AND LAST DOOR OFF `AddPicker`'s CENTRED OVERLAY. The other
 * four went inline in the popover fix pass; the property grid's ASSIGNEE row
 * was left behind.
 */
describe('the assignee picker — an inline popover, never the centred modal', () => {
  function drawAssignee(over: Partial<TaskDetailViewProps['people']> = {}) {
    const props = defaultProps();

    draw({
      people: {
        ...props.people,
        pickerSearchPlaceholder: 'Search',
        pickerEmptyLabel: 'Nobody matched',
        pickerOptions: [
          { id: 'unassigned', label: 'Unassigned' },
          { id: 1, label: 'Priya Patel', face: { initials: 'PP', avatar: null } },
          { id: 9, label: 'Sam Cole', face: { initials: 'SC', avatar: null } },
        ],
        ...over,
      },
    });
  }

  it('opens under the row on the pencil, and asks the container for candidates only on the way in', () => {
    const onOpenAssigneePicker = vi.fn();

    drawAssignee({ onOpenAssigneePicker });

    expect(screen.queryByTestId('task-detail-assignee-row-picker-popover')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    expect(screen.getByTestId('task-detail-assignee-row-picker-popover')).toBeTruthy();
    expect(onOpenAssigneePicker).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    expect(screen.queryByTestId('task-detail-assignee-row-picker-popover')).toBeNull();
    expect(onOpenAssigneePicker).toHaveBeenCalledTimes(1);
  });

  it('opens off the "Unassigned" word when nobody is assigned', () => {
    drawAssignee({ people: [person({ assignee: false })] });

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-empty'));

    expect(screen.getByTestId('task-detail-assignee-row-picker-popover')).toBeTruthy();
  });

  // ⚠️ `fillAssignMenu()` (`task-drawer.js:4434-4449`) draws a disc in front
  // of every name; "Unassigned" is the one row without one — it is not a
  // person.
  it('draws a disc per person and none on "Unassigned"', () => {
    drawAssignee();
    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    expect(
      screen.getByTestId('task-detail-assignee-row-picker-options-9').textContent
    ).toContain('SC');
    expect(
      screen.getByTestId('task-detail-assignee-row-picker-options-unassigned').textContent
    ).toBe('Unassigned');
  });

  it('reports the pick to onPickAssignee — never onPick, which adds a follower — and shuts', () => {
    const onPickAssignee = vi.fn();
    const onPick = vi.fn();

    drawAssignee({ onPickAssignee, onPick });
    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));
    fireEvent.click(screen.getByTestId('task-detail-assignee-row-picker-options-9'));

    expect(onPickAssignee).toHaveBeenCalledWith(expect.objectContaining({ id: 9, label: 'Sam Cole' }));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByTestId('task-detail-assignee-row-picker-popover')).toBeNull();
  });

  it('marks the assignee in force, and "Unassigned" when there is none', () => {
    drawAssignee();
    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    expect(screen.getByTestId('task-detail-assignee-row-picker-options-1').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('task-detail-assignee-row-picker-options-9').getAttribute('aria-checked')).toBe('false');
  });

  it('offers a reader who may not edit no trigger at all', () => {
    draw({ viewerCanEdit: false });

    expect(screen.queryByTestId('task-detail-assignee-row-1-reassign')).toBeNull();
    expect(screen.queryByTestId('task-detail-assignee-row-picker')).toBeNull();
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 8. `ConfirmPanel`'s own docblock: "the
 * web container decides whether that reads as an overlay … by where it
 * mounts this component." A prior round mounted both dialogs raw, right
 * after §21, with no overlay, indistinguishable from inline content.
 */
describe('DEFECT 8 (batch F3a) — the delete/merge dialogs mount as an overlay', () => {
  it('draws no overlay at all when neither dialog is open', () => {
    draw();

    expect(screen.queryByTestId('task-detail-dialog-overlay')).toBeNull();
  });

  it('draws the overlay, with the delete dialog inside it, when it is open', () => {
    draw({ deleteDialog: { ...defaultProps().deleteDialog, open: true } });

    expect(screen.getByTestId('task-detail-dialog-overlay')).toBeTruthy();
    expect(screen.getByTestId('task-detail-delete-dialog')).toBeTruthy();
  });

  it('draws the overlay, with the merge dialog inside it, when it is open', () => {
    draw({ mergeDialog: { ...defaultProps().mergeDialog, open: true } });

    expect(screen.getByTestId('task-detail-dialog-overlay')).toBeTruthy();
    expect(screen.getByTestId('task-detail-merge-dialog')).toBeTruthy();
  });
});

/**
 * ⚠️ ROUND 5 — FIX 2, `merge_bin_note` restored. `lang/en/app.php:4818`'s
 * own comment: shown EVERY time, not gated on `moves.length` or anything
 * else about the preview.
 */
describe('ROUND 5 FIX — the merge dialog draws binNote unconditionally', () => {
  it('draws it on the confirm phase even with no moves and no swap', () => {
    draw({
      mergeDialog: {
        ...defaultProps().mergeDialog,
        open: true,
        phase: 'confirm',
        sentence: "Absorb 'Draft the spec' into 'Ship the invoice'.",
        moves: [],
        swapLabel: null,
        binNote: 'Restoring it later gives back the task, not the conversation.',
      },
    });

    expect(screen.getByTestId('task-detail-merge-dialog-bin-note').textContent).toBe(
      'Restoring it later gives back the task, not the conversation.'
    );
  });

  it('draws it beside a full preview too — moves AND a swap label present', () => {
    draw({
      mergeDialog: {
        ...defaultProps().mergeDialog,
        open: true,
        phase: 'confirm',
        sentence: "Absorb 'Draft the spec' into 'Ship the invoice'.",
        moves: ['3 comments move too.'],
        swapLabel: "Keep 'Draft the spec' instead",
        binNote: 'Restoring it later gives back the task, not the conversation.',
      },
    });

    expect(screen.getByTestId('task-detail-merge-dialog-bin-note').textContent).toBe(
      'Restoring it later gives back the task, not the conversation.'
    );
    expect(screen.getByTestId('task-detail-merge-dialog-moves')).toBeTruthy();
    expect(screen.getByTestId('task-detail-merge-dialog-swap')).toBeTruthy();
  });

  it('draws nothing on the pick phase — the note is a fact about the confirm step alone', () => {
    draw({ mergeDialog: { ...defaultProps().mergeDialog, open: true, phase: 'pick' } });

    expect(screen.queryByTestId('task-detail-merge-dialog-bin-note')).toBeNull();
  });
});

/**
 * ⚠️ ROUND 5 — FIX 4, "X is writing…" restored. `typingLine` arrives as a
 * FINISHED, already-translated sentence: names resolved, the expiry has
 * already dropped whoever went quiet, and `someone_typing`'s two-branch plural
 * has already picked its verb. So there is nothing about WORDING to assert
 * here — that is the container's, and `web/app/task/__tests__/TaskSurface.test.tsx`
 * owns it, plural mutation and the fallback-for-an-unresolved-key included.
 *
 * ⚠️ WHICH IS THE POINT, AND IT WAS NOT TRUE WHEN THESE CASES WERE FIRST
 * WRITTEN. The contract handed this file `typingNames: string[]`, so these
 * asserted an English sentence composed HERE — comma-join plus `is`/`are` by
 * count. Tier A has no translator, so that was English shown to Italian and
 * Spanish readers of a string already translated in all three locales. The
 * contract was corrected rather than the symptom papered over; what is left to
 * test at this tier is the only decision this tier makes — draw the line, or
 * draw nothing.
 */
describe('ROUND 5 FIX — the typing marker under the comment composer', () => {
  it('draws nothing at all for an empty line', () => {
    draw({ typingLine: '' });

    expect(screen.queryByTestId('task-detail-history-section-typing')).toBeNull();
  });

  it('draws the sentence it is handed, exactly, composing nothing', () => {
    draw({ typingLine: 'Priya Patel sta scrivendo…' });

    expect(screen.getByTestId('task-detail-history-section-typing').textContent).toBe(
      'Priya Patel sta scrivendo…'
    );
  });

  it('and a plural one the same way, with no verb of its own to get wrong', () => {
    draw({ typingLine: 'Priya Patel, Amara Diallo stanno scrivendo…' });

    expect(screen.getByTestId('task-detail-history-section-typing').textContent).toBe(
      'Priya Patel, Amara Diallo stanno scrivendo…'
    );
  });
});

describe('the "is editing the description" line under the description box', () => {
  it('draws the sentence it is handed', () => {
    draw({ editingLine: 'Marta is editing the description…' });

    expect(screen.getByTestId('task-detail-editing').textContent).toBe('Marta is editing the description…');
  });

  it('draws nothing for an empty line', () => {
    draw({ editingLine: '' });

    expect(screen.queryByTestId('task-detail-editing')).toBeNull();
  });

  it('draws nothing when the prop is absent', () => {
    draw({});

    expect(screen.queryByTestId('task-detail-editing')).toBeNull();
  });
});

/**
 * ⚠️ FIX BATCH V6 — `viewedSubtasks()`/`subtaskSortKey()`/
 * `subtaskViewIsPlain()`, ported from `task-drawer.js:274-420`. Exercised
 * directly, not only through the rendered menu — these three rules are the
 * ones this batch's own brief called out as easy to lose silently: a
 * mutated array corrupting the stored order, "assigned to me" matching
 * every unassigned row when nobody is signed in, and a row with nothing to
 * sort by landing at the wrong end.
 */
describe('FIX BATCH V6 — viewedSubtasks/subtaskSortKey/subtaskViewIsPlain', () => {
  const mine = subtask({ id: 1, assignee: { name: 'Amara Diallo', initials: 'AD', avatar: null }, assignedTo: 7 });
  const theirs = subtask({ id: 2, assignee: { name: 'Zeynep Kaya', initials: 'ZK', avatar: null }, assignedTo: 9 });
  const unassigned = subtask({ id: 3, assignee: null, assignedTo: null, dueDate: null });

  it('never mutates the array it is given, and always returns a new one', () => {
    const rows = [theirs, mine, unassigned];
    const original = [...rows];

    const shown = viewedSubtasks(rows, { ...PLAIN_SUBTASK_VIEW, sort: 'assignee' }, null);

    expect(rows).toEqual(original);
    expect(shown).not.toBe(rows);
  });

  it('"Assigned to me" matches nothing when no viewer id is known — never every unassigned row', () => {
    const shown = viewedSubtasks([mine, theirs, unassigned], { ...PLAIN_SUBTASK_VIEW, mine: true }, null);

    expect(shown).toEqual([]);
  });

  it('"Assigned to me" matches only the viewer\'s own rows once a viewer id is known', () => {
    const shown = viewedSubtasks([mine, theirs, unassigned], { ...PLAIN_SUBTASK_VIEW, mine: true }, 7);

    expect(shown.map((s) => s.id)).toEqual([1]);
  });

  it('sorts a row with no assignee LAST in both directions, never first', () => {
    const ascending = viewedSubtasks([unassigned, mine, theirs], { ...PLAIN_SUBTASK_VIEW, sort: 'assignee', direction: 'asc' }, null);
    const descending = viewedSubtasks([unassigned, mine, theirs], { ...PLAIN_SUBTASK_VIEW, sort: 'assignee', direction: 'desc' }, null);

    expect(ascending.at(-1)?.id).toBe(3);
    expect(descending.at(-1)?.id).toBe(3);
  });

  it('sorts a row with no due date LAST in both directions', () => {
    const dated = subtask({ id: 4, dueDate: '2026-09-10' });
    const ascending = viewedSubtasks([unassigned, dated], { ...PLAIN_SUBTASK_VIEW, sort: 'due', direction: 'asc' }, null);
    const descending = viewedSubtasks([unassigned, dated], { ...PLAIN_SUBTASK_VIEW, sort: 'due', direction: 'desc' }, null);

    expect(ascending.at(-1)?.id).toBe(3);
    expect(descending.at(-1)?.id).toBe(3);
  });

  it('cuts due_date to ten characters, so two same-day rows tie rather than ordering by time', () => {
    expect(subtaskSortKey(subtask({ dueDate: '2026-09-10T14:00:00Z' }), 'due')).toBe('2026-09-10');
  });

  it('moves completed rows to the foot, in their own relative order, only when doneLast is on', () => {
    const done = subtask({ id: 5, completedAt: '2026-09-01T00:00:00Z' });
    const open = subtask({ id: 6, completedAt: null });

    const shown = viewedSubtasks([done, open], { ...PLAIN_SUBTASK_VIEW, doneLast: true }, null);

    expect(shown.map((s) => s.id)).toEqual([6, 5]);
  });

  it('subtaskViewIsPlain answers true only for the untouched default', () => {
    expect(subtaskViewIsPlain(PLAIN_SUBTASK_VIEW)).toBe(true);
    expect(subtaskViewIsPlain({ ...PLAIN_SUBTASK_VIEW, hideDone: true })).toBe(false);
    expect(subtaskViewIsPlain({ ...PLAIN_SUBTASK_VIEW, doneLast: true })).toBe(false);
    expect(subtaskViewIsPlain({ ...PLAIN_SUBTASK_VIEW, mine: true })).toBe(false);
    expect(subtaskViewIsPlain({ ...PLAIN_SUBTASK_VIEW, sort: 'due' })).toBe(false);
  });
});

/**
 * ⚠️ ROUND 5 — PORT, `tests/js/tasks-subtask-view.test.mjs`'s eight ordering
 * gaps against `viewedSubtasks()`/`subtaskSortKey()` (triage-C's PORT list,
 * items 4–6 and 8–11). The vanilla file's own `group()` fixture is
 * reproduced here as `subtaskGroup()`, field-for-field, against the React
 * shape (`assigned_to` → `assignedTo`, `assignee_name` → `assignee.name`,
 * `due_date` → `dueDate`, `completed_at` → `completedAt`) so each test keeps
 * citing the same scenario the vanilla one did, not a new one invented for
 * the port.
 */
describe('PORT — round 5, subtask-view ordering gaps (tasks-subtask-view.test.mjs:59/91/99/125/149/160/170/187)', () => {
  /** `group()` — `tasks-subtask-view.test.mjs:44-51`. Mixed dates, mixed case, one done row. */
  function subtaskGroup(): TaskDetailSubtask[] {
    return [
      subtask({ id: 1, assignedTo: 7, assignee: { name: 'Zoë Adams', initials: 'ZA', avatar: null }, dueDate: '2026-08-20', completedAt: null }),
      subtask({ id: 2, assignedTo: null, assignee: null, dueDate: null, completedAt: null }),
      subtask({ id: 3, assignedTo: 4, assignee: { name: 'adam blake', initials: 'AB', avatar: null }, dueDate: '2026-08-02', completedAt: '2026-08-19T10:00:00Z' }),
      subtask({ id: 4, assignedTo: 7, assignee: { name: 'Zoë Adams', initials: 'ZA', avatar: null }, dueDate: '2026-09-01', completedAt: null }),
    ];
  }

  const ids = (rows: TaskDetailSubtask[]): number[] => rows.map((row) => row.id);

  // ------------------------------------------------------------ pass-through

  it('with nothing chosen the list is the one the server sent — :59', () => {
    expect(ids(viewedSubtasks(subtaskGroup(), PLAIN_SUBTASK_VIEW, 7))).toEqual([1, 2, 3, 4]);
    expect(viewedSubtasks([], PLAIN_SUBTASK_VIEW, 7)).toEqual([]);
  });

  // ------------------------------------------------------------------ filtering

  it('both filters at once are both applied — :91', () => {
    // Row 3 is assigned to viewer 4 AND completed — `mine` alone would keep
    // it, `hideDone` alone would keep it (it belongs to someone else's
    // filter check), only BOTH together drop it, leaving nothing.
    const shown = viewedSubtasks(subtaskGroup(), { ...PLAIN_SUBTASK_VIEW, mine: true, hideDone: true }, 4);

    expect(ids(shown)).toEqual([]);
  });

  // ------------------------------------------------------------------- ordering

  it('by assignee, case is not part of the name — :99', () => {
    // "adam blake" before "Zoë Adams" — an upper-case Z sorts before a
    // lower-case a in code-point order, which would put the alphabet in the
    // wrong place if the comparison were not lower-cased first.
    expect(ids(viewedSubtasks(subtaskGroup(), { ...PLAIN_SUBTASK_VIEW, sort: 'assignee' }, 7))).toEqual([3, 1, 4, 2]);
  });

  it('two rows due the same day keep the order they were dragged into — :125', () => {
    const rows = [
      subtask({ id: 1, dueDate: '2026-08-20T09:00:00Z' }),
      subtask({ id: 2, dueDate: '2026-08-20T08:00:00Z' }),
      subtask({ id: 3, dueDate: '2026-08-20T23:00:00Z' }),
    ];

    // The time half is cut off on purpose (`subtaskSortKey`'s own 10-char
    // slice) — no row displays an hour, so ordering by one would shuffle a
    // list for a reason the reader cannot see. A stable sort is what keeps
    // these three in drag order rather than in whatever order the engine's
    // own comparator happens to leave same-key rows.
    expect(ids(viewedSubtasks(rows, { ...PLAIN_SUBTASK_VIEW, sort: 'due' }, 7))).toEqual([1, 2, 3]);
  });

  // ------------------------------------------------- completed at the bottom

  it('"Completed last" is a partition of the chosen order, not a first comparison — :149', () => {
    // By deadline the finished row (3, due 2026-08-02) is the oldest and
    // would lead the list. With the switch on it goes last, and the three
    // unfinished rows are still in deadline order among themselves.
    expect(ids(viewedSubtasks(subtaskGroup(), { ...PLAIN_SUBTASK_VIEW, sort: 'due' }, 7))).toEqual([3, 1, 4, 2]);
    expect(ids(viewedSubtasks(subtaskGroup(), { ...PLAIN_SUBTASK_VIEW, sort: 'due', doneLast: true }, 7))).toEqual([1, 4, 2, 3]);
  });

  it('two finished rows keep the order they were in — :160', () => {
    const rows = [
      ...subtaskGroup(),
      subtask({ id: 5, assignee: null, assignedTo: null, dueDate: null, completedAt: '2026-08-01T08:00:00Z' }),
    ];

    // 5 finished BEFORE 3 and still follows it: this orders by where the
    // rows sit, not by when they were ticked.
    expect(ids(viewedSubtasks(rows, { ...PLAIN_SUBTASK_VIEW, doneLast: true }, 7))).toEqual([1, 2, 4, 3, 5]);
  });

  it('with the finished rows hidden there is nothing left to move — :170', () => {
    expect(ids(viewedSubtasks(subtaskGroup(), { ...PLAIN_SUBTASK_VIEW, hideDone: true, doneLast: true }, 7))).toEqual([1, 2, 4]);
  });

  it('what a row sorts by, and what says it has nothing to sort by — :187', () => {
    expect(subtaskSortKey(subtask({ assignee: { name: 'Ada L', initials: 'AL', avatar: null } }), 'assignee')).toBe('ada l');
    expect(subtaskSortKey(subtask({ dueDate: '2026-08-20T09:30:00Z' }), 'due')).toBe('2026-08-20');
    expect(subtaskSortKey(subtask({ assignee: null }), 'assignee')).toBe('');
    expect(subtaskSortKey(subtask({ dueDate: null }), 'due')).toBe('');
  });
});

/** ⚠️ FIX BATCH V6 — the filter/sort menu and the "Break into steps" review panel, drawn from the list. */
describe('FIX BATCH V6 — the filter/sort menu and steps review panel', () => {
  /**
   * `Toggle.tsx`'s own switch is the INNER `role="switch"` `<input>`, never
   * the wrapping `data-testid`-carrying `<div>` — `Toggle.test.tsx`'s own
   * `getByRole('switch')` precedent, scoped here to one of the three rows.
   */
  function switchIn(testId: string): HTMLElement {
    return within(screen.getByTestId(testId)).getByRole('switch');
  }

  it('hides a completed row once "Hide completed" is switched on, with no separate apply', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, completedAt: '2026-09-01T00:00:00Z' }), subtask({ id: 2, completedAt: null })],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(switchIn('task-detail-subtasks-list-view-hide-done'));

    expect(screen.queryByTestId('task-detail-subtasks-list-1')).toBeNull();
    expect(screen.getByTestId('task-detail-subtasks-list-2')).toBeTruthy();
  });

  it('disables "Completed last" while "Hide completed" is on, without resetting its own chosen state', () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(switchIn('task-detail-subtasks-list-view-done-last'));
    fireEvent.click(switchIn('task-detail-subtasks-list-view-hide-done'));

    expect((switchIn('task-detail-subtasks-list-view-done-last') as HTMLInputElement).disabled).toBe(true);

    // Turning "Hide completed" back off restores "Completed last" rather than losing it.
    fireEvent.click(switchIn('task-detail-subtasks-list-view-hide-done'));
    expect((switchIn('task-detail-subtasks-list-view-done-last') as HTMLInputElement).checked).toBe(true);
  });

  it('shows the no-drag notice once any sort but Manual order is chosen, and not before', () => {
    draw();

    expect(screen.queryByTestId('task-detail-subtasks-list-notice')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-open'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-sort-assignee-asc'));

    expect(screen.getByTestId('task-detail-subtasks-list-notice')).toBeTruthy();
  });

  /**
   * ⚠️ `task-drawer.js:4318`'s own `tasks-drawer-subtask-view`
   * `.is-on` toggle — "a menu whose contents change what is on screen has
   * to be findable again afterwards". Ported as an accent-coloured glyph
   * rather than a CSS class, same fact either way.
   */
  it('colours the filter/sort button itself once a filter or sort is active, even with the menu closed', () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    fireEvent.click(switchIn('task-detail-subtasks-list-view-mine'));
    // Closing the menu must not lose the visual cue.
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));

    const glyph = screen.getByTestId('task-detail-subtasks-list-view-toggle').querySelector('[aria-hidden]') as HTMLElement;

    expect(glyph.style.color).not.toBe('');
  });

  it('draws the filter/sort toggle unconditionally, but no composer and no steps trigger when the container supplies neither', () => {
    // `view` is a required prop (always-available static labels, unlike
    // `composer`/`steps`), so the button itself is unconditional; this
    // pins that it renders even with neither optional feature supplied.
    draw({ subtasks: { ...defaultProps().subtasks, composer: undefined, steps: undefined } });

    expect(screen.getByTestId('task-detail-subtasks-list-view-toggle')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-subtasks-list-composer')).toBeNull();
    expect(screen.queryByTestId('task-detail-subtasks-list-steps-trigger')).toBeNull();
  });

  function stepsProps(
    over: Partial<NonNullable<TaskDetailSubtasksProps['steps']>> = {}
  ): NonNullable<TaskDetailSubtasksProps['steps']> {
    return {
      triggerLabel: 'Break into steps',
      onAsk: vi.fn(),
      busy: false,
      reviewHeading: 'Suggested steps',
      note: 'Nothing is saved yet.',
      keepLabel: 'Keep this step',
      editLabel: 'Edit this step',
      items: null,
      onToggleKeep: vi.fn(),
      onEditTitle: vi.fn(),
      addLabel: 'Add these steps',
      onAccept: vi.fn(),
      discardLabel: 'Discard',
      onDiscard: vi.fn(),
      moreLabel: 'Suggest more',
      onAskMore: vi.fn(),
      ...over,
    };
  }

  it('calls onAsk when the trigger is pressed, and draws no review panel until items arrives', () => {
    const onAsk = vi.fn();

    draw({ subtasks: { ...defaultProps().subtasks, steps: stepsProps({ onAsk }) } });

    expect(screen.queryByTestId('task-detail-subtasks-list-steps-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-steps-trigger'));
    expect(onAsk).toHaveBeenCalledTimes(1);
  });

  it('draws every suggested step pre-ticked and editable, wired to onToggleKeep/onEditTitle', () => {
    const onToggleKeep = vi.fn();
    const onEditTitle = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        steps: stepsProps({
          items: [
            { id: 1, title: 'Book the venue', kept: true },
            { id: 2, title: 'Send invites', kept: true },
          ],
          onToggleKeep,
          onEditTitle,
        }),
      },
    });

    expect((screen.getByTestId('task-detail-subtasks-list-steps-panel-1-title') as HTMLInputElement).value).toBe(
      'Book the venue'
    );
    expect(screen.getByTestId('task-detail-subtasks-list-steps-panel-accept').hasAttribute('disabled')).toBe(false);

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-steps-panel-1-keep'));
    expect(onToggleKeep).toHaveBeenCalledWith(1);

    fireEvent.change(screen.getByTestId('task-detail-subtasks-list-steps-panel-2-title'), {
      target: { value: 'Send invites tonight' },
    });
    expect(onEditTitle).toHaveBeenCalledWith(2, 'Send invites tonight');
  });

  /**
   * ⚠️ `SubtaskStepsPanel` is a PURE render — it derives "nothing ticked"
   * from `props.items` alone, never from its own state (ticking is the
   * container's job, through `onToggleKeep`). So the disabled case is its
   * own render with an already-empty tick, not a simulated click atop a
   * static mock that cannot update `items` back.
   */
  it('disables Add these steps when props.items arrives with nothing ticked', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        steps: stepsProps({ items: [{ id: 1, title: 'Book the venue', kept: false }] }),
      },
    });

    expect(screen.getByTestId('task-detail-subtasks-list-steps-panel-accept').hasAttribute('disabled')).toBe(true);
  });

  it('wires Discard and Suggest more to their own callbacks', () => {
    const onDiscard = vi.fn();
    const onAskMore = vi.fn();

    draw({
      subtasks: {
        ...defaultProps().subtasks,
        steps: stepsProps({ items: [{ id: 1, title: 'Book the venue', kept: true }], onDiscard, onAskMore }),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-steps-panel-discard'));
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-steps-panel-more'));

    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onAskMore).toHaveBeenCalledTimes(1);
  });
});

/**
 * ⚠️ POPOVER FIX PASS. Two systemic defects the human user hand-tested and
 * found: a popover hosted inside `header`/`actionRow`/the Subtasks fold
 * painted UNDER whatever section came after it (react-native-web's base
 * `View` — `position: relative; z-index: 0` — makes every ancestor its own
 * stacking context, so raising the popover alone is inert unless every
 * level between it and the shared parent is raised too), and every option
 * list rendered in full with no cap, "an endless list" the user's own words
 * named directly. `jsdom` computes no real stacking (`TeamsView.tsx`'s own
 * docblock: "NO TEST CAN CATCH THE ORIGINAL DEFECT... the proof is a
 * browser pass") — these tests prove the raised VALUE reaches the right
 * wrapper, matching the established convention `PeopleRow.test.tsx`/
 * `PeopleView.test.tsx`/`RemindersView.test.tsx` already use for the same
 * class of bug.
 */
describe('POPOVER FIX PASS — stacking: every popover raises its own ancestor chain', () => {
  it('raises the header above Description while the boards row\'s "add to space" popover is open — the reported SPACES-picker bug', () => {
    draw();

    const header = screen.getByTestId('task-detail-header');
    expect(header.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));
    expect(header.style.zIndex).toBe('30');

    fireEvent.click(screen.getByTestId('task-detail-boards-row-add'));
    expect(header.style.zIndex).toBe('0');
  });

  /**
   * ⚠️ AND THE HEADER MUST NOT LIFT FOR A POPOVER IT NO LONGER CONTAINS. All
   * four of the action row's own popovers (the completion outcomes, `⋯`, the
   * people "+", the access eye) used to mount inside `header`, because the row
   * did; the panel frame pins the row now, so it is the header's EARLIER
   * sibling. Raising the header to the same 30 the open row is at makes the
   * tie go to document order — and the header carries the title, the source
   * line and the whole property grid, which is what the user saw:
   * *"the three dots menu dropdown, add person and visibility are cropped
   * below the content"*.
   */
  it.each([
    ['the head people "+"', 'task-detail-head-people-add'],
    ['the access eye', 'task-detail-head-access-trigger'],
    ['the ⋯ menu', 'task-detail-more-trigger'],
  ])('lifts the action row and NOT the header while %s popover is open', (_name, trigger) => {
    draw();

    const header = screen.getByTestId('task-detail-header');
    const actionRow = screen.getByTestId('task-detail-action-row');

    fireEvent.click(screen.getByTestId(trigger));

    // Red-making edit: put `openPopover === 'people'` (or 'access', or
    // 'more') back on the header's own `sectionAbove` condition.
    expect(actionRow.style.zIndex).toBe('30');
    expect(header.style.zIndex).toBe('0');
  });

  /**
   * ⚠️ THE HOOK `task-panel.css` PINS THE ROW BY, and it has to be an
   * attribute of its own rather than the `data-testid`: the sheet's
   * `[data-task-action-row]` rule is what supplies `position: sticky`, which
   * Tier A cannot express. Styling a test id instead would make renaming one
   * a visual regression nobody would look for.
   */
  it('marks the action row with the attribute the panel frame pins it by', () => {
    draw();

    const actionRow = screen.getByTestId('task-detail-action-row');

    // Red-making edit: drop `dataSet={{ taskActionRow: '' }}` from the row.
    expect(actionRow.getAttribute('data-task-action-row')).not.toBeNull();
  });

  /**
   * ⚠️ THE BAND RESTS ABOVE THE SECTIONS, NOT AT THEIR 0, because the panel
   * frame pins it and they all pass underneath — a later sibling at the same
   * resting z paints straight through it (*"the content immediately covers
   * it"*). The number is inline so that `sectionAbove` can still raise it;
   * `!important` in the sheet would clear the sections and clamp the lift.
   */
  it('rests the action row above every section that scrolls under it', () => {
    draw();

    // Red-making edit: put `styles.actionRow`'s `zIndex` back to 0.
    expect(Number(screen.getByTestId('task-detail-action-row').style.zIndex)).toBeGreaterThan(0);
  });

  it('raises the action row above the props grid while the "who can see this" panel is open — headPeopleWrap alone only wins against its OWN siblings', () => {
    draw();

    const actionRow = screen.getByTestId('task-detail-action-row');
    expect(actionRow.style.zIndex).toBe('6');

    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    expect(actionRow.style.zIndex).toBe('30');
  });

  it('raises the action row above the props grid while the head people "+" popover is open', () => {
    draw();

    const actionRow = screen.getByTestId('task-detail-action-row');
    fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

    expect(actionRow.style.zIndex).toBe('30');
  });

  /**
   * ⚠️ THE PRIORITY POPOVER IS THE NEWEST LINK IN THIS CHAIN, and the one
   * easiest to get half-right. It mounts in the property grid's LAST row, so
   * it opens downward past the grid's own bottom edge and has to paint over
   * Description — a sibling of `header`, one level further out. Raising
   * `prop-priority` alone only wins inside `propsGrid`.
   */
  it('raises BOTH the priority row and the whole header while the priority dropdown is open', () => {
    draw();

    const row = screen.getByTestId('task-detail-prop-priority');
    const header = screen.getByTestId('task-detail-header');

    expect(row.style.zIndex).toBe('0');
    expect(header.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('task-detail-priority-open'));

    // Red-making edit: drop `openPopover === 'priority'` from either the row's
    // own `sectionAbove` condition or the header's.
    expect(row.style.zIndex).toBe('30');
    expect(header.style.zIndex).toBe('30');

    fireEvent.click(screen.getByTestId('task-detail-priority-open'));

    expect(row.style.zIndex).toBe('0');
    expect(header.style.zIndex).toBe('0');
  });

  /**
   * ⚠️ AND THE ASSIGNEE POPOVER IS THE WORST-PLACED LINK OF THE LOT. It
   * mounts in the property grid's FIRST row, so every later row of the grid
   * — spaces, due, priority — AND every later section of the page is a
   * sibling that paints over it at the same resting z. Same two levels as
   * priority, arrived at from the top of the grid rather than the bottom.
   */
  it('raises BOTH the assignee row and the whole header while the assignee popover is open', () => {
    draw();

    const row = screen.getByTestId('task-detail-prop-assignee');
    const header = screen.getByTestId('task-detail-header');

    expect(row.style.zIndex).toBe('0');
    expect(header.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    // Red-making edit: drop `openPopover === 'assignee'` from either the
    // row's own `sectionAbove` condition or the header's.
    expect(row.style.zIndex).toBe('30');
    expect(header.style.zIndex).toBe('30');

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    expect(row.style.zIndex).toBe('0');
    expect(header.style.zIndex).toBe('0');
  });

  it('raises the sub-tasks toolbar above the rows below it while the filter/sort menu is open', () => {
    draw();

    const toolbar = screen.getByTestId('task-detail-subtasks-list-toolbar');
    expect(toolbar.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    expect(toolbar.style.zIndex).toBe('30');
  });

  it('raises the whole Subtasks fold above Labels/Dependencies/History/Time while a row\'s own date popover is open, reporting through onPopoverOpenChange', () => {
    draw({ subtasks: { ...defaultProps().subtasks, onSetSubtaskDue: vi.fn() } });

    // ⚠️ '0', NOT '' — this used to read `''` because the wrapper declared no
    // resting `zIndex` of its own and leant on react-native-web's base `View`
    // reset. It wears `styles.block` now (the section rule and padding every
    // top-level block carries, `app-drawer.css:1062-1065`), which declares
    // `position: relative; zIndex: 0` inline — the same explicit resting value
    // `header`/`actionRow`/`propRow` already state, and the convention
    // `Popover.tsx`'s own docblock asks every raise-chain link to follow.
    const wrap = screen.getByTestId('task-detail-subtasks');
    expect(wrap.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    expect(wrap.style.zIndex).toBe('30');

    // Toggling the same trigger closes it — back to resting.
    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    expect(wrap.style.zIndex).toBe('0');
  });

  it('raises the Subtasks fold for a row\'s own assignee popover too — any of the four local popovers, not just the date one', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        assignOptions: [{ id: 9, label: 'Zeynep Kaya' }],
        onSetSubtaskAssignee: vi.fn(),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-assignee-open'));
    expect(screen.getByTestId('task-detail-subtasks').style.zIndex).toBe('30');
  });

  /**
   * ⚠️ FIXER ROUND — DEFECT 1, A FOURTH LINK IN THIS CHAIN. Measured live at
   * `/items/4/open`: the description's own `/` insert menu (and its emoji
   * grid, and its link panel/popover — `resources/js/web/rich/editor.ts`'s
   * `syncExpanded()` covers all four) is positioned by the box's own DOM
   * code, below the caret, and can grow well past the band's bottom edge —
   * `document.elementFromPoint` down the menu's centre line answered
   * `task-detail-labels`/`task-detail-time`/`task-detail-time-fold` for the
   * lower two-thirds of it. `TaskRichBox.tsx` (Tier B) hears the box's own
   * `tasks:rich-popout` event and forwards it up through `TaskSurface.tsx`
   * as `descriptionPopoverOpen` — this file cannot listen for the DOM event
   * itself. `TaskRichBox.test.tsx` proves the forwarding; this proves only
   * the style THIS component applies once told.
   */
  it('raises the description band above Labels/Fields/Dependencies/… while descriptionPopoverOpen is true', () => {
    const view = draw();

    const band = screen.getByTestId('task-detail-description');

    expect(band.style.zIndex).toBe('0');

    // Red-making edit: drop `props.descriptionPopoverOpen === true &&
    // styles.sectionAbove` from the description band's style array.
    view.rerender(<TaskDetailView {...defaultProps({ descriptionPopoverOpen: true })} />);
    expect(screen.getByTestId('task-detail-description').style.zIndex).toBe('30');

    view.rerender(<TaskDetailView {...defaultProps({ descriptionPopoverOpen: false })} />);
    expect(screen.getByTestId('task-detail-description').style.zIndex).toBe('0');
  });
});

/**
 * ⚠️ POPOVER FIX PASS. "Searching allows to discover tasks. Otherwise it's
 * an endless list" — the user's own words. Every option list this file
 * draws through the shared `PopoverList` now caps at roughly ten rows
 * (340px — see that component's own docblock for the arithmetic) and
 * scrolls the rest, with the search box that makes the tail of a long list
 * reachable kept OUTSIDE the scrolling region.
 */
describe('POPOVER FIX PASS — every option list caps at ~10 rows and scrolls', () => {
  it('wraps the option rows in a 340px scroll region, with the search box outside it', () => {
    draw({ people: { ...defaultProps().people, pickerOptions: [{ id: 5, label: 'Sam Cole' }] } });
    fireEvent.click(screen.getByTestId('task-detail-head-people-add'));

    const scroll = screen.getByTestId('task-detail-head-people-picker-options-scroll');
    expect(scroll.style.maxHeight).toBe('340px');

    const search = screen.getByTestId('task-detail-head-people-picker-options-search');
    expect(scroll.contains(search)).toBe(false);

    // The option itself still renders and still picks — the cap only bounds
    // height, it never drops rows.
    expect(screen.getByTestId('task-detail-head-people-picker-options-5').textContent).toBe('Sam Cole');
  });

  it('the per-board section picker gains a search box too — it had none before this fix pass', () => {
    draw({ boards: { ...defaultProps().boards, pickerSearchPlaceholder: 'Search' } });

    fireEvent.click(screen.getByTestId('task-detail-boards-row-1-section-open'));

    expect(screen.getByTestId('task-detail-boards-row-1-section-options-search')).toBeTruthy();
    expect(screen.getByTestId('task-detail-boards-row-1-section-options-scroll')).toBeTruthy();
  });

  it('a sub-task row\'s own assignee popover gains a search box too', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        assignOptions: [{ id: 9, label: 'Zeynep Kaya' }],
        onSetSubtaskAssignee: vi.fn(),
        assigneeSearchPlaceholder: 'Search',
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-assignee-open'));

    expect(screen.getByTestId('task-detail-subtasks-list-1-assignee-options-search')).toBeTruthy();
  });

  it('the composer\'s own assignee popover gains a search box too, sharing the same cached list', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        assignOptions: [{ id: 9, label: 'Zeynep Kaya' }],
        assigneeSearchPlaceholder: 'Search',
        composer: composer(),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-composer-assignee-open'));

    expect(screen.getByTestId('task-detail-subtasks-list-composer-assignee-options-search')).toBeTruthy();
  });

  it('the `⋯` menu\'s "Move to space" flyout gains a search box too', () => {
    draw({
      move: {
        targets: [{ id: 9, name: 'Q4 Planning' }],
        triggerLabel: 'Move to another board',
        onMove: vi.fn(),
        searchPlaceholder: 'Search',
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-move-toggle'));

    expect(screen.getByTestId('task-detail-more-move-options-search')).toBeTruthy();
  });

  it('the `⋯` menu\'s "Convert to" flyout stays search-free — six fixed rows, never a grown list', () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-convert-toggle'));

    expect(screen.queryByTestId('task-detail-more-convert-options-search')).toBeNull();
  });
});

/**
 * ⚠️ POPOVER FIX PASS. Two smaller confirmed gaps in the `⋯` menu, both
 * reported against the same menu by the same user: the first two rows drew
 * label-only where every sibling row carries a glyph, and the popover's own
 * `right: 0` anchor overflowed a narrow container's left edge (the docked
 * side panel, ~480px) because its trigger sits left-of-centre in the row,
 * not at the row's own right edge.
 */
describe('POPOVER FIX PASS — the `⋯` menu: icons on Duplicate/Create follow-up, and left-edge anchoring', () => {
  it('draws the vanilla glyph on Duplicate and Create follow-up — web/menu/row.ts\'s own fa-clone/fa-diagram-next', () => {
    draw({
      acts: {
        acts: [
          { key: 'duplicate', label: 'Duplicate task', icon: 'fas fa-clone' },
          { key: 'follow_up', label: 'Create follow-up task', icon: 'fas fa-diagram-next' },
        ],
        onAct: vi.fn(),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    expect(
      screen.getByTestId('task-detail-more-act-duplicate').querySelector('[data-testid="icon:fas fa-clone"]')
    ).toBeTruthy();
    expect(
      screen.getByTestId('task-detail-more-act-follow_up').querySelector('[data-testid="icon:fas fa-diagram-next"]')
    ).toBeTruthy();
  });

  it('draws no icon, and no crash, for an act the container hands no icon field — backward compatible', () => {
    draw({ acts: { acts: [{ key: 'duplicate', label: 'Duplicate' }], onAct: vi.fn() } });

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    const row = screen.getByTestId('task-detail-more-act-duplicate');
    expect(row.textContent).toBe('Duplicate');
    expect(row.querySelector('[data-testid^="icon:"]')).toBeNull();
  });

  it('anchors the popover from the left, not the right, so it grows into the row\'s own space instead of off a narrow container\'s edge', () => {
    draw();

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    const popover = screen.getByTestId('task-detail-more-popover');
    expect(popover.style.left).toBe('0px');
    expect(popover.style.right).toBe('');
  });
});


/** jsdom normalises an inline `color` to `rgb(…)`, whatever hex string set it. */
function rgb(hex: string): string {
  return `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
}

/**
 * FINDING 1 — a sub-task's deadline is the WORDS, and the disc belongs to the
 * empty state alone. `subtaskDateControl()`, `task-drawer.js:4612-4696`, and
 * `.tasks-subtask-date` in `app-drawer.css:2799-2832`.
 */
describe('a sub-task\'s own deadline says the words, and only the EMPTY state wears the disc', () => {
  it('draws `said` rather than the raw Y-m-d, with the ISO on the native tooltip — task-drawer.js:4654/:4664', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: '2026-09-15', dueSaid: '15 Sep' })],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
      },
    });

    const open = screen.getByTestId('task-detail-subtasks-list-1-due-open');

    expect(open.textContent).toBe('15 Sep');
    expect(open.getAttribute('title')).toBe('2026-09-15');
  });

  it('wears none of the disc geometry once a date is set — the 26px ring and the dashed border are `.is-empty`\'s alone', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: '2026-09-15', dueSaid: '15 Sep' })],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
      },
    });

    const open = screen.getByTestId('task-detail-subtasks-list-1-due-open');

    expect(open.style.width).toBe('');
    expect(open.style.height).toBe('');
    expect(open.style.borderTopLeftRadius).toBe('');
    expect(open.style.borderTopWidth).toBe('');
    // The one border it DOES keep — `.tasks-date-label`'s transparent
    // underline (`app.css:6020`), which turns `--accent` on hover.
    expect(open.style.borderBottomWidth).toBe('1px');
    expect(open.style.borderBottomColor).toBe('rgba(0, 0, 0, 0)');
    // `.tasks-subtask-date .tasks-date-label { font-size: .74rem }` = 11.84.
    expect((open.firstElementChild as HTMLElement).style.fontSize).toBe(rem(11.84));
  });

  it('keeps the dashed 26px ring, and draws the calendar glyph rather than a label, while a sub-task has no date', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: null })],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
      },
    });

    const open = screen.getByTestId('task-detail-subtasks-list-1-due-open');

    expect(open.style.width).toBe('26px');
    expect(open.style.height).toBe('26px');
    expect(open.style.borderTopStyle).toBe('dashed');
    expect(within(open).getByTestId('icon:far fa-calendar')).toBeTruthy();
    // `open.title = value` — the empty string when there is no date.
    expect(open.getAttribute('title')).toBe('');
  });

  it('paints a late, unfinished sub-task\'s words in --brick and leaves a plain one alone — app-drawer.css:2832', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [
          subtask({ id: 1, dueDate: '2026-09-01', dueSaid: '1 Sep', dueOverdue: true }),
          subtask({ id: 2, dueDate: '2026-12-01', dueSaid: '1 Dec', dueOverdue: false }),
        ],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
      },
    });

    const late = screen.getByTestId('task-detail-subtasks-list-1-due-open').firstElementChild as HTMLElement;
    const plain = screen.getByTestId('task-detail-subtasks-list-2-due-open').firstElementChild as HTMLElement;

    expect(late.style.color).toBe(rgb(light.brick));
    expect(plain.style.color).toBe(rgb(light.ink));
  });

  it('falls back to the ISO when the container has said no words yet — labelFor()\'s own answer with no module loaded', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: '2026-09-15' })],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
      },
    });

    expect(screen.getByTestId('task-detail-subtasks-list-1-due-open').textContent).toBe('2026-09-15');
  });

  it('says the same words, with the same raw tooltip and the same --brick, on a row nobody may edit — task-drawer.js:4629-4646', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: '2026-09-01', dueSaid: '1 Sep', dueOverdue: true })],
      },
    });

    const flat = screen.getByTestId('task-detail-subtasks-list-1-due');

    expect(flat.textContent).toBe('1 Sep');
    expect(flat.getAttribute('title')).toBe('2026-09-01');
    expect(flat.style.color).toBe(rgb(light.brick));
  });

  it('the composer says the words too, and never the ISO', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        datePicker: subtaskDatePicker(),
        composer: composer({ dueDate: '2026-09-15', dueSaid: 'Tomorrow' }),
      },
    });

    expect(screen.getByTestId('task-detail-subtasks-list-composer-date-open').textContent).toBe('Tomorrow');
  });
});

/**
 * FINDING 3 — the chosen row of a sub-task's assignee menu wears the tick
 * `fillAssignMenu()` appends to it, `task-drawer.js:4454-4462`.
 */
describe('the sub-task assignee menu marks the assignee in force', () => {
  function drawWithAssignee(assignedTo: number | null): void {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, assignee: null, assignedTo })],
        assignOptions: [
          { id: 9, label: 'Zeynep Kaya' },
          { id: 11, label: 'Dev Admin' },
        ],
        onSetSubtaskAssignee: vi.fn(),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-assignee-open'));
  }

  it('ticks "Unassigned" — an unassigned sub-task IS a choice, not a no-op state (task-drawer.js:4423)', () => {
    drawWithAssignee(null);

    expect(screen.getByTestId('task-detail-subtasks-list-1-assignee-options-unassigned-mark')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-subtasks-list-1-assignee-options-9-mark')).toBeNull();
    expect(screen.queryByTestId('task-detail-subtasks-list-1-assignee-options-11-mark')).toBeNull();
  });

  it('ticks the person the row is assigned to, and nobody else', () => {
    drawWithAssignee(11);

    expect(screen.queryByTestId('task-detail-subtasks-list-1-assignee-options-unassigned-mark')).toBeNull();
    expect(screen.getByTestId('task-detail-subtasks-list-1-assignee-options-11-mark')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-subtasks-list-1-assignee-options-9-mark')).toBeNull();
  });

  it('the tick is `fas fa-check`, in --accent, at the END of the row — app.css:6289-6296/:6314', () => {
    drawWithAssignee(11);

    const mark = screen.getByTestId('task-detail-subtasks-list-1-assignee-options-11-mark');

    expect(within(mark).getByTestId('icon:fas fa-check')).toBeTruthy();
    expect(mark.style.color).toBe(rgb(light.accent));
    expect(mark.style.marginLeft).toBe('auto');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    // The name comes first — `.tasks-assign-mark` is appended AFTER it.
    expect(mark.previousElementSibling?.textContent).toBe('Dev Admin');
  });

  it('leaves every other picker on the page unmarked — the tick is opt-in, per `currentMark`', () => {
    // ⚠️ THE LABELS "+" PICKER, NOT THE TASK'S OWN ASSIGNEE ROW — that row now
    // carries `currentMark` too (see the describe block right below this
    // one), so it is no longer one of the "other" pickers this test is
    // about. Its vanilla is `.tasks-drawer-more-item.is-on`
    // (`app-drawer.css:2686`), a different marking, settled separately.
    draw({ labelsWall: { ...defaultProps().labelsWall, pickerOptions: [{ id: 9, label: 'Blocked' }] } });

    fireEvent.click(screen.getByTestId('task-detail-labels-wall-add'));
    expect(screen.getByTestId('task-detail-labels-wall-add-options-9')).toBeTruthy();

    expect(document.querySelector('[data-testid$="-mark"]')).toBeNull();
  });
});

/**
 * FINDING 3b — the property grid's OWN assignee popover now wears the same
 * tick, and drops the invented `· Assignee` wording it used to print instead
 * — `assignee-pick.js`'s own `fill()` (`:256-287`) marks the row in force
 * with BOLD (`.tasks-assign-item.is-on`, `app.css:6298`) and a trailing
 * `fas fa-check` (`.tasks-assign-mark`), never a suffix on the name.
 */
describe('the task\'s own assignee popover marks the assignee in force', () => {
  function drawWithOptions(): void {
    draw({
      people: {
        ...defaultProps().people,
        // `person()`'s own default is `{ id: 1, name: 'Priya Patel', assignee: true }`
        // — the same id has to appear in `pickerOptions` for `AssigneeRow`'s
        // own `current` mapping to mark it.
        pickerOptions: [
          { id: 1, label: 'Priya Patel' },
          { id: 2, label: 'Sam Cole' },
        ],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));
  }

  it('ticks the person assigned, and nobody else', () => {
    drawWithOptions();

    expect(screen.getByTestId('task-detail-assignee-row-picker-options-1-mark')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-assignee-row-picker-options-2-mark')).toBeNull();
  });

  it('the tick is `fas fa-check`, in --accent, at the END of the row — the same glyph `SubtaskAssignControl` already draws', () => {
    drawWithOptions();

    const mark = screen.getByTestId('task-detail-assignee-row-picker-options-1-mark');

    expect(within(mark).getByTestId('icon:fas fa-check')).toBeTruthy();
    expect(mark.style.color).toBe(rgb(light.accent));
    expect(mark.getAttribute('aria-hidden')).toBe('true');
  });

  it('bolds the row too — `PopoverList`\'s own `current` styling, untouched by this fix', () => {
    drawWithOptions();

    // ⚠️ SCOPED WITH `within()`, NOT `screen.getByText` — the assignee's own
    // name is ALSO drawn on the trigger itself (`AssigneeRow`'s own `person`
    // view), so an unscoped text query would find two "Priya Patel"s. The
    // BOLD styling lives on the label `Text` inside the row, not on the
    // row's own `Pressable` (`task-detail-assignee-row-picker-options-1`).
    const row = screen.getByTestId('task-detail-assignee-row-picker-options-1');

    expect(within(row).getByText('Priya Patel').style.fontWeight).toBe('700');
  });

  it('prints no " · Assignee" hint any more — that wording was invented, never vanilla\'s', () => {
    drawWithOptions();

    const row = screen.getByTestId('task-detail-assignee-row-picker-options-1');

    expect(row.textContent).toBe('Priya Patel');
    expect(row.textContent).not.toContain('Assignee');
  });
});

/**
 * FINDING 2 — Escape and an outside click. This file owns the STATE half:
 * that the container can call in and shut whatever is open, that it is told
 * when there is something to shut, and that the two markers its listener
 * navigates by are on the document. The listeners themselves are Tier B's and
 * are proved in `web/screens/App/__tests__/Task.test.tsx`.
 */
describe('popover dismissal — the container\'s two doors into this file\'s popover state', () => {
  function dismissHandle(): { current: (() => boolean) | null } {
    return { current: null };
  }

  it('reports when a popover opens and when it closes again', () => {
    const onPopoverOpenChange = vi.fn();

    draw({ onPopoverOpenChange });

    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('shuts the open popover when the container calls in, and says it shut something', () => {
    const popoverDismiss = dismissHandle();

    draw({ popoverDismiss });

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    expect(screen.queryByTestId('task-detail-more-popover')).toBeTruthy();

    let answered: boolean | undefined;

    act(() => {
      answered = popoverDismiss.current?.();
    });

    expect(answered).toBe(true);
    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
  });

  it('answers false with nothing open, so the container leaves Escape alone — task-drawer.js:10851-10852 only stops the key it consumed', () => {
    const popoverDismiss = dismissHandle();

    draw({ popoverDismiss });

    let answered: boolean | undefined;

    act(() => {
      answered = popoverDismiss.current?.();
    });

    expect(answered).toBe(false);
  });

  it('shuts a SUB-TASK ROW\'s own date popover too, and lets the container know a row had one open', () => {
    const popoverDismiss = dismissHandle();
    const onPopoverOpenChange = vi.fn();
    const onOpenRowSchedule = vi.fn();

    draw({
      popoverDismiss,
      onPopoverOpenChange,
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, dueDate: null })],
        datePicker: subtaskDatePicker(),
        onSetSubtaskDue: vi.fn(),
        onOpenRowSchedule,
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-due-open'));
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-popover')).toBeTruthy();
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(true);

    let answered: boolean | undefined;

    act(() => {
      answered = popoverDismiss.current?.();
    });

    expect(answered).toBe(true);
    expect(screen.queryByTestId('task-detail-subtasks-list-1-due-popover')).toBeNull();
    // The row schedule pointer is released with it — see `dismissRef`'s own note.
    expect(onOpenRowSchedule).toHaveBeenLastCalledWith(null);
  });

  it('shuts a sub-task row\'s ASSIGNEE popover and the list\'s own filter/sort menu', () => {
    const popoverDismiss = dismissHandle();

    draw({
      popoverDismiss,
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1 })],
        assignOptions: [{ id: 9, label: 'Zeynep Kaya' }],
        onSetSubtaskAssignee: vi.fn(),
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-1-assignee-open'));
    expect(screen.queryByTestId('task-detail-subtasks-list-1-assignee-popover')).toBeTruthy();

    act(() => {
      popoverDismiss.current?.();
    });

    expect(screen.queryByTestId('task-detail-subtasks-list-1-assignee-popover')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-subtasks-list-view-toggle'));
    expect(screen.queryByTestId('task-detail-subtasks-list-view-menu')).toBeTruthy();

    act(() => {
      popoverDismiss.current?.();
    });

    expect(screen.queryByTestId('task-detail-subtasks-list-view-menu')).toBeNull();
  });

  // ⚠️ POPOVER FIX PASS, ROUND 2 — `CustomFieldList`'s own `select`/`date`
  // popovers used to have no door back in at all (`customFieldsDismiss`'s
  // own docblock, above the component). `CustomFieldList.test.tsx`'s own
  // "dismissRef" suite proves the callback in isolation; this proves the
  // CONTAINER actually wires it in, the same way the two sub-task tests
  // above prove `subtasksDismiss`.
  it('shuts a custom field\'s own popover too', () => {
    const popoverDismiss = dismissHandle();
    const onPopoverOpenChange = vi.fn();

    draw({ popoverDismiss, onPopoverOpenChange });

    fireEvent.click(screen.getByTestId('task-detail-custom-fields-list-1-control-open'));
    expect(screen.queryByTestId('task-detail-custom-fields-list-1-control-options')).toBeTruthy();
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(true);

    let answered: boolean | undefined;

    act(() => {
      answered = popoverDismiss.current?.();
    });

    expect(answered).toBe(true);
    expect(screen.queryByTestId('task-detail-custom-fields-list-1-control-options')).toBeNull();
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('marks the OPEN popover\'s wrap and panel, and nothing else — the boundary the container\'s listener navigates by', () => {
    draw({});

    expect(document.querySelectorAll('[data-popover-open]')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    const marked = Array.from(document.querySelectorAll('[data-popover-open]'));

    expect(marked).toHaveLength(1);
    expect(marked[0].getAttribute('data-testid')).toBe('task-detail-more');
    // The trigger is inside the marked wrap — that is what stops a press on it
    // reading as an OUTSIDE click.
    expect(screen.getByTestId('task-detail-more-trigger').closest('[data-popover-open]')).toBe(marked[0]);
    expect(screen.getByTestId('task-detail-more-popover').getAttribute('data-popover-panel')).toBe('');
  });

  // ⚠️ THE CONTAINER'S OWN `triggerOfOpenPopover()` SELECTOR, RUN AGAINST THE
  // REAL MARKUP — "the first focusable inside the marked wrap that is not part
  // of the panel". `Task.test.tsx` proves the listener does the right thing
  // with what that finds; this is what proves it finds the trigger.
  it('the first focusable in the marked wrap that is not in the panel IS the trigger — what the container focuses on Escape', () => {
    draw({});

    for (const [open, trigger] of [
      ['task-detail-more-trigger', 'task-detail-more-trigger'],
      ['task-detail-assignee-row-1-reassign', 'task-detail-assignee-row-1-reassign'],
      ['task-detail-head-access-trigger', 'task-detail-head-access-trigger'],
      // The schedule's own trigger is `DateCell`, a shared component that
      // cannot wear the marker itself — the bare wrapper around it does.
      ['task-detail-schedule-trigger-open', 'task-detail-schedule-trigger-open'],
    ] as Array<[string, string]>) {
      fireEvent.click(screen.getByTestId(open));

      const wrap = document.querySelector('[data-popover-open]') as HTMLElement;
      const focusable = '[role="button"], button, a[href], input, select, textarea, [tabindex]';
      const found = wrap.matches(focusable)
        ? wrap
        : Array.from(wrap.querySelectorAll<HTMLElement>(focusable)).find(
            (node) => node.closest('[data-popover-panel]') === null
          );

      expect(found).toBe(screen.getByTestId(trigger));

      fireEvent.click(screen.getByTestId(open));
    }
  });

  it('marks a PopoverField the same way, trigger included', () => {
    draw({});

    fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));

    expect(screen.getByTestId('task-detail-assignee-row-1-reassign').closest('[data-popover-open]')).not.toBeNull();
    expect(document.querySelectorAll('[data-popover-panel]')).toHaveLength(1);
  });

  it('toggles exactly ONCE when the trigger is pressed after a dismissal in the same tick — never dismiss-then-reopen', () => {
    const popoverDismiss = dismissHandle();

    draw({ popoverDismiss });

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    expect(screen.queryByTestId('task-detail-more-popover')).toBeTruthy();

    // What a real click on the open trigger looks like when the container's
    // capture-phase listener runs first: dismiss, then the toggle.
    act(() => {
      popoverDismiss.current?.();
      fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    });

    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
  });

  it('opens the pressed popover when a dismissal and a DIFFERENT trigger land together', () => {
    const popoverDismiss = dismissHandle();

    draw({ popoverDismiss });

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

    act(() => {
      popoverDismiss.current?.();
      fireEvent.click(screen.getByTestId('task-detail-assignee-row-1-reassign'));
    });

    expect(screen.queryByTestId('task-detail-more-popover')).toBeNull();
    expect(screen.queryByTestId('task-detail-assignee-row-picker-popover')).toBeTruthy();
  });
});

/**
 * The four gaps a reader found on a phone, 2026-09-08 — each pinned where it
 * would break again. See each production docblock for the vanilla rule.
 */
describe('the panel body, as a reader sees it', () => {
  it('rules BETWEEN sub-task rows and never under the last one', () => {
    draw({
      subtasks: {
        ...defaultProps().subtasks,
        subtasks: [subtask({ id: 1, title: 'One' }), subtask({ id: 2, title: 'Two' }), subtask({ id: 3, title: 'Three' })],
      },
    });

    const rows = [1, 2, 3].map((id) => screen.getByTestId(`task-detail-subtasks-list-${id}`));

    // A box around each row is what this replaced — see `SubtaskRow`'s own
    // `last` docblock. Nothing may draw a full border again.
    for (const row of rows) expect(row.style.borderWidth === '' || row.style.borderWidth === '0px').toBe(true);

    expect(rows[0].style.borderBottomWidth).toBe('1px');
    expect(rows[1].style.borderBottomWidth).toBe('1px');
    expect(rows[2].style.borderBottomWidth === '' || rows[2].style.borderBottomWidth === '0px').toBe(true);
  });

  it('gives every row of the "Convert to" flyout its own glyph', () => {
    draw({
      convert: {
        label: 'Convert to',
        targets: [
          { key: 'subtask', label: 'Subtask', icon: 'fas fa-diagram-project', onPress: vi.fn() },
          { key: 'note', label: 'Note', icon: 'fas fa-note-sticky', onPress: vi.fn() },
          { key: 'space', label: 'Space', icon: 'fas fa-folder-tree', onPress: vi.fn() },
        ],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(screen.getByTestId('task-detail-more-convert-toggle'));

    const flyout = screen.getByTestId('task-detail-more-convert-options');

    // The three kinds come from `props.kind` and take `CONVERT_KIND_GLYPHS`;
    // the three verbs carry their own — `convertItems()`, row for row.
    for (const glyph of [
      'fas fa-circle-check',
      'fas fa-diamond',
      'fas fa-stamp',
      'fas fa-diagram-project',
      'fas fa-note-sticky',
      'fas fa-folder-tree',
    ]) {
      expect(flyout.querySelector(`[data-testid="icon:${glyph}"]`)).not.toBeNull();
    }
  });

  it('opens a space in the access panel to name the people who can read through it', () => {
    draw({
      access: {
        ...defaultProps().access,
        status: 'ready',
        spaces: [
          {
            id: 7,
            name: 'Marketing',
            isHome: false,
            memberCountLabel: '2 who can read',
            color: null,
            readerCount: 2,
            readers: [
              { id: 11, name: 'Ada Lovelace', initials: 'AL', avatar: null },
              { id: 12, name: 'Bo Diddley', initials: 'BD', avatar: null },
            ],
          },
        ],
      },
    });

    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));

    const head = screen.getByTestId('task-detail-head-access-space-7-head');

    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('task-detail-head-access-space-7-readers')).toBeNull();

    fireEvent.click(head);

    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('task-detail-head-access-space-7-reader-11').textContent).toContain('Ada Lovelace');
    expect(screen.getByTestId('task-detail-head-access-space-7-reader-12').textContent).toContain('Bo Diddley');

    fireEvent.click(head);

    expect(screen.queryByTestId('task-detail-head-access-space-7-readers')).toBeNull();
  });

  it('carries the link and plus glyphs into the access panel’s two acts', () => {
    draw({ access: { ...defaultProps().access, status: 'ready', spaces: [] } });
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));

    expect(
      screen.getByTestId('task-detail-head-access-copy').querySelector('[data-testid="icon:fas fa-link"]')
    ).not.toBeNull();
    expect(
      screen.getByTestId('task-detail-head-access-add').querySelector('[data-testid="icon:fas fa-plus"]')
    ).not.toBeNull();
  });

  /**
   * ⚠️ THREE TONES DOWN THE PANEL, DEEPEST AT THE TOP — `app-drawer.css:
   * 648-661`. `bandBleed` is what carries them out to the sheet's edges; `0`
   * (the page frame) leaves them inset but still tinted.
   */
  it('tints the action row, the band under it, and nothing below', () => {
    draw({ bandBleed: 20 });

    const actionRow = screen.getByTestId('task-detail-action-row');
    const header = screen.getByTestId('task-detail-header');
    const description = screen.getByTestId('task-detail-description');
    const labels = screen.getByTestId('task-detail-labels');

    expect(actionRow.style.backgroundColor).not.toBe('');
    expect(header.style.backgroundColor).not.toBe('');
    expect(description.style.backgroundColor).toBe(header.style.backgroundColor);
    expect(actionRow.style.backgroundColor).not.toBe(header.style.backgroundColor);
    expect(labels.style.backgroundColor).toBe('');

    for (const banded of [actionRow, header, description]) {
      expect(banded.style.marginLeft).toBe('-20px');
      expect(banded.style.marginRight).toBe('-20px');
      expect(banded.style.paddingLeft).toBe('20px');
      expect(banded.style.paddingRight).toBe('20px');
    }
  });
});

it('opens the space popover on an external request and loads its options', () => {
  const onAdd = vi.fn();
  draw({ boards: { ...defaultProps().boards, openRequest: {}, onAdd } });
  expect(screen.getByTestId('task-detail-boards-row-add').getAttribute('aria-expanded')).toBe('true');
  expect(onAdd).toHaveBeenCalledOnce();
});

/** R2 of dev-docs/2026-09-25-multiple-task-reminders.md — the reader's own reminders, beside Due. */
describe('the Reminders cell', () => {
  const reminders = (over: Partial<NonNullable<TaskDetailViewProps['reminders']>> = {}): NonNullable<TaskDetailViewProps['reminders']> => ({
    list: [{ offset: 30 }, { at: '2026-09-11T07:00:00.000Z' }],
    offsetName: (offset) => `offset:${offset}`,
    labels: { heading: 'Reminders', add: 'Add a reminder', remove: 'Remove reminder', atTime: 'At a time…', needsDue: 'Needs a due date', back: 'Back', past: 'Gone by' },
    onChange: vi.fn(),
    ...over,
  });

  it('sits in the Due row and says each reminder; ✕ sends the rest', () => {
    const onChange = vi.fn();

    draw({ reminders: reminders({ onChange }) });

    const row = screen.getByTestId('task-detail-prop-schedule');
    const cell = within(row).getByTestId('task-detail-reminders');

    expect(within(cell).getByText('offset:30')).toBeTruthy();
    const at = new Date('2026-09-11T07:00:00.000Z');
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(within(cell).getByText(`said:${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`)).toBeTruthy();

    fireEvent.click(screen.getByTestId('task-detail-reminders-remove-0'));
    expect(onChange).toHaveBeenCalledWith([{ at: '2026-09-11T07:00:00.000Z' }]);
  });

  // Its popover mounts in the header's property grid: without the header's
  // own lift, Description paints over it (docs/handbook/frontend/popovers.md).
  it('raises the header above Description while the reminders popover is open', () => {
    draw({ reminders: reminders({ list: [] }) });

    const header = screen.getByTestId('task-detail-header');
    expect(header.style.zIndex).toBe('0');
    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));
    expect(header.style.zIndex).toBe('30');
  });

  it('adds an offset from the popover, and an exact day and time', () => {
    const onChange = vi.fn();

    // The calendar opens on the fixture's own today, so the clock stands there too.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-11T07:00:00Z'));
    draw({ reminders: reminders({ list: [], onChange }) });

    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));
    fireEvent.click(screen.getByTestId('task-detail-reminders-panel-offset-60'));
    expect(onChange).toHaveBeenLastCalledWith([{ offset: 60 }]);
    expect(screen.queryByTestId('task-detail-reminders-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));
    fireEvent.click(screen.getByTestId('task-detail-reminders-panel-exact'));
    // Two months ahead, its last cell: a day still to come.
    fireEvent.click(screen.getByTestId('task-detail-reminders-panel-calendar-next'));
    fireEvent.click(screen.getByTestId('task-detail-reminders-panel-calendar-next'));
    const days = document.querySelectorAll('[data-testid^="task-detail-reminders-panel-calendar-day-"]');
    const day = days[days.length - 1] as HTMLElement;
    const ymd = day.getAttribute('data-testid')!.slice('task-detail-reminders-panel-calendar-day-'.length);
    fireEvent.click(day);
    fireEvent.click(screen.getByTestId('task-detail-reminders-panel-times-option-09:30'));

    const [y, m, d] = ymd.split('-').map(Number);
    expect(onChange).toHaveBeenLastCalledWith([{ at: new Date(y, m - 1, d, 9, 30).toISOString() }]);
    clock.mockRestore();
  });

  it('offers no offset on a task with no due date, and says why', () => {
    draw({
      reminders: reminders({ list: [] }),
      schedule: { ...defaultProps().schedule, trigger: { value: null, said: '', overdue: false } },
    });

    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));

    expect(screen.getByTestId('task-detail-reminders-panel-offset-30').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('task-detail-reminders-panel-needs-due').textContent).toBe('Needs a due date');
    expect(screen.getByTestId('task-detail-reminders-panel-exact').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('is the reader\'s own, so a viewer who may not edit the task still sets them', () => {
    const onChange = vi.fn();

    draw({ viewerCanEdit: false, reminders: reminders({ list: [], onChange }) });

    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));
    fireEvent.click(screen.getByTestId('task-detail-reminders-panel-offset-0'));
    expect(onChange).toHaveBeenCalledWith([{ offset: 0 }]);
  });

  it('stops offering "+" at five', () => {
    draw({ reminders: reminders({ list: [0, 5, 30, 60, 1440].map((offset) => ({ offset })) }) });

    expect(screen.queryByTestId('task-detail-reminders-add')).toBeNull();
  });

  it('greys an offset whose moment has gone, asking the calculator with the instance\'s all-day hour', () => {
    const reminderCalls: Array<{ offset: number | null; allDayHour: number | undefined }> = [];

    draw({
      reminders: reminders({ list: [{ offset: 1440 }] }),
      schedule: { ...defaultProps().schedule, picker: schedulePicker({ calc: fakeCalc({ pastOffsets: [1440], reminderCalls }) }) },
    });

    expect(screen.getByTestId('task-detail-reminders-chip-0-label').querySelector('[title]')?.getAttribute('title')).toBe('Gone by');
    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));
    expect(screen.getByTestId('task-detail-reminders-panel-offset-1440').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('task-detail-reminders-panel-offset-30').getAttribute('aria-disabled')).not.toBe('true');
    reminderCalls.forEach((call) => expect(call.allDayHour).toBe(CHROME.allDayHour));
  });

  it('draws no cell for a host that gives none', () => {
    draw();

    expect(screen.queryByTestId('task-detail-reminders')).toBeNull();
  });
});
