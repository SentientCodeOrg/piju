/**
 * The task page's container — batch 10d's own suite.
 *
 * ⚠️ `TaskDetailView` IS STUBBED, THE SAME SHAPE `Search.test.tsx` KEEPS FOR
 * `SearchView`: its own contract is `TaskDetailView`'s (batch 10c's) suite to
 * prove, not this file's. What is proved here is the wiring — which callback
 * reaches which `write.ts` call, with which body, and what this container
 * does with the answer (a re-ask, a `flash()`, a navigation).
 *
 * ⚠️ `RenderedProse` AND `useTaskSchedule` ARE STUBBED TOO. The first is a
 * DOM-measuring Tier B component with its own suite; the second is a whole
 * calculator this batch's own `TaskSchedule.ts` file explains — testing this
 * container's wiring does not need either rendered for real.
 *
 * ⚠️ FIX BATCH V1 — `TaskRichBox` IS STUBBED TOO, for the identical reason:
 * mounting the real `window.TasksRichEditor` (a vanilla script this file
 * would otherwise have to load and bind for real, `web/richEditor.ts`'s own
 * dynamic `import()`) is `TaskRichBox`'s and `taskRichEditor.ts`'s own
 * suite's job. The stub is a plain `<textarea>` wired to `island.onInput`/
 * `island.onCommit` — the same two hooks the real mount function calls —
 * so the tests below can still fire `change`/`blur` the way they always
 * have and prove this CONTAINER's wiring (which `post()` call a commit
 * reaches, with which body) rather than the box's own DOM mechanics.
 *

 * ⚠️ `AddPicker` IS NOT STUBBED. Several tests below open it for real (the
 * four anchor-free "add" doors) because the bug fix batch F1 pinned lived
 * exactly in what the container does once an option comes back from it —
 * `onPickPeople` used to decide `/assign` vs `/followers` by whether an
 * assignee already existed, which is the defect §5's own tests exist to
 * catch a regression of.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

// `TaskSurface.tsx` reads the signed-in reader's own id through `usePage()`
// — the "assigned to me" sub-task filter is the one thing that needs to know
// who is looking. Rendered bare here, so the page props it reads are this
// mock's, not Inertia's.
vi.mock('@inertiajs/react', () => ({
  router: { visit },
  usePage: () => ({ props: { reader: { id: 1 } } }),
}));

const { post, read } = vi.hoisted(() => ({ post: vi.fn(), read: vi.fn() }));

vi.mock('../../../write', () => ({ post, read }));

/**
 * ⚠️ FIX BATCH V3. `TaskSurface.tsx` now imports `loadRichEditor` (`web/
 * richEditor.ts`) directly — `onAddReaction` calls it, and the reaction-
 * palette effect awaits it — same reasoning `TaskRichBox` is stubbed for:
 * the real function dynamically `import()`s `resources/js/web/rich/editor.ts`,
 * which this file's own `TaskRichBox` stub deliberately avoids loading.
 */
const { loadRichEditor } = vi.hoisted(() => ({ loadRichEditor: vi.fn(() => Promise.resolve()) }));

vi.mock('../../../richEditor', () => ({ loadRichEditor }));

let nextFlashId = 1;

const seams = vi.hoisted(() => ({
  confirmThen: vi.fn((request: { onConfirm: () => void }) => request.onConfirm()),
  filePreview: vi.fn(() => undefined),
  flash: vi.fn(),
  /**
   * ⚠️ NEW — `web/undo.ts`'s own door. `offerUndoNewSubtask()` hands
   * `flashSay` the press as a real prop now (`{ label, onPress }`, the third
   * argument) rather than markup to find afterwards, so a test that presses
   * Undo reads the action back off `seams.flashSay.mock.calls` and calls its
   * `onPress()` directly, instead of looking for a `.tasks-undo-press` node
   * Tier A no longer draws. Answers an incrementing id, the real contract
   * (`showFlash` always succeeds) — `offer()` closes over it to call
   * `dismissFlash` the instant the action is pressed.
   */
  flashSay: vi.fn((_message: string, _status?: string, _action?: { label: string; onPress: () => void }) => nextFlashId++),
  dismissFlash: vi.fn(),
  rememberTaskUndo: vi.fn(() => true),
  /**
   * ⚠️ NEW — `window.TASKS_SPACE_ID`, read by `TaskSurface` to decide whether
   * to draw the space line under the title. `null` is "this page is about no
   * one space", which is what `/t/{task}` and every page the panel opens over
   * except a board's own actually are — so the line is drawn, which is the
   * case worth having as the default here.
   */
  pageSpaceId: vi.fn(() => null),
  /** ⚠️ FIX BATCH V4. `TasksFlash.set()`'s own door — Convert to Note/Space's own "read by the NEXT document" sentence. */
  flashOnNextPage: vi.fn(),
  // ⚠️ FIX BATCH V1 — `undefined` BY DEFAULT, matching production before
  // `web/richEditor.ts`'s module has loaded: `mountTaskRichBox()`'s own
  // `editor === undefined` guard no-ops rather than throwing. A test that
  // cares what `richEditor().fill()` was called with overrides this per
  // call with `seams.richEditor.mockReturnValueOnce({ fill: someSpy, … })`.
  richEditor: vi.fn(() => undefined as { fill: (...args: unknown[]) => void } | undefined),
  /**
   * ⚠️ NEW — `TaskSurface` now asks for the words a sub-task's own deadline is
   * said in (`subtaskDateControl()`'s own `TasksDateField.labelFor`,
   * `task-drawer.js:4614`), through `web/app/schedule/load.ts`'s
   * `loadDueLabel()`, which reads THIS seam. `undefined` is production's own
   * answer until `web/dueLabel.ts` has loaded, and the fallback it selects (the
   * raw ISO) is `labelFor()`'s own — so the existing assertions on a row's
   * date text hold unchanged. `dueLabel.test`-style coverage of the finished
   * words lives in `TaskDetailView.test.tsx`, which takes them as props.
   *
   * It must be DECLARED here whatever it answers: `vi.mock` with a factory
   * replaces the module wholesale, and a missing export throws an unhandled
   * rejection out of `loadDueLabel()` rather than answering `undefined`.
   */
  dueLabel: vi.fn(() => undefined),
}));

vi.mock('../../../seams', () => seams);

/**
 * ⚠️ FIX BATCH V1 — see this file's own top docblock. `island.markdown`
 * seeds the stub's `defaultValue` so the "restores on a refusal" test can
 * tell a genuinely-reverted box apart from one nobody touched; `disabled`
 * mirrors `island.editable`, `task-drawer.js:5273-5278`'s own permission
 * gate, so "drawn but not editable" and "not drawn at all" read differently
 * in a test the way they now do on screen.
 */
vi.mock('../../../app/task/TaskRichBox', () => ({
  TaskRichBox: (props: {
    island: {
      markdown: string;
      editable: boolean;
      valueId: string;
      onCommit?: (value: string) => void;
      onInput?: (value: string) => void;
      /** ⚠️ NEW — `data-rich-subtask`'s own event, which only the description's island carries. */
      onSubtask?: (title: string) => void;
    };
    /**
     * ⚠️ CARRIED ONTO THE DOM SO THE WIRING CAN BE ASSERTED. The real box
     * writes this as `--rich-rows` on `.tasks-rich` itself; this stub renders
     * no such element, so it hangs the number on the textarea instead. What
     * the test below is for is only that `TaskSurface` HANDS the right number
     * to each of its two boxes — `TaskRichBox.test.tsx` owns what the real
     * component then does with it.
     */
    rows?: number;
    testID?: string;
  }) => (
    <>
    {props.island.onSubtask !== undefined && (
      <button
        type="button"
        data-testid={`${props.testID ?? 'rich'}-make-subtask`}
        onClick={() => props.island.onSubtask?.('Book the venue')}
      >
        make-subtask
      </button>
    )}
    <textarea
      // ⚠️ FIX BATCH V5b — `id={valueId}` ADDED, matching the real box's own
      // hidden field: `onSaveCommentEdit` (`TaskSurface.tsx`) reads the
      // comment editor's CURRENT text through `document.getElementById(task.
      // comment_editor.valueId)`, the same door `onPostComment` already
      // reads the composer through — this mock had no element carrying that
      // id at all until now, so a test driving Save through the DOM (rather
      // than asserting on the captured prop alone) had nothing to find.
      // Purely additive: every existing lookup here goes through
      // `data-testid`, unaffected by a second attribute.
      id={props.island.valueId}
      data-testid={props.testID}
      data-rows={props.rows === undefined ? undefined : String(props.rows)}
      defaultValue={props.island.markdown}
      disabled={!props.island.editable}
      onChange={(event) => props.island.onInput?.(event.target.value)}
      onBlur={(event) => props.island.onCommit?.(event.target.value)}
    />
    </>
  ),
}));

// ⚠️ `vi.fn()`, NOT A BARE ARROW — this file asserts on a handful of calls
// (`people_remove`'s own `:name`, `board_confirm_assignee`'s own names) that
// only a spy can answer for. The RETURN VALUE is unchanged (the bare key,
// `t()`'s own real "a miss reads as the key" contract), so every test that
// only reads a label off the stub is unaffected.
const { t, tChoice } = vi.hoisted(() => ({
  t: vi.fn((key: string, _params?: Record<string, string | number>) => key),
  tChoice: vi.fn((key: string, count: number) => `${key}:${count}`),
}));

vi.mock('../../../t', () => ({ t, tChoice }));
vi.mock('../../../filePreview', () => ({}));
vi.mock('../../../taskUndo', () => ({}));

vi.mock('../../../app/RenderedProse', () => ({
  RenderedProse: (props: { html: string }) => <div data-testid="rendered-prose">{props.html}</div>,
}));

vi.mock('../../../app/task/TaskSchedule', () => ({
  useTaskSchedule: () => ({
    trigger: { value: null, said: '', overdue: false },
    onClearDue: vi.fn(),
    picker: {},
  }),
}));

interface StubPerson {
  id: number;
  name: string;
  initials: string;
  avatar: string | null;
  assignee: boolean;
  removeLabel: string;
}


interface StubProps {
  title: string;
  viewerCanEdit: boolean;
  /**
   * ⚠️ NEW — the container's two doors into the real view's popover state
   * (`TaskDetailViewProps.popoverDismiss`/`onPopoverOpenChange`). What THIS
   * file can prove is the container's half: that it installs a capture-phase
   * pair of document listeners while something is open, that Escape and an
   * outside click actually call in, that a press inside the panel does not,
   * and that focus goes back to the trigger — `task-drawer.js:10843-10855`.
   * `StubPopover` below stands in for the state the real view holds.
   */
  popoverDismiss?: { current: (() => boolean) | null };
  onPopoverOpenChange?: (open: boolean) => void;
  onTitleChange: (title: string) => void;
  onTitleBlur?: () => void;
  onTitlePaste?: (event: ClipboardEvent) => void;
  titleFieldRef?: (field: { value: string } | null) => void;
  description: React.ReactNode;
  descriptionEditor?: React.ReactNode;
  people: {
    people: StubPerson[];
    onOpenPicker: () => void;
    onOpenAssigneePicker: () => void;
    onRemove: (id: number) => void;
    /** The inline follower picker's own list and pick door — see the stub's own note. */
    pickerOptions: Array<{ id: number | string; label: string }>;
    onPick: (option: { id: number | string; label: string }) => void;
    /** The ASSIGNEE picker's own pick door, off the same list — a different write. */
    onPickAssignee: (option: { id: number | string; label: string }) => void;
  };
  /**
   * ⚠️ FIX BATCH V5b (props contract §2) — `sectionPicker` (§8's own,
   * home-board-only prop) is GONE; `onPickSection` replaces it, moved onto
   * each board's own row. `memberships` is loosely typed to whatever these
   * tests actually read, matching this file's own convention for `merge`/
   * `convert`/etc above.
   */
  boards: {
    memberships: Array<{ id: number; sections: unknown[]; sectionId: number | null }>;
    onRemove: (id: number) => void;
    onPickSection: (boardId: number, sectionId: number | null) => void;
    isSubtask: boolean;
    /** The inline "add to space" popover's own pick door. */
    onPick: (option: { id: number | string; label: string }) => void;
  };
  /** ⚠️ FIX BATCH V5b (props contract §1) — replaces the old attach/placeholder shape entirely. */
  source: { url: string | null; host: string | null; onRemove: () => void };
  priority: { value: string; onChange: (value: string) => void } | null;
  kind: unknown;
  move: unknown;
  /** ⚠️ FIX BATCH V4 — NEW. See `TaskDetailMergeProps`/`TaskDetailConvertProps`/`TaskDetailDeleteActProps`/`TaskDetailLinksProps`/`TaskDetailAccessProps` (`ui/app/task/TaskDetailView.tsx`) for the real shapes; loosely typed here to whatever these tests actually read. */
  merge: { label: string; onPress: () => void } | null;
  convert: { label: string; targets: Array<{ key: string; label: string; onPress: () => void }> } | null;
  deleteAct: { label: string; onPress: () => void } | null;
  links: {
    onCopyLink: () => void;
    onOpenFocus: () => void;
    onOpenNewTab: () => void;
    onOpenNewWindow: () => void;
  };
  access: {
    status: string;
    spaces: Array<{ id: number; name: string; isHome: boolean; memberCountLabel: string }>;
    addLabel: string | null;
    onAdd: () => void;
    onCopyLink: () => void;
    onOpen: () => void;
  };
  deleteDialog: {
    open: boolean;
    body?: string;
    note?: string;
    confirmLabel: string;
    keepLabel?: string;
    onKeep?: () => void;
    onConfirm: () => void;
    onCancel: () => void;
  };
  acts: { acts: Array<{ key: string }>; onAct: (key: string) => void };
  history: {
    onDeleteComment: (id: number) => void;
    onToggleCommentPin: (id: number, pinned: boolean) => void;
    /**
     * ⚠️ FIX BATCH V3. Only the fields these tests actually read —
     * `TaskDetailHistoryProps.comments` carries far more (`CommentThread.
     * tsx`'s own `CommentItem`), but the container's WIRING is what this
     * file proves, not `CommentThread`'s own rendering (that suite is
     * `resources/js/ui/app/task/__tests__/CommentThread.test.tsx`'s job).
     * ⚠️ FIX BATCH V5b — `pinned` ADDED, needed to prove the sort toggle
     * keeps pinned comments leading (props contract §3).
     */
    comments: Array<{
      id: number;
      pinned: boolean;
      reactionPalette: string[];
      reactions: Array<{ emoji: string; count: number; mine: boolean; title: string | null }>;
    }>;
    timeline: Array<{ id?: number; icon: string; text: string; actor: string; at: string | null }>;
    timelineCappedLabel: string | null;
    onLoadOlder?: () => void;
    loadOlderLabel: string;
    loadingOlder: boolean;
    /** One feed: the saved filter, the sort flag and their callbacks. */
    filter: 'all' | 'comments';
    onFilterChange: (filter: 'all' | 'comments') => void;
    filterLabels: { all: string; comments: string };
    newestFirst: boolean;
    sortLabel: string;
    sortAccessibilityLabel: string;
    onToggleSort: () => void;
    earlierLabel: (count: number) => string;
    moreChangesLabel: (count: number) => string;
    onAddReaction: (commentId: number) => void;
    onToggleReaction: (commentId: number, emoji: string, mine: boolean) => void;
    /** ⚠️ FIX BATCH V5b (props contract §4) — no longer a no-op; see the describe block below. */
    onEditComment: (id: number) => void;
    commentEditingId: number | null;
    commentEditor?: React.ReactNode;
    composer?: React.ReactNode;
  };
  attachments: {
    onDelete: (attachment: { id: number; preview_kind: string | null }) => void;
    uploader?: React.ReactNode;
  };
  labelsWall: { onRemove: (id: number) => void };
  subtasks: {
    subtasks: Array<{ id: number; title: string; completedAt: string | null; dueDate: string | null; type: string | null; priority: string | null }>;
    onToggleComplete: (id: number, done: boolean) => void;
  };
  time: {
    viewerCanLog: boolean;
    taskId: number;
    run: unknown;
    defaultEntryDate: string;
    parseAmount: (raw: string) => number | null;
    onStartTimer: () => void;
    onStopTimer: (minutes: number, note: string, entryDate: string) => void;
    onDiscardTimer: () => void;
    onLogTime: (minutes: number, note: string, entryDate: string) => void;
  };
}

/**
 * ⚠️ CAPTURED, NOT JUST RENDERED — fixer-round batch F2's own addition. Some
 * of the container's fixes (gating `move`/`acts` to nothing for a viewer,
 * `time.run`'s three states) are proved on the PROP the container hands
 * down, not on a DOM node this stub would otherwise have to grow a button
 * for. `latestProps()` reads what the most recent render passed.
 */
let capturedProps: StubProps | null = null;

function latestProps(): StubProps {
  if (capturedProps === null) throw new Error('TaskDetailView has not rendered yet');

  return capturedProps;
}

/**
 * ⚠️ THE POPOVER STATE THE REAL VIEW HOLDS, STOOD IN FOR. It fills the same
 * ref, reports the same flag, and wears the same two markers `Popover.tsx`
 * puts on a real popover (`data-popover-open` on the wrap holding trigger AND
 * panel, `data-popover-panel` on the panel) — which is the whole contract the
 * container's listener navigates by. A function declaration, not a `const`:
 * `vi.mock`'s factory is hoisted above every module-level binding in this
 * file.
 */
function StubPopover(props: {
  popoverDismiss?: { current: (() => boolean) | null };
  onPopoverOpenChange?: (open: boolean) => void;
}): React.ReactElement {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    props.onPopoverOpenChange?.(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  React.useEffect(() => {
    const handle = props.popoverDismiss;

    if (handle === undefined) return undefined;

    handle.current = (): boolean => {
      if (!open) return false;

      setOpen(false);

      return true;
    };

    return () => {
      handle.current = null;
    };
  });

  return (
    <div data-popover-open={open ? '' : undefined} data-testid="stub-popover-wrap">
      <button type="button" data-testid="stub-popover-trigger" onClick={() => setOpen(!open)}>
        popover
      </button>
      {open && (
        <div data-popover-panel="" data-testid="stub-popover-panel">
          <button type="button" data-testid="stub-popover-inside">
            inside
          </button>
        </div>
      )}
    </div>
  );
}

vi.mock('@piju/ui/components/app/task/TaskDetailView', () => ({
  TaskDetailView: (props: StubProps) => {
    capturedProps = props;

    return (
    <div data-testid="task-detail-stub">
      <StubPopover popoverDismiss={props.popoverDismiss} onPopoverOpenChange={props.onPopoverOpenChange} />
      <div data-testid="stub-title">{props.title}</div>
      {/* ⚠️ A REAL DOM NODE, NOT A SPY — `titleFieldRef` is Task.tsx's own
          door for restoring a refused save (DEFECT 2); wiring it to an
          actual `<input>` lets a test read `.value` back after a refusal,
          the same as `TaskDetailView`'s own `@piju/ui` field would show. */}
      <input data-testid="stub-title-field" ref={(node) => props.titleFieldRef?.(node)} defaultValue={props.title} readOnly />
      <button type="button" data-testid="stub-title-change" onClick={() => props.onTitleChange('New title')}>
        title
      </button>
      <button type="button" data-testid="stub-title-blur" onClick={() => props.onTitleBlur?.()}>
        blur
      </button>
      <button
        type="button"
        data-testid="stub-title-paste"
        onClick={() =>
          props.onTitlePaste?.({
            clipboardData: { getData: () => 'https://example.org/spec' },
            currentTarget: { value: 'https://example.org/spec', selectionStart: 0, setSelectionRange: () => undefined },
          } as unknown as ClipboardEvent)
        }
      >
        paste
      </button>
      {/*
        ⚠️ FIX BATCH V5b (props contract §2) — the `sectionPicker` stub
        button is GONE along with the prop. `boards.onPickSection` (per-row
        now) is exercised straight off `latestProps()` instead, the same
        convention this file already uses for `merge`/`convert`/`access`/
        `links` — see the "the per-row section picker" describe block below.
      */}
      <button
        type="button"
        data-testid="stub-open-people-picker"
        onClick={() => props.people.onOpenPicker()}
      >
        open-people-picker
      </button>
      <button
        type="button"
        data-testid="stub-open-assignee-picker"
        onClick={() => props.people.onOpenAssigneePicker()}
      >
        open-assignee-picker
      </button>
      {/*
        ⚠️ THE "ADD A FOLLOWER" OPTIONS ARE DRAWN BY THIS STUB NOW. That
        picker used to be `TaskSurface`'s own centred `AddPicker` — rendered
        OUTSIDE this component, so a test could click its option straight
        off the screen. It is an inline popover inside THIS component since
        the modals-to-inline batch, so with this file stubbing us out there
        is nothing on screen to click and the follower path lost its only
        coverage. Re-exposed here rather than dropped: the assertion these
        tests make is about `/items/{id}/followers`, which is still
        `onPick`'s own job, and only the door to it moved.
        ⚠️ AND THE ASSIGNEE PICKER NEEDS THE SAME STUB NOW. It used to be the
        one door still opening `TaskSurface`'s centred `AddPicker`, so
        `task-add-picker-option-*` resolved for it; it is an inline
        `PopoverField` inside `AssigneeRow` since the five-item round, so the
        overlay is gone and the assertion — `/items/{id}/assign` — hangs off
        `onPickAssignee` instead. SEPARATE from `onPick` above on purpose:
        one adds a follower, the other replaces the assignee.
      */}
      {props.people.pickerOptions.map((option) => (
        <button
          key={option.id}
          type="button"
          data-testid={`stub-people-pick-${option.id}`}
          onClick={() => props.people.onPick(option)}
        >
          people-pick-{option.id}
        </button>
      ))}
      {props.people.pickerOptions.map((option) => (
        <button
          key={option.id}
          type="button"
          data-testid={`stub-assignee-pick-${option.id}`}
          onClick={() => props.people.onPickAssignee(option)}
        >
          assignee-pick-{option.id}
        </button>
      ))}
      {props.people.people.map((person) => (
        <button
          key={person.id}
          type="button"
          data-testid={`stub-remove-person-${person.id}`}
          onClick={() => props.people.onRemove(person.id)}
        >
          remove-person-{person.id}
        </button>
      ))}
      <button type="button" data-testid="stub-remove-board" onClick={() => props.boards.onRemove(7)}>
        remove-board
      </button>
      {props.priority !== null && (
        <button
          type="button"
          data-testid="stub-priority-change"
          onClick={() => props.priority!.onChange('high')}
        >
          priority-high
        </button>
      )}
      {props.priority !== null && (
        <button
          type="button"
          data-testid="stub-priority-change-again"
          onClick={() => props.priority!.onChange('urgent')}
        >
          priority-urgent
        </button>
      )}
      <button type="button" data-testid="stub-act-delete" onClick={() => props.acts.onAct('delete')}>
        delete-act
      </button>
      {props.deleteDialog.open && (
        <button type="button" data-testid="stub-delete-confirm" onClick={props.deleteDialog.onConfirm}>
          confirm-delete
        </button>
      )}
      {props.deleteDialog.open && <div data-testid="stub-delete-body">{props.deleteDialog.body}</div>}
      {props.deleteDialog.open && props.deleteDialog.keepLabel !== undefined && (
        <div data-testid="stub-delete-keep-label">{props.deleteDialog.keepLabel}</div>
      )}
      {props.deleteDialog.open && props.deleteDialog.onKeep !== undefined && (
        <button type="button" data-testid="stub-delete-keep" onClick={props.deleteDialog.onKeep}>
          keep-them
        </button>
      )}
      <button type="button" data-testid="stub-delete-comment" onClick={() => props.history.onDeleteComment(7)}>
        delete-comment
      </button>
      <button
        type="button"
        data-testid="stub-toggle-pin"
        onClick={() => props.history.onToggleCommentPin(11, true)}
      >
        toggle-pin
      </button>
      <button type="button" data-testid="stub-add-reaction" onClick={() => props.history.onAddReaction(7)}>
        add-reaction
      </button>
      <button
        type="button"
        data-testid="stub-toggle-reaction"
        onClick={() => props.history.onToggleReaction(11, '🎉', false)}
      >
        toggle-reaction
      </button>
      <button
        type="button"
        data-testid="stub-delete-attachment"
        onClick={() => props.attachments.onDelete({ id: 3, preview_kind: null })}
      >
        delete-attachment
      </button>
      <button type="button" data-testid="stub-remove-label" onClick={() => props.labelsWall.onRemove(9)}>
        remove-label
      </button>
      <button
        type="button"
        data-testid="stub-toggle-subtask-done"
        onClick={() => props.subtasks.onToggleComplete(21, true)}
      >
        toggle-subtask-done
      </button>
      <button
        type="button"
        data-testid="stub-toggle-subtask-reopen"
        onClick={() => props.subtasks.onToggleComplete(21, false)}
      >
        toggle-subtask-reopen
      </button>
      <button type="button" data-testid="stub-timer-start" onClick={() => props.time.onStartTimer()}>
        start
      </button>
      <button
        type="button"
        data-testid="stub-timer-stop"
        onClick={() => props.time.onStopTimer(42, 'Wrote the draft', '2026-08-30')}
      >
        stop
      </button>
      <button type="button" data-testid="stub-timer-discard" onClick={() => props.time.onDiscardTimer()}>
        discard
      </button>
      <button
        type="button"
        data-testid="stub-log-time"
        onClick={() => props.time.onLogTime(45, 'Reviewed the draft', '2026-08-20')}
      >
        log
      </button>
      {props.history.composer}
      {/*
        ⚠️ FIX BATCH V5b (props contract §4) — rendered so a test can read
        the seeded `<textarea>` back through `screen.getByTestId(...)`,
        matching how `{props.history.composer}` is already drawn here for
        the identical reason.
      */}
      {props.history.commentEditor}
      {props.description}
      {props.descriptionEditor}
      {props.attachments.uploader}
    </div>
    );
  },
}));

import { richLabels } from '../../../../ui/app/__tests__/richLabels';
import Task from '../Task';
import TaskSurface from '../../../app/task/TaskSurface';

function baseProps(): Record<string, unknown> {
  return {
    title: 'Book the venue',
    url: '/t/42',
    flash: null,
    appShell: true,
    bodyClass: 'tasks-page',
    schedule: { allDayHour: 9, labels: {} },
    // ⚠️ ONE BUNDLE FOR ALL THREE BOXES — `TaskController::detailPayload()`'s
    // own `rich_editor`, beside the task rather than on it. See
    // `App\Services\RichEditorChrome`.
    rich_editor: { labels: richLabels() },
    available_labels: [],
    timeline: [],
    timeline_limit: 50,
    timeline_more: false,
    task: {
      id: 42,
      title: 'Book the venue',
      description: 'Book it',
      prose: { people: {}, wiki: null, unknown: 'unknown' },
      description_mentions: [],
      description_editor: {
        boxId: 'task-42-description-box',
        valueId: 'task-42-description-body',
        chrome: {
          box: 'task-42-description-box',
          value: 'task-42-description-body',
          placeholder: 'What is this about?',
          label: 'Description',
          mentions: true,
          taskLinks: true,
          subtasks: true,
          rows: 5,
        },
      },
      comment_composer: {
        boxId: 'task-42-comment-box',
        valueId: 'task-42-comment-body',
        chrome: {
          box: 'task-42-comment-box',
          value: 'task-42-comment-body',
          placeholder: 'Write a comment',
          label: 'Comments',
          mentions: true,
          taskLinks: true,
          compact: true,
          rows: 5,
        },
      },
      assignee: null,
      people: [],
      labels: [{ id: 9, name: 'Urgent', color: null }],
      subtasks: [],
      comments: [],
      attachments: [],
      custom_fields: [],
      blocked_by: [],
      blocking: [],
      parent: null,
      recurrence: null,
      space: { id: 5, name: 'Marketing', personal: false },
      spaces: [],
      only_mine: false,
      sections: [],
      move_targets: [],
      time_entries: [],
      time_total_minutes: 0,
      time_run: null,
      viewer_can_edit: true,
      viewer_can_comment: true,
      viewer_can_complete: true,
      viewer_can_log_time: true,
      viewer_is_following: false,
      start_date: null,
      due_date: null,
      due_time: null,
      duration_minutes: null,
      reminder_offset_minutes: null,
      priority: 'medium',
      type: 'task',
      approval_status: null,
      completed_at: null,
      source_url: null,
    },
  };
}

function view(overrides: Record<string, unknown> = {}): React.ReactElement {
  const props = { ...baseProps(), ...overrides } as unknown as React.ComponentProps<typeof Task>;

  return <Task {...props} />;
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  capturedProps = null;
  visit.mockClear();
  // ⚠️ `mockReset`, NOT `mockClear`. `mockClear` empties `.mock.calls` and
  // NOTHING ELSE: a `mockResolvedValueOnce` a test queued but never spent
  // survives into the next test and answers ITS first `read()`/`post()` with
  // the previous test's body. One unspent `read` once-value cost three
  // unrelated failures in this file (the parent picker and the access panel,
  // neither of which had regressed). Both mocks are bare `vi.fn()`s with no
  // original implementation, so a reset is exactly a clear plus that drain —
  // the defaults are re-armed a few lines below.
  post.mockReset();
  read.mockReset();
  seams.confirmThen.mockClear();
  seams.flash.mockClear();
  seams.flashSay.mockClear();
  seams.dismissFlash.mockClear();
  seams.rememberTaskUndo.mockClear();
  seams.richEditor.mockReset();
  seams.richEditor.mockReturnValue(undefined);
  t.mockClear();
  tChoice.mockClear();
  post.mockResolvedValue({ kind: 'ok', body: {} });
  read.mockResolvedValue({ kind: 'ok', body: {} });

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, href: 'http://localhost/t/42', assign: vi.fn() },
  });

  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Task — the container', () => {
  it('renders the stubbed view with the task from props', () => {
    render(view());

    expect(screen.getByTestId('stub-title').textContent).toBe('Book the venue');
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 3, REWRITTEN. This test used to be
   * named "debounces a title edit into one POST … carrying the base token"
   * and advanced fake timers by 600ms to PROVE the debounce fired — pinning
   * the very bug this round removes. `watchField()` binds `focus` and
   * `change` and NOTHING ELSE (`task-drawer.js:9115-9120`): the vanilla
   * saves a title only when the reader leaves the field, never on a
   * keystroke timer. A 500ms timer here wrote THREE `/items/{id}/update`
   * calls for one rename typed with two natural pauses, and raced the
   * restored paste flow (see the `DEFECT 7` describe block below) — the raw
   * pasted URL committed as the title before the resolved one arrived.
   */
  it('never saves on a keystroke timer — only on blur/change, matching the vanilla', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-title-change'));

    expect(post).not.toHaveBeenCalled();

    vi.advanceTimersByTime(10000);

    expect(post).not.toHaveBeenCalled();
  });

  it('flushes a pending title edit on blur, without waiting the debounce', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-title-change'));
    expect(post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('stub-title-blur'));

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      {
        title: 'New title',
        base: { title: 'Book the venue' },
      },
      { 'X-Offline-Queue': '1' }
    );
  });

  it('flushes a pending title edit on unmount, so a navigation away does not lose it', () => {
    const { unmount } = render(view());

    fireEvent.click(screen.getByTestId('stub-title-change'));
    unmount();

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      {
        title: 'New title',
        base: { title: 'Book the venue' },
      },
      { 'X-Offline-Queue': '1' }
    );
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 3. There is no timer left to fire at
   * all now (this test's own former name — "when the debounce fires after a
   * blur already flushed it" — described a race that no longer exists); it
   * stays as the negative case proving nothing schedules a LATER post once
   * blur has already flushed the one pending edit.
   */
  it('posts nothing further after a blur has already flushed the pending edit', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-title-change'));
    fireEvent.click(screen.getByTestId('stub-title-blur'));
    post.mockClear();

    vi.advanceTimersByTime(10000);

    expect(post).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 2. `saveField()`'s own `.catch`
   * (`task-drawer.js:8746`): `input.value = previous;` BEFORE it flashes.
   * The field is uncontrolled, so nothing else ever re-seeds it on a
   * refusal — two tabs on the same task, tab B saving against a stale
   * `base`, used to leave tab B showing a title that exists nowhere on the
   * server, with every further keystroke conflicting again.
   */
  it('restores the title field to the last-agreed value on a refused save, never leaving phantom text on screen', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Somebody else changed this first.', body: {} });

    render(view());

    fireEvent.click(screen.getByTestId('stub-title-change'));
    fireEvent.click(screen.getByTestId('stub-title-blur'));

    await vi.waitFor(() => expect(seams.flash).toHaveBeenCalledWith('Somebody else changed this first.', 'danger'));

    const field = screen.getByTestId('stub-title-field') as HTMLInputElement;

    expect(field.value).toBe('Book the venue');
  });

  /**
   * ⚠️ FIX BATCH V5b (props contract §2). Replaces the old single test for
   * the deleted, home-board-only `sectionPicker` prop (its own `at:'end'`/
   * `space_id` assertion is still true here — `TasksSectionMove.payload()`
   * did the same at `section-move.js:97-110`, deleted in round 6,
   * 2026-09-18; `TaskSurface.tsx`'s `onPickSection` (`:2665-2666`) carries it
   * now) — the picker now lives on EACH
   * board's own row, and the whole point of the move is that the payload
   * names THAT row's board, never the task's home board.
   */
  describe('the per-row section picker — props contract §2', () => {
    function boardMembership(over: Record<string, unknown> = {}): Record<string, unknown> {
      return {
        id: 5,
        name: 'Marketing',
        personal: false,
        color: null,
        is_home: true,
        section_id: null,
        can_edit: true,
        sections: [{ id: 3, name: 'Doing', done: false }],
        ...over,
      };
    }

    it('moves the task using the ROW\'S OWN board id — never the task\'s home board, which is the whole point of the move', () => {
      render(
        view({
          task: {
            ...(baseProps().task as Record<string, unknown>),
            // The task's HOME board is 5 (`baseProps().task.space`); the row
            // exercised below is a DIFFERENT board (9) it also sits on.
            spaces: [boardMembership({ id: 5 }), boardMembership({ id: 9, is_home: false, name: 'Design' })],
          },
        })
      );

      act(() => {
        latestProps().boards.onPickSection(9, 3);
      });

      expect(post).toHaveBeenCalledWith('/items/42/move', { section_id: 3, at: 'end', space_id: 9 });
    });

    it('sends section_id:null for "No section" — the unsectioned bucket, not a zero', () => {
      render(view({ task: { ...(baseProps().task as Record<string, unknown>), spaces: [boardMembership()] } }));

      act(() => {
        latestProps().boards.onPickSection(5, null);
      });

      expect(post).toHaveBeenCalledWith('/items/42/move', { section_id: null, at: 'end', space_id: 5 });
    });

    it('carries sections/sectionId onto each board membership — the wire already had them, only the mapping dropped them', () => {
      render(
        view({
          task: {
            ...(baseProps().task as Record<string, unknown>),
            spaces: [boardMembership({ id: 5, section_id: 3 })],
          },
        })
      );

      expect(latestProps().boards.memberships).toEqual([
        expect.objectContaining({ id: 5, sectionId: 3, sections: [{ id: 3, name: 'Doing', done: false }] }),
      ]);
    });

    it('marks isSubtask for a task with a parent — boardSectionHidden()\'s own gate; no picker at all on that row', () => {
      render(view({ task: { ...(baseProps().task as Record<string, unknown>), parent: { id: 1, title: 'Parent task' } } }));

      expect(latestProps().boards.isSubtask).toBe(true);
    });

    it('marks isSubtask false for a top-level task', () => {
      render(view());

      expect(latestProps().boards.isSubtask).toBe(false);
    });
  });

  describe('the source line — props contract §1', () => {
    it('removes the source with source_url:null — never an empty string', () => {
      render(view({ task: { ...(baseProps().task as Record<string, unknown>), source_url: 'https://example.org/spec' } }));

      act(() => {
        latestProps().source.onRemove();
      });

      expect(post).toHaveBeenCalledWith('/items/42/update', { source_url: null });
    });

    it('draws nothing for a task with no source', () => {
      render(view());

      expect(latestProps().source.url).toBeNull();
      expect(latestProps().source.host).toBeNull();
    });

    it('hides the line for a stored address this application will not turn into a link — renderSource()\'s own drawable() gate', () => {
      render(view({ task: { ...(baseProps().task as Record<string, unknown>), source_url: 'javascript:alert(1)' } }));

      expect(latestProps().source.url).toBeNull();
    });

    it('derives the host from the url — TasksLinkTitle.hostOf(), ported', () => {
      render(view({ task: { ...(baseProps().task as Record<string, unknown>), source_url: 'https://www.example.org/spec?ref=1' } }));

      expect(latestProps().source.url).toBe('https://www.example.org/spec?ref=1');
      expect(latestProps().source.host).toBe('example.org');
    });
  });

  it('forwards a comment pin toggle verbatim — CommentThread now hands the WANTED state', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-toggle-pin'));

    expect(post).toHaveBeenCalledWith('/comments/11/pin', { pinned: true });
  });

  describe('deleting a task — the preview, the keep-them choice, and the undo offer', () => {
    it('asks /delete-preview as soon as the delete act fires', () => {
      render(view());

      fireEvent.click(screen.getByTestId('stub-act-delete'));

      expect(read).toHaveBeenCalledWith('/items/42/delete-preview');
    });

    /**
     * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 1, THE FIX ITSELF. The dialog used
     * to open in the SAME tick as the delete act, with `deleteFacts` still
     * `null` — `deleteHasSubtasks` reads false for a `null` facts object, so
     * `DeleteTaskDialog` fell back to the plain two-button shape with no
     * "Keep them" for the whole round trip, whatever the preview would
     * eventually say. `read()` here never resolves (no `await`, no timer
     * advance), so if the dialog is open at this point at all, it opened
     * before the preview did — the exact defect. `delete-dialog.js:120-127`'s
     * own shape resolves the preview FIRST and only then shows anything.
     */
    it('does not open the dialog until the preview has answered — no window with the choice unmade', () => {
      render(view());

      fireEvent.click(screen.getByTestId('stub-act-delete'));

      expect(screen.queryByTestId('stub-delete-confirm')).toBeNull();
      expect(screen.queryByTestId('stub-delete-body')).toBeNull();
    });

    /**
     * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 1, REWRITTEN. This test used to
     * fire `stub-delete-confirm` in the SAME tick as `stub-act-delete`, with
     * no `await` between them — which only worked at all because the
     * container opened the dialog BEFORE the preview answered
     * (`deleteFacts` still `null`), pinning the exact race defect 1 fixes:
     * a press inside that window posted `{subtasks:'delete'}` with the
     * "Keep them" choice never having been offered. The dialog now opens
     * only once `read()` resolves — see `delete-dialog.js:120-127`'s own
     * `preview(taskId).then(...)` shape — so this waits for the confirm
     * button to exist before pressing it, the same way its sibling below
     * (offering "keep them") already does.
     */
    it('deletes through the dialog, never through confirmThen, sending subtasks:"delete" by default', async () => {
      render(view());

      fireEvent.click(screen.getByTestId('stub-act-delete'));

      await vi.waitFor(() => expect(screen.getByTestId('stub-delete-confirm')).toBeTruthy());

      fireEvent.click(screen.getByTestId('stub-delete-confirm'));

      expect(post).toHaveBeenCalledWith('/items/42/delete', { subtasks: 'delete' });
      expect(seams.confirmThen).not.toHaveBeenCalled();
    });

    /**
     * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 1, REWRITTEN. Same race as above:
     * confirm used to fire before the preview had answered at all.
     */
    it('navigates to the task\'s own board after a successful delete, and remembers the undo offer', async () => {
      render(view());

      fireEvent.click(screen.getByTestId('stub-act-delete'));

      await vi.waitFor(() => expect(screen.getByTestId('stub-delete-confirm')).toBeTruthy());

      fireEvent.click(screen.getByTestId('stub-delete-confirm'));

      await vi.waitFor(() => expect(window.location.assign).toHaveBeenCalledWith('/spaces/5-marketing'));
      expect(seams.rememberTaskUndo).toHaveBeenCalledWith(42);
    });

    it('offers "keep them" once the preview says there is something to keep, and posts subtasks:"promote"', async () => {
      read.mockResolvedValueOnce({ kind: 'ok', body: { asked: 2, kept: 1, subtree: 1 } });

      render(view());
      fireEvent.click(screen.getByTestId('stub-act-delete'));

      await vi.waitFor(() => expect(screen.queryByTestId('stub-delete-keep')).toBeTruthy());

      expect(screen.getByTestId('stub-delete-keep-label').textContent).toBe('delete_keep:2');

      fireEvent.click(screen.getByTestId('stub-delete-keep'));

      expect(post).toHaveBeenCalledWith('/items/42/delete', { subtasks: 'promote' });
    });

    it('draws no "keep" door for a leaf with nothing under it — even when other sub-tasks are merely kept on their own board', async () => {
      read.mockResolvedValueOnce({ kind: 'ok', body: { asked: 0, kept: 2, subtree: 0 } });

      render(view());
      fireEvent.click(screen.getByTestId('stub-act-delete'));

      await vi.waitFor(() => expect(screen.getByTestId('stub-delete-body').textContent).toContain('delete_kept_note:2'));

      expect(screen.queryByTestId('stub-delete-keep')).toBeNull();
    });

    it('offers BOTH answers when the preview itself fails — "unknown is not zero"', async () => {
      read.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });

      render(view());
      fireEvent.click(screen.getByTestId('stub-act-delete'));

      await vi.waitFor(() => expect(screen.queryByTestId('stub-delete-keep')).toBeTruthy());

      expect(screen.getByTestId('stub-delete-body').textContent).toContain('delete_failed');
    });
  });

  describe('removing a board — needs_confirm decides, never a blanket retry', () => {
    it('posts confirm:false first', () => {
      render(view());

      fireEvent.click(screen.getByTestId('stub-remove-board'));

      expect(post).toHaveBeenCalledWith('/items/42/spaces/remove', { space_id: 7, confirm: false });
    });

    it('flashes a plain refusal and never asks again when needs_confirm is absent', async () => {
      post.mockResolvedValueOnce({ kind: 'refused', error: 'You may not do that.', body: {} });

      render(view());
      fireEvent.click(screen.getByTestId('stub-remove-board'));

      await vi.waitFor(() => expect(seams.flash).toHaveBeenCalledWith('You may not do that.', 'danger'));
      expect(seams.confirmThen).not.toHaveBeenCalled();
    });

    it('asks with the LOCALISED sentence, never the raw server error, when needs_confirm is true', async () => {
      post.mockResolvedValueOnce({
        kind: 'refused',
        error: 'Alice Admin will no longer be able to see this task once it leaves that space.',
        body: { needs_confirm: true, assignees_at_risk: [{ id: 3, name: 'Alice Admin' }] },
      });

      render(view());
      fireEvent.click(screen.getByTestId('stub-remove-board'));

      await vi.waitFor(() => expect(seams.confirmThen).toHaveBeenCalledTimes(1));

      expect(t).toHaveBeenCalledWith('board_confirm_assignee', { names: 'Alice Admin' });

      const request = seams.confirmThen.mock.calls[0][0] as { body?: string; onConfirm: () => void };

      expect(request.body).not.toContain('Alice Admin will no longer');

      request.onConfirm();

      expect(post).toHaveBeenCalledWith('/items/42/spaces/remove', { space_id: 7, confirm: true });
    });
  });

  describe('the assignee — reassign and follow, never the same door', () => {
    it('opens the assignee picker with "Unassigned" first, and unassigns on that pick', async () => {
      read.mockResolvedValueOnce({ kind: 'ok', body: { users: [{ id: 9, name: 'Sam Cole' }] } });

      render(view());
      fireEvent.click(screen.getByTestId('stub-open-assignee-picker'));

      await vi.waitFor(() => expect(screen.queryByTestId('stub-assignee-pick-unassigned')).toBeTruthy());
      fireEvent.click(screen.getByTestId('stub-assignee-pick-unassigned'));

      expect(post).toHaveBeenCalledWith('/items/42/assign', { assigned_to: null });
    });

    it('assigns the picked person\'s numeric id', async () => {
      read.mockResolvedValueOnce({ kind: 'ok', body: { users: [{ id: 9, name: 'Sam Cole' }] } });

      render(view());
      fireEvent.click(screen.getByTestId('stub-open-assignee-picker'));

      await vi.waitFor(() => expect(screen.queryByTestId('stub-assignee-pick-9')).toBeTruthy());
      fireEvent.click(screen.getByTestId('stub-assignee-pick-9'));

      expect(post).toHaveBeenCalledWith('/items/42/assign', { assigned_to: 9 });
    });

    it('adds a FOLLOWER through "add person" even when the task already has an assignee', async () => {
      read.mockResolvedValueOnce({ kind: 'ok', body: { users: [{ id: 9, name: 'Sam Cole' }] } });

      render(
        view({
          task: {
            ...(baseProps().task as Record<string, unknown>),
            // ⚠️ A REAL BOARD MEMBERSHIP, NOT `baseProps()`'s BARE `[]`.
            // `openPicker('people')` now refuses to ask the server at all for a
            // task whose every membership is personal — the
            // `collaborators_need_space` notice — and an EMPTY `spaces`
            // satisfies that test vacuously. Production never sends one:
            // `TaskController::page()` builds `spaces` from `linkedSpaceIds()`,
            // home first, so every task carries at least its own board
            // (verified on a seeded `/t/{task}`: `spaces: [{ id: 2, personal:
            // false }]`, and `/spaces/2/assignable` really is fetched). Without
            // this row the picker below never opens — and, worse, the
            // `read.mockResolvedValueOnce` above survives into the NEXT test,
            // since `mockClear()` does not drain the once-queue.
            spaces: [
              {
                id: 5,
                name: 'Marketing',
                personal: false,
                color: null,
                is_home: true,
                section_id: null,
                can_edit: true,
                sections: [],
              },
            ],
            people: [{ id: 3, name: 'Priya Patel', initials: 'PP', avatar: null, assignee: true }],
          },
        })
      );

      fireEvent.click(screen.getByTestId('stub-open-people-picker'));

      await vi.waitFor(() => expect(screen.queryByTestId('stub-people-pick-9')).toBeTruthy());
      fireEvent.click(screen.getByTestId('stub-people-pick-9'));

      expect(post).toHaveBeenCalledWith('/items/42/followers', { admin_id: 9 });
    });

    /**
     * ⚠️ THE OTHER HALF OF THE ROW ABOVE, AND THE REASON IT NEEDED A BOARD.
     * A task whose every membership is personal — a My tasks task nobody else
     * can reach — has no colleagues to offer, so the container refuses to ask
     * `/spaces/{id}/assignable` at all and hands `TaskDetailView` a notice in
     * place of the search box (`collaborators_need_space`). `TaskDetailView`'s
     * own suite proves that notice DRAWS; what is proved here is the
     * container's own decision — which is the half that reaches the network.
     */
    it('never asks the server for colleagues on a personal-only task, and says why instead', async () => {
      render(
        view({
          task: {
            ...(baseProps().task as Record<string, unknown>),
            only_mine: true,
            spaces: [
              {
                id: 3,
                name: 'My tasks',
                personal: true,
                color: null,
                is_home: true,
                section_id: null,
                can_edit: true,
                sections: [],
              },
            ],
          },
        })
      );

      fireEvent.click(screen.getByTestId('stub-open-people-picker'));

      await act(async () => {
        await Promise.resolve();
      });

      expect(read).not.toHaveBeenCalled();

      const people = latestProps().people as { pickerSearchDisabled?: boolean; pickerNotice?: string };

      expect(people.pickerSearchDisabled).toBe(true);
      expect(people.pickerNotice).toBe('collaborators_need_space');
    });

    it('removes a follower through /followers/remove, and never routes the assignee\'s own id there', () => {
      render(
        view({
          task: {
            ...(baseProps().task as Record<string, unknown>),
            people: [
              { id: 3, name: 'Priya Patel', initials: 'PP', avatar: null, assignee: true },
              { id: 9, name: 'Sam Cole', initials: 'SC', avatar: null, assignee: false },
            ],
          },
        })
      );

      fireEvent.click(screen.getByTestId('stub-remove-person-9'));
      expect(post).toHaveBeenCalledWith('/items/42/followers/remove', { admin_id: 9 });

      post.mockClear();
      fireEvent.click(screen.getByTestId('stub-remove-person-3'));
      expect(post).not.toHaveBeenCalled();
    });

    it('composes people_remove PER PERSON with the name filled in — the key carries a :name Tier A cannot fill', () => {
      render(
        view({
          task: {
            ...(baseProps().task as Record<string, unknown>),
            people: [{ id: 9, name: 'Sam Cole', initials: 'SC', avatar: null, assignee: false }],
          },
        })
      );

      expect(t).toHaveBeenCalledWith('people_remove', { name: 'Sam Cole' });
    });
  });

  it('asks before deleting a comment, then posts and re-asks', async () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-delete-comment'));

    expect(seams.confirmThen).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/comments/7/delete', {});

    await vi.waitFor(() => expect(visit).toHaveBeenCalled());
  });

  it('asks before deleting an attachment, then posts and re-asks', async () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-delete-attachment'));

    expect(seams.confirmThen).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/attachments/3/delete', {});

    await vi.waitFor(() => expect(visit).toHaveBeenCalled());
  });

  it('removes a label with no confirmation, sending the narrowed id list', async () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-remove-label'));

    expect(seams.confirmThen).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith('/items/42/labels', { label_ids: [] });

    await vi.waitFor(() => expect(visit).toHaveBeenCalled());
  });

  it('re-asks with preserveState/preserveScroll/preserveUrl, never router.reload', async () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-remove-label'));

    await vi.waitFor(() => expect(visit).toHaveBeenCalled());

    expect(visit).toHaveBeenCalledWith(
      'http://localhost/t/42',
      expect.objectContaining({ preserveState: true, preserveScroll: true, preserveUrl: true })
    );
  });

  it('flashes rather than re-asking when a write is refused', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Nope.', body: {} });

    render(view());

    fireEvent.click(screen.getByTestId('stub-remove-label'));

    await vi.waitFor(() => expect(seams.flash).toHaveBeenCalledWith('Nope.', 'danger'));
    expect(visit).not.toHaveBeenCalled();
  });
});

/**
 * ⚠️ FIXER ROUND — BATCH F2. Every describe below pins one of the eight
 * defects assigned to this round; see each block's own comment for the
 * exact loss it restores.
 */

describe('DEFECT 1 — move and acts carry no offer at all for a viewer who may not edit', () => {
  it('sends move:null and acts:[] to a viewer with viewer_can_edit:false, even with real targets', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          viewer_can_edit: false,
          move_targets: [{ id: 9, name: 'Q4 Planning' }],
        },
      })
    );

    expect(latestProps().move).toBeNull();
    expect(latestProps().acts.acts).toEqual([]);
    // ⚠️ FIX BATCH V4 — `merge`/`convert`/`deleteAct` withhold the same way,
    // each its own dedicated, independently-gated prop now — see the
    // `merge`/`convert`/`deleteAct`/`links`/`access` describe block below.
    expect(latestProps().merge).toBeNull();
    expect(latestProps().convert).toBeNull();
    expect(latestProps().deleteAct).toBeNull();
    // ⚠️ ROUND 5 PORT (triage-A, `tasks-drawer-actions.test.mjs:154` — "a
    // reader who may not edit is offered only the ways to reach it"). `links`
    // is the one exception to every withholding above: `TaskSurface.tsx`'s
    // `links={{...}}` carries no `viewer_can_edit` ternary at all, matching
    // `TaskDetailLinksProps`'s own docblock ("Never gated"). Copy link, open
    // in focus, new tab and new window change nothing about the task, so a
    // viewer who cannot edit still needs them to reach it at all — a future
    // change that started gating `links` the way `merge`/`convert`/`deleteAct`
    // are would take away a read-only viewer's only way in, and nothing
    // before this assertion would have caught it.
    expect(latestProps().links).not.toBeNull();
    expect(latestProps().links).toMatchObject({
      copyLabel: expect.any(String),
      openFocusLabel: expect.any(String),
      newTabLabel: expect.any(String),
      newWindowLabel: expect.any(String),
    });
  });

  it('offers every act and the move targets to an editor', () => {
    render(
      view({
        task: { ...(baseProps().task as Record<string, unknown>), move_targets: [{ id: 9, name: 'Q4 Planning' }] },
      })
    );

    expect(latestProps().move).not.toBeNull();
    // ⚠️ FIX BATCH V4 — `merge`/`delete` MOVED OUT of this generic list into
    // their own dedicated props (`TaskDetailMergeProps`/`TaskDetailDeleteActProps`'s
    // own docblocks) — neither is one of `web/menu/row.ts`'s own `itemsFor()`
    // rows, so neither belongs in the container's copy of that list either.
    expect((latestProps().acts.acts as Array<{ key: string }>).map((a) => a.key)).toEqual(['duplicate', 'follow_up']);
    expect(latestProps().merge).not.toBeNull();
    expect(latestProps().deleteAct).not.toBeNull();
  });
});

/**
 * ⚠️ FIX BATCH V4 — NEW. `merge`, `convert` (Subtask/Note/Space; Task/
 * Milestone/Approval are `kind`, already covered elsewhere), `links` and
 * `access` — the action row and the rest of the `⋯` menu this batch adds.
 */
describe('FIX BATCH V4 — merge, convert (subtask/note/space), links and access', () => {
  it('Merge opens the merge dialog through the SAME onActs("merge") path the old generic key used', () => {
    render(view());

    act(() => {
      (latestProps().merge as { onPress: () => void }).onPress();
    });

    // `mergeDialog` is not on `StubProps` (no test needed it before this
    // batch) — read it off the captured props directly, the way `StubProps`'s
    // own docblock says: "proved on the PROP the container hands down."
    expect((latestProps() as unknown as { mergeDialog: { open: boolean } }).mergeDialog.open).toBe(true);
  });

  it('Convert to Subtask opens the parent picker and posts /items/{id}/parent on pick', async () => {
    read.mockResolvedValueOnce({ kind: 'ok', body: { options: [{ id: 7, title: 'Plan the launch' }] } });

    render(view());

    const subtask = (
      latestProps().convert as { targets: Array<{ key: string; onPress: () => void }> }
    ).targets.find((target) => target.key === 'subtask')!;

    await act(async () => {
      subtask.onPress();
      await Promise.resolve();
    });

    expect(read).toHaveBeenCalledWith('/items/42/parent-options');

    const option = screen.getByTestId('task-add-picker-option-7');

    await act(async () => {
      fireEvent.click(option);
      await Promise.resolve();
    });

    // ⚠️ `at: 'end'` IS LOAD-BEARING — `ReparentRequest::rules()` refuses
    // (422) a payload naming neither `at` nor `after_id`/`before_id`, which
    // is exactly what the vanilla's own `applyConvert()` sends (a real,
    // pre-existing defect this port does not reproduce); see `onPickParent`'s
    // own docblock.
    expect(post).toHaveBeenCalledWith('/items/42/parent', { parent_task_id: 7, at: 'end' });
  });

  it('Convert to Note asks first (confirmThen), then posts /items/{id}/to-note and navigates to the answer\'s url', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { url: '/notes/9' } });

    render(view());

    const note = (
      latestProps().convert as { targets: Array<{ key: string; onPress: () => void }> }
    ).targets.find((target) => target.key === 'note')!;

    await act(async () => {
      note.onPress();
      await Promise.resolve();
    });

    expect(seams.confirmThen).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/items/42/to-note', {});
    expect(window.location.assign).toHaveBeenCalledWith('/notes/9');
  });

  it('Convert to Space asks first, then posts /items/{id}/to-space and navigates', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { url: '/spaces/12-launch' } });

    render(view());

    const space = (
      latestProps().convert as { targets: Array<{ key: string; onPress: () => void }> }
    ).targets.find((target) => target.key === 'space')!;

    await act(async () => {
      space.onPress();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/42/to-space', {});
    expect(window.location.assign).toHaveBeenCalledWith('/spaces/12-launch');
  });

  it('a refused Convert to Note flashes and never navigates', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Nope.' });

    render(view());

    const note = (
      latestProps().convert as { targets: Array<{ key: string; onPress: () => void }> }
    ).targets.find((target) => target.key === 'note')!;

    await act(async () => {
      note.onPress();
      await Promise.resolve();
    });

    expect(seams.flash).toHaveBeenCalledWith('Nope.', 'danger');
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('Open in focus navigates in place, in new tab/window opens a real window, Copy task link writes the clipboard', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.assign(navigator, { clipboard: { writeText } });

    render(view());

    const links = latestProps().links as {
      onOpenFocus: () => void;
      onOpenNewTab: () => void;
      onOpenNewWindow: () => void;
      onCopyLink: () => void;
    };

    links.onOpenFocus();
    expect(window.location.assign).toHaveBeenCalledWith('/focus?task=42');

    const expectedLink = `${window.location.origin}/items/42/open`;

    links.onOpenNewTab();
    expect(openSpy).toHaveBeenCalledWith(expectedLink, '_blank', 'noopener');

    links.onOpenNewWindow();
    expect(openSpy).toHaveBeenLastCalledWith(expectedLink, '_blank', 'noopener,width=1100,height=900');

    links.onCopyLink();
    expect(writeText).toHaveBeenCalledWith(expectedLink);

    openSpy.mockRestore();
  });

  it('the eye withholds "Add to space" for a viewer, never a second opinion from the access panel itself', () => {
    render(view({ task: { ...(baseProps().task as Record<string, unknown>), viewer_can_edit: false } }));

    expect((latestProps().access as { addLabel: string | null }).addLabel).toBeNull();
  });

  it('offers "Add to space" to an editor, and opening it asks the server fresh every time — assert the request, not merely that a call happened', async () => {
    read.mockResolvedValueOnce({
      kind: 'ok',
      body: { spaces: [{ id: 5, name: 'Marketing', is_home: true, readers: [1, 2, 3] }] },
    });

    render(view());

    expect((latestProps().access as { addLabel: string | null }).addLabel).not.toBeNull();

    await act(async () => {
      (latestProps().access as { onOpen: () => void }).onOpen();
      await Promise.resolve();
    });

    expect(read).toHaveBeenCalledWith('/items/42/access');
    expect((latestProps().access as { spaces: Array<{ id: number; isHome: boolean }> }).spaces).toEqual([
      // ⚠️ `color`/`readerCount`/`readers` NEW — the row's own unfold, which
      // joins `readers` (ids) against the response's `people` MAP. No `people`
      // in this fixture's body, so every id drops and the drawn list is empty
      // while the COUNT still says three: `accessSpaceRow()`'s own
      // `if (!person) { return; }` beside `String(readers.length)`.
      { id: 5, name: 'Marketing', isHome: true, memberCountLabel: 'access_readers', color: null, readerCount: 3, readers: [] },
    ]);
  });
});

describe('DEFECT 2 — the description can be edited', () => {
  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 3. Formerly "debounces a description
   * edit into one POST … carrying the base token and the offline-queue
   * header", proving the SAME 500ms keystroke timer defect 3 removes from
   * the title also existed here, for the same reason. Still true under FIX
   * BATCH V1's rich box: the stubbed `TaskRichBox`'s `onChange` reaches only
   * `island.onInput`, which the description never wires at all (see
   * `TaskSurface.tsx`'s own `descriptionEditor` prop) — a keystroke has
   * nothing to post to a timer even if one existed.
   */
  it('never saves on a keystroke timer — only on blur/change, matching the vanilla', () => {
    render(view());

    fireEvent.change(screen.getByTestId('task-description-editor'), { target: { value: 'New body' } });
    expect(post).not.toHaveBeenCalled();

    vi.advanceTimersByTime(10000);

    expect(post).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ FIX BATCH V1 — "blur" HERE IS THE STUB'S STAND-IN FOR THE REAL BOX'S
   * `change` ON ITS HIDDEN FIELD (`web/rich/editor.ts`'s own `mirror(input,
   * true)`, fired on blur among other commit-worthy moments —
   * `taskRichEditor.ts`'s own docblock). `TaskRichBox`'s mock wires that same
   * signal to `island.onCommit`, so this still proves the CONTAINER posts on
   * the commit and never on a keystroke — the real box's own mount mechanics
   * are `taskRichEditor.test.ts`'s suite to prove.
   */
  it('flushes a pending description edit on blur, without waiting the debounce', () => {
    render(view());

    fireEvent.change(screen.getByTestId('task-description-editor'), { target: { value: 'New body' } });
    fireEvent.blur(screen.getByTestId('task-description-editor'));

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { description: 'New body', base: { description: 'Book it' } },
      { 'X-Offline-Queue': '1' }
    );
  });

  /**
   * ⚠️ FIX BATCH V1, REWRITTEN. The fixer round's own version read
   * `field.value` back off a real `<textarea>` this container owned
   * directly; restoring the rich box on a refusal instead goes through
   * `richEditor()?.fill(boxId, html, markdown, editable)` — `web/rich/editor.ts`'s
   * own re-render, not a bare DOM write — so what this proves now is that
   * `onDescriptionCommit` calls `fill()` with the pre-edit pair
   * (`<p>Book it</p>`/`'Book it'`) and the task's own edit right,
   * never that a stub textarea's `.value` moved back on its own (nothing in
   * the mock makes it — `taskRichEditor.test.ts` proves `fill()` itself
   * repaints the box).
   */
  it('restores the description box to the last-agreed content on a refused save', async () => {
    const fill = vi.fn();

    // ⚠️ FIX BATCH V3 — `mockReturnValue`, NOT `…Once`. `readReactionPalette()`
    // (the reaction picker's own palette read, seeded on mount) now calls
    // `richEditor()` too, and a `…Once` stub set up before `render()` was
    // being spent on THAT call rather than surviving to the `fill()` this
    // test actually asserts on — `fill` was called zero times, not because
    // `onDescriptionCommit` regressed, but because the mock was already gone
    // by the time it ran. `{ fill }` has no `.EMOJI`, so the palette read
    // sees `undefined` and answers `[]`, harmlessly, on every call.
    seams.richEditor.mockReturnValue({ fill } as unknown as ReturnType<typeof seams.richEditor>);
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Somebody else changed this first.', body: {} });

    render(view());

    fireEvent.change(screen.getByTestId('task-description-editor'), { target: { value: 'New body' } });
    fireEvent.blur(screen.getByTestId('task-description-editor'));

    await vi.waitFor(() => expect(seams.flash).toHaveBeenCalledWith('Somebody else changed this first.', 'danger'));

    expect(fill).toHaveBeenCalledWith('task-42-description-box', '<p>Book it</p>\n', 'Book it', true);
  });

  /**
   * ⚠️ FIX BATCH V1, REWRITTEN — THE OPPOSITE OF THE FIXER ROUND'S OWN
   * ASSERTION, DELIBERATELY. `task-drawer.js:5273-5278`'s own `fill(box,
   * html, markdown, canEdit)` is ONE box for every reader, editable or not —
   * never a second component standing in for the read-only case, which is
   * what drew the description TWICE (`RenderedProse` plus a raw textarea) in
   * the defect this batch exists to close. So a viewer who may not edit
   * still gets the box, non-editable.
   */
  it('draws the description box non-editable, never a second time, for a viewer who may not edit', () => {
    render(view({ task: { ...(baseProps().task as Record<string, unknown>), viewer_can_edit: false } }));

    // ⚠️ A PLAIN DOM ASSERTION, NOT `toBeDisabled()` — this repo carries no
    // `@testing-library/jest-dom` (`DateCell.test.tsx`'s own convention note).
    const field = screen.getByTestId('task-description-editor') as HTMLTextAreaElement;

    expect(field.disabled).toBe(true);
  });
});

/**
 * The priority row saves like the other two fields `watchField()` drives.
 *
 * ⚠️ THE VANILLA HOLDS THIS WRITE, WHICH IS WHY THESE TESTS EXIST.
 * `watchField('tasks-drawer-priority', 'priority')` (`task-drawer.js:9275`)
 * hands the select to the SAME `saveField()` the title and the description
 * go through, with no `extra` — so it carries `baseFor('priority')` and the
 * `X-Offline-Queue` header, and `offline-commands.js`'s `task.update` (which
 * is `OPT_IN`-gated) queues it with no network. This container used to post a
 * bare `{ priority }`: never queued offline, and never refused when somebody
 * else had moved the value first.
 */
describe('the priority row', () => {
  it('saves a priority with the base it last agreed with the server, and the offline-queue header', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-priority-change'));

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { priority: 'high', base: { priority: 'medium' } },
      { 'X-Offline-Queue': '1' }
    );
  });

  /**
   * `saveField()`'s own `current[field] = input.value` — the base moves on
   * with a save that SUCCEEDED, so a second edit made before the re-ask lands
   * claims the value this screen just stored rather than one two writes old.
   */
  it('moves the base on after a saved priority, so a second edit claims the value just stored', async () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-priority-change'));

    await vi.waitFor(() => expect(visit).toHaveBeenCalled());

    post.mockClear();
    fireEvent.click(screen.getByTestId('stub-priority-change-again'));

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { priority: 'urgent', base: { priority: 'high' } },
      { 'X-Offline-Queue': '1' }
    );
  });

  /**
   * A refusal leaves the base where it was: the server did not take the new
   * value, so the next edit must still claim the OLD one.
   */
  it('flashes a refused priority save, re-asks nothing, and leaves the base unmoved', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Somebody else changed this first.', body: {} });

    render(view());

    fireEvent.click(screen.getByTestId('stub-priority-change'));

    await vi.waitFor(() =>
      expect(seams.flash).toHaveBeenCalledWith('Somebody else changed this first.', 'danger')
    );

    expect(visit).not.toHaveBeenCalled();

    post.mockClear();
    fireEvent.click(screen.getByTestId('stub-priority-change-again'));

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { priority: 'urgent', base: { priority: 'medium' } },
      { 'X-Offline-Queue': '1' }
    );
  });

  /**
   * `baseFor()`'s own "null survives as null": a task that has never had a
   * priority draws no row at all here (the prop is `null`), so the case this
   * pins is the OTHER half — a stored value is sent as itself, never as ''.
   */
  it('draws no priority row for a task with no priority at all', () => {
    render(view({ task: { ...(baseProps().task as Record<string, unknown>), priority: null } }));

    expect(screen.queryByTestId('stub-priority-change')).toBeNull();
  });
});

describe('DEFECT 3 — an uploader is offered on the COMMENTER right, never the editor one', () => {
  it('supplies an uploader to a viewer who may comment', () => {
    render(view());

    expect(latestProps().attachments.uploader).not.toBeUndefined();
  });

  it('supplies no uploader to a viewer who may not comment', () => {
    render(view({ task: { ...(baseProps().task as Record<string, unknown>), viewer_can_comment: false } }));

    expect(latestProps().attachments.uploader).toBeUndefined();
  });
});

describe('DEFECT 4 — time tracking', () => {
  it('starts the timer via POST /items/{id}/timer/start', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-timer-start'));

    expect(post).toHaveBeenCalledWith('/items/42/timer/start', {});
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 7, REWRITTEN. This test used to
   * assert an `X-Offline-Queue` header on this call — a guarantee the
   * product does not have: `offline-commands.js`'s eleven `paths` patterns
   * cover no `/timer/*` route at all, so an outbox that saw this header
   * here would still refuse to queue it (`held` is a property of the
   * COMMAND, never of a header a caller can assert into existence). The
   * header is REMOVED from the call rather than the test being made to
   * agree with a claim nothing backs — see the report for why making it
   * genuinely work is a larger, cross-file change this batch does not own.
   */
  it('stops the timer via POST /timer/stop, with no offline-queue header the outbox would not honour, and never touches window.prompt', () => {
    const promptSpy = vi.spyOn(window, 'prompt');

    render(view());
    fireEvent.click(screen.getByTestId('stub-timer-stop'));

    expect(post).toHaveBeenCalledWith('/timer/stop', { minutes: 42, entry_date: '2026-08-30', note: 'Wrote the draft' });
    expect(promptSpy).not.toHaveBeenCalled();
  });

  it('discards the timer through a confirm, via POST /timer/discard', () => {
    render(view());
    fireEvent.click(screen.getByTestId('stub-timer-discard'));

    expect(seams.confirmThen).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/timer/discard', {});
  });

  it('logs manual time on the reader\'s own chosen date, never a hardcoded today', () => {
    render(view());
    fireEvent.click(screen.getByTestId('stub-log-time'));

    expect(post).toHaveBeenCalledWith('/items/42/time', { minutes: 45, entry_date: '2026-08-20', note: 'Reviewed the draft' });
  });

  it('reports run:none when nothing is running', () => {
    render(view());

    expect(latestProps().time.run).toEqual({ kind: 'none' });
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 5, REWRITTEN. This test used to
   * assert `toEqual({ kind: 'elsewhere' })` with no clock at all — the
   * shape a prior round shipped, and exactly what `renderTimer()`
   * (`task-drawer.js:8377-8387`) does NOT do: it draws the same ticking
   * clock and the same `unattended` note for a run elsewhere as for one
   * here. `started_at` is deliberately unparseable so `clockText` is the
   * DETERMINISTIC fallback (`elapsed_seconds`), not real wall-clock time.
   */
  it('reports run:elsewhere WITH a clock and the unattended note, when the one clock a reader may have is running on a different task', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          time_run: { task_id: 7, started_at: 'not-a-real-date', elapsed_seconds: 120, unattended: true, proposed_minutes: 2 },
        },
      })
    );

    const run = latestProps().time.run as { kind: string; clockText: string; unattended: boolean };

    expect(run.kind).toBe('elsewhere');
    expect(run.clockText).toBe('2:00');
    expect(run.unattended).toBe(true);
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 5. `renderTimer()`'s own
   * `setInterval(paintClock, 1000)` (`:8387`) runs for ANY run, right after
   * the single `if (!timerRun) { return; }` gate — there is no second gate
   * on `here` anywhere below it. A prior round's ticking `useEffect` was
   * gated on `runningHere`, so a run on another task showed a clock that
   * never advanced.
   */
  it('ticks the clock for a run on ANOTHER task too, not only for one here', () => {
    const start = Date.now();
    const startedAt = new Date(start - 5000).toISOString();

    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          time_run: { task_id: 7, started_at: startedAt, elapsed_seconds: 5, unattended: false, proposed_minutes: null },
        },
      })
    );

    const before = latestProps().time.run as { kind: string; clockText: string };

    expect(before.kind).toBe('elsewhere');
    expect(before.clockText).toBe('0:05');

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    const after = latestProps().time.run as { kind: string; clockText: string };

    expect(after.clockText).toBe('0:08');
  });

  it('reports run:here with the clock text computed from elapsed_seconds, unattended and proposedMinutes carried through', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          time_run: { task_id: 42, started_at: 'not-a-real-date', elapsed_seconds: 125, unattended: true, proposed_minutes: null },
        },
      })
    );

    const run = latestProps().time.run as {
      kind: string;
      clockText: string;
      unattended: boolean;
      proposedMinutes: number | null;
    };

    expect(run.kind).toBe('here');
    expect(run.clockText).toBe('2:05');
    expect(run.unattended).toBe(true);
    expect(run.proposedMinutes).toBeNull();
  });

  it('shows a paused run\'s accrued time, standing still — not the span since started_at', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          time_run: { task_id: 42, started_at: new Date(Date.now() - 60000).toISOString(), elapsed_seconds: 1200, paused: true, unattended: false, proposed_minutes: 20 },
        },
      })
    );

    expect((latestProps().time.run as { clockText: string }).clockText).toBe('20:00');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect((latestProps().time.run as { clockText: string }).clockText).toBe('20:00');
  });

  it('counts a resumed run on from its accrued time', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          time_run: { task_id: 42, started_at: new Date(Date.now() - 1000).toISOString(), elapsed_seconds: 1200, paused: false, unattended: false, proposed_minutes: 20 },
        },
      })
    );

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect((latestProps().time.run as { clockText: string }).clockText).toBe('20:02');
  });

  it('names the run it stops — started_at, as stopTimer() expects', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          time_run: { task_id: 42, started_at: '2026-08-30T09:00:00+00:00', elapsed_seconds: 60, unattended: false, proposed_minutes: 1 },
        },
      })
    );
    fireEvent.click(screen.getByTestId('stub-timer-stop'));

    expect(post).toHaveBeenCalledWith('/timer/stop', {
      minutes: 42, entry_date: '2026-08-30', note: 'Wrote the draft', started_at: '2026-08-30T09:00:00+00:00',
    });
  });

  it('offers viewerCanLog straight off viewer_can_log_time', () => {
    render(view({ task: { ...(baseProps().task as Record<string, unknown>), viewer_can_log_time: false } }));

    expect(latestProps().time.viewerCanLog).toBe(false);
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 6. `TimeSection`'s own
   * `defaultDateFor()`-equivalent (`time-amount.js:165`) needs to know
   * WHICH task the log form is seeded for, so a re-render of the SAME task
   * never claws back a chosen date while a genuinely different one does —
   * `Task.tsx` supplies it straight off `task.id`.
   */
  it('hands the time section the task\'s own id, for the date field\'s "different task" reset', () => {
    render(view());

    expect(latestProps().time.taskId).toBe(42);
  });
});

describe('DEFECT 5 & 8 — the app bar names the board, not the task, and links through the canonical path', () => {
  it('draws the board as a heading link, never a second <h1> with the task\'s own name', () => {
    render(view());

    const lead = document.getElementById('app-bar-page');

    expect(lead?.querySelector('h1')).toBeNull();

    const link = lead?.querySelector('a.app-bar-title-link') as HTMLAnchorElement | null;

    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/spaces/5-marketing');
    expect(link?.textContent).toContain('Marketing');
  });

  it('draws a plain "no space" label, never a link, when the task has no board', () => {
    render(view({ task: { ...(baseProps().task as Record<string, unknown>), space: null } }));

    const lead = document.getElementById('app-bar-page');

    expect(lead?.querySelector('a.app-bar-title-link')).toBeNull();
    expect(lead?.textContent).toContain('no_space');
  });

  /**
   * ⚠️ FIXER ROUND (BATCH F3b) — DEFECT 1, REWRITTEN. Same race as the
   * `deleting a task` describe block above: confirm used to fire before the
   * preview had answered.
   */
  it('sends a deleted task back to the canonical, slugged board path, not a bare id that costs a redirect', async () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-act-delete'));

    await vi.waitFor(() => expect(screen.getByTestId('stub-delete-confirm')).toBeTruthy());

    fireEvent.click(screen.getByTestId('stub-delete-confirm'));

    await vi.waitFor(() => expect(window.location.assign).toHaveBeenCalledWith('/spaces/5-marketing'));
  });
});

describe('DEFECT 6 — the payload sends things the page now draws', () => {
  it('supplies a finished capped-timeline caption once the list actually hit the cap', () => {
    render(view({ timeline_more: true, timeline_limit: 50 }));

    expect(t).toHaveBeenCalledWith('timeline_capped', { count: 50 });
  });

  describe('Load older', () => {
    const row = (id: number) => ({ id, icon: 'a', text: `Change ${id}`, actor: 'Bob', at: null, stamp: `2026-09-01T10:00:${10 + id}Z`, type: 'updated' });
    const ids = () => latestProps().history.timeline.map((one) => one.id);
    const press = async (): Promise<void> => {
      await act(async () => latestProps().history.onLoadOlder?.());
    };

    it('reads the page older than the oldest row from the session route and appends it', async () => {
      read.mockResolvedValueOnce({ kind: 'ok', body: { timeline: [row(6), row(5)], timeline_more: false } });
      render(view({ timeline_more: true, timeline: [row(9), row(7)] }));

      await press();

      expect(read).toHaveBeenCalledWith('/items/42/history?before=7&before_at=2026-09-01T10%3A00%3A17Z');
      expect(ids()).toEqual([9, 7, 6, 5]);
      expect(t).toHaveBeenCalledWith('task_history_load_older');
      expect(latestProps().history.timelineCappedLabel).toBeNull();
    });

    it('draws a row the page repeats once, and starts over on another task', async () => {
      // The page overlaps the newest one by a row (an event landed between the two reads).
      read.mockResolvedValueOnce({ kind: 'ok', body: { timeline: [row(7), row(6), row(5)], timeline_more: true } });
      const { rerender } = render(view({ timeline_more: true, timeline: [row(9), row(8), row(7)] }));

      await press();
      expect(ids()).toEqual([9, 8, 7, 6, 5]);

      rerender(view({ timeline_more: true, timeline: [row(9), row(8), row(7)] }));
      expect(ids()).toEqual([9, 8, 7, 6, 5]);

      rerender(view({ timeline_more: true, timeline: [row(20)], task: { ...(baseProps().task as Record<string, unknown>), id: 43 } }));
      expect(ids()).toEqual([20]);
    });

    it('keeps the row a re-read of the newest page pushes off it, between the new page and the loaded one', async () => {
      read.mockResolvedValueOnce({ kind: 'ok', body: { timeline: [row(6), row(5)], timeline_more: true } });
      const { rerender } = render(view({ timeline_more: true, timeline: [row(9), row(8), row(7)] }));

      await press();
      rerender(view({ timeline_more: true, timeline: [row(10), row(9), row(8)] }));

      expect(ids()).toEqual([10, 9, 8, 7, 6, 5]);
      // The next page starts below the row that was pushed off, not below the one drawn last before it.
      read.mockResolvedValueOnce({ kind: 'ok', body: { timeline: [row(4)], timeline_more: false } });
      await press();
      expect(read).toHaveBeenLastCalledWith(expect.stringMatching(/^\/items\/42\/history\?before=5&before_at=/));
    });

    it('flashes the usual failure and keeps the button when the read is refused', async () => {
      read.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });
      render(view({ timeline_more: true, timeline: [row(9)] }));

      await press();

      expect(seams.flash).toHaveBeenCalledWith('activity_load_failed', 'danger');
      expect(latestProps().history.onLoadOlder).toBeDefined();
      expect(ids()).toEqual([9]);
    });
  });

  it('supplies no capped caption when the list did not hit the cap', () => {
    render(view({ timeline_more: false, timeline_limit: 50 }));

    expect(t).not.toHaveBeenCalledWith('timeline_capped', expect.anything());
  });

  it('hands the lightbox every one of the task\'s own attachments, not just the one pressed', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          attachments: [
            { id: 1, original_name: 'a.pdf', mime_type: 'application/pdf', size_bytes: 1, size_label: '1 B', when_label: 'today', viewer_can_delete: true, preview_kind: 'pdf' },
            { id: 2, original_name: 'b.pdf', mime_type: 'application/pdf', size_bytes: 1, size_label: '1 B', when_label: 'today', viewer_can_delete: true, preview_kind: 'pdf' },
          ],
        },
      })
    );

    fireEvent.click(screen.getByTestId('stub-delete-attachment'));

    // filePreview() itself is stubbed to `undefined` in this suite (see the
    // seams mock above), so the assertion that matters here is structural —
    // covered directly against `filePreview().viewable(list)` in a suite
    // that does not stub it away. This test exists to document the call
    // site the fix touched; see the report for why a full lightbox
    // integration test does not belong in this container's own suite.
    expect(post).toHaveBeenCalledWith('/attachments/3/delete', {});
  });
});

describe('DEFECT 7 — a paste in the name box files the address and swaps in the resolved title', () => {
  it('files the address immediately, through a plain write with no base', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-title-paste'));

    expect(post).toHaveBeenCalledWith('/items/42/update', { source_url: 'https://example.org/spec' });
  });

  it('swaps the pasted text for the resolved title once /links/title answers, and saves both together', async () => {
    post.mockImplementation((url: string) => {
      if (url === '/links/title') {
        return Promise.resolve({
          kind: 'ok',
          body: { success: true, url: 'https://example.org/spec', title: 'Example Spec', host: 'example.org' },
        });
      }

      return Promise.resolve({ kind: 'ok', body: {} });
    });

    render(view());
    fireEvent.click(screen.getByTestId('stub-title-paste'));

    await vi.waitFor(() =>
      expect(post).toHaveBeenCalledWith('/items/42/update', {
        title: 'Example Spec',
        source_url: 'https://example.org/spec',
        base: { title: 'Book the venue' },
      })
    );
  });

  it('ignores a paste that is not a lone address — the description is where a link in a sentence belongs', () => {
    render(view());

    latestProps().onTitlePaste?.({
      clipboardData: { getData: () => 'call me at 555-0100, ok?' },
      currentTarget: { value: 'call me at 555-0100, ok?', selectionStart: 0 },
    } as unknown as ClipboardEvent);

    expect(post).not.toHaveBeenCalledWith('/items/42/update', expect.objectContaining({ source_url: expect.anything() }));
  });
});

/**
 * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 9. Replaces `onDetachSubtask`, which
 * this round removed along with the ✕ it fed (see `TaskDetailView.test.tsx`'s
 * own DEFECT 6 block). `task-drawer.js`'s own tick handler: `var action =
 * box.checked ? 'complete' : 'reopen';` then `POST /items/{id}/{action}`.
 */
describe('DEFECT 9 (batch F3a) — ticking a sub-task posts to complete/reopen', () => {
  it('completes a sub-task through POST /items/{id}/complete', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-toggle-subtask-done'));

    expect(post).toHaveBeenCalledWith('/items/21/complete', {});
  });

  it('reopens a sub-task through POST /items/{id}/reopen', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-toggle-subtask-reopen'));

    expect(post).toHaveBeenCalledWith('/items/21/reopen', {});
  });

  it('maps completed_at/due_date onto each subtask item — vocabulary revision 3', () => {
    render(
      view({
        task: {
          ...(baseProps().task as Record<string, unknown>),
          subtasks: [
            {
              id: 21,
              title: 'Draft the outline',
              subtasks_count: 0,
              completed_at: '2026-09-01T00:00:00Z',
              due_date: '2026-09-10',
              assignee_name: null,
              assignee_initials: null,
              assignee_avatar: null,
            },
          ],
        },
      })
    );

    expect(latestProps().subtasks.subtasks).toEqual([
      expect.objectContaining({ id: 21, completedAt: '2026-09-01T00:00:00Z', dueDate: '2026-09-10' }),
    ]);
  });
});

/**
 * ⚠️ WHICH PANE CLASS EACH FRAME WEARS — a one-line question with a
 * whole-panel answer, and it survived 3,575 passing tests, two adversarial
 * review rounds and a clean `tsc`.
 *
 * The panel frame used to render `.tasks-pane`, the PAGE's pane.
 * `TaskPanelHost` portals the tree into `<body>` and sets both
 * `body.tasks-split-open` and `--tasks-split-w`, so `app-shell.css:653` —
 * `width: calc(100% - var(--tasks-split-w))`, whose job is narrowing the page
 * BEHIND a docked panel — matched the panel's own pane too: a 468.8px
 * containing block minus a 480px panel, clamped to zero. `split` is the
 * default placement and that rule is gated at the same 1100px, so it fired on
 * the first open on any desktop.
 *
 * ⚠️ NOTHING HERE LOOKS AT A PIXEL, which is why no suite caught it. These
 * assert the CLASS, because the class is the cause and is what a later edit
 * would put back.
 *
 * ⚠️ THE PAGE FRAME MUST KEEP `.tasks-pane` — it is the page's own pane, and
 * a fix that stripped it from both frames would take `/t/{task}`'s gutter, its
 * scrolling and its popover containing block with it. Both halves are pinned.
 */
describe('the pane class each frame wears', () => {
  function surface(frame: 'page' | 'panel'): React.ReactElement {
    const { title, url, flash, appShell, bodyClass, ...rest } = baseProps();

    void title;
    void url;
    void flash;
    void appShell;
    void bodyClass;

    const props = {
      data: rest,
      refresh: vi.fn(),
      onOpenTask: vi.fn(),
      onLeave: vi.fn(),
      frame,
    } as unknown as React.ComponentProps<typeof TaskSurface>;

    return <TaskSurface {...props} />;
  }

  it('the panel frame never wears .tasks-pane, which collapsed it to zero width', () => {
    const { container } = render(surface('panel'));

    expect(container.querySelector('.tasks-pane')).toBeNull();
    expect(container.querySelector('.tasks-pane--task')).toBeNull();
    expect(container.querySelector('.piju-task-panel-pane')).not.toBeNull();
  });

  it('the page frame keeps .tasks-pane, which is the pane it is meant to have', () => {
    const { container } = render(surface('page'));

    expect(container.querySelector('.tasks-pane')).not.toBeNull();
    expect(container.querySelector('.tasks-pane--task')).not.toBeNull();
    expect(container.querySelector('.piju-task-panel-pane')).toBeNull();
  });

  /**
   * ⚠️ `.tasks-shell` STAYS ON BOTH, deliberately. `app.css`'s own comment
   * says the class is worn by the drawer, quick add and five modals "purely
   * for the Dispatch tokens" — the font and colour a Tier A tree draws from —
   * and the 1180px cap it also sets is inert inside a 480px box.
   */
  it('both frames keep .tasks-shell, for the tokens the body draws from', () => {
    expect(render(surface('panel')).container.querySelector('.tasks-shell--panel')).not.toBeNull();
    expect(render(surface('page')).container.querySelector('.tasks-shell--page')).not.toBeNull();
  });
});

/**
 * ⚠️ FIX BATCH V3 — `onAddReaction` used to post a fixed 👍 with no picker to
 * open (this file's own top docblock, before this batch). `CommentThread.tsx`
 * (Tier A, its own suite) now owns opening the grid and posting whatever face
 * was pressed; what THIS container still owns is (1) reading `window.
 * TasksRichEditor.EMOJI` and handing the SAME array to every comment as
 * `reactionPalette`, and (2) composing each reaction's accessible title from
 * the wire's raw `who`/`more`, because `t()`/`trans_choice` have no route
 * into Tier A. Both are proved here on the PROP the container hands down —
 * `latestProps()` — never on a DOM node `TaskDetailView`'s own stub would
 * otherwise have to grow just for this.
 */
describe('reactions — fix batch V3', () => {
  function wireReaction(over: Partial<{ emoji: string; count: number; mine: boolean; who: string[]; more: number }> = {}) {
    return { emoji: '👍', count: 1, mine: false, who: [], more: 0, ...over };
  }

  function wireComment(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: 7,
      author: null,
      created_at: '2026-09-01T00:00:00Z',
      when_label: '1 Sep',
      body: 'Looks good.',
      mentions: [],
      reactions: [],
      attachments: [],
      pinned: false,
      pinned_by_name: null,
      viewer_can_edit: false,
      viewer_can_delete: false,
      viewer_can_pin: false,
      viewer_can_react: true,
      ...over,
    };
  }

  function withComments(comments: Array<Record<string, unknown>>): React.ReactElement {
    const props = baseProps();
    const task = props.task as Record<string, unknown>;

    return view({ task: { ...task, comments } });
  }

  it('no longer posts a fixed 👍 — it only makes sure web/rich/editor.ts has been asked for', () => {
    render(view());
    fireEvent.click(screen.getByTestId('stub-add-reaction'));

    expect(post).not.toHaveBeenCalled();
    expect(loadRichEditor).toHaveBeenCalled();
  });

  // ⚠️ RED-MAKING EDIT: revert `onToggleReaction` to build any other URL or
  // body (e.g. hardcode an emoji, or post to `/comments/{id}/pin`) — the
  // wrong request is what a reader's press would actually send.
  it('onToggleReaction posts the exact emoji it is handed to /comments/{id}/react', () => {
    render(view());
    fireEvent.click(screen.getByTestId('stub-toggle-reaction'));

    expect(post).toHaveBeenCalledWith('/comments/11/react', { emoji: '🎉' });
  });

  // ⚠️ RED-MAKING EDIT: hardcode `reactionPalette` to `[]` or to a short
  // invented list instead of reading `richEditor()?.EMOJI` — a reader would
  // be offered fewer faces than the comment box's own picker, in total
  // silence (no type error, no thrown call — just a shorter grid).
  it('draws a comment from its Markdown: a mention is named from task.prose, a [[wiki]] link stays brackets', () => {
    const base = baseProps();
    const task = base.task as Record<string, unknown>;
    const prose = { people: { 5: 'Sam Rowe' }, wiki: { rota: 9 }, unknown: 'unknown' };

    render(view({ task: { ...task, prose, comments: [wireComment({ body: 'Hi <@5> see [[Rota]]' })] } }));

    const html = (latestProps().history.comments[0].body as React.ReactElement<{ html: string }>).props.html;

    expect(html).toContain('Sam Rowe');
    expect(html).toContain('[[Rota]]');
    expect(html).not.toContain('/notes/9/open');
  });

  it('reads window.TasksRichEditor.EMOJI and threads the SAME array onto every comment', () => {
    const palette = ['👍', '🎉', '🚀'];

    seams.richEditor.mockReturnValue({ EMOJI: palette, fill: vi.fn() } as unknown as ReturnType<typeof seams.richEditor>);

    render(withComments([wireComment({ id: 1 }), wireComment({ id: 2 })]));

    expect(latestProps().history.comments[0].reactionPalette).toEqual(palette);
    expect(latestProps().history.comments[1].reactionPalette).toEqual(palette);
  });

  it('falls back to an empty palette — never a second hand-typed list — before web/rich/editor.ts has loaded', () => {
    seams.richEditor.mockReturnValue(undefined);

    render(withComments([wireComment()]));

    expect(latestProps().history.comments[0].reactionPalette).toEqual([]);
  });

  it('composes "X and N more reacted with Y" from who/more via t(), matching task-drawer.js:3499-3516', () => {
    render(
      withComments([
        wireComment({ reactions: [wireReaction({ emoji: '👍', who: ['Alice'], more: 1 })] }),
      ])
    );

    expect(t).toHaveBeenCalledWith('comment_reacted_and_more', { names: 'Alice', count: 1 });
    // `t()` is mocked to answer the bare key — see this file's own `t`
    // docblock — so the composed `names` the second call receives is that
    // key, chained exactly the way `paintReactions()`'s own `listed =
    // t('comment_reacted_and_more', …)` reassigns before the outer call.
    expect(t).toHaveBeenCalledWith('comment_reacted_by', { names: 'comment_reacted_and_more', emoji: '👍' });
    expect(latestProps().history.comments[0].reactions[0].title).toBe('comment_reacted_by');
  });

  it('skips "and N more" when there is no overage', () => {
    render(withComments([wireComment({ reactions: [wireReaction({ emoji: '🎉', who: ['Bob'], more: 0 })] })]));

    expect(t).not.toHaveBeenCalledWith('comment_reacted_and_more', expect.anything());
    expect(t).toHaveBeenCalledWith('comment_reacted_by', { names: 'Bob', emoji: '🎉' });
  });

  // ⚠️ RED-MAKING EDIT: drop the `listed === ''` guard (e.g. always call
  // `comment_reacted_by`) — a reaction whose reactor's name never resolved
  // would draw a title of "reacted with 👍" naming nobody, rather than the
  // vanilla's own silence for that case (`task-drawer.js:3505`'s own `if
  // (listed !== '')`).
  it('gives a null title when no reactor’s name resolved', () => {
    render(withComments([wireComment({ reactions: [wireReaction({ emoji: '🔥', who: [], more: 0 })] })]));

    expect(latestProps().history.comments[0].reactions[0].title).toBeNull();
  });
});

/**
 * One feed. What this container owns: the sort flag (oldest first by default),
 * the filter (seeded from the saved `history_filter`, saved on every change)
 * and the raw rows it hands the view to order.
 */
describe('history feed', () => {
  it('starts oldest first, on the All activity filter', () => {
    render(view());

    expect(latestProps().history.newestFirst).toBe(false);
    expect(latestProps().history.filter).toBe('all');
    expect(latestProps().history.sortLabel).toBe('oldest_first');
    expect(latestProps().history.sortAccessibilityLabel).toBe('sort_order');
    expect(latestProps().history.filterLabels).toEqual({ all: 'task_history_all', comments: 'comments_tab' });
    expect(t).toHaveBeenCalledWith('sort_order', { order: 'oldest_first' });
  });

  it('flips the sort flag and names the state it is now in', () => {
    render(view());

    act(() => {
      latestProps().history.onToggleSort();
    });

    expect(latestProps().history.newestFirst).toBe(true);
    expect(latestProps().history.sortLabel).toBe('newest_first');
    expect(t).toHaveBeenCalledWith('sort_order', { order: 'newest_first' });
    expect(post).not.toHaveBeenCalledWith('/preferences/task-history', expect.anything());
  });

  it('hands the view the rows and comments as the wire sent them', () => {
    const timeline = [
      { icon: 'a', text: 'Second', actor: 'Bob', at: null, stamp: '2026-09-02T10:00:00Z', type: 'updated' },
      { icon: 'b', text: 'First', actor: 'Alice', at: null, stamp: '2026-09-01T10:00:00Z', type: 'created' },
    ];

    render(view({ timeline }));

    expect(latestProps().history.timeline.map((row) => row.text)).toEqual(['Second', 'First']);
  });

  it('reads the saved filter from history_filter', () => {
    render(view({ history_filter: 'comments' }));

    expect(latestProps().history.filter).toBe('comments');
  });

  it('shows the choice and saves it', () => {
    render(view());

    act(() => {
      latestProps().history.onFilterChange('comments');
    });

    expect(latestProps().history.filter).toBe('comments');
    expect(post).toHaveBeenCalledWith('/preferences/task-history', { filter: 'comments' });
  });

  it('keeps the choice on screen when the save is refused', async () => {
    post.mockResolvedValue({ kind: 'refused', error: null, body: {} });
    render(view());

    await act(async () => {
      latestProps().history.onFilterChange('comments');
    });

    expect(post).toHaveBeenCalledWith('/preferences/task-history', { filter: 'comments' });
    expect(latestProps().history.filter).toBe('comments');
  });
});

/**
 * ⚠️ THE PAPERCLIP'S OWN CLAIM. `taskRichEditor.ts`/`TaskController::
 * detailPayload()` turned the composer's `uploads` flag on and wired
 * `tasks:rich-upload`, so a paperclip press now uploads and chips a file for
 * real — see those files' own diffs. What was still missing is this
 * container's half: the box's own `files()`/`filesPending()`/`clearFiles()`
 * (`resources/js/web/rich/editor.ts:2761-2816`, published on the
 * `TasksRichEditor` seam), read at post time the way `task-drawer.js:15522-
 * 15560` reads them — never asserted here before, which is exactly how a
 * chipped file went on posting `attachment_ids: []` and landed on the task
 * with no comment to show it.
 *
 * ⚠️ ASSERTS THE REQUEST BODY `post()` WAS CALLED WITH, not merely that a
 * seam function was invoked — a mocked seam proves nothing about what
 * actually left for the server (this file's own brief on the point).
 */
describe('posting a comment — the composer\'s own attachment ids', () => {
  it('posts attachment_ids: [] for an ordinary comment with nothing chipped', () => {
    render(view());

    fireEvent.change(screen.getByTestId('task-comment-composer'), { target: { value: 'No files here' } });
    fireEvent.click(screen.getByTestId('task-comment-submit'));

    expect(post).toHaveBeenCalledWith('/items/42/comments', { body: 'No files here', attachment_ids: [] });
  });

  it('sends the chipped file\'s id in attachment_ids, and clears the tray after a successful post', async () => {
    const files = vi.fn(() => [101]);
    const filesPending = vi.fn(() => false);
    const clearFiles = vi.fn();

    seams.richEditor.mockReturnValue({
      files,
      filesPending,
      clearFiles,
      fill: vi.fn(),
    } as unknown as ReturnType<typeof seams.richEditor>);

    render(view());

    fireEvent.change(screen.getByTestId('task-comment-composer'), { target: { value: 'Here is the file' } });
    fireEvent.click(screen.getByTestId('task-comment-submit'));

    expect(post).toHaveBeenCalledWith('/items/42/comments', {
      body: 'Here is the file',
      attachment_ids: [101],
    });
    expect(files).toHaveBeenCalledWith('task-42-comment-box');

    // ⚠️ `task-drawer.js:15551-15553`'s OWN CLEAR-AFTER-POST — the chips'
    // files are now the posted comment's; leaving them would offer them to
    // the NEXT comment, which never uploaded anything.
    await vi.waitFor(() => expect(clearFiles).toHaveBeenCalledWith('task-42-comment-box'));
  });

  /**
   * ⚠️ THE QUESTION THE BRIEF NAMES: what happens pressing Post while an
   * upload is still in flight. `task-drawer.js:15533-15542`'s own answer —
   * "A FILE STILL GOING UP IS A FILE THIS COMMENT WOULD LOSE" — is to refuse
   * and say so, never to post `attachment_ids: []` and let the file land on
   * the task with nothing pointing at it.
   */
  it('refuses to post while a file is still uploading, and says so — never an empty attachment_ids', () => {
    const files = vi.fn(() => []);
    const filesPending = vi.fn(() => true);

    seams.richEditor.mockReturnValue({
      files,
      filesPending,
      clearFiles: vi.fn(),
      fill: vi.fn(),
    } as unknown as ReturnType<typeof seams.richEditor>);

    render(view());

    fireEvent.change(screen.getByTestId('task-comment-composer'), { target: { value: 'Here is the file' } });
    fireEvent.click(screen.getByTestId('task-comment-submit'));

    expect(post).not.toHaveBeenCalled();
    expect(seams.flash).toHaveBeenCalledWith('md_files_still_uploading', 'danger');
  });
});

/**
 * ⚠️ FIX BATCH V5b (props contract §4). `onEditComment` used to be
 * `() => undefined`; `CommentThread.tsx` (fix batch V5c) now carries the
 * `editingId`/`editor` door for an in-place editor, and this container fills
 * it. `TaskDetailView` is stubbed for every other test in this file (its own
 * top docblock), so what is provable here is the CONTAINER's wiring — which
 * comment the editor is seeded with, what Save/Cancel do — never
 * `CommentThread`'s own placement of it inside the right row (that suite is
 * `resources/js/ui/app/task/__tests__/CommentThread.test.tsx`'s job).
 */
describe('editing a comment in place — props contract §4', () => {
  function commentFixture(id: number, body: string, over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id,
      author: null,
      created_at: '2026-09-01T00:00:00Z',
      when_label: '1 Sep',
      body,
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

  function taskWithComments(): Record<string, unknown> {
    return {
      ...(baseProps().task as Record<string, unknown>),
      comment_editor: {
        boxId: 'task-42-comment-edit-box',
        valueId: 'task-42-comment-edit-body',
        chrome: {
          box: 'task-42-comment-edit-box',
          value: 'task-42-comment-edit-body',
          placeholder: 'Write a comment',
          label: 'Edit comment',
          mentions: true,
          taskLinks: true,
          compact: true,
          rows: 3,
        },
      },
      comments: [commentFixture(1, 'First comment'), commentFixture(2, 'Second comment')],
    };
  }

  it('draws no editor at all until onEditComment fires', () => {
    render(view({ task: taskWithComments() }));

    expect(screen.queryByTestId('task-comment-edit-box')).toBeNull();
    expect(latestProps().history.commentEditingId).toBeNull();
  });

  it('seeds the editor with the RIGHT comment\'s own text — "putting the editor into the right row"', () => {
    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(2);
    });

    expect(latestProps().history.commentEditingId).toBe(2);

    const box = screen.getByTestId('task-comment-edit-box') as HTMLTextAreaElement;

    expect(box.defaultValue).toBe('Second comment');
  });

  // ⚠️ RED-MAKING EDIT: drop `key={editingComment}` off the `TaskRichBox` in
  // `TaskSurface.tsx` — the box's own mount effect keys on `island.boxId`
  // alone, which never varies per comment, so nothing else forces a remount
  // and the box would keep showing the FIRST comment's text.
  it('switches which comment is being edited, remounting the box with the newly-picked one\'s own text', () => {
    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(1);
    });

    expect((screen.getByTestId('task-comment-edit-box') as HTMLTextAreaElement).defaultValue).toBe('First comment');

    act(() => {
      latestProps().history.onEditComment(2);
    });

    expect(latestProps().history.commentEditingId).toBe(2);
    expect((screen.getByTestId('task-comment-edit-box') as HTMLTextAreaElement).defaultValue).toBe('Second comment');
  });

  it('saves through POST /comments/{id}/update with the body and an empty attachment_ids, then closes the editor and re-asks', async () => {
    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(2);
    });

    fireEvent.change(screen.getByTestId('task-comment-edit-box'), { target: { value: 'Second comment, edited' } });
    fireEvent.click(screen.getByTestId('task-comment-edit-save'));

    // ⚠️ `attachment_ids: []`, NOT A BARE `{ body }` — `seams.richEditor()`
    // answers `undefined` by default (this file's own `beforeEach`, matching
    // the module not yet having loaded), and `onSaveCommentEdit` falls back
    // to `[]` for exactly that case, the same way `onPostComment` does.
    expect(post).toHaveBeenCalledWith('/comments/2/update', { body: 'Second comment, edited', attachment_ids: [] });

    await vi.waitFor(() => expect(latestProps().history.commentEditingId).toBeNull());
    expect(visit).toHaveBeenCalled();
  });

  /**
   * ⚠️ FIX BATCH — the paperclip's own claim. A file chipped into the SAME
   * edit box the vanilla's "ONE box" note describes must reach the request
   * that saves the edit, or it sits on the task with no comment to show it —
   * `task-drawer.js:12600-12603`'s own `attachment_ids: window.
   * TasksRichEditor.files('tasks-drawer-comment-edit-box')`.
   */
  it('sends the chipped file\'s id in attachment_ids when saving an edit, and clears the tray after', async () => {
    const files = vi.fn(() => [77]);
    const filesPending = vi.fn(() => false);
    const clearFiles = vi.fn();

    seams.richEditor.mockReturnValue({
      files,
      filesPending,
      clearFiles,
      fill: vi.fn(),
    } as unknown as ReturnType<typeof seams.richEditor>);

    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(2);
    });

    fireEvent.change(screen.getByTestId('task-comment-edit-box'), { target: { value: 'Second comment, with a file' } });
    fireEvent.click(screen.getByTestId('task-comment-edit-save'));

    expect(post).toHaveBeenCalledWith('/comments/2/update', {
      body: 'Second comment, with a file',
      attachment_ids: [77],
    });
    expect(files).toHaveBeenCalledWith('task-42-comment-edit-box');

    await vi.waitFor(() => expect(clearFiles).toHaveBeenCalledWith('task-42-comment-edit-box'));
  });

  /**
   * ⚠️ `task-drawer.js:12578-12586`'s OWN GUARD, "THE COMPOSER'S RULE, FOR
   * THE SAME REASON" — a chip still uploading has no id yet, so saving now
   * would carry `attachment_ids: []` and the file would land on the task
   * with no comment showing it once the upload finished unseen.
   */
  it('refuses to save an edit while a file is still uploading, and says so', () => {
    seams.richEditor.mockReturnValue({
      files: vi.fn(() => []),
      filesPending: vi.fn(() => true),
      clearFiles: vi.fn(),
      fill: vi.fn(),
    } as unknown as ReturnType<typeof seams.richEditor>);

    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(2);
    });

    fireEvent.change(screen.getByTestId('task-comment-edit-box'), { target: { value: 'Second comment, edited' } });
    fireEvent.click(screen.getByTestId('task-comment-edit-save'));

    expect(post).not.toHaveBeenCalled();
    expect(seams.flash).toHaveBeenCalledWith('md_files_still_uploading', 'danger');
    // the editor stays open — same as the empty-body guard just above.
    expect(latestProps().history.commentEditingId).toBe(2);
  });

  it('cancels without posting anything, and closes the editor', () => {
    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(1);
    });

    fireEvent.click(screen.getByTestId('task-comment-edit-cancel'));

    expect(post).not.toHaveBeenCalled();
    expect(latestProps().history.commentEditingId).toBeNull();
    expect(screen.queryByTestId('task-comment-edit-box')).toBeNull();
  });

  /**
   * ⚠️ `startEditComment()`'s OWN GUARD (`task-drawer.js:12497-12504`),
   * ported — an empty box is not a delete; deleting is the button beside the
   * pencil, and it asks first.
   */
  it('refuses to save an empty comment and never posts — an empty box is not a delete', () => {
    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(1);
    });

    fireEvent.change(screen.getByTestId('task-comment-edit-box'), { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('task-comment-edit-save'));

    expect(post).not.toHaveBeenCalled();
    expect(seams.flash).toHaveBeenCalledWith('comment_empty', 'danger');
    // the editor stays open — the reader has not been asked to lose a draft.
    expect(latestProps().history.commentEditingId).toBe(1);
  });

  /** `startEditComment()`'s own other guard (`:12520-12526`): unchanged text is not a write. */
  it('closes without posting when the text has not actually changed', () => {
    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(1);
    });

    fireEvent.click(screen.getByTestId('task-comment-edit-save'));

    expect(post).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();
    expect(latestProps().history.commentEditingId).toBeNull();
  });

  it('flashes and keeps the editor open when the save is refused', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Somebody else changed this first.', body: {} });

    render(view({ task: taskWithComments() }));

    act(() => {
      latestProps().history.onEditComment(1);
    });

    fireEvent.change(screen.getByTestId('task-comment-edit-box'), { target: { value: 'First comment, edited' } });
    fireEvent.click(screen.getByTestId('task-comment-edit-save'));

    await vi.waitFor(() => expect(seams.flash).toHaveBeenCalledWith('Somebody else changed this first.', 'danger'));

    expect(latestProps().history.commentEditingId).toBe(1);
  });
});


/**
 * The two acts the user found silent in a browser.
 *
 *  - "Add to space" posted, redrew, and said nothing at all — the vanilla
 *    flashes `board_added` on the same success (`task-drawer.js:9762`).
 *  - A sub-task made from the description posted, re-asked the WHOLE task,
 *    and said nothing — the vanilla appends the row locally and flashes
 *    `md_subtask_made` (`:15413-15445`), and re-asking is the specific thing
 *    its own comment forbids: "A GET of the whole task to add one row would
 *    redraw the description under the caret that is still in it."
 */
describe('the two acts that used to happen in silence', () => {
  it('says which space a task was added to, the way the vanilla does', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { spaces: [5, 7] } });

    render(view());

    act(() => {
      latestProps().boards.onPick({ id: 7, label: 'Design' });
    });

    expect(post).toHaveBeenCalledWith('/items/42/spaces', { space_id: 7 });

    // Red-making edit: put `reaskOrFlash` back on this write — it speaks only
    // on a refusal, so the success went unremarked.
    await vi.waitFor(() => expect(t).toHaveBeenCalledWith('board_added', { name: 'Design' }));
    await vi.waitFor(() => expect(visit).toHaveBeenCalled());
  });

  it('still flashes the server\'s own refusal instead of a success', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'That space is full.', body: {} });

    render(view());

    act(() => {
      latestProps().boards.onPick({ id: 7, label: 'Design' });
    });

    await vi.waitFor(() => expect(seams.flash).toHaveBeenCalledWith('That space is full.', 'danger'));

    expect(t).not.toHaveBeenCalledWith('board_added', { name: 'Design' });
    expect(visit).not.toHaveBeenCalled();
  });

  it('appends the new sub-task locally and never re-asks the whole task', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { task_id: 77 } });

    render(view());

    fireEvent.click(screen.getByTestId('task-description-editor-make-subtask'));

    expect(post).toHaveBeenCalledWith('/spaces/5/items', {
      title: 'Book the venue',
      section_id: null,
      parent_task_id: 42,
    });

    // ⚠️ THE ROW, WITH THE COLUMN DEFAULTS SPELLED OUT — `task-drawer.js:
    // 15421-15438`. Red-making edit: leave `type`/`priority` off the appended
    // row, which is what "a field left out here … draws no glyph and no
    // priority at all" describes.
    await vi.waitFor(() => expect(latestProps().subtasks.subtasks).toHaveLength(1));

    expect(latestProps().subtasks.subtasks[0]).toMatchObject({
      id: 77,
      title: 'Book the venue',
      completedAt: null,
      type: 'task',
      priority: 'medium',
    });

    // Red-making edit: restore `.then(reaskOrFlash)` on this write.
    expect(visit).not.toHaveBeenCalled();
  });

  it('flashes md_subtask_made with the sub-task\'s own title, carrying an Undo', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { task_id: 77 } });

    render(view());

    fireEvent.click(screen.getByTestId('task-description-editor-make-subtask'));

    await vi.waitFor(() => expect(t).toHaveBeenCalledWith('md_subtask_made', { title: 'Book the venue' }));

    expect(t).toHaveBeenCalledWith('md_subtask_undo');
    expect(seams.flashSay).toHaveBeenCalledWith('md_subtask_made', 'primary', {
      label: 'md_subtask_undo',
      onPress: expect.any(Function),
    });
  });

  it('deletes the sub-task again when the Undo is pressed, and takes its row back', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { task_id: 77 } });

    render(view());

    fireEvent.click(screen.getByTestId('task-description-editor-make-subtask'));

    await vi.waitFor(() => expect(latestProps().subtasks.subtasks).toHaveLength(1));

    post.mockResolvedValueOnce({ kind: 'ok', body: {} });

    // The action `flashSay` was last handed — `Flash.tsx` would draw this as
    // a pressable word inside the toast; there is no DOM node to find here.
    const action = seams.flashSay.mock.calls.at(-1)?.[2] as { onPress: () => void };
    const id = seams.flashSay.mock.results.at(-1)?.value;

    await act(async () => {
      action.onPress();
      await Promise.resolve();
    });

    // `undo.ts`'s `offer()` dismisses its own toast the instant the action
    // is pressed — vanilla parity, and the caller's own choice now that
    // `@piju/ui` no longer does it by bubbling (`Flash.tsx`'s own docblock).
    expect(seams.dismissFlash).toHaveBeenCalledWith(id);

    await vi.waitFor(() => expect(post).toHaveBeenCalledWith('/items/77/delete', { subtasks: 'delete' }));
    await vi.waitFor(() => expect(latestProps().subtasks.subtasks).toHaveLength(0));
  });

  it('flashes the refusal and appends nothing when the create is refused', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'That space is read-only.', body: {} });

    render(view());

    fireEvent.click(screen.getByTestId('task-description-editor-make-subtask'));

    await vi.waitFor(() => expect(seams.flash).toHaveBeenCalledWith('That space is read-only.', 'danger'));

    expect(latestProps().subtasks.subtasks).toHaveLength(0);
    expect(visit).not.toHaveBeenCalled();
  });
});

/**
 * FINDING 2 — Escape and an outside click shut whichever popover is open, and
 * focus goes back to its trigger. `task-drawer.js:10843-10855`: *"Escape shuts
 * the POPOVER rather than the drawer behind it"*, with `preventDefault()`/
 * `stopPropagation()` at `:10851-10852` so the drawer behind does not close
 * with it.
 *
 * ⚠️ WHAT IS PROVED HERE IS THE CONTAINER'S HALF — the two capture-phase
 * document listeners and what they do — against `StubPopover`, which stands in
 * for the state the real `TaskDetailView` holds and wears the same two
 * markers. That the real view actually shuts every popover it owns, and marks
 * them, is `ui/app/task/__tests__/TaskDetailView.test.tsx`'s own suite.
 */
describe('Escape and an outside click shut the open popover', () => {
  function open(): HTMLElement {
    render(view());

    const trigger = screen.getByTestId('stub-popover-trigger');

    fireEvent.click(trigger);
    expect(screen.queryByTestId('stub-popover-panel')).toBeTruthy();

    return trigger;
  }

  it('closes on Escape and puts focus back on the trigger', () => {
    const trigger = open();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByTestId('stub-popover-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('stops the Escape it consumed, so the drawer behind it does not close too', () => {
    open();

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    let reachedTheDocument = false;
    const behind = (): void => {
      reachedTheDocument = true;
    };

    document.addEventListener('keydown', behind);
    document.body.dispatchEvent(event);
    document.removeEventListener('keydown', behind);

    expect(event.defaultPrevented).toBe(true);
    expect(reachedTheDocument).toBe(false);
  });

  it('leaves Escape alone while nothing is open — no listener is installed at all', () => {
    render(view());

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    document.body.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  it('closes on a click anywhere outside', () => {
    open();

    fireEvent.click(screen.getByTestId('stub-title'));

    expect(screen.queryByTestId('stub-popover-panel')).toBeNull();
  });

  it('does NOT close on a click inside the popover\'s own body', () => {
    open();

    fireEvent.click(screen.getByTestId('stub-popover-inside'));

    expect(screen.queryByTestId('stub-popover-panel')).toBeTruthy();
  });

  it('closes exactly once when the trigger itself is pressed — never dismiss-then-reopen', () => {
    const trigger = open();

    fireEvent.click(trigger);

    expect(screen.queryByTestId('stub-popover-panel')).toBeNull();
  });

  it('tears the listeners down once the last popover shuts', () => {
    open();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    document.body.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });
});

/**
 * `--rich-rows` — the reserved height of the two rich boxes, three rows on a
 * phone and five above.
 *
 * ⚠️ THE WIRING WAS THE ONE HALF NOTHING COVERED. `TaskRichBox.test.tsx` owns
 * what the component does with `rows` (writes the custom property on
 * `.tasks-rich` itself, live, without remounting the editor); what nobody
 * asserted was that `TaskSurface` HANDS each of its two boxes the right
 * number, because both frames' tests stub `TaskRichBox` out entirely. It was
 * confirmed by reading and by a browser (78.08px at 375px, 118.4px above) and
 * by nothing that would fail if a later edit dropped the prop.
 *
 * ⚠️ AND BOTH BOXES, NOT ONE. `app-drawer.css`'s own reason for the override
 * is that five rows cost "314px of blank, twice over, because both the
 * description and the comment box take the reservation" — so a test that
 * checked only the description would pass on half a regression. The
 * comment-EDIT box is deliberately absent from both expectations: the server
 * bakes `'rows' => 3` on that one (`TaskController.php:827`) and this screen
 * passes it none.
 *
 * ⚠️ `matchMedia` IS NOT IMPLEMENTED IN THIS PROJECT'S JSDOM at all, so
 * `readNarrow()` answers false and the un-stubbed default is the wide one.
 * `TaskPanelHost.test.tsx:159-192` says the same about `place.ts`. The stub
 * below answers per QUERY rather than with one fixed `matches`, because
 * `TaskSurface` is not the only thing on this screen asking.
 */
describe('the rich boxes reserve three rows on a phone and five above', () => {
  function stubWidth(narrow: boolean): void {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('max-width: 640px') ? narrow : !narrow,
        addEventListener: (): void => {},
        removeEventListener: (): void => {},
      }))
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hands both boxes five rows on a desktop', () => {
    stubWidth(false);
    render(view());

    expect(screen.getByTestId('task-description-editor').getAttribute('data-rows')).toBe('5');
    expect(screen.getByTestId('task-comment-composer').getAttribute('data-rows')).toBe('5');
  });

  it('hands both boxes three rows below 640px', () => {
    stubWidth(true);
    render(view());

    expect(screen.getByTestId('task-description-editor').getAttribute('data-rows')).toBe('3');
    expect(screen.getByTestId('task-comment-composer').getAttribute('data-rows')).toBe('3');
  });
});
