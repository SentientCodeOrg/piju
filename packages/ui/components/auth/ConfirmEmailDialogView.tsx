/**
 * "Confirm your email address", as a dialog over whatever page the reader is
 * on — the surface the banner's button opens instead of leaving the product
 * for `/verify-email` on the sign-in host.
 *
 * ⚠️ TIER A, SO THIS IS NOT THE MODAL — it is what is inside one. React Native
 * has no portal target a Tier A component may reach for, and `position:'fixed'`
 * is a hard refusal in `@piju/ui`'s `StyleSheet.create`; the backdrop, the
 * focus trap, ESC and the body scroll lock are
 * `resources/js/web/chrome/ConfirmEmailDialogHost.tsx`'s job. Exactly the
 * split `resources/js/ui/settings/SettingsDialog.tsx` already states for the
 * settings dialog, and for the same reasons.
 *
 * ⚠️ EVERY SENTENCE ARRIVES FINISHED. `App\Services\Auth\ConfirmEmailDialog`
 * builds the labels with `__()` and the two writes answer with their own
 * `message`; nothing here composes, interpolates or translates anything —
 * `PijuT` is a refusal in Tier A, and the address in `body` is already inside
 * that sentence by the time it arrives.
 *
 * ⚠️ THE FIELD IS UNCONTROLLED, AND ITS `key` IS THE ADDRESS. `Field` takes a
 * `defaultValue`, so a changed prop does not reach a mounted input — and the
 * address DOES change under it: sending the link to a new address makes that
 * the address the dialog names, and the box would still hold the old text.
 * Keying on it remounts the input exactly when the server's answer moved it,
 * and never while the reader is typing (nothing writes the prop mid-edit).
 * The same reason `ConfirmPanel` resets its ref on `open` rather than on
 * close.
 *
 * ⚠️ AND THE TYPED TEXT LIVES IN A REF, NOT IN STATE. Re-rendering on every
 * keystroke would buy nothing — no other node on this surface reads the
 * half-typed address — and would remount nothing, since the input is
 * uncontrolled.
 */

import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Field } from '@piju/ui/components/system/Field';

export interface ConfirmEmailDialogViewProps {
  title: string;
  /** Where the link went and what opening it does — already naming the address. */
  body: string;
  /** The address that sentence names; the field's starting value. */
  email: string;

  resendLabel: string;
  changeLead: string;
  emailLabel: string;
  sendLabel: string;
  closeLabel: string;

  /** What the last write answered, finished by the server. `null` before any. */
  message?: string | null;
  /** Whether that message is bad news — it is drawn in brick rather than forest. */
  messageFailed?: boolean;
  /** The field's own error from a 422. */
  error?: string;
  /** A write is in flight: both buttons refuse a second one. */
  busy?: boolean;
  /**
   * ⚠️ THERE IS NOTHING LEFT TO ASK FOR — the account proved itself while this
   * was open, which the container learns from an answer carrying no dialog at
   * all. Every control but the way out goes: a resend button over "already
   * confirmed" is an offer to do something that cannot happen.
   */
  settled?: boolean;

  onResend: () => void;
  onSend: (email: string) => void;
  onClose: () => void;
  testID?: string;
}

export function ConfirmEmailDialogView(props: ConfirmEmailDialogViewProps): React.ReactElement {
  const tokens = useTokens();
  const typed = useRef(props.email);

  // The server moved the address the dialog names: the input remounts (see the
  // file's own docblock) and the ref has to follow it, or a press on "Send it
  // there" would post the text the reader replaced.
  useEffect(() => {
    typed.current = props.email;
  }, [props.email]);

  const styles = StyleSheet.create({
    panel: {
      gap: 16,
      padding: 20,
      backgroundColor: tokens.surface,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      lineHeight: 24,
      fontWeight: 700,
      color: tokens.ink,
    },
    body: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens['ink-soft'],
    },
    message: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens['forest-ink'],
    },
    messageFailed: {
      color: tokens['brick-ink'],
    },
    // The way out of the dialog, and the way on with it, on one row.
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
    },
    // ⚠️ A RULE ABOVE THE CHANGE, NOT A SECOND PANEL. The field is the
    // secondary half of this surface — the errand is confirming, and changing
    // the address is what you do when confirming cannot work — so it is set
    // below a line rather than boxed into a card competing with the sentence
    // above it.
    change: {
      gap: 12,
      paddingTop: 16,
      // ⚠️ `borderTopColor`, NOT THE `borderColor` SHORTHAND, AND NO
      // `borderTopStyle` — React Native has one `borderStyle` for all four
      // sides and every other Tier A rule in this product states the pair
      // this way (`settings/SettingsList.tsx`, `settings/Matrix.tsx`).
      borderTopWidth: 1,
      borderTopColor: tokens.line,
    },
    lead: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
    },
  });

  /**
   * ⚠️ THE `busy` GUARD IS HERE AND NOT ONLY ON THE BUTTONS. Both `Button`s
   * take `disabled`, but `Field` has none and forwards `onSubmitEditing`
   * unconditionally — so Enter in the box was the one way past the in-flight
   * lock. Three presses on a slow connection meant three concurrent writes:
   * each re-issues, so every earlier mailed link dies, each fires a security
   * warning at the old mailbox, and each spends a slot of an hourly budget
   * that only has three.
   */
  const send = (): void => {
    if (props.busy === true) return;

    props.onSend(typed.current);
  };

  return (
    <View style={styles.panel} testID={props.testID}>
      <Text style={styles.title}>{props.title}</Text>

      {props.settled !== true && <Text style={styles.body}>{props.body}</Text>}

      {/*
        * ⚠️ A LIVE REGION, BECAUSE NOTHING ELSE ANNOUNCES THE ANSWER. Focus
        * stays on the button that was pressed and this sentence is inserted
        * above the actions row, out of reading order — so a screen reader was
        * never told whether the link went, whether the limiter refused, or
        * that the account had been confirmed and every other control on this
        * surface had just disappeared. `role="status"` on the wrapper is the
        * same shape `ui/auth/AuthCard.tsx` already uses for a server's answer,
        * and `View` is what carries it: the role belongs to the region, not to
        * the run of text inside it.
        */}
      {typeof props.message === 'string' && props.message !== '' && (
        <View role="status" testID="confirm-email-message">
          <Text style={props.messageFailed === true ? [styles.message, styles.messageFailed] : styles.message}>
            {props.message}
          </Text>
        </View>
      )}

      <View style={styles.actions}>
        <Button
          label={props.closeLabel}
          tone={props.settled === true ? 'primary' : 'ghost'}
          onPress={props.onClose}
        />
        {props.settled !== true && (
          <Button
            label={props.resendLabel}
            onPress={props.onResend}
            disabled={props.busy === true}
            testID="confirm-email-resend"
          />
        )}
      </View>

      {props.settled !== true && (
      <View style={styles.change}>
        <Text style={styles.lead}>{props.changeLead}</Text>

        <Field
          key={props.email}
          label={props.emailLabel}
          defaultValue={props.email}
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          error={props.error}
          onChangeText={(next) => {
            typed.current = next;
          }}
          onSubmitEditing={send}
          testID="confirm-email-field"
        />

        <View style={styles.actions}>
          <Button
            label={props.sendLabel}
            tone="ghost"
            onPress={send}
            disabled={props.busy === true}
            testID="confirm-email-send"
          />
        </View>
      </View>
      )}
    </View>
  );
}
