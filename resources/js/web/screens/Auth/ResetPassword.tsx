/**
 * Setting a new password from a link — the container behind
 * `resources/js/ui/auth/ResetPasswordView`.
 *
 * ⚠️ THE TOKEN RIDES IN `useForm`'S OWN DATA, NEVER ON SCREEN. The Blade form
 * carried it as `<input type="hidden" name="token">`; this container reads
 * the `token` prop `PasswordResetController::edit()` builds and seeds the
 * form with it once, exactly the way a hidden field would have.
 *
 * ⚠️ `<Link>` TO `/login`, NOT A FULL LOAD — see `Register.tsx`'s own
 * docblock for why: both screens answer through the same `inertia-auth` root
 * view by the time this file exists (plan §3.6).
 *
 * ⚠️ THE TOKEN IS STILL NOT CHECKED HERE EITHER. This screen renders for any
 * token the URL names, valid or not — `PasswordResetController::edit()`'s own
 * docblock explains why, and `test_the_form_renders_without_checking_the_
 * token` pins it from the PHP side.
 */

import { Link, useForm } from '@inertiajs/react';
import React from 'react';

import { ResetPasswordView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  action: string;
  token: string;
  email: string;
  labels: {
    email: string;
    password: string;
    reveal: string;
    hide: string;
    confirmPassword: string;
    submit: string;
    language: string;
  };
  loginHref: string;
  backToSignInLabel: string;
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
  errors: Record<string, string>;
}

interface ResetPasswordValues {
  token: string;
  email: string;
  password: string;
  password_confirmation: string;
  [key: string]: string;
}

// `web/guest/CardFoot` draws the enclosing `<p>` and the copyright line
// itself; this styles only the link above it.
const footLink: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
};

export default function ResetPassword(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  const form = useForm<ResetPasswordValues>({
    token: props.token,
    email: props.email,
    password: '',
    password_confirmation: '',
  });

  const submit = (): void => {
    form.post(props.action, { preserveScroll: true });
  };

  const below = (
    <CardFoot
      above={
        <Link href={props.loginHref} style={footLink}>
          {props.backToSignInLabel}
        </Link>
      }
      foot={props.foot}
    />
  );

  return (
    <ResetPasswordView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      labels={props.labels}
      email={props.email}
      busy={form.processing}
      error={Object.values(props.errors)[0] ?? null}
      notice={props.status}
      onEmail={(next) => form.setData('email', next)}
      onPassword={(next) => form.setData('password', next)}
      onPasswordConfirmation={(next) => form.setData('password_confirmation', next)}
      onSubmit={submit}
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
