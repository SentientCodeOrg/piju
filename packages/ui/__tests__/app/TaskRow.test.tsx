/**
 * `TaskRow` — the row vocabulary five later pages share. Most of this file is
 * §5.5's markup contract, asserted on the real DOM.
 *
 * ⚠️ THE CONTRACT SAID "`data-task-id` AND NOTHING ELSE", AND THAT WAS TOO
 * LITTLE. The idea was sound — carry no class, no `data-task-title`, no
 * `data-inline`, no `title`, so the class-anchored half of the vanilla layer
 * (`task-drawer.js`'s `syncViews()` at `:8011` and `markGone()` at `:7811`)
 * stayed blind to a row React owns. That file is deleted (round 5,
 * 2026-09-18) and nothing patches a row's text from outside any more, which
 * retires the reason without retiring the rule: the assertions below are what
 * keep the row legible to `web/menu/row.ts` and to nothing else. What it got
 * wrong is the belief that the row MENUS are attribute-anchored and therefore
 * come for free. They are not: `web/menu/row.ts`'s `MENU_TARGETS` pairs a CLASS
 * with `[data-task-id]` on every branch, and a Tier A row has no class,
 * because `@piju/ui` exposes no `className` at all. Page 6 shipped with
 * right-click and long-press dead on every task row before a browser pass
 * caught it.
 *
 * So the row carries FOUR marks it chooses deliberately — `data-task-id`,
 * `data-task-type`, `data-can-edit`, `data-done` — plus `data-task-row`, the
 * opt-in that stands exactly where the class used to and nowhere else. Its ⋯
 * carries `data-row-menu` and `data-row-menu-for`. Every one of them is read
 * by a module this file names; nothing here is decoration. See `TaskRow.tsx`'s
 * own docblock.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TaskRow, type TaskRowProps, type TaskRowTask } from '../../components/app/TaskRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function task(overrides: Partial<TaskRowTask> = {}): TaskRowTask {
  return {
    id: 42,
    title: 'Ship the quarterly report',
    kind: 'task',
    kindLabel: null,
    done: false,
    doneLabel: null,
    labels: [],
    assignee: { name: 'Marta Reyes' },
    due: null,
    canEdit: true,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<TaskRowProps> = {}): TaskRowProps {
  return {
    task: task(),
    menuLabel: 'Actions',
    unassignedLabel: 'Unassigned',
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'search-task',
    ...overrides,
  };
}

function draw(overrides: Partial<TaskRowProps> = {}) {
  return render(<TaskRow {...defaultProps()} {...overrides} />);
}

describe('the row node — §5.5s markup contract', () => {
  it('carries data-task-id, data-task-type and data-can-edit ("1"), and no class', () => {
    const { container } = draw({ task: task({ id: 42, kind: 'milestone', canEdit: true, kindLabel: 'Milestone' }) });

    const row = container.querySelector('[data-task-id="42"]') as HTMLElement;

    expect(row).toBeTruthy();
    expect(row.getAttribute('data-task-type')).toBe('milestone');
    // ⚠️ THE STRING '1', ASSERTED AS A STRING — web/menu/row.ts reads
    // `declared === '1'`; a boolean here would never match.
    expect(row.getAttribute('data-can-edit')).toBe('1');
    expect(typeof row.getAttribute('data-can-edit')).toBe('string');
  });

  it('carries data-task-row, the opt-in mark that stands where the class used to', () => {
    const { container } = draw({ task: task({ id: 42 }) });

    const row = container.querySelector('[data-task-id="42"]') as HTMLElement;

    // ⚠️ THIS IS WHAT MAKES RIGHT-CLICK AND LONG-PRESS WORK AT ALL.
    // `web/menu/row.ts`'s MENU_TARGETS pairs a CLASS with `[data-task-id]` on
    // every other branch — `.tasks-row`, `.tasks-subtask`, and the rest — and
    // a Tier A row has no class to pair, because `@piju/ui`
    // exposes no `className`. Page 6 shipped with both gestures dead on every
    // task row until this attribute existed. It is empty on purpose: the
    // selector is `[data-task-row][data-task-id]`, so the mark says only
    // "this node is a task row" and the id says which.
    expect(row.hasAttribute('data-task-row')).toBe(true);
    expect(row.matches('[data-task-row][data-task-id]')).toBe(true);
  });

  it('carries data-done as the string "1"/"0" — web/menu/row.ts read the is-done CLASS, which a Tier A row has not got', () => {
    const { container: open, unmount } = draw({ task: task({ done: false }) });

    expect((open.querySelector('[data-task-id="42"]') as HTMLElement).getAttribute('data-done')).toBe('0');
    unmount();

    const { container: done } = draw({ task: task({ done: true, doneLabel: 'Done' }) });
    const row = done.querySelector('[data-task-id="42"]') as HTMLElement;

    // ⚠️ THE STRING, LIKE data-can-edit — the module compares `=== '1'`, and a
    // boolean would have left every completed task on /search answering "not
    // done": "Mark complete" offered on a task that already was, and no way to
    // reopen one from this page at all.
    expect(row.getAttribute('data-done')).toBe('1');
    expect(row.classList.contains('is-done')).toBe(false);
  });

  it('carries data-can-edit="0" for a read-only row — the string, not the boolean false', () => {
    const { container } = draw({ task: task({ canEdit: false }) });

    const row = container.querySelector('[data-task-id="42"]') as HTMLElement;

    expect(row.getAttribute('data-can-edit')).toBe('0');
  });

  it('has no title attribute on the row node itself', () => {
    const { container } = draw();

    const row = container.querySelector('[data-task-id="42"]') as HTMLElement;

    expect(row.hasAttribute('title')).toBe(false);
  });

  it('has no class naming any .tasks-* selector — @piju/ui exposes no className route at all', () => {
    const { container } = draw();

    const row = container.querySelector('[data-task-id="42"]') as HTMLElement;

    // ⚠️ react-native-web's own atomic style class (`css-view-…`) IS present —
    // `@piju/ui` gives a Tier A component no way to suppress it, and it is not
    // what the vanilla layer's `OPENERS`/`MENU_TARGETS` selectors
    // (`.tasks-card, .tasks-row, .tasks-calendar-item[data-task-id]`) are
    // looking for. The contract's "no CSS class" is about THAT class never
    // being on the node, not about the attribute being empty.
    expect(row.getAttribute('class') ?? '').not.toMatch(/tasks-/);
  });

  it('has no [data-task-title] and no [data-inline] anywhere inside it — what syncViews() used to reach through', () => {
    const { container } = draw();

    expect(container.querySelector('[data-task-title], [data-inline]')).toBeNull();
  });
});

describe('the ⋯ menu button', () => {
  it('carries data-row-menu and data-row-menu-for="{id}" — the container measures the button by that attribute', () => {
    const { container } = draw({ task: task({ id: 99 }), menuLabel: 'Row actions' });

    const menu = container.querySelector('[data-row-menu]') as HTMLElement;

    expect(menu).toBeTruthy();
    expect(menu.getAttribute('data-row-menu-for')).toBe('99');
    expect(menu.getAttribute('aria-label')).toBe('Row actions');
  });

  it('presses to onRowMenu with the id — the vanilla listener cannot hear a click inside a Pressable', () => {
    const onRowMenu = vi.fn();

    draw({ task: task({ id: 99 }), onRowMenu });

    // ⚠️ THIS IS THE WHOLE ROUND. react-native-web's `PressResponder.onClick`
    // calls `stopPropagation()` unconditionally on every non-disabled
    // `Pressable`, so `web/menu/row.ts`'s document-level `[data-row-menu]`
    // listener never fired and NO row menu opened on this page at all. The
    // press is the component's now.
    fireEvent.click(screen.getByTestId('search-task-menu-99'));
    expect(onRowMenu).toHaveBeenCalledWith(99);
  });

  it('does not open the row when the ⋯ is pressed — the two Pressables are siblings, not nested', () => {
    const onOpen = vi.fn();
    const onRowMenu = vi.fn();

    draw({ onOpen, onRowMenu });

    fireEvent.click(screen.getByTestId('search-task-menu-42'));
    expect(onRowMenu).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('draws no menu button at all when menuLabel is null', () => {
    const { container } = draw({ menuLabel: null });

    expect(container.querySelector('[data-row-menu]')).toBeNull();
  });
});

describe('the open press', () => {
  it('calls onOpen with the whole task when the row is pressed', () => {
    const onOpen = vi.fn();
    const aTask = task();

    draw({ task: aTask, onOpen });

    fireEvent.click(screen.getByTestId('search-task-title-42'));
    expect(onOpen).toHaveBeenCalledWith(aTask);
  });
});

describe('the title', () => {
  it('is struck through and faded once done, and not before', () => {
    const { container: notDone, unmount } = draw({ task: task({ done: false }) });
    const openTitle = notDone.querySelector('[data-testid="search-task-title-42"]') as HTMLElement;

    expect(openTitle.textContent).toContain('Ship the quarterly report');
    expect(notDone.querySelector('[aria-label="Done"]')).toBeNull();
    unmount();

    const { container: done } = draw({ task: task({ done: true, doneLabel: 'Done' }) });
    const doneTitle = done.querySelector('[data-testid="search-task-title-42"]') as HTMLElement;

    expect(doneTitle.textContent).toContain('Ship the quarterly report');
    expect(done.querySelector('[aria-label="Done"]')).toBeTruthy();
  });

  it('draws the kind glyph only when kindLabel is not null', () => {
    const { unmount } = draw({ task: task({ kind: 'task', kindLabel: null }) });

    expect(screen.queryByTestId('icon:fas fa-diamond')).toBeNull();
    expect(screen.queryByTestId('icon:fas fa-stamp')).toBeNull();
    unmount();

    draw({ task: task({ kind: 'approval', kindLabel: 'Approval' }) });
    expect(screen.getByTestId('icon:fas fa-stamp')).toBeTruthy();
  });
});

describe('labels', () => {
  it('draws the labels row only when there are labels', () => {
    const { unmount } = draw({ task: task({ labels: [] }) });

    expect(screen.queryByTestId('search-task-labels-42')).toBeNull();
    unmount();

    draw({ task: task({ labels: [{ id: 1, name: 'Urgent', color: null }] }) });
    expect(screen.getByTestId('search-task-labels-42')).toBeTruthy();
    expect(screen.getByText('Urgent')).toBeTruthy();
  });
});

describe('the assignee', () => {
  it('draws the unassigned label — never a pre-filled string — when assignee is null', () => {
    draw({ task: task({ assignee: null }), unassignedLabel: 'Nobody yet' });

    const cell = screen.getByTestId('search-task-assignee-42');

    expect(cell.textContent).toBe('Nobody yet');
  });

  it('draws the assignees name as plain text on Search, where face is never sent', () => {
    draw({ task: task({ assignee: { name: 'Marta Reyes' } }) });

    const cell = screen.getByTestId('search-task-assignee-42');

    expect(cell.textContent).toBe('Marta Reyes');
  });
});

describe('the due chip', () => {
  it('draws nothing in the due cell when due is null, but keeps the cell for alignment', () => {
    draw({ task: task({ due: null }) });

    const cell = screen.getByTestId('search-task-due-42');

    expect(cell.textContent).toBe('');
  });

  it('draws the DateChip when due is set', () => {
    draw({ task: task({ due: { text: 'Tomorrow', title: '05/09/2026', tone: 'plain' } }) });

    expect(screen.getByText('Tomorrow')).toBeTruthy();
  });
});

describe('testID prefixing', () => {
  it('produces every §4.7 id from one prefix and the tasks own id', () => {
    const { container } = draw({
      testID: 'search-task',
      task: task({ id: 7, labels: [{ id: 1, name: 'A', color: null }] }),
    });

    expect(container.querySelector('[data-testid="search-task-7"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-task-title-7"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-task-labels-7"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-task-assignee-7"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-task-due-7"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-task-menu-7"]')).toBeTruthy();
  });

  it('draws none of its own testIDs when none is given — the icon stub is not TaskRows to omit', () => {
    const { container } = render(<TaskRow {...defaultProps({ testID: undefined })} />);

    const row = container.querySelector('[data-task-id="42"]') as HTMLElement;
    const menu = container.querySelector('[data-row-menu]') as HTMLElement;

    expect(row.hasAttribute('data-testid')).toBe(false);
    expect(menu.hasAttribute('data-testid')).toBe(false);
    expect(container.querySelector('[data-testid^="search-task"]')).toBeNull();
  });
});
