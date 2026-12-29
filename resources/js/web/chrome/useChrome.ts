/**
 * Tell the chrome where the screen is, and name the tab.
 *
 * ⚠️ THE CHROME IS REACT NOW, SO THIS PUBLISHES RATHER THAN PATCHES. Until
 * Phase 3 shipped the shell, the rail and the bar were Blade, drawn once per
 * document, and this hook corrected them after every Inertia visit by
 * toggling `active` on links carrying `data-nav-key`. The shell
 * (`Shell.tsx`) re-renders from props; what it needs from a screen is the
 * screen's path and the keys it belongs to, and it reads them from the store
 * in `here.ts`. The signature is the one every screen already calls.
 *
 * ⚠️ `/system` LIGHTS TWO THINGS AT ONCE, WHICH IS WHY `active` IS A SET. The
 * section is a rail item keyed `system` and, above the page, a tab strip keyed
 * `system-users`, `system-audit` and so on — one key per screen. A visit to
 * `/system/audit` must light the rail's `system` AND the tab's `system-audit`
 * in the same call: a bare string is read as a one-element set, and
 * `null`/`undefined` still fall back to the path-prefix rule in `lights.ts`.
 *
 * ⚠️ A LAYOUT EFFECT, SO THE RAIL IS RIGHT BEFORE THE PAINT. The shell and
 * the screen commit together; publishing from a layout effect re-renders the
 * shell synchronously, before the browser paints, so no frame shows the
 * previous screen's item lit.
 */

import { useLayoutEffect } from 'react';

import { publishHere } from './here';

/**
 * What follows the page's name in the tab, captured once.
 *
 * ⚠️ READ AT LOAD, NOT RECOMPUTED PER VISIT. Blade renders
 * `<title>@yield('title') - {{ config('app.name') }}</title>`, so the suffix is
 * sitting in the document when this module first runs. Recomputing it from a
 * title THIS module wrote is how a suffix accumulates.
 *
 * ⚠️ AND A TITLE WITH NO SEPARATOR HAS NO SUFFIX, which `split(' - ').pop()`
 * could not say: with nothing to split on it hands back the WHOLE title, so a
 * document titled "PiJu" made every later tab read "Trash - PiJu" — right by
 * luck — and one titled "Sign in" made them read "Trash - Sign in". The last
 * separator is the cut, because the page's own name may contain one and the
 * product's cannot.
 */
export function suffixOf(title: string): string {
  const cut = title.lastIndexOf(' - ');

  return cut === -1 ? '' : title.slice(cut + 3);
}

const SUFFIX = typeof document === 'undefined' ? '' : suffixOf(document.title);

/** Put `title` in the tab, and tell the shell where the screen is. */
export function syncChrome(url: string, title: string, active?: string | readonly string[] | null): void {
  if (typeof document !== 'undefined' && title !== '') {
    document.title = SUFFIX === '' ? title : `${title} - ${SUFFIX}`;
  }

  publishHere({
    url: url.split('?')[0] ?? url,
    keys: active === undefined || active === null ? null : typeof active === 'string' ? [active] : [...active],
  });
}

/**
 * Keep the chrome pointing at this screen for as long as it is the screen.
 *
 * ⚠️ THE EFFECT IS KEYED ON THE KEYS' TEXT, NOT ON THE ARRAY. A screen writes
 * `useChrome(url, title, ['system', 'system-users'])` inline, which is a new
 * array on every render; keyed on the array itself the effect would re-run
 * after every keystroke in a search field. The store ignores a repeat anyway,
 * so nothing would break — it would merely be work nobody asked for.
 */
export function useChrome(url: string, title: string, active?: string | readonly string[] | null): void {
  const keys = active === undefined || active === null ? null : typeof active === 'string' ? active : active.join('\u0000');

  useLayoutEffect(() => {
    // ⚠️ AN EMPTY JOIN SPLITS TO ONE BLANK KEY, NOT TO NOTHING. An explicitly
    // empty set — "none of these" — must reach the store as an empty set.
    syncChrome(url, title, keys === null ? null : keys === '' ? [] : keys.split('\u0000'));
  }, [url, title, keys]);
}
