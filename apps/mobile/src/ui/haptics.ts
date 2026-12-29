/**
 * The small knock a long press makes.
 *
 * ⚠️ A LONG PRESS WITH NO FEEDBACK IS A CONTROL NOBODY BELIEVES IN. There is no
 * cursor and no hover on a phone, so the only thing that tells somebody a press
 * has been REGISTERED — rather than that they are holding a finger on a row for
 * no reason — is the buzz. Todoist, TickTick and Asana all do it, and the menu
 * appearing a moment later reads as the consequence rather than as a surprise.
 *
 * ⚠️ AND IT IS GUARDED, LIKE THE GLASS. `expo-haptics` is a native module: on a
 * build that does not have it, or on a device with the Taptic engine turned off
 * in Accessibility, the call throws or does nothing — and a menu that failed to
 * open because a buzz failed would be the tail wagging the dog. Every call here
 * is best-effort and silent.
 *
 * ⚠️ IMPORTED LAZILY FOR THE SAME REASON `surface.tsx` REQUIRES GLASS INSIDE A
 * `try`. A native view whose module is missing throws at IMPORT, which takes
 * the app down before anything renders — a static import at the top of a file
 * every list depends on is the widest possible blast radius for the smallest
 * possible feature.
 */

/** `success` is the OS's own "it worked" pattern — a finished task, not a press. */
type Style = 'light' | 'medium' | 'success';

let held: typeof import('expo-haptics') | null | undefined;

function haptics(): typeof import('expo-haptics') | null {
  if (held === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
      held = require('expo-haptics') as typeof import('expo-haptics');
    } catch {
      held = null;
    }
  }

  return held;
}

/**
 * Knock, if this device can.
 *
 * ⚠️ NOT AWAITED BY ANY CALLER, AND IT MUST NOT BE. The buzz is decoration on
 * top of an interaction; a menu that waited for it would open a frame late on
 * every device and never at all on one where the promise hangs.
 */
export function knock(style: Style = 'medium'): void {
  const module = haptics();

  if (!module) {
    return;
  }

  try {
    if (style === 'success') {
      void module.notificationAsync(module.NotificationFeedbackType.Success);

      return;
    }

    void module.impactAsync(
      style === 'light' ? module.ImpactFeedbackStyle.Light : module.ImpactFeedbackStyle.Medium
    );
  } catch {
    // A device with the Taptic engine off is a device that gets no buzz.
  }
}
