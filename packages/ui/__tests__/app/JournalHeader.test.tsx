/**
 * `JournalHeader` - the day, its arrows and what it held, above a day note.
 * Props and callbacks only: the facts arrive finished from the server or core.
 */

import type { JournalFacts } from '@piju/core/view/journal';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { JournalHeader, type JournalHeaderProps } from '../../components/app/JournalHeader';

const labels = {
  priority: 'Top priority',
  due: 'Due',
  done: 'Done',
  habits: 'Habits',
  dayPlan: 'Day',
  emptyPast: 'Nothing recorded for this day',
  emptyFuture: 'Nothing planned yet',
  kept: 'Kept',
  missed: 'Missed',
  skipped: 'Skipped',
};

const empty: JournalFacts = { day: '2026-10-29', priority: null, due: [], done: [], habits: [], blocks: [], meetings: [] };

const full: JournalFacts = {
  day: '2026-10-29',
  priority: { title: 'Send the investor update', taskId: 4, done: false },
  due: [
    { id: 1, title: 'Call the printer', done: false, url: '/t/1' },
    { id: 2, title: 'Review the deck', done: true, url: '/t/2' },
  ],
  done: [{ id: 3, title: 'Ship the billing page', url: '/t/3' }],
  habits: [
    { id: 11, name: 'Run', state: 'kept' },
    { id: 12, name: 'Stretch', state: 'missed' },
    { id: 13, name: 'Floss', state: 'skipped' },
  ],
  blocks: [{ title: 'Billing page', start: '10:00', end: '12:00', taskId: 3 }],
  meetings: [
    { title: 'Stand-up', start: '09:00', end: '09:30' },
    { title: 'Offsite', start: null, end: null },
  ],
};

function propsOf(over: Partial<JournalHeaderProps> = {}): JournalHeaderProps {
  return {
    longDate: 'Thursday 29 October',
    prev: { label: 'Previous day', href: '/notes/day/2026-10-28' },
    next: { label: 'Next day', href: '/notes/day/2026-10-30' },
    facts: full,
    labels,
    past: false,
    clock: '24h',
    testID: 'journal',
    ...over,
  };
}

describe('JournalHeader', () => {
  it('draws the day and every section the facts fill', () => {
    render(<JournalHeader {...propsOf()} />);

    expect(screen.getByTestId('journal-date').textContent).toBe('Thursday 29 October');
    expect(screen.getByTestId('journal-priority').textContent).toContain('Send the investor update');
    expect(screen.getByTestId('journal-due').textContent).toContain('Call the printer');
    expect(screen.getByTestId('journal-due').textContent).toContain('Review the deck');
    expect(screen.getByTestId('journal-done').textContent).toContain('Ship the billing page');
    expect(screen.getByTestId('journal-habits').textContent).toContain('Run');
    expect(screen.getByTestId('journal-day').textContent).toContain('Billing page');
    expect(screen.queryByTestId('journal-empty')).toBeNull();
  });

  it('marks each habit by its state: kept, missed, skipped', () => {
    render(<JournalHeader {...propsOf()} />);

    expect(screen.getByTestId('journal-habit-11').textContent).toBe('●KeptRun');
    expect(screen.getByTestId('journal-habit-12').textContent).toBe('○MissedStretch');
    expect(screen.getByTestId('journal-habit-13').textContent).toBe('⊘SkippedFloss');
  });

  it('merges blocks and meetings by start, an all-day event first', () => {
    render(<JournalHeader {...propsOf()} />);

    const rows = Array.from(screen.getByTestId('journal-day').querySelectorAll('[data-testid^="journal-day-"]')).map((one) => one.textContent);

    expect(rows).toEqual(['Offsite', '09:00–09:30 Stand-up', '10:00–12:00 Billing page']);
  });

  it('draws block and meeting times in the reader\'s clock, the wire keeping HH:MM', () => {
    render(<JournalHeader {...propsOf({ clock: '12h' })} />);

    const rows = Array.from(screen.getByTestId('journal-day').querySelectorAll('[data-testid^="journal-day-"]')).map((one) => one.textContent);

    expect(rows).toEqual(['Offsite', '9:00 AM–9:30 AM Stand-up', '10:00 AM–12:00 PM Billing page']);
  });

  it('draws no section whose list is empty', () => {
    render(<JournalHeader {...propsOf({ facts: { ...empty, priority: { title: 'Only this', taskId: null, done: null }, done: [{ id: 3, title: 'Shipped', url: '/t/3' }] } })} />);

    expect(screen.getByTestId('journal-priority')).toBeTruthy();
    expect(screen.getByTestId('journal-done')).toBeTruthy();

    for (const part of ['due', 'habits', 'day', 'empty']) {
      expect(screen.queryByTestId(`journal-${part}`), part).toBeNull();
    }
  });

  it('reads one muted line for a past day with nothing in it, and another for a future one', () => {
    const { rerender } = render(<JournalHeader {...propsOf({ facts: empty, past: true })} />);

    expect(screen.getByTestId('journal-empty').textContent).toBe('Nothing recorded for this day');
    expect(screen.queryByTestId('journal-priority')).toBeNull();

    rerender(<JournalHeader {...propsOf({ facts: empty, past: false })} />);

    expect(screen.getByTestId('journal-empty').textContent).toBe('Nothing planned yet');
  });

  describe('the arrows', () => {
    it('are links with the destination when given an href, named by their label and never an aria-label', () => {
      const { container } = render(<JournalHeader {...propsOf()} />);

      const prev = screen.getByTestId('journal-prev');
      const next = screen.getByTestId('journal-next');

      expect(prev.tagName).toBe('A');
      expect(prev.getAttribute('href')).toBe('/notes/day/2026-10-28');
      expect(prev.getAttribute('role')).toBe('link');
      expect(prev.textContent).toBe('‹Previous day');
      expect(next.getAttribute('href')).toBe('/notes/day/2026-10-30');
      expect(next.textContent).toBe('›Next day');
      expect(prev.getAttribute('title')).toBe('Previous day');
      expect(container.querySelector('[aria-label]')).toBeNull();
    });

    it('fire onPress when a host gives one instead of an href', () => {
      const earlier = vi.fn();
      const later = vi.fn();

      render(<JournalHeader {...propsOf({ prev: { label: 'Previous day', onPress: earlier }, next: { label: 'Next day', onPress: later } })} />);

      expect(screen.getByTestId('journal-prev').getAttribute('href')).toBeNull();
      // Without an href each is a real button, and says so.
      for (const name of ['journal-prev', 'journal-next']) {
        expect(screen.getByTestId(name).tagName, name).toBe('BUTTON');
        expect(screen.getByTestId(name).getAttribute('role'), name).toBe('button');
      }

      fireEvent.click(screen.getByTestId('journal-prev'));
      fireEvent.click(screen.getByTestId('journal-next'));
      fireEvent.click(screen.getByTestId('journal-next'));

      expect(earlier).toHaveBeenCalledTimes(1);
      expect(later).toHaveBeenCalledTimes(2);
    });

    it('are 44 px targets', () => {
      render(<JournalHeader {...propsOf()} />);

      for (const name of ['journal-prev', 'journal-next']) {
        const box = getComputedStyle(screen.getByTestId(name));

        expect(box.width, name).toBe('44px');
        expect(box.height, name).toBe('44px');
      }
    });
  });

  describe('the priority', () => {
    it('ticks and strikes a sentence whose task is done, with the word for it hidden in the name', () => {
      render(<JournalHeader {...propsOf({ facts: { ...empty, priority: { title: 'Send it', taskId: 4, done: true } } })} />);

      const row = screen.getByTestId('journal-priority');

      // The hidden label first, then the sentence, then the tick and its word.
      expect(row.textContent).toBe('⚑Top prioritySend it☑Done');
      expect(getComputedStyle(screen.getByText('Send it')).textDecorationLine).toBe('line-through');
    });

    it('draws no tick for an open task, or for one the reader cannot see', () => {
      const { rerender } = render(<JournalHeader {...propsOf({ facts: { ...empty, priority: { title: 'Send it', taskId: 4, done: false } } })} />);

      expect(screen.getByTestId('journal-priority').textContent).toBe('⚑Top prioritySend it');
      expect(getComputedStyle(screen.getByText('Send it')).textDecorationLine).not.toBe('line-through');

      rerender(<JournalHeader {...propsOf({ facts: { ...empty, priority: { title: 'Send it', taskId: null, done: null } } })} />);

      expect(screen.getByTestId('journal-priority').textContent).toBe('⚑Top prioritySend it');
    });
  });

  describe('a task row', () => {
    it('is a link to the task by default, and says done to a screen reader on a due row only', () => {
      render(<JournalHeader {...propsOf()} />);

      const open = screen.getByTestId('journal-due-1');
      const finished = screen.getByTestId('journal-due-2');
      const shipped = screen.getByTestId('journal-done-3');

      expect(open.getAttribute('href')).toBe('/t/1');
      expect(open.textContent).toBe('◻Call the printer');
      expect(finished.getAttribute('href')).toBe('/t/2');
      expect(finished.textContent).toBe('☑DoneReview the deck');
      expect(getComputedStyle(screen.getByText('Review the deck')).textDecorationLine).toBe('line-through');
      // The section's own label says "Done", so the row does not repeat it.
      expect(shipped.textContent).toBe('☑Ship the billing page');
    });

    it('hands the host the task instead when it has no URL to follow', () => {
      const onOpenTask = vi.fn();

      render(<JournalHeader {...propsOf({ onOpenTask })} />);

      expect(screen.getByTestId('journal-due-1').getAttribute('href')).toBeNull();
      for (const name of ['journal-due-1', 'journal-done-3']) {
        expect(screen.getByTestId(name).tagName, name).toBe('BUTTON');
        expect(screen.getByTestId(name).getAttribute('role'), name).toBe('button');
      }

      fireEvent.click(screen.getByTestId('journal-due-1'));
      fireEvent.click(screen.getByTestId('journal-done-3'));

      expect(onOpenTask.mock.calls).toEqual([[1, '/t/1'], [3, '/t/3']]);
    });
  });

  it('says each habit\'s state before its name: the glyph is hidden from the accessible name', () => {
    render(<JournalHeader {...propsOf()} />);

    // What a screen reader speaks: the chip without its aria-hidden glyph.
    const spoken = (id: string): string => {
      const chip = screen.getByTestId(id).cloneNode(true) as HTMLElement;

      chip.querySelectorAll('[aria-hidden]').forEach((one) => one.remove());

      return chip.textContent ?? '';
    };

    expect(spoken('journal-habit-11')).toBe('KeptRun');
    expect(spoken('journal-habit-12')).toBe('MissedStretch');
    expect(spoken('journal-habit-13')).toBe('SkippedFloss');
  });

  it('names a row by its label then its text, never by an aria-label', () => {
    const { container } = render(<JournalHeader {...propsOf()} />);

    expect(screen.getByTestId('journal-due').textContent?.startsWith('Due')).toBe(true);
    expect(screen.getByTestId('journal-done').textContent?.startsWith('Done')).toBe(true);
    expect(screen.getByTestId('journal-habits').textContent?.startsWith('Habits')).toBe(true);
    expect(screen.getByTestId('journal-day').textContent?.startsWith('Day')).toBe(true);
    expect(container.querySelector('[aria-label]')).toBeNull();
  });

  it('keeps itself out of a print', () => {
    render(<JournalHeader {...propsOf()} />);

    expect(screen.getByTestId('journal').getAttribute('data-print')).toBe('hide');
  });
});
