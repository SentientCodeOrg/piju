/**
 * Whether the "Confirm your email address" dialog is open — the store itself,
 * no React.
 *
 * ⚠️ MODULE STATE, THE SAME SHAPE `../settings/openStore.ts` USES, AND FOR THE
 * SAME REASON. On a Blade page the thing that opens this dialog is a
 * capture-phase `document` listener installed by
 * `resources/js/pages/confirm-email-dialog.tsx`, which runs on every page
 * whether or not any React tree has mounted yet; that entry must ship no React
 * at all until the reader's first click, so the state it writes cannot live
 * behind a hook. `subscribeConfirmEmail()` is for exactly that non-React
 * caller — it is how the entry knows to fetch the chunk.
 *
 * ⚠️ A SECOND STORE RATHER THAN A SECOND FIELD ON THE SETTINGS ONE, because
 * they are not the same island. The settings dialog is included from
 * `app/layouts/admin.blade.php` and is absent over `/system/*`, `/account/*`
 * and every page outside the module; this banner is on `layouts/admin.blade.php`
 * and is drawn on ALL of them. Sharing a store would mean the button on those
 * pages writing to something nothing is listening to.
 *
 * ⚠️ AND THE TWO CANNOT BOTH BE OPEN. Whichever opens marks every other child
 * of `<body>` `inert`, the other island's root included, so the reader has no
 * way to reach the second one's opener while the first is up. That is what
 * keeps one `<Appearance>` provider per document even with two islands
 * mounted — see `ConfirmEmailDialogHost`'s own docblock.
 */

let open = false;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** Open the dialog. A repeat open (already open) notifies nobody. */
export function openConfirmEmail(): void {
  if (open) return;

  open = true;
  notify();
}

/** Close it. A repeat close notifies nobody. */
export function closeConfirmEmail(): void {
  if (!open) return;

  open = false;
  notify();
}

export function readConfirmEmailOpen(): boolean {
  return open;
}

/** For a non-React caller — the Blade island's entry. */
export function subscribeConfirmEmail(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to closed, with nobody notified of anything they missed. */
export function forgetConfirmEmailOpen(): void {
  open = false;
}
