/**
 * "Confirm your email address", above every page for an account that has not
 * yet proven the one it signed up with.
 *
 * ⚠️ THE SAME MARKUP AS `app/partials/confirm-email-banner.blade.php`, CLASS
 * FOR CLASS. Most of the product is still Blade, so this banner is drawn twice
 * in two languages and must not look like two different banners on two pages
 * of one product; both read `.piju-confirm` in `resources/css/app.css`, which
 * is the only place its look is decided.
 *
 * ⚠️ NOT A UIKIT ALERT, WHICH IS WHAT IT WAS. `uk-alert-warning` is the
 * product's colour for something that has gone wrong; nothing has gone wrong
 * here — an errand is outstanding, and the yellow slab said "error" on the
 * first day of a seven-day grace period. The tone escalates instead:
 * `asking` is a note, `counting` is a deadline, `last` is today.
 *
 * ⚠️ NO LONGER DRAWN BESIDE `Banner.tsx` (the workspace-deletion banner).
 * That one is about the active WORKSPACE and stays inside `.app-page` under
 * the bar; this is about the ACCOUNT, so `Shell.tsx` renders it above
 * `.app-shell` as a child of the React root — the full width of the window,
 * over the rail as well as the content column. A page can still carry both,
 * one at each altitude.
 */

import React from 'react';

import { isPlainLeftClick } from '../settings/capture';

import { openConfirmEmail } from './confirmEmailStore';
import type { ChromeConfirmEmailBanner } from './types';

export function ConfirmEmailBanner({ banner }: { banner: ChromeConfirmEmailBanner }): React.ReactElement {
  return (
    <div className={`piju-confirm piju-confirm-${banner.tone}`} id="confirm-email-banner">
      <span className="piju-confirm-mark" aria-hidden="true">
        <i className="fa-regular fa-envelope" />
      </span>

      <span className="piju-confirm-words">
        <strong className="piju-confirm-title">{banner.title}</strong>
        <span className="piju-confirm-detail">{banner.detail}</span>
      </span>

      {/*
       * ⚠️ STILL A REAL `<a href>`, AND THE CLICK IS ONLY BORROWED. The
       * dialog opens over the page the reader is on — that is what this
       * button is for — but a middle click, a modified click and "open in a
       * new tab" must still reach `/verify-email` on the sign-in host, and so
       * must a reader whose JavaScript never ran or whose chunk failed to
       * load. `isPlainLeftClick` is `settings/capture.ts`'s own rule, shared
       * rather than copied: the deleted vanilla settings modal swallowed
       * exactly these clicks, and that file's docblock records it as the
       * defect not to repeat.
       *
       * ⚠️ NO `stopPropagation()` HERE, UNLIKE `capture.ts`. That listener
       * runs in the CAPTURE phase on `document` and has to deny React's own
       * handler underneath it; this IS the React handler, in the bubble
       * phase, and the only thing it takes from anything below is the
       * navigation — which `preventDefault()` already does.
       */}
      <a
        className="piju-confirm-act"
        href={banner.linkHref}
        onClick={(event) => {
          if (banner.dialog === null || !isPlainLeftClick(event)) return;

          event.preventDefault();
          openConfirmEmail();
        }}
      >
        {banner.linkLabel}
      </a>
    </div>
  );
}
