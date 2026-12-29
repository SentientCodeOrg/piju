/**
 * The Live Activity's deep link: a tap on the lock screen or the Dynamic
 * Island opens `FOCUS_URL`, and this routes it to Focus. The Android Live
 * Update's Stop action opens the same URL with `?stop=<runToken>` — the
 * run's own `client_token` (Kotlin's `FocusLive.stopUrl`).
 *
 * ⚠️ `piju://focus` IS A PUBLIC SCHEME. Any app or web page on the phone can
 * fire it, on iOS exactly as on Android, so a bare `?stop=1` would let one
 * settle a reader's run from outside the app. The token is what makes it
 * safe: `stopRun` (`Shell.tsx`, the same write `FocusScreen`'s own Stop
 * button makes) only settles when it matches the run actually STORED — never
 * from the link alone. A plain `piju://focus`, or a stop link naming the
 * wrong (or no) token, opens Focus and settles nothing.
 *
 * Both halves are wired: the URL that launched the app cold
 * (`getInitialURL`, read once, because it keeps answering the same URL for
 * the life of the process, like `setupQuickActions`'s `initial`) and a warm
 * one (the `'url'` event). `when` is Shell's gate, which holds a target until
 * the navigator is ready.
 *
 * The home-screen widget (`../ui/widget/`) rides the same listener: a row opens
 * `piju://task?t=<tenantId>&id=<id>` (ids only, never a title) and the body
 * `piju://home`; a space row `piju://space?t=<tenantId>&id=<spaceId>`. Same
 * public-scheme rule: a task or space link opens only one the store holds
 * (`Shell.tsx`'s `widgetDoors`), and writes nothing.
 *
 * `piju://capture` is Siri's "Add a task to PiJu" (D19,
 * `modules/add-task-intent/`): it carries no text — the intent leaves that in
 * D17's share store — and only opens quick add, draining that store first.
 *
 * An `https://` link is a universal link / App Link: a task or note URL tapped
 * in another app (`/.well-known/apple-app-site-association` names the paths).
 * `openWeb` hands it to `openHref`, which opens what this store holds and sends
 * anything else to the in-app browser.
 */
import { Linking } from 'react-native';

/** `piju` is the app's scheme (`app.json`). */
export const FOCUS_URL = 'piju://focus';

export function isFocusUrl(url: string | null | undefined): boolean {
  return url != null && /^piju:\/\/focus\/?([?#].*)?$/.test(url);
}

/** The `stop` link's token, or null for a plain link (or one with no/empty token) — never itself a decision to stop anything. */
export function focusStopToken(url: string | null | undefined): string | null {
  if (url == null) return null;

  const match = /^piju:\/\/focus\/?\?(?:.*&)?stop=([^&]+)(?:&.*)?$/.exec(url);

  if (!match) return null;

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** `piju://<host>?…`'s query as a map, or null for any other link. */
function linkParams(url: string | null | undefined, host: string): Map<string, string> | null {
  const match = url == null ? null : new RegExp(`^piju://${host}/?\\?(.*)$`).exec(url);

  return match ? new Map(match[1].split('#')[0].split('&').map((pair) => pair.split('=') as [string, string])) : null;
}

/** A widget row's `piju://task?t=<tenantId>&id=<id>[&ct=<clientToken>]`, extra params ignored; null for anything else. */
export function taskLinkOf(url: string | null | undefined): { tenantId: number; id: number; clientToken?: string } | null {
  const params = linkParams(url, 'task');

  if (!params) return null;

  const tenantId = params.get('t') ?? '';
  const id = params.get('id') ?? '';

  if (!/^\d+$/.test(tenantId) || !/^-?\d+$/.test(id)) return null;

  let clientToken: string | undefined;

  try {
    clientToken = params.get('ct') ? decodeURIComponent(params.get('ct')!) : undefined;
  } catch {
    clientToken = undefined;
  }

  return { tenantId: Number(tenantId), id: Number(id), ...(clientToken ? { clientToken } : {}) };
}

/** A Spaces widget row's `piju://space?t=<tenantId>&id=<spaceId>`, extra params ignored; null for anything else. */
export function spaceLinkOf(url: string | null | undefined): { tenantId: number; id: number } | null {
  const params = linkParams(url, 'space');
  const tenantId = params?.get('t') ?? '';
  const id = params?.get('id') ?? '';

  return /^\d+$/.test(tenantId) && /^\d+$/.test(id) ? { tenantId: Number(tenantId), id: Number(id) } : null;
}

export const isHomeUrl = (url: string | null | undefined): boolean => url != null && /^piju:\/\/home\/?([?#].*)?$/.test(url);

export const isCaptureUrl = (url: string | null | undefined): boolean => url != null && /^piju:\/\/capture\/?([?#].*)?$/.test(url);

/** The widgets' three doors, and Siri's quick add, beside Focus's own. */
export interface WidgetDoors {
  openTask(task: { tenantId: number; id: number; clientToken?: string }): void;
  openSpace(space: { tenantId: number; id: number }): void;
  openHome(): void;
  openCapture(): void;
  openWeb(url: string): void;
}

let consumedInitial = false;

export function onFocusLink(
  when: (go: () => void) => void, openFocus: () => void, stopRun?: (token: string) => void, widget?: WidgetDoors,
): () => void {
  const route = (url: string | null): void => {
    const task = widget ? taskLinkOf(url) : null;

    if (task) return widget!.openTask(task);

    const space = widget ? spaceLinkOf(url) : null;

    if (space) return widget!.openSpace(space);
    if (widget && isHomeUrl(url)) return when(widget.openHome);
    if (widget && isCaptureUrl(url)) return widget.openCapture();
    if (widget && url != null && /^https:\/\//i.test(url)) return when(() => widget.openWeb(url));
    if (!isFocusUrl(url)) return;

    const token = focusStopToken(url);

    when(token !== null && stopRun ? () => { stopRun(token); openFocus(); } : openFocus);
  };

  if (!consumedInitial) {
    consumedInitial = true;
    void Linking.getInitialURL().then(route, () => {});
  }

  const sub = Linking.addEventListener('url', ({ url }) => route(url));

  return () => sub.remove();
}
