/**
 * Making an account — the container behind `resources/js/ui/auth/RegisterView`.
 *
 * ⚠️ THIS IS THE ONLY FILE ON THE SCREEN THAT KNOWS ABOUT TRANSPORT — the same
 * split `web/screens/Auth/Login.tsx`'s own docblock states. The form is an
 * ordinary Inertia `useForm` post; the browser's time zone and the social
 * buttons are Tier B leaves handed to the Tier A view as data or nodes.
 *
 * ⚠️ THE ERROR SENTENCE COMES FROM THE `errors` PAGE PROP, NOT FROM
 * `form.errors`, for the identical reason `Login.tsx` reads it that way: a
 * page that arrived as a full load carrying a session bag draws no error at
 * all from a form whose own bag starts empty.
 *
 * ⚠️ `<Link>` TO `/login`, NOT A FULL LOAD. Unlike `Login.tsx` — written when
 * `/register` was still Blade and had to leave with a plain `<a>` — this
 * screen and `/login` are BOTH Inertia responses through the same
 * `inertia-auth` root view by the time this file exists (plan §3.6:
 * "`<Link>` is for guest screen to guest screen"). The social buttons and the
 * copyright line stay real `<a href>` elements for the reasons `Login.tsx`
 * and `web/guest/SocialWays` already give: `@piju/ui`'s `Pressable` has no
 * `href`, and the copyright line points off this host's own document set.
 *
 * ⚠️ THE TIME ZONE HAS NO FIELD ANYWHERE ON THIS SCREEN. Read in an effect and
 * put straight into `useForm`'s own data — see `web/guest/timezone.ts` and
 * `RegisterController`'s own docblock for how the server treats an unverified
 * string from an anonymous browser.
 *
 * ⚠️ AND `useDocumentTitle` IS NOT DECORATION HERE EITHER. There is no
 * `<Head>` anywhere on this host: the root view writes `<title>` once, and
 * Inertia's head manager can only add to it, never replace it.
 */

import { Link, useForm } from '@inertiajs/react';
import React, { useEffect } from 'react';

import { RegisterView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { SocialWays, type SocialWay } from '../../guest/SocialWays';
import { browserTimezone } from '../../guest/timezone';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  action: string;
  fullName: string;
  email: string;
  labels: {
    fullName: string;
    email: string;
    password: string;
    reveal: string;
    hide: string;
    confirmPassword: string;
    submit: string;
    language: string;
  };
  social: { orLabel: string; ways: SocialWay[] };
  loginHref: string;
  alreadyHaveAccount: string;
  signInLabel: string;
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
  errors: Record<string, string>;
}

/**
 * ⚠️ THE WIRE SHAPE IS THE BLADE FORM'S, BYTE FOR BYTE — `full_name`,
 * `password_confirmation`, snake_case throughout — the same reasoning
 * `Login.tsx`'s own `SignInValues` docblock gives for `remember`.
 */
interface RegisterValues {
  full_name: string;
  email: string;
  password: string;
  password_confirmation: string;
  timezone: string;
  [key: string]: string;
}

// `web/guest/CardFoot` draws the enclosing `<p>` and the copyright line
// itself; this styles only the link folded into the sentence above it.
const footLink: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
};

export default function Register(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  const form = useForm<RegisterValues>({
    full_name: props.fullName,
    email: props.email,
    password: '',
    password_confirmation: '',
    timezone: '',
  });

  // ⚠️ READ IN AN EFFECT, PUT STRAIGHT INTO THE FORM'S DATA — see
  // `web/guest/timezone.ts`'s own docblock for why there is no separate
  // script left to race, the way `auth-timezone.js` had to beat one.
  useEffect(() => {
    form.setData('timezone', browserTimezone());
  }, []);

  const submit = (): void => {
    form.post(props.action, { preserveScroll: true });
  };

  const below = (
    <CardFoot
      above={
        <>
          {props.alreadyHaveAccount}{' '}
          <Link href={props.loginHref} style={footLink}>
            {props.signInLabel}
          </Link>
        </>
      }
      foot={props.foot}
    />
  );

  return (
    <RegisterView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      labels={props.labels}
      fullName={props.fullName}
      email={props.email}
      busy={form.processing}
      error={Object.values(props.errors)[0] ?? null}
      notice={props.status}
      onFullName={(next) => form.setData('full_name', next)}
      onEmail={(next) => form.setData('email', next)}
      onPassword={(next) => form.setData('password', next)}
      onPasswordConfirmation={(next) => form.setData('password_confirmation', next)}
      onSubmit={submit}
      social={<SocialWays ways={props.social.ways} orLabel={props.social.orLabel} />}
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
