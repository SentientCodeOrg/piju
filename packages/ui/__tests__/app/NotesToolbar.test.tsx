/**
 * `NotesToolbar` — the list header: search, a Filter panel, a Sort menu and,
 * while narrowed, removable chips. Every real navigation is asserted as a bare
 * `href` (no `onPress` paired with it); only opening a panel and searching are
 * callbacks.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NotesToolbar, type NotesPicker, type NotesToolbarProps } from '../../components/app/NotesToolbar';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function picker(overrides: Partial<NotesPicker> = {}): NotesPicker {
  return {
    on: false,
    glyph: 'fas fa-folder',
    tooltip: 'Folder',
    current: 'Any folder',
    title: 'FOLDER',
    options: [
      { href: '/spaces/3?view=notes', label: 'Any', glyph: 'fas fa-asterisk', color: null, current: true },
      { href: '/spaces/3?view=notes&nfolder=5', label: 'Roadmap', glyph: null, color: null, current: false },
    ],
    ...overrides,
  };
}

function defaultProps(overrides: Partial<NotesToolbarProps> = {}): NotesToolbarProps {
  return {
    pickers: {
      folder: null,
      editor: null,
      label: null,
      sort: picker({ glyph: 'fas fa-arrow-down-wide-short', tooltip: 'Sort', current: 'Newest first', title: 'SORT' }),
    },
    search: {
      action: '/spaces/3',
      value: '',
      hidden: [{ name: 'view', value: 'notes' }],
      placeholder: 'Search notes',
      label: 'Search notes',
    },
    pinnedOnly: { on: false, href: '/spaces/3?view=notes&npin=1', label: 'Pinned only' },
    sharedOnly: { on: false, href: '/spaces/1?nshared=1', label: 'Shared publicly' },
    clearHref: null,
    labels: { folder: 'Folder', editor: 'Editor', label: 'Label', sort: 'Sort' },
    clearLabel: 'Clear',
    closePanelLabel: 'Close',
    icon,
    openPicker: null,
    onTogglePicker: vi.fn(),
    onSearch: vi.fn(),
    testID: 'notes-toolbar',
    ...overrides,
  };
}

const ANY = { href: '/n', label: 'Any', glyph: 'fas fa-asterisk', color: null, current: false };

describe('the header row', () => {
  it('draws search, Filter and Sort — and no picker row or panel until one is opened', () => {
    render(<NotesToolbar {...defaultProps()} />);

    expect(screen.getByTestId('notes-toolbar-search')).toBeTruthy();
    expect(screen.getByTestId('notes-toolbar-filter-btn')).toBeTruthy();
    expect(screen.getByTestId('notes-toolbar-picker-sort-btn').getAttribute('aria-label')).toBe('Sort');
    expect(screen.queryByTestId('notes-toolbar-filter-panel')).toBeNull();
    expect(screen.queryByTestId('notes-toolbar-picker-sort-panel')).toBeNull();
    expect(screen.queryByTestId('notes-toolbar-chips')).toBeNull();
  });

  it('names the Filter button by labels.filter', () => {
    render(<NotesToolbar {...defaultProps({ labels: { folder: 'Folder', editor: 'Editor', label: 'Label', sort: 'Sort', filter: 'Filter' } })} />);

    expect(screen.getByTestId('notes-toolbar-filter-btn').getAttribute('aria-label')).toBe('Filter');
  });

  it('fires onTogglePicker with filter / sort', () => {
    const onTogglePicker = vi.fn();

    render(<NotesToolbar {...defaultProps({ onTogglePicker })} />);
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.click(screen.getByTestId('notes-toolbar-picker-sort-btn'));

    expect(onTogglePicker.mock.calls).toEqual([['filter'], ['sort']]);
  });
});

describe('the sort menu', () => {
  it('lists every option as a real href, the current one selected', () => {
    render(<NotesToolbar {...defaultProps({ openPicker: 'sort' })} />);

    expect(screen.getByTestId('notes-toolbar-picker-sort-panel')).toBeTruthy();
    expect(screen.getByTestId('notes-toolbar-picker-sort-option-0').getAttribute('href')).toBe('/spaces/3?view=notes');
    expect(screen.getByTestId('notes-toolbar-picker-sort-option-1').getAttribute('href')).toBe('/spaces/3?view=notes&nfolder=5');
    expect(screen.getByTestId('notes-toolbar-picker-sort-option-0').getAttribute('aria-selected')).toBe('true');
  });

  it('Escape closes it', () => {
    const onTogglePicker = vi.fn();

    render(<NotesToolbar {...defaultProps({ openPicker: 'sort', onTogglePicker })} />);
    fireEvent.keyDown(screen.getByTestId('notes-toolbar-picker-sort-btn'), { key: 'Escape' });

    expect(onTogglePicker).toHaveBeenCalledWith('sort');
  });
});

describe('the filter panel', () => {
  const pickers = {
    sort: picker(),
    folder: picker({ current: 'Roadmap' }),
    editor: picker({ glyph: 'fas fa-user', current: 'Anyone' }),
    label: null,
  };

  it('holds the folder/editor pickers as rows, expanding one inline, and both toggles', () => {
    render(<NotesToolbar {...defaultProps({ pickers, openPicker: 'filter' })} />);

    expect(screen.getByTestId('notes-toolbar-filter-panel')).toBeTruthy();
    expect(screen.getByTestId('notes-toolbar-picker-folder-btn').textContent).toContain('Roadmap');
    expect(screen.queryByTestId('notes-toolbar-picker-label-btn')).toBeNull();
    expect(screen.queryByTestId('notes-toolbar-picker-folder-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('notes-toolbar-picker-folder-btn'));
    expect(screen.getByTestId('notes-toolbar-picker-folder-panel')).toBeTruthy();
    expect(screen.getByTestId('notes-toolbar-picker-folder-option-1').getAttribute('href')).toBe('/spaces/3?view=notes&nfolder=5');

    expect(screen.getByTestId('notes-toolbar-pinned-only').getAttribute('href')).toBe('/spaces/3?view=notes&npin=1');
    expect(screen.getByTestId('notes-toolbar-pinned-only').getAttribute('aria-label')).toBe('Pinned only');
    expect(screen.getByTestId('notes-toolbar-shared-only').getAttribute('href')).toBe('/spaces/1?nshared=1');
  });

  it('draws no shared-only toggle when sharedOnly is null', () => {
    render(<NotesToolbar {...defaultProps({ pickers, openPicker: 'filter', sharedOnly: null })} />);

    expect(screen.queryByTestId('notes-toolbar-shared-only')).toBeNull();
  });

  it('Escape closes it', () => {
    const onTogglePicker = vi.fn();

    render(<NotesToolbar {...defaultProps({ pickers, openPicker: 'filter', onTogglePicker })} />);
    fireEvent.keyDown(screen.getByTestId('notes-toolbar-filter-btn'), { key: 'Escape' });

    expect(onTogglePicker).toHaveBeenCalledWith('filter');
  });
});

describe('the badge and the chips', () => {
  it('counts the narrowing filters that are on — never sort', () => {
    render(
      <NotesToolbar
        {...defaultProps({
          pickers: { sort: picker({ on: true }), folder: picker({ on: true, current: 'Roadmap' }), editor: picker({ on: false }), label: null },
          pinnedOnly: { on: true, href: '/unpin', label: 'Pinned only' },
          sharedOnly: { on: true, href: '/unshare', label: 'Shared publicly' },
        })}
      />
    );

    expect(screen.getByTestId('notes-toolbar-filter-badge').textContent).toBe('3');
  });

  it('draws no badge and no chips when nothing narrows', () => {
    render(<NotesToolbar {...defaultProps({ pickers: { sort: picker({ on: true }), folder: null, editor: null, label: null } })} />);

    expect(screen.queryByTestId('notes-toolbar-filter-badge')).toBeNull();
    expect(screen.queryByTestId('notes-toolbar-chips')).toBeNull();
  });

  it("draws one chip per filter, each ✕ a real href: its own clearHref, else the 'any' option's, else none", () => {
    render(
      <NotesToolbar
        {...defaultProps({
          pickers: {
            sort: picker(),
            folder: picker({ on: true, current: 'Roadmap', clearHref: '/drop-folder' }),
            editor: picker({ on: true, current: 'Ana', options: [{ ...ANY, href: '/any-editor' }] }),
            label: picker({ on: true, current: 'Urgent', options: [{ ...ANY, glyph: null }] }),
          },
          pinnedOnly: { on: true, href: '/unpin', label: 'Pinned only' },
          sharedOnly: { on: true, href: '/unshare', label: 'Shared publicly' },
          clearHref: '/clear-all',
        })}
      />
    );

    expect(screen.getByTestId('notes-toolbar-chip-folder').textContent).toContain('Roadmap');
    expect(screen.getByTestId('notes-toolbar-chip-folder-remove').getAttribute('href')).toBe('/drop-folder');
    expect(screen.getByTestId('notes-toolbar-chip-editor-remove').getAttribute('href')).toBe('/any-editor');
    expect(screen.getByTestId('notes-toolbar-chip-label')).toBeTruthy();
    expect(screen.queryByTestId('notes-toolbar-chip-label-remove')).toBeNull();
    expect(screen.getByTestId('notes-toolbar-chip-pinned-remove').getAttribute('href')).toBe('/unpin');
    expect(screen.getByTestId('notes-toolbar-chip-shared-remove').getAttribute('href')).toBe('/unshare');
    expect(screen.getByTestId('notes-toolbar-clear').getAttribute('href')).toBe('/clear-all');
    expect(screen.getByTestId('notes-toolbar-clear').textContent).toBe('Clear');
  });
});

describe('search', () => {
  it('searches live on every change, and again on Enter', () => {
    const onSearch = vi.fn();

    render(<NotesToolbar {...defaultProps({ onSearch })} />);

    const input = screen.getByTestId('notes-toolbar-search');
    fireEvent.change(input, { target: { value: 'road' } });
    expect(onSearch).toHaveBeenLastCalledWith('road');

    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onSearch).toHaveBeenLastCalledWith('road');
  });

  it('draws a ✕ only while the field holds text, and it empties the search', () => {
    const onSearch = vi.fn();

    render(<NotesToolbar {...defaultProps({ onSearch })} />);
    expect(screen.queryByTestId('notes-toolbar-search-clear')).toBeNull();

    fireEvent.change(screen.getByTestId('notes-toolbar-search'), { target: { value: 'road' } });
    fireEvent.click(screen.getByTestId('notes-toolbar-search-clear'));

    expect(onSearch).toHaveBeenLastCalledWith('');
    expect(screen.queryByTestId('notes-toolbar-search-clear')).toBeNull();
  });

  it('seeds the field from search.value, never remounts it under the caret, and re-seeds it when nobody is in it', () => {
    const search = { action: '/spaces/3', value: 'roadmap', hidden: [], placeholder: 'Search', label: 'Search' };
    const { rerender } = render(<NotesToolbar {...defaultProps({ search })} />);
    const input = screen.getByTestId('notes-toolbar-search') as HTMLInputElement;

    expect(input.value).toBe('roadmap');

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'roadmaps' } });
    rerender(<NotesToolbar {...defaultProps({ search: { ...search, value: 'roadmaps' } })} />);
    expect(screen.getByTestId('notes-toolbar-search')).toBe(input);

    // Not in the field: the new value (Back to another `nq`) replaces the box.
    fireEvent.blur(input);
    rerender(<NotesToolbar {...defaultProps({ search: { ...search, value: 'plans' } })} />);
    expect((screen.getByTestId('notes-toolbar-search') as HTMLInputElement).value).toBe('plans');
  });

  it('an answer never wipes what the reader typed since; Clear all still empties an idle box', () => {
    const search = { action: '/spaces/3', value: 'ab', hidden: [], placeholder: 'Search', label: 'Search' };
    const { rerender } = render(<NotesToolbar {...defaultProps({ search })} />);
    const input = screen.getByTestId('notes-toolbar-search') as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'x' } });
    // The answer to an older keystroke lands while the reader is typing.
    rerender(<NotesToolbar {...defaultProps({ search: { ...search, value: '' } })} />);
    expect(input.value).toBe('x');

    // Caught up, still focused, typed nothing since: Clear all empties it.
    rerender(<NotesToolbar {...defaultProps({ search: { ...search, value: 'x' } })} />);
    rerender(<NotesToolbar {...defaultProps({ search: { ...search, value: '' } })} />);
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: 'road' } });
    fireEvent.blur(input);
    rerender(<NotesToolbar {...defaultProps({ search: { ...search, value: 'map' } })} />);
    expect((screen.getByTestId('notes-toolbar-search') as HTMLInputElement).value).toBe('map');
  });
});

describe('typing takes the row', () => {
  it('folds the buttons while the search field holds focus, and brings them back on blur', () => {
    const { getByTestId } = render(<NotesToolbar {...defaultProps()} />);
    const tools = getByTestId('notes-toolbar-tools');

    expect(getComputedStyle(tools).maxWidth).not.toBe('0px');
    fireEvent.focus(getByTestId('notes-toolbar-search'));
    expect(getComputedStyle(tools).maxWidth).toBe('0px');
    fireEvent.blur(getByTestId('notes-toolbar-search'));
    expect(getComputedStyle(tools).maxWidth).not.toBe('0px');
  });
});

describe('typing takes the row, calmly under less motion', () => {
  it('drops the fold animation when the account asks for less motion', () => {
    document.body.classList.add('tasks-reduce-motion');
    const { getByTestId } = render(<NotesToolbar {...defaultProps()} />);
    expect(getComputedStyle(getByTestId('notes-toolbar-tools')).transitionDuration).toBe('0ms');
    document.body.classList.remove('tasks-reduce-motion');
  });
});
