/**
 * The unconfigured state draws one sentence and no controls; the configured
 * state draws the address, the copy button, the confirm-guarded regenerate
 * and the auto-saving switch — picking between its two whole hint sentences
 * by the live `mailEnabled` value, never composing one.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { EmailView, HIGHLIGHTS, type EmailLabels } from '../../components/settings/EmailView';

/** `getComputedStyle` normalises a hex colour to `rgb(...)` — `Notice.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const LABELS: EmailLabels = {
  intro: 'Forward a message to your own address and it becomes a task.',
  addressHeading: 'Your address',
  notConfigured: 'This product has no tasks mailbox yet.',
  secretNote: 'Anyone who knows this address can put a task in your list.',
  addressLabel: 'Forward mail to',
  addressHint: 'The subject becomes the title.',
  copyLabel: 'Copy address',
  copiedLabel: 'Address copied',
  regenerateLabel: 'Re-issue',
  regenerateHint: 'Makes a new address.',
  regenerateConfirmBody: 'Re-issue your address? The old one stops working at once.',
  regenerateCancelLabel: 'Cancel',
  switchHeading: 'Accepting mail',
  enabledLabel: 'Turn mail sent to my address into tasks',
  enabledHint: 'Turning this off pauses the address without giving it up.',
  pausedHint: 'Your address is paused.',
};

function draw(over: Partial<React.ComponentProps<typeof EmailView>> = {}) {
  return render(
    <EmailView
      mailConfigured
      mailAddress="tasks+abc123@example.test"
      mailEnabled
      labels={LABELS}
      copied={false}
      onCopy={vi.fn()}
      confirmingRegenerate={false}
      onRegenerateRequest={vi.fn()}
      onRegenerateConfirm={vi.fn()}
      onRegenerateCancel={vi.fn()}
      onEnabledChange={vi.fn()}
      {...over}
    />
  );
}

describe('an unconfigured instance', () => {
  it('draws one sentence and none of the controls', () => {
    draw({ mailConfigured: false });

    expect(screen.getByText(LABELS.notConfigured)).toBeTruthy();
    expect(screen.queryByTestId('account-email-address')).toBeNull();
    expect(screen.queryByTestId('account-email-regenerate')).toBeNull();
    expect(screen.queryByTestId('account-email-enabled-switch')).toBeNull();
  });
});

describe('the address', () => {
  it('draws the whole address and the secret note', () => {
    draw();

    expect(screen.getByText('tasks+abc123@example.test')).toBeTruthy();
    expect(screen.getByText(LABELS.secretNote)).toBeTruthy();
  });

  it('calls onCopy from the copy button', () => {
    const onCopy = vi.fn();

    draw({ onCopy });

    fireEvent.click(screen.getByTestId('account-email-address-copy'));

    expect(onCopy).toHaveBeenCalledTimes(1);
  });
});

describe('regenerating', () => {
  it('opens the confirm panel from the regenerate button, not the write itself', () => {
    const onRegenerateRequest = vi.fn();
    const onRegenerateConfirm = vi.fn();

    draw({ onRegenerateRequest, onRegenerateConfirm });

    fireEvent.click(screen.getByTestId('account-email-regenerate'));

    expect(onRegenerateRequest).toHaveBeenCalledTimes(1);
    expect(onRegenerateConfirm).not.toHaveBeenCalled();
  });

  it('draws the confirm panel open and confirms the write from it', () => {
    const onRegenerateConfirm = vi.fn();

    draw({ confirmingRegenerate: true, onRegenerateConfirm });

    expect(screen.getByText(LABELS.regenerateConfirmBody)).toBeTruthy();

    const panel = screen.getByTestId('account-email-regenerate-confirm');

    // ⚠️ SCOPED TO THE PANEL, AND THE SECOND MATCH IN IT. `title` and
    // `confirmLabel` are deliberately the same word — `UsersView.tsx`'s own
    // delete confirm reuses `labels.delete` the same way — so the panel's
    // title text node is the first "Re-issue" and the button's is the
    // second; a plain `getByText` would also be ambiguous with the trigger
    // button still on screen outside the panel.
    fireEvent.click(within(panel).getAllByText(LABELS.regenerateLabel)[1]);

    expect(onRegenerateConfirm).toHaveBeenCalledTimes(1);
  });

  it('cancels without confirming', () => {
    const onRegenerateCancel = vi.fn();
    const onRegenerateConfirm = vi.fn();

    draw({ confirmingRegenerate: true, onRegenerateCancel, onRegenerateConfirm });

    const panel = screen.getByTestId('account-email-regenerate-confirm');

    fireEvent.click(within(panel).getByText(LABELS.regenerateCancelLabel));

    expect(onRegenerateCancel).toHaveBeenCalledTimes(1);
    expect(onRegenerateConfirm).not.toHaveBeenCalled();
  });
});

describe('the switch', () => {
  it('draws the enabled hint and calls onEnabledChange from the switch', () => {
    const onEnabledChange = vi.fn();

    draw({ mailEnabled: true, onEnabledChange });

    expect(screen.getByText(LABELS.enabledHint)).toBeTruthy();

    // ⚠️ `getByRole('switch')`, NOT THE TESTID. `Toggle`'s own `-switch`
    // testID lands on `@piju/ui`'s `Switch` wrapper `<div>`, not on the real
    // `<input role="switch">` stacked inside it — a `fireEvent.click` on the
    // wrapper never reaches the input's own change handler, since a click
    // event bubbles up the tree, never down into a descendant. `Toggle.test.tsx`
    // already uses `getByRole('switch')` for the same reason.
    fireEvent.click(screen.getByRole('switch'));

    expect(onEnabledChange).toHaveBeenCalledWith(false);
  });

  it('draws the paused hint, not the enabled one, when off', () => {
    draw({ mailEnabled: false });

    expect(screen.getByText(LABELS.pausedHint)).toBeTruthy();
    expect(screen.queryByText(LABELS.enabledHint)).toBeNull();
  });

  it('draws the field error under the switch', () => {
    draw({ enabledError: 'That could not be saved.' });

    expect(screen.getByText('That could not be saved.')).toBeTruthy();
  });
});

describe('highlight', () => {
  it('exports the two anchors TasksSettingsIndex points this tab at', () => {
    expect(HIGHLIGHTS).toEqual(['mail-address', 'mail-switch']);
  });

  it('tones the address block when it is the one a search hit named', () => {
    draw({ highlight: 'mail-address' });

    expect(getComputedStyle(screen.getByTestId('account-email-address-block')).borderColor).toBe(rgb(light.accent));
    expect(getComputedStyle(screen.getByTestId('account-email-switch-block')).borderColor).not.toBe(rgb(light.accent));
  });

  it('tones the switch block instead when that is the named anchor', () => {
    draw({ highlight: 'mail-switch' });

    expect(getComputedStyle(screen.getByTestId('account-email-switch-block')).borderColor).toBe(rgb(light.accent));
    expect(getComputedStyle(screen.getByTestId('account-email-address-block')).borderColor).not.toBe(rgb(light.accent));
  });

  it('tones neither block with no highlight at all', () => {
    draw();

    expect(getComputedStyle(screen.getByTestId('account-email-address-block')).borderColor).not.toBe(rgb(light.accent));
    expect(getComputedStyle(screen.getByTestId('account-email-switch-block')).borderColor).not.toBe(rgb(light.accent));
  });
});
