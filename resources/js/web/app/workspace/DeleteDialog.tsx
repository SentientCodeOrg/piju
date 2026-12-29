/**
 * "Delete this workspace" — General's danger-zone control, and the one place
 * on the seven screens with no undo. Plan p14 §1.1's own line: "the UIkit
 * modal becomes a `web/seams.ts` confirm + a typed-name field" described
 * TWO sequential gates; work surfaces page 14's own review found that a
 * real regression against Blade, which draws ONE modal carrying the three
 * cost lines AND the typed-name field together. **This is one gate, not
 * two**: pressing the trigger reveals a single panel with both the cost
 * lines and the field, and the destructive button stays disabled until the
 * typed text matches. No `confirmThen()` on this verb at all — the panel
 * itself, with its own Cancel button, is the confirmation.
 *
 * ⚠️ THE SERVER IS THE ONLY CHECK — THE BUTTON IS NEVER DISABLED ON A
 * MISMATCH, MATCHING BLADE EXACTLY. `general.blade.php:593`'s own
 * `<button type="submit">` carried no such gate; an earlier version of this
 * file disabled `tasks-workspace-delete` until `typed === workspaceName`,
 * which left a reader who mistyped the name looking at a dead button with
 * nothing on screen saying why (work surfaces page 14 review finding 10).
 * `WorkspaceDangerController::schedule()` compares the typed text to the
 * row's OWN name, trimmed of only outer whitespace, and answers a refusal
 * (`app.workspace_delete_name_mismatch`, "That is not the name of this
 * workspace, so nothing was done.") through `settingsSaved()` — envelope A,
 * `saved()`'s `refused` branch, `result.error` already the finished
 * sentence, surfaced through `onError` exactly as Blade's own flash did.
 *
 * ⚠️ THE `<code>` ECHO OF THE EXACT NAME IS NOT DECORATION.
 * `general.blade.php:593`'s own comment: the label is uppercased by the
 * stylesheet, so the name has to be printed somewhere it can be copied
 * exactly, or "Acme Ltd." reads as "ACME LTD." and a careful reader still
 * mistypes it.
 *
 * ⚠️ THIS COMPONENT IS SELF-CONTAINED BY DEFAULT, LIKE `MastHost.tsx`'s OWN
 * PICTURE PICKER — it owns its trigger button, its open/closed state and its
 * typed value when nothing tells it otherwise. But `GeneralView` (Tier A)
 * ALSO draws its own "Delete" button, wired to its own `onDeleteOpen`
 * callback, and renders `deleteDialog` unconditionally beside it — a second
 * trigger this component drew on its own would put two "Delete" buttons on
 * screen for the one verb this rewrite exists to make into ONE gate. So
 * `open`/`onOpenChange` are optional, CONTROLLED-mode escape hatches: a
 * caller that supplies `open` takes over the open/closed question entirely
 * (this component draws no trigger button of its own in that mode — the
 * caller's own trigger, e.g. `GeneralView`'s "Delete" button through
 * `onDeleteOpen`, is the only one) and reads every state change through
 * `onOpenChange`. Omitted, this component behaves exactly as it always has —
 * every test written against the uncontrolled shape keeps passing unchanged.
 *
 * ⚠️ THE PENDING-DELETION STATE (a date and a "cancel" button) IS NOT HERE.
 * `general.blade.php:530-613`'s own branch is `$workspace['deleteAfter'] ===
 * null`; a plain one-click POST with no confirmation of any kind in the
 * Blade original (`:539-544`) belongs in the Tier A view directly.
 *
 * ⚠️ A PATH-SEGMENT WRITE (plan §2.4), so `deleteUrl` already names the
 * workspace (`/workspace/{tenant}/delete`) and the only body field is
 * `confirm_name` — no `tenant_id`, unlike `ImagePicker`'s pair.
 */

import React, { useState } from 'react';

import { t } from '../../t';
import { saved } from '../../write';

export interface DeleteDialogProps {
  workspaceName: string;
  /** `POST /workspace/{tenant}/delete` */
  deleteUrl: string;
  text: {
    /** The trigger button — `app.workspace_delete`. */
    delete: string;
    /** Finished, the workspace's own name already inside it — `app.workspace_delete_for`. */
    deleteFor: string;
    /** Finished cost lines — `app.workspace_delete_takes_{teams,people,work}`. */
    deleteTakesTeams: string;
    deleteTakesPeople: string;
    deleteTakesWork: string;
    /** The typed field's own label — `app.workspace_delete_confirm_label`. */
    deleteConfirmLabel: string;
    /** The destructive button, inside the one panel — `app.workspace_delete_do`. */
    deleteDo: string;
    cancel: string;
  };
  /** The deletion was scheduled — reload whatever props show the pending state and its date. */
  onScheduled: (message: string | null) => void;
  onError: (message: string) => void;
  /**
   * Controlled mode — see this file's own docblock. Supplying `open` hands
   * the open/closed question to the caller entirely; this component then
   * draws no trigger button of its own, only the panel while `open` is true.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function DeleteDialog(props: DeleteDialogProps): React.ReactElement | null {
  const controlled = props.open !== undefined;

  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlled ? (props.open as boolean) : uncontrolledOpen;

  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const costs = [props.text.deleteTakesTeams, props.text.deleteTakesPeople, props.text.deleteTakesWork];

  function setOpen(next: boolean): void {
    if (controlled) {
      props.onOpenChange?.(next);

      return;
    }

    setUncontrolledOpen(next);
  }

  function openPanel(): void {
    setOpen(true);
  }

  function cancelPanel(): void {
    setOpen(false);
    setTyped('');
  }

  function doDelete(): void {
    if (busy) return;

    setBusy(true);

    void saved(props.deleteUrl, { confirm_name: typed }).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        props.onError(result.error ?? t('settings_save_failed'));

        return;
      }

      setOpen(false);
      setTyped('');
      props.onScheduled(result.message);
    });
  }

  if (!open) {
    // Controlled mode draws no trigger of its own — the caller's is the only
    // one, or the delete verb would have two buttons for one gate again.
    if (controlled) return null;

    return (
      <button
        className="nl-btn nl-btn-danger nl-btn-sm"
        type="button"
        id="workspace-delete-open"
        onClick={openPanel}
      >
        <i className="fas fa-trash-can" aria-hidden="true" />
        <span>{props.text.delete}</span>
      </button>
    );
  }

  return (
    <div className="tasks-workspace-rename" data-testid="workspace-delete-panel">
      <h2 className="uk-modal-title">{props.text.deleteFor}</h2>

      <ul className="uk-list">
        {costs.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>

      <label className="tasks-drawer-label" htmlFor="workspace-delete-confirm">
        {props.text.deleteConfirmLabel}
      </label>
      {/* `general.blade.php:593` — the exact, copyable name; the label
          above it is uppercased by the stylesheet. */}
      <p className="tasks-settings-hint">
        <code>{props.workspaceName}</code>
      </p>
      <input
        className="uk-input uk-form-small"
        id="workspace-delete-confirm"
        type="text"
        autoComplete="off"
        spellCheck={false}
        required
        disabled={busy}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />

      <button className="uk-button uk-button-default" type="button" onClick={cancelPanel} disabled={busy}>
        {props.text.cancel}
      </button>
      <button
        className="nl-btn nl-btn-danger nl-btn-sm"
        type="button"
        id="tasks-workspace-delete"
        disabled={busy}
        onClick={doDelete}
      >
        <i className="fas fa-trash-can" aria-hidden="true" />
        <span>{props.text.deleteDo}</span>
      </button>
    </div>
  );
}
