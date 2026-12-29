import { useCallback, useEffect, useRef, useState } from 'react';
import type { Transport } from '@piju/core/wire/types';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { InvitationError, acceptInvitation, declineInvitation, invitations, type InvitationRow } from '@piju/core/wire/invitations';
import { t } from '../../../../resources/js/web/t';

const DISMISSED_PREFIX = 'piju.invitation.dismissed.';

function wasDismissed(id: number): boolean {
  try { return localStorage.getItem(DISMISSED_PREFIX + id) !== null; } catch { return false; }
}

/**
 * "Acme invited you to join as member" — one strip per invitation waiting for this account
 * (`GET /api/v1/invitations`), with Join, Decline and a dismiss.
 *
 * ⚠️ DISMISS HIDES ONE INVITATION ON THIS DEVICE ONLY; it is not a decline. Join re-syncs
 * (`onJoined`) so the new workspace's rows arrive; it does not move the lens — the reader
 * picks the workspace from the rail, as for any other.
 */
export function InvitationBanner({ transport, syncedAt, onJoined }: {
  transport?: Transport; syncedAt: string | null; onJoined(): void | Promise<void>;
}) {
  const [rows, setRows] = useState<InvitationRow[]>([]);
  const [hidden, setHidden] = useState<number[]>([]);
  // ⚠️ Every row is disabled while any request is in flight.
  const [busy, setBusy] = useState(false);
  // One idempotency key per (id, verb): a retry after a lost reply reuses it.
  const keys = useRef(new Map<string, string>());
  const [refusal, setRefusal] = useState<string | null>(null);

  // Read after each successful sync, never before this session's first: an offline
  // reopen from cache makes no network read. A failed read keeps what is drawn.
  useEffect(() => {
    if (!transport || !syncedAt) return;
    let active = true;
    invitations(transport).then(next => { if (active) setRows(next); }, () => {});
    return () => { active = false; };
  }, [transport, syncedAt]);

  const act = useCallback(async (row: InvitationRow, join: boolean) => {
    if (!transport) return;
    setBusy(true);
    setRefusal(null);
    const slot = `${row.id}:${join ? 'accept' : 'decline'}`;
    const key = keys.current.get(slot) ?? mintIdempotencyKey();
    keys.current.set(slot, key);
    let joined = false;
    try {
      if (join) await acceptInvitation(transport, row.id, key); else await declineInvitation(transport, row.id, key);
      joined = join;
      keys.current.delete(slot);
      setRows(was => was.filter(one => one.id !== row.id));
    } catch (error) {
      if (error instanceof InvitationError && error.refused) {
        keys.current.delete(slot);
        // ⚠️ "Already used" after a join may be our own earlier success whose reply was lost.
        if (join && error.reason === 'invitation_used') {
          setRows(was => was.filter(one => one.id !== row.id));
          joined = true;
        } else {
          setRefusal(error.message);
        }
      } else {
        setRefusal(t('settings_save_failed'));
      }
    }
    setBusy(false);
    // Outside the try: a failed refresh is not a refusal of the invitation.
    if (joined) await Promise.resolve(onJoined()).catch(() => {});
  }, [transport, onJoined]);

  const shown = rows.filter(row => !hidden.includes(row.id) && !wasDismissed(row.id));
  if (shown.length === 0) return null;

  return <div className="desktop-invitations" data-testid="desktop-invitations">
    {shown.map(row => <div key={row.id} role="status" className="desktop-invitation">
      <span>{t('invitation_banner_line', { workspace: row.tenant_name, role: t(`invitation_role_${row.role}`) })}</span>
      <button type="button" disabled={busy} onClick={() => void act(row, true)}>{t('invitation_banner_join')}</button>
      <button type="button" disabled={busy} onClick={() => void act(row, false)}>{t('invitation_banner_decline')}</button>
      <button type="button" aria-label={t('invitation_banner_dismiss')} onClick={() => {
        try { localStorage.setItem(DISMISSED_PREFIX + row.id, String(Date.now())); } catch { /* per-device convenience only */ }
        setHidden(was => [...was, row.id]);
      }}>✕</button>
    </div>)}
    {refusal && <p role="alert">{refusal}</p>}
  </div>;
}
