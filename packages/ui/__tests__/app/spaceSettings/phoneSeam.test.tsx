/**
 * The phone's space-settings seam (`spaceSettings/phone.tsx`): inside the
 * provider a dropdown hands its choices to the host's native menu, the Tabs
 * rows draw a switch, and a section is one line with its verbs behind "⋯".
 * Outside it every pane draws as before (the panes' own suites).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AccessRoster, type AccessRosterProps } from '../../../components/app/AccessRoster';
import { InlineSelect } from '../../../components/app/spaceSettings/InlineSelect';
import { SectionsPane, type SectionsPaneProps } from '../../../components/app/spaceSettings/SectionsPane';
import { ViewTabsPane } from '../../../components/app/spaceSettings/ViewTabsPane';
import { SpaceSettingsPhoneProvider, type PhoneActionsArgs, type PhoneMenuArgs, type SpaceSettingsPhone } from '../../../components/app/spaceSettings/phone';
import { Select } from '../../../components/settings/Select';

const icon = (glyph: string): React.ReactNode => <span aria-hidden data-glyph={glyph} />;
const OPTIONS = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }];

/** A host whose menu is a row of buttons, one per option, so a test can "pick" one. */
function host(): SpaceSettingsPhone & { menu: NonNullable<SpaceSettingsPhone['menu']>; actions: NonNullable<SpaceSettingsPhone['actions']> } {
  return {
    menu: vi.fn(({ label, options, onChange, children }: PhoneMenuArgs) => (
      <div data-menu={label}>
        {children}
        {options.map((one) => <button key={one.value} data-testid={`menu-${label}-${one.value}`} onClick={() => onChange(one.value)} />)}
      </div>
    )),
    actions: vi.fn(({ label, items, children }: PhoneActionsArgs) => (
      <div data-actions={label}>
        {children}
        {items.map((one) => <button key={one.key} data-testid={`action-${one.key}`} disabled={one.disabled} onClick={one.onPress} />)}
      </div>
    )),
  };
}

describe('a dropdown inside the phone provider', () => {
  it('Select hands its options to the menu, and the pick reaches onChange', () => {
    const phone = host();
    const onChange = vi.fn();

    render(<SpaceSettingsPhoneProvider value={phone}><Select label="Visitors" value="a" options={OPTIONS} onChange={onChange} /></SpaceSettingsPhoneProvider>);
    fireEvent.click(screen.getByTestId('menu-Visitors-b'));

    expect(onChange).toHaveBeenCalledWith('b');
    expect(phone.menu).toHaveBeenCalledWith(expect.objectContaining({ label: 'Visitors', value: 'a', options: OPTIONS }));
  });

  it('InlineSelect does the same', () => {
    const phone = host();
    const onChange = vi.fn();

    render(<SpaceSettingsPhoneProvider value={phone}><InlineSelect accessibilityLabel="Type" value="a" options={OPTIONS} onChange={onChange} /></SpaceSettingsPhoneProvider>);
    fireEvent.click(screen.getByTestId('menu-Type-b'));

    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('a member role in the roster is picked through the menu and writes the role', () => {
    const phone = host();
    const onMemberRole = vi.fn();
    const roles = [{ value: 'editor', label: 'Editor' }, { value: 'viewer', label: 'Viewer' }];
    const props: AccessRosterProps = {
      canManage: true, visibilityValue: 'private', visibilityChoices: roles,
      members: [{ id: 2, name: 'Jamie', initials: 'J', avatar: null, role: 'editor', roleLabel: 'Editor', locked: false }],
      teams: [], assignable: [], grantableTeams: [], memberRoles: roles, addMemberRoles: roles, teamRoles: roles,
      emptyMembers: '', emptyTeams: '', lockedNote: '', manageHref: null, busy: false, error: null,
      labels: { whoCanSee: 'Who', members: 'Members', teams: 'Teams', copyLink: 'Copy', publishManage: 'Manage', addMember: 'Add someone', addTeam: 'Add a team', role: 'Role', add: 'Add', removeMember: 'Remove', revokeTeam: 'Revoke' },
      onVisibility: vi.fn(), onAddMember: vi.fn(), onMemberRole, onRemoveMember: vi.fn(), onAddTeam: vi.fn(), onTeamRole: vi.fn(), onRevokeTeam: vi.fn(),
      onCopyLink: vi.fn(), onNavigate: vi.fn(), icon,
    };

    render(<SpaceSettingsPhoneProvider value={phone}><AccessRoster {...props} /></SpaceSettingsPhoneProvider>);
    // The member row's picker is the one inside `access-member-2`.
    fireEvent.click(screen.getByTestId('access-member-2').querySelector('[data-testid="menu-Role-viewer"]') as HTMLElement);

    expect(onMemberRole).toHaveBeenCalledWith(2, 'viewer');
    // The add button is a 44pt target on the phone.
    expect(screen.getByTestId('access-member-go').style.width).toBe('44px');
  });
});

describe('Tabs inside the phone provider', () => {
  it('an optional row is a switch reading "shown"; a fixed row keeps its chip', () => {
    const onToggle = vi.fn();
    const rows = [
      { key: 'board', label: 'Board', icon: 'fa-table-columns', fixed: true, on: true },
      { key: 'notes', label: 'Notes', icon: 'fa-note-sticky', fixed: false, on: false },
    ];
    const text = { heading: 'Tabs', hint: '', offHint: '', alwaysShown: 'Always shown', toggle: 'Show' };

    render(<SpaceSettingsPhoneProvider value={{}}><ViewTabsPane rows={rows} text={text} icon={icon} onToggle={onToggle} testID="tabs" /></SpaceSettingsPhoneProvider>);

    expect(screen.getByText('Always shown')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Notes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Notes' }));

    expect(onToggle).toHaveBeenCalledWith('notes');
  });
});

describe('Sections inside the phone provider', () => {
  const text = {
    heading: 'Sections', hint: '', moveUp: 'Up', moveDown: 'Down', colour: 'Colour', nameLabel: 'Name', doneChip: 'Done', toggleDone: 'Toggle done',
    deleteHint: '', delete: 'Delete', empty: '', newPlaceholder: 'New', add: 'Add', note: { open: 'Description', add: 'Add description', placeholder: '' },
  };
  const base = (over: Partial<SectionsPaneProps> = {}): SectionsPaneProps => ({
    rows: [{ id: 1, name: 'To do', colour: { hex: '#667eea', colored: true }, isDone: false, description: '' }],
    canEdit: true, text, colourText: { dialog: 'Colour', custom: 'Custom' }, palette: [], defaultColour: '#667eea',
    caps: { sectionName: 60, labelName: 60, fieldName: 60, choiceLabel: 60, publishTitle: 60, description: 100 },
    openColour: null, editingNote: null, draft: { name: '', isDone: false }, icon,
    onMove: vi.fn(), onRename: vi.fn(), onColour: vi.fn(), onToggleDone: vi.fn(), onDelete: vi.fn(), onNoteOpen: vi.fn(), onNoteSave: vi.fn(),
    onNoteCancel: vi.fn(), onDraft: vi.fn(), onAdd: vi.fn(), onColourOpen: vi.fn(), onColourClose: vi.fn(), testID: 'sections', ...over,
  });

  it('folds the verbs behind one menu and runs them', () => {
    const props = base();

    render(<SpaceSettingsPhoneProvider value={host()}><SectionsPane {...props} /></SpaceSettingsPhoneProvider>);

    expect(screen.queryByTestId('sections-done-1')).toBeNull();
    expect(screen.queryByTestId('sections-up-1')).toBeNull();
    fireEvent.click(screen.getByTestId('action-delete'));
    fireEvent.click(screen.getByTestId('action-colour'));

    expect(props.onDelete).toHaveBeenCalledWith(1);
    expect(props.onColourOpen).toHaveBeenCalledWith('section-1', 'tasks-section-colour-1');
  });

  it('keeps the inline controls when the host gives no actions (Android)', () => {
    render(<SpaceSettingsPhoneProvider value={{}}><SectionsPane {...base()} /></SpaceSettingsPhoneProvider>);

    expect(screen.getByTestId('sections-done-1')).toBeTruthy();
  });
});
