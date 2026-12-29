/**
 * The inline confirm panel: absent when closed, asks for typed confirmation
 * only when told to, and never carries a stale typed name into a second open.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmPanel, type ConfirmPanelProps } from '../../components/system/ConfirmPanel';

function defaultProps(): ConfirmPanelProps {
  return {
    open: true,
    title: 'Delete this workspace?',
    confirmLabel: 'Delete',
    cancelLabel: 'Cancel',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
  };
}

describe('when closed', () => {
  it('renders nothing', () => {
    const { container } = render(<ConfirmPanel {...defaultProps()} open={false} />);

    expect(container.firstChild).toBeNull();
  });
});

describe('when open', () => {
  it('draws the title, and the body/note when given', () => {
    render(<ConfirmPanel {...defaultProps()} body="This cannot be undone." note="Every board in it goes too." />);

    expect(screen.getByText('Delete this workspace?')).toBeTruthy();
    expect(screen.getByText('This cannot be undone.')).toBeTruthy();
    expect(screen.getByText('Every board in it goes too.')).toBeTruthy();
  });

  it('calls onCancel from the cancel button', () => {
    const onCancel = vi.fn();

    render(<ConfirmPanel {...defaultProps()} onCancel={onCancel} />);
    fireEvent.click(screen.getByText('Cancel'));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('calls onConfirm with an empty string when there is no typed field', () => {
    const onConfirm = vi.fn();

    render(<ConfirmPanel {...defaultProps()} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByText('Delete'));

    expect(onConfirm).toHaveBeenCalledWith('');
  });
});

describe('the typed field', () => {
  it('is drawn only when typedLabel is given', () => {
    const { rerender } = render(<ConfirmPanel {...defaultProps()} />);

    expect(screen.queryByText('Type the workspace name')).toBeNull();

    rerender(<ConfirmPanel {...defaultProps()} typedLabel="Type the workspace name" />);

    expect(screen.getByText('Type the workspace name')).toBeTruthy();
  });

  it('passes what was typed to onConfirm', () => {
    const onConfirm = vi.fn();

    render(<ConfirmPanel {...defaultProps()} onConfirm={onConfirm} typedLabel="Type the workspace name" />);

    fireEvent.change(screen.getByLabelText('Type the workspace name'), { target: { value: 'Marketing site' } });
    fireEvent.click(screen.getByText('Delete'));

    expect(onConfirm).toHaveBeenCalledWith('Marketing site');
  });

  it('does not carry a typed name from one open into the next', () => {
    const onConfirm = vi.fn();

    const { rerender } = render(
      <ConfirmPanel {...defaultProps()} onConfirm={onConfirm} typedLabel="Type the workspace name" />
    );

    fireEvent.change(screen.getByLabelText('Type the workspace name'), { target: { value: 'Marketing site' } });

    // Close, then reopen — as a caller that keeps this component mounted and
    // only flips `open` would.
    rerender(<ConfirmPanel {...defaultProps()} onConfirm={onConfirm} open={false} typedLabel="Type the workspace name" />);
    rerender(<ConfirmPanel {...defaultProps()} onConfirm={onConfirm} open typedLabel="Type the workspace name" />);

    fireEvent.click(screen.getByText('Delete'));

    expect(onConfirm).toHaveBeenCalledWith('');
  });
});
