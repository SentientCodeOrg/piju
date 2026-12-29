/**
 * `App/Workspace/New`: the container wiring for `NewView` — three writes,
 * and the p14 fix batch that closed this file's own three former findings:
 * `defaultPlan` now arrives from `blank()` and is passed straight through;
 * `onAcceptInvitation` reads `saved()`'s `kind` honestly, because
 * `InvitationController::take()` now answers `settingsSaved()`'s envelope
 * under the panel header instead of a redirect a `fetch()` cannot read; and
 * `onCreate` follows `result.body.reload`, because `create()`'s `$extra` now
 * carries the destination the Blade redirect used to pick.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  router: { visit },
  usePage: () => ({ props: { chrome: chromeFixtureValue.value } }),
}));

const { saved } = vi.hoisted(() => ({ saved: vi.fn() }));

vi.mock('../../../../write', () => ({ saved }));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../../seams', () => ({ flash }));

import { chromeFixture } from '../../../../chrome/__tests__/fixture';
import type { ChromeProps } from '../../../../chrome/types';
import New from '../New';

const chromeFixtureValue: { value: ChromeProps } = { value: chromeFixture() };

function baseProps() {
  return {
    title: 'Collaboration',
    url: '/workspace/new',
    bodyClass: 'tasks-page',
    flash: null,
    workspaceId: 0,
    workspaceQuery: '',
    canEdit: false,
    plans: [
      { key: 'individual', label: 'Individual', description: '', priceLine: 'Free', teamsLine: 'No teams', seatsLine: '1 seat', current: false },
      { key: 'plus', label: 'Plus', description: '', priceLine: '€10/mo', teamsLine: '5 teams', seatsLine: '10 seats', current: false },
    ],
    awaiting: [{ id: 3, tenantName: 'Beta Org', roleLabel: 'Admin', untilLine: 'until 3 Oct 2026', acceptLabel: 'Join Beta Org' }],
    held: [
      { id: 1, name: 'Alpha Org', active: true, admin: true },
      { id: 2, name: 'Gamma Org', active: false, admin: false },
    ],
    text: {
      collaboration: 'Collaboration',
      newLabel: 'New workspace',
      nameLabel: 'Name',
      namePlaceholder: 'Unnamed workspace',
      newHint: 'Something your team will recognise.',
      planLabel: 'Plan',
      make: 'Make it',
      joinWaitingHeading: 'Waiting for you',
      joinWaitingIntro: 'Invitations addressed to you.',
      workspaces: 'Workspaces',
      workspacesIntro: 'Choose your default.',
      workspaceActive: 'Active',
      workspaceSwitch: 'Switch',
      roleAdmin: 'Admin',
    },
  };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="test">';
  chromeFixtureValue.value = chromeFixture();
  visit.mockClear();
  saved.mockReset();
  flash.mockClear();
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, assign: vi.fn() },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Work surfaces page 14 fix batch, finding 12 — `new.blade.php:30-33`'s own
// chip (`app.workspace_new`, sent as `text.newLabel`) was dropped, leaving
// the bar reading "Collaboration" alone instead of saying which page of the
// section this is, as every other page in it does.
describe('the app bar chip', () => {
  it('carries text.newLabel beside the title', () => {
    render(<New {...baseProps()} />);

    const lead = document.getElementById('app-bar-page');

    expect(lead?.querySelector('.app-bar-chips')?.textContent).toBe('New workspace');
  });
});

describe('the default plan', () => {
  it('falls back to the first plan in the catalogue when defaultPlan is absent', () => {
    render(<New {...baseProps()} />);

    // `NewView` preselects `plans[0]` when `defaultPlan` is absent — Individual
    // here, not Plus. This is NewView's own fallback, unchanged by this fix.
    const cards = document.querySelectorAll('[data-testid^="workspace-new-plan-cards-"]');

    expect(cards.length).toBe(2);
    expect(cards[0]?.getAttribute('aria-checked')).toBe('true');
  });

  it('is passed straight through from the props blank() now sends', () => {
    render(<New {...baseProps()} defaultPlan="plus" />);

    expect(screen.getByTestId('workspace-new-plan-cards-plus').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('workspace-new-plan-cards-individual').getAttribute('aria-checked')).toBe('false');
  });
});

describe('create', () => {
  it('posts name and plan to /workspace/new, then visits result.body.reload', async () => {
    saved.mockResolvedValueOnce({
      kind: 'ok',
      message: 'Workspace made.',
      body: { ok: true, workspaceId: 9, reload: '/workspace?workspace=9' },
    });

    render(<New {...baseProps()} />);

    fireEvent.change(screen.getByTestId('workspace-new-name-input'), { target: { value: 'Delta Org' } });
    fireEvent.click(screen.getByTestId('workspace-new-create'));

    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith('/workspace/new', { name: 'Delta Org', plan: 'individual' })
    );
    await waitFor(() => expect(visit).toHaveBeenCalledWith('/workspace?workspace=9'));
    expect(flash).toHaveBeenCalledWith('Workspace made.', 'success');
  });

  it('falls back to /workspace when the answer carries no reload', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: null, body: { ok: true } });

    render(<New {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-new-create'));

    await waitFor(() => expect(visit).toHaveBeenCalledWith('/workspace'));
    expect(flash).not.toHaveBeenCalled();
  });

  it('on a field refusal, shows the name and plan errors', async () => {
    saved.mockResolvedValueOnce({
      kind: 'refused',
      error: null,
      errors: { name: ['That name is taken.'] },
      body: {},
    });

    render(<New {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-new-create'));

    await waitFor(() => expect(screen.getByTestId('workspace-new-name-error').textContent).toBe('That name is taken.'));
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('accepting an invitation — take() now answers settingsSaved()\'s envelope', () => {
  it('on success, flashes the message and visits result.body.reload', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: 'Invitation accepted.', body: { ok: true, reload: '/' } });

    render(<New {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-new-awaiting-accept-3'));

    await waitFor(() => expect(saved).toHaveBeenCalledWith('/invitations/3/accept', {}));
    await waitFor(() => expect(visit).toHaveBeenCalledWith('/'));
    expect(flash).toHaveBeenCalledWith('Invitation accepted.', 'success');
    // The old workaround is gone: no full document reload any more.
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('on refusal, shows the error and never navigates', async () => {
    saved.mockResolvedValueOnce({ kind: 'refused', error: 'That invitation is no longer yours to take.', errors: {}, body: {} });

    render(<New {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-new-awaiting-accept-3'));

    await waitFor(() =>
      expect(screen.getByTestId('workspace-new-notices').textContent).toBe('That invitation is no longer yours to take.')
    );
    expect(visit).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
    expect(flash).not.toHaveBeenCalled();
  });
});

describe('making a workspace the default', () => {
  it('posts tenant_id and from=workspace, then visits result.body.reload', async () => {
    saved.mockResolvedValueOnce({
      kind: 'ok',
      message: 'Switched to Gamma Org.',
      body: { ok: true, reload: '/account/profile' },
    });

    render(<New {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-new-held-switch-2'));

    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith('/account/workspaces/default', { tenant_id: 2, from: 'workspace' })
    );
    await waitFor(() => expect(visit).toHaveBeenCalledWith('/account/profile'));
    expect(flash).toHaveBeenCalledWith('Switched to Gamma Org.', 'success');
  });
});
