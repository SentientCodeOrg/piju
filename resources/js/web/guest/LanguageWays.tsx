/**
 * The language switch every screen on the sign-in host draws in its footer,
 * as a Tier B leaf handed to `ui/auth/AuthCard`'s `languages` slot.
 *
 * ⚠️ REAL `<a href>` ELEMENTS, NEVER A `<Link>`. Plan §3.8: an Inertia visit
 * swaps the screen inside a document rendered once, so a client-side
 * navigation here would leave `<html lang>` naming the language the reader
 * is leaving while the page changed into the new one. Each link is a full
 * load. The root view is the only thing that writes `<html lang>`.
 *
 * ⚠️ TIER B, BECAUSE OF THAT. `@piju/ui`'s `Pressable` has no `href`, and
 * react-native-web forwards none of `href`/`rel`/`hreflang` at all (plan
 * §3.6) — a fact about the primitives, not a preference — so this cannot be
 * drawn as a Tier A component and handed down as one; it is drawn here, once,
 * and handed to `AuthCard` as a finished node.
 *
 * ⚠️ THE CURRENT LOCALE IS A `<span aria-current="true">`, NOT A LINK TO THE
 * PAGE YOU ARE ON. `aria-current` alone would still leave a control that
 * answers a press with a redirect to itself; a span says it is where you
 * are.
 *
 * ⚠️ AND IT IS `href === null` THAT SAYS SO, NOT `current`. The server decides
 * which language has an address — `RendersGuestScreen` builds `href` for the
 * others and `null` for this one — because a prop that exists is a prop that
 * travels: an `href` built here and merely not rendered would still put
 * `?lang=en` in every page's props blob, offering a switch to the page you are
 * already on. `current` stays on the wire — it is what the server's own tests
 * assert the locale with — but the branch below reads the address, so the two
 * cannot disagree about which one is a link.
 *
 * ⚠️ EVERY WORD HERE IS A PROP. `ariaLabel` and each language's `name` are
 * built server-side with `__()`/`App\Support\Locales::name()` by
 * `App\Http\Controllers\Concerns\RendersGuestScreen` — nothing in this file
 * calls a translator, because there is a `js`-group rule against it on these
 * screens (see the common Phase 7 brief's lang rule) and Tier B has no
 * translator loaded on this host anyway.
 *
 * ⚠️ INLINE STYLES, NOT A CSS CLASS. `inertia-auth.blade.php`'s own inline
 * `<style>` is deliberately short (reset and body centring only, per plan
 * §3.4) — there is no `.langs` rule anywhere near the guest document for
 * this to hook, so the look travels with the component, using `var(--…)`
 * strings the same way `GuestAppearance` does.
 */

import React from 'react';

export interface Language {
  code: string;
  name: string;
  current: boolean;
  /** `null` for the language being read — see the note above. */
  href: string | null;
}

export interface LanguageWaysProps {
  languages: Language[];
  ariaLabel: string;
}

// ⚠️ NO `marginTop` HERE. `.langs` carried `margin: 14px 0 0`, and so does
// `AuthCard`'s `languages` slot, which is where this node is handed. Margins
// do not collapse through a flex container, so drawing it in both places put
// the row 28px below the card instead of 14.
const navStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexWrap: 'wrap',
  gap: '4px 12px',
  font: '400 12px/1.5 var(--font-sans)',
};

const linkStyle: React.CSSProperties = {
  color: 'var(--faint)',
  textDecoration: 'none',
};

const currentStyle: React.CSSProperties = {
  color: 'var(--ink)',
  fontWeight: 600,
};

/**
 * `null` when there is nothing to switch between.
 */
export function LanguageWays(props: LanguageWaysProps): React.ReactElement | null {
  if (props.languages.length < 2) return null;

  return (
    <nav aria-label={props.ariaLabel} style={navStyle}>
      {props.languages.map((language) =>
        language.href === null ? (
          <span key={language.code} aria-current="true" style={currentStyle}>
            {language.name}
          </span>
        ) : (
          <a
            key={language.code}
            href={language.href}
            hrefLang={language.code.replace('_', '-')}
            rel="nofollow"
            style={linkStyle}
          >
            {language.name}
          </a>
        )
      )}
    </nav>
  );
}
