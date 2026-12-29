import { OVERLAY_ATTR } from '../../../../resources/js/web/chrome/overlayInert';
import { webUrl } from '../session/session';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AccessRoster } from '@piju/ui/components/app/AccessRoster';
import type { MastLabels, SpaceRow, SpacesWrites } from '@piju/ui/components/app/index';
import type { Transport } from '@piju/core/wire/types';
import type { AccessWire } from '../../../../resources/js/web/app/board/MastHostCore';
import type { Json } from '../../../../resources/js/web/write';
import { spaceSender } from '../screens/spaceWire';
import { t } from '../../../../resources/js/lang/store.js';

/** The same access roster as a board's header, over the desktop bearer. */
export function SpaceAccess({ space, transport, labels, writes, onClose, onSaved, onSettings }: {
  space: SpaceRow; transport: Transport; labels: MastLabels; writes: SpacesWrites;
  onClose(): void; onSaved(): void; onSettings(): void;
}) {
  const [access, setAccess] = useState<AccessWire | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  async function read() {
    try {
      const answer = await transport({ method: 'GET', path: `/api/v1/spaces/${space.id}/access`, headers: { Accept: 'application/json' } });
      if (answer.status === 200) setAccess(answer.body as AccessWire);
      else setError(labels.saveFailed);
    } catch { setError(labels.saveFailed); }
  }
  useEffect(() => { void read(); dialog.current?.showModal(); return () => { opener.current?.focus(); }; }, [space.id]);
  async function write(url: string, body: Json) {
    setBusy(true); setError(null);
    try {
      const result = await spaceSender(transport, space.id)(url.replace(':space', String(space.id)), body);
      if (result.kind === 'ok') { await read(); onSaved(); }
      else setError((result.kind === 'refused' ? result.error : null) ?? labels.saveFailed);
    } catch { setError(labels.saveFailed); }
    finally { setBusy(false); }
  }
  return createPortal(<dialog ref={dialog} {...{ [OVERLAY_ATTR]: '' }} aria-label={labels.whoCanSee} onCancel={onClose}
    style={{ padding: 16, border: '1px solid var(--line)', borderRadius: 12, background: 'var(--surface)', width: 420, maxWidth: 'calc(100vw - 24px)', maxHeight: '85vh' }}>
    <button type="button" className="nl-btn nl-btn-ghost" aria-label={t('close')} onClick={onClose}>×</button>
    {access ? <AccessRoster canManage={access.canManage} visibilityValue={access.visibility.value} visibilityChoices={access.visibility.choices}
      members={access.members} teams={access.teams} assignable={access.assignable} grantableTeams={access.grantableTeams}
      memberRoles={access.memberRoles} addMemberRoles={access.addMemberRoles} teamRoles={access.teamRoles}
      emptyMembers={access.empty.members} emptyTeams={access.empty.teams} lockedNote={access.lockedNote}
      manageHref={access.canManage ? space.href + '/settings#tasks-publish-url' : null} busy={busy} error={error}
      labels={{ ...access.labels, whoCanSee: labels.whoCanSee, members: labels.members, teams: labels.teams, copyLink: labels.copyLink, publishManage: labels.publishManage }}
      icon={glyph => <i className={glyph} aria-hidden="true" />}
      onVisibility={value => { void write(writes.visibility, { visibility: value }); }}
      onAddMember={(id, role) => { void write(writes.members, { admin_id: id, role }); }}
      onMemberRole={(id, role) => { void write(writes.members, { admin_id: id, role }); }}
      onRemoveMember={id => { void write(writes.membersRemove, { admin_id: id }); }}
      onAddTeam={(id, role) => { void write(writes.grantTeam, { team_id: id, role }); }}
      onTeamRole={(id, role) => { void write(writes.grantTeam, { team_id: id, role }); }}
      onRevokeTeam={id => { void write(writes.revokeTeam, { team_id: id }); }}
      onCopyLink={() => { void navigator.clipboard?.writeText(webUrl(space.href, true) ?? '').catch(() => undefined); }} onNavigate={onSettings} />
      : <p>{error ?? t('loading')}</p>}
  </dialog>, document.body);
}
