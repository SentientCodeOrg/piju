/**
 * The "N sub-tasks still open" toast (dev-docs/2026-09-26-subtask-tick-and-
 * open-children-toast.md) — one call from each single-completion host (a
 * row's tick, the row menu's Done, the drawer's Complete). Never from a bulk
 * act: `Mine.tsx`'s `runBulk` dispatches one `task.complete` per row through
 * the ordinary `onCommand`, unwrapped, so it never reaches this helper.
 *
 * `app.js.open_subtasks_note`/`complete_open_subtasks` are in
 * `generated/task-detail`, not yet wrapped by `task-detail-labels.ts` — read
 * here the same way `task-row-labels.ts` reads its own generated bundle,
 * rather than widening a `packages/ui` file for two keys.
 */
import { taskDetailStrings } from '@piju/ui/generated/task-detail';
import { choice } from '@piju/ui/mine-labels';
import type { Card } from '@piju/core/view/cards';
import type { DesktopCommand } from '../actions/commands';
import { dismissFlash, flash } from '../chrome/FlashHost';

function t(locale: string, key: string): string {
  return taskDetailStrings[locale]?.[key] ?? taskDetailStrings.en[key] ?? key;
}

/**
 * Fires only when the just-completed `card` had `openSubtasks > 0` and the
 * local read still finds open, editable children — a filter that hides one
 * on screen never hides it here, since `openChildren` ({@link
 * RowPort.openChildren}, or `RowMenus.openChildren` for a host with no
 * `rowPort` of its own) is unfiltered. Never on a reopen: callers only reach
 * this from their own "about to complete" branch.
 */
export function offerCompleteOpenSubtasks(
  card: Card,
  openChildren: ((card: Card) => Promise<number[]>) | undefined,
  onCommand: (command: DesktopCommand) => void | Promise<boolean>,
  locale: string
): void {
  if (card.openSubtasks <= 0 || !openChildren) return;
  void openChildren(card).then((ids) => {
    if (ids.length === 0) return;
    let done = false;
    const id = flash(choice(t(locale, 'open_subtasks_note'), ids.length), 'primary', undefined, {
      label: t(locale, 'complete_open_subtasks'),
      onPress: () => {
        if (done) return; // once-guard: a second press before the flash clears must not repeat the writes
        done = true;
        dismissFlash(id);
        void (async () => { for (const childId of ids) await onCommand({ type: 'task.complete', tenantId: card.tenantId, taskId: childId }); })();
      },
    });
  });
}

/**
 * A tick: `task.complete` (or `task.reopen` on a done card) through `onCommand`, then the sub-tasks toast on a completion
 * that was admitted. One copy for Home's rows, its pins and both top-priority ticks (dev-docs/2026-10-19-home-week-and-day-
 * focus.md). `onCommand` answers `false` for a refusal and anything else for a write that went; the card is the one read
 * BEFORE the write, so `done` says which way this tick goes.
 */
export async function completeOrReopen(
  card: Card,
  onCommand: (command: DesktopCommand) => void | Promise<boolean>,
  openChildren: ((card: Card) => Promise<number[]>) | undefined,
  locale: string
): Promise<void> {
  const completing = !card.done;
  const ok = await Promise.resolve(onCommand({ type: completing ? 'task.complete' : 'task.reopen', tenantId: card.tenantId, taskId: card.id }));
  if (ok !== false && completing) offerCompleteOpenSubtasks(card, openChildren, onCommand, locale);
}
