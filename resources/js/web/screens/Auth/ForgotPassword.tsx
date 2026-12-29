/**
 * Asking for a reset link — the container behind
 * `resources/js/ui/auth/ForgotPasswordView`.
 *
 * ⚠️ ONE FIELD, ONE `useForm` POST — see `web/screens/Auth/Login.tsx`'s own
 * docblock for the container/transport split this repeats.
 *
 * ⚠️ `<Link>` TO `/login`, NOT A FULL LOAD — see `Register.tsx`'s own
 * docblock for why: both screens answer through the same `inertia-auth` root
 * view by the time this file exists (plan §3.6).
 *
 * ⚠️ `notice` CARRIES THE SAME SENTENCE WHETHER OR NOT THE ADDRESS EXISTS.
 * `PasswordResetController::send()`'s own docblock explains why; this file
 * only has to draw whatever `status` the session flashed.
 */

import { Link, useForm } from '@inertiajs/react';
import React from 'react';

import { ForgotPasswordView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  action: string;
  email: string;
  labels: {
    email: string;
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

interface ForgotPasswordValues {
  email: string;
  [key: string]: string;
}

// `web/guest/CardFoot` draws the enclosing `<p>` and the copyright line
// itself; this styles only the link above it.
const footLink: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
};

export default function ForgotPassword(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  const form = useForm<ForgotPasswordValues>({
    email: props.email,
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
    <ForgotPasswordView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      labels={props.labels}
      email={props.email}
      busy={form.processing}
      error={Object.values(props.errors)[0] ?? null}
      notice={props.status}
      onEmail={(next) => form.setData('email', next)}
      onSubmit={submit}
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
