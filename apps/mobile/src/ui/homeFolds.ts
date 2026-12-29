/**
 * Which Home cards this reader has folded shut, held for as long as the app
 * process lives.
 *
 * ⚠️ THE WEB READS ITS ANSWER SYNCHRONOUSLY AND THIS CANNOT.
 * `resources/js/web/screens/App/Home.tsx:258` calls `readFolded()` inside its
 * `useState` initialiser, so the very first frame the browser paints already
 * has the shut cards shut. SQLite has no synchronous read behind `Db`, so the
 * phone asked through `useView` — which answers `null` on the first render —
 * and every folded card flashed open and then collapsed. It did it again on
 * every navigation back to Home, because the screen kept the answer in its own
 * component state.
 *
 * So the answer is kept HERE, beside the screen rather than inside it: the
 * first mount of a process still waits for SQLite (there is no way around
 * that), and no mount after it does.
 *
 * ⚠️ NOT A CACHE OF THE DATABASE, THE OTHER WAY ROUND. Nothing else writes
 * `home_folds`, and a fold is not synced, so this and the table cannot
 * disagree except for the microseconds between a tap and its commit — which
 * is exactly the gap {@link writeHomeFold} closes by writing both.
 */

import type { Db } from '@piju/core/store/db';
import { rememberHomeFold, storedHomeFolds, readMark, writeMark } from '@piju/core/store/store';

let held: Record<string, boolean> | null = null;

/** What this process already knows, or `null` before its first read has landed. */
export function heldHomeFolds(): Record<string, boolean> | null {
  return held;
}

export async function readHomeFolds(db: Db): Promise<Record<string, boolean>> {
  const rows = await storedHomeFolds(db);

  // ⚠️ THE FIRST READ WINS, AND A LATER ONE IS NOT A REFRESH. Nothing but this
  // process writes `home_folds`, so a second read can only be older than what
  // is already held — and `useView` re-runs on every `app.revision`, one of
  // which can land just after a tap and put the chevron back.
  held = held ?? rows;

  return held;
}

/** The tap: this process's answer changes at once, the row follows. */
export function writeHomeFold(db: Db, name: string, open: boolean): Promise<void> {
  held = { ...(held ?? {}), [name]: open };

  return rememberHomeFold(db, name, open);
}

/** Tests are many mounts in one process; this is the process boundary they lack. */
export function forgetHomeFolds(): void {
  held = null;
  latestTab = null;
}

// ── "Latest tasks"' own tab (Assigned to you / Added by you) ─────────────

/**
 * `AssignedCardBody`'s own tab, remembered the same way the web keeps it
 * (`web/app/home/tabs.ts`'s `app.home.boards.assigned`) — a mark, not a fold,
 * because it is not open/shut, it is which of two lists shows.
 */
const LATEST_TAB_MARK = 'home_latest_tab';

export type HomeLatestTab = 'assigned' | 'added';

function isHomeLatestTab(value: string | null): value is HomeLatestTab {
  return value === 'assigned' || value === 'added';
}

let latestTab: HomeLatestTab | null = null;

/** What this process already knows, or `null` before its first read has landed — {@link heldHomeFolds}'s own reason. */
export function heldHomeLatestTab(): HomeLatestTab | null {
  return latestTab;
}

/** The reader's last-chosen tab, or `null` for "never chosen" — the caller decides the default then. */
export async function readHomeLatestTab(db: Db): Promise<HomeLatestTab | null> {
  const stored = await readMark(db, LATEST_TAB_MARK);

  // First read wins, {@link readHomeFolds}'s own rule: nothing else writes this mark.
  if (latestTab === null) {
    latestTab = isHomeLatestTab(stored) ? stored : null;
  }

  return latestTab;
}

/** The tap: this process's answer changes at once, the mark follows. */
export function writeHomeLatestTab(db: Db, choice: HomeLatestTab): Promise<void> {
  latestTab = choice;

  return writeMark(db, LATEST_TAB_MARK, choice);
}
