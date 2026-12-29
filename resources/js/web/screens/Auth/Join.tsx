/**
 * An invitation opened by somebody who is not signed in — the container
 * behind `resources/js/ui/auth/JoinView`.
 *
 * ⚠️ THE `.uk-button` BECOMES A REAL `<a href>`, DRAWN HERE, NOT A SHARED
 * COMPONENT. `auth/join.blade.php`'s own control is `<a class="uk-button
 * uk-button-primary" href="{{ route('login') }}">` — a real link to a
 * screen that, in production, is usually on the OTHER host (`/join/{token}`
 * is not one of `config('piju.auth_paths')`; `/login` is). Plan §3.6 refuses
 * a `<Link>` across that split, and `@piju/ui`'s `Pressable` forwards no
 * `href` at all, so `ui/auth/JoinView` cannot draw this itself — it takes the
 * finished anchor as a node, the same shape `AuthCard.below`/`.languages`
 * already take. `signInButton` below is styled to match `SignInView`'s own
 * filled submit bar (`height: 44`, `borderRadius: 10`, the accent pair) so
 * the one page that crosses the split does not look like a different
 * product; following `Login.tsx`'s and `TwoFactorChallenge.tsx`'s own
 * precedent, this is inline rather than a new shared file.
 *
 * ⚠️ FOUR STATES, ONE `body` STRING. `InvitationController::joinProps()`
 * already decided which of "unknown" / "already accepted" / "expired" /
 * "sign in to accept it" applies; this file draws whichever sentence arrived
 * and carries `signIn`/`registerPrompt` only when the invitation is still
 * open — both `null` together in the other three states, which is
 * `auth/join.blade.php`'s own `@elseif` chain.
 *
 * ⚠️ NO FORM AT ALL. This screen only ever navigates away (a full load to
 * `/login` or `/register`); there is nothing here for `useForm` to hold.
 */

import React from 'react';

import { JoinView } from '@piju/ui/components/auth/index';
import { CardFoot } from '../../guest/CardFoot';
import { LanguageWays, type Language } from '../../guest/LanguageWays';
import { useDocumentTitle } from '../../guest/useDocumentTitle';

interface JoinLink {
  label: string;
  href: string;
}

interface RegisterPrompt {
  note: string;
  label: string;
  href: string;
}

interface Props {
  title: string;
  lead: string;
  brand: { name: string; markSrc: string };
  /** Whichever of the four sentences applies, already composed. */
  body: string;
  /** `null` unless the invitation is still open to being taken. */
  signIn: JoinLink | null;
  /** `null` unless `signIn` is also present — the two travel together. */
  registerPrompt: RegisterPrompt | null;
  labels: {
    language: string;
  };
  foot: { notice: string; holder: string; href: string };
  status: string | null;
  langs: Language[];
}

// `web/guest/CardFoot` draws the enclosing `<p>`(s) and the copyright line
// itself; this styles only the register prompt's own link.
const footLink: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
};

// See this file's header — the one real `<a href>` on the page, styled to
// match `SignInView`'s filled submit bar.
const signInButton: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: 44,
  borderRadius: 10,
  background: 'var(--accent)',
  color: 'var(--on-accent)',
  font: '600 15px/1 var(--font-sans)',
  textDecoration: 'none',
};

export default function Join(props: Props): React.ReactElement {
  useDocumentTitle(`${props.title} · ${props.brand.name}`);

  const below = (
    <CardFoot
      above={
        props.registerPrompt === null ? undefined : (
          <>
            {props.registerPrompt.note}{' '}
            <a href={props.registerPrompt.href} style={footLink}>
              {props.registerPrompt.label}
            </a>
          </>
        )
      }
      foot={props.foot}
    />
  );

  return (
    <JoinView
      markSrc={props.brand.markSrc}
      brandName={props.brand.name}
      lead={props.lead}
      body={props.body}
      signIn={
        props.signIn === null ? undefined : (
          <a href={props.signIn.href} style={signInButton}>
            {props.signIn.label}
          </a>
        )
      }
      notice={props.status}
      below={below}
      languages={<LanguageWays languages={props.langs} ariaLabel={props.labels.language} />}
    />
  );
}
