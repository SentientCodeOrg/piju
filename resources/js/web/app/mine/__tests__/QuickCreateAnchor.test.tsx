/**
 * `QuickCreateDayAnchor`: a card whose cell scrolls out of view closes when it holds nothing and hides (kept)
 * when it holds something; its height is capped at the window's room.
 */
import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { QuickCreateDayAnchor, type QuickCreateDayAnchorProps } from '../QuickCreateAnchor';

const t = (key: string): string => key;

function props(over: Partial<QuickCreateDayAnchorProps> = {}): QuickCreateDayAnchorProps {
  return {
    day: '2026-09-10',
    title: '',
    description: '',
    busy: false,
    focusToken: 0,
    priority: null,
    spaces: null,
    spaceId: null,
    accessibilityLabel: 'Tasks',
    vocabulary: {
      newTask: t('new_task'), timeBlock: '', timeBlockNew: '', composeMode: '', durationUnitHour: 'h', durationUnitMinute: 'm', duration: '', durationCustom: '',
      descriptionPlaceholder: '', addTask: 'Add task', addBlock: '', cancel: 'Cancel', hint: '', priority: 'Priority', priorityNone: '', priorityUrgent: '',
      priorityHigh: '', priorityMedium: '', priorityLow: '', space: '', taskAdded: '', blockAdded: '', addedCount: '', blockIgnores: '',
    },
    icon: () => null,
    onChangeTitle: vi.fn(),
    onChangeDescription: vi.fn(),
    onChangePriority: vi.fn(),
    onChangeSpace: vi.fn(),
    onSubmit: vi.fn(),
    onClose: vi.fn(),
    testID: 'qc',
    ...over,
  };
}

let cellTop = 100;

function scrollCellTo(top: number): void {
  cellTop = top;
  act(() => window.dispatchEvent(new Event('scroll')));
}

afterEach(() => {
  vi.restoreAllMocks();
  cellTop = 100;
});

describe('QuickCreateDayAnchor', () => {
  function stubRects(): void {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const zero = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      // The zero-height relative box is the cell's line: the slot the panel stands beside.
      if (this instanceof HTMLDivElement && this.style.position === 'relative') return { ...zero, top: cellTop, bottom: cellTop } as DOMRect;

      return zero;
    });
  }

  it('closes a card holding nothing once its cell scrolls out of view', () => {
    stubRects();
    const onClose = vi.fn();

    render(<QuickCreateDayAnchor {...props({ onClose })} />);
    scrollCellTo(-50);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides, and keeps, a card holding a name', () => {
    stubRects();
    const onClose = vi.fn();

    render(<QuickCreateDayAnchor {...props({ onClose, title: 'Half typed' })} />);
    scrollCellTo(-50);

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-hoisted-panel').style.visibility).toBe('hidden');

    scrollCellTo(100);
    expect(screen.getByTestId('task-hoisted-panel').style.visibility).not.toBe('hidden');
  });

  it('caps the card at the window\'s room', () => {
    render(<QuickCreateDayAnchor {...props()} />);

    expect(screen.getByTestId('qc').style.maxHeight).toBe(`${window.innerHeight - 16}px`);
  });
});
