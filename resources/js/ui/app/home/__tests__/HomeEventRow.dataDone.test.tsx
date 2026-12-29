/**
 * Defect C — a completed task drawn by `HomeEventRow` (the mentions card, or
 * either half of the assigned card) was offered "Mark complete" by the row
 * menu, and a press POSTed `/complete` to a task that already was.
 * `web/menu/row.ts`'s `stateOf()` reads `data-done` before it ever falls back
 * to `classList.contains('is-done')` — a fallback this row can never
 * satisfy, since `@piju/ui` exposes no `className` route at all — and this
 * row's own `dataSet` never stamped it.
 *
 * ⚠️ THE REAL CONSUMER, NOT A MOCK OF IT. `web/menu/row.ts` publishes
 * `stateOf` onto `window.TasksMenu` the instant it is imported — the same
 * door a React row's own right-click/⋯ press already comes through
 * (`openMenu()`, which calls `stateOf()` first). Calling it here against
 * this row's own rendered DOM node is what that press does; a test that
 * mocked `stateOf` instead would stay green over the exact producer defect
 * this pins.
 *
 * ⚠️ ITS OWN FILE, NOT MERGED INTO `HomeEventRow.test.tsx`. Importing
 * `web/menu/row.ts` runs its module-scope `wire()`, which binds
 * document-level click/contextmenu/keydown listeners for the life of this
 * test file — a side effect the row's other, unrelated tests should not have
 * to share or be broken by.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

// Side-effect only — publishes `window.TasksMenu.stateOf`, the real function
// this test calls below. `web/menu/row.ts` has no runtime import of its own
// (only a type import), so pulling it into a Tier A test file has nothing
// else to resolve.
import '../../../../web/menu/row';
import { HomeEventRow, type HomeEventRowProps, type HomeEventRowShape } from '@piju/ui/components/app/home/HomeEventRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeEventRowShape> = {}): HomeEventRowShape {
  return {
    taskId: 21,
    title: 'You were mentioned',
    done: false,
    kind: 'task',
    canEdit: true,
    priority: '',
    href: '/items/21/open',
    where: 'Marketing',
    when: '3 hours ago',
    snippet: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeEventRowProps> = {}): HomeEventRowProps {
  return {
    row: row(),
    menuLabel: 'Row menu',
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'event',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeEventRowProps> = {}) {
  return render(<HomeEventRow {...defaultProps(overrides)} />);
}

/** `window.TasksMenu.stateOf` — the real, imported function, called for real. */
function stateOf(element: Element): { done: boolean } {
  return (window as unknown as { TasksMenu: { stateOf(el: Element): { done: boolean } } }).TasksMenu.stateOf(element);
}

describe('Defect C — data-done feeds the real web/menu/row.ts stateOf()', () => {
  it('a done row reads done: true, not the always-false classList fallback', () => {
    const { container } = draw({ row: row({ taskId: 21, done: true }) });

    const el = container.querySelector('[data-task-id="21"]') as HTMLElement;

    // The fix itself — kept here so a regression in the attribute shows up
    // beside the behaviour it was for, not only in a separate assertion.
    expect(el.getAttribute('data-done')).toBe('1');

    expect(stateOf(el).done).toBe(true);
  });

  it('a not-done row still reads done: false', () => {
    const { container } = draw({ row: row({ taskId: 22, done: false }) });

    const el = container.querySelector('[data-task-id="22"]') as HTMLElement;

    expect(el.getAttribute('data-done')).toBe('0');
    expect(stateOf(el).done).toBe(false);
  });
});
