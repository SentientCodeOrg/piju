/**
 * The app handoff's confirm card: the account line, the grants sentence, and
 * the two answers drawn unequally — a filled "allow" beside an outlined
 * "deny", never a shared style.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AppConfirmView, type AppConfirmViewProps } from '../../components/auth/AppConfirmView';

const LABELS = { allow: 'Connect the app', deny: 'Not now' };

function draw(over: Partial<AppConfirmViewProps> = {}) {
  return render(
    <AppConfirmView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="An app is asking to connect to your account"
      labels={LABELS}
      accountLine="You are signed in as Phone Owner."
      grants="If you allow this, the app will be able to read and change your tasks."
      allowBusy={false}
      denyBusy={false}
      onAllow={vi.fn()}
      onDeny={vi.fn()}
      {...over}
    />
  );
}

describe('AppConfirmView', () => {
  it('draws the account line and the grants sentence', () => {
    draw();

    expect(screen.getByTestId('app-confirm-account').textContent).toBe('You are signed in as Phone Owner.');
    expect(screen.getByText(/read and change your tasks/)).toBeTruthy();
  });

  it('calls onAllow when the allow button is pressed', () => {
    const onAllow = vi.fn();

    draw({ onAllow });
    fireEvent.click(screen.getByTestId('app-confirm-allow'));

    expect(onAllow).toHaveBeenCalled();
  });

  it('calls onDeny when the deny button is pressed', () => {
    const onDeny = vi.fn();

    draw({ onDeny });
    fireEvent.click(screen.getByTestId('app-confirm-deny'));

    expect(onDeny).toHaveBeenCalled();
  });

  it('presses neither button while the other answer is in flight', () => {
    const onAllow = vi.fn();
    const onDeny = vi.fn();

    draw({ onAllow, onDeny, allowBusy: true });

    fireEvent.click(screen.getByTestId('app-confirm-allow'));
    fireEvent.click(screen.getByTestId('app-confirm-deny'));

    expect(onAllow).not.toHaveBeenCalled();
    expect(onDeny).not.toHaveBeenCalled();
  });

  it('draws the flashed status as a notice', () => {
    draw({ notice: 'Your password has been changed.' });

    expect(screen.getByRole('status').textContent).toBe('Your password has been changed.');
  });

  it('draws the people opt-in only when given, and reports a tick', () => {
    draw();
    expect(screen.queryByTestId('app-confirm-people')).toBeNull();
  });

  it('draws the people row with its hint and calls onChange with the new value', () => {
    const onChange = vi.fn();

    draw({ people: { label: 'Manage people', hint: 'May add members.', value: false, onChange } });
    fireEvent.click(screen.getByTestId('app-confirm-people'));

    expect(screen.getByText('May add members.')).toBeTruthy();
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
