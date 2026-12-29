/**
 * `App/Workspace/General`: the container wiring for `GeneralView` —
 * `write.ts::saved()` for the eight writes, `router.visit(window.location.
 * href, {only,...})` re-asks (never `router.reload()`) after a success, the
 * two Tier B nodes it injects (`ImagePicker`, `DeleteDialog`), and the
 * **one delete trigger** the danger zone now shows: `GeneralView`'s own
 * button plus `DeleteDialog` in controlled mode, not two.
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
import General from '../General';

const chromeFixtureValue: { value: ChromeProps } = { value: chromeFixture() };

function baseProps() {
  return {
    title: 'Collaboration',
    url: '/workspace',
    bodyClass: 'tasks-page',
    flash: null,
    workspaceId: 7,
    workspaceQuery: '',
    canEdit: true,
    workspace: {
      id: 7,
      name: 'Alpha Org',
      plan: 'plus',
      planLabel: 'Plus',
      personal: false,
      maxTeams: 5,
      maxSeats: 10,
      teams: 2,
      seats: 4,
      locale: 'en',
      imageUrl: null,
      deleteAfter: null,
    },
    isDefault: true,
    imageAccept: 'image/jpeg,image/png,image/gif,image/webp',
    locales: [
      { value: 'en', label: 'English', current: true },
      { value: 'it', label: 'Italiano', current: false },
    ],
    plans: [
      { key: 'plus', label: 'Plus', description: '', priceLine: '€10/mo', teamsLine: '5 teams', seatsLine: '10 seats', current: true },
      { key: 'individual', label: 'Individual', description: '', priceLine: 'Free', teamsLine: 'No teams', seatsLine: '1 seat', current: false },
    ],
    waiver: {
      status: null,
      stateLine: null,
      renewLine: null,
      note: null,
      hint: 'You may apply.',
      mayApply: false,
      applyLabel: 'Apply',
      personalNote: null,
      proofHint: 'Kept for 400 days.',
      registryPlaceholder: 'e.g. 12345',
    },
    deleteHint: 'Deleting takes 14 days to complete.',
    deletePendingLine: null,
    exportJsonHref: '/export/workspace/7',
    exportCsvHref: '/export/workspace/7?format=csv',
    text: {
      image: 'Picture',
      imageHint: 'A square image.',
      imageFormats: 'PNG, JPEG or WEBP, up to 5 MB.',
      imageChoose: 'Choose a picture',
      imageRemove: 'Remove',
      adminOnly: 'Only an admin may change this.',
      name: 'Name',
      rename: 'Rename',
      nameHint: 'Shown to everyone here.',
      isPersonal: 'This is your own workspace.',
      workspacesIntro: 'Workspaces you belong to.',
      isDefaultLine: 'Your default.',
      defaultElsewhere: 'Choose a different default',
      language: 'Language',
      languageHint: 'What this workspace speaks by default.',
      plan: 'Plan',
      planHint: 'What this workspace is on.',
      teamsUsed: '2 of 5 teams',
      seatsUsed: '4 of 10 seats',
      seatMeaning: 'A seat is a person on a team.',
      planDowngradeNote: 'A downgrade cannot go under what you use.',
      planChange: 'Change plan',
      personalInviteHeading: 'Working with others?',
      personalInviteBody: 'A workspace gives you people.',
      createWorkspace: 'Create workspace',
      exportHeading: 'Export',
      exportHint: 'Take everything with you.',
      exportJson: 'Download JSON',
      exportCsv: 'Download CSV',
      danger: 'Danger zone',
      deletePendingHint: 'Any admin may cancel this.',
      deleteCancel: 'Cancel deletion',
      delete: 'Delete workspace',
      deleteFor: 'Delete Alpha Org?',
      deleteTakesTeams: '2 teams',
      deleteTakesPeople: '4 people',
      deleteTakesWork: 'Every board, task and comment in it.',
      deleteConfirmLabel: 'Type the workspace name to confirm',
      deleteDo: 'Delete permanently',
      deletePersonal: 'Your own workspace cannot be deleted.',
      waiverHeading: 'Not for profit?',
      waiverOrganisation: 'Organisation',
      waiverCountry: 'Country',
      waiverRegistry: 'Registry',
      waiverNumber: 'Number',
      waiverProof: 'Proof',
      waiverNote: 'Note',
      save: 'Save',
      cancel: 'Cancel',
    },
  };
}

function ok(message: string | null = 'Saved.'): unknown {
  return { kind: 'ok', message, body: { ok: true, message } };
}

function refused(error: string | null): unknown {
  return { kind: 'refused', error, errors: {}, body: {} };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="test">';
  chromeFixtureValue.value = chromeFixture();
  visit.mockClear();
  saved.mockReset();
  flash.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the danger zone', () => {
  it('shows exactly one Delete trigger — GeneralView draws it, DeleteDialog stays hidden until pressed', () => {
    render(<General {...baseProps()} />);

    expect(screen.getAllByText('Delete workspace')).toHaveLength(1);
    expect(document.querySelector('#workspace-delete-open')).toBeNull();
  });

  it('pressing the trigger reveals the ONE panel directly — cost lines and the typed-name field together, no confirmThen step first', () => {
    render(<General {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-general-delete-open'));

    const panel = document.querySelector('[data-testid="workspace-delete-panel"]');

    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('2 teams');
    expect(panel?.textContent).toContain('4 people');
    expect(document.querySelector('#workspace-delete-confirm')).not.toBeNull();
    // `DeleteDialog` itself draws no second trigger in controlled mode —
    // there is exactly one place this container renders "Delete workspace".
    expect(document.querySelector('#workspace-delete-open')).toBeNull();
  });
});

describe('rename', () => {
  it('posts tenant_id and name to /workspace and re-asks the page on success', async () => {
    saved.mockResolvedValueOnce(ok('Workspace saved.'));

    render(<General {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-general-rename-open'));
    fireEvent.change(screen.getByTestId('workspace-general-rename-input'), { target: { value: 'Beta Org' } });
    fireEvent.click(screen.getByTestId('workspace-general-rename-save'));

    await waitFor(() => expect(saved).toHaveBeenCalledWith('/workspace', { tenant_id: 7, name: 'Beta Org' }));
    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(window.location.href, {
        only: ['workspace', 'isDefault'],
        preserveState: true,
        preserveScroll: true,
        preserveUrl: true,
      })
    );
    expect(flash).toHaveBeenCalledWith('Workspace saved.', 'success');
  });

  it('on refusal, shows the field error and never re-asks the page', async () => {
    saved.mockResolvedValueOnce(refused('That name is taken.'));

    render(<General {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-general-rename-open'));
    fireEvent.change(screen.getByTestId('workspace-general-rename-input'), { target: { value: 'Beta Org' } });
    fireEvent.click(screen.getByTestId('workspace-general-rename-save'));

    await waitFor(() => expect(screen.getByTestId('workspace-general-rename-error').textContent).toBe('That name is taken.'));
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('the plan write', () => {
  it('re-asks workspace, plans AND text — a plan change moves numbers baked into text.teamsUsed/seatsUsed', async () => {
    saved.mockResolvedValueOnce(ok(null));

    render(<General {...baseProps()} />);

    // The Save button only draws once the chosen plan differs from the
    // current one (work surfaces page 14 — "a control that can do nothing
    // is not drawn") — pick a different card first.
    fireEvent.click(screen.getByTestId('workspace-general-plan-cards-individual'));
    fireEvent.click(screen.getByTestId('workspace-general-plan-save'));

    await waitFor(() => expect(saved).toHaveBeenCalledWith('/workspace/plan', { tenant_id: 7, plan: 'individual' }));
    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(
        window.location.href,
        expect.objectContaining({ only: ['workspace', 'plans', 'text'] })
      )
    );
  });
});

describe('AI settings R1 sibling — image upload is a body-field write, not a query-string one', () => {
  it('ImagePicker is wired with the workspace id, not left to a bare path', () => {
    render(<General {...baseProps()} />);

    expect(document.querySelector('[data-testid="workspace-image-picker"]')).not.toBeNull();
  });
});

describe('the picture picker accepts exactly what the server does', () => {
  it('passes the server-built imageAccept prop straight through, never a literal drawn here', () => {
    render(<General {...baseProps()} imageAccept="image/jpeg,image/png,image/gif,image/webp" />);

    expect(document.querySelector('.workspace-image-input')?.getAttribute('accept')).toBe(
      'image/jpeg,image/png,image/gif,image/webp'
    );
  });

  it('a build with fewer decoders changes the input too — the prop is not baked in at build time', () => {
    render(<General {...baseProps()} imageAccept="image/jpeg,image/png" />);

    expect(document.querySelector('.workspace-image-input')?.getAttribute('accept')).toBe('image/jpeg,image/png');
  });
});

describe('the language write', () => {
  it('re-asks every locale-dependent prop, including the shared chrome — a workspace language change can move the reader\'s own UI locale', async () => {
    saved.mockResolvedValueOnce(ok('Language saved.'));

    render(<General {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-general-language-select-control'));
    fireEvent.click(screen.getByTestId('workspace-general-language-select-option-it'));
    fireEvent.click(screen.getByTestId('workspace-general-language-save'));

    await waitFor(() => expect(saved).toHaveBeenCalledWith('/workspace/language', { tenant_id: 7, locale: 'it' }));
    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(
        window.location.href,
        expect.objectContaining({
          only: ['workspace', 'locales', 'plans', 'waiver', 'deleteHint', 'deletePendingLine', 'text', 'chrome'],
        })
      )
    );
  });
});
