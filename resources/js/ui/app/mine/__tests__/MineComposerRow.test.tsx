/**
 * `MineAddTaskRow` and `MineComposerRow` — the `+ Add task` row at the foot of
 * a section and the draft row that opens above it.
 *
 * ⚠️ EVERY ONE OF THESE ASSERTS A RULE `task-create.js` STATES, not that a
 * handler fired. The map for this page is explicit that a green suite asserting
 * clicks rather than outcomes is how 29 defects shipped once already: the four
 * that matter here are Enter-commits-and-stays-open, Escape-closes,
 * an-unsubmittable-title-closes-rather-than-posting, and a-blur-with-text-in-
 * the-box-does-neither.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';
import {
  isMineComposerSubmittable,
  MineAddTaskRow,
  MineComposerRow,
  type MineAddTaskRowProps,
  type MineComposerRowProps,
} from '../MineComposerRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function column(key: string, overrides: Partial<MineColumn> = {}): MineColumn {
  return {
    key,
    label: key,
    class: `tasks-col-${key}`,
    cellClass: `tasks-col-${key}`,
    hidden: false,
    locked: false,
    sortable: false,
    groupable: false,
    sort: null,
    ...overrides,
  };
}

function addRow(overrides: Partial<MineAddTaskRowProps> = {}) {
  const onPress = vi.fn();
  const props: MineAddTaskRowProps = { label: 'Add task', icon, onPress, testID: 'add', ...overrides };

  render(<MineAddTaskRow {...props} />);

  return { onPress: props.onPress as ReturnType<typeof vi.fn> };
}

function composer(overrides: Partial<MineComposerRowProps> = {}) {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  const onChangeText = vi.fn();
  const props: MineComposerRowProps = {
    placeholder: 'New task',
    accessibilityLabel: 'Tasks',
    columns: [column('label'), column('assignee'), column('due')],
    confirmLabel: 'Add task',
    onSubmit,
    onClose,
    onChangeText,
    testID: 'draft',
    ...overrides,
  };

  const view = render(<MineComposerRow {...props} />);
  const field = screen.getByTestId('draft-field') as HTMLInputElement;

  return { view, field, onSubmit, onClose, onChangeText, props };
}

/** Type into an uncontrolled react-native-web `TextInput` the way a reader does. */
function type(field: HTMLInputElement, text: string): void {
  fireEvent.change(field, { target: { value: text } });
}

describe('isMineComposerSubmittable — task-create.js:215-217, character for character', () => {
  it('refuses an empty string, whitespace and a non-string', () => {
    expect(isMineComposerSubmittable('')).toBe(false);
    expect(isMineComposerSubmittable('   \t\n ')).toBe(false);
    expect(isMineComposerSubmittable(undefined as unknown as string)).toBe(false);
  });

  it('accepts anything with a character in it', () => {
    expect(isMineComposerSubmittable(' a ')).toBe(true);
  });
});

describe('the "+ Add task" row', () => {
  it('draws the word and the plus, and presses', () => {
    const { onPress } = addRow();

    expect(screen.getByTestId('icon:fas fa-plus')).toBeTruthy();
    expect(screen.getByTestId('add').textContent).toContain('Add task');

    fireEvent.click(screen.getByTestId('add-button'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the row and hides only the button while the composer is open — openListComposer()s own `button.hidden = true`', () => {
    addRow({ hidden: true });

    expect(screen.getByTestId('add')).toBeTruthy();
    expect(screen.queryByTestId('add-button')).toBeNull();
  });
});

describe('the draft row', () => {
  it('draws one inert cell per column past the name, and skips a hidden one — the grid keeps its widths', () => {
    composer({ columns: [column('label'), column('assignee', { hidden: true }), column('due')] });

    expect(screen.getByTestId('draft-cell-label')).toBeTruthy();
    expect(screen.getByTestId('draft-cell-due')).toBeTruthy();
    expect(screen.queryByTestId('draft-cell-assignee')).toBeNull();
  });

  it('names the box for a screen reader and invites with the placeholder', () => {
    const { field } = composer();

    expect(field.getAttribute('aria-label')).toBe('Tasks');
    expect(field.getAttribute('placeholder')).toBe('New task');
  });

  it('seeds the box from `value`, so a remount past the window keeps what was typed', () => {
    const { field } = composer({ value: 'half a name' });

    expect(field.value).toBe('half a name');
  });

  it('mirrors every keystroke to the host', () => {
    const { field, onChangeText } = composer();

    type(field, 'Wri');
    type(field, 'Write it');

    expect(onChangeText).toHaveBeenLastCalledWith('Write it');
  });

  it('draws a muted Enter reminder at the end of the name column — ↵ keycap + Add task', () => {
    composer();

    const hint = screen.getByTestId('draft-confirm');
    expect(hint.textContent).toContain('↵');
    expect(hint.textContent).toContain('Add task');
  });

  it('draws no reminder when the host has not wired the word', () => {
    composer({ confirmLabel: undefined });

    expect(screen.queryByTestId('draft-confirm')).toBeNull();
  });
});

describe('committing', () => {
  it('Enter sends the TRIMMED title and does not close — the composer stays open for the next task', () => {
    const { field, onSubmit, onClose } = composer();

    type(field, '  Write the brief  ');
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledWith('Write the brief');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('an empty Enter CLOSES rather than posting — task-create.js:1587-1591', () => {
    const { field, onSubmit, onClose } = composer();

    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a whitespace-only Enter is the same act', () => {
    const { field, onSubmit, onClose } = composer();

    type(field, '   ');
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('dismissing', () => {
  it('Escape closes, whatever is in the box', () => {
    const { field, onClose, onSubmit } = composer();

    type(field, 'Something typed');
    fireEvent.keyDown(field, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('a blur on an EMPTY box closes it', () => {
    const { field, onClose } = composer();

    fireEvent.blur(field);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a blur with something typed neither closes NOR posts — task-create.js:1622-1626', () => {
    const { field, onClose, onSubmit } = composer();

    type(field, 'Half a thought');
    fireEvent.blur(field);

    expect(onClose).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('the round trip', () => {
  it('is read-only while the create is in the air, and still focusable — never `disabled`', () => {
    const { field } = composer({ busy: true });

    expect(field.readOnly).toBe(true);
    expect(field.disabled).toBe(false);
  });

  it('comes back to life when the host clears `busy`', () => {
    const { view, field, props } = composer({ busy: true });

    view.rerender(<MineComposerRow {...props} busy={false} />);

    expect((screen.getByTestId('draft-field') as HTMLInputElement).readOnly).toBe(false);
    expect(field.isConnected).toBe(true);
  });
});

describe('focusToken', () => {
  it('remounts the box empty after a commit — the host sets `value` back to "" and bumps the token', () => {
    const { view, props } = composer({ value: '', focusToken: 0 });
    const field = screen.getByTestId('draft-field') as HTMLInputElement;

    type(field, 'Filed');
    view.rerender(<MineComposerRow {...props} value="" focusToken={1} />);

    expect((screen.getByTestId('draft-field') as HTMLInputElement).value).toBe('');
  });

  it('a bump that does NOT change `value` keeps what was typed — a second press on an open composer only re-focuses', () => {
    const { view, props } = composer({ value: 'Mid sentence', focusToken: 0 });

    view.rerender(<MineComposerRow {...props} value="Mid sentence" focusToken={1} />);

    expect((screen.getByTestId('draft-field') as HTMLInputElement).value).toBe('Mid sentence');
  });

  it('puts the caret in the box on the first render, and back in it on a bump — openListComposer()s own "focus the existing one"', () => {
    const { view, props } = composer({ value: '', focusToken: 0 });

    expect(document.activeElement).toBe(screen.getByTestId('draft-field'));

    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).not.toBe(screen.getByTestId('draft-field'));

    view.rerender(<MineComposerRow {...props} value="" focusToken={1} />);

    expect(document.activeElement).toBe(screen.getByTestId('draft-field'));
  });

  it('Escape still closes after a remount — the listener follows the new node', () => {
    const { view, props, onClose } = composer({ focusToken: 0 });

    view.rerender(<MineComposerRow {...props} value="" focusToken={1} />);
    fireEvent.keyDown(screen.getByTestId('draft-field'), { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('pasting', () => {
  it('hands the clipboard event straight to the host — the seam a rows own name already uses', () => {
    const onPaste = vi.fn();
    const { field } = composer({ onPaste });

    fireEvent.paste(field);

    expect(onPaste).toHaveBeenCalledTimes(1);
  });
});
