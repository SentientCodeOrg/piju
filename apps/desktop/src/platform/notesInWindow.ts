/**
 * Settings → Desktop → General → "Open notes in a new window": per device,
 * local, off by default — `appIcon.ts`'s rule. On, a note picked from a list
 * opens in its own window (`chrome/noteWindows.ts`), not main's Notes pane.
 */
const IN_WINDOW = 'desktop.notesInWindow';

export function notesInWindow(): boolean {
  try { return localStorage.getItem(IN_WINDOW) === '1'; } catch { return false; }
}

export function setNotesInWindow(on: boolean): void {
  try { if (on) localStorage.setItem(IN_WINDOW, '1'); else localStorage.removeItem(IN_WINDOW); } catch { /* this launch keeps the default */ }
}
