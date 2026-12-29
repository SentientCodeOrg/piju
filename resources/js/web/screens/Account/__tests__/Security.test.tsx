/**
 * The full page at `/account/security`: the masthead it portals into the bar,
 * the chrome keys it publishes, the flash it says once, Inertia's shared error
 * bag reaching the view, and the one thing only this host does — hand a
 * write's answer to `applyAnswer` itself, because there is no dialog here to
 * do it.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Mailbox.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the chip vacuously pass.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED WHOLE, `router` INCLUDED. This screen calls
 * `usePage()` for the error bag, and `../../settings/answers` (which it calls
 * on every answer) imports `router`.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import type { SecurityTabProps } from '../../../settings/tabs/Security';
import Security from '../Security';

const { pageProps, reload } = vi.hoisted(() => ({
  pageProps: { value: {} as Record<string, unknown> },
  reload: vi.fn(),
}));

vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: pageProps.value }),
  router: { reload },
}));

let said: SaidFlash[];

const LABELS = {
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
  totpLead: 'A six-digit code.',
  totpOn: 'On',
  totpOff: 'Off',
  totpStart: 'Set up',
  totpScan: 'Scan this.',
  totpManual: 'Or type this key in by hand:',
  totpConfirm: 'Turn it on',
  totpDisable: 'Turn off',
  codeLabel: 'Code',
  codePlaceholder: '123456',
  emailTitle: 'Code by email',
  emailLead: 'A code sent to your address.',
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
  pairedLead: 'Phones and watches.',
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
  connectStepsClaude: 'Settings › Connectors',
  connectStepsChatgpt: 'Developer mode',
  connectStepsLechat: 'Connectors',
  connectStepsOther: 'Add a remote MCP server',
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
  passkeysLead: 'Sign in with your device.',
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

const TAB: SecurityTabProps = {
  hasPassword: true,
  totpPending: false,
  totpReady: false,
  emailEnabled: false,
  recoveryLeft: 0,
  recoveryLabel: 'None yet',
  sessions: [],
  devices: [],
  passkeys: [],
  apiDevices: [],
  identities: [],
  socialLinkable: [],
  connectUrl: 'https://app.piju.test/api/mcp',
  urls: {
    password: '/account/profile/password',
    totpStart: '/account/security/totp',
    totpConfirm: '/account/security/totp/confirm',
    totpDisable: '/account/security/totp/disable',
    emailCodes: '/account/security/email',
    recovery: '/account/security/recovery',
    show: '/account/security',
    logoutOthers: '/account/security/sessions/logout-others',
    forgetOthers: '/account/security/devices/forget-others',
    passkeyOptions: '/account/security/passkeys/options',
    passkeys: '/account/security/passkeys',
    pair: '/account/devices',
    revokeAll: '/account/devices/revoke-all',
  },
  labels: LABELS,
};

function draw(over: Partial<React.ComponentProps<typeof Security>> = {}) {
  return render(
    <Security
      {...TAB}
      title="Security"
      dateline="How you prove it is you, beyond your password."
      url="/account/security"
      flash={null}
      {...over}
    />
  );
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' +
    '<div id="app-bar-page-actions"></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';

  pageProps.value = {};
  said = captureFlashes();
  reload.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('Security')).toBeTruthy();
    expect(screen.getByText('How you prove it is you, beyond your password.')).toBeTruthy();
  });
});

describe('the chrome', () => {
  it('names this page in the tab', () => {
    draw();

    expect(document.title).toContain('Security');
  });
});

describe('the flash', () => {
  it('says a redirect’s message once', () => {
    draw({ flash: { message: 'Your password is changed.', type: 'success' } });

    expect(said).toEqual([{ message: 'Your password is changed.', status: 'success' }]);
  });

  it('says nothing when there is none', () => {
    draw();

    expect(said).toEqual([]);
  });
});

describe('Inertia’s shared error bag', () => {
  /**
   * ⚠️ NOT DEAD ON THIS TAB. Every write here is a `fetch`, but the SSO and
   * social link round trips are not writes of this tab's — they come back to
   * `/account/security#profile-identities` on a full navigation, and a
   * refused link arrives as `withErrors(['identity' => …])`.
   */
  it('reaches the view as the notices the Blade alert used to draw', () => {
    pageProps.value = { errors: { identity: 'That account is already linked to somebody else.' } };

    draw();

    expect(screen.getByTestId('security-notices')).toBeTruthy();
    expect(screen.getByText('That account is already linked to somebody else.')).toBeTruthy();
  });

  it('draws no alert when the bag is empty', () => {
    draw();

    expect(screen.queryByTestId('security-notices')).toBeNull();
  });
});

describe('an answer, on a host with no dialog', () => {
  it('says the write’s own message, because nothing else on this page would', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        status: 200,
        statusText: 'OK',
        json: () =>
          Promise.resolve({
            ok: true,
            message: 'A new set of recovery codes has been generated.',
            status: 'success',
            recoveryLeft: 8,
            recoveryLabel: '8 left',
            recoveryCodes: ['aaaaa-bbbbb'],
          }),
      })
    );

    draw();

    fireEvent.click(screen.getByTestId('security-recovery-regenerate'));

    await waitFor(() =>
      expect(said).toEqual([
        { message: 'A new set of recovery codes has been generated.', status: 'success' },
      ])
    );

    expect(screen.getByText('aaaaa-bbbbb')).toBeTruthy();
  });
});
