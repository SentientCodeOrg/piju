/**
 * `NoteTemplates` (D3): "From template" opens an in-flow list; a pick, a
 * rename and a delete are the host's callbacks; manage tools only where allowed.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NoteTemplates, type NoteTemplatesProps } from '../../components/app/NoteTemplates';

const LABELS = { open: 'From template', empty: 'No templates yet.', rename: 'Rename template', delete: 'Delete template', manage: 'Manage templates…' };

function props(over: Partial<NoteTemplatesProps> = {}): NoteTemplatesProps {
  return {
    templates: [{ key: '1:3', name: 'Standup', canManage: true }, { key: '1:4', name: 'Theirs', canManage: false }],
    labels: LABELS, icon: () => null, onUse: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), ...over,
  };
}

describe('NoteTemplates', () => {
  it('opens the list, asks the host once, and a pick closes it', () => {
    const p = props({ onOpen: vi.fn() });
    render(<NoteTemplates {...p} />);
    expect(screen.queryByTestId('note-templates-list')).toBeNull();

    fireEvent.click(screen.getByText('From template'));
    expect(p.onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Standup'));

    expect(p.onUse).toHaveBeenCalledWith('1:3');
    expect(screen.queryByTestId('note-templates-list')).toBeNull();
  });

  it('offers rename and delete only on the ones the reader may manage', () => {
    const p = props();
    render(<NoteTemplates {...p} />);
    fireEvent.click(screen.getByText('From template'));

    expect(screen.queryByTestId('note-templates-rename-1:4')).toBeNull();
    fireEvent.click(screen.getByTestId('note-templates-rename-1:3'));
    fireEvent.click(screen.getByTestId('note-templates-delete-1:3'));
    expect(p.onRename).toHaveBeenCalledWith('1:3');
    expect(p.onDelete).toHaveBeenCalledWith('1:3');
  });

  it('says when there are none', () => {
    render(<NoteTemplates {...props({ templates: [] })} />);
    fireEvent.click(screen.getByText('From template'));
    expect(screen.getByTestId('note-templates-empty').textContent).toBe('No templates yet.');
  });

  it('ends the list with Manage templates…, also when empty, and only where the host handles it', () => {
    const p = props({ onManage: vi.fn() });
    const { unmount } = render(<NoteTemplates {...p} />);
    fireEvent.click(screen.getByText('From template'));
    fireEvent.click(screen.getByText('Manage templates…'));
    expect(p.onManage).toHaveBeenCalledTimes(1);
    unmount();

    render(<NoteTemplates {...props({ templates: [], onManage: vi.fn() })} />);
    fireEvent.click(screen.getByText('From template'));
    expect(screen.getByTestId('note-templates-manage')).toBeTruthy();
  });

  it('draws no Manage item without onManage', () => {
    render(<NoteTemplates {...props()} />);
    fireEvent.click(screen.getByText('From template'));
    expect(screen.queryByTestId('note-templates-manage')).toBeNull();
  });
});
