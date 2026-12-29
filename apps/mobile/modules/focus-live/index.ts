/**
 * Android's Focus Live Update: an ongoing notification whose countdown the
 * system draws, promoted to a status-bar chip on Android 16+ (see the Kotlin
 * docblock in `android/.../FocusLiveModule.kt`). The iOS counterpart is the
 * Live Activity in `src/live/FocusActivity.tsx`.
 *
 * ⚠️ A NO-OP OFF ANDROID, AND ON AN ANDROID BINARY BUILT BEFORE THIS MODULE:
 * the JS reaches a dev client on a shared Metro before its Kotlin does, so the
 * module is looked up, never assumed.
 */
import { Platform } from 'react-native';

export interface FocusLiveUpdateProps {
  title: string;
  focusWord: string;
  breakWord: string;
  /** Epoch ms — kept for parity with the iOS props; the chronometer needs only the ends. */
  start: number;
  focusEnds: number;
  breakEnds: number;
  stopLabel: string;
  /**
   * The run's own `client_token`, built into the Stop action's
   * `piju://focus?stop=<runToken>` link (Kotlin's `FocusLive.stopUrl`).
   * `piju://focus` is a public scheme any app or page can fire, so
   * `stopRun` (`Shell.tsx`) only settles the run whose STORED token matches.
   */
  runToken: string;
}

interface Native {
  show(
    title: string, focusWord: string, breakWord: string, focusEnds: number, breakEnds: number, stopLabel: string, runToken: string,
  ): void;
  end(): void;
}

/** Read at each call, as `focus-notify.ts` reads `ExpoWidgets`: `globalThis.expo.modules` is where Expo installs a native module, and a missing one is simply absent. */
function native(): Native | null {
  if (Platform.OS !== 'android') return null;

  return (globalThis as { expo?: { modules?: { PijuFocusLive?: Native } } }).expo?.modules?.PijuFocusLive ?? null;
}

/** Whether this binary has the native module — false on iOS/web, and on an Android build made before it shipped. */
export function isFocusLiveAvailable(): boolean {
  return native() !== null;
}

/** Posts (or replaces) the notification for the phase the run is in now; past the break's end it ends it. */
export function showFocusLiveUpdate(p: FocusLiveUpdateProps): void {
  try {
    native()?.show(p.title, p.focusWord, p.breakWord, p.focusEnds, p.breakEnds, p.stopLabel, p.runToken);
  } catch {
    // A worse shade, never a failed run — as the iOS activity's own swallow.
  }
}

export function endFocusLiveUpdate(): void {
  try {
    native()?.end();
  } catch {
    // As above.
  }
}
