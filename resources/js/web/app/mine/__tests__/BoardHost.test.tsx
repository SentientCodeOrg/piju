/**
 * `BoardHost` — the board's own column composition (`buildMineBoardColumns`),
 * its optimistic card-plan arithmetic (`applyMineCardDrop`), the completion
 * write (`onToggleDone`), and the wiring that arms both drag engines against
 * the real `#tasks-board` node.
 *
 * ⚠️ THIS IS THE FIX ROUND'S OWN SUITE — every `describe` block below either
 * survives unchanged from the build round (the pure-function tests, whose
 * BEHAVIOUR the fix round did not change) or was rewritten because the
 * behaviour underneath it changed: `buildMineBoardColumns` now reads
 * `laneOrder` for BOTH arms (L2), `mayMoveColumns`/`menuOffersPlace` read a
 * filter/section state the build round's fixture never varied (N8/N9),
 * `onToggleDone` did not exist at all (L13), and `MineBoardDetails`/
 * `MineBoardHint` now reach the DOM through a portal rather than an inline
 * render (N12) — see this file's own `viewToolSlot()` fixture helper.
 *
 * ⚠️ `MineBoardView`/`MineBoardDetails`/`MineBoardHint` (batch F3/F4) AND
 * `useMineLanes`/`useMineCardDetails` (batch F2/F4) ARE MOCKED, DELIBERATELY,
 * at their REAL exported interfaces — the mocks capture the props `BoardHost`
 * computed so THOSE are what this suite asserts, exactly as `Mine.test.tsx`
 * mocks `ListHost` for the identical reason. Whether the SIX §0 selectors
 * `cardDrag.ts`/`columnDrag.ts` use actually match `MineBoardView`'s REAL
 * output is `cardDrag.test.tsx`/`columnDrag.test.tsx`'s own job (their
 * `describe('the real markup')` blocks), not this file's.
 *
 * ⚠️ `cardDrag.ts`/`columnDrag.ts` ARE MOCKED TOO, at their own `arm*`
 * boundary — this file is not re-testing `web/drag/engine.ts`'s own mechanics (that is
 * `cardDrag.test.tsx`/`columnDrag.test.tsx`'s job); it is asserting that
 * `BoardHost` arms the right container, with the right space id, gated on
 * the right facts (`mayMoveColumns` for columns, `mayDragCards` — NOT the
 * same boolean, N9/N10 — for cards).
 *
 * ⚠️ EVERY OTHER HOOK (`useMineSections`, `useMineTaskCreate`, `useMineLive`,
 * `useMineRowMenu`) RUNS FOR REAL — they are existing, already-tested stage-2
 * files this batch reuses unchanged, and `web/seams.ts`/`web/write.ts` are
 * never mocked for the SAME reason `useMineLanes.test.ts` does not mock
 * `columnDrag.ts` any more (C3): `onToggleDone`'s own write (L13) goes
 * through the REAL `post()`, with `global.fetch` stubbed and the REQUEST
 * BODY asserted, never a mocked function call.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { armMineCardDrag, armMineColumnDrag, boardViewSpy, boardDetailsSpy, boardHintSpy, useMineLanesSpy, useMineCardDetailsSpy, routerVisitSpy } =
  vi.hoisted(() => ({
    armMineCardDrag: vi.fn<typeof import('../cardDrag').armMineCardDrag>(async () => undefined),
    armMineColumnDrag: vi.fn<typeof import('../columnDrag').armMineColumnDrag>(async () => undefined),
    boardViewSpy: vi.fn(),
    boardDetailsSpy: vi.fn(),
    boardHintSpy: vi.fn(),
    useMineLanesSpy: vi.fn(),
    useMineCardDetailsSpy: vi.fn(),
    routerVisitSpy: vi.fn(),
  }));

// `redraw()` (`BoardHost.tsx`'s own `router.visit`, never `.reload()`) is
// exercised by the settled-write branch of the `tasks:task-completed`
// listener, below — mocked so that branch does not attempt a REAL Inertia
// visit against a jsdom document with no Inertia runtime attached.
vi.mock('@inertiajs/react', () => ({ router: { visit: routerVisitSpy } }));

const { openQuickAddSpy } = vi.hoisted(() => ({ openQuickAddSpy: vi.fn() }));
vi.mock('../../../chrome/quickAddStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../chrome/quickAddStore')>()),
  openQuickAdd: openQuickAddSpy,
}));

vi.mock('../cardDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../cardDrag')>();

  return { ...actual, armMineCardDrag };
});

vi.mock('../columnDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../columnDrag')>();

  return { ...actual, armMineColumnDrag };
});

// One stable node for the life of the module. `BoardHost` finds it via
// `document.getElementById('tasks-board')` after `MineBoardView`'s own
// (mocked) render has painted — see `BoardHost.tsx`'s own top docblock on
// why that lookup, rather than a ref-callback prop that does not exist on
// the real component, is what this file uses.
const realBoard = vi.hoisted(() => ({ current: false }));
vi.mock('@piju/ui/components/app/mine/MineBoardView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@piju/ui/components/app/mine/MineBoardView')>();
  return ({
  MineBoardView: (p: Record<string, unknown>) => {
    boardViewSpy(p);

    if (realBoard.current) return <actual.MineBoardView {...p as unknown as React.ComponentProps<typeof actual.MineBoardView>} />;
    return <div id="tasks-board" data-testid="mine-board-view-mock" />;
  },
});
});

vi.mock('@piju/ui/components/app/mine/MineBoardDetails', () => ({
  MineBoardDetails: (p: Record<string, unknown>) => {
    boardDetailsSpy(p);

    return <div data-testid="mine-board-details-mock" />;
  },
}));

vi.mock('@piju/ui/components/app/mine/MineBoardHint', () => ({
  MineBoardHint: (p: Record<string, unknown>) => {
    boardHintSpy(p);

    return <div data-testid="mine-board-hint-mock" />;
  },
}));

vi.mock('../useMineLanes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../useMineLanes')>();

  return {
    ...actual,
    useMineLanes: (options: Record<string, unknown>) => {
      useMineLanesSpy(options);

      return {
        isHidden: (hideKey: string) => (options.hiddenLanes as string[]).includes(hideKey),
        canHideAnother: true,
        onHide: vi.fn(),
        onShow: vi.fn(),
        onMoveLeft: vi.fn(),
        onMoveRight: vi.fn(),
        orderLanes: <T,>(lanes: readonly T[]): T[] => lanes.slice(),
      };
    },
  };
});

vi.mock('../useMineCardDetails', () => ({
  useMineCardDetails: (options: Record<string, unknown>) => {
    useMineCardDetailsSpy(options);

    return { wanted: () => options.cardDetails as string[], isChecked: () => false, onToggle: vi.fn(), isOn: false, everyone: null };
  },
}));

import { BoardHost, applyMineCardDrop, buildMineBoardColumns, closeOutsideColumnMenus, columnMenuShift, placeOpenColumnMenus, type MineBoardColumnData, type BoardHostProps } from '../BoardHost';
import { mineFiltersNarrow } from '../mineEmpty';
import { applyRowPlan } from '../mineRowOrder';
import { useMineFetchMore } from '../useMineFetchMore';
import type { MineBoardChrome, MineBoardProps, MineFilters, MineLane, MineSection, MineTaskRow } from '../props';
// ⚠️ UNMOCKED, DELIBERATELY — the real `MineBoardColumn`, for the ONE test
// below (R5) that proves `closeOutsideColumnMenus`'s marker vocabulary
// matches what this component actually renders, not a hand-built stand-in
// for it. This file mocks `MineBoardView` (above); it has never mocked
// `MineBoardColumn`, so importing it directly here reaches the real thing.
import { MineBoardColumn, type MineBoardColumnChrome, type MineBoardColumnShape } from '@piju/ui/components/app/mine/MineBoardColumn';
import type { MineCardVocabulary } from '@piju/ui/components/app/mine/MineCard';

function answering(status: number, body: unknown = { success: true }): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

beforeEach(() => {
  realBoard.current = false;
  // ⚠️ THE VIEW-TOOL SLOT IS PUT IN THE DOCUMENT BY HAND — N12's fix.
  // `BoardHost` no longer renders `MineBoardDetails`/`MineBoardHint`
  // inline; it portals them into `Toolbar.tsx`'s own `[data-mine-view
  // -tool-slot]` node (contract §3), the same "anchors are found, not
  // created" idiom `AppBarPage.test.tsx`/`Activity.test.tsx` already use
  // for the app bar's own portal targets. Without this node in the
  // document, `viewToolSlot` stays `null` forever and neither mock below
  // is ever called — which is itself the gate test further down proves.
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  vi.clearAllMocks();
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
});

// ─────────────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────────────

const CHROME: MineBoardChrome = {
  unsectioned: 'Unsectioned',
  addSection: 'Add section',
  addTask: 'Add task',
  sectionAddTask: 'Add',
  columnActions: 'Column actions',
  dragHint: 'Drag',
  sectionName: 'Section name',
  doneSection: 'Done column',
  moveColumn: 'Move column',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  hideLane: 'Hide',
  hideLaneLast: 'Cannot hide the last column',
  hiddenLanes: 'Hidden columns',
  details: { label: 'Board details', title: 'Card details', choices: [], everyone: null },
  hint: null,
};

function section(id: number, over: Partial<MineSection> = {}): MineSection {
  return { id, name: `Section ${id}`, ...over };
}

/** `laneOrder` matching a set of `sections`, in the shape `props.ts`'s own docblock now promises: `''` then every section id, as strings — L2's fix, the single rule both arms share. */
function laneOrderFor(sections: readonly MineSection[]): string[] {
  return ['', ...sections.map((s) => String(s.id))];
}

function row(over: Partial<MineTaskRow> & { id: number }): MineTaskRow {
  return { title: `Task ${over.id}`, spaceId: 1, ...over };
}

function lane(ids: number[], over: Partial<MineLane> = {}): MineLane {
  return { ids, total: ids.length, ...over };
}

function filters(over: Partial<MineFilters> = {}): MineFilters {
  return {
    assignee: null,
    creator: null,
    priority: null,
    kind: null,
    label: null,
    search: null,
    hideDone: false,
    pinned: false,
    held: false,
    due: null,
    created: null,
    modified: null,
    completed: null,
    space: null,
    workspace: null,
    field: null,
    fieldOp: null,
    fieldValue: null,
    fieldType: null,
    fieldIds: [],
    ...over,
  };
}

function basePage(over: Partial<MineBoardProps> = {}): MineBoardProps & { boardChrome: MineBoardChrome } {
  return {
    view: 'board',
    scope: 'all',
    sort: { key: 'manual', direction: 'asc', sorts: [] },
    filters: filters(),
    sortOptions: ['manual'],
    grouping: { key: 'section' },
    groupOptions: ['section'],
    sortQuery: [],

    savedViews: [],
    savedViewCurrent: null,
    savedViewState: '',
    bareUrlClaimed: false,

    workspaceColumn: false,
    workspaces: [],
    workspaceLens: null,

    rememberState: null,
    rememberSpaceId: 1,
    liveSpaceIds: [1],

    canEdit: true,
    editableSpaceIds: [1],
    bodyClass: 'tasks-page',

    labels: [],
    mineLabels: [],
    spaces: [{ id: 1, name: 'My tasks', tenant_id: 1, personal: true }],
    space: { id: 1, name: 'My tasks' },

    readerNow: '2026-09-10T09:00:00+00:00',

    cursor: null,
    hasMore: false,
    truncated: false,
    ceiling: 100,
    displayCap: 900,
    total: 0,
    fetchMoreOnly: [],
    ownSummary: { count: 0, total: 0 },
    assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },

    tasks: [],
    assignedGroup: { tasks: [] },
    people: [],
    sections: [],
    byArea: [],
    // ⚠️ `['']`, NOT `[]` — L2's fix. A section-grouped board with zero
    // sections still has the unsectioned bucket; `laneOrder` names it
    // unconditionally under section grouping (`props.ts`'s own docblock:
    // "'' then every sections row in order"). The build round's own
    // fixture defaulted this to `[]`, which `buildMineBoardColumns()`'s
    // OLD implementation never read for section grouping at all (it took
    // its order from `sections` directly) — every test below that sets
    // `sections` now ALSO sets a matching `laneOrder` (`laneOrderFor()`),
    // and this default keeps the (many) tests that set neither correct
    // for an otherwise-empty board.
    laneOrder: [''],
    fields: [],
    fieldValues: [],
    colourMap: [],
    assignable: [],
    pickerSpaceId: 1,
    repeats: [],
    blocked: [],
    hiddenLanes: [],
    cardDetailChoices: [],
    cardDetails: [],
    cardEveryone: [],
    canSetDefault: false,

    boardChrome: CHROME,

    ...over,
  };
}

/**
 * ⚠️ MIRRORS `Mine.tsx`'S OWN INTEGRATION, STAGE 5C — `ListHost.test.tsx`'s
 * own note on the identical harness applies verbatim here. `BoardHost` no
 * longer calls `useMineFetchMore` itself — the hook is hoisted to the screen,
 * which hands the host both the folded `page` and the fetch CONTROLS as two
 * separate props (`BoardHostProps.fetchMore`). Every render in this file goes
 * through this harness instead of `BoardHost` directly, so the board's own
 * fetch-more assertions (the lane-by-lane append, the `laneOrder` union, the
 * in-flight guard, the redraw reset) still exercise the REAL hook.
 */
function TestBoardHost(props: Omit<BoardHostProps, 'fetchMore'>): React.ReactElement {
  const fetch = useMineFetchMore(props.page);

  return <BoardHost page={fetch.page} fetchMore={fetch} surface={props.surface} icon={props.icon} />;
}

function draw(over: Partial<MineBoardProps & { boardChrome: MineBoardChrome }> = {}) {
  return render(<TestBoardHost page={basePage(over)} icon={(g) => <i className={g} />} />);
}

/** The same board, drawn as `/spaces/{space}` rather than `/mine` — `minePlacement.ts`. */
function drawOnBoard(over: Partial<MineBoardProps & { boardChrome: MineBoardChrome }> = {}) {
  return render(<TestBoardHost page={basePage(over)} surface="board" icon={(g) => <i className={g} />} />);
}

// ─────────────────────────────────────────────────────────────────────────
// mineFiltersNarrow — N8's own arithmetic, SpaceFilters::narrows() ported.
// ─────────────────────────────────────────────────────────────────────────

describe('mineFiltersNarrow', () => {
  it('is false for the untouched board — every field null/false/empty', () => {
    expect(mineFiltersNarrow(filters())).toBe(false);
  });

  it.each([
    ['assignee', 'me'],
    ['creator', 'me'],
    ['priority', 'urgent'],
    ['kind', 'milestone'],
    ['label', '3'],
    ['due', 'overdue'],
    ['created', 'today'],
    ['modified', 'today'],
    ['completed', 'today'],
    ['space', 5],
    ['workspace', 2],
    ['field', 9],
  ] as const)('is true when %s is set', (key, value) => {
    expect(mineFiltersNarrow(filters({ [key]: value } as Partial<MineFilters>))).toBe(true);
  });

  it('is true when hideDone is true, false when hideDone is merely present-but-false', () => {
    expect(mineFiltersNarrow(filters({ hideDone: true }))).toBe(true);
    expect(mineFiltersNarrow(filters({ hideDone: false }))).toBe(false);
  });

  it('is true when search is set, even with every other field null', () => {
    expect(mineFiltersNarrow(filters({ search: 'urgent' }))).toBe(true);
  });

  it('ignores fieldOp/fieldValue/fieldType/fieldIds — the field itself is the one filter, counted once', () => {
    expect(mineFiltersNarrow(filters({ fieldOp: 'set', fieldValue: 'x', fieldType: 'text', fieldIds: [1, 2] }))).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// buildMineBoardColumns — the defect the contract names, and every other
// rule §4.2 states. `id`/`hideKey`/`name`/etc. now live under `.shape`,
// matching the real `MineBoardColumnShape` (`id: string | null`).
// ─────────────────────────────────────────────────────────────────────────

describe('buildMineBoardColumns', () => {
  it('draws the unsectioned column first, then one per `sections`, IN `sections` ORDER — never `byArea`\'s own key order', () => {
    const sections = [section(12), section(11)]; // deliberately NOT numeric order
    const page = basePage({
      sections,
      laneOrder: laneOrderFor(sections),
      byArea: { '': lane([1]), '11': lane([2]), '12': lane([3]) },
    });

    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns.map((c) => c.shape.hideKey)).toEqual(['', '12', '11']);
    expect(columns[0]).toMatchObject({ shape: { id: '', hideKey: '', name: 'Unsectioned' }, cardIds: [1] });
    expect(columns[1]).toMatchObject({ shape: { id: '12', hideKey: '12' }, cardIds: [3] });
    expect(columns[2]).toMatchObject({ shape: { id: '11', hideKey: '11' }, cardIds: [2] });
  });

  it('resolves a laneOrder id that has no row in `byArea` (or no `byArea` at all) to an empty column, never a throw — L2\'s own "absent means empty" rule', () => {
    const sections = [section(11)];
    const page = basePage({ sections, laneOrder: laneOrderFor(sections), byArea: [] });
    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns.map((c) => c.cardIds)).toEqual([[], []]);
  });

  it('L2 — iterates laneOrder for BOTH arms; a section-grouped board with sections `laneOrder` never mentions still gets an empty, named column rather than being dropped', () => {
    // A pathological response where `sections` names a section `laneOrder`
    // does not — cannot happen from a correct `MineWire::laneOrder()`, but
    // this function must degrade rather than crash if it ever did.
    const page = basePage({ sections: [section(11), section(99)], laneOrder: ['', '11'], byArea: [] });
    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    // Only the keys laneOrder actually names are drawn — laneOrder is
    // authoritative for the ORDER, `sections` only for each one's metadata.
    expect(columns.map((c) => c.shape.hideKey)).toEqual(['', '11']);
  });

  // ⚠️ THE DEFECT. `Object.keys({'0':…,'1':…})` returns `['0','1']` —
  // ascending numeric order — which REVERSES a checkbox grouping's own
  // deliberate "checked first" rule. `laneOrder` is what a port has to read
  // instead, and this test is the one that would have caught the bug had it
  // been ported from `Object.keys(byArea)`.
  it('takes a non-section grouping\'s order from `laneOrder`, NEVER `Object.keys(byArea)` — the checkbox-field defect', () => {
    const page = basePage({
      grouping: { key: 'field.9' },
      laneOrder: ['1', '0'], // "checked" first — TaskGrouping.php's own deliberate order
      byArea: {
        '1': lane([10], { key: '1', name: 'Checked' }),
        '0': lane([20], { key: '0', name: 'Unchecked' }),
      },
    });

    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns.map((c) => c.shape.hideKey)).toEqual(['1', '0']);
    expect(Object.keys(page.byArea as Record<string, unknown>)).toEqual(['0', '1']); // proves the trap is real: plain enumeration reverses it
    expect(columns.map((c) => c.cardIds)).toEqual([[10], [20]]);
  });

  it('a derived lane carries `shape.id: null`, and every section lane a real string id — the three-way split, never two', () => {
    const sections = [section(11)];
    const sectionPage = basePage({ sections, laneOrder: laneOrderFor(sections), byArea: { '': lane([]), '11': lane([]) } });
    const derivedPage = basePage({
      grouping: { key: 'priority' },
      laneOrder: ['urgent'],
      byArea: { urgent: lane([], { key: 'urgent', name: 'Urgent' }) },
    });

    const sectionColumns = buildMineBoardColumns(sectionPage, CHROME, (k) => k);
    const derivedColumns = buildMineBoardColumns(derivedPage, CHROME, (k) => k);

    expect(sectionColumns[0].shape.id).toBe(''); // the unsectioned bucket's OWN real key
    expect(sectionColumns[1].shape.id).toBe('11');
    expect(derivedColumns[0].shape.id).toBeNull();
  });

  it('names a derived lane from `lane.name` first, `t(lane.nameKey)` only when `name` is absent', () => {
    const page = basePage({
      grouping: { key: 'assignee' },
      laneOrder: ['a', 'b'],
      byArea: {
        a: lane([], { name: 'Alice', nameKey: null }),
        b: lane([], { name: null, nameKey: 'unassigned' }),
      },
    });

    const columns = buildMineBoardColumns(page, CHROME, (key) => `t:${key}`);

    expect(columns[0].shape.name).toBe('Alice');
    expect(columns[1].shape.name).toBe('t:unassigned');
  });

  it('gives the unsectioned column no wipLimit/description — only a real section carries them', () => {
    const sections = [section(11, { wipLimit: 3, description: 'WIP-limited' })];
    const page = basePage({ sections, laneOrder: laneOrderFor(sections), byArea: [] });
    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns[0].shape.wipLimit).toBeUndefined();
    expect(columns[0].shape.description).toBeUndefined();
    expect(columns[1].shape.wipLimit).toBe(3);
    expect(columns[1].shape.description).toBe('WIP-limited');
  });

  it('marks the done section', () => {
    const sections = [section(11, { isDone: true }), section(12)];
    const page = basePage({ sections, laneOrder: laneOrderFor(sections), byArea: [] });
    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns[1].shape.isDone).toBe(true);
    expect(columns[2].shape.isDone).toBe(false);
  });

  it('L17 — colours a derived column from the GROUPED field\'s own colourMap entry, never the lane\'s own key looked up against itself', () => {
    const page = basePage({
      grouping: { key: 'field.9' },
      laneOrder: ['urgent-choice'],
      byArea: { 'urgent-choice': lane([], { key: 'urgent-choice', name: null, nameKey: null }) },
      colourMap: { '9': { name: 'Stage', colors: { 'urgent-choice': '#ff0000' } } },
    });

    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns[0].shape.color).toBe('#ff0000');
  });

  it('L17 — never colours the unanswered bucket, even if its own key happens to collide with a real choice elsewhere', () => {
    const page = basePage({
      grouping: { key: 'field.9' },
      laneOrder: ['none'],
      byArea: { none: lane([], { key: 'none', name: null, nameKey: 'field_no_answer' }) },
      colourMap: { '9': { name: 'Stage', colors: { none: '#ff0000' } } },
    });

    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns[0].shape.color).toBeNull();
  });

  it('L17 — a column NOT grouped by a field carries no colour at all, whatever colourMap holds', () => {
    const page = basePage({
      grouping: { key: 'assignee' },
      laneOrder: ['a'],
      byArea: { a: lane([], { key: 'a', name: 'Alice', nameKey: null }) },
      colourMap: { '9': { name: 'Stage', colors: { a: '#ff0000' } } },
    });

    const columns = buildMineBoardColumns(page, CHROME, (k) => k);

    expect(columns[0].shape.color).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// applyMineCardDrop — the optimistic overlay a card move needs.
// ─────────────────────────────────────────────────────────────────────────

describe('applyMineCardDrop', () => {
  const columns: MineBoardColumnData[] = [
    { hideKey: '', shape: { id: '', name: 'Unsectioned', hideKey: '', isDone: false }, cardIds: [1, 2] },
    { hideKey: '11', shape: { id: '11', name: 'To do', hideKey: '11', isDone: false }, cardIds: [3] },
  ];

  it('moves a card out of its old lane and into the new one, at the position the neighbours name', () => {
    const plan = applyMineCardDrop(columns, null, { taskId: 1, sectionId: '11', afterId: '3', beforeId: null });

    expect(plan).toEqual({ '': ['2'], '11': ['3', '1'] });
  });

  it('inserts before the named neighbour when `beforeId` is the only one given', () => {
    const plan = applyMineCardDrop(columns, null, { taskId: 1, sectionId: '11', afterId: null, beforeId: '3' });

    expect(plan).toEqual({ '': ['2'], '11': ['1', '3'] });
  });

  it('drops into an EMPTY column at the front — both neighbours null', () => {
    const emptyColumns: MineBoardColumnData[] = [
      { hideKey: '', shape: { id: '', name: 'Unsectioned', hideKey: '', isDone: false }, cardIds: [1] },
      { hideKey: '11', shape: { id: '11', name: 'To do', hideKey: '11', isDone: false }, cardIds: [] },
    ];

    const plan = applyMineCardDrop(emptyColumns, null, { taskId: 1, sectionId: '11', afterId: null, beforeId: null });

    expect(plan).toEqual({ '': [], '11': ['1'] });
  });

  it('reorders WITHIN the same lane without naming a source removal', () => {
    const threeUp: MineBoardColumnData[] = [{ hideKey: '11', shape: { id: '11', name: 'To do', hideKey: '11', isDone: false }, cardIds: [1, 2, 3] }];

    const plan = applyMineCardDrop(threeUp, null, { taskId: 1, sectionId: '11', afterId: '3', beforeId: null });

    expect(plan).toEqual({ '11': ['2', '3', '1'] });
  });

  it('folds a SECOND drop onto an already-pending plan, rather than the stale wire order', () => {
    const first = applyMineCardDrop(columns, null, { taskId: 1, sectionId: '11', afterId: '3', beforeId: null });
    const second = applyMineCardDrop(columns, first, { taskId: 2, sectionId: '11', afterId: '1', beforeId: null });

    expect(second).toEqual({ '': [], '11': ['3', '1', '2'] });
  });

  it('keeps a THIRD lane an earlier drop emptied, so `applyRowPlan` can still reconcile the pair', () => {
    const three: MineBoardColumnData[] = [
      { hideKey: '', shape: { id: '', name: 'Unsectioned', hideKey: '', isDone: false }, cardIds: [5] },
      { hideKey: '11', shape: { id: '11', name: 'To do', hideKey: '11', isDone: false }, cardIds: [2] },
      { hideKey: '12', shape: { id: '12', name: 'Doing', hideKey: '12', isDone: false }, cardIds: [1, 4] },
    ];

    // Out of Doing, into the unsectioned bucket…
    const first = applyMineCardDrop(three, null, { taskId: 1, sectionId: '', afterId: null, beforeId: '5' });

    expect(first).toEqual({ '12': ['4'], '': ['1', '5'] });

    // …and straight on into To do. Lane '12' is touched by neither end of
    // THIS move and must survive anyway: without it, `wanted` names `1`
    // while `known` still reads it out of the wire's own '12', and
    // `applyRowPlan` throws both moves away.
    const second = applyMineCardDrop(three, first, { taskId: 1, sectionId: '11', afterId: null, beforeId: '2' });

    expect(second).toEqual({ '12': ['4'], '': ['5'], '11': ['1', '2'] });

    const groups = [
      { key: '', rows: [{ id: 5 }] },
      { key: '11', rows: [{ id: 2 }] },
      { key: '12', rows: [{ id: 1 }, { id: 4 }] },
    ];

    expect(applyRowPlan(groups, second).map((group) => `${group.key}:${group.rows.map((row) => row.id).join(',')}`))
      .toEqual([':5', '11:1,2', '12:4']);
  });

  it('leaves the plan alone when the destination lane no longer exists — a redraw raced ahead of the drop', () => {
    const plan = applyMineCardDrop(columns, null, { taskId: 1, sectionId: '999', afterId: null, beforeId: null });

    expect(plan).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The rendered container
// ─────────────────────────────────────────────────────────────────────────

describe('BoardHost — composing MineBoardView\'s own props', () => {
  it('passes the built columns, straight through, each with its own resolved cards', () => {
    const sections = [section(11)];
    draw({ sections, laneOrder: laneOrderFor(sections), byArea: { '': lane([1]), '11': lane([2]) }, tasks: [row({ id: 1 }), row({ id: 2 })] });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ column: { hideKey: string }; tasks: unknown[] }> };

    expect(received.columns.map((c) => c.column.hideKey)).toEqual(['', '11']);
    expect(received.columns[0].tasks).toHaveLength(1);
    expect(received.columns[1].tasks).toHaveLength(1);
  });

  it('passes boardChrome through unnarrowed', () => {
    draw();

    const received = boardViewSpy.mock.calls[0]?.[0] as { chrome: MineBoardChrome };

    expect(received.chrome).toEqual(CHROME);
  });

  it('splits details/detailsOther from cardDetails against cardDetailChoices, as ARRAYS (MineBoardView joins them itself)', () => {
    draw({ cardDetailChoices: ['due', 'labels'], cardDetails: ['due', 'assignee'] });

    const received = boardViewSpy.mock.calls[0]?.[0] as { details: string[]; detailsOther: string[] };

    expect(received.details).toEqual(['due', 'assignee']);
    expect(received.detailsOther).toEqual(['assignee']);
  });

  it('omits the assigned column under any grouping but section', () => {
    draw({ grouping: { key: 'priority' }, laneOrder: [], assignedGroup: { tasks: [row({ id: 5 })] } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { assigned: unknown };

    expect(received.assigned).toBeNull();
  });

  it('builds the assigned column\'s cards under section grouping', () => {
    draw({ assignedGroup: { tasks: [row({ id: 5, title: 'Someone else\'s task' })] } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { assigned: { label: string; tasks: Array<{ id: number; title: string }> } };

    expect(received.assigned?.label).toBe('Assigned to you');
    expect(received.assigned?.tasks).toEqual([expect.objectContaining({ id: 5, title: "Someone else's task" })]);
  });

  it('drops a dangling id — one `byArea` names that this response carries no row for — rather than drawing a placeholder', () => {
    const sections = [section(11)];
    draw({ sections, laneOrder: laneOrderFor(sections), byArea: { '': lane([]), '11': lane([999]) }, tasks: [] });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: unknown[] }> };

    expect(received.columns[1].tasks).toEqual([]);
  });

  it('reads mayMoveColumns true on the default fixture — editable, section-grouped, unfiltered', () => {
    draw();

    const received = boardViewSpy.mock.calls[0]?.[0] as { mayMoveColumns: boolean };

    expect(received.mayMoveColumns).toBe(true);
  });

  it('N8 — mayMoveColumns is false under a DERIVED grouping, even when editable and unfiltered', () => {
    draw({ grouping: { key: 'assignee' }, laneOrder: [] });

    const received = boardViewSpy.mock.calls[0]?.[0] as { mayMoveColumns: boolean };

    expect(received.mayMoveColumns).toBe(false);
  });

  it('N8 — mayMoveColumns is false when the filters narrow the board, even under section grouping — the fix: the FIRST draft read canEdit alone and missed this', () => {
    draw({ filters: filters({ search: 'urgent' }) });

    const received = boardViewSpy.mock.calls[0]?.[0] as { mayMoveColumns: boolean };

    expect(received.mayMoveColumns).toBe(false);
  });

  it('N8 — mayMoveColumns is false when hideDone alone is the only active filter', () => {
    draw({ filters: filters({ hideDone: true }) });

    const received = boardViewSpy.mock.calls[0]?.[0] as { mayMoveColumns: boolean };

    expect(received.mayMoveColumns).toBe(false);
  });

  it('sets menuOffersPlace only when the order is manual AND the grouping is section', () => {
    draw({ sort: { key: 'due', direction: 'asc', sorts: [{ key: 'due', direction: 'asc' }] } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { menuOffersPlace: boolean };

    expect(received.menuOffersPlace).toBe(false);
  });

  it('N9 — menuOffersPlace is false under a DERIVED grouping even with a manual sort — the exact "ranks place" under ?group=label bug', () => {
    draw({ grouping: { key: 'label' }, laneOrder: [] });

    const received = boardViewSpy.mock.calls[0]?.[0] as { menuOffersPlace: boolean };

    expect(received.menuOffersPlace).toBe(false);
  });

  it('N9 — menuOffersPlace stays TRUE under a filter that narrows the board — a DIFFERENT question from mayMoveColumns, which the filter DOES turn off', () => {
    draw({ filters: filters({ search: 'urgent' }) });

    const received = boardViewSpy.mock.calls[0]?.[0] as { menuOffersPlace: boolean; mayMoveColumns: boolean };

    expect(received.menuOffersPlace).toBe(true);
    expect(received.mayMoveColumns).toBe(false);
  });

  it('N7/L18 — onAddSection is a real function even on a board with zero sections; MineBoardView\'s own gate decides whether the button draws', () => {
    draw({ sections: [], laneOrder: [''] });

    const received = boardViewSpy.mock.calls[0]?.[0] as { onAddSection: unknown };

    expect(typeof received.onAddSection).toBe('function');
  });

  it('onAddSection is required (never undefined) — C7\'s fix, matching onOpenTask/onRowMenu/onToggleDone', () => {
    draw();

    const received = boardViewSpy.mock.calls[0]?.[0] as { onAddSection: unknown; onToggleDone: unknown };

    expect(received.onAddSection).not.toBeUndefined();
    expect(received.onToggleDone).not.toBeUndefined();
    expect(typeof received.onToggleDone).toBe('function');
  });

  it('an individually selectable field can draw an answer without a colour', () => {
    draw({
      fields: [{ id: 9, tenant_id: 1, space_id: 1, name: 'Stage', client_token: null, type: 'text', template_key: null, options: null, rank: '1', created_by: null, created_at: null, updated_at: null }],
      fieldValues: { '1': { '9': 'Uncoloured' } },
      colourMap: [],
      tasks: [row({ id: 1 })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ fields: unknown[] }> }> };

    expect(received.columns[0].tasks[0].fields).toEqual([{ key: 'field.9', text: 'Uncoloured', color: null, name: 'Stage' }]);
  });

  it('N6/N17 — a custom field WITH a colour draws a chip carrying both the answer (text) and the field\'s own name', () => {
    draw({
      fields: [{ id: 9, tenant_id: 1, space_id: 1, name: 'Stage', client_token: null, type: 'text', template_key: null, options: null, rank: '1', created_by: null, created_at: null, updated_at: null }],
      fieldValues: { '1': { '9': 'Blocked' } },
      colourMap: { '9': { name: 'Stage', colors: { Blocked: '#ff0000' } } },
      tasks: [row({ id: 1 })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ fields: Array<{ text: string; color: string | null; name: string }> }> }> };

    expect(received.columns[0].tasks[0].fields).toEqual([{ key: 'field.9', text: 'Blocked', color: '#ff0000', name: 'Stage' }]);
  });

  it('a checkbox field prints Yes/No, N20\'s own kept improvement, not the raw stored "1"/"0"', () => {
    draw({
      fields: [{ id: 9, tenant_id: 1, space_id: 1, name: 'Done?', client_token: null, type: 'checkbox', template_key: null, options: null, rank: '1', created_by: null, created_at: null, updated_at: null }],
      fieldValues: { '1': { '9': '1' } },
      colourMap: { '9': { name: 'Done?', colors: { '1': '#00ff00' } } },
      tasks: [row({ id: 1 })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ fields: Array<{ text: string }> }> }> };

    expect(received.columns[0].tasks[0].fields[0].text).toBe('field_yes');
  });

  // ⚠️ REWRITTEN. These three used to prove that this host REBUILT the label
  // from `page.spaces[].personal` — they set no `context` on the row at all and
  // asserted the reconstruction's output. That reconstruction is gone: it was a
  // second implementation of a rule `board.blade.php:88-95` says belongs to the
  // model ("the model is the one place that decides it"), and it answered
  // `null` for any row whose space was absent from the `spaces` dictionary.
  // `MineWire::rowFor()` resolves `Space::contextLabel($adminId)` per row, so
  // what these now prove is that the host READS the wire's answer and does not
  // second-guess it.

  it('N11 — the reader\'s OWN card carries the wire\'s context label ("Personal task") — Blade labels EVERY card', () => {
    draw({
      tasks: [row({ id: 1, spaceId: 1, context: 'Personal task' })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ context: string | null }> }> };

    expect(received.columns[0].tasks[0].context).toBe('Personal task');
  });

  it('N11 — a card from a DIFFERENT board carries that board\'s own name, as the wire resolved it', () => {
    draw({
      tasks: [row({ id: 1, spaceId: 3, context: 'Marketing site' })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ context: string | null }> }> };

    expect(received.columns[0].tasks[0].context).toBe('Marketing site');
  });

  it("on a space's own board, its own cards name no space; one placed there from another space names its home", () => {
    drawOnBoard({
      pickerSpaceId: 3,
      tasks: [row({ id: 1, spaceId: 3, context: 'Marketing site' }), row({ id: 2, spaceId: 7, context: 'Sales' })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1, 2]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ context: string | null }> }> };

    expect(received.columns[0].tasks.map((task) => task.context)).toEqual([null, 'Sales']);
  });

  it('N11 — the assigned arm\'s cards carry it too', () => {
    draw({ assignedGroup: { tasks: [row({ id: 5, spaceId: 3, context: 'Marketing site' })] } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { assigned: { tasks: Array<{ context: string | null }> } | null };

    expect(received.assigned?.tasks[0].context).toBe('Marketing site');
  });

  // ⚠️ AND THE CASE THE OLD RECONSTRUCTION GOT WRONG: a row whose space this
  // response never described. The rebuild returned `null` and the card silently
  // lost its label; the wire's own value cannot go missing.
  it('N11 — a row whose space is absent from the `spaces` dictionary still carries its label', () => {
    draw({
      spaces: [],
      tasks: [row({ id: 1, spaceId: 99, context: 'Some other board' })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ context: string | null }> }> };

    expect(received.columns[0].tasks[0].context).toBe('Some other board');
  });

  it('fieldsOwned is true for the reader\'s own board\'s cards, false for another board\'s', () => {
    draw({
      spaces: [
        { id: 1, name: 'My tasks', tenant_id: 1, personal: true },
        { id: 3, name: 'Marketing site', tenant_id: 1 },
      ],
      tasks: [row({ id: 1, spaceId: 1 }), row({ id: 2, spaceId: 3 })],
      sections: [],
      laneOrder: [''],
      byArea: { '': lane([1, 2]) },
    });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ id: number; fieldsOwned: boolean }> }> };
    const byId = new Map(received.columns[0].tasks.map((t) => [t.id, t.fieldsOwned]));

    expect(byId.get(1)).toBe(true);
    expect(byId.get(2)).toBe(false);
  });

  it('wires cardVocabulary.openSubtasks through tChoice — MineCard derives the count itself from subtasksCount/completedSubtasksCount', () => {
    draw();

    const received = boardViewSpy.mock.calls[0]?.[0] as { cardVocabulary: { openSubtasks?: (count: number) => string } };

    // `window.PijuT` is stubbed as the identity function elsewhere in this
    // suite's `beforeEach`, so `tChoice('open_subtasks_tick', n)` answers the
    // bare key — proving the vocabulary entry is real, not left undefined.
    expect(received.cardVocabulary.openSubtasks?.(2)).toBe('open_subtasks_tick');
  });
});

describe('BoardHost — the view-tool-slot portal (N12/L22)', () => {
  it('portals MineBoardDetails into [data-mine-view-tool-slot], not inline above the board', () => {
    draw();

    expect(screen.getByTestId('mine-board-details-mock')).toBeTruthy();

    const slot = document.querySelector('[data-mine-view-tool-slot]');

    expect(slot?.contains(screen.getByTestId('mine-board-details-mock'))).toBe(true);
  });

  // Toolbar-popovers plan (dev-docs/2026-09-26-toolbar-popovers.md), decision
  // A, step 2 — the wrapper `shared/mine.css`'s anchored-popovers block keys
  // its CSS on, matching `MineBoardDetails.tsx`'s own trigger id.
  it('wraps MineBoardDetails in a data-picker-anchor="tasks-card-details" box', () => {
    draw();

    const wrapper = screen.getByTestId('mine-board-details-mock').closest('[data-picker-anchor]');

    expect(wrapper?.getAttribute('data-picker-anchor')).toBe('tasks-card-details');
    expect(wrapper?.className).toContain('tasks-picker');
  });

  it('passes chrome\'s own strings through by name, not the whole bundle', () => {
    draw();

    const received = boardDetailsSpy.mock.calls[0]?.[0] as { label: string; title: string; hiddenLanesCaption: string };

    expect(received.label).toBe('Board details');
    expect(received.title).toBe('Card details');
    expect(received.hiddenLanesCaption).toBe('Hidden columns');
  });

  it('lists every currently hidden lane, named', () => {
    const sections = [section(11)];
    draw({ sections, laneOrder: laneOrderFor(sections), byArea: { '': lane([]), '11': lane([]) }, hiddenLanes: ['11'] });

    const received = boardDetailsSpy.mock.calls[0]?.[0] as { hiddenLanes: Array<{ hideKey: string; name: string }> };

    expect(received.hiddenLanes).toEqual([{ hideKey: '11', name: 'Section 11' }]);
  });

  it('renders NEITHER MineBoardDetails NOR MineBoardHint when the slot node is absent from the document', () => {
    document.body.innerHTML = ''; // no [data-mine-view-tool-slot] at all

    draw();

    expect(screen.queryByTestId('mine-board-details-mock')).toBeNull();
    expect(screen.queryByTestId('mine-board-hint-mock')).toBeNull();
    // The board itself still draws — the portal target being absent is not
    // a reason to fail the whole render.
    expect(screen.getByTestId('mine-board-view-mock')).toBeTruthy();
  });

  it('N12 — draws MineBoardHint, into the SAME slot, when boardChrome.hint is set', () => {
    const hint = { text: 'Drag a card to reorder it.', show: 'Show the hint', hide: 'Hide the hint' };

    draw({ boardChrome: { ...CHROME, hint } });

    expect(boardHintSpy).toHaveBeenCalledTimes(1);
    expect(boardHintSpy.mock.calls[0]?.[0]).toMatchObject(hint);

    const slot = document.querySelector('[data-mine-view-tool-slot]');

    expect(slot?.contains(screen.getByTestId('mine-board-hint-mock'))).toBe(true);
  });

  it('N12 — draws NO MineBoardHint when boardChrome.hint is null (the default — most groupings/orders)', () => {
    draw();

    expect(boardHintSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId('mine-board-hint-mock')).toBeNull();
  });
});

describe('BoardHost — arming the two drag engines (N9/N10)', () => {
  // ⚠️ ONLY THE COLUMN ENGINE IS TOLD THE SPACE AS AN ARGUMENT. Reordering the
  // COLUMNS rearranges the reader's own board and is still a write about it; a
  // CARD's place is `mine_links` on `/mine`, person-scoped, naming no board at
  // all — so `armMineCardDrag` lost that argument rather than being passed one
  // it would drop. The surface and its board reach the card engine on the
  // HANDLERS instead (re-read per drop, never frozen at arm time), which the
  // two tests below pin. See `cardDrag.ts`'s and `minePlacement.ts`'s own
  // docblocks.
  it('arms both engines, and names this page\'s own space to the column one alone', async () => {
    draw({ pickerSpaceId: 7 });

    await Promise.resolve();

    expect(armMineCardDrag).toHaveBeenCalledTimes(1);
    expect(typeof armMineCardDrag.mock.calls[0]?.[1]).toBe('object');
    expect(armMineColumnDrag).toHaveBeenCalledTimes(1);
    expect(armMineColumnDrag.mock.calls[0]?.[1]).toBe(7);
  });

  // ⚠️ THE CARD ENGINE IS TOLD THE SURFACE, AND `/mine`'S ANSWER IS THE
  // PERSON-SCOPED ONE. The engine decides nothing for itself — see
  // `minePlacement.ts` — so what this host hands it IS the write.
  it('hands the card engine a /mine placement naming no board by default', async () => {
    draw({ pickerSpaceId: 7 });

    await Promise.resolve();

    expect(armMineCardDrag.mock.calls[0]?.[1]).toMatchObject({ placement: { surface: 'mine', spaceId: 7 } });
  });

  it('hands the card engine a BOARD placement, naming this board, when the screen says so', async () => {
    drawOnBoard({ pickerSpaceId: 7 });

    await Promise.resolve();

    expect(armMineCardDrag.mock.calls[0]?.[1]).toMatchObject({ placement: { surface: 'board', spaceId: 7 } });
  });

  it('never arms the CARD engine under a non-manual sort — a drop would write an order nobody can see', async () => {
    draw({ sort: { key: 'due', direction: 'asc', sorts: [{ key: 'due', direction: 'asc' }] } });

    await Promise.resolve();

    expect(armMineCardDrag).not.toHaveBeenCalled();
    // The column engine does not read manual order at all — board-columns.js's own rule.
    expect(armMineColumnDrag).toHaveBeenCalledTimes(1);
  });

  it('N10 — never arms the CARD engine under a DERIVED grouping, even with a manual sort — a card would be draggable with nowhere to drop', async () => {
    draw({ grouping: { key: 'label' }, laneOrder: [] });

    await Promise.resolve();

    expect(armMineCardDrag).not.toHaveBeenCalled();
  });

  it('N10 — the card engine STAYS armed under a filter that narrows the board — mayDragCards carries no narrows() term, unlike mayMoveColumns', async () => {
    draw({ filters: filters({ search: 'urgent' }) });

    await Promise.resolve();

    expect(armMineCardDrag).toHaveBeenCalledTimes(1);
    // But the COLUMN engine's own gate (mayMoveColumns) does turn off under the same filter.
    expect(armMineColumnDrag).not.toHaveBeenCalled();
  });

  it('finds the container via document.getElementById(\'tasks-board\') — MineBoardView exposes no ref callback', async () => {
    draw();

    await Promise.resolve();

    const container = armMineCardDrag.mock.calls[0]?.[0] as HTMLElement;

    expect(container.id).toBe('tasks-board');
  });
});

// ⚠️ `../../../completeToggle` IS MOCKED, THE SAME REASON
// `cardDrag.test.tsx`/`columnDrag.test.tsx` MOCK `web/drag/engine.ts`: it is a
// self-executing module that would set `window.TasksComplete` for
// real the moment `loadComplete()`'s dynamic `import()` resolved, stomping
// whatever this file stubs `window.TasksComplete` to be for each test. An
// EMPTY stub module still resolves the import successfully (`loadComplete()`
// only awaits it; a REJECTED import is the only case it catches and
// swallows), which is what lets `onToggleDone` proceed to call the REAL
// `toggleComplete()` seam against a `window.TasksComplete` this file
// controls directly. TypeScript since the port, so the specifier is
// `web/completeToggle.ts` rather than `resources/js/app`'s deleted script.
vi.mock('../../../completeToggle', () => ({}));

describe('BoardHost — onToggleDone, the completion write (L13, upgraded mid-round once F3 added data-complete)', () => {
  function stubTasksComplete(): ReturnType<typeof vi.fn> {
    const toggle = vi.fn();

    (window as unknown as Record<string, unknown>).TasksComplete = { toggle };

    return toggle;
  }

  /** A bare DOM node carrying exactly what `MineCard.tsx`'s own checkbox does — `data-complete` and `aria-checked` — standing in for the real component this file's own `MineBoardView` mock does not render. */
  function stubCheckbox(taskId: number, checked: boolean): HTMLElement {
    const node = document.createElement('div');

    node.setAttribute('data-complete', String(taskId));
    node.setAttribute('aria-checked', checked ? 'true' : 'false');
    document.body.appendChild(node);

    return node;
  }

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).TasksComplete;
  });

  it('finds the [data-complete] node and asks the SHARED web/completeToggle.ts door to flip it to the OPPOSITE of aria-checked', async () => {
    const toggle = stubTasksComplete();
    const node = stubCheckbox(1, false);

    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { onToggleDone: (id: number) => void };

    received.onToggleDone(1);
    await vi.waitFor(() => expect(toggle).toHaveBeenCalledTimes(1));

    expect(toggle).toHaveBeenCalledWith(node, true);
  });

  it('asks for false (reopen) when aria-checked is already true', async () => {
    const toggle = stubTasksComplete();

    stubCheckbox(1, true);

    draw({ tasks: [row({ id: 1, done: true })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { onToggleDone: (id: number) => void };

    received.onToggleDone(1);
    await vi.waitFor(() => expect(toggle).toHaveBeenCalledTimes(1));

    expect(toggle.mock.calls[0]?.[1]).toBe(false);
  });

  it('is silently a no-op when no [data-complete] node exists for this id — a press that arrives before the checkbox is on the document', () => {
    const toggle = stubTasksComplete();

    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { onToggleDone: (id: number) => void };

    expect(() => received.onToggleDone(1)).not.toThrow();
    expect(toggle).not.toHaveBeenCalled();
  });

  it('never posts anything itself — the write is entirely web/completeToggle.ts\'s own, not a fetch this file makes', async () => {
    const fetching = answering(200, { success: true });

    stubTasksComplete();
    stubCheckbox(1, false);

    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    const received = boardViewSpy.mock.calls[0]?.[0] as { onToggleDone: (id: number) => void };

    received.onToggleDone(1);
    await Promise.resolve();

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('BoardHost — the tasks:task-completed listener (L13\'s other half)', () => {
  function dispatchCompleted(detail: { id?: string; done?: boolean; queued?: boolean; repeats?: boolean }): boolean {
    // ⚠️ WRAPPED IN `act()` — `dispatchEvent` is a raw DOM call outside
    // React's own synthetic event system, and the listener's `setState`
    // calls need React to flush and re-render SYNCHRONOUSLY before this
    // helper's own return value is inspected.
    let allowed = true;

    act(() => {
      allowed = document.dispatchEvent(new CustomEvent('tasks:task-completed', { cancelable: true, detail }));
    });

    return allowed;
  }

  it('reconciles doneOverrides from the event for a row this board actually drew', () => {
    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    boardViewSpy.mockClear();
    dispatchCompleted({ id: '1', done: true, queued: false, repeats: false });

    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ id: number; done: boolean }> }> };

    expect(received.columns[0].tasks[0].done).toBe(true);
  });

  it('ignores an event naming an id this board never drew — never invents an override for it', () => {
    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    boardViewSpy.mockClear();
    // No render should even be triggered — no state changes for an id `rowsById` does not have.
    dispatchCompleted({ id: '999', done: true });

    expect(boardViewSpy).not.toHaveBeenCalled();
  });

  it('never marks doneOverrides for a QUEUED event — the optimistic DOM web/completeToggle.ts already wrote stands until the queue drains', () => {
    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    boardViewSpy.mockClear();
    // `markCardPending` DOES cause a re-render (it is its own, separate
    // piece of state) — this asserts the ONE thing this branch must NOT
    // do: touch `doneOverrides`, which is what would make the CHECK ITSELF
    // look ticked before the write has actually settled.
    dispatchCompleted({ id: '1', done: true, queued: true });

    const received = boardViewSpy.mock.calls[boardViewSpy.mock.calls.length - 1]?.[0] as { columns: Array<{ tasks: Array<{ done: boolean }> }> };

    expect(received.columns[0].tasks[0].done).toBe(false);

    // ⚠️ AND IT ASKS THE SERVER NOTHING — the half this case was missing.
    // Offline, `web/completeToggle.ts` reached no server; there is no
    // response for a redraw to reconcile against, and a redraw fired here
    // would clear `deletedIds`/`cardPlan`/`doneOverrides` (the render-phase
    // reset on `fetch.redrawToken`) on behalf of a write that never left the
    // browser. Without this line a regression that made the queued branch
    // redraw offline would have stayed green: the assertion above only
    // proves the OVERLAY was not touched.
    //
    // ⚠️ WATCHED RED — adding `redraw(true)` to `onCompleted`'s own queued
    // branch (before its `return`) failed on exactly this line and nothing
    // else. Dropping the `return` outright fails the overlay assertion
    // above first, which is why the mutation has to be the narrower one.
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('a REPEATING task\'s completion prevents the default (stopping web/completeToggle.ts\'s own window.location.reload fallback) and asks for a lightweight redraw instead', () => {
    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    const prevented = dispatchCompleted({ id: '1', done: true, queued: false, repeats: true });

    // `dispatchEvent` answers `false` when any listener called `preventDefault()`.
    expect(prevented).toBe(false);
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy.mock.calls[0]?.[0]).toBe(window.location.href);
  });

  /**
   * ⚠️ THE DEFECT THIS PINS. A NON-repeating completion used to stop at the
   * `doneOverrides` overlay and never redraw — sound only on the premise
   * that "a completed card never leaves the board or reflows past it", which
   * `filters.hideDone` (`BoardHost.tsx:252`) breaks: with it on, the card
   * sat struck through in its column forever, in a view whose whole claim
   * is that it does not show completed work. The fix settles a completion
   * the SAME way the list does (`ListHost.tsx:1052-1065`) — the overlay for
   * the instant before the response, `redraw()` for what actually happens
   * once it lands — for every settled write, not just a repeating one.
   */
  it('a NON-repeating completion ALSO redraws now, in parity with ListHost.tsx — otherwise hideDone/a completion-keyed sort or grouping can never settle', () => {
    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    boardViewSpy.mockClear();
    const prevented = dispatchCompleted({ id: '1', done: true, queued: false, repeats: false });

    // The overlay still paints immediately — what stops the card flashing
    // back to unchecked while the redraw's response is in flight.
    const received = boardViewSpy.mock.calls[0]?.[0] as { columns: Array<{ tasks: Array<{ id: number; done: boolean }> }> };

    expect(received.columns[0].tasks[0].done).toBe(true);

    // And the redraw itself — the part that used to be skipped.
    expect(prevented).toBe(false);
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy.mock.calls[0]?.[0]).toBe(window.location.href);
  });

  /**
   * ⚠️ ROUND 6'S FIX ROUND — THE REDRAW IS QUIET, AND THE LIST CANNOT SETTLE
   * THE QUESTION. `ListHost.tsx`'s own `redraw()` takes no argument at all
   * (`ListHost.tsx:648`), so the parity that justified redrawing here says
   * nothing about `showProgress`. This board's own two sibling listeners do:
   * `tasks:task-deleted` and `tasks:task-restored` both call `redraw(true)`,
   * for the reason written at the delete — reconcile the props without
   * "showing navigation progress". A tick is the same kind of press, and the
   * loud call drew Inertia's progress bar across the page on every checkbox.
   */
  it('asks for the page QUIETLY — a checkbox tick must not flash the navigation progress bar, like the delete and restore listeners beside it', () => {
    draw({ tasks: [row({ id: 1 })], sections: [], laneOrder: [''], byArea: { '': lane([1]) } });

    dispatchCompleted({ id: '1', done: true, queued: false, repeats: false });

    // ⚠️ THE EDIT THAT MAKES THIS RED: `redraw()` instead of `redraw(true)`
    // in `onCompleted` — the loud call omits the key entirely.
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect((routerVisitSpy.mock.calls[0]?.[1] as { showProgress?: boolean }).showProgress).toBe(false);
  });

  /**
   * ⚠️ THE DEFECT THIS PINS, AND IT IS BOARD-ONLY. `deletedIds` has no twin
   * in `ListHost.tsx`, so the "parity with the list" that brought the redraw
   * to this listener never reached this case. A QUEUED (offline) card delete
   * is recorded in `deletedIds` and deliberately asks the server nothing —
   * there is no response coming that could settle it — and it must stay gone
   * until the outbox drains. Any redraw clears it: `fetch.redrawToken` flips
   * when the response lands and the render-phase reset empties all three
   * overlays. So ticking ANY card between an offline delete and the outbox
   * draining put the deleted card back on the board with its delete still
   * queued.
   *
   * ⚠️ WHAT IS DELIBERATELY NOT CLAIMED HERE: `restored`, `useMineLive`'s
   * re-ask and the created-card placement redraw all open the identical
   * window and are untouched. This closes the one path this round widened.
   */
  it('a settled completion does NOT redraw while an offline card delete is still in the outbox — the deleted card stays deleted', () => {
    draw({ tasks: [row({ id: 1 }), row({ id: 2 })], sections: [], laneOrder: [''], byArea: { '': lane([1, 2]) } });

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 1, mode: 'delete', queued: true } }));
    });

    expect(routerVisitSpy).not.toHaveBeenCalled();
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([2]);

    boardViewSpy.mockClear();
    dispatchCompleted({ id: '2', done: true, queued: false, repeats: false });

    // The overlay still paints — nothing about the guard touches it.
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks[0].done).toBe(true);

    // ⚠️ WATCHED RED — dropping the `!offlineDeletePending.current` guard
    // from `onCompleted` failed on exactly this line.
    //
    // ⚠️ AND WHAT IT PINS IS THE REQUEST, NOT THE RESURRECTION. `router.visit`
    // is a `vi.fn()` here, so no response ever lands and `fetch.redrawToken`
    // never flips — the card below stays gone under the mutation too. The
    // consequence of a token flip on `deletedIds` is already pinned, with a
    // real landed response, by "keeps a QUEUED (offline) card delete hidden
    // across an append" further down this file; what is missing without this
    // case is the step BEFORE it, that a tick asks for that response at all
    // while the delete is still queued.
    expect(routerVisitSpy).not.toHaveBeenCalled();
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([2]);
  });
});

describe('BoardHost — the reused hooks fire for real, not mocked', () => {
  it('renders without throwing when every reused hook (useMineSections, useMineTaskCreate, useMineLive, useMineRowMenu) runs for real', () => {
    const sections = [section(11)];

    expect(() => draw({ tasks: [row({ id: 1, canEdit: true })], sections, laneOrder: laneOrderFor(sections), byArea: { '': lane([1]), '11': lane([]) } })).not.toThrow();
    expect(screen.getByTestId('mine-board-view-mock')).toBeTruthy();
    expect(screen.getByTestId('mine-board-details-mock')).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// R1, stage 3's second fix round — the seam where `MineBoardColumn`'s own
// dedup (`committed`) and `useMineSections().renameSection()` meet.
// `BoardHost.tsx`'s own top docblock on `onRenameCommit` has the full
// story; this suite is the "add one" the fix contract asked for — there
// was no `onRenameCommit` test at all before this round.
// ─────────────────────────────────────────────────────────────────────────

describe('BoardHost — onRenameCommit (R1, stage 3\'s second fix round)', () => {
  const REQUEST_HEADERS = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-CSRF-TOKEN': '',
  };

  function shape(over: Partial<MineBoardColumnShape> = {}): MineBoardColumnShape {
    return { id: '11', name: 'Doing', hideKey: '11', isDone: false, ...over };
  }

  /**
   * ⚠️ THE EXACT BUG. `column` here is handed in EXACTLY as `MineBoardColumn`
   * would hand it — `shape.name` never changes across the two calls, because
   * this suite (like the real `BoardHost`) never reflects a rename back
   * into it. The OLD `onRenameCommit` re-ran `nameToSave(name, column.name)`
   * against that same, now-stale 'Doing' on the SECOND call and silently
   * dropped it.
   */
  it('posts a rename BACK to the page-load name — the old stale re-check used to drop this silently', async () => {
    const fetching = answering(200, { success: true });
    const sections = [section(11, { name: 'Doing' })];

    draw({ sections, laneOrder: laneOrderFor(sections) });

    const received = boardViewSpy.mock.calls[0]?.[0] as { onRenameCommit: (column: MineBoardColumnShape, name: string) => void };

    received.onRenameCommit(shape(), 'Doing Q');
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    received.onRenameCommit(shape(), 'Doing');
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(2));

    expect(fetching).toHaveBeenNthCalledWith(1, '/sections/11/update', { method: 'POST', headers: REQUEST_HEADERS, body: JSON.stringify({ name: 'Doing Q' }) });
    expect(fetching).toHaveBeenNthCalledWith(2, '/sections/11/update', { method: 'POST', headers: REQUEST_HEADERS, body: JSON.stringify({ name: 'Doing' }) });
  });

  it('posts exactly the name it is handed — url, method, headers and body, deep-equal', async () => {
    const fetching = answering(200, { success: true });
    const sections = [section(7, { name: 'Waiting on' })];

    draw({ sections, laneOrder: laneOrderFor(sections) });

    const received = boardViewSpy.mock.calls[0]?.[0] as { onRenameCommit: (column: MineBoardColumnShape, name: string) => void };

    received.onRenameCommit(shape({ id: '7', name: 'Waiting on', hideKey: '7' }), 'Waiting for review');
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect(fetching).toHaveBeenCalledWith('/sections/7/update', { method: 'POST', headers: REQUEST_HEADERS, body: JSON.stringify({ name: 'Waiting for review' }) });
  });

  it('does nothing for a derived-bucket column (id === null) — no section behind it to rename', () => {
    const fetching = answering(200, { success: true });

    draw();

    const received = boardViewSpy.mock.calls[0]?.[0] as { onRenameCommit: (column: MineBoardColumnShape, name: string) => void };

    received.onRenameCommit(shape({ id: null, name: 'Urgent', hideKey: 'urgent' }), 'Urgent!');

    expect(fetching).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// R5, stage 3's second fix round — the column ⋯ menu never closed on an
// outside press. `closeOutsideColumnMenus`'s own top comment, above
// `BoardHost` in the source file, has the full reasoning (why Tier A
// cannot do this itself, and why there is no working precedent on the list
// to copy). Three layers here, deliberately: the pure decision against
// hand-built DOM, the SAME decision against the REAL `MineBoardColumn` (so
// a marker that drifted from what this function assumes would be caught —
// C5's own trap, stage 3's first review), and `BoardHost`'s own effect
// actually wiring a real `document` listener to it.
// ─────────────────────────────────────────────────────────────────────────

describe('columnMenuShift — keep the popup inside the visible board viewport', () => {
  it('moves a No section popup right when its left edge is clipped behind the rail', () => {
    expect(columnMenuShift({ left: 42, right: 252 }, { left: 96, right: 900 })).toBe(54);
  });

  it('moves a popup left at the far edge and leaves an already visible popup still', () => {
    expect(columnMenuShift({ left: 760, right: 970 }, { left: 96, right: 900 })).toBe(-70);
    expect(columnMenuShift({ left: 200, right: 410 }, { left: 96, right: 900 })).toBe(0);
  });

  it('measures the mounted Tier A markers and applies the correction to the real popup node', () => {
    const scope = document.createElement('div');
    scope.setAttribute('data-mine-board-scope', '');
    const panel = document.createElement('div');
    panel.setAttribute('data-mine-column-menu', '');
    scope.appendChild(panel);
    document.body.appendChild(scope);
    vi.spyOn(scope, 'getBoundingClientRect').mockReturnValue({ left: 96, right: 900, width: 804 } as DOMRect);
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ left: 42, right: 252, width: 210 } as DOMRect);

    placeOpenColumnMenus();

    expect(panel.style.transform).toBe('translateX(54px)');
    scope.remove();
  });
});

describe('closeOutsideColumnMenus — the pure decision, against hand-built DOM', () => {
  function fixture(): { anchor: HTMLElement; trigger: HTMLElement; panel: HTMLElement } {
    const anchor = document.createElement('div');
    const trigger = document.createElement('div');

    trigger.setAttribute('aria-haspopup', 'true');

    const panel = document.createElement('div');

    panel.setAttribute('data-mine-column-menu', '');
    anchor.appendChild(trigger);
    anchor.appendChild(panel);
    document.body.appendChild(anchor);

    return { anchor, trigger, panel };
  }

  it('clicks the trigger — closing the menu — when the target is OUTSIDE the anchor', () => {
    const { trigger } = fixture();
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);

    const outside = document.createElement('div');

    document.body.appendChild(outside);
    closeOutsideColumnMenus(outside);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the target is inside the panel — a press on the menu\'s own content', () => {
    const { trigger, panel } = fixture();
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);

    const insidePanel = document.createElement('div');

    panel.appendChild(insidePanel);
    closeOutsideColumnMenus(insidePanel);

    expect(clicked).not.toHaveBeenCalled();
  });

  it('does nothing when the target IS the trigger — a re-click toggles through its own onPress, not through this', () => {
    const { trigger } = fixture();
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);
    closeOutsideColumnMenus(trigger);

    expect(clicked).not.toHaveBeenCalled();
  });

  it('does nothing at all when no menu is open', () => {
    expect(() => closeOutsideColumnMenus(document.body)).not.toThrow();
  });

  it('a null target closes every open menu — PointerEvent.target is nullable in the DOM types, and this must not throw on it', () => {
    const { trigger } = fixture();
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);
    closeOutsideColumnMenus(null);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('closes every open menu the target is outside of, when more than one happens to be open at once', () => {
    const first = fixture();
    const second = fixture();
    const firstClicked = vi.fn();
    const secondClicked = vi.fn();

    first.trigger.addEventListener('click', firstClicked);
    second.trigger.addEventListener('click', secondClicked);

    const outside = document.createElement('div');

    document.body.appendChild(outside);
    closeOutsideColumnMenus(outside);

    expect(firstClicked).toHaveBeenCalledTimes(1);
    expect(secondClicked).toHaveBeenCalledTimes(1);
  });
});

describe('closeOutsideColumnMenus against the REAL MineBoardColumn — guards against a marker that matches nothing (C5)', () => {
  const CHROME: MineBoardColumnChrome = {
    addSection: 'Add section',
    addTask: 'Add task',
    sectionAddTask: 'Add',
    columnActions: 'Column actions',
    dragHint: 'Drag',
    sectionName: 'Section name',
    doneSection: 'Done column',
    moveColumn: 'Move column',
    moveLeft: 'Move left',
    moveRight: 'Move right',
    hideLane: 'Hide',
    hideLaneLast: 'Cannot hide the last column',
  };

  const VOCAB: MineCardVocabulary = {
    markComplete: 'Mark complete',
    markIncomplete: 'Mark incomplete',
    rowMenu: 'More actions',
    priorityUrgent: 'Urgent',
    repeats: 'Repeat',
    subtasks: 'Sub-tasks',
  };

  it('a real open menu closes on a real outside press, through the real trigger\'s own onPress', () => {
    const onMenuOpenChange = vi.fn();

    render(
      <MineBoardColumn
        column={{ id: '4', name: 'Doing', hideKey: '4', isDone: false }}
        tasks={[]}
        index={0}
        putAway={false}
        canEdit
        mayMoveColumns
        chrome={CHROME}
        descriptionLabel="Section description"
        wipTooltip={null}
        cardVocabulary={VOCAB}
        icon={(g) => <i className={g} />}
        hideDisabled={false}
        onHide={vi.fn()}
        onOpenTask={vi.fn()}
        onRowMenu={vi.fn()}
        onToggleDone={vi.fn()}
        onMenuOpenChange={onMenuOpenChange}
        testID="col"
      />
    );

    fireEvent.click(screen.getByTestId('col-menu-button'));

    expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
    expect(document.querySelector('[data-mine-column-menu]')).toBeTruthy();

    const outside = document.createElement('div');

    document.body.appendChild(outside);
    // ⚠️ WRAPPED IN `act()` — `closeOutsideColumnMenus` calls `.click()`
    // directly on the DOM node, outside `fireEvent`'s own `act()` wrapper,
    // so the `setMenuOpen(false)` that click triggers needs this to flush
    // before the assertions below read the DOM.
    act(() => closeOutsideColumnMenus(outside));

    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);
    expect(document.querySelector('[data-mine-column-menu]')).toBeNull();
  });

  it('leaves the menu open on a press INSIDE it — clicking Hide, not the trigger', () => {
    const onMenuOpenChange = vi.fn();
    const onHide = vi.fn();

    render(
      <MineBoardColumn
        column={{ id: '4', name: 'Doing', hideKey: '4', isDone: false }}
        tasks={[]}
        index={0}
        putAway={false}
        canEdit
        mayMoveColumns
        chrome={CHROME}
        descriptionLabel="Section description"
        wipTooltip={null}
        cardVocabulary={VOCAB}
        icon={(g) => <i className={g} />}
        hideDisabled={false}
        onHide={onHide}
        onOpenTask={vi.fn()}
        onRowMenu={vi.fn()}
        onToggleDone={vi.fn()}
        onMenuOpenChange={onMenuOpenChange}
        testID="col"
      />
    );

    fireEvent.click(screen.getByTestId('col-menu-button'));
    // A pointerdown inside the panel — the shape the real listener sees —
    // must not close it before the press even reaches Hide's own onPress.
    closeOutsideColumnMenus(screen.getByTestId('col-menu-hide'));

    expect(document.querySelector('[data-mine-column-menu]')).toBeTruthy();
    expect(onHide).not.toHaveBeenCalled();
  });
});

describe('BoardHost — wires closeOutsideColumnMenus to a real document pointerdown (R5)', () => {
  /** A bare DOM node carrying exactly what `MineBoardColumn.tsx` renders for an open menu — standing in for the real component this file's own `MineBoardView` mock does not render. */
  function stubOpenColumnMenu(): { trigger: HTMLElement } {
    const anchor = document.createElement('div');
    const trigger = document.createElement('div');

    trigger.setAttribute('aria-haspopup', 'true');

    const panel = document.createElement('div');

    panel.setAttribute('data-mine-column-menu', '');
    anchor.appendChild(trigger);
    anchor.appendChild(panel);
    document.body.appendChild(anchor);

    return { trigger };
  }

  it('a real pointerdown outside an open menu closes it', () => {
    draw();

    const { trigger } = stubOpenColumnMenu();
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);

    const outside = document.createElement('div');

    document.body.appendChild(outside);
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('a pointerdown on the trigger itself does not fight with its own click', () => {
    draw();

    const { trigger } = stubOpenColumnMenu();
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);
    trigger.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(clicked).not.toHaveBeenCalled();
  });

  it('stops listening once unmounted', () => {
    const { unmount } = draw();

    unmount();

    const { trigger } = stubOpenColumnMenu();
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);

    const outside = document.createElement('div');

    document.body.appendChild(outside);
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(clicked).not.toHaveBeenCalled();
  });
});


describe('board creation controls render real inline composers', () => {
  it.each(['head', 'foot'])('%s add places its one composer after existing cards and creates at the end', async (control) => {
    realBoard.current = true;
    const fetching = answering(200, { success: true, task_id: 9001 });
    draw({ sections: [section(11)], laneOrder: ['', '11'], tasks: [row({ id: 1 }), row({ id: 2 })], byArea: { '': lane([]), '11': lane([1, 2]) } });
    const column = document.querySelector('[data-mine-board-column][data-section-id="11"]')!;
    fireEvent.click(column.querySelector(control === 'head' ? '[data-lane-add]' : '[data-testid$="foot-add"]')!);
    const composer = screen.getByTestId('mine-board-composer');
    const cards = column.querySelectorAll('[data-task-row][data-task-id]');
    expect(cards).toHaveLength(2);
    expect(cards[1].compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(composer, { target: { value: 'Last card' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await vi.waitFor(() => expect(routerVisitSpy).toHaveBeenCalled());
    expect(fetching).toHaveBeenCalledTimes(1);
    expect(JSON.parse((fetching.mock.calls as unknown as [string, RequestInit][])[0][1].body as string)).toMatchObject({ title: 'Last card', section_id: 11 });
  });

  it.each(['above', 'below'])('composes %s a card and saves the chosen position before refreshing', async (side) => {
    realBoard.current = true;
    const fetching = answering(200, { success: true, task_id: 9001 });
    draw({ sections: [section(11)], laneOrder: ['', '11'], tasks: [row({ id: 1 }), row({ id: 2 }), row({ id: 3 })], byArea: { '': lane([]), '11': lane([1, 2, 3]) } });
    const column = document.querySelector('[data-mine-board-column][data-section-id="11"]')!;
    const card = column.querySelector('[data-task-id="2"]')!;
    const request = new CustomEvent('tasks:compose-beside', { bubbles: true, cancelable: true, detail: { before: side === 'above' } });
    act(() => { card.dispatchEvent(request); });
    expect(request.defaultPrevented).toBe(true);
    const composer = screen.getByTestId('mine-board-composer');
    const zone = column.querySelector('[data-tasks-dropzone]')!;
    expect(Array.from(zone.children).map(child => child.getAttribute('data-task-id') ?? 'composer')).toEqual(side === 'above' ? ['1', 'composer', '2', '3'] : ['1', '2', 'composer', '3']);
    fireEvent.change(composer, { target: { value: 'Between cards' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await vi.waitFor(() => expect(routerVisitSpy).toHaveBeenCalled());
    const calls = fetching.mock.calls as unknown as [string, RequestInit][];
    expect(calls).toHaveLength(2);
    expect(new Headers(calls[0][1].headers).get('X-Offline-Queue')).toBeNull();
    expect(calls[1][0]).toBe('/mine/items/9001/place');
    expect(JSON.parse(calls[1][1].body as string)).toEqual({ section_id: 11, before_id: side === 'above' ? '2' : '3', after_id: side === 'above' ? '1' : '2' });
  });

  it('below the last visible card saves its anchor so hidden cards cannot displace it', async () => {
    realBoard.current = true;
    const fetching = answering(200, { success: true, task_id: 9001 });
    draw({ sections: [section(11)], laneOrder: ['', '11'], tasks: [row({ id: 1 })], byArea: { '': lane([]), '11': lane([1]) } });
    const card = document.querySelector('[data-task-id="1"]')!;
    act(() => { card.dispatchEvent(new CustomEvent('tasks:compose-beside', { bubbles: true, cancelable: true, detail: { before: false } })); });
    const composer = screen.getByTestId('mine-board-composer');
    expect(card.nextElementSibling?.contains(composer)).toBe(true);
    fireEvent.change(composer, { target: { value: 'Last' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await vi.waitFor(() => expect(routerVisitSpy).toHaveBeenCalled());
    const calls = fetching.mock.calls as unknown as [string, RequestInit][];
    expect(calls).toHaveLength(2);
    expect(new Headers(calls[0][1].headers).get('X-Offline-Queue')).toBeNull();
    expect(calls[1][0]).toBe('/mine/items/9001/place');
    expect(JSON.parse(calls[1][1].body as string)).toMatchObject({ after_id: '1', before_id: null });
  });

  it('on a BOARD the freshly composed card is placed through /items/{id}/move, naming the board', async () => {
    // ⚠️ THE COMPOSER'S PLACEMENT AND THE DRAG'S ARE ONE DECISION. They must
    // address the same table or a card created between two others lands
    // somewhere only its author can see: `/mine/items/{id}/place` writes
    // `mine_links`, person-scoped, while the board draws `space_links`.
    realBoard.current = true;
    const fetching = answering(200, { success: true, task_id: 9001 });
    drawOnBoard({ pickerSpaceId: 7, sections: [section(11)], laneOrder: ['', '11'], tasks: [row({ id: 1 }), row({ id: 2 }), row({ id: 3 })], byArea: { '': lane([]), '11': lane([1, 2, 3]) } });
    const column = document.querySelector('[data-mine-board-column][data-section-id="11"]')!;
    const card = column.querySelector('[data-task-id="2"]')!;
    act(() => { card.dispatchEvent(new CustomEvent('tasks:compose-beside', { bubbles: true, cancelable: true, detail: { before: true } })); });
    const composer = screen.getByTestId('mine-board-composer');
    fireEvent.change(composer, { target: { value: 'Between cards' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await vi.waitFor(() => expect(routerVisitSpy).toHaveBeenCalled());
    const calls = fetching.mock.calls as unknown as [string, RequestInit][];
    expect(calls).toHaveLength(2);
    expect(calls[1][0]).toBe('/items/9001/move');
    expect(JSON.parse(calls[1][1].body as string)).toEqual({ section_id: 11, before_id: '2', after_id: '1', space_id: 7 });
  });

  it('the footer returns a relative composer to the end of the column', () => {
    realBoard.current = true;
    draw({ sections: [section(11)], laneOrder: ['', '11'], tasks: [row({ id: 1 }), row({ id: 2 })], byArea: { '': lane([]), '11': lane([1, 2]) } });
    const column = document.querySelector('[data-mine-board-column][data-section-id="11"]')!;
    const card = column.querySelector('[data-task-id="1"]')!;
    act(() => { card.dispatchEvent(new CustomEvent('tasks:compose-beside', { bubbles: true, cancelable: true, detail: { before: true } })); });
    fireEvent.click(column.querySelector('[data-testid$="foot-add"]')!);
    expect(column.querySelector('[data-task-id="2"]')!.nextElementSibling?.contains(screen.getByTestId('mine-board-composer'))).toBe(true);
    fireEvent.keyDown(screen.getByTestId('mine-board-composer'), { key: 'Escape' });
    expect(screen.queryByTestId('mine-board-composer')).toBeNull();
  });

  it('opens from both add controls, supports Escape, and submits to the chosen section', async () => {
    realBoard.current = true;
    const fetching = answering(200, { success: true, task_id: 9001 });
    draw({ sections: [section(11)], laneOrder: ['', '11'], byArea: { '': lane([]), '11': lane([]) } });
    const column = document.querySelector('[data-mine-board-column][data-section-id="11"]')!;
    fireEvent.click(column.querySelector('[data-lane-add]')!);
    expect(screen.getByTestId('mine-board-composer')).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId('mine-board-composer'), { key: 'Escape' });
    expect(screen.queryByTestId('mine-board-composer')).toBeNull();
    fireEvent.click(column.querySelector('[data-testid$="foot-add"]')!);
    fireEvent.change(screen.getByTestId('mine-board-composer'), { target: { value: 'Board draft' } });
    fireEvent.keyDown(screen.getByTestId('mine-board-composer'), { key: 'Enter' });
    await vi.waitFor(() => expect(fetching).toHaveBeenCalled());
    const body = JSON.parse((fetching.mock.calls as unknown as [string, RequestInit][])[0][1].body as string);
    expect(body).toMatchObject({ title: 'Board draft', section_id: 11 });
  });

  it('offers Add task here on blank column space', () => {
    realBoard.current = true;
    draw({ sections: [section(11)], laneOrder: ['', '11'], byArea: { '': lane([]), '11': lane([]) } });
    const column = document.querySelector('[data-mine-board-column][data-section-id="11"]')!;
    fireEvent.contextMenu(column.querySelector('[data-tasks-dropzone]')!, { clientX: 50, clientY: 70 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'add_task_here' }));
    expect(column.contains(screen.getByTestId('mine-board-composer'))).toBe(true);
  });

  it('creates sections inline without opening a prompt', async () => {
    realBoard.current = true;
    const fetching = answering(200, { success: true, section_id: 99 });
    const prompt = vi.spyOn(window, 'prompt');
    draw();
    fireEvent.click(screen.getByText('Add section'));
    const field = screen.getByTestId('mine-board-section-composer');
    fireEvent.change(field, { target: { value: 'New lane' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await vi.waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(JSON.parse((fetching.mock.calls as unknown as [string, RequestInit][])[0][1].body as string)).toMatchObject({ name: 'New lane' });
    expect(prompt).not.toHaveBeenCalled();
  });
});

describe('board deletion without document navigation', () => {
  it.each([false, true])('removes the card through React and only reasks online (queued: %s)', queued => {
    draw({ tasks: [row({ id: 1 }), row({ id: 2 })], byArea: { '': lane([1, 2]) }, fetchMoreOnly: ['mine'] });
    const event = new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 1, mode: 'delete', queued } });
    act(() => { document.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
    const props = boardViewSpy.mock.lastCall![0];
    expect(props.columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([2]);
    if (queued) expect(routerVisitSpy).not.toHaveBeenCalled();
    else expect(routerVisitSpy).toHaveBeenCalledWith(window.location.href, {
      only: ['mine'], showProgress: false, preserveUrl: true, preserveScroll: true, preserveState: true,
    });
  });

  it.each(['delete', 'promote'])('queued %s respects descendants even across a hidden intermediate parent', mode => {
    draw({ tasks: [row({ id: 1 }), row({ id: 3, deletionAncestorIds: [2, 1] }), row({ id: 4 })], byArea: { '': lane([1, 3, 4]) } });
    act(() => { document.dispatchEvent(new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 1, mode, queued: true } })); });
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual(mode === 'promote' ? [3, 4] : [4]);
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('queued cascade preserves an independently listed branch', () => {
    draw({ tasks: [row({ id: 1 }), row({ id: 2 }), row({ id: 3, deletionAncestorIds: [2] })], byArea: { '': lane([1, 2, 3]) } });
    act(() => { document.dispatchEvent(new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 1, mode: 'delete', queued: true } })); });
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([2, 3]);
  });

  it('reconciles stale initial cards when a persisted delete queue finishes replaying', () => {
    draw({ tasks: [row({ id: 1 })], byArea: { '': lane([1]) }, fetchMoreOnly: ['mine'] });
    expect(routerVisitSpy).not.toHaveBeenCalled();
    expect(document.querySelector('.is-outbox-pending')).toBeNull();
    act(() => { document.dispatchEvent(new CustomEvent('sentient:outbox-changed', { detail: { pending: 1, parked: false } })); });
    expect(routerVisitSpy).not.toHaveBeenCalled();
    act(() => { document.dispatchEvent(new CustomEvent('sentient:outbox-changed', { detail: { pending: 0, parked: false } })); });
    expect(routerVisitSpy).toHaveBeenCalledExactlyOnceWith(window.location.href, {
      only: ['mine'], showProgress: false, preserveUrl: true, preserveScroll: true, preserveState: true,
    });
  });

  it('removes assigned cards and adopts Undo without the legacy reload fallback', () => {
    const mounted = draw({ assignedGroup: { tasks: [row({ id: 5 })] } });
    act(() => { document.dispatchEvent(new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 5, queued: true } })); });
    expect(boardViewSpy.mock.lastCall![0].assigned.tasks).toEqual([]);
    const restored = new CustomEvent('tasks:task-restored', { cancelable: true });
    act(() => { document.dispatchEvent(restored); });
    expect(restored.defaultPrevented).toBe(true);
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    mounted.unmount();
    expect(document.dispatchEvent(new CustomEvent('tasks:task-restored', { cancelable: true }))).toBe(true);
  });

  it('accepts authoritative cascade/promotion data after the quiet update', () => {
    const mounted = draw({ tasks: [row({ id: 1 }), row({ id: 2 })], byArea: { '': lane([1, 2]) } });
    act(() => { document.dispatchEvent(new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 1, queued: false } })); });
    mounted.rerender(<TestBoardHost page={basePage({ tasks: [], byArea: { '': lane([]) } })} icon={g => <i className={g} />} />);
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks).toEqual([]);
  });
});


it('adopts deletion from a drawer even when its task is outside the loaded board page', () => {
  draw();
  const event = new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 900, queued: false } });
  act(() => { document.dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(true);
  expect(routerVisitSpy).toHaveBeenCalledTimes(1);
});

// ─────────────────────────────────────────────────────────────────────────
// Stage 5b — the board's fetch-more. `list` and `board` are the only two
// views `MyTasksController::mine()` ever hands a `MyTaskWindow`, and the
// board is the one whose merge has a shape of its own: `byArea` is a MAP
// merged lane by lane and `laneOrder` is a de-duplicated union, neither of
// which survives the plain prop replacement a partial response performs.
// ─────────────────────────────────────────────────────────────────────────

/**
 * `MineWire::fetchMoreOnly('board')`, VERBATIM — G6's fix, and the reason it
 * is a named constant rather than a literal inside one fixture.
 *
 * Every fetch-more fixture in this suite used to hand-write a five-key list
 * (`['tasks', 'byArea', 'laneOrder', 'cursor', 'hasMore']`). The server never
 * sends that: `fetchMoreOnly()` is `PROPS_BY_VIEW['board']` ∪ the
 * `MERGED_KEYS` that ride in `COMMON_KEYS` ∪ `REPLACED_KEYS`, twenty-seven
 * keys, and `foldFetchedPage()` folds a key ONLY if this list named it. So
 * `repeats`, `blocked`, `people`, `fieldValues` and `spaces` — five of the
 * dictionaries `MineWire::MERGED_KEYS` exists for — were folded by NO test in
 * this file, on either host, and a suite that never asked for them could not
 * see what the fold does to them.
 *
 * Read off the real method (`php -r 'MineWire::fetchMoreOnly("board")'`)
 * rather than assembled by hand from the constants, so a key added to
 * `PROPS_BY_VIEW['board']` later shows up here as a diff rather than as
 * silence.
 */
const BOARD_FETCH_MORE_ONLY = [
  'tasks', 'assignedGroup', 'people', 'sections', 'byArea', 'laneOrder',
  'fields', 'fieldValues', 'colourMap', 'assignable', 'pickerSpaceId',
  'repeats', 'blocked', 'hiddenLanes',
  'cardDetailChoices', 'cardDetails', 'cardEveryone', 'canSetDefault',
  'spaces',
  'cursor', 'hasMore', 'truncated', 'total', 'ownSummary', 'assignedSummary',
  'ceiling', 'displayCap',
];

describe('stage 5b — the board’s fetch-more', () => {
  const PAGED: Partial<MineBoardProps> = {
    tasks: [row({ id: 1 })],
    byArea: { '': lane([1]) },
    laneOrder: [''],
    hasMore: true,
    cursor: 'after-258',
    // ⚠️ THE REAL SET — see `BOARD_FETCH_MORE_ONLY`'s own docblock.
    fetchMoreOnly: BOARD_FETCH_MORE_ONLY,
    // The five dictionaries the old five-key list never asked for, given real
    // page-1 values so a page-2 response can be seen to ADD to them rather
    // than replace them. `repeats` is a LIST of ids and `spaces` a LIST of
    // boards; `blocked`, `people` and `fieldValues` are id-keyed maps.
    repeats: [1],
    blocked: { 1: 2 },
    people: { 5: { name: 'Ada', initials: 'A' } },
    spaces: [{ id: 1, name: 'My tasks', tenant_id: 1, personal: true }],
  };

  function pagedPage(over: Partial<MineBoardProps> = {}) {
    return basePage({ ...PAGED, ...over, truncatedNote: 'Showing the first 258 tasks' } as Partial<MineBoardProps>);
  }

  function drawPaged(over: Partial<MineBoardProps> = {}) {
    return render(<TestBoardHost page={pagedPage(over)} icon={(g) => <i className={g} />} />);
  }

  /** The visit's own callbacks, off the one call the control made. */
  function sentOptions(call = 0): { onSuccess: (response: { props: unknown }) => void; onFinish: () => void } {
    return (routerVisitSpy.mock.calls[call] as [string, Record<string, unknown>])[1] as never;
  }

  it('sends the cursor, the response’s own `only`, and this url', () => {
    drawPaged();

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);

    const [url, sent] = routerVisitSpy.mock.calls[0] as [string, Record<string, unknown>];

    // `redraw()` on this same file sends the SAME `only` list with no `data`.
    // The cursor is the only thing on the wire that tells an append from a
    // redraw — lose it and the reader is pinned to page 1 forever.
    expect(url).toBe(window.location.href);
    expect(sent.data).toEqual({ cursor: 'after-258' });
    expect(sent.only).toEqual(BOARD_FETCH_MORE_ONLY);
    expect(sent.preserveUrl).toBe(true);
    expect(sent.preserveScroll).toBe(true);
    expect(sent.preserveState).toBe(true);
  });

  it('names the control for the reader — on a board this is the only thing that says the board is cut short', () => {
    drawPaged();

    // ⚠️ THE BOARD HAS NEVER DRAWN A TRUNCATION NOTICE AT ALL (`BoardHost.tsx`'s
    // own comment beside this control), so this label is the reader's entire
    // disclosure that their board holds only the first `MineWire::PAGE_SIZE`
    // cards. `window.PijuT` is the identity function in this file, so the
    // rendered text IS the `js` key — which is also what proves the control
    // reads `t('fetch_more')` rather than a hard-coded English string.
    expect(screen.getByTestId('mine-board-fetch-more').textContent).toContain('fetch_more');
  });

  it('APPENDS page 2’s cards into the lane page 1 already drew', () => {
    const mounted = drawPaged();

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    const second = basePage({
      ...PAGED,
      tasks: [row({ id: 2 })],
      byArea: { '': lane([2]) },
      hasMore: false,
      cursor: null,
    } as Partial<MineBoardProps>);
    const sent = sentOptions();

    act(() => {
      mounted.rerender(<TestBoardHost page={second} icon={(g) => <i className={g} />} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });

    // If this regresses: the lane holds page 2's card ALONE — a shallow prop
    // replacement, which is what a container that does not merge `byArea`
    // lane by lane produces.
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([1, 2]);
    expect(screen.queryByTestId('mine-board-fetch-more')).toBeNull();
  });

  it('unions `laneOrder` rather than replacing it, keeping page 1’s columns and adding page 2’s', () => {
    const mounted = drawPaged({
      sections: [section(7), section(8)],
      laneOrder: ['', '7'],
      byArea: { '': lane([1]), '7': lane([]) },
    });

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    const second = basePage({
      ...PAGED,
      sections: [section(7), section(8)],
      tasks: [row({ id: 2 })],
      byArea: { '8': lane([2]) },
      laneOrder: ['', '8'],
    } as Partial<MineBoardProps>);
    const sent = sentOptions();

    act(() => {
      mounted.rerender(<TestBoardHost page={second} icon={(g) => <i className={g} />} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });

    const keys = boardViewSpy.mock.lastCall![0].columns.map((entry: { column: { hideKey: string } }) => entry.column.hideKey);

    // If this regresses in one direction the board loses column 7 the moment
    // the reader pages; in the other it grows a SECOND unsectioned column,
    // because page 2 restates `''` and a blind append keeps both.
    expect(keys).toEqual(['', '7', '8']);
  });

  it('refuses a second fetch while one is in flight', () => {
    drawPaged();

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));
    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
  });

  it('drops everything accumulated when a redraw re-cuts page 1 underneath it', () => {
    const mounted = drawPaged();

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    const second = basePage({ ...PAGED, tasks: [row({ id: 2 })], byArea: { '': lane([2]) } } as Partial<MineBoardProps>);
    const sent = sentOptions();

    act(() => {
      mounted.rerender(<TestBoardHost page={second} icon={(g) => <i className={g} />} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });

    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([1, 2]);

    // A redraw — this file's own, which asks for the board FROM THE TOP.
    const redrawn = basePage({ ...PAGED, tasks: [row({ id: 9 })], byArea: { '': lane([9]) } } as Partial<MineBoardProps>);

    act(() => { mounted.rerender(<TestBoardHost page={redrawn} icon={(g) => <i className={g} />} />); });

    // If this regresses: cards cut under the old order sit beneath cards cut
    // under the new one, in an order neither query ever produced.
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([9]);
  });

  it('is not drawn at all where the response holds every card', () => {
    drawPaged({ hasMore: false, cursor: null });

    expect(screen.queryByTestId('mine-board-fetch-more')).toBeNull();
  });

  /**
   * ⚠️ G1 — THE ONE THAT MATTERS, AND IT ASSERTS THE STATE, NOT THE TOKEN.
   * A token's identity holding is a mechanism; what a reader loses when it
   * does not is a card they deleted coming back. `tasks:task-deleted` with
   * `queued: true` is the OFFLINE delete: `BoardHost` records the id in
   * `deletedIds` and deliberately makes no request (`if (!queued)
   * redraw(true)`), because there is no server to reconcile against yet. The
   * card must stay gone until something actually settles it.
   *
   * Before the fix, `lastPage !== page` cleared `deletedIds` on any new
   * `page` object — and a fetch-more fold builds one — so pressing "Load
   * more" brought the card back with its delete still in the outbox.
   */
  it('keeps a QUEUED (offline) card delete hidden across an append — the fold is not a redraw', () => {
    const mounted = drawPaged({ tasks: [row({ id: 1 }), row({ id: 2 })], byArea: { '': lane([1, 2]) } });

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:task-deleted', { cancelable: true, detail: { id: 1, mode: 'delete', queued: true } }));
    });

    // The offline delete is settled in the browser and asked the server
    // nothing — there is no response coming that could restore this card.
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([2]);
    expect(routerVisitSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    const second = basePage({
      ...PAGED,
      tasks: [row({ id: 3 })],
      byArea: { '': lane([3]) },
      hasMore: false,
      cursor: null,
    } as Partial<MineBoardProps>);
    const sent = sentOptions();

    act(() => {
      mounted.rerender(<TestBoardHost page={second} icon={(g) => <i className={g} />} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });

    // If this regresses: card 1 is back on the board with its delete still
    // sitting in the outbox, waiting to remove it again the moment the
    // reader is online.
    expect(boardViewSpy.mock.lastCall![0].columns[0].tasks.map((card: { id: number }) => card.id)).toEqual([2, 3]);
  });

  /**
   * G1's mechanism, stated once beside the state assertion above:
   * `useMineLanes` is handed the SAME token this host clears its own overlays
   * on, so a pending Move survives an append and is dropped by a redraw.
   * `useMineLanes.ts`'s own docblock asks the caller for exactly this and
   * says the promise is the caller's to keep.
   */
  it('hands useMineLanes a redraw token an append leaves alone and a redraw changes', () => {
    const mounted = drawPaged();
    const tokenAtFirstPaint = (useMineLanesSpy.mock.lastCall![0] as { redrawToken: unknown }).redrawToken;

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    const second = basePage({ ...PAGED, tasks: [row({ id: 2 })], byArea: { '': lane([2]) }, hasMore: false, cursor: null } as Partial<MineBoardProps>);
    const sent = sentOptions();

    act(() => {
      mounted.rerender(<TestBoardHost page={second} icon={(g) => <i className={g} />} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });

    // An append is not a redraw: the lane hook must not drop a pending Move
    // because the reader asked for more cards.
    expect((useMineLanesSpy.mock.lastCall![0] as { redrawToken: unknown }).redrawToken).toBe(tokenAtFirstPaint);

    const redrawn = basePage({ ...PAGED, tasks: [row({ id: 9 })], byArea: { '': lane([9]) } } as Partial<MineBoardProps>);

    act(() => { mounted.rerender(<TestBoardHost page={redrawn} icon={(g) => <i className={g} />} />); });

    // ...and a response this host did not ask for still moves it, or a stale
    // order outlives its own write.
    expect((useMineLanesSpy.mock.lastCall![0] as { redrawToken: unknown }).redrawToken).not.toBe(tokenAtFirstPaint);
  });

  /**
   * ⚠️ G6 — THE STRUCTURAL GAP, AS ONE TEST. `MineWire::MERGED_KEYS` holds
   * two keys that are LISTS on the wire, not id-keyed maps: `repeats`
   * (`number[]`, `props.ts:1496`) and `spaces` (`MineSpaceListItem[]`,
   * `completeSpaces()`'s own `array<int, array{...}>` return). Every
   * fetch-more fixture in this file used to hand-write a five-key `only`
   * list that named neither, so no test in 278 ever folded them — and
   * `BoardHost.tsx:1140` reads `page.repeats.includes(row.id)` on every card
   * it draws.
   *
   * Asserted on the rendered card rather than on the folded object, because
   * the failure is not a wrong value: it is `TypeError: page.repeats.includes
   * is not a function`, thrown while rendering, on the reader's first press
   * of "Load more".
   */
  it('folds the list-shaped merged dictionaries without destroying them — repeats survives an append', () => {
    const mounted = drawPaged();

    fireEvent.click(screen.getByTestId('mine-board-fetch-more'));

    const second = basePage({
      ...PAGED,
      tasks: [row({ id: 2 })],
      byArea: { '': lane([2]) },
      repeats: [2],
      blocked: { 2: 1 },
      spaces: [{ id: 7, name: 'A board only page two names', tenant_id: 1 }],
      hasMore: false,
      cursor: null,
    } as Partial<MineBoardProps>);
    const sent = sentOptions();

    act(() => {
      mounted.rerender(<TestBoardHost page={second} icon={(g) => <i className={g} />} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });

    const cards = boardViewSpy.mock.lastCall![0].columns[0].tasks as Array<{ id: number; repeats: boolean; blockedCount: number }>;

    // Page 1's card keeps the repeat page 1 declared, and page 2's card
    // carries its own — a union, exactly as `blocked` (a real map) gets for
    // free. If `repeats` is folded as a map it becomes `{}` and this render
    // throws before it can reach either assertion.
    expect(cards.map((card) => [card.id, card.repeats])).toEqual([[1, true], [2, true]]);
    expect(cards.map((card) => card.blockedCount)).toEqual([2, 1]);
  });
});

/**
 * ⚠️ THE BOARD'S TRUNCATION NOTE — NEW, G3 as settled with the user, and the
 * second half of a discrepancy the list has had answered since stage 1.
 *
 * Three states, identical to `ListHost`'s:
 *
 *   hasMore + a cursor   → the "Load more tasks" control, NO note.
 *   hasMore, NO cursor   → the DISPLAY CAP. No control (`canFetchMore`
 *                          requires a cursor), and the NOTE — the one state
 *                          where cards exist that no amount of pressing can
 *                          reach.
 *   hasMore false        → neither.
 *
 * Before this the board drew NOTHING in the middle state: a reader whose
 * board was cut at `MineWire::DISPLAY_CAP` simply saw fewer cards and was
 * told nothing at all.
 */
describe('the board’s truncation note — the three paging states', () => {
  /** `lang/en/app.php`'s own `js.tasks_truncated`, with `:count` substituted the way `PijuT` does it. The suite-wide stub is the identity function, which would make every assertion below read the KEY rather than the copy. */
  function stubTruncationCopy(): void {
    (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) => {
      if (key === 'tasks_truncated') {
        return `Showing the first ${params?.count ?? ':count'} tasks. Narrow the list with a filter or a search to see the rest.`;
      }

      return key;
    };
  }

  function drawBoard(over: Partial<MineBoardProps> = {}) {
    stubTruncationCopy();

    return render(
      <TestBoardHost
        page={basePage({ tasks: [row({ id: 1 })], byArea: { '': lane([1]) }, laneOrder: [''], ...over })}
        icon={(g) => <i className={g} />}
      />
    );
  }

  it('offers the control and draws no note while a cursor can still reach more', () => {
    drawBoard({ hasMore: true, cursor: 'after-258', truncated: false, fetchMoreOnly: BOARD_FETCH_MORE_ONLY });

    expect(screen.getByTestId('mine-board-fetch-more')).toBeTruthy();
    expect(screen.queryByTestId('mine-board-truncated')).toBeNull();
  });

  it('draws the note at the display cap, where nothing can be fetched', () => {
    drawBoard({ hasMore: true, cursor: null, truncated: true, fetchMoreOnly: BOARD_FETCH_MORE_ONLY });

    // If this regresses the board goes back to saying nothing at all to a
    // reader whose cards were cut at the display cap — which is what it did
    // for the whole of stages 3 to 5.
    expect(screen.getByTestId('mine-board-truncated').textContent).toContain('Narrow the list with a filter or a search');
    expect(screen.queryByTestId('mine-board-fetch-more')).toBeNull();
  });

  it('counts the CARDS ON SCREEN in that sentence, both arms', () => {
    drawBoard({
      hasMore: true,
      cursor: null,
      truncated: true,
      tasks: [row({ id: 1 }), row({ id: 2 })],
      byArea: { '': lane([1, 2]) },
      assignedGroup: { tasks: [row({ id: 3 })] },
      fetchMoreOnly: BOARD_FETCH_MORE_ONLY,
    });

    // `MineScreen::truncatedNote()` sums `ownSummary.count +
    // assignedSummary.count`; composed here it is the same sum off the folded
    // page, which is what keeps the number honest after an append.
    expect(screen.getByTestId('mine-board-truncated').textContent).toContain('Showing the first 3 tasks');
  });

  it('draws neither when the response holds every card', () => {
    drawBoard({ hasMore: false, cursor: null, truncated: false });

    expect(screen.queryByTestId('mine-board-truncated')).toBeNull();
    expect(screen.queryByTestId('mine-board-fetch-more')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// view-refresh.js over the REAL board — the actual screen, not a stand-in.
// ─────────────────────────────────────────────────────────────────────────

/**
 * ⚠️ THE ONE TEST IN THIS FILE THAT LOADS A VANILLA MODULE FOR REAL, and it
 * is here because nothing smaller can prove the thing that went wrong.
 * `MineBoardView` renders `<View id="tasks-board">` — deliberately, because
 * `BoardHost.tsx` reads the node by that id on mount and hands it to both
 * drag engines, and `columnDrag.ts` names the same selector as its drop zone.
 * `view-refresh.js`'s own
 * `ROOTS` list holds `'#tasks-board'` for the Blade board that used to carry
 * that id, so `rootOf()` matched REACT's node, the adopted re-ask
 * `useMineLive` had registered was never consulted, and `refresh()` fetched a
 * document in order to write its markup into an element React reconciles
 * against. No app response is server-rendered (`pages/inertia.tsx`), so the
 * answer carried no `#tasks-board` at all and every ⋯-menu write, undo and
 * socket message ended at `window.location.reload()`.
 *
 * ⚠️ THE NODE'S SURVIVAL IS THE ASSERTION, not "the promise resolved". A
 * version that swapped successfully would also resolve; what must be true is
 * that the element React owns is the SAME element, carrying the SAME markup,
 * after the refresher has been asked.
 *
 * ⚠️ IMPORTED INSIDE THE TEST, AND THIS BLOCK IS LAST IN THE FILE ON PURPOSE.
 * `view-refresh.js` is an IIFE that publishes `window.TasksViewRefresh` once
 * per module graph; importing it at the top would hand every other test in
 * this suite an adoption they were not written with.
 */
describe('view-refresh.js over the real board', () => {
  it("asks the screen for its own redraw, and never writes into React's #tasks-board", async () => {
    realBoard.current = true;

    const fetching = answering(200, { success: true });

    // view-refresh.js is TypeScript now — resources/js/web/viewRefresh.ts
    // (round 3) — so this is an ordinary import, no @ts-expect-error needed.
    await import('../../../viewRefresh');

    draw({
      sections: [section(11)],
      laneOrder: ['', '11'],
      tasks: [row({ id: 1 }), row({ id: 2 })],
      byArea: { '': lane([]), '11': lane([1, 2]) },
    });

    const board = document.getElementById('tasks-board');

    expect(board).not.toBeNull();

    const drawn = board!.innerHTML;

    expect(drawn.length).toBeGreaterThan(0);

    const refresher = (window as unknown as {
      TasksViewRefresh: {
        refresh(): Promise<unknown>;
        adopted(): boolean;
        rootOf(scope: Document): { node: Element; selector: string } | null;
      };
    }).TasksViewRefresh;

    // ⚠️ THE PRECONDITION IS PART OF THE TEST. Without these two lines a
    // future `MineBoardView` that stopped drawing the id would make the rest
    // pass for the wrong reason — there would be no root to prefer the
    // adoption to, and the defect this pins would be untested rather than
    // fixed.
    //
    // ⚠️ `.selector`/`.node` READ OFF SEPARATELY, NEVER `toMatchObject` ON THE
    // WHOLE ANSWER. `node` is a live jsdom element, and a structural matcher
    // walks it — parents, children, the document behind it — synchronously,
    // for minutes, past `--testTimeout` (which cannot interrupt a spinning
    // stack). Measured here before this line was written this way.
    const answer = refresher.rootOf(document);

    expect(answer?.selector).toBe('#tasks-board');
    expect(answer?.node).toBe(board);
    expect(refresher.adopted()).toBe(true);

    fetching.mockClear();
    routerVisitSpy.mockClear();

    await act(async () => {
      await refresher.refresh();
    });

    expect(routerVisitSpy).toHaveBeenCalled();
    expect(fetching).not.toHaveBeenCalled();
    expect(document.getElementById('tasks-board')).toBe(board);
    expect(board!.innerHTML).toBe(drawn);
  });
});


// ─────────────────────────────────────────────────────────────────────────
// The empty state — an icon, one sentence, one action.
// ─────────────────────────────────────────────────────────────────────────
describe('empty state', () => {
  beforeEach(() => {
    realBoard.current = true;
    openQuickAddSpy.mockClear();
    routerVisitSpy.mockClear();
  });

  it('offers Add a task on an empty page, and the press opens quick add', () => {
    draw({ tasks: [], assignedGroup: { tasks: [] } });

    expect(screen.getByTestId('mine-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAddSpy).toHaveBeenCalledTimes(1);
  });

  it('offers Clear filters under a filter, and the press visits the page without them', () => {
    draw({ tasks: [], assignedGroup: { tasks: [] }, filters: filters({ priority: 'high' }) });

    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAddSpy).not.toHaveBeenCalled();
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    const url = String(routerVisitSpy.mock.calls[0][0]);
    expect(url).not.toContain('priority');
    expect(url).toContain('reset=1');
  });
});
