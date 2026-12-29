/**
 * `SearchToolbar` and `SearchKindPills` — the field, its ✕, and the three kind
 * pills. Covers: the field submits the CURRENT text (not the server's stale
 * `search.value`) to `onSearch`; the ✕ and a pill are real `<a href>`s that
 * call `onVisit` on a plain click but leave a modified click
 * (⌘/ctrl/shift/alt/middle) alone, so "open in a new tab" still works — the
 * whole reason this file's own docblock gives for using a plain anchor over
 * `@piju/ui`'s `Pressable`; the last-pill-still-on shape is a `<span>`, never
 * a dead `<a>`; a fresh `search.value` from the server resets the uncontrolled
 * field; and — the fixer round's own point — the toolbar renders NO pill row
 * of its own, because Blade drew that row outside `.tasks-toolbar` and a
 * fragment sibling of the `<form>` landed it inside.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  SearchKindPills,
  SearchToolbar,
  type SearchForm,
  type SearchKindPill,
  type SearchToolbarLabels,
} from '../SearchToolbar';

const labels: SearchToolbarLabels = {
  search: 'Search',
  searchPlaceholder: 'Search tasks, notes and files',
  searchClear: 'Clear search',
  kindsGroup: 'Filter by kind',
};

function search(overrides: Partial<SearchForm> = {}): SearchForm {
  return {
    action: '/search',
    value: 'ledger',
    hidden: [{ name: 'priority', value: 'high' }],
    maxLength: 120,
    clearHref: '/search',
    ...overrides,
  };
}

function pills(overrides: Partial<Record<string, Partial<SearchKindPill>>> = {}): SearchKindPill[] {
  const base: Record<string, SearchKindPill> = {
    task: { kind: 'task', label: 'Tasks', on: true, count: 12, href: null },
    note: { kind: 'note', label: 'Notes', on: false, count: null, href: '/search?kind=note' },
    file: { kind: 'file', label: 'Files', on: false, count: null, href: '/search?kind=file' },
  };

  return (['task', 'note', 'file'] as const).map((kind) => ({ ...base[kind], ...overrides[kind] }));
}

describe('the search field', () => {
  it('starts from search.value and submits the CURRENT text on Enter, not the stale server value', () => {
    const onSearch = vi.fn();

    render(<SearchToolbar search={search()} labels={labels} onSearch={onSearch} onVisit={vi.fn()} />);

    const field = screen.getByTestId('search-field') as HTMLInputElement;
    expect(field.value).toBe('ledger');

    fireEvent.change(field, { target: { value: 'ledger 2026' } });
    // The container, not this component, owns `data-testid="search-toolbar"`
    // (see the component's own docblock) — the form itself is reached from
    // the field it wraps.
    fireEvent.submit(field.closest('form') as HTMLFormElement);

    expect(onSearch).toHaveBeenCalledWith('ledger 2026');
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('carries maxLength, placeholder and an aria-label from labels.search', () => {
    render(<SearchToolbar search={search()} labels={labels} onSearch={vi.fn()} onVisit={vi.fn()} />);

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    expect(field.maxLength).toBe(120);
    expect(field.placeholder).toBe('Search tasks, notes and files');
    expect(field.getAttribute('aria-label')).toBe('Search');
  });

  /**
   * ⚠️ THIS IS THE `key={search.value}` FIX, ASSERTED. Without it a
   * `preserveState` visit that hands this same mounted component a new
   * `search.value` would leave the DOM field showing whatever the reader had
   * typed (or the just-cleared old term), not the server's fresh answer.
   */
  it('resets the uncontrolled field when a fresh search.value arrives from the server', () => {
    const { rerender } = render(
      <SearchToolbar search={search({ value: 'ledger' })} labels={labels} onSearch={vi.fn()} onVisit={vi.fn()} />
    );

    fireEvent.change(screen.getByTestId('search-field'), { target: { value: 'something typed and not sent' } });

    rerender(<SearchToolbar search={search({ value: '' })} labels={labels} onSearch={vi.fn()} onVisit={vi.fn()} />);

    expect((screen.getByTestId('search-field') as HTMLInputElement).value).toBe('');
  });

  /**
   * ⚠️ THE FIXER ROUND'S OWN ASSERTION. The pill row is a SIBLING of
   * `.tasks-toolbar` in Blade (`search.blade.php:187-227`, outside the
   * toolbar's `</div>`); returning it as a fragment sibling of this `<form>`
   * put it inside the toolbar's flex box at `order: 0` — the same slot as the
   * form, ahead of the filter button and of the rule — where it drew ~200px
   * wide and right-aligned instead of Blade's full-width band under the line.
   * The container renders `SearchKindPills` after the toolbar's `</div>`.
   */
  it('renders no pill row of its own — that row is a sibling of the toolbar, not a child', () => {
    const { container } = render(<SearchToolbar search={search()} labels={labels} onSearch={vi.fn()} onVisit={vi.fn()} />);

    expect(screen.queryByTestId('search-pills')).toBeNull();
    expect(container.querySelector('.tasks-search-pills')).toBeNull();
    // What it DOES render is one form and nothing beside it.
    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild?.className).toBe('tasks-search-form');
  });
});

describe('the search ✕', () => {
  it('is absent when clearHref is null — nothing has been typed', () => {
    render(<SearchToolbar search={search({ clearHref: null })} labels={labels} onSearch={vi.fn()} onVisit={vi.fn()} />);

    expect(screen.queryByTestId('search-clear')).toBeNull();
  });

  it('is a real <a href>, and a plain click calls onVisit with it rather than letting the browser navigate', () => {
    const onVisit = vi.fn();

    render(<SearchToolbar search={search({ clearHref: '/search' })} labels={labels} onSearch={vi.fn()} onVisit={onVisit} />);

    const clear = screen.getByTestId('search-clear');
    expect(clear.tagName).toBe('A');
    expect(clear.getAttribute('href')).toBe('/search');
    expect(clear.getAttribute('title')).toBe('Clear search');
    expect(clear.getAttribute('aria-label')).toBe('Clear search');

    const event = fireEvent.click(clear);

    expect(onVisit).toHaveBeenCalledWith('/search');
    // `fireEvent` answers `false` when a handler called `preventDefault` —
    // the anchor's own navigation must not also run.
    expect(event).toBe(false);
  });

  it('leaves a ⌘-click alone — onVisit is not called, and the anchor is not prevented from navigating', () => {
    const onVisit = vi.fn();

    render(<SearchToolbar search={search({ clearHref: '/search' })} labels={labels} onSearch={vi.fn()} onVisit={onVisit} />);

    const event = fireEvent.click(screen.getByTestId('search-clear'), { metaKey: true });

    expect(onVisit).not.toHaveBeenCalled();
    expect(event).toBe(true);
  });

  it('leaves a middle-click alone the same way', () => {
    const onVisit = vi.fn();

    render(<SearchToolbar search={search({ clearHref: '/search' })} labels={labels} onSearch={vi.fn()} onVisit={onVisit} />);

    fireEvent.click(screen.getByTestId('search-clear'), { button: 1 });

    expect(onVisit).not.toHaveBeenCalled();
  });
});

describe('the kind pills', () => {
  it('draws nothing at all when pills is null — the prompt state', () => {
    const { container } = render(<SearchKindPills pills={null} label={labels.kindsGroup} onVisit={vi.fn()} />);

    expect(screen.queryByTestId('search-pills')).toBeNull();
    expect(container.innerHTML).toBe('');
  });

  it('draws all three, labelled by the row label, when given', () => {
    render(<SearchKindPills pills={pills()} label={labels.kindsGroup} onVisit={vi.fn()} />);

    const row = screen.getByTestId('search-pills');
    expect(row.getAttribute('role')).toBe('group');
    expect(row.getAttribute('aria-label')).toBe('Filter by kind');
    // ⚠️ `--page` IS THE MODIFIER THE FULL-WIDTH BAND IS STYLED BY — the same
    // class the quick box's own row carries, deliberately.
    expect(row.className).toContain('tasks-search-pills--page');

    expect(screen.getByTestId('search-pill-task')).toBeTruthy();
    expect(screen.getByTestId('search-pill-note')).toBeTruthy();
    expect(screen.getByTestId('search-pill-file')).toBeTruthy();
  });

  it('draws the last pill still on as a <span>, never a dead <a> — aria-pressed, aria-disabled, tabIndex 0', () => {
    render(<SearchKindPills pills={pills()} label={labels.kindsGroup} onVisit={vi.fn()} />);

    const task = screen.getByTestId('search-pill-task');

    expect(task.tagName).toBe('SPAN');
    expect(task.getAttribute('aria-pressed')).toBe('true');
    expect(task.getAttribute('aria-disabled')).toBe('true');
    expect(task.tabIndex).toBe(0);
  });

  it('shows a count only on an ON pill — an off pill never states a count it never took', () => {
    render(<SearchKindPills pills={pills()} label={labels.kindsGroup} onVisit={vi.fn()} />);

    expect(screen.getByTestId('search-pill-task').textContent).toContain('12');
    expect(screen.getByTestId('search-pill-note').textContent).not.toMatch(/\d/);
  });

  it('a pill with an href is a real <a>, aria-pressed reflecting on/off, and a plain click visits it', () => {
    const onVisit = vi.fn();

    render(<SearchKindPills pills={pills()} label={labels.kindsGroup} onVisit={onVisit} />);

    const note = screen.getByTestId('search-pill-note');
    expect(note.tagName).toBe('A');
    expect(note.getAttribute('href')).toBe('/search?kind=note');
    expect(note.getAttribute('aria-pressed')).toBe('false');

    const event = fireEvent.click(note);

    expect(onVisit).toHaveBeenCalledWith('/search?kind=note');
    expect(event).toBe(false);
  });

  it('leaves a ctrl-click on a pill alone', () => {
    const onVisit = vi.fn();

    render(<SearchKindPills pills={pills()} label={labels.kindsGroup} onVisit={onVisit} />);

    fireEvent.click(screen.getByTestId('search-pill-note'), { ctrlKey: true });

    expect(onVisit).not.toHaveBeenCalled();
  });

  it('leaves a shift-click on a pill alone too — a new window is the browser’s to open', () => {
    const onVisit = vi.fn();

    render(<SearchKindPills pills={pills()} label={labels.kindsGroup} onVisit={onVisit} />);

    const event = fireEvent.click(screen.getByTestId('search-pill-note'), { shiftKey: true });

    expect(onVisit).not.toHaveBeenCalled();
    expect(event).toBe(true);
  });
});
