/**
 * `settings/partials/ai-body.blade.php`'s content: the no-key notice (only
 * while none exists), the enabled switch and the instructions field
 * (greyed, not hidden, for a viewer), the spend line, and Save swapping for
 * a read-only hint under `!canEdit`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AiView, type AiViewProps } from '../../../components/app/workspace/AiView';

const TEXT: AiViewProps['text'] = {
  intro: 'This is shared with every reader in the workspace.',
  breakHeading: 'Break into steps',
  enabledLabel: 'Offer "Break into steps"',
  enabledHint: 'Lets anyone here ask a task to be split up.',
  instructionsLabel: 'What the model should know',
  instructionsPlaceholder: 'Who approves things, what the finance calendar is called…',
  instructionsHint: 'Prepended to every call this workspace makes.',
  save: 'Save',
  readOnly: 'Only a workspace admin can change this.',
};

function props(overrides: Partial<AiViewProps> = {}): AiViewProps {
  return {
    canEdit: true,
    aiHasApiKey: true,
    noKeyNotice: null,
    spendLine: '$4.20 spent this month',
    instructionsMaxLength: 2000,
    values: { enabled: true, instructions: 'Ask finance before touching budgets.' },
    onChange: vi.fn(),
    onSave: vi.fn(),
    text: TEXT,
    testID: 'ai-view',
    ...overrides,
  };
}

describe('the no-key notice', () => {
  it('is drawn when there is no key', () => {
    render(<AiView {...props({ aiHasApiKey: false, noKeyNotice: 'Set a key on Settings › AI.' })} />);

    expect(screen.getByTestId('ai-no-key')).toBeTruthy();
    expect(screen.getByText('Set a key on Settings › AI.')).toBeTruthy();
  });

  it('is not drawn once a key exists', () => {
    render(<AiView {...props({ aiHasApiKey: true, noKeyNotice: null })} />);

    expect(screen.queryByTestId('ai-no-key')).toBeNull();
  });
});

describe('the enabled switch', () => {
  it('reflects values.enabled', () => {
    render(<AiView {...props({ values: { enabled: true, instructions: '' } })} />);

    expect(screen.getByRole('switch')).toHaveProperty('checked', true);
  });

  it('reaches onChange with the flipped value', () => {
    const onChange = vi.fn();

    render(<AiView {...props({ onChange, values: { enabled: false, instructions: '' } })} />);
    fireEvent.click(screen.getByRole('switch'));

    expect(onChange).toHaveBeenCalledWith('enabled', true);
  });

  it('is disabled, not hidden, when canEdit is false — the reader still sees the setting', () => {
    render(<AiView {...props({ canEdit: false })} />);

    expect(screen.getByRole('switch')).toBeTruthy();
    expect(screen.getByRole('switch')).toHaveProperty('disabled', true);
  });
});

describe('the instructions field', () => {
  it('seeds its initial text from values.instructions', () => {
    render(<AiView {...props({ values: { enabled: true, instructions: 'Ask finance first.' } })} />);

    expect(screen.getByDisplayValue('Ask finance first.')).toBeTruthy();
  });

  it('reaches onChange on every keystroke', () => {
    const onChange = vi.fn();

    render(<AiView {...props({ onChange, values: { enabled: true, instructions: '' } })} />);
    fireEvent.change(screen.getByPlaceholderText(TEXT.instructionsPlaceholder), { target: { value: 'New note.' } });

    expect(onChange).toHaveBeenCalledWith('instructions', 'New note.');
  });

  it('carries the max length through', () => {
    render(<AiView {...props({ instructionsMaxLength: 2000 })} />);

    expect(screen.getByPlaceholderText(TEXT.instructionsPlaceholder)).toHaveProperty('maxLength', 2000);
  });

  it('is read-only, not removed, when canEdit is false', () => {
    render(<AiView {...props({ canEdit: false })} />);

    expect(screen.getByPlaceholderText(TEXT.instructionsPlaceholder)).toHaveProperty('readOnly', true);
  });
});

describe('the spend line', () => {
  it('is drawn as given, not recomposed', () => {
    render(<AiView {...props({ spendLine: '$4.20 spent this month' })} />);

    expect(screen.getByText('$4.20 spent this month')).toBeTruthy();
  });
});

describe('save', () => {
  it('is offered and calls onSave when canEdit is true', () => {
    const onSave = vi.fn();

    render(<AiView {...props({ canEdit: true, onSave })} />);
    fireEvent.click(screen.getByTestId('ai-save'));

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('is replaced by the read-only hint, not merely disabled, when canEdit is false', () => {
    render(<AiView {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('ai-save')).toBeNull();
    expect(screen.getByText('Only a workspace admin can change this.')).toBeTruthy();
  });

  // Work surfaces page 14 follow-up: react-native-web's own default
  // `flexDirection` is `column`, unlike a real `<button>` — left unset, the
  // icon stacked above the label instead of sitting beside it (measured live
  // on this button's twin at `/workspace/reminders`).
  it('lays the icon out beside the label, not above it', () => {
    render(<AiView {...props()} />);

    expect(screen.getByTestId('ai-save').style.flexDirection).toBe('row');
  });

  // `saveIcon` is a raw DOM node (`<i className="fas …">`), not a `<Text>`,
  // so it can only inherit a colour the button itself carries. jsdom cannot
  // compute inheritance, so this asserts what it CAN see.
  it('sets its own text colour, so the icon can inherit it', () => {
    render(<AiView {...props()} />);

    const button = screen.getByTestId('ai-save').style.color;

    expect(button).not.toBe('');
    expect(button).not.toBe('rgb(0, 0, 0)');
    expect(button).toBe(screen.getByText('Save').style.color);
  });
});

describe('testID', () => {
  it('carries through to the root', () => {
    render(<AiView {...props()} />);

    expect(screen.getByTestId('ai-view')).toBeTruthy();
  });
});

// Work surfaces page 14 fix batch: `ai-body.blade.php`'s own `id="ai-break"`
// (`:30`), restored on the one heading this screen draws.
describe('heading anchor', () => {
  it('carries the deleted Blade\'s own id', () => {
    render(<AiView {...props()} />);

    expect(document.getElementById('ai-break')).toBe(screen.getByText('Break into steps'));
  });
});

describe('the notes switch (D6)', () => {
  const text = { ...TEXT, notesEnabledLabel: 'Let the AI read notes', notesEnabledHint: 'Off by default.' };

  it('is not drawn when the host sends no value', () => {
    render(<AiView {...props({ text })} />);

    expect(screen.queryByTestId('ai-notes-switch')).toBeNull();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });

  it('is drawn with its own words and reports its own field', () => {
    const onChange = vi.fn();

    render(<AiView {...props({ text, onChange, values: { enabled: true, instructions: '', notes: false } })} />);
    expect(screen.getByText('Let the AI read notes')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Let the AI read notes'));

    expect(onChange).toHaveBeenCalledWith('notes', true);
  });

  it('is disabled for a reader who may not edit', () => {
    render(<AiView {...props({ text, canEdit: false, values: { enabled: true, instructions: '', notes: true } })} />);

    expect(screen.getAllByRole('switch')[1]).toHaveProperty('disabled', true);
  });
});
