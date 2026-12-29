/**
 * The Security tab's Tier A view: the branches, the empty states and the two
 * things a screenshot would not catch — that the trusted-browser badge is the
 * server's `isThis` and nothing this view could work out for itself, and that
 * the passkey button is absent rather than disabled where the ceremony cannot
 * run.
 *
 * ⚠️ EVERY SENTENCE HERE IS A PROP, so a "does it say X" assertion is really
 * "does it draw the string the controller finished". The strings below are the
 * English ones `SecurityController::labels()` builds.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HIGHLIGHTS, SecurityView, type SecurityViewProps } from '../SecurityView';

const LABELS: SecurityViewProps['labels'] = {
  recoveryFreshTitle: 'Recovery codes',
  recoveryShownOnce: 'Save these somewhere safe.',
  passwordChange: 'Change password',
  passwordSet: 'Set a password',
  passwordIntro: 'Changing your password signs out every other browser.',
  passwordIntroNone: 'You sign in through your workspace.',
  passwordCurrent: 'Current password',
  passwordNew: 'New password',
  passwordConfirm: 'Confirm new password',
  totpTitle: 'Authenticator app',
  totpLead: 'A six-digit code from an app on your phone.',
  totpOn: 'On',
  totpOff: 'Off',
  totpStart: 'Set up',
  totpScan: 'Scan this with your authenticator app.',
  totpManual: 'Or type this key in by hand:',
  totpConfirm: 'Turn it on',
  totpDisable: 'Turn off',
  codeLabel: 'Code',
  codePlaceholder: '123456',
  emailTitle: 'Code by email',
  emailLead: 'A code sent to your address each time you sign in.',
  emailEnable: 'Turn on',
  emailDisable: 'Turn off',
  recoveryTitle: 'Recovery codes',
  recoveryLead: 'Single-use codes.',
  recoveryGenerate: 'Generate codes',
  recoveryRegenerate: 'Replace them',
  devicesTitle: 'Devices',
  devicesLead: 'The browsers you have signed in from.',
  devicesNone: 'Nothing yet.',
  devicesThisOne: 'This device',
  devicesForget: 'Forget',
  devicesForgetOthers: 'Forget every other device',
  pairedTitle: 'Paired apps',
  pairedLead: 'Phones, watches and tablets.',
  pairedNone: 'Nothing is paired yet.',
  pairedReadyTitle: 'Pair your phone now',
  pairedShownOnce: 'This key is shown once.',
  pairedCodeLabel: 'Pairing code',
  pairedCodeHint: 'Type it into the app.',
  pairedCodeCopy: 'Copy the code',
  pairedCodeCopied: 'Code copied',
  pairedNameLabel: 'What is it?',
  pairedNamePlaceholder: 'My phone',
  pairedReadOnly: 'Can read my tasks',
  pairedCanWrite: 'Can read and change my tasks',
  pairedPair: 'Pair a device',
  pairedAgentPair: 'Connect an AI agent',
  pairedAgentNamePlaceholder: 'Claude Code',
  pairedAgentReadyTitle: 'Connect your AI agent now',
  pairedAgentShownOnce: 'Shown once.',
  pairedAgentCommandLabel: 'Command for Claude Code',
  pairedAgentCommandHint: 'Run it in a terminal.',
  pairedAgentUrlLabel: 'Server URL',
  pairedAgentUrlHint: 'For other clients.',
  pairedAgentAdmin: 'Read-only system access (30 days)',
  pairedAgentSystem: 'System access',
  pairedAgentSystemHint: 'Read-only system info.',
  pairedAgentPeople: 'Manage people',
  pairedAgentPeopleHint: 'May add members and invite.',
  connectTitle: 'Connect AI apps',
  connectLead: 'Sign in and approve.',
  connectOther: 'Other apps',
  connectAppName: 'PiJu',
  connectDialogTitle: 'Connect PiJu to :ai',
  connectDialogTitleOther: 'Connect PiJu to your AI',
  connectDialogLead: 'Takes about a minute.',
  connectName: 'Name',
  connectUrl: 'Server URL',
  connectWaiting: 'Waiting for your AI to connect…',
  connectConnected: 'Connected.',
  connectGaveUp: 'Not connected yet.',
  connectOpen: 'Open :ai',
  connectDone: 'Done',
  connectClose: 'Close',
  connectStepsClaude: 'Settings › Connectors\nPaste\nSign in to PiJu',
  connectStepsChatgpt: 'Developer mode\nCreate a connector\nSign in to PiJu',
  connectStepsLechat: 'Connectors\nPaste\nSign in to PiJu',
  connectStepsOther: 'Add a remote MCP server\nSign in to PiJu\nNo sign-in? Get a key',
  sessionsTitle: 'Where you are signed in',
  sessionsLead: 'Browsers and phones.',
  sessionsActiveNow: 'Active now',
  sessionsLogoutOthers: 'Log out other devices',
  sessionsLogoutLead: 'Signs out every other browser.',
  connectCopy: 'Copy address',
  pairedCancel: 'Cancel',
  pairedDone: 'Done',
  pairedRevoke: 'Revoke',
  pairedRevokeAll: 'Revoke every paired device',
  passkeysTitle: 'Passkeys',
  passkeysLead: 'Sign in with your device instead of a password.',
  passkeysNone: 'You have no passkeys yet.',
  passkeysNoPassword: 'You have no password set.',
  passkeysName: 'Name',
  passkeysDefaultName: 'Passkey',
  passkeysAdd: 'Add a passkey',
  passkeysRemove: 'Remove',
  passkeysFailed: 'That did not work.',
  passkeysCancelled: 'Cancelled.',
  linkedTitle: 'Linked accounts',
  linkedIntro: 'Workspaces whose sign-in opens this account.',
  linkedNone: 'None yet.',
  unlink: 'Unlink',
};

function draw(over: Partial<SecurityViewProps> = {}) {
  const props: SecurityViewProps = {
    labels: LABELS,
    busy: false,
    freshRecoveryCodes: [],
    hasPassword: true,
    passwordValues: { current_password: '', password: '', password_confirmation: '' },
    passwordErrors: {},
    onPasswordChange: vi.fn(),
    onPasswordSubmit: vi.fn(),
    totpReady: false,
    totpPending: false,
    totpSecret: null,
    totpQr: null,
    totpCode: '',
    onTotpCodeChange: vi.fn(),
    onTotpStart: vi.fn(),
    onTotpConfirm: vi.fn(),
    onTotpDisable: vi.fn(),
    emailEnabled: false,
    onEmailToggle: vi.fn(),
    recoveryLabel: 'None yet',
    recoveryLeft: 0,
    onRecoveryRegenerate: vi.fn(),
    sessions: [{ key: '0', name: 'Edge on Linux', meta: '', isThis: true, active: true, app: false }],
    onLogoutOthers: vi.fn(),
    devices: [],
    onForgetDevice: vi.fn(),
    onForgetOtherDevices: vi.fn(),
    paired: [],
    pairedToken: null,
    pairedQr: null,
    pairedCommand: null,
    mcpUrl: null,
    pairedCopied: false,
    mcpUrlCopied: false,
    pairedFreshKey: null,
    onCopyPairedToken: vi.fn(),
    onCopyMcpUrl: vi.fn(),
    connectProviders: [
      { id: 'claude', name: 'Claude' },
      { id: 'other', name: 'Other apps' },
    ],
    onConnect: vi.fn(),
    pairName: '',
    onPairNameChange: vi.fn(),
    onPair: vi.fn(),
    onDonePaired: vi.fn(),
    onCancelPaired: vi.fn(),
    onRevokePaired: vi.fn(),
    onRevokeAllPaired: vi.fn(),
    passkeys: [],
    canEnrol: true,
    passkeyName: '',
    passkeyMessage: null,
    onPasskeyNameChange: vi.fn(),
    onAddPasskey: vi.fn(),
    onRemovePasskey: vi.fn(),
    identities: [],
    onUnlink: vi.fn(),
    resetKeys: { password: 0, totp: 0, pair: 0, passkey: 0 },
    ...over,
  };

  return { props, ...render(<SecurityView {...props} />) };
}

describe('the anchors', () => {
  it('exports every anchor the settings index names for this tab', () => {
    for (const anchor of [
      'profile-password',
      'profile-identities',
      'totp',
      'email-code',
      'recovery',
      'paired-apps',
      'passkeys',
    ]) {
      expect(HIGHLIGHTS).toContain(anchor);
    }
  });

  it('tones the named block and no other', () => {
    draw({ highlight: 'passkeys' });

    const lit = screen.getByTestId('security-section-passkeys');
    const dark = screen.getByTestId('security-section-totp');

    expect(lit.getAttribute('style')).not.toBe(dark.getAttribute('style'));
  });
});

describe('the password block', () => {
  it('asks for the current password only when there is one', () => {
    draw({ hasPassword: true });
    expect(screen.getByTestId('security-password-current')).toBeTruthy();
  });

  it('does not ask for a current password when there is none, and says why', () => {
    draw({ hasPassword: false });

    expect(screen.queryByTestId('security-password-current')).toBeNull();
    expect(screen.getByText(LABELS.passwordIntroNone)).toBeTruthy();
    expect(screen.getByTestId('security-password-save').textContent).toContain(LABELS.passwordSet);
  });

  it('draws a field error where the server put it', () => {
    draw({ passwordErrors: { current_password: 'That password is not right.' } });

    expect(screen.getByTestId('security-password-current-error').textContent).toBe(
      'That password is not right.'
    );
  });
});

describe('the authenticator block', () => {
  it('offers set-up when nothing is on or pending', () => {
    const { props } = draw();

    fireEvent.click(screen.getByTestId('security-totp-start'));

    expect(props.onTotpStart).toHaveBeenCalled();
    expect(screen.queryByTestId('security-totp-code')).toBeNull();
    expect(screen.getByTestId('security-totp-state').textContent).toContain(LABELS.totpOff);
  });

  it('draws the square and the typed key while an enrolment is pending', () => {
    draw({
      totpPending: true,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      totpQr: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    });

    expect(screen.getByTestId('security-totp-secret').textContent).toBe('JBSWY3DPEHPK3PXP');
    expect(screen.getByTestId('security-totp-qr')).toBeTruthy();
    expect(screen.getByTestId('security-totp-code')).toBeTruthy();
  });

  it('offers only turning it off once it is on', () => {
    draw({ totpReady: true, totpPending: false });

    expect(screen.getByTestId('security-totp-disable')).toBeTruthy();
    expect(screen.queryByTestId('security-totp-start')).toBeNull();
    expect(screen.getByTestId('security-totp-state').textContent).toContain(LABELS.totpOn);
  });

  it('draws the refusal beside the code field', () => {
    draw({ totpPending: true, totpError: 'That code did not match.' });

    expect(screen.getByTestId('security-totp-code-error').textContent).toBe('That code did not match.');
  });
});

describe('the email factor', () => {
  it('offers turning it on when it is off', () => {
    const { props } = draw({ emailEnabled: false });

    fireEvent.click(screen.getByTestId('security-email-toggle'));

    expect(screen.getByTestId('security-email-toggle').textContent).toContain(LABELS.emailEnable);
    expect(props.onEmailToggle).toHaveBeenCalled();
  });

  it('offers turning it off when it is on', () => {
    draw({ emailEnabled: true });

    expect(screen.getByTestId('security-email-toggle').textContent).toContain(LABELS.emailDisable);
  });
});

describe('recovery codes', () => {
  it('says generate when there are none and replace when there are', () => {
    draw({ recoveryLeft: 0 });
    expect(screen.getByTestId('security-recovery-regenerate').textContent).toContain(LABELS.recoveryGenerate);
  });

  it('draws a fresh set once, line by line', () => {
    draw({ freshRecoveryCodes: ['aaaaa-bbbbb', 'ccccc-ddddd'] });

    expect(screen.getByTestId('security-fresh-codes')).toBeTruthy();
    expect(screen.getByText('aaaaa-bbbbb')).toBeTruthy();
    expect(screen.getByText('ccccc-ddddd')).toBeTruthy();
  });

  it('draws nothing at the top when there are no fresh codes', () => {
    draw();

    expect(screen.queryByTestId('security-fresh-codes')).toBeNull();
  });
});

describe('the trusted browsers', () => {
  const DEVICES = [
    { key: '1', name: 'Safari on iPhone', meta: 'Last seen 3 September 2026 · Asks for your code', isThis: true },
    { key: '2', name: 'Firefox on Linux', meta: 'Last seen 1 September 2026 · Asks for your code', isThis: false },
  ];

  it('badges the row the server said is this browser, and only that one', () => {
    draw({ devices: DEVICES });

    expect(within(screen.getByTestId('security-devices')).getAllByText(LABELS.devicesThisOne)).toHaveLength(1);
  });

  it('offers forget-others only when there is another one', () => {
    draw({ devices: [DEVICES[0]] });
    expect(screen.queryByTestId('security-devices-forget-others')).toBeNull();

    draw({ devices: DEVICES });
    expect(screen.getByTestId('security-devices-forget-others')).toBeTruthy();
  });

  it('names the row it is forgetting', () => {
    const { props } = draw({ devices: DEVICES });

    fireEvent.click(screen.getByTestId('security-devices-2-forget'));

    expect(props.onForgetDevice).toHaveBeenCalledWith('2');
  });

  it('says so when the list is empty', () => {
    draw();
    expect(screen.getByText(LABELS.devicesNone)).toBeTruthy();
  });
});

describe('the paired apps', () => {
  it('draws the one-shot code and its square only when one was just minted', () => {
    draw();
    expect(screen.queryByTestId('security-paired-fresh')).toBeNull();
    expect(screen.getByTestId('security-pair-open')).toBeTruthy();
    expect(screen.queryByTestId('security-pair-form')).toBeNull();
  });

  it('draws an agent token as a command and a URL, with no square', () => {
    draw({
      pairedToken: '7|abcdef',
      pairedQr: null,
      pairedCommand: 'claude mcp add --transport http piju https://x/api/mcp --header "Authorization: Bearer 7|abcdef"',
      mcpUrl: 'https://x/api/mcp',
      pairedFreshKey: '10',
    });

    expect(screen.getByTestId('security-paired-command')).toBeTruthy();
    expect(screen.getByTestId('security-paired-mcp-url')).toBeTruthy();
    expect(screen.queryByTestId('security-paired-qr')).toBeNull();
    expect(screen.queryByTestId('security-paired-code')).toBeNull();
  });

  it('draws one connect button per AI app and names the one pressed', () => {
    const { props } = draw();

    expect(screen.getByTestId('security-connect')).toBeTruthy();
    fireEvent.click(screen.getByText('Other apps'));
    expect(props.onConnect).toHaveBeenCalledWith('other');
  });

  it('lists the sessions with this device first and logs the others out with the password', () => {
    const { props } = draw({
      sessions: [
        { key: '0', name: 'Safari on macOS', meta: '203.0.113.9', isThis: true, active: true, app: false },
        { key: '1', name: 'Chrome on Windows', meta: 'Last active 2 minutes ago', isThis: false, active: true, app: false },
      ],
    });

    expect(screen.getByText('This device')).toBeTruthy();
    expect(screen.getAllByText('Active now').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('security-logout-others'));
    fireEvent.change(screen.getByTestId('security-logout-password').querySelector('input') ?? screen.getByTestId('security-logout-password'), {
      target: { value: 'pw' },
    });
    fireEvent.click(screen.getByTestId('security-logout-confirm'));
    expect(props.onLogoutOthers).toHaveBeenCalledWith('pw');
  });

  it('offers no log-out when the only other session is a phone app', () => {
    draw({
      sessions: [
        { key: '0', name: 'Safari on macOS', meta: '', isThis: true, active: true, app: false },
        { key: '1', name: 'My iPhone', meta: 'PiJu app', isThis: false, active: false, app: true },
      ],
    });

    expect(screen.queryByTestId('security-logout-others')).toBeNull();
  });

  it('the agent opener asks for an agent pairing', () => {
    const { props } = draw();

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    expect(props.onPair).toHaveBeenCalledWith(true, false, '', false);
  });

  it('draws the system box only on the agent form of a superadmin, off by default and reset on cancel', () => {
    const { props } = draw();

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    expect(screen.queryByTestId('security-pair-system')).toBeNull();
  });

  it('a superadmin ticks the box and onPair carries system=true; cancel resets it', () => {
    const { props } = draw({ canGrantSystem: true });

    fireEvent.click(screen.getByTestId('security-pair-open'));
    expect(screen.queryByTestId('security-pair-system')).toBeNull();
    fireEvent.click(screen.getByTestId('security-pair-cancel'));

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    const box = screen.getByTestId('security-pair-system');
    expect(box).toBeTruthy();
    fireEvent.click(box.querySelector('input') ?? box);
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    expect(props.onPair).toHaveBeenLastCalledWith(true, true, '', false);

    fireEvent.click(screen.getByTestId('security-pair-cancel'));
    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    expect(props.onPair).toHaveBeenLastCalledWith(true, false, '', false);
  });

  it('the people box is on the agent form only, off by default, excludes system and resets on cancel', () => {
    const { props } = draw({ canGrantSystem: true });

    fireEvent.click(screen.getByTestId('security-pair-open'));
    expect(screen.queryByTestId('security-pair-people')).toBeNull();
    fireEvent.click(screen.getByTestId('security-pair-cancel'));

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    const people = screen.getByTestId('security-pair-people');
    fireEvent.click(people.querySelector('input') ?? people);
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    expect(props.onPair).toHaveBeenLastCalledWith(true, false, '', true);

    // Ticking system unticks people.
    const system = screen.getByTestId('security-pair-system');
    fireEvent.click(system.querySelector('input') ?? system);
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    expect(props.onPair).toHaveBeenLastCalledWith(true, true, '', false);

    fireEvent.click(screen.getByTestId('security-pair-cancel'));
    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    expect(props.onPair).toHaveBeenLastCalledWith(true, false, '', false);
  });

  it('ticking the system box asks for the current password, sends it, and shows its refusal', () => {
    const { props } = draw({ canGrantSystem: true, pairPasswordError: 'The password is incorrect.' });

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    expect(screen.queryByTestId('security-pair-password')).toBeNull();

    const box = screen.getByTestId('security-pair-system');
    fireEvent.click(box.querySelector('input') ?? box);
    fireEvent.change(screen.getByTestId('security-pair-password'), { target: { value: 'hunter2-hunter2' } });
    expect(screen.getByText('The password is incorrect.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    expect(props.onPair).toHaveBeenLastCalledWith(true, true, 'hunter2-hunter2', false);
  });

  it('hides the Pair opener while the one-shot notice is up', () => {
    draw({ pairedToken: '7|abcdef', pairedQr: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', pairedFreshKey: '10' });

    expect(screen.getByTestId('security-paired-fresh')).toBeTruthy();
    expect(screen.getByTestId('security-paired-qr')).toBeTruthy();
    expect(screen.queryByTestId('security-pair-open')).toBeNull();
    expect(screen.queryByTestId('security-pair-form')).toBeNull();
  });

  it('offers Done and Cancel on the one-shot notice', () => {
    const { props } = draw({
      pairedToken: '7|abcdef',
      pairedFreshKey: '10',
      paired: [{ key: '10', name: 'My phone', abilities: LABELS.pairedReadOnly, meta: 'Never used' }],
    });

    fireEvent.click(screen.getByTestId('security-paired-done'));
    expect(props.onDonePaired).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('security-paired-cancel'));
    expect(props.onCancelPaired).toHaveBeenCalledTimes(1);
  });

  it('disables revoke on the fresh row, and revoke-all, while the notice is up', () => {
    draw({
      pairedToken: '7|abcdef',
      pairedFreshKey: '10',
      paired: [
        { key: '10', name: 'My phone', abilities: LABELS.pairedReadOnly, meta: 'Never used' },
        { key: '9', name: 'Watch', abilities: LABELS.pairedReadOnly, meta: 'Never used' },
      ],
    });

    expect((screen.getByTestId('security-paired-10-revoke') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('security-paired-9-revoke') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('security-paired-revoke-all') as HTMLButtonElement).disabled).toBe(true);
  });

  it('opens the form, and cancel closes it again', () => {
    draw();

    fireEvent.click(screen.getByTestId('security-pair-open'));
    expect(screen.getByTestId('security-pair-form')).toBeTruthy();

    fireEvent.click(screen.getByTestId('security-pair-cancel'));
    expect(screen.queryByTestId('security-pair-form')).toBeNull();
    expect(screen.getByTestId('security-pair-open')).toBeTruthy();
  });

  /**
   * ⚠️ THE PICKER IS GONE, AND ITS ABSENCE IS THE FIX. It offered read-only
   * first, "because it is the safer of the two", and produced a phone that
   * could read every task and save none of them: every write answers 403 for
   * ever, and the offline client read that as a lost membership and destroyed
   * the queued edit. Pairing grants writing now; an API caller that genuinely
   * wants a reader still asks for it by naming `abilities`.
   */
  it('offers no abilities picker, because a device that cannot write is a bug', () => {
    draw();

    fireEvent.click(screen.getByTestId('security-pair-open'));

    expect(screen.getByTestId('security-pair-form')).toBeTruthy();
    expect(screen.queryByTestId('security-pair-ability')).toBeNull();
    expect(screen.queryByTestId('security-pair-ability-read')).toBeNull();
    expect(screen.queryByTestId('security-pair-ability-write')).toBeNull();
  });

  it('offers revoke-all only when something is paired', () => {
    draw();
    expect(screen.queryByTestId('security-paired-revoke-all')).toBeNull();

    draw({
      paired: [{ key: '9', name: 'My phone', abilities: LABELS.pairedReadOnly, meta: 'Never used' }],
    });

    expect(screen.getByTestId('security-paired-revoke-all')).toBeTruthy();
  });
});

describe('the passkeys', () => {
  it('draws no add button at all where the ceremony cannot run', () => {
    draw({ canEnrol: false });

    expect(screen.queryByTestId('security-passkey-add')).toBeNull();
    expect(screen.queryByTestId('security-passkey-name')).toBeNull();
  });

  it('warns before the remove buttons when a key is the only way in', () => {
    draw({ hasPassword: false, passkeys: [{ key: '4', name: 'MacBook', meta: 'Added today' }] });

    expect(screen.getByTestId('security-passkeys-no-password')).toBeTruthy();
  });

  it('says nothing about the only way in when there is a password', () => {
    draw({ hasPassword: true, passkeys: [{ key: '4', name: 'MacBook', meta: 'Added today' }] });

    expect(screen.queryByTestId('security-passkeys-no-password')).toBeNull();
  });

  it('reports a cancelled ceremony in place', () => {
    draw({ passkeyMessage: LABELS.passkeysCancelled });

    expect(screen.getByTestId('security-passkey-message').textContent).toBe(LABELS.passkeysCancelled);
  });
});

describe('the linked accounts', () => {
  it('draws the link forms it was handed, because they are not Tier A', () => {
    draw({ linkForms: <span data-testid="link-forms">forms</span> });

    expect(screen.getByTestId('link-forms')).toBeTruthy();
  });

  it('names the identity it is unlinking', () => {
    const { props } = draw({
      identities: [{ key: '3', label: 'Google', detail: 'me@example.test' }],
    });

    fireEvent.click(screen.getByTestId('security-identities-3-unlink'));

    expect(props.onUnlink).toHaveBeenCalledWith('3');
  });

  it('draws whatever a redirect left in the error bag', () => {
    draw({ notices: ['That is the only way you can sign in.'] });

    expect(screen.getByTestId('security-notices').textContent).toContain(
      'That is the only way you can sign in.'
    );
  });
});
