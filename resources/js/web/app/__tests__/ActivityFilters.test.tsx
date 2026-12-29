/**
 * `ActivityFilters` — the record's three selects. Every option's `href` is
 * already the answer (see the component's own docblock), so this file proves
 * only what the component itself decides: which shape the board options take
 * (flat vs `<optgroup>`, per `ActivityGroup.label`), that "every board" /
 * "everything" sits first, that a change on any of the three selects hands
 * `onVisit` the CHOSEN option's own href, that the board select is absent
 * entirely off a board's own tab, and the browser's own fallback when a
 * `value` names no option at all — the fact defect 4's server-side fix
 * (`ActivityScreen::boardFilter()`) exists to avoid triggering.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ActivityFilters } from '../ActivityFilters';
import type { ActivityFilters as ActivityFiltersShape } from '@piju/ui/components/app/index';

function filters(overrides: Partial<ActivityFiltersShape> = {}): ActivityFiltersShape {
  return {
    board: {
      label: 'Board',
      value: '',
      all: { value: '', label: 'Every board', href: '/activity?kind=&days=30' },
      groups: [
        {
          label: null,
          options: [
            { value: '2', label: 'Marketing', href: '/activity?space=2&kind=&days=30' },
            { value: '3', label: 'Product', href: '/activity?space=3&kind=&days=30' },
          ],
        },
      ],
    },
    kind: {
      label: 'Kind',
      value: '',
      options: [
        { value: '', label: 'Everything', href: '/activity?kind=&days=30' },
        { value: 'done', label: 'Finished', href: '/activity?kind=done&days=30' },
      ],
    },
    window: {
      label: 'Window',
      value: '30',
      options: [
        { value: '7', label: 'Last 7 days', href: '/activity?kind=&days=7' },
        { value: '30', label: 'Last 30 days', href: '/activity?kind=&days=30' },
      ],
    },
    ...overrides,
  };
}

function draw(over: Partial<ActivityFiltersShape> = {}, onVisit = vi.fn()) {
  render(<ActivityFilters filters={filters(over)} onVisit={onVisit} />);

  return onVisit;
}

describe('the board select', () => {
  it('draws every board option flat, with no optgroup, when every group has a null label', () => {
    draw();

    const select = screen.getByTestId('activity-filter-board');

    expect(select.querySelectorAll('optgroup')).toHaveLength(0);
    expect(select.querySelectorAll('option').length).toBe(3); // "all" + Marketing + Product
  });

  it('draws each labelled group as its own optgroup, and a null-labelled group flat alongside it', () => {
    draw({
      board: {
        label: 'Board',
        value: '',
        all: { value: '', label: 'Every board', href: '/activity?kind=&days=30' },
        groups: [
          {
            label: 'Marketing Co',
            options: [{ value: '2', label: 'Marketing', href: '/activity?space=2&kind=&days=30' }],
          },
          {
            label: null,
            options: [{ value: '9', label: 'Solo board', href: '/activity?space=9&kind=&days=30' }],
          },
        ],
      },
    });

    const select = screen.getByTestId('activity-filter-board');
    const optgroups = select.querySelectorAll('optgroup');

    expect(optgroups).toHaveLength(1);
    expect(optgroups[0]?.getAttribute('label')).toBe('Marketing Co');
    expect(optgroups[0]?.querySelectorAll('option')).toHaveLength(1);

    // The null-labelled group's option is a direct child of the select, not
    // nested in any optgroup — Workspaces::several() draws boards flat for
    // everybody but a reader in several workspaces.
    const directOptions = Array.from(select.children).filter((child) => child.tagName === 'OPTION');
    expect(directOptions.map((option) => option.textContent)).toEqual(['Every board', 'Solo board']);
  });

  it('draws "Every board" first, before every group', () => {
    draw();

    const options = screen.getByTestId('activity-filter-board').querySelectorAll('option');

    expect(options[0]?.textContent).toBe('Every board');
  });

  it('is absent entirely when filters.board is null — a board tab, where the board is not a choice', () => {
    draw({ board: null });

    expect(screen.queryByTestId('activity-filter-board')).toBeNull();
  });

  it('hands onVisit the chosen option’s own href on change', () => {
    const onVisit = draw();

    fireEvent.change(screen.getByTestId('activity-filter-board'), { target: { value: '3' } });

    expect(onVisit).toHaveBeenCalledWith('/activity?space=3&kind=&days=30');
  });
});

describe('the kind select', () => {
  it('draws "Everything" first', () => {
    draw();

    const options = screen.getByTestId('activity-filter-kind').querySelectorAll('option');

    expect(options[0]?.textContent).toBe('Everything');
  });

  it('hands onVisit the chosen option’s own href on change', () => {
    const onVisit = draw();

    fireEvent.change(screen.getByTestId('activity-filter-kind'), { target: { value: 'done' } });

    expect(onVisit).toHaveBeenCalledWith('/activity?kind=done&days=30');
  });
});

describe('the window select', () => {
  it('hands onVisit the chosen option’s own href on change', () => {
    const onVisit = draw();

    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '7' } });

    expect(onVisit).toHaveBeenCalledWith('/activity?kind=&days=7');
  });
});

describe('a value that names no option', () => {
  /**
   * ⚠️ THIS IS THE BROWSER'S OWN FALLBACK, NOT SOMETHING THIS COMPONENT
   * DECIDES. A controlled `<select value="…">` whose value matches none of
   * its rendered `<option>`s ends up with no option selected at all — the DOM
   * `HTMLSelectElement.value` getter then answers `''` regardless of what was
   * asked for, because there is no selected option to read a value off. This
   * is exactly the review's defect 4 scenario (`/activity?workspace=<beta>&
   * space=<a board in Alpha>`): the select renders BLANK, not "Every board",
   * which is why the server-side fix falls the value back to `''` itself
   * (`ActivityScreen::boardFilter()`) rather than leaving the browser to
   * paint an unlabelled blank field.
   */
  it("renders the select's value as '' when the given value matches no option", () => {
    draw({
      board: {
        label: 'Board',
        value: 'a-board-in-another-workspace',
        all: { value: '', label: 'Every board', href: '/activity?kind=&days=30' },
        groups: [
          {
            label: null,
            options: [{ value: '2', label: 'Marketing', href: '/activity?space=2&kind=&days=30' }],
          },
        ],
      },
    });

    const select = screen.getByTestId('activity-filter-board') as HTMLSelectElement;

    expect(select.value).toBe('');
  });
});
