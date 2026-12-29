/**
 * Confirming the address a signup typed — the container behind
 * `resources/js/ui/auth/VerifyEmailView`.
 *
 * ⚠️ ONE `useForm`, NO FIELD AT ALL — see `AppConfirm.tsx`'s own docblock for
 * the identical shape: `EmailConfirmationController::resend()` reads nothing
 * off the request but who is signed in, so the only thing this form ever
 * posts is itself.
 *
 * ⚠️ THE ERROR SENTENCE COMES FROM THE `errors` PAGE PROP, NOT FROM
 * `form.errors` — see `Login.tsx`'s own docblock for the identical reason: a
 * page reached by opening a mail link is a full load carrying whatever the
 * session's error bag holds, and `useForm`'s own bag starts empty until a
 * post of ITS OWN fails.
 *
 * ⚠️ `changeAddress` IS A REAL `<a href>`; `back` IS A `<Link>`. The first
 * crosses to the application host (`/account/profile` is not on this host's
 * own path list); the second names `/login`, which answers with an Inertia
 * response of its own right here — the same split `ForgotPassword.tsx`'s own
 * "back to sign in" line already draws, and for the same reason (plan §3.6:
 * "`<Link>` is for guest screen to guest screen").
 */

import { Link, useForm } from '@inertiajs/react';
import React from 'react';

import { VerifyEmailView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface Props {
  title: string;
  lead: string;
  /** `auth.verify_sent_to` or `auth.verify_wall_body`, already composed with `:email`/`:days`. */
  body: string;
  brand: { name: string; markSrc: string };
  /** `Auth::user()->email`, or `null` for a guest holding a failed link. */
  email: string | null;
  past: boolean;
  daysLeft: number | null;
  /** False for a guest — `resend()` is `auth`-only and there is no account to resend anything to. */
  canResend: boolean;
  action: string;
  labels: {
    resend: string;
    change: string;
    back: string;
    language: string;
  };
  changeHref: string;
  backHref: string;
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
  errors: Record<string, string>;
}

const linkStyle: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
  font: '600 12px/1 var(--font-sans)',
};

export default function VerifyEmail(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  const form = useForm({});

  const resend = (): void => {
    form.post(props.action, { preserveScroll: true });
  };

  return (
    <VerifyEmailView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      body={props.body}
      labels={{ resend: props.labels.resend }}
      busy={form.processing}
      showResend={props.canResend}
      error={Object.values(props.errors)[0] ?? null}
      notice={props.status}
      onResend={resend}
      changeAddress={
        <a href={props.changeHref} style={linkStyle}>
          {props.labels.change}
        </a>
      }
      back={
        <Link href={props.backHref} style={linkStyle}>
          {props.labels.back}
        </Link>
      }
      below={<CardFoot foot={props.foot} />}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
