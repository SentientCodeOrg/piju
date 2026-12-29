/**
 * The ninth guest screen: one composed sentence, a resend button, and the
 * two link nodes the container builds — `changeAddress` and `back`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { VerifyEmailView, type VerifyEmailViewProps } from '../../components/auth/VerifyEmailView';

const LABELS = { resend: 'Send another link' };

function draw(over: Partial<VerifyEmailViewProps> = {}) {
  return render(
    <VerifyEmailView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="One link, and you are done."
      body="We sent a link to someone@piju.test. Open it and this account is confirmed."
      labels={LABELS}
      busy={false}
      onResend={vi.fn()}
      {...over}
    />
  );
}

describe('VerifyEmailView', () => {
  it('draws the lead, the composed sentence and the resend button', () => {
    draw();

    expect(screen.getByText('One link, and you are done.')).toBeTruthy();
    expect(
      screen.getByText('We sent a link to someone@piju.test. Open it and this account is confirmed.')
    ).toBeTruthy();
    expect(screen.getByTestId('verify-email-resend')).toBeTruthy();
  });

  it('draws the wall sentence just the same, unaware it is a different case', () => {
    draw({
      lead: 'Confirm your address to carry on',
      body: 'It has been 7 days since this account was created. Open the link we sent to someone@piju.test, or send yourself another one.',
    });

    expect(screen.getByText('Confirm your address to carry on')).toBeTruthy();
    expect(screen.getByText(/It has been 7 days/)).toBeTruthy();
  });

  it('fires the resend callback from the button', () => {
    const onResend = vi.fn();

    draw({ onResend });
    fireEvent.click(screen.getByTestId('verify-email-resend'));

    expect(onResend).toHaveBeenCalledTimes(1);
  });

  it('does not fire a second resend while one is in flight', () => {
    const onResend = vi.fn();

    draw({ busy: true, onResend });
    fireEvent.click(screen.getByTestId('verify-email-resend'));

    expect(onResend).not.toHaveBeenCalled();
  });

  it('draws one error line and one notice, or neither', () => {
    const { rerender } = draw();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();

    rerender(
      <VerifyEmailView
        markSrc="/mark.svg"
        brandName="PiJu"
        lead="One link, and you are done."
        body="We sent a link to someone@piju.test. Open it and this account is confirmed."
        labels={LABELS}
        busy={false}
        error="That link has expired. Send yourself another one."
        notice="Sent. Give it a minute, and check the spam folder."
        onResend={vi.fn()}
      />
    );

    expect(screen.getByRole('alert').textContent).toBe('That link has expired. Send yourself another one.');
    expect(screen.getByRole('status').textContent).toBe(
      'Sent. Give it a minute, and check the spam folder.'
    );
  });

  it('draws no link line at all when the container hands down neither node', () => {
    draw();

    expect(screen.queryByText('Change the address')).toBeNull();
    expect(screen.queryByText('Back to sign in')).toBeNull();
  });

  it('draws the changeAddress and back nodes the container builds', () => {
    draw({
      changeAddress: <a href="/account/profile">Change the address</a>,
      back: <a href="/login">Back to sign in</a>,
    });

    const change = screen.getByText('Change the address') as HTMLAnchorElement;
    const back = screen.getByText('Back to sign in') as HTMLAnchorElement;

    expect(change.getAttribute('href')).toBe('/account/profile');
    expect(back.getAttribute('href')).toBe('/login');
  });

  it('does not draw the resend button for a guest, who has no account to resend anything to', () => {
    draw({ showResend: false });

    expect(screen.queryByTestId('verify-email-resend')).toBeNull();
  });

  it('draws the below and language nodes it is handed', () => {
    draw({ below: <span>© 2026</span>, languages: <span>Italiano</span> });

    expect(screen.getByText('© 2026')).toBeTruthy();
    expect(screen.getByText('Italiano')).toBeTruthy();
  });
});
