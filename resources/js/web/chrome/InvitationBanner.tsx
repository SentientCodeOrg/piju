/**
 * "Acme invited you to join as a member." — one strip per invitation waiting
 * for this reader, with Join, Decline and a dismiss.
 *
 * ⚠️ EVERY SENTENCE ARRIVES FINISHED in `chrome.invitations`
 * (`App\Services\Chrome::invitations()`): this strip draws on every page and
 * the `js` lang group is not its to read. The server lists only to a PROVEN
 * address, so nothing here re-checks who may see what.
 *
 * ⚠️ DISMISS HIDES ONE INVITATION ON THIS DEVICE AND NOTHING ELSE. It is not a
 * decline — the invitation stays pending for the admin and still lists on
 * `/workspace/new`. Every localStorage access is guarded, the way
 * `TimezoneBanner` guards its own: a browser that refuses it just asks again.
 *
 * ⚠️ `piju-timezone`'S CLASSES, NOT A THIRD STYLE. Same full-bleed strip, same
 * mark/words/two-buttons shape; `#invitation-banner` is named beside
 * `#timezone-banner` in `app.css` and in `AppBar.tsx`'s `bands()` so a work
 * surface still gets exactly the height left under the strips.
 */

import { router } from '@inertiajs/react';
import React, { useState } from 'react';

import { flash } from '../seams';
import { saved } from '../write';

import type { ChromeInvitations } from './types';

const DISMISSED_PREFIX = 'piju.invitation.dismissed.';

function wasDismissed(id: number): boolean {
  try {
    return localStorage.getItem(DISMISSED_PREFIX + id) !== null;
  } catch {
    return false;
  }
}

function remember(id: number): void {
  try {
    localStorage.setItem(DISMISSED_PREFIX + id, String(Date.now()));
  } catch {
    // No persistence: the strip comes back on the next page, which is the cost.
  }
}

export function InvitationBanner({ invitations }: { invitations: ChromeInvitations }): React.ReactElement | null {
  const [hidden, setHidden] = useState<number[]>([]);
  const [busy, setBusy] = useState<number | null>(null);

  const shown = invitations.items.filter((item) => !hidden.includes(item.id) && !wasDismissed(item.id));

  if (shown.length === 0) return null;

  async function act(id: number, url: string, joined: boolean): Promise<void> {
    setBusy(id);

    const result = await saved(url, {});

    setBusy(null);

    if (result.kind === 'refused') {
      if (result.error !== null) flash(result.error, 'error');

      // A refusal usually means the row is stale (declined or revoked
      // elsewhere): ask for the chrome again so it disappears.
      router.reload();

      return;
    }

    if (result.message !== null) flash(result.message, 'success');

    // ⚠️ A JOIN FOLLOWS `reload`, as `New.tsx`'s accept does: the rail and every
    // workspace list are different now. A decline only refreshes `chrome`.
    if (joined) {
      router.visit(typeof result.body.reload === 'string' ? result.body.reload : '/');
    } else {
      router.reload();
    }
  }

  function dismiss(id: number): void {
    remember(id);
    setHidden((was) => [...was, id]);
  }

  return (
    <div id="invitation-banner" className="piju-invitations">
      {shown.map((item) => (
        <div key={item.id} className="piju-timezone" role="status" aria-atomic="true" data-invitation={item.id}>
          <span className="piju-timezone-mark" aria-hidden="true">
            <i className="fa-regular fa-envelope" />
          </span>
          <span className="piju-timezone-words">{item.line}</span>
          <span className="piju-timezone-actions">
            <button
              type="button"
              className="piju-timezone-act"
              disabled={busy === item.id}
              onClick={() => void act(item.id, item.acceptUrl, true)}
            >
              {invitations.labels.join}
            </button>
            <button
              type="button"
              className="piju-timezone-dismiss"
              disabled={busy === item.id}
              onClick={() => void act(item.id, item.declineUrl, false)}
            >
              {invitations.labels.decline}
            </button>
            <button
              type="button"
              className="piju-timezone-dismiss"
              aria-label={invitations.labels.dismiss}
              title={invitations.labels.dismiss}
              onClick={() => dismiss(item.id)}
            >
              ×
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}
