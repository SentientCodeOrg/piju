/**
 * Asking for a reset link — `resources/views/auth/forgot-password.blade.php`'s
 * body, as a Tier A view.
 *
 * ⚠️ PROPS AND CALLBACKS, NO TRANSPORT — see `SignInView`'s own docblock for
 * the container/view split this repeats. `useForm` and the "back to sign in"
 * link live in `resources/js/web/screens/Auth/ForgotPassword.tsx`.
 *
 * ⚠️ ONE FIELD, ONE SENTENCE, DELIBERATELY VAGUE. `PasswordResetController`'s
 * own docblock explains why the answer is the same whether or not the
 * address exists — this view draws whatever `notice` it is handed and asks
 * no question of its own.
 *
 * ⚠️ NO `useBreakpoint()`, AND NO WIDTH LOGIC AT ALL — plan §3.5.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { AuthButton } from './AuthButton';
import { AuthCard } from './AuthCard';

export interface ForgotPasswordLabels {
  email: string;
  submit: string;
}

export interface ForgotPasswordViewProps {
  markSrc: string;
  brandName: string;
  lead: string;
  labels: ForgotPasswordLabels;
  /** `old('email')` — echoed back to its own author. */
  email: string;
  busy: boolean;
  error?: string | null;
  /** `session('status')` — `passwords.sent`, the same sentence either way. */
  notice?: string | null;
  onEmail: (next: string) => void;
  onSubmit: () => void;
  /** The "back to sign in" line under the card. */
  below?: React.ReactNode;
  /** `web/guest/LanguageWays`, as a finished node. */
  languages?: React.ReactNode;
}

export function ForgotPasswordView(props: ForgotPasswordViewProps): React.ReactElement {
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
      testID="forgot-password"
    >
      <View style={styles.form}>
        <Field
          size="lg"
          label={props.labels.email}
          defaultValue={props.email}
          autoFocus
          autoComplete="username"
          inputMode="email"
          onChangeText={props.onEmail}
          onSubmitEditing={props.onSubmit}
          testID="forgot-password-email"
        />

        <AuthButton
          label={props.labels.submit}
          busy={props.busy}
          onPress={props.onSubmit}
          testID="forgot-password-submit"
        />
      </View>
    </AuthCard>
  );
}
