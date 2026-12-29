/**
 * System › Users' body, exercised the way the container actually drives it:
 * props and callbacks in, no transport, no translator.
 *
 * ⚠️ THE DESTRUCTIVE PATH IS TESTED FIRST — see the file's own ordering. A
 * superadmin who presses "Delete account" is the one press on this screen
 * that cannot be undone, so what happens between that press and the request
 * this component asks its container to make matters more than anything else
 * here.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { UsersView, type UsersViewColumn, type UsersViewPerson, type UsersViewProps } from '../../components/system/UsersView';

const COLUMNS: UsersViewColumn[] = [
  { key: 'name', label: 'Person', sortUrl: '/system/users?sort=name&dir=asc', sort: null },
  { key: 'email', label: 'Address', sortUrl: '/system/users?sort=email&dir=asc', sort: null },
  { key: 'created', label: 'Created', sortUrl: '/system/users?sort=created&dir=desc', sort: null },
  { key: 'last_login', label: 'Last sign-in', sortUrl: '/system/users?sort=last_login&dir=desc', sort: null },
  { key: 'workspaces', label: 'Workspaces', sortUrl: '/system/users?sort=workspaces&dir=desc', sort: null },
  { key: 'tier', label: 'Tier', sortUrl: '/system/users?sort=tier&dir=desc', sort: null },
  { key: 'state', label: 'Access', sortUrl: '/system/users?sort=state&dir=asc', sort: null },
];

const LABELS: UsersViewProps['labels'] = {
  searchLabel: 'Name, address, username or id',
  searchPlaceholder: 'Name, address, username or id',
  go: 'Show',
  delete: 'Delete account',
  rowMenu: 'More actions',
  dialogCancel: 'Cancel',
  none: 'None',
  you: 'You',
  superadmin: 'superadmin',
  pagerPrevious: 'Previous',
  pagerNext: 'Next',
  emptyTable: 'No account matches that.',
};

function person(over: Partial<UsersViewPerson> = {}): UsersViewPerson {
  return {
    id: 602,
    href: '/system/users/602',
    name: 'Leaver',
    superadmin: false,
    isMe: false,
    email: 'leaver@example.test',
    created: '01/02/2026',
    lastLogin: 'Never',
    workspaces: '2',
    tier: { label: 'Individual', chip: true },
    active: true,
    stateLabel: 'Allowed',
    verbs: {
      suspendLabel: 'Suspend',
      delete: {
        body: 'Everything Leaver has made goes, in every workspace they are in.',
        note: 'Work they merely signed stays, with their name taken off it.',
        typedLabel: 'Type leaver@example.test to confirm',
      },
    },
    ...over,
  };
}

/**
 * ⚠️ THE MENU'S OPEN ROW IS THE CONTAINER'S STATE — see `UsersView`'s own
 * docblock — so these tests hold it the way `screens/System/Users.tsx` does.
 * Everything else about the screen is exercised through plain props.
 */
function Harness(props: Omit<UsersViewProps, 'openMenuId' | 'onOpenMenu' | 'onCloseMenu'>): React.ReactElement {
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  return (
    <UsersView
      {...props}
      openMenuId={openMenuId}
      onOpenMenu={setOpenMenuId}
      onCloseMenu={() => setOpenMenuId(null)}
    />
  );
}

function defaultProps(
  over: Partial<Omit<UsersViewProps, 'openMenuId' | 'onOpenMenu' | 'onCloseMenu'>> = {}
): Omit<UsersViewProps, 'openMenuId' | 'onOpenMenu' | 'onCloseMenu'> {
  return {
    people: [person()],
    columns: COLUMNS,
    search: '',
    pager: { showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false },
    labels: LABELS,
    onSearch: vi.fn(),
    onPreviousPage: vi.fn(),
    onNextPage: vi.fn(),
    onOpenPerson: vi.fn(),
    onSort: vi.fn(),
    onSuspend: vi.fn(),
    onDelete: vi.fn(),
    ...over,
  };
}

/** The verbs live behind the row's ⋯ — see `RowMenu`. */
function openMenu(id: number): void {
  fireEvent.click(screen.getByTestId(`system-user-menu-${id}-trigger`));
}

describe('deleting an account', () => {
  it('asks first, and does not call onDelete before the reader agrees', () => {
    const onDelete = vi.fn();

    render(<Harness {...defaultProps({ onDelete })} />);

    openMenu(602);
    fireEvent.click(screen.getByTestId('system-user-delete-open-602'));

    // The dialog is open, asking for the typed address — nothing sent yet.
    expect(screen.getByText('Type leaver@example.test to confirm')).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('sends the typed address, not the row it was opened from', () => {
    const onDelete = vi.fn();

    render(<Harness {...defaultProps({ onDelete })} />);

    openMenu(602);
    fireEvent.click(screen.getByTestId('system-user-delete-open-602'));
    fireEvent.change(screen.getByLabelText('Type leaver@example.test to confirm'), {
      target: { value: 'wrong@example.test' },
    });

    // ⚠️ SCOPED TO THE PANEL'S OWN BUTTON. The panel's title and the row's own
    // "Delete account" button both carry the identical text.
    const panel = screen.getByTestId('system-user-delete-602');
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete account' }));

    expect(onDelete).toHaveBeenCalledWith(602, 'wrong@example.test');
  });

  it('closes the panel once a decision is made', () => {
    render(<Harness {...defaultProps()} />);

    openMenu(602);
    fireEvent.click(screen.getByTestId('system-user-delete-open-602'));
    expect(screen.getByText('Type leaver@example.test to confirm')).toBeTruthy();

    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.queryByText('Type leaver@example.test to confirm')).toBeNull();
  });

  it('only one row s dialog is open at a time', () => {
    render(
      <Harness
        {...defaultProps({
          people: [
            person(),
            person({
              id: 603,
              href: '/system/users/603',
              name: 'Boss',
              email: 'boss@example.test',
              verbs: {
                suspendLabel: 'Suspend',
                delete: {
                  body: 'Everything Boss has made goes.',
                  note: 'Work they merely signed stays.',
                  typedLabel: 'Type boss@example.test to confirm',
                },
              },
            }),
          ],
        })}
      />
    );

    openMenu(602);
    fireEvent.click(screen.getByTestId('system-user-delete-open-602'));
    expect(screen.getByText('Type leaver@example.test to confirm')).toBeTruthy();

    openMenu(603);
    fireEvent.click(screen.getByTestId('system-user-delete-open-603'));
    expect(screen.queryByText('Type leaver@example.test to confirm')).toBeNull();
    expect(screen.getByText('Type boss@example.test to confirm')).toBeTruthy();
  });
});

describe('neither verb is offered against yourself', () => {
  it('draws no suspend link and no delete button on your own row', () => {
    render(<Harness {...defaultProps({ people: [person({ isMe: true, verbs: null })] })} />);

    // No ⋯ at all, so there is nothing to open.
    expect(screen.queryByTestId('system-user-menu-602-trigger')).toBeNull();
    expect(screen.queryByText('Suspend')).toBeNull();
    expect(screen.queryByTestId('system-user-delete-open-602')).toBeNull();
    expect(screen.getByText('You')).toBeTruthy();
  });
});

describe('suspend vs restore', () => {
  it('offers Suspend on an active account', () => {
    render(<Harness {...defaultProps({ people: [person({ active: true })] })} />);

    openMenu(602);

    expect(screen.getByText('Suspend')).toBeTruthy();
  });

  it('offers the restore label on a suspended account', () => {
    render(
      <Harness
        {...defaultProps({
          people: [person({ active: false, stateLabel: 'Suspended', verbs: { suspendLabel: 'Let back in', delete: null } })],
        })}
      />
    );

    openMenu(602);

    expect(screen.getByText('Let back in')).toBeTruthy();
    expect(screen.queryByText('Suspend')).toBeNull();
  });

  it('calls onSuspend with the row s id, not its current state', () => {
    const onSuspend = vi.fn();

    render(<Harness {...defaultProps({ onSuspend })} />);
    openMenu(602);
    fireEvent.click(screen.getByText('Suspend'));

    expect(onSuspend).toHaveBeenCalledWith(602);
  });
});

describe('the search bar', () => {
  it('calls onSearch with the typed term', () => {
    const onSearch = vi.fn();

    render(<Harness {...defaultProps({ onSearch })} />);

    fireEvent.change(screen.getByPlaceholderText('Name, address, username or id'), { target: { value: 'acme' } });
    fireEvent.click(screen.getByText('Show'));

    expect(onSearch).toHaveBeenCalledWith('acme');
  });
});

describe('paging', () => {
  it('calls onNextPage and onPreviousPage, never touching the URL itself', () => {
    const onNextPage = vi.fn();
    const onPreviousPage = vi.fn();

    render(
      <Harness
        {...defaultProps({
          pager: { showing: 'Showing 1–50 of 60', hasPrevious: true, hasNext: true },
          onNextPage,
          onPreviousPage,
        })}
      />
    );

    const pagers = screen.getAllByText('Next');

    fireEvent.click(pagers[0]!);
    expect(onNextPage).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByText('Previous')[0]!);
    expect(onPreviousPage).toHaveBeenCalledTimes(1);
  });

  it('draws the pager above and below the table', () => {
    render(
      <Harness
        {...defaultProps({
          pager: { showing: 'Showing 1–50 of 60', hasPrevious: true, hasNext: true },
        })}
      />
    );

    expect(screen.getByTestId('system-users-pager')).toBeTruthy();
    expect(screen.getByTestId('system-users-pager-foot')).toBeTruthy();
  });
});

describe('opening an account', () => {
  it('calls onOpenPerson with the row s own href, not a router visit', () => {
    const onOpenPerson = vi.fn();

    render(<Harness {...defaultProps({ onOpenPerson })} />);
    fireEvent.click(screen.getByText('Leaver'));

    expect(onOpenPerson).toHaveBeenCalledWith('/system/users/602');
  });
});

describe('the table', () => {
  it('shows the superadmin chip only when the row carries it', () => {
    render(<Harness {...defaultProps({ people: [person({ superadmin: true })] })} />);

    expect(screen.getByText('superadmin')).toBeTruthy();
  });

  it('prints the empty message when there are no accounts', () => {
    render(<Harness {...defaultProps({ people: [] })} />);

    expect(screen.getByText('No account matches that.')).toBeTruthy();
  });

  it('scopes a row by its own testID', () => {
    render(
      <Harness
        {...defaultProps({
          people: [person(), person({ id: 603, href: '/system/users/603', name: 'Boss', email: 'boss@example.test' })],
        })}
      />
    );

    expect(within(screen.getByTestId('system-user-row-603')).getByText('Boss')).toBeTruthy();
  });
});

describe('the ⋯ menu', () => {
  it('draws no verb at all until the menu is opened', () => {
    render(<Harness {...defaultProps()} />);

    expect(screen.queryByText('Suspend')).toBeNull();
    expect(screen.queryByText('Delete account')).toBeNull();

    openMenu(602);

    expect(screen.getByText('Suspend')).toBeTruthy();
    expect(screen.getByText('Delete account')).toBeTruthy();
  });

  it('keeps one menu open at a time, whichever row was pressed last', () => {
    render(
      <Harness
        {...defaultProps({
          people: [person(), person({ id: 603, href: '/system/users/603', name: 'Boss', email: 'boss@example.test' })],
        })}
      />
    );

    openMenu(602);
    expect(screen.getByTestId('system-user-suspend-602')).toBeTruthy();

    openMenu(603);
    expect(screen.queryByTestId('system-user-suspend-602')).toBeNull();
    expect(screen.getByTestId('system-user-suspend-603')).toBeTruthy();
  });

  it('closes when the verb is pressed, so the panel it opens is not under it', () => {
    render(<Harness {...defaultProps()} />);

    openMenu(602);
    fireEvent.click(screen.getByTestId('system-user-delete-open-602'));

    expect(screen.queryByTestId('system-user-suspend-602')).toBeNull();
    expect(screen.getByText('Type leaver@example.test to confirm')).toBeTruthy();
  });

  it('closes on the second press of the ⋯ itself', () => {
    render(<Harness {...defaultProps()} />);

    openMenu(602);
    expect(screen.getByTestId('system-user-suspend-602')).toBeTruthy();

    openMenu(602);
    expect(screen.queryByTestId('system-user-suspend-602')).toBeNull();
  });
});

describe('ordering the table', () => {
  it('makes every heading a press, and asks for the controller s own URL', () => {
    const onSort = vi.fn();

    render(<Harness {...defaultProps({ onSort })} />);

    fireEvent.click(screen.getByTestId('system-users-sort-created'));

    expect(onSort).toHaveBeenCalledWith('/system/users?sort=created&dir=desc');
  });

  it('draws the indicator on the column in force and on no other', () => {
    render(
      <Harness
        {...defaultProps({
          columns: COLUMNS.map((column) =>
            column.key === 'email' ? { ...column, sort: 'desc' as const } : column
          ),
        })}
      />
    );

    expect(within(screen.getByTestId('system-users-sort-email')).getByText('▼')).toBeTruthy();
    expect(within(screen.getByTestId('system-users-sort-name')).getByText('⇅')).toBeTruthy();
  });
});
