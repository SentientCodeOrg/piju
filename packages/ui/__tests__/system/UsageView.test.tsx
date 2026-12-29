/**
 * `UsageView`, exercised the way the container actually drives it: props and
 * callbacks in, no transport, no translator, no formatting.
 *
 * ⚠️ THE PRIVACY CONTRACT IS THE SERVICE'S TO PROVE (`TaskUsageReportTest`);
 * this file only proves the view draws what it is handed and nothing it is
 * not — see "the heaviest table" below for the one case that could otherwise
 * silently invent a link.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  UsageView,
  type UsageLabels,
  type UsagePersonRow,
  type UsageViewProps,
} from '../../components/system/UsageView';

const LABELS: UsageLabels = {
  dateline: 'Every space in one workspace, counted — superadmins only',
  workspaceLabel: 'Workspace',
  workspaceSearchPlaceholder: 'Name, address or id',
  workspaceGo: 'Show',
  tierLabel: 'Plan',
  productHeading: 'The whole product',
  productBiggestHeading: 'The 5 busiest workspaces',
  productColWorkspace: 'Workspace',
  productColPeople: 'People',
  productColSpaces: 'Spaces',
  productColTasks: 'Tasks',
  productColFiles: 'Files',
  productColDisk: 'On disk',
  spacesHeading: 'Spaces',
  workHeading: 'Work',
  filesHeading: 'Files',
  heaviestHeading: 'The ten heaviest',
  heaviestNote: 'Named so they can be found, and named only.',
  heaviestEmpty: 'Nothing has been attached to anything yet.',
  heaviestColFile: 'File',
  heaviestColSize: 'Size',
  heaviestColUploader: 'Uploaded by',
  heaviestColWhen: 'Uploaded',
  peopleHeading: 'People',
  membersNote: 'The space columns count private and team spaces.',
  empty: 'Nobody has access yet, and nothing has been made.',
  superadmin: 'superadmin',
};

const PERSON_ROW: UsagePersonRow = {
  key: 7,
  name: 'Alice Admin',
  disc: <span data-testid="disc-7">AA</span>,
  superadmin: false,
  chip: null,
  cells: [
    { value: '3' },
    { value: '2', sub: '1 owned' },
    { value: '0' },
    { value: '2' },
    { value: '5' },
    { value: '4' },
    { value: '1', late: true },
    { value: '3' },
    { value: '0' },
    { value: '0' },
    { value: '2' },
    { value: '1.2 MB' },
    { value: '05/09/2026' },
  ],
};

function defaultProps(): UsageViewProps {
  return {
    workspaceLine: { kindChip: 'Workspace', planChip: 'Plan: Max', members: '3 people in it' },
    listNote: null,
    privacyNote: 'Numbers, plus the names of the ten heaviest files.',
    product: {
      totals: [
        { label: 'Workspaces', value: '12' },
        { label: 'People', value: '40' },
      ],
      biggest: [
        {
          id: 9,
          name: 'Alpha Ltd',
          planChip: 'Max',
          href: '/system/usage?workspace=9&tier=all&q=',
          people: '10',
          spaces: '4',
          tasks: '120',
          files: '8',
          disk: '4.2 MB',
        },
      ],
    },
    spaces: [{ label: 'Spaces', value: '4' }],
    work: [{ label: 'Tasks', value: '120' }],
    files: [{ label: 'Files', value: '8' }],
    heaviest: [
      {
        name: 'Contract with the supplier.pdf',
        size: '1.4 MB',
        who: 'Staff',
        when: '20/08/2026',
        icon: <i data-testid="heaviest-icon-0" />,
      },
    ],
    people: {
      totals: [
        { label: 'Have access', value: '5' },
        { label: 'Have used it', value: '4' },
      ],
      columns: [
        { key: 'name', label: 'Person', sortUrl: '/system/usage?sort=name&dir=asc', sort: null },
        { key: 'spaces_created', label: 'Created', sortUrl: '/system/usage?sort=spaces_created&dir=desc', sort: null, align: 'right' },
        { key: 'tasks_assigned_open', label: 'Assigned, open', sortUrl: '/system/usage?sort=tasks_assigned_open&dir=asc', sort: 'asc', align: 'right' },
      ],
      rows: [PERSON_ROW],
    },
    labels: LABELS,
    productIcon: <i data-testid="icon-product" />,
    spacesIcon: <i data-testid="icon-spaces" />,
    workIcon: <i data-testid="icon-work" />,
    filesIcon: <i data-testid="icon-files" />,
    heaviestIcon: <i data-testid="icon-heaviest" />,
    peopleIcon: <i data-testid="icon-people" />,
    privacyIcon: <i data-testid="icon-privacy" />,
    onOpenWorkspace: vi.fn(),
    onSort: vi.fn(),
  };
}

function draw(over: Partial<UsageViewProps> = {}) {
  return render(<UsageView {...defaultProps()} {...over} />);
}

describe('the product section', () => {
  it('draws a stat card per total and the busiest-workspaces row', () => {
    draw();

    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('Workspaces')).toBeTruthy();
    expect(screen.getByText('Alpha Ltd')).toBeTruthy();
  });

  it('reaches onOpenWorkspace with the row href, never navigating itself', () => {
    const onOpenWorkspace = vi.fn();

    draw({ onOpenWorkspace });
    fireEvent.click(screen.getByText('Alpha Ltd'));

    expect(onOpenWorkspace).toHaveBeenCalledWith('/system/usage?workspace=9&tier=all&q=');
  });
});

describe('the picker slot', () => {
  it('draws nothing extra when no picker is given', () => {
    draw();

    expect(screen.queryByTestId('usage-picker')).toBeNull();
  });

  it('renders the picker node between the busiest-workspaces table and the workspace line, exactly where the Blade form sat', () => {
    draw({ picker: <div data-testid="usage-picker">Picker</div> });

    const biggestTable = screen.getByTestId('system-usage-product-biggest');
    const picker = screen.getByTestId('usage-picker');
    const tierLine = screen.getByTestId('system-usage-tier-line');

    // eslint-disable-next-line no-bitwise
    expect(biggestTable.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // eslint-disable-next-line no-bitwise
    expect(picker.compareDocumentPosition(tierLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('the workspace line', () => {
  it('draws the two chips and the members detail when not null', () => {
    draw();

    // Scoped: "Workspace" is also the busiest-workspaces table's column header.
    const line = within(screen.getByTestId('system-usage-tier-line'));

    expect(line.getByText('Workspace')).toBeTruthy();
    expect(line.getByText('Plan: Max')).toBeTruthy();
    expect(line.getByText('3 people in it')).toBeTruthy();
  });

  it('draws nothing at all when the report has no workspace chosen', () => {
    draw({ workspaceLine: null });

    expect(screen.queryByText('3 people in it')).toBeNull();
  });
});

describe('the list note', () => {
  it('is not drawn when there is nothing to say', () => {
    draw({ listNote: null });

    expect(screen.queryByText(/Showing the first/)).toBeNull();
  });

  it('is drawn as a hint when the picker is capped', () => {
    draw({ listNote: 'Showing the first 50 of 62.' });

    expect(screen.getByText('Showing the first 50 of 62.')).toBeTruthy();
  });
});

describe('the privacy notice', () => {
  it('always draws the note and its icon', () => {
    draw();

    expect(screen.getByText('Numbers, plus the names of the ten heaviest files.')).toBeTruthy();
    expect(screen.getByTestId('icon-privacy')).toBeTruthy();
  });
});

describe('the heaviest files table', () => {
  it('draws the name beside its icon, never as a link', () => {
    draw();

    expect(screen.getByText('Contract with the supplier.pdf')).toBeTruthy();
    expect(screen.getByTestId('heaviest-icon-0')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Contract with the supplier.pdf' })).toBeNull();
  });

  it('draws the empty message when nothing has been attached', () => {
    draw({ heaviest: [] });

    expect(screen.getByText('Nothing has been attached to anything yet.')).toBeTruthy();
  });
});

describe('the people table', () => {
  it('draws the disc, the name and the numeric cells in column order', () => {
    draw();

    expect(screen.getByTestId('disc-7')).toBeTruthy();
    expect(screen.getByText('Alice Admin')).toBeTruthy();
    expect(screen.getByText('1 owned')).toBeTruthy();
  });

  it('shows the superadmin and state chips only when the row carries them', () => {
    draw({
      people: {
        totals: defaultProps().people.totals,
        columns: defaultProps().people.columns,
        rows: [{ ...PERSON_ROW, superadmin: true, chip: 'deactivated' }],
      },
    });

    expect(screen.getByText('superadmin')).toBeTruthy();
    expect(screen.getByText('deactivated')).toBeTruthy();
  });

  it('reaches onSort with the column\'s own sortUrl, never building one itself', () => {
    const onSort = vi.fn();

    draw({ onSort });
    fireEvent.click(screen.getByTestId('system-usage-sort-tasks_assigned_open'));

    expect(onSort).toHaveBeenCalledWith('/system/usage?sort=tasks_assigned_open&dir=asc');
  });

  it('draws the empty state when nobody has access and nothing has been made', () => {
    draw({ people: { totals: defaultProps().people.totals, columns: defaultProps().people.columns, rows: [] } });

    expect(screen.getByText('Nobody has access yet, and nothing has been made.')).toBeTruthy();
  });
});
