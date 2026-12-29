/**
 * `TaskSurface` — the task panel's own transport, and until round 5 the
 * largest file in `resources/js/web` with no suite of its own.
 *
 * ⚠️ WHAT THIS FILE IS FOR, AND WHAT IT IS NOT. `screens/App/Task.test.tsx`
 * drives the same body through the PAGE frame and proves the wiring a page
 * needs; this proves the rules that belong to the surface itself whichever
 * frame hosts it — what a QUEUED write does, what the merge dialog says and
 * counts, what the people picker asks the server for, what a stopped clock
 * offers afterwards, and what an open panel does when a colleague writes. Ten
 * of its cases are ports out of `tests/js`, each naming the vanilla case it
 * replaces so the two can be reconciled when that tree is deleted.
 *
 * ⚠️ `TaskDetailView` IS STUBBED, the same shape `Task.test.tsx` keeps for it:
 * its own contract is `ui/app/task/__tests__/TaskDetailView.test.tsx`'s to
 * prove. What is asserted here is which `write.ts` call a callback reaches,
 * with what body, and what this container does with the answer. The stub
 * captures every prop, so a fact this file hands DOWN (the merge dialog's own
 * note, the picker's rows) is read off the captured props rather than off
 * markup Tier A would have to draw for it.
 *
 * ⚠️ AND IT RENDERS `[data-subtask-list]`. `TaskSurface` arms the sub-task drag
 * engine over that box through the one DOM ref it owns; with no such node the
 * `armSubtaskDrag` mock is never called and the move-payload port below has
 * nothing to drive.
 */

import { act, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/react', () => ({
  router: { visit: vi.fn() },
  usePage: () => ({ props: { reader: { id: 1 } } }),
}));

const { post, put, read, upload } = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), read: vi.fn(), upload: vi.fn() }));

vi.mock('../../../write', () => ({ post, put, read, upload }));

const { loadRichEditor } = vi.hoisted(() => ({ loadRichEditor: vi.fn(() => Promise.resolve()) }));

vi.mock('../../../richEditor', () => ({ loadRichEditor }));

const seams = vi.hoisted(() => ({
  confirmThen: vi.fn((_request: { onConfirm: () => void }): void => undefined),
  filePreview: vi.fn(() => undefined),
  flash: vi.fn(),
  flashOnNextPage: vi.fn(),
  flashSay: vi.fn(() => 1),
  dismissFlash: vi.fn(),
  /** ⚠️ ROUND 5 — the seam the whole "a queued write is not a saved one" fix hangs on. */
  markTaskPending: vi.fn(),
  openRowMenu: vi.fn(),
  pageSpaceId: vi.fn(() => null),
  rememberTaskUndo: vi.fn(() => true),
  richEditor: vi.fn(() => undefined as { fill: (...args: unknown[]) => void } | undefined),
  dueLabel: vi.fn(() => undefined),
  whenOutboxSettles: vi.fn(() => () => undefined),
}));

vi.mock('../../../seams', () => seams);

const { t, tChoice } = vi.hoisted(() => ({
  t: vi.fn((key: string, _params?: Record<string, string | number>) => key),
  tChoice: vi.fn((key: string, count: number) => `${key}:${count}`),
}));

vi.mock('../../../t', () => ({ t, tChoice }));
vi.mock('../../../filePreview', () => ({}));
vi.mock('../../../taskUndo', () => ({}));

const { offerUndoNewSubtask, offerCompleteChildren } = vi.hoisted(() => ({
  offerUndoNewSubtask: vi.fn(),
  offerCompleteChildren: vi.fn(),
}));

vi.mock('../../../undo', () => ({ offerUndoNewSubtask, offerCompleteChildren }));
/**
 * ⚠️ CONTROLLABLE PER TEST — `dueOverdueFor`/`dueSaidFor`'s "before the seam
 * has loaded" window (`TaskSurface.tsx:1246`) is what `dueWords === undefined`
 * means, and every existing case in this file wants that window (the default
 * below). The midnight-boundary block further down is the one place that
 * needs the seam actually loaded, via `mockResolvedValueOnce`.
 */
const { loadDueLabel } = vi.hoisted(() => ({ loadDueLabel: vi.fn((): Promise<unknown> => Promise.resolve(undefined)) }));

vi.mock('../../schedule/load', () => ({ loadDueLabel }));

/**
 * ⚠️ CAPTURED, NOT RUN. The drag engine's own behaviour is `subtaskDrag.ts`'s
 * to prove; what this file needs is the `onDropped` callback `TaskSurface`
 * hands it, so a drop can be driven straight into the container and the POST
 * body it builds read back — which is the whole of the move-payload port.
 */
const { armSubtaskDrag } = vi.hoisted(() => ({
  armSubtaskDrag: vi.fn((_list: unknown, _options: unknown): Promise<void> => Promise.resolve()),
}));

vi.mock('../subtaskDrag', () => ({ armSubtaskDrag }));

/**
 * ⚠️ `growTitle` ALONE IS SPIED — `usePopoverDismiss`/`useReactionPalette`
 * stay real, `importActual`'d, since other cases in this file exercise them.
 * `jsdom` answers `scrollHeight: 0` for every element (`drawerHost.ts`'s own
 * docblock), so the real `growTitle` can never be caught actually resizing
 * anything here; what this file's own "text size" case below proves is WHEN
 * `TaskSurface` calls it, not what it does once called — `drawerHost.ts`'s
 * own suite, and a real browser (see the task's own screenshot pass), cover
 * the rest.
 */
const { growTitle } = vi.hoisted(() => ({ growTitle: vi.fn() }));

vi.mock('../drawerHost', async (importActual) => ({
  ...(await importActual<typeof import('../drawerHost')>()),
  growTitle,
}));

vi.mock('../../RenderedProse', () => ({
  RenderedProse: (props: { html: string }) => <div data-testid="rendered-prose">{props.html}</div>,
}));

vi.mock('../TaskSchedule', () => ({
  useTaskSchedule: () => ({
    trigger: { value: null, said: '', overdue: false },
    onClearDue: vi.fn(),
    picker: {},
  }),
}));

/**
 * ⚠️ ROUND 5 — `onInput` AS WELL AS `onCommit`. `TaskRichBox` forwards both
 * into `mountTaskRichBox()` (its own field-by-field list, and the docblock
 * there on what leaving one out cost); the comment composer's own `onInput` is
 * where lost behaviour 4's whisper is sent from, so the stub has to have a way
 * of raising it. The description box's `onInput` raises the "editing the
 * description" whisper the same way.
 */
const descriptionIslands = vi.hoisted(() => ({ latest: null as null | { taskId?: number; onRoom?: (detail: Record<string, unknown>) => void; onKept?: (text: string, stored: string, unloading: boolean) => void } }));

vi.mock('../TaskRichBox', () => ({
  TaskRichBox: (props: {
    island: {
      taskId?: number;
      onRoom?: (detail: Record<string, unknown>) => void;
      markdown: string;
      editable: boolean;
      valueId: string;
      onCommit?: (value: string) => void;
      onInput?: (value: string) => void;
    };
    testID?: string;
  }) => {
    if (props.testID === 'task-description-editor') descriptionIslands.latest = props.island;

    return (
    <textarea
      id={props.island.valueId}
      data-testid={props.testID}
      defaultValue={props.island.markdown}
      disabled={!props.island.editable}
      onChange={(event) => props.island.onInput?.(event.target.value)}
      onBlur={(event) => props.island.onCommit?.(event.target.value)}
    />
    );
  },
}));

/* ── the stub, and the props it keeps ────────────────────────────────── */

interface StubMergeDialog {
  open: boolean;
  phase: string;
  binNote: string;
  state: string | null;
  options: Array<{ id: number; title?: string }>;
  sentence: string | null;
  moves: string[];
  busy: boolean;
  onQueryChange: (query: string) => void;
  onPick: (option: { id: number }) => void;
  onConfirm: () => void;
}

interface StubProps {
  title: string;
  onTitleChange: (title: string) => void;
  onTitleBlur?: () => void;
  titleFieldRef?: (field: { value: string } | null) => void;
  descriptionEditor?: React.ReactNode;
  people: {
    people: Array<{ id: number; assignee: boolean }>;
    pickerOptions: Array<{ id: number | string; label: string; hint?: string }>;
    onOpenPicker: () => void;
    onPick: (option: { id: number | string; label: string }) => void;
  };
  /** Owner-approved change: `null` withholds the row entirely — a personal-only task. */
  following: boolean | null;
  labelsWall: {
    pickerOptions: Array<{ id: number | string; label: string }>;
    onOpenPicker: () => void;
    onPick: (option: { id: number | string; label: string }) => void;
    onRemove: (id: number) => void;
  };
  priority: { value: string; onChange: (value: string) => void } | null;
  /** The parent task's own tick — `TaskSurface.tsx:5494-5499`'s `'complete'` branch. */
  completion: { kind: string; done: boolean; onToggle: () => void } | null;
  subtasks: { onToggleComplete: (id: number, done: boolean) => void };
  acts: { onAct: (key: string) => void };
  time: {
    onStopTimer: (minutes: number, note: string, entryDate: string) => void;
    onLogTime: (minutes: number, note: string, entryDate: string) => void;
  };
  mergeDialog: StubMergeDialog;
  /** ⚠️ ROUND 5, LOST BEHAVIOUR 4 — the finished, translated sentence Tier A draws; `''` draws nothing. */
  typingLine: string;
  /** "X is editing the description…" — the same, drawn under the description box. */
  editingLine?: string;
  /** ⚠️ ROUND 5 FIXER, FINDING 5 — the pasted-link flow's own door. */
  onTitlePaste?: (event: ClipboardEvent) => void;
  history: { composer?: React.ReactNode; commentEditor?: React.ReactNode; onEditComment: (id: number) => void };
}

let capturedProps: StubProps | null = null;

function latest(): StubProps {
  if (capturedProps === null) throw new Error('TaskDetailView has not rendered yet');

  return capturedProps;
}

vi.mock('@piju/ui/components/app/task/TaskDetailView', () => ({
  TaskDetailView: (props: StubProps) => {
    capturedProps = props;

    return (
      <div data-testid="task-detail-stub">
        {/* A real node, so `titleFieldRef`'s restore-on-refusal path and the
            live refresh's "is the reader typing INSIDE the panel" check both
            have something to read. */}
        <input
          data-testid="stub-title-field"
          ref={(node) => props.titleFieldRef?.(node)}
          defaultValue={props.title}
          readOnly
        />
        {/* ⚠️ THE BOX THE DRAG ENGINE IS ARMED OVER — see this file's own
            top docblock. */}
        <div data-subtask-list="" data-testid="stub-subtask-list" />
        {props.descriptionEditor}
        {/* ⚠️ ROUND 5 — THE COMMENT COMPOSER, DRAWN. `sayTyping()` hangs off
            this box's own `onInput` and nowhere else (`task-drawer.js:13304`),
            so leaving it unmounted would leave lost behaviour 4's send half
            with no door to drive. `CommentComposer` answers `null` for a
            reader without `viewer_can_comment`, which is the case one of those
            tests is about. */}
        {props.history?.composer}
      </div>
    );
  },
}));

/* ── the wire ─────────────────────────────────────────────────────────── */

import TaskSurface, { type TaskSurfaceData } from '../TaskSurface';
// ⚠️ THE REAL `parse`, NOT A HAND-ROLLED STAND-IN — `dueOverdueFor`'s own
// midnight comparison calls `dueWords.parse(value)` (`TaskSurface.tsx:1248`),
// and the point of the tests below is to pin THAT arithmetic, not a second
// copy of it. `web/dueLabel.ts` is not mocked anywhere in this file, so this
// is the module's real, unmocked export — the same one `web/__tests__/
// dueLabel.test.ts` pins against the PHP.
import { parse as parseDueDate } from '../../../dueLabel';
import type { DueLabel } from '../../../seams';

function richChrome(id: string): Record<string, unknown> {
  return { box: `${id}-box`, value: `${id}-body`, placeholder: '', label: '', rows: 5 };
}

function wireTask(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 42,
    title: 'Book the venue',
    description: 'Book it',
    prose: { people: {}, wiki: null, unknown: 'unknown' },
    description_mentions: [],
    description_editor: { boxId: 'd-box', valueId: 'd-body', chrome: richChrome('d') },
    comment_composer: { boxId: 'c-box', valueId: 'c-body', chrome: richChrome('c') },
    comment_editor: { boxId: 'e-box', valueId: 'e-body', chrome: richChrome('e') },
    assignee: null,
    people: [],
    labels: [],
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
    ...over,
  };
}

function wire(taskOver: Record<string, unknown> = {}): TaskSurfaceData {
  return {
    task: wireTask(taskOver),
    available_labels: [],
    timeline: [],
    timeline_limit: 50,
    timeline_more: false,
    schedule: { allDayHour: 9, labels: {} },
    rich_editor: { labels: {} },
  } as unknown as TaskSurfaceData;
}

const refresh = vi.fn();
const onOpenTask = vi.fn();
const onLeave = vi.fn();

function surface(taskOver: Record<string, unknown> = {}, frame: 'page' | 'panel' = 'panel'): React.ReactElement {
  return (
    <TaskSurface
      data={wire(taskOver)}
      refresh={refresh}
      onOpenTask={onOpenTask}
      onLeave={onLeave}
      frame={frame}
    />
  );
}

/** Let every already-resolved promise land, inside `act`. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  capturedProps = null;
  post.mockReset();
  read.mockReset();
  upload.mockReset();
  post.mockResolvedValue({ kind: 'ok', body: {} });
  read.mockResolvedValue({ kind: 'ok', body: {} });
  refresh.mockClear();
  onOpenTask.mockClear();
  onLeave.mockClear();
  armSubtaskDrag.mockClear();
  offerCompleteChildren.mockClear();
  growTitle.mockClear();
  document.documentElement.removeAttribute('data-text-size');
  document.documentElement.style.fontSize = '';
  seams.flash.mockClear();
  seams.markTaskPending.mockClear();
  seams.confirmThen.mockReset();
  seams.confirmThen.mockImplementation((): void => undefined);
  t.mockClear();
  tChoice.mockClear();
  loadDueLabel.mockReset();
  loadDueLabel.mockResolvedValue(undefined);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/* ══ FIX 1 — a queued write is not a successful one ══════════════════════ */

describe('a write the outbox took — round 5, lost behaviour 1', () => {
  /**
   * ⚠️ THE DEFECT THIS WHOLE BLOCK EXISTS FOR. `web/write.ts` answers a held
   * write `{kind: 'queued'}`; every branch in `TaskSurface` tested for
   * `'refused'` alone and let `'queued'` fall through to the success path,
   * which called `reask()` — a fetch of this task on the network that just
   * held the write. The server answers what it still holds, the panel repaints
   * it, and the reader watches their own edit revert.
   */
  it('marks the task pending and says so instead of re-asking, when a title save is only queued', async () => {
    post.mockResolvedValue({ kind: 'queued' });

    render(surface());

    act(() => latest().onTitleChange('A new name'));
    await act(async () => {
      latest().onTitleBlur?.();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { title: 'A new name', base: { title: 'Book the venue' } },
      { 'X-Offline-Queue': '1' }
    );
    expect(seams.markTaskPending).toHaveBeenCalledWith(42);
    expect(seams.flash).toHaveBeenCalledWith('outbox_saved_here', 'warning');
    expect(seams.flash).not.toHaveBeenCalledWith('save_failed', 'danger');
  });

  /**
   * `task-drawer.js:8580-8593` — the base moves on even when the write was
   * only queued, because the value the queued write is about to put on the
   * server is exactly what the NEXT edit is honestly based on. Left where it
   * was, a second correction typed in the same tunnel would tell the server it
   * was based on a value two writes old.
   */
  it('still moves the title base on, so a second edit in the same tunnel is based on the first', async () => {
    post.mockResolvedValue({ kind: 'queued' });

    render(surface());

    act(() => latest().onTitleChange('First'));
    await act(async () => {
      latest().onTitleBlur?.();
      await Promise.resolve();
    });

    act(() => latest().onTitleChange('Second'));
    await act(async () => {
      latest().onTitleBlur?.();
      await Promise.resolve();
    });

    expect(post).toHaveBeenLastCalledWith(
      '/items/42/update',
      { title: 'Second', base: { title: 'First' } },
      { 'X-Offline-Queue': '1' }
    );
  });

  it('does not re-ask the server for a queued description commit — the one fetch that cannot be made', async () => {
    post.mockResolvedValue({ kind: 'queued' });

    const { container } = render(surface());
    const box = container.querySelector('#d-body') as HTMLTextAreaElement;

    box.value = 'Rewritten';

    await act(async () => {
      fireEvent.blur(box);
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { description: 'Rewritten', base: { description: 'Book it' } },
      { 'X-Offline-Queue': '1' }
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(seams.markTaskPending).toHaveBeenCalledWith(42);
    expect(seams.flash).toHaveBeenCalledWith('outbox_saved_here', 'warning');
  });

  it('does not re-ask the server for a queued priority change — the dot would be repainted from a server that has not seen it', async () => {
    post.mockResolvedValue({ kind: 'queued' });

    render(surface());

    await act(async () => {
      latest().priority?.onChange('high');
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { priority: 'high', base: { priority: 'medium' } },
      { 'X-Offline-Queue': '1' }
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(seams.markTaskPending).toHaveBeenCalledWith(42);
  });

  /**
   * ⚠️ THE TWO PATHS THAT QUEUE WITHOUT ASKING. `web/offline/commands.ts:176-206`
   * gives `/items/{id}/complete` and `/items/{id}/reopen` `held: true` and NO
   * `header` — they are the only two `transport-interceptor.js` fabricates its
   * `202 {queued:true}` for unasked. So the shared helper's queued branch is
   * live for a tick, not merely defensive, and the mark belongs to the ROW
   * that was ticked rather than to the panel's own task.
   */
  it('marks the SUB-TASK pending, not the panel’s task, when its tick is queued', async () => {
    post.mockResolvedValue({ kind: 'queued' });

    render(surface());

    await act(async () => {
      latest().subtasks.onToggleComplete(77, true);
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/77/complete', {});
    expect(seams.markTaskPending).toHaveBeenCalledWith(77);
    expect(seams.markTaskPending).not.toHaveBeenCalledWith(42);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('still re-asks on a landed write, and still flashes the server’s own sentence on a refusal', async () => {
    render(surface());

    await act(async () => {
      latest().subtasks.onToggleComplete(77, true);
      await Promise.resolve();
    });

    expect(refresh).toHaveBeenCalled();
    expect(seams.markTaskPending).not.toHaveBeenCalled();

    post.mockResolvedValue({ kind: 'refused', error: 'Somebody deleted it', body: {} });
    refresh.mockClear();

    await act(async () => {
      latest().subtasks.onToggleComplete(77, false);
      await Promise.resolve();
    });

    expect(seams.flash).toHaveBeenCalledWith('Somebody deleted it', 'danger');
    expect(refresh).not.toHaveBeenCalled();
    expect(seams.markTaskPending).not.toHaveBeenCalled();
  });
});

/* ── a typed sub-task line survives leaving the task ─────────────────── */

describe('the sub-task composer, left without Enter', () => {
  type Composer = { onTitleChange: (title: string) => void; onDueDateChange: (ymd: string | null) => void };
  const composer = (): Composer => (latest().subtasks as unknown as { composer: Composer }).composer;

  it('creates the typed line, date included, when the panel closes', () => {
    post.mockResolvedValue({ kind: 'ok', body: {} });
    const view = render(surface());

    act(() => {
      composer().onTitleChange('Call the caterer');
      composer().onDueDateChange('2026-12-01');
    });
    view.unmount();

    expect(post).toHaveBeenCalledWith(
      '/spaces/5/items',
      expect.objectContaining({ title: 'Call the caterer', parent_task_id: 42, due_date: '2026-12-01' }),
      { 'X-Offline-Queue': '1' },
      true
    );
  });

  it('files the line under the task being LEFT when the page frame swaps tasks', () => {
    post.mockResolvedValue({ kind: 'ok', body: {} });
    const view = render(surface({}, 'page'));

    act(() => composer().onTitleChange('Call the caterer'));
    view.rerender(surface({ id: 43, title: 'Another task' }, 'page'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toMatchObject({ title: 'Call the caterer', parent_task_id: 42 });

    view.unmount();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('creates the line on pagehide, once', () => {
    post.mockResolvedValue({ kind: 'ok', body: {} });
    const view = render(surface());

    act(() => composer().onTitleChange('Call the caterer'));
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    view.unmount();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toMatchObject({ title: 'Call the caterer', parent_task_id: 42 });
  });

  it('files nothing under a task that was just deleted', async () => {
    post.mockResolvedValue({ kind: 'ok', body: {} });
    const view = render(surface());

    act(() => composer().onTitleChange('Call the caterer'));
    await act(async () => {
      (latest() as unknown as { deleteDialog: { onConfirm: () => void } }).deleteDialog.onConfirm();
      await Promise.resolve();
    });
    view.unmount();

    expect(onLeave).toHaveBeenCalled();
    expect(post.mock.calls.map((call) => call[0])).toEqual(['/items/42/delete']);
  });

  it('creates nothing for an empty line, and nothing twice after Enter', async () => {
    post.mockResolvedValue({ kind: 'ok', body: {} });
    const empty = render(surface());

    empty.unmount();
    expect(post).not.toHaveBeenCalled();

    const view = render(surface());

    act(() => composer().onTitleChange('Call the caterer'));
    await act(async () => {
      (latest().subtasks as unknown as { composer: { onSubmit: () => void } }).composer.onSubmit();
      await Promise.resolve();
    });
    view.unmount();

    expect(post).toHaveBeenCalledTimes(1);
  });
});

/* ══ dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md — the drawer's own toast ══ */

describe('the drawer’s own complete toggle — the "still open" toast (`TaskSurface.tsx:3305-3309`)', () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).TasksViewRefresh;
  });

  it('offers `offerCompleteChildren` whose reload re-asks the drawer AND redraws the view behind it', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { openSubtaskIds: [7, 8] } });

    const redrawOrReload = vi.fn();

    (window as unknown as Record<string, unknown>).TasksViewRefresh = { redrawOrReload };

    render(surface());

    await act(async () => {
      latest().completion!.onToggle();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/42/complete', {});
    expect(offerCompleteChildren).toHaveBeenCalledTimes(1);

    const [ids, reload] = offerCompleteChildren.mock.calls[0];

    expect(ids).toEqual([7, 8]);

    // "Complete them" fixes the drawer AND the list/board/Home row behind it
    // (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md's decision
    // 2) — `reask()` alone only repaints this panel, so the reload must reach
    // both doors: this drawer's own re-ask, and `TasksViewRefresh.redrawOrReload()`
    // for whatever screen the panel is drawn over.
    reload();
    expect(refresh).toHaveBeenCalledWith(['task', 'available_labels', 'timeline', 'timeline_limit', 'timeline_more']);
    expect(redrawOrReload).toHaveBeenCalledTimes(1);
  });

  it('the reload does not throw when no `TasksViewRefresh` is loaded (a page that never adopted one)', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { openSubtaskIds: [7, 8] } });

    render(surface());

    await act(async () => {
      latest().completion!.onToggle();
      await Promise.resolve();
    });

    const [, reload] = offerCompleteChildren.mock.calls[0];

    expect(() => reload()).not.toThrow();
  });

  it('never offers on a reopen', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { openSubtaskIds: [7, 8] } });

    render(surface({ completed_at: '2026-09-01T00:00:00Z' }));

    await act(async () => {
      latest().completion!.onToggle();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/42/reopen', {});
    expect(offerCompleteChildren).not.toHaveBeenCalled();
  });

  it('never offers when the answer carries no open sub-tasks', async () => {
    post.mockResolvedValue({ kind: 'ok', body: {} });

    render(surface());

    await act(async () => {
      latest().completion!.onToggle();
      await Promise.resolve();
    });

    expect(offerCompleteChildren).not.toHaveBeenCalled();
  });
});

/* ══ FIX 2 — the merge dialog's bin note ═════════════════════════════════ */

describe('the merge dialog’s bin note — round 5, lost behaviour 2', () => {
  /**
   * `lang/en/app.php:4818`'s own comment is explicit that this is shown EVERY
   * time, not only when there is a conversation to lose: a warning that
   * appears exactly when it is deserved teaches a reader to read its absence
   * as "nothing to lose here", which the preview's counts are not claiming.
   */
  it('is handed down on every render, before anything has been searched for', () => {
    render(surface());

    expect(latest().mergeDialog.binNote).toBe('merge_bin_note');
  });

  it('is still there once a task has been picked and the preview says nothing moves', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));

    read.mockResolvedValue({ kind: 'ok', body: { absorbed: 'B', survivor: 'A', moved: {} } });

    await act(async () => {
      latest().mergeDialog.onPick({ id: 9 });
      await Promise.resolve();
    });

    expect(latest().mergeDialog.moves).toEqual(['merge_nothing_moves']);
    expect(latest().mergeDialog.binNote).toBe('merge_bin_note');
  });
});

/* ══ FIX 4 — "X is writing…" ═════════════════════════════════════════════ */

/**
 * ⚠️ DEAD END TO END BEFORE THIS ROUND, AND UNDISCLOSED. The only caller of
 * `window.TasksLive.whisper()` in the whole tree was `task-drawer.js:12102`,
 * past that file's own `if (!drawer) return` guard since 2026-09-08; both ends
 * of the seam (`live.js:212` sends, `live.js:715` re-broadcasts as a
 * `tasks:typing` DOM event) stayed alive the whole time with nothing at either
 * end. `task-drawer.js:12044-12218` is the reference every case below names.
 *
 * ⚠️ AND THE HALF THAT MATTERS MOST IS THE ONE THAT REFUSES THINGS. A whisper
 * is written by another browser and authorised by nobody — Reverb checks only
 * whether the sender may be ON the channel, never what they said — so four of
 * these cases are about what this panel declines to draw.
 */
describe('“X is writing…” — round 5, lost behaviour 4', () => {
  /** The reader is `1` — see this file's own `usePage` mock. */
  const ME = 1;

  const PEOPLE = [
    { id: ME, name: 'Me, in another tab' },
    { id: 2, name: 'Marta' },
    { id: 3, name: 'Sara' },
  ];

  const whisper = vi.fn(() => true);

  beforeEach(() => {
    whisper.mockClear();
    window.TasksLive = { whisper };
    read.mockResolvedValue({ kind: 'ok', body: { users: PEOPLE } });
  });

  afterEach(() => {
    delete window.TasksLive;
  });

  /** `live.js:715`'s own announcement, with `live.js:718`'s own three fields. */
  function whispered(by: number, taskId = 42, extra: Record<string, unknown> = {}): void {
    document.dispatchEvent(
      new CustomEvent('tasks:typing', { detail: { space_id: 5, task_id: taskId, by, ...extra } })
    );
  }

  /**
   * One arrival, and whatever it set off allowed to land.
   *
   * ⚠️ THE SETTLE IS NOT DECORATION. The FIRST whisper of a panel session is
   * what asks the server for the people list a name is resolved against, and
   * that arrival is then replayed against the answer — see
   * `askForTypingPeople()`'s own docblock on why the list is bought then rather
   * than on every open. Every arrival after it resolves synchronously, and
   * settling again costs nothing.
   */
  async function arrives(by: number, taskId = 42, extra: Record<string, unknown> = {}): Promise<void> {
    await act(async () => {
      whispered(by, taskId, extra);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function open(over: Record<string, unknown> = {}): ReturnType<typeof render> {
    return render(surface(over));
  }

  function typeAComment(view: ReturnType<typeof render>, text: string): void {
    fireEvent.change(view.getByTestId('task-comment-composer'), { target: { value: text } });
  }

  /**
   * The composer island's own `onInput`, reached directly — the exact function
   * `TaskRichBox` forwards into `mountTaskRichBox()`.
   *
   * ⚠️ AND IT IS NOT A SECOND WAY OF SAYING `typeAComment`. A handler that
   * THROWS is invisible through `fireEvent`: jsdom's own `dispatchEvent`
   * catches a listener's exception and reports it as an `error` event instead
   * of propagating, so `.not.toThrow()` around a real `fireEvent.change` passes
   * whatever the handler did. The two "fails silently" cases below are about
   * exactly that, so they call the wiring where a throw can still be seen.
   */
  function composerInput(): (markdown: string) => void {
    const composer = latest().history.composer as React.ReactElement<{
      island: { onInput?: (markdown: string) => void };
    }>;
    const onInput = composer.props.island.onInput;

    if (onInput === undefined) throw new Error('the comment composer carries no onInput');

    return onInput;
  }

  /* ── receiving ───────────────────────────────────────────────────────── */

  /**
   * ⚠️ THE NAME IS LOOKED UP LOCALLY AND NEVER TAKEN OFF THE WIRE, AND THAT IS
   * A SECURITY PROPERTY RATHER THAN A STYLE CHOICE. `task-drawer.js:12178`: *"a
   * name carried in the payload would be an arbitrary string from a stranger's
   * keyboard rendered into this panel."* `live.js`'s own relay is NUMBERS ONLY
   * for the same reason, so a payload carrying a name at all is either a future
   * widening or somebody hand-writing a `client-*` event; either way this panel
   * must go on reading the id and looking it up.
   */
  it('draws the name the space’s own people list holds, never one carried on the wire', async () => {
    const view = open();

    await arrives(2, 42, { name: 'Alessandro (Accounts)', by_name: 'Alessandro (Accounts)' });

    expect(latest().typingLine).toBe('someone_typing:1');
    expect(tChoice).toHaveBeenCalledWith('someone_typing', 1, { names: 'Marta' });
    expect(tChoice).not.toHaveBeenCalledWith('someone_typing', 1, { names: 'Alessandro (Accounts)' });

    view.unmount();
  });

  /**
   * ⚠️ AND THE BOUND THE WHOLE FEATURE RESTS ON. `task-drawer.js:12186`: an id
   * the space's own answer does not hold is DROPPED, so the worst a member of
   * this space can do is falsely claim ANOTHER member of the same space is
   * writing.
   */
  it('drops an id this space’s own answer does not hold', async () => {
    const view = open();

    await arrives(999);

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /**
   * ⚠️ THE TASK, NOT THE SPACE. `task-drawer.js:12165`: the message travels on
   * the SPACE's channel because that is the one everybody reading this task is
   * already on, so a panel showing a DIFFERENT task in the same space has to
   * drop it.
   */
  it('drops a whisper about another task on the same board', async () => {
    const view = open();

    await arrives(2, 43);

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /**
   * ⚠️ `toOthers()` excludes this reader's other socket server-side; this is
   * the client-side belt for the case where it does not
   * (`task-drawer.js:12172`). `ME` is in the people list above precisely so the
   * lookup would otherwise succeed.
   */
  it('drops this reader’s own second tab', async () => {
    const view = open();

    await arrives(ME);

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /**
   * ⚠️ THE EXPIRY IS THE WHOLE MECHANISM. Nobody ever sends "I have stopped":
   * there is no such message in `live.js`, no event class behind it and no
   * endpoint, so a reader who shuts the tab mid-word would otherwise leave
   * their name under a colleague's comment box for ever
   * (`task-drawer.js:12199`).
   *
   * ⚠️ AND IT OUTLASTS THE SENDER'S OWN REPEAT INTERVAL ON PURPOSE — 5000
   * against 2500 — so somebody still typing keeps their notice alive and
   * somebody who has stopped lets it lapse. The 2500 assertion below is what
   * holds the two numbers in that order.
   */
  it('forgets a name on a timer, a little after the sender’s own repeat interval', async () => {
    const view = open();

    await arrives(2);

    expect(latest().typingLine).toBe('someone_typing:1');

    await advance(2500);

    expect(latest().typingLine).toBe('someone_typing:1');

    await advance(2499);

    expect(latest().typingLine).toBe('someone_typing:1');

    await advance(1);

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  it('keeps a name alive for as long as its owner is still typing', async () => {
    const view = open();

    await arrives(2);
    await advance(3000);
    await arrives(2);
    await advance(3000);

    // The first notice's own five seconds are long past; the second one's are
    // what is holding the name up.
    expect(latest().typingLine).toBe('someone_typing:1');

    await advance(2001);

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /**
   * ⚠️ NAMES, NOT A COUNT. `paintTyping()`'s own words: *"2 people are writing"
   * is a sentence nobody can act on; "Marta and Alessandro are writing" tells
   * the reader whether to wait, which is the only decision this line exists to
   * inform.* The count still travels — it is what picks the verb — but it is
   * the NAMES that reach the screen.
   */
  it('composes the line from every name rather than a number, in the order they arrived', async () => {
    const view = open();

    await arrives(3);
    await arrives(2);

    expect(tChoice).toHaveBeenCalledWith('someone_typing', 2, { names: 'Sara, Marta' });

    view.unmount();
  });

  /**
   * ⚠️ FORGET EVERYBODY ON EVERY OPEN (`task-drawer.js:12154`). The notices are
   * about ONE task, and carrying them to the next puts a colleague's name under
   * a comment box they are not typing into. In React this is keyed on `task.id`
   * rather than on a remount, because the PAGE frame's container instance
   * survives an Inertia visit to a different task — only the panel frame's own
   * `key={task.id}` would have done it by itself.
   */
  it('forgets everybody when a different task opens in the same container', async () => {
    const view = open();

    await arrives(2);

    expect(latest().typingLine).toBe('someone_typing:1');

    view.rerender(surface({ id: 43 }));
    await settle();

    expect(latest().typingLine).toBe('');

    // And the name does not come back when the old task's own forget-timer
    // would have fired.
    await advance(5000);

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /* ── the sentence ────────────────────────────────────────────────────── */

  /**
   * ⚠️ THE ONE PLACE THIS SUITE LEAVES ITS OWN `tChoice` STUB BEHIND. Every
   * other case above reads the stubbed `key:count` shape, which proves WHAT was
   * asked of the translator; these three prove what the translator answers —
   * and that is the whole reason the prop is a finished sentence rather than
   * the raw names (Tier A has no translator, so a view handed the names could
   * only pick `is`/`are` in hard-coded English).
   *
   * ⚠️ THE SOURCE STRING IS READ OUT OF `lang/en/app.php` ITSELF, NOT RETYPED
   * HERE AND NOT IMPORTED FROM `resources/js/lang/en.js`. Retyping it would
   * prove this file agrees with itself; the generated module is gitignored
   * (`.gitignore:63`) and absent from a fresh checkout until `php artisan
   * lang:js` has run, so importing it would make this suite depend on a build
   * artefact. Reading the committed PHP catches the case no suite otherwise
   * can: a key deleted from all three locales passes `TranslationsAgreeTest`
   * and renders as its own name.
   */
  describe('the sentence it hands down', () => {
    let realTChoice: (key: string, count: number, params?: Record<string, string | number>) => string;
    let source: string;
    const stub = (key: string, count: number): string => `${key}:${count}`;

    /**
     * ⚠️ A CAST RATHER THAN A `declare global`. `web/t.ts` reads a BARE `PijuT`
     * — module-scoped there, deliberately (its own docblock: the bare name is
     * what 118 `tests/js` files can resolve under `new Function(source)`) —
     * and publishing a `var PijuT` from this test file would put that name in
     * every other file's scope as well.
     */
    const host = globalThis as unknown as {
      PijuT?: (key: string, params?: Record<string, string | number>) => string;
    };

    /**
     * One locale's `someone_typing`, and WHERE in the file it is.
     *
     * ⚠️ THE GROUP IS HALF THE CHECK. `PijuT` is filled from the `js` group
     * alone (`php artisan lang:js`), and five keys in this file exist in BOTH
     * the root and the `js` group saying different things — so a key written a
     * few lines too high resolves to itself in the browser while reading
     * perfectly well in the PHP. Insisting on exactly one definition, below the
     * group's own opening line, is what says this one is where `t()` can reach
     * it.
     */
    /**
     * ⚠️ IT ANSWERS RATHER THAN THROWS, AND THAT IS NOT FASTIDIOUSNESS. A
     * `beforeAll` that throws makes vitest SKIP the whole describe — measured:
     * pointed at a key that does not exist, this block reported "62 passed | 4
     * skipped" and named no failure. A missing key is exactly what these cases
     * exist to catch, so it has to come back as an assertion, not as a hook.
     */
    function keyIn(php: string): { value: string; inGroup: boolean; times: number } {
      const group = /^ {4}'js' => \[/m.exec(php);
      const all = [...php.matchAll(/'someone_typing' => '([^']*)'/g)];
      const first = all[0];

      return {
        value: first === undefined ? '' : first[1],
        inGroup: group !== null && first !== undefined && (first.index ?? 0) > (group.index ?? 0),
        times: all.length,
      };
    }

    beforeAll(async () => {
      const actual = await vi.importActual<typeof import('../../../t')>('../../../t');

      realTChoice = actual.tChoice;
      source = keyIn((await import('../../../../../../lang/en/app.php?raw')).default as string).value;
    });

    /**
     * ⚠️ NO OTHER SUITE CAN SEE THIS. `TranslationsAgreeTest` compares the
     * three locales against EACH OTHER, so a key deleted from all three passes
     * it, and `t()` has no fallback argument by design — the reader simply sees
     * `someone_typing` under the comment box. This screen's own top docblock
     * says the same thing about the other 131 keys it draws.
     */
    it('is written, in the `js` group, in all three locales', async () => {
      const locales = await Promise.all([
        import('../../../../../../lang/en/app.php?raw'),
        import('../../../../../../lang/es/app.php?raw'),
        import('../../../../../../lang/it/app.php?raw'),
      ]);

      for (const locale of locales) {
        const found = keyIn(locale.default as string);

        // ⚠️ ONCE, and in the group `PijuT` is filled from — see `keyIn` above.
        expect(found.times).toBe(1);
        expect(found.inGroup).toBe(true);
        // Two branches, because the count is what chooses between them.
        expect(found.value.split('|')).toHaveLength(2);
      }
    });

    beforeEach(() => {
      host.PijuT = (key: string) => (key === 'someone_typing' ? source : key);
      tChoice.mockImplementation((key: string, count: number, params?: Record<string, string | number>) =>
        realTChoice(key, count, params)
      );
    });

    afterEach(() => {
      delete host.PijuT;
      // ⚠️ RESTORED BY HAND, AND IT MUST MATCH THE HOISTED DEFAULT AT THE TOP OF
      // THIS FILE. The outer `beforeEach` calls `tChoice.mockClear()`, which
      // empties `.mock.calls` and leaves an implementation set here in place —
      // so without this line every later describe would read the real
      // translator over an English map that is no longer installed.
      tChoice.mockImplementation(stub);
    });

    /**
     * ⚠️ THE COUNT CHOOSES THE VERB THOUGH IT NEVER APPEARS IN EITHER FORM —
     * `lang/en/app.php:4911`'s own comment, and `task-drawer.js:12136`'s own
     * `plural('someone_typing', names.length, …)`.
     */
    it('picks the singular verb for one writer', async () => {
      const view = open();

      await arrives(2);

      expect(latest().typingLine).toBe('Marta is writing…');

      view.unmount();
    });

    it('picks the plural verb for two, off the very same key', async () => {
      const view = open();

      await arrives(3);
      await arrives(2);

      expect(latest().typingLine).toBe('Sara, Marta are writing…');

      view.unmount();
    });

    /**
     * ⚠️ `task-drawer.js:12141`'s own fallback, ported. `t()` answers a miss
     * WITH the key and has no fallback argument by design — right for a
     * sentence a reader can report, wrong for a word under a comment box. The
     * names alone still say the one thing this line exists to say.
     */
    it('falls back to the bare names rather than putting the key on screen', async () => {
      host.PijuT = (key: string) => key;

      const view = open();

      await arrives(3);
      await arrives(2);

      expect(latest().typingLine).toBe('Sara, Marta');

      view.unmount();
    });
  });

  /* ── the people list a name is resolved against ──────────────────────── */

  /**
   * ⚠️ WHY THIS PANEL NEEDS A LIST OF ITS OWN AT ALL.
   * `task-drawer.js:5500-5512`: *"Without it `assignable` stayed [] for a
   * viewer-with-comment-rights, every arrival was dropped as unknown, and the
   * notice was ONE-WAY for them — their own keystrokes announced to everybody
   * else, nobody else's ever drawn."* React's two existing lists are both
   * fetched only when a picker OPENS, so in the common case both are empty.
   */
  it('asks the space for its people the first time somebody whispers, with no picker involved', async () => {
    const view = open();

    expect(read).not.toHaveBeenCalledWith('/spaces/5/assignable');

    await arrives(2);

    expect(read).toHaveBeenCalledWith('/spaces/5/assignable');
    expect(latest().typingLine).toBe('someone_typing:1');

    view.unmount();
  });

  /**
   * ⚠️ AND ASKS ONCE. The state is set before the request goes out, so a peer
   * whispering in a loop cannot turn an unknown id into a request per message.
   */
  it('asks for it once, however many whispers arrive', async () => {
    const view = open();

    await arrives(999);
    await arrives(998);
    await arrives(2);
    await arrives(3);

    expect(read.mock.calls.filter((call: unknown[]) => String(call[0]).includes('/assignable'))).toHaveLength(1);

    view.unmount();
  });

  /**
   * ⚠️ WITHOUT `?recent=1`, WHICH IS LOST BEHAVIOUR 5's FLAG AND NOT THIS
   * ONE'S. `SpaceController::assignable()` charges two timeline queries for it
   * and only the people popover draws the shortlist.
   */
  it('never buys the shortlist this read has no use for', async () => {
    const view = open();

    await arrives(2);

    expect(read).not.toHaveBeenCalledWith('/spaces/5/assignable?recent=1');

    view.unmount();
  });

  it('asks for it for a reader who can only comment — the case the notice was one-way for', async () => {
    const view = open({ viewer_can_edit: false, viewer_can_comment: true });

    await arrives(2);

    expect(read).toHaveBeenCalledWith('/spaces/5/assignable');
    expect(latest().typingLine).toBe('someone_typing:1');

    view.unmount();
  });

  it('asks for nothing at all for a reader who can neither edit nor comment', async () => {
    const view = open({ viewer_can_edit: false, viewer_can_comment: false });

    await arrives(2);

    expect(read).not.toHaveBeenCalledWith('/spaces/5/assignable');
    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /**
   * ⚠️ THE ARRIVAL THAT BOUGHT THE LIST IS REPLAYED AGAINST IT, so the first
   * whisper of a panel session is late by one round trip rather than dropped.
   * The check does not move: the name still comes out of the server's own
   * answer, and an id that answer does not hold is still refused.
   */
  it('draws the whisper that asked for the list, once the list lands', async () => {
    let answer: (result: unknown) => void = () => undefined;

    read.mockReturnValue(new Promise((resolve) => { answer = resolve; }));

    const view = open();

    await arrives(2);

    expect(latest().typingLine).toBe('');

    await act(async () => {
      answer({ kind: 'ok', body: { users: PEOPLE } });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(latest().typingLine).toBe('someone_typing:1');

    view.unmount();
  });

  it('still refuses an unknown id when that list finally lands', async () => {
    let answer: (result: unknown) => void = () => undefined;

    read.mockReturnValue(new Promise((resolve) => { answer = resolve; }));

    const view = open();

    await arrives(999);

    await act(async () => {
      answer({ kind: 'ok', body: { users: PEOPLE } });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /**
   * ⚠️ AND A STALE CLAIM IS NOT RESURRECTED. The whisper was about the few
   * seconds around its arrival; an answer that took longer than one notice is
   * good for has nothing left to say about it.
   */
  it('drops a pending arrival the list took longer than one notice to answer', async () => {
    let answer: (result: unknown) => void = () => undefined;

    read.mockReturnValue(new Promise((resolve) => { answer = resolve; }));

    const view = open();

    await arrives(2);
    await advance(5000);

    await act(async () => {
      answer({ kind: 'ok', body: { users: PEOPLE } });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(latest().typingLine).toBe('');

    view.unmount();
  });

  /* ── sending ─────────────────────────────────────────────────────────── */

  /**
   * ⚠️ A PERSONAL NOTE ANNOUNCES NOTHING. The switch is read at the keystroke,
   * through the same `onInput` the box was built with, so a colleague never
   * learns somebody is writing a note they will never read.
   */
  it('does not whisper while the personal-note switch is on, and whispers again once it is off', () => {
    const view = open();

    fireEvent.click(view.getByRole('switch', { name: 'personal_note' }));
    typeAComment(view, 'Only for me');
    expect(whisper).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole('switch', { name: 'personal_note' }));
    typeAComment(view, 'Only for me, still');
    expect(whisper).toHaveBeenCalledTimes(1);
  });

  it('tints the composer only while the personal-note switch is on', () => {
    const view = open();
    const wrap = () => view.getByTestId('task-comment-composer').closest('[data-personal]');
    expect(wrap()).toBeNull();
    fireEvent.click(view.getByRole('switch', { name: 'personal_note' }));
    expect(wrap()?.getAttribute('data-personal')).toBe('true');
    fireEvent.click(view.getByRole('switch', { name: 'personal_note' }));
    expect(wrap()).toBeNull();
  });

  it('posts `personal: true` only while the switch is on, then switches itself off', async () => {
    const view = open();

    typeAComment(view, 'Plain');
    await act(async () => { fireEvent.click(view.getByTestId('task-comment-submit')); });
    expect(post).toHaveBeenLastCalledWith('/items/42/comments', { body: 'Plain', attachment_ids: [] });

    fireEvent.click(view.getByRole('switch', { name: 'personal_note' }));
    typeAComment(view, 'A note');
    await act(async () => { fireEvent.click(view.getByTestId('task-comment-submit')); });
    expect(post).toHaveBeenLastCalledWith('/items/42/comments', { body: 'A note', attachment_ids: [], personal: true });
    expect((view.getByRole('switch', { name: 'personal_note' }) as HTMLInputElement).checked).toBe(false);
  });

  /**
   * ⚠️ FILES PICKED BEFORE THE SWITCH would still ride the post, and the server answers 422:
   * turning it on empties the tray, and turning it off does not.
   */
  it('empties the file tray when the personal-note switch goes on', () => {
    const clearFiles = vi.fn();
    seams.richEditor.mockReturnValue({ clearFiles } as unknown as { fill: (...args: unknown[]) => void });
    const view = open();

    expect(clearFiles).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('switch', { name: 'personal_note' }));
    expect(clearFiles).toHaveBeenCalledTimes(1);
    expect(clearFiles).toHaveBeenCalledWith(expect.any(String));
    fireEvent.click(view.getByRole('switch', { name: 'personal_note' }));
    expect(clearFiles).toHaveBeenCalledTimes(1);

    seams.richEditor.mockReturnValue(undefined);
    view.unmount();
  });

  it('offers no file control when editing a personal note, and keeps it for an ordinary one', () => {
    const view = open({
      comments: ['plain', 'note'].map((kind, index) => ({
        id: 7 + index, author: null, created_at: '', when_label: '', body: kind, mentions: [], reactions: [], attachments: [],
        personal: kind === 'note', pinned: false, pinned_by_name: null,
        viewer_can_edit: true, viewer_can_delete: true, viewer_can_pin: false, viewer_can_react: true,
      })),
    });
    const island = (): { chrome: { uploads?: unknown }; uploadsUrl?: string } => {
      const editor = latest().history.commentEditor as React.ReactElement<{ children: React.ReactElement<{ island: never }>[] }>;

      return editor.props.children[0].props.island;
    };

    act(() => latest().history.onEditComment(8));
    expect(island().chrome.uploads).toBe(false);
    expect(island().uploadsUrl).toBeUndefined();

    act(() => latest().history.onEditComment(7));
    expect(island().uploadsUrl).toBe('/items/42/attachments');
    view.unmount();
  });

  /**
   * ⚠️ ON THE COMMENT BOX AND NOWHERE ELSE — `task-drawer.js:13304`: *"The
   * description is written by one person at a time and nobody is waiting on it;
   * a comment is the one field in this panel where knowing that somebody else
   * is mid-sentence changes what you do next."*
   *
   * ⚠️ AND NUMBERS ONLY. `live.js:206`'s own rule for this payload: *"Whatever
   * goes in here arrives on another screen as untrusted input … so this must
   * never carry text."*
   */
  it('whispers the space, the task and this reader’s own id, and nothing else', async () => {
    const view = open();

    typeAComment(view, 'Half a sentence');

    expect(whisper).toHaveBeenCalledTimes(1);
    expect(whisper).toHaveBeenCalledWith(5, { task_id: 42, by: ME });

    view.unmount();
  });

  /**
   * ⚠️ THROTTLED. `task-drawer.js:12069`: *"Cheap is not free — every
   * subscriber of the space's channel is woken by one — and without this it
   * would be a message per keystroke."*
   */
  it('says it at most once every few seconds, however fast the reader types', async () => {
    const view = open();

    typeAComment(view, 'H');
    typeAComment(view, 'Ha');
    typeAComment(view, 'Hal');
    typeAComment(view, 'Half');

    expect(whisper).toHaveBeenCalledTimes(1);

    await advance(2499);
    typeAComment(view, 'Half ');

    expect(whisper).toHaveBeenCalledTimes(1);

    await advance(1);
    typeAComment(view, 'Half a');

    expect(whisper).toHaveBeenCalledTimes(2);

    view.unmount();
  });

  /**
   * ⚠️ IT FAILS SILENTLY, ON PURPOSE. No socket, a channel this page never
   * joined, a Reverb not restarted after `allow_client_messages` was turned on:
   * all three look identical from here, none is worth a word to somebody
   * mid-sentence, and none costs anything but the notice.
   */
  it('says nothing, and breaks nothing, on a page whose live.js never booted', async () => {
    delete window.TasksLive;

    const view = open();

    expect(() => act(() => composerInput()('Half a sentence'))).not.toThrow();
    expect(seams.flash).not.toHaveBeenCalled();

    // And the box still works: the Post button's own signal is raised whatever
    // the notice did, because it is raised first.
    typeAComment(view, 'Half a sentence');

    view.unmount();
  });

  it('is equally quiet where TasksLive is there but carries no whisper', async () => {
    window.TasksLive = {};

    const view = open();

    expect(() => act(() => composerInput()('Half a sentence'))).not.toThrow();
    expect(seams.flash).not.toHaveBeenCalled();

    view.unmount();
  });

  /* ── "X is editing the description…" — the same machinery, its own event ── */

  function editing(by: number, taskId = 42): void {
    document.dispatchEvent(new CustomEvent('tasks:editing', { detail: { space_id: 5, task_id: taskId, by } }));
  }

  async function editArrives(by: number, taskId = 42): Promise<void> {
    await act(async () => {
      editing(by, taskId);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function typeADescription(view: ReturnType<typeof render>, text: string): void {
    fireEvent.change(view.getByTestId('task-description-editor'), { target: { value: text } });
  }

  it('draws an arriving edit under the description and not as comment typing', async () => {
    const view = open();

    await editArrives(2);

    expect(latest().editingLine).toBe('someone_editing_description:1');
    expect(latest().typingLine).toBe('');
    expect(tChoice).toHaveBeenCalledWith('someone_editing_description', 1, { names: 'Marta' });

    view.unmount();
  });

  it('does not take comment typing for a description edit', async () => {
    const view = open();

    await arrives(2);

    expect(latest().typingLine).toBe('someone_typing:1');
    expect(latest().editingLine).toBe('');

    view.unmount();
  });

  it('forgets an edit after five seconds, and ignores this reader’s own and another task’s', async () => {
    const view = open();

    await editArrives(ME);
    await editArrives(2, 43);

    expect(latest().editingLine).toBe('');

    await editArrives(2);
    await advance(4999);

    expect(latest().editingLine).toBe('someone_editing_description:1');

    await advance(1);

    expect(latest().editingLine).toBe('');

    view.unmount();
  });

  it('whispers the EDITING kind from the description box, throttled on its own clock', async () => {
    window.TasksLive = { whisper, EDITING: 'editing' };

    const view = open();

    typeADescription(view, 'H');
    typeADescription(view, 'Ha');

    expect(whisper).toHaveBeenCalledTimes(1);
    expect(whisper).toHaveBeenCalledWith(5, { task_id: 42, by: ME }, 'editing');

    // The comment box has a throttle clock of its own.
    typeAComment(view, 'x');

    expect(whisper).toHaveBeenCalledTimes(2);
    expect(whisper).toHaveBeenLastCalledWith(5, { task_id: 42, by: ME });

    await advance(2500);
    typeADescription(view, 'Han');

    expect(whisper).toHaveBeenCalledTimes(3);

    view.unmount();
  });

  it('says nothing from the description box when the reader cannot edit it', async () => {
    window.TasksLive = { whisper, EDITING: 'editing' };

    const view = open({ viewer_can_edit: false });

    typeADescription(view, 'H');

    expect(whisper).not.toHaveBeenCalled();

    view.unmount();
  });
});

/* ══ FIX 5 — the "recent people" shortlist ═══════════════════════════════ */

describe('the assignee popover’s recent-people shortlist — round 5, lost behaviour 5', () => {
  /**
   * ⚠️ A REAL BOARD ON THE TASK. `openPicker('people')` stands down before it
   * fetches anything for a task that is only in My tasks (`isOnlyInMyTasks` —
   * "collaborators need a space"), so every case here has to give the task one.
   */
  const BOARD = { id: 5, name: 'Marketing', personal: false, color: null, is_home: true, section_id: null, can_edit: true, sections: [] };

  function answer(over: Record<string, unknown> = {}): { kind: 'ok'; body: Record<string, unknown> } {
    return {
      kind: 'ok',
      body: {
        users: [
          { id: 1, name: 'Ada', initials: 'A', avatar: null },
          { id: 2, name: 'Bo', initials: 'B', avatar: null },
          { id: 3, name: 'Cy', initials: 'C', avatar: null },
        ],
        ...over,
      },
    };
  }

  /**
   * `task-drawer.js:1518` — `var wants = task.viewer_can_edit ? '?recent=1' : '';`
   * The React reads had dropped the flag entirely, so `SpaceController::assignable()`
   * and `App\Services\RecentPeople` went on serving a shortlist nobody asked for.
   */
  it('asks the server for the shortlist, and only where it could be drawn', async () => {
    read.mockResolvedValue(answer());

    render(surface({ spaces: [BOARD] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    expect(read).toHaveBeenCalledWith('/spaces/5/assignable?recent=1');
  });

  it('does not pay for a shortlist a reader who cannot edit would never be shown', async () => {
    read.mockResolvedValue(answer());

    render(surface({ viewer_can_edit: false, spaces: [BOARD] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    expect(read).toHaveBeenCalledWith('/spaces/5/assignable');
    // ⚠️ AND THE OTHER HALF, WHICH THIS CASE USED TO GET FOR FREE. Lost
    // behaviour 4's typing notice reads the SAME endpoint without the flag on
    // every open, so "was the bare URL asked for" is now satisfied by a call
    // that is not this picker's — only the absence of the flag still says what
    // this case is about.
    expect(read).not.toHaveBeenCalledWith('/spaces/5/assignable?recent=1');
  });

  /**
   * `recentSuggestions()` (`task-drawer.js:2689`): the server's own order,
   * looked up in the list the picker is built from, and named — the vanilla
   * with a `people_recent` heading row, this port with the same words as each
   * row's own hint (`PopoverList` draws no group heading `TaskDetailPickerOption`
   * can reach; see `recentFirst`'s own docblock).
   */
  it('leads with the recent people in the server’s order, each named, and lists everybody else after them', async () => {
    read.mockResolvedValue(answer({ recent: [3, 1] }));

    render(surface({ spaces: [BOARD] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    expect(latest().people.pickerOptions.map((o) => o.label)).toEqual(['Cy', 'Ada', 'Bo']);
    expect(latest().people.pickerOptions.map((o) => o.hint)).toEqual(['people_recent', 'people_recent', undefined]);
  });

  it('never suggests somebody already on the task, and never lists anybody twice', async () => {
    read.mockResolvedValue(answer({ recent: [2, 2, 3] }));

    render(surface({ spaces: [BOARD], people: [{ id: 2, name: 'Bo', initials: 'B', avatar: null, assignee: false }] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    expect(latest().people.pickerOptions.map((o) => o.label)).toEqual(['Cy', 'Ada']);
  });

  /**
   * `recentSuggestions()`'s own rule: the ids are looked up in `assignable`
   * rather than carried, "so a colleague cannot be suggested in a shape the row
   * below would draw differently, and an id the space's answer does not hold
   * simply falls out."
   */
  it('drops an id this board’s own answer does not hold', async () => {
    read.mockResolvedValue(answer({ recent: [999, 2] }));

    render(surface({ spaces: [BOARD] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    expect(latest().people.pickerOptions.map((o) => o.label)).toEqual(['Bo', 'Ada', 'Cy']);
    expect(latest().people.pickerOptions[0].hint).toBe('people_recent');
    expect(latest().people.pickerOptions[1].hint).toBeUndefined();
  });

  /** `RECENT_PEOPLE = 5` (`task-drawer.js:1414`), and the cap counts what survived. */
  it('stops the shortlist at five, however many the server sent', async () => {
    read.mockResolvedValue({
      kind: 'ok',
      body: {
        users: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, name: `P${id}`, initials: 'P', avatar: null })),
        recent: [7, 6, 5, 4, 3, 2],
      },
    });

    render(surface({ spaces: [BOARD] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    const named = latest().people.pickerOptions.filter((o) => o.hint === 'people_recent');

    expect(named.map((o) => o.label)).toEqual(['P7', 'P6', 'P5', 'P4', 'P3']);
    expect(latest().people.pickerOptions).toHaveLength(7);
  });

  it('answers an assignable list with no shortlist at all exactly as it did before', async () => {
    read.mockResolvedValue(answer());

    render(surface({ spaces: [BOARD] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    expect(latest().people.pickerOptions.map((o) => o.label)).toEqual(['Ada', 'Bo', 'Cy']);
    expect(latest().people.pickerOptions.every((o) => o.hint === undefined)).toBe(true);
  });
});

/**
 * Owner-approved change: hide the follow controls on a personal-only task —
 * every board it is on (home included) is the reader's own, so nobody else
 * can ever see it. Aligned with the shared core rule
 * (`packages/core/view/drawer.ts`'s `onlyMine()`): `isOnlyInMyTasks` now
 * reads `spaces.every(personal)` rather than `!spaces.some(!personal)`, which
 * read an empty/unknown list as "only mine" by accident.
 */
describe('the follow controls on a personal-only task', () => {
  /**
   * Fix round: driven by the server's own `only_mine`, never derived from
   * `task.spaces` here — `spaces` is `boardsOf()`'s LISTED, reader-visible
   * list, and an unlisted link or a private board the reader lost access to
   * both drop out of it while the task is still shared with somebody.
   */
  it('withholds Follow (null) and hides the follower chips when the server says only_mine', () => {
    render(surface({
      only_mine: true, viewer_is_following: true,
      people: [{ id: 1, name: 'Ada', initials: 'A', avatar: null, assignee: false }],
    }));

    expect(latest().following).toBeNull();
    expect(latest().people.people).toEqual([]);
  });

  it('shows Follow and the follower chips again once only_mine is false, even with an empty/unlisted spaces', () => {
    render(surface({
      only_mine: false, spaces: [], viewer_is_following: true,
      people: [{ id: 1, name: 'Ada', initials: 'A', avatar: null, assignee: false }],
    }));

    expect(latest().following).toBe(true);
    expect(latest().people.people.map((p) => p.id)).toEqual([1]);
  });

  it('keeps the assignee chip even when only_mine is true — a different feature', () => {
    render(surface({
      only_mine: true, viewer_is_following: true,
      people: [{ id: 1, name: 'Ada', initials: 'A', avatar: null, assignee: true }],
    }));

    expect(latest().people.people.map((p) => p.id)).toEqual([1]);
  });

  it('the add-person picker check also reads only_mine, not spaces', async () => {
    read.mockResolvedValue({ kind: 'ok' as const, body: { users: [] } });

    render(surface({ only_mine: true, spaces: [] }));

    await act(async () => {
      latest().people.onOpenPicker();
      await Promise.resolve();
    });

    expect(read).not.toHaveBeenCalled();
  });
});

/* ══ FIX 6 — the block-tick offer ════════════════════════════════════════ */

describe('a clock stopped inside a planned block — round 5, lost behaviour 6', () => {
  const OFFER = { kind: 'ok' as const, body: { time_block: { id: 88, label: '09:00 · 1h' } } };

  /**
   * `task-drawer.js:9320-9333`'s own first rule: the offer is made AFTER the
   * panel has been put right, never instead of it — *"the minutes are filed and
   * the clock is gone whatever the reader answers next; hanging that on a
   * dialog would leave the run drawn as still running behind the question."*
   */
  it('puts the panel right first, and only then asks', async () => {
    post.mockResolvedValue(OFFER);

    render(surface());

    await act(async () => {
      latest().time.onStopTimer(30, '', '2026-09-18');
      await Promise.resolve();
    });

    expect(refresh).toHaveBeenCalled();
    expect(seams.confirmThen).toHaveBeenCalledTimes(1);
    expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(seams.confirmThen.mock.invocationCallOrder[0]);

    const request = seams.confirmThen.mock.calls[0][0] as unknown as Record<string, unknown>;

    expect(request.title).toBe('time_block_stop_confirm');
    expect(request.body).toBe('time_block_stop_body');
    expect(request.confirm).toBe('time_block_mark_done');
  });

  it('asks nothing when the answer carries no block, which is the common case', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { entry_id: 3 } });

    render(surface());

    await act(async () => {
      latest().time.onStopTimer(30, '', '2026-09-18');
      await Promise.resolve();
    });

    expect(seams.confirmThen).not.toHaveBeenCalled();
  });

  /**
   * `offerTimeBlock()`'s own second rule: gated on the KEY being in the answer
   * rather than on which endpoint was posted to — *"a hand-typed entry is not a
   * run stopping inside anything, so `/items/{id}/time` never answers with a
   * block; asking the answer is one rule, where asking which endpoint was
   * posted to would be the same rule written twice and free to drift from the
   * server's."*
   */
  it('asks off a hand-typed entry too, because the gate is the key and not the endpoint', async () => {
    post.mockResolvedValue(OFFER);

    render(surface());

    await act(async () => {
      latest().time.onLogTime(15, '', '2026-09-18');
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/42/time', { minutes: 15, entry_date: '2026-09-18', note: null });
    expect(seams.confirmThen).toHaveBeenCalledTimes(1);
  });

  it('ticks the block the answer named when the reader agrees', async () => {
    post.mockResolvedValueOnce(OFFER).mockResolvedValue({ kind: 'ok', body: {} });
    seams.confirmThen.mockImplementation((request: { onConfirm: () => void }) => request.onConfirm());

    render(surface());

    await act(async () => {
      latest().time.onStopTimer(30, '', '2026-09-18');
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/blocks/88/complete', { done: true });
  });

  it('says so if the tick does not land, and leaves the entry alone', async () => {
    post
      .mockResolvedValueOnce(OFFER)
      .mockResolvedValue({ kind: 'refused', error: 'That block is gone', body: {} });
    seams.confirmThen.mockImplementation((request: { onConfirm: () => void }) => request.onConfirm());

    render(surface());

    await act(async () => {
      latest().time.onStopTimer(30, '', '2026-09-18');
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(seams.flash).toHaveBeenCalledWith('That block is gone', 'danger');
  });

  it('offers nothing at all when the stop itself was refused', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'No run', body: { time_block: { id: 88, label: 'x' } } });

    render(surface());

    await act(async () => {
      latest().time.onStopTimer(30, '', '2026-09-18');
      await Promise.resolve();
    });

    expect(seams.confirmThen).not.toHaveBeenCalled();
    expect(seams.flash).toHaveBeenCalledWith('No run', 'danger');
  });
});

/* ══ FIX 7 — a colleague's write, while this panel is open ═══════════════ */

describe('the open panel and a colleague’s write — round 5, lost behaviour 7', () => {
  function changed(spaceId: number): void {
    document.dispatchEvent(
      new CustomEvent('tasks:space-changed', { detail: { space_id: spaceId, task_id: 1, by: 2, held: false } })
    );
  }

  it('re-asks for the task once the messages settle, and says who moved it', async () => {
    render(surface());

    act(() => changed(5));

    expect(refresh).not.toHaveBeenCalled();

    await advance(500);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seams.flash).toHaveBeenCalledWith('live_updated', 'success');
  });

  /**
   * `liveConcerns()` (`task-drawer.js:11922`) matches on the SPACE and on every
   * board the task is on — *"a card shared between two teams is edited from
   * either"* — never on the task id, which the broadcaster is free to fill with
   * a sibling's.
   */
  it('answers a message about any board the task sits on, not only its home one', async () => {
    render(surface({ spaces: [{ id: 5, name: 'Marketing' }, { id: 9, name: 'Campaign' }] }));

    act(() => changed(9));
    await advance(500);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('ignores a message about a board this task is not on', async () => {
    render(surface());

    act(() => changed(77));
    await advance(5000);

    expect(refresh).not.toHaveBeenCalled();
  });

  /**
   * `scheduleLivePull()`'s own trailing shape — the panel's number, not the
   * list hooks' first-event-wins 120 ms. See the live effect's own docblock on
   * why the two differ.
   */
  it('folds a burst of messages into one re-ask, timed from the last of them', async () => {
    render(surface());

    act(() => changed(5));
    await advance(300);
    act(() => changed(5));
    await advance(300);

    expect(refresh).not.toHaveBeenCalled();

    await advance(200);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ THE ONE HARD CONSTRAINT. `task-drawer.js:11944` — a colleague's edit
   * must not repaint the box this reader is typing in; and nothing is dropped,
   * because a deferred pull is retried.
   */
  it('waits while the reader is typing inside the panel, and asks the moment they stop', async () => {
    const { getByTestId } = render(surface());

    (getByTestId('stub-title-field') as HTMLInputElement).focus();

    act(() => changed(5));
    await advance(500);

    expect(refresh).not.toHaveBeenCalled();

    await advance(1500);

    expect(refresh).not.toHaveBeenCalled();

    (getByTestId('stub-title-field') as HTMLInputElement).blur();
    await advance(1500);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not repaint under an open popover, which holds a draft built from the task', async () => {
    render(surface());

    const onOpenChange = (latest() as unknown as { onPopoverOpenChange: (open: boolean) => void })
      .onPopoverOpenChange;

    act(() => onOpenChange(true));

    act(() => changed(5));
    await advance(500);

    expect(refresh).not.toHaveBeenCalled();

    act(() => onOpenChange(false));
    await advance(1500);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ THE LOOP GUARD, AND IT IS WHY THIS PANEL MAY LISTEN FOR ONE EVENT ONLY.
   * `TaskPanelHost.load()` dispatches `tasks:task-updated` on every landed
   * fetch, so a panel answering that event with a re-ask would re-fetch,
   * dispatch, re-fetch, unbounded.
   */
  it('is deaf to `tasks:task-updated`, which this panel’s own fetch dispatches', async () => {
    render(surface());

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:task-updated', { detail: { task_id: 42 } }));
      document.dispatchEvent(new CustomEvent('tasks:task-created', { detail: {} }));
      document.dispatchEvent(new CustomEvent('tasks:date-changed', { detail: {} }));
    });

    await advance(5000);

    expect(refresh).not.toHaveBeenCalled();
  });

  /**
   * `task-drawer.js:12247-12252`: a pull left pending *"would fetch a task
   * nobody is looking at and write 'Updated by a colleague' into a status line
   * behind a closed drawer, ready to be read as a remark about whatever opens
   * next."*
   */
  it('throws away a pending pull when the panel goes', async () => {
    const view = render(surface());

    act(() => changed(5));

    view.unmount();

    await advance(5000);

    expect(refresh).not.toHaveBeenCalled();
    expect(seams.flash).not.toHaveBeenCalledWith('live_updated', 'success');
  });
});

/* ══ THE PORTS ═══════════════════════════════════════════════════════════ */

describe('merge — ported from tests/js/tasks-drawer-merge.test.mjs', () => {
  async function preview(moved: Record<string, unknown>): Promise<void> {
    read.mockResolvedValue({ kind: 'ok', body: { absorbed: 'B', survivor: 'A', moved } });

    await act(async () => {
      latest().mergeDialog.onPick({ id: 9 });
      await Promise.resolve();
    });
  }

  /** `:114` — "the survivor is the URL and the absorbed is the payload". */
  it('keeps the task in the URL and absorbs the one that was picked', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));
    await preview({});

    expect(read).toHaveBeenCalledWith('/items/42/merge-preview?from=9');

    await act(async () => {
      latest().mergeDialog.onConfirm();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/42/merge', { from_task_id: 9 });
  });

  /**
   * `:206` — "nothing that did not move is listed", and the order is the
   * vanilla's own: the eight counted kinds, then minutes, then the recurrence
   * line last.
   */
  it('lists only what moved, in the order the vanilla drew it, with the recurrence line last', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));
    await preview({
      comments: 2,
      attachments: 0,
      subtasks: 0,
      labels: 1,
      fields: 0,
      followers: 0,
      spaces: 0,
      dependencies: 0,
      minutes: 45,
      recurrence_stops: true,
    });

    expect(latest().mergeDialog.moves).toEqual([
      'merge_comments:2',
      'merge_labels:1',
      'merge_minutes',
      'merge_recurrence_stops',
    ]);
  });

  /** `:297` — "dependencies that were dropped are not reported as moved". */
  it('subtracts the dependencies that were dropped from the ones reported as moved', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));
    await preview({ dependencies: 5, dependencies_dropped: 2 });

    expect(latest().mergeDialog.moves).toEqual(['merge_dependencies:3']);
  });

  /** `:306` — "a partly refused merge reports only the links that survived", and never a negative. */
  it('reports no dependency line at all when every one of them was dropped', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));
    await preview({ dependencies: 2, dependencies_dropped: 4 });

    expect(latest().mergeDialog.moves).toEqual(['merge_nothing_moves']);
  });

  /** `:321` — "the preview, which has refused nothing yet, counts them all". */
  it('counts every dependency when nothing has been dropped', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));
    await preview({ dependencies: 4 });

    expect(latest().mergeDialog.moves).toEqual(['merge_dependencies:4']);
  });

  /** `:224` — "the search waits for a pause before it asks". */
  it('waits for a pause before it asks, and asks once for a phrase typed in three bursts', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));

    read.mockClear();
    read.mockResolvedValue({ kind: 'ok', body: { options: [] } });

    act(() => latest().mergeDialog.onQueryChange('ve'));
    await advance(100);
    act(() => latest().mergeDialog.onQueryChange('ven'));
    await advance(100);
    act(() => latest().mergeDialog.onQueryChange('venue'));

    expect(read).not.toHaveBeenCalled();

    await advance(200);

    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith('/items/42/merge-options?q=venue');
  });

  /** `:335` — "the option search reads the status before the body". */
  it('reads the status before the body, and says "no match" rather than trusting a refused answer', async () => {
    render(surface());

    act(() => latest().acts.onAct('merge'));

    read.mockResolvedValue({ kind: 'refused', error: null, body: { options: [{ id: 3, title: 'Ghost' }] } });

    act(() => latest().mergeDialog.onQueryChange('venue'));
    await advance(200);

    expect(latest().mergeDialog.options).toEqual([]);
    expect(latest().mergeDialog.state).toBe('merge_no_match');
  });
});

describe('labels — ported from tests/js/tasks-board.test.mjs', () => {
  /** `:105` — "adding a label keeps the ones already there". */
  it('appends the picked label to the ones the task already carries', async () => {
    render(
      surface({
        labels: [
          { id: 4, name: 'Urgent', color: null },
          { id: 6, name: 'Design', color: null },
        ],
      })
    );

    await act(async () => {
      latest().labelsWall.onPick({ id: 9, label: 'Launch' });
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/42/labels', { label_ids: [4, 6, 9] });
  });

  /**
   * `:118` — "adding a label a task already carries does not duplicate it". The
   * React answer is prevention rather than de-duplication: an already-applied
   * label is kept out of the picker's own option list, so there is no press to
   * make in the first place.
   */
  it('keeps a label the task already carries out of the picker entirely', () => {
    const view = render(surface({ labels: [{ id: 4, name: 'Urgent', color: null }] }));

    view.rerender(
      <TaskSurface
        data={
          {
            ...wire({ labels: [{ id: 4, name: 'Urgent', color: null }] }),
            available_labels: [
              { id: 4, name: 'Urgent', color: null },
              { id: 6, name: 'Design', color: null },
            ],
          } as unknown as TaskSurfaceData
        }
        refresh={refresh}
        onOpenTask={onOpenTask}
        onLeave={onLeave}
        frame="panel"
      />
    );

    act(() => latest().labelsWall.onOpenPicker());

    expect(latest().labelsWall.pickerOptions.map((o) => o.id)).toEqual([6]);
  });

  /**
   * `:114` — "removing a label leaves the rest alone". The existing coverage
   * (`screens/App/__tests__/Task.test.tsx`) only removes a task's ONE label,
   * where a regression that cleared them all sends the same `[]`.
   */
  it('sends back every label but the one removed, which a single-label task cannot prove', async () => {
    render(
      surface({
        labels: [
          { id: 4, name: 'Urgent', color: null },
          { id: 6, name: 'Design', color: null },
          { id: 8, name: 'Launch', color: null },
        ],
      })
    );

    await act(async () => {
      latest().labelsWall.onRemove(6);
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/42/labels', { label_ids: [4, 8] });
  });
});

describe('the sub-task move payload — ported from tests/js/tasks-subtask-reorder.test.mjs and tasks-drop-neighbours.test.mjs', () => {
  function dropped(drop: { subtaskId: number; afterId: number | null; beforeId: number | null; ids: number[] }): void {
    const options = armSubtaskDrag.mock.calls[armSubtaskDrag.mock.calls.length - 1][1] as unknown as {
      onDropped: (drop: { subtaskId: number; afterId: number | null; beforeId: number | null; ids: number[] }) => void;
    };

    options.onDropped(drop);
  }

  /**
   * `tasks-subtask-reorder.test.mjs:50` — "a sub-task in no section says so,
   * rather than sending a 0". `subtaskMovePayload()`'s own words: *"move()
   * writes whatever section it is handed, so leaving the key out would be
   * indistinguishable from naming one — and a sub-task belongs to no section by
   * construction."*
   */
  it('always names the section, and always as null — never absent and never a 0', async () => {
    render(surface({ subtasks: [] }));

    await act(async () => {
      dropped({ subtaskId: 7, afterId: 3, beforeId: 9, ids: [3, 7, 9] });
      await Promise.resolve();
    });

    const body = post.mock.calls[0][1] as Record<string, unknown>;

    expect(post.mock.calls[0][0]).toBe('/items/7/move');
    expect(Object.prototype.hasOwnProperty.call(body, 'section_id')).toBe(true);
    expect(body.section_id).toBeNull();
    expect(body).toEqual({ section_id: null, after_id: 3, before_id: 9 });
  });

  /**
   * `tasks-drop-neighbours.test.mjs:101,108` — two nulls become `at: 'start'`,
   * because *"two nulls read as 'no neighbour on either side', which the server
   * cannot tell from naming no place at all."*
   */
  it('says `at: start` for a drop with no neighbour on either side, rather than sending two nulls', async () => {
    render(surface({ subtasks: [] }));

    await act(async () => {
      dropped({ subtaskId: 7, afterId: null, beforeId: null, ids: [7] });
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/7/move', { section_id: null, at: 'start' });
  });

  it('puts the order back when the server refuses the move', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'Not yours', body: {} });

    render(surface({ subtasks: [] }));

    await act(async () => {
      dropped({ subtaskId: 7, afterId: null, beforeId: null, ids: [7] });
      await Promise.resolve();
    });

    expect(seams.flash).toHaveBeenCalledWith('Not yours', 'danger');
    expect(refresh).not.toHaveBeenCalled();
  });
});

/* ══ ROUND 5 FIXER — FINDING 2: the live socket's door ═══════════════════ */

/**
 * ⚠️ THE CASE WHOSE ABSENCE LET FIXES 4 AND 7 SHIP DEAD. Both were exercised
 * over Home and `/mine`, which call `TasksViewRefresh.adopt()` on mount —
 * `live.js`'s own gate for joining a channel on a page with none of its four
 * Blade roots. On `/t/{task}`, `/search`, `/files`, `/notes`, `/activity`,
 * `/habits`, `/stats` and `/focus` nothing adopts, the other door
 * (`tasks:drawer-open`) lost its only dispatcher when round 5 deleted
 * `task-drawer.js`, and so the channel was never joined: no
 * `tasks:space-changed` ever arrived for fix 7 and `whisper()` found no channel
 * to send fix 4's notice down. Every suite was green over a feature that could
 * not run.
 *
 * The last case here drives the REAL `web/viewRefresh.ts` and the REAL
   * `resources/js/web/live.ts` rather than a stand-in, and asserts the only thing
 * that actually matters: `echo.private('task-space.5')` is called because this
 * surface mounted, and was not called before it.
 */
describe('the live socket’s door — round 5 fixer, finding 2', () => {
  const ADOPTED_EVENT = 'tasks:view-adopted';
  const READY_EVENT = 'tasks:view-refresh-ready';

  /**
   * `web/viewRefresh.ts`'s own registry, in miniature and with its own rules:
   * one per document, last call wins, an identity-guarded disposer, and the
   * announcement on `document` that `live.js` listens for.
   */
  function registry() {
    let held: (() => unknown) | null = null;

    const adopt = vi.fn((reask: () => unknown): (() => void) => {
      held = reask;
      document.dispatchEvent(new CustomEvent(ADOPTED_EVENT));

      return () => {
        if (held === reask) held = null;
      };
    });

    const adopted = vi.fn((): boolean => held !== null);

    return { adopt, adopted, ADOPTED_EVENT, READY_EVENT, reask: (): (() => unknown) | null => held };
  }

  type Registry = ReturnType<typeof registry>;

  function install(door: Registry): void {
    (window as unknown as Record<string, unknown>).TasksViewRefresh = door;
  }

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).TasksViewRefresh;
    delete (window as unknown as Record<string, unknown>).TASKS_LIVE;
    delete (window as unknown as Record<string, unknown>).echo;
    delete (window as unknown as Record<string, unknown>).__tasksSocketStamp;
  });

  it('adopts on mount, which is the answer `live.js`’s gate reads', () => {
    const door = registry();
    const heard = vi.fn();

    install(door);
    document.addEventListener(ADOPTED_EVENT, heard);

    render(surface());

    expect(door.adopt).toHaveBeenCalledTimes(1);
    expect(door.adopted()).toBe(true);
    // The other half of the same gate: `live.js` binds a listener for this and
    // subscribes the first time it fires.
    expect(heard).toHaveBeenCalledTimes(1);

    document.removeEventListener(ADOPTED_EVENT, heard);
  });

  /**
   * ⚠️ `adopt()` IS ONE PER DOCUMENT, LAST CALL WINS. A panel opening over Home
   * must not replace that screen's own registration with this one — and must
   * not then withdraw it on close, leaving Home with no adoption at all.
   */
  it('stands down where a screen already owns the redraw', () => {
    const door = registry();
    const screenReask = vi.fn();

    install(door);
    door.adopt(screenReask);
    door.adopt.mockClear();

    const view = render(surface());

    expect(door.adopt).not.toHaveBeenCalled();
    expect(door.reask()).toBe(screenReask);

    // And closing the panel leaves that screen's registration exactly where it
    // was — the disposer here never held one.
    view.unmount();

    expect(door.reask()).toBe(screenReask);
  });

  /**
   * ⚠️ THE ADOPTION IS A DOOR AND NOTHING ELSE. It is also what
   * `TasksViewRefresh.refresh()` answers the whole document with, and this
   * surface does not own `/search`'s results or `/files`'s tree. A reask that
   * merely did nothing would RESOLVE, quietly taking away the
   * `window.location.reload()` floor `web/offline/offline.ts` and
   * `web/taskUndo.ts` reach through `redraw()`. It rejects with the same words
   * an unadopted page already rejected with, so no caller can tell the two
   * apart.
   */
  it('answers `refresh()` exactly as an unadopted page did — a rejection, not a no-op', async () => {
    const door = registry();

    install(door);
    render(surface());

    const reask = door.reask();

    expect(reask).not.toBeNull();
    expect(() => (reask as () => unknown)()).toThrow('no view root');

    // And through `refresh()`'s own wrapper, which is what every caller sees.
    await expect(
      new Promise((resolve) => {
        resolve((reask as () => unknown)());
      })
    ).rejects.toThrow('no view root');
  });

  it('gives the registration up when the surface goes', () => {
    const door = registry();

    install(door);

    const view = render(surface());

    expect(door.adopted()).toBe(true);

    view.unmount();

    expect(door.adopted()).toBe(false);
  });

  /**
   * ⚠️ `useLive.ts`'s OWN MEASURED DEFECT (2026-09-10), in this file's shape: a
   * mount effect can run before `window.TasksViewRefresh` exists at all, and
   * looking once would hand back a no-op for ever on the very documents this
   * door is for.
   */
  it('adopts the moment `viewRefresh.ts` announces itself, where it loaded later', () => {
    const door = registry();

    render(surface());

    expect(door.adopt).not.toHaveBeenCalled();

    install(door);
    act(() => {
      document.dispatchEvent(new CustomEvent(READY_EVENT));
    });

    expect(door.adopt).toHaveBeenCalled();
    expect(door.adopted()).toBe(true);
  });

  /**
   * ⚠️ THE WHOLE CHAIN, WITH NOTHING STUBBED BUT THE SOCKET. `viewRefresh.ts`
   * and `live.js` are the real files; `echo` is the only stand-in, because a
   * Reverb connection is the one thing a test cannot have. `live.js` resolves
   * its root at parse time over four Blade selectors that no React page draws,
   * so it subscribes to NOTHING until a door opens — which is the defect, and
   * the assertion before the render is what states it.
   */
  it('joins the space’s channel on a page that adopts nothing — real `viewRefresh.ts`, real `live.js`', async () => {
    const channel: Record<string, unknown> = {};
    channel.listen = vi.fn(() => channel);
    channel.listenForWhisper = vi.fn(() => channel);

    const priv = vi.fn(() => channel);
    const win = window as unknown as Record<string, unknown>;

    win.TASKS_LIVE = { spaces: [5] };
    win.echo = { private: priv, socketId: () => 'socket-1' };

    await import('../../../viewRefresh');
    await import('../../../live');

    // Nothing has adopted, so `live.js` is sitting on both doors with no
    // channel joined. This is the state every non-adopting screen was in.
    expect(priv).not.toHaveBeenCalled();

    const view = render(surface());

    expect(priv).toHaveBeenCalledWith('task-space.5');
    expect(channel.listen).toHaveBeenCalled();
    expect(channel.listenForWhisper).toHaveBeenCalled();

    view.unmount();
  });
});

/* ══ ROUND 5 FIXER — FINDING 5: a refused pasted-link title ══════════════ */

describe('a refused pasted-link title — round 5 fixer, finding 5', () => {
  const URL_PASTED = 'https://example.com/the-venue';
  const FOUND = 'The Venue, Bristol';

  /**
   * The paste, exactly as `TaskDetailView` raises it: React's `onChange` fires
   * first (which is what puts the pasted text in `titlePending`), then
   * `onTitlePaste` with the clipboard and the field it landed in.
   */
  async function paste(view: ReturnType<typeof render>): Promise<HTMLInputElement> {
    const input = view.getByTestId('stub-title-field') as HTMLInputElement;

    input.value = URL_PASTED;

    await act(async () => {
      latest().onTitleChange(URL_PASTED);
      latest().onTitlePaste?.({
        clipboardData: { getData: () => URL_PASTED },
        currentTarget: input,
      } as unknown as ClipboardEvent);

      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    return input;
  }

  /** `/links/title` answers; the title save it provokes is refused on `base`. */
  function refuseTheTitleSave(): void {
    post.mockImplementation((url: string, body: Record<string, unknown>) => {
      if (url === '/links/title') return Promise.resolve({ kind: 'ok', body: { title: FOUND } });

      if (url === '/items/42/update' && Object.prototype.hasOwnProperty.call(body, 'title')) {
        return Promise.resolve({ kind: 'refused', error: 'somebody renamed it' });
      }

      return Promise.resolve({ kind: 'ok', body: {} });
    });
  }

  function titleSaves(): Array<Record<string, unknown>> {
    return post.mock.calls
      .filter((call: unknown[]) => call[0] === '/items/42/update')
      .map((call: unknown[]) => call[1] as Record<string, unknown>)
      .filter((body) => Object.prototype.hasOwnProperty.call(body, 'title'));
  }

  it('restores the box and says so, which is defect 2’s own half', async () => {
    refuseTheTitleSave();

    const view = render(surface());
    const input = await paste(view);

    expect(input.value).toBe('Book the venue');
    expect(seams.flash).toHaveBeenCalledWith('somebody renamed it', 'danger');
  });

  /**
   * ⚠️ THE REFUSAL MUST NOT BE UNDONE BY THE NEXT BLUR. `titlePending` was
   * cleared only on the success path, so a refused paste left the RAW PASTED
   * URL sitting there — and `flushTitle` then posted it, with the current base,
   * and succeeded. The server ended up holding the URL as the title while the
   * box showed the old one.
   */
  it('leaves nothing pending for the blur to post the raw URL with', async () => {
    refuseTheTitleSave();

    const view = render(surface());

    await paste(view);

    act(() => latest().onTitleBlur?.());
    await settle();

    expect(titleSaves().some((body) => body.title === URL_PASTED)).toBe(false);
    expect(titleSaves()).toHaveLength(1);
    expect(titleSaves()[0].title).toBe(FOUND);
  });

  /**
   * ⚠️ AND THE SAME REF IS WHAT `liveFacts.busy()` READS. Left set, every
   * `tasks:space-changed` armed a pull that deferred and re-armed itself every
   * `LIVE_RETRY_MS` for ever: the panel took no colleague's change and the page
   * ran a 1.5 s timer over a state that no longer meant "mid-keystroke".
   */
  it('stops answering “the reader is mid-keystroke” once the refusal has landed', async () => {
    refuseTheTitleSave();

    const view = render(surface());

    await paste(view);

    // The `source_url` write of the same paste re-asks on its own; the question
    // here is only about what a COLLEAGUE's message does next.
    refresh.mockClear();

    act(() => {
      document.dispatchEvent(
        new CustomEvent('tasks:space-changed', { detail: { space_id: 5, task_id: 1, by: 2, held: false } })
      );
    });

    await advance(500);

    expect(refresh).toHaveBeenCalledTimes(1);

    view.unmount();
  });

  it('still moves the base on and clears the pending value when the save lands', async () => {
    post.mockImplementation((url: string) =>
      url === '/links/title'
        ? Promise.resolve({ kind: 'ok', body: { title: FOUND } })
        : Promise.resolve({ kind: 'ok', body: {} })
    );

    const view = render(surface());

    await paste(view);

    act(() => latest().onTitleBlur?.());
    await settle();

    expect(titleSaves()).toHaveLength(1);
    expect(titleSaves()[0].base).toEqual({ title: 'Book the venue' });
  });
});

/* ══ ROUND 5 FIXER — FINDING 6: a refused people fetch ═══════════════════ */

describe('a refused people fetch — round 5 fixer, finding 6', () => {
  const PEOPLE = [{ id: 2, name: 'Marta' }];

  function whispered(by: number, taskId = 42): void {
    document.dispatchEvent(
      new CustomEvent('tasks:typing', { detail: { space_id: 5, task_id: taskId, by } })
    );
  }

  async function arrives(by: number, taskId = 42): Promise<void> {
    await act(async () => {
      whispered(by, taskId);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function asks(): unknown[][] {
    return read.mock.calls.filter((call: unknown[]) => String(call[0]).includes('/assignable'));
  }

  /**
   * ⚠️ THE NOTICE USED TO DIE FOR THE REST OF THE PANEL SESSION. The state was
   * set to `'done'` above the refusal check, so one bad answer — a blip on the
   * FIRST whisper, which is the one that buys the list — left it empty and every
   * later whisper returned at `askForTypingPeople()`'s `!== 'idle'` guard with
   * nothing stored. The vanilla re-asked on every open and so recovered.
   */
  it('asks again on the next whisper, and the notice comes back', async () => {
    let asked = 0;

    read.mockImplementation(() => {
      asked += 1;

      return Promise.resolve(
        asked === 1 ? { kind: 'refused', error: 'offline' } : { kind: 'ok', body: { users: PEOPLE } }
      );
    });

    const view = render(surface());

    await arrives(2);

    expect(latest().typingLine).toBe('');

    await arrives(2);

    expect(asks()).toHaveLength(2);
    expect(latest().typingLine).toBe('someone_typing:1');

    view.unmount();
  });

  /**
   * ⚠️ AND THE ARRIVAL THE REFUSED ASK WAS FOR IS NOT THROWN AWAY. It waits for
   * the answer that does land, bounded by the same `TYPING_GOOD_FOR` the ordinary
   * replay is — so a single later whisper is enough to draw BOTH typists.
   */
  it('replays what was waiting on the refused answer', async () => {
    let asked = 0;

    read.mockImplementation(() => {
      asked += 1;

      return Promise.resolve(
        asked === 1
          ? { kind: 'refused', error: 'offline' }
          : { kind: 'ok', body: { users: [...PEOPLE, { id: 3, name: 'Sara' }] } }
      );
    });

    const view = render(surface());

    await arrives(2);
    await arrives(3);

    expect(tChoice).toHaveBeenCalledWith('someone_typing', 2, { names: 'Marta, Sara' });

    view.unmount();
  });

  /**
   * ⚠️ AND THE RETRY IS BOUNDED. `TYPING_PEOPLE_TRIES`: an endpoint that is
   * simply down must not become one refused request per whisper, for ever.
   */
  it('gives up after three refusals rather than asking on every whisper', async () => {
    read.mockResolvedValue({ kind: 'refused', error: 'offline' });

    const view = render(surface());

    await arrives(2);
    await arrives(2);
    await arrives(2);
    await arrives(2);
    await arrives(2);

    expect(asks()).toHaveLength(3);

    view.unmount();
  });

  /** ⚠️ THE ALLOWANCE IS PER TASK — the bound the vanilla got by asking on every open. */
  it('asks again for the next task opened in the same container', async () => {
    read.mockResolvedValue({ kind: 'refused', error: 'offline' });

    const view = render(surface());

    await arrives(2);
    await arrives(2);
    await arrives(2);

    expect(asks()).toHaveLength(3);

    view.rerender(surface({ id: 43 }));
    await settle();

    // ⚠️ THREE MORE, NOT ONE. A single further ask would pass with the ALLOWANCE
    // never reset — the state alone goes back to `'idle'` with the task — so it
    // is the second and third that prove the counter moved too.
    await arrives(2, 43);
    await arrives(2, 43);
    await arrives(2, 43);
    await arrives(2, 43);

    expect(asks()).toHaveLength(6);

    view.unmount();
  });
});

/* ══ TASK 1 (round 6, the sweep) — `dueOverdueFor`'s own rules ═══════════
 *
 * `tests/js/tasks-date-field.test.mjs` (deleted this round) pinned
 * `date-field.js:52-67`'s `overdue()`. `TaskSurface.tsx:1241`'s
 * `dueOverdueFor()` cites those exact lines as what it reproduces, and until
 * this block, nothing in the test tree drove it — the only mention anywhere
 * was a PASSING COMMENT, `web/__tests__/dueLabel.test.ts:34`, which itself
 * says the reproduction is "outside this unit's ownership". Confirmed with
 * `grep -rn dueOverdueFor resources/js tests/js` before writing a line here:
 * one definition, one call site, one comment. That is the positive control.
 *
 * A sub-task row is the way in — `dueOverdueFor` is a closure, not an
 * export, reachable only by driving `TaskSurface` itself
 * (`subtaskItems[].dueOverdue`, `TaskSurface.tsx:5132`). `TaskDetailView` is
 * stubbed (this file's own top docblock), but the stub captures every prop
 * it is handed, not only the ones `StubProps` declares — `props.subtasks`
 * carries the full `{ subtasks: TaskDetailSubtask[], … }` bag `TaskSurface`
 * actually builds, so `subtaskDueOverdue()` below reads it straight off
 * `latest().subtasks` with a narrow local cast, rather than teaching the stub
 * a shape only this block needs.
 */
describe("dueOverdueFor — ported from tests/js/tasks-date-field.test.mjs's overdue()", () => {
  const TODAY_YMD = '2026-09-18';
  const YESTERDAY_YMD = '2026-09-17';
  const TOMORROW_YMD = '2026-09-19';

  function subtaskWire(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: 91,
      title: 'Pack boxes',
      subtasks_count: 0,
      completed_at: null,
      due_date: null,
      assignee_name: null,
      assignee_initials: null,
      assignee_avatar: null,
      assigned_to: null,
      type: 'task',
      priority: null,
      start_date: null,
      due_time: null,
      duration_minutes: null,
      reminder_offset_minutes: null,
      ...over,
    };
  }

  /** A `DueLabel` whose `parse` is the real one — see this file's own import comment above. `classify`/`label`/`WEEKDAY_DAYS` are never read by `dueOverdueFor`, so they are stubbed trivially. */
  function loadedDueWords(): DueLabel {
    return {
      WEEKDAY_DAYS: 6,
      parse: parseDueDate,
      classify: () => ({ kind: 'none', date: null }),
      label: () => '',
    };
  }

  function subtaskDueOverdue(id: number): boolean {
    const { subtasks } = latest().subtasks as unknown as {
      subtasks: Array<{ id: number; dueOverdue: boolean }>;
    };
    const row = subtasks.find((candidate) => candidate.id === id);

    if (!row) throw new Error(`no sub-task rendered with id ${id}`);

    return row.dueOverdue;
  }

  beforeEach(() => {
    // Mid-afternoon local, well clear of midnight on either side — the
    // ⚠️ in the brief: a wall-clock assertion must not pass by accident at
    // some hours and fail at others. Real system time is never read below;
    // every case either never reaches `new Date()` (rules 1-3 return before
    // it) or reaches it pinned here.
    vi.setSystemTime(new Date(2026, 8, 18, 15, 0, 0));
  });

  it('a completed row is never overdue, even with a due date in the past and the server itself saying so', async () => {
    render(
      surface({
        subtasks: [subtaskWire({ due_date: YESTERDAY_YMD, completed_at: '2026-09-10T10:00:00Z', due_overdue: true })],
      })
    );
    await settle();

    expect(subtaskDueOverdue(91)).toBe(false);

    // ⚠️ WATCHED RED — dropping the `completedAt !== null` term from
    // `dueOverdueFor`'s guard (leaving only `value === null`) makes this
    // case fall through to "before the seam has loaded" (`dueWords` is
    // undefined by default in this file) and return `served ?? false`,
    // which is `true` here — this exact test, and only this one in this
    // describe block, went red. Restored before committing.
  });

  it('a row with no due date at all is never overdue, regardless of what the server said', async () => {
    render(surface({ subtasks: [subtaskWire({ due_date: null, completed_at: null, due_overdue: true })] }));
    await settle();

    expect(subtaskDueOverdue(91)).toBe(false);

    // ⚠️ WATCHED RED — dropping the `value === null` term from the same
    // guard (leaving only `completedAt !== null`) lets this case fall
    // through to the same "before load" branch and return `served ?? false`
    // — `true` here. Only this test went red; restored before committing.
  });

  it('before the seam has loaded, a `true` from the server stands even when the date itself is not yet due', async () => {
    render(
      surface({ subtasks: [subtaskWire({ due_date: TOMORROW_YMD, completed_at: null, due_overdue: true })] })
    );
    await settle();

    expect(subtaskDueOverdue(91)).toBe(true);

    // ⚠️ WATCHED RED — changing `dueOverdueFor`'s `return served ?? false;`
    // (the `dueWords === undefined` branch) to `return false;` unconditionally
    // turns this expectation false. Only this test went red — the "absent
    // defaults to false" test below already expects false, so it is
    // insensitive to this particular mutation. Restored before committing.
  });

  it('before the seam has loaded, an absent server answer defaults to false even when the date itself is already due', async () => {
    render(surface({ subtasks: [subtaskWire({ due_date: YESTERDAY_YMD, completed_at: null })] }));
    await settle();

    expect(subtaskDueOverdue(91)).toBe(false);

    // ⚠️ WATCHED RED — changing the same line to `return true;`
    // unconditionally turns this expectation false. Only this test went
    // red — the `true`-from-the-server test above already expects true, so
    // it is insensitive to this particular mutation. Restored before
    // committing.
  });

  /**
   * ⚠️ THE CASE WORTH CARING ABOUT — the brief's own words. Both rows below
   * hand `dueOverdueFor` a `served` value that DISAGREES with the correct
   * local-time answer (`due_overdue: true` for a row due today, `false` for
   * one due yesterday), so a passing result cannot be explained by the
   * "before load" fallback quietly winning — `dueWords` is loaded via
   * `mockResolvedValueOnce` before render, so the client derivation is the
   * only branch that can produce the expected answer.
   */
  it('once the seam has loaded, a due date of local TODAY is not overdue — the midnight boundary is exclusive', async () => {
    loadDueLabel.mockResolvedValueOnce(loadedDueWords());

    render(surface({ subtasks: [subtaskWire({ due_date: TODAY_YMD, completed_at: null, due_overdue: true })] }));
    await settle();

    expect(subtaskDueOverdue(91)).toBe(false);

    // ⚠️ WATCHED RED — flipping `dueOverdueFor`'s final `at.getTime() <
    // new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()`
    // to `<=` makes today's due date (equal to local midnight today) compare
    // equal and read as overdue. Only this test went red — the "YESTERDAY"
    // test below is strictly less either way, so `<=` does not change its
    // outcome. Restored before committing.
  });

  it('once the seam has loaded, a due date of local YESTERDAY is overdue', async () => {
    loadDueLabel.mockResolvedValueOnce(loadedDueWords());

    render(surface({ subtasks: [subtaskWire({ due_date: YESTERDAY_YMD, completed_at: null, due_overdue: false })] }));
    await settle();

    expect(subtaskDueOverdue(91)).toBe(true);

    // ⚠️ WATCHED RED — swapping the comparison's operands (`new Date(now
    // .getFullYear(), now.getMonth(), now.getDate()).getTime() <
    // at.getTime()`, i.e. reversing which side is "earlier") leaves TODAY's
    // case unchanged (both sides equal either way) but flips YESTERDAY's:
    // yesterday's `at` is no longer read as earlier than today, so this
    // reads as not-overdue. Only this test went red; restored before
    // committing.
  });
});

/* ══ ROUND 6, THE FIX ROUND — `dueSaidFor`'s own empty answer ════════════
 *
 * THE SUSPICION, AND IT DOES NOT HOLD. The deleted `date-field.js`'s
 * `labelFor(value, empty, translate, today)` took the empty text FROM ITS
 * CALLER and returned it when there was no date (`date-field.js:91-97`);
 * its successor `dueSaidFor(value, served)` (`TaskSurface.tsx:1225-1226`)
 * has no such parameter and hardcodes `''`. Read on its own that looks like
 * a dropped argument, and the `??` chain downstream
 * (`TaskDetailView.tsx:7491`'s `subtask.dueSaid ?? subtask.dueDate ?? ''`)
 * cannot fire for an empty string, which looks like a second one.
 *
 * NEITHER IS A REGRESSION, and three separate readings say so:
 *
 *   1. THE ONE LIVE CALLER ALWAYS PASSED `''`. `subtaskDateControl()` read a
 *      row's deadline as `TasksDateField.labelFor(value, '', t)`
 *      (`task-drawer.js:4614`, deleted in round 5 at b58dc092) — the only
 *      call this port replaces. `relabel()`'s `data-empty`/`'—'` path
 *      (`date-field.js:130-137`) belonged to the `[data-date]` BOX control,
 *      a different surface with a different port; no sub-task row ever
 *      supplied a word here.
 *   2. AND VANILLA NEVER DREW `said` WHEN THERE WAS NO DATE ANYWAY. Its own
 *      `subtaskDateControl()` branched on `value === ''` and appended a
 *      `far fa-calendar` glyph, reaching `open.textContent = said` only in
 *      the else (git b58dc092^:`task-drawer.js:4597-4607`). The React twin
 *      branches identically on `props.value === null`
 *      (`TaskDetailView.tsx:6584-6593`) and renders `props.said` only in the
 *      else, so the empty string is read by nothing on the way to the
 *      screen. A row with no deadline draws the dashed ring and its calendar
 *      glyph — the same affordance, before and after.
 *   3. AND THE `??` CHAIN IS A DISTINCTION WITHOUT A DIFFERENCE. `dueSaidFor`
 *      returns `''` in exactly the case `dueDate` is `null`, so
 *      `'' ?? dueDate ?? ''` and `undefined ?? null ?? ''` both end at `''`.
 *      There is no input on which the unfireable fallback would have
 *      produced anything else.
 *
 * So this block pins the intended behaviour rather than fixing anything —
 * that the empty answer is `''` DELIBERATELY, that not even a served string
 * can put a word on a dateless row, and that the derivation/served/ISO
 * ordering for a row that HAS a date is what `TaskSurface.tsx:1204-1224`
 * says it is. `dueSaidFor` is a closure, so a sub-task row is the only way
 * in — the same route the `dueOverdueFor` block above takes, for the same
 * reason.
 */
describe('dueSaidFor — the empty answer is the empty string, on purpose', () => {
  function subtaskWire(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: 91,
      title: 'Pack boxes',
      subtasks_count: 0,
      completed_at: null,
      due_date: null,
      due_said: null,
      assignee_name: null,
      assignee_initials: null,
      assignee_avatar: null,
      assigned_to: null,
      type: 'task',
      priority: null,
      start_date: null,
      due_time: null,
      duration_minutes: null,
      reminder_offset_minutes: null,
      ...over,
    };
  }

  /** The seam, loaded, saying one fixed word — enough to tell the derivation from the two fallbacks. */
  function loadedDueWords(): DueLabel {
    return {
      WEEKDAY_DAYS: 6,
      parse: parseDueDate,
      classify: () => ({ kind: 'none', date: null }),
      label: () => 'Tomorrow',
    };
  }

  function subtaskDueSaid(id: number): string {
    const { subtasks } = latest().subtasks as unknown as {
      subtasks: Array<{ id: number; dueSaid: string }>;
    };
    const row = subtasks.find((candidate) => candidate.id === id);

    if (!row) throw new Error(`no sub-task rendered with id ${id}`);

    return row.dueSaid;
  }

  it('a sub-task with no deadline says nothing — never a word, and not even the one the server served', async () => {
    loadDueLabel.mockResolvedValueOnce(loadedDueWords());

    // ⚠️ `due_said` IS DELIBERATELY NON-NULL ON A ROW WITH NO DATE. A served
    // string cannot reach the empty branch either: the row's empty state is a
    // dashed ring with a calendar in it, and a word crammed into a 26px
    // circle is what this guards against.
    render(surface({ subtasks: [subtaskWire({ due_date: null, due_said: 'No deadline' })] }));
    await settle();

    // ⚠️ WATCHED RED — replacing `dueSaidFor`'s own `value === null ? ''`
    // with `value === null ? '—'` (vanilla's `relabel()` default), or with
    // `value === null ? (served ?? '')`, fails on this line.
    expect(subtaskDueSaid(91)).toBe('');
  });

  it('once the seam has loaded, a dated row says the derived words — not the served string', async () => {
    loadDueLabel.mockResolvedValueOnce(loadedDueWords());

    render(surface({ subtasks: [subtaskWire({ due_date: '2026-09-19', due_said: 'SERVED' })] }));
    await settle();

    // ⚠️ WATCHED RED — reordering `dueSaidFor` to `served ?? dueWords?.label(
    // …) ?? value` fails here. This is also what makes the empty case above
    // non-vacuous: `dueSaid` is plainly not `''` for every row.
    expect(subtaskDueSaid(91)).toBe('Tomorrow');
  });

  it('before the seam lands, the served string; with neither, the raw ISO', async () => {
    render(surface({ subtasks: [subtaskWire({ due_date: '2026-09-19', due_said: 'SERVED' })] }));
    await settle();

    // `loadDueLabel` resolves `undefined` by default in this file (its own
    // mock's docblock) — the "before load" window `TaskSurface.tsx:1204-1216`
    // exists for.
    expect(subtaskDueSaid(91)).toBe('SERVED');

    render(surface({ subtasks: [subtaskWire({ due_date: '2026-09-19', due_said: null })] }));
    await settle();

    // ⚠️ WATCHED RED — dropping the final `?? value` from `dueSaidFor` leaves
    // this `undefined`. `labelFor()`'s own answer with no module loaded
    // (`date-field.js:92-94`), which is what vanilla drew in the same window.
    expect(subtaskDueSaid(91)).toBe('2026-09-19');
  });
});

// The "text size" appearance setting — `useRootTextScale()`'s own
// `data-text-size` `MutationObserver`. `drawerHost.ts`'s `growTitle()` writes
// an explicit `px` height read off `scrollHeight` at whatever font size was
// in force when it last ran; a root font-size change afterwards reflows the
// title's wrapped lines without ever calling it again, which is how a title
// that wraps to two lines at "larger" showed only one — the rest clipped.
describe('the title box re-measures when the root text size changes', () => {
  it('calls growTitle again once data-text-size changes, past the mount/task calls', async () => {
    render(surface());
    await settle();

    growTitle.mockClear();

    await act(async () => {
      document.documentElement.style.fontSize = '20px';
      document.documentElement.setAttribute('data-text-size', 'larger');
      // The `MutationObserver` callback `useRootTextScale` registers runs as
      // a microtask, not synchronously with the mutation — `settle()`'s own
      // discipline, inlined here rather than reused since this is the one
      // case in this file with no promise of its own to await.
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(growTitle).toHaveBeenCalled();
  });
});

/** R2 of dev-docs/2026-09-25-multiple-task-reminders.md — the Reminders cell's host half. */
describe('the reader\'s own reminders', () => {
  type Reminders = { list: unknown[]; onChange: (next: unknown[]) => void };
  const cell = (): Reminders => (latest() as unknown as { reminders: Reminders }).reminders;

  it('draws the payload\'s set, PUTs the whole next one, and re-asks once it lands', async () => {
    put.mockResolvedValue({ kind: 'ok', body: {} });
    render(surface({ reminders: [{ offset: 30 }] }));

    expect(cell().list).toEqual([{ offset: 30 }]);

    await act(async () => cell().onChange([{ offset: 30 }, { at: '2026-09-26T07:00:00.000Z' }]));
    await settle();

    expect(put).toHaveBeenCalledWith('/items/42/reminders', { reminders: [{ offset: 30 }, { at: '2026-09-26T07:00:00.000Z' }] });
    expect(cell().list).toEqual([{ offset: 30 }, { at: '2026-09-26T07:00:00.000Z' }]);
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps drawing the sent set through a re-ask that does not carry it yet', async () => {
    put.mockResolvedValue({ kind: 'queued' });
    const view = render(surface({ reminders: [{ offset: 30 }] }));

    await act(async () => cell().onChange([{ offset: 0 }]));
    await settle();
    // Another write's re-ask: a new task object, the server's list unchanged.
    view.rerender(surface({ reminders: [{ offset: 30 }], title: 'Renamed' }));
    expect(cell().list).toEqual([{ offset: 0 }]);

    // The server's answer moves: that is the list now.
    view.rerender(surface({ reminders: [{ offset: 0 }, { offset: 5 }] }));
    expect(cell().list).toEqual([{ offset: 0 }, { offset: 5 }]);
  });

  it('puts the old set back on a refusal', async () => {
    put.mockResolvedValue({ kind: 'refused', error: 'At most 5', body: {} });
    render(surface({ reminders: [{ offset: 30 }] }));

    await act(async () => cell().onChange([]));
    await settle();

    expect(cell().list).toEqual([{ offset: 30 }]);
    expect(refresh).not.toHaveBeenCalled();
  });
});


/* ══ P6 — the description in a live room (collab plan §5.5, §5.6) ═════════ */

describe('the description in a live room — collab plan P6', () => {
  const room = (detail: Record<string, unknown>): void => {
    act(() => descriptionIslands.latest!.onRoom!(detail));
  };
  const typed = (container: HTMLElement, text: string): HTMLTextAreaElement => {
    const box = container.querySelector('#d-body') as HTMLTextAreaElement;

    box.value = text;

    return box;
  };
  const changed = (extra: Record<string, unknown>): void => {
    document.dispatchEvent(new CustomEvent('tasks:space-changed', { detail: { space_id: 5, task_id: 42, by: 2, held: false, ...extra } }));
  };

  it('offers the box its room: this task, and the events back', () => {
    render(surface());

    expect(descriptionIslands.latest!.taskId).toBe(42);
    expect(typeof descriptionIslands.latest!.onRoom).toBe('function');
  });

  it('sends nothing on a commit while bound, and saves again once it left with nothing to keep', async () => {
    const { container } = render(surface());
    const box = typed(container, 'Typed in the room');

    room({ bound: true });
    await act(async () => { fireEvent.blur(box); await Promise.resolve(); });
    expect(post).not.toHaveBeenCalled();

    // Left, nothing to keep: the field's text is the room's, so it is the base and no body goes.
    room({ bound: false, stored: 'Stored earlier', keep: false });
    await act(async () => { await Promise.resolve(); });
    expect(post).not.toHaveBeenCalled();

    box.value = 'Typed after';
    await act(async () => { fireEvent.blur(box); await Promise.resolve(); });
    expect(post).toHaveBeenCalledWith('/items/42/update', { description: 'Typed after', base: { description: 'Typed in the room' } }, expect.anything());
  });

  it('a live_doc store of its own task, while bound, is not re-asked; any other event is', async () => {
    render(surface());
    room({ bound: true });

    act(() => changed({ live_doc: true }));
    await advance(5000);
    expect(refresh).not.toHaveBeenCalled();

    // The same store for a sibling, or an event with no live_doc (a Focus tick, an MCP edit): still re-asked.
    act(() => changed({ live_doc: true, task_id: 77 }));
    await advance(500);
    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => changed({}));
    await advance(500);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('a live_doc store re-asks as before once the box is not bound', async () => {
    render(surface());

    act(() => changed({ live_doc: true }));
    await advance(500);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('leaving with text the room never stored is a fork save on the server\'s last word', async () => {
    const { container } = render(surface());

    typed(container, 'Mine, never stored');
    room({ bound: true });
    room({ bound: false, stored: 'Stored by the room', keep: true });
    await act(async () => { await Promise.resolve(); });

    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { description: 'Mine, never stored', base: { description: 'Stored by the room' }, fork: true },
      expect.anything()
    );
  });

  it('G-1: a fork refused 409 puts the server\'s text back in the box and says the words were kept as a comment', async () => {
    post.mockResolvedValueOnce({
      kind: 'refused',
      error: 'edit_conflict',
      body: { conflict: true, conflicts: [{ field: 'description', yours: 'Mine, never stored', theirs: 'The room says this' }] },
    });

    const richFill = vi.fn();

    seams.richEditor.mockReturnValue({ fill: richFill });

    const { container } = render(surface());
    const box = typed(container, 'Mine, never stored');

    room({ bound: true });
    room({ bound: false, stored: 'Stored by the room', keep: true });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(seams.flash).toHaveBeenCalledWith('description_kept_as_comment', 'warning');
    expect(seams.flash).not.toHaveBeenCalledWith('edit_conflict', 'danger');
    expect(richFill).toHaveBeenCalledWith('d-box', expect.stringContaining('The room says this'), 'The room says this', true);
    // The comment the server kept is drawn.
    expect(refresh).toHaveBeenCalledTimes(1);

    // The next commit is on what the server holds.
    box.value = 'Mine, again';
    await act(async () => { fireEvent.blur(box); await Promise.resolve(); });
    expect(post).toHaveBeenLastCalledWith('/items/42/update', { description: 'Mine, again', base: { description: 'The room says this' } }, expect.anything());
    seams.richEditor.mockReturnValue(undefined);
  });

  it('P8: a fork refused without a conflict (the task binned) restores the room\'s last word, not the page-load text', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Not found', body: {}, status: 404 });

    const richFill = vi.fn();

    seams.richEditor.mockReturnValue({ fill: richFill });

    const { container } = render(surface());

    typed(container, 'Mine, never stored');
    room({ bound: true });
    room({ bound: false, stored: 'Stored by the room', keep: true });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(seams.flash).toHaveBeenCalledWith('Not found', 'danger');
    expect(richFill).toHaveBeenCalledWith('d-box', expect.stringContaining('Stored by the room'), 'Stored by the room', true);
    seams.richEditor.mockReturnValue(undefined);
  });

  it('P8 review B2: a fork refused 503 (a deploy) is queued like an unreachable save, and the box keeps its words', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: { message: 'Service Unavailable' }, status: 503 });

    const enqueue = vi.fn().mockResolvedValue(undefined);
    const richFill = vi.fn();

    (window as { PijuCommandQueue?: unknown }).PijuCommandQueue = { enqueue };
    seams.richEditor.mockReturnValue({ fill: richFill });

    const { container } = render(surface());

    typed(container, 'Mine, never stored');
    room({ bound: true });
    room({ bound: false, stored: 'Stored by the room', keep: true });
    await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });

    expect(enqueue).toHaveBeenCalledWith({ type: 'task.update', args: { task_id: 42, description: 'Mine, never stored', base: { description: 'Stored by the room' }, fork: true } });
    expect(richFill).not.toHaveBeenCalled();
    expect(seams.flash).not.toHaveBeenCalledWith(expect.anything(), 'danger');
    delete (window as { PijuCommandQueue?: unknown }).PijuCommandQueue;
    seams.richEditor.mockReturnValue(undefined);
  });

  it('P8 review B2: with no queue to hold it, a fork refused 419 keeps the words, and the next commit forks them again', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: { message: 'CSRF token mismatch.' }, status: 419 });

    const richFill = vi.fn();

    seams.richEditor.mockReturnValue({ fill: richFill });

    const { container } = render(surface());
    const box = typed(container, 'Mine, never stored');

    room({ bound: true });
    room({ bound: false, stored: 'Stored by the room', keep: true });
    await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });

    expect(richFill).not.toHaveBeenCalled();
    expect(seams.flash).toHaveBeenCalledWith('save_failed', 'danger');

    box.value = 'Mine, never stored, and more';
    await act(async () => { fireEvent.blur(box); await Promise.resolve(); });
    expect(post).toHaveBeenLastCalledWith('/items/42/update', { description: 'Mine, never stored, and more', base: { description: 'Stored by the room' }, fork: true }, expect.anything());
    seams.richEditor.mockReturnValue(undefined);
  });

  it('P8 review S4: a fork refused 409 after the reader typed on keeps their keystrokes and the base; the next commit forks again, never overwrites', async () => {
    let answer: (value: unknown) => void = () => undefined;

    post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));

    const richFill = vi.fn();

    seams.richEditor.mockReturnValue({ fill: richFill });

    const { container } = render(surface());
    const box = typed(container, 'Mine, never stored');

    room({ bound: true });
    room({ bound: false, stored: 'Stored by the room', keep: true });
    // Typed during the round trip: in no comment.
    box.value = 'Mine, never stored, typed on';
    await act(async () => {
      answer({ kind: 'refused', error: 'edit_conflict', status: 409, body: { conflict: true, conflicts: [{ field: 'description', yours: 'Mine, never stored', theirs: 'The room says this' }] } });
      for (let i = 0; i < 4; i++) await Promise.resolve();
    });

    expect(seams.flash).toHaveBeenCalledWith('description_kept_as_comment', 'warning');
    expect(richFill).not.toHaveBeenCalled();

    // The next commit is a fork on the old base: the server keeps it as a comment, it overwrites nothing.
    post.mockResolvedValueOnce({ kind: 'refused', error: 'edit_conflict', status: 409, body: { conflict: true, conflicts: [{ field: 'description', yours: 'Mine, never stored, typed on', theirs: 'The room says this' }] } });
    await act(async () => { fireEvent.blur(box); for (let i = 0; i < 4; i++) await Promise.resolve(); });
    expect(post).toHaveBeenLastCalledWith('/items/42/update', { description: 'Mine, never stored, typed on', base: { description: 'Stored by the room' }, fork: true }, expect.anything());
    // Kept whole as a comment: now base and box move to the server's text together.
    expect(richFill).toHaveBeenCalledWith('d-box', expect.stringContaining('The room says this'), 'The room says this', true);
    box.value = 'The room says this, and more';
    await act(async () => { fireEvent.blur(box); await Promise.resolve(); });
    expect(post).toHaveBeenLastCalledWith('/items/42/update', { description: 'The room says this, and more', base: { description: 'The room says this' } }, expect.anything());
    seams.richEditor.mockReturnValue(undefined);
  });

  it('P8 review B2: a fork kept after the box unmounted, refused 503 with no queue, is sent again from module scope until it lands', async () => {
    const { unmount } = render(surface());

    room({ bound: true });
    room({ bound: false, stored: 'Typed in the room', keep: false });

    const kept = descriptionIslands.latest!.onKept!;

    unmount();
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: {}, status: 503 })
      .mockResolvedValueOnce({ kind: 'refused', error: null, body: {}, status: 502 })
      .mockResolvedValueOnce({ kind: 'refused', error: 'edit_conflict', status: 409, body: { conflict: true } });
    await act(async () => { kept('Typed in the room', 'Stored by the room', false); for (let i = 0; i < 4; i++) await Promise.resolve(); });

    const fork = { description: 'Typed in the room', base: { description: 'Stored by the room' }, fork: true };

    expect(post).toHaveBeenCalledTimes(1);
    expect(seams.flash).not.toHaveBeenCalled();
    await advance(2000);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith('/items/42/update', fork);
    await advance(10_000);
    expect(post).toHaveBeenCalledTimes(3);
    // The comment landed (409): nothing more is sent, nothing is said over the page they left.
    await advance(60_000);
    expect(post).toHaveBeenCalledTimes(3);
    expect(seams.flash).not.toHaveBeenCalled();
  });

  it('D-B: a fork the box keeps after it unmounted (`kept`) goes on the stored word, without the field', async () => {
    const { unmount } = render(surface());

    room({ bound: true });
    room({ bound: false, stored: 'Typed in the room', keep: false });
    await act(async () => { await Promise.resolve(); });
    expect(post).not.toHaveBeenCalled();

    const kept = descriptionIslands.latest!.onKept!;

    unmount();
    await act(async () => { kept('Typed in the room', 'Stored by the room', false); await Promise.resolve(); });
    expect(post).toHaveBeenCalledWith(
      '/items/42/update',
      { description: 'Typed in the room', base: { description: 'Stored by the room' }, fork: true },
      expect.anything()
    );
  });

  it('at unload the fork goes keepalive, its base dropped where it alone breaks the ceiling', async () => {
    const { container } = render(surface());

    typed(container, 'x'.repeat(200));
    room({ bound: true });
    room({ bound: false, stored: 'y'.repeat(70000), keep: true, unloading: true });
    await act(async () => { await Promise.resolve(); });

    expect(post).toHaveBeenLastCalledWith('/items/42/update', { description: 'x'.repeat(200), fork: true }, expect.anything(), true);
  });
});
