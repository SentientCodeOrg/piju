/**
 * Child sibling reorders keep their captured origin until Undo succeeds.
 *
 * ⚠️ GOES THROUGH `flashSay`/`dismissFlash` FROM `../../seams` — ONE DOOR,
 * LIKE `web/undo.ts`. `flashSay` hands back the toast's own id now (see
 * `seams.ts`'s own docblock), which is what this file needs to dismiss ITS
 * offer's toast and no other; there is no longer a reason to reach past the
 * seam to `chrome/flashStore` the way an earlier draft of this file did.
 *
 * ⚠️ THIS FILE DOES NOT DISMISS ON PRESS — THE OPPOSITE OF `web/undo.ts`,
 * DELIBERATELY. Both go through the same `flashSay`, and pressing an action
 * never bubbles to dismiss the box on its own any more (`ui/app/Flash.tsx`'s
 * own docblock has the measured reason), so each caller decides. `undo.ts`
 * dismisses at once, for vanilla parity with `web/taskUndo.ts`'s own UIkit
 * notification. This one does not: the write the press starts is not
 * instant, and the toast IS the retry surface for a refusal — closing it on
 * press would mean a refused move has nothing left on screen to press again.
 * The toast is dismissed instead once the write actually lands (`show`'s own
 * success branch) or once a newer offer supersedes this one
 * (`offerChildMoveUndo` below) — see this file's own `show()` for the third
 * case, a refusal, which is neither.
 *
 * ⚠️ THE WHOLE DELEGATED-DOM APPARATUS THIS FILE USED TO CARRY — a
 * capture-phase `document` click listener, a `MutationObserver` watching for
 * a toast UIkit could append after the fact, `discardObsolete()`, `escaped()`,
 * a `serial` counter and hand-built element ids, and a `stopPropagation()`
 * call to keep UIkit from closing the notification out from under a pending
 * write — existed only because the button was markup UIkit appended late and
 * this module had to go find it. `flashSay`'s `action` argument is a real
 * prop now: the write lives in the `onPress` closure below, next to the
 * offer it belongs to, and there is nothing left to find or to stop.
 */
import { dismissFlash, flashSay, setFlashActionBusy } from '../../seams';
import { t } from '../../t';
import { post, type Json } from '../../write';

interface Offer {
  /** The id `flashSay` returned for this offer's own toast — see this file's own top docblock. */
  flashId: number;
  rowId: string;
  body: Json;
  redraw: () => void;
  refuse: (error: string | null) => void;
  running: boolean;
}

let pending: Offer | null = null;

/**
 * Offer the way back out of one child sibling move. A second call while the
 * first is still on screen (or still mid-write) supersedes it: the OLDER
 * offer's own toast is dismissed here rather than left to look live for a
 * move nobody can undo any more — what `discardObsolete()` did by sweeping
 * the DOM, done directly now by id.
 */
export function offerChildMoveUndo(rowId: string, body: Json, redraw: () => void, refuse: (error: string | null) => void): void {
  const previous = pending;
  const offer: Offer = { flashId: -1, rowId, body, redraw, refuse, running: false };

  pending = offer;

  if (previous !== null) dismissFlash(previous.flashId);

  show(offer);
}

function show(offer: Offer): void {
  offer.flashId = flashSay(t('move_done'), 'primary', {
    label: t('move_undo'),
    onPress: () => {
      // ⚠️ NO DISMISS HERE — see this file's own top docblock for why. The
      // toast stays up while the write is in flight, so this is the one offer
      // in the product whose action can be pressed AGAIN before the first
      // press has answered.
      //
      // ⚠️ TWO THINGS, NOT ONE, AND THE OLD DOM `disabled` ATTRIBUTE WAS BOTH
      // OF THEM. `running` refuses the second write; `setFlashActionBusy`
      // greys the word so the reader can see that it will —
      // `.tasks-undo-press[disabled] { cursor: default; opacity: .6 }`
      // (`app.css:24486`), which is what the pre-port version of this file
      // bought with `button.disabled = true`. A rewrite that kept only the
      // guard made the second press a silent no-op; this restores the half
      // the reader could see.
      if (offer.running) return;

      offer.running = true;
      setFlashActionBusy(offer.flashId, true);

      void post(`/items/${offer.rowId}/move`, offer.body).then((result) => {
        offer.running = false;

        if (result.kind === 'refused') {
          offer.refuse(result.error);

          // ⚠️ AND NOTHING CLEARS `busy` HERE, DELIBERATELY. The word comes
          // back pressable by being DRAWN AGAIN, not by being un-flagged:
          // when this offer is still the current one the lines below replace
          // its toast with a brand-new record carrying a brand-new action,
          // and when it is not, its toast was already dismissed by the newer
          // offer that superseded it (`offerChildMoveUndo` above). There is
          // no third path, so a `setFlashActionBusy(…, false)` in this branch
          // would be a call that could never reach a record.

          // Put the CURRENT offer's toast back, never an older one a later
          // move has already superseded — the same "restore the current
          // offer" guard this file kept for a UIkit timeout expiring mid a
          // keyboard-initiated write, before this rewrite. Dismissed first,
          // by id, and shown again: correct whether or not the 6s timer
          // already took the old one, and it restarts that timer for the
          // retry, which is exactly what a failed retry wants.
          if (pending === offer) {
            dismissFlash(offer.flashId);
            show(offer);
          }
        } else {
          // The write landed: nothing left to retry, so THIS is what
          // dismisses the toast — not the press that started the write.
          dismissFlash(offer.flashId);

          if (pending === offer) pending = null;
          offer.redraw();
        }
      });
    },
  });
}
