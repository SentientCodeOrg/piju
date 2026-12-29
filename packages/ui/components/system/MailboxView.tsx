/**
 * System › Mailbox: the product's one email-to-task mailbox, and what the
 * poller has found in it.
 *
 * ⚠️ TIER A. See dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and
 * `TrashView.tsx` for the container/view split this follows: the container,
 * `resources/js/web/screens/System/Mailbox.tsx`, owns Inertia's `useForm`,
 * the app bar and the draft form state; this file owns nothing but the props
 * and callbacks it is handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED. `SystemMailboxController::show()` builds
 * `labels` with `__()`; there is no translator import here and there must
 * never be one. `pollLast`, `pollCount`, `pollError` and `pollQuarantined`
 * arrive pre-substituted, or `null` when the Blade original would not have
 * drawn that sentence at all — see the controller's own docblock for the
 * guard each one repeats.
 *
 * ⚠️ EVERY FIELD ERROR IS DRAWN, NOW. The Blade original never rendered a
 * per-field validation message anywhere on this page (`grep '@error'` over
 * the body partial finds nothing) — a failed save only ever showed up as a
 * redirect with nothing to say why, and an early version of this view kept
 * that gap for five of its six text fields, wiring only `errors.address`. A
 * port of `99999` failing `between:1,65535` server-side proved that was wrong:
 * the redirect-back carried `errors.imap_port` and nothing on screen changed
 * — Save looked broken. Every text field now reads its own `error.<field>`,
 * and `maxLength` is restored alongside it — 190 on address, host, username
 * and folder, 500 on the password, 5 on the port — matching the Blade
 * original's `maxlength` / `max="65535"` attributes, so an obviously-too-long
 * value is stopped before a round trip ever happens.
 *
 * ⚠️ `source` AND `imap_encryption` HAVE NO ERROR SLOT. `Choice` (the radio
 * group) never grew one — see its own file — and neither Blade control it
 * stands in for drew a validation message either. This file draws a
 * `Notice tone="danger"` under each `Choice` instead of widening `Choice`'s
 * own props for two callers.
 *
 * ⚠️ THE GRID IS `minWidth`-DRIVEN, NOT BREAKPOINT-DRIVEN. The Blade original
 * used UIkit's `uk-width-1-2@s` / `uk-width-1-4@s`, which is a media query
 * this file has no equivalent for — `StyleSheet` has no `@s`. A percentage
 * `flexBasis` with a `minWidth` floor gets the same two-per-row (or
 * four-per-row for the port/encryption pair) layout on a wide screen and
 * falls back to one per row on a narrow one through wrapping alone, which is
 * the same outcome by a different mechanism.
 *
 * ⚠️ THE PASSWORD FIELD IS REMOUNTED BY `passwordResetKey`, NOT RE-VALUED.
 * `Field` is uncontrolled (`defaultValue`, read through `onChangeText` — see
 * its own docblock), so a container that clears `values.imap_password` after
 * a successful save changes a prop nothing here re-reads: the typed
 * character stays on screen inside the input's own DOM node, which this tree
 * does not touch again once mounted. Changing this field's `key` is what
 * forces React to throw the old input away and mount a fresh one against the
 * now-empty `defaultValue` — the same trick a full Blade page reload used to
 * get for free.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { Button } from '@piju/ui/components/system/Button';
import { Choice, type ChoiceOption } from '@piju/ui/components/system/Choice';
import { Field } from '@piju/ui/components/system/Field';
import { Heading, Hint } from './Hint';
import { Notice } from '@piju/ui/components/system/Notice';

export interface MailboxFacts {
  source: 'imap' | 'resend';
  resend_ready: boolean;
  address: string;
  imap_host: string;
  imap_port: number;
  imap_encryption: string;
  imap_username: string;
  imap_folder: string;
  has_password: boolean;
  configured: boolean;
}

export interface PollState {
  last_uid: number;
  last_poll_at: string | null;
  poll_count: number;
  last_error: string | null;
  last_error_at: string | null;
  quarantined: number;
}

export interface MailboxSourceOption {
  value: string;
  label: string;
}

export interface MailboxFormValues {
  address: string;
  source: string;
  imap_host: string;
  imap_port: string;
  imap_encryption: string;
  imap_username: string;
  imap_password: string;
  imap_folder: string;
}

export interface MailboxLabels {
  heading: string;
  intro: string;
  stateOn: string;
  stateOff: string;
  addressLabel: string;
  addressHint: string;
  addressPlaceholder: string;
  sourceLabel: string;
  sourceHint: string;
  resendMissing: string;
  hostLabel: string;
  portLabel: string;
  encryptionLabel: string;
  usernameLabel: string;
  usernameHint: string;
  passwordLabel: string;
  passwordKept: string;
  passwordNone: string;
  folderLabel: string;
  save: string;
  inboundNote: string;
  pollHeading: string;
  pollNever: string;
  pollLast: string | null;
  pollCount: string | null;
  pollOk: string;
  pollError: string | null;
  pollQuarantined: string | null;
}

export interface MailboxViewProps {
  mailbox: MailboxFacts;
  pollState: PollState | null;
  encryptions: string[];
  sources: MailboxSourceOption[];
  labels: MailboxLabels;
  values: MailboxFormValues;
  errors: Partial<Record<keyof MailboxFormValues, string>>;
  onChange: (field: keyof MailboxFormValues, value: string) => void;
  onSave: () => void;
  /** Bumped by the container after a successful save. See the file's own docblock. */
  passwordResetKey?: number;
  headingIcon?: React.ReactNode;
  introIcon?: React.ReactNode;
  stateOnIcon?: React.ReactNode;
  stateOffIcon?: React.ReactNode;
  resendMissingIcon?: React.ReactNode;
  saveIcon?: React.ReactNode;
  pollIcon?: React.ReactNode;
  pollErrorIcon?: React.ReactNode;
  pollOkIcon?: React.ReactNode;
}

export function MailboxView(props: MailboxViewProps): React.ReactElement {
  const { labels, mailbox, pollState, values, errors } = props;

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    half: {
      flexGrow: 1,
      flexBasis: '46%',
      minWidth: 220,
    },
    quarter: {
      flexGrow: 1,
      flexBasis: '21%',
      minWidth: 120,
    },
    // ⚠️ WITHOUT THIS, THE BUTTON STRETCHES EDGE TO EDGE. A `Button` sitting
    // directly in a column `View` is sized by react-native-web to the full
    // cross-axis width; the Blade original drew a compact `nl-btn nl-btn-sm`.
    // `alignSelf: 'flex-start'` shrinks the wrapper to the button's own
    // width, the same fix `WorkspaceView.tsx`'s `action` style makes for the
    // same reason.
    action: {
      alignSelf: 'flex-start',
    },
  });

  const encryptionOptions: ChoiceOption[] = props.encryptions.map((value) => ({ value, label: value }));

  return (
    <View style={styles.root}>
      <Heading label={labels.heading} icon={props.headingIcon} />

      <Notice tone="info" icon={props.introIcon}>
        {labels.intro}
      </Notice>

      {/* ⚠️ WHAT THE POLLER WILL ACTUALLY DO, said before the fields — see
          the Blade partial's own docblock on why six boxes with one empty
          look exactly like six boxes all filled. */}
      <View style={styles.row}>
        {mailbox.configured ? props.stateOnIcon : props.stateOffIcon}
        <Hint>{mailbox.configured ? labels.stateOn : labels.stateOff}</Hint>
      </View>

      <Field
        label={labels.addressLabel}
        defaultValue={values.address}
        placeholder={labels.addressPlaceholder}
        maxLength={190}
        inputMode="email"
        autoComplete="off"
        hint={labels.addressHint}
        error={errors.address}
        onChangeText={(next) => props.onChange('address', next)}
        testID="system-mailbox-address"
      />

      <Choice
        label={labels.sourceLabel}
        value={values.source}
        options={props.sources}
        onChange={(next) => props.onChange('source', next)}
        hint={labels.sourceHint}
        testID="system-mailbox-source"
      />

      {errors.source !== undefined && (
        <Notice tone="danger" testID="system-mailbox-source-error">
          {errors.source}
        </Notice>
      )}

      {/* ⚠️ THE SAVED FACT, NOT THE DRAFT — matching the Blade partial's own
          `$mailbox['source']`, not `old('source', …)`. Switching the radio
          without saving must not make this notice flicker on and off; it
          reflects what is actually stored and polled right now. */}
      {mailbox.source === 'resend' && !mailbox.resend_ready && (
        <Notice tone="warning" icon={props.resendMissingIcon} testID="system-mailbox-resend-missing">
          {labels.resendMissing}
        </Notice>
      )}

      <View style={styles.grid}>
        <View style={styles.half}>
          <Field
            label={labels.hostLabel}
            defaultValue={values.imap_host}
            maxLength={190}
            error={errors.imap_host}
            onChangeText={(next) => props.onChange('imap_host', next)}
            testID="system-mailbox-host"
          />
        </View>

        <View style={styles.quarter}>
          <Field
            label={labels.portLabel}
            defaultValue={values.imap_port}
            maxLength={5}
            inputMode="numeric"
            error={errors.imap_port}
            onChangeText={(next) => props.onChange('imap_port', next)}
            testID="system-mailbox-port"
          />
        </View>

        <View style={styles.quarter}>
          <Choice
            label={labels.encryptionLabel}
            value={values.imap_encryption}
            options={encryptionOptions}
            onChange={(next) => props.onChange('imap_encryption', next)}
            testID="system-mailbox-encryption"
          />

          {errors.imap_encryption !== undefined && (
            <Notice tone="danger" testID="system-mailbox-encryption-error">
              {errors.imap_encryption}
            </Notice>
          )}
        </View>

        <View style={styles.half}>
          <Field
            label={labels.usernameLabel}
            defaultValue={values.imap_username}
            maxLength={190}
            hint={labels.usernameHint}
            error={errors.imap_username}
            onChangeText={(next) => props.onChange('imap_username', next)}
            testID="system-mailbox-username"
          />
        </View>

        <View style={styles.half}>
          <Field
            key={props.passwordResetKey}
            label={labels.passwordLabel}
            defaultValue={values.imap_password}
            secure
            maxLength={500}
            autoComplete="new-password"
            hint={mailbox.has_password ? labels.passwordKept : labels.passwordNone}
            error={errors.imap_password}
            onChangeText={(next) => props.onChange('imap_password', next)}
            testID="system-mailbox-password"
          />
        </View>

        <View style={styles.half}>
          <Field
            label={labels.folderLabel}
            defaultValue={values.imap_folder}
            maxLength={190}
            error={errors.imap_folder}
            onChangeText={(next) => props.onChange('imap_folder', next)}
            testID="system-mailbox-folder"
          />
        </View>
      </View>

      <View style={styles.action}>
        <Button label={labels.save} icon={props.saveIcon} onPress={props.onSave} testID="system-mailbox-save" />
      </View>

      {/* ⚠️ WHAT THIS MAILBOX MUST NOT BE, said where somebody is about to
          point it at one — see the Blade partial's own note on why an
          auto-reply would confirm to a stranger that a secret address is live. */}
      <Hint>{labels.inboundNote}</Hint>

      {pollState !== null && (
        <>
          <Heading label={labels.pollHeading} icon={props.pollIcon} />

          {pollState.last_poll_at === null ? (
            <Hint>{labels.pollNever}</Hint>
          ) : (
            <>
              <Hint>{labels.pollLast}</Hint>
              <Hint>{labels.pollCount}</Hint>
            </>
          )}

          {pollState.last_error !== null ? (
            <Notice tone="warning" icon={props.pollErrorIcon}>
              {labels.pollError}
            </Notice>
          ) : (
            pollState.last_poll_at !== null && (
              <View style={styles.row}>
                {props.pollOkIcon}
                <Hint>{labels.pollOk}</Hint>
              </View>
            )
          )}

          {pollState.quarantined > 0 && <Hint>{labels.pollQuarantined}</Hint>}
        </>
      )}
    </View>
  );
}
