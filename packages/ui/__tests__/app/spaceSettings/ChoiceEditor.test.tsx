/**
 * `ChoiceEditor` — add focuses the new row, the last-choice floor refuses
 * and warns in place, "no colour" is a distinct callback from picking one,
 * the clear button hides itself, the dot's accessible name and the label
 * cap.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ChoiceEditor, type ChoiceEditorProps } from '../../../components/app/spaceSettings/ChoiceEditor';
import type { FieldChoice } from '../../../components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const TEXT = {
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
  clearColour: 'Clear colour',
  delete: 'Delete',
  add: 'Add',
};

const COLOUR_TEXT = { dialog: 'Colour', custom: 'Custom colour' };

const CAPS = {
  sectionName: 120,
  labelName: 60,
  fieldName: 60,
  choiceLabel: 60,
  publishTitle: 160,
  description: 1000,
};

function choice(overrides: Partial<FieldChoice> = {}): FieldChoice {
  return { label: 'Ready', colour: { hex: '#667eea', colored: true }, ...overrides };
}

function props(overrides: Partial<ChoiceEditorProps> = {}): ChoiceEditorProps {
  return {
    choices: [choice()],
    text: TEXT,
    colourText: COLOUR_TEXT,
    palette: [{ hex: '#667eea', label: 'Indigo' }],
    defaultColour: '#667eea',
    caps: CAPS,
    openColour: null,
    keyPrefix: 'field-1',
    protectLast: true,
    focusIndex: null,
    needsChoicesText: 'A dropdown needs at least one choice.',
    icon,
    onLabel: vi.fn(),
    onColour: vi.fn(),
    onClearColour: vi.fn(),
    onRemove: vi.fn(),
    onAdd: vi.fn(),
    onColourOpen: vi.fn(),
    onColourClose: vi.fn(),
    testID: 'choices',
    ...overrides,
  };
}

describe('adding a row', () => {
  it('pressing "add" calls onAdd', () => {
    const onAdd = vi.fn();

    render(<ChoiceEditor {...props({ onAdd })} />);
    fireEvent.click(screen.getByTestId('choices-add'));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('the row named by focusIndex is focused on mount', () => {
    render(
      <ChoiceEditor
        {...props({
          choices: [choice({ label: 'Ready' }), choice({ label: '' })],
          focusIndex: 1,
        })}
      />
    );

    expect(document.activeElement).toBe(screen.getByTestId('choices-label-1'));
  });

  it('a row not named by focusIndex is left alone', () => {
    render(<ChoiceEditor {...props({ choices: [choice()], focusIndex: null })} />);

    expect(document.activeElement).not.toBe(screen.getByTestId('choices-label-0'));
  });
});

describe('the last-choice floor (checklist item 12)', () => {
  it('refuses to remove the only choice of an existing field, and warns in place', () => {
    const onRemove = vi.fn();

    render(<ChoiceEditor {...props({ choices: [choice()], protectLast: true, onRemove })} />);
    fireEvent.click(screen.getByTestId('choices-remove-0'));

    expect(onRemove).not.toHaveBeenCalled();
    expect(screen.getByText('A dropdown needs at least one choice.')).toBeTruthy();
  });

  it('removes freely when two or more choices remain', () => {
    const onRemove = vi.fn();

    render(<ChoiceEditor {...props({ choices: [choice(), choice({ label: 'Blocked' })], protectLast: true, onRemove })} />);
    fireEvent.click(screen.getByTestId('choices-remove-0'));

    expect(onRemove).toHaveBeenCalledWith(0);
  });

  it('has no floor at all for the draft editor (protectLast: false)', () => {
    const onRemove = vi.fn();

    render(<ChoiceEditor {...props({ choices: [choice()], protectLast: false, onRemove })} />);
    fireEvent.click(screen.getByTestId('choices-remove-0'));

    expect(onRemove).toHaveBeenCalledWith(0);
  });
});

describe('colour', () => {
  it('the clear button calls onClearColour, never onColour', () => {
    const onClearColour = vi.fn();

    render(<ChoiceEditor {...props({ choices: [choice({ colour: { hex: '#3b82f6', colored: true } })], onClearColour })} />);
    fireEvent.click(screen.getByTestId('choices-uncolor-0'));

    expect(onClearColour).toHaveBeenCalledWith(0);
  });

  it('the clear button is hidden when there is nothing to clear', () => {
    render(<ChoiceEditor {...props({ choices: [choice({ colour: { hex: '#667eea', colored: false } })] })} />);

    expect(screen.queryByTestId('choices-uncolor-0')).toBeNull();
  });

  it('each dot takes text.fields.colour as its accessible name, not text.sections.colour', () => {
    render(<ChoiceEditor {...props()} />);

    expect(screen.getByLabelText('Colour')).toBeTruthy();
  });
});

describe('the label field', () => {
  it('carries maxLength from caps.choiceLabel (60)', () => {
    render(<ChoiceEditor {...props()} />);

    const field = screen.getByTestId('choices-label-0') as HTMLInputElement;

    expect(field.maxLength).toBe(60);
  });
});

describe('resetKey (BLOCKING 6’s restore)', () => {
  it('re-seeds every uncontrolled label box from `choices` when it changes', () => {
    const choices: FieldChoice[] = [
      { label: 'Small', colour: { hex: '#667eea', colored: false } },
      { label: 'Medium', colour: { hex: '#667eea', colored: false } },
    ];
    const { rerender } = render(<ChoiceEditor {...props({ choices, resetKey: 1 })} />);
    const box = screen.getByTestId('choices-label-0') as HTMLInputElement;

    fireEvent.change(box, { target: { value: 'Tiny' } });
    expect((screen.getByTestId('choices-label-0') as HTMLInputElement).value).toBe('Tiny');

    // The container declined "these answers will be lost", so `choices` never
    // changed — only the counter did, and that is what puts the word back.
    rerender(<ChoiceEditor {...props({ choices, resetKey: 2 })} />);

    expect((screen.getByTestId('choices-label-0') as HTMLInputElement).value).toBe('Small');
  });

  it('leaves the box alone while the counter stands still', () => {
    const choices: FieldChoice[] = [{ label: 'Small', colour: { hex: '#667eea', colored: false } }];
    const { rerender } = render(<ChoiceEditor {...props({ choices, resetKey: 1 })} />);

    fireEvent.change(screen.getByTestId('choices-label-0'), { target: { value: 'Tiny' } });
    rerender(<ChoiceEditor {...props({ choices, resetKey: 1 })} />);

    expect((screen.getByTestId('choices-label-0') as HTMLInputElement).value).toBe('Tiny');
  });
});

describe('the colour popover’s stacking', () => {
  it('raises the choice row holding the open palette, and the list above the add button', () => {
    const choices: FieldChoice[] = [
      { label: 'Small', colour: { hex: '#667eea', colored: false } },
      { label: 'Medium', colour: { hex: '#667eea', colored: false } },
    ];
    const { container } = render(<ChoiceEditor {...props({ choices, openColour: 'field-1-choice-1' })} />);
    const rows = [...container.querySelectorAll('[data-choice]')] as HTMLElement[];

    expect(rows[1].style.zIndex).toBe('30');
    expect(rows[0].style.zIndex).toBe('');
    expect((rows[0].parentElement as HTMLElement).style.zIndex).toBe('30');
  });
});
