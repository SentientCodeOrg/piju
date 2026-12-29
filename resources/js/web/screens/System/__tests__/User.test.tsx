/**
 * System › one account's container: the transport decisions the screen makes
 * that `UserView` cannot — the `return` token, and what each verb posts.
 *
 * ⚠️ THE DESTRUCTIVE PATH IS TESTED FIRST — deleting this account is the one
 * press on this screen with no undo.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, exactly as
 * `Users.test.tsx` does — `AppBarPage` draws nothing when they are absent.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import User from '../User';

const { get, post, visit } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post, visit } }));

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

const LABELS = {
  back: 'All accounts',
  identity: 'Who they are',
  workspaces: 'Workspaces',
  colWorkspace: 'Workspace',
  colRole: 'Role',
  colTier: 'Tier',
  colJoined: 'Joined',
  colState: 'Access',
  teams: 'Teams',
  signin: 'How they get in',
  identities: 'Linked accounts',
  devices: 'Browsers they have signed in from',
  colDevice: 'Browser',
  colWhen: 'When',
  colTrusted: 'Skips the second factor until',
  apps: 'Apps',
  noApps: 'No apps signed in.',
  colApp: 'App',
  colAppDevice: 'Device',
  colVersion: 'Version',
  colLastSeen: 'Last seen',
  invitations: 'Invitations they minted',
  footprint: 'What deleting them would do',
  verbs: 'What can be done here',
  delete: 'Delete account',
  dialogCancel: 'Cancel',
  recovery: 'Recovery',
  recoveryNote: 'Every one of these still asks first.',
};

const PERSON = {
  id: 602,
  name: 'Leaver',
  active: true,
  chips: ['leaver@example.test', 'Allowed'],
  back: '/system/users',
  identity: [{ label: 'Address', value: 'leaver@example.test' }],
  workspaces: [
    {
      id: 11,
      href: '/system/workspaces/11',
      name: 'Alpha Ltd',
      personalChip: null,
      role: 'Member',
      plan: 'Individual',
      joined: '01/02/2026',
      state: { label: 'Active', chip: false },
    },
  ],
  noWorkspaces: 'In no workspace at all.',
  workspacesCapped: null,
  teams: [],
  noTeams: 'On no team.',
  teamsCapped: null,
  signin: { note: 'What they can sign in with.', cards: [{ label: 'Password set', value: 'Yes' }] },
  identities: [],
  identitiesCapped: null,
  devices: [],
  devicesCapped: null,
  apps: [{ app: 'iOS', device: 'Test phone', version: '1.0.0', lastUsed: '30 Sep 2026, 10:00' }],
  invitations: [{ label: 'Minted', value: '2' }],
  footprint: {
    goes: [{ label: 'tenant_users.user_id', value: '2' }],
    goesHint: 'These rows go:',
    none: 'Nothing of theirs is anywhere.',
    stays: [],
    staysHint: 'And these stay:',
  },
  verb: 'open' as const,
  verbHint: null,
  suspendLabel: 'Suspend',
  delete: {
    body: 'Everything Leaver has made goes.',
    note: 'Work they merely signed stays.',
    typedLabel: 'Type leaver@example.test to confirm',
  },
  recovery: {
    verbs: [
      {
        key: 'two-factor',
        label: 'Reset two-factor',
        tone: 'ghost' as const,
        title: 'Reset two-factor for Leaver?',
        body: 'They will be asked to set it up again the next time they sign in.',
        note: null,
        typedLabel: null,
        confirmLabel: 'Reset two-factor',
        danger: false,
      },
      {
        key: 'superadmin-grant',
        label: 'Grant superadmin',
        tone: 'danger' as const,
        title: 'Grant Leaver superadmin?',
        body: 'They will be able to act on every workspace on the platform.',
        note: null,
        typedLabel: 'Type leaver@example.test to confirm',
        confirmLabel: 'Grant superadmin',
        danger: true,
      },
    ],
    blockedHint: null,
  },
};

function draw(over: Partial<React.ComponentProps<typeof User>> = {}) {
  return render(
    <User
      person={PERSON}
      returnToken="person"
      labels={LABELS}
      title="Leaver"
      url="/system/users/602"
      flash={null}
      {...over}
    />
  );
}

describe('deleting the account', () => {
  it('posts the typed address and the return token to the delete route', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-user-delete-open'));
    fireEvent.change(screen.getByLabelText('Type leaver@example.test to confirm'), {
      target: { value: 'leaver@example.test' },
    });

    const panel = screen.getByTestId('system-user-delete');
    fireEvent.click(panel.querySelector('[aria-label="Delete account"]') as HTMLElement);

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/delete',
      { email: 'leaver@example.test', return: 'person' },
      { preserveScroll: true }
    );
  });

  it('does not post before the dialog is confirmed', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-user-delete-open'));

    expect(post).not.toHaveBeenCalled();
  });

  it('sends whatever returnToken the controller passed, not a hard-coded literal', () => {
    draw({ returnToken: 'something-else' });

    fireEvent.click(screen.getByTestId('system-user-delete-open'));
    fireEvent.change(screen.getByLabelText('Type leaver@example.test to confirm'), {
      target: { value: 'leaver@example.test' },
    });

    const panel = screen.getByTestId('system-user-delete');
    fireEvent.click(panel.querySelector('[aria-label="Delete account"]') as HTMLElement);

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/delete',
      { email: 'leaver@example.test', return: 'something-else' },
      { preserveScroll: true }
    );
  });
});

describe('suspending', () => {
  it('posts the account s current active state and the return token', () => {
    draw();

    fireEvent.click(screen.getByText('Suspend'));

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/suspend',
      { suspended: 1, return: 'person' },
      { preserveScroll: true }
    );
  });

  it('posts suspended: 0 for an already-suspended account', () => {
    draw({ person: { ...PERSON, active: false, suspendLabel: 'Let back in' } });

    fireEvent.click(screen.getByText('Let back in'));

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/suspend',
      { suspended: 0, return: 'person' },
      { preserveScroll: true }
    );
  });

  it('is not offered at all against yourself', () => {
    draw({ person: { ...PERSON, verb: 'self', verbHint: 'Not your own account.', suspendLabel: null, delete: null } });

    expect(screen.queryByText('Suspend')).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('recovery', () => {
  it('posts the pressed verb s key, the return token and an empty email to the recovery route', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));

    const panel = screen.getByTestId('system-user-recovery-two-factor');
    fireEvent.click(panel.querySelector('[aria-label="Reset two-factor"]') as HTMLElement);

    // Two-factor carries no `typedLabel`, so the panel drew no typed field —
    // `email` still rides along in the body, empty, the same as `onRecover`
    // gets it from `UserView`.
    expect(post).toHaveBeenCalledWith(
      '/system/users/602/recovery',
      { verb: 'two-factor', email: '', return: 'person' },
      { preserveScroll: true }
    );
  });

  it('sends whatever returnToken the controller passed, not a hard-coded literal', () => {
    draw({ returnToken: 'something-else' });

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));

    const panel = screen.getByTestId('system-user-recovery-two-factor');
    fireEvent.click(panel.querySelector('[aria-label="Reset two-factor"]') as HTMLElement);

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/recovery',
      { verb: 'two-factor', email: '', return: 'something-else' },
      { preserveScroll: true }
    );
  });

  it('does not post before the dialog is confirmed', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));

    expect(post).not.toHaveBeenCalled();
  });

  // ⚠️ THE CONTRACT THIS PASS ADDED: a verb whose panel drew a typed field
  // (today, only `superadmin-grant`) must carry what was typed as `email`,
  // alongside `verb` and `return` — the same shape `onDelete` already posted
  // for account deletion, now extended to the largest privilege escalation
  // in the product.
  it('posts what was typed as email for a verb whose panel drew a typed field', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-user-recovery-open-superadmin-grant'));
    fireEvent.change(screen.getByLabelText('Type leaver@example.test to confirm'), {
      target: { value: 'leaver@example.test' },
    });

    const panel = screen.getByTestId('system-user-recovery-superadmin-grant');
    fireEvent.click(panel.querySelector('[aria-label="Grant superadmin"]') as HTMLElement);

    expect(post).toHaveBeenCalledWith(
      '/system/users/602/recovery',
      { verb: 'superadmin-grant', email: 'leaver@example.test', return: 'person' },
      { preserveScroll: true }
    );
  });
});

describe('navigating away', () => {
  it('visits back through router.visit, not window.location', () => {
    draw();
    fireEvent.click(screen.getByText('All accounts'));

    expect(visit).toHaveBeenCalledWith('/system/users');
    expect(get).not.toHaveBeenCalled();
  });

  it('visits a workspace through router.visit, not window.location', () => {
    draw();
    fireEvent.click(screen.getByText('Alpha Ltd'));

    expect(visit).toHaveBeenCalledWith('/system/workspaces/11');
    expect(get).not.toHaveBeenCalled();
  });
});

describe('the masthead', () => {
  it('draws the account s name and its chips through the app bar anchors', () => {
    draw();

    expect(screen.getByRole('heading', { name: 'Leaver' })).toBeTruthy();
    expect(screen.getAllByText('leaver@example.test').length).toBeGreaterThan(0);
  });
});

describe('the flash', () => {
  it('says the message the controller flashed after a redirect', () => {
    draw({ flash: { message: 'They can sign in again.', type: 'success' } });

    expect(said).toEqual([{ message: 'They can sign in again.', status: 'success' }]);
  });
});
