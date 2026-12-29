/**
 * Defect C — a completed task drawn as a Gantt bar was offered "Mark
 * complete" by the row menu, and a press POSTed `/complete` to a task that
 * already was. `web/menu/row.ts`'s `stateOf()` reads `data-done` before it
 * ever falls back to `classList.contains('is-done')` — a fallback this bar
 * can never satisfy, since `@piju/ui` exposes no `className` route at all —
 * and `MineTimelineBar.tsx`'s own `identity` object never stamped it.
 *
 * ⚠️ THE REAL CONSUMER, NOT A MOCK OF IT. `web/menu/row.ts` publishes
 * `stateOf` onto `window.TasksMenu` the instant it is imported — the same
 * door a React bar's own right-click/⋯ press already comes through
 * (`openMenu()`, which calls `stateOf()` first). Calling it here against this
 * bar's own rendered DOM node is what that press does; a test that mocked
 * `stateOf` instead would stay green over the exact producer defect this
 * pins.
 *
 * ⚠️ ITS OWN FILE, NOT MERGED INTO `MineTimelineBar.test.tsx`. Importing
 * `web/menu/row.ts` runs its module-scope `wire()`, which binds document-level
 * click/contextmenu/keydown listeners for the life of this test file — a side
 * effect the bar's other, unrelated tests should not have to share or be
 * broken by.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

// Side-effect only — publishes `window.TasksMenu.stateOf`, the real function
// this test calls below. `web/menu/row.ts` has no runtime import of its own
// (only a type import), so pulling it into a Tier A test file has nothing
// else to resolve.
import '../../../../../resources/js/web/menu/row';
import { MineTimelineBar, type MineTimelineBarProps, type MineTimelineBarShape } from '../../../components/app/mine/MineTimelineBar';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function bar(overrides: Partial<MineTimelineBarShape> = {}): MineTimelineBarShape {
  return {
    taskId: 42,
    title: 'Ship the release notes',
    done: false,
    overdue: false,
    summary: false,
    child: false,
    critical: false,
    canEdit: true,
    column: 10,
    span: 2,
    band: 1,
    rank: 'a0',
    dueDate: '2026-09-15',
    startDate: '2026-09-13',
    assigneeName: 'Ali',
    linksUndrawnCount: 0,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineTimelineBarProps> = {}): MineTimelineBarProps {
  return {
    bar: bar(),
    columnWidthPx: 30,
    firstCalendarColumn: 3,
    criticalPathOn: false,
    icon,
    onOpen: () => {},
    testID: 'bar',
    ...overrides,
  };
}

function draw(overrides: Partial<MineTimelineBarProps> = {}) {
  return render(<MineTimelineBar {...defaultProps(overrides)} />);
}

/** `window.TasksMenu.stateOf` — the real, imported function, called for real. */
function stateOf(element: Element): { done: boolean } {
  return (window as unknown as { TasksMenu: { stateOf(el: Element): { done: boolean } } }).TasksMenu.stateOf(element);
}

describe('Defect C — data-done feeds the real web/menu/row.ts stateOf()', () => {
  it('a done bar reads done: true, not the always-false classList fallback', () => {
    const { getByTestId } = draw({ bar: bar({ taskId: 42, done: true }) });

    const el = getByTestId('bar');

    // The fix itself — kept here so a regression in the attribute shows up
    // beside the behaviour it was for, not only in a separate assertion.
    expect(el.getAttribute('data-done')).toBe('1');

    expect(stateOf(el).done).toBe(true);
  });

  it('a not-done bar still reads done: false', () => {
    const { getByTestId } = draw({ bar: bar({ taskId: 43, done: false }) });

    const el = getByTestId('bar');

    expect(el.getAttribute('data-done')).toBe('0');
    expect(stateOf(el).done).toBe(false);
  });
});
