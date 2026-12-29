/**
 * `TodayRowBody` — the time/glyph/tick/repeat/title content shared by all
 * four of `TodayRow`'s branches.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TodayRowBody, type TodayRowBodyProps, type TodayRowBodyShape } from '../../../components/app/home/TodayRowBody';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<TodayRowBodyShape> = {}): TodayRowBodyShape {
  return {
    time: '09:30',
    glyph: null,
    done: false,
    repeats: false,
    taskId: null,
    title: 'Draft the quarterly letter',
    ...overrides,
  };
}

function defaultProps(overrides: Partial<TodayRowBodyProps> = {}): TodayRowBodyProps {
  return {
    row: row(),
    timeBlockDoneLabel: 'Done',
    repeatLabel: 'Repeats',
    icon,
    onOpenTask: vi.fn(),
    testID: 'body',
    ...overrides,
  };
}

function draw(overrides: Partial<TodayRowBodyProps> = {}) {
  return render(<TodayRowBody {...defaultProps(overrides)} />);
}

describe('the time', () => {
  it('draws the server-formatted H:i string unchanged', () => {
    draw({ row: row({ time: '14:05' }) });

    expect(screen.getByTestId('body-time').textContent).toBe('14:05');
  });

  it('draws the reader\'s own clock face when the row carries one', () => {
    draw({ row: row({ time: '14:05', label: '2:05 PM' }) });

    expect(screen.getByTestId('body-time').textContent).toBe('2:05 PM');
  });
});

describe('the kind glyph', () => {
  it('is drawn, aria-hidden, when the row carries one', () => {
    const { container } = draw({ row: row({ glyph: 'fa-hourglass-half' }) });

    expect(screen.getByTestId('icon:fas fa-hourglass-half')).toBeTruthy();
    expect(container.querySelector('[data-testid="icon:fas fa-hourglass-half"]')?.closest('[aria-hidden]')).toBeTruthy();
  });

  it('draws nothing for a due-timed task, which carries none', () => {
    draw({ row: row({ glyph: null }) });

    expect(screen.queryByTestId('icon:fas fa-hourglass-half')).toBeNull();
  });
});

describe('the done tick', () => {
  it('carries accessibilityLabel, not aria-hidden — the only thing on the row saying a block is finished', () => {
    draw({ row: row({ done: true }), timeBlockDoneLabel: 'Block finished' });

    const tick = screen.getByTestId('body-done');
    expect(tick.getAttribute('aria-label')).toBe('Block finished');
    expect(tick.hasAttribute('aria-hidden')).toBe(false);
  });

  it('is absent when the row is not done', () => {
    draw({ row: row({ done: false }) });

    expect(screen.queryByTestId('body-done')).toBeNull();
  });
});

describe('the repeat mark', () => {
  it('carries a title tooltip and no aria-label, exactly as Blade draws it', () => {
    const { container } = draw({ row: row({ repeats: true }), repeatLabel: 'This repeats' });

    expect(screen.getByTestId('icon:fas fa-rotate')).toBeTruthy();
    const mark = container.querySelector('[title="This repeats"]');
    expect(mark).toBeTruthy();
    expect(mark?.hasAttribute('aria-label')).toBe(false);
  });
});

describe('the title — a button only on a task row', () => {
  it('is a pressable button carrying data-open-task and data-task-title when taskId is set', () => {
    draw({ row: row({ taskId: 501, title: 'Ship it' }) });

    const button = screen.getByTestId('body-title');
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('data-open-task')).toBe('501');
    expect(button.hasAttribute('data-task-title')).toBe(true);
  });

  it('fires onOpenTask(id) on a press, and nothing else', () => {
    const onOpenTask = vi.fn();
    draw({ row: row({ taskId: 501 }), onOpenTask });

    fireEvent.click(screen.getByTestId('body-title'));

    expect(onOpenTask).toHaveBeenCalledTimes(1);
    expect(onOpenTask).toHaveBeenCalledWith(501);
  });

  it('is a plain, non-interactive line when taskId is null — a block, a meeting, anything else', () => {
    draw({ row: row({ taskId: null, title: 'Team standup' }) });

    const title = screen.getByTestId('body-title');
    expect(title.tagName).not.toBe('BUTTON');
    expect(title.textContent).toBe('Team standup');
  });
});
