/**
 * The copyright line under every card on the sign-in host, and — when a
 * screen has one — the sentence drawn above it. All eight containers under
 * `web/screens/Auth/` built this by hand until 2026-09-06: the identical
 * `footLine`/`footLink` style objects and the identical pair of `<p>`s.
 *
 * ⚠️ `above` IS A NODE, NEVER A STRING, BECAUSE THE LINE ABOVE THE COPYRIGHT
 * IS NEVER JUST TEXT. It is a list of full-load links joined by `' · '`
 * (`Login`), a single `<Link>` (`ForgotPassword`/`ResetPassword`), a sentence
 * with one link folded in (`Register`/`Join`), or a screen's own note
 * (`AppConfirm`) — the container keeps building whichever of those it needs
 * and hands the finished node here; this file only wraps it in the shared
 * `<p>` and decides the gap.
 *
 * ⚠️ THE GAP IS `above`'S PRESENCE, NOT A SEPARATE PROP. `TwoFactorChallenge`
 * and `AppDeclined` draw no line above the copyright at all — one `<p>`,
 * `marginTop: 0` — while every other screen draws one and takes `marginTop:
 * 6`. `Join` decides this the same way at its own call site: `above` is
 * `undefined` exactly when `registerPrompt` is `null`, so the gap follows
 * from what is actually rendered rather than a boolean a caller could get out
 * of sync with it — the same principle `RendersGuestScreen`'s own docblock
 * gives for `href === null` on the language switch.
 *
 * ⚠️ INLINE STYLES, NOT A CSS CLASS — see `LanguageWays`'s own note.
 * `inertia-auth.blade.php`'s inline `<style>` is reset and body-centring
 * only, so there is no `.foot` rule left near the guest document for these to
 * hook.
 */

import React from 'react';

export interface CardFootProps {
  /** The line drawn above the copyright — omitted on the two screens with nothing else to say. */
  above?: React.ReactNode;
  foot: { notice: string; holder: string; href: string };
}

const footLine: React.CSSProperties = {
  margin: 0,
  textAlign: 'center',
  font: '400 12px/1.5 var(--font-sans)',
  color: 'var(--faint)',
};

const footLink: React.CSSProperties = {
  color: 'var(--accent-deep)',
  textDecoration: 'none',
};

export function CardFoot(props: CardFootProps): React.ReactElement {
  return (
    <>
      {props.above !== undefined && <p style={footLine}>{props.above}</p>}

      <p style={{ ...footLine, marginTop: props.above !== undefined ? 6 : 0 }}>
        {props.foot.notice}{' '}
        <a href={props.foot.href} rel="noopener" style={footLink}>
          {props.foot.holder}
        </a>
      </p>
    </>
  );
}
