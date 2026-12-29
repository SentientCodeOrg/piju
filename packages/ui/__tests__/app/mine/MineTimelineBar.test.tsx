/**
 * `MineTimelineBar` — placement from `column`/`span` (never recomputed from a
 * DOM measurement), the priority-colour map (`MineCalendarChip.tsx`'s own
 * precedent), the done/overdue/summary/child/milestone/critical visual
 * states, the two badges, and the identity `data-*` attributes
 * `timeline.blade.php`'s own bar carries.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MineTimelineBar,
  MineTimelineDeeperBadge,
  timelineBarHeightPx,
  timelineBarLeftPx,
  timelineBarTopPx,
  timelineBarWidthPx,
  type MineTimelineBarProps,
  type MineTimelineBarShape,
} from '../../../components/app/mine/MineTimelineBar';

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
    onOpen: vi.fn(),
    testID: 'bar',
    ...overrides,
  };
}

function draw(overrides: Partial<MineTimelineBarProps> = {}) {
  return render(<MineTimelineBar {...defaultProps(overrides)} />);
}

describe('placement — column/span converted to pixels, never re-derived from a sibling', () => {
  it('left/width come from the pure helpers, inset by 1px each side (margin: 0 1px)', () => {
    draw({ bar: bar({ column: 10, span: 2 }), columnWidthPx: 30, firstCalendarColumn: 3 });

    const el = screen.getByTestId('bar');

    // (10 - 3) * 30 = 210, +1 inset.
    expect(el.style.left).toBe('211px');
    // 2 * 30 = 60, -2 inset.
    expect(el.style.width).toBe('58px');
  });

  it('the exported helpers agree with what the component renders', () => {
    const left = timelineBarLeftPx(10, 3, 30) + 1;
    const width = Math.max(0, timelineBarWidthPx(2, 30) - 2);

    expect(left).toBe(211);
    expect(width).toBe(58);
  });

  it('a normal bar is 18px tall, top-centred in the 30px row', () => {
    draw({ bar: bar({ summary: false, child: false }) });

    expect(timelineBarHeightPx(false, false)).toBe(18);
    expect(timelineBarTopPx(false, false)).toBe(6);
    expect(screen.getByTestId('bar').style.height).toBe('18px');
    expect(screen.getByTestId('bar').style.top).toBe('6px');
  });

  it('a summary bar is 14px tall, top 8px — matching gantt.css margin-top:8px exactly', () => {
    draw({ bar: bar({ summary: true }) });

    expect(screen.getByTestId('bar').style.height).toBe('14px');
    expect(screen.getByTestId('bar').style.top).toBe('8px');
  });

  it('a child bar is 12px tall, top 9px — matching gantt.css margin-top:9px exactly', () => {
    draw({ bar: bar({ child: true }) });

    expect(screen.getByTestId('bar').style.height).toBe('12px');
    expect(screen.getByTestId('bar').style.top).toBe('9px');
  });
});

describe('colour — priority map, MineCalendarChip.tsx precedent, never a CSS custom property', () => {
  it.each([
    ['urgent', 'rgb(220, 74, 79)'],
    ['high', 'rgb(183, 121, 31)'],
    ['low', 'rgb(213, 220, 232)'],
  ] as const)('%s priority paints the bar with the matching token', (priority, rgb) => {
    draw({ bar: bar({ priority }) });
    expect(screen.getByTestId('bar').style.backgroundColor).toBe(rgb);
  });

  it('absent priority (medium) uses the accent token, the bar\'s default fill', () => {
    draw({ bar: bar({ priority: undefined }) });
    expect(screen.getByTestId('bar').style.backgroundColor).toBe('rgb(102, 126, 234)');
  });

  it('never writes a CSS custom property — no var(--…) anywhere in the rendered style', () => {
    draw({ bar: bar({ priority: 'urgent', summary: true, overdue: true }) });
    const el = screen.getByTestId('bar');

    expect(el.getAttribute('style') ?? '').not.toContain('var(--');
  });
});

describe('done — hollow, dashed, struck through, never merely faded', () => {
  it('draws no fill and a dashed border', () => {
    draw({ bar: bar({ done: true, priority: 'urgent' }) });
    const el = screen.getByTestId('bar');

    expect(el.style.backgroundColor).toBe('rgba(0, 0, 0, 0)'); // jsdom's cssstyle normalizes the 'transparent' keyword on readback
    // ⚠️ `getComputedStyle`, NOT `.style.borderStyle` — react-native-web
    // compiles border-family properties into an injected stylesheet rather
    // than an inline `style` attribute (unlike `left`/`top`/`backgroundColor`/
    // `opacity` above, which DO land inline); `.style.borderStyle` reads back
    // empty even though the rule is really there. `MineBoardColumn.test.tsx`/
    // `MineBoardView.test.tsx` already use `getComputedStyle` for exactly this
    // reason on other properties.
    expect(getComputedStyle(el).borderStyle).toBe('dashed');
  });

  it('strikes the label through', () => {
    draw({ bar: bar({ done: true }) });
    expect(screen.getByTestId('bar-label').style.textDecorationLine).toBe('line-through');
  });
});

describe('overdue — a ring via the outline LONGHANDS, never the refused `outline` shorthand', () => {
  it('sets outlineStyle/outlineWidth/outlineColor/outlineOffset', () => {
    draw({ bar: bar({ overdue: true }) });
    const el = screen.getByTestId('bar');

    expect(el.style.outlineStyle).toBe('solid');
    expect(el.style.outlineWidth).toBe('2px');
    expect(el.style.outlineOffset).toBe('1px');
  });

  it('a non-overdue bar carries no outline at all', () => {
    draw({ bar: bar({ overdue: false }) });
    expect(screen.getByTestId('bar').style.outlineStyle).toBe('');
  });
});

describe('summary — a hollow bracket over the children\'s span, never the parent\'s own bar', () => {
  it('draws no fill, a 2px border with a 6px foot, in the priority colour', () => {
    draw({ bar: bar({ summary: true, priority: 'high' }) });
    const el = screen.getByTestId('bar');

    expect(el.style.backgroundColor).toBe('rgba(0, 0, 0, 0)'); // jsdom's cssstyle normalizes the 'transparent' keyword on readback
    // `getComputedStyle`, not `.style` — see the `done` block above. The
    // TOP width and the BOTTOM width (the "foot"), never the `borderWidth`
    // shorthand — the two sides differ, and a shorthand read back over
    // unequal sides is not a value this test should have to predict the
    // browser's own serialisation of.
    const computed = getComputedStyle(el);

    expect(computed.borderTopWidth).toBe('2px');
    expect(computed.borderBottomWidth).toBe('6px');
    expect(computed.borderTopColor).toBe('rgb(183, 121, 31)');
  });

  it('the label reads in ink, not on-accent — there is no fill to contrast with', () => {
    draw({ bar: bar({ summary: true }) });
    expect(screen.getByTestId('bar-label').style.color).toBe('rgb(30, 41, 59)');
  });

  it('appends `summaryOfSuffix` after an em dash when provided', () => {
    draw({ bar: bar({ summary: true, title: 'Launch week' }), summaryOfSuffix: 'Spans its sub-tasks' });
    expect(screen.getByTestId('bar').title).toBe('Launch week — Spans its sub-tasks');
  });

  it('draws the bare title when summaryOfSuffix is absent — the `js`-group gap does not block the bar', () => {
    draw({ bar: bar({ summary: true, title: 'Launch week' }), summaryOfSuffix: undefined });
    expect(screen.getByTestId('bar').title).toBe('Launch week');
  });
});

describe('critical — always marked in the data, the toggle only changes what is SHOWN', () => {
  it('criticalPathOn=false draws no dimming and no ring, whatever bar.critical says', () => {
    draw({ bar: bar({ critical: true }), criticalPathOn: false });
    const el = screen.getByTestId('bar');

    expect(el.style.opacity).toBe('');
    expect(el.style.outlineStyle).toBe('');
  });

  it('criticalPathOn=true dims every bar that is not critical', () => {
    draw({ bar: bar({ critical: false }), criticalPathOn: true });
    expect(screen.getByTestId('bar').style.opacity).toBe('0.3');
  });

  it('criticalPathOn=true rings a critical bar in ink, via the outline longhands', () => {
    draw({ bar: bar({ critical: true }), criticalPathOn: true });
    const el = screen.getByTestId('bar');

    expect(el.style.opacity).toBe('');
    expect(el.style.outlineColor).toBe('rgb(30, 41, 59)');
  });

  it('a critical SUMMARY bar goes solid-ink-bordered instead of a second outline', () => {
    draw({ bar: bar({ critical: true, summary: true, priority: 'low' }), criticalPathOn: true });
    const el = screen.getByTestId('bar');

    expect(el.style.outlineStyle).toBe('');
    // `getComputedStyle`, not `.style.borderColor` — see the `summary` block above.
    expect(getComputedStyle(el).borderTopColor).toBe('rgb(30, 41, 59)');
  });
});

describe('milestone — a glyph stands in for the rotated-diamond shape (MineListRow.tsx precedent)', () => {
  it('draws the diamond glyph and the label beside it, not inside a filled pill', () => {
    draw({ bar: bar({ kind: 'milestone', title: 'Beta freeze' }), typeMilestoneLabel: 'Milestone' });

    expect(screen.getByTestId('icon:fas fa-diamond')).toBeTruthy();
    expect(screen.getByTestId('bar-milestone').title).toBe('Milestone');
    expect(screen.getByTestId('bar-label').textContent).toBe('Beta freeze');
  });

  it('draws no fill and clips nothing — the label may run past the bar\'s own 1-column width', () => {
    draw({ bar: bar({ kind: 'milestone' }) });
    const el = screen.getByTestId('bar');

    expect(el.style.backgroundColor).toBe('rgba(0, 0, 0, 0)'); // jsdom's cssstyle normalizes the 'transparent' keyword on readback
    expect(el.style.overflow).toBe('');
  });

  it('a milestone never draws grips, whatever canEdit says', () => {
    draw({ bar: bar({ kind: 'milestone', canEdit: true }) });
    expect(screen.queryByTestId('bar-grip-start')).toBeNull();
  });
});

describe('grips — canEdit && !summary && !milestone, revealed only on hover, handler-less (the drag engine binds by data-mine-timeline-grip)', () => {
  it('are absent for a read-only bar', () => {
    draw({ bar: bar({ canEdit: false }) });
    expect(screen.queryByTestId('bar-grip-start')).toBeNull();
  });

  it('are absent on a summary bar — dragging one would invent dates the parent does not have', () => {
    draw({ bar: bar({ canEdit: true, summary: true }) });
    expect(screen.queryByTestId('bar-grip-start')).toBeNull();
  });

  // ⚠️ THE MARKER THE ENGINE ACTUALLY BINDS, not Blade's. `timelineDrag.ts`
  // exports `MINE_TIMELINE_GRIP_SELECTOR = '[data-mine-timeline-grip]'` and
  // reads the edge off that same attribute; `data-resize` is
  // `gantt-drag.js`'s spelling and that module is not loaded on this host at
  // all. Asserted as the two VALUES, because an edge read back as `null`
  // silently turns a grip drag into a body drag — which moves both dates.
  it('render with data-mine-timeline-grip="start"/"end", never data-task-id, when editable', () => {
    draw({ bar: bar({ canEdit: true }) });

    expect(screen.getByTestId('bar-grip-start').getAttribute('data-mine-timeline-grip')).toBe('start');
    expect(screen.getByTestId('bar-grip-end').getAttribute('data-mine-timeline-grip')).toBe('end');
    expect(screen.getByTestId('bar-grip-start').getAttribute('data-task-id')).toBeNull();
  });

  it('no longer carry Blade\'s own data-resize — one vocabulary, not two', () => {
    draw({ bar: bar({ canEdit: true }) });

    expect(screen.getByTestId('bar-grip-start').getAttribute('data-resize')).toBeNull();
  });

  it('sit at opacity 0 at rest and .55 on hover, dropping back on pointer leave', () => {
    draw({ bar: bar({ canEdit: true }) });
    const grip = screen.getByTestId('bar-grip-start');

    expect(grip.style.opacity).toBe('0');

    fireEvent.pointerEnter(screen.getByTestId('bar'));
    expect(grip.style.opacity).toBe('0.55');

    fireEvent.pointerLeave(screen.getByTestId('bar'));
    expect(grip.style.opacity).toBe('0');
  });
});

describe('the "more" badge — GanttLinks::plan()\'s own count, drawn inside the bar', () => {
  it('draws nothing at zero', () => {
    draw({ bar: bar({ linksUndrawnCount: 0 }) });
    expect(screen.queryByTestId('bar-more')).toBeNull();
  });

  it('draws the count and the already-resolved tooltip — this component calls no translator', () => {
    draw({ bar: bar({ linksUndrawnCount: 3, linksUndrawnTooltip: '3 links that are not drawn here' }) });
    const more = screen.getByTestId('bar-more');

    expect(more.textContent).toBe('3');
    expect(more.title).toBe('3 links that are not drawn here');
  });
});

describe('identity — the same data-* set timeline.blade.php\'s own bar carries', () => {
  it('carries task id, type, can-edit, band, rank, due, start, priority, assignee', () => {
    draw({
      bar: bar({
        taskId: 7,
        kind: 'approval',
        canEdit: true,
        band: 2,
        rank: 'm5',
        dueDate: '2026-10-01',
        startDate: null,
        priority: 'high',
        assigneeName: 'Noor',
      }),
    });
    const el = screen.getByTestId('bar');

    expect(el.getAttribute('data-task-id')).toBe('7');
    expect(el.getAttribute('data-task-type')).toBe('approval');
    expect(el.getAttribute('data-can-edit')).toBe('1');
    expect(el.getAttribute('data-band')).toBe('2');
    expect(el.getAttribute('data-rank')).toBe('m5');
    expect(el.getAttribute('data-due')).toBe('2026-10-01');
    expect(el.getAttribute('data-start')).toBe('');
    expect(el.getAttribute('data-priority')).toBe('high');
    expect(el.getAttribute('data-assignee')).toBe('Noor');
  });

  it('an ordinary task (kind absent) carries data-task-type="task"', () => {
    draw({ bar: bar({ kind: undefined }) });
    expect(screen.getByTestId('bar').getAttribute('data-task-type')).toBe('task');
  });
});

describe('pressing the bar', () => {
  it('calls onOpen with no arguments', () => {
    const onOpen = vi.fn();

    draw({ onOpen });
    screen.getByTestId('bar').click();

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith();
  });
});

describe('MineTimelineDeeperBadge — .tasks-gantt-deeper, exported here for MineTimelineGrid\'s name cell', () => {
  it('renders nothing at all when count is 0 — matching @if ($deeper > 0)', () => {
    const { container } = render(<MineTimelineDeeperBadge count={0} icon={icon} testID="deeper" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the glyph and the count, with the tooltip on the glyph (View has no title prop)', () => {
    render(<MineTimelineDeeperBadge count={4} tooltip="4 more inside" icon={icon} testID="deeper" />);

    expect(screen.getByTestId('deeper').getAttribute('aria-label')).toBe('4 more inside');
    expect(screen.getByTestId('icon:fas fa-diagram-next')).toBeTruthy();
    expect(screen.getByTestId('deeper').textContent).toContain('4');
  });
});

describe('the drag markers — `timelineDrag.ts`\'s own vocabulary, emitted on the bar itself', () => {
  it('carries data-mine-timeline-bar beside data-task-id, which is the whole of MINE_TIMELINE_BAR_SELECTOR', () => {
    draw({ bar: bar({ taskId: 7 }) });

    const node = screen.getByTestId('bar');

    expect(node.matches('[data-mine-timeline-bar][data-task-id]')).toBe(true);
    expect(node.getAttribute('data-task-id')).toBe('7');
  });

  // ⚠️ `web/menu/row.ts`'s OWN OPT-IN (`MENU_TARGETS`, `:183-193`). Blade's bar
  // wears `class="tasks-row …"` and is matched by that file's `OPENERS`, so a
  // right-click opens the row menu on a Blade bar; a Tier A row carries no
  // class at all and needs this attribute to be one of those elements.
  // ⚠️ THE KEYBOARD HALF OF THE DRAG ENGINE DEPENDS ON THIS. `timelineDrag.ts`
  // binds `keydown` on the GRID and reads `event.target.closest(bar)` —
  // `Shift`+Arrow moves the whole bar, `Alt`+Arrow its due end — so a bar the
  // reader cannot focus is a gesture that can never fire. Blade says
  // `tabindex="0" role="button"` in as many words (`timeline.blade.php:536`:
  // "a bar is neither a link nor a button, so without them the drawer would
  // be mouse-only here"); react-native-web's `Pressable` gives both, and this
  // is what says so out loud rather than trusting it.
  it('is focusable and announced as a button, which is what lets Shift/Alt+Arrow reach the engine', () => {
    draw();

    expect(screen.getByTestId('bar').getAttribute('tabindex')).toBe('0');
    expect(screen.getByTestId('bar').getAttribute('role')).toBe('button');
  });

  it('carries data-task-row, so a right-click and a long press still find a menu', () => {
    draw();

    expect(screen.getByTestId('bar').matches('[data-task-row][data-task-id]')).toBe(true);
  });

  // ⚠️ BOTH, ALWAYS, EMPTY WHEN ABSENT — `timeline.blade.php:543,549`, and
  // `mineTimelineMayMove()` needs only ONE of them non-empty
  // (`gantt-drag.js:170`: "ONE DATE IS ENOUGH, and requiring both was wrong").
  // A bar that emitted only the date it had would be a bar the engine reads
  // as having neither.
  it('emits data-start and data-due together, each empty when the task has none', () => {
    draw({ bar: bar({ startDate: null, dueDate: '2026-09-15' }) });

    const node = screen.getByTestId('bar');

    expect(node.getAttribute('data-start')).toBe('');
    expect(node.getAttribute('data-due')).toBe('2026-09-15');
  });

  it('emits data-can-edit as 1/0, the string mayMove() compares against', () => {
    draw({ bar: bar({ canEdit: false }) });
    expect(screen.getByTestId('bar').getAttribute('data-can-edit')).toBe('0');

    draw({ bar: bar({ canEdit: true }) });
    expect(screen.getAllByTestId('bar')[1].getAttribute('data-can-edit')).toBe('1');
  });

  // ⚠️ PRESENT OR ABSENT, NEVER `'0'` — `mineTimelineMayMove()` asks
  // `hasAttribute`, so any value at all refuses the drag.
  it('marks a summary bar with data-mine-timeline-summary and an ordinary bar with nothing', () => {
    draw({ bar: bar({ summary: true }) });
    expect(screen.getByTestId('bar').hasAttribute('data-mine-timeline-summary')).toBe(true);

    draw({ bar: bar({ summary: false }) });
    expect(screen.getAllByTestId('bar')[1].hasAttribute('data-mine-timeline-summary')).toBe(false);
  });
});
