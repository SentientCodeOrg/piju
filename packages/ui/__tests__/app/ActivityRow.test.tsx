/**
 * `ActivityRow` — one bundle: the actor and the sentence, the subject and its
 * board, the clock, and the "N more changes" disclosure when the run had more
 * than one event.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ActivityRow, type ActivityRowProps } from '../../components/app/ActivityRow';
import type { ActivityBundle } from '../../components/app/ActivityView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function bundle(overrides: Partial<ActivityBundle> = {}): ActivityBundle {
  return {
    key: 'b1',
    day: { key: '2026-09-05', label: 'Today' },
    newAbove: false,
    type: 'completed',
    glyph: 'fas fa-check',
    actor: { name: 'Marta', href: '/activity?actor=41' },
    text: 'completed it',
    subject: { kind: 'task', title: 'Ship the thing', href: '/t/412', gone: false, done: false },
    space: { name: 'Marketing', href: '/activity?space=3' },
    time: '14:05',
    at: '2026-09-05 14:05',
    more: null,
    ...overrides,
  };
}

function defaultProps(): ActivityRowProps {
  return {
    bundle: bundle(),
    last: false,
    icon,
    onVisit: vi.fn(),
    onOpen: vi.fn(),
  };
}

function draw(over: Partial<ActivityRowProps> = {}) {
  return render(<ActivityRow {...defaultProps()} {...over} />);
}

describe('the actor', () => {
  it('is a link that reaches onVisit with its href, when it has one', () => {
    const onVisit = vi.fn();

    draw({ bundle: bundle({ actor: { name: 'Marta', href: '/activity?actor=41' } }), onVisit });

    const actor = screen.getByTestId('activity-actor-b1');
    expect(actor.getAttribute('role')).toBe('link');

    fireEvent.click(actor);
    expect(onVisit).toHaveBeenCalledWith('/activity?actor=41');
  });

  /**
   * Visual gap 3: the actor is a nested `Text` INSIDE the line's own `Text`
   * (one run of prose, the way Blade's `<p><a>…</a> …</p>` wraps), not a
   * `Pressable` beside a sibling `Text` in a flex-wrap row. Asserted here by
   * DOM containment — the actor's element is a descendant of the line, which
   * itself also holds the sentence — and by keyboard reach, since the whole
   * point of `@piju/ui`'s `Text.onPress` shim is that Enter presses it too,
   * not only a click.
   */
  it('is nested inside the same line as the sentence, and fires onVisit on click and on Enter', () => {
    const onVisit = vi.fn();

    draw({
      bundle: bundle({ actor: { name: 'Marta', href: '/activity?actor=41' }, text: 'completed it' }),
      onVisit,
    });

    const actor = screen.getByTestId('activity-actor-b1');
    const line = actor.parentElement as HTMLElement;

    expect(line.textContent).toBe('Marta completed it');
    expect(within(line).getByText('completed it')).toBeTruthy();

    fireEvent.click(actor);
    expect(onVisit).toHaveBeenCalledTimes(1);
    expect(onVisit).toHaveBeenCalledWith('/activity?actor=41');

    fireEvent.keyDown(actor, { key: 'Enter' });
    expect(onVisit).toHaveBeenCalledTimes(2);
  });

  it('is plain text, not a link, when it has no href', () => {
    draw({ bundle: bundle({ actor: { name: 'The system', href: null } }) });

    const actor = screen.getByTestId('activity-actor-b1');
    expect(actor.getAttribute('role')).not.toBe('link');
    expect(actor.textContent).toBe('The system');
  });

  // `.tasks-activity-actor:hover` (the deleted `app-activity.css:138`) — this
  // control is a `Text` with `onPress`, not a `Pressable` (a `Pressable`
  // cannot nest inside a `Text`), so it depends on `packages/ui/primitives.tsx`'s
  // `Text` actually forwarding `onPointerEnter`/`onPointerLeave` — the exact
  // pair that used to type-check on `Text` and be silently dropped, never
  // firing. Asserted here rather than assumed, per that fix's own note.
  it('hovering the actor tints it and underlines it, and leaving reverts both', () => {
    draw({ bundle: bundle({ actor: { name: 'Marta', href: '/activity?actor=41' } }) });

    const actor = screen.getByTestId('activity-actor-b1');
    const restingColor = getComputedStyle(actor).color;
    const restingDecoration = getComputedStyle(actor).textDecorationLine;

    fireEvent.pointerEnter(actor);

    expect(getComputedStyle(actor).color).not.toBe(restingColor);
    expect(getComputedStyle(actor).textDecorationLine).toBe('underline');

    fireEvent.pointerLeave(actor);

    expect(getComputedStyle(actor).color).toBe(restingColor);
    expect(getComputedStyle(actor).textDecorationLine).toBe(restingDecoration);
  });
});

describe('the subject', () => {
  it('reaches onOpen with its href when it is not gone', () => {
    const onOpen = vi.fn();

    draw({ onOpen });

    fireEvent.click(screen.getByTestId('activity-subject-b1'));
    expect(onOpen).toHaveBeenCalledWith('/t/412');
  });

  it('is words, not a link, when the subject is gone', () => {
    draw({
      bundle: bundle({ subject: { kind: 'task', title: 'A deleted task', href: null, gone: true, done: false } }),
    });

    const subject = screen.getByTestId('activity-subject-b1');
    expect(subject.getAttribute('role')).not.toBe('link');
    expect(subject.textContent).toBe('A deleted task');
  });

  /**
   * Defect 5: Blade's `.is-done .tasks-activity-task` selector matched the
   * gone `<span>` exactly as it matched the linked `<a>`, because `is-done`
   * sits on the ROW, not on either subject shape — a task both deleted and
   * finished lost its strike-through the moment it lost its link.
   */
  it('is struck through even when the subject is gone, if the task was done', () => {
    draw({
      bundle: bundle({ subject: { kind: 'task', title: 'A deleted task', href: null, gone: true, done: true } }),
    });

    const subject = screen.getByTestId('activity-subject-b1');
    expect(subject.style.textDecorationLine).toBe('line-through');
  });

  it('is not struck through when the subject is gone but was not done', () => {
    draw({
      bundle: bundle({ subject: { kind: 'task', title: 'A deleted task', href: null, gone: true, done: false } }),
    });

    expect(screen.getByTestId('activity-subject-b1').style.textDecorationLine).not.toBe('line-through');
  });

  it('opens a board-row bundle through onOpen with the board href, same as a task row', () => {
    const onOpen = vi.fn();

    draw({
      bundle: bundle({
        subject: { kind: 'board', title: 'Marketing', href: '/spaces/3-marketing', gone: false, done: false },
      }),
      onOpen,
    });

    fireEvent.click(screen.getByTestId('activity-subject-b1'));
    expect(onOpen).toHaveBeenCalledWith('/spaces/3-marketing');
  });

  it('is struck through when the task is done now, and not otherwise', () => {
    const { rerender } = draw({
      bundle: bundle({ subject: { kind: 'task', title: 'Ship the thing', href: '/t/412', gone: false, done: false } }),
    });

    expect(screen.getByText('Ship the thing').style.textDecorationLine).not.toBe('line-through');

    rerender(
      <ActivityRow
        {...defaultProps()}
        bundle={bundle({ subject: { kind: 'task', title: 'Ship the thing', href: '/t/412', gone: false, done: true } })}
      />
    );

    expect(screen.getByText('Ship the thing').style.textDecorationLine).toBe('line-through');
  });
});

describe('the board chip', () => {
  it('is absent when space is null', () => {
    draw({ bundle: bundle({ space: null }) });

    expect(screen.queryByTestId('activity-space-b1')).toBeNull();
  });

  it('reaches onVisit with its href when space is given', () => {
    const onVisit = vi.fn();

    draw({ bundle: bundle({ space: { name: 'Marketing', href: '/activity?space=3' } }), onVisit });

    const chip = screen.getByTestId('activity-space-b1');
    expect(chip.textContent).toBe('Marketing');

    fireEvent.click(chip);
    expect(onVisit).toHaveBeenCalledWith('/activity?space=3');
  });
});

describe('the time', () => {
  it('draws the clock time and carries the full moment as its accessible label', () => {
    draw({ bundle: bundle({ time: '14:05', at: '2026-09-05 14:05' }) });

    expect(screen.getByLabelText('2026-09-05 14:05').textContent).toBe('14:05');
  });
});

describe('"more"', () => {
  const more = {
    label: '2 more changes',
    lines: [
      { glyph: 'fas fa-comment', text: 'left a comment', time: '14:06' },
      { glyph: 'fas fa-tag', text: 'added the label Bug', time: '14:09' },
    ],
  };

  it('is absent entirely when there is nothing more', () => {
    draw({ bundle: bundle({ more: null }) });

    expect(screen.queryByTestId('activity-more-toggle-b1')).toBeNull();
  });

  it('is collapsed by default and lists nothing', () => {
    draw({ bundle: bundle({ more }) });

    expect(screen.getByTestId('activity-more-toggle-b1').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('activity-more-list-b1')).toBeNull();
  });

  it('expands on press, flips aria-expanded, and lists every line', () => {
    draw({ bundle: bundle({ more }) });

    fireEvent.click(screen.getByTestId('activity-more-toggle-b1'));

    expect(screen.getByTestId('activity-more-toggle-b1').getAttribute('aria-expanded')).toBe('true');

    const list = screen.getByTestId('activity-more-list-b1');
    expect(list.textContent).toContain('left a comment');
    expect(list.textContent).toContain('added the label Bug');
    expect(list.textContent).toContain('14:06');
    expect(list.textContent).toContain('14:09');
  });

  /**
   * Visual gap 2: Blade's `<summary>` draws the browser's own disclosure
   * triangle for free; `Pressable` draws nothing, so the toggle is given a
   * caret glyph that flips with `expanded` — `fas fa-caret-right` closed,
   * `fas fa-caret-down` open — standing in for the marker a real `<details>`
   * would supply.
   */
  it('shows a closed caret before the label, and flips it open on expand', () => {
    draw({ bundle: bundle({ more }) });

    const toggle = screen.getByTestId('activity-more-toggle-b1');

    expect(within(toggle).getByTestId('icon:fas fa-caret-right')).toBeTruthy();
    expect(within(toggle).queryByTestId('icon:fas fa-caret-down')).toBeNull();

    fireEvent.click(toggle);

    expect(within(toggle).getByTestId('icon:fas fa-caret-down')).toBeTruthy();
    expect(within(toggle).queryByTestId('icon:fas fa-caret-right')).toBeNull();
  });

  it('collapses again on a second press', () => {
    draw({ bundle: bundle({ more }) });

    const toggle = screen.getByTestId('activity-more-toggle-b1');
    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('activity-more-list-b1')).toBeNull();
  });
});

describe('the row border', () => {
  it('has no bottom border on the last row, and one otherwise', () => {
    const { rerender } = draw({ last: false });

    expect(screen.getByTestId('activity-row-b1').style.borderBottomWidth).toBe('1px');

    rerender(<ActivityRow {...defaultProps()} last />);

    expect(screen.getByTestId('activity-row-b1').style.borderBottomWidth).toBe('0px');
  });
});

describe('the icon rail, coloured by the event family', () => {
  function railBackground(testId: string): string {
    const row = screen.getByTestId(testId);
    const rail = row.firstChild as HTMLElement;
    const icon = rail.firstChild as HTMLElement;

    return icon.style.backgroundColor;
  }

  it('gives completed and approval the same colour, distinct from neutral', () => {
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'completed', type: 'completed' })} />);
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'approval', type: 'approval' })} />);
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'neutral', type: 'comment' })} />);

    const completed = railBackground('activity-row-completed');
    const approval = railBackground('activity-row-approval');
    const neutral = railBackground('activity-row-neutral');

    expect(completed).toBe(approval);
    expect(completed).not.toBe(neutral);
  });

  it('gives deleted its own colour, distinct from completed and neutral', () => {
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'deleted', type: 'deleted' })} />);
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'completed2', type: 'completed' })} />);
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'neutral2', type: 'other' })} />);

    const deleted = railBackground('activity-row-deleted');
    const completed = railBackground('activity-row-completed2');
    const neutral = railBackground('activity-row-neutral2');

    expect(deleted).not.toBe(completed);
    expect(deleted).not.toBe(neutral);
  });

  it('gives created and email_inbound the same colour, distinct from the others', () => {
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'created', type: 'created' })} />);
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'inbound', type: 'email_inbound' })} />);
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'neutral3', type: 'other' })} />);
    render(<ActivityRow {...defaultProps()} bundle={bundle({ key: 'deleted2', type: 'deleted' })} />);

    const created = railBackground('activity-row-created');
    const inbound = railBackground('activity-row-inbound');
    const neutral = railBackground('activity-row-neutral3');
    const deleted = railBackground('activity-row-deleted2');

    expect(created).toBe(inbound);
    expect(created).not.toBe(neutral);
    expect(created).not.toBe(deleted);
  });
});
