/**
 * Setting a new password from a link —
 * `resources/views/auth/reset-password.blade.php`'s body, as a Tier A view.
 *
 * ⚠️ PROPS AND CALLBACKS, NO TRANSPORT — see `SignInView`'s own docblock for
 * the container/view split this repeats. `useForm`, the hidden `token` field
 * and the "back to sign in" link live in
 * `resources/js/web/screens/Auth/ResetPassword.tsx`.
 *
 * ⚠️ THE TOKEN HAS NO FIELD HERE AT ALL. The Blade form carried it as
 * `<input type="hidden" name="token">`; `useForm`'s own data holds it
 * instead, filled from the `token` prop the container reads — there is
 * nothing for a Tier A view to draw for a value nobody ever sees or edits.
 *
 * ⚠️ THE ADDRESS IS SHOWN, NOT HIDDEN. `PasswordResetController`'s own
 * docblock says why: a reset form that named no account is one you cannot
 * tell apart from a phishing copy.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { AuthButton } from './AuthButton';
import { AuthCard } from './AuthCard';
import { PasswordField } from './PasswordField';

export interface ResetPasswordLabels {
  email: string;
  password: string;
  /** The reveal toggle while a password is masked — "Show", translated. */
  reveal: string;
  /** The reveal toggle while a password is shown — "Hide", translated. */
  hide: string;
  confirmPassword: string;
  submit: string;
}

export interface ResetPasswordViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  labels: ResetPasswordLabels;
  /** `old('email', $email)` — the address in the query, or a failed retry's own. */
  email: string;
  busy: boolean;
  error?: string | null;
  notice?: string | null;
  onEmail: (next: string) => void;
  onPassword: (next: string) => void;
  onPasswordConfirmation: (next: string) => void;
  onSubmit: () => void;
  /** The "back to sign in" line under the card. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function ResetPasswordView(props: ResetPasswordViewProps): React.ReactElement {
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
      testID="reset-password"
    >
      <View style={styles.form}>
        <Field
          size="lg"
          label={props.labels.email}
          defaultValue={props.email}
          autoComplete="username"
          inputMode="email"
          onChangeText={props.onEmail}
          testID="reset-password-email"
        />

        <PasswordField
          label={props.labels.password}
          autoFocus
          autoComplete="new-password"
          revealLabel={props.labels.reveal}
          hideLabel={props.labels.hide}
          onChangeText={props.onPassword}
          testID="reset-password-password"
        />

        <PasswordField
          label={props.labels.confirmPassword}
          autoComplete="new-password"
          revealLabel={props.labels.reveal}
          hideLabel={props.labels.hide}
          onChangeText={props.onPasswordConfirmation}
          onSubmitEditing={props.onSubmit}
          testID="reset-password-password-confirmation"
        />

        <AuthButton
          label={props.labels.submit}
          busy={props.busy}
          onPress={props.onSubmit}
          testID="reset-password-submit"
        />
      </View>
    </AuthCard>
  );
}
