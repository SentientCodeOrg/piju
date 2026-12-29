/**
 * The other ways in — Google, Apple, or whatever else is configured — as a
 * Tier B leaf a guest screen renders inside `ui/auth/AuthCard`'s content.
 * Ports `resources/views/auth/partials/social-ways.blade.php`.
 *
 * ⚠️ REAL `<a href>` ELEMENTS, NOT `Pressable`. Pressing one is a GET that
 * writes a nonce into the session and redirects to the provider; the Blade
 * partial's own docblock explains why this is a link rather than a form —
 * that reasoning is unchanged by the port. `@piju/ui`'s `Pressable` has no
 * `href` either way (plan §3.6).
 *
 * ⚠️ LOGOS ARE OFFICIAL MARKS, KEPT OUT OF `App\Support\Mark`. Each provider's
 * own inline SVG lives in `../icons/BrandIcons` (Google's four-colour "G",
 * Apple's silhouette on `currentColor`) — never redrawn from memory, never
 * PiJu's own mark, and `aria-hidden` because `way.label` arrives already
 * composed (`__('auth.social_continue', ['name' => $way->label()])`) and
 * carries the name on its own.
 *
 * ⚠️ RENDERS NOTHING WHEN NO PROVIDER IS CONFIGURED — the Blade partial's
 * `@if ($socialWays !== [])`. A button that opens a consent screen for an
 * empty client id fails at the provider's end and reads as this product
 * being broken; "not configured" is a state a deployment may stay in for
 * ever (`config/social.php`).
 *
 * ⚠️ INLINE STYLES — see `LanguageWays.tsx`'s own note on why there is no
 * `.social-ways`/`.social`/`.social-or` class for this to hook any more.
 *
 * ⚠️ THE TWO RULES EITHER SIDE OF THE WORD ARE ELEMENTS, BECAUSE THEY HAVE TO
 * BE. `.social-or` drew them as `::before`/`::after` pseudo-elements, which an
 * inline `style` object cannot express at all — port the declarations and the
 * word ends up flush left with a stray 10px gap after it and nothing saying
 * the form and these buttons are alternatives, which is precisely what the
 * Blade partial's own docblock refused. The tests render with `ways: []`, so
 * this component returns null in them and nothing caught it; it is visible on
 * `/login` and `/register` the moment any provider is configured in
 * `config/social.php`.
 *
 * ⚠️ AND NEITHER HALF CARRIES A MARGIN ANY MORE. `.social-or` had
 * `margin: 18px 0 0` and `.social-ways` `margin-top: 12px`, both against block
 * siblings. This component returns a fragment into `SignInView`/`RegisterView`'s
 * form column, so ITS TWO CHILDREN ARE FLEX ITEMS of a column that already
 * draws `gap: 16` — a margin here stacks on top of that gap (34px above the
 * word, 28px below it) rather than replacing it. The spacing is the column's
 * to decide; this only has to not add a second one.
 *
 * ⚠️ THIS COMPONENT NEVER REWRITES AN `href`, AND `Register.tsx` IS WHY THAT
 * IS SAFE TO SHARE. `Login.tsx` rewrites `way.href` with `?remember=1` before
 * handing `ways` down here, when "keep me signed in" is ticked;
 * `Register.tsx` renders this same component with `props.social.ways`
 * untouched, because that screen draws no such checkbox. That is not an
 * inconsistency to close by adding one — "Continue with Google" on
 * `/register` arms no recaller, while the password form three fields above it
 * does, unconditionally, because that form takes a password the person just
 * chose on this product's own front door. A social or passkey door arms a
 * recaller only when a checkbox said so; the register screen has none, on
 * purpose.
 */

import React from 'react';

import { AppleIcon, GoogleIcon } from '../icons/BrandIcons';

const ICONS: Record<string, () => React.ReactElement> = { google: GoogleIcon, apple: AppleIcon };

export interface SocialWay {
  slug: string;
  label: string;
  href: string;
}

export interface SocialWaysProps {
  ways: SocialWay[];
  /** `__('auth.social_or')` — the rule between the form and these buttons. */
  orLabel: string;
}

const orStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  margin: 0,
  font: '400 12px/1 var(--font-sans)',
  color: 'var(--faint)',
  textTransform: 'uppercase',
  letterSpacing: '.06em',
};

const ruleStyle: React.CSSProperties = {
  flex: 1,
  height: 1,
  background: 'var(--line)',
};

const listStyle: React.CSSProperties = {
  display: 'grid',
  gap: 8,
};

const linkStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  height: 44,
  border: '1px solid var(--line)',
  borderRadius: 10,
  background: 'var(--surface)',
  color: 'var(--ink)',
  font: '600 15px/1 var(--font-sans)',
  textDecoration: 'none',
};

export function SocialWays(props: SocialWaysProps): React.ReactElement | null {
  if (props.ways.length === 0) return null;

  return (
    <>
      <p style={orStyle}>
        <span aria-hidden="true" style={ruleStyle} />
        {props.orLabel}
        <span aria-hidden="true" style={ruleStyle} />
      </p>

      <div style={listStyle}>
        {props.ways.map((way) => {
          const Icon = ICONS[way.slug];

          return (
            <a key={way.slug} id={`social-${way.slug}`} href={way.href} style={linkStyle}>
              {Icon ? <Icon /> : null}
              {way.label}
            </a>
          );
        })}
      </div>
    </>
  );
}
