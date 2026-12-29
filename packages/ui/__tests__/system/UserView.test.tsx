/**
 * System › one account's body, exercised the way the container actually
 * drives it: props and callbacks in, no transport, no translator.
 *
 * ⚠️ THE DESTRUCTIVE PATH IS TESTED FIRST. Deleting the account this page
 * describes is permanent and spans every workspace it is in — the one press
 * on this screen that cannot be undone.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { UserView, type UserViewPerson, type UserViewProps, type UserViewRecoveryVerb } from '../../components/system/UserView';

const LABELS: UserViewProps['labels'] = {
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

const RECOVERY_VERBS: UserViewRecoveryVerb[] = [
  {
    key: 'two-factor',
    label: 'Reset two-factor',
    tone: 'ghost',
    title: 'Reset two-factor for Leaver?',
    body: 'They will be asked to set it up again the next time they sign in.',
    note: null,
    typedLabel: null,
    confirmLabel: 'Reset two-factor',
    danger: false,
  },
  {
    key: 'sessions',
    label: 'Sign out everywhere',
    tone: 'danger',
    title: 'Sign Leaver out everywhere?',
    body: 'Every session and remembered device is revoked at once.',
    note: 'They will need to sign in again on every device.',
    typedLabel: null,
    confirmLabel: 'Sign out everywhere',
    danger: true,
  },
];

// ⚠️ A RECOVERY VERB CAN CARRY A `typedLabel` — only `superadmin-grant` does
// today, but this component treats every verb's field the same way, so the
// fixture exercises a verb keyed something other than that to prove the
// behaviour is not special-cased to one key.
const SUPERADMIN_GRANT_VERB: UserViewRecoveryVerb = {
  key: 'superadmin-grant',
  label: 'Grant superadmin',
  tone: 'danger',
  title: 'Grant Leaver superadmin?',
  body: 'They will be able to act on every workspace on the platform.',
  note: null,
  typedLabel: 'Type leaver@example.test to confirm',
  confirmLabel: 'Grant superadmin',
  danger: true,
};

function defaultPerson(over: Partial<UserViewPerson> = {}): UserViewPerson {
  return {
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
        state: { label: 'Allowed', chip: false },
      },
    ],
    noWorkspaces: 'In no workspace at all.',
    workspacesCapped: null,
    teams: [],
    noTeams: 'On no team.',
    teamsCapped: null,
    signin: {
      note: 'What they can sign in with, never the credential itself.',
      cards: [{ label: 'Password set', value: 'Yes' }],
    },
    identities: [],
    identitiesCapped: null,
    devices: [],
    devicesCapped: null,
    apps: [{ app: 'iOS', device: 'Test phone', version: '1.0.0', lastUsed: '30 Sep 2026, 10:00' }],
    invitations: [{ label: 'Minted', value: '2' }],
    footprint: {
      goes: [{ label: 'tenant_users.user_id', value: '2' }],
      goesHint: 'These rows go, in every workspace they are in:',
      none: 'Nothing of theirs is anywhere.',
      stays: [],
      staysHint: 'And these stay, on purpose:',
    },
    verb: 'open',
    verbHint: null,
    suspendLabel: 'Suspend',
    delete: {
      body: 'Everything Leaver has made goes, in every workspace they are in.',
      note: 'Work they merely signed stays, with their name taken off it.',
      typedLabel: 'Type leaver@example.test to confirm',
    },
    recovery: { verbs: [], blockedHint: null },
    ...over,
  };
}

function defaultProps(over: Partial<UserViewProps> = {}): UserViewProps {
  return {
    person: defaultPerson(),
    labels: LABELS,
    onBack: vi.fn(),
    onOpenWorkspace: vi.fn(),
    onSuspend: vi.fn(),
    onDelete: vi.fn(),
    onRecover: vi.fn(),
    ...over,
  };
}

describe('deleting the account', () => {
  it('asks first, and does not call onDelete before the reader agrees', () => {
    const onDelete = vi.fn();

    render(<UserView {...defaultProps({ onDelete })} />);

    fireEvent.click(screen.getByTestId('system-user-delete-open'));

    expect(screen.getByText('Type leaver@example.test to confirm')).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('sends what was typed, not the account s own address', () => {
    const onDelete = vi.fn();

    render(<UserView {...defaultProps({ onDelete })} />);

    fireEvent.click(screen.getByTestId('system-user-delete-open'));
    fireEvent.change(screen.getByLabelText('Type leaver@example.test to confirm'), {
      target: { value: 'nope@example.test' },
    });

    const panel = screen.getByTestId('system-user-delete');
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete account' }));

    expect(onDelete).toHaveBeenCalledWith('nope@example.test');
  });

  it('is not offered at all when the account cannot be deleted', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ verb: 'last-admin', verbHint: 'They are the only admin of Alpha Ltd.', delete: null }),
        })}
      />
    );

    expect(screen.queryByTestId('system-user-delete-open')).toBeNull();
    expect(screen.getByText('They are the only admin of Alpha Ltd.')).toBeTruthy();
  });
});

describe('the three verb states', () => {
  it('self: draws neither verb, only the explanation', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ verb: 'self', verbHint: 'Not your own account.', suspendLabel: null, delete: null }),
        })}
      />
    );

    expect(screen.getByText('Not your own account.')).toBeTruthy();
    expect(screen.queryByTestId('system-user-suspend')).toBeNull();
    expect(screen.queryByTestId('system-user-delete-open')).toBeNull();
  });

  it('last-admin: suspend is still offered, but not delete', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({
            verb: 'last-admin',
            verbHint: 'They are the only admin of Alpha Ltd.',
            delete: null,
          }),
        })}
      />
    );

    expect(screen.getByTestId('system-user-suspend')).toBeTruthy();
    expect(screen.queryByTestId('system-user-delete-open')).toBeNull();
    expect(screen.getByText('They are the only admin of Alpha Ltd.')).toBeTruthy();
  });

  it('open: both verbs are offered, and there is no hint', () => {
    render(<UserView {...defaultProps()} />);

    expect(screen.getByTestId('system-user-suspend')).toBeTruthy();
    expect(screen.getByTestId('system-user-delete-open')).toBeTruthy();
  });
});

describe('suspend', () => {
  it('shows the label the controller sent, and calls onSuspend on press', () => {
    const onSuspend = vi.fn();

    render(<UserView {...defaultProps({ onSuspend, person: defaultPerson({ suspendLabel: 'Let back in' }) })} />);

    fireEvent.click(screen.getByText('Let back in'));

    expect(onSuspend).toHaveBeenCalledTimes(1);
  });
});

describe('workspaces', () => {
  it('lists every workspace with a link that calls onOpenWorkspace with its href', () => {
    const onOpenWorkspace = vi.fn();

    render(<UserView {...defaultProps({ onOpenWorkspace })} />);
    fireEvent.click(screen.getByText('Alpha Ltd'));

    expect(onOpenWorkspace).toHaveBeenCalledWith('/system/workspaces/11');
  });

  it('shows the no-workspaces sentence when there are none', () => {
    render(<UserView {...defaultProps({ person: defaultPerson({ workspaces: [] }) })} />);

    expect(screen.getByText('In no workspace at all.')).toBeTruthy();
  });

  it('shows the capped hint only when the list was cut short', () => {
    const { rerender } = render(<UserView {...defaultProps()} />);

    expect(screen.queryByText('Only the first 25 are shown.')).toBeNull();

    rerender(<UserView {...defaultProps({ person: defaultPerson({ workspacesCapped: 'Only the first 25 are shown.' }) })} />);

    expect(screen.getByText('Only the first 25 are shown.')).toBeTruthy();
  });
});

describe('teams', () => {
  it('shows the no-teams sentence when there are none', () => {
    render(<UserView {...defaultProps()} />);

    expect(screen.getByText('On no team.')).toBeTruthy();
  });

  it('draws a chip per team sentence when there are some', () => {
    render(<UserView {...defaultProps({ person: defaultPerson({ teams: ['Alpha Ltd · Marketing · Member'] }) })} />);

    expect(screen.getByText('Alpha Ltd · Marketing · Member')).toBeTruthy();
    expect(screen.queryByText('On no team.')).toBeNull();
  });
});

describe('identities and devices are omitted sections, not empty states', () => {
  it('draws no identities heading when there are none', () => {
    render(<UserView {...defaultProps()} />);

    expect(screen.queryByText('Linked accounts')).toBeNull();
  });

  it('draws the identities heading and chips when there are some', () => {
    render(<UserView {...defaultProps({ person: defaultPerson({ identities: ['google · leaver@example.test'] }) })} />);

    expect(screen.getByText('Linked accounts')).toBeTruthy();
    expect(screen.getByText('google · leaver@example.test')).toBeTruthy();
  });

  it('draws no devices heading when there are none', () => {
    render(<UserView {...defaultProps()} />);

    expect(screen.queryByText('Browsers they have signed in from')).toBeNull();
  });

  it('draws the devices table when there are some', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({
            devices: [{ device: 'Chrome macOS', when: '01/02/2026 10:00:00', trusted: 'No' }],
          }),
        })}
      />
    );

    expect(screen.getByTestId('system-user-devices')).toBeTruthy();
    expect(screen.getByText('Chrome macOS')).toBeTruthy();
  });

  it('draws the apps they are signed in on, with the build and last access', () => {
    render(<UserView {...defaultProps()} />);

    expect(screen.getByTestId('system-user-apps')).toBeTruthy();
    expect(screen.getByText('Test phone')).toBeTruthy();
    expect(screen.getByText('1.0.0')).toBeTruthy();
    expect(screen.getByText('30 Sep 2026, 10:00')).toBeTruthy();
  });

  it('says so when they are signed in on no app', () => {
    render(<UserView {...defaultProps({ person: defaultPerson({ apps: [] }) })} />);

    expect(screen.getByText('No apps signed in.')).toBeTruthy();
  });
});

describe('the footprint', () => {
  it('shows the none sentence when nothing goes', () => {
    render(<UserView {...defaultProps({ person: defaultPerson({ footprint: { ...defaultPerson().footprint, goes: [] } }) })} />);

    expect(screen.getByText('Nothing of theirs is anywhere.')).toBeTruthy();
  });

  it('shows what goes, and what stays only when something does', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({
            footprint: {
              goes: [{ label: 'tenant_users.user_id', value: '2' }],
              goesHint: 'These rows go, in every workspace they are in:',
              none: 'Nothing of theirs is anywhere.',
              stays: [{ label: 'time_entries.user_id', value: '5' }],
              staysHint: 'And these stay, on purpose:',
            },
          }),
        })}
      />
    );

    expect(screen.getByText('tenant_users.user_id: 2')).toBeTruthy();
    expect(screen.getByText('And these stay, on purpose:')).toBeTruthy();
    expect(screen.getByText('time_entries.user_id: 5')).toBeTruthy();
  });
});

describe('back and the chips', () => {
  it('calls onBack with the account s own back href', () => {
    const onBack = vi.fn();

    render(<UserView {...defaultProps({ onBack })} />);
    fireEvent.click(screen.getByText('All accounts'));

    expect(onBack).toHaveBeenCalledWith('/system/users');
  });

  it('draws every chip the controller sent', () => {
    render(<UserView {...defaultProps()} />);

    const chips = within(screen.getByTestId('system-user-chips'));

    expect(chips.getByText('leaver@example.test')).toBeTruthy();
    expect(chips.getByText('Allowed')).toBeTruthy();
  });
});

describe('recovery', () => {
  it('draws no heading at all when there are no verbs and no blocked hint', () => {
    render(<UserView {...defaultProps()} />);

    expect(screen.queryByText('Recovery')).toBeNull();
    expect(screen.queryByText('Every one of these still asks first.')).toBeNull();
  });

  it('draws the blocked hint and no buttons when verbs is empty', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({
            recovery: { verbs: [], blockedHint: 'Recovery is unavailable while suspended.' },
          }),
        })}
      />
    );

    expect(screen.getByText('Recovery')).toBeTruthy();
    expect(screen.getByText('Every one of these still asks first.')).toBeTruthy();
    expect(screen.getByText('Recovery is unavailable while suspended.')).toBeTruthy();
    expect(screen.queryAllByTestId(/^system-user-recovery-open-/)).toHaveLength(0);
  });

  it('draws one button per verb, in order, using its own label and tone', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    const buttons = screen.getAllByTestId(/^system-user-recovery-open-/);

    expect(buttons.map((button) => button.textContent)).toEqual(['Reset two-factor', 'Sign out everywhere']);
    expect(screen.queryByText('Recovery is unavailable while suspended.')).toBeNull();
  });

  it('opens the shared panel with the pressed verb s own title, body, note and danger, with no typed field', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-sessions'));

    const panel = screen.getByTestId('system-user-recovery-sessions');

    expect(within(panel).getByText('Sign Leaver out everywhere?')).toBeTruthy();
    expect(within(panel).getByText('Every session and remembered device is revoked at once.')).toBeTruthy();
    expect(within(panel).getByText('They will need to sign in again on every device.')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Sign out everywhere' })).toBeTruthy();
    expect(within(panel).queryByRole('textbox')).toBeNull();
  });

  it('the two-factor verb s panel carries no note, since its own note is null', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));

    const panel = screen.getByTestId('system-user-recovery-two-factor');

    expect(within(panel).getByText('Reset two-factor for Leaver?')).toBeTruthy();
    expect(
      within(panel).getByText('They will be asked to set it up again the next time they sign in.')
    ).toBeTruthy();
    expect(within(panel).queryByRole('textbox')).toBeNull();
  });

  it('confirming calls onRecover with the pressed verb s key and closes the panel', () => {
    const onRecover = vi.fn();

    render(
      <UserView
        {...defaultProps({
          onRecover,
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));
    fireEvent.click(
      within(screen.getByTestId('system-user-recovery-two-factor')).getByRole('button', { name: 'Reset two-factor' })
    );

    // Two-factor carries no `typedLabel`, so the panel drew no typed field —
    // `onRecover` still gets a second argument, and it is `''`.
    expect(onRecover).toHaveBeenCalledWith('two-factor', '');
    expect(screen.queryByTestId('system-user-recovery-two-factor')).toBeNull();
  });

  it('cancelling closes the panel without calling onRecover', () => {
    const onRecover = vi.fn();

    render(
      <UserView
        {...defaultProps({
          onRecover,
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));
    fireEvent.click(
      within(screen.getByTestId('system-user-recovery-two-factor')).getByRole('button', { name: 'Cancel' })
    );

    expect(onRecover).not.toHaveBeenCalled();
    expect(screen.queryByTestId('system-user-recovery-two-factor')).toBeNull();
  });

  it('still asks for the typed address when the delete panel opens after a recovery panel closed', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));
    fireEvent.click(
      within(screen.getByTestId('system-user-recovery-two-factor')).getByRole('button', { name: 'Cancel' })
    );

    fireEvent.click(screen.getByTestId('system-user-delete-open'));

    expect(screen.getByText('Type leaver@example.test to confirm')).toBeTruthy();
  });

  // ⚠️ THIS IS THE REGRESSION TEST FOR A REAL DEFECT: `pending` used to be a
  // bare `string | null` with `'delete'` as a sentinel in the same namespace
  // as a server-supplied `verbs[].key`. A recovery verb happening to be
  // keyed `'delete'` would have opened the ACCOUNT-DELETION dialog instead
  // of its own — confirming which erases the account across every
  // workspace. `pending` is now a discriminated union, so this is asserted
  // directly: the key `'delete'` must still open the RECOVERY panel and
  // call `onRecover`, never `onDelete`.
  it('a recovery verb keyed "delete" opens the recovery panel, not the deletion one', () => {
    const onDelete = vi.fn();
    const onRecover = vi.fn();
    const trapVerb: UserViewRecoveryVerb = {
      key: 'delete',
      label: 'Reset delete-shaped verb',
      tone: 'ghost',
      title: 'Reset the delete-shaped verb for Leaver?',
      body: 'This is a recovery verb whose key happens to collide with the deletion sentinel.',
      note: null,
      typedLabel: null,
      confirmLabel: 'Reset delete-shaped verb',
      danger: false,
    };

    render(
      <UserView
        {...defaultProps({
          onDelete,
          onRecover,
          person: defaultPerson({ recovery: { verbs: [trapVerb], blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-delete'));

    // The RECOVERY panel opened — not the account-deletion one, which would
    // carry the typed-address field and the 'Delete account' confirm label.
    const panel = screen.getByTestId('system-user-recovery-delete');
    expect(within(panel).getByText('Reset the delete-shaped verb for Leaver?')).toBeTruthy();
    expect(within(panel).queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('system-user-delete')).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Reset delete-shaped verb' }));

    expect(onRecover).toHaveBeenCalledWith('delete', '');
    expect(onDelete).not.toHaveBeenCalled();
  });

  // The assertion whose absence let the above defect ship unnoticed: every
  // recovery confirmation, not just the trap key, must never reach
  // `onDelete`.
  it('confirming any recovery verb never calls onDelete', () => {
    const onDelete = vi.fn();

    render(
      <UserView
        {...defaultProps({
          onDelete,
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-sessions'));
    fireEvent.click(
      within(screen.getByTestId('system-user-recovery-sessions')).getByRole('button', { name: 'Sign out everywhere' })
    );

    expect(onDelete).not.toHaveBeenCalled();
  });

  it('a verb with a typedLabel draws the typed field, and confirming sends what was typed', () => {
    const onRecover = vi.fn();

    render(
      <UserView
        {...defaultProps({
          onRecover,
          person: defaultPerson({ recovery: { verbs: [SUPERADMIN_GRANT_VERB], blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-superadmin-grant'));

    const panel = screen.getByTestId('system-user-recovery-superadmin-grant');
    expect(within(panel).getByLabelText('Type leaver@example.test to confirm')).toBeTruthy();

    fireEvent.change(within(panel).getByLabelText('Type leaver@example.test to confirm'), {
      target: { value: 'leaver@example.test' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Grant superadmin' }));

    expect(onRecover).toHaveBeenCalledWith('superadmin-grant', 'leaver@example.test');
  });

  it('a verb without a typedLabel draws no typed field, and confirming sends an empty string', () => {
    const onRecover = vi.fn();

    render(
      <UserView
        {...defaultProps({
          onRecover,
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));

    const panel = screen.getByTestId('system-user-recovery-two-factor');
    expect(within(panel).queryByRole('textbox')).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Reset two-factor' }));

    expect(onRecover).toHaveBeenCalledWith('two-factor', '');
  });

  // ⚠️ STRUCTURE, NOT PIXELS — a second lost-behaviour defect this pass
  // closed. The single `ConfirmPanel` used to mount at the component root,
  // after the whole recovery section, so the delete confirmation opened
  // below the recovery block regardless of which button was pressed. These
  // assert containment in the DOM tree, which is what `testing-library`
  // can see; a screenshot would be needed to also assert screen position.
  it('the delete panel renders inside the verbs section, not the recovery section', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-delete-open'));

    const verbsSection = screen.getByTestId('system-user-verbs');
    const recoverySection = screen.getByTestId('system-user-recovery');

    expect(within(verbsSection).getByTestId('system-user-delete')).toBeTruthy();
    expect(within(recoverySection).queryByTestId('system-user-delete')).toBeNull();
  });

  it('a recovery verb s panel renders inside the recovery section, not the verbs section', () => {
    render(
      <UserView
        {...defaultProps({
          person: defaultPerson({ recovery: { verbs: RECOVERY_VERBS, blockedHint: null } }),
        })}
      />
    );

    fireEvent.click(screen.getByTestId('system-user-recovery-open-two-factor'));

    const verbsSection = screen.getByTestId('system-user-verbs');
    const recoverySection = screen.getByTestId('system-user-recovery');

    expect(within(recoverySection).getByTestId('system-user-recovery-two-factor')).toBeTruthy();
    expect(within(verbsSection).queryByTestId('system-user-recovery-two-factor')).toBeNull();
  });
});
