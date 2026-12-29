/**
 * `WindowedMineList` — the half that measures.
 *
 * ⚠️ jsdom LAYS NOTHING OUT, SO THE LAYOUT IS STUBBED RATHER THAN ASSUMED.
 * Every rectangle this component reads goes through `getBoundingClientRect`
 * and `clientHeight`, both of which answer 0 for everything under jsdom —
 * which is exactly the case the component treats as "I cannot window, draw
 * everything", and a suite that only ever saw that case would prove nothing
 * about the windowing at all. `stubLayout` below installs a small, explicit
 * layout (a 400px scroller, 40px items, a flow marker that moves with the
 * scroll) so the real decisions are exercised. The unstubbed case is asserted
 * too, on purpose: it is what `ListHost.test.tsx` renders into.
 */

import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WindowedMineList } from '../WindowedMineList';
import {
  MINE_LIST_FLOW_TESTID,
  MINE_LIST_ITEM_TESTID,
  type MineListGroupShape,
  type MineListViewProps,
  type MineColumn,
  type MineListRowTask,
  type MineRowVocabulary,
} from '@piju/ui/components/app/index';

const ITEM_HEIGHT = 40;
const VIEWPORT = 400;

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const VOCAB: MineRowVocabulary = {
  unassigned: 'unassigned',
  markComplete: 'mark_complete',
  markIncomplete: 'mark_incomplete',
  subtasks: 'subtasks',
  nestedSubtasks: 'nested_subtasks',
  repeats: 'repeat',
  milestone: 'type_milestone',
  approval: 'type_approval',
  sections: 'sections',
  selectTask: 'select_task',
};

const COLUMNS: MineColumn[] = [
  { key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', hidden: false, locked: true, sortable: true, groupable: false, sort: null },
  { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
];

function row(id: number): MineListRowTask {
  return {
    id,
    title: `Task ${id}`,
    done: false,
    canEdit: true,
    kind: 'task',
    labels: [],
    assignee: null,
    due: null,
    priority: null,
    visibility: { ownBoard: true, label: 'Only me' },
    workspaceName: null,
    fields: [],
    blockedCount: 0,
    blockedTooltip: '',
    boardCount: 1,
    sharedTooltip: null,
    repeats: false,
    promotedFrom: null,
    sectionName: null,
    subCount: null,
    children: [],
  };
}

/** A fresh array every call — `ListHost` builds its groups inline the same way. */
function groups(count: number): MineListGroupShape[] {
  return [
    {
      key: 'overdue',
      section: { name: 'Overdue', foldable: true },
      rows: Array.from({ length: count }, (_unused, index) => row(index + 1)),
      total: count,
    },
  ];
}

function props(overrides: Partial<MineListViewProps> = {}): Omit<MineListViewProps, 'range'> {
  return {
    columns: COLUMNS,
    fieldCount: 0,
    groups: groups(100),
    vocabulary: VOCAB,
    descriptionLabel: 'section_description',
    doneSectionTooltip: 'done_section',
    emptyText: 'no_tasks',
    truncatedNote: null,
    icon,
    testID: 'mine-list',
    ...overrides,
  };
}

function box(top: number, height: number): DOMRect {
  return {
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 0,
    width: 0,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

const containers: HTMLElement[] = [];
let scrollTop = 0;

/**
 * A scroll container with a layout — 400px tall, items 40px each, and a flow
 * marker whose top is minus the scroll position, which is what a real browser
 * reports once the list has been scrolled past.
 */
function scroller(): HTMLElement {
  const node = document.createElement('div');

  node.style.overflowY = 'auto';
  document.body.appendChild(node);
  containers.push(node);
  Object.defineProperty(node, 'clientHeight', { value: VIEWPORT, configurable: true });

  return node;
}

function stubLayout(pane: HTMLElement, itemHeight = ITEM_HEIGHT): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element): DOMRect {
    if (this === pane) return box(0, VIEWPORT);

    const mark = this.getAttribute('data-testid');

    if (mark === MINE_LIST_FLOW_TESTID) return box(-scrollTop, 0);
    if (mark !== null && mark.startsWith(MINE_LIST_ITEM_TESTID)) return box(0, itemHeight);

    return box(0, 0);
  });
}

/** Scroll the pane and let the component's one-sample-per-frame catch up. */
async function scrollTo(pane: HTMLElement, to: number): Promise<void> {
  scrollTop = to;

  await act(async () => {
    pane.dispatchEvent(new Event('scroll'));

    await new Promise((resolve) => {
      requestAnimationFrame(() => resolve(null));
    });
  });
}

/** Every mounted ITEM, section head included — what actually occupies height. */
function mountedItems(): number {
  return screen.queryAllByTestId(new RegExp(`^${MINE_LIST_ITEM_TESTID}`)).length;
}

function mountedRowIds(): number[] {
  return screen
    .queryAllByTestId(/^mine-row-\d+$/)
    .map((node) => Number((node.getAttribute('data-testid') ?? '').replace('mine-row-', '')));
}

function spacer(which: 'lead' | 'trail'): number {
  const node = screen.queryByTestId(`mine-list-${which}-overdue`);

  if (node === null) return 0;

  return Number(getComputedStyle(node).height.replace('px', ''));
}

afterEach(() => {
  vi.restoreAllMocks();
  scrollTop = 0;

  while (containers.length > 0) containers.pop()?.remove();
});

describe('nothing to measure against — draw every row, deliberately', () => {
  it('mounts every row when no ancestor scrolls — a bare jsdom render, which is what ListHost.test.tsx does', () => {
    render(<WindowedMineList {...props({ groups: groups(60) })} />);

    expect(mountedRowIds()).toHaveLength(60);
  });

  it('mounts every row when the scroller measures zero — a hidden ancestor, or a tree read before layout', () => {
    const pane = scroller();

    Object.defineProperty(pane, 'clientHeight', { value: 0, configurable: true });
    render(<WindowedMineList {...props({ groups: groups(60) })} />, { container: pane });

    expect(mountedRowIds()).toHaveLength(60);
  });
});

describe('a real scroll container — only what is near the band', () => {
  it('leaves the far end of a 100-row list unmounted', () => {
    const pane = scroller();

    stubLayout(pane);
    render(<WindowedMineList {...props()} />, { container: pane });

    const ids = mountedRowIds();

    expect(ids.length).toBeLessThan(100);
    expect(ids[0]).toBe(1);
    expect(ids).not.toContain(100);
  });

  it('stands the unmounted rows off with a trailing spacer rather than shortening the list', () => {
    const pane = scroller();

    stubLayout(pane);
    render(<WindowedMineList {...props()} />, { container: pane });

    // The whole flow is 101 items at 40px — a section head and 100 rows.
    // Whatever is mounted, the group's height is unchanged: this is the "no
    // gap, no overlap" property read off the real component rather than off
    // the arithmetic.
    expect(spacer('lead') + mountedItems() * ITEM_HEIGHT + spacer('trail')).toBe(101 * ITEM_HEIGHT);
  });

  it('moves the mounted set down as the reader scrolls, and drops what is now far above', async () => {
    const pane = scroller();

    stubLayout(pane);
    render(<WindowedMineList {...props()} />, { container: pane });

    const atTop = mountedRowIds();

    await scrollTo(pane, 2000);

    const halfway = mountedRowIds();

    expect(halfway[0]).toBeGreaterThan(atTop[0]);
    expect(halfway).not.toContain(1);
    expect(halfway.length).toBeLessThan(100);
    expect(spacer('lead')).toBeGreaterThan(0);
  });

  it('holds the flows total height steady at every scroll position — nothing shifts under the reader', async () => {
    const pane = scroller();

    stubLayout(pane);
    render(<WindowedMineList {...props()} />, { container: pane });

    const total = (): number => spacer('lead') + mountedItems() * ITEM_HEIGHT + spacer('trail');

    expect(total()).toBe(101 * ITEM_HEIGHT);

    for (const to of [400, 1200, 2600, 3800, 0]) {
      await scrollTo(pane, to);

      expect(total()).toBe(101 * ITEM_HEIGHT);
    }
  });

  it('mounts the whole list again once it is short enough to fit', () => {
    const pane = scroller();

    stubLayout(pane);
    render(<WindowedMineList {...props({ groups: groups(6) })} />, { container: pane });

    expect(mountedRowIds()).toHaveLength(6);
    expect(spacer('lead')).toBe(0);
    expect(spacer('trail')).toBe(0);
  });
});

describe('a caller that rebuilds its props — the failure that would be invisible', () => {
  it('keeps windowing when groups arrives as a fresh array of equal rows, which is what ListHost passes on every render', () => {
    const pane = scroller();

    stubLayout(pane);

    const { rerender } = render(<WindowedMineList {...props()} />, { container: pane });
    const before = mountedRowIds();

    // Structurally identical, referentially new — `groups={buildGroups()}`.
    rerender(<WindowedMineList {...props()} />);

    expect(mountedRowIds()).toEqual(before);
    expect(mountedRowIds().length).toBeLessThan(100);
  });

  it('re-windows against the new list when rows are actually appended — a fetch-more', () => {
    const pane = scroller();

    stubLayout(pane);

    const { rerender } = render(<WindowedMineList {...props({ groups: groups(20) })} />, { container: pane });

    expect(mountedRowIds()).toHaveLength(20);

    rerender(<WindowedMineList {...props({ groups: groups(200) })} />);

    expect(mountedRowIds().length).toBeLessThan(200);
    expect(spacer('trail')).toBeGreaterThan(0);
  });
});

describe('measured heights beat the estimate', () => {
  it('mounts fewer rows when the real rows measure taller than the estimate', () => {
    const tall = scroller();

    stubLayout(tall, 120);

    const first = render(<WindowedMineList {...props()} />, { container: tall });
    const withTall = mountedRowIds().length;

    first.unmount();
    vi.restoreAllMocks();

    const short = scroller();

    stubLayout(short, 20);
    render(<WindowedMineList {...props()} />, { container: short });

    const withShort = mountedRowIds().length;

    expect(withTall).toBeGreaterThan(0);
    expect(withTall).toBeLessThan(withShort);
  });
});
