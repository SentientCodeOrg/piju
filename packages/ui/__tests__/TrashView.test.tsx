/**
 * The bin's body, exercised the way the container actually drives it: props
 * and callbacks in, no transport, no translator.
 *
 * ⚠️ `selected` IS PASSED IN AND ASSERTED BY RE-RENDERING, NOT BY CLICKING A
 * TICK AND READING IT BACK — the component does not own that state (see its
 * own docblock), so a test that clicked a tick and expected the row to look
 * selected would be testing a contract this component does not have.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrashView, type TrashViewProps } from '../components/TrashView';

// ⚠️ `useBreakpoint` MEASURES `window.innerWidth` IN AN EFFECT (`platform.ts`)
// — setting it before render and firing `resize` is what makes a compact
// mount actually compact; see `Mast.test.tsx`'s own `widen`.
function narrow(to: number): void {
  (window as unknown as { innerWidth: number }).innerWidth = to;
  fireEvent(window, new Event('resize'));
}

afterEach(() => {
  (window as unknown as { innerWidth: number }).innerWidth = 1024;
});

const ITEM = {
  id: 1,
  title: 'Send Q3 receipts',
  spaceName: 'Product',
  remaining: '6 days left',
  actionable: true,
  selectLabel: 'Select Send Q3 receipts',
  restoreIcon: <i data-testid="restore-icon" />,
  purgeIcon: <i data-testid="purge-icon" />,
};

function defaultProps(): TrashViewProps {
  return {
    items: [ITEM],
    term: null,
    maxSearch: 120,
    selected: new Set(),
    onToggle: vi.fn(),
    onSelectAll: vi.fn(),
    onClearSelection: vi.fn(),
    onSearch: vi.fn(),
    onClearSearch: vi.fn(),
    onRestore: vi.fn(),
    onPurge: vi.fn(),
    onBulkRestore: vi.fn(),
    onBulkPurge: vi.fn(),
    searchPlaceholder: 'Search the bin',
    searchLabel: 'Search',
    dismissLabel: 'Clear',
    dismissIcon: <i data-testid="dismiss-icon" />,
    emptyMessage: 'Nothing has been deleted.',
    emptyHint: 'Deleted tasks stay here for 90 days, then go for good.',
    emptyIcon: <i data-testid="empty-icon" />,
    noResultsIcon: <i data-testid="no-results-icon" />,
    noRepeatNote: 'A restored task does not start repeating again.',
    noRepeatIcon: <i data-testid="note-icon" />,
    restoreLabel: 'Restore',
    purgeLabel: 'Delete permanently',
    selectAllLabel: 'Select all',
    selectedWord: 'selected',
    clearSelectionLabel: 'Clear selection',
  };
}

function draw(over: Partial<TrashViewProps> = {}) {
  return render(<TrashView {...defaultProps()} {...over} />);
}

describe('the search field', () => {
  it('is not drawn for an empty bin with no search in progress', () => {
    draw({ items: [], term: null });

    expect(screen.queryByPlaceholderText('Search the bin')).toBeNull();
  });

  it('submits the typed text on Enter, not the prop it started from', () => {
    const onSearch = vi.fn();

    draw({ onSearch, term: 'old term' });

    const field = screen.getByPlaceholderText('Search the bin');

    fireEvent.change(field, { target: { value: 'marketing' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSearch).toHaveBeenCalledWith('marketing');
  });

  it('submits through the button too', () => {
    const onSearch = vi.fn();

    draw({ onSearch });

    fireEvent.change(screen.getByPlaceholderText('Search the bin'), { target: { value: 'q3' } });
    fireEvent.click(screen.getByText('Search'));

    expect(onSearch).toHaveBeenCalledWith('q3');
  });

  it('offers to clear only while a search is active, and calls back when pressed', () => {
    const onClearSearch = vi.fn();

    const { rerender } = draw({ term: null, onClearSearch });

    expect(screen.queryByLabelText('Clear')).toBeNull();

    rerender(<TrashView {...defaultProps()} term="marketing" onClearSearch={onClearSearch} />);

    fireEvent.click(screen.getByLabelText('Clear'));
    expect(onClearSearch).toHaveBeenCalledTimes(1);
  });
});

describe('empty states', () => {
  it('draws the plain empty message when there is no search', () => {
    draw({ items: [], term: null });

    expect(screen.getByText('Nothing has been deleted.')).toBeTruthy();
    expect(screen.getByTestId('empty-icon')).toBeTruthy();
    expect(screen.queryByTestId('no-results-icon')).toBeNull();
  });

  it('draws the no-results message and icon when a search found nothing', () => {
    draw({ items: [], term: 'nothing matches this', noResultsMessage: 'No results for "nothing matches this"' });

    expect(screen.getByText('No results for "nothing matches this"')).toBeTruthy();
    expect(screen.getByTestId('no-results-icon')).toBeTruthy();
    expect(screen.queryByTestId('empty-icon')).toBeNull();
  });
});

describe('the row list', () => {
  it('draws a row per item and reaches the right callback with the right id', () => {
    const onRestore = vi.fn();
    const onPurge = vi.fn();

    draw({
      items: [
        { ...ITEM, id: 1, title: 'First' },
        { ...ITEM, id: 2, title: 'Second' },
      ],
      onRestore,
      onPurge,
    });

    expect(screen.getByText('First')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();

    fireEvent.click(screen.getAllByLabelText('Restore')[1]);
    expect(onRestore).toHaveBeenCalledWith(2);
    expect(onPurge).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByLabelText('Delete permanently')[0]);
    expect(onPurge).toHaveBeenCalledWith(1);
  });

  it('reaches onToggle with the row it was on, not a fixed one', () => {
    const onToggle = vi.fn();

    draw({
      items: [
        { ...ITEM, id: 1, selectLabel: 'Select First' },
        { ...ITEM, id: 2, selectLabel: 'Select Second' },
      ],
      onToggle,
    });

    fireEvent.click(screen.getByLabelText('Select Second'));
    expect(onToggle).toHaveBeenCalledWith(2);
  });
});

describe('the bulk bar', () => {
  it('stays hidden with nothing selected, even over an actionable list', () => {
    draw({ selected: new Set() });

    expect(screen.queryByText('Select all')).toBeNull();
  });

  it('stays hidden when nothing on the page may be acted on, however much is selected', () => {
    draw({ items: [{ ...ITEM, actionable: false }], selected: new Set([1]) });

    expect(screen.queryByText('Select all')).toBeNull();
  });

  it('shows the count and reaches select-all and clear-selection', () => {
    const onSelectAll = vi.fn();
    const onClearSelection = vi.fn();

    draw({
      items: [
        { ...ITEM, id: 1 },
        { ...ITEM, id: 2 },
      ],
      selected: new Set([1]),
      onSelectAll,
      onClearSelection,
    });

    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('selected')).toBeTruthy();

    fireEvent.click(screen.getByText('Select all'));
    expect(onSelectAll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText('Clear selection'));
    expect(onClearSelection).toHaveBeenCalledTimes(1);
  });

  it('reaches the bulk callbacks with every selected id, not the row-level ones', () => {
    const onBulkRestore = vi.fn();
    const onBulkPurge = vi.fn();
    const onRestore = vi.fn();

    draw({
      items: [
        { ...ITEM, id: 1 },
        { ...ITEM, id: 2 },
        { ...ITEM, id: 3 },
      ],
      selected: new Set([1, 3]),
      onBulkRestore,
      onBulkPurge,
      onRestore,
    });

    const bar = within(screen.getByTestId('trash-bulk-bar'));

    fireEvent.click(bar.getByText('Restore'));
    expect(onBulkRestore).toHaveBeenCalledWith([1, 3]);
    expect(onRestore).not.toHaveBeenCalled();

    fireEvent.click(bar.getByText('Delete permanently'));
    expect(onBulkPurge).toHaveBeenCalledWith([1, 3]);
  });

  /**
   * Web and desktop put the bar before the list so the sticky rule keeps it
   * visible. The phone host draws its own pinned bar with `bulkBar="none"`.
   */
  it('renders before the list, at both breakpoints', () => {
    draw({
      items: [
        { ...ITEM, id: 1 },
        { ...ITEM, id: 2 },
      ],
      selected: new Set([1]),
    });

    const wideBar = screen.getByTestId('trash-bulk-bar');
    const wideRow = screen.getAllByText('Send Q3 receipts')[0];

    // eslint-disable-next-line no-bitwise
    expect(wideBar.compareDocumentPosition(wideRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    narrow(400);

    const compactBar = screen.getByTestId('trash-bulk-bar');
    const compactRow = screen.getAllByText('Send Q3 receipts')[0];

    // eslint-disable-next-line no-bitwise
    expect(compactBar.compareDocumentPosition(compactRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * The remaining-days chip lives in `side`, beside the acts, at the wide
   * breakpoint — unconditionally, unlike compact (see `TrashRow.test.tsx`'s
   * own "a reader who may not act" for the compact home and the reason a
   * non-actionable row draws no `side` there at all). A reader with view
   * rights only still gets no acts, but must still see how long is left.
   */
  it('shows the remaining-days chip even with no acts to draw beside it, at the wide breakpoint', () => {
    draw({
      items: [{ ...ITEM, id: 1, actionable: false, remaining: '6 days left' }],
      selected: new Set(),
    });

    expect(screen.getByText('6 days left')).toBeTruthy();
    expect(screen.queryByLabelText('Restore')).toBeNull();
  });

  it('draws nothing at all when the host asks for `bulkBar="none"`, however much is selected', () => {
    draw({
      items: [
        { ...ITEM, id: 1 },
        { ...ITEM, id: 2 },
      ],
      selected: new Set([1]),
      bulkBar: 'none',
    });

    expect(screen.queryByTestId('trash-bulk-bar')).toBeNull();
    expect(screen.queryByText('Select all')).toBeNull();
  });
});

describe('a note in the bin', () => {
  it('says what it is, and a task row does not', () => {
    draw({
      items: [
        { ...ITEM, id: 1 },
        { ...ITEM, id: -2, title: 'Rota', kindLabel: 'Note', kindIcon: <i data-testid="kind-icon" /> },
      ],
    });

    expect(screen.getAllByText('Note')).toHaveLength(1);
    expect(screen.getAllByTestId('kind-icon')).toHaveLength(1);
  });
});

describe('the kind filter', () => {
  const kindFilter = (onChange = vi.fn()) => ({ value: 'task' as const, onChange, labels: { all: 'All', task: 'Tasks', note: 'Notes' } });

  it('draws nothing when the host passes none', () => {
    render(<TrashView {...defaultProps()} />);
    expect(screen.queryByTestId('trash-kind-all')).toBeNull();
  });

  it('draws All / Tasks / Notes, marks the current one and reports a pick', () => {
    const onChange = vi.fn();
    render(<TrashView {...defaultProps()} kindFilter={kindFilter(onChange)} />);

    expect(screen.getByTestId('trash-kind-task').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('trash-kind-note').getAttribute('aria-selected')).toBe('false');

    fireEvent.click(screen.getByTestId('trash-kind-note'));
    expect(onChange).toHaveBeenCalledWith('note');
    fireEvent.click(screen.getByText('All'));
    expect(onChange).toHaveBeenLastCalledWith('all');
  });
});
