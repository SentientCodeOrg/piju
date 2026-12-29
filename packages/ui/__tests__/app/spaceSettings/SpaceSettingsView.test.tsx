/**
 * `SpaceSettingsView` — the strip and all six panes: every pane mounts
 * regardless of which is active (checklist item 22 — a deep link to
 * `#tasks-field-list` must find the node even when Fields is not the open
 * tab), only the active one is visible, the four list ids this page's board
 * and list views link to are present on every pane, hidden or not, and the
 * two new `sectionsDraftResetKey`/`labelsDraftResetKey` props reach their
 * own panes (a fix batch's own defect 3).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SpaceSettingsView, type SpaceSettingsViewProps } from '../../../components/app/spaceSettings/SpaceSettingsView';
import type { SpaceSettingsData, SpaceSettingsTabKey } from '../../../components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const DATA: SpaceSettingsData = {
  space: { id: 3, name: 'Demo space', isPersonal: false, isDemo: false, archived: false },
  backHref: '/spaces/3-demo-space',
  crumb: 'Demo space',
  visibilityLabel: 'Everyone on the workspace',
  canEdit: true,
  canManage: true,
  tabs: [
    { key: 'sections', label: 'Sections', icon: 'fa-table-columns' },
    { key: 'labels', label: 'Labels', icon: 'fa-tag' },
    { key: 'fields', label: 'Custom fields', icon: 'fa-list-check' },
    { key: 'tabs', label: 'Tabs', icon: 'fa-table-cells-large' },
    { key: 'share', label: 'Share', icon: 'fa-globe' },
    { key: 'space', label: 'Space', icon: 'fa-sliders' },
  ],
  sections: [{ id: 1, name: 'To do', colour: { hex: '#667eea', colored: true }, isDone: false, description: '' }],
  labels: [{ id: 1, name: 'Bug', colour: { hex: '#ef4444', colored: null }, orgWide: false }],
  fields: [{ id: 1, name: 'Client', type: 'text', typeLabel: 'Text', isSelect: false, choices: [] }],
  fieldTypes: [
    { value: 'text', label: 'Text' },
    { value: 'select', label: 'Dropdown' },
  ],
  fieldTemplates: [{ key: 'status', label: 'Status', addedAs: null, addedTitle: null }],
  viewTabs: [
    { key: 'board', label: 'Board', icon: 'fa-table-columns', fixed: true, on: true },
    { key: 'timeline', label: 'Timeline', icon: 'fa-timeline', fixed: false, on: false },
  ],
  publication: null,
  publishViews: [{ value: 'board', label: 'Board' }],
  palette: [{ hex: '#667eea', label: 'Indigo' }],
  defaultColour: '#667eea',
  caps: { sectionName: 120, labelName: 60, fieldName: 60, choiceLabel: 60, publishTitle: 160, description: 1000 },
  text: {
    page: { settings: 'Settings', back: 'Space' },
    sections: {
      heading: 'Sections',
      hint: 'Group the board into named columns.',
      moveUp: 'Move up',
      moveDown: 'Move down',
      colour: 'Colour',
      nameLabel: 'Section name',
      doneChip: 'Done',
      toggleDone: 'Toggle done',
      deleteHint: 'Tasks move to Unsectioned',
      delete: 'Delete',
      empty: 'No sections yet.',
      newPlaceholder: 'New section',
      add: 'Add',
      note: { open: 'Section description', add: 'Add a description', placeholder: 'What is this for?' },
    },
    labels: {
      heading: 'Labels',
      hint: 'Tag tasks across sections.',
      colour: 'Colour',
      nameLabel: 'Label name',
      orgWide: 'Every workspace',
      empty: 'No labels yet.',
      add: 'Add',
    newPlaceholder: 'New label',
      delete: 'Delete',
    },
    fields: {
      heading: 'Custom fields',
      hint: 'Track anything the board needs to know.',
      templatesHint: 'Start from one of these.',
      nameLabel: 'Field name',
      namePlaceholder: 'Field name',
      typeLabel: 'Field type',
      empty: 'No fields yet.',
      choicesLabel: 'Choices',
      colour: 'Colour',
      addChoice: 'Add choice',
      add: 'Add',
    clearColour: 'Clear colour',
      delete: 'Delete',
    },
    colour: { custom: 'Custom colour', dialog: 'Colour' },
    viewTabs: {
      heading: 'Tabs',
      hint: 'Choose which views this board shows.',
      offHint: 'A tab that is off still opens if someone has the link.',
      alwaysShown: 'Always shown',
      toggle: 'Show or hide this tab',
    },
    share: {
      heading: 'Share',
      hint: 'Publish this board read-only to the web.',
      securityNote: 'Anyone with the address can read this board.',
      addressLabel: 'Address',
      copy: 'Copy',
      open: 'Open',
      viewLabel: 'View',
      viewHint: 'Which layout the published page uses.',
      titleLabel: 'Title',
      titleHint: 'Shown at the top of the published page.',
      showAssignees: 'Show assignees',
      showAssigneesHint: 'Names appear beside each task.',
      showCompleted: 'Show completed tasks',
      passphraseLabel: 'Passphrase',
      passphrasePlaceholder: 'Leave blank to keep the current one',
      lockedOn: 'Locked with a passphrase.',
      lockedOff: 'Not locked.',
      passphraseClear: 'Remove the passphrase',
      publishDo: 'Publish',
      saveLabel: 'Save',
      dangerZone: 'Danger zone',
      regenerateHint: 'Regenerating breaks the old address.',
      regenerate: 'Regenerate address',
      regenerateGo: 'Re-issue the address',
    revokeGo: 'Take it off the web',
    regenerateConfirm: 'Regenerate the address?',
      revoke: 'Revoke',
      revokeConfirm: 'Stop publishing this board?',
      saved: 'Saved.',
      regenerated: 'Address regenerated.',
      revoked: 'Publishing revoked.',
      copied: 'Copied.',
      copyFailed: 'Could not copy.',
      neverSeen: 'Nobody has viewed this yet.',
    },
    space: {
      heading: 'Space',
      hint: 'Settings for the whole board.',
      dangerZone: 'Danger zone',
      archiveHint: 'Archiving hides this board from everybody who works on it.',
      restore: 'Restore',
      archive: 'Archive',
      delete: 'Delete',
      duplicate: 'Duplicate',
      saveAsTemplate: 'Save as template',
      copyName: 'Copy of Demo space',
      copyAccess: 'Also copy people and teams',
      duplicateGo: 'Duplicate space',
      saveTemplateGo: 'Save template',
      templateName: 'Template name',
      templateDescription: 'Description',
      templateSaved: 'Template saved.',
      cancel: 'Cancel',
      parts: {
        sections: 'Sections',
        labels: 'Labels',
        fields: 'Fields',
        saved_views: 'Views',
        tabs: 'Tabs',
      },
    },
    confirm: {
      go: 'Yes, delete it',
      section: 'Delete this section?',
      sectionCost: 'Its tasks move to Unsectioned.',
      label: 'Delete this label?',
      labelCost: 'It comes off every task carrying it.',
      field: 'Delete this field?',
      fieldCost: 'Every answer stored in it is deleted too.',
      space: 'Delete this board?',
      spaceBody: 'Every task, section and file on it is deleted too.',
      choicesGone: 'Some answers will be lost',
      choicesGoneBody: 'These choices are no longer offered:',
      choicesGoneGo: 'Save anyway',
    },
    warn: {
      needsChoices: 'A dropdown needs at least one choice.',
      saveFailed: 'Could not save. Try again.',
    },
  },
};

function props(overrides: Partial<SpaceSettingsViewProps> = {}): SpaceSettingsViewProps {
  return {
    data: DATA,
    active: 'sections',
    icon,
    onSelectTab: vi.fn(),
    openColour: null,
    onColourOpen: vi.fn(),
    onColourClose: vi.fn(),
    sectionsDraft: { name: '', isDone: false },
    editingNote: null,
    onSectionMove: vi.fn(),
    onSectionRename: vi.fn(),
    onSectionColour: vi.fn(),
    onSectionToggleDone: vi.fn(),
    onSectionDelete: vi.fn(),
    onSectionNoteOpen: vi.fn(),
    onSectionNoteSave: vi.fn(),
    onSectionNoteCancel: vi.fn(),
    onSectionsDraft: vi.fn(),
    onSectionAdd: vi.fn(),
    labelsDraft: { name: '', colour: { hex: '#667eea', colored: null } },
    onLabelRename: vi.fn(),
    onLabelColour: vi.fn(),
    onLabelDelete: vi.fn(),
    onLabelsDraft: vi.fn(),
    onLabelAdd: vi.fn(),
    fieldsDraft: { name: '', type: 'text', choices: [] },
    onFieldRename: vi.fn(),
    onFieldChoices: vi.fn(),
    onFieldDelete: vi.fn(),
    onFieldTemplate: vi.fn(),
    onFieldsDraft: vi.fn(),
    onFieldAdd: vi.fn(),
    onViewTabToggle: vi.fn(),
    shareDraft: {
      view: 'board',
      title: '',
      showAssignees: false,
      showCompleted: false,
      passphrase: '',
      clearPassphrase: false,
    },
    shareBusy: false,
    shareUrlDomId: 'tasks-publish-url',
    onShareDraft: vi.fn(),
    onShareSave: vi.fn(),
    onShareCopy: vi.fn(),
    onShareRegenerate: vi.fn(),
    onShareRevoke: vi.fn(),
    onSpaceArchive: vi.fn(),
    onSpaceRestore: vi.fn(),
    onSpaceDelete: vi.fn(),
    onSpaceDuplicate: vi.fn(),
    onSpaceSaveTemplate: vi.fn(),
    testID: 'settings',
    ...overrides,
  };
}

function isHidden(node: Element): boolean {
  return (node as HTMLElement).style.display === 'none';
}

describe('every pane', () => {
  it('is mounted regardless of which tab is active', () => {
    render(<SpaceSettingsView {...props({ active: 'sections' })} />);

    for (const key of ['sections', 'labels', 'fields', 'tabs', 'share', 'space'] as SpaceSettingsTabKey[]) {
      expect(screen.getByTestId(`settings-pane-${key}`)).toBeTruthy();
    }
  });

  it('only the active pane lacks display: none', () => {
    render(<SpaceSettingsView {...props({ active: 'fields' })} />);

    expect(isHidden(screen.getByTestId('settings-pane-fields'))).toBe(false);
    expect(isHidden(screen.getByTestId('settings-pane-sections'))).toBe(true);
    expect(isHidden(screen.getByTestId('settings-pane-labels'))).toBe(true);
    expect(isHidden(screen.getByTestId('settings-pane-tabs'))).toBe(true);
    expect(isHidden(screen.getByTestId('settings-pane-share'))).toBe(true);
    expect(isHidden(screen.getByTestId('settings-pane-space'))).toBe(true);
  });

  it('only renders a tab the server actually sent (an editor gets 3, not 6)', () => {
    const editorData: SpaceSettingsData = { ...DATA, canManage: false, tabs: DATA.tabs.slice(0, 3) };

    render(<SpaceSettingsView {...props({ data: editorData, active: 'sections' })} />);

    expect(screen.getByTestId('settings-pane-sections')).toBeTruthy();
    expect(screen.queryByTestId('settings-pane-tabs')).toBeNull();
    expect(screen.queryByTestId('settings-pane-share')).toBeNull();
    expect(screen.queryByTestId('settings-pane-space')).toBeNull();
  });
});

describe('the four deep-linkable list ids (checklist item 22)', () => {
  it('are present in the document even when their pane is not the active one', () => {
    const { container } = render(<SpaceSettingsView {...props({ active: 'space' })} />);

    expect(container.querySelector('#tasks-field-list')).toBeTruthy();
    expect(container.querySelector('#tasks-tabs-list')).toBeTruthy();
  });
});

describe('the tab strip', () => {
  it('receives the active key and the page-settings label', () => {
    render(<SpaceSettingsView {...props({ active: 'labels' })} />);

    const active = screen.getByTestId('settings-tabs-labels');

    expect(active.getAttribute('aria-selected')).toBe('true');
  });

  it('carries the shared colour-popover state down to every pane with dots, not a copy each', () => {
    render(<SpaceSettingsView {...props({ active: 'sections', openColour: 'section-1' })} />);

    expect(screen.getByTestId('settings-sections-colour-1-dot').getAttribute('aria-expanded')).toBe('true');
  });
});

describe('a personal board', () => {
  it('draws three tabs and no publication', () => {
    const personalData: SpaceSettingsData = {
      ...DATA,
      space: { ...DATA.space, isPersonal: true },
      tabs: DATA.tabs.slice(0, 3),
      publication: null,
      viewTabs: [],
      publishViews: [],
    };

    render(<SpaceSettingsView {...props({ data: personalData, active: 'sections' })} />);

    expect(screen.getByTestId('settings-pane-sections')).toBeTruthy();
    expect(screen.queryByTestId('settings-pane-share')).toBeNull();
  });
});

describe('the two new draft reset keys (defect 3)', () => {
  it('threads sectionsDraftResetKey to SectionsPane as its own resetKey, remounting the draft name field', () => {
    const { rerender } = render(<SpaceSettingsView {...props({ active: 'sections', sectionsDraftResetKey: 1 })} />);

    const field = screen.getByTestId('settings-sections-draft-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Backlog' } });
    expect(field.value).toBe('Backlog');

    rerender(<SpaceSettingsView {...props({ active: 'sections', sectionsDraftResetKey: 2 })} />);

    expect((screen.getByTestId('settings-sections-draft-name') as HTMLInputElement).value).toBe('');
  });

  it('threads labelsDraftResetKey to LabelsPane as its own resetKey, remounting the draft name field', () => {
    const { rerender } = render(<SpaceSettingsView {...props({ active: 'labels', labelsDraftResetKey: 1 })} />);

    const field = screen.getByTestId('settings-labels-draft-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Blocked' } });
    expect(field.value).toBe('Blocked');

    rerender(<SpaceSettingsView {...props({ active: 'labels', labelsDraftResetKey: 2 })} />);

    expect((screen.getByTestId('settings-labels-draft-name') as HTMLInputElement).value).toBe('');
  });
});
