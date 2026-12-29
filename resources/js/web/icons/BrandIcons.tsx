/**
 * Google and Apple's own marks, inlined as SVG per each company's sign-in
 * branding guidelines: the Google "G" at its official four colours,
 * undistorted; the Apple glyph as a plain silhouette that takes the
 * button's own text colour. Both are decorative — the button's label
 * already carries the provider's name — so both are `aria-hidden` and
 * `focusable="false"`.
 *
 * Deliberately not `App\Support\Mark` (that is PiJu's own mark) and not a
 * new dependency: two inline components, shared by the web guest screens
 * (`resources/js/web/guest/SocialWays.tsx`) and the desktop app's sign-in
 * screen, which already imports across this same boundary — the lang store
 * and the product mark, see `apps/desktop/src/screens/SignIn.tsx`.
 */

import React from 'react';

export function GoogleIcon(): React.ReactElement {
  return (
    <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 18 18">
      <path
        fill="#4285F4"
        d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4818h4.8436c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.874 2.6836-6.6154z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.4673-.8064 5.9564-2.1818l-2.9087-2.2581c-.8064.54-1.8368.8591-3.0477.8591-2.3436 0-4.3282-1.5831-5.036-3.7104H.9573v2.3318C2.4382 15.9832 5.4818 18 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.71c-.18-.54-.2822-1.1168-.2822-1.71s.1023-1.17.2822-1.71V4.9582H.9573C.3477 6.1732 0 7.5477 0 9s.3477 2.8268.9573 4.0418L3.964 10.71z"
      />
      <path
        fill="#EA4335"
        d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.3459l2.5818-2.5818C13.4632.8918 11.4259 0 9 0 5.4818 0 2.4382 2.0168.9573 4.9582L3.964 7.29C4.6718 5.1627 6.6564 3.5795 9 3.5795z"
      />
    </svg>
  );
}

export function AppleIcon(): React.ReactElement {
  return (
    <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.008-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zm3.24-2.96c.836-1.013 1.396-2.428 1.24-3.83-1.201.052-2.649.802-3.512 1.815-.774.9-1.454 2.34-1.271 3.715 1.336.104 2.71-.679 3.543-1.7z"
      />
    </svg>
  );
}
