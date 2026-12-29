/**
 * Account › Security — the Tier B container both hosts draw.
 *
 * ⚠️ THE CONTAINER IS THE SHARED UNIT, NOT ONLY THE VIEW —
 * dev-docs/2026-09-05-react-settings-dialog.md §3.4. The dialog's pane renders
 * this with props from its own fetch; the full page at `/account/security`
 * renders it from `resources/js/web/screens/Account/Security.tsx`.
 *
 * ⚠️ NOT `useForm`, AND NOT `router.post` — §3.3. An Inertia post carries
 * `X-Inertia`, which `FormRequest::wantsJsonFailure()` reads first to force a
 * redirect-back: right for a screen with an Inertia app around it, wrong for a
 * dialog on a Blade page that has none.
 *
 * ⚠️ FOUR HOOKS FOR ELEVEN FORMS, AND THE FOURTH IS THE ELEVEN. The Blade tab
 * is one form per act — eight of them post an EMPTY body and differ only in
 * their URL (start, disable, regenerate, forget one, forget others, revoke
 * one, revoke all, unlink), and the email toggle differs only by carrying one
 * field. `useSettingsForm`'s `action` is a prop, so those are one form shape
 * parameterised by a URL rather than nine hooks that would each be the same
 * three lines. They go through `pending`: a click names the URL, the effect
 * below submits it with the hook rebuilt around that URL, and the row is
 * spliced out of the list only if the answer said `ok`.
 *
 * ⚠️ AND FOUR DRAFT KEYS, NOT ONE. `useSettingsForm`'s first argument is the
 * key its draft is filed under (`drafts.ts`), so several forms on one tab
 * sharing the tab's own key would read each other's drafts back as their own
 * `values` — the password form's three fields posted to `/account/devices` by
 * the pairing form. Only forms that call `setData` ever write a draft, so the
 * bodyless `action` hook's key is a formality; the other three are real.
 *
 * ⚠️ THE LISTS ARE SPLICED HERE, NOT RE-FETCHED. Blade got a fresh list for
 * free by redirecting and `security-passkeys.js` got one with
 * `window.location.reload()` — which inside the dialog destroyed the dialog.
 * A revoke, a forget and an unlink each remove exactly the row they named, and
 * a registered passkey is appended from the finished row `storePasskey()`
 * hands back, so nothing on screen is stale and nothing is re-fetched.
 *
 * ⚠️ AND EVERY SCALAR A HEADING READS COMES BACK WITH THE ANSWER. `totpReady`,
 * `emailEnabled`, `recoveryLeft`/`recoveryLabel` and `hasPassword` are all
 * re-stated by the writes that change them (`SecurityController::state()`),
 * because this tab never reloads: without them "Turn off" would sit beside a
 * factor that is now off, and "None yet" beside twelve fresh recovery codes.
 */

import React, { useEffect, useState } from 'react';

import {
  SecurityView,
  type SecurityDeviceRow,
  type SecuritySessionRow,
  type SecurityIdentityRow,
  type SecurityLabels,
  type SecurityPairedRow,
  type SecurityPasskeyRow,
  type SecurityPasswordValues,
} from '../../../ui/settings/SecurityView';
import { ConnectAiDialog, connectProviders } from '../ConnectAi';
import { canEnrol, enrol, type PasskeyRow } from '../leaves/passkeys';
import { useSettingsOpen } from '../open';
import { useSettingsForm, type SettingsAnswer } from '../useSettingsForm';
import type { SettingsTabContainerProps } from './index';

/** The tab key, and the stem of every draft key on it. */
export const TAB = 'account-security';

export interface SecurityUrls {
  show: string;
  logoutOthers: string;
  password: string;
  totpStart: string;
  totpConfirm: string;
  totpDisable: string;
  emailCodes: string;
  recovery: string;
  forgetOthers: string;
  passkeyOptions: string;
  passkeys: string;
  pair: string;
  revokeAll: string;
}

export interface SecurityLinkable {
  slug: string;
  label: string;
  action: string;
}

/** What `SecurityController::show()` answers with, JSON branch and page alike. */
export interface SecurityTabProps {
  hasPassword: boolean;
  totpPending: boolean;
  totpReady: boolean;
  emailEnabled: boolean;
  recoveryLeft: number;
  recoveryLabel: string;
  sessions: SecuritySessionRow[];
  devices: Array<SecurityDeviceRow & { forgetUrl: string }>;
  passkeys: PasskeyRow[];
  apiDevices: Array<SecurityPairedRow & { revokeUrl: string }>;
  identities: Array<SecurityIdentityRow & { unlinkUrl: string }>;
  socialLinkable: SecurityLinkable[];
  canGrantSystem?: boolean;
  connectUrl: string;
  urls: SecurityUrls;
  labels: SecurityLabels;
}

/** One bodyless (or one-field) form: where it posts, and what a success means. */
interface Pending {
  url: string;
  fields?: Record<string, string>;
  after?: (answer: SettingsAnswer) => void;
}

const NO_FIELDS: Record<string, string> = {};

function csrfToken(): string {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';
}

interface Props extends SettingsTabContainerProps {
  /**
   * Inertia's shared `errors` bag, when the full page has one. Nothing this
   * tab posts lands here — every write is a `fetch` — but the SSO and social
   * callbacks do: they finish a round trip at
   * `/account/security#profile-identities` with `withErrors()`. The dialog
   * passes nothing.
   */
  notices?: string[];
}

export default function Security({ props, onAnswer, notices }: Props): React.ReactElement {
  const tab = props as SecurityTabProps;
  const labels = tab.labels;
  const urls = tab.urls;

  const open = useSettingsOpen();

  const [hasPassword, setHasPassword] = useState(tab.hasPassword);
  const [totpReady, setTotpReady] = useState(tab.totpReady);
  const [totpPending, setTotpPending] = useState(tab.totpPending);
  const [emailEnabled, setEmailEnabled] = useState(tab.emailEnabled);
  const [recoveryLeft, setRecoveryLeft] = useState(tab.recoveryLeft);
  const [recoveryLabel, setRecoveryLabel] = useState(tab.recoveryLabel);

  // ⚠️ EVERY ONE OF THESE IS A ONE-SHOT SECRET AND NONE OF THEM IS A PAGE
  // PROP — plan §3.6. They exist only in the answer to the write that made
  // them, and only for as long as this component is mounted.
  const [freshCodes, setFreshCodes] = useState<string[]>([]);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpQr, setTotpQr] = useState<string | null>(null);
  const [pairedToken, setPairedToken] = useState<string | null>(null);
  const [pairedQr, setPairedQr] = useState<string | null>(null);
  const [pairedCommand, setPairedCommand] = useState<string | null>(null);
  const [pairedAdmin, setPairedAdmin] = useState(false);
  const [mcpUrl, setMcpUrl] = useState<string | null>(null);
  const [pairedCopied, setPairedCopied] = useState(false);
  const [mcpUrlCopied, setMcpUrlCopied] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [pairedFreshKey, setPairedFreshKey] = useState<string | null>(null);

  const [sessions, setSessions] = useState(tab.sessions);
  const [devices, setDevices] = useState(tab.devices);
  const [passkeys, setPasskeys] = useState<PasskeyRow[]>(tab.passkeys);
  const [paired, setPaired] = useState(tab.apiDevices);
  const [identities, setIdentities] = useState(tab.identities);

  const [passkeyName, setPasskeyName] = useState('');
  const [passkeyMessage, setPasskeyMessage] = useState<string | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  const [pending, setPending] = useState<Pending | null>(null);
  const [resetKeys, setResetKeys] = useState({ password: 0, totp: 0, pair: 0, passkey: 0 });

  const bump = (which: 'password' | 'totp' | 'pair' | 'passkey'): void => {
    setResetKeys((was) => ({ ...was, [which]: was[which] + 1 }));
  };

  /**
   * What an answer says about this tab, then the answer itself.
   *
   * ⚠️ THE HOST STILL GETS EVERY ANSWER UNCHANGED. This reads the extras the
   * controller adds and then forwards, so the toast, a `shell` repaint and a
   * `reload` are still the host's to apply through `answers.ts` — the seam the
   * reconciliation note freezes.
   */
  const absorb = (answer: SettingsAnswer): void => {
    if (typeof answer.hasPassword === 'boolean') setHasPassword(answer.hasPassword);
    if (typeof answer.emailEnabled === 'boolean') setEmailEnabled(answer.emailEnabled);
    if (typeof answer.recoveryLeft === 'number') setRecoveryLeft(answer.recoveryLeft);
    if (typeof answer.recoveryLabel === 'string') setRecoveryLabel(answer.recoveryLabel);
    if (typeof answer.totpReady === 'boolean') setTotpReady(answer.totpReady);

    if (typeof answer.totpPending === 'boolean') {
      setTotpPending(answer.totpPending);

      // The enrolment ended (confirmed, disabled, abandoned): the secret and
      // its square go with it rather than sitting in this tree.
      if (!answer.totpPending) {
        setTotpSecret(null);
        setTotpQr(null);
      }
    }

    if (typeof answer.pendingSecret === 'string') setTotpSecret(answer.pendingSecret);
    if (typeof answer.pendingQr === 'string') setTotpQr(answer.pendingQr);

    if (Array.isArray(answer.recoveryCodes)) {
      setFreshCodes((answer.recoveryCodes as string[]).map((code) => String(code)));
    }

    if (typeof answer.pairedToken === 'string') {
      setPairedToken(answer.pairedToken);
      setPairedCopied(false);
      setMcpUrlCopied(false);

      // Every mint replaces the whole notice: an undismissed phone square must
      // not sit beside an agent's command, nor the reverse.
      setPairedQr(typeof answer.pairedQr === 'string' ? answer.pairedQr : null);
      setPairedCommand(typeof answer.pairedCommand === 'string' ? answer.pairedCommand : null);
      setMcpUrl(typeof answer.mcpUrl === 'string' ? answer.mcpUrl : null);
      setPairedAdmin(answer.pairedAdmin === true);
    }

    if (answer.device !== undefined && answer.device !== null && typeof answer.device === 'object') {
      const row = answer.device as SecurityPairedRow & { revokeUrl: string };

      setPaired((was) => [row, ...was.filter((one) => one.key !== row.key)]);

      // A mint answers with both the plaintext and the list row — remember
      // which row owns the notice so Cancel can revoke it and Revoke stays off.
      if (typeof answer.pairedToken === 'string') {
        setPairedFreshKey(row.key);
      }
    }

    onAnswer(answer);
  };

  const password = useSettingsForm<SecurityPasswordValues>({
    tab: `${TAB}:password`,
    action: urls.password,
    initial: { current_password: '', password: '', password_confirmation: '' },
    onAnswer: absorb,
  });

  const totp = useSettingsForm<{ code: string }>({
    tab: `${TAB}:totp`,
    action: urls.totpConfirm,
    initial: { code: '' },
    onAnswer: absorb,
  });

  const pair = useSettingsForm<{ name: string; pairing: string; current_password?: string }>({
    tab: `${TAB}:pair`,
    action: urls.pair,
    // ⚠️ `write`, AND THERE IS NO LONGER A CONTROL FOR THE OTHER ONE — see
    // `SecurityView`'s own note. A phone paired read-only 403s every write and
    // the client used to destroy the edit rather than report it.
    initial: { name: '', pairing: 'write' },
    onAnswer: absorb,
  });

  // ⚠️ ONE HOOK, REBUILT AROUND WHICHEVER URL WAS JUST NAMED — see the file's
  // own ⚠️. `action` is a prop of the hook, so the submit below is the one
  // this render built, never a stale closure over the previous row's URL.
  const action = useSettingsForm<Record<string, string>>({
    tab: `${TAB}:action`,
    action: pending?.url ?? '',
    initial: NO_FIELDS,
    onAnswer: absorb,
  });

  useEffect(() => {
    if (pending === null) return;

    const job = pending;
    const body = new FormData();

    for (const [key, value] of Object.entries(job.fields ?? NO_FIELDS)) {
      body.append(key, value);
    }

    setPending(null);

    void action.submit(body).then((answer) => {
      job.after?.(answer);
    });
    // The effect deliberately watches `pending` alone: `action` is rebuilt on
    // the same render that set it, so it is already the right one here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  // The one-shot notice mounts above the Pair button; without this the reader
  // would have to scroll up to see the code they just minted.
  useEffect(() => {
    if (pairedToken === null) return;

    const notice = document.querySelector('[data-testid="security-paired-fresh"]');

    if (notice instanceof HTMLElement) {
      notice.scrollIntoView();
    }
  }, [pairedToken]);

  const clearPairedFresh = (): void => {
    setPairedToken(null);
    setPairedQr(null);
    setPairedCommand(null);
    setMcpUrl(null);
    setPairedFreshKey(null);
    setPairedCopied(false);
    setMcpUrlCopied(false);
  };

  const busy = password.processing || totp.processing || pair.processing || action.processing || passkeyBusy;

  const onPasswordSubmit = (): void => {
    void password.submit().then((answer) => {
      if (answer.ok) {
        password.reset();
        bump('password');
      }
    });
  };

  const onTotpConfirm = (): void => {
    void totp.submit().then((answer) => {
      if (answer.ok) {
        totp.reset();
        bump('totp');
      }
    });
  };

  const onPair = (agent: boolean, system: boolean, password: string, people: boolean): void => {
    // The appended `pairing` follows the form's own `write`; Laravel reads the last.
    const extra = new FormData();
    if (agent) extra.append('pairing', 'agent');
    if (agent && system) {
      extra.append('system', '1');
      extra.append('current_password', password);
    }
    if (agent && people) extra.append('people', '1');

    void pair.submit(agent ? extra : undefined).then((answer) => {
      if (answer.ok) {
        pair.reset();
        bump('pair');
      }
    });
  };

  const onAddPasskey = (): void => {
    setPasskeyBusy(true);
    setPasskeyMessage(null);

    void enrol({
      name: passkeyName.trim() === '' ? labels.passkeysDefaultName : passkeyName.trim(),
      optionsUrl: urls.passkeyOptions,
      storeUrl: urls.passkeys,
    }).then((outcome) => {
      setPasskeyBusy(false);

      if (!outcome.ok) {
        // ⚠️ A CANCELLED CEREMONY IS NOT A FAILURE, and it is said in place
        // rather than toasted — `[data-passkey-message]`'s own job.
        setPasskeyMessage(outcome.cancelled ? labels.passkeysCancelled : labels.passkeysFailed);

        return;
      }

      if (outcome.passkey !== null) {
        setPasskeys((was) => [outcome.passkey as PasskeyRow, ...was]);
      }

      setPasskeyName('');
      bump('passkey');
      onAnswer({ ok: true, message: outcome.message, status: 'success' });
    });
  };

  const linkForms =
    tab.socialLinkable.length === 0 ? null : (
      <div className="security-link-forms">
        {/* ⚠️ REAL FORMS, OUTSIDE THE FETCH PATH, AND THAT IS THE WHOLE POINT.
            Starting a link writes a nonce into this person's session — so it
            is a POST, not a link an image in somebody else's note could fire —
            and it answers with a redirect to another host, which a `fetch`
            follows cross-origin and cannot read. `data-navigate` is what told
            the vanilla modal to leave these alone; here they are simply never
            wired to `useSettingsForm`. */}
        {tab.socialLinkable.map((provider) => (
          <form
            key={provider.action}
            method="POST"
            action={provider.action}
            className="uk-display-inline-block uk-margin-small-right"
          >
            <input type="hidden" name="_token" value={csrfToken()} />
            <button
              className="uk-button uk-button-default uk-button-small"
              type="submit"
              id={`link-${provider.slug}`}
            >
              {provider.label}
            </button>
          </form>
        ))}
      </div>
    );

  return (
    <>
    <ConnectAiDialog
      provider={connecting}
      onClose={() => setConnecting(null)}
      labels={labels}
      endpoint={tab.connectUrl}
      statusUrl={urls.show}
      paired={paired}
      onConnected={setPaired}
    />
    <SecurityView
      labels={labels}
      notices={notices}
      highlight={open.tab === TAB ? open.anchor : undefined}
      busy={busy}
      icons={{
        'profile-password': <i className="fas fa-key" aria-hidden="true" />,
        totp: <i className="fas fa-mobile-screen" aria-hidden="true" />,
        'email-code': <i className="fas fa-envelope" aria-hidden="true" />,
        recovery: <i className="fas fa-life-ring" aria-hidden="true" />,
        devices: <i className="fas fa-laptop" aria-hidden="true" />,
        'paired-apps': <i className="fas fa-mobile-screen-button" aria-hidden="true" />,
        passkeys: <i className="fas fa-fingerprint" aria-hidden="true" />,
        'profile-identities': <i className="fas fa-link" aria-hidden="true" />,
      }}
      freshRecoveryCodes={freshCodes}
      hasPassword={hasPassword}
      passwordValues={password.values}
      passwordErrors={password.errors}
      onPasswordChange={(field, value) => password.setData(field, value)}
      onPasswordSubmit={onPasswordSubmit}
      totpReady={totpReady}
      totpPending={totpPending}
      totpSecret={totpSecret}
      totpQr={totpQr}
      totpCode={totp.values.code}
      totpError={totp.errors.code}
      onTotpCodeChange={(value) => totp.setData('code', value)}
      onTotpStart={() => setPending({ url: urls.totpStart })}
      onTotpConfirm={onTotpConfirm}
      onTotpDisable={() => setPending({ url: urls.totpDisable })}
      emailEnabled={emailEnabled}
      onEmailToggle={() =>
        // ⚠️ THE WANTED STATE, NOT THE CURRENT ONE. A toggle that flips
        // whatever the server finds does the opposite of what the person saw
        // if this tab was stale — `security-body.blade.php:153-158`.
        setPending({ url: urls.emailCodes, fields: { enabled: emailEnabled ? '0' : '1' } })
      }
      recoveryLabel={recoveryLabel}
      recoveryLeft={recoveryLeft}
      onRecoveryRegenerate={() => setPending({ url: urls.recovery })}
      sessions={sessions}
      logoutPasswordError={action.errors.current_password}
      onLogoutOthers={(typed) =>
        setPending({
          url: urls.logoutOthers,
          fields: hasPassword ? { current_password: typed } : NO_FIELDS,
          // Every other BROWSER goes; this one and the phone apps stay.
          after: (answer) => {
            if (answer.ok) {
              setSessions((was) => was.filter((session) => session.isThis || session.app));
              bump('password');
            }
          },
        })
      }
      devices={devices}
      deviceError={action.errors.device}
      onForgetDevice={(key) => {
        const row = devices.find((device) => device.key === key);

        if (row === undefined) return;

        setPending({
          url: row.forgetUrl,
          after: (answer) => {
            if (answer.ok) setDevices((was) => was.filter((device) => device.key !== key));
          },
        });
      }}
      onForgetOtherDevices={() =>
        setPending({
          url: urls.forgetOthers,
          // ⚠️ EVERY OTHER ONE, NEVER THIS ONE — the same rule the server
          // applies, restated on the list this tab is already holding.
          after: (answer) => {
            if (answer.ok) setDevices((was) => was.filter((device) => device.isThis));
          },
        })
      }
      paired={paired}
      pairedToken={pairedToken}
      pairedQr={pairedQr}
      pairedCommand={pairedCommand}
      pairedAdmin={pairedAdmin}
      canGrantSystem={tab.canGrantSystem}
      mcpUrl={mcpUrl}
      pairedCopied={pairedCopied}
      mcpUrlCopied={mcpUrlCopied}
      pairedFreshKey={pairedFreshKey}
      onCopyPairedToken={() => {
        if (pairedToken === null) return;

        void navigator.clipboard?.writeText(pairedCommand ?? pairedToken).then(() => setPairedCopied(true));
      }}
      onCopyMcpUrl={() => {
        if (mcpUrl === null) return;

        void navigator.clipboard?.writeText(mcpUrl).then(() => setMcpUrlCopied(true));
      }}
      connectProviders={connectProviders(labels)}
      onConnect={setConnecting}
      pairName={pair.values.name}
      pairError={pair.errors.name}
      pairPasswordError={pair.errors.current_password}
      onPairNameChange={(value) => pair.setData('name', value)}
      onPair={onPair}
      onDonePaired={clearPairedFresh}
      onCancelPaired={() => {
        const key = pairedFreshKey;

        if (key === null) {
          clearPairedFresh();

          return;
        }

        const row = paired.find((device) => device.key === key);

        if (row === undefined) {
          clearPairedFresh();

          return;
        }

        setPending({
          url: row.revokeUrl,
          after: (answer) => {
            if (answer.ok) {
              setPaired((was) => was.filter((device) => device.key !== key));
              clearPairedFresh();
            }
          },
        });
      }}
      onRevokePaired={(key) => {
        // The list button is disabled for the fresh row; refuse here too so a
        // stale press cannot drop the credential still shown above.
        if (key === pairedFreshKey) return;

        const row = paired.find((device) => device.key === key);

        if (row === undefined) return;

        setPending({
          url: row.revokeUrl,
          after: (answer) => {
            if (answer.ok) setPaired((was) => was.filter((device) => device.key !== key));
          },
        });
      }}
      onRevokeAllPaired={() => {
        if (pairedFreshKey !== null) return;

        setPending({
          url: urls.revokeAll,
          after: (answer) => {
            if (answer.ok) setPaired([]);
          },
        });
      }}
      passkeys={passkeys}
      canEnrol={canEnrol()}
      passkeyName={passkeyName}
      passkeyMessage={passkeyMessage}
      passkeyError={action.errors.passkey}
      onPasskeyNameChange={setPasskeyName}
      onAddPasskey={onAddPasskey}
      onRemovePasskey={(key) => {
        const row = passkeys.find((passkey) => passkey.key === key);

        if (row === undefined) return;

        setPending({
          url: row.deleteUrl,
          after: (answer) => {
            if (answer.ok) setPasskeys((was) => was.filter((passkey) => passkey.key !== key));
          },
        });
      }}
      identities={identities}
      identityError={action.errors.identity}
      onUnlink={(key) => {
        const row = identities.find((identity) => identity.key === key);

        if (row === undefined) return;

        setPending({
          url: row.unlinkUrl,
          after: (answer) => {
            if (answer.ok) setIdentities((was) => was.filter((identity) => identity.key !== key));
          },
        });
      }}
      linkForms={linkForms}
      resetKeys={resetKeys}
    />
    </>
  );
}
