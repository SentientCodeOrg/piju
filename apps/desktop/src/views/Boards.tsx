import { spaceIconImage } from '../chrome/spaceIconImages';
import { SpaceAccess } from './SpaceAccess';
import type { Db } from '@piju/core/store/db';
import { filterSpaces, matchingSpaces, navigationFace, recentSpaceKeys, forgetSpaceVisits, type SpaceQuickFilter, type NavigationSpace } from '@piju/core/view/spaceNavigation';
import { RecentSpaceMenu } from '../../../../resources/js/web/chrome/RecentSpaceMenu';
import { SpaceRows, SpaceQuickFilters, SpaceDirectoryLayout } from '@piju/ui/components/app/SpaceNavigation';
import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SpacesView, SpaceCreate, TeamFiler, IdentityEditor, type IdentityCatalogue, type IdentityDraft, type MastLabels, type SpaceDraft, type SpacesCreateOptions, type SpacesProps, type SpaceRow, type TeamFilerProps } from '@piju/ui/components/app/index';
import { Text, TextInput, View } from '@piju/ui';
import type { BoardsList } from '@piju/core/view/boards';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import { Heading, useWorkStyles, type WorkLabels } from './shared';
import { desktopLocale } from '../screens/workLabels';
import { openWeb } from '../screens/SettingsWorkspace';
import { flash } from '../chrome/FlashHost';
import { t } from '../../../../resources/js/lang/store.js';
import { spaceSender, writeResult } from '../screens/spaceWire';
import { filePickable } from '../platform/attachments';
import type { Pickable } from '@piju/core/wire/attachments';
import { measurePlacement } from '../../../../resources/js/web/app/popoverPlacement';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';

interface Directory extends SpacesProps {
  identityLabels: MastLabels;
  defaultWorkspaceId: number;
  filing: { roles: TeamFilerProps['roles']; labels: TeamFilerProps['labels']; manageTeamsHref: Record<string, string> | null };
  grantableTeams: Record<string, Array<{ id: number; name: string }>>;
  templates?: TemplateRow[];
}
interface TemplateRow { id: number; name: string; description: string | null; can_manage: boolean; workspace_id?: number; workspace?: string }

/** The web's Spaces view over its own server-shaped data; compact rows remain available offline. */
export function Boards({ db, image, data, labels, onOpen, onSettings = () => undefined, onManageTeams = () => undefined, onSaved, onPin, uploadIcon, transport, online = false, lens = null, onClearLens = () => undefined, revision = 0, locale = desktopLocale() }: {
  data: BoardsList;
  db?: Db;
  image?(url: string): Promise<string | null>;
  labels: WorkLabels;
  onPin?: (tenantId: number, spaceId: number, pinned: boolean) => void;
  locale?: string;
  transport?: Transport;
  online?: boolean;
  lens?: number | null;
  revision?: number;
  onClearLens?(): void;
  onOpen(tenantId: number, spaceId: number): void;
  onSettings?(space: SpaceRow, hash?: string): void;
  /** "Manage teams" — the desktop's own Workspace settings, Teams tab. */
  onManageTeams?(tenantId: number): void;
  onSaved?(): void;
  uploadIcon?(spaceId: number, file: Pickable): Promise<{ status: number; body: unknown }>;
}) {
  const styles = useWorkStyles();
  const [screen, setScreen] = useState<Directory | null>(null);
  const [pictures, setPictures] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let active = true;
    const sources = new Map(data.workspaces.flatMap(workspace => workspace.boards).map(board => [`${board.tenantId}:${board.spaceId}`, board]));
    for (const row of screen?.spaces ?? []) sources.set(`${row.workspaceId}:${row.id}`, { tenantId: row.workspaceId, spaceId: row.id, name: row.name,
      color: row.color, icon: row.face.class, emoji: row.face.emoji, image: row.face.kind === 'image' ? row.face.url : null, open: row.taskCount ?? 0, pinned: row.pinned ?? false, pinRank: null });
    if (db) void Promise.all([...sources.values()].map(async board => [board.image, await spaceIconImage(db, board, image)] as const))
      .then(found => { if (active) setPictures(new Map(found.flatMap(([id, uri]) => uri && id ? [[id, uri] as const] : []))); }).catch(() => undefined);
    return () => { active = false; };
  }, [db, data, image, screen?.spaces]);
  const [recentKeys, setRecentKeys] = useState<string[]>([]);
  const forgetRecent = (keys?: string[]) => {
    if (db) void forgetSpaceVisits(db, keys).then(async () => { setRecentKeys(await recentSpaceKeys(db)); onSaved?.(); })
      .catch(() => flash(t('save_failed'), 'danger'));
  };
  const renderRecentSpace = (space: NavigationSpace, row: React.ReactElement) => <RecentSpaceMenu label={spaceNavigationLabels(locale).hideRecent!} onHide={() => forgetRecent([space.key])}>{row}</RecentSpaceMenu>;
  const [offlineFilter, setOfflineFilter] = useState<SpaceQuickFilter>('all');
  useEffect(() => {
    let active = true;
    if (db) void recentSpaceKeys(db).then(keys => { if (active) setRecentKeys(keys); }).catch(() => { if (active) setRecentKeys([]); });
    return () => { active = false; };
  }, [db, revision]);
  const [accessSpace, setAccessSpace] = useState<SpaceRow | null>(null);
  const [filing, setFiling] = useState<SpaceRow | null>(null);
  const [filingBusy, setFilingBusy] = useState(false);
  const [filingError, setFilingError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('name');
  const [archived, setArchived] = useState(false);
  /** Closed by default, as on the web — a drawer behind its header toggle. */
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState<number | null | undefined>(undefined);
  const [options, setOptions] = useState<SpacesCreateOptions | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [identity, setIdentity] = useState<SpaceRow | null>(null);
  const [catalogue, setCatalogue] = useState<IdentityCatalogue | null>(null);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [identityPlacement, setIdentityPlacement] = useState<Record<string, string>>({});
  const identityPop = useRef<HTMLDivElement>(null);
  const identityOpener = useRef<HTMLElement | null>(null);

  const openIdentity = (space: SpaceRow) => {
    if (!transport) return;
    if (identity?.id === space.id) { setIdentity(null); return; }
    identityOpener.current = document.querySelector<HTMLElement>(`[data-testid="space-row-${space.workspaceId}:${space.id}"] [data-testid="space-face"]`);
    setIdentity(space);
    setCatalogue(null);
    setIdentityError(null);
    void transport({ method: 'GET', path: `/api/v1/spaces/${space.id}/mast`, headers: { Accept: 'application/json' } })
      .then(answer => { if (answer.status === 200) setCatalogue((answer.body as { identityCatalogue: IdentityCatalogue }).identityCatalogue); else setIdentityError(screen?.labels.saveFailed ?? ''); })
      .catch(() => setIdentityError(screen?.labels.saveFailed ?? ''));
  };

  useLayoutEffect(() => {
    if (!identity) return undefined;
    const place = () => {
      if (identityOpener.current && identityPop.current) {
        setIdentityPlacement(measurePlacement(identityOpener.current, identityPop.current, '--identity-max'));
      }
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [identity?.id, catalogue]);

  useEffect(() => {
    if (!identity) return undefined;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !identityPop.current?.contains(event.target) && !identityOpener.current?.contains(event.target)) setIdentity(null);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setIdentity(null); identityOpener.current?.focus(); }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, [identity?.id]);

  const saveIdentity = (draft: IdentityDraft) => {
    if (!transport || !identity) return;
    const payload: Record<string, string | null> = { name: draft.name, description: draft.description, color: draft.color };
    if (draft.faceChoice === 'emoji') payload.icon_emoji = draft.emoji;
    if (draft.faceChoice === 'icon' && draft.icon !== null) payload.icon = draft.icon;
    setIdentityBusy(true);
    void spaceSender(transport, identity.id)(`/spaces/${identity.id}/update`, payload).then(result => {
      if (result.kind === 'ok') { setIdentity(null); setReload(value => value + 1); onSaved?.(); }
      else setIdentityError((result.kind === 'refused' ? result.error : null) ?? screen?.labels.saveFailed ?? '');
    }).finally(() => setIdentityBusy(false));
  };

  const changePicture = async (file?: File) => {
    if (!identity || !transport) return;
    setIdentityBusy(true);
    try {
      const answer = file && uploadIcon ? await uploadIcon(identity.id, await filePickable(file)) : null;
      const result = file
        ? answer ? writeResult(answer.status, answer.body) : { kind: 'refused' as const, error: null }
        : await spaceSender(transport, identity.id)(`/spaces/${identity.id}/icon/remove`, {});
      if (result.kind === 'ok') { setIdentity(null); setReload(value => value + 1); onSaved?.(); }
      else setIdentityError((result.kind === 'refused' ? result.error : null) ?? screen?.labels.saveFailed ?? '');
    } catch { setIdentityError(screen?.labels.saveFailed ?? ''); }
    finally { setIdentityBusy(false); }
  };

  const loadCreateOptions = (workspaceId?: number) => {
    setOptions(null);
    setCreateError(null);
    const failed = screen?.labels.saveFailed ?? t('settings_save_failed');
    if (!transport) { setCreateError(failed); return; }
    void transport({ method: 'GET', path: `/api/v1/spaces/create-options${workspaceId ? `?tenant_id=${workspaceId}` : ''}`, headers: { Accept: 'application/json' } })
      .then(answer => { if (answer.status === 200) setOptions(answer.body as SpacesCreateOptions); else setCreateError(failed); })
      .catch(() => setCreateError(failed));
  };
  const openCreate = (templateId: number | null = null, workspaceId?: number) => {
    setCreating(templateId);
    loadCreateOptions(workspaceId);
  };
  const makeSpace = (draft: SpaceDraft) => {
    if (!transport) return;
    setCreateBusy(true);
    setCreateError(null);
    void transport({ method: 'POST', path: '/api/v1/spaces', headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: draft })
      .then(answer => {
        if (answer.status >= 300) { setCreateError(screen?.labels.saveFailed ?? 'Could not create space'); return; }
        setCreating(undefined);
        setReload(value => value + 1);
        onSaved?.();
      }).catch(() => setCreateError(screen?.labels.saveFailed ?? 'Could not create space'))
      .finally(() => setCreateBusy(false));
  };

  useEffect(() => {
    if (!online || !transport) return undefined;
    let active = true;
    const query = new URLSearchParams();
    if (search) query.set('q', search);
    if (sort !== 'name') query.set('sort', sort);
    if (archived) query.set('archived', '1');
    if (lens !== null) query.set('workspace', String(lens));
    void transport({ method: 'GET', path: `/api/v1/spaces?${query}`, headers: { Accept: 'application/json' } })
      .then(answer => {
        const body = answer.body as Directory | null;
        if (active && answer.status === 200 && body && Array.isArray(body.spaces) && body.archive && body.labels) setScreen(body);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [transport, online, search, sort, archived, lens, revision, reload]);

  const templates = screen?.templates ?? [];
  // The server sorts by workspace and stamps one only on "All workspaces" with several.
  const templateGroups = templates.reduce<TemplateRow[][]>((groups, row) => {
    const last = groups[groups.length - 1];
    if (last && last[0]!.workspace_id === row.workspace_id) last.push(row); else groups.push([row]);
    return groups;
  }, []);

  const navigationRows = data.workspaces.flatMap(workspace => workspace.boards.filter(board => !board.personal).map(board => ({
    key: `${board.tenantId}:${board.spaceId}`, id: board.spaceId, tenantId: board.tenantId, name: board.name,
    workspace: workspace.name, pinned: board.pinned, taskCount: board.open,
    face: navigationFace({ ...board, image: pictures.get(board.image ?? '') ?? null }), color: board.color,
  })));
  const recentRows = filterSpaces(navigationRows, 'recent', recentKeys);
  if (screen && online) return <View style={styles.stack}>
    {/* The web's app bar (`screens/App/Spaces.tsx`): count chip, then templates, archive, teams, new. */}
    <AppBarPage title={screen.title} heading={null} chips={<span data-testid="spaces-count-chip">{screen.countChip}</span>}
      actions={<>
        {templates.length > 0 && <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm tasks-spaces-templates-toggle"
          aria-pressed={templatesOpen} onClick={() => setTemplatesOpen(value => !value)} data-testid="spaces-templates-toggle">
          <i className="fas fa-clone" aria-hidden="true" />{screen.labels.templates}</button>}
        <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => setArchived(value => !value)} data-testid="spaces-archive-toggle">
          <i className="fas fa-box-archive" aria-hidden="true" />{screen.archive.label}</button>

        {screen.canCreate && <button type="button" className="nl-btn nl-btn-primary nl-btn-sm" onClick={() => openCreate()} data-testid="spaces-new-space">
          <i className="fas fa-plus" aria-hidden="true" />{screen.labels.newSpace}</button>}
      </>} />
    {templatesOpen && templates.length > 0 && <section className="tasks-spaces-templates" data-testid="spaces-templates">
      <h2 className="tasks-spaces-templates__title">{screen.labels.templates}</h2>
      {templateGroups.map(group => <div key={group[0]!.workspace_id ?? 'one'} className="tasks-spaces-templates__group">
        {group[0]!.workspace && <h3 className="tasks-spaces-templates__workspace">{group[0]!.workspace}</h3>}
        <ul className="tasks-spaces-templates__list">{group.map(template => <li key={template.id} className="tasks-spaces-templates__row" data-testid={`spaces-template-${template.id}`}>
          <div>
            <strong>{template.name}</strong>
            {template.description && <p className="tasks-spaces-templates__desc">{template.description}</p>}
          </div>
          <div className="tasks-spaces-templates__actions">
            <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => openCreate(template.id, template.workspace_id ?? screen.defaultWorkspaceId)}>{screen.labels.useTemplate}</button>
            {template.can_manage && <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => {
              const name = window.prompt(screen.labels.renameTemplate, template.name)?.trim();
              if (!name || name === template.name || !transport) return;
              void transport({ method: 'POST', path: `/api/v1/workspace/${template.workspace_id ?? screen.defaultWorkspaceId}/templates/${template.id}/update`, headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { name } })
                .then(answer => { if (answer.status < 300) setReload(value => value + 1); else flash(screen.labels.saveFailed, 'danger'); })
                .catch(() => flash(screen.labels.saveFailed, 'danger'));
            }}>{screen.labels.renameTemplate}</button>}
            {template.can_manage && <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => {
              if (!window.confirm(screen.labels.deleteTemplateConfirm) || !transport) return;
              void transport({ method: 'POST', path: `/api/v1/workspace/${template.workspace_id ?? screen.defaultWorkspaceId}/templates/${template.id}/delete`, headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: {} })
                .then(answer => { if (answer.status < 300) { setReload(value => value + 1); flash(screen.labels.templateDeleted); } else flash(screen.labels.saveFailed, 'danger'); })
                .catch(() => flash(screen.labels.saveFailed, 'danger'));
            }}>{screen.labels.deleteTemplate}</button>}
          </div>
        </li>)}</ul>
      </div>)}
    </section>}
    <SpacesView {...screen} recentKeys={recentKeys} recentSpaces={recentRows} onOpenRecent={space => onOpen(space.tenantId, space.id)} spaces={screen.spaces.map(space => ({ ...space, face: space.face.kind === 'image' && pictures.has(space.face.url ?? '') ? { ...space.face, url: pictures.get(space.face.url!)! } : space.face, pinned: data.workspaces.flatMap(workspace => workspace.boards).find(board => board.spaceId === space.id && board.tenantId === space.workspaceId)?.pinned ?? space.pinned }))}
      navigationLabels={spaceNavigationLabels(locale)} onClearRecent={() => forgetRecent()} renderRecentSpace={renderRecentSpace} onPin={space => onPin?.(space.workspaceId, space.id, !space.pinned)} icon={glyph => <i className={glyph} aria-hidden="true" />}
      onOpen={space => onOpen(space.workspaceId, space.id)}
      onSearch={setSearch} onSort={tab => setSort(tab.key)} onClearSearch={() => setSearch('')}
      onToggleArchive={() => setArchived(value => !value)} onClearLens={onClearLens}
      onNewSpace={() => openCreate()}
      onAddToTeam={space => { setFiling(space); setFilingError(null); }}
      onOpenIdentity={openIdentity}
      onOpenSettings={space => onSettings(space)}
      onOpenAccess={setAccessSpace}
      onRevokeTeam={(space, teamId) => {
        if (!transport) return;
        void transport({ method: 'POST', path: `/api/v1/spaces/${space.id}/teams/remove`, headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { team_id: teamId } })
          .then(answer => { if (answer.status < 300) setReload(value => value + 1); else flash(screen.labels.saveFailed, 'danger'); })
          .catch(() => flash(screen.labels.saveFailed, 'danger'));
      }} />
    {accessSpace && transport && <SpaceAccess space={accessSpace} transport={transport} labels={screen.identityLabels} writes={screen.writes} onClose={() => setAccessSpace(null)} onSaved={() => { setReload(value => value + 1); onSaved?.(); }} onSettings={() => { setAccessSpace(null); onSettings(accessSpace, '#tasks-publish-url'); }} />}
    {identity && createPortal(<div ref={identityPop} role="dialog" aria-label={screen.labels.editSpace}
        className="tasks-identity-pop" style={identityPlacement as React.CSSProperties}>
        <IdentityEditor key={identity.id} name={identity.name} description={identity.description} color={identity.color} face={identity.face}
          catalogue={catalogue} picturePicker={<input className="tasks-image-input" type="file" accept={catalogue?.picture.accept ?? ''}
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void changePicture(file); }} />}
          onRemovePicture={() => { void changePicture(); }} onSave={saveIdentity} busy={identityBusy} error={identityError}
          labels={screen.identityLabels} icon={glyph => <i className={glyph} aria-hidden="true" />} />
      </div>, document.body)}
    {creating !== undefined && createPortal(<>
      <div className="tasks-create-veil" onClick={() => setCreating(undefined)} />
      <div role="dialog" aria-modal="true" className="desktop-space-create" onClick={event => event.stopPropagation()}>
        <button type="button" className="desktop-space-create-close" onClick={() => setCreating(undefined)}>×</button>
        {options === null ? <p>{createError ?? t('loading')}</p> : <SpaceCreate key={`${options.workspaceId}:${creating ?? 'none'}`} options={options} busy={createBusy} error={createError}
          initialTemplateId={creating} onCreate={makeSpace} onCancel={() => setCreating(undefined)}
          onWorkspace={loadCreateOptions}
          icon={glyph => <i className={glyph} aria-hidden="true" />}
          colourPicker={<input type="color" aria-label={options?.labels.colourCustom ?? ''} />}
        />}
      </div>
    </>, document.body)}
    {filing && createPortal(<div onClick={() => setFiling(null)}
      style={{ position: 'fixed', inset: 0, zIndex: 1200, display: 'grid', placeItems: 'center', background: 'rgba(0, 0, 0, .25)' }}>
      <div role="dialog" aria-label={screen.filing.labels.title} onClick={event => event.stopPropagation()}
        style={{ width: 320, maxWidth: 'calc(100vw - 24px)', maxHeight: '80vh', overflowY: 'auto', padding: 16,
          background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, boxShadow: 'var(--shadow-md)' }}>
      <button type="button" onClick={() => setFiling(null)}>×</button>
      <TeamFiler key={filing.id}
        teams={(screen.grantableTeams[String(filing.workspaceId)] ?? []).filter(team => !filing.teams.some(grant => grant.teamId === team.id))}
        roles={screen.filing.roles} labels={screen.filing.labels}
        workspaceHasTeams={(screen.grantableTeams[String(filing.workspaceId)] ?? []).length > 0}
        manageTeamsHref={screen.filing.manageTeamsHref?.[String(filing.workspaceId)] ?? null}
        busy={filingBusy} error={filingError} icon={glyph => <i className={glyph} aria-hidden="true" />}
        onManageTeams={href => openWeb(href)}
        onAdd={(teamId, role) => {
          if (!transport) return;
          setFilingBusy(true);
          void transport({ method: 'POST', path: `/api/v1/spaces/${filing.id}/teams`, headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { team_id: teamId, role } })
            .then(answer => { if (answer.status < 300) { setFiling(null); setReload(value => value + 1); } else setFilingError(screen.labels.saveFailed); })
            .catch(() => setFilingError(screen.labels.saveFailed))
            .finally(() => setFilingBusy(false));
        }} />
      </div>
    </div>, document.body)}
  </View>;

  const matched = matchingSpaces(navigationRows, search);
  const offlineRows = filterSpaces(matched, offlineFilter, recentKeys);
  const words = spaceNavigationLabels(locale);
  return <View style={styles.stack}><Heading>{labels.boards}</Heading>
    <SpaceDirectoryLayout recent={recentRows} labels={words} icon={glyph => <i className={glyph} aria-hidden="true" />} onOpen={space => onOpen(space.tenantId, space.id)} onClearRecent={() => forgetRecent()} renderRecentSpace={renderRecentSpace}>
    {split => <>
    <TextInput defaultValue={search} accessibilityLabel={split ? words.searchAll : words.search} placeholder={split ? words.searchAll : words.search} onChangeText={setSearch} />
    {!split && <SpaceQuickFilters labels={words} selected={offlineFilter} onChange={setOfflineFilter} onClearRecent={recentKeys.length ? () => forgetRecent() : undefined} />}
    {!navigationRows.length && <Text style={styles.text}>{labels.emptyBoards}</Text>}
    {(split ? matched : offlineRows).length === 0 && navigationRows.length > 0 && <Text style={styles.text}>{words.empty}</Text>}
    <SpaceRows spaces={split ? matched : offlineRows} renderRecentSpace={!split && offlineFilter === 'recent' ? renderRecentSpace : undefined} icon={glyph => <i className={glyph} aria-hidden="true" />} labels={words} openLabel={space => labels.openBoard(space.name, space.workspace)} onOpen={space => onOpen(space.tenantId, space.id)}
      onPin={space => onPin?.(space.tenantId, space.id, !space.pinned)} />
    </>}
    </SpaceDirectoryLayout>
  </View>;
}
