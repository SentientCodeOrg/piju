/**
 * The Security tab's Tier B container: where each write goes, what body it
 * carries, and the four things only this file can prove — that the bodyless
 * forms post to the URL of the row that was pressed, that a list is spliced
 * only on an `ok`, that the one-shot secrets live in this tree and nowhere
 * else, and that the link buttons are real forms outside the fetch path.
 *
 * ⚠️ THE LINK-FORM ASSERTION IS THE ONE THAT MOVED HERE FROM
 * `tests/js/tasks-settings-modal.test.mjs`. That file pinned `data-navigate`
 * on the SSO and social forms so the vanilla modal would let them leave; the
 * flip deletes it, and plan §3.5 is explicit that the assertion moves rather
 * than vanishes. Here it is the stronger statement: those forms are native,
 * never wired to `useSettingsForm` at all.
 *
 * ⚠️ `fetch` IS STUBBED PER TEST, the way `useSettingsForm.test.ts` stubs it.
 * Nothing here goes near Inertia — this container never posts through it.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts, readDraft } from '../../drafts';
import { forgetSettingsOpen, openSettings } from '../../open';
import type { SettingsAnswer } from '../../useSettingsForm';
import Security, { TAB, type SecurityTabProps } from '../Security';

const { enrol } = vi.hoisted(() => ({ enrol: vi.fn() }));

vi.mock('../../leaves/passkeys', async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;

  return { ...real, canEnrol: () => true, enrol };
});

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

const PROPS: SecurityTabProps = {
  hasPassword: true,
  totpPending: false,
  totpReady: false,
  emailEnabled: false,
  recoveryLeft: 0,
  recoveryLabel: 'None yet',
  sessions: [{ key: '0', name: 'Edge on Linux', meta: '', isThis: true, active: true, app: false }],
  devices: [
    {
      key: '1',
      name: 'Safari on iPhone',
      meta: 'Last seen 3 September 2026',
      isThis: true,
      forgetUrl: '/account/security/devices/1/delete',
    },
    {
      key: '2',
      name: 'Firefox on Linux',
      meta: 'Last seen 1 September 2026',
      isThis: false,
      forgetUrl: '/account/security/devices/2/delete',
    },
  ],
  passkeys: [
    { key: '4', name: 'MacBook', meta: 'Added 1 September 2026', deleteUrl: '/account/security/passkeys/4/delete' },
  ],
  apiDevices: [
    {
      key: '9',
      name: 'My phone',
      abilities: 'Can read my tasks',
      meta: 'Never used',
      revokeUrl: '/account/devices/9/revoke',
    },
  ],
  identities: [
    { key: '3', label: 'Google', detail: 'me@example.test', unlinkUrl: '/account/profile/identities/3/unlink' },
  ],
  socialLinkable: [{ slug: 'google', label: 'Link Google', action: 'https://auth.piju.test/login/google/link' }],
  connectUrl: 'https://app.piju.test/api/mcp',
  urls: {
    show: '/account/security',
    logoutOthers: '/account/security/sessions/logout-others',
    password: '/account/profile/password',
    totpStart: '/account/security/totp',
    totpConfirm: '/account/security/totp/confirm',
    totpDisable: '/account/security/totp/disable',
    emailCodes: '/account/security/email',
    recovery: '/account/security/recovery',
    forgetOthers: '/account/security/devices/forget-others',
    passkeyOptions: '/account/security/passkeys/options',
    passkeys: '/account/security/passkeys',
    pair: '/account/devices',
    revokeAll: '/account/devices/revoke-all',
  },
  labels: LABELS,
};

const posts: Array<{ url: string; body: Record<string, string> }> = [];

/** Every `fetch` this container makes answers with `answers.shift()`. */
function stubFetch(answers: Array<{ status?: number; payload: Record<string, unknown> }>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const body: Record<string, string> = {};

      for (const [key, value] of (init?.body as FormData).entries()) {
        body[key] = String(value);
      }

      posts.push({ url, body });

      const next = answers.shift() ?? { payload: { ok: true, message: null } };

      return Promise.resolve({
        status: next.status ?? 200,
        json: () => Promise.resolve(next.payload),
      } as unknown as Response);
    })
  );
}

function draw(over: Partial<SecurityTabProps> = {}, onAnswer: (a: SettingsAnswer) => void = vi.fn()) {
  return render(<Security props={{ ...PROPS, ...over }} onAnswer={onAnswer} />);
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="a-token">';
  posts.length = 0;
  clearAllDrafts();
  forgetSettingsOpen();
  enrol.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the password form', () => {
  it('posts the three fields to the profile controller and clears them on success', async () => {
    stubFetch([{ payload: { ok: true, message: 'Your password is changed.', status: 'success', hasPassword: true } }]);

    draw({ hasPassword: false });

    fireEvent.change(screen.getByTestId('security-password-new'), { target: { value: 'a-long-enough-one' } });
    fireEvent.change(screen.getByTestId('security-password-confirm'), { target: { value: 'a-long-enough-one' } });
    fireEvent.click(screen.getByTestId('security-password-save'));

    await waitFor(() => expect(posts).toHaveLength(1));

    expect(posts[0].url).toBe('/account/profile/password');
    expect(posts[0].body.password).toBe('a-long-enough-one');
    expect(posts[0].body.password_confirmation).toBe('a-long-enough-one');

    // ⚠️ AND THE HEADING FLIPS WITHOUT A RELOAD — `hasPassword` came back with
    // the answer, so the current-password field appears from now on.
    await waitFor(() => expect(screen.getByTestId('security-password-current')).toBeTruthy());
  });

  it('draws the 422 envelope per field', async () => {
    stubFetch([
      {
        status: 422,
        payload: {
          success: false,
          error: 'The password field must be at least 12 characters.',
          message: 'The password field must be at least 12 characters.',
          errors: { password: ['The password field must be at least 12 characters.'] },
        },
      },
    ]);

    draw();

    fireEvent.click(screen.getByTestId('security-password-save'));

    await waitFor(() =>
      expect(screen.getByTestId('security-password-new-error').textContent).toBe(
        'The password field must be at least 12 characters.'
      )
    );
  });
});

describe('the second factors', () => {
  it('holds the pending secret and its square from the answer, never from props', async () => {
    stubFetch([
      {
        payload: {
          ok: true,
          message: null,
          totpPending: true,
          totpReady: false,
          pendingSecret: 'JBSWY3DPEHPK3PXP',
          pendingQr: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        },
      },
    ]);

    draw();

    expect(screen.queryByTestId('security-totp-secret')).toBeNull();

    fireEvent.click(screen.getByTestId('security-totp-start'));

    await waitFor(() => expect(screen.getByTestId('security-totp-secret').textContent).toBe('JBSWY3DPEHPK3PXP'));
    expect(posts[0].url).toBe('/account/security/totp');
  });

  it('shows a fresh set of recovery codes the confirm answered with', async () => {
    stubFetch([
      {
        payload: {
          ok: true,
          message: 'Your authenticator app is set up.',
          totpReady: true,
          totpPending: false,
          recoveryLeft: 2,
          recoveryLabel: '2 left',
          recoveryCodes: ['aaaaa-bbbbb', 'ccccc-ddddd'],
        },
      },
    ]);

    draw({ totpPending: true });

    fireEvent.change(screen.getByTestId('security-totp-code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('security-totp-confirm'));

    await waitFor(() => expect(screen.getByText('aaaaa-bbbbb')).toBeTruthy());

    expect(posts[0].url).toBe('/account/security/totp/confirm');
    expect(posts[0].body.code).toBe('123456');
    // The state came back with the answer, so the block redrew as "on".
    expect(screen.getByTestId('security-totp-disable')).toBeTruthy();
  });

  it('posts the WANTED state of the email factor, not the one it found', async () => {
    stubFetch([{ payload: { ok: true, message: null, emailEnabled: true } }]);

    draw({ emailEnabled: false });

    fireEvent.click(screen.getByTestId('security-email-toggle'));

    await waitFor(() => expect(posts).toHaveLength(1));

    expect(posts[0].url).toBe('/account/security/email');
    expect(posts[0].body.enabled).toBe('1');

    await waitFor(() =>
      expect(screen.getByTestId('security-email-toggle').textContent).toContain(LABELS.emailDisable)
    );
  });
});

describe('the lists', () => {
  it('forgets the browser whose own URL was pressed, and drops only that row', async () => {
    stubFetch([{ payload: { ok: true, message: 'That device has been forgotten.' } }]);

    draw();

    fireEvent.click(screen.getByTestId('security-devices-2-forget'));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].url).toBe('/account/security/devices/2/delete');

    await waitFor(() => expect(screen.queryByText('Firefox on Linux')).toBeNull());
    expect(screen.getByText('Safari on iPhone')).toBeTruthy();
  });

  it('keeps the row when the server refused, and says why beside the list', async () => {
    stubFetch([
      {
        payload: {
          ok: false,
          message: 'That device is not on your list any more.',
          status: 'danger',
          errors: { device: ['That device is not on your list any more.'] },
        },
      },
    ]);

    draw();

    fireEvent.click(screen.getByTestId('security-devices-2-forget'));

    await waitFor(() => expect(screen.getByText('That device is not on your list any more.')).toBeTruthy());
    expect(screen.getByText('Firefox on Linux')).toBeTruthy();
  });

  it('forgets every other browser and keeps this one', async () => {
    stubFetch([{ payload: { ok: true, message: '1 other device forgotten.' } }]);

    draw();

    fireEvent.click(screen.getByTestId('security-devices-forget-others'));

    await waitFor(() => expect(screen.queryByText('Firefox on Linux')).toBeNull());
    expect(screen.getByText('Safari on iPhone')).toBeTruthy();
    expect(posts[0].url).toBe('/account/security/devices/forget-others');
  });

  it('logs the other browsers out with the password and keeps this one and the phones', async () => {
    stubFetch([{ payload: { ok: true, message: 'Signed out of 1 other browser(s).' } }]);

    draw({
      sessions: [
        { key: '0', name: 'Edge on Linux', meta: '', isThis: true, active: true, app: false },
        { key: '1', name: 'Opera on Windows', meta: '', isThis: false, active: false, app: false },
        { key: '2', name: 'Pixel app', meta: '', isThis: false, active: false, app: true },
      ],
    });

    fireEvent.click(screen.getByTestId('security-logout-others'));
    const field = screen.getByTestId('security-logout-password');
    fireEvent.change(field.querySelector('input') ?? field, { target: { value: 'pw' } });
    fireEvent.click(screen.getByTestId('security-logout-confirm'));

    await waitFor(() => expect(screen.queryByText('Opera on Windows')).toBeNull());
    expect(screen.getByText('Edge on Linux')).toBeTruthy();
    expect(screen.getByText('Pixel app')).toBeTruthy();
    expect(posts[0].url).toBe('/account/security/sessions/logout-others');
    expect(posts[0].body.current_password).toBe('pw');
  });

  it('revokes one paired device by its own URL', async () => {
    stubFetch([{ payload: { ok: true, message: null } }]);

    draw();

    fireEvent.click(screen.getByTestId('security-paired-9-revoke'));

    await waitFor(() => expect(posts[0].url).toBe('/account/devices/9/revoke'));
    await waitFor(() => expect(screen.getByText(LABELS.pairedNone)).toBeTruthy());
  });

  it('unlinks the identity by its own URL', async () => {
    stubFetch([{ payload: { ok: true, message: 'That account is no longer linked.' } }]);

    draw();

    fireEvent.click(screen.getByTestId('security-identities-3-unlink'));

    await waitFor(() => expect(posts[0].url).toBe('/account/profile/identities/3/unlink'));
    await waitFor(() => expect(screen.getByText(LABELS.linkedNone)).toBeTruthy());
  });
});

describe('pairing a device', () => {
  it('a system agent sends system=1 with the typed current password and shows a refusal under it', async () => {
    stubFetch([
      { status: 422, payload: { ok: false, message: null, errors: { current_password: ['The password is incorrect.'] } } },
      { payload: { ok: true, message: null, pairedToken: '9|zzzzzzzzzz', pairedCommand: 'claude mcp add x', mcpUrl: 'https://x/api/mcp', pairedAdmin: true, device: { key: '12', name: 'Ops', abilities: 'AI agent', meta: 'Never used', revokeUrl: '/z' } } },
    ]);

    HTMLElement.prototype.scrollIntoView = vi.fn();

    draw({ canGrantSystem: true, hasPassword: true });

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'Ops' } });
    const box = screen.getByTestId('security-pair-system');
    fireEvent.click(box.querySelector('input') ?? box);
    fireEvent.change(screen.getByTestId('security-pair-password'), { target: { value: 'wrong-wrong-wrong' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));

    await waitFor(() => expect(screen.getByText('The password is incorrect.')).toBeTruthy());
    expect(posts[0].body.system).toBe('1');
    expect(posts[0].body.current_password).toBe('wrong-wrong-wrong');
    expect(posts[0].body.pairing).toBe('agent');

    fireEvent.change(screen.getByTestId('security-pair-password'), { target: { value: 'right-right-right' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    await waitFor(() => expect(screen.getByTestId('security-paired-admin')).toBeTruthy());
    expect(posts[1].body.current_password).toBe('right-right-right');
  });

  it('the people box sends people=1 and only then', async () => {
    stubFetch([
      { payload: { ok: true, message: null, pairedToken: '9|zzzzzzzzzz', pairedCommand: 'claude mcp add x', mcpUrl: 'https://x/api/mcp', pairedAdmin: false, device: { key: '12', name: 'Helper', abilities: 'AI agent', meta: 'Never used', revokeUrl: '/z' } } },
    ]);
    HTMLElement.prototype.scrollIntoView = vi.fn();

    draw({});

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    const box = screen.getByTestId('security-pair-people');
    fireEvent.click(box.querySelector('input') ?? box);
    fireEvent.click(screen.getByTestId('security-pair-submit'));

    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0].body.people).toBe('1');
    expect(posts[0].body.pairing).toBe('agent');
    expect(posts[0].body.system).toBeUndefined();
  });

  it('draws the one-shot token and its square from the answer alone', async () => {
    stubFetch([
      {
        payload: {
          ok: true,
          message: null,
          pairedToken: '7|abcdefghij',
          pairedQr: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          device: { key: '10', name: 'My watch', abilities: 'Can read my tasks', meta: 'Never used', revokeUrl: '/x' },
        },
      },
    ]);

    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;

    draw();

    fireEvent.click(screen.getByTestId('security-pair-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'My watch' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));

    await waitFor(() => expect(screen.getByTestId('security-paired-fresh')).toBeTruthy());
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());

    expect(screen.queryByTestId('security-pair-form')).toBeNull();
    expect(screen.queryByTestId('security-pair-open')).toBeNull();
    expect(posts[0].url).toBe('/account/devices');
    expect(posts[0].body.name).toBe('My watch');
    // ⚠️ `write`, AND THERE IS NO LONGER A CONTROL FOR THE OTHER. A device
    // paired read-only answers 403 to every write for as long as it lives, and
    // a real handset lost real work to that being offered first as "the safer
    // of the two". The form asks for a name and pairs; see `72b857e9`.
    expect(posts[0].body.pairing).toBe('write');
    // The new row is on the list too, without re-fetching the tab.
    expect(screen.getByText('My watch')).toBeTruthy();
    expect((screen.getByTestId('security-paired-10-revoke') as HTMLButtonElement).disabled).toBe(true);
  });

  it('an agent pairing posts pairing=agent, draws the command and no phone square', async () => {
    stubFetch([
      {
        payload: {
          ok: true,
          message: null,
          pairedToken: '7|abcdefghij',
          pairedQr: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          device: { key: '10', name: 'My watch', abilities: 'Can read my tasks', meta: 'Never used', revokeUrl: '/x' },
        },
      },
      {
        payload: {
          ok: true,
          message: null,
          pairedToken: '8|zzzzzzzzzz',
          pairedCommand: 'claude mcp add --transport http piju https://x/api/mcp --header "Authorization: Bearer 8|zzzzzzzzzz"',
          mcpUrl: 'https://x/api/mcp',
          device: { key: '11', name: 'Claude Code', abilities: 'AI agent', meta: 'Never used', revokeUrl: '/y' },
        },
      },
    ]);

    draw();

    fireEvent.click(screen.getByTestId('security-pair-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'My watch' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    await waitFor(() => expect(screen.getByTestId('security-paired-qr')).toBeTruthy());

    // Done is the only way out of the notice, and the opener is hidden until
    // then, so a still-up square cannot meet an agent mint through the UI.
    fireEvent.click(screen.getByTestId('security-paired-done'));
    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'Claude Code' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));

    await waitFor(() => expect(screen.getByTestId('security-paired-command')).toBeTruthy());
    expect(posts[1].body.pairing).toBe('agent');
    expect(screen.queryByTestId('security-paired-qr')).toBeNull();
    expect(screen.getByText('AI agent')).toBeTruthy();
  });

  it('copies the whole command (not the bare token) and the two copy buttons are independent', async () => {
    const command = 'claude mcp add --transport http piju https://x/api/mcp --header "Authorization: Bearer 8|zzzzzzzzzz"';
    stubFetch([
      {
        payload: {
          ok: true,
          message: null,
          pairedToken: '8|zzzzzzzzzz',
          pairedCommand: command,
          mcpUrl: 'https://x/api/mcp',
          device: { key: '11', name: 'Claude Code', abilities: 'AI agent', meta: 'Never used', revokeUrl: '/y' },
        },
      },
    ]);
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    draw();

    fireEvent.click(screen.getByTestId('security-pair-agent-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'Claude Code' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));
    await waitFor(() => expect(screen.getByTestId('security-paired-command')).toBeTruthy());

    const copied = (id: string) => within(screen.getByTestId(id)).queryByText('Code copied') !== null;

    fireEvent.click(within(screen.getByTestId('security-paired-mcp-url')).getByText('Copy the code'));
    await waitFor(() => expect(copied('security-paired-mcp-url')).toBe(true));
    expect(writeText).toHaveBeenLastCalledWith('https://x/api/mcp');
    expect(copied('security-paired-command')).toBe(false);

    fireEvent.click(within(screen.getByTestId('security-paired-command')).getByText('Copy the code'));
    await waitFor(() => expect(copied('security-paired-command')).toBe(true));
    expect(writeText).toHaveBeenLastCalledWith(command);
  });

  it('Done clears the notice and keeps the device', async () => {
    stubFetch([
      {
        payload: {
          ok: true,
          message: null,
          pairedToken: '7|abcdefghij',
          pairedQr: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          device: {
            key: '10',
            name: 'My watch',
            abilities: 'Can read my tasks',
            meta: 'Never used',
            revokeUrl: '/account/devices/10/revoke',
          },
        },
      },
    ]);

    draw();

    fireEvent.click(screen.getByTestId('security-pair-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'My watch' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));

    await waitFor(() => expect(screen.getByTestId('security-paired-fresh')).toBeTruthy());

    fireEvent.click(screen.getByTestId('security-paired-done'));
    await waitFor(() => expect(screen.queryByTestId('security-paired-fresh')).toBeNull());
    expect(screen.getByText('My watch')).toBeTruthy();
    expect(screen.getByTestId('security-pair-open')).toBeTruthy();
    expect((screen.getByTestId('security-paired-10-revoke') as HTMLButtonElement).disabled).toBe(false);
  });

  it('Cancel clears the notice and revokes the fresh device', async () => {
    stubFetch([
      {
        payload: {
          ok: true,
          message: null,
          pairedToken: '7|abcdefghij',
          pairedQr: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          device: {
            key: '10',
            name: 'My watch',
            abilities: 'Can read my tasks',
            meta: 'Never used',
            revokeUrl: '/account/devices/10/revoke',
          },
        },
      },
      { payload: { ok: true, message: null } },
    ]);

    draw();

    fireEvent.click(screen.getByTestId('security-pair-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'My watch' } });
    fireEvent.click(screen.getByTestId('security-pair-submit'));

    await waitFor(() => expect(screen.getByTestId('security-paired-fresh')).toBeTruthy());

    fireEvent.click(screen.getByTestId('security-paired-cancel'));

    await waitFor(() => expect(posts[1].url).toBe('/account/devices/10/revoke'));
    await waitFor(() => expect(screen.queryByTestId('security-paired-fresh')).toBeNull());
    await waitFor(() => expect(screen.queryByText('My watch')).toBeNull());
  });
});

describe('registering a passkey', () => {
  it('appends the finished row the ceremony answered with, and never reloads', async () => {
    enrol.mockResolvedValue({
      ok: true,
      message: 'Passkey added.',
      passkey: { key: '5', name: 'iPhone', meta: 'Added today', deleteUrl: '/account/security/passkeys/5/delete' },
    });

    const said: SettingsAnswer[] = [];

    draw({}, (answer) => said.push(answer));

    fireEvent.click(screen.getByTestId('security-passkey-add'));

    await waitFor(() => expect(screen.getByText('iPhone')).toBeTruthy());
    expect(said[0].message).toBe('Passkey added.');
  });

  it('says a cancelled ceremony in place, and adds nothing', async () => {
    enrol.mockResolvedValue({ ok: false, cancelled: true });

    draw();

    fireEvent.click(screen.getByTestId('security-passkey-add'));

    await waitFor(() =>
      expect(screen.getByTestId('security-passkey-message').textContent).toBe(LABELS.passkeysCancelled)
    );
    expect(screen.queryByText('iPhone')).toBeNull();
  });
});

describe('the link buttons', () => {
  it('renders every linkable provider as a real form that leaves', () => {
    const { container } = draw();

    const social = container.querySelector<HTMLFormElement>('form[action="https://auth.piju.test/login/google/link"]');

    expect(social).not.toBeNull();
    expect(social?.method).toBe('post');
    // The CSRF token rides in the body, because this is a navigation and not
    // a `fetch` that could carry a header.
    expect(social?.querySelector('input[name="_token"]')?.getAttribute('value')).toBe('a-token');
    // The id the sign-in page's own test looks for.
    expect(container.querySelector('#link-google')).not.toBeNull();
  });
});

describe('the drafts', () => {
  it('files each form under its own key, so no form reads another back', () => {
    stubFetch([]);

    draw();

    fireEvent.change(screen.getByTestId('security-password-new'), { target: { value: 'half typed' } });
    fireEvent.click(screen.getByTestId('security-pair-open'));
    fireEvent.change(screen.getByTestId('security-pair-name'), { target: { value: 'My watch' } });

    expect(readDraft<{ password: string }>(`${TAB}:password`)?.password).toBe('half typed');
    expect(readDraft<{ name: string }>(`${TAB}:pair`)?.name).toBe('My watch');
    // Nothing was ever filed under the tab's own bare key.
    expect(readDraft(TAB)).toBeUndefined();
  });
});

describe('the settings-search highlight', () => {
  it('tones the block the dialog was opened on', () => {
    openSettings(TAB, 'passkeys');

    draw();

    const lit = screen.getByTestId('security-section-passkeys');
    const dark = screen.getByTestId('security-section-totp');

    expect(lit.getAttribute('style')).not.toBe(dark.getAttribute('style'));
  });
});
