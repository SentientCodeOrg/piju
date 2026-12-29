/**
 * Focus in the tray — Q3 of `dev-docs/2026-09-24-desktop-post-its.md`, main's side.
 *
 * Main owns the run (the shared core's `focus_run`); Rust owns the clock. Main
 * describes the run to Rust once — {@link sendSchedule}: its token, its two
 * deadlines and the words to say them in, or `null` when no focus run is up —
 * and Rust ticks the tray's countdown and says each phase's end, once, at its
 * deadline (`lib.rs`'s `focus_tick`). A hidden main, throttled or not, stalls
 * neither.
 *
 * ⚠️ SENT ON START, STOP, SETTLE, DB OPEN, WINDOW FOCUS AND EVERY REVISION —
 * `DesktopWork`'s effect — never on a timer. Rust tells main when a deadline
 * passes (`focus:phase-ended`) and main settles the run then, hidden or not.
 *
 * ⚠️ A LATER SEND ALWAYS WINS: each carries a generation Rust compares, so an
 * old profile's send still reading the db cannot land after the sign-out's
 * `null`. Wall-clock based, so a reloaded main still outranks its last life.
 */

import { invoke } from '@tauri-apps/api/core';
import type { Db } from '@piju/core/store/db';
import { readFocusRun } from '@piju/core/store/store';
import { focusLabels } from '@piju/ui/focus-labels';
import { desktopLocale } from '../screens/workLabels';

let generation = 0;

/** Describe this db's focus run to Rust — or `null` (no db, no run, a drawer clock) to clear the tray. */
export async function sendSchedule(db: Db | null): Promise<void> {
  generation = Math.max(Date.now(), generation + 1);
  const mine = generation;
  const run = db ? await readFocusRun(db) : null;
  const words = focusLabels(desktopLocale());
  const schedule = run && run.kind === 'focus'
    ? {
      token: run.clientToken, focusEndsAt: run.focusEndsAt, breakEndsAt: run.breakEndsAt,
      focusWord: words.focusTimerFocusPhase, breakWord: words.focusTimerBreakPhase,
      title: words.focus, focusDone: words.focusTimerDone, breakOver: words.focusTimerBreakOver,
    }
    : null;
  await invoke('focus_schedule', { schedule, generation: mine }).catch(() => undefined);
}
