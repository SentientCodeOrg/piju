/**
 * `FieldsPane` — the template button's `aria-disabled` (not `disabled`) and
 * its dead press, a `select` row alone draws a `ChoiceEditor`, switching the
 * draft type to `select` reveals the editor with one blank row, and the
 * name field's cap.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FieldsPane, type FieldsPaneProps } from '../../../components/app/spaceSettings/FieldsPane';
import type { FieldRow, FieldTemplateButton } from '../../../components/app/spaceSettings/types';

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

const PALETTE = [{ hex: '#667eea', label: 'Indigo' }];

const FIELD_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'select', label: 'Dropdown' },
  { value: 'checkbox', label: 'Checkbox' },
];

function textRow(overrides: Partial<FieldRow> = {}): FieldRow {
  return {
    id: 1,
    name: 'Client',
    type: 'text',
    typeLabel: 'Text',
    isSelect: false,
    choices: [],
    ...overrides,
  };
}

function selectRow(overrides: Partial<FieldRow> = {}): FieldRow {
  return {
    id: 2,
    name: 'Stage',
    type: 'select',
    typeLabel: 'Dropdown',
    isSelect: true,
    choices: [{ label: 'Ready', colour: { hex: '#667eea', colored: true } }],
    ...overrides,
  };
}

function template(overrides: Partial<FieldTemplateButton> = {}): FieldTemplateButton {
  return { key: 'status', label: 'Status', addedAs: null, addedTitle: null, ...overrides };
}

function props(overrides: Partial<FieldsPaneProps> = {}): FieldsPaneProps {
  return {
    rows: [textRow()],
    templates: [template()],
    fieldTypes: FIELD_TYPES,
    canEdit: true,
    draft: { name: '', type: 'text', choices: [] },
    text: TEXT,
    colourText: COLOUR_TEXT,
    palette: PALETTE,
    defaultColour: '#667eea',
    caps: CAPS,
    openColour: null,
    needsChoicesText: 'A dropdown needs at least one choice.',
    icon,
    onRename: vi.fn(),
    onChoices: vi.fn(),
    onDelete: vi.fn(),
    onTemplate: vi.fn(),
    onDraft: vi.fn(),
    onAdd: vi.fn(),
    onColourOpen: vi.fn(),
    onColourClose: vi.fn(),
    testID: 'fields',
    ...overrides,
  };
}

describe('field templates', () => {
  it('an already-added template carries aria-disabled, not the disabled attribute', () => {
    render(
      <FieldsPane
        {...props({
          templates: [template({ addedAs: 'Stage', addedTitle: 'Already added as "Stage"' })],
        })}
      />
    );

    const button = screen.getByTestId('fields-template-status');

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('title')).toBe('Already added as "Stage"');
  });

  it('pressing an already-added template calls onTemplate never', () => {
    const onTemplate = vi.fn();

    render(
      <FieldsPane
        {...props({
          templates: [template({ addedAs: 'Stage', addedTitle: 'Already added' })],
          onTemplate,
        })}
      />
    );

    fireEvent.click(screen.getByTestId('fields-template-status'));

    expect(onTemplate).not.toHaveBeenCalled();
  });

  it('a template not yet added is enabled and calls onTemplate', () => {
    const onTemplate = vi.fn();

    render(<FieldsPane {...props({ onTemplate })} />);
    fireEvent.click(screen.getByTestId('fields-template-status'));

    expect(onTemplate).toHaveBeenCalledWith('status');
  });

  it('the templates row is absent when there are none', () => {
    render(<FieldsPane {...props({ templates: [] })} />);

    expect(screen.queryByTestId('fields-template-status')).toBeNull();
  });
});

describe('a select-type row', () => {
  it('draws a ChoiceEditor; a non-select row does not', () => {
    render(<FieldsPane {...props({ rows: [textRow(), selectRow()] })} />);

    expect(screen.queryByTestId('fields-choices-1')).toBeNull();
    expect(screen.getByTestId('fields-choices-2')).toBeTruthy();
  });

  it('the type is stated as a static chip, never editable', () => {
    render(<FieldsPane {...props({ rows: [selectRow()] })} />);

    expect(screen.getByText('Dropdown')).toBeTruthy();
  });

  it('a choice rename reports the whole updated array through onChoices', () => {
    const onChoices = vi.fn();

    render(<FieldsPane {...props({ rows: [selectRow()], onChoices })} />);

    const label = screen.getByTestId('fields-choices-2-label-0') as HTMLInputElement;

    fireEvent.change(label, { target: { value: 'Blocked' } });
    fireEvent.blur(label);

    expect(onChoices).toHaveBeenCalledWith(2, [{ label: 'Blocked', colour: { hex: '#667eea', colored: true } }]);
  });
});

describe('the draft type picker', () => {
  it('switching to "select" reveals the editor and auto-adds one blank choice when empty', () => {
    const onDraft = vi.fn();

    render(<FieldsPane {...props({ draft: { name: '', type: 'text', choices: [] }, onDraft })} />);

    fireEvent.click(screen.getByTestId('fields-draft-type-control'));
    fireEvent.click(screen.getByTestId('fields-draft-type-option-select'));

    expect(onDraft).toHaveBeenCalledWith({
      type: 'select',
      choices: [{ label: '', colour: { hex: '#667eea', colored: false } }],
    });
  });

  it('switching to "select" with existing choices does not add a second blank row', () => {
    const onDraft = vi.fn();

    render(
      <FieldsPane
        {...props({
          draft: { name: '', type: 'text', choices: [{ label: 'A', colour: { hex: '#667eea', colored: false } }] },
          onDraft,
        })}
      />
    );

    fireEvent.click(screen.getByTestId('fields-draft-type-control'));
    fireEvent.click(screen.getByTestId('fields-draft-type-option-select'));

    expect(onDraft).toHaveBeenCalledWith({ type: 'select' });
  });

  it('the choice editor is absent when the draft type is not select', () => {
    render(<FieldsPane {...props({ draft: { name: '', type: 'text', choices: [] } })} />);

    expect(screen.queryByTestId('fields-draft-choices')).toBeNull();
  });
});

describe('the add form', () => {
  it('the name field carries maxLength from caps.fieldName (60)', () => {
    render(<FieldsPane {...props()} />);

    const field = screen.getByTestId('fields-draft-name') as HTMLInputElement;

    expect(field.maxLength).toBe(60);
  });

  it('typing the draft name calls onDraft', () => {
    const onDraft = vi.fn();

    render(<FieldsPane {...props({ onDraft })} />);
    fireEvent.change(screen.getByTestId('fields-draft-name'), { target: { value: 'Budget' } });

    expect(onDraft).toHaveBeenCalledWith({ name: 'Budget' });
  });

  it('is absent for a viewer', () => {
    render(<FieldsPane {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('fields-draft-name')).toBeNull();
  });

  it('pressing Add calls onAdd', () => {
    const onAdd = vi.fn();

    render(<FieldsPane {...props({ onAdd })} />);
    fireEvent.click(screen.getByTestId('fields-add'));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

describe('a viewer', () => {
  it('draws no rename field and no delete button', () => {
    render(<FieldsPane {...props({ canEdit: false, rows: [textRow()] })} />);

    expect(screen.queryByTestId('fields-name-1')).toBeNull();
    expect(screen.queryByTestId('fields-delete-1')).toBeNull();
    expect(screen.getByText('Client')).toBeTruthy();
  });
});

describe('the empty state', () => {
  it('shows the empty hint when there are no fields', () => {
    render(<FieldsPane {...props({ rows: [] })} />);

    expect(screen.getByText('No fields yet.')).toBeTruthy();
  });
});

describe('deleting a field', () => {
  it('calls onDelete with the row id', () => {
    const onDelete = vi.fn();

    render(<FieldsPane {...props({ rows: [textRow()], onDelete })} />);
    fireEvent.click(screen.getByTestId('fields-delete-1'));

    expect(onDelete).toHaveBeenCalledWith(1);
  });
});

describe('the colour popover’s stacking', () => {
  it('raises the field row whose choice editor holds the open palette', () => {
    const { container } = render(<FieldsPane {...props({ openColour: 'field-1-choice-0' })} />);
    const rows = [...container.querySelectorAll('[data-field-id]')] as HTMLElement[];
    const mine = rows.find((node) => node.getAttribute('data-field-id') === '1') as HTMLElement;

    expect(mine.style.zIndex).toBe('30');
    expect((mine.parentElement as HTMLElement).style.zIndex).toBe('30');
  });
});
