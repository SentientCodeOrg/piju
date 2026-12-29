/**
 * `NotePane` — the four kinds, plus the render-prop/plain-node escape
 * hatches for the things Tier A cannot draw (the rich editor's
 * server-rendered chrome, the note's own rendered Markdown, and now the
 * filing row's `<select>`), exercised with props and callbacks only.
 */

import { act, render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NotePane, type NoteEditor, type NotePaneData, type NotePaneNote, type NotePaneProps } from '../../components/app/NotePane';
import { richLabels } from '../../../../resources/js/ui/app/__tests__/richLabels';
import { TokensProvider } from '@piju/ui/tokens';
import { palette, defaultAccent } from '../../../../resources/js/tokens';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function editor(overrides: Partial<NoteEditor> = {}): NoteEditor {
  return {
    chrome: {
      box: 'tasks-note-box',
      value: 'tasks-note-body',
      placeholder: 'Write it down',
      label: 'Note',
      bubble: true,
      mentions: true,
      taskLinks: true,
      rows: 16,
    },
    labels: richLabels(),
    seededHtml: '<p>Body</p>',
    markdown: 'Body',
    boxId: 'tasks-note-box',
    valueId: 'tasks-note-body',
    saveUrl: '/notes/9/update',
    createUrl: null,
    peopleUrl: '/notes/people',
    linksUrl: '/notes/links',
    noteUrlTemplate: '/notes/{id}',
    deleteUrlTemplate: '/notes/{id}/delete',
    filing: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<NotePaneProps> = {}): NotePaneProps {
  const pane: NotePaneData = {
    kind: 'pick',
    note: null,
    editor: null,
    live: null,
    pick: { title: 'Pick a note to read it', hint: 'Start a note with the + above.' },
    compose: null,
  };

  return {
    pane,
    compose: null,
    selectedBoardId: null,
    stateLine: undefined,
    labels: {
      readOnly: 'Read only',
      titleLabel: 'Title',
      titlePlaceholder: 'What is this about?',
      delete: 'Delete note',
      workspaceLabel: 'Workspace',
      workspaceHint: 'This only moves where the note is created.',
      workspacePickFilter: 'Type to narrow this list…',
      workspaceNoMatch: 'No space by that name.',
    },
    icon,
    onSelectBoard: vi.fn(),
    onPin: vi.fn(),
    onDelete: vi.fn(),
    onShare: vi.fn(),
    onCopy: vi.fn(),
    onReshare: vi.fn(),
    onUnshare: vi.fn(),
    editor: null,
    folderSelect: null,
    readBody: vi.fn((html: string) => <div data-testid="read-body-content">{html}</div>),
    testID: 'note-pane',
    ...overrides,
  };
}

/** Open the ⋯ menu, where Move to folder, Open window, History, Save as template and Delete live. */
function openMore(): void {
  fireEvent.click(screen.getByTestId('note-pane-more-toggle'));
}

describe('this component never draws its own "back to list" link', () => {
  it('the container owns it — see this file\'s own docblock', () => {
    render(<NotePane {...defaultProps()} />);

    expect(screen.queryByTestId('note-pane-back')).toBeNull();
  });
});

describe('kind: pick', () => {
  it('draws the title and the hint', () => {
    render(<NotePane {...defaultProps()} />);

    expect(screen.getByTestId('note-pane-pick-title').textContent).toBe('Pick a note to read it');
    expect(screen.getByTestId('note-pane-pick-hint').textContent).toBe('Start a note with the + above.');
  });

  it('draws no hint when canWrite is false — hint is null', () => {
    render(
      <NotePane
        {...defaultProps({
          pane: { kind: 'pick', note: null, editor: null, live: null, pick: { title: 'There are no notes yet.', hint: null }, compose: null },
        })}
      />
    );

    expect(screen.queryByTestId('note-pane-pick-hint')).toBeNull();
  });
});

describe('kind: compose', () => {
  function composeProps(overrides: Partial<NotePaneProps> = {}): NotePaneProps {
    return defaultProps({
      pane: { kind: 'compose', note: null, editor: editor({ createUrl: '/spaces/3/notes' }), live: null, pick: null, compose: null },
      ...overrides,
    });
  }

  it('draws the title field UNCONTROLLED, wearing data-note-title itself, with no change callback of its own', () => {
    render(<NotePane {...composeProps()} />);

    const input = screen.getByTestId('note-pane-title-input');
    // `TextInput` now forwards `dataSet` directly (see this file's own docblock) — no wrapper `View` needed.
    expect(input.getAttribute('data-note-title')).toBe('');
    // Uncontrolled: typing into it does not need (and has no) a React handler.
    fireEvent.change(input, { target: { value: 'Kickoff' } });
    expect((input as HTMLInputElement).value).toBe('Kickoff');
  });

  it('draws whatever ReactNode the container hands it as the editor, and nothing else draws a box', () => {
    render(<NotePane {...composeProps({ editor: <div data-testid="stub-editor">hosted</div> })} />);

    expect(screen.getByTestId('stub-editor').textContent).toBe('hosted');
  });

  it('draws no editor slot when pane.editor is null, even if a node was handed in', () => {
    render(
      <NotePane
        {...composeProps({
          pane: { kind: 'compose', note: null, editor: null, live: null, pick: null, compose: null },
          editor: <div data-testid="stub-editor" />,
        })}
      />
    );

    expect(screen.queryByTestId('note-pane-editor-host')).toBeNull();
  });

  it('draws no board picker when compose is null (an ordinary, non-spanning board)', () => {
    render(<NotePane {...composeProps({ compose: null })} />);

    expect(screen.queryByTestId('note-pane-boards')).toBeNull();
  });

  it('draws ONE control, not one chip per board, and shows the selected board as its current value', () => {
    const onSelectBoard = vi.fn();

    render(
      <NotePane
        {...composeProps({
          compose: {
            boards: [
              { id: 3, name: 'Marketing', url: '/spaces/3', workspace: null, tenantId: null, personal: false },
              { id: 7, name: 'Ops', url: '/spaces/7', workspace: null, tenantId: null, personal: false },
            ],
          },
          selectedBoardId: 7,
          onSelectBoard,
        })}
      />
    );

    // One combobox trigger for the whole picker — no per-board row exists
    // until the list is opened.
    expect(screen.queryAllByTestId(/^note-pane-boards-panel-row-/)).toHaveLength(0);
    const trigger = screen.getByTestId('note-pane-boards-control');
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger.textContent).toContain('Ops');

    fireEvent.click(trigger);
    expect(screen.getByTestId('note-pane-boards-list').getAttribute('role')).toBe('listbox');
    fireEvent.click(screen.getByTestId('note-pane-boards-panel-row-3'));
    expect(onSelectBoard).toHaveBeenCalledWith(3);
  });

  it('groups spaces under their own workspace heading, with "My tasks" first and under none', () => {
    render(
      <NotePane
        {...composeProps({
          compose: {
            boards: [
              { id: 1, name: 'My tasks', url: '/spaces/1', workspace: null, tenantId: null, personal: true },
              { id: 3, name: 'Marketing', url: '/spaces/3', workspace: 'Alessandro', tenantId: 10, personal: false },
              { id: 4, name: 'Design', url: '/spaces/4', workspace: 'Alessandro', tenantId: 10, personal: false },
              { id: 7, name: 'Ops', url: '/spaces/7', workspace: 'Refood', tenantId: 20, personal: false },
            ],
          },
          selectedBoardId: 1,
        })}
      />
    );

    fireEvent.click(screen.getByTestId('note-pane-boards-control'));

    const rows = screen.getAllByRole('button').filter((node) => node.getAttribute('data-testid')?.startsWith('note-pane-boards-panel-row-'));
    expect(rows.map((node) => node.textContent)).toEqual(['My tasks', 'Marketing', 'Design', 'Ops']);
    expect(screen.getByTestId('note-pane-boards-panel-group-10').textContent).toBe('Alessandro');
    expect(screen.getByTestId('note-pane-boards-panel-group-20').textContent).toBe('Refood');
    // The personal group draws no heading of its own.
    expect(screen.queryByTestId('note-pane-boards-panel-group-personal')).toBeNull();
    // Checked, since it is the currently selected board.
    expect(screen.getByTestId('note-pane-boards-panel-row-1').getAttribute('aria-pressed')).toBe('true');
  });

  it('past eight spaces the list gains a search box that narrows it', () => {
    const onSelectBoard = vi.fn();
    const boards = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      name: i === 8 ? 'Sentient OS' : `Board ${i + 1}`,
      url: `/spaces/${i + 1}`,
      workspace: null,
      tenantId: null,
      personal: false,
    }));

    render(<NotePane {...composeProps({ compose: { boards }, selectedBoardId: 1, onSelectBoard })} />);

    fireEvent.click(screen.getByTestId('note-pane-boards-control'));
    const search = screen.getByTestId('note-pane-boards-panel-filter');
    fireEvent.change(search, { target: { value: 'senti' } });
    expect(
      screen.queryAllByTestId(/^note-pane-boards-panel-row-\d+$/).map((node) => node.getAttribute('data-testid'))
    ).toEqual(['note-pane-boards-panel-row-9']);
    fireEvent.click(screen.getByTestId('note-pane-boards-panel-row-9'));
    expect(onSelectBoard).toHaveBeenCalledWith(9);
  });

  it('closes the list on Escape without picking anything', () => {
    render(
      <NotePane
        {...composeProps({
          compose: {
            boards: [
              { id: 3, name: 'Marketing', url: '/spaces/3', workspace: null, tenantId: null, personal: false },
              { id: 7, name: 'Ops', url: '/spaces/7', workspace: null, tenantId: null, personal: false },
            ],
          },
          selectedBoardId: 3,
        })}
      />
    );

    const trigger = screen.getByTestId('note-pane-boards-control');

    fireEvent.click(trigger);
    expect(screen.getByTestId('note-pane-boards-list')).toBeTruthy();

    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByTestId('note-pane-boards-list')).toBeNull();
  });

  it('stands the board picker down once pane.compose.locked is true — notes.js:934', () => {
    const onSelectBoard = vi.fn();

    render(
      <NotePane
        {...composeProps({
          pane: { kind: 'compose', note: null, editor: editor(), live: null, pick: null, compose: { locked: true } },
          compose: { boards: [{ id: 3, name: 'Marketing', url: '/spaces/3', workspace: null, tenantId: null, personal: false }] },
          selectedBoardId: 3,
          onSelectBoard,
        })}
      />
    );

    const trigger = screen.getByTestId('note-pane-boards-control');
    expect(trigger.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(trigger);
    expect(screen.queryByTestId('note-pane-boards-list')).toBeNull();
    expect(onSelectBoard).not.toHaveBeenCalled();
  });

  it('draws the state line from plain props, not a DOM write target', () => {
    render(<NotePane {...composeProps({ stateLine: { text: 'Saving…', bad: false } })} />);

    expect(screen.getByTestId('note-pane-state').textContent).toBe('Saving…');
  });

  it('F13 — draws the workspace label and hint around the board picker, both previously unread', () => {
    render(
      <NotePane
        {...composeProps({
          compose: { boards: [{ id: 3, name: 'Marketing', url: '/spaces/3', workspace: null, tenantId: null, personal: false }] },
          selectedBoardId: 3,
        })}
      />
    );

    expect(screen.getByTestId('note-pane-where').textContent).toContain('Workspace');
    expect(screen.getByTestId('note-pane-where').textContent).toContain('This only moves where the note is created.');
  });

  it('F13 — draws no workspace label/hint when compose is null', () => {
    render(<NotePane {...composeProps({ compose: null })} />);

    expect(screen.queryByTestId('note-pane-where')).toBeNull();
  });

  it('F8 — draws no delete control until pane.compose.locked is true', () => {
    render(<NotePane {...composeProps({ pane: { kind: 'compose', note: null, editor: editor(), live: null, pick: null, compose: { locked: false } } })} />);

    expect(screen.queryByTestId('note-pane-compose-delete')).toBeNull();
  });

  it('F8 — draws the delete control once pane.compose.locked is true, wearing data-note-compose-delete, and fires onDelete', () => {
    const onDelete = vi.fn();

    render(
      <NotePane
        {...composeProps({
          pane: { kind: 'compose', note: null, editor: editor(), live: null, pick: null, compose: { locked: true } },
          onDelete,
        })}
      />
    );

    const bin = screen.getByTestId('note-pane-compose-delete');
    expect(bin.getAttribute('data-note-compose-delete')).toBe('');

    fireEvent.click(bin);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('draws the filing row from pane.editor.filing, with the container-built select slotted in', () => {
    render(
      <NotePane
        {...composeProps({
          pane: {
            kind: 'compose',
            note: null,
            editor: editor({
              filing: {
                folders: [{ id: 5, name: 'Roadmap' }],
                value: null,
                newLabel: 'Or a new shelf',
                selectLabel: 'Folder',
                placeholder: 'Or a new shelf',
                sharedNote: 'Shared',
                sharedConfirm: 'This folder is shared. Continue?',
              },
            }),
            live: null,
            pick: null,
            compose: null,
          },
          folderSelect: <select data-testid="stub-select" />,
        })}
      />
    );

    expect(screen.getByTestId('note-pane-filing')).toBeTruthy();
    expect(screen.getByTestId('stub-select')).toBeTruthy();
    const newField = screen.getByTestId('note-pane-filing-new');
    expect(newField.getAttribute('data-note-folder-new')).toBe('');
    expect(newField.getAttribute('placeholder')).toBe('Or a new shelf');
  });

  it('draws no filing row when pane.editor.filing is null', () => {
    render(<NotePane {...composeProps({ pane: { kind: 'compose', note: null, editor: editor({ filing: null }), live: null, pick: null, compose: null } })} />);

    expect(screen.queryByTestId('note-pane-filing')).toBeNull();
  });

  it('seeds the hidden Markdown save target from pane.editor.markdown, by its own id', () => {
    const { container } = render(<NotePane {...composeProps({ pane: { kind: 'compose', note: null, editor: editor({ markdown: 'Some **body**' }), live: null, pick: null, compose: null } })} />);

    const hidden = container.querySelector('#tasks-note-body') as HTMLTextAreaElement;
    expect(hidden).toBeTruthy();
    expect(hidden.value).toBe('Some **body**');
  });
});

/** The Share menu's "Share publicly…" row: opens the publish panel. */
function openSharePanel(): void {
  fireEvent.click(screen.getByTestId('note-pane-share-toggle'));
  fireEvent.click(screen.getByTestId('note-pane-share-publish'));
}

/** The share panel's vocabulary. This view holds no sentences of its own. */
function shareWords(): NonNullable<NotePaneNote['shareLabels']> {
  return {
    title: 'Share',
    hint: 'Put this on the web.',
    security: 'Treat it like a password.',
    share: 'Share',
    save: 'Save',
    address: 'Public address',
    open: 'Open',
    copy: 'Copy address',
    copied: 'Address copied',
    pageTitle: 'Title on the page',
    showAuthors: 'Show who wrote it',
    showAuthorsHint: 'Off by default.',
    followLinks: 'Let links work',
    followLinksHint: 'Only within what you shared.',
    passphrase: 'Passphrase',
    passphrasePlaceholder: 'Leave empty to keep it',
    passphraseClear: 'Remove the passphrase',
    lockedOn: 'A passphrase is asked for.',
    lockedOff: 'No passphrase.',
    regenerate: 'New address',
    regenerateConfirm: 'Issue a new address?',
    revoke: 'Stop sharing',
    revokeConfirm: 'Stop sharing this?',
    neverSeen: 'Nobody has opened it yet.',
  };
}

describe('kind: read', () => {
  function readProps(overrides: Partial<NotePaneProps> = {}): NotePaneProps {
    return defaultProps({
      pane: {
        kind: 'read',
        note: {
          id: 41,
          title: 'Kickoff notes',
          html: '<p>Agreed to ship Friday.</p>',
          when: '05/09/2026',
          editedBy: 'Last edited by Marco',
          pinned: false,
          canWrite: false,
          labels: [{ id: 1, name: 'Priority', color: '#dc4a4f' }],
          folderName: null,
          fromTask: null,
          workspace: null,
          deleteForm: { action: '/notes/41/delete', confirm: 'Delete this note?' },
          pinForm: { action: '/notes/41/pin', label: 'Pin to the top' },
          backlinks: [],
          backlinksLabel: 'Linked from',
          contents: [],
          contentsLabel: 'Contents',
          canShare: false,
          share: null,
          shareLabels: null,
        },
        editor: null,
        live: null,
        pick: null,
        compose: null,
      },
      ...overrides,
    });
  }

  it('D9: a read pane with a `viewer` draws the container\'s box in place of the read body, keeping the read-only line', () => {
    const base = readProps();
    const viewer = { chrome: {}, labels: {}, boxId: 'b', valueId: 'v' } as unknown as NonNullable<NotePaneData['viewer']>;

    render(<NotePane {...readProps({ pane: { ...base.pane, viewer }, editor: <div data-testid="stub-box" /> })} />);

    expect(screen.getByTestId('stub-box')).toBeTruthy();
    expect(screen.queryByTestId('read-body-content')).toBeNull();
    expect(screen.getByTestId('note-pane-readonly')).toBeTruthy();
  });

  it('D9: with no viewer the read body is drawn and a handed-in box is not', () => {
    render(<NotePane {...readProps({ editor: <div data-testid="stub-box" /> })} />);

    expect(screen.getByTestId('read-body-content')).toBeTruthy();
    expect(screen.queryByTestId('stub-box')).toBeNull();
  });

  it('draws the title as read-only text, not a field', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.getByTestId('note-pane-title-read').textContent).toBe('Kickoff notes');
    expect(screen.queryByTestId('note-pane-title-input')).toBeNull();
  });

  it('prints editedBy AS GIVEN, never recomposed — contract §2', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.getByTestId('note-pane-edited-by').textContent).toBe('Last edited by Marco');
  });

  it('draws no pin/delete tools for a reader who cannot write', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.queryByTestId('note-pane-pin')).toBeNull();
    expect(screen.queryByTestId('note-pane-delete')).toBeNull();
  });

  it('draws Download and Print in one Share menu, in a row the print stylesheet hides (D7)', () => {
    const onDownload = vi.fn();
    const onDownloadDocx = vi.fn();
    const onDownloadOdt = vi.fn();
    const onPrint = vi.fn();
    const labels = { ...readProps().labels, share: 'Share', download: 'Download Markdown', downloadDocx: 'Download Word', downloadOdt: 'Download ODT', print: 'Print note' };

    render(<NotePane {...readProps({ onDownload, onDownloadDocx, onDownloadOdt, onPrint, labels })} />);

    expect(screen.queryByTestId('note-pane-share-menu')).toBeNull();
    expect(screen.getByTestId('note-pane-share-toggle').closest('[data-print="hide"]')).not.toBeNull();

    for (const [label, act] of [['Download Markdown', onDownload], ['Download Word', onDownloadDocx], ['Download ODT', onDownloadOdt], ['Print note', onPrint]] as const) {
      fireEvent.click(screen.getByTestId('note-pane-share-toggle'));
      fireEvent.click(screen.getByLabelText(label));
      expect(act).toHaveBeenCalledTimes(1);
      // A pick closes the menu.
      expect(screen.queryByTestId('note-pane-share-menu')).toBeNull();
    }
  });

  it('draws no ⋯ menu when it would hold nothing', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.queryByTestId('note-pane-more-toggle')).toBeNull();
  });

  it('draws no Share menu when nothing would be in it', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.queryByTestId('note-pane-share-toggle')).toBeNull();
  });

  it('draws Open in new window only with onOpenWindow (desktop), for a reader who cannot write too', () => {
    const onOpenWindow = vi.fn();

    const { unmount } = render(<NotePane {...readProps()} />);
    expect(screen.queryByTestId('note-pane-open-window')).toBeNull();
    unmount();

    render(<NotePane {...readProps({ onOpenWindow, labels: { ...readProps().labels, openWindow: 'Open in new window' } })} />);
    openMore();
    fireEvent.click(screen.getByLabelText('Open in new window'));
    expect(onOpenWindow).toHaveBeenCalledTimes(1);
  });

  it('draws Download as RTF only with onDownloadRtf, and presses it', () => {
    const onDownloadRtf = vi.fn();
    const labels = { ...readProps().labels, downloadRtf: 'Download as RTF' };

    const { unmount } = render(<NotePane {...readProps({ labels })} />);
    expect(screen.queryByTestId('note-pane-share-toggle')).toBeNull();
    unmount();

    render(<NotePane {...readProps({ onDownloadRtf, labels })} />);
    fireEvent.click(screen.getByTestId('note-pane-share-toggle'));
    fireEvent.click(screen.getByLabelText('Download as RTF'));
    expect(onDownloadRtf).toHaveBeenCalledTimes(1);
  });

  // ⚠️ RTF pictures do not render in Apple's apps: the container answers `rtfLosesImages` as the menu opens.
  it('leaves RTF out when the container says the live body holds an image, keeps it otherwise', () => {
    const labels = { ...readProps().labels, downloadRtf: 'Download as RTF', print: 'Print note' };
    let loses = false;
    render(<NotePane {...readProps({ onDownloadRtf: vi.fn(), onPrint: vi.fn(), labels, rtfLosesImages: () => loses })} />);
    const toggle = screen.getByTestId('note-pane-share-toggle');

    fireEvent.click(toggle);
    expect(screen.queryByLabelText('Download as RTF')).not.toBeNull();
    fireEvent.click(toggle);

    loses = true;
    fireEvent.click(toggle);
    expect(screen.queryByLabelText('Download as RTF')).toBeNull();
    expect(screen.queryByLabelText('Print note')).not.toBeNull();
  });

  it('Escape shuts the Share menu', () => {
    render(<NotePane {...readProps({ onDownload: vi.fn(), labels: { ...readProps().labels, download: 'Download Markdown' } })} />);
    const toggle = screen.getByTestId('note-pane-share-toggle');

    fireEvent.click(toggle);
    expect(screen.queryByTestId('note-pane-share-menu')).not.toBeNull();
    fireEvent.keyDown(toggle, { key: 'Escape' });
    expect(screen.queryByTestId('note-pane-share-menu')).toBeNull();
  });

  it('draws History only with onHistory, and presses it (D2)', () => {
    const onHistory = vi.fn();

    const { unmount } = render(<NotePane {...readProps({ labels: { ...readProps().labels, history: 'History' } })} />);
    expect(screen.queryByTestId('note-pane-history')).toBeNull();
    unmount();

    render(<NotePane {...readProps({ onHistory, labels: { ...readProps().labels, history: 'History' } })} />);
    openMore();
    fireEvent.click(screen.getByLabelText('History'));
    expect(onHistory).toHaveBeenCalledTimes(1);
  });

  it('draws Save as template only with onSaveTemplate, and presses it (D3)', () => {
    const onSaveTemplate = vi.fn();
    const labels = { ...readProps().labels, saveTemplate: 'Save as template…' };

    const { unmount } = render(<NotePane {...readProps({ labels })} />);
    expect(screen.queryByTestId('note-pane-save-template')).toBeNull();
    unmount();

    render(<NotePane {...readProps({ onSaveTemplate, labels })} />);
    openMore();
    fireEvent.click(screen.getByLabelText('Save as template…'));
    expect(onSaveTemplate).toHaveBeenCalledTimes(1);
  });

  it('draws Copy note link only with onCopyLink, and presses it', () => {
    const onCopyLink = vi.fn();
    const labels = { ...readProps().labels, copyLink: 'Copy note link' };

    const { unmount } = render(<NotePane {...readProps({ labels })} />);
    expect(screen.queryByTestId('note-pane-copy-link')).toBeNull();
    unmount();

    render(<NotePane {...readProps({ onCopyLink, labels })} />);
    openMore();
    fireEvent.click(screen.getByLabelText('Copy note link'));
    expect(onCopyLink).toHaveBeenCalledTimes(1);
  });

  it('draws Duplicate, Move to space and Convert to task only with their handlers, and presses each', () => {
    const onDuplicate = vi.fn();
    const onMoveToSpace = vi.fn();
    const onToTask = vi.fn();
    const labels = { ...readProps().labels, duplicate: 'Duplicate note', moveToSpace: 'Move to space…', toTask: 'Convert to task' };

    const { unmount } = render(<NotePane {...readProps({ labels })} />);
    for (const id of ['duplicate', 'move-space', 'to-task']) expect(screen.queryByTestId(`note-pane-${id}`)).toBeNull();
    unmount();

    render(<NotePane {...readProps({ onDuplicate, onMoveToSpace, onToTask, labels })} />);
    openMore();
    fireEvent.click(screen.getByLabelText('Duplicate note'));
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    openMore();
    fireEvent.click(screen.getByLabelText('Move to space…'));
    expect(onMoveToSpace).toHaveBeenCalledTimes(1);
    openMore();
    fireEvent.click(screen.getByLabelText('Convert to task'));
    expect(onToTask).toHaveBeenCalledTimes(1);
  });

  it('draws the AI menu only with ai, and each row hands its act over and closes (D6)', () => {
    const summarise = vi.fn();
    const onPick = vi.fn();
    const makeTasks = vi.fn();
    const ai = {
      label: 'AI',
      summarise: { label: 'Summarise', onPress: summarise },
      rewrite: { label: 'Rewrite', modes: [{ key: 'shorten', label: 'Shorten' }], onPick },
      makeTasks: { label: 'Make tasks from this note', onPress: makeTasks },
    };

    const { unmount } = render(<NotePane {...readProps()} />);
    expect(screen.queryByTestId('note-pane-ai')).toBeNull();
    unmount();

    render(<NotePane {...readProps({ ai })} />);
    expect(screen.queryByTestId('note-pane-ai-menu')).toBeNull();
    fireEvent.click(screen.getByLabelText('AI'));
    fireEvent.click(screen.getByText('Summarise'));
    expect(summarise).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('note-pane-ai-menu')).toBeNull();

    fireEvent.click(screen.getByLabelText('AI'));
    expect(screen.queryByText('Shorten')).toBeNull();
    fireEvent.click(screen.getByText('Rewrite'));
    fireEvent.click(screen.getByText('Shorten'));
    expect(onPick).toHaveBeenCalledWith('shorten');

    fireEvent.click(screen.getByLabelText('AI'));
    fireEvent.click(screen.getByText('Make tasks from this note'));
    expect(makeTasks).toHaveBeenCalledTimes(1);
  });

  it('calls readBody with the note html and draws the read-only note', () => {
    const readBody = vi.fn((html: string) => <div data-testid="stub-body">{html}</div>);

    render(<NotePane {...readProps({ readBody })} />);

    expect(readBody).toHaveBeenCalledWith('<p>Agreed to ship Friday.</p>');
    expect(screen.getByTestId('note-pane-readonly').textContent).toBe('Read only');
    // A printed note is the note: the read-only sentence stays on screen only.
    expect(screen.getByTestId('note-pane-readonly').getAttribute('data-print')).toBe('hide');
  });

  it('draws no data-note-live attribute when pane.live is null', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.getByTestId('note-pane-article').getAttribute('data-note-live')).toBeNull();
  });

  it('draws every label as a chip', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.getByTestId('note-pane-label-1').textContent).toBe('Priority');
  });

  it('F7 — draws the labels strip even with zero labels, wearing data-note-labels-for so web/noteMenu.ts\'s repaint() can find it', () => {
    render(
      <NotePane
        {...readProps({
          pane: {
            kind: 'read',
            note: {
              id: 41,
              title: 'Kickoff notes',
              html: '<p>Agreed to ship Friday.</p>',
              when: '05/09/2026',
              editedBy: null,
              pinned: false,
              canWrite: false,
              labels: [],
              folderName: null,
              fromTask: null,
              workspace: null,
              deleteForm: { action: '/notes/41/delete', confirm: 'Delete this note?' },
              pinForm: { action: '/notes/41/pin', label: 'Pin to the top' },
              backlinks: [],
              backlinksLabel: 'Linked from',
              contents: [],
              contentsLabel: 'Contents',
              canShare: false,
              share: null,
              shareLabels: null,
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    const strip = screen.getByTestId('note-pane-labels');
    expect(strip.getAttribute('data-note-labels')).toBe('');
    expect(strip.getAttribute('data-note-labels-for')).toBe('41');
  });

  it('draws the shelf, the from-task marker and the workspace when the note carries them', () => {
    render(
      <NotePane
        {...readProps({
          pane: {
            kind: 'read',
            note: {
              id: 41,
              title: 'Kickoff notes',
              html: '<p>Agreed to ship Friday.</p>',
              when: '05/09/2026',
              editedBy: null,
              pinned: false,
              canWrite: false,
              labels: [],
              folderName: 'Roadmap',
              fromTask: 'Converted from a task',
              workspace: 'Marketing',
              deleteForm: { action: '/notes/41/delete', confirm: 'Delete this note?' },
              pinForm: { action: '/notes/41/pin', label: 'Pin to the top' },
              backlinks: [],
              backlinksLabel: 'Linked from',
              contents: [],
              contentsLabel: 'Contents',
              canShare: false,
              share: null,
              shareLabels: null,
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    expect(screen.getByTestId('note-pane-folder').textContent).toBe('Roadmap');
    // Read-only: plain text, not the Move-to-folder button.
    expect(screen.getByTestId('note-pane-folder').getAttribute('role')).not.toBe('button');
    expect(screen.getByTestId('note-pane-from-task').textContent).toBe('Converted from a task');
    expect(screen.getByTestId('note-pane-workspace').textContent).toBe('Marketing');
  });

  // ⚠️ THE INDENT IS RELATIVE TO THE SHALLOWEST HEADING PRESENT. Most people
  // write a note starting at `##`, and indenting those for an `h1` the note
  // never uses would push the whole list in for nothing.
  it('jumps to a note\'s own headings, indented from the shallowest one present', () => {
    render(
      <NotePane
        {...readProps({
          pane: {
            kind: 'read',
            note: {
              ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
              contents: [
                { level: 2, id: 'n8-doors', text: 'Doors' },
                { level: 3, id: 'n8-bar', text: 'Bar' },
                { level: 2, id: 'n8-notes', text: 'Notes' },
              ],
              contentsLabel: 'Contents',
              canShare: false,
              share: null,
              shareLabels: null,
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    expect(screen.getByTestId('note-pane-contents')).toBeTruthy();

    const first = screen.getByTestId('note-pane-contents-0');
    expect(first.getAttribute('href')).toBe('#n8-doors');
    expect(first.textContent).toBe('Doors');

    // The `h3` is one step in; the `h2`s are flush.
    expect((first.parentElement as HTMLElement).style.paddingLeft).toBe('0px');
    expect((screen.getByTestId('note-pane-contents-1').parentElement as HTMLElement).style.paddingLeft).toBe('10px');
    expect((screen.getByTestId('note-pane-contents-2').parentElement as HTMLElement).style.paddingLeft).toBe('0px');
  });

  // The list is drawn from two headings up, so it opens showing them; hiding
  // it is for a note whose headings are longer than its first paragraph.
  it('folds the contents list away and back', () => {
    render(
      <NotePane
        {...readProps({
          pane: {
            kind: 'read',
            note: {
              ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
              contents: [
                { level: 2, id: 'n8-doors', text: 'Doors' },
                { level: 2, id: 'n8-notes', text: 'Notes' },
              ],
              contentsLabel: 'Contents',
              canShare: false,
              share: null,
              shareLabels: null,
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    const toggle = screen.getByTestId('note-pane-contents-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('note-pane-contents-0')).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    // ⚠️ GONE, NOT HIDDEN. Nothing reads these on save — unlike the filing
    // fields, which have to stay in the DOM — so the rows simply stop being
    // rendered and the keyboard walks past them.
    expect(screen.queryByTestId('note-pane-contents-0')).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByTestId('note-pane-contents-0')).toBeTruthy();
  });

  // ⚠️ NO SHARE CONTROL FOR SOMEBODY WHO MAY NOT SHARE. A control that 403s is
  // worse than no control: it teaches somebody they may do a thing and then
  // refuses them. `canShare` is the board OWNER — publishing is not arranging.
  it('draws no share control unless the reader may share', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.queryByTestId('note-pane-share-toggle')).toBeNull();
  });

  it('offers to share a note that is not shared, and sends the whole form', () => {
    const onShare = vi.fn();

    render(
      <NotePane
        {...readProps({
          onShare,
          pane: {
            kind: 'read',
            note: {
              ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
              canShare: true,
              share: null,
              shareLabels: shareWords(),
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    openSharePanel();
    expect(screen.queryByTestId('note-pane-share-url')).toBeNull();

    fireEvent.click(screen.getByTestId('note-pane-share-do'));

    expect(onShare).toHaveBeenCalledWith({
      title: '',
      showAuthors: false,
      followLinks: false,
      passphrase: '',
      clearPassphrase: false,
    });
  });

  // ⚠️ THE ADDRESS IS SELECTABLE TEXT AS WELL AS A COPY BUTTON. Clipboard
  // writes fail silently in more browsers than they work in, and somebody who
  // cannot copy the one thing this panel exists to give them has nothing.
  it('shows the address, copies it, and asks nothing on the way', () => {
    const onCopy = vi.fn();
    const onUnshare = vi.fn();
    const onOpenShare = vi.fn();

    render(
      <NotePane
        {...readProps({
          onCopy,
          onUnshare,
          onOpenShare,
          pane: {
            kind: 'read',
            note: {
              ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
              canShare: true,
              share: {
                url: 'https://web.piju.app/n/abc',
                title: null,
                showAuthors: false,
                followLinks: false,
                locked: false,
                lastViewedAt: null,
                lastSeenSaid: null,
              },
              shareLabels: shareWords(),
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    openSharePanel();

    expect(screen.getByTestId('note-pane-share-url').textContent).toBe('https://web.piju.app/n/abc');
    // ⚠️ AN ANCHOR, AND `target` IS THE LOAD-BEARING PART. The container's
    // capture-phase listener turns every same-origin `<a href>` into an
    // Inertia visit — which drew the published page inside Inertia's error
    // modal — and skips any anchor carrying `target`. Asserted here because
    // dropping the attribute would look harmless and break the link.
    const open = screen.getByTestId('note-pane-share-open');
    expect(open.getAttribute('href')).toBe('https://web.piju.app/n/abc');
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
    fireEvent.click(open);
    expect(onOpenShare).toHaveBeenCalledWith('https://web.piju.app/n/abc');
    fireEvent.click(open, { metaKey: true });
    expect(onOpenShare).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('note-pane-share-copy'));
    expect(onCopy).toHaveBeenCalledWith('https://web.piju.app/n/abc');

    // ⚠️ THE PANEL NEVER ASKS. Re-issuing and revoking take something away
    // from people who already have it, so the CONTAINER asks — with the
    // product's own dialog, not `window.confirm`, which this file has no
    // access to anyway.
    //
    // ⚠️ ASSERT THE SPY THE COMPONENT WAS ACTUALLY RENDERED WITH, NOT A FRESH
    // ONE. `expect(readProps().onUnshare).not.toBe(undefined)` used to stand
    // here — `readProps()` calls `defaultProps()` again, which always sets
    // `onUnshare: vi.fn()`, a brand new mock wired to nothing on screen, so
    // the expectation could never fail. Wiring `note-pane-share-revoke`'s
    // `onPress` to `props.onReshare`, to `() => {}`, or deleting it outright
    // would all have stayed green under that assertion.
    fireEvent.click(screen.getByTestId('note-pane-share-revoke'));
    expect(onUnshare).toHaveBeenCalledTimes(1);
  });

  // ⚠️ `accessibilityState.expanded`, NOT A FLAT `aria-expanded` — the same
  // `@piju/ui` gap NotePane.tsx's `renderContents()` toggle documents (its
  // component sits later in that file than `renderShare()`, though its own
  // test, "folds the contents list away and back" above, asserts the state
  // the same way this one does): a flat prop is dropped silently, so a
  // screen-reader user got "Share, button" with no state at all, and nothing
  // was announced when the popover opened or closed.
  it("announces the share popover's open/closed state", () => {
    render(
      <NotePane
        {...readProps({
          pane: {
            kind: 'read',
            note: {
              ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
              canShare: true,
              share: null,
              shareLabels: shareWords(),
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    const toggle = screen.getByTestId('note-pane-share-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  // ⚠️ THE POPOVER USED TO SURVIVE A SWITCH TO A DIFFERENT NOTE, OPEN. It says,
  // every time it is open, that the address is a bearer credential (see
  // renderShare's own docblock) — carried open across an unrelated switch, it
  // would pop back up already-expanded on a note nobody asked to share, the
  // instant that note also happened to be shared.
  it('closes the share popover on a switch to a different note, rather than carrying it open', () => {
    const noteA = {
      ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
      id: 41,
      canShare: true,
      share: {
        url: 'https://web.piju.app/n/aaa',
        title: 'Kickoff notes, shared',
        showAuthors: false,
        followLinks: false,
        locked: false,
        lastViewedAt: null,
        lastSeenSaid: null,
      },
      shareLabels: shareWords(),
    };
    const noteB = { ...noteA, id: 55, title: 'Budget notes' };

    const { rerender } = render(
      <NotePane {...readProps({ pane: { kind: 'read', note: noteA, editor: null, live: null, pick: null, compose: null } })} />
    );

    openSharePanel();
    expect(screen.getByTestId('note-pane-share-pop')).toBeTruthy();

    rerender(
      <NotePane {...readProps({ pane: { kind: 'read', note: noteB, editor: null, live: null, pick: null, compose: null } })} />
    );

    expect(screen.getByTestId('note-pane-share-toggle').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('note-pane-share-pop')).toBeNull();
  });

  // ⚠️ THE REGRESSION THIS PINS: the title field is `key={`title-${shareUrl}`}`,
  // so a switch to a different shared note remounts it — and `@piju/ui`'s
  // `TextInput` has no `value` prop at all (`primitives.tsx`'s own
  // "UNCONTROLLED ONLY" docblock), so `defaultValue` is the only door onto
  // what a freshly-mounted field shows. `shareTitle` used to correct itself
  // only in an effect, which runs AFTER the remount already committed — one
  // render too late — so the fresh field mounted with the PREVIOUS note's
  // title, and being uncontrolled, never caught up.
  it("shows the NEW note's title on reopening after a switch, never the note it replaced", () => {
    const noteA = {
      ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
      id: 41,
      canShare: true,
      share: {
        url: 'https://web.piju.app/n/aaa',
        title: 'Kickoff notes, shared',
        showAuthors: false,
        followLinks: false,
        locked: false,
        lastViewedAt: null,
        lastSeenSaid: null,
      },
      shareLabels: shareWords(),
    };
    const noteB = {
      ...noteA,
      id: 55,
      title: 'Budget notes',
      share: { ...noteA.share, url: 'https://web.piju.app/n/bbb', title: 'Budget notes, shared' },
    };

    const { rerender } = render(
      <NotePane {...readProps({ pane: { kind: 'read', note: noteA, editor: null, live: null, pick: null, compose: null } })} />
    );

    openSharePanel();
    expect((screen.getByTestId('note-pane-share-title') as HTMLInputElement).value).toBe('Kickoff notes, shared');

    rerender(
      <NotePane {...readProps({ pane: { kind: 'read', note: noteB, editor: null, live: null, pick: null, compose: null } })} />
    );

    // The switch closed the popover (previous test) — reopen it, the way the
    // reader actually would.
    openSharePanel();

    expect((screen.getByTestId('note-pane-share-title') as HTMLInputElement).value).toBe('Budget notes, shared');
  });

  it('draws no contents list when the server sent none', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.queryByTestId('note-pane-contents')).toBeNull();
  });

  // ⚠️ "LINKED FROM" APPEARS ONLY WHERE SOMETHING POINTS AT THE NOTE. A
  // heading over nothing, on every note nobody has linked yet, would be a
  // permanent apology for a feature that has not happened.
  it('draws no backlinks panel when nothing points at the note', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.queryByTestId('note-pane-backlinks')).toBeNull();
  });

  it('lists what points at the note, notes before tasks, as plain anchors', () => {
    render(
      <NotePane
        {...readProps({
          pane: {
            kind: 'read',
            note: {
              ...(readProps().pane.note as NonNullable<NotePaneData['note']>),
              backlinks: [
                { kind: 'note', title: 'Cash-up', url: '/notes/12/open' },
                { kind: 'task', title: 'Book the venue', url: '/items/7/open' },
              ],
              backlinksLabel: 'Linked from',
              contents: [],
              contentsLabel: 'Contents',
              canShare: false,
              share: null,
              shareLabels: null,
            },
            editor: null,
            live: null,
            pick: null,
            compose: null,
          },
        })}
      />
    );

    expect(screen.getByTestId('note-pane-backlinks')).toBeTruthy();
    const first = screen.getByTestId('note-pane-backlink-0');
    const second = screen.getByTestId('note-pane-backlink-1');

    expect(first.textContent).toBe('Cash-up');
    expect(first.getAttribute('href')).toBe('/notes/12/open');
    expect(second.getAttribute('href')).toBe('/items/7/open');
  });

  it('draws no filing row and no editor host while reading', () => {
    render(<NotePane {...readProps()} />);

    expect(screen.queryByTestId('note-pane-filing')).toBeNull();
    expect(screen.queryByTestId('note-pane-editor-host')).toBeNull();
  });
});

describe('kind: edit', () => {
  function editProps(overrides: Partial<NotePaneProps> = {}): NotePaneProps {
    return defaultProps({
      pane: {
        kind: 'edit',
        note: {
          id: 41,
          title: 'Kickoff notes',
          html: '<p>Agreed to ship Friday.</p>',
          when: '05/09/2026 14:30',
          editedBy: null,
          pinned: true,
          canWrite: true,
          labels: [],
          folderName: 'Roadmap',
          fromTask: null,
          workspace: null,
          deleteForm: { action: '/notes/41/delete', confirm: 'Delete this note?' },
          pinForm: { action: '/notes/41/pin', label: 'Unpin' },
          backlinks: [],
          backlinksLabel: 'Linked from',
          contents: [],
          contentsLabel: 'Contents',
          canShare: false,
          share: null,
          shareLabels: null,
        },
        editor: editor({ saveUrl: '/notes/41/update', createUrl: null }),
        live: '41',
        pick: null,
        compose: null,
      },
      ...overrides,
    });
  }

  it('draws data-note-live with the note id, so a post-it elsewhere can find it', () => {
    render(<NotePane {...editProps()} />);

    expect(screen.getByTestId('note-pane-article').getAttribute('data-note-live')).toBe('41');
  });

  it('draws the title as an uncontrolled field seeded from the note, wearing data-note-title itself', () => {
    render(<NotePane {...editProps()} />);

    const input = screen.getByTestId('note-pane-title-input') as HTMLInputElement;
    expect(input.value).toBe('Kickoff notes');
    expect(input.getAttribute('data-note-title')).toBe('');
    expect(screen.queryByTestId('note-pane-title-read')).toBeNull();
  });

  it('draws pin (already lit) and delete for a writer, and fires their callbacks', () => {
    const onPin = vi.fn();
    const onDelete = vi.fn();

    render(<NotePane {...editProps({ onPin, onDelete })} />);

    fireEvent.click(screen.getByTestId('note-pane-pin'));
    openMore();
    fireEvent.click(screen.getByTestId('note-pane-delete'));

    expect(onPin).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('note-pane-pin').getAttribute('aria-label')).toBe('Unpin');
  });

  it("uses labels.delete for the bin's own accessible name", () => {
    render(<NotePane {...editProps()} />);

    openMore();
    expect(screen.getByTestId('note-pane-delete').getAttribute('aria-label')).toBe('Delete note');
  });

  it('draws no editedBy dot when editedBy is null', () => {
    render(<NotePane {...editProps()} />);

    expect(screen.queryByTestId('note-pane-edited-by')).toBeNull();
  });

  it('draws no shelf name while editing — the filing row replaces it, contract §3.4', () => {
    render(<NotePane {...editProps()} />);

    expect(screen.queryByTestId('note-pane-folder')).toBeNull();
  });

  it('draws the given editor node, and no read body or read-only note', () => {
    render(<NotePane {...editProps({ editor: <div data-testid="stub-editor" /> })} />);

    expect(screen.getByTestId('stub-editor')).toBeTruthy();
    expect(screen.queryByTestId('note-pane-readonly')).toBeNull();
    expect(screen.queryByTestId('note-pane-body')).toBeNull();
  });

  it('draws the live-save state line inline in the meta row, toned by bad', () => {
    const { rerender } = render(<NotePane {...editProps({ stateLine: { text: 'Saved', bad: false } })} />);

    expect(screen.getByTestId('note-pane-state').textContent).toBe('Saved');

    rerender(<NotePane {...editProps({ stateLine: { text: 'Could not save', bad: true } })} />);
    expect(screen.getByTestId('note-pane-state').textContent).toBe('Could not save');
  });

  // ⚠️ NO FILING ROW ON AN OPEN NOTE. It is the folder icon in the tool row
  // beside the pin, and the fields themselves live in its dropdown — the same
  // two controls, so `note-filing.js` still finds exactly one of each.
  it('files an open note from the tool row rather than from a row above the prose', () => {
    render(
      <NotePane
        {...editProps({
          pane: {
            kind: 'edit',
            note: {
              id: 41,
              title: 'Kickoff notes',
              html: '<p>Agreed to ship Friday.</p>',
              when: '05/09/2026 14:30',
              editedBy: null,
              pinned: true,
              canWrite: true,
              labels: [],
              folderName: null,
              fromTask: null,
              workspace: null,
              deleteForm: { action: '/notes/41/delete', confirm: 'Delete this note?' },
              pinForm: { action: '/notes/41/pin', label: 'Unpin' },
              backlinks: [],
              backlinksLabel: 'Linked from',
              contents: [],
              contentsLabel: 'Contents',
              canShare: false,
              share: null,
              shareLabels: null,
            },
            editor: editor({
              markdown: 'Agreed to ship Friday.',
              filing: {
                folders: [{ id: 5, name: 'Roadmap' }],
                value: 5,
                newLabel: 'Or a new shelf',
                selectLabel: 'Folder',
                placeholder: 'Or a new shelf',
                sharedNote: 'Shared',
                sharedConfirm: 'This folder is shared. Continue?',
              },
            }),
            live: '41',
            pick: null,
            compose: null,
          },
          folderSelect: <select data-testid="stub-select" />,
        })}
      />
    );

    expect(screen.queryByTestId('note-pane-filing')).toBeNull();

    // ⚠️ THE FIELDS ARE IN THE DOM WHETHER OR NOT THE DROPDOWN IS OPEN.
    // `note-filing.js` reads the `<select>` on save; a dropdown that only
    // existed while open would file every note nowhere.
    expect(screen.getByTestId('stub-select')).toBeTruthy();
    expect(screen.getByTestId('note-pane-filing-new')).toBeTruthy();

    expect(screen.getByTestId('note-pane-filing-pop').style.display).toBe('none');
    expect(screen.queryByTestId('note-pane-filing-toggle')).toBeNull();

    // ⚠️ MOVE TO FOLDER IS A ⋯ ROW NOW; picking it shuts the menu and opens the dropdown.
    openMore();
    fireEvent.click(screen.getByTestId('note-pane-filing-toggle'));
    expect(screen.queryByTestId('note-pane-more-menu')).toBeNull();
    expect(screen.getByTestId('note-pane-filing-pop').style.display).not.toBe('none');

    // Escape on the ⋯ toggle shuts it again.
    fireEvent.keyDown(screen.getByTestId('note-pane-more-toggle'), { key: 'Escape' });
    expect(screen.getByTestId('note-pane-filing-pop').style.display).toBe('none');

    expect((document.getElementById('tasks-note-body') as HTMLTextAreaElement).value).toBe('Agreed to ship Friday.');
  });

  function filingEditor() {
    return editor({
      saveUrl: '/notes/41/update',
      createUrl: null,
      filing: {
        folders: [{ id: 5, name: 'Roadmap' }],
        value: 5,
        newLabel: 'Or a new shelf',
        selectLabel: 'Move to folder',
        placeholder: 'Or a new shelf',
        sharedNote: 'Shared',
        sharedConfirm: 'This folder is shared. Continue?',
      },
    });
  }

  it('holds Move to folder, History, Save as template and Delete in the ⋯ menu — Delete last, Escape shuts it', () => {
    const onDelete = vi.fn();
    const labels = { ...editProps().labels, more: 'More', history: 'History', saveTemplate: 'Save as template…' };

    render(<NotePane {...editProps({ pane: { ...editProps().pane, editor: filingEditor() }, labels, onDelete, onHistory: vi.fn(), onSaveTemplate: vi.fn() })} />);
    const toggle = screen.getByTestId('note-pane-more-toggle');

    expect(toggle.getAttribute('aria-label')).toBe('More');
    expect(screen.queryByTestId('note-pane-more-menu')).toBeNull();

    fireEvent.click(toggle);
    const items = Array.from(screen.getByTestId('note-pane-more-menu').querySelectorAll('[role="menuitem"]')).map((item) => item.getAttribute('data-testid'));
    expect(items).toEqual(['note-pane-filing-toggle', 'note-pane-history', 'note-pane-save-template', 'note-pane-delete']);

    fireEvent.keyDown(toggle, { key: 'Escape' });
    expect(screen.queryByTestId('note-pane-more-menu')).toBeNull();

    openMore();
    fireEvent.click(screen.getByTestId('note-pane-delete'));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('note-pane-more-menu')).toBeNull();
  });

  it('hands the host closeMenus — every open menu shuts, and each toggle and menu wears data-note-pane-menu', () => {
    const closeMenus: { current: (() => void) | null } = { current: null };
    const labels = { ...editProps().labels, download: 'Download Markdown' };

    render(<NotePane {...editProps({ labels, onDownload: vi.fn(), closeMenus })} />);
    openMore();
    expect(screen.getByTestId('note-pane-more-menu').closest('[data-note-pane-menu]')).not.toBeNull();
    expect(screen.getByTestId('note-pane-more-toggle').closest('[data-note-pane-menu]')).not.toBeNull();

    act(() => closeMenus.current?.());
    expect(screen.queryByTestId('note-pane-more-menu')).toBeNull();

    fireEvent.click(screen.getByTestId('note-pane-share-toggle'));
    act(() => closeMenus.current?.());
    expect(screen.queryByTestId('note-pane-share-menu')).toBeNull();
  });

  it('opening ⋯ shuts the Share menu, and the other way round', () => {
    const labels = { ...editProps().labels, download: 'Download Markdown' };

    render(<NotePane {...editProps({ labels, onDownload: vi.fn() })} />);
    fireEvent.click(screen.getByTestId('note-pane-share-toggle'));
    openMore();
    expect(screen.queryByTestId('note-pane-share-menu')).toBeNull();
    expect(screen.getByTestId('note-pane-more-menu')).toBeTruthy();

    fireEvent.click(screen.getByTestId('note-pane-share-toggle'));
    expect(screen.queryByTestId('note-pane-more-menu')).toBeNull();
  });

  it('makes the byline folder a button opening the filing dropdown, under the Move-to-folder gate', () => {
    render(<NotePane {...editProps({ pane: { ...editProps().pane, editor: filingEditor() } })} />);
    const folder = screen.getByTestId('note-pane-folder');

    expect(folder.getAttribute('role')).toBe('button');
    expect(folder.textContent).toBe('Roadmap');
    expect(screen.getByTestId('note-pane-filing-pop').style.display).toBe('none');

    fireEvent.click(folder);
    expect(screen.getByTestId('note-pane-filing-pop').style.display).not.toBe('none');
  });

  // ⚠️ ALL FOUR `toolBtn` SQUARES SHARE ONE ORIGIN — this file's own note on
  // `toolBtnHovered` (`nl-btn-ghost`'s hover, restated as a neutral tint).
  // Share and filing used to sit numb under the pointer while pin and delete
  // tinted, with nothing to say why; this pins all four to the same
  // behaviour rather than letting the split silently return.
  //
  // ⚠️ `tokens.hover` IS SUBSTITUTED, NOT THE REAL PALETTE. It is
  // `color-mix(in srgb, var(--ink) 6%, transparent)` — real browsers resolve
  // that; jsdom's CSS engine does not, and silently drops the whole
  // `background-color` declaration rather than computing it, which would
  // make this assertion pass or fail by accident regardless of the fix.
  // Wrapping in a `TokensProvider` with one jsdom-safe literal in its place
  // exercises the real `({ hovered }) => […]` array on all four buttons
  // without changing what the array itself contains.
  it('hovers the same way on every tool button — share, pin and ⋯', () => {
    const testTokens = { ...palette('light', defaultAccent), hover: '#123456' };

    render(
      <TokensProvider tokens={testTokens}>
        <NotePane
          {...editProps({
            pane: {
              kind: 'edit',
              note: {
                ...(editProps().pane.note as NonNullable<NotePaneData['note']>),
                // ⚠️ NEITHER ALREADY "ON" — a pinned note's `toolBtnOn`
                // (accent-tint) sits AFTER `toolBtnHovered` in the array and
                // wins, so hovering an already-pinned button shows no
                // further change; that is correct, not this test's concern.
                pinned: false,
                canShare: true,
                share: null,
                shareLabels: shareWords(),
              },
              editor: editor({
                saveUrl: '/notes/41/update',
                createUrl: null,
                filing: {
                  folders: [{ id: 5, name: 'Roadmap' }],
                  value: 5,
                  newLabel: 'Or a new shelf',
                  selectLabel: 'Folder',
                  placeholder: 'Or a new shelf',
                  sharedNote: 'Shared',
                  sharedConfirm: 'This folder is shared. Continue?',
                },
              }),
              live: '41',
              pick: null,
              compose: null,
            },
          })}
        />
      </TokensProvider>
    );

    for (const testId of ['note-pane-share-toggle', 'note-pane-pin', 'note-pane-more-toggle']) {
      const button = screen.getByTestId(testId);
      const resting = getComputedStyle(button).backgroundColor;

      fireEvent.pointerEnter(button);
      expect(getComputedStyle(button).backgroundColor).not.toBe(resting);

      fireEvent.pointerLeave(button);
      expect(getComputedStyle(button).backgroundColor).toBe(resting);
    }
  });
});

describe('a day note: the journal header and the title default', () => {
  const journal = {
    longDate: 'Thursday 29 October',
    prev: { label: 'Previous day', href: '/notes/day/2026-10-28' },
    next: { label: 'Next day', href: '/notes/day/2026-10-30' },
    facts: { day: '2026-10-29', priority: { title: 'Send the investor update', taskId: null, done: null }, due: [], done: [], habits: [], blocks: [], meetings: [] },
    labels: { priority: 'Top priority', due: 'Due', done: 'Done', habits: 'Habits', dayPlan: 'Day', emptyPast: 'Nothing recorded', emptyFuture: 'Nothing planned yet', kept: 'Kept', missed: 'Missed', skipped: 'Skipped' },
    past: false,
    clock: '24h' as const,
  };

  function dayNote(kind: 'read' | 'edit'): NotePaneData {
    return {
      kind,
      note: {
        id: 41,
        title: '2026-10-29',
        html: '<p>Body</p>',
        when: '29/10/2026',
        editedBy: null,
        pinned: false,
        canWrite: kind === 'edit',
        labels: [],
        folderName: 'Journal',
        fromTask: null,
        workspace: null,
        deleteForm: { action: '/notes/41/delete', confirm: 'Delete this note?' },
        pinForm: { action: '/notes/41/pin', label: 'Pin to the top' },
        backlinks: [],
        backlinksLabel: 'Linked from',
        contents: [{ id: 'a', level: 2, text: 'Plan' }, { id: 'b', level: 2, text: 'Notes' }] as NotePaneNote['contents'],
        contentsLabel: 'Contents',
        canShare: false,
        share: null,
        shareLabels: null,
      },
      editor: kind === 'edit' ? editor({ saveUrl: '/notes/41/update' }) : null,
      live: '41',
      pick: null,
      compose: null,
    };
  }

  /** Document order of two test ids: -1 when the first comes first. */
  const before = (first: string, second: string): boolean =>
    (screen.getByTestId(first).compareDocumentPosition(screen.getByTestId(second)) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it('is drawn after the title and before the contents and the body, when reading', () => {
    render(<NotePane {...defaultProps({ pane: dayNote('read'), journal })} />);

    expect(screen.getByTestId('note-pane-journal-priority').textContent).toContain('Send the investor update');
    expect(before('note-pane-title-read', 'note-pane-journal')).toBe(true);
    expect(before('note-pane-journal', 'note-pane-contents')).toBe(true);
    expect(before('note-pane-journal', 'note-pane-body')).toBe(true);
  });

  it('is drawn after the title and before the contents and the editor, when editing', () => {
    render(<NotePane {...defaultProps({ pane: dayNote('edit'), journal, editor: <div data-testid="stub-editor" /> })} />);

    expect(before('note-pane-title-input', 'note-pane-journal')).toBe(true);
    expect(before('note-pane-journal', 'note-pane-contents')).toBe(true);
    expect(before('note-pane-journal', 'stub-editor')).toBe(true);
  });

  it('is not drawn for an ordinary note, whether the prop is absent or null', () => {
    const { rerender } = render(<NotePane {...defaultProps({ pane: dayNote('read') })} />);

    expect(screen.queryByTestId('note-pane-journal')).toBeNull();

    rerender(<NotePane {...defaultProps({ pane: dayNote('edit'), journal: null })} />);

    expect(screen.queryByTestId('note-pane-journal')).toBeNull();
  });

  describe('composing', () => {
    // What the server sends for a day: no board list, no filing row, the day on `pane.compose`.
    const compose = (over: Partial<NotePaneProps> = {}): NotePaneProps => defaultProps({
      pane: { kind: 'compose', note: null, editor: editor({ createUrl: '/spaces/5/notes', filing: null, markdown: '## Plan\n\n' }), live: null, pick: null, compose: { locked: false, journal: { day: '2026-10-29' } } },
      compose: null,
      journal,
      titleDefault: '2026-10-29',
      editor: <div data-testid="stub-editor" />,
      ...over,
    });

    it('draws the header under the title and above the editor, with no board picker and no filing row', () => {
      render(<NotePane {...compose()} />);

      expect(screen.getByTestId('note-pane-journal-date').textContent).toBe('Thursday 29 October');
      expect(before('note-pane-title-input', 'note-pane-journal')).toBe(true);
      expect(before('note-pane-journal', 'stub-editor')).toBe(true);
      expect(screen.queryByTestId('note-pane-where')).toBeNull();
      expect(screen.queryByTestId('note-pane-filing')).toBeNull();
      // The composer still saves: the editor host, the seed and the state line are all there.
      expect(screen.getByTestId('note-pane-editor-host')).toBeTruthy();
      expect(screen.getByTestId('note-pane-state')).toBeTruthy();
    });

    it('starts the title with the day, and the hidden body field with its seed', () => {
      const { container } = render(<NotePane {...compose()} />);

      expect((screen.getByTestId('note-pane-title-input') as HTMLInputElement).value).toBe('2026-10-29');
      expect((container.querySelector('#tasks-note-body') as HTMLTextAreaElement).value).toBe('## Plan\n\n');
    });

    it('leaves the caret to the body: the title is not auto-focused when it has a default, and is when it has none', () => {
      const { unmount } = render(<NotePane {...compose()} />);

      expect(document.activeElement).not.toBe(screen.getByTestId('note-pane-title-input'));

      unmount();
      render(<NotePane {...compose({ titleDefault: undefined, journal: null })} />);

      expect(document.activeElement).toBe(screen.getByTestId('note-pane-title-input'));
    });

    it('draws nothing extra for an ordinary composer', () => {
      render(<NotePane {...compose({ journal: null, titleDefault: undefined })} />);

      expect(screen.queryByTestId('note-pane-journal')).toBeNull();
      expect((screen.getByTestId('note-pane-title-input') as HTMLInputElement).value).toBe('');
    });
  });
});
