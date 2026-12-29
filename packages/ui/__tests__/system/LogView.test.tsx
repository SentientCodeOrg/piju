/**
 * `LogView`, exercised the way the container actually drives it: props and
 * callbacks in, no transport, no translator.
 *
 * ⚠️ THE PURGE PANEL IS THE DESTRUCTIVE PATH AND IS TESTED FIRST — see the
 * file's own docblock for why it is `ConfirmPanel` rather than a second
 * inline build.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LogView, type LogEntry, type LogViewProps } from '../../components/system/LogView';

const ENTRY: LogEntry = {
  at: '2026-09-01 10:00:05',
  level: 'error',
  levelTone: 'error',
  message: 'Call to undefined method Foo::bar()',
  detail: '#0 /var/www/html/app/Foo.php(12): Foo->bar()\n#1 {main}',
};

function defaultProps(): LogViewProps {
  return {
    entries: [ENTRY],
    file: 'laravel.log',
    windowNote: 'laravel.log is 2.0 MB; the last 2.0 MB of it were read.',
    cappedNote: null,
    labels: {
      fileLabel: 'File',
      levelLabel: 'Level',
      levelAny: 'Any level',
      queryPlaceholder: 'A word in the message or the trace',
      filter: 'Filter',
      purge: 'Empty this log',
      purgeBody: 'Every entry in laravel.log goes. New entries keep arriving in it as usual.',
      purgeNote: 'There is no undo.',
      cancel: 'Cancel',
      empty: 'Nothing in that window matches.',
      showDetail: 'Show detail',
      hideDetail: 'Hide detail',
    },
    purgeIcon: <i data-testid="purge-icon" />,
    noteIcon: <i data-testid="note-icon" />,
    emptyIcon: <i data-testid="empty-icon" />,
    onPurge: vi.fn(),
  };
}

function draw(over: Partial<LogViewProps> = {}) {
  return render(<LogView {...defaultProps()} {...over} />);
}

describe('the empty state', () => {
  it('draws the empty message and its icon when there is nothing to list', () => {
    draw({ entries: [] });

    expect(screen.getByText('Nothing in that window matches.')).toBeTruthy();
    expect(screen.getByTestId('empty-icon')).toBeTruthy();
  });

  it('draws the entry list instead when there is something to show', () => {
    draw();

    expect(screen.queryByText('Nothing in that window matches.')).toBeNull();
  });
});

describe('the window note', () => {
  it('is drawn with its icon', () => {
    draw();

    expect(screen.getByTestId('note-icon')).toBeTruthy();
    expect(screen.getByText('laravel.log is 2.0 MB; the last 2.0 MB of it were read.')).toBeTruthy();
  });

  it('adds the capped note underneath when the filter matched more than it shows', () => {
    draw({ cappedNote: 'Showing the newest 200 of 415 matching entries.' });

    expect(screen.getByText('Showing the newest 200 of 415 matching entries.')).toBeTruthy();
  });

  it('shows nothing extra when nothing was capped', () => {
    draw({ cappedNote: null });

    expect(screen.queryByText(/Showing the newest/)).toBeNull();
  });
});

describe('the purge panel', () => {
  it('is closed until the button is pressed', () => {
    draw();

    expect(screen.queryByTestId('system-log-purge-panel')).toBeNull();
  });

  it('opens on the button, names the file in its body, and asks nothing on cancel', () => {
    const onPurge = vi.fn();

    draw({ onPurge });
    fireEvent.click(screen.getByTestId('system-log-purge-open'));

    const panel = within(screen.getByTestId('system-log-purge-panel'));
    expect(
      panel.getByText('Every entry in laravel.log goes. New entries keep arriving in it as usual.')
    ).toBeTruthy();

    fireEvent.click(panel.getByText('Cancel'));

    expect(onPurge).not.toHaveBeenCalled();
    expect(screen.queryByTestId('system-log-purge-panel')).toBeNull();
  });

  it('confirming calls onPurge with the file the filter is currently showing, and closes the panel', () => {
    const onPurge = vi.fn();

    draw({ onPurge, file: 'laravel-2026-09-01.log' });
    fireEvent.click(screen.getByTestId('system-log-purge-open'));

    const panel = within(screen.getByTestId('system-log-purge-panel'));
    fireEvent.click(panel.getByRole('button', { name: 'Empty this log' }));

    expect(onPurge).toHaveBeenCalledWith('laravel-2026-09-01.log');
    expect(screen.queryByTestId('system-log-purge-panel')).toBeNull();
  });
});

describe('an entry', () => {
  it('shows the time, the level and the message, closed by default with no detail drawn', () => {
    draw();

    expect(screen.getByText('2026-09-01 10:00:05')).toBeTruthy();
    expect(screen.getByText('error')).toBeTruthy();
    expect(screen.getByText('Call to undefined method Foo::bar()')).toBeTruthy();
    expect(screen.queryByTestId('system-log-detail-0')).toBeNull();
  });

  it('is labelled "Show detail" while closed', () => {
    draw();

    expect(screen.getByTestId('system-log-entry-0').getAttribute('aria-label')).toBe('Show detail');
  });

  it('opens the detail on press and relabels itself "Hide detail"', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-log-entry-0'));

    const detail = screen.getByTestId('system-log-detail-0');
    expect(detail.textContent).toBe('#0 /var/www/html/app/Foo.php(12): Foo->bar()\n#1 {main}');
    expect(screen.getByTestId('system-log-entry-0').getAttribute('aria-label')).toBe('Hide detail');
  });

  it('closes again on a second press', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-log-entry-0'));
    fireEvent.click(screen.getByTestId('system-log-entry-0'));

    expect(screen.queryByTestId('system-log-detail-0')).toBeNull();
    expect(screen.getByTestId('system-log-entry-0').getAttribute('aria-label')).toBe('Show detail');
  });

  it('draws no detail block for an entry with nothing after its message, even when opened', () => {
    draw({ entries: [{ ...ENTRY, detail: '' }] });

    fireEvent.click(screen.getByTestId('system-log-entry-0'));

    expect(screen.queryByTestId('system-log-detail-0')).toBeNull();
  });

  it('keeps each entry independently open or closed', () => {
    const second: LogEntry = { ...ENTRY, at: '2026-09-01 10:00:09', level: 'warning', levelTone: 'warning', message: 'SSO handoff refused', detail: '' };

    draw({ entries: [ENTRY, second] });

    fireEvent.click(screen.getByTestId('system-log-entry-0'));

    expect(screen.getByTestId('system-log-detail-0')).toBeTruthy();
    expect(screen.getByTestId('system-log-entry-1').getAttribute('aria-label')).toBe('Show detail');
  });

  /**
   * ⚠️ NOT AN ACCORDION. Each Blade `<details>` was independent — opening one
   * never closed another — and that must survive the port.
   */
  it('allows more than one entry open at the same time, matching independent native <details>', () => {
    const second: LogEntry = {
      ...ENTRY,
      at: '2026-09-01 10:00:09',
      level: 'warning',
      levelTone: 'warning',
      message: 'SSO handoff refused',
      detail: 'context for the second entry',
    };

    draw({ entries: [ENTRY, second] });

    fireEvent.click(screen.getByTestId('system-log-entry-0'));
    fireEvent.click(screen.getByTestId('system-log-entry-1'));

    expect(screen.getByTestId('system-log-detail-0')).toBeTruthy();
    expect(screen.getByTestId('system-log-detail-1')).toBeTruthy();
    expect(screen.getByTestId('system-log-entry-0').getAttribute('aria-label')).toBe('Hide detail');
    expect(screen.getByTestId('system-log-entry-1').getAttribute('aria-label')).toBe('Hide detail');

    // Closing the first leaves the second open — proving neither controls the other.
    fireEvent.click(screen.getByTestId('system-log-entry-0'));

    expect(screen.queryByTestId('system-log-detail-0')).toBeNull();
    expect(screen.getByTestId('system-log-detail-1')).toBeTruthy();
  });
});
