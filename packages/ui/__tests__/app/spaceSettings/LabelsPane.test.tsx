/**
 * `LabelsPane` — the org-wide chip (a synthetic state, unreachable from this
 * controller, §2.1), an emptied name sending nothing, the add form's default
 * colour, both dots sharing `text.labels.colour` as their accessible name,
 * the name cap, the pill row geometry it shares with `FieldsPane` (a fix
 * batch's own defect 2), the hidden pane heading (defect 1) and the add
 * form's `resetKey` remount (defect 3).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { LabelsPane, type LabelsPaneProps } from '../../../components/app/spaceSettings/LabelsPane';
import { rem } from '../../rem';
import type { LabelRow, PaletteSwatch } from '../../../components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `Toggle.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const PALETTE: PaletteSwatch[] = [{ hex: '#667eea', label: 'Indigo' }];
const COLOUR_TEXT = { dialog: 'Colour', custom: 'Custom colour' };

const TEXT = {
  heading: 'Labels',
  hint: 'Tag tasks to slice a board by more than its columns.',
  colour: 'Colour',
  nameLabel: 'Label',
  orgWide: 'Shared across every workspace',
  empty: 'No labels yet.',
  add: 'Add',
    newPlaceholder: 'New label',
  delete: 'Delete',
};

const CAPS = {
  sectionName: 120,
  labelName: 60,
  fieldName: 60,
  choiceLabel: 60,
  publishTitle: 160,
  description: 1000,
};

function row(overrides: Partial<LabelRow> = {}): LabelRow {
  return {
    id: 1,
    name: 'Urgent',
    colour: { hex: '#667eea', colored: null },
    orgWide: false,
    ...overrides,
  };
}

function props(overrides: Partial<LabelsPaneProps> = {}): LabelsPaneProps {
  return {
    rows: [row({ id: 1, name: 'Urgent' })],
    canEdit: true,
    text: TEXT,
    colourText: COLOUR_TEXT,
    palette: PALETTE,
    defaultColour: '#667eea',
    caps: CAPS,
    openColour: null,
    draft: { name: '', colour: { hex: '#667eea', colored: null } },
    icon,
    onRename: vi.fn(),
    onColour: vi.fn(),
    onDelete: vi.fn(),
    onDraft: vi.fn(),
    onAdd: vi.fn(),
    onColourOpen: vi.fn(),
    onColourClose: vi.fn(),
    testID: 'labels',
    ...overrides,
  };
}

describe('the org-wide chip', () => {
  it('is drawn when a row is org-wide — a synthetic state this controller cannot itself produce', () => {
    render(<LabelsPane {...props({ rows: [row({ orgWide: true })] })} />);

    expect(screen.getByText('Shared across every workspace')).toBeTruthy();
  });

  it('is absent for an ordinary label', () => {
    render(<LabelsPane {...props({ rows: [row({ orgWide: false })] })} />);

    expect(screen.queryByText('Shared across every workspace')).toBeNull();
  });
});

describe('renaming', () => {
  it('a blur with an empty name calls onRename never, and reverts the field', () => {
    const onRename = vi.fn();

    render(<LabelsPane {...props({ onRename })} />);

    const field = screen.getByTestId('labels-name-1') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.blur(field);

    expect(onRename).not.toHaveBeenCalled();
    expect((screen.getByTestId('labels-name-1') as HTMLInputElement).value).toBe('Urgent');
  });

  it('a changed name calls onRename with the trimmed value', () => {
    const onRename = vi.fn();

    render(<LabelsPane {...props({ onRename })} />);

    const field = screen.getByTestId('labels-name-1') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '  Blocked  ' } });
    fireEvent.blur(field);

    expect(onRename).toHaveBeenCalledWith(1, 'Blocked');
  });

  it('the name input carries maxLength 60', () => {
    render(<LabelsPane {...props()} />);

    expect((screen.getByTestId('labels-name-1') as HTMLInputElement).maxLength).toBe(60);
  });
});

describe('the colour dots', () => {
  it('both the row dot and the new-label dot take text.labels.colour as their accessible name', () => {
    render(<LabelsPane {...props()} />);

    expect(screen.getAllByLabelText('Colour').length).toBe(2);
  });

  it('the add form’s dot defaults to the space’s default colour', () => {
    render(<LabelsPane {...props({ defaultColour: '#667eea' })} />);

    const dot = screen.getByTestId('labels-draft-colour-dot');

    expect(dot.style.backgroundColor).toBe('rgb(102, 126, 234)');
  });

  it('picking a swatch on a row calls onColour with colored: null (labels have no hollow state)', () => {
    const onColour = vi.fn();

    render(<LabelsPane {...props({ onColour, openColour: 'label-1' })} />);
    fireEvent.click(screen.getByTestId('labels-colour-1-swatch-#667eea'));

    expect(onColour).toHaveBeenCalledWith(1, { hex: '#667eea', colored: null });
  });
});

describe('the add form', () => {
  it('is absent for a viewer', () => {
    render(<LabelsPane {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('labels-draft-name')).toBeNull();
  });

  it('typing the draft name calls onDraft', () => {
    const onDraft = vi.fn();

    render(<LabelsPane {...props({ onDraft })} />);
    fireEvent.change(screen.getByTestId('labels-draft-name'), { target: { value: 'Blocked' } });

    expect(onDraft).toHaveBeenCalledWith({ name: 'Blocked' });
  });

  it('pressing Add calls onAdd', () => {
    const onAdd = vi.fn();

    render(<LabelsPane {...props({ onAdd })} />);
    fireEvent.click(screen.getByTestId('labels-add'));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

describe('deleting', () => {
  it('calls onDelete straight away — no confirm dialog lives in this file', () => {
    const onDelete = vi.fn();

    render(<LabelsPane {...props({ onDelete })} />);
    fireEvent.click(screen.getByTestId('labels-delete-1'));

    expect(onDelete).toHaveBeenCalledWith(1);
  });

  it('is absent for a viewer', () => {
    render(<LabelsPane {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('labels-delete-1')).toBeNull();
  });
});

describe('the empty state', () => {
  it('shows the empty hint when there are no labels', () => {
    render(<LabelsPane {...props({ rows: [] })} />);

    expect(screen.getByText('No labels yet.')).toBeTruthy();
  });
});

describe('the pane heading (defect 1)', () => {
  it('carries display: none — app.css:18202 hides it once is-tabbed is set, and this page has no no-script state (checklist item 21)', () => {
    render(<LabelsPane {...props()} />);

    // `{ hidden: true }` — testing-library's role queries exclude
    // `display: none` elements from the accessibility tree by default, which
    // is exactly what this test is confirming is true; without it, the
    // query that proves the fix finds nothing at all.
    expect(screen.getByRole('heading', { level: 2, hidden: true }).style.display).toBe('none');
  });
});

describe('row geometry (defect 2)', () => {
  it('draws each row as the rounded `.tasks-member` pill Fields uses, not the full-width `.tasks-settings-row`', () => {
    const { container } = render(<LabelsPane {...props()} />);

    const row = container.querySelector('[data-label-id="1"]') as HTMLElement;

    // ⚠️ THE LONGHAND, NOT THE SHORTHAND — react-native-web's own
    // `createReactDOMStyle` expands `borderRadius` into the four corner
    // longhands, so `.style.borderRadius` reads back empty even though every
    // corner is 999px; `Bars.test.tsx`'s own `borderTopWidth` checks read the
    // same way.
    expect(row.style.borderTopLeftRadius).toBe('999px');
    expect(row.style.backgroundColor).toBe(rgb(light['surface-2']));
  });

  it('the empty-state row is the `.tasks-member-empty` sizing, not the settings-row hint', () => {
    render(<LabelsPane {...props({ rows: [] })} />);

    const empty = screen.getByText('No labels yet.') as HTMLElement;

    expect(empty.style.fontSize).toBe(rem(12.48));
  });
});

describe('the add form’s name field (defect 3)', () => {
  it('remounts empty when resetKey changes, even though the field is uncontrolled', () => {
    const { rerender } = render(<LabelsPane {...props({ resetKey: 1 })} />);

    const field = screen.getByTestId('labels-draft-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Blocked' } });
    expect(field.value).toBe('Blocked');

    rerender(<LabelsPane {...props({ resetKey: 2 })} />);

    expect((screen.getByTestId('labels-draft-name') as HTMLInputElement).value).toBe('');
  });

  it('does not remount the draft name field when resetKey is left unset across a rerender', () => {
    const { rerender } = render(<LabelsPane {...props()} />);

    const field = screen.getByTestId('labels-draft-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Blocked' } });
    rerender(<LabelsPane {...props()} />);

    expect((screen.getByTestId('labels-draft-name') as HTMLInputElement).value).toBe('Blocked');
  });
});

describe('the colour popover’s stacking', () => {
  it('raises the pill holding the open palette, and the list above the add form', () => {
    const { container } = render(<LabelsPane {...props({ openColour: 'label-1' })} />);
    const pills = [...container.querySelectorAll('[data-label-id]')] as HTMLElement[];

    // react-native-web makes every `View` a stacking context (`z-index: 0`), so
    // a later pill — and the add form after the list — would otherwise take the
    // hit test over the palette.
    expect(pills[0].style.zIndex).toBe('30');
    expect((pills[0].parentElement as HTMLElement).style.zIndex).toBe('30');
  });
});
