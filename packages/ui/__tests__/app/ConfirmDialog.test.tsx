/**
 * `ConfirmDialog` — the box only. The overlay, Escape, the backdrop, the
 * focus trap, the `window.TasksConfirm` shim and the translated defaults are
 * `ConfirmDialogHost.test.tsx`'s to cover; this file is everything the box
 * does with the props it is handed.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmDialog, type ConfirmDialogProps } from '../../components/app/ConfirmDialog';

function props(overrides: Partial<ConfirmDialogProps> = {}): ConfirmDialogProps {
  return {
    titleId: 'confirm-title-id',
    title: 'Delete this section?',
    body: [],
    question: null,
    costs: [],
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    icon: null,
    danger: false,
    closeLabel: 'Close',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    busy: false,
    testID: 'piju-confirm',
    ...overrides,
  };
}

describe('the title', () => {
  it('carries the id the host needs for aria-labelledby', () => {
    render(<ConfirmDialog {...props({ titleId: 'my-title-id', title: 'Are you sure?' })} />);

    expect(screen.getByText('Are you sure?').id).toBe('my-title-id');
  });
});

// Point 3.
describe('body', () => {
  it('joins several lines into one paragraph, space-separated', () => {
    render(<ConfirmDialog {...props({ body: ['First sentence.', 'Second sentence.'] })} />);

    expect(screen.getByTestId('piju-confirm-body').textContent).toBe('First sentence. Second sentence.');
  });

  it('draws no paragraph at all when there is nothing to say', () => {
    render(<ConfirmDialog {...props({ body: [] })} />);

    expect(screen.queryByTestId('piju-confirm-body')).toBeNull();
  });
});

// Point 4.
describe('question', () => {
  it('draws its own paragraph when given', () => {
    render(<ConfirmDialog {...props({ question: 'Delete the sub-tasks too?' })} />);

    expect(screen.getByTestId('piju-confirm-question').textContent).toBe('Delete the sub-tasks too?');
  });

  it('draws nothing when there is no second decision', () => {
    render(<ConfirmDialog {...props({ question: null })} />);

    expect(screen.queryByTestId('piju-confirm-question')).toBeNull();
  });
});

// Point 5.
describe('costs', () => {
  it('draws one list item per cost, as plain text', () => {
    render(
      <ConfirmDialog
        {...props({ costs: ['Its notes move to Unfiled.', 'Its members lose access.'] })}
      />
    );

    const list = screen.getByTestId('piju-confirm-costs');
    const items = within(list).getAllByRole('listitem');

    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('Its notes move to Unfiled.');
    expect(items[1]?.textContent).toContain('Its members lose access.');
  });

  it('draws no list at all when there are no costs', () => {
    render(<ConfirmDialog {...props({ costs: [] })} />);

    expect(screen.queryByTestId('piju-confirm-costs')).toBeNull();
  });
});

// Point 6.
describe('icon', () => {
  it('draws the given node beside the confirm label', () => {
    render(<ConfirmDialog {...props({ icon: <span data-testid="the-icon" /> })} />);

    expect(screen.getByTestId('the-icon')).toBeTruthy();
  });

  it('draws nothing extra when icon is null — actively cleared, not left over from the last question', () => {
    render(<ConfirmDialog {...props({ icon: null })} />);

    expect(screen.queryByTestId('the-icon')).toBeNull();
  });
});

// Point 7.
describe('tone', () => {
  it('paints the confirm button differently for danger than for the default tone', () => {
    const { unmount } = render(<ConfirmDialog {...props({ danger: false })} />);
    const primaryColor = screen.getByTestId('piju-confirm-confirm').style.backgroundColor;

    unmount();

    render(<ConfirmDialog {...props({ danger: true })} />);
    const dangerColor = screen.getByTestId('piju-confirm-confirm').style.backgroundColor;

    expect(primaryColor).not.toBe('');
    expect(dangerColor).not.toBe('');
    expect(dangerColor).not.toBe(primaryColor);
  });
});

// Point 8 (the box's own half — the host and the store are what make a
// double click resolve only once; this asserts the box actually goes dead).
describe('busy', () => {
  it('disables the confirm button, the cancel button and the close control alike', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(<ConfirmDialog {...props({ busy: true, onConfirm, onCancel })} />);

    fireEvent.click(screen.getByTestId('piju-confirm-confirm'));
    fireEvent.click(screen.getByTestId('piju-confirm-cancel'));
    fireEvent.click(screen.getByTestId('piju-confirm-close'));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

// Point 9 (the ✕'s own half).
describe('the close control', () => {
  it('answers exactly like Cancel, never like an unanswered question', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(<ConfirmDialog {...props({ onCancel, onConfirm })} />);
    fireEvent.click(screen.getByTestId('piju-confirm-close'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is named for a screen reader by closeLabel, not a hard-coded word', () => {
    render(<ConfirmDialog {...props({ closeLabel: 'Chiudi' })} />);

    expect(screen.getByLabelText('Chiudi')).toBeTruthy();
  });
});

describe('the buttons', () => {
  it('fire onConfirm and onCancel from the confirm/cancel labels given', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(<ConfirmDialog {...props({ confirmLabel: 'Delete it', cancelLabel: 'Keep it', onConfirm, onCancel })} />);

    fireEvent.click(screen.getByText('Keep it'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Delete it'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
