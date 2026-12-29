/**
 * `useMineSelection` — bulk selection and the bulk write for `/mine`'s list,
 * work-surfaces page 11 stage 2. Every request-body assertion below reads
 * the exact JSON `fetch` was called with — never merely that a call
 * happened — the lead's own instruction after a prior round of this
 * migration shipped 29 defects under a green suite that asserted clicks
 * instead of payloads.
 *
 * ⚠️ REAL `fetch`, REAL `post()` — `write.ts` is NOT mocked, matching
 * `useMineRowEdit.test.ts`'s own convention for the sibling Tier B hook this
 * one is built beside: stubbing `global.fetch` and reading `init.body` is
 * what proves the WIRE FORMAT, not merely that this file called a function
 * named `post`.
 *
 * ⚠️ `@inertiajs/react` AND `../../../seams` ARE MOCKED — `router.visit`
 * because nothing here should perform a real navigation, `confirmThen`/
 * `flash` because `window.TasksConfirm`/`TasksFlash` do not exist in jsdom
 * and a REAL `confirmThen` would silently never call `onConfirm` at all
 * (`seams.ts`'s own `asked === undefined` early return) — the same
 * `vi.hoisted` shape `RunHost.test.tsx`/`Teams.test.tsx`/`People.test.tsx`
 * already use for the identical pair.
 *
 * ⚠️ `window.PijuT` IS STUBBED WITH REAL `:param` INTERPOLATION, not the
 * identity function `ListHost.test.tsx` prefers — that file's own docblock
 * says why identity is right THERE ("about DATA FLOW … already covered by
 * MineSectionHead.test.tsx/MineListRow.test.tsx's own fixed vocabulary").
 * No such second suite exists for this bar yet, and the three-answer report
 * is precisely a sentence whose NUMBERS this suite has to prove flow
 * through — `bulk_partial`'s `:done`/`:missed`, `bulk_at_most`'s `:max`.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit } }));

const { flash, confirmThen } = vi.hoisted(() => ({ flash: vi.fn(), confirmThen: vi.fn() }));

vi.mock('../../../seams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../seams')>();

  return { ...actual, flash, confirmThen };
});

import {
  applyPicks,
  MAX_AT_ONCE,
  ownsPickers,
  payloadFor,
  reportOn,
  roomFor,
  useMineSelection,
  type MineSelectableRow,
  type UseMineSelectionOptions,
} from '../useMineSelection';

// ── The translator stub — real interpolation, see this file's own docblock. ──

const STRINGS: Record<string, string> = {
  bulk_actions: 'Actions on the selected tasks',
  bulk_selected: 'selected',
  bulk_select_all: 'Select all',
  bulk_select_none: 'Select none',
  bulk_done: ':count updated.',
  bulk_partial: ':done updated, :missed left alone.',
  bulk_none: 'Nothing could be changed.',
  bulk_at_most: 'Up to :max tasks can be changed at once.',
  bulk_delete_confirm: 'Delete the selected tasks?',
  bulk_delete_body: 'They go to the bin, and you can bring them back from there.',
  bulk_delete_cost: 'Their sub-tasks go with them — bar any that are on a board of their own.',
  bulk_clear: 'Clear the selection',
  delete_go: 'Delete',
  mark_complete: 'Mark complete',
  mark_incomplete: 'Mark incomplete',
  priority: 'Priority',
  priority_low: 'Low',
  priority_medium: 'Medium',
  priority_high: 'High',
  priority_urgent: 'Urgent',
  assignee: 'Assignee',
  unassigned: 'Unassigned',
  sections: 'Sections',
  unsectioned: 'No section',
  delete: 'Delete',
  save_failed: 'Could not save',
};

function stubTranslator(): void {
  (window as unknown as { PijuT: (key: string, params?: Record<string, string | number>) => string }).PijuT = (
    key,
    params
  ) => {
    const template = STRINGS[key] ?? key;

    if (params === undefined) return template;

    return Object.keys(params).reduce((out, name) => out.split(':' + name).join(String(params[name])), template);
  };
}

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
  stubTranslator();
  visit.mockReset();
  flash.mockReset();
  confirmThen.mockReset();
  // Every delete test opts in explicitly; every other test must never reach
  // a confirmation at all, so the default answers nothing and the deleting
  // test overrides it.
  confirmThen.mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).PijuT;
});

// ── Pure helpers — window.TasksBulk's own shape, ported ─────────────────────

describe('payloadFor', () => {
  it('complete/reopen carry no extra field', () => {
    expect(payloadFor([3, 1, 2], 'complete')).toEqual({ task_ids: [3, 1, 2], action: 'complete' });
    expect(payloadFor([1], 'reopen')).toEqual({ task_ids: [1], action: 'reopen' });
  });

  it('priority carries the chosen value verbatim', () => {
    expect(payloadFor([1, 2], 'priority', 'urgent')).toEqual({ task_ids: [1, 2], action: 'priority', priority: 'urgent' });
  });

  it('assign sends a Number for a real person', () => {
    expect(payloadFor([1], 'assign', '7')).toEqual({ task_ids: [1], action: 'assign', assigned_to: 7 });
  });

  it('"none" reaches the server as an explicit null for assign — never "" or 0', () => {
    const body = payloadFor([1], 'assign', 'none');

    expect(body).toEqual({ task_ids: [1], action: 'assign', assigned_to: null });
    expect(body.assigned_to).not.toBe('');
    expect(body.assigned_to).not.toBe(0);
  });

  it('section sends a Number for a real section', () => {
    expect(payloadFor([1], 'section', '10')).toEqual({ task_ids: [1], action: 'section', section_id: 10 });
  });

  it('"none" reaches the server as an explicit null for section too', () => {
    expect(payloadFor([1], 'section', 'none')).toEqual({ task_ids: [1], action: 'section', section_id: null });
  });

  it('due: a day, or an explicit null to clear', () => {
    expect(payloadFor([1, 2], 'due', '2030-05-01')).toEqual({ task_ids: [1, 2], action: 'due', due_date: '2030-05-01' });
    expect(payloadFor([1], 'due', null)).toEqual({ task_ids: [1], action: 'due', due_date: null });
  });

  it('ids are coerced to Number even when handed as strings', () => {
    expect(payloadFor(['4' as unknown as number, 5], 'complete').task_ids).toEqual([4, 5]);
  });
});

describe('ownsPickers', () => {
  it('false on an empty selection', () => {
    expect(ownsPickers([], 3)).toBe(false);
  });

  it('true when every ticked row is on the page board', () => {
    expect(ownsPickers([3, 3, 3], 3)).toBe(true);
  });

  it('false the moment ONE row is from another board', () => {
    expect(ownsPickers([3, 3, 9], 3)).toBe(false);
  });

  it('compares loosely, string vs number, the same way the reference does', () => {
    expect(ownsPickers(['3', 3], 3)).toBe(true);
  });
});

describe('roomFor — TaskBulkService::MAX mirrored at 200', () => {
  it('MAX_AT_ONCE is 200', () => {
    expect(MAX_AT_ONCE).toBe(200);
  });

  it('at the boundary: a run of exactly 200 with nothing ticked elsewhere fits whole', () => {
    expect(roomFor(0, 200, 200)).toBe(200);
  });

  it('past it: a run of 201 is capped at 200', () => {
    expect(roomFor(0, 201, 200)).toBe(200);
  });

  it('with rows already ticked elsewhere: they count against the same cap', () => {
    expect(roomFor(50, 200, 200)).toBe(150);
  });

  it('never negative, even when outside alone already exceeds the cap', () => {
    expect(roomFor(250, 10, 200)).toBe(0);
  });
});

describe('applyPicks — tickUpTo, ported onto a Set', () => {
  it('ticks the whole run when it fits under the cap', () => {
    const { next, capped } = applyPicks(new Set(), [1, 2, 3], true, 200);

    expect([...next].sort()).toEqual([1, 2, 3]);
    expect(capped).toBe(false);
  });

  it('stops at the cap, first-come first-ticked, and reports capped', () => {
    const run = Array.from({ length: 5 }, (_, i) => i + 1);
    const { next, capped } = applyPicks(new Set(), run, true, 3);

    expect([...next].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(capped).toBe(true);
  });

  it('rows already ticked OUTSIDE the run count against the cap', () => {
    const outside = new Set([101, 102, 103]);
    const run = [1, 2, 3];
    const { next, capped } = applyPicks(outside, run, true, 4);

    // room = roomFor(3, 3, 4) = 1 — only the first of the run fits.
    expect([...next].sort((a, b) => a - b)).toEqual([1, 101, 102, 103]);
    expect(capped).toBe(true);
  });

  it('unticking is NEVER capped, however large the run', () => {
    const picked = new Set(Array.from({ length: 500 }, (_, i) => i + 1));
    const { next, capped } = applyPicks(picked, [...picked], false, 200);

    expect(next.size).toBe(0);
    expect(capped).toBe(false);
  });

  it('a box already ticked, forced back off by the cap, does not itself flag capped — matches tickUpTo’s own pre-mutation read', () => {
    // Every id in the run is already ticked (outside = 0), but the run is
    // longer than max: positions past room are force-unticked. `capped`
    // reads each box's PRE-call state, so an already-ticked box being
    // dropped does not, on its own, set capped — only a box that was NOT
    // already ticked and still could not be does.
    const already = new Set([1, 2, 3]);
    const { next, capped } = applyPicks(already, [1, 2, 3], true, 2);

    expect([...next].sort((a, b) => a - b)).toEqual([1, 2]);
    expect(capped).toBe(false);
  });
});

describe('reportOn — the three answers', () => {
  it('all done: bulk_done with the count, status success', () => {
    expect(reportOn({ done: 5, skipped: 0, refused: 0 })).toEqual({ message: '5 updated.', status: 'success' });
  });

  it('a partial batch NAMES the refusal — bulk_partial plus the reason, status warning', () => {
    const report = reportOn({ done: 3, skipped: 1, refused: 1, reason: 'That board is not yours.' });

    expect(report.status).toBe('warning');
    expect(report.message).toBe('3 updated, 2 left alone. That board is not yours.');
  });

  it('a partial batch with NO reason omits the trailing sentence', () => {
    const report = reportOn({ done: 3, skipped: 1, refused: 0 });

    expect(report.message).toBe('3 updated, 1 left alone.');
  });

  it('nothing changed, with a reason: leads with the reason, status danger', () => {
    const report = reportOn({ done: 0, skipped: 0, refused: 4, reason: 'You may not edit that board.' });

    expect(report).toEqual({ message: 'You may not edit that board.', status: 'danger' });
  });

  it('nothing changed, with NO reason: falls back to bulk_none, status danger', () => {
    const report = reportOn({ done: 0, skipped: 2, refused: 0 });

    expect(report).toEqual({ message: 'Nothing could be changed.', status: 'danger' });
  });

  it('a number alone is never the whole message — a partial tally always carries done AND missed', () => {
    const report = reportOn({ done: 7, skipped: 3, refused: 0 });

    expect(report.message).toContain('7');
    expect(report.message).toContain('3');
  });
});

// ── The hook itself ─────────────────────────────────────────────────────────

function row(id: number, spaceId = 1): MineSelectableRow {
  return { id, spaceId };
}

function baseOptions(overrides: Partial<UseMineSelectionOptions> = {}): UseMineSelectionOptions {
  return {
    rows: [row(1), row(2), row(3), row(4), row(5)],
    visibleIds: [1, 2, 3, 4, 5],
    pageSpaceId: 1,
    fetchMoreOnly: ['tasks', 'listGroups'],
    sections: [{ id: 10, name: 'Backlog' }],
    assignable: [{ id: 7, name: 'Ada' }],
    ...overrides,
  };
}

function setup(overrides: Partial<UseMineSelectionOptions> = {}) {
  return renderHook((props: UseMineSelectionOptions) => useMineSelection(props), {
    initialProps: baseOptions(overrides),
  });
}

describe('selection mode', () => {
  it('starts off, with nothing picked', () => {
    const { result } = setup();

    expect(result.current.selecting).toBe(false);
    expect(result.current.bar.count).toBe(0);
  });

  it('enterSelecting turns the mode on; the bar is meant to be shown the instant it does, with "Select all" already live', () => {
    const { result } = setup();

    act(() => result.current.enterSelecting());

    expect(result.current.selecting).toBe(true);
    expect(result.current.bar.count).toBe(0);
    expect(result.current.bar.canSelectAll).toBe(true);
  });

  it('exitSelecting clears the mode AND the ticks — a selection surviving it would name rows whose boxes are gone', () => {
    const { result } = setup();

    act(() => result.current.enterSelecting());
    act(() => result.current.pick(1));
    expect(result.current.bar.count).toBe(1);

    act(() => result.current.exitSelecting());

    expect(result.current.selecting).toBe(false);
    expect(result.current.bar.count).toBe(0);
  });

  it('the bar\'s onClear leaves the mode the same way exitSelecting does', () => {
    const { result } = setup();

    act(() => result.current.enterSelecting());
    act(() => result.current.pick(1));
    act(() => result.current.bar.onClear());

    expect(result.current.selecting).toBe(false);
    expect(result.current.bar.count).toBe(0);
  });

  it('Escape exits selection mode while it is on', () => {
    const { result } = setup();

    act(() => result.current.enterSelecting());
    act(() => result.current.pick(1));

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(result.current.selecting).toBe(false);
    expect(result.current.bar.count).toBe(0);
  });

  it('Escape does nothing while the mode is already off', () => {
    const { result } = setup();

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(result.current.selecting).toBe(false);
  });

  it('Escape is skipped when another listener already answered it (defaultPrevented) — a picker closing its own listbox must not also clear the whole selection', () => {
    const { result } = setup();

    act(() => result.current.enterSelecting());
    act(() => result.current.pick(1));

    act(() => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      event.preventDefault();
      document.dispatchEvent(event);
    });

    expect(result.current.selecting).toBe(true);
    expect(result.current.bar.count).toBe(1);
  });
});

describe('picking rows — plain click', () => {
  it('toggles a single row and moves the anchor', () => {
    const { result } = setup();

    act(() => result.current.pick(2));
    expect(result.current.picked.has(2)).toBe(true);

    act(() => result.current.pick(2));
    expect(result.current.picked.has(2)).toBe(false);
  });

  it('a plain click is NEVER capped, even past 200 already ticked — the server backstops it, matching bulk-actions.js’s own click listener, which never calls tickUpTo for a non-extending click', () => {
    const many = Array.from({ length: 200 }, (_, i) => i + 1);
    const { result } = setup({ rows: many.map((id) => row(id)), visibleIds: many });

    act(() => result.current.enterSelecting());
    act(() => result.current.bar.onToggleSelectAll());
    expect(result.current.bar.count).toBe(200);

    act(() => result.current.pick(9999));

    expect(result.current.bar.count).toBe(201);
    expect(result.current.picked.has(9999)).toBe(true);
  });
});

describe('shift-range', () => {
  it('extends from the anchor to the clicked row, taking the clicked row’s own resulting state', () => {
    const { result } = setup();

    act(() => result.current.pick(1)); // anchor = 1, picked = {1}

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      result.current.pick(4);
    });

    expect([...result.current.picked].sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
  });

  it('the anchor does NOT move on a shift-click — shift-clicking a NEARER row shrinks rather than restarts the range', () => {
    const { result } = setup();

    act(() => result.current.pick(1)); // plain click: anchor = 1

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      result.current.pick(5); // shift: range 1..5, all ticked
    });
    expect([...result.current.picked].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);

    act(() => {
      // Row 2 is already ticked from the first range, so its own resulting
      // state is "off" — applied across [1..2] only, since the anchor is
      // STILL 1. Rows 3-5 sit outside that narrower range and are untouched.
      result.current.pick(2);
    });

    expect([...result.current.picked].sort((a, b) => a - b)).toEqual([3, 4, 5]);
  });

  it('a shift-click before any plain click is treated as an ordinary single toggle — there is no anchor yet', () => {
    const { result } = setup();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      result.current.pick(3);
    });

    expect([...result.current.picked]).toEqual([3]);
  });

  it('Shift released mid-gesture reverts to plain-click behaviour', () => {
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }));
      result.current.pick(4);
    });

    // No range — just row 4 toggled on top of row 1.
    expect([...result.current.picked].sort((a, b) => a - b)).toEqual([1, 4]);
  });

  it('a window blur clears a stuck Shift — alt-tabbing away never fires its own keyup, and the next click must not extend a stale range', () => {
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      // The window loses focus WITHOUT Shift's own keyup ever firing.
      window.dispatchEvent(new Event('blur'));
      result.current.pick(4);
    });

    // No range — just row 4 toggled on top of row 1.
    expect([...result.current.picked].sort((a, b) => a - b)).toEqual([1, 4]);
  });

  it('a shift-range that overshoots the cap ticks only up to it and warns with bulk_at_most', () => {
    const many = Array.from({ length: 250 }, (_, i) => i + 1);
    const { result } = setup({ rows: many.map((id) => row(id)), visibleIds: many });

    act(() => result.current.pick(1));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      result.current.pick(250);
    });

    expect(result.current.bar.count).toBe(200);
    expect(flash).toHaveBeenCalledWith('Up to 200 tasks can be changed at once.', 'warning');
  });
});

describe('select all / none', () => {
  it('ticks every reachable row, up to the cap, and reports capped when it overshoots', () => {
    const many = Array.from({ length: 250 }, (_, i) => i + 1);
    const { result } = setup({ rows: many.map((id) => row(id)), visibleIds: many });

    act(() => result.current.bar.onToggleSelectAll());

    expect(result.current.bar.count).toBe(200);
    expect(flash).toHaveBeenCalledWith('Up to 200 tasks can be changed at once.', 'warning');
  });

  it('rows already ticked outside the reachable set count against the same cap', () => {
    const outside = [901, 902, 903];
    const many = Array.from({ length: 200 }, (_, i) => i + 1);
    const { result } = setup({ rows: [...outside, ...many].map((id) => row(id)), visibleIds: many });

    act(() => outside.forEach((id) => result.current.pick(id)));
    expect(result.current.bar.count).toBe(3);

    act(() => result.current.bar.onToggleSelectAll());

    // room = roomFor(outside=3, run=200, max=200) = 197.
    expect(result.current.bar.count).toBe(3 + 197);
  });

  it('toggles the label AND the action between select-all and select-none once everything reachable is ticked', () => {
    const { result } = setup();

    expect(result.current.bar.labels.selectAllLabel).toBe('Select all');

    act(() => result.current.bar.onToggleSelectAll());

    expect(result.current.bar.count).toBe(5);
    expect(result.current.bar.labels.selectAllLabel).toBe('Select none');

    act(() => result.current.bar.onToggleSelectAll());

    expect(result.current.bar.count).toBe(0);
    expect(result.current.bar.labels.selectAllLabel).toBe('Select all');
  });

  it('unticking via select-none is never capped, however many are ticked', () => {
    const many = Array.from({ length: 200 }, (_, i) => i + 1);
    const { result } = setup({ rows: many.map((id) => row(id)), visibleIds: many });

    act(() => result.current.bar.onToggleSelectAll());
    expect(result.current.bar.count).toBe(200);
    flash.mockClear();

    act(() => result.current.bar.onToggleSelectAll());

    expect(result.current.bar.count).toBe(0);
    expect(flash).not.toHaveBeenCalled();
  });

  it('unticks EVERY reachable row even when more than 200 are ticked — the cap only ever stops a TICK, so 201 is reached via select-all (200) plus one plain click, and select-none must still clear all 201', () => {
    const many = Array.from({ length: 200 }, (_, i) => i + 1);
    const { result } = setup({ rows: [...many, 9999].map((id) => row(id)), visibleIds: [...many, 9999] });

    act(() => result.current.bar.onToggleSelectAll());
    act(() => result.current.pick(9999));
    expect(result.current.bar.count).toBe(201);

    act(() => result.current.bar.onToggleSelectAll());

    expect(result.current.bar.count).toBe(0);
  });

  it('canSelectAll is false, and toggling is a no-op, when nothing is reachable', () => {
    const { result } = setup({ visibleIds: [] });

    expect(result.current.bar.canSelectAll).toBe(false);

    act(() => result.current.bar.onToggleSelectAll());

    expect(result.current.bar.count).toBe(0);
  });
});

describe('ownsPickers — the assignee/section pickers are shut the moment the selection spans more than one board', () => {
  it('true while every ticked row is this page’s own board', () => {
    const { result } = setup({ rows: [row(1, 4), row(2, 4)], visibleIds: [1, 2], pageSpaceId: 4 });

    act(() => result.current.pick(1));
    act(() => result.current.pick(2));

    expect(result.current.bar.ownsPickers).toBe(true);
  });

  it('false the moment one ticked row is on another board — AFTER, and on top of, the blanket "nothing picked" shut', () => {
    const { result } = setup({ rows: [row(1, 4), row(2, 9)], visibleIds: [1, 2], pageSpaceId: 4 });

    act(() => result.current.pick(1));
    expect(result.current.bar.ownsPickers).toBe(true);

    act(() => result.current.pick(2));
    expect(result.current.bar.ownsPickers).toBe(false);
  });

  it('false with nothing picked at all', () => {
    const { result } = setup();

    expect(result.current.bar.ownsPickers).toBe(false);
  });
});

describe('the acts — request bodies, and the id list travels in READING order, not tick order', () => {
  it('complete posts {task_ids, action} in visibleIds order, regardless of the order rows were ticked', async () => {
    const fetching = answering(200, { success: true, done: 2, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(4));
    act(() => result.current.pick(1)); // ticked SECOND, but reads first

    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/bulk');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ task_ids: [1, 4], action: 'complete' });
  });

  it('reopen posts action: "reopen"', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onReopen());

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetching.mock.calls[0][1].body))).toEqual({ task_ids: [1], action: 'reopen' });
  });

  it('priority posts the chosen value', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onPriority('high'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetching.mock.calls[0][1].body))).toEqual({ task_ids: [1], action: 'priority', priority: 'high' });
  });

  it('assign to a real person posts a Number', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onAssign('7'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetching.mock.calls[0][1].body))).toEqual({ task_ids: [1], action: 'assign', assigned_to: 7 });
  });

  it('assign "none" posts an explicit null, never "" or 0', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onAssign('none'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const body = JSON.parse(String(fetching.mock.calls[0][1].body)) as Record<string, unknown>;

    expect(body).toEqual({ task_ids: [1], action: 'assign', assigned_to: null });
    expect(String(fetching.mock.calls[0][1].body)).not.toContain('"assigned_to":""');
  });

  it('section to a real section posts a Number', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onSection('10'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetching.mock.calls[0][1].body))).toEqual({ task_ids: [1], action: 'section', section_id: 10 });
  });

  it('section "none" posts an explicit null', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onSection('none'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetching.mock.calls[0][1].body))).toEqual({ task_ids: [1], action: 'section', section_id: null });
  });

  it('a ticked row folded out of visibleIds still travels, appended after the reading-order ones', async () => {
    const fetching = answering(200, { success: true, done: 2, skipped: 0, refused: 0 });
    const { result, rerender } = setup({ rows: [row(1), row(2)], visibleIds: [1, 2] });

    act(() => result.current.pick(2));
    act(() => result.current.pick(1));
    // Row 2 is now folded away (no longer reachable) but stays ticked —
    // `picked()` in the reference is not filtered by visibility either.
    rerender(baseOptions({ rows: [row(1), row(2)], visibleIds: [1] }));

    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetching.mock.calls[0][1].body))).toEqual({ task_ids: [1, 2], action: 'complete' });
  });

  it('nothing is sent when nothing is picked', () => {
    const fetching = answering(200, { success: true, done: 0, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.bar.onComplete());

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('delete goes through confirmThen, never straight to the endpoint', () => {
  it('asks first, with the reference’s own title/body/cost/confirm/danger', () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onDelete());

    expect(fetching).not.toHaveBeenCalled();
    expect(confirmThen).toHaveBeenCalledTimes(1);

    const request = confirmThen.mock.calls[0][0] as {
      title: string;
      body: string;
      costs: string[];
      confirm: string;
      danger: boolean;
      icon: string;
      onConfirm: () => void;
    };

    expect(request.title).toBe('Delete the selected tasks?');
    expect(request.body).toBe('They go to the bin, and you can bring them back from there.');
    expect(request.costs).toEqual(['Their sub-tasks go with them — bar any that are on a board of their own.']);
    expect(request.confirm).toBe('Delete');
    expect(request.danger).toBe(true);
    expect(request.icon).toBe('fa-trash');
  });

  it('only posts once the reader agrees', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    confirmThen.mockImplementation((request: { onConfirm: () => void }) => request.onConfirm());
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onDelete());

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetching.mock.calls[0][1].body))).toEqual({ task_ids: [1], action: 'delete' });
  });

  it('nothing happens at all — no confirm, no post — when nothing is picked', () => {
    const fetching = answering(200, { success: true, done: 0, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.bar.onDelete());

    expect(confirmThen).not.toHaveBeenCalled();
    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('after a bulk act: the redraw, the report, and the ticks', () => {
  it('uses the partial-visit pattern — router.visit with only/preserveUrl/preserveScroll/preserveState, NEVER router.reload', async () => {
    answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));

    const [url, options] = visit.mock.calls[0] as [string, Record<string, unknown>];

    expect(url).toBe(window.location.href);
    expect(options.only).toEqual(['tasks', 'listGroups']);
    expect(options.preserveUrl).toBe(true);
    expect(options.preserveScroll).toBe(true);
    expect(options.preserveState).toBe(true);
  });

  it('asks for the whole page (no "only") when fetchMoreOnly is empty', async () => {
    answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup({ fetchMoreOnly: [] });

    act(() => result.current.pick(1));
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect((visit.mock.calls[0][1] as Record<string, unknown>).only).toBeUndefined();
  });

  it('every outcome redraws — even bulk_none, where the tally itself changed nothing', async () => {
    answering(200, { success: true, done: 0, skipped: 0, refused: 3, reason: 'You may not edit that board.' });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
  });

  it('the ticks do NOT survive the redraw, by design — only once the visit itself has settled', async () => {
    answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));

    // The visit has been asked for but has not "landed" yet — selecting the
    // partial-visit pattern's whole point is that it need not be
    // synchronous. Nothing is cleared until onFinish fires.
    expect(result.current.bar.count).toBe(1);

    const onFinish = (visit.mock.calls[0][1] as { onFinish: () => void }).onFinish;

    act(() => onFinish());

    expect(result.current.bar.count).toBe(0);
    // The MODE survives — only the ticks are lost, restoreSelecting()'s own rule.
    expect(result.current.selecting).toBe(false); // never entered in this test
  });

  it('the MODE survives a redraw when it was on — only the ticks are cleared', async () => {
    answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.enterSelecting());
    act(() => result.current.pick(1));
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    act(() => (visit.mock.calls[0][1] as { onFinish: () => void }).onFinish());

    expect(result.current.selecting).toBe(true);
    expect(result.current.bar.count).toBe(0);
  });

  it('flashes the three-answer report once the visit settles', async () => {
    answering(200, { success: true, done: 2, skipped: 1, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.pick(2));
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    act(() => (visit.mock.calls[0][1] as { onFinish: () => void }).onFinish());

    expect(flash).toHaveBeenCalledWith('2 updated, 1 left alone.', 'warning');
  });

  it('a refused REQUEST (not a tally refusal) never redraws and keeps the selection — the reader can retry', async () => {
    answering(422, { success: false, error: 'Up to 200 tasks can be changed at once.' });
    const { result } = setup();

    act(() => result.current.pick(1));
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(flash).toHaveBeenCalledWith('Up to 200 tasks can be changed at once.', 'danger'));

    expect(visit).not.toHaveBeenCalled();
    expect(result.current.bar.count).toBe(1);
  });

  it('busy shuts the bar for the length of the request and releases once it is refused', async () => {
    answering(422, { success: false, error: 'Nope.' });
    const { result } = setup();

    act(() => result.current.pick(1));
    expect(result.current.bar.busy).toBe(false);

    act(() => result.current.bar.onComplete());
    expect(result.current.bar.busy).toBe(true);

    await waitFor(() => expect(result.current.bar.busy).toBe(false));
  });

  it('a second act cannot fire while one is already in flight', async () => {
    const fetching = answering(200, { success: true, done: 1, skipped: 0, refused: 0 });
    const { result } = setup();

    act(() => result.current.pick(1));
    // Two SEPARATE acts, as two separate presses would be — `act()` flushes
    // `setBusy(true)` and re-renders between them, so the second call reads
    // the hook's own fresh `busy` closure rather than a stale one from
    // before the first press. A real second click could not even reach this
    // far: `MineBulkBar`'s own `busy` prop would already have the button's
    // `aria-disabled` set by then — this proves the hook's OWN guard, not
    // only the bar's.
    act(() => result.current.bar.onComplete());
    act(() => result.current.bar.onComplete());

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect(fetching).toHaveBeenCalledTimes(1);
  });
});

describe('the option lists the bar draws', () => {
  it('priority offers all four, in Blade’s own order, no "none" entry', () => {
    const { result } = setup();

    expect(result.current.bar.priorityOptions).toEqual([
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
      { value: 'urgent', label: 'Urgent' },
    ]);
  });

  it('assignee offers "Unassigned" (value: "none") first, then this board’s people', () => {
    const { result } = setup();

    expect(result.current.bar.assigneeOptions).toEqual([
      { value: 'none', label: 'Unassigned' },
      { value: '7', label: 'Ada' },
    ]);
  });

  it('section offers "No section" (value: "none") first, then this board’s sections', () => {
    const { result } = setup();

    expect(result.current.bar.sectionOptions).toEqual([
      { value: 'none', label: 'No section' },
      { value: '10', label: 'Backlog' },
    ]);
  });
});
