/**
 * The Security tab: how you get in, top to bottom — the password, the
 * authenticator app, the code by email, the recovery codes, the browsers that
 * are trusted, the phones that are paired, the passkeys, and the accounts that
 * sign you in from elsewhere.
 *
 * ⚠️ ONE VIEW, EIGHT SECTIONS, AND THE PAIRED APPS ARE ONE OF THEM.
 * `paired-apps.blade.php` was an `@include` rather than a screen of its own —
 * `/account/devices` answers JSON and draws no page — so it stays a section
 * here rather than becoming a second view nothing would ever render alone.
 *
 * ⚠️ TIER A: props and callbacks, no transport, no DOM. Every sentence arrives
 * finished from `SecurityController::labels()` and every row's own text with
 * the row — see `handbook/frontend/react.md`'s read-mostly rule. The three
 * things this file cannot draw portably arrive as node props instead: the
 * section icons, and `linkForms`, which are real `<form method="POST">`s
 * because starting a link writes a nonce and then leaves for another host.
 *
 * ⚠️ THE COUNTS BESIDE THREE HEADINGS ARE `String(rows.length)`, WHICH IS WHAT
 * THE BLADE PRINTED. `{{ count($devices) }}` is an unformatted integer, and it
 * has to stay one here for a second reason: a revoke splices the row out in
 * the container without a round trip, so a count formatted by the server would
 * be stale the moment somebody pressed Revoke.
 *
 * ⚠️ AND THE EITHER/OR LABELS ARE CHOSEN HERE FROM TWO SERVER-WRITTEN STRINGS
 * — the state chips, the email button, the recovery button. Plan §3.5 settles
 * that pattern for the copy button; the alternative is a label the server
 * cannot correct without a reload the React tab never makes.
 */

import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Chip } from '@piju/ui/components/system/Chip';
import { Field } from '@piju/ui/components/system/Field';
import { Notice } from '@piju/ui/components/system/Notice';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { SecretLine } from '@piju/ui/components/settings/SecretLine';
import { SettingsList, type SettingsListRow } from '@piju/ui/components/settings/SettingsList';

/**
 * The anchor ids `App\Services\TasksSettingsIndex` names for `account-security`,
 * plus `devices` — which no index entry names but three of this controller's
 * own redirects do (`/account/security#devices`).
 *
 * ⚠️ SCROLL-TO-ANCHOR IS GONE AND THE HIGHLIGHT IS WHAT WAS KEPT — plan §8.
 * Tier A renders no `id` and `ScrollView` exposes no ref, so a settings-search
 * hit opens the right tab and tones the right block instead of jumping to it.
 */
export const HIGHLIGHTS = [
  'profile-password',
  'totp',
  'email-code',
  'recovery',
  'sessions',
  'devices',
  'paired-apps',
  'passkeys',
  'profile-identities',
] as const;

export type SecurityHighlight = (typeof HIGHLIGHTS)[number];

export interface SecurityDeviceRow {
  key: string;
  name: string;
  meta: string;
  /**
   * ⚠️ THE SERVER'S ANSWER, NOT A COMPARISON THIS VIEW COULD MAKE.
   * `KnownDevice::$hidden` strips `token_hash`, so without this flag every row
   * would arrive indistinguishable and "this is the browser you are on" would
   * vanish in silence. Plan §3.5.
   */
  isThis: boolean;
}

export interface SecuritySessionRow {
  key: string;
  name: string;
  meta: string;
  isThis: boolean;
  active: boolean;
  /** A phone app's token rather than a browser: logging out others leaves it. */
  app: boolean;
}

export interface SecurityPasskeyRow {
  key: string;
  name: string;
  meta: string;
}

export interface SecurityPairedRow {
  key: string;
  name: string;
  abilities: string;
  meta: string;
}

export interface SecurityIdentityRow {
  key: string;
  label: string;
  detail: string;
}

export interface SecurityLabels {
  recoveryFreshTitle: string;
  recoveryShownOnce: string;

  passwordChange: string;
  passwordSet: string;
  passwordIntro: string;
  passwordIntroNone: string;
  passwordCurrent: string;
  passwordNew: string;
  passwordConfirm: string;

  totpTitle: string;
  totpLead: string;
  totpOn: string;
  totpOff: string;
  totpStart: string;
  totpScan: string;
  totpManual: string;
  totpConfirm: string;
  totpDisable: string;
  codeLabel: string;
  codePlaceholder: string;

  emailTitle: string;
  emailLead: string;
  emailEnable: string;
  emailDisable: string;

  recoveryTitle: string;
  recoveryLead: string;
  recoveryGenerate: string;
  recoveryRegenerate: string;

  sessionsTitle: string;
  sessionsLead: string;
  sessionsActiveNow: string;
  sessionsLogoutOthers: string;
  sessionsLogoutLead: string;

  devicesTitle: string;
  devicesLead: string;
  devicesNone: string;
  devicesThisOne: string;
  devicesForget: string;
  devicesForgetOthers: string;

  pairedTitle: string;
  pairedLead: string;
  pairedNone: string;
  pairedReadyTitle: string;
  pairedShownOnce: string;
  pairedCodeLabel: string;
  pairedCodeHint: string;
  pairedCodeCopy: string;
  pairedCodeCopied: string;
  pairedNameLabel: string;
  pairedNamePlaceholder: string;
  pairedReadOnly: string;
  pairedCanWrite: string;
  pairedPair: string;
  pairedAgentPair: string;
  pairedAgentNamePlaceholder: string;
  pairedAgentReadyTitle: string;
  pairedAgentShownOnce: string;
  pairedAgentCommandLabel: string;
  pairedAgentCommandHint: string;
  pairedAgentUrlLabel: string;
  pairedAgentUrlHint: string;
  pairedAgentAdmin: string;
  pairedAgentSystem: string;
  pairedAgentSystemHint: string;
  pairedAgentPeople: string;
  pairedAgentPeopleHint: string;
  connectTitle: string;
  connectLead: string;
  connectCopy: string;
  connectOther: string;
  connectAppName: string;
  connectDialogTitle: string;
  connectDialogTitleOther: string;
  connectDialogLead: string;
  connectName: string;
  connectUrl: string;
  connectWaiting: string;
  connectConnected: string;
  connectGaveUp: string;
  connectOpen: string;
  connectDone: string;
  connectClose: string;
  connectStepsClaude: string;
  connectStepsChatgpt: string;
  connectStepsLechat: string;
  connectStepsOther: string;
  pairedCancel: string;
  pairedDone: string;
  pairedRevoke: string;
  pairedRevokeAll: string;

  passkeysTitle: string;
  passkeysLead: string;
  passkeysNone: string;
  passkeysNoPassword: string;
  passkeysName: string;
  passkeysDefaultName: string;
  passkeysAdd: string;
  passkeysRemove: string;
  passkeysFailed: string;
  passkeysCancelled: string;

  linkedTitle: string;
  linkedIntro: string;
  linkedNone: string;
  unlink: string;
}

/**
 * ⚠️ A `type`, NOT AN `interface`, AND THAT IS LOAD-BEARING. `useSettingsForm`
 * constrains its parameter to `Record<string, unknown>`; TypeScript gives a
 * type alias an implicit index signature and an interface none, so the
 * container could not name this form's values at all if this were an
 * `interface`.
 */
export type SecurityPasswordValues = {
  current_password: string;
  password: string;
  password_confirmation: string;
};

export interface SecurityResetKeys {
  password: number;
  totp: number;
  pair: number;
  passkey: number;
}

export interface SecurityViewProps {
  labels: SecurityLabels;
  /** One of {@see HIGHLIGHTS}; anything else tones nothing. */
  highlight?: string;
  /**
   * Whatever a redirect left in the error bag — `security-body.blade.php`'s
   * own `@if ($errors->any())` alert at the top of the tab. The SSO callback
   * still lands here as a full navigation with one, so this is not dead:
   * `SocialSignInTest` refuses an identity that belongs to somebody else and
   * comes back to `/account/security#profile-identities` with it.
   */
  notices?: string[];
  /** The glyph beside each heading — Tier B, because Tier A draws no icon font. */
  icons?: Partial<Record<SecurityHighlight, React.ReactNode>>;
  busy: boolean;

  /** The one-shot codes, handed back by the write that generated them. */
  freshRecoveryCodes: string[];

  hasPassword: boolean;
  passwordValues: SecurityPasswordValues;
  passwordErrors: Partial<Record<keyof SecurityPasswordValues, string>>;
  onPasswordChange: (field: keyof SecurityPasswordValues, value: string) => void;
  onPasswordSubmit: () => void;

  totpReady: boolean;
  totpPending: boolean;
  /** `startTotp()`'s answer, held in the container — never a page prop. */
  totpSecret: string | null;
  totpQr: string | null;
  totpCode: string;
  totpError?: string;
  onTotpCodeChange: (value: string) => void;
  onTotpStart: () => void;
  onTotpConfirm: () => void;
  onTotpDisable: () => void;

  emailEnabled: boolean;
  onEmailToggle: () => void;

  recoveryLabel: string;
  recoveryLeft: number;
  onRecoveryRegenerate: () => void;

  sessions: SecuritySessionRow[];
  /** `password` is the typed current password; empty for an account with none. */
  onLogoutOthers: (password: string) => void;
  logoutPasswordError?: string;

  devices: SecurityDeviceRow[];
  deviceError?: string;
  onForgetDevice: (key: string) => void;
  onForgetOtherDevices: () => void;

  paired: SecurityPairedRow[];
  pairedToken: string | null;
  pairedQr: string | null;
  /** Set for an agent token: the one-shot command replaces the code and square. */
  pairedCommand: string | null;
  mcpUrl: string | null;
  pairedCopied: boolean;
  mcpUrlCopied: boolean;
  /** Key of the device whose one-shot code is on screen — revoke stays off until Done or Cancel. */
  pairedFreshKey: string | null;
  onCopyPairedToken: () => void;
  onCopyMcpUrl: () => void;
  /** The AI apps the connect dialog knows, drawn as one button each. */
  connectProviders: Array<{ id: string; name: string; icon?: React.ReactNode }>;
  onConnect: (id: string) => void;
  pairName: string;
  pairError?: string;
  onPairNameChange: (value: string) => void;
  /** `password` is the typed current password, sent only with `system`. */
  onPair: (agent: boolean, system: boolean, password: string, people: boolean) => void;
  /** The refusal of the typed password, drawn under its field. */
  pairPasswordError?: string;
  /** Superadmins only: draws the read-only system-access box on the agent form. */
  canGrantSystem?: boolean;
  /** The fresh token carries system access: its notice says it expires in 30 days. */
  pairedAdmin?: boolean;
  onDonePaired: () => void;
  onCancelPaired: () => void;
  onRevokePaired: (key: string) => void;
  onRevokeAllPaired: () => void;

  passkeys: SecurityPasskeyRow[];
  canEnrol: boolean;
  passkeyName: string;
  passkeyMessage: string | null;
  passkeyError?: string;
  onPasskeyNameChange: (value: string) => void;
  onAddPasskey: () => void;
  onRemovePasskey: (key: string) => void;

  identities: SecurityIdentityRow[];
  identityError?: string;
  onUnlink: (key: string) => void;
  /** The SSO and social link buttons — real forms, so Tier B draws them. */
  linkForms?: React.ReactNode;

  resetKeys: SecurityResetKeys;
}

export function SecurityView(props: SecurityViewProps): React.ReactElement {
  const tokens = useTokens();
  const l = props.labels;
  // Closed until the reader asks — the form replaces itself with the one-shot
  // notice once a token is minted, so the Pair button is not still sitting
  // under the code they have to copy now.
  const [pairFormOpen, setPairFormOpen] = useState(false);
  const [pairAgent, setPairAgent] = useState(false);
  const [pairSystem, setPairSystem] = useState(false);
  const [pairPeople, setPairPeople] = useState(false);
  const [pairPassword, setPairPassword] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutPassword, setLogoutPassword] = useState('');

  const styles = StyleSheet.create({
    page: {
      gap: 18,
    },
    section: {
      gap: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      padding: 16,
    },
    sectionLit: {
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
    },
    headingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    heading: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      fontWeight: 700,
      color: tokens.ink,
      flexGrow: 1,
      flexShrink: 1,
    },
    lead: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
      lineHeight: 18,
    },
    body: {
      gap: 12,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    mono: {
      fontSize: 13,
      color: tokens.ink,
      fontFamily: tokens['font-mono'],
      lineHeight: 20,
    },
    codes: {
      gap: 2,
      paddingBlock: 8,
    },
    noticeTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      fontWeight: 700,
      color: tokens.ink,
    },
    noticeBody: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens['ink-soft'],
      lineHeight: 18,
    },
    qr: {
      width: 180,
      height: 180,
      backgroundColor: tokens.surface,
    },
    setup: {
      flexDirection: 'row',
      gap: 16,
      flexWrap: 'wrap',
    },
    setupFields: {
      gap: 10,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 220,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.brick,
      lineHeight: 17,
    },
    status: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
      lineHeight: 17,
    },
  });

  /** One block, with the heading, its state pill and the search highlight. */
  function section(
    key: SecurityHighlight,
    title: string,
    lead: string | null,
    state: React.ReactNode,
    children: React.ReactNode
  ): React.ReactElement {
    return (
      <View
        style={[styles.section, props.highlight === key && styles.sectionLit]}
        testID={`security-section-${key}`}
      >
        <View style={styles.headingRow}>
          {props.icons?.[key]}
          <Text style={styles.heading}>{title}</Text>
          {state}
        </View>

        {lead !== null && <Text style={styles.lead}>{lead}</Text>}

        <View style={styles.body}>{children}</View>
      </View>
    );
  }

  const sessionRows: SettingsListRow[] = props.sessions.map((session) => ({
    key: session.key,
    title: session.name,
    detail: session.isThis ? l.sessionsActiveNow : undefined,
    meta: session.meta,
    badge: session.isThis ? l.devicesThisOne : session.active ? l.sessionsActiveNow : undefined,
    actions: [],
  }));

  const deviceRows: SettingsListRow[] = props.devices.map((device) => ({
    key: device.key,
    title: device.name,
    detail: device.meta,
    badge: device.isThis ? l.devicesThisOne : undefined,
    actions: [
      {
        key: 'forget',
        label: l.devicesForget,
        tone: 'ghost',
        disabled: props.busy,
        onPress: () => props.onForgetDevice(device.key),
      },
    ],
  }));

  const pairedRows: SettingsListRow[] = props.paired.map((device) => ({
    key: device.key,
    title: device.name,
    detail: device.abilities,
    meta: device.meta,
    actions: [
      {
        key: 'revoke',
        label: l.pairedRevoke,
        tone: 'danger',
        // ⚠️ WHILE THE ONE-SHOT CODE IS UP, that row is the credential on
        // screen — Cancel pairing is how it goes away, not Revoke on the list.
        disabled: props.busy || props.pairedFreshKey === device.key,
        onPress: () => props.onRevokePaired(device.key),
      },
    ],
  }));

  const passkeyRows: SettingsListRow[] = props.passkeys.map((passkey) => ({
    key: passkey.key,
    title: passkey.name,
    detail: passkey.meta,
    actions: [
      {
        key: 'remove',
        label: l.passkeysRemove,
        tone: 'ghost',
        disabled: props.busy,
        onPress: () => props.onRemovePasskey(passkey.key),
      },
    ],
  }));

  const identityRows: SettingsListRow[] = props.identities.map((identity) => ({
    key: identity.key,
    title: identity.label,
    detail: identity.detail,
    actions: [
      {
        key: 'unlink',
        label: l.unlink,
        tone: 'ghost',
        disabled: props.busy,
        onPress: () => props.onUnlink(identity.key),
      },
    ],
  }));

  return (
    <View style={styles.page} testID="security-view">
      {props.notices !== undefined && props.notices.length > 0 && (
        <Notice tone="danger" testID="security-notices">
          {props.notices.map((notice) => (
            <Text key={notice} style={styles.noticeBody}>
              {notice}
            </Text>
          ))}
        </Notice>
      )}

      {/* ⚠️ SHOWN ONCE, AT THE TOP. Recovery codes are the only thing on this
          tab that cannot be looked at again — so they are the first thing on
          it when they exist, rather than a panel somebody has to scroll to and
          might navigate away from. */}
      {props.freshRecoveryCodes.length > 0 && (
        <Notice tone="warning" testID="security-fresh-codes">
          <Text style={styles.noticeTitle}>{l.recoveryFreshTitle}</Text>
          <Text style={styles.noticeBody}>{l.recoveryShownOnce}</Text>

          <View style={styles.codes}>
            {props.freshRecoveryCodes.map((code) => (
              <Text key={code} style={styles.mono}>
                {code}
              </Text>
            ))}
          </View>
        </Notice>
      )}

      {section(
        'profile-password',
        props.hasPassword ? l.passwordChange : l.passwordSet,
        props.hasPassword ? l.passwordIntro : l.passwordIntroNone,
        null,
        <>
          {props.hasPassword && (
            <Field
              key={`current-${props.resetKeys.password}`}
              label={l.passwordCurrent}
              secure
              autoComplete="current-password"
              defaultValue={props.passwordValues.current_password}
              error={props.passwordErrors.current_password}
              onChangeText={(next) => props.onPasswordChange('current_password', next)}
              testID="security-password-current"
            />
          )}

          <Field
            key={`new-${props.resetKeys.password}`}
            label={l.passwordNew}
            secure
            autoComplete="new-password"
            defaultValue={props.passwordValues.password}
            error={props.passwordErrors.password}
            onChangeText={(next) => props.onPasswordChange('password', next)}
            testID="security-password-new"
          />

          <Field
            key={`confirm-${props.resetKeys.password}`}
            label={l.passwordConfirm}
            secure
            autoComplete="new-password"
            defaultValue={props.passwordValues.password_confirmation}
            error={props.passwordErrors.password_confirmation}
            onChangeText={(next) => props.onPasswordChange('password_confirmation', next)}
            testID="security-password-confirm"
          />

          <View style={styles.row}>
            <Button
              label={props.hasPassword ? l.passwordChange : l.passwordSet}
              tone="primary"
              disabled={props.busy}
              onPress={props.onPasswordSubmit}
              testID="security-password-save"
            />
          </View>
        </>
      )}

      {section(
        'totp',
        l.totpTitle,
        l.totpLead,
        <Chip label={props.totpReady ? l.totpOn : l.totpOff} muted={!props.totpReady} testID="security-totp-state" />,
        props.totpReady ? (
          <View style={styles.row}>
            <Button
              label={l.totpDisable}
              tone="danger"
              disabled={props.busy}
              onPress={props.onTotpDisable}
              testID="security-totp-disable"
            />
          </View>
        ) : props.totpPending ? (
          <View style={styles.setup}>
            {/* ⚠️ A `data:image/svg+xml;base64,…` URI FROM OUR OWN SERVER. The
                usual chart-service `<img>` would put the secret — a bearer
                credential that never expires — into a third party's access log
                and the browser's history. */}
            {props.totpQr !== null && (
              <Image
                source={{ uri: props.totpQr }}
                style={styles.qr}
                accessibilityLabel={l.totpScan}
                testID="security-totp-qr"
              />
            )}

            <View style={styles.setupFields}>
              <Text style={styles.lead}>{l.totpScan}</Text>

              {props.totpSecret !== null && (
                <>
                  <Text style={styles.lead}>{l.totpManual}</Text>
                  <Text style={styles.mono} testID="security-totp-secret">
                    {props.totpSecret}
                  </Text>
                </>
              )}

              <Field
                key={`totp-${props.resetKeys.totp}`}
                label={l.codeLabel}
                placeholder={l.codePlaceholder}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                defaultValue={props.totpCode}
                error={props.totpError}
                onChangeText={props.onTotpCodeChange}
                onSubmitEditing={props.onTotpConfirm}
                testID="security-totp-code"
              />

              <View style={styles.row}>
                <Button
                  label={l.totpConfirm}
                  tone="primary"
                  disabled={props.busy}
                  onPress={props.onTotpConfirm}
                  testID="security-totp-confirm"
                />
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.row}>
            {props.totpError !== undefined && <Text style={styles.error}>{props.totpError}</Text>}
            <Button
              label={l.totpStart}
              tone="primary"
              disabled={props.busy}
              onPress={props.onTotpStart}
              testID="security-totp-start"
            />
          </View>
        )
      )}

      {section(
        'email-code',
        l.emailTitle,
        l.emailLead,
        <Chip
          label={props.emailEnabled ? l.totpOn : l.totpOff}
          muted={!props.emailEnabled}
          testID="security-email-state"
        />,
        <View style={styles.row}>
          {/* ⚠️ THE WANTED STATE IS WHAT THE CONTAINER POSTS, not the current
              one flipped where it lands. A toggle that flips whatever it finds
              does the opposite of what the person saw if the tab was stale —
              and a tab showing a second factor as off when it is on is exactly
              when somebody presses it. */}
          <Button
            label={props.emailEnabled ? l.emailDisable : l.emailEnable}
            tone={props.emailEnabled ? 'danger' : 'primary'}
            disabled={props.busy}
            onPress={props.onEmailToggle}
            testID="security-email-toggle"
          />
        </View>
      )}

      {section(
        'recovery',
        l.recoveryTitle,
        l.recoveryLead,
        <Chip label={props.recoveryLabel} muted={props.recoveryLeft === 0} testID="security-recovery-state" />,
        <View style={styles.row}>
          <Button
            label={props.recoveryLeft > 0 ? l.recoveryRegenerate : l.recoveryGenerate}
            disabled={props.busy}
            onPress={props.onRecoveryRegenerate}
            testID="security-recovery-regenerate"
          />
        </View>
      )}

      {section(
        'sessions',
        l.sessionsTitle,
        l.sessionsLead,
        <Chip label={String(props.sessions.length)} muted={props.sessions.length === 0} testID="security-sessions-count" />,
        <>
          <SettingsList rows={sessionRows} empty={l.devicesNone} testID="security-sessions" />

          {/* Only when there is another BROWSER to sign out; the password is
              asked when the account has one, so a borrowed session cannot
              lock its owner's other devices out. */}
          {props.sessions.some((session) => !session.isThis && !session.app) &&
            (logoutOpen ? (
              <View style={styles.body} testID="security-logout-form">
                <Text style={styles.lead}>{l.sessionsLogoutLead}</Text>
                {props.hasPassword && (
                  <Field
                    key={`logout-${props.resetKeys.password}`}
                    label={l.passwordCurrent}
                    secure
                    autoComplete="current-password"
                    error={props.logoutPasswordError}
                    onChangeText={setLogoutPassword}
                    onSubmitEditing={() => props.onLogoutOthers(logoutPassword)}
                    testID="security-logout-password"
                  />
                )}
                <View style={styles.row}>
                  <Button
                    label={l.sessionsLogoutOthers}
                    tone="danger"
                    disabled={props.busy || (props.hasPassword && logoutPassword === '')}
                    onPress={() => props.onLogoutOthers(logoutPassword)}
                    testID="security-logout-confirm"
                  />
                  <Button
                    label={l.pairedCancel}
                    tone="ghost"
                    onPress={() => {
                      setLogoutOpen(false);
                      setLogoutPassword('');
                    }}
                    testID="security-logout-cancel"
                  />
                </View>
              </View>
            ) : (
              <View style={styles.row}>
                <Button
                  label={l.sessionsLogoutOthers}
                  disabled={props.busy}
                  onPress={() => setLogoutOpen(true)}
                  testID="security-logout-others"
                />
              </View>
            ))}
        </>
      )}

      {section(
        'devices',
        l.devicesTitle,
        l.devicesLead,
        <Chip label={String(props.devices.length)} muted={props.devices.length === 0} testID="security-devices-count" />,
        <>
          {props.deviceError !== undefined && <Text style={styles.error}>{props.deviceError}</Text>}

          <SettingsList rows={deviceRows} empty={l.devicesNone} testID="security-devices" />

          {/* ⚠️ EVERY OTHER ONE, NEVER THIS ONE — and the button only exists
              when there is another one to forget, exactly as the Blade's
              `count($devices) > 1` did. */}
          {props.devices.length > 1 && (
            <View style={styles.row}>
              <Button
                label={l.devicesForgetOthers}
                disabled={props.busy}
                onPress={props.onForgetOtherDevices}
                testID="security-devices-forget-others"
              />
            </View>
          )}
        </>
      )}

      {section(
        'paired-apps',
        l.pairedTitle,
        l.pairedLead,
        <Chip label={String(props.paired.length)} muted={props.paired.length === 0} testID="security-paired-count" />,
        <>
          {/* Sign-in connectors need only the address; the dialog the
              container opens says where to paste it, and their tokens land in
              the list below like any paired app. */}
          <View style={styles.body} testID="security-connect">
            <Text style={styles.noticeTitle}>{l.connectTitle}</Text>
            <Text style={styles.lead}>{l.connectLead}</Text>
            <View style={styles.row}>
              {props.connectProviders.map((provider) => (
                <Button
                  key={provider.id}
                  label={provider.name}
                  icon={provider.icon}
                  tone="ghost"
                  onPress={() => props.onConnect(provider.id)}
                  testID={`security-connect-${provider.id}`}
                />
              ))}
            </View>
          </View>

          {/* ⚠️ SHOWN ONCE AND NEVER AGAIN. Sanctum stores a hash; this is the
              only moment the plaintext exists anywhere, and it arrives in the
              answer to the write that minted it rather than as a page prop.
              While it is up, it replaces the Pair form — the reader is looking
              at a code, not naming another device. */}
          {props.pairedToken !== null ? (
            <Notice tone="warning" testID="security-paired-fresh">
              <Text style={styles.noticeTitle}>{props.pairedCommand !== null ? l.pairedAgentReadyTitle : l.pairedReadyTitle}</Text>
              <Text style={styles.noticeBody}>{props.pairedCommand !== null ? l.pairedAgentShownOnce : l.pairedShownOnce}</Text>
              {props.pairedAdmin === true && <Text style={styles.noticeBody} testID="security-paired-admin">{l.pairedAgentAdmin}</Text>}

              {props.pairedCommand !== null ? (
                <>
                  <SecretLine
                    label={l.pairedAgentCommandLabel}
                    value={props.pairedCommand}
                    hint={l.pairedAgentCommandHint}
                    copyLabel={l.pairedCodeCopy}
                    copiedLabel={l.pairedCodeCopied}
                    copied={props.pairedCopied}
                    onCopy={props.onCopyPairedToken}
                    mono
                    testID="security-paired-command"
                  />
                  {props.mcpUrl !== null && (
                    <SecretLine
                      label={l.pairedAgentUrlLabel}
                      value={props.mcpUrl}
                      hint={l.pairedAgentUrlHint}
                      copyLabel={l.pairedCodeCopy}
                      copiedLabel={l.pairedCodeCopied}
                      copied={props.mcpUrlCopied}
                      onCopy={props.onCopyMcpUrl}
                      mono
                      testID="security-paired-mcp-url"
                    />
                  )}
                </>
              ) : (
                <>
                  {props.pairedQr !== null && (
                    <Image
                      source={{ uri: props.pairedQr }}
                      style={styles.qr}
                      accessibilityLabel={l.pairedCodeHint}
                      testID="security-paired-qr"
                    />
                  )}

                  <SecretLine
                    label={l.pairedCodeLabel}
                    value={props.pairedToken}
                    hint={l.pairedCodeHint}
                    copyLabel={l.pairedCodeCopy}
                    copiedLabel={l.pairedCodeCopied}
                    copied={props.pairedCopied}
                    onCopy={props.onCopyPairedToken}
                    mono
                    testID="security-paired-code"
                  />
                </>
              )}

              <View style={styles.row}>
                <Button
                  label={l.pairedDone}
                  tone="primary"
                  disabled={props.busy}
                  onPress={() => {
                    setPairFormOpen(false);
                    props.onDonePaired();
                  }}
                  testID="security-paired-done"
                />
                <Button
                  label={l.pairedCancel}
                  tone="ghost"
                  disabled={props.busy}
                  onPress={() => {
                    setPairFormOpen(false);
                    props.onCancelPaired();
                  }}
                  testID="security-paired-cancel"
                />
              </View>
            </Notice>
          ) : pairFormOpen ? (
            <View style={styles.body} testID="security-pair-form">
              <Text style={styles.noticeTitle}>{pairAgent ? l.pairedAgentPair : l.pairedPair}</Text>

              <Field
                key={`pair-${props.resetKeys.pair}`}
                label={l.pairedNameLabel}
                placeholder={pairAgent ? l.pairedAgentNamePlaceholder : l.pairedNamePlaceholder}
                maxLength={60}
                defaultValue={props.pairName}
                error={props.pairError}
                onChangeText={props.onPairNameChange}
                testID="security-pair-name"
              />

              {pairAgent && props.canGrantSystem === true && (
                <Toggle
                  label={l.pairedAgentSystem}
                  hint={l.pairedAgentSystemHint}
                  value={pairSystem}
                  onChange={(next) => {
                    setPairSystem(next);
                    if (next) setPairPeople(false);
                  }}
                  disabled={props.busy}
                  testID="security-pair-system"
                />
              )}

              {/* ⚠️ DEFAULT OFF, AND NEVER BESIDE THE SYSTEM BOX: an admin token
                  sees the system tools only, so the two sets are exclusive. */}
              {pairAgent && (
                <Toggle
                  label={l.pairedAgentPeople}
                  hint={l.pairedAgentPeopleHint}
                  value={pairPeople}
                  onChange={(next) => {
                    setPairPeople(next);
                    if (next) setPairSystem(false);
                  }}
                  disabled={props.busy}
                  testID="security-pair-people"
                />
              )}

              {pairAgent && props.canGrantSystem === true && pairSystem && props.hasPassword && (
                <Field
                  label={l.passwordCurrent}
                  secure
                  autoComplete="current-password"
                  defaultValue={pairPassword}
                  error={props.pairPasswordError}
                  onChangeText={setPairPassword}
                  testID="security-pair-password"
                />
              )}

              {/* ⚠️ NO ABILITIES PICKER, AND ITS REMOVAL IS A BUG FIX. This used
                  to offer read-only first, "because it is the safer of the
                  two" — and it produced a phone that could read every task and
                  save none of them. A device paired that way answers 403 to
                  every write for ever, which the client then read as a lost
                  membership and used to DESTROY the queued edit: an Android
                  phone silently lost two reschedules that way before anybody
                  noticed. Safer is not the word for a device that eats work.

                  The read-only token itself stays — `DeviceTokens::ABILITIES`
                  still mints one for an API caller that asks in so many words,
                  which is what a widget or a dashboard would do. What is gone
                  is offering it, by default, to somebody pairing a phone. */}
              <View style={styles.row}>
                <Button
                  label={pairAgent ? l.pairedAgentPair : l.pairedPair}
                  tone="primary"
                  disabled={props.busy}
                  onPress={() => props.onPair(pairAgent, pairAgent && pairSystem, pairPassword, pairAgent && pairPeople)}
                  testID="security-pair-submit"
                />
                <Button
                  label={l.pairedCancel}
                  tone="ghost"
                  disabled={props.busy}
                  onPress={() => {
                    setPairFormOpen(false);
                    setPairSystem(false);
                    setPairPeople(false);
                    setPairPassword('');
                  }}
                  testID="security-pair-cancel"
                />
              </View>
            </View>
          ) : (
            <View style={styles.row}>
              <Button
                label={l.pairedPair}
                tone="primary"
                disabled={props.busy}
                onPress={() => {
                  setPairAgent(false);
                  setPairSystem(false);
                  setPairPeople(false);
                  setPairPassword('');
                  setPairFormOpen(true);
                }}
                testID="security-pair-open"
              />
              <Button
                label={l.pairedAgentPair}
                tone="primary"
                disabled={props.busy}
                onPress={() => {
                  setPairAgent(true);
                  setPairSystem(false);
                  setPairPeople(false);
                  setPairPassword('');
                  setPairFormOpen(true);
                }}
                testID="security-pair-agent-open"
              />
            </View>
          )}

          <SettingsList rows={pairedRows} empty={l.pairedNone} testID="security-paired" />

          {props.paired.length > 0 && (
            <View style={styles.row}>
              <Button
                label={l.pairedRevokeAll}
                disabled={props.busy || props.pairedFreshKey !== null}
                onPress={props.onRevokeAllPaired}
                testID="security-paired-revoke-all"
              />
            </View>
          )}
        </>
      )}

      {section(
        'passkeys',
        l.passkeysTitle,
        l.passkeysLead,
        <Chip
          label={String(props.passkeys.length)}
          muted={props.passkeys.length === 0}
          testID="security-passkeys-count"
        />,
        <>
          {/* ⚠️ SAID BEFORE THE REMOVE BUTTONS, not only when one is pressed.
              Somebody who signed up with a key and never set a password has
              exactly one door; the controller refuses to remove the last one,
              but a refusal that arrives on click is a worse way to learn it
              than a line that was already there. */}
          {!props.hasPassword && props.passkeys.length > 0 && (
            <Notice tone="info" testID="security-passkeys-no-password">
              <Text style={styles.noticeBody}>{l.passkeysNoPassword}</Text>
            </Notice>
          )}

          {props.passkeyError !== undefined && <Text style={styles.error}>{props.passkeyError}</Text>}

          <SettingsList rows={passkeyRows} empty={l.passkeysNone} testID="security-passkeys" />

          {/* ⚠️ A BUTTON THAT DOES NOTHING WITHOUT THE CEREMONY, AND IT SAYS SO
              BY BEING ABSENT. Registering a passkey IS a browser API call —
              there is no form post that can do it — so unlike every other
              control here it cannot degrade. `canEnrol` is the container's
              three-way feature test, and it is false outside a secure context. */}
          {props.canEnrol && (
            <>
              <Field
                key={`passkey-${props.resetKeys.passkey}`}
                label={l.passkeysName}
                placeholder={l.passkeysDefaultName}
                maxLength={100}
                defaultValue={props.passkeyName}
                onChangeText={props.onPasskeyNameChange}
                testID="security-passkey-name"
              />

              <View style={styles.row}>
                <Button
                  label={l.passkeysAdd}
                  tone="primary"
                  disabled={props.busy}
                  onPress={props.onAddPasskey}
                  testID="security-passkey-add"
                />
              </View>

              {props.passkeyMessage !== null && (
                <Text style={styles.status} testID="security-passkey-message">
                  {props.passkeyMessage}
                </Text>
              )}
            </>
          )}
        </>
      )}

      {section(
        'profile-identities',
        l.linkedTitle,
        l.linkedIntro,
        null,
        <>
          {props.identityError !== undefined && <Text style={styles.error}>{props.identityError}</Text>}

          <SettingsList rows={identityRows} empty={l.linkedNone} testID="security-identities" />

          {props.linkForms}
        </>
      )}
    </View>
  );
}
