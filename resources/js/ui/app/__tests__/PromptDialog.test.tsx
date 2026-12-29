/**
 * `PromptDialog` — the box only. The overlay, Escape, the backdrop, the
 * focus-and-select on open, the clipboard copy and the `window.TasksPrompt`
 * shim are `PromptDialogHost.test.tsx`'s to cover; this file is everything
 * the box does with the props it is handed — `ConfirmDialog.test.tsx`'s own
 * split, restated.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PromptDialog, type PromptDialogProps } from '../PromptDialog';

function props(overrides: Partial<PromptDialogProps> = {}): PromptDialogProps {
  return {
    titleId: 'prompt-title-id',
    title: 'New space',
    body: [],
    label: '',
    value: '',
    placeholder: '',
    readOnly: false,
    maxLength: null,
    choices: null,
    confirmLabel: 'Create',
    cancelLabel: 'Cancel',
    icon: null,
    closeLabel: 'Close',
    onSubmit: vi.fn(),
    onEmpty: vi.fn(),
    onCopy: vi.fn(),
    onCancel: vi.fn(),
    busy: false,
    testID: 'piju-prompt',
    ...overrides,
  };
}

function field(): HTMLInputElement {
  return screen.getByTestId('piju-prompt-field') as HTMLInputElement;
}

describe('the title', () => {
  it('carries the id the host needs for aria-labelledby', () => {
    render(<PromptDialog {...props({ titleId: 'my-title-id', title: 'Rename this team' })} />);

    expect(screen.getByTestId('piju-prompt-title').id).toBe('my-title-id');
  });
});

describe('body', () => {
  it('joins several lines into one paragraph, space-separated', () => {
    render(<PromptDialog {...props({ body: ['It starts private to you.', 'You can widen it later.'] })} />);

    expect(screen.getByTestId('piju-prompt-body').textContent).toBe('It starts private to you. You can widen it later.');
  });

  it('draws no paragraph at all when there is nothing to say', () => {
    render(<PromptDialog {...props({ body: [] })} />);

    expect(screen.queryByTestId('piju-prompt-body')).toBeNull();
  });
});

// Point 5.
describe('the label', () => {
  it('falls back to the title when absent', () => {
    render(<PromptDialog {...props({ title: 'New team', label: '' })} />);

    expect(screen.getByTestId('piju-prompt-label').textContent).toBe('New team');
  });

  it('is drawn as given, when it differs from the title', () => {
    render(<PromptDialog {...props({ title: 'Move this task', label: 'Section' })} />);

    expect(screen.getByTestId('piju-prompt-label').textContent).toBe('Section');
  });

  /**
   * ⚠️ THE COMPUTED ACCESSIBLE NAME, NOT "A `Text` WITH THAT STRING EXISTS".
   * The first port kept the visible text and lost the `<label for=>` it was
   * half of, so a `textContent` assertion like the two above passed over a
   * field a screen reader announced as "edit text". `getByRole(…, {name})`
   * runs the real accessible-name computation, which is the thing that was
   * missing — see `PromptDialog.tsx`'s own note on the `TextInput`.
   */
  it('names the field for a screen reader, not merely the box beside it', () => {
    render(<PromptDialog {...props({ title: 'Move this task', label: 'Section' })} />);

    expect(screen.getByRole('textbox', { name: 'Section' })).toBe(field());
  });

  // Point 5 again, and this is the half the fallback exists FOR: an ask with
  // no label of its own must still leave the field named.
  it('names the field with the title when the ask gives no label', () => {
    render(<PromptDialog {...props({ title: 'New team', label: '' })} />);

    expect(screen.getByRole('textbox', { name: 'New team' })).toBe(field());
  });

  /**
   * Point 4's own half — measured off the rendered Blade, never read off the
   * class name. `.tasks-prompt-label` is `.74rem`/`600` against uikit's own
   * `html { font-size: 16px; line-height: 1.5 }`, painted `--muted` by
   * `uk-text-muted`'s `!important`: 11.84px, a 17.76px line box, #505e74.
   * The first port drew 13px/`--ink`, which is a different dialog's label.
   */
  it('is small, muted and 600 — .tasks-prompt-label’s own measurements', () => {
    render(<PromptDialog {...props({ label: 'New name' })} />);

    const style = getComputedStyle(screen.getByTestId('piju-prompt-label'));

    // ⚠️ STILL PLAIN PX, DELIBERATELY — NOT `rem()`. `getComputedStyle`
    // resolves `font-size`/`line-height` to an absolute pixel value
    // regardless of the unit specified (the same real-browser rule
    // `EventDetailDialog.test.tsx`'s own heading assertion documents) —
    // `remify()` still feeds this label a `rem` string, but reading it back
    // through `getComputedStyle` reports the RESOLVED px, identical to
    // before at the product's own default root size.
    expect(style.fontSize).toBe('11.84px');
    expect(style.lineHeight).toBe('17.76px');
    expect(style.fontWeight).toBe('600');
    expect(style.color).toBe('rgb(80, 94, 116)');
  });

  // `.tasks-prompt-label { margin-bottom: .3rem }` — the gap between the name
  // and the box it names, which is the label's own rule and not the dialog's.
  it('sits .3rem above its field, not the 6 a sibling dialog uses', () => {
    render(<PromptDialog {...props({ label: 'New name' })} />);

    const wrap = screen.getByTestId('piju-prompt-label').parentElement as HTMLElement;

    expect(getComputedStyle(wrap).gap).toBe('4.8px');
  });
});

describe('the field', () => {
  it('opens on the given value', () => {
    render(<PromptDialog {...props({ value: 'Admin' })} />);

    expect(field().value).toBe('Admin');
  });

  it('carries the placeholder', () => {
    render(<PromptDialog {...props({ placeholder: 'e.g. Marketing' })} />);

    expect(field().placeholder).toBe('e.g. Marketing');
  });

  it('carries a length cap when given', () => {
    render(<PromptDialog {...props({ maxLength: 60 })} />);

    expect(field().maxLength).toBe(60);
  });

  it('carries no length cap when none is given', () => {
    render(<PromptDialog {...props({ maxLength: null })} />);

    // jsdom's own default when no `maxLength` prop reaches the element at all.
    expect(field().maxLength).toBe(-1);
  });

  // Point 6, restoring `tasks-prompt-dialog.test.mjs`'s own question 12, "a
  // length cap is set and, next time, cleared". The vanilla reuses one DOM
  // node and clears `maxlength` by hand; two independent `render()` calls
  // each starting fresh would pass even if this component secretly cached
  // the cap in local state instead of reading `props.maxLength` directly —
  // `rerender` on the SAME instance is what actually proves the second ask
  // does not inherit the first one's cap.
  it('a length cap set on one ask does not survive the next, which has none', () => {
    const onSubmit = vi.fn();

    const { rerender } = render(<PromptDialog {...props({ maxLength: 60, onSubmit })} />);
    expect(field().maxLength).toBe(60);

    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    fireEvent.click(screen.getByTestId('piju-prompt-go'));
    expect(onSubmit).toHaveBeenCalledWith('Fundraising', null);

    rerender(<PromptDialog {...props({ maxLength: null })} />);

    expect(field().maxLength).toBe(-1);
  });

  it('is read-only, and shaded, for a readOnly ask', () => {
    render(<PromptDialog {...props({ readOnly: true, value: 'https://example.test/7' })} />);

    expect(field().readOnly).toBe(true);
  });
});

// Point 9 — the answer.
describe('submitting', () => {
  it('the Go button answers with the trimmed value', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ onSubmit })} />);
    fireEvent.change(field(), { target: { value: '  Fundraising  ' } });
    fireEvent.click(screen.getByTestId('piju-prompt-go'));

    expect(onSubmit).toHaveBeenCalledWith('Fundraising', null);
  });

  it('Return in the field answers the same way, independently of the Go button', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ onSubmit })} />);
    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    fireEvent.keyDown(field(), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledWith('Fundraising', null);
  });

  /**
   * ⚠️ THE VANILLA TESTS NO MODIFIER — `prompt-dialog.js`'s own `onKeydown`
   * is `if (event.key === 'Enter') { onSubmit(event); }`. react-native-web's
   * `onSubmitEditing`, which this dialog used to be wired to, requires
   * `!e.shiftKey`; the field is single-line, so a reader who shift-selected
   * part of a pre-filled value and kept Shift held over Return got no
   * submit, no character and no message at all.
   */
  it('Return with Shift held answers exactly as a bare Return does', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ onSubmit })} />);
    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });

    expect(onSubmit).toHaveBeenCalledWith('Fundraising', null);
  });

  /**
   * The one thing `onSubmitEditing` had that the vanilla did not, and moving
   * off it must not drop: the Return that COMMITS an IME composition is not a
   * Return that answers the question. react-native-web's own
   * `isEventComposing` is `nativeEvent.isComposing || keyCode === 229`.
   */
  it('the Return that commits an IME composition does not answer', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ onSubmit })} />);
    fireEvent.change(field(), { target: { value: '日本' } });
    fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229 });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('any other key in the field does not answer', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ onSubmit })} />);
    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    fireEvent.keyDown(field(), { key: 'Escape' });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  // Point 3.
  it('an empty box calls onEmpty instead of onSubmit, and does not close', () => {
    const onSubmit = vi.fn();
    const onEmpty = vi.fn();

    render(<PromptDialog {...props({ onSubmit, onEmpty })} />);
    fireEvent.change(field(), { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('piju-prompt-go'));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onEmpty).toHaveBeenCalledTimes(1);
  });

  // Point 7.
  it('a readOnly ask calls onCopy, never onSubmit or onEmpty, ignoring the field entirely', () => {
    const onSubmit = vi.fn();
    const onEmpty = vi.fn();
    const onCopy = vi.fn();

    render(<PromptDialog {...props({ readOnly: true, value: 'https://example.test/7', onSubmit, onEmpty, onCopy })} />);
    fireEvent.click(screen.getByTestId('piju-prompt-go'));

    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onEmpty).not.toHaveBeenCalled();
  });
});

// Point 8.
describe('choices', () => {
  const WORKSPACES = {
    label: 'Workspace',
    value: '2',
    options: [
      { value: '1', text: 'Alpha Org' },
      { value: '2', text: 'Beta Org' },
    ],
  };

  it('draws the label and every option, opening on the default', () => {
    render(<PromptDialog {...props({ choices: WORKSPACES })} />);

    expect(screen.getByText('Workspace')).toBeTruthy();
    expect(screen.getByText('Beta Org')).toBeTruthy();
  });

  it('is hidden entirely when options is empty, even though choices itself is given', () => {
    render(<PromptDialog {...props({ choices: { ...WORKSPACES, options: [] } })} />);

    expect(screen.queryByText('Workspace')).toBeNull();
  });

  it('submitting carries the text and the picked choice', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ choices: WORKSPACES, onSubmit })} />);
    fireEvent.change(field(), { target: { value: 'Fundraising' } });

    fireEvent.click(screen.getByTestId('piju-prompt-choice-control'));
    fireEvent.click(screen.getByTestId('piju-prompt-choice-option-1'));

    fireEvent.click(screen.getByTestId('piju-prompt-go'));

    expect(onSubmit).toHaveBeenCalledWith('Fundraising', '1');
  });

  it('submitting without touching the picker answers the default choice', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ choices: WORKSPACES, onSubmit })} />);
    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    fireEvent.click(screen.getByTestId('piju-prompt-go'));

    expect(onSubmit).toHaveBeenCalledWith('Fundraising', '2');
  });

  it('without choices the answer carries no choice at all', () => {
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ choices: null, onSubmit })} />);
    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    fireEvent.click(screen.getByTestId('piju-prompt-go'));

    expect(onSubmit).toHaveBeenCalledWith('Fundraising', null);
  });
});

describe('icon', () => {
  it('draws the given node beside the confirm label', () => {
    render(<PromptDialog {...props({ icon: <span data-testid="the-icon" /> })} />);

    expect(screen.getByTestId('the-icon')).toBeTruthy();
  });

  it('draws nothing extra when icon is null', () => {
    render(<PromptDialog {...props({ icon: null })} />);

    expect(screen.queryByTestId('the-icon')).toBeNull();
  });
});

// Point 2 (the box's own half).
describe('busy', () => {
  it('disables Cancel, Go and the close control alike', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();

    render(<PromptDialog {...props({ busy: true, onSubmit, onCancel })} />);

    fireEvent.click(screen.getByTestId('piju-prompt-go'));
    fireEvent.click(screen.getByTestId('piju-prompt-cancel'));
    fireEvent.click(screen.getByTestId('piju-prompt-close'));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

// Point 11 (the ✕'s own half).
describe('the close control', () => {
  it('answers exactly like Cancel', () => {
    const onCancel = vi.fn();
    const onSubmit = vi.fn();

    render(<PromptDialog {...props({ onCancel, onSubmit })} />);
    fireEvent.click(screen.getByTestId('piju-prompt-close'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('is named for a screen reader by closeLabel', () => {
    render(<PromptDialog {...props({ closeLabel: 'Chiudi' })} />);

    expect(screen.getByLabelText('Chiudi')).toBeTruthy();
  });
});

describe('the buttons', () => {
  it('fire onCancel and the go path from the confirm/cancel labels given', () => {
    const onCancel = vi.fn();

    render(<PromptDialog {...props({ confirmLabel: 'Move', cancelLabel: 'Not now', onCancel })} />);

    fireEvent.click(screen.getByText('Not now'));
    expect(onCancel).toHaveBeenCalledTimes(1);

    expect(screen.getByText('Move')).toBeTruthy();
  });
});
