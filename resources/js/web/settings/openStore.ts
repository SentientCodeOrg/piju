/**
 * Where the settings dialog is open, if it is — the store itself, no React.
 *
 * ⚠️ MODULE STATE, THE SAME SHAPE `../chrome/here.ts` USES, AND FOR THE SAME
 * REASON — plan §3.1: `capture.ts` claims a link's click in the CAPTURE
 * phase, from a plain `document` listener that exists on every page whether
 * or not any React tree has mounted yet, and it writes here. A phone's
 * `MoreSheet` holds its own open state a document listener cannot reach into,
 * so both the host and the sheet read this one store instead of either owning
 * it — `subscribeSettingsOpen()` is for exactly that non-React caller and for
 * `MoreSheet`'s own subscription.
 *
 * ⚠️ ONE WRITER PER MOMENT, LIKE `here.ts`'s SCREEN. `capture.ts` opens it,
 * the host's own close (ESC, backdrop, the close button, "open in page")
 * closes it; nothing else touches it.
 *
 * ⚠️ SPLIT OUT OF `open.ts` SO THE ISLAND ENTRY NEVER IMPORTS REACT.
 * `resources/js/pages/settings-dialog.tsx` must ship no React until the
 * reader's first settings click (dev-docs/2026-09-05-react-settings-dialog.md
 * §7's cost line), so it and `capture.ts` import this file, never `open.ts` —
 * `open.ts` still imports `react` at its own top level for `useSettingsOpen`,
 * and an ES module's top-level imports run the moment anything imports it, no
 * matter which of its exports is actually reached for. `open.ts` re-exports
 * everything here for the callers that already import it (`Dialog.tsx`,
 * `Host.tsx`, the tab views, `chrome/`) — every existing caller keeps working
 * unchanged.
 */

export interface SettingsOpen {
  /** The tab key to show, or `null` when the dialog is closed. */
  tab: string | null;
  /** The block inside that tab to tone — plan §8's kept highlight. */
  anchor?: string;
}

const CLOSED: SettingsOpen = { tab: null };

let open: SettingsOpen = CLOSED;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** Open the dialog on `tab`, optionally toning one block inside it. */
export function openSettings(tab: string, anchor?: string): void {
  open = anchor === undefined ? { tab } : { tab, anchor };
  notify();
}

/** Close the dialog. A repeat close (already closed) notifies nobody. */
export function closeSettings(): void {
  if (open.tab === null) return;

  open = CLOSED;
  notify();
}

export function readSettingsOpen(): SettingsOpen {
  return open;
}

/** For a non-React caller — `capture.ts`, a phone's `MoreSheet`. */
export function subscribeSettingsOpen(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to closed, with nobody notified of anything they missed. */
export function forgetSettingsOpen(): void {
  open = CLOSED;
}
