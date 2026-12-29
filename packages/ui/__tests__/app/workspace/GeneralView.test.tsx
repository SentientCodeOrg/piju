/**
 * `general.blade.php` + `partials/waiver.blade.php`: the image/name/
 * language/plan/waiver/export/danger sections, each write firing its
 * own callback with its own locally-held value, the rename field closing
 * itself when `workspace.name` changes, and the danger zone's
 * pending/not-pending/personal branches.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GeneralView, type GeneralViewProps } from '../../../components/app/workspace/GeneralView';

const PLANS = [
  { key: 'individual', label: 'Individual', description: 'One person.', priceLine: 'Free', teamsLine: 'No teams', seatsLine: '1 seat' },
  { key: 'plus', label: 'Plus', description: 'A small company.', priceLine: '€9/month', teamsLine: '3 teams', seatsLine: '10 seats' },
];

const LOCALES = [
  { value: 'en', label: 'English', current: true },
  { value: 'it', label: 'Italiano', current: false },
];

function props(overrides: Partial<GeneralViewProps> = {}): GeneralViewProps {
  return {
    workspace: {
      id: 7,
      name: 'Acme Ltd',
      plan: 'individual',
      planLabel: 'Individual',
      personal: false,
      maxTeams: 3,
      maxSeats: 10,
      teams: 1,
      seats: 2,
      locale: 'en',
      imageUrl: null,
      deleteAfter: null,
    },
    canEdit: true,
    isDefault: true,
    locales: LOCALES,
    plans: PLANS,
    waiver: {
      status: null,
      stateLine: null,
      renewLine: null,
      note: null,
      hint: 'You may apply if you are a registered non-profit.',
      mayApply: false,
      applyLabel: 'Apply',
      personalNote: null,
      proofHint: 'Kept for 90 days.',
      registryPlaceholder: 'Register of charities',
    },
    deleteHint: 'Ends after a 14 day grace period.',
    deletePendingLine: null,
    exportJsonHref: '/export/workspace/7',
    exportCsvHref: '/export/workspace/7?format=csv',
    imagePicker: <div data-testid="image-picker" />,
    waiverProofPicker: <input type="file" data-testid="proof-input" />,
    deleteDialog: <div data-testid="delete-dialog" />,
    onRename: vi.fn(),
    onSaveLanguage: vi.fn(),
    onSavePlan: vi.fn(),
    onApplyWaiver: vi.fn(),
    onGoToDefaultWorkspaces: vi.fn(),
    onCreateWorkspace: vi.fn(),
    onDeleteOpen: vi.fn(),
    onCancelDelete: vi.fn(),
    text: {
      image: 'Picture',
      adminOnly: 'Only an admin may change this.',
      name: 'Name',
      rename: 'Rename',
      nameHint: 'The name shown everywhere.',
      isPersonal: 'This is your own personal workspace.',
      personalInviteHeading: 'Working with others?',
      personalInviteBody: 'A workspace gives you people, teams and shared spaces.',
      createWorkspace: 'Create a workspace',
      workspacesIntro: 'Reads span every workspace you belong to.',
      isDefaultLine: 'This is your default.',
      defaultElsewhere: 'Choose a different default',
      language: 'Language',
      languageHint: 'What a new member arrives on.',
      plan: 'Plan',
      planHint: 'What this workspace may hold.',
      teamsUsed: 'Teams used: 1 of 3',
      seatsUsed: 'Seats used: 2 of 10',
      seatMeaning: 'A seat is a member who is not suspended.',
      planDowngradeNote: 'A downgrade below current use is refused.',
      planChange: 'Change plan',
      exportHeading: 'Export',
      exportHint: 'A full copy of everything.',
      exportJson: 'Download JSON',
      exportCsv: 'Download CSV',
      danger: 'Danger zone',
      deletePendingHint: 'Any admin may cancel this before then.',
      deleteCancel: 'Cancel deletion',
      delete: 'Delete workspace',
      deletePersonal: 'Every account keeps exactly one of these.',
      waiverHeading: 'Not-for-profit',
      waiverOrganisation: 'Organisation',
      waiverCountry: 'Country',
      waiverRegistry: 'Registry',
      waiverNumber: 'Registration number',
      waiverProof: 'Proof',
      waiverNote: 'Note',
      save: 'Save',
      cancel: 'Cancel',
    },
    testID: 'workspace-general',
    ...overrides,
  };
}

describe('heading icons', () => {
  it('draws the icon node given for each of the six headings, and nothing when none is given', () => {
    const { rerender } = render(
      <GeneralView
        {...props({
          imageIcon: <i data-testid="icon-image" />,
          nameIcon: <i data-testid="icon-name" />,
          languageIcon: <i data-testid="icon-language" />,
          planIcon: <i data-testid="icon-plan" />,
          exportIcon: <i data-testid="icon-export" />,
          dangerIcon: <i data-testid="icon-danger" />,
        })}
      />
    );

    for (const id of ['icon-image', 'icon-name', 'icon-language', 'icon-plan', 'icon-export', 'icon-danger']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }

    rerender(<GeneralView {...props()} />);

    for (const id of ['icon-image', 'icon-name', 'icon-language', 'icon-plan', 'icon-export', 'icon-danger']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });
});

// Work surfaces page 14 fix batch: the settings-dialog search hit for e.g.
// "Plan" scrolls to `#workspace-plan` once it lands on `/workspace` — which
// takes the id actually being on the heading, matching `general.blade.php`'s
// own (`:65,184,300,377,401,500,526`).
describe('heading anchors', () => {
  it('each of the six headings carries the deleted Blade\'s own id', () => {
    render(<GeneralView {...props()} />);

    const byAnchor: Record<string, string> = {
      'workspace-image': 'workspace-general-image-heading',
      'workspace-name': 'workspace-general-name-heading',
      'workspace-language': 'workspace-general-language-heading',
      'workspace-plan': 'workspace-general-plan-heading',
      'workspace-export': 'workspace-general-export-heading',
      'workspace-delete': 'workspace-general-danger-heading',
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

describe('the extra glyphs beyond the seven headings', () => {
  it('draws renameIcon beside the Rename link', () => {
    render(<GeneralView {...props({ renameIcon: <i data-testid="icon-rename" /> })} />);

    expect(screen.getByTestId('icon-rename')).toBeTruthy();
  });

  it('draws saveIcon on the rename Save button', () => {
    render(<GeneralView {...props({ saveIcon: <i data-testid="icon-save" /> })} />);
    fireEvent.click(screen.getByTestId('workspace-general-rename-open'));

    expect(screen.getByTestId('icon-save')).toBeTruthy();
  });

  it('draws isDefaultIcon beside the default line', () => {
    render(<GeneralView {...props({ isDefault: true, isDefaultIcon: <i data-testid="icon-default" /> })} />);

    expect(screen.getByTestId('icon-default')).toBeTruthy();
  });

  it('draws deleteIcon on the delete trigger and deletePersonalIcon on the personal note', () => {
    const { rerender } = render(<GeneralView {...props({ deleteIcon: <i data-testid="icon-delete" /> })} />);
    expect(screen.getByTestId('icon-delete')).toBeTruthy();

    rerender(
      <GeneralView
        {...props({
          workspace: { ...props().workspace, personal: true },
          deletePersonalIcon: <i data-testid="icon-delete-personal" />,
        })}
      />
    );
    expect(screen.getByTestId('icon-delete-personal')).toBeTruthy();
  });

  it('draws deleteCancelIcon on the cancel button once a deletion is pending', () => {
    render(
      <GeneralView
        {...props({
          deletePendingLine: 'This workspace is scheduled to be deleted on 1 January 2027.',
          deleteCancelIcon: <i data-testid="icon-delete-cancel" />,
        })}
      />
    );

    expect(screen.getByTestId('icon-delete-cancel')).toBeTruthy();
  });

  it('draws waiverIcon on the waiver heading', () => {
    render(<GeneralView {...props({ waiverIcon: <i data-testid="icon-waiver" /> })} />);

    expect(screen.getByTestId('icon-waiver')).toBeTruthy();
  });
});

describe('notices', () => {
  it('draws nothing when there are none', () => {
    render(<GeneralView {...props()} />);

    expect(screen.queryByTestId('workspace-general-notices')).toBeNull();
  });

  it('draws every message when there are some', () => {
    render(<GeneralView {...props({ notices: ['The name field is required.'] })} />);

    expect(screen.getByText('The name field is required.')).toBeTruthy();
  });
});

describe('the image section', () => {
  it('draws the heading and the injected picker node', () => {
    render(<GeneralView {...props()} />);

    expect(screen.getByText('Picture')).toBeTruthy();
    expect(screen.getByTestId('image-picker')).toBeTruthy();
  });

  it('draws the admin-only hint when the reader may not edit', () => {
    render(<GeneralView {...props({ canEdit: false })} />);

    expect(screen.getAllByText('Only an admin may change this.').length).toBeGreaterThan(0);
  });
});

describe('the name section', () => {
  it('draws the current name and a Rename link when the reader may edit', () => {
    render(<GeneralView {...props()} />);

    expect(screen.getByText('Acme Ltd')).toBeTruthy();
    expect(screen.getByTestId('workspace-general-rename-open')).toBeTruthy();
  });

  it('draws no Rename link when the reader may not edit', () => {
    render(<GeneralView {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('workspace-general-rename-open')).toBeNull();
  });

  it('opens the reveal form on Rename and calls onRename with the typed name on Save', () => {
    const onRename = vi.fn();

    render(<GeneralView {...props({ onRename })} />);
    fireEvent.click(screen.getByTestId('workspace-general-rename-open'));
    fireEvent.change(screen.getByTestId('workspace-general-rename-input'), { target: { value: 'Acme Holdings' } });
    fireEvent.click(screen.getByTestId('workspace-general-rename-save'));

    expect(onRename).toHaveBeenCalledWith('Acme Holdings');
  });

  it('closes the form and discards the typed name on Cancel', () => {
    render(<GeneralView {...props()} />);
    fireEvent.click(screen.getByTestId('workspace-general-rename-open'));
    fireEvent.change(screen.getByTestId('workspace-general-rename-input'), { target: { value: 'Something else' } });
    fireEvent.click(screen.getByTestId('workspace-general-rename-cancel'));

    expect(screen.queryByTestId('workspace-general-rename-input')).toBeNull();
    expect(screen.getByText('Acme Ltd')).toBeTruthy();
  });

  it('closes the form on its own once workspace.name changes (a successful save)', () => {
    const { rerender } = render(<GeneralView {...props()} />);
    fireEvent.click(screen.getByTestId('workspace-general-rename-open'));
    expect(screen.getByTestId('workspace-general-rename-input')).toBeTruthy();

    rerender(<GeneralView {...props({ workspace: { ...props().workspace, name: 'Acme Holdings' } })} />);

    expect(screen.queryByTestId('workspace-general-rename-input')).toBeNull();
    expect(screen.getByText('Acme Holdings')).toBeTruthy();
  });

  it('draws a field error under the form while it is open', () => {
    render(<GeneralView {...props({ nameError: 'That name is taken.' })} />);
    fireEvent.click(screen.getByTestId('workspace-general-rename-open'));

    expect(screen.getByText('That name is taken.')).toBeTruthy();
  });

  it('shows no plan, counters or waiver on a personal workspace, and ends with the invitation card', () => {
    const onCreateWorkspace = vi.fn();
    render(<GeneralView {...props({ workspace: { ...props().workspace, personal: true }, onCreateWorkspace })} />);
    expect(screen.queryByTestId('workspace-general-plan-cards')).toBeNull();
    expect(screen.queryByTestId('workspace-general-plan-heading')).toBeNull();
    expect(screen.queryByTestId('workspace-general-waiver')).toBeNull();
    expect(screen.getByText('Working with others?')).toBeTruthy();
    expect(screen.getByText('A workspace gives you people, teams and shared spaces.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('workspace-general-create-workspace'));
    expect(onCreateWorkspace).toHaveBeenCalledTimes(1);
  });

  it('draws the personal note only for a personal workspace', () => {
    const { rerender } = render(<GeneralView {...props({ workspace: { ...props().workspace, personal: false } })} />);
    expect(screen.queryByText('This is your own personal workspace.')).toBeNull();

    rerender(<GeneralView {...props({ workspace: { ...props().workspace, personal: true } })} />);
    expect(screen.getByText('This is your own personal workspace.')).toBeTruthy();
  });

  it('draws the default line when this is the reader’s default, and the switch link otherwise', () => {
    const { rerender } = render(<GeneralView {...props({ isDefault: true })} />);
    expect(screen.getByText('This is your default.')).toBeTruthy();
    expect(screen.queryByTestId('workspace-general-default-elsewhere')).toBeNull();

    const onGoToDefaultWorkspaces = vi.fn();
    rerender(<GeneralView {...props({ isDefault: false, onGoToDefaultWorkspaces })} />);
    fireEvent.click(screen.getByTestId('workspace-general-default-elsewhere'));

    expect(onGoToDefaultWorkspaces).toHaveBeenCalledTimes(1);
  });
});

describe('the language section', () => {
  it('lets the reader choose a locale and calls onSaveLanguage with the chosen value', () => {
    const onSaveLanguage = vi.fn();

    render(<GeneralView {...props({ onSaveLanguage })} />);
    fireEvent.click(screen.getByTestId('workspace-general-language-select-control'));
    fireEvent.click(screen.getByTestId('workspace-general-language-select-option-it'));
    fireEvent.click(screen.getByTestId('workspace-general-language-save'));

    expect(onSaveLanguage).toHaveBeenCalledWith('it');
  });

  it('draws no Save button until the chosen locale differs from the current one — "a control that can do nothing is not drawn"', () => {
    render(<GeneralView {...props({ saveIcon: <i data-testid="icon-language-save" /> })} />);

    expect(screen.queryByTestId('workspace-general-language-save')).toBeNull();

    fireEvent.click(screen.getByTestId('workspace-general-language-select-control'));
    fireEvent.click(screen.getByTestId('workspace-general-language-select-option-it'));

    expect(screen.getByTestId('workspace-general-language-save')).toBeTruthy();
    expect(screen.getByTestId('icon-language-save')).toBeTruthy();
  });

  it('starts on the locale flagged current, never blank, even when workspace.locale is null', () => {
    render(
      <GeneralView
        {...props({
          workspace: { ...props().workspace, locale: null },
          locales: [
            { value: 'en', label: 'English', current: true },
            { value: 'it', label: 'Italiano', current: false },
          ],
        })}
      />
    );

    // `Select` draws its own current value as its visible label text.
    expect(screen.getAllByText('English').length).toBeGreaterThan(0);
  });

  it('draws the current locale as plain text, with no control, when the reader may not edit', () => {
    render(<GeneralView {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('workspace-general-language-select-control')).toBeNull();
    expect(screen.getByTestId('workspace-general-language-current')).toBeTruthy();
  });

  /**
   * Parity fix, work surfaces page 14: Blade's `<h2>Language</h2>` is the
   * only VISIBLE "Language" on the page — `Select`'s own caption, like
   * `FieldRow`'s, is kept in the accessibility tree via `hideLabel` rather
   * than drawn a second time. Asserted the same way `FieldRow.test.tsx` and
   * `Select.test.tsx` check the hidden style: `getComputedStyle(…).position`.
   */
  it('reads "Language" once on the canvas — the heading — with the rest visually hidden, not absent', () => {
    render(<GeneralView {...props()} />);

    const occurrences = screen.getAllByText('Language');
    const visible = occurrences.filter((node) => getComputedStyle(node).position !== 'absolute');

    expect(occurrences.length).toBeGreaterThan(1);
    expect(visible).toHaveLength(1);
  });
});

describe('the plan section', () => {
  it('draws the used counts and lets the reader choose a plan before saving', () => {
    const onSavePlan = vi.fn();

    render(<GeneralView {...props({ onSavePlan })} />);
    expect(screen.getByText('Teams used: 1 of 3')).toBeTruthy();
    expect(screen.getByText('Seats used: 2 of 10')).toBeTruthy();

    fireEvent.click(screen.getByTestId('workspace-general-plan-cards-plus'));
    fireEvent.click(screen.getByTestId('workspace-general-plan-save'));

    expect(onSavePlan).toHaveBeenCalledWith('plus');
  });

  it('draws no Save button until the chosen plan differs from the current one', () => {
    render(<GeneralView {...props({ saveIcon: <i data-testid="icon-plan-save" /> })} />);

    expect(screen.queryByTestId('workspace-general-plan-save')).toBeNull();

    fireEvent.click(screen.getByTestId('workspace-general-plan-cards-plus'));

    expect(screen.getByTestId('workspace-general-plan-save')).toBeTruthy();
    expect(screen.getByTestId('icon-plan-save')).toBeTruthy();
  });

  it('draws the admin-only hint instead of a Save button when the reader may not edit', () => {
    render(<GeneralView {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('workspace-general-plan-save')).toBeNull();
  });
});

describe('the waiver panel', () => {
  it('is handed the finished heading and calls onApplyWaiver with the typed values', () => {
    const onApplyWaiver = vi.fn();

    render(<GeneralView {...props({ onApplyWaiver, waiver: { ...props().waiver, mayApply: true } })} />);
    expect(screen.getByText('Not-for-profit')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Organisation'), { target: { value: 'Acme Trust' } });
    fireEvent.click(screen.getByText('Apply'));

    expect(onApplyWaiver).toHaveBeenCalledWith({
      organisation: 'Acme Trust',
      country: '',
      registry: '',
      registrationNumber: '',
      note: '',
    });
  });
});

describe('the export section', () => {
  it('draws both download links with their hrefs when the reader may edit a real workspace', () => {
    render(<GeneralView {...props()} />);

    const json = screen.getByTestId('workspace-general-export-json');
    const csv = screen.getByTestId('workspace-general-export-csv');

    expect(json.getAttribute('href')).toBe('/export/workspace/7');
    expect(json.getAttribute('download')).not.toBeNull();
    expect(csv.getAttribute('href')).toBe('/export/workspace/7?format=csv');
  });

  it('draws exportJsonIcon and exportCsvIcon inside their own link', () => {
    render(
      <GeneralView
        {...props({
          exportJsonIcon: <i data-testid="icon-json" />,
          exportCsvIcon: <i data-testid="icon-csv" />,
        })}
      />
    );

    expect(screen.getByTestId('workspace-general-export-json').contains(screen.getByTestId('icon-json'))).toBe(true);
    expect(screen.getByTestId('workspace-general-export-csv').contains(screen.getByTestId('icon-csv'))).toBe(true);
  });

  it('draws nothing when the reader may not edit', () => {
    render(<GeneralView {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('workspace-general-export-json')).toBeNull();
  });

  it('draws only the link whose href is not null', () => {
    render(<GeneralView {...props({ exportCsvHref: null })} />);

    expect(screen.getByTestId('workspace-general-export-json')).toBeTruthy();
    expect(screen.queryByTestId('workspace-general-export-csv')).toBeNull();
  });

  // Work surfaces page 14 follow-up: `exportJsonIcon`/`exportCsvIcon` are raw
  // DOM nodes (`<i className="fas …">`), not `<Text>`, so the icon can only
  // pick up a colour that the link itself carries. jsdom cannot compute
  // inheritance, so this asserts what it CAN see — the link's own style
  // carries a real colour, matching its label's.
  it('sets its own text colour on each export link, so its icon can inherit it', () => {
    render(<GeneralView {...props()} />);

    const json = screen.getByTestId('workspace-general-export-json');
    const csv = screen.getByTestId('workspace-general-export-csv');

    expect(json.style.color).not.toBe('');
    expect(json.style.color).not.toBe('rgb(0, 0, 0)');
    expect(json.style.color).toBe(screen.getByText('Download JSON').style.color);

    expect(csv.style.color).not.toBe('');
    expect(csv.style.color).not.toBe('rgb(0, 0, 0)');
    expect(csv.style.color).toBe(screen.getByText('Download CSV').style.color);
  });
});

describe('the danger zone', () => {
  it('draws the delete trigger and calls onDeleteOpen when pressed, with no pending schedule', () => {
    const onDeleteOpen = vi.fn();

    render(<GeneralView {...props({ onDeleteOpen })} />);
    fireEvent.click(screen.getByTestId('workspace-general-delete-open'));

    expect(onDeleteOpen).toHaveBeenCalledTimes(1);
  });

  it('draws the pending banner and the cancel button, not the delete trigger, once a deletion is scheduled', () => {
    const onCancelDelete = vi.fn();

    render(<GeneralView {...props({ deletePendingLine: 'This workspace is scheduled to be deleted on 1 January 2027.', onCancelDelete })} />);

    expect(screen.getByTestId('workspace-general-delete-pending')).toBeTruthy();
    expect(screen.queryByTestId('workspace-general-delete-open')).toBeNull();

    fireEvent.click(screen.getByTestId('workspace-general-delete-cancel'));
    expect(onCancelDelete).toHaveBeenCalledTimes(1);
  });

  it('draws the personal note instead of any delete control for a personal workspace', () => {
    render(<GeneralView {...props({ workspace: { ...props().workspace, personal: true } })} />);

    expect(screen.getByText('Every account keeps exactly one of these.')).toBeTruthy();
    expect(screen.queryByTestId('workspace-general-delete-open')).toBeNull();
  });

  it('always renders the injected delete dialog node', () => {
    render(<GeneralView {...props()} />);

    expect(screen.getByTestId('delete-dialog')).toBeTruthy();
  });
});
