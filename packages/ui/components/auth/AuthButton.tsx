/**
 * The filled, accent-coloured submit bar every screen on the sign-in host
 * presses to move forward — `auth/layout.blade.php`'s own default
 * `button[type=submit]`. Six views drew this by hand until 2026-09-06: the
 * identical `submit`/`submitText`/`dim` style trio and the identical
 * `<Pressable disabled={busy}><Text>{label}</Text></Pressable>` shape,
 * copied into `SignInView`, `RegisterView`, `ForgotPasswordView`,
 * `ResetPasswordView`, `TwoFactorView` (twice — the code form and the
 * recovery form share it) and `AppConfirmView`'s own "allow".
 *
 * ⚠️ NOT `AppConfirmView`'s "deny". That file's own docblock is explicit that
 * the two answers are drawn unequally on purpose — an outlined, muted control
 * nothing else on this host repeats. Routing it through a `variant` prop only
 * one caller would ever set would be a knob nobody reads; it stays inline
 * there, and so does `SignInView`'s outlined passkey button, which is its own
 * third look.
 *
 * ⚠️ `busy` IS BOTH THE DISABLE AND THE DIM, BECAUSE EVERY CALLER ALREADY
 * TREATED IT THAT WAY. `AppConfirmView`'s "allow" passes `allowBusy ||
 * denyBusy` — the combined flag that keeps either answer from firing while
 * the other is in flight — so this component takes one boolean rather than
 * inventing a second prop for a distinction no caller has ever drawn.
 */

import React from 'react';
import { Pressable, StyleSheet, Text } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface AuthButtonProps {
  label: string;
  busy: boolean;
  onPress: () => void;
  testID?: string;
}

export function AuthButton(props: AuthButtonProps): React.ReactElement {
  const tokens = useTokens();

  const [hovered, setHovered] = React.useState(false);

  const styles = StyleSheet.create({
    submit: {
      alignItems: 'center',
      justifyContent: 'center',
      height: 44,
      borderRadius: 10,
      backgroundColor: tokens.accent,
    },
    // ⚠️ HOVER — `auth/layout.blade.php`'s own default `button:hover {
    // background: var(--accent-deep); }`, restated here since every guest
    // submit bar on the host draws through this one component.
    submitHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    submitText: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      fontWeight: 600,
      lineHeight: 20,
      color: tokens['on-accent'],
    },
    dim: {
      opacity: 0.55,
    },
  });

  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.busy}
      accessibilityLabel={props.label}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={[styles.submit, hovered && styles.submitHovered, props.busy && styles.dim]}
      testID={props.testID}
    >
      <Text style={styles.submitText}>{props.label}</Text>
    </Pressable>
  );
}
