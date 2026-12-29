/**
 * Which editor engine this device runs (collaborative-editing plan §4.2, §6):
 * the `editor` field of `GET /api/v1/live`, `"{engine} {collab}"`, cached in
 * `localStorage` where `editorBox.ts` reads it. Every webview of the app shares
 * that store, so main asks and the note, task and post-it windows read.
 *
 * ⚠️ READ ONCE PER DOCUMENT, WRITTEN BEFORE A WINDOW OPENS. Main calls
 * {@link refreshEditor} just ahead of each window it opens; a window that is
 * already up keeps its engine until it is reopened. Not through `liveConfig()`:
 * core caches that once per process and it answers `null` when Reverb is off.
 * Offline, signed out or an unknown answer: the cache stays, `rich` when empty.
 */
import type { Transport } from '@piju/core/wire/types';
import { CACHE_KEY } from '../../../../resources/js/web/editorBox';

let current: Transport | null = null;

/** The signed-in session's transport, or null on sign-out. */
export function setEditorTransport(next: Transport | null): void {
  current = next;
  if (next !== null) void refreshEditor();
}

/** Ask the server; never throws, never waits longer than a second and a half. */
export async function refreshEditor(): Promise<void> {
  const transport = current;
  if (transport === null) return;
  try {
    const response = await Promise.race([
      transport({ method: 'GET', path: '/api/v1/live', headers: { Accept: 'application/json' } }),
      new Promise<null>(resolve => setTimeout(resolve, 1_500, null)),
    ]);
    const said = (response?.body as { editor?: unknown } | undefined)?.editor;
    if (response?.status === 200 && typeof said === 'string' && /^(rich|prose) (on|off)$/.test(said)) {
      window.localStorage.setItem(CACHE_KEY, said);
    }
  } catch {
    // The cache stands.
  }
}
