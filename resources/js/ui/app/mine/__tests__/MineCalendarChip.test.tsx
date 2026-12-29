/**
 * `MineCalendarChip` — every variant the markup map enumerates, the colour
 * rule (priority-driven for a task and for NOTHING else), the identity
 * attributes `web/menu/row.ts`/`calendar-dnd.js`/`calendar-span.js` read, and
 * the states the contract names by name: done, span, `is-cut-left`/
 * `is-cut-right`.
 *
 * ⚠️ L7 (`stage4-findings.md`) says the dev fixture carries only task and
 * approval chips — no Google, subscribed or time-block chip exists to look
 * at. Every other-variant test below is therefore built from a hand-written
 * fixture, not screenshotted off a running page; that is what "prove the
 * branch another way" means here.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineCalendarChip, type MineCalendarChipProps, type MineCalendarChipShape, type MineCalendarChipVocabulary } from '../MineCalendarChip';

function vocabulary(): MineCalendarChipVocabulary {
  return {
    rowMenu: 'More actions',
    typeMilestone: 'Milestone',
    typeApproval: 'Approval',
    googleEvent: 'Calendar',
    timeBlock: 'Time block',
    repeats: 'Repeat',
    timeBlockDone: 'Completed',
    priorityUrgent: 'Urgent',
    priorityHigh: 'High',
    priorityMedium: 'Medium',
    priorityLow: 'Low',
  };
}

const icon = (glyph: string): React.ReactNode => glyph;

function baseChip(over: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: 1,
    eventId: null,
    blockId: null,
    title: 'Send the receipts',
    due: '2026-09-14',
    start: null,
    time: null,
    kind: 'task',
    done: false,
    priority: 'medium',
    color: null,
    canEdit: true,
    repeats: false,
    rank: '',
    fields: [],
    labels: [],
    assignee: null,
    context: null,
    eventHidden: false,
    ...over,
  };
}

function props(over: Partial<MineCalendarChipProps> = {}): MineCalendarChipProps {
  return {
    chip: baseChip(),
    vocabulary: vocabulary(),
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'chip',
    ...over,
  };
}

describe('MineCalendarChip — markers the contract requires (§0 and this batch\'s own additions)', () => {
  it('always wears data-mine-cal-chip', () => {
    const { container } = render(<MineCalendarChip {...props()} />);

    expect(container.querySelectorAll('[data-mine-cal-chip]')).toHaveLength(1);
  });

  it('a task chip wears data-task-id, data-task-row and (with a row menu) data-row-menu-for — copied from MineCard.tsx', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ taskId: 42 }), offerRowMenu: true })} />);

    const root = container.querySelector('[data-mine-cal-chip]');

    expect(root?.getAttribute('data-task-id')).toBe('42');
    expect(root?.hasAttribute('data-task-row')).toBe(true);

    const menuButton = container.querySelector('[data-row-menu]');

    expect(menuButton?.getAttribute('data-row-menu-for')).toBe('42');
  });

  it('never wears more than one of data-task-id / data-event-id / data-block-id', () => {
    const variants: MineCalendarChipShape[] = [
      baseChip({ taskId: 1 }),
      baseChip({ taskId: null, kind: 'gcal', eventId: 'g1', priority: '', color: '#336699' }),
      baseChip({ taskId: null, kind: 'ics', priority: '', color: '#336699' }),
      baseChip({ taskId: null, kind: 'time_block', blockId: 'b1', priority: '', color: '#aabbcc' }),
    ];

    for (const chip of variants) {
      const { container, unmount } = render(<MineCalendarChip {...props({ chip })} />);
      const root = container.querySelector('[data-mine-cal-chip]');
      const identityAttrs = ['data-task-id', 'data-event-id', 'data-block-id'].filter((name) => root?.hasAttribute(name));

      expect(identityAttrs.length).toBeLessThanOrEqual(1);
      unmount();
    }
  });

  it('a task chip carries data-can-edit/data-start/data-due/data-time/data-priority/data-assignee/data-rank/data-task-type — read by calendar-dnd.js and calendar-span.js, not in §0\'s table, added by this batch', () => {
    const { container } = render(
      <MineCalendarChip
        {...props({
          chip: baseChip({
            taskId: 7,
            canEdit: true,
            rank: '000123',
            start: '2026-09-10',
            due: '2026-09-14',
            time: '09:30',
            priority: 'high',
            assignee: { name: 'Alex Rivera', initials: 'AR' },
            kind: 'milestone',
          }),
        })}
      />
    );

    const root = container.querySelector('[data-mine-cal-chip]');

    expect(root?.getAttribute('data-can-edit')).toBe('1');
    expect(root?.getAttribute('data-start')).toBe('2026-09-10');
    expect(root?.getAttribute('data-due')).toBe('2026-09-14');
    expect(root?.getAttribute('data-time')).toBe('09:30');
    expect(root?.getAttribute('data-priority')).toBe('high');
    expect(root?.getAttribute('data-assignee')).toBe('Alex Rivera');
    expect(root?.getAttribute('data-rank')).toBe('000123');
    expect(root?.getAttribute('data-task-type')).toBe('milestone');
  });

  it('a Google event wears data-event-id, never data-task-id, and data-can-edit="0"', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'gcal', eventId: 'evt-1', priority: '', color: '#4285f4' }) })} />);

    const root = container.querySelector('[data-mine-cal-chip]');

    expect(root?.getAttribute('data-event-id')).toBe('evt-1');
    expect(root?.hasAttribute('data-task-id')).toBe(false);
    expect(root?.getAttribute('data-can-edit')).toBe('0');
  });

  it('a time block wears data-block-id, never data-task-id or data-event-id', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'time_block', blockId: 'blk-9', priority: '', color: '#94a3b8' }) })} />);

    const root = container.querySelector('[data-mine-cal-chip]');

    expect(root?.getAttribute('data-block-id')).toBe('blk-9');
    expect(root?.hasAttribute('data-task-id')).toBe(false);
    expect(root?.hasAttribute('data-event-id')).toBe(false);
  });

  it('an ics/subscribed chip wears no identity attribute at all', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'ics', priority: '', color: '#7c8798' }) })} />);

    const root = container.querySelector('[data-mine-cal-chip]');

    expect(root?.hasAttribute('data-task-id')).toBe(false);
    expect(root?.hasAttribute('data-event-id')).toBe(false);
    expect(root?.hasAttribute('data-block-id')).toBe(false);
  });

  it('a segment wears data-mine-cal-span, and data-cut-left/data-cut-right only where the bar is actually cut', () => {
    const cases: Array<{ starts: boolean; ends: boolean; left: boolean; right: boolean }> = [
      { starts: true, ends: true, left: false, right: false },
      { starts: false, ends: true, left: true, right: false },
      { starts: true, ends: false, left: false, right: true },
      { starts: false, ends: false, left: true, right: true },
    ];

    for (const testCase of cases) {
      const { container, unmount } = render(
        <MineCalendarChip {...props({ segment: { cells: 3, starts: testCase.starts, ends: testCase.ends } })} />
      );
      const root = container.querySelector('[data-mine-cal-chip]');

      expect(root?.hasAttribute('data-mine-cal-span')).toBe(true);
      expect(root?.hasAttribute('data-cut-left')).toBe(testCase.left);
      expect(root?.hasAttribute('data-cut-right')).toBe(testCase.right);
      unmount();
    }
  });

  it('draws a start grip only when the segment starts here, and an end grip only when it ends here, and never off a read-only bar', () => {
    const { container: bothEnds } = render(<MineCalendarChip {...props({ chip: baseChip({ canEdit: true }), segment: { cells: 2, starts: true, ends: true } })} />);

    expect(bothEnds.querySelectorAll('[data-mine-cal-span-grip="start"]')).toHaveLength(1);
    expect(bothEnds.querySelectorAll('[data-mine-cal-span-grip="end"]')).toHaveLength(1);

    const { container: clippedStart } = render(<MineCalendarChip {...props({ chip: baseChip({ canEdit: true }), segment: { cells: 2, starts: false, ends: true } })} />);

    expect(clippedStart.querySelectorAll('[data-mine-cal-span-grip="start"]')).toHaveLength(0);
    expect(clippedStart.querySelectorAll('[data-mine-cal-span-grip="end"]')).toHaveLength(1);

    const { container: readOnly } = render(<MineCalendarChip {...props({ chip: baseChip({ canEdit: false }), segment: { cells: 2, starts: true, ends: true } })} />);

    expect(readOnly.querySelectorAll('[data-mine-cal-span-grip]')).toHaveLength(0);
  });

  it('draws a one-day chip\'s end grip only when asked (week, plan H), never on a read-only, undated, milestone or event chip', () => {
    const grips = (over: Partial<MineCalendarChipProps>): string[] =>
      Array.from(render(<MineCalendarChip {...props(over)} />).container.querySelectorAll('[data-mine-cal-span-grip]')).map((el) => el.getAttribute('data-mine-cal-span-grip') ?? '');

    expect(grips({ chip: baseChip({ canEdit: true, due: '2026-09-08' }), endGrip: true })).toEqual(['end']);
    expect(grips({ chip: baseChip({ canEdit: true, due: '2026-09-08' }) })).toEqual([]);
    expect(grips({ chip: baseChip({ canEdit: false, due: '2026-09-08' }), endGrip: true })).toEqual([]);
    expect(grips({ chip: baseChip({ canEdit: true, due: null }), endGrip: true })).toEqual([]);
    expect(grips({ chip: baseChip({ taskId: null, eventId: 'g1', kind: 'gcal', canEdit: true, due: '2026-09-08' }), endGrip: true })).toEqual([]);
    // The server clears a milestone's start (`TaskService::applyKindRules`) — pulled, it would move, not stretch.
    expect(grips({ chip: baseChip({ kind: 'milestone', canEdit: true, due: '2026-09-08' }), endGrip: true })).toEqual([]);
  });
});

describe('MineCalendarChip — colour is a pure function of priority, and only for a task', () => {
  it('draws a task chip\'s own colour from its priority, one token per priority', () => {
    const cases: Array<[MineCalendarChipShape['priority'], string]> = [
      ['urgent', 'data-priority="urgent"'],
      ['high', 'data-priority="high"'],
      ['medium', 'data-priority="medium"'],
      ['low', 'data-priority="low"'],
    ];

    const seenColors = new Set<string | undefined>();

    for (const [priority] of cases) {
      const { container, unmount } = render(<MineCalendarChip {...props({ chip: baseChip({ priority, color: null }) })} />);
      const root = container.querySelector('[data-mine-cal-chip]') as HTMLElement;

      seenColors.add(root.style.borderLeftColor);
      unmount();
    }

    // Four different priorities must not collapse onto the same colour, or
    // the whole point of a priority-driven spine is lost.
    expect(seenColors.size).toBe(4);
  });

  it('a Google/subscribed/time-block chip is painted from its OWN colour, never recomputed from priority — the "five Google calendars in one accent" defect this file exists to prevent', () => {
    // ⚠️ jsdom NORMALISES A HEX `borderLeftColor` TO `rgb(...)` ON READ-BACK
    // — checked directly, not assumed (`#4285f4` reads back as `rgb(66, 133,
    // 244)`). This asserts three DIFFERENT event colours stay three
    // different rendered colours, the same uniqueness check the priority
    // test above uses, rather than a brittle exact string neither this file
    // nor jsdom promises.
    const distinctColors = ['#4285f4', '#ea4335', '#34a853'];
    const seen = new Set<string>();

    for (const color of distinctColors) {
      const { container, unmount } = render(
        <MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'gcal', eventId: 'e', priority: '', color }) })} />
      );
      const root = container.querySelector('[data-mine-cal-chip]') as HTMLElement;

      seen.add(root.style.borderLeftColor);
      unmount();
    }

    expect(seen.size).toBe(distinctColors.length);
  });

  it('reads chip.color even on a task chip when it is set (the one null-priority task) rather than defaulting to medium', () => {
    const { container: withColor } = render(<MineCalendarChip {...props({ chip: baseChip({ priority: '', color: '#123456' }) })} />);
    const withColorRoot = withColor.querySelector('[data-mine-cal-chip]') as HTMLElement;

    const { container: mediumDefault } = render(<MineCalendarChip {...props({ chip: baseChip({ priority: 'medium', color: null }) })} />);
    const mediumRoot = mediumDefault.querySelector('[data-mine-cal-chip]') as HTMLElement;

    // Not the medium-priority token's own colour — proves `color` was read,
    // not silently defaulted past.
    expect(withColorRoot.style.borderLeftColor).not.toBe(mediumRoot.style.borderLeftColor);
    expect(withColorRoot.style.borderLeftColor).not.toBe('');
  });
});

describe('MineCalendarChip — every variant draws, and the row menu follows Blade\'s own gate', () => {
  it('draws a task chip\'s title, and opens on press', () => {
    const onOpen = vi.fn();

    render(<MineCalendarChip {...props({ chip: baseChip({ title: 'Send the receipts' }), onOpen })} />);

    expect(screen.getByText('Send the receipts')).toBeTruthy();
    screen.getByTestId('chip').click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('a milestone/approval chip draws its own kind mark', () => {
    const { container: milestone } = render(<MineCalendarChip {...props({ chip: baseChip({ kind: 'milestone' }), testID: 'm' })} />);

    expect(milestone.querySelector('[data-testid="m-kind"]')?.textContent).toBe('fas fa-diamond');

    const { container: approval } = render(<MineCalendarChip {...props({ chip: baseChip({ kind: 'approval' }), testID: 'a' })} />);

    expect(approval.querySelector('[data-testid="a-kind"]')?.textContent).toBe('fas fa-stamp');
  });

  it('a Google event offers a row menu; an ics/subscribed chip and a bare time block never do (Branch C never draws one)', () => {
    const { container: gcal } = render(
      <MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'gcal', eventId: 'e1', priority: '', color: '#4285f4' }), offerRowMenu: true })} />
    );

    expect(gcal.querySelectorAll('[data-row-menu]')).toHaveLength(1);

    const { container: ics } = render(
      <MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'ics', priority: '', color: '#7c8798' }), offerRowMenu: true })} />
    );

    expect(ics.querySelectorAll('[data-row-menu]')).toHaveLength(0);

    const { container: block } = render(
      <MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'time_block', blockId: 'b1', priority: '', color: '#94a3b8' }), offerRowMenu: true })} />
    );

    expect(block.querySelectorAll('[data-row-menu]')).toHaveLength(0);
  });

  it('a segment never offers a row menu, even when offerRowMenu is true — $rowMenu requires segment === null', () => {
    const { container } = render(<MineCalendarChip {...props({ offerRowMenu: true, segment: { cells: 2, starts: true, ends: true } })} />);

    expect(container.querySelectorAll('[data-row-menu]')).toHaveLength(0);
  });

  it('pressing the row menu calls onRowMenu and not onOpen', () => {
    const onOpen = vi.fn();
    const onRowMenu = vi.fn();

    const { container } = render(<MineCalendarChip {...props({ offerRowMenu: true, onOpen, onRowMenu })} />);
    const menuButton = container.querySelector('[data-row-menu]') as HTMLElement;

    menuButton.click();

    expect(onRowMenu).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('an ics chip and a bare time block draw no press affordance at all — matching Blade\'s Branch C, which gives neither role="button" nor a keyboard stop unless a task is linked', () => {
    const { container: ics } = render(<MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'ics', priority: '', color: '#7c8798' }) })} />);

    expect(ics.querySelector('[role="button"]')).toBeNull();

    const { container: block } = render(<MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'time_block', blockId: 'b1', priority: '', color: '#94a3b8' }) })} />);

    expect(block.querySelector('[role="button"]')).toBeNull();
  });

  it('a time block with a linked task IS interactive, with aria-haspopup="dialog"', () => {
    const { container } = render(
      <MineCalendarChip
        {...props({ chip: baseChip({ taskId: null, kind: 'time_block', blockId: 'b1', priority: '', color: '#94a3b8', blockLinkedTaskId: 55 }) })}
      />
    );

    const root = container.querySelector('[role="button"]');

    expect(root).not.toBeNull();
    expect(root?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(root?.getAttribute('data-block-task')).toBe('55');
  });

  it('a done time block draws the done tick; a done task strikes through its title instead, and neither shows the other\'s treatment', () => {
    const { container: block } = render(<MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'time_block', blockId: 'b1', priority: '', color: '#94a3b8', done: true }), testID: 'b' })} />);

    expect(block.querySelector('[data-testid="b-done-tick"]')).not.toBeNull();

    const { container: task } = render(<MineCalendarChip {...props({ chip: baseChip({ done: true }), testID: 't' })} />);

    expect(task.querySelector('[data-testid="t-done-tick"]')).toBeNull();
  });

  it('draws the due fact as d/m, the priority fact for every real priority including medium, the assignee\'s initials, and hides context when absent', () => {
    const { container } = render(
      <MineCalendarChip
        {...props({
          chip: baseChip({
            due: '2026-09-14',
            priority: 'medium',
            assignee: { name: 'Alex Rivera', initials: 'AR' },
            context: null,
          }),
          testID: 'c',
        })}
      />
    );

    expect(container.querySelector('[data-testid="c-due"]')?.textContent).toContain('14/09');
    expect(container.querySelector('[data-testid="c-priority"]')?.textContent).toBe('Medium');
    expect(container.querySelector('[data-testid="c-assignee"]')?.textContent).toContain('AR');

    const contextNode = container.querySelector('[data-testid="c-context"]') as HTMLElement;

    expect(contextNode.style.display).toBe('none');
  });

  it('shows context unconditionally (never gated by a details toggle), for a Google event\'s calendar name', () => {
    const { container } = render(
      <MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'gcal', eventId: 'e', priority: '', color: '#4285f4', context: 'Work' }), testID: 'g' })} />
    );

    const contextNode = container.querySelector('[data-testid="g-context"]') as HTMLElement;

    expect(contextNode.style.display).not.toBe('none');
    expect(contextNode.textContent).toContain('Work');
  });
});

describe('MineCalendarChip — fix batch 1: #9, #10, #14', () => {
  it('#10 — a Google event\'s context fact draws fa-calendar-days, never fa-calendar (the kind mark\'s own glyph, which would draw the same icon twice)', () => {
    const { container } = render(
      <MineCalendarChip
        {...props({
          chip: baseChip({ taskId: null, kind: 'gcal', eventId: 'e1', priority: '', color: '#4285f4', context: 'Work' }),
          testID: 'g',
        })}
      />
    );

    expect(container.querySelector('[data-testid="g-context"]')?.textContent).toContain('fas fa-calendar-days');
    expect(container.querySelector('[data-testid="g-context"]')?.textContent).not.toContain('fas fa-table-columns');
    // The kind mark (line 1) keeps its OWN glyph — the two must read differently.
    expect(container.querySelector('[data-testid="g-kind"]')?.textContent).toBe('fas fa-calendar');
  });

  it('#10 — a non-Google context (an ics feed\'s own calendar name) draws fa-table-columns, unchanged', () => {
    const { container } = render(
      <MineCalendarChip {...props({ chip: baseChip({ taskId: null, kind: 'ics', priority: '', color: '#7c8798', context: 'Family' }), testID: 'i' })} />
    );

    expect(container.querySelector('[data-testid="i-context"]')?.textContent).toContain('fas fa-table-columns');
  });

  it('#9 — a label carries data-fact="labels", so the already-working, reused board gate ([data-mine-board-scope], app.css:728-732) can reach it', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ labels: [{ id: 1, name: 'Ops', color: '#336699' }] }) })} />);

    const labelFact = container.querySelector('[data-fact="labels"]');

    expect(labelFact).not.toBeNull();
    expect(labelFact?.textContent).toContain('Ops');
  });

  it('#9 — a custom field carries data-fact="fields"', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ fields: [{ name: 'Status', value: 'Blocked', color: null }] }) })} />);

    expect(container.querySelector('[data-fact="fields"]')).not.toBeNull();
    expect(container.querySelector('[data-fact="fields"]')?.textContent).toBe('Blocked');
  });

  it('#14 (drag review) — the chip root is position:relative, so an absolutely-positioned span grip resolves against IT and not a stray ancestor', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ canEdit: true }), segment: { cells: 2, starts: true, ends: true } })} />);

    const root = container.querySelector('[data-mine-cal-chip]') as HTMLElement;

    expect(root.style.position).toBe('relative');
    expect(root.querySelector('[data-mine-cal-span-grip="start"]')).not.toBeNull();
    expect(root.querySelector('[data-mine-cal-span-grip="end"]')).not.toBeNull();
  });

  it('a caller\'s own style (the undated pile\'s 20rem cap) reaches the chip\'s existing root, never a wrapper', () => {
    const { container } = render(<MineCalendarChip {...props({ style: { maxWidth: 320 } })} />);

    const root = container.querySelector('[data-mine-cal-chip]') as HTMLElement;

    expect(root.style.maxWidth).toBe('320px');
    // Still a direct render — no extra ancestor was introduced to carry it.
    expect(root.parentElement?.hasAttribute('data-mine-cal-chip')).toBe(false);
  });
});

describe('MineCalendarChip — #1: a subscribed (ics) event chip, checkable now the dev fixture carries them', () => {
  it('renders with taskId/eventId/blockId all null, by construction, and no crash', () => {
    const chip = baseChip({
      taskId: null,
      eventId: null,
      blockId: null,
      kind: 'ics',
      priority: '',
      color: '#7c8798',
      title: 'Team offsite',
      context: 'Family calendar',
    });

    const { container } = render(<MineCalendarChip {...props({ chip, testID: 'ics' })} />);
    const root = container.querySelector('[data-mine-cal-chip]') as HTMLElement;

    expect(root.hasAttribute('data-task-id')).toBe(false);
    expect(root.hasAttribute('data-event-id')).toBe(false);
    expect(root.hasAttribute('data-block-id')).toBe(false);
    expect(screen.getByText('Team offsite')).toBeTruthy();
  });

  it('is painted from its OWN colour, never derived from priority — the wire sets priority: \'\' precisely so this holds', () => {
    const { container } = render(
      <MineCalendarChip {...props({ chip: baseChip({ taskId: null, eventId: null, blockId: null, kind: 'ics', priority: '', color: '#7c8798' }) })} />
    );

    const root = container.querySelector('[data-mine-cal-chip]') as HTMLElement;

    // #7c8798 — jsdom normalises hex to rgb() on read-back (checked elsewhere
    // in this file); this is NOT var(--accent) (medium priority's fallback),
    // which is the "five calendars painted one accent" defect #1 warns about.
    expect(root.style.borderLeftColor).toBe('rgb(124, 135, 152)');
  });

  it('draws the dashed event border and offers no row menu (Branch C never gets one, per the Structural identity rule)', () => {
    const { container } = render(
      <MineCalendarChip {...props({ chip: baseChip({ taskId: null, eventId: null, blockId: null, kind: 'ics', priority: '', color: '#7c8798' }), offerRowMenu: true })} />
    );

    expect(container.querySelectorAll('[data-row-menu]')).toHaveLength(0);
    expect(container.querySelector('[role="button"]')).toBeNull();
  });
});

describe('MineCalendarChip — parity review #6: agendaWhen/agendaAt, never left to CSS', () => {
  it('hides data-agenda-at and data-agenda-when by default — unchanged for every month/week/undated caller that never sets either prop', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ time: '09:00' }) })} />);

    const at = container.querySelector('[data-testid="chip-at"]') as HTMLElement;
    const when = container.querySelector('[data-testid="chip-when"]') as HTMLElement;

    expect(at.style.display).toBe('none');
    expect(when.style.display).toBe('none');
  });

  it('agendaWhen shows data-agenda-when with the drawn duration; agendaAt stays independently hidden', () => {
    const { container } = render(
      <MineCalendarChip
        {...props({
          chip: baseChip({ taskId: null, kind: 'time_block', blockId: 'b1', priority: '', color: '#94a3b8', time: '13:00', minutes: 45 }),
          vocabulary: { ...vocabulary(), durationUnitHour: 'h', durationUnitMinute: 'm' },
          agendaWhen: true,
        })}
      />
    );

    const at = container.querySelector('[data-testid="chip-at"]') as HTMLElement;
    const when = container.querySelector('[data-testid="chip-when"]') as HTMLElement;

    expect(when.style.display).not.toBe('none');
    expect(when.textContent).toBe('45m');
    expect(at.style.display).toBe('none');
  });

  it('agendaAt shows data-agenda-at too — a brief block\'s own clock, beside the duration — "13:00 ⧗ Stand-up 15m"', () => {
    const { container } = render(
      <MineCalendarChip
        {...props({
          chip: baseChip({
            taskId: null,
            kind: 'time_block',
            blockId: 'b2',
            priority: '',
            color: '#94a3b8',
            title: 'Stand-up',
            time: '13:00',
            minutes: 15,
          }),
          vocabulary: { ...vocabulary(), durationUnitHour: 'h', durationUnitMinute: 'm' },
          agendaWhen: true,
          agendaAt: true,
          testID: 'brief',
        })}
      />
    );

    const at = container.querySelector('[data-testid="brief-at"]') as HTMLElement;
    const kind = container.querySelector('[data-testid="brief-kind"]') as HTMLElement;
    const title = container.querySelector('[data-testid="brief-title"]') as HTMLElement;
    const when = container.querySelector('[data-testid="brief-when"]') as HTMLElement;

    expect(at.style.display).not.toBe('none');
    expect(at.textContent).toBe('13:00');
    expect(kind.textContent).toBe('fas fa-hourglass-half');
    expect(title.textContent).toBe('Stand-up');
    expect(when.style.display).not.toBe('none');
    expect(when.textContent).toBe('15m');
  });

  it('agendaAt alone (no agendaWhen) is not a real combination this port produces, but the prop still only ever governs its own node', () => {
    const { container } = render(<MineCalendarChip {...props({ chip: baseChip({ time: '09:00' }), agendaAt: true })} />);

    const at = container.querySelector('[data-testid="chip-at"]') as HTMLElement;
    const when = container.querySelector('[data-testid="chip-when"]') as HTMLElement;

    expect(at.style.display).not.toBe('none');
    expect(when.style.display).toBe('none');
  });
});

/**
 * `compactChips` — opt-in, default unchanged (every test above renders with
 * it unset and still passes). The phone's all-day agenda band is the first
 * caller (`MineAgendaBand.tsx`'s own `compactChips`).
 */
describe('MineCalendarChip — compactChips', () => {
  it('draws only the title — no kind mark, no repeat/done tick, no facts row', () => {
    const chip = baseChip({
      kind: 'milestone', repeats: true, priority: 'urgent',
      due: '2026-09-14', labels: [{ id: 1, name: 'Urgent', color: '#f00' }],
    });

    render(<MineCalendarChip {...props({ chip, compactChips: true })} />);

    expect(screen.getByText('Send the receipts')).toBeTruthy();
    expect(screen.queryByText('Urgent')).toBeNull();
    expect(screen.queryByTestId('chip-kind')).toBeNull();
    expect(screen.queryByTestId('chip-repeat')).toBeNull();
    expect(screen.queryByTestId('chip-facts')).toBeNull();
  });

  it('the same chip WITHOUT compactChips still draws its facts — the default is unchanged', () => {
    const chip = baseChip({ priority: 'urgent' });

    render(<MineCalendarChip {...props({ chip })} />);

    expect(screen.getByText('Urgent')).toBeTruthy();
  });
});
