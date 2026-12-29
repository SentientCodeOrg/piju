/**
 * `NoteTemplatesDialog`: the list, the manage tools only where allowed, and the
 * edit view posting what the fields and the body slot last said.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NoteTemplatesDialog, type NoteTemplatesDialogProps } from '../NoteTemplatesDialog';

afterEach(cleanup);

const LABELS = { title: 'Note templates', empty: 'None', edit: 'Edit template', rename: 'Rename', delete: 'Delete', name: 'Name', titleField: 'Title', body: 'Content', save: 'Save', cancel: 'Cancel', close: 'Close' };

function props(over: Partial<NoteTemplatesDialogProps> = {}): NoteTemplatesDialogProps {
  return {
    rows: [
      { key: '1:3', workspace: 'Ops', name: 'Standup', title: 'Standup', body: '## Done', canManage: true },
      { key: '2:4', workspace: 'Beta', name: 'Theirs', title: 'T', body: 'b', canManage: false },
    ],
    labels: LABELS,
    editor: (row, onChange) => <textarea data-testid="body" defaultValue={row.body} onChange={(event) => onChange(event.target.value)} />,
    onSave: vi.fn(async () => true), onRename: vi.fn(), onDelete: vi.fn(), onClose: vi.fn(), openerId: '', ...over,
  };
}

describe('NoteTemplatesDialog', () => {
  it('groups by workspace and offers the tools only on rows the reader manages', () => {
    const p = props();
    render(<NoteTemplatesDialog {...p} />);

    expect(screen.getByText('Ops')).toBeTruthy();
    expect(screen.getByText('Beta')).toBeTruthy();
    expect(screen.queryByTestId('note-templates-edit-2:4')).toBeNull();
    fireEvent.click(screen.getByTestId('note-templates-rename-1:3'));
    fireEvent.click(screen.getByTestId('note-templates-delete-1:3'));
    expect(p.onRename).toHaveBeenCalledWith('1:3');
    expect(p.onDelete).toHaveBeenCalledWith('1:3');
  });

  it('Save sends the changed name and the body the editor last reported, not the untouched title, then returns to the list', async () => {
    const p = props();
    render(<NoteTemplatesDialog {...p} />);

    fireEvent.click(screen.getByTestId('note-templates-edit-1:3'));
    fireEvent.change(screen.getByTestId('note-templates-name'), { target: { value: 'Daily' } });
    fireEvent.change(screen.getByTestId('body'), { target: { value: '- [ ] a' } });
    fireEvent.click(screen.getByTestId('note-templates-save'));

    await waitFor(() => expect(screen.queryByTestId('note-templates-form')).toBeNull());
    expect(p.onSave).toHaveBeenCalledWith(expect.objectContaining({ key: '1:3' }), { name: 'Daily', body: '- [ ] a' });
  });

  it('a refused save stays in the form; Cancel leaves without saving; offline greys the tools', async () => {
    const p = props({ onSave: vi.fn(async () => false) });
    const { unmount } = render(<NoteTemplatesDialog {...p} />);
    fireEvent.click(screen.getByTestId('note-templates-edit-1:3'));
    fireEvent.change(screen.getByTestId('note-templates-title'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByTestId('note-templates-save'));
    await waitFor(() => expect(p.onSave).toHaveBeenCalled());
    expect(screen.getByTestId('note-templates-form')).toBeTruthy();
    fireEvent.click(screen.getByTestId('note-templates-cancel'));
    expect(screen.queryByTestId('note-templates-form')).toBeNull();
    unmount();

    render(<NoteTemplatesDialog {...props({ canWrite: false })} />);
    expect((screen.getByTestId('note-templates-edit-1:3') as HTMLButtonElement).disabled).toBe(true);
  });

  it('posts only the fields that changed, and nothing at all when none did', async () => {
    const p = props();
    render(<NoteTemplatesDialog {...p} />);

    fireEvent.click(screen.getByTestId('note-templates-edit-1:3'));
    fireEvent.click(screen.getByTestId('note-templates-save'));
    expect(screen.queryByTestId('note-templates-form')).toBeNull();
    expect(p.onSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('note-templates-edit-1:3'));
    fireEvent.change(screen.getByTestId('note-templates-title'), { target: { value: 'Weekly' } });
    fireEvent.click(screen.getByTestId('note-templates-save'));
    await waitFor(() => expect(p.onSave).toHaveBeenCalledWith(expect.anything(), { title: 'Weekly' }));
  });

  it('a row with no body box (its html not here yet) saves no body', async () => {
    const p = props({ editor: (row) => (row.html === undefined ? null : <textarea />) });
    render(<NoteTemplatesDialog {...p} />);

    fireEvent.click(screen.getByTestId('note-templates-edit-1:3'));
    expect(screen.queryByRole('textbox', { name: '' })).toBeNull();
    fireEvent.change(screen.getByTestId('note-templates-name'), { target: { value: 'Daily' } });
    fireEvent.click(screen.getByTestId('note-templates-save'));
    await waitFor(() => expect(p.onSave).toHaveBeenCalledWith(expect.anything(), { name: 'Daily' }));
  });

  it('says when there are none', () => {
    render(<NoteTemplatesDialog {...props({ rows: [] })} />);
    expect(screen.getByTestId('note-templates-empty').textContent).toBe('None');
  });
});
