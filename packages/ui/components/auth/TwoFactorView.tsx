/**
 * The second factor — `resources/views/auth/two-factor-challenge.blade.php`'s
 * body, as a Tier A view.
 *
 * ⚠️ NOTHING HERE NAMES THE PERSON, AND THAT IS THIS SCREEN'S WHOLE INVARIANT.
 * Whoever is looking at it typed a correct password, which is exactly the one
 * thing that does not yet prove they are the account holder. The only address
 * that reaches this file is already masked and already folded into the sentence
 * `sendCode` carries; there is no user id in any prop, hidden or otherwise.
 * `TwoFactorChallengeTest::test_the_challenge_page_names_nobody` scans the raw
 * response, props blob included.
 *
 * ⚠️ THREE MODES, TWO OF THEM WITH THEIR OWN CHECKBOX, AND THAT IS WHY THIS IS
 * NOT ONE FORM WITH A SWITCH IN IT. The Blade drew a code form, a "mail me one"
 * form, a recovery form inside a `<details>`, and a cancel form — four posts to
 * three URLs, and `trust_device` appears in TWO of them because "my phone is in
 * a river" is exactly when somebody wants the laptop in front of them to stop
 * asking. A checkbox in the first form would not be submitted by the second.
 *
 * ⚠️ THE RECOVERY BLOCK IS A DISCLOSURE, NOT A `<details>`. Tier A has no
 * `<details>` (and `TierAStaysPortableTest` refuses the element outright), so
 * the summary is a `Pressable` and the state is the container's. Folded away
 * rather than absent, for the Blade's own reason: it is the way back for
 * somebody whose phone is gone, so it must be findable — and it is the last
 * thing anybody should reach for, so it is not first.
 *
 * ⚠️ NO `role="form"`, NO `useBreakpoint()`, NO WIDTH LOGIC — see
 * `SignInView.tsx`'s header for both, and plan §3.5/§3.6.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { useTokens } from '@piju/ui/tokens';
import { AuthButton } from './AuthButton';
import { AuthCard } from './AuthCard';
import { CheckRow } from './CheckRow';

export interface TwoFactorLabels {
  code: string;
  codePlaceholder: string;
  trustDevice: string;
  submit: string;
  cancel: string;
  useRecovery: string;
  recovery: string;
  recoveryPlaceholder: string;
}

/**
 * The recovery form, when this account has recovery codes at all.
 *
 * ⚠️ ITS OWN `trustDevice` AND ITS OWN `busy`. Two forms, two posts, two
 * states — see this file's header.
 */
export interface TwoFactorRecovery {
  open: boolean;
  onToggle: () => void;
  trustDevice: boolean;
  busy: boolean;
  onCode: (next: string) => void;
  onTrustDevice: (next: boolean) => void;
  onSubmit: () => void;
}

export interface TwoFactorSendCode {
  /** Already composed: `security.send_code` or `security.send_code_to` with the MASKED address. */
  label: string;
  busy: boolean;
  onPress: () => void;
}

export interface TwoFactorViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  labels: TwoFactorLabels;
  trustDevice: boolean;
  busy: boolean;
  error?: string | null;
  notice?: string | null;
  onCode: (next: string) => void;
  onTrustDevice: (next: boolean) => void;
  onSubmit: () => void;
  onCancel: () => void;
  cancelBusy: boolean;
  /** `null` when email is not one of this account's methods. */
  sendCode?: TwoFactorSendCode | null;
  /** `null` when this account has no recovery codes. */
  recovery?: TwoFactorRecovery | null;
  /** The copyright line under the card. The cancel control is drawn above it. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function TwoFactorView(props: TwoFactorViewProps): React.ReactElement {
  const tokens = useTokens();
  // Each control's own hover, lifted rather than read off the `Pressable`'s
  // style-callback state, because none of `button.link`/`.recovery summary`'s
  // Blade hover targets change the BACKGROUND — only the sibling `Text`'s
  // colour, which a style callback cannot reach (see `ui/system/
  // SystemTable.tsx`'s identical note).
  const [cancelHovered, setCancelHovered] = React.useState(false);
  const [sendCodeHovered, setSendCodeHovered] = React.useState(false);
  const [recoveryHovered, setRecoveryHovered] = React.useState(false);

  const styles = StyleSheet.create({
    form: {
      gap: 16,
    },
    // A control that looks like a link, because the two acts it is used for —
    // mailing a code, abandoning a half-finished sign-in — both change
    // something on the server and neither may be a GET.
    link: {
      alignItems: 'center',
    },
    // ⚠️ HOVER — "send code" is a plain `button.link` (`auth/layout.blade.php`,
    // verified at `git show 6d2759ae^:resources/views/auth/layout.blade.php`):
    // rest `--accent-deep`, hover `--accent`. Restated as-is below.
    linkText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      textDecorationLine: 'underline',
      color: tokens['accent-deep'],
    },
    linkTextHovered: {
      color: tokens.accent,
    },
    // ⚠️ CANCEL IS THE *OTHER* `button.link` RULE, NOT THE ONE ABOVE. Blade
    // nests Cancel inside `<p class="foot">@yield('below')</p>`
    // (`auth/layout.blade.php`; this file's own `foot` View below is that
    // paragraph), where a DIFFERENT, more specific selector applies:
    // `.foot button.link` rests `--faint` and hovers to `--accent-deep` —
    // the reverse direction of the plain rule above. An earlier pass gave
    // Cancel `linkText`/`linkTextHovered` (the PLAIN rule) instead, which
    // reads backwards: the colour LIGHTENS under the pointer where Blade
    // darkens it. Fixed at the resting colour rather than by inverting the
    // hover — the same move `run/RunPresence.tsx` makes in this same commit
    // for its own backwards restatement (`--ink` at rest where the hover
    // that made it `--ink` never fired).
    cancelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      textDecorationLine: 'underline',
      color: tokens.faint,
    },
    cancelTextHovered: {
      color: tokens['accent-deep'],
    },
    recovery: {
      gap: 14,
      marginTop: 2,
    },
    summaryText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      color: tokens.muted,
    },
    // ⚠️ HOVER — `.recovery summary:hover` (`auth/layout.blade.php`): `color:
    // var(--accent-deep)`.
    summaryTextHovered: {
      color: tokens['accent-deep'],
    },
    foot: {
      alignItems: 'center',
      gap: 8,
    },
    dim: {
      opacity: 0.55,
    },
  });

  const cancel = (
    <View style={styles.foot}>
      <Pressable
        onPress={props.onCancel}
        disabled={props.cancelBusy}
        accessibilityLabel={props.labels.cancel}
        onHoverIn={() => setCancelHovered(true)}
        onHoverOut={() => setCancelHovered(false)}
        style={[styles.link, props.cancelBusy && styles.dim]}
        testID="two-factor-cancel"
      >
        <Text style={[styles.cancelText, cancelHovered && styles.cancelTextHovered]}>{props.labels.cancel}</Text>
      </Pressable>

      {props.below}
    </View>
  );

  return (
    <AuthCard
      markSrc={props.markSrc}
      brandName={props.brandName}
      lead={props.lead}
      error={props.error}
      notice={props.notice}
      below={cancel}
      languages={props.languages}
      testID="two-factor"
    >
      <View style={styles.form}>
        <Field
          size="lg"
          label={props.labels.code}
          placeholder={props.labels.codePlaceholder}
          autoFocus
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={32}
          onChangeText={props.onCode}
          onSubmitEditing={props.onSubmit}
          testID="two-factor-code"
        />

        <CheckRow
          label={props.labels.trustDevice}
          value={props.trustDevice}
          onChange={props.onTrustDevice}
          testID="two-factor-trust"
        />

        <AuthButton label={props.labels.submit} busy={props.busy} onPress={props.onSubmit} testID="two-factor-submit" />

        {props.sendCode != null && (
          <Pressable
            onPress={props.sendCode.onPress}
            disabled={props.sendCode.busy}
            accessibilityLabel={props.sendCode.label}
            onHoverIn={() => setSendCodeHovered(true)}
            onHoverOut={() => setSendCodeHovered(false)}
            style={[styles.link, props.sendCode.busy && styles.dim]}
            testID="two-factor-send-code"
          >
            <Text style={[styles.linkText, sendCodeHovered && styles.linkTextHovered]}>{props.sendCode.label}</Text>
          </Pressable>
        )}

        {props.recovery != null && (
          <View style={styles.recovery}>
            <Pressable
              onPress={props.recovery.onToggle}
              accessibilityLabel={props.labels.useRecovery}
              // ⚠️ `expanded`, NOT `selected`. This control is the `<summary>`
              // of the `<details>` it replaces, and `aria-selected` is not
              // announced on `role="button"` at all — so the state it was
              // carrying said nothing to anybody. `@piju/ui`'s `Pressable`
              // maps this one to `aria-expanded`.
              accessibilityState={{ expanded: props.recovery.open }}
              onHoverIn={() => setRecoveryHovered(true)}
              onHoverOut={() => setRecoveryHovered(false)}
              style={styles.link}
              testID="two-factor-recovery-summary"
            >
              <Text style={[styles.summaryText, recoveryHovered && styles.summaryTextHovered]}>{props.labels.useRecovery}</Text>
            </Pressable>

            {props.recovery.open && (
              <View style={styles.form} testID="two-factor-recovery-form">
                <Field
                  size="lg"
                  label={props.labels.recovery}
                  placeholder={props.labels.recoveryPlaceholder}
                  autoComplete="off"
                  // A recovery code is not a word: the Blade input carried
                  // `spellcheck="false"` and react-native-web spellchecks
                  // every field unless told not to.
                  spellCheck={false}
                  onChangeText={props.recovery.onCode}
                  onSubmitEditing={props.recovery.onSubmit}
                  testID="two-factor-recovery-code"
                />

                <CheckRow
                  label={props.labels.trustDevice}
                  value={props.recovery.trustDevice}
                  onChange={props.recovery.onTrustDevice}
                  testID="two-factor-recovery-trust"
                />

                <AuthButton
                  label={props.labels.submit}
                  busy={props.recovery.busy}
                  onPress={props.recovery.onSubmit}
                  testID="two-factor-recovery-submit"
                />
              </View>
            )}
          </View>
        )}
      </View>
    </AuthCard>
  );
}
