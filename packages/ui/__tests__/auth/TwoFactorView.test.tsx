/**
 * The challenge card: the code form, the folded-away recovery form with its
 * OWN trust-device row, the mail-me-a-code control that is absent unless email
 * is one of this account's methods, and the cancel control below the card.
 *
 * ⚠️ THE TWO `trust_device` ROWS ARE THE ASSERTION THIS FILE EXISTS FOR. They
 * are two controls on two forms, and a change to one must not move the other —
 * the Blade had the same pair for the same reason, and one shared checkbox
 * would silently mean "trusted" for whichever form happened to submit.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { TwoFactorView, type TwoFactorViewProps } from '../../components/auth/TwoFactorView';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

const LABELS = {
  code: 'Code',
  codePlaceholder: '123456',
  trustDevice: 'Do not ask for a code on this device again',
  submit: 'Continue',
  cancel: 'Sign in as somebody else',
  useRecovery: 'Use a recovery code instead',
  recovery: 'Recovery code',
  recoveryPlaceholder: 'xxxxx-xxxxx',
};

function draw(over: Partial<TwoFactorViewProps> = {}) {
  return render(
    <TwoFactorView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="Enter the code to finish signing in."
      labels={LABELS}
      trustDevice={false}
      busy={false}
      cancelBusy={false}
      onCode={vi.fn()}
      onTrustDevice={vi.fn()}
      onSubmit={vi.fn()}
      onCancel={vi.fn()}
      {...over}
    />
  );
}

describe('TwoFactorView', () => {
  it('draws the code field, the trust row, the submit and the cancel', () => {
    draw();

    expect(screen.getByTestId('two-factor-code')).toBeTruthy();
    expect(screen.getByTestId('two-factor-trust')).toBeTruthy();
    expect(screen.getByTestId('two-factor-submit')).toBeTruthy();
    expect(screen.getByTestId('two-factor-cancel')).toBeTruthy();
  });

  it('reads the code and submits from the button and from Enter', () => {
    const onCode = vi.fn();
    const onSubmit = vi.fn();

    draw({ onCode, onSubmit });

    fireEvent.change(screen.getByTestId('two-factor-code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('two-factor-submit'));
    fireEvent.keyDown(screen.getByTestId('two-factor-code'), { key: 'Enter' });

    expect(onCode).toHaveBeenCalledWith('123456');
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('cancels through its own callback', () => {
    const onCancel = vi.fn();

    draw({ onCancel });
    fireEvent.click(screen.getByTestId('two-factor-cancel'));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  // ⚠️ FIX BATCH — Cancel is `.foot button.link` (`auth/layout.blade.php`,
  // verified at `git show 6d2759ae^:...`): rest `--faint`, hover
  // `--accent-deep` — the OPPOSITE direction from the plain `button.link`
  // "send code" restates below. A prior pass shared one hover style between
  // the two, which lightened Cancel on hover where Blade darkens it.
  describe('the cancel control’s hover runs the opposite direction from "send code"', () => {
    it('rests Cancel at --faint and darkens it to --accent-deep on hover', () => {
      draw();

      const cancel = screen.getByTestId('two-factor-cancel');
      const cancelText = cancel.querySelector('div[dir="auto"]') as HTMLElement;

      expect(cancelText.style.color).toBe(rgb(light.faint));

      fireEvent.pointerEnter(cancel);
      expect(cancelText.style.color).toBe(rgb(light['accent-deep']));

      fireEvent.pointerLeave(cancel);
      expect(cancelText.style.color).toBe(rgb(light.faint));
    });

    it('leaves "send code" resting at --accent-deep and lightening to --accent on hover', () => {
      draw({ sendCode: { label: 'Email a code to 2f******@piju.test', busy: false, onPress: vi.fn() } });

      const sendCode = screen.getByTestId('two-factor-send-code');
      const sendCodeText = sendCode.querySelector('div[dir="auto"]') as HTMLElement;

      expect(sendCodeText.style.color).toBe(rgb(light['accent-deep']));

      fireEvent.pointerEnter(sendCode);
      expect(sendCodeText.style.color).toBe(rgb(light.accent));
    });
  });

  it('draws no mail-me-a-code control unless it is given one', () => {
    const { rerender } = draw();

    expect(screen.queryByTestId('two-factor-send-code')).toBeNull();

    const onPress = vi.fn();

    rerender(
      <TwoFactorView
        markSrc="/mark.svg"
        brandName="PiJu"
        lead="Enter the code"
        labels={LABELS}
        trustDevice={false}
        busy={false}
        cancelBusy={false}
        onCode={vi.fn()}
        onTrustDevice={vi.fn()}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        sendCode={{ label: 'Email a code to 2f******@piju.test', busy: false, onPress }}
      />
    );

    fireEvent.click(screen.getByText('Email a code to 2f******@piju.test'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('folds the recovery form away until the summary is pressed', () => {
    const onToggle = vi.fn();

    draw({
      recovery: {
        open: false,
        onToggle,
        trustDevice: false,
        busy: false,
        onCode: vi.fn(),
        onTrustDevice: vi.fn(),
        onSubmit: vi.fn(),
      },
    });

    expect(screen.queryByTestId('two-factor-recovery-form')).toBeNull();

    fireEvent.click(screen.getByTestId('two-factor-recovery-summary'));

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('gives the recovery form its own code field, trust row and submit', () => {
    const onCode = vi.fn();
    const onTrustDevice = vi.fn();
    const recoveryCode = vi.fn();
    const recoveryTrust = vi.fn();
    const recoverySubmit = vi.fn();

    draw({
      onCode,
      onTrustDevice,
      recovery: {
        open: true,
        onToggle: vi.fn(),
        trustDevice: false,
        busy: false,
        onCode: recoveryCode,
        onTrustDevice: recoveryTrust,
        onSubmit: recoverySubmit,
      },
    });

    fireEvent.change(screen.getByTestId('two-factor-recovery-code'), { target: { value: 'aaaaa-bbbbb' } });
    fireEvent.click(screen.getByTestId('two-factor-recovery-trust'));
    fireEvent.click(screen.getByTestId('two-factor-recovery-submit'));

    expect(recoveryCode).toHaveBeenCalledWith('aaaaa-bbbbb');
    expect(recoveryTrust).toHaveBeenCalledWith(true);
    expect(recoverySubmit).toHaveBeenCalledTimes(1);

    // The form above it was not touched by any of that.
    expect(onCode).not.toHaveBeenCalled();
    expect(onTrustDevice).not.toHaveBeenCalled();
  });

  // ⚠️ A DISCLOSURE, WHICH IS WHAT `<details>/<summary>` GAVE FOR FREE.
  // `aria-selected` is not announced on `role="button"`, so the state this
  // control used to carry told nobody whether the recovery form was open or
  // closed; and a recovery code is not a word, which is why the field it
  // reveals refuses the spellchecker react-native-web switches on by default.
  it('says whether the recovery form is open', () => {
    draw({
      recovery: {
        open: false,
        onToggle: vi.fn(),
        trustDevice: false,
        busy: false,
        onCode: vi.fn(),
        onTrustDevice: vi.fn(),
        onSubmit: vi.fn(),
      },
    });

    expect(screen.getByTestId('two-factor-recovery-summary').getAttribute('aria-expanded')).toBe('false');
  });

  it('says so when it is open, and does not spellcheck the code it reveals', () => {
    draw({
      recovery: {
        open: true,
        onToggle: vi.fn(),
        trustDevice: false,
        busy: false,
        onCode: vi.fn(),
        onTrustDevice: vi.fn(),
        onSubmit: vi.fn(),
      },
    });

    expect(screen.getByTestId('two-factor-recovery-summary').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('two-factor-recovery-code').getAttribute('spellcheck')).toBe('false');
  });

  it('draws no recovery block at all when this account has no recovery codes', () => {
    draw();

    expect(screen.queryByTestId('two-factor-recovery-summary')).toBeNull();
  });

  it('draws the one error line and the notice', () => {
    draw({ error: 'That code is not right, or it has already been used.', notice: 'A code is on its way.' });

    expect(screen.getByRole('alert').textContent).toBe('That code is not right, or it has already been used.');
    expect(screen.getByTestId('two-factor-notice').textContent).toBe('A code is on its way.');
  });

  it('draws the copyright node below the cancel control', () => {
    draw({ below: <span>© 2026 Sentient Code</span> });

    expect(screen.getByText('© 2026 Sentient Code')).toBeTruthy();
  });
});
