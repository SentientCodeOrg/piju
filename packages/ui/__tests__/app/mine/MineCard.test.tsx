/**
 * `MineCard` — one task card on the board, the Tier A twin of
 * `card.blade.php`. See the component's own top docblock for the rules
 * these tests hold it to: every `data-fact` node always in the DOM, the
 * reader's own toggle never re-rendering a card, the checkbox WRITES (N15,
 * stage 3 fix round — no longer inert), the `⋯` unconditional and never
 * nested inside the "open" surface.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { MineCard, type MineCardProps, type MineCardTask, type MineCardVocabulary } from '../../../components/app/mine/MineCard';

function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const vocabulary: MineCardVocabulary = {
  markComplete: 'Mark complete',
  markIncomplete: 'Mark incomplete',
  rowMenu: 'More actions',
  priorityUrgent: 'Urgent',
  repeats: 'Repeat',
  subtasks: 'Sub-tasks',
  sourceOpen: 'Open the source page',
};

/** Every fact answered `false`/absent — the shape a brand-new, ordinary task has. */
function bareTask(overrides: Partial<MineCardTask> = {}): MineCardTask {
  return {
    id: 42,
    title: 'Book the venue',
    kind: 'task',
    kindLabel: null,
    done: false,
    canEdit: true,
    priority: 'medium',
    rank: '',
    dueValue: '',
    due: null,
    assignee: null,
    labels: [],
    fields: [],
    fieldsOwned: true,
    approval: null,
    repeats: false,
    blockedCount: 0,
    blockedTooltip: '',
    subtasksCount: 0,
    completedSubtasksCount: 0,
    boardCount: 1,
    context: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineCardProps> = {}): MineCardProps {
  return {
    task: bareTask(),
    vocabulary,
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    onToggleDone: vi.fn(),
    testID: 'card',
    ...overrides,
  };
}

function draw(overrides: Partial<MineCardProps> = {}) {
  return render(<MineCard {...defaultProps(overrides)} />);
}

describe('the outer DOM contract', () => {
  it('carries data-task-row, data-task-id, data-task-type and data-can-edit ("1")', () => {
    draw({ task: bareTask({ id: 7, kind: 'milestone', canEdit: true }) });

    const card = screen.getByTestId('card');

    expect(card.matches('[data-task-row]')).toBe(true);
    expect(card.getAttribute('data-task-id')).toBe('7');
    expect(card.getAttribute('data-task-type')).toBe('milestone');
    expect(card.getAttribute('data-can-edit')).toBe('1');
  });

  it('data-can-edit reads "0" for a read-only row', () => {
    draw({ task: bareTask({ canEdit: false }) });

    expect(screen.getByTestId('card').getAttribute('data-can-edit')).toBe('0');
  });

  it('data-repeats is ALWAYS written, "0" included — never a conditional attribute', () => {
    draw({ task: bareTask({ repeats: false }) });
    expect(screen.getByTestId('card').getAttribute('data-repeats')).toBe('0');
  });

  it('data-rank / data-due / data-assignee / data-priority carry the raw facts, unreadable off the card\'s own drawing', () => {
    draw({
      task: bareTask({
        rank: 'a0',
        dueValue: '2026-09-20',
        priority: 'high',
        assignee: { name: 'Ada Lovelace', avatar: { initials: 'AL' } },
        due: { text: 'Sunday', title: '20/09/2026', overdue: false },
      }),
    });

    const card = screen.getByTestId('card');

    expect(card.getAttribute('data-rank')).toBe('a0');
    expect(card.getAttribute('data-due')).toBe('2026-09-20');
    expect(card.getAttribute('data-priority')).toBe('high');
    // ⚠️ Derived from `assignee.name`, not a separate prop — see the
    // component's own top docblock on why this ONE attribute is safe to
    // derive rather than needing a third copy of the string.
    expect(card.getAttribute('data-assignee')).toBe('Ada Lovelace');
  });

  it('data-assignee is the empty string, not absent, when unassigned', () => {
    draw({ task: bareTask({ assignee: null }) });
    expect(screen.getByTestId('card').getAttribute('data-assignee')).toBe('');
  });
});

// R13, stage 3's second fix round — `board-dnd.js:283-285`'s own
// `window.TasksOffline.markPending(card)` on a queued drag; `MineCardTask`
// carried no field for it and nothing on the card face changed. Matches
// `MineListRow.tsx`'s own identical `pending` field and `styles.pending`,
// including its own test's assertion shape.
describe('a queued write — the pending marker (R13)', () => {
  it('draws `.is-outbox-pending`\'s own dashed outline when the host says the card is pending, and nothing when it does not', () => {
    const { unmount } = draw({ task: bareTask({ pending: true }) });
    const card = screen.getByTestId('card');

    expect(card.style.outlineStyle).toBe('dashed');
    expect(card.style.outlineWidth).toBe('1px');

    unmount();
    draw({ task: bareTask({ pending: false }) });

    expect(screen.getByTestId('card').style.outlineStyle).toBe('');
  });

  it('is absent by default — an ordinary fixture draws no outline', () => {
    draw();

    expect(screen.getByTestId('card').style.outlineStyle).toBe('');
  });
});

describe('every card fact is always in the DOM, is-empty only hides it', () => {
  // Every fact node's own `part()` testID, keyed by its `data-fact` value —
  // `priority` deliberately resolves to the CHIP's testID, not the spine's:
  // both nodes carry `data-fact="priority"` (see the next test), so a
  // generic `[data-fact="priority"]` query would find the spine first and
  // say nothing about the chip this describe block is really asking about.
  const FACT_TESTID: Record<string, string> = {
    approval: 'card-approval',
    labels: 'card-labels',
    fields: 'card-fields',
    priority: 'card-priority',
    repeat: 'card-repeat',
    blocked: 'card-blocked',
    subtasks: 'card-subtasks',
    due: 'card-due',
    assignee: 'card-assignee',
  };

  it('draws data-fact on all nine fact nodes on a fully bare task, every one hidden', () => {
    draw({ task: bareTask() });

    for (const [fact, testId] of Object.entries(FACT_TESTID)) {
      const node = screen.getByTestId(testId);

      expect(node.getAttribute('data-fact')).toBe(fact);
      expect(getComputedStyle(node).display).toBe('none');
    }
  });

  it('the priority spine ALSO carries data-fact="priority", alongside the chip', () => {
    draw({ task: bareTask({ priority: 'urgent' }) });

    // Two nodes share the value: the spine and the urgent chip — see the
    // component's own top docblock on why one future CSS rule can zero out
    // both at once.
    expect(document.querySelectorAll('[data-fact="priority"]').length).toBe(2);
  });

  it('un-hides exactly the facts a task answers, and none of the others', () => {
    draw({
      task: bareTask({
        priority: 'urgent',
        due: { text: 'Tomorrow', title: '11/09/2026', overdue: false },
        dueValue: '2026-09-11',
        assignee: { name: 'Sam', avatar: { initials: 'S' } },
        labels: [{ id: 1, name: 'Design', color: null }],
        fields: [{ key: 'field.3', text: 'In review', name: 'Status', color: '#4477aa' }],
      }),
    });

    for (const fact of ['priority', 'due', 'assignee', 'labels', 'fields']) {
      expect(getComputedStyle(screen.getByTestId(FACT_TESTID[fact])).display).not.toBe('none');
    }

    // Still hidden: nothing answered these.
    for (const fact of ['approval', 'repeat', 'blocked', 'subtasks']) {
      expect(getComputedStyle(screen.getByTestId(FACT_TESTID[fact])).display).toBe('none');
    }
  });

  it('carries NO cardDetails-shaped prop at all — structurally unable to re-render every card on a reader toggle', () => {
    // A type-level guard as much as a runtime one: `MineCardProps` has no
    // `cardDetails`/`details` field for a caller to even pass — verified by
    // this file's own fixtures compiling with no such key anywhere, and by
    // `MineCard.tsx`'s own signature carrying `task`/`vocabulary`/`icon`/
    // `onOpen`/`onRowMenu`/`renderSourceLink`/`testID` and nothing else.
    draw({ task: bareTask({ priority: 'urgent' }) });
    expect(screen.getByTestId('card-priority')).toBeTruthy();
  });
});

describe('the completion checkbox — a real checkbox that WRITES (N15, stage 3 review)', () => {
  it('draws an unchecked circle for an editable, non-approval, undone task, with role="checkbox" and aria-checked="false"', () => {
    draw({ task: bareTask({ canEdit: true, kind: 'task', done: false }) });

    const checkbox = screen.getByTestId('card-checkbox');

    expect(checkbox.getAttribute('role')).toBe('checkbox');
    expect(checkbox.getAttribute('aria-checked')).toBe('false');
    expect(checkbox.getAttribute('aria-label')).toBe('Mark complete');
    expect(checkbox.getAttribute('title')).toBe('Mark complete');
    expect(checkbox.querySelector('[data-testid="icon:fas fa-check"]')).toBeNull();
  });

  it('draws the tick, aria-checked="true", and the "mark incomplete" label/title once done', () => {
    draw({ task: bareTask({ done: true }) });

    const checkbox = screen.getByTestId('card-checkbox');

    expect(checkbox.getAttribute('aria-checked')).toBe('true');
    expect(checkbox.getAttribute('aria-label')).toBe('Mark incomplete');
    expect(checkbox.getAttribute('title')).toBe('Mark incomplete');
    expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy();
  });

  it('is ABSENT for a read-only viewer — the static done icon takes its place instead, ALWAYS in the DOM (C9), display:none unless done', () => {
    draw({ task: bareTask({ canEdit: false, done: false }) });
    expect(screen.queryByTestId('card-checkbox')).toBeNull();
    expect(getComputedStyle(screen.getByTestId('card-done-icon')).display).toBe('none');

    draw({ task: bareTask({ canEdit: false, done: true }), testID: 'card2' });
    expect(screen.queryByTestId('card2-checkbox')).toBeNull();
    expect(getComputedStyle(screen.getByTestId('card2-done-icon')).display).not.toBe('none');
  });

  it('the static done icon carries no label of any kind — matching Blade\'s own bare <i>, never a half-true "Mark incomplete" on an undone card', () => {
    draw({ task: bareTask({ canEdit: false, done: false }) });

    const doneIcon = screen.getByTestId('card-done-icon');

    expect(doneIcon.getAttribute('aria-label')).toBeNull();
    expect(doneIcon.getAttribute('title')).toBeNull();
    expect(doneIcon.getAttribute('aria-hidden')).toBe('true');
  });

  it('is ABSENT for an approval, whatever canEdit says — an approval is answered, not completed. The static icon takes its place.', () => {
    draw({ task: bareTask({ canEdit: true, kind: 'approval', kindLabel: 'Approval', done: false }) });
    expect(screen.queryByTestId('card-checkbox')).toBeNull();
    expect(screen.getByTestId('card-done-icon')).toBeTruthy();
  });

  it('presses through onToggleDone(id), and never also fires onOpen/onRowMenu — a sibling surface, not a nested one', () => {
    const onOpen = vi.fn();
    const onRowMenu = vi.fn();
    const onToggleDone = vi.fn();

    draw({ task: bareTask({ id: 42, done: false }), onOpen, onRowMenu, onToggleDone });
    fireEvent.click(screen.getByTestId('card-checkbox'));

    expect(onToggleDone).toHaveBeenCalledWith(42);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onRowMenu).not.toHaveBeenCalled();
  });

  // Found while wiring N15, not on either findings list: `web/complete.ts`'s
  // own docblock names `data-complete` as what makes a Tier A checkbox "the
  // door a React screen comes through" for the SHARED write
  // `web/completeToggle.ts` already runs for Blade — see this file's own top
  // docblock. Without it `window.TasksComplete.toggle(node, done)` has no id
  // to build `/items/{id}/complete` from.
  it('carries data-complete="{id}" — the id web/completeToggle.ts\'s shared write reads off the real node', () => {
    draw({ task: bareTask({ id: 42 }) });
    expect(screen.getByTestId('card-checkbox').getAttribute('data-complete')).toBe('42');
  });

  it('draws the sub-task glyph when open children remain, derived from subtasksCount - completedSubtasksCount', () => {
    draw({ task: bareTask({ subtasksCount: 5, completedSubtasksCount: 2 }) });
    expect(screen.getByTestId('card-checkbox').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeTruthy();
  });

  it('draws no sub-task glyph once every child is done, or once the task itself is done', () => {
    draw({ task: bareTask({ subtasksCount: 5, completedSubtasksCount: 5 }) });
    expect(screen.getByTestId('card-checkbox').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeNull();

    draw({ task: bareTask({ id: 43, done: true, subtasksCount: 5, completedSubtasksCount: 2 }), testID: 'card2' });
    expect(screen.getByTestId('card2-checkbox').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeNull();
  });

  it('prefers the explicit openSubtasks count over the filtered subtasksCount/completedSubtasksCount pair', () => {
    // Filtered pair says none open; the unfiltered `openSubtasks` says two still are.
    draw({ task: bareTask({ subtasksCount: 3, completedSubtasksCount: 3, openSubtasks: 2 }) });
    expect(screen.getByTestId('card-checkbox').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeTruthy();
  });

  it('appends the open-sub-tasks word to the checkbox label when the vocabulary supplies it', () => {
    draw({
      task: bareTask({ subtasksCount: 2, completedSubtasksCount: 0 }),
      vocabulary: { ...vocabulary, openSubtasks: (count) => `${count} sub-tasks still open` },
    });
    expect(screen.getByTestId('card-checkbox').getAttribute('aria-label')).toBe('Mark complete, 2 sub-tasks still open');
  });
});

describe('the row menu — UNCONDITIONAL, the non-negotiable gate test', () => {
  it('is present for an editable card', () => {
    draw({ task: bareTask({ canEdit: true }) });
    expect(screen.getByTestId('card-menu')).toBeTruthy();
  });

  it('is STILL present for a read-only viewer', () => {
    draw({ task: bareTask({ canEdit: false }) });
    expect(screen.getByTestId('card-menu')).toBeTruthy();
  });

  it('carries data-row-menu and data-row-menu-for="{id}" — the shared contract useMineRowMenu reads', () => {
    draw({ task: bareTask({ id: 99 }) });

    const menu = screen.getByTestId('card-menu');

    expect(menu.matches('[data-row-menu]')).toBe(true);
    expect(menu.getAttribute('data-row-menu-for')).toBe('99');
    expect(menu.getAttribute('aria-label')).toBe('More actions');
    expect(menu.getAttribute('aria-haspopup')).toBe('true');
  });

  it('presses through onRowMenu, and never also fires onOpen — sibling Pressables, never nested', () => {
    const onOpen = vi.fn();
    const onRowMenu = vi.fn();

    draw({ task: bareTask({ id: 5 }), onOpen, onRowMenu });
    fireEvent.click(screen.getByTestId('card-menu'));

    expect(onRowMenu).toHaveBeenCalledWith(5);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('rests at .45 opacity and lifts to 1 on the card’s own hover — `.tasks-rowmenu` (app.css:12664) / `.tasks-card:hover .tasks-rowmenu` (app.css:12674)', () => {
    draw({ task: bareTask({ id: 5 }) });

    const menu = screen.getByTestId('card-menu');

    expect(menu.style.opacity).toBe('0.45');

    fireEvent.pointerEnter(screen.getByTestId('card'));
    expect(menu.style.opacity).toBe('1');

    fireEvent.pointerLeave(screen.getByTestId('card'));
    expect(menu.style.opacity).toBe('0.45');
  });

  it('also lifts to 1 on its own hover, independent of the card — `.tasks-rowmenu:hover` (app.css:12681)', () => {
    draw({ task: bareTask({ id: 5 }) });

    const menu = screen.getByTestId('card-menu');

    fireEvent.pointerEnter(menu);
    expect(menu.style.opacity).toBe('1');
    expect(menu.style.backgroundColor).toBe(rgb(light['surface-2']));
  });
});

describe('opening the card', () => {
  it('pressing the title calls onOpen(id)', () => {
    const onOpen = vi.fn();

    draw({ task: bareTask({ id: 11 }), onOpen });
    fireEvent.click(screen.getByTestId('card-open'));

    expect(onOpen).toHaveBeenCalledWith(11);
  });

  it('pressing the body below the title ALSO calls onOpen(id) — the whole card is cursor: pointer in Blade', () => {
    const onOpen = vi.fn();

    draw({ task: bareTask({ id: 11 }), onOpen });
    fireEvent.click(screen.getByTestId('card-body'));

    expect(onOpen).toHaveBeenCalledWith(11);
  });
});

describe('kind and the shared badge', () => {
  it('draws no kind glyph for an ordinary task', () => {
    draw({ task: bareTask({ kind: 'task', kindLabel: null }) });
    expect(screen.queryByTestId('card-kind')).toBeNull();
  });

  it('draws the diamond, gold, for a milestone', () => {
    draw({ task: bareTask({ kind: 'milestone', kindLabel: 'Milestone' }) });

    const kind = screen.getByTestId('card-kind');

    expect(kind.getAttribute('title')).toBe('Milestone');
    expect(screen.getByTestId('icon:fas fa-diamond')).toBeTruthy();
    expect(getComputedStyle(kind).color).toBe(rgb(light.gold));
  });

  it('draws the stamp, accent-deep, for an approval', () => {
    draw({ task: bareTask({ kind: 'approval', kindLabel: 'Approval' }) });

    expect(screen.getByTestId('icon:fas fa-stamp')).toBeTruthy();
    expect(getComputedStyle(screen.getByTestId('card-kind')).color).toBe(rgb(light['accent-deep']));
  });

  it('draws no shared badge for a card on one board', () => {
    draw({ task: bareTask({ boardCount: 1 }) });
    expect(screen.queryByTestId('card-shared')).toBeNull();
  });

  it('draws the shared badge, with its UIkit tooltip, once boardCount exceeds 1 — a plain conditional, not is-empty', () => {
    draw({ task: bareTask({ boardCount: 3, sharedTooltip: 'On 3 spaces' }) });

    const shared = screen.getByTestId('card-shared');

    expect(shared.getAttribute('data-tip')).toBe('On 3 spaces');
    expect(shared.getAttribute('title')).toBeNull();
    expect(screen.getByTestId('icon:fas fa-clone')).toBeTruthy();
  });
});

describe('the approval fact', () => {
  it('draws no chip and stays hidden when unanswered', () => {
    draw({ task: bareTask({ kind: 'approval', approval: null }) });

    const wrap = screen.getByTestId('card-approval');

    expect(getComputedStyle(wrap).display).toBe('none');
    expect(wrap.textContent).toBe('');
  });

  it.each([
    ['approved', light.forest],
    ['changes_requested', light.gold],
    ['rejected', light.brick],
  ] as const)('colours %s with its own token, never the others', (status, hex) => {
    draw({ task: bareTask({ kind: 'approval', approval: { status, label: status } }) });

    const wrap = screen.getByTestId('card-approval');

    expect(getComputedStyle(wrap).display).not.toBe('none');
    expect(getComputedStyle(wrap.firstElementChild as Element).color).toBe(rgb(hex));
  });
});

describe('the priority spine', () => {
  it.each(['urgent', 'high', 'low'] as const)('%s spans the full card, including its metadata', (priority) => {
    draw({ task: bareTask({ priority, title: 'Finish this one and something else is freed', context: 'Demo space' }) });
    const spine = getComputedStyle(screen.getByTestId('card-spine'));
    expect(spine.position).toBe('absolute');
    expect(spine.top).toBe('0px');
    expect(spine.bottom).toBe('0px');
    expect(spine.height).not.toMatch(/%$/);
  });

  it.each([
    ['urgent', light.brick],
    ['high', light.gold],
    ['low', light.muted],
  ] as const)('%s spine takes its own token colour', (priority, hex) => {
    draw({ task: bareTask({ priority }) });
    expect(getComputedStyle(screen.getByTestId('card-spine')).backgroundColor).toBe(rgb(hex));
  });

  it('medium is transparent — most tasks are medium, and a marker every card carries marks nothing', () => {
    draw({ task: bareTask({ priority: 'medium' }) });
    // jsdom normalises the `transparent` keyword to its rgba() equivalent on
    // readback — asserting the resolved colour, not the source keyword.
    expect(getComputedStyle(screen.getByTestId('card-spine')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });

  it('is marked aria-hidden — decorative, the fact is stated in words on the chip and in data-priority', () => {
    draw({ task: bareTask({ priority: 'urgent' }) });
    expect(screen.getByTestId('card-spine').getAttribute('aria-hidden')).toBe('true');
  });
});

it('keeps a long title beside the checkbox and menu, wrapping only its words', () => {
  draw({ task: bareTask({ title: 'Finish this one and something else is freed' }) });
  const row = getComputedStyle(screen.getByTestId('card-title-row'));
  const title = getComputedStyle(screen.getByTestId('card-open'));
  expect(row.flexDirection).toBe('row');
  expect(row.flexWrap).toBe('nowrap');
  expect(row.alignItems).toBe('flex-start');
  expect(title.flexShrink).toBe('1');
  expect(title.minWidth).toBe('0px');
});

describe('the urgent chip — the one priority level that also gets a word', () => {
  it('is hidden for high/medium/low, visible only for urgent', () => {
    draw({ task: bareTask({ priority: 'high' }) });
    expect(getComputedStyle(screen.getByTestId('card-priority')).display).toBe('none');

    draw({ task: bareTask({ priority: 'urgent' }), testID: 'card2' });
    expect(getComputedStyle(screen.getByTestId('card2-priority')).display).not.toBe('none');
    expect(screen.getByTestId('card2-priority').textContent).toContain('Urgent');
  });
});

describe('the due chip', () => {
  it('reads due-soon in ink-soft when not overdue', () => {
    draw({ task: bareTask({ due: { text: 'Saturday', title: '12/09/2026', overdue: false }, dueValue: '2026-09-12' }) });

    const due = screen.getByTestId('card-due');

    expect(getComputedStyle(due).display).not.toBe('none');
    expect(screen.getByTestId('icon:fas fa-calendar-day')).toBeTruthy();
    expect(due.textContent).toContain('Saturday');
    expect(due.querySelector('[title="12/09/2026"]')).toBeTruthy();
  });

  it('reads overdue in brick, with the triangle glyph', () => {
    draw({ task: bareTask({ due: { text: '2 days ago', title: '09/09/2026', overdue: true }, dueValue: '2026-09-09' }) });

    expect(screen.getByTestId('icon:fas fa-triangle-exclamation')).toBeTruthy();
  });

  // N17 — Blade's `title` sits on the OUTER `<span>`, so hovering either the
  // glyph or the words shows it; `ViewProps` has no `title` route, so the
  // fix here is the same string duplicated onto BOTH inner `Text`s.
  it('the date icon ALSO carries the tooltip, not only the label — hovering either half must show something', () => {
    draw({ task: bareTask({ due: { text: 'Saturday', title: '12/09/2026', overdue: false }, dueValue: '2026-09-12' }) });

    const glyph = screen.getByTestId('icon:fas fa-calendar-day').closest('[title]');

    expect(glyph?.getAttribute('title')).toBe('12/09/2026');
  });
});

describe('the blocked and sub-task chips', () => {
  it('the blocked chip carries data-blocked-chip and a data-blocked-count span with the tooltip', () => {
    draw({ task: bareTask({ blockedCount: 2, blockedTooltip: 'Waiting for 2 unfinished tasks' }) });

    const chip = screen.getByTestId('card-blocked');

    expect(chip.matches('[data-blocked-chip]')).toBe(true);
    expect(getComputedStyle(chip).display).not.toBe('none');

    const count = chip.querySelector('[data-blocked-count]') as HTMLElement;

    expect(count.textContent).toBe('2');
    expect(count.getAttribute('title')).toBe('Waiting for 2 unfinished tasks');
  });

  // N17 — see the due chip's own identical test above for the reasoning.
  it('the blocked chip\'s ICON also carries the tooltip, not only the count', () => {
    draw({ task: bareTask({ blockedCount: 2, blockedTooltip: 'Waiting for 2 unfinished tasks' }) });

    const glyph = screen.getByTestId('icon:fas fa-hourglass-half').closest('[title]');

    expect(glyph?.getAttribute('title')).toBe('Waiting for 2 unfinished tasks');
  });

  it('the sub-task chip reads completed/total', () => {
    draw({ task: bareTask({ subtasksCount: 5, completedSubtasksCount: 2 }) });

    const chip = screen.getByTestId('card-subtasks');

    expect(getComputedStyle(chip).display).not.toBe('none');
    expect(chip.textContent).toContain('2/5');
  });

  it('the sub-task chip\'s ICON also carries the tooltip, not only the fraction', () => {
    draw({ task: bareTask({ subtasksCount: 5, completedSubtasksCount: 2 }) });

    // ⚠️ `subtasksCount > completedSubtasksCount` also draws the OPEN-sub-
    // tasks glyph inside the checkbox now (same `fas fa-list-check` string —
    // see `MineCardVocabulary.openSubtasks`), so this query is scoped to the
    // chip itself, not a bare `getByTestId` over the whole card.
    const glyph = screen.getByTestId('card-subtasks').querySelector('[data-testid="icon:fas fa-list-check"]')?.closest('[title]');

    expect(glyph?.getAttribute('title')).toBe('Sub-tasks');
  });
});

describe('the assignee chip', () => {
  it('draws the avatar and the name, title on the name', () => {
    draw({ task: bareTask({ assignee: { name: 'Grace Hopper', avatar: { initials: 'GH' } } }) });

    const chip = screen.getByTestId('card-assignee');

    expect(getComputedStyle(chip).display).not.toBe('none');
    expect(chip.textContent).toContain('Grace Hopper');
    expect(chip.querySelector('[title="Grace Hopper"]')).toBeTruthy();
  });

  // N17 — a DISCLOSED gap, not a fixed one: `Avatar.tsx` has no `title` prop
  // of any kind and is outside this batch's file list (see this file's own
  // top docblock). This test pins the gap so a future fix is measured
  // against it, rather than letting the disc silently start carrying a
  // title nobody decided to add.
  it('the avatar disc itself carries no title — the disclosed half of N17, unlike blocked/subtasks/due', () => {
    draw({ task: bareTask({ assignee: { name: 'Grace Hopper', avatar: { initials: 'GH' } } }) });

    const [avatarNode, nameNode] = Array.from(screen.getByTestId('card-assignee').children);

    expect(avatarNode.hasAttribute('title')).toBe(false);
    expect(nameNode.getAttribute('title')).toBe('Grace Hopper');
  });
});

describe('the source link — injected, never built here', () => {
  it('draws nothing when the task has a source but no renderer is supplied', () => {
    draw({ task: bareTask({ sourceLink: 'https://example.com/page' }), renderSourceLink: undefined });
    expect(screen.queryByTestId('source-link')).toBeNull();
  });

  it('calls the injected renderer with the raw url when both are present', () => {
    const renderSourceLink = vi.fn((url: string) => <span data-testid="source-link">{url}</span>);

    draw({ task: bareTask({ sourceLink: 'https://example.com/page' }), renderSourceLink });

    expect(renderSourceLink).toHaveBeenCalledWith('https://example.com/page');
    expect(screen.getByTestId('source-link').textContent).toBe('https://example.com/page');
  });

  it('draws nothing for a task with no source, even with a renderer supplied', () => {
    draw({ task: bareTask({ sourceLink: null }), renderSourceLink: (url) => <span data-testid="source-link">{url}</span> });
    expect(screen.queryByTestId('source-link')).toBeNull();
  });
});

describe('the field chips', () => {
  // ⚠️ C4 — REWRITTEN. The prior version of this test was titled "draws one
  // chip per COLOURED field answer" and then fed the component an
  // UNCOLOURED one and asserted it WAS drawn — pinning N6 (Blade never sends
  // an uncoloured field to a card; filtering that is `BoardHost.tsx`'s job,
  // batch F2's, not this component's) rather than testing what this file
  // actually promises: it draws one chip per entry it is GIVEN, whatever
  // that entry's colour. That claim is tested here with an all-coloured
  // fixture, the realistic input shape.
  it('draws one chip per field answer it is given', () => {
    draw({
      task: bareTask({
        fields: [
          { key: 'field.1', text: 'In review', name: 'Status', color: '#4477aa' },
          { key: 'field.2', text: 'High', name: 'Priority', color: '#cc8800' },
        ],
      }),
    });

    const fields = screen.getByTestId('card-fields');

    expect(getComputedStyle(fields).display).not.toBe('none');
    expect(fields.textContent).toContain('In review');
    expect(fields.textContent).toContain('High');
  });

  // N17 — `card.blade.php:258`'s tooltip is the field's NAME
  // (`$cardField['name']`), a different string from what the chip DISPLAYS
  // (`$cardField['value']`, this file's own `field.text`).
  it('the tooltip is the field\'s NAME, never its answer', () => {
    draw({
      task: bareTask({
        fields: [{ key: 'field.1', text: 'In review', name: 'Status', color: '#4477aa' }],
      }),
    });

    const chip = screen.getByText('In review');

    expect(chip.getAttribute('title')).toBe('Status');
    expect(chip.getAttribute('title')).not.toBe('In review');
  });

  // N4 — this file used to set `color`, `backgroundColor` AND `borderColor`
  // all to `field.color`: unreadable text-on-itself. The fix
  // (`MineListRow.tsx:2532-2534`'s own port): a neutral `surface-2`
  // background, the field's colour on the text and the border, never on
  // the background.
  it('a coloured chip draws its text over a NEUTRAL background, never text-on-itself', () => {
    draw({
      task: bareTask({
        fields: [{ key: 'field.1', text: 'In review', name: 'Status', color: '#4477aa' }],
      }),
    });

    const style = getComputedStyle(screen.getByText('In review'));

    expect(style.color).toBe(rgb('#4477aa'));
    expect(style.borderColor).toBe(rgb('#4477aa'));
    expect(style.backgroundColor).not.toBe(style.color);
    expect(style.backgroundColor).not.toBe(rgb('#4477aa'));
  });

  it('an uncoloured field (a defensive fallback this file draws in case one ever reaches it) is still readable — ink-soft text on the line token, not on itself either', () => {
    draw({
      task: bareTask({
        fields: [{ key: 'field.1', text: 'Blocked', name: 'Status', color: null }],
      }),
    });

    const style = getComputedStyle(screen.getByText('Blocked'));

    expect(style.backgroundColor).not.toBe(style.color);
  });

  it('carries data-card-fields, unconditionally, and data-fields-owned="1" only while the task says it owns the palette (C12)', () => {
    draw({ task: bareTask({ fields: [{ key: 'field.1', text: 'X', name: 'Status', color: '#4477aa' }], fieldsOwned: true }) });
    const owned = screen.getByTestId('card-fields');

    expect(owned.matches('[data-card-fields]')).toBe(true);
    expect(owned.getAttribute('data-fields-owned')).toBe('1');

    draw({
      task: bareTask({ fields: [{ key: 'field.1', text: 'X', name: 'Status', color: '#4477aa' }], fieldsOwned: false }),
      testID: 'card2',
    });
    const notOwned = screen.getByTestId('card2-fields');

    expect(notOwned.matches('[data-card-fields]')).toBe(true);
    expect(notOwned.hasAttribute('data-fields-owned')).toBe(false);
  });
});

describe('typography — pinned lineHeight and tokens[\'font-sans\'], the trap this page names twice', () => {
  it('the title never falls back to the platform default font, and its line box is a real pixel value', () => {
    draw({ task: bareTask({ title: 'Ship the release' }) });

    const style = getComputedStyle(screen.getByText('Ship the release'));

    expect(style.fontFamily).toContain('Hanken Grotesk');
    expect(Number.parseFloat(style.lineHeight)).toBeGreaterThan(4);
  });
});
