import { useEffect, useSyncExternalStore } from 'react';
import { answerConfirm, answerOther, readPendingConfirm, subscribeConfirm } from '../../../../resources/js/web/chrome/confirmStore';
import { workLabels } from '../screens/workLabels';
import { DeleteConfirmHost } from '../views/shared';

/** `desktop-delete-confirm`'s own `testID` — `ConfirmDialog.tsx`'s `id()` suffixes it. */
const TEST_ID = 'desktop-delete-confirm';

/**
 * The web's yes/no question (`confirmStore.ts`, which `seams.confirmThen`
 * asks) drawn on the desktop — `ConfirmDialogHost.tsx` less Inertia, in the
 * desktop's own confirm host. A web container mounted here (a board's
 * Settings, A5) asks exactly what it asks on the web; unanswered, it would
 * wait forever.
 */
export function ConfirmSlot() {
  const pending = useSyncExternalStore(subscribeConfirm, readPendingConfirm);

  // Item 5a — the web's own first focus (`ConfirmDialogHost.tsx`'s `overlay
  // ?.querySelector(…-cancel/-confirm)`): the SAFE button, which is Cancel
  // on a danger question and Confirm otherwise, so a stray Enter on open
  // answers the way the reader would expect rather than the destructive one.
  useEffect(() => {
    if (pending === null) return;

    const suffix = pending.tone === 'danger' ? 'cancel' : 'confirm';

    document.querySelector<HTMLElement>(`[data-testid="${TEST_ID}-${suffix}"]`)?.focus();
  }, [pending]);

  if (pending === null) return null;
  const body = [pending.body ?? []].flat().join(' ');
  return <DeleteConfirmHost labels={{ ...workLabels(), cancel: pending.cancel || workLabels().cancel }} busy={false}
    title={pending.title ?? pending.question ?? ''} titleId="piju-confirm-title"
    body={[body, pending.title ? pending.question ?? '' : ''].filter(line => line !== '')} costs={pending.costs}
    confirmLabel={pending.confirm} danger={pending.tone === 'danger'}
    icon={pending.icon ? <i className={`fas ${pending.icon}`} aria-hidden="true" /> : undefined}
    otherLabel={pending.other?.label} onOther={answerOther}
    onConfirm={() => answerConfirm(true)} onCancel={() => answerConfirm(false)} />;
}
