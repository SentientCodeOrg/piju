/**
 * Sign in — `resources/views/auth/login.blade.php`'s body, as a Tier A view.
 *
 * ⚠️ PROPS AND CALLBACKS, NO TRANSPORT. `useForm`, the passkey ceremony and
 * every `<a href>` live in `resources/js/web/screens/Auth/Login.tsx`; this file
 * takes the words already translated, the values already held, and four
 * callbacks. See `dev-docs/2026-09-05-pijuapp-react-frontend.md` §18 for the
 * container/view rule, and the Phase 7 plan's §3.6 for why the links, the
 * language switch and the social buttons arrive as NODES: `@piju/ui`'s
 * `Pressable` has no `href` and react-native-web forwards none of
 * `href`/`rel`/`hreflang`, so a real link has no Tier A form at all.
 *
 * ⚠️ THERE IS NO `role="form"` HERE, AND NOT DRAWING ONE IS THE DECISION.
 * react-native-web renders a real `<form>` for that role but forwards no
 * `method`, `action` or `type="submit"` — so the element would be a form that
 * cannot submit, whose only remaining behaviour is the browser's IMPLICIT
 * submission on Enter: a GET to the current URL that throws away everything
 * typed. `TextInput`'s own `onSubmitEditing` is the Enter key here, wired to
 * the same callback the button presses.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5. It answers
 * `'regular'` on the server and on the first client render, then measures in an
 * effect, so a phone would paint the wide layout and snap. One column at every
 * width; anything width-dependent is a media query in the root view.
 *
 * ⚠️ THE PASSKEY BUTTON IS ABSENT UNTIL THE BROWSER HAS BEEN CHECKED, WHICH IS
 * WHY IT IS A NULLABLE PROP RATHER THAN A `hidden` FLAG. A WebAuthn ceremony
 * has no non-scripted equivalent — `auth/login.blade.php` shipped the button
 * `hidden` and revealed it from a script for exactly this reason — and a
 * control that opens nothing is worse than no control. The container answers
 * `null` until `canSignIn()` has said otherwise, in an effect, so the server
 * render and the client's first paint agree.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { useTokens } from '@piju/ui/tokens';
import { AuthButton } from './AuthButton';
import { AuthCard } from './AuthCard';
import { CheckRow } from './CheckRow';
import { PasswordField } from './PasswordField';

export interface SignInLabels {
  /**
   * The word above the first box — "Email or username", translated. The KEY
   * stays `email` for the same reason the wire field does: see
   * `app/Http/Requests/LoginRequest.php`'s docblock.
   */
  email: string;
  password: string;
  /** The reveal toggle while the password is masked — "Show", translated. */
  reveal: string;
  /** The reveal toggle while the password is shown — "Hide", translated. */
  hide: string;
  remember: string;
  submit: string;
}

export interface SignInPasskey {
  label: string;
  /** What the last attempt said, or `null` while nothing has been tried. */
  message: string | null;
  busy: boolean;
  onPress: () => void;
}

export interface SignInViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  labels: SignInLabels;
  /**
   * `old('email')` — echoed back to its own author. An address OR a username,
   * whichever they typed; the server decides which by the `@`.
   */
  email: string;
  remember: boolean;
  busy: boolean;
  /** One sentence off the error bag, or `null`/absent when nothing failed. */
  error?: string | null;
  /** `session('status')`, verbatim. */
  notice?: string | null;
  onEmail: (next: string) => void;
  onPassword: (next: string) => void;
  onRemember: (next: boolean) => void;
  onSubmit: () => void;
  /** `null` until the browser has been checked, and for ever where it cannot. */
  passkey?: SignInPasskey | null;
  /**
   * "Forgotten your password?", as a finished link, drawn in the password
   * label's own row rather than in the line under the card — where somebody
   * who cannot remember it is already looking.
   */
  passwordAction?: React.ReactNode;
  /** `web/guest/SocialWays`, as a finished node. */
  social?: React.ReactNode;
  /** The links and the copyright line under the card. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function SignInView(props: SignInViewProps): React.ReactElement {
  const tokens = useTokens();
  // Lifted rather than read off the `Pressable`'s own style-callback state,
  // because the glyph's colour lives on a sibling `Text` — see
  // `ui/system/SystemTable.tsx`'s identical note.
  const [passkeyHovered, setPasskeyHovered] = React.useState(false);

  const styles = StyleSheet.create({
    form: {
      gap: 16,
    },
    // The passkey button. Outlined rather than filled: it is the second way
    // in, and two solid bars stacked read as two primary actions — the same
    // reasoning `auth/layout.blade.php`'s `button.passkey` block carried.
    passkey: {
      alignItems: 'center',
      justifyContent: 'center',
      height: 44,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    // ⚠️ HOVER — `button.passkey:hover` (`auth/layout.blade.php`): `background:
    // var(--paper); border-color: var(--accent); color: var(--accent-deep);`.
    passkeyHovered: {
      backgroundColor: tokens.paper,
      borderColor: tokens.accent,
    },
    passkeyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      fontWeight: 600,
      lineHeight: 20,
      color: tokens.ink,
    },
    passkeyTextHovered: {
      color: tokens['accent-deep'],
    },
    passkeyMessage: {
      fontFamily: tokens['font-sans'],
      textAlign: 'center',
      fontSize: 13,
      lineHeight: 19,
      color: tokens.muted,
    },
    dim: {
      opacity: 0.55,
    },
  });

  return (
    <AuthCard
      markSrc={props.markSrc}
      brandName={props.brandName}
      lead={props.lead}
      error={props.error}
      notice={props.notice}
      below={props.below}
      languages={props.languages}
      testID="sign-in"
    >
      <View style={styles.form}>
        {/*
          ⚠️ `autoComplete="username"` WAS ALREADY RIGHT AND IS NOW LITERAL.
          It is the token a password manager fills the IDENTIFIER box with
          whether the account is keyed by an address or a handle —
          `autocomplete="email"` names a contact detail and would have been
          the wrong one even before this field could hold a handle. One box,
          one token.

          ⚠️ `inputMode="email"` STAYS FOR THE `@` KEY AND NOTHING ELSE NOW.
          Most people reaching this box still type an address, and the front
          row is where they need it; a handle typed on that keyboard costs
          nothing.

          ⚠️ AND `autoCapitalize="none"` IS SPELLED OUT RATHER THAN LEFT TO
          `inputMode`'s SIDE EFFECT. `users.username` is matched exactly, and
          a phone capitalises the first letter of an empty field by default:
          `Dev` typed for `dev` is a sign-in that fails with nothing on the
          screen to explain it. The email keyboard happens to suppress it on
          the platforms measured, which is a keyboard's behaviour and not a
          promise — this is the promise. `spellCheck={false}` is the same
          argument for autocorrect: an identifier is not a word, and a handle
          silently corrected into another one fails the same invisible way.
        */}
        <Field
          size="lg"
          label={props.labels.email}
          defaultValue={props.email}
          autoFocus
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          onChangeText={props.onEmail}
          onSubmitEditing={props.onSubmit}
          testID="sign-in-email"
        />

        <PasswordField
          label={props.labels.password}
          action={props.passwordAction}
          autoComplete="current-password"
          revealLabel={props.labels.reveal}
          hideLabel={props.labels.hide}
          onChangeText={props.onPassword}
          onSubmitEditing={props.onSubmit}
          testID="sign-in-password"
        />

        <CheckRow
          label={props.labels.remember}
          value={props.remember}
          onChange={props.onRemember}
          testID="sign-in-remember"
        />

        <AuthButton label={props.labels.submit} busy={props.busy} onPress={props.onSubmit} testID="sign-in-submit" />

        {props.passkey != null && (
          <View style={styles.form}>
            <Pressable
              onPress={props.passkey.onPress}
              disabled={props.passkey.busy}
              accessibilityLabel={props.passkey.label}
              onHoverIn={() => setPasskeyHovered(true)}
              onHoverOut={() => setPasskeyHovered(false)}
              style={[styles.passkey, passkeyHovered && styles.passkeyHovered, props.passkey.busy && styles.dim]}
              testID="sign-in-passkey"
            >
              <Text style={[styles.passkeyText, passkeyHovered && styles.passkeyTextHovered]}>{props.passkey.label}</Text>
            </Pressable>

            {props.passkey.message !== null && (
              <Text role="status" style={styles.passkeyMessage} testID="sign-in-passkey-message">
                {props.passkey.message}
              </Text>
            )}
          </View>
        )}

        {props.social}
      </View>
    </AuthCard>
  );
}
