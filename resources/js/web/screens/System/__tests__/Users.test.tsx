/**
 * System › Users' container: the transport decisions the screen makes that
 * `UsersView` cannot — which URL a search or a page turn visits, and what
 * body each verb posts.
 *
 * ⚠️ THE DESTRUCTIVE PATH IS TESTED FIRST. Deleting an account is the one
 * press on this screen with no undo.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND. `<x-app-bar>` emits
 * them on a real page; `AppBarPage` portals into them and draws nothing when
 * they are absent, which would make every assertion about the masthead
 * vacuously pass.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Users from '../Users';

const { get, post, visit } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post, visit } }));

/** What the product's flash was told. */
let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  get.mockClear();
  post.mockClear();
  visit.mockClear();
  said = captureFlashes();
});

const COLUMNS = [
  { key: 'name', label: 'Person', sortUrl: '/system/users?sort=name&dir=asc', sort: null },
  { key: 'email', label: 'Address', sortUrl: '/system/users?sort=email&dir=asc', sort: null },
  { key: 'created', label: 'Created', sortUrl: '/system/users?sort=created&dir=desc', sort: null },
  { key: 'last_login', label: 'Last sign-in', sortUrl: '/system/users?sort=last_login&dir=desc', sort: null },
  { key: 'workspaces', label: 'Workspaces', sortUrl: '/system/users?sort=workspaces&dir=desc', sort: null },
  { key: 'tier', label: 'Tier', sortUrl: '/system/users?sort=tier&dir=desc', sort: null },
  { key: 'state', label: 'Access', sortUrl: '/system/users?sort=state&dir=asc', sort: null },
] as const;

const LABELS = {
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

const PERSON = {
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
      body: 'Everything Leaver has made goes.',
      note: 'Work they merely signed stays.',
      typedLabel: 'Type leaver@example.test to confirm',
    },
  },
};

/** The verbs live behind the row's ⋯ — see `RowMenu`. */
function openMenu(id: number): void {
  fireEvent.click(screen.getByTestId(`system-user-menu-${id}-trigger`));
}

function draw(over: Partial<React.ComponentProps<typeof Users>> = {}) {
  return render(
    <Users
      people={[PERSON]}
      columns={COLUMNS.map((column) => ({ ...column }))}
      me={1}
      matched={1}
      matchedChip="1 account"
      search=""
      pager={{ hasPrevious: false, hasNext: false, previousUrl: null, nextUrl: null, showing: 'Showing 1–1 of 1' }}
      labels={LABELS}
      title="Users"
      url="/system/users"
      flash={null}
      {...over}
    />
  );
}

describe('deleting an account', () => {
  it('posts the typed address and the current search to the delete route', () => {
    draw({ search: 'leaver' });

    openMenu(602);
    fireEvent.click(screen.getByTestId('system-user-delete-open-602'));
    fireEvent.change(screen.getByLabelText('Type leaver@example.test to confirm'), {
      target: { value: 'leaver@example.test' },
    });

    const panel = screen.getByTestId('system-user-delete-602');
    fireEvent.click(panel.querySelector('[aria-label="Delete account"]') as HTMLElement);

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/delete',
      { email: 'leaver@example.test', q: 'leaver' },
      { preserveScroll: true }
    );
  });

  it('does not post before the dialog is confirmed', () => {
    draw();

    openMenu(602);
    fireEvent.click(screen.getByTestId('system-user-delete-open-602'));

    expect(post).not.toHaveBeenCalled();
  });
});

describe('suspending', () => {
  it('posts the account s current active state, not its opposite pre-computed', () => {
    draw();

    openMenu(602);
    fireEvent.click(screen.getByText('Suspend'));

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/suspend',
      { suspended: 1, q: '' },
      { preserveScroll: true }
    );
  });

  it('posts suspended: 0 to restore an already-suspended account', () => {
    draw({
      people: [{ ...PERSON, active: false, stateLabel: 'Suspended', verbs: { suspendLabel: 'Let back in', delete: null } }],
    });

    openMenu(602);
    fireEvent.click(screen.getByText('Let back in'));

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/suspend',
      { suspended: 0, q: '' },
      { preserveScroll: true }
    );
  });
});

describe('searching', () => {
  it('visits the address with q set, dropping empty terms', () => {
    draw();

    fireEvent.change(screen.getByPlaceholderText('Name, address, username or id'), { target: { value: 'acme' } });
    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/users?q=acme');
  });

  it('visits the bare address when the search is cleared', () => {
    draw();

    fireEvent.change(screen.getByPlaceholderText('Name, address, username or id'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/users');
  });
});

describe('paging', () => {
  it('visits the pager s own previousUrl/nextUrl, never building one itself', () => {
    draw({
      pager: {
        hasPrevious: true,
        hasNext: true,
        previousUrl: '/system/users?page=1',
        nextUrl: '/system/users?page=3',
        showing: 'Showing 51–100 of 340',
      },
    });

    fireEvent.click(screen.getAllByText('Next')[0]!);
    expect(get).toHaveBeenCalledWith('/system/users?page=3');

    fireEvent.click(screen.getAllByText('Previous')[0]!);
    expect(get).toHaveBeenCalledWith('/system/users?page=1');
  });
});

describe('the ⋯ menu closes on a press somewhere else', () => {
  it('stays open for a press inside the menu itself', () => {
    draw();
    openMenu(602);

    fireEvent.pointerDown(screen.getByTestId('system-user-menu-602'));

    expect(screen.getByTestId('system-user-suspend-602')).toBeTruthy();
  });

  it('closes for a press anywhere else on the page', () => {
    draw();
    openMenu(602);
    expect(screen.getByTestId('system-user-suspend-602')).toBeTruthy();

    fireEvent.pointerDown(screen.getByText('Leaver'));

    expect(screen.queryByTestId('system-user-suspend-602')).toBeNull();
  });

  /**
   * ⚠️ THE ROW'S LINK IS A `Pressable`, WHICH STOPS THE CLICK. A dismissal
   * listening for a bubbling `click` would never hear this press — the menu
   * would hang open over the page the link had just visited. Capture does.
   */
  it('closes even though the press landed on a Pressable that swallows clicks', () => {
    draw();
    openMenu(602);

    fireEvent.pointerDown(screen.getByText('Leaver'));
    fireEvent.click(screen.getByText('Leaver'));

    expect(visit).toHaveBeenCalledWith('/system/users/602');
    expect(screen.queryByTestId('system-user-suspend-602')).toBeNull();
  });

  it('closes on Escape from anywhere, not only from inside the menu', () => {
    draw();
    openMenu(602);

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByTestId('system-user-suspend-602')).toBeNull();
  });

  it('listens for nothing while no menu is open', () => {
    const added = vi.spyOn(document, 'addEventListener');

    draw();

    expect(added.mock.calls.map(([type]) => type)).not.toContain('pointerdown');

    added.mockRestore();
  });

  /** A search, a page turn or a verb redraws the screen — the menu goes with it. */
  it('closes when the server answers with a new list', () => {
    const { rerender } = draw();
    openMenu(602);
    expect(screen.getByTestId('system-user-suspend-602')).toBeTruthy();

    rerender(
      <Users
        people={[{ ...PERSON }]}
        columns={COLUMNS.map((column) => ({ ...column }))}
        me={1}
        matched={1}
        matchedChip="1 account"
        search="leaver"
        pager={{ hasPrevious: false, hasNext: false, previousUrl: null, nextUrl: null, showing: 'Showing 1–1 of 1' }}
        labels={LABELS}
        title="Users"
        url="/system/users?q=leaver"
        flash={null}
      />
    );

    expect(screen.queryByTestId('system-user-suspend-602')).toBeNull();
  });
});

describe('ordering', () => {
  it('visits the heading s own sort URL, never building one itself', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-users-sort-last_login'));

    expect(get).toHaveBeenCalledWith('/system/users?sort=last_login&dir=desc');
  });
});

describe('opening an account', () => {
  it('visits through Inertia rather than assigning window.location', () => {
    draw();
    fireEvent.click(screen.getByText('Leaver'));

    expect(visit).toHaveBeenCalledWith('/system/users/602');
    expect(get).not.toHaveBeenCalled();
  });
});

describe('the masthead', () => {
  it('draws the title and the matched-count chip through the app bar anchors', () => {
    draw();

    expect(screen.getByText('Users')).toBeTruthy();
    expect(screen.getByText('1 account')).toBeTruthy();
  });
});

describe('the flash', () => {
  it('says the message the controller flashed after a redirect', () => {
    draw({ flash: { message: 'They can no longer sign in, anywhere in the product.', type: 'success' } });

    expect(said).toEqual([{ message: 'They can no longer sign in, anywhere in the product.', status: 'success' }]);
  });

  it('says nothing when there is no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});
