/**
 * The sign-in host's own Tier A vocabulary, built once in Phase 7 step 0 so
 * the eight screens later batches port do not each invent a card, a
 * password field or a checkbox row. Import from here, not from an individual
 * file — see `resources/js/ui/settings/index.ts` for the same rule stated of
 * the settings dialog's own vocabulary.
 *
 * ⚠️ `import` THEN `export {}`, NEVER `export … from` — copied from that same
 * file's docblock, and the reason does not change: `EveryViteEntryExists
 * Test::test_every_module_is_reached_by_some_entry` walks the module graph
 * with an edge regex anchored on `^import`, and a bare `export { X } from
 * './X'` line does not match it, so `X.tsx` would read as unreached from any
 * entry until some other file happened to import it directly.
 *
 * `ui/system/Field`, which `PasswordField`'s own docblock explains it is
 * deliberately NOT built on, stays exported from `ui/system/index.ts` — it
 * gained `autoFocus` for this phase but did not move.
 */

import { AuthButton, type AuthButtonProps } from './AuthButton';
import { AuthCard, type AuthCardProps } from './AuthCard';
import { PasswordField, type PasswordFieldProps } from './PasswordField';
import { CheckRow, type CheckRowProps } from './CheckRow';
import {
  SignInView,
  type SignInLabels,
  type SignInPasskey,
  type SignInViewProps,
} from './SignInView';
import {
  TwoFactorView,
  type TwoFactorLabels,
  type TwoFactorRecovery,
  type TwoFactorSendCode,
  type TwoFactorViewProps,
} from './TwoFactorView';
import { RegisterView, type RegisterLabels, type RegisterViewProps } from './RegisterView';
import {
  ForgotPasswordView,
  type ForgotPasswordLabels,
  type ForgotPasswordViewProps,
} from './ForgotPasswordView';
import {
  ResetPasswordView,
  type ResetPasswordLabels,
  type ResetPasswordViewProps,
} from './ResetPasswordView';
import { AppConfirmView, type AppConfirmLabels, type AppConfirmViewProps } from './AppConfirmView';
import { AppDeclinedView, type AppDeclinedViewProps } from './AppDeclinedView';
import { JoinView, type JoinViewProps } from './JoinView';
import {
  VerifyEmailView,
  type VerifyEmailLabels,
  type VerifyEmailViewProps,
} from './VerifyEmailView';

export { AuthButton };
export type { AuthButtonProps };

export { AuthCard };
export type { AuthCardProps };

export { PasswordField };
export type { PasswordFieldProps };

export { CheckRow };
export type { CheckRowProps };

export { SignInView };
export type { SignInLabels, SignInPasskey, SignInViewProps };

export { TwoFactorView };
export type { TwoFactorLabels, TwoFactorRecovery, TwoFactorSendCode, TwoFactorViewProps };

export { RegisterView };
export type { RegisterLabels, RegisterViewProps };

export { ForgotPasswordView };
export type { ForgotPasswordLabels, ForgotPasswordViewProps };

export { ResetPasswordView };
export type { ResetPasswordLabels, ResetPasswordViewProps };

export { AppConfirmView };
export type { AppConfirmLabels, AppConfirmViewProps };

export { AppDeclinedView };
export type { AppDeclinedViewProps };

export { JoinView };
export type { JoinViewProps };

export { VerifyEmailView };
export type { VerifyEmailLabels, VerifyEmailViewProps };
