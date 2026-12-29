/**
 * The dialog the banner's button opens. Props and callbacks only — it knows no
 * transport, and every sentence it draws arrived finished.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmEmailDialogView, type ConfirmEmailDialogViewProps } from '../../components/auth/ConfirmEmailDialogView';

function props(over: Partial<ConfirmEmailDialogViewProps> = {}): ConfirmEmailDialogViewProps {
  return {
    title: 'Confirm your email address',
    body: 'We sent a link to dev@piju.test.',
    email: 'dev@piju.test',
    resendLabel: 'Send another link',
    changeLead: 'Typed the wrong address?',
    emailLabel: 'Email',
    sendLabel: 'Send it there',
    closeLabel: 'Close',
    onResend: vi.fn(),
    onSend: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
}

describe('ConfirmEmailDialogView', () => {
  it('draws the errand, the way out and the way on', () => {
    render(<ConfirmEmailDialogView {...props()} />);

    expect(screen.getByText('Confirm your email address')).toBeTruthy();
    expect(screen.getByText('We sent a link to dev@piju.test.')).toBeTruthy();
    expect(screen.getByText('Send another link')).toBeTruthy();
    expect(screen.getByText('Typed the wrong address?')).toBeTruthy();
    expect(screen.getByText('Close')).toBeTruthy();
  });

  it('starts the field at the address the sentence names', () => {
    const { container } = render(<ConfirmEmailDialogView {...props()} />);

    const field = container.querySelector('input') as HTMLInputElement;

    expect(field.value).toBe('dev@piju.test');
  });

  it('sends what was typed, not what it started with', () => {
    const onSend = vi.fn();

    const { container } = render(<ConfirmEmailDialogView {...props({ onSend })} />);

    const field = container.querySelector('input') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'new@piju.test' } });
    fireEvent.click(screen.getByText('Send it there'));

    expect(onSend).toHaveBeenCalledWith('new@piju.test');
  });

  /**
   * ⚠️ THE FIELD IS UNCONTROLLED, so this is the case a `defaultValue` alone
   * gets wrong: the server moved the address under a mounted input. The `key`
   * is what remounts it, and the ref behind `onSend` has to follow.
   */
  it('follows the address when the server moves it', () => {
    const onSend = vi.fn();

    const view = render(<ConfirmEmailDialogView {...props({ onSend })} />);

    view.rerender(<ConfirmEmailDialogView {...props({ onSend, email: 'moved@piju.test' })} />);

    const field = view.container.querySelector('input') as HTMLInputElement;

    expect(field.value).toBe('moved@piju.test');

    fireEvent.click(screen.getByText('Send it there'));

    expect(onSend).toHaveBeenCalledWith('moved@piju.test');
  });

  it('reports what the last write answered', () => {
    render(<ConfirmEmailDialogView {...props({ message: 'Sent. Give it a minute.' })} />);

    expect(screen.getByText('Sent. Give it a minute.')).toBeTruthy();
  });

  it('shows the field its own error', () => {
    render(<ConfirmEmailDialogView {...props({ error: 'That address is not valid.' })} />);

    expect(screen.getByText('That address is not valid.')).toBeTruthy();
  });

  it('refuses a second write while one is in flight', () => {
    const onResend = vi.fn();

    render(<ConfirmEmailDialogView {...props({ busy: true, onResend })} />);

    fireEvent.click(screen.getByText('Send another link'));

    expect(onResend).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ ENTER WAS THE ONE WAY PAST THE LOCK. Both buttons take `disabled`;
   * `Field` has none and forwards `onSubmitEditing` unconditionally, so
   * repeated Enters fired concurrent writes — each re-issuing the link, each
   * warning the old mailbox, each spending one of three hourly slots.
   */
  it('refuses Enter in the field while a write is in flight', () => {
    const onSend = vi.fn();

    const { container } = render(<ConfirmEmailDialogView {...props({ busy: true, onSend })} />);

    const field = container.querySelector('input') as HTMLInputElement;

    fireEvent.keyPress(field, { key: 'Enter', code: 'Enter', charCode: 13 });
    fireEvent.submit(field);

    expect(onSend).not.toHaveBeenCalled();
  });

  /** The answer has to reach a screen reader; nothing else announces it. */
  it('marks the answer as a live region', () => {
    render(<ConfirmEmailDialogView {...props({ message: 'Sent. Give it a minute.' })} />);

    const region = document.querySelector('[data-testid="confirm-email-message"]') as HTMLElement;

    expect(region.getAttribute('role')).toBe('status');
    expect(region.textContent).toBe('Sent. Give it a minute.');
  });

  /**
   * There is nothing left to ask for: a resend button over "already
   * confirmed" is an offer to do something that cannot happen.
   */
  it('keeps only the way out once the account has proved itself', () => {
    render(
      <ConfirmEmailDialogView
        {...props({ settled: true, message: 'That address is already confirmed.' })}
      />
    );

    expect(screen.getByText('That address is already confirmed.')).toBeTruthy();
    expect(screen.getByText('Close')).toBeTruthy();
    expect(screen.queryByText('Send another link')).toBeNull();
    expect(screen.queryByText('Send it there')).toBeNull();
    expect(screen.queryByText('Typed the wrong address?')).toBeNull();
  });
});
