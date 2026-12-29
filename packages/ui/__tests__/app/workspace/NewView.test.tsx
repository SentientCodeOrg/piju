/**
 * `new.blade.php`: the invitations-awaiting table (drawn only when there is
 * one), the create form (its own local state, a defined plan value even
 * with no `defaultPlan`), and the default-workspace switcher (drawn only
 * past one held workspace, the active row showing no control).
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NewView, type NewViewProps } from '../../../components/app/workspace/NewView';

const PLANS = [
  { key: 'individual', label: 'Individual', description: 'One person.', priceLine: 'Free', teamsLine: 'No teams', seatsLine: '1 seat' },
  { key: 'plus', label: 'Plus', description: 'A small company.', priceLine: '€9/month', teamsLine: '3 teams', seatsLine: '10 seats' },
  { key: 'pro', label: 'Pro', description: 'A larger company.', priceLine: '€29/month', teamsLine: 'Unlimited teams', seatsLine: 'Unlimited seats' },
];

function props(overrides: Partial<NewViewProps> = {}): NewViewProps {
  return {
    plans: PLANS,
    defaultPlan: 'plus',
    awaiting: [],
    held: [],
    onCreate: vi.fn(),
    onAcceptInvitation: vi.fn(),
    onMakeDefault: vi.fn(),
    text: {
      nameLabel: 'Name',
      namePlaceholder: 'Unnamed workspace',
      newHint: 'You may change this later.',
      planLabel: 'Plan',
      make: 'Start this workspace',
      joinWaitingHeading: 'Waiting for you',
      joinWaitingIntro: 'These invitations name your own address.',
      workspaces: 'Your workspaces',
      workspacesIntro: 'Reads span every workspace you belong to.',
      workspaceActive: 'Your default',
      workspaceSwitch: 'Make default',
      roleAdmin: 'Admin',
    },
    testID: 'workspace-new',
    ...overrides,
  };
}

describe('heading icons', () => {
  it('draws the icon node given for each heading, and nothing when none is given', () => {
    const { rerender } = render(
      <NewView
        {...props({
          nameIcon: <i data-testid="icon-name" />,
          planIcon: <i data-testid="icon-plan" />,
          joinWaitingIcon: <i data-testid="icon-join-waiting" />,
          workspacesIcon: <i data-testid="icon-workspaces" />,
          awaiting: [{ id: 42, tenantName: 'Beta Inc', roleLabel: 'Member', untilLine: 'Until 1 Jan 2027.', acceptLabel: 'Join Beta Inc' }],
          held: [
            { id: 1, name: 'Acme Ltd', active: true, admin: true },
            { id: 2, name: 'Beta Inc', active: false, admin: false },
          ],
        })}
      />
    );

    expect(screen.getByTestId('icon-name')).toBeTruthy();
    expect(screen.getByTestId('icon-plan')).toBeTruthy();
    expect(screen.getByTestId('icon-join-waiting')).toBeTruthy();
    expect(screen.getByTestId('icon-workspaces')).toBeTruthy();

    rerender(
      <NewView
        {...props({
          awaiting: [{ id: 42, tenantName: 'Beta Inc', roleLabel: 'Member', untilLine: 'Until 1 Jan 2027.', acceptLabel: 'Join Beta Inc' }],
          held: [
            { id: 1, name: 'Acme Ltd', active: true, admin: true },
            { id: 2, name: 'Beta Inc', active: false, admin: false },
          ],
        })}
      />
    );

    expect(screen.queryByTestId('icon-name')).toBeNull();
    expect(screen.queryByTestId('icon-plan')).toBeNull();
    expect(screen.queryByTestId('icon-join-waiting')).toBeNull();
    expect(screen.queryByTestId('icon-workspaces')).toBeNull();
  });
});

// Work surfaces page 14 fix batch: `new.blade.php`'s own four ids
// (`:72,118,138,224`), restored on their headings.
describe('heading anchors', () => {
  it('each of the four headings carries the deleted Blade\'s own id', () => {
    render(
      <NewView
        {...props({
          awaiting: [{ id: 42, tenantName: 'Beta Inc', roleLabel: 'Member', untilLine: 'Until 1 Jan 2027.', acceptLabel: 'Join Beta Inc' }],
          held: [
            { id: 1, name: 'Acme Ltd', active: true, admin: true },
            { id: 2, name: 'Beta Inc', active: false, admin: false },
          ],
        })}
      />
    );

    const byAnchor: Record<string, string> = {
      'workspace-invitations-awaiting': 'workspace-new-awaiting-heading',
      'workspace-name': 'workspace-new-name-heading',
      'workspace-plan': 'workspace-new-plan-heading',
      'profile-workspaces': 'workspace-new-held-heading',
    };

    for (const [anchor, testId] of Object.entries(byAnchor)) {
      // `testID` sits on `SettingsHeading`'s own wrapping row; the `id`
      // lands on the `role="heading"` `Text` inside it — the real `<h2>` a
      // search hit's `#anchor` has to find.
      const heading = within(screen.getByTestId(testId)).getByRole('heading');

      expect(heading.id).toBe(anchor);
      expect(document.getElementById(anchor)).toBe(heading);
    }
  });
});

describe('the extra glyphs beyond the four headings', () => {
  it('draws joinWaitingIntroIcon beside the awaiting hint and acceptIcon on the Accept button', () => {
    render(
      <NewView
        {...props({
          joinWaitingIntroIcon: <i data-testid="icon-join-waiting-intro" />,
          acceptIcon: <i data-testid="icon-accept" />,
          awaiting: [{ id: 42, tenantName: 'Beta Inc', roleLabel: 'Member', untilLine: 'Until 1 Jan 2027.', acceptLabel: 'Join Beta Inc' }],
        })}
      />
    );

    expect(screen.getByTestId('icon-join-waiting-intro')).toBeTruthy();
    expect(screen.getByTestId('icon-accept')).toBeTruthy();
  });

  it('draws createIcon on the "Start this workspace" submit button', () => {
    render(<NewView {...props({ createIcon: <i data-testid="icon-create" /> })} />);

    expect(screen.getByTestId('workspace-new-create').contains(screen.getByTestId('icon-create'))).toBe(true);
  });

  it('draws workspacesIntroIcon beside the "which one is default" hint', () => {
    render(
      <NewView
        {...props({
          workspacesIntroIcon: <i data-testid="icon-workspaces-intro" />,
          held: [
            { id: 1, name: 'Acme Ltd', active: true, admin: true },
            { id: 2, name: 'Beta Inc', active: false, admin: false },
          ],
        })}
      />
    );

    expect(screen.getByTestId('icon-workspaces-intro')).toBeTruthy();
  });
});

describe('the create form', () => {
  it('starts on the given defaultPlan, a real value never blank', () => {
    render(<NewView {...props()} />);

    expect(screen.getByTestId('workspace-new-plan-cards-plus').getAttribute('aria-checked')).toBe('true');
  });

  it('falls back to the first plan when no defaultPlan is given', () => {
    render(<NewView {...props({ defaultPlan: undefined })} />);

    expect(screen.getByTestId('workspace-new-plan-cards-individual').getAttribute('aria-checked')).toBe('true');
  });

  it('calls onCreate with the typed name and the chosen plan', () => {
    const onCreate = vi.fn();

    render(<NewView {...props({ onCreate })} />);
    fireEvent.change(screen.getByTestId('workspace-new-name-input'), { target: { value: 'Acme Ltd' } });
    fireEvent.click(screen.getByTestId('workspace-new-plan-cards-pro'));
    fireEvent.click(screen.getByTestId('workspace-new-create'));

    expect(onCreate).toHaveBeenCalledWith({ name: 'Acme Ltd', plan: 'pro' });
  });

  it('draws a name error under the field', () => {
    render(<NewView {...props({ nameError: 'The name field is required.' })} />);

    expect(screen.getByText('The name field is required.')).toBeTruthy();
  });

  it('disables the submit button while creating', () => {
    render(<NewView {...props({ creating: true })} />);

    expect(screen.getByTestId('workspace-new-create').hasAttribute('disabled')).toBe(true);
  });
});

describe('invitations awaiting', () => {
  it('draws nothing when there are none', () => {
    render(<NewView {...props()} />);

    expect(screen.queryByTestId('workspace-new-awaiting')).toBeNull();
  });

  it('draws every invitation, above the create form, and calls onAcceptInvitation with its id', () => {
    const onAcceptInvitation = vi.fn();

    render(
      <NewView
        {...props({
          onAcceptInvitation,
          awaiting: [{ id: 42, tenantName: 'Beta Inc', roleLabel: 'Member', untilLine: 'Until 1 Jan 2027.', acceptLabel: 'Join Beta Inc' }],
        })}
      />
    );

    expect(screen.getByText('Beta Inc')).toBeTruthy();
    expect(screen.getByText('Member')).toBeTruthy();
    expect(screen.getByText('Until 1 Jan 2027.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('workspace-new-awaiting-accept-42'));
    expect(onAcceptInvitation).toHaveBeenCalledWith(42);
  });
});

describe('which one is the default', () => {
  it('draws nothing with one held workspace or fewer', () => {
    render(<NewView {...props({ held: [{ id: 1, name: 'Acme Ltd', active: true, admin: true }] })} />);

    expect(screen.queryByTestId('workspace-new-held')).toBeNull();
  });

  it('draws every row past one, the active one with no control, the rest with a switch link', () => {
    const onMakeDefault = vi.fn();

    render(
      <NewView
        {...props({
          onMakeDefault,
          held: [
            { id: 1, name: 'Acme Ltd', active: true, admin: true },
            { id: 2, name: 'Beta Inc', active: false, admin: false },
          ],
        })}
      />
    );

    expect(screen.getByText('Your default')).toBeTruthy();
    expect(screen.getByText('Admin')).toBeTruthy();
    expect(screen.queryByTestId('workspace-new-held-switch-1')).toBeNull();

    fireEvent.click(screen.getByTestId('workspace-new-held-switch-2'));
    expect(onMakeDefault).toHaveBeenCalledWith(2);
  });

  it('does not call onMakeDefault a second time for a row already switching', () => {
    const onMakeDefault = vi.fn();

    render(
      <NewView
        {...props({
          onMakeDefault,
          switchingId: 2,
          held: [
            { id: 1, name: 'Acme Ltd', active: true, admin: true },
            { id: 2, name: 'Beta Inc', active: false, admin: false },
          ],
        })}
      />
    );

    fireEvent.click(screen.getByTestId('workspace-new-held-switch-2'));
    expect(onMakeDefault).not.toHaveBeenCalled();
  });
});
