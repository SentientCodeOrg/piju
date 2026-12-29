/**
 * `SectionNote` — checklist items 54-61a: seeded value with the cursor at
 * the end, the cap, ⌘/Ctrl+Enter saves, a bare Enter does not, Escape
 * cancels without saving, an unchanged blur calls `onSave` never, a viewer
 * gets a paragraph, and an empty non-editable row draws nothing.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SectionNote, type SectionNoteProps } from '../SectionNote';

const TEXT = {
  open: 'Section description',
  add: 'Add a description',
  placeholder: 'What is this section for?',
};

function props(overrides: Partial<SectionNoteProps> = {}): SectionNoteProps {
  return {
    description: '',
    editable: true,
    max: 1000,
    editing: false,
    text: TEXT,
    onOpen: vi.fn(),
    onSave: vi.fn(),
    onCancel: vi.fn(),
    testID: 'note',
    ...overrides,
  };
}

describe('closed, editable', () => {
  it('an empty description draws the add-description button', () => {
    render(<SectionNote {...props({ description: '' })} />);

    expect(screen.getByLabelText('Add a description')).toBeTruthy();
  });

  it('a written description draws the words, pressable to open', () => {
    render(<SectionNote {...props({ description: 'Marketing work' })} />);

    expect(screen.getByText('Marketing work')).toBeTruthy();
  });

  it('pressing either button calls onOpen', () => {
    const onOpen = vi.fn();

    render(<SectionNote {...props({ description: 'Marketing work', onOpen })} />);
    fireEvent.click(screen.getByText('Marketing work'));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  // `button.tasks-section-note-text:hover` (`app.css:1292-1293`) — this
  // control is a `<Text role="button">`, not a `Pressable`, so it depends on
  // `packages/ui/primitives.tsx`'s `Text` actually forwarding
  // `onPointerEnter`/`onPointerLeave` — the exact prop pair that used to
  // type-check on `Text` and be silently dropped. Asserted here rather than
  // assumed, per that fix's own note.
  it('hovering the written description darkens it, and leaving reverts it', () => {
    render(<SectionNote {...props({ description: 'Marketing work' })} />);

    const open = screen.getByText('Marketing work');
    const restingColor = getComputedStyle(open).color;

    fireEvent.pointerEnter(open);
    const hoveredColor = getComputedStyle(open).color;

    expect(hoveredColor).not.toBe(restingColor);

    fireEvent.pointerLeave(open);

    expect(getComputedStyle(open).color).toBe(restingColor);
  });
});

describe('editing', () => {
  it('seeds the field with the current description and caps it', () => {
    render(<SectionNote {...props({ description: 'Marketing work', editing: true })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    expect(field.value).toBe('Marketing work');
    expect(field.maxLength).toBe(1000);
  });

  it('seeds the cursor at the end, not the start', () => {
    render(<SectionNote {...props({ description: 'Marketing work', editing: true })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    expect(field.selectionStart).toBe('Marketing work'.length);
    expect(field.selectionEnd).toBe('Marketing work'.length);
  });

  it('⌘+Enter saves the trimmed value', () => {
    const onSave = vi.fn();

    render(<SectionNote {...props({ description: 'Old', editing: true, onSave })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    field.value = '  New words  ';
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true });

    expect(onSave).toHaveBeenCalledWith('New words');
  });

  it('Ctrl+Enter also saves', () => {
    const onSave = vi.fn();

    render(<SectionNote {...props({ description: 'Old', editing: true, onSave })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    field.value = 'New words';
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });

    expect(onSave).toHaveBeenCalledWith('New words');
  });

  it('a bare Enter does not save', () => {
    const onSave = vi.fn();

    render(<SectionNote {...props({ description: 'Old', editing: true, onSave })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    field.value = 'New words';
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSave).not.toHaveBeenCalled();
  });

  it('Escape cancels without saving', () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();

    render(<SectionNote {...props({ description: 'Old', editing: true, onSave, onCancel })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    field.value = 'Something abandoned';
    fireEvent.keyDown(field, { key: 'Escape' });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('an unchanged blur calls onSave never, and calls onCancel instead', () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();

    render(<SectionNote {...props({ description: 'Same text', editing: true, onSave, onCancel })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    fireEvent.blur(field);

    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('a changed blur calls onSave with the trimmed value', () => {
    const onSave = vi.fn();

    render(<SectionNote {...props({ description: 'Old', editing: true, onSave })} />);

    const field = screen.getByTestId('note-field') as HTMLTextAreaElement;

    field.value = '  Changed  ';
    fireEvent.blur(field);

    expect(onSave).toHaveBeenCalledWith('Changed');
  });
});

describe('a viewer (not editable)', () => {
  it('gets a plain, non-pressable paragraph when there is a description', () => {
    render(<SectionNote {...props({ editable: false, description: 'Marketing work' })} />);

    expect(screen.getByText('Marketing work')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('draws nothing at all when there is no description', () => {
    const { container } = render(<SectionNote {...props({ editable: false, description: '' })} />);

    expect(container.textContent).toBe('');
  });
});
