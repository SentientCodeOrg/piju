/**
 * "Task completed. — Undo", offered where the tick happened.
 *
 * ⚠️ THIS EXISTS BECAUSE THE REACT ROW GOES AND THE BLADE ONE DOES NOT.
 * `web/completeToggle.ts` strikes a Blade row through and leaves it on the page,
 * so the way back is the tick itself, still there, still ticked. A React card
 * is re-asked from the server the moment the write lands and the row is gone —
 * so the reader who ticked the wrong line of twelve has nothing left to press.
 * That is the same felt cost as a delete, and `web/taskUndo.ts`'s own docblock
 * already argues where the repair belongs: *"the only door is a rail item at
 * the foot of the sidebar… that is the right screen for 'what did I delete last
 * week' and the wrong one for the mistake somebody made two seconds ago."*
 *
 * ⚠️ THE SAME TOAST `web/taskUndo.ts` RAISES, NOT A SECOND KIND OF ONE —
 * same placement (bottom-center), same look (a `.tasks-undo-press`-styled word
 * inside the sentence), and by now the same door. That module DID build a real
 * `<button class="tasks-undo-press">` by hand, back when its `message` reached
 * `UIkit.notification`, which rendered one as HTML; Phase 8 seam #2 part 2
 * moved it onto the `action` argument this file already used. Both hand
 * `{ label, onPress }` to `ui/app/Flash.tsx`, which draws a nested `Text`
 * styled off that same CSS rule's values (see that file's own docblock) rather
 * than a literal tag — the product's vocabulary, not one invented here.
 *
 * ⚠️ AND IT IS NOT `web/taskUndo.ts` WITH AN EXTRA ACT. That module is about a
 * DELETE: its `sessionStorage` key, its "survive the navigation" half and its
 * `POST /items/{id}/restore` all name that one verb, and it belongs to another
 * session's working copy this week. A completion needs none of the surviving —
 * the screen stays, Inertia re-asks in place — so this is the small half only.
 *
 * ⚠️ NINE SECONDS, matching `web/taskUndo.ts` and not the product's usual six.
 * Its reasoning applies unchanged: a toast that has to be read AND acted on
 * needs longer than one that is only read.
 */

import { dismissFlash, flash, flashSay } from './seams';
import { t, tChoice } from './t';
import { post } from './write';

export interface UndoWords {
  /** "Task completed." */
  note: string;
  /** "Undo". */
  press: string;
}

/**
 * Offer the way back out of one completion.
 *
 * @param id The task that was just ticked.
 * @param words The two sentences, already translated by the server.
 * @param after Run once the reopen has landed, so the screen can re-ask.
 */
export function offerUndoComplete(id: number | string, words: UndoWords, after: () => void): void {
  offer(words, () => post(`/items/${id}/reopen`, {}), after);
}

/**
 * Offer the way back out of one sub-task created FROM THE DESCRIPTION.
 *
 * ⚠️ THE VANILLA HAS NO SUCH OFFER — `task-drawer.js:15445` flashes
 * `md_subtask_made` and stops there. This is a deliberate, agreed ADDITION
 * (the user asked for it), not a parity gap being closed, and it is built on
 * `offerUndoComplete`'s own shape rather than a second kind of toast: the same
 * `flashSay`, the same `.tasks-undo-press` button, the same double-press guard.
 *
 * ⚠️ SIX SECONDS, NOT THE NINE THIS FILE'S HEADER CLAIMS. That note was
 * written about `web/taskUndo.ts:544-547`, which states `timeout: 9000` in the
 * options bag it hands `TasksFlash.say` (it handed that same bag to UIkit
 * itself until Phase 8 seam #2 part 2); everything here goes through
 * `flashSay` → `chrome/flashStore.ts`'s `showFlash`, and
 * that file's own `AUTO_DISMISS_MS` sets `6000` for every toast it raises.
 * Both offers in this file have always been six-second toasts — the header
 * describes an intention the seam has no argument to carry. Recorded rather
 * than fixed: giving `flashSay` a duration means editing `web/seams.ts` and
 * `chrome/flashStore.ts`, which is a different file's decision. See this
 * batch's report.
 *
 * ⚠️ AND THE WAY BACK IS A DELETE, because the act being undone is a CREATE.
 * `POST /items/{id}/delete` with `subtasks: 'delete'` — the payload
 * `TaskSurface`'s own delete dialog already sends; a sub-task made one second
 * ago has no children of its own for the choice to matter to, and `'promote'`
 * on a childless row does the same nothing more obscurely.
 *
 * @param id The sub-task that was just created.
 * @param words The two sentences, already translated by the container.
 * @param after Run once the delete has landed, so the screen can re-ask.
 */
export function offerUndoNewSubtask(id: number | string, words: UndoWords, after: () => void): void {
  offer(words, () => post(`/items/${id}/delete`, { subtasks: 'delete' }), after);
}

/**
 * Offer to finish what a completed parent left open — the "still open" toast
 * (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md, "The toast →
 * Web"). Unlike the two offers above, the words are not handed in translated:
 * nobody upstream knows the count until this function counts `ids` itself, so
 * it builds them here with `tChoice`/`t`.
 *
 * `onPress` bulk-completes every id via `POST /items/bulk`
 * (`TaskBulkService::apply()`), chunked at its `MAX` of 200 — the same cap
 * `useMineSelection.ts`'s `MAX_AT_ONCE` mirrors, kept as a local constant
 * rather than an import so this file's vanilla callers (`completeToggle.ts`,
 * `menu/row.ts`) never pull that hook's `react`/`@inertiajs/react` imports
 * into their bundle. The tally is reported the same way the bulk bar reports
 * its own (`useMineSelection.ts`'s `reportOn`), reimplemented inline for the
 * same reason.
 *
 * Never dispatches `tasks:task-completed` per child — that would make Home
 * animate and offer Undo for each one (see `Home.tsx`'s `onCompleted` skip).
 *
 * @param ids Open, non-trashed direct children of the task just completed.
 * @param reload Run once every chunk has landed, so the screen redraws.
 */
export function offerCompleteChildren(ids: number[], reload: () => void): void {
  const words: UndoWords = {
    note: tChoice('open_subtasks_note', ids.length),
    press: t('complete_open_subtasks'),
  };

  offer(words, () => completeChildren(ids), reload);
}

/** `TaskBulkService::MAX` (app/Services/TaskBulkService.php:78) — see this function's own docblock on why it is not imported. */
const BULK_CHUNK = 200;

async function completeChildren(ids: number[]): Promise<{ kind: string }> {
  let done = 0;
  let skipped = 0;
  let refused = 0;
  let reason: string | null = null;

  for (let i = 0; i < ids.length; i += BULK_CHUNK) {
    const chunk = ids.slice(i, i + BULK_CHUNK);
    const result = await post('/items/bulk', { task_ids: chunk, action: 'complete' });

    if (result.kind === 'ok') {
      done += Number(result.body.done ?? 0);
      skipped += Number(result.body.skipped ?? 0);
      refused += Number(result.body.refused ?? 0);
      reason = typeof result.body.reason === 'string' ? result.body.reason : reason;
    } else {
      refused += chunk.length;
      reason = result.kind === 'refused' ? result.error ?? reason : reason;
    }
  }

  reportBulkTally(done, skipped, refused, reason);

  return { kind: 'ok' };
}

/** `useMineSelection.ts`'s `reportOn`, reimplemented inline — see `offerCompleteChildren`'s own docblock on why. */
function reportBulkTally(done: number, skipped: number, refused: number, reason: string | null): void {
  const missed = skipped + refused;

  if (missed === 0) {
    flash(t('bulk_done', { count: done }), 'success');

    return;
  }

  if (done === 0) {
    flash(reason ?? t('bulk_none'), 'danger');

    return;
  }

  flash(t('bulk_partial', { done, missed }) + (reason ? ' ' + reason : ''), 'warning');
}

/**
 * The toast and the one round trip behind it — shared by both offers above
 * so the shape, the placement and the double-press guard are decided once.
 *
 * ⚠️ THE "UNDO" PRESS IS A REAL PROP NOW, NOT MARKUP TO FIND AFTERWARDS.
 * This function used to build `message` as a literal `<button id="...">`
 * string and find it afterwards with `document.getElementById` — a trick
 * that worked only while `window.TasksFlash.say` handed that string to
 * `UIkit.notification`, which rendered `message` as HTML. Phase 8 seam #2
 * moved `flashSay` onto `chrome/flashStore.ts`'s `showFlash`, which hands the
 * string to `ui/app/Flash.tsx` — Tier A, refuses `dangerouslySetInnerHTML`
 * outright — so the tag printed as literal characters and the lookup found
 * nothing: both callers below silently degraded to a plain, unpressable
 * toast, no error, no failed test. Fixed now: `flashSay`'s third argument
 * carries the press as `{ label, onPress }`, and `Flash.tsx` draws it as a
 * real, pressable `Text` inside the message rather than a string to parse.
 *
 * ⚠️ THE PRESS DISMISSES THE TOAST ITSELF — NOT `Flash.tsx`, NOT `@piju/ui`.
 * Pressing a `FlashAction` never bubbles into the surrounding box any more —
 * a click never did, and an Enter stopped doing so on 2026-09-15, when the
 * keyboard half of `@piju/ui`'s own nested-press shim was fixed to contain
 * the key the way the click path already contained the click (`Flash.tsx`'s
 * own docblock has the measurement). So each caller of `flashSay` decides
 * for itself, with the id it hands back. This one dismisses ON PRESS,
 * unconditionally — vanilla
 * parity: `web/taskUndo.ts`'s own UIkit notification closed on ANY click inside
 * it, message or button, with no `stopPropagation()` of its own to stop
 * that. `web/app/mine/childMoveUndo.ts` makes the OPPOSITE choice, for a
 * reason specific to it — see that file's own docblock.
 *
 * ⚠️ `running` GUARDS THE WRITE, NOT THE BOX. The toast is already gone by
 * the time a second press could land — `dismissFlash` runs first, above —
 * so this is not a visible "disabled" state the way the old DOM `disabled`
 * attribute was; it exists only in case something (a stale reference, a
 * double `onPress` some future caller adds) tries to press an action whose
 * toast has already gone. On refusal it clears and flashes the reason: there
 * is no toast left to put anything back on, unlike `childMoveUndo.ts`'s retry.
 */
export function offer(words: UndoWords, run: () => Promise<{ kind: string; error?: string | null }>, after: (answer: { kind: string }) => void): void {
  let running = false;

  const id = flashSay(words.note, 'primary', {
    label: words.press,
    onPress: () => {
      dismissFlash(id);

      if (running) return;

      running = true;

      void run().then((answer) => {
        if (answer.kind === 'refused') {
          running = false;
          // The toast is gone — say so, or a refused Undo reads as done.
          flash(answer.error ?? t('save_failed'), 'danger');

          return;
        }

        after(answer);
      });
    },
  });
}
