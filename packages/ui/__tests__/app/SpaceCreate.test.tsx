/**
 * `SpaceCreate` — the "New space" dialog's body. See the component's own
 * docblock for the four client-only behaviours it must reproduce
 * (`explore5-js.md` §2) and the one the contract adds (`MAX_GRANTS`).
 *
 * ⚠️ NO `@testing-library/jest-dom` HERE — see `IdentityPreview.test.tsx`'s
 * own note; this file asserts on plain DOM (`.textContent`,
 * `.getAttribute(...)`, `.hasAttribute(...)`, `queryByTestId(...)).toBeNull()`)
 * to match `AccessRoster.test.tsx`'s own convention, which is what this repo
 * actually has wired up in `vitest.setup.ts`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MAX_GRANTS, SpaceCreate, type SpaceCreateProps, type SpacesCreateOptions } from '../../components/app/SpaceCreate';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const LABELS: SpacesCreateOptions['labels'] = {
  spaceName: 'Name',
  namePlaceholder: 'Name this space',
  spaceDescription: 'Description',
  descriptionPlaceholder: 'What this space is for.',
  workspace: 'Workspace',
  colour: 'Colour',
  colourCustom: 'Another colour…',
  icon: 'Icon',
  faceIcon: 'Icon',
  faceEmoji: 'Emoji',
  facePicture: 'Picture',
  pictureChoose: 'Choose a picture',
  pictureRemove: 'Remove the picture',
  emojiOwn: 'Or any emoji your keyboard can type',
  emojiNone: 'No emoji',
  faceSearch: 'Search',
  faceSearchNone: 'Nothing matches that.',
  whoCanSee: 'Who can see this space',
  teams: 'Teams',
  members: 'Members',
  addTeam: 'Add a team…',
  addMember: 'Add someone…',
  role: 'Role',
  add: 'Add',
  noTeamsHere: 'This workspace has no teams yet.',
  noOneToAdd: 'Nobody else is in this workspace yet.',
  manageTeams: 'Manage teams',
  invitePeople: 'Invite people',
  cancel: 'Cancel',
  create: 'Create space',
  nameRequired: 'A space needs a name.',
  removeStaged: 'Take off the list',
  startFromTemplate: 'Start from template',
  templateNone: 'None — empty board',
};

function manyTeams(count: number): SpacesCreateOptions['teams'] {
  return Array.from({ length: count }, (_, index) => ({ id: index + 1, name: `Team ${index + 1}`, initials: 'TT' }));
}

function defaultOptions(overrides: Partial<SpacesCreateOptions> = {}): SpacesCreateOptions {
  return {
    workspaceId: 1,
    workspaces: [
      { id: 1, name: 'Acme' },
      { id: 2, name: 'Beta' },
    ],
    teams: [
      { id: 1, name: 'Marketing', initials: 'MK' },
      { id: 2, name: 'Design', initials: 'DN' },
    ],
    people: [
      { id: 11, name: 'Priya Nair', initials: 'PN', avatar: null },
      { id: 12, name: 'Jamie Chen', initials: 'JC', avatar: null },
    ],
    templates: [],
    visibilities: [
      { value: 'private', label: 'Private — chosen people only' },
      { value: 'team', label: 'Team — chosen teams and people' },
      { value: 'tenant', label: 'Everyone in the workspace' },
    ],
    teamRoles: [
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
    ],
    // ⚠️ EDITOR FIRST, NOT OWNER — the order IS the security control (see
    // `SpaceCreate.tsx`'s own docblock and `SpacesScreen::createOptions()`'s):
    // the add row's role picker seeds from `memberRoles[0]` directly now, so a
    // fixture that put `owner` first here would be testing a shape the real
    // server never sends.
    memberRoles: [
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
      { value: 'owner', label: 'Owner' },
    ],
    catalogue: {
      colours: [
        { key: 'indigo', hex: '#667eea', label: 'Indigo' },
        { key: 'forest', hex: '#0ea472', label: 'Forest' },
      ],
      icons: [
        {
          group: 'general',
          label: 'General',
          choices: [
            { key: 'columns', class: 'fas fa-table-columns', label: 'Columns' },
            { key: 'rocket', class: 'fas fa-rocket', label: 'Rocket' },
          ],
        },
      ],
      emoji: [{ group: 'nature', label: 'Nature', choices: ['🌱', '🌊'] }],
      picture: { accept: 'image/png,image/jpeg', maxMb: 5, px: 256, hint: 'PNG or JPEG, up to 5 MB.' },
    },
    manageTeamsHref: null,
    invitePeopleHref: null,
    labels: LABELS,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<SpaceCreateProps> = {}): SpaceCreateProps {
  return {
    options: defaultOptions(),
    busy: false,
    error: null,
    onCreate: vi.fn(),
    onCancel: vi.fn(),
    onWorkspace: vi.fn(),
    icon,
    ...overrides,
  };
}

function draw(overrides: Partial<SpaceCreateProps> = {}) {
  return render(<SpaceCreate {...defaultProps(overrides)} />);
}

function stageTeam(id: number): void {
  fireEvent.click(screen.getByTestId('space-create-team-pick-control'));
  fireEvent.click(screen.getByTestId(`space-create-team-pick-option-${id}`));
  fireEvent.click(screen.getByTestId('space-create-team-go'));
}

function stagePerson(id: number): void {
  fireEvent.click(screen.getByTestId('space-create-person-pick-control'));
  fireEvent.click(screen.getByTestId(`space-create-person-pick-option-${id}`));
  fireEvent.click(screen.getByTestId('space-create-person-go'));
}

describe('SpaceCreate', () => {
  it('puts the name field in the preview row with a placeholder and no Name label', () => {
    draw();

    const field = screen.getByTestId('space-create-name');

    expect(screen.getByTestId('space-create-preview').contains(field)).toBe(true);
    expect(field.getAttribute('placeholder')).toBe('Name this space');
    expect(screen.queryByText('Name', { selector: 'div' })).toBeNull();
  });

  it('calls nothing and shows the message when Create is pressed with an empty name', () => {
    const onCreate = vi.fn();

    draw({ onCreate });
    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByTestId('space-create-state').textContent).toBe('A space needs a name.');
  });

  /**
   * ⚠️ THE MENUS ARE DRAWN IN FLOW, BY THE DIALOG, ONE AT A TIME — see
   * `SpaceCreate.tsx`'s `pickSelectStyles` docblock on the absolute-positioned
   * shape this replaced. These two assert the part a jsdom test can see: that
   * opening a second picker closes the first, and that a list is a SIBLING of
   * its control rather than a child of it (the containment that made the old
   * menu share the control's row height, and its stacking context).
   */
  it('closes the open menu when another picker is opened', () => {
    draw();

    fireEvent.click(screen.getByTestId('space-create-team-pick-control'));
    expect(screen.getByTestId('space-create-team-pick-list')).toBeTruthy();

    fireEvent.click(screen.getByTestId('space-create-team-role-pick-control'));

    expect(screen.queryByTestId('space-create-team-pick-list')).toBeNull();
    expect(screen.getByTestId('space-create-team-role-pick-list')).toBeTruthy();
  });

  it('draws an open menu outside its control and outside the add row', () => {
    draw();

    fireEvent.click(screen.getByTestId('space-create-team-pick-control'));

    const control = screen.getByTestId('space-create-team-pick-control');
    const list = screen.getByTestId('space-create-team-pick-list');

    expect(control.contains(list)).toBe(false);
    expect(screen.getByTestId('space-create-team-add').contains(list)).toBe(false);
  });

  it('filters an already-staged team out of its own picker', () => {
    draw();

    stageTeam(1);

    fireEvent.click(screen.getByTestId('space-create-team-pick-control'));
    expect(screen.queryByTestId('space-create-team-pick-option-1')).toBeNull();
    expect(screen.getByTestId('space-create-team-pick-option-2')).toBeTruthy();
  });

  it('filters an already-staged person out of its own picker', () => {
    draw();

    stagePerson(11);

    fireEvent.click(screen.getByTestId('space-create-person-pick-control'));
    expect(screen.queryByTestId('space-create-person-pick-option-11')).toBeNull();
    expect(screen.getByTestId('space-create-person-pick-option-12')).toBeTruthy();
  });

  it('clears both staged lists when the workspace switches', () => {
    const onWorkspace = vi.fn();

    draw({
      onWorkspace,
      options: defaultOptions({
        templates: [{ id: 7, name: 'Launch kit', description: null, parts: ['sections'] }],
      }),
    });

    stageTeam(1);
    stagePerson(11);
    fireEvent.click(screen.getByTestId('space-create-template-control'));
    fireEvent.click(screen.getByTestId('space-create-template-option-7'));
    expect(screen.getByTestId('space-create-team-1')).toBeTruthy();
    expect(screen.getByTestId('space-create-person-11')).toBeTruthy();

    fireEvent.click(screen.getByTestId('space-create-workspace-control'));
    fireEvent.click(screen.getByTestId('space-create-workspace-option-2'));

    expect(onWorkspace).toHaveBeenCalledWith(2);
    expect(screen.queryByTestId('space-create-team-1')).toBeNull();
    expect(screen.queryByTestId('space-create-person-11')).toBeNull();
  });

  it('includes template_id on the draft when a template is picked', () => {
    const onCreate = vi.fn();

    draw({
      onCreate,
      options: defaultOptions({
        templates: [{ id: 7, name: 'Launch kit', description: null, parts: ['sections'] }],
      }),
    });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'From kit' } });
    fireEvent.click(screen.getByTestId('space-create-template-control'));
    fireEvent.click(screen.getByTestId('space-create-template-option-7'));
    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'From kit', template_id: 7, tenant_id: 1 }),
    );
  });

  it('seeds the template picker from initialTemplateId without clearing it on first options paint', () => {
    const onCreate = vi.fn();

    draw({
      onCreate,
      initialTemplateId: 7,
      options: defaultOptions({
        templates: [{ id: 7, name: 'Launch kit', description: null, parts: ['sections'] }],
      }),
    });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'From kit' } });
    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'From kit', template_id: 7, tenant_id: 1 }),
    );
  });

  it('hides the template picker when the offer has none', () => {
    draw();

    expect(screen.queryByTestId('space-create-template')).toBeNull();
  });

  it('clears both staged lists again when the container hands down a different workspace in `options`', () => {
    const { rerender } = draw();

    stageTeam(1);
    expect(screen.getByTestId('space-create-team-1')).toBeTruthy();

    rerender(<SpaceCreate {...defaultProps({ options: defaultOptions({ workspaceId: 2, teams: [{ id: 3, name: 'Ops', initials: 'OP' }] }) })} />);

    expect(screen.queryByTestId('space-create-team-1')).toBeNull();
  });

  it('clears a chosen icon when an emoji is picked, and the reverse', () => {
    draw();

    fireEvent.click(screen.getByTestId('space-create-icon-rocket'));
    expect(screen.getByTestId('space-create-icon-rocket').getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByTestId('space-create-face-tab-emoji'));
    fireEvent.click(screen.getByTestId('space-create-emoji-🌱'));
    expect(screen.getByTestId('space-create-emoji-🌱').getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByTestId('space-create-face-tab-icon'));
    expect(screen.getByTestId('space-create-icon-rocket').getAttribute('aria-checked')).toBe('false');

    // And the reverse: picking the icon again clears the emoji's chosen state.
    fireEvent.click(screen.getByTestId('space-create-icon-rocket'));
    fireEvent.click(screen.getByTestId('space-create-face-tab-emoji'));
    expect(screen.getByTestId('space-create-emoji-🌱').getAttribute('aria-checked')).toBe('false');
  });

  it('clears a chosen icon when the free-text emoji field is used too', () => {
    draw();

    fireEvent.click(screen.getByTestId('space-create-icon-rocket'));
    fireEvent.click(screen.getByTestId('space-create-face-tab-emoji'));
    fireEvent.change(screen.getByTestId('space-create-emoji-own'), { target: { value: '🌊' } });

    fireEvent.click(screen.getByTestId('space-create-face-tab-icon'));
    expect(screen.getByTestId('space-create-icon-rocket').getAttribute('aria-checked')).toBe('false');
  });

  it('refuses a 21st staged team', () => {
    draw({ options: defaultOptions({ teams: manyTeams(21) }) });

    for (let id = 1; id <= MAX_GRANTS; id += 1) {
      stageTeam(id);
    }

    expect(screen.getAllByTestId(/^space-create-team-\d+$/)).toHaveLength(MAX_GRANTS);

    // The 21st is refused: the add row's own picker still offers it (it was
    // never staged), but pressing Create's own "Add" must not stage it.
    fireEvent.click(screen.getByTestId('space-create-team-pick-control'));
    fireEvent.click(screen.getByTestId('space-create-team-pick-option-21'));
    fireEvent.click(screen.getByTestId('space-create-team-go'));

    expect(screen.getAllByTestId(/^space-create-team-\d+$/)).toHaveLength(MAX_GRANTS);
    expect(screen.queryByTestId('space-create-team-21')).toBeNull();
  });

  it('calls onCreate with just name and visibility when a single-workspace reader touches nothing else', () => {
    const onCreate = vi.fn();

    draw({ onCreate, options: defaultOptions({ workspaces: [] }) });
    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'A new board' } });
    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith({ name: 'A new board', visibility: 'private' });
  });

  it('calls onCreate with exactly the draft shape — {id, role} only for every staged team/member', () => {
    const onCreate = vi.fn();

    draw({ onCreate });
    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Launch board' } });
    stageTeam(1);
    stagePerson(11);

    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith({
      name: 'Launch board',
      visibility: 'private',
      tenant_id: 1,
      teams: [{ id: 1, role: 'editor' }],
      members: [{ id: 11, role: 'editor' }],
    });
  });

  it('the untouched add row posts editor — memberRoles[0] is the security control, not a client-side search', () => {
    const onCreate = vi.fn();

    draw({ onCreate });
    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Launch board' } });
    // Never touches `space-create-person-role-pick`.
    stagePerson(11);
    fireEvent.click(screen.getByTestId('space-create-go'));

    const draft = onCreate.mock.calls[0][0];

    expect(draft.members).toEqual([{ id: 11, role: 'editor' }]);
  });

  it("draws a staged team's own server-computed initials, not a client-recomputed one", () => {
    draw({ options: defaultOptions({ teams: [{ id: 5, name: 'Special Ops', initials: 'XY' }] }) });

    stageTeam(5);

    expect(screen.getByTestId('space-create-team-5').textContent).toContain('XY');
  });

  it('normalises a bare six-digit hex value before it is sent', () => {
    const onCreate = vi.fn();

    draw({ onCreate });
    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Launch board' } });
    fireEvent.change(screen.getByTestId('space-create-color-custom'), { target: { value: '667eea' } });
    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ color: '#667eea' }));
  });

  it('refuses a hex value that still does not match after normalising, rather than sending it raw', () => {
    const onCreate = vi.fn();

    draw({ onCreate });
    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Launch board' } });
    fireEvent.change(screen.getByTestId('space-create-color-custom'), { target: { value: 'not-a-colour' } });
    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty('color');
  });

  it('draws no empty-state link without both an href and onNavigate', () => {
    const onNavigate = vi.fn();

    // An href with nobody to hand it to.
    draw({ options: defaultOptions({ teams: [], people: [], manageTeamsHref: '/workspace/teams', invitePeopleHref: '/workspace/people' }) });
    expect(screen.queryByTestId('space-create-team-manage')).toBeNull();
    expect(screen.queryByTestId('space-create-person-manage')).toBeNull();

    // A container ready to navigate, with nowhere the server offered to send it.
    draw({ onNavigate, options: defaultOptions({ teams: [], people: [] }) });
    expect(screen.queryByTestId('space-create-team-manage')).toBeNull();
    expect(screen.queryByTestId('space-create-person-manage')).toBeNull();

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("draws the empty-state links and hands the server's own href to onNavigate", () => {
    const onNavigate = vi.fn();

    draw({
      onNavigate,
      options: defaultOptions({
        teams: [],
        people: [],
        manageTeamsHref: '/workspace/teams?workspace=1',
        invitePeopleHref: '/workspace/people?workspace=1',
      }),
    });

    fireEvent.click(screen.getByTestId('space-create-team-manage'));
    expect(onNavigate).toHaveBeenCalledWith('/workspace/teams?workspace=1');

    fireEvent.click(screen.getByTestId('space-create-person-manage'));
    expect(onNavigate).toHaveBeenCalledWith('/workspace/people?workspace=1');
  });

  it("draws the container's error verbatim", () => {
    draw({ error: 'That workspace is not yours.' });

    expect(screen.getByTestId('space-create-state').textContent).toBe('That workspace is not yours.');
  });

  it('disables Create while busy, and does not call onCreate', () => {
    const onCreate = vi.fn();

    draw({ onCreate, busy: true });

    const button = screen.getByTestId('space-create-go');

    expect(button.hasAttribute('disabled')).toBe(true);

    fireEvent.click(button);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('offers the picture tab only when the container gave it a file input', () => {
    draw();
    expect(screen.queryByTestId('space-create-face-tab-image')).toBeNull();

    draw({ picturePicker: <span data-testid="picker-slot" />, picture: { url: null }, onRemovePicture: vi.fn() });
    expect(screen.getAllByTestId('space-create-face-tab-image').length).toBeGreaterThan(0);
  });

  it('draws the staged picture in the live preview, ahead of a chosen emoji — SpaceGlyph precedence', () => {
    draw({
      picturePicker: <span data-testid="picker-slot" />,
      picture: { url: 'blob:staged' },
      onRemovePicture: vi.fn(),
    });

    fireEvent.click(screen.getByTestId('space-create-face-tab-emoji'));
    fireEvent.click(screen.getByTestId('space-create-emoji-🌱'));

    expect(screen.getByTestId('identity-preview-image')).toBeTruthy();
    expect(screen.queryByTestId('identity-preview-emoji')).toBeNull();
  });

  it('sends no picture field in the draft — the create request is JSON and takes no file', () => {
    const onCreate = vi.fn();

    draw({
      onCreate,
      picturePicker: <span data-testid="picker-slot" />,
      picture: { url: 'blob:staged' },
      onRemovePicture: vi.fn(),
      options: defaultOptions({ workspaces: [] }),
    });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'A new board' } });
    fireEvent.click(screen.getByTestId('space-create-go'));

    expect(onCreate).toHaveBeenCalledWith({ name: 'A new board', visibility: 'private' });
  });

  // Matching on a glyph's CLASS as well as its label is proven in
  // `FacePicker.test.tsx`, against a fixture whose label does not contain the
  // word. What this proves is the wiring: the field exists under THIS
  // dialog's own prefix and filters this dialog's own grid.
  it('searches the icon grid under this dialog\'s own prefix', () => {
    draw();

    fireEvent.change(screen.getByTestId('space-create-face-search'), { target: { value: 'rocket' } });

    expect(screen.getByTestId('space-create-icon-rocket')).toBeTruthy();
    expect(screen.queryByTestId('space-create-icon-columns')).toBeNull();
  });

  it('leaves Create enabled when not busy', () => {
    draw({ busy: false });

    expect(screen.getByTestId('space-create-go').hasAttribute('disabled')).toBe(false);
  });
});
