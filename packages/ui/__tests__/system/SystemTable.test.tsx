/**
 * The `/system` table vocabulary: a header, a row per record, one empty
 * state, and the two things four different Blade tables all needed —
 * right-aligned numeric columns and cells that are not plain strings.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SystemTable, type SystemColumn } from '../../components/system/SystemTable';

const COLUMNS: SystemColumn[] = [
  { label: 'Name' },
  { label: 'Workspaces', align: 'right' },
];

describe('the header', () => {
  it('draws one columnheader per column, in order', () => {
    render(<SystemTable columns={COLUMNS} rows={[]} emptyMessage="Nothing here" />);

    const headers = screen.getAllByRole('columnheader');

    expect(headers).toHaveLength(2);
    expect(headers[0]?.textContent).toContain('Name');
    expect(headers[1]?.textContent).toContain('Workspaces');
  });

  it('draws a plain header as a Text, not a Pressable, when the column has no onPress', () => {
    render(<SystemTable columns={COLUMNS} rows={[]} emptyMessage="Nothing here" />);

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('makes the header a Pressable that calls onPress when the column has one', () => {
    const onPress = vi.fn();
    const columns: SystemColumn[] = [{ label: 'Name' }, { label: 'Level', onPress, testID: 'level-header' }];

    render(<SystemTable columns={columns} rows={[]} emptyMessage="Nothing here" />);

    const header = screen.getByTestId('level-header');

    expect(header.getAttribute('role')).toBe('button');
    expect(header.getAttribute('aria-label')).toBe('Level');

    fireEvent.click(header);

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('draws the sort indicator matching the column s sort state', () => {
    const columns: SystemColumn[] = [
      { label: 'Time', onPress: vi.fn(), sort: 'asc', testID: 'time-header' },
      { label: 'Level', onPress: vi.fn(), sort: 'desc', testID: 'level-header' },
      { label: 'Source', onPress: vi.fn(), testID: 'source-header' },
    ];

    render(<SystemTable columns={columns} rows={[]} emptyMessage="Nothing here" />);

    expect(within(screen.getByTestId('time-header')).getByText('▲')).toBeTruthy();
    expect(within(screen.getByTestId('level-header')).getByText('▼')).toBeTruthy();
    expect(within(screen.getByTestId('source-header')).getByText('⇅')).toBeTruthy();
  });
});

describe('rows', () => {
  it('draws one row per record with a cell per column', () => {
    render(
      <SystemTable
        columns={COLUMNS}
        rows={[
          { key: 1, cells: ['Marketing site', '3'] },
          { key: 2, cells: ['Product', '11'] },
        ]}
        emptyMessage="Nothing here"
      />
    );

    // The header is a row too, so data rows are one more than the records.
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('Marketing site')).toBeTruthy();
    expect(screen.getByText('Product')).toBeTruthy();
    expect(screen.getByText('11')).toBeTruthy();
  });

  it('renders a non-string cell as given, not wrapped in a Text', () => {
    render(
      <SystemTable
        columns={COLUMNS}
        rows={[{ key: 1, cells: ['Marketing site', <span key="c" data-testid="custom-cell">chip</span>] }]}
        emptyMessage="Nothing here"
      />
    );

    expect(screen.getByTestId('custom-cell')).toBeTruthy();
  });

  it('carries a row s own testID through', () => {
    render(
      <SystemTable
        columns={COLUMNS}
        rows={[{ key: 1, cells: ['Marketing site', '3'], testID: 'row-1' }]}
        emptyMessage="Nothing here"
      />
    );

    expect(screen.getByTestId('row-1')).toBeTruthy();
  });
});

describe('the empty state', () => {
  it('draws one full-width row carrying the empty message when there are no rows', () => {
    render(<SystemTable columns={COLUMNS} rows={[]} emptyMessage="No workspaces match this search." />);

    expect(screen.getAllByRole('row')).toHaveLength(2); // header + the empty row
    expect(screen.getByText('No workspaces match this search.')).toBeTruthy();
  });

  it('does not draw the empty message when there are rows', () => {
    render(
      <SystemTable
        columns={COLUMNS}
        rows={[{ key: 1, cells: ['Marketing site', '3'] }]}
        emptyMessage="No workspaces match this search."
      />
    );

    expect(screen.queryByText('No workspaces match this search.')).toBeNull();
  });
});

describe('accessibility and identity', () => {
  it('carries accessibilityLabel and testID onto the table itself', () => {
    render(
      <SystemTable columns={COLUMNS} rows={[]} emptyMessage="Nothing here" accessibilityLabel="Workspaces" testID="workspaces-table" />
    );

    const table = screen.getByTestId('workspaces-table');

    expect(table.getAttribute('role')).toBe('table');
    expect(table.getAttribute('aria-label')).toBe('Workspaces');
  });

  it('scopes a query to one row with within()', () => {
    render(
      <SystemTable
        columns={COLUMNS}
        rows={[
          { key: 1, cells: ['Marketing site', '3'], testID: 'row-1' },
          { key: 2, cells: ['Product', '11'], testID: 'row-2' },
        ]}
        emptyMessage="Nothing here"
      />
    );

    expect(within(screen.getByTestId('row-2')).getByText('Product')).toBeTruthy();
  });
});

describe('the columns line up', () => {
  /** flex-grow / flex-basis / min-width, the three that decide a column's width. */
  function widthOf(cell: Element): string {
    const style = getComputedStyle(cell);

    return [style.flexGrow, style.flexBasis, style.minWidth].join(' ');
  }

  // jsdom lays nothing out, so what is asserted here is the DECLARATION every
  // row solves from — which is the whole fix: a basis of zero and a weight say
  // the same thing in a header full of headings and a row full of addresses,
  // where `flexBasis: auto` said something different in each.
  it('gives a column the same width in the header as in every row', () => {
    const columns: SystemColumn[] = [
      { label: 'Person', flex: 2, minWidth: 150 },
      { label: 'Address', flex: 3, minWidth: 180 },
      { label: 'Workspaces', align: 'right', width: 100 },
    ];

    render(
      <SystemTable
        columns={columns}
        rows={[
          { key: 1, cells: ['A', 'a@example.test', '2'] },
          // ⚠️ THE ROW THAT USED TO BREAK IT: far longer text in one cell and
          // far shorter in another. With a content-sized basis this row solved
          // a different layout from the header's and the columns drifted.
          { key: 2, cells: ['Rosamaria Provenzale', 'rosamaria@a-much-longer-address.test', '11'] },
        ]}
        emptyMessage="Nothing here"
      />
    );

    const headers = screen.getAllByRole('columnheader');
    const rows = screen.getAllByRole('row').slice(1);

    for (const row of rows) {
      const cells = within(row).getAllByRole('cell');

      expect(cells.map(widthOf)).toEqual(headers.map(widthOf));
    }
  });

  it('shares the width by weight, and never by what is written in the cell', () => {
    render(
      <SystemTable
        columns={[{ label: 'Person', flex: 2, minWidth: 150 }, { label: 'Tier' }]}
        rows={[{ key: 1, cells: ['A', 'Max'] }]}
        emptyMessage="Nothing here"
      />
    );

    const [person, tier] = screen.getAllByRole('columnheader');

    // A basis of zero is what makes the weight the whole answer.
    expect(getComputedStyle(person!).flexBasis).toBe('0px');
    expect(getComputedStyle(person!).flexGrow).toBe('2');
    expect(getComputedStyle(person!).minWidth).toBe('150px');

    // No weight said: one share, and no floor.
    expect(getComputedStyle(tier!).flexGrow).toBe('1');
  });
});
