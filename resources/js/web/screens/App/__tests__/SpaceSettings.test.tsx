/**
 * The container's own decisions — everything `SpaceSettingsView` (Tier A)
 * cannot make for itself: which endpoint a write goes to and in what shape,
 * the RELOAD/QUIET/REPAINT split, the confirm dialog, the flash, the tab's
 * hash/sessionStorage memory, and `window.TASKS_SPACE_ID`.
 *
 * ⚠️ `SpaceSettingsView` IS MOCKED, DELIBERATELY. A parallel batch is still
 * polishing `SectionsPane.tsx`, `LabelsPane.tsx` and `SpaceSettingsView.tsx`
 * themselves — every one of those already has its OWN `__tests__` file under
 * `resources/js/ui/app/spaceSettings/__tests__/`, which is where a click
 * through the real colour popover or the real tab strip belongs. This file
 * tests the container in isolation from a tree that is moving under it,
 * through a small stand-in that exposes every callback prop as a button and
 * every value prop through a captured-props hook. The four ids the real tab
 * panes carry (`tasks-section-list`, `tasks-label-list`, `tasks-field-list`,
 * `tasks-tabs-list`, `tasks-publish-url`) are reproduced on the stand-in's own
 * markup because the container's hash-resolution walks the real DOM for them.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Trash.test.tsx`
 * and `Profile.test.tsx` do — `AppBarPage` portals into them and draws
 * nothing when they are absent.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit, reload, captured } = vi.hoisted(() => ({
  visit: vi.fn(),
  reload: vi.fn(),
  captured: { current: null as unknown },
}));

vi.mock('@inertiajs/react', () => ({ router: { visit, reload } }));

vi.mock('@piju/ui/components/app/spaceSettings/SpaceSettingsView', () => ({
  SpaceSettingsView: (props: Record<string, unknown>) => {
    captured.current = props;

    const p = props as unknown as {
      openColour: string | null;
      onColourOpen: (key: string, domId: string) => void;
      onColourClose: (domId: string, restoreFocus: boolean) => void;
      renderCustom: (hex: string, onPick: (hex: string) => void) => React.ReactElement;
      onSectionColour: (id: number, value: { hex: string; colored: boolean | null }) => void;
      onSectionDelete: (id: number) => void;
      onSectionsDraft: (patch: Record<string, unknown>) => void;
      onSectionAdd: () => void;
      onLabelRename: (id: number, name: string) => void;
      onLabelColour: (id: number, value: { hex: string; colored: boolean | null }) => void;
      onShareSave: () => void;
      onShareRegenerate: () => void;
      onSpaceDelete: () => void;
      onSelectTab: (key: string, moveFocus: boolean) => void;
      onSectionNoteSave: (id: number, next: string) => void;
      onFieldChoices: (id: number, choices: Array<{ label: string; colour: { hex: string; colored: boolean | null } }>) => void;
    };

    return (
      <div data-testid="mock-view">
        {/* Reproduces the real panes' own ids, which the container's hash lookup reads off the real DOM. */}
        <div data-settings-pane="sections" id="tasks-section-list" />
        <div data-settings-pane="labels" id="tasks-label-list" />
        <div data-settings-pane="fields" id="tasks-field-list" />
        <div data-settings-pane="tabs" id="tasks-tabs-list" />
        <div data-settings-pane="share" id="tasks-publish-url" />
        <button data-testid="section-colour-clear" onClick={() => p.onSectionColour(1, { hex: '#000000', colored: false })} />
        <button data-testid="section-delete" onClick={() => p.onSectionDelete(1)} />
        <button data-testid="section-draft-name" onClick={() => p.onSectionsDraft({ name: 'A new section' })} />
        <button data-testid="section-add" onClick={() => p.onSectionAdd()} />
        <button data-testid="label-colour" onClick={() => p.onLabelColour(5, { hex: '#222222', colored: null })} />
        <button data-testid="label-rename" onClick={() => p.onLabelRename(5, 'New name')} />
        <button data-testid="share-save" onClick={() => p.onShareSave()} />
        <button data-testid="share-regenerate" onClick={() => p.onShareRegenerate()} />
        <button data-testid="section-note-save" onClick={() => p.onSectionNoteSave(1, 'A new description')} />
        {/* "Small" renamed to "Tiny" — one label gone, which is what raises the confirm. */}
        <button
          data-testid="field-choices-rename"
          onClick={() =>
            p.onFieldChoices(9, [
              { label: 'Tiny', colour: { hex: '#111111', colored: false } },
              { label: 'Medium', colour: { hex: '#111111', colored: false } },
            ])
          }
        />
        <button data-testid="space-delete" onClick={() => p.onSpaceDelete()} />
        <button data-testid="select-fields-tab" onClick={() => p.onSelectTab('fields', false)} />
        <button data-testid="open-colour" onClick={() => p.onColourOpen('section-1', 'tasks-section-colour-1')} />
        <button data-testid="close-colour" onClick={() => p.onColourClose('tasks-section-colour-1', true)} />
        <button data-testid="dot-button" data-colour-open="" id="tasks-section-colour-1" />
        <button data-testid="outside-button" />
        {p.openColour !== null && (
          <div id="tasks-colour-pop" data-testid="test-colour-pop">
            <button data-testid="pop-inner-button" onClick={() => {}} />
            {p.renderCustom('#3b82f6', (hex) => p.onSectionColour(1, { hex, colored: true }))}
          </div>
        )}
      </div>
    );
  },
}));

vi.mock('../../../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import { askConfirm } from '../../../chrome/confirmStore';
import SpaceSettings from '../SpaceSettings';

type SpaceSettingsProps = React.ComponentProps<typeof SpaceSettings>;

const TEXT: SpaceSettingsProps['text'] = {
  page: { settings: 'Settings', back: 'Space' },
  sections: {
    heading: 'Sections',
    hint: 'Sections hint',
    moveUp: 'Move up',
    moveDown: 'Move down',
    colour: 'Colour',
    nameLabel: 'Section name',
    doneChip: 'Done section',
    toggleDone: 'Toggle done',
    deleteHint: 'Delete this section',
    delete: 'Delete',
    empty: 'No sections',
    newPlaceholder: 'New section',
    add: 'Add',
    note: { open: 'Description', add: 'Add a description', placeholder: 'Say what this is for' },
  },
  labels: {
    heading: 'Labels',
    hint: 'Labels hint',
    colour: 'Colour',
    nameLabel: 'Label name',
    orgWide: 'Organisation-wide',
    empty: 'No labels',
    add: 'Add',
    newPlaceholder: 'New label',
    delete: 'Delete',
  },
  fields: {
    heading: 'Custom fields',
    hint: 'Fields hint',
    templatesHint: 'Templates hint',
    nameLabel: 'Field name',
    namePlaceholder: 'Field name',
    typeLabel: 'Field type',
    empty: 'No fields',
    choicesLabel: 'Choices',
    colour: 'Colour',
    addChoice: 'Add a choice',
    add: 'Add',
    clearColour: 'Clear colour',
    delete: 'Delete',
  },
  colour: { custom: 'Custom colour', dialog: 'Colour' },
  viewTabs: {
    heading: 'Tabs',
    hint: 'Tabs hint',
    offHint: 'Off hint',
    alwaysShown: 'Always shown',
    toggle: 'Toggle',
  },
  share: {
    heading: 'Publish',
    hint: 'Publish hint',
    securityNote: 'Security note',
    addressLabel: 'Address',
    copy: 'Copy',
    open: 'Open',
    viewLabel: 'View',
    viewHint: 'View hint',
    titleLabel: 'Title',
    titleHint: 'Title hint',
    showAssignees: 'Show assignees',
    showAssigneesHint: 'Show assignees hint',
    showCompleted: 'Show completed',
    passphraseLabel: 'Passphrase',
    passphrasePlaceholder: 'Passphrase placeholder',
    lockedOn: 'Locked',
    lockedOff: 'Not locked',
    passphraseClear: 'Clear passphrase',
    publishDo: 'Publish',
    saveLabel: 'Save',
    dangerZone: 'Danger zone',
    regenerateHint: 'Regenerate hint',
    regenerate: 'Regenerate',
    regenerateGo: 'Re-issue the address',
    revokeGo: 'Take it off the web',
    regenerateConfirm: 'Regenerate the address?',
    revoke: 'Revoke',
    revokeConfirm: 'Revoke the address?',
    saved: 'Publish settings saved.',
    regenerated: 'The address was regenerated.',
    revoked: 'The board is no longer published.',
    copied: 'Address copied.',
    copyFailed: 'Could not copy the address.',
    neverSeen: 'Never seen',
  },
  space: {
    heading: 'Space',
    hint: 'Space hint',
    dangerZone: 'Danger zone',
    archiveHint: 'Archive hint',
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
    go: 'Yes, go ahead',
    section: 'Delete this section?',
    sectionCost: 'Every task in it goes too.',
    label: 'Delete this label?',
    labelCost: 'It comes off every task carrying it.',
    field: 'Delete this field?',
    fieldCost: 'Its stored answers go too.',
    space: 'Delete this board?',
    spaceBody: 'Everything on it goes too.',
    choicesGone: 'Some answers will disappear',
    choicesGoneBody: 'These tasks will lose their answer:',
    choicesGoneGo: 'Yes, remove them',
  },
  warn: { needsChoices: 'A select field needs at least one choice.', saveFailed: 'That did not save.' },
};

function baseProps(over: Partial<SpaceSettingsProps> = {}): SpaceSettingsProps {
  return {
    title: 'Demo space — Settings',
    url: '/spaces/3-demo-space/settings',
    flash: null,
    appShell: true,
    bodyClass: 'tasks-page',
    space: { id: 3, name: 'Demo space', isPersonal: false, isDemo: false, archived: false },
    backHref: '/spaces/3-demo-space',
    crumb: 'Demo space',
    visibilityLabel: 'Team',
    canEdit: true,
    canManage: true,
    tabs: [
      { key: 'sections', label: 'Sections', icon: 'fa-table-columns' },
      { key: 'labels', label: 'Labels', icon: 'fa-tag' },
      { key: 'fields', label: 'Custom fields', icon: 'fa-list-check' },
      { key: 'tabs', label: 'Tabs', icon: 'fa-table-cells-large' },
      { key: 'share', label: 'Publish', icon: 'fa-globe' },
      { key: 'space', label: 'Space', icon: 'fa-sliders' },
    ],
    sections: [{ id: 1, name: 'Doing', colour: { hex: '#3b82f6', colored: true }, isDone: false, description: '' }],
    labels: [{ id: 5, name: 'Old name', colour: { hex: '#111111', colored: null }, orgWide: false }],
    fields: [
      {
        id: 9,
        name: 'Effort',
        type: 'select',
        typeLabel: 'Select',
        isSelect: true,
        choices: [
          { label: 'Small', colour: { hex: '#111111', colored: false } },
          { label: 'Medium', colour: { hex: '#111111', colored: false } },
        ],
      },
    ],
    fieldTypes: [
      { value: 'text', label: 'Text' },
      { value: 'select', label: 'Select' },
    ],
    fieldTemplates: [],
    viewTabs: [],
    publication: {
      url: 'https://piju.test/p/abc123',
      view: 'list',
      title: '',
      showAssignees: false,
      showCompleted: false,
      locked: false,
      seen: 'Never seen',
    },
    publishViews: [{ value: 'list', label: 'List' }],
    palette: [{ hex: '#667eea', label: 'Indigo' }],
    defaultColour: '#667eea',
    caps: { sectionName: 120, labelName: 60, fieldName: 60, choiceLabel: 60, publishTitle: 160, description: 1000 },
    text: TEXT,
    ...over,
  };
}

/** What the confirmation dialog was asked, and what it answers next. */
const askedWith: Array<Record<string, unknown>> = [];
let agreed = true;

/** What the product's flash was told, in order. */
let said: SaidFlash[];

/** Every request `fetch` saw, and the queued answers it gives back, in order. */
const calls: Array<{ url: string; body: unknown }> = [];
const answers: Array<{ status: number; body: unknown }> = [];

function queue(status: number, body: unknown): void {
  answers.push({ status, body });
}

function draw(over: Partial<SpaceSettingsProps> = {}) {
  return render(<SpaceSettings {...baseProps(over)} />);
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';

  visit.mockClear();
  reload.mockClear();
  captured.current = null;
  askedWith.length = 0;
  agreed = true;
  said = captureFlashes();
  calls.length = 0;
  answers.length = 0;

  window.sessionStorage.clear();
  window.location.hash = '';

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(init.body as string) });

      const next = answers.shift() ?? { status: 200, body: { success: true } };

      return new Response(JSON.stringify(next.body), { status: next.status, headers: { 'Content-Type': 'application/json' } });
    })
  );

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, assign: vi.fn(), hash: '' },
  });

  vi.mocked(askConfirm).mockReset();
  vi.mocked(askConfirm).mockImplementation((options) => {
    askedWith.push(options as Record<string, unknown>);

    return Promise.resolve(agreed);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the surface', () => {
  it('wears tasks-shell tasks-shell--page as its own root class', () => {
    const { container } = draw();

    expect(container.querySelector('.tasks-shell.tasks-shell--page')).toBeTruthy();
  });
});

describe('window.TASKS_SPACE_ID', () => {
  it('is set on mount and deleted on unmount', () => {
    const { unmount } = draw();

    expect((window as unknown as { TASKS_SPACE_ID?: number }).TASKS_SPACE_ID).toBe(3);

    unmount();

    expect((window as unknown as { TASKS_SPACE_ID?: number }).TASKS_SPACE_ID).toBeUndefined();
  });
});

describe('a section colour save', () => {
  it('posts {color: null} when the picked value is explicitly colourless', async () => {
    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('section-colour-clear'));
    });

    expect(calls).toEqual([{ url: '/sections/1/colour', body: { color: null } }]);
  });
});

describe('a section delete', () => {
  it('asks TasksConfirm first and posts only once the reader agrees', async () => {
    agreed = false;
    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('section-delete'));
    });

    expect(askedWith).toHaveLength(1);
    expect(askedWith[0].title).toBe(TEXT.confirm.section);
    expect(calls).toEqual([]);

    agreed = true;

    await act(async () => {
      fireEvent.click(screen.getByTestId('section-delete'));
    });

    expect(calls).toEqual([{ url: '/sections/1/delete', body: {} }]);
    expect(visit).toHaveBeenCalledWith(window.location.href, expect.objectContaining({ preserveState: true, preserveUrl: true }));
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('a refused label save', () => {
  it('flashes and puts both the name and the colour back to the last accepted values', async () => {
    draw();

    // Accept a colour change first, so the "last accepted" baseline is not the initial props.
    await act(async () => {
      fireEvent.click(screen.getByTestId('label-colour'));
    });

    expect((captured.current as { data: { labels: SpaceSettingsProps['labels'] } }).data.labels[0]).toMatchObject({
      name: 'Old name',
      colour: { hex: '#222222', colored: null },
    });

    // Now a rename that the server refuses.
    queue(200, { success: false, error: 'Somebody else changed this label.' });

    await act(async () => {
      fireEvent.click(screen.getByTestId('label-rename'));
    });

    const row = (captured.current as { data: { labels: SpaceSettingsProps['labels'] } }).data.labels[0];

    expect(row.name).toBe('Old name');
    expect(row.colour).toEqual({ hex: '#222222', colored: null });
    expect(said).toEqual([{ message: 'Somebody else changed this label.', status: 'danger' }]);
  });
});

describe('a successful section add', () => {
  it('calls router.visit, never router.reload, and empties the draft on success', async () => {
    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('section-draft-name'));
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('section-add'));
    });

    expect(calls).toEqual([{ url: '/spaces/3/sections', body: { name: 'A new section', is_done_section: false } }]);
    expect(reload).not.toHaveBeenCalled();
    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit.mock.calls[0]?.[0]).toBe(window.location.href);

    const options = visit.mock.calls[0]?.[1] as { preserveState: boolean; preserveScroll: boolean; preserveUrl: boolean; onSuccess: () => void };

    expect(options.preserveState).toBe(true);
    expect(options.preserveScroll).toBe(true);
    expect(options.preserveUrl).toBe(true);

    await act(async () => {
      options.onSuccess();
    });

    const draft = (captured.current as { sectionsDraft: { name: string; isDone: boolean } }).sectionsDraft;

    expect(draft).toEqual({ name: '', isDone: false });
  });
});

describe('the tab strip', () => {
  it('prefers a #tasks-field-list hash over a remembered tab, and writes it to sessionStorage', () => {
    window.sessionStorage.setItem('tasks-settings-tab', 'labels');
    window.location.hash = '#tasks-field-list';

    draw();

    expect((captured.current as { active: string }).active).toBe('fields');
    expect(window.sessionStorage.getItem('tasks-settings-tab')).toBe('fields');
  });

  it('reads focusHash when the page URL has no fragment — the settings modal never changes location', () => {
    window.sessionStorage.setItem('tasks-settings-tab', 'labels');
    window.location.hash = '';

    draw({ focusHash: '#tasks-publish-url' });

    expect((captured.current as { active: string }).active).toBe('share');
    expect(window.sessionStorage.getItem('tasks-settings-tab')).toBe('share');
  });

  it('remembers a selection across a re-render', async () => {
    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('select-fields-tab'));
    });

    expect((captured.current as { active: string }).active).toBe('fields');
    expect(window.sessionStorage.getItem('tasks-settings-tab')).toBe('fields');
  });
});

describe('a publish save', () => {
  it('repaints in place, with no visit, and carries the previous "seen" sentence forward', async () => {
    queue(200, {
      success: true,
      publication: {
        url: 'https://piju.test/p/abc123',
        view: 'list',
        title: 'Demo space',
        showAssignees: true,
        showCompleted: false,
        locked: false,
        lastViewedAt: null,
      },
    });

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('share-save'));
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/spaces/3/publish');
    expect(visit).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    const publication = (captured.current as { data: { publication: SpaceSettingsProps['publication'] } }).data.publication;

    expect(publication?.showAssignees).toBe(true);
    // ⚠️ NOT RECOMPUTED, AND NOT IN THE ANSWER — carried forward from what was there before.
    expect(publication?.seen).toBe('Never seen');
    expect(said.at(-1)).toEqual({ message: 'Publish settings saved.', status: 'success' });
  });
});

describe('deleting the board', () => {
  it('assigns /spaces once the reader agrees and the server accepts', async () => {
    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-delete'));
    });

    expect(calls).toEqual([{ url: '/spaces/3/delete', body: {} }]);
    expect(window.location.assign).toHaveBeenCalledWith('/spaces');
  });
});

describe('renaming a choice such that an answer is lost (BLOCKING 6)', () => {
  it('puts the label boxes back when the reader declines, and sends nothing', async () => {
    agreed = false;

    draw();

    const before = (captured.current as { fieldChoicesResetKeys?: Record<number, number> }).fieldChoicesResetKeys ?? {};

    await act(async () => {
      fireEvent.click(screen.getByTestId('field-choices-rename'));
    });

    // The question was asked, and named the answer that would go.
    expect(askedWith).toHaveLength(1);
    expect(askedWith[0].costs).toEqual(['Small']);

    // ⚠️ NOTHING WAS SENT, AND THE BOXES WERE PUT BACK. Blade answers a decline
    // with `window.location.reload()` — "the reload is what puts it back"
    // (`space-settings.js:640-644`). Round 6 gave `confirmThen` the `onCancel`
    // branch this screen had been working around, so the restore happens HERE,
    // on the decline, rather than unconditionally before the question.
    expect(calls).toEqual([]);

    const after = (captured.current as { fieldChoicesResetKeys?: Record<number, number> }).fieldChoicesResetKeys ?? {};

    expect((after[9] ?? 0)).toBeGreaterThan(before[9] ?? 0);

    // And the array the screen holds still says what the server says.
    const fields = (captured.current as { data: { fields: Array<{ choices: Array<{ label: string }> }> } }).data.fields;

    expect(fields[0].choices.map((choice) => choice.label)).toEqual(['Small', 'Medium']);
  });

  /**
   * ⚠️ ONCE, NOT TWICE — THE WHOLE POINT OF THE `onCancel` BRANCH.
   *
   * This screen used to call `reseedChoices` unconditionally BEFORE asking,
   * and `saveFieldChoices` bumps the same counter on the way through, so a
   * reader who agreed bumped it TWICE: the stored labels went back into the
   * boxes while the dialog was still open, and the typed ones returned only
   * once the save landed. The boxes flinched at a reader who had not yet said
   * anything, and would say yes.
   *
   * With the restore moved onto `onCancel`, the agreeing path bumps exactly
   * once. Asserting the COUNT is what makes this test fail against the old
   * arrangement — both spellings end at the same labels, so comparing the
   * labels alone cannot tell them apart.
   */
  it('re-seeds the boxes exactly once when the reader agrees, and never before the question', async () => {
    agreed = true;

    draw();

    const before = (captured.current as { fieldChoicesResetKeys?: Record<number, number> }).fieldChoicesResetKeys ?? {};

    await act(async () => {
      fireEvent.click(screen.getByTestId('field-choices-rename'));
    });

    const after = (captured.current as { fieldChoicesResetKeys?: Record<number, number> }).fieldChoicesResetKeys ?? {};

    expect((after[9] ?? 0) - (before[9] ?? 0)).toBe(1);

    expect(calls).toEqual([
      {
        url: '/fields/9/update',
        body: {
          name: 'Effort',
          options: [
            { label: 'Tiny', color: null },
            { label: 'Medium', color: null },
          ],
        },
      },
    ]);

    const fields = (captured.current as { data: { fields: Array<{ choices: Array<{ label: string }> }> } }).data.fields;

    expect(fields[0].choices.map((choice) => choice.label)).toEqual(['Tiny', 'Medium']);
  });
});

describe('re-issuing the published address', () => {
  it('asks in the danger tone, exactly as space-publish.js does for both of its questions', async () => {
    agreed = false;

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('share-regenerate'));
    });

    // ⚠️ `tone: 'danger'` IS NOT DECORATION — `seams.ts`'s own docblock: it
    // paints the agreeing button brick AND focuses the way OUT, so a held
    // Return cannot invalidate every link already sent.
    expect(askedWith[0].tone).toBe('danger');
  });
});

describe('a section description', () => {
  it('closes the editor first and paints what was typed, before the answer comes back', async () => {
    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('section-note-save'));
    });

    expect(calls).toEqual([{ url: '/sections/1/description', body: { description: 'A new description' } }]);
    expect((captured.current as { editingNote: number | null }).editingNote).toBeNull();
  });

  it('puts the stored description back — and still closes — when the write is refused', async () => {
    queue(422, { success: false, message: 'Somebody else deleted this section.' });

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('section-note-save'));
    });

    const sections = (captured.current as { data: { sections: Array<{ description: string }> } }).data.sections;

    // ⚠️ `section-note.js:236-250`: closed first, painted optimistically, and
    // the stored text painted back on a refusal. Leaving the editor open with
    // a red toast beside it — what this screen used to do — left the reader no
    // way to close it but typing the old words back.
    expect(sections[0].description).toBe('');
    expect((captured.current as { editingNote: number | null }).editingNote).toBeNull();
    expect(said.at(-1)?.status).toBe('danger');
  });
});

describe('colour popover dismiss & custom colour input', () => {
  it('keeps the popover open when clicking inside #tasks-colour-pop and on custom input', async () => {
    draw();

    fireEvent.click(screen.getByTestId('open-colour'));
    expect(screen.getByTestId('test-colour-pop')).toBeTruthy();

    // Clicking inside the popover does NOT close it
    fireEvent.click(screen.getByTestId('pop-inner-button'));
    expect(screen.queryByTestId('test-colour-pop')).toBeTruthy();

    // The custom input is wrapped in the .tasks-identity-swatch--custom label
    const customLabel = screen.getByTitle(TEXT.colour.custom);
    expect(customLabel.className).toContain('tasks-identity-swatch--custom');
    const colorInput = customLabel.querySelector('input[type="color"]') as HTMLInputElement;
    expect(colorInput).toBeTruthy();

    // Clicking the custom input does NOT close the popover
    fireEvent.click(colorInput);
    expect(screen.queryByTestId('test-colour-pop')).toBeTruthy();

    // Changing the custom colour fires the write
    await act(async () => {
      fireEvent.change(colorInput, { target: { value: '#10b981' } });
    });
    expect(calls).toEqual([{ url: '/sections/1/colour', body: { color: '#10b981' } }]);

    // Clicking the dot itself does not close in capture phase
    fireEvent.click(screen.getByTestId('dot-button'));
    expect(screen.queryByTestId('test-colour-pop')).toBeTruthy();

    // Clicking outside closes the popover
    fireEvent.click(screen.getByTestId('outside-button'));
    expect(screen.queryByTestId('test-colour-pop')).toBeNull();
  });

  it('closes on Escape and returns focus to the dot', () => {
    draw();

    const dot = screen.getByTestId('dot-button');
    const focusSpy = vi.spyOn(dot, 'focus');

    fireEvent.click(screen.getByTestId('open-colour'));
    expect(screen.getByTestId('test-colour-pop')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('test-colour-pop')).toBeNull();
    expect(focusSpy).toHaveBeenCalled();
  });
});
