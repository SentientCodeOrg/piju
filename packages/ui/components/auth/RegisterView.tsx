/**
 * Making an account — `resources/views/auth/register.blade.php`'s body, as a
 * Tier A view.
 *
 * ⚠️ PROPS AND CALLBACKS, NO TRANSPORT — the same split `SignInView`'s own
 * docblock states. `useForm`, the browser's time zone and every `<a href>`
 * live in `resources/js/web/screens/Auth/Register.tsx`; this file takes the
 * words already translated, the values already held, and five callbacks.
 *
 * ⚠️ THE TIME ZONE HAS NO FIELD HERE AT ALL. `auth/partials/timezone-field.
 * blade.php` was a hidden input nobody ever sees; the container reads
 * `browserTimezone()` in an effect and puts it straight into `useForm`'s own
 * data (plan §3.6), so there is nothing for this view to draw.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5. One column
 * at every width; anything width-dependent belongs to the root view's media
 * queries, not to this file.
 *
 * ⚠️ `PasswordField` IS REUSED FOR THE CONFIRMATION, NOT A SECOND COMPONENT.
 * Both are live `TextInput`s whose own reveal only flips whether the browser
 * masks what is already there — the same control `SignInView` draws once,
 * drawn here twice with its own `testID`.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { AuthButton } from './AuthButton';
import { AuthCard } from './AuthCard';
import { PasswordField } from './PasswordField';

export interface RegisterLabels {
  fullName: string;
  email: string;
  password: string;
  /** The reveal toggle while a password is masked — "Show", translated. */
  reveal: string;
  /** The reveal toggle while a password is shown — "Hide", translated. */
  hide: string;
  confirmPassword: string;
  submit: string;
}

export interface RegisterViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  labels: RegisterLabels;
  /** `old('full_name')` — echoed back to its own author. */
  fullName: string;
  /** `old('email')` — echoed back to its own author. */
  email: string;
  busy: boolean;
  /** One sentence off the error bag, or `null`/absent when nothing failed. */
  error?: string | null;
  /** `session('status')`, verbatim. */
  notice?: string | null;
  onFullName: (next: string) => void;
  onEmail: (next: string) => void;
  onPassword: (next: string) => void;
  onPasswordConfirmation: (next: string) => void;
  onSubmit: () => void;
  /** `web/guest/SocialWays`, as a finished node. */
  social?: React.ReactNode;
  /** The "already have an account?" line under the card. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function RegisterView(props: RegisterViewProps): React.ReactElement {
  const styles = StyleSheet.create({
    form: {
      gap: 16,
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
      testID="register"
    >
      <View style={styles.form}>
        <Field
          size="lg"
          label={props.labels.fullName}
          defaultValue={props.fullName}
          autoFocus
          autoComplete="name"
          maxLength={191}
          onChangeText={props.onFullName}
          testID="register-full-name"
        />

        <Field
          size="lg"
          label={props.labels.email}
          defaultValue={props.email}
          autoComplete="username"
          inputMode="email"
          maxLength={191}
          onChangeText={props.onEmail}
          testID="register-email"
        />

        <PasswordField
          label={props.labels.password}
          autoComplete="new-password"
          revealLabel={props.labels.reveal}
          hideLabel={props.labels.hide}
          onChangeText={props.onPassword}
          testID="register-password"
        />

        <PasswordField
          label={props.labels.confirmPassword}
          autoComplete="new-password"
          revealLabel={props.labels.reveal}
          hideLabel={props.labels.hide}
          onChangeText={props.onPasswordConfirmation}
          onSubmitEditing={props.onSubmit}
          testID="register-password-confirmation"
        />

        <AuthButton label={props.labels.submit} busy={props.busy} onPress={props.onSubmit} testID="register-submit" />

        {props.social}
      </View>
    </AuthCard>
  );
}
