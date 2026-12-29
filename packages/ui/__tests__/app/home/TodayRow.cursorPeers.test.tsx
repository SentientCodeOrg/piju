/**
 * A Today task row belongs to the cursor's PEERS and must never join its ROWS.
 *
 * ⚠️ THIS EXISTS BECAUSE THE OPPOSITE SHIPPED. Fixing the ⋯ on a Home "Today"
 * task row, `TodayRow.tsx` was given `data-task-row` — the mark every other
 * React task row wears — and that put it into `web/cursor/row.ts`'s `ROWS`.
 * `putOn()` tries `ROWS` FIRST and returns, so the `PEERS` branch became
 * unreachable for the one card it was written for: Home can draw a single task
 * twice, once as a row of a list the arrows walk and once as a line on a clock
 * they must not. With the stamp, peeking from the Today card lit the same
 * task's row two cards away and the next Down walked THAT list — verbatim the
 * defect `PEERS`'s own docblock says it exists to prevent. Nothing failed: no
 * suite renders Home's two cards together, and the ⋯ test that prompted the
 * stamp went green either way.
 *
 * ⚠️ IT ASSERTS AGAINST THE MODULE'S OWN STRINGS, NOT A COPY. `ROWS` and
 * `PEERS` are imported, so widening either one fails here rather than on a
 * reader's keyboard. A copied selector would have gone on agreeing with itself.
 *
 * ⚠️ ITS OWN FILE, because importing `web/cursor/row.ts` evaluates it and it
 * wires document-level listeners at module scope — the same reason the
 * `dataDone` tests beside this one are separate from their components' suites.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PEERS, ROWS } from '../../../../../resources/js/web/cursor/row';
import { RunChipLabels } from '../../../components/app/run/RunChip';
import { TodayRow, type TodayPlanRowShape, type TodayRowProps } from '../../../components/app/home/TodayRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function runLabels(): RunChipLabels {
  return { runStart: 'Start', runStop: 'Stop', runDiscard: 'Discard' };
}

function taskRow(overrides: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
  return {
    type: 'task',
    title: 'File the report',
    time: '09:00',
    minutes: 30,
    done: false,
    muted: false,
    next: false,
    glyph: null,
    repeats: false,
    taskId: 501,
    canEdit: true,
    taskType: 'task',
    blockId: null,
    blockOpenUrl: null,
    blockFocusUrl: null,
    blockTask: null,
    blockTaskDo: false,
    blockTaskTime: false,
    blockRepeat: null,
    eventId: null,
    eventUrl: null,
    url: null,
    menued: true,
    ...overrides,
  };
}

function draw(row: TodayPlanRowShape) {
  const props: TodayRowProps = {
    row,
    rowMenuLabel: 'Row menu',
    timeBlockDoneLabel: 'Done',
    repeatLabel: 'Repeats',
    icon,
    onOpenTask: vi.fn(),
    onOpenMeeting: vi.fn(),
    onRowMenu: vi.fn(),
    onBlockMenu: vi.fn(),
    onEventMenu: vi.fn(),
    run: null,
    runFace: '',
    runLabels: runLabels(),
    onRunStart: vi.fn(),
    onRunStop: vi.fn(),
    onRunDiscard: vi.fn(),
    testID: 'row',
  };

  return render(<TodayRow {...props} />);
}

describe('a Today task row and the cursor’s two sets', () => {
  it('matches PEERS and not ROWS', () => {
    const { container } = draw(taskRow());

    const row = container.querySelector('[data-task-id="501"]') as HTMLElement;

    expect(row).toBeTruthy();
    expect(row.matches(PEERS)).toBe(true);
    expect(row.matches(ROWS)).toBe(false);
  });

  /**
   * The mark itself, said plainly, so a future edit that adds `data-task-row`
   * back fails on the attribute as well as on the selector — the selector
   * assertion alone would also fail if somebody edited `ROWS`, and these are
   * two different mistakes with two different fixes.
   */
  it('wears data-today-row and never data-task-row', () => {
    const { container } = draw(taskRow({ taskId: 77 }));

    const row = container.querySelector('[data-task-id="77"]') as HTMLElement;

    expect(row.hasAttribute('data-today-row')).toBe(true);
    expect(row.hasAttribute('data-task-row')).toBe(false);
  });

  /**
   * And the ⋯ is still reachable, which is the whole point of not having
   * solved it with the stamp: `web/menu/row.ts`'s `MENU_TARGETS` carries
   * `[data-today-row][data-task-id]` beside the `.tasks-today-row` its Blade
   * twin wore, and `Home.tsx`'s `onRowMenu` falls back to the same.
   */
  it('still carries the row menu the ⋯ opens against', () => {
    const { container } = draw(taskRow());

    const row = container.querySelector('[data-task-id="501"]') as HTMLElement;

    expect(row.querySelector('[data-row-menu]')).toBeTruthy();
  });
});
