/**
 * Workspace settings — A4 of `dev-docs/2026-09-24-desktop-settings-and-language.md`:
 * the web's `/workspace/*` section (Collaboration): a route whose column —
 * the web's own `SectionSidebarView`, with its picker — replaces the rail (S0
 * of `dev-docs/2026-09-25-desktop-os-integration.md`). Each tab mounts the web's own
 * Tier A view (`packages/ui/components/app/workspace/*`) through a thin host
 * that does what the web container does, minus Inertia.
 *
 * ⚠️ EVERY REQUEST NAMES THE WORKSPACE BEING EDITED — `/api/v1/workspace/
 * {tenant}/…`, never the token's default (`workspaceWire.ts`). The cache is
 * keyed `${account}:${tenant}:${tab}`, so nothing read under one workspace
 * ever draws under another.
 *
 * ⚠️ ADMIN TABS FOR ADMINS ONLY, AS THE WEB'S `Chrome::section()` DRAWS THEM.
 * `/api/v1/workspaces` carries no role; the General read is the question: a
 * 200 is an admin (the mirror checks admin of THAT workspace), a 403 is a
 * member, who gets Templates (members may list them, as on the web) and the
 * browser's "Start another workspace". Plan, payments, nonprofit, delete,
 * create and export stay in the browser (decision 8).
 *
 * ⚠️ THE INVITATION LINK IS HELD BY THE PEOPLE TAB'S STATE ALONE — never the
 * read cache, never a module. Leaving the tab (or the workspace) drops it:
 * shown once, as the web shows it once.
 */

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { Button } from '@piju/ui/components/system/Button';
import { GeneralView, type GeneralViewProps } from '@piju/ui/components/app/workspace/GeneralView';
import { PeopleView, type PeopleViewProps } from '@piju/ui/components/app/workspace/PeopleView';
import { TeamsView, type TeamsViewProps } from '@piju/ui/components/app/workspace/TeamsView';
import { RemindersView, type RemindersViewErrors, type RemindersViewHour, type RemindersViewValues } from '@piju/ui/components/app/workspace/RemindersView';
import { AiView, type AiViewValues } from '@piju/ui/components/app/workspace/AiView';
import type { Pickable } from '@piju/core/wire/attachments';
import type { Transport } from '@piju/core/wire/types';
import { ImagePicker } from '../../../../resources/js/web/app/workspace/ImagePicker';
import { askPrompt } from '../../../../resources/js/web/chrome/promptStore';
import { SectionSidebarView, type SectionLinkProps } from '../../../../resources/js/web/chrome/SectionSidebarView';
import type { ChromeSection, ChromeSectionItem } from '../../../../resources/js/web/chrome/types';
import type { Json, SavedResult } from '../../../../resources/js/web/write';
import { t } from '../../../../resources/js/lang/store.js';
import { webUrl } from '../session/session';
import { flash } from '../chrome/FlashHost';
import { AccountMenu } from '../chrome/AccountMenu';
import type { DesktopChrome } from '../chrome/types';
import { filePickable } from '../platform/attachments';
import { profileStrings } from '@piju/ui/generated/profile';
import { desktopLocale } from '../locale';
import { MAX_PHOTO_BYTES } from './SettingsProfile';
import { DeleteConfirmHost, Heading, useWorkStyles } from '../views/shared';
import { workLabels } from './workLabels';
import { mirrorPath, readSaved, workspaceSaver, type WorkspaceSaver, type WorkspaceTab } from './workspaceWire';

type Row = { key: WorkspaceTab; label: () => string; icon: string } | { key: string; label: () => string; icon: string; web: (tenant: number) => string };

/** `WorkspaceSection::pages()`'s order, Templates after AI (members may list them), then the browser's rows. */
const ADMIN_ROWS: Row[] = [
  { key: 'general', label: () => t('desktop_settings_workspace_general'), icon: 'fas fa-building' },
  { key: 'people', label: () => t('desktop_settings_workspace_people'), icon: 'fas fa-users' },
  { key: 'teams', label: () => t('desktop_settings_workspace_teams'), icon: 'fas fa-user-group' },
  { key: 'reminders', label: () => t('desktop_settings_workspace_reminders'), icon: 'fas fa-clock' },
  { key: 'ai', label: () => t('desktop_settings_workspace_ai'), icon: 'fas fa-wand-magic-sparkles' },
  { key: 'templates', label: () => t('desktop_settings_workspace_templates'), icon: 'fas fa-clone' },
  { key: 'payments', label: () => t('desktop_settings_workspace_payments'), icon: 'fas fa-credit-card', web: tenant => `/workspace/payments?workspace=${tenant}` },
];
const NEW_ROW: Row = { key: 'new', label: () => t('desktop_settings_workspace_new'), icon: 'fas fa-plus', web: () => '/workspace/new' };
const MEMBER_ROWS: Row[] = [ADMIN_ROWS[5]!];

/** The container's own prop keys per tab — the only ones ever cached (`SettingsMirror.tsx`'s rule). People's invitation link is not one. */
const FIELDS: Record<WorkspaceTab, readonly string[]> = {
  general: ['canEdit', 'workspace', 'isDefault', 'locales', 'plans', 'waiver', 'deleteHint', 'deletePendingLine', 'exportJsonHref', 'exportCsvHref', 'imageAccept', 'text'],
  people: ['canEdit', 'workspaceName', 'me', 'members', 'memberRoles', 'invitationsPending', 'preassign', 'text'],
  teams: ['tierLine', 'tierChangeHref', 'lockedHeading', 'lockedLines', 'teams', 'assignable', 'text'],
  reminders: ['canEdit', 'allDayHour', 'catchUpMinutes', 'dueSoonDays', 'maxCatchUpMinutes', 'maxDueSoonDays', 'hours', 'text'],
  ai: ['canEdit', 'aiEnabled', 'aiInstructions', 'aiNotesEnabled', 'aiHasApiKey', 'spendLine', 'noKeyNotice', 'instructionsMaxLength', 'text'],
  templates: ['templates'],
};

const DENIED = Symbol('denied');
/** `${account}:${tenant}:${tab}` → the last read, or DENIED for a 403. */
const held = new Map<string, unknown>();
/** `account` → where the reader last was, so a remount (a language switch) comes back to it. */
const lastPlace = new Map<string, { tenant: number; tab: WorkspaceTab }>();

/** `settingsCache.ts`'s `forgetSettings()`. */
export function forgetWorkspaceCache(): void {
  held.clear();
  lastPlace.clear();
}

/** Test-only: what the cache holds for `${account}:${tenant}:${tab}`. */
export function peekWorkspaceCache(key: string): unknown {
  return held.get(key);
}

/**
 * A browser row: the web's page, on THIS account's host (`webUrl`, rebuilt on
 * the base) — never another origin, never `mailto:`/`javascript:`.
 */
export function openWeb(href: string): void {
  const url = webUrl(href, true);
  if (url !== null) void openUrl(url).catch(() => undefined);
}

/** Every mounted read, told when `load()` changed what `held` holds. */
const listeners = new Set<() => void>();

/**
 * One tab's GET for ONE workspace, into `held`. A write re-reads through this
 * with the workspace it WROTE to — a switch while the save was in flight must
 * not refresh the workspace now on screen instead.
 */
function load(transport: Transport, account: string, tenant: number, tab: WorkspaceTab): Promise<boolean> {
  const key = `${account}:${tenant}:${tab}`;
  return transport({ method: 'GET', path: `/api/v1/workspace/${tenant}/${tab}`, headers: { Accept: 'application/json' } }).then(answer => {
    if (answer.status === 403) held.set(key, DENIED);
    else if (answer.status === 200 && typeof answer.body === 'object' && answer.body !== null) {
      const body = answer.body as Record<string, unknown>;
      held.set(key, Object.fromEntries(FIELDS[tab].map(field => [field, body[field]])));
    } else return false;
    listeners.forEach(listener => listener());
    return true;
  }, () => false);
}

interface Read<T> { data: T | null; denied: boolean; failed: boolean; reload(): void }

/** A redraw whenever `load()` changed what `held` holds. */
function useHeld(): void {
  const [, bump] = useState(0);
  useEffect(() => {
    const listener = () => bump(n => n + 1);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
}

function useRead<T>(transport: Transport, account: string, tenant: number, tab: WorkspaceTab, online: boolean): Read<T> {
  const key = `${account}:${tenant}:${tab}`;
  useHeld();
  const [failed, setFailed] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!online) return undefined;
    let alive = true;
    void load(transport, account, tenant, tab).then(ok => { if (alive) setFailed(ok ? null : key); });
    return () => { alive = false; };
  }, [transport, account, key, tenant, tab, online, retry]);

  const kept = held.get(key);
  return { data: kept === undefined || kept === DENIED ? null : kept as T, denied: kept === DENIED, failed: failed === key, reload: () => setRetry(n => n + 1) };
}

function Failed({ read }: { read: { reload(): void } }) {
  return <View style={{ gap: 8 }} testID="workspace-settings-failed">
    <Text role="status">{t('load_failed')}</Text>
    <Button label={t('desktop_retry')} tone="ghost" onPress={read.reload} testID="workspace-settings-retry" />
  </View>;
}

/** What a write said, the web container's `sayFlash(result.message, 'success')`. */
function said(result: SavedResult & { kind: 'ok' }): void {
  if (result.message !== null) flash(result.message, 'success');
}

const icon = (glyph: string): ReactNode => <i className={glyph} aria-hidden="true" />;

/** The web's `confirmThen()` over the desktop's one confirm host. */
interface Asked { title: string; confirm: string; danger: boolean; run(): void }
function Confirm({ asked, onClose }: { asked: Asked | null; onClose(): void }) {
  if (asked === null) return null;
  return <DeleteConfirmHost labels={workLabels()} busy={false} title={asked.title} titleId="workspace-settings-confirm-title"
    confirmLabel={asked.confirm} danger={asked.danger} onCancel={onClose} onConfirm={() => { onClose(); asked.run(); }} />;
}

export interface SettingsWorkspaceProps {
  account: string;
  transport: Transport;
  online: boolean;
  /** Every workspace this device holds, `storedWorkspaces()`' order. */
  workspaces: { tenantId: number; name: string; isDefault?: boolean }[];
  /** The route's workspace and tab (S0): the section's nav, beside, moves them. */
  tenant: number;
  tab: WorkspaceTab;
  onPlace(tenant: number, tab: WorkspaceTab): void;
  /** A workspace's picture URL, fetched with the token, as a `data:` URL. */
  workspaceImage?(url: string, tenantId?: number): Promise<string | null>;
  uploadImage?(tenantId: number, file: Pickable): Promise<{ status: number; body: unknown }>;
  /** A write that answered `ok` — wakes sync (names, pictures and the roster ride it too). */
  onSaved?(): void;
  /**
   * The reader's DEFAULT workspace changed its language: a reader with no
   * language of their own speaks it, so ask the server again (B3's path —
   * a profile read, then `learnLocale`, a remount only if the locale moved),
   * as the web re-asks its `chrome` after the same write.
   */
  onDefaultLanguage?(): void;
}

/** A kept tab a personal workspace no longer has (its last place) opens General. */
function shownTab(admin: boolean | null, own: boolean, tab: WorkspaceTab): WorkspaceTab {
  return admin === false ? 'templates' : own && (tab === 'people' || tab === 'teams') ? 'general' : tab;
}

/** The General read says admin (200) or member (403); null until it has answered. */
function adminOf(account: string, tenant: number): boolean | null {
  const kept = held.get(`${account}:${tenant}:general`);
  return kept === undefined ? null : kept !== DENIED;
}

/** Where Workspace settings opens: the rail's lens when it names one, else where the reader last was, else the default. */
export function workspacePlace(account: string, workspaces: { tenantId: number; isDefault?: boolean }[], ask?: number | null): { tenantId: number; tab: WorkspaceTab } {
  const known = (id: number | null | undefined): id is number => id != null && workspaces.some(one => one.tenantId === id);
  const last = lastPlace.get(account);
  const tenantId = known(ask) ? ask : known(last?.tenant) ? last.tenant : (workspaces.find(one => one.isDefault) ?? workspaces[0])?.tenantId ?? 0;
  return { tenantId, tab: last?.tab ?? 'general' };
}

/** The admin tabs this app draws — the settings search's page hits (the web's `TasksSettingsIndex` page entries). */
export const WORKSPACE_PAGES = ADMIN_ROWS.filter((row): row is Extract<Row, { key: WorkspaceTab }> => !('web' in row) && row.key !== 'templates');

export function SettingsWorkspace(props: SettingsWorkspaceProps) {
  const { account, transport, online, workspaces, tenant, tab, onPlace } = props;
  const styles = useWorkStyles();
  const general = useRead<GeneralData>(transport, account, tenant, 'general', online);
  const admin = adminOf(account, tenant);
  const own = personalOf(account, tenant);
  const shown = shownTab(admin, own, tab);

  useEffect(() => { lastPlace.set(account, { tenant, tab }); }, [account, tenant, tab]);

  const save = useMemo(() => workspaceSaver(transport, tenant), [transport, tenant]);
  const reread = (which: WorkspaceTab) => load(transport, account, tenant, which);
  const host = { tenant, account, transport, online, save, reread, onSaved: props.onSaved };
  // Leaving a workspace: on to the default, or the first one still here — never the one just left.
  const onLeft = () => {
    const rest = workspaces.filter(one => one.tenantId !== tenant);
    const next = (rest.find(one => one.isDefault) ?? rest[0])?.tenantId;
    if (next === undefined) general.reload(); else onPlace(next, tab);
  };
  const stale = !online;

  let pane: ReactNode = null;
  if (admin === null) pane = general.failed ? <Failed read={general} /> : null;
  else if (shown === 'general') pane = general.data && <General {...host} data={general.data}
    workspaceImage={props.workspaceImage} uploadImage={props.uploadImage} onDefaultLanguage={props.onDefaultLanguage} />;
  else if (shown === 'people') pane = <People {...host} onLeft={onLeft} />;
  else if (shown === 'teams') pane = <Teams {...host} />;
  else if (shown === 'reminders') pane = <Reminders {...host} />;
  else if (shown === 'ai') pane = <Ai {...host} />;
  else pane = <Templates {...host} />;

  return <View style={styles.stack} testID="desktop-workspace-settings">
    <Heading>{rowsFor(admin, own, freeOf(account, tenant)).find(row => row.key === shown)?.label() ?? t('desktop_settings_workspace')}</Heading>
    {stale && <Text role="status" style={styles.text}>{t('mobile_needs_connection')}</Text>}
    {admin === false && <Text style={styles.text} testID="workspace-settings-member-note">{t('desktop_settings_workspace_member_note')}</Text>}
    {/* The views' own links (General's export) would navigate this window: every one opens the browser instead. */}
    <div key={`${tenant}:${shown}`} inert={stale} aria-disabled={stale || undefined} style={stale ? { opacity: 0.5 } : undefined}
      data-workspace-pane={shown}
      onClickCapture={event => {
        const link = (event.target as Element).closest('a[href]');
        if (!link) return;
        event.preventDefault();
        openWeb(link.getAttribute('href') ?? '');
      }}>
      {pane}
    </div>
  </View>;
}

function rowsFor(admin: boolean | null, own: boolean, free = true): Row[] {
  if (admin !== true) return admin === false ? MEMBER_ROWS : [];
  // `WorkspaceSection::pagesFor()`: a personal workspace has no People or Teams, and no Payments while free.
  return own ? ADMIN_ROWS.filter(row => !['people', 'teams'].includes(row.key) && !(free && row.key === 'payments')) : ADMIN_ROWS;
}

/** The General read says whether this workspace is the reader's own personal one (always on the free plan). */
export function personalOf(account: string, tenant: number): boolean {
  const kept = held.get(`${account}:${tenant}:general`) as { workspace?: { personal?: boolean; plan?: string } } | typeof DENIED | undefined;
  return kept !== undefined && kept !== DENIED && kept.workspace?.personal === true;
}

/** Whether the kept General read says the workspace is on the free plan (`Plans::INDIVIDUAL`). */
function freeOf(account: string, tenant: number): boolean {
  const kept = held.get(`${account}:${tenant}:general`) as { workspace?: { plan?: string } } | typeof DENIED | undefined;
  return kept === undefined || kept === DENIED || kept.workspace?.plan === undefined || kept.workspace.plan === 'individual';
}

/** What a section link does here: `#home`, `#back`, `#{tab}`, or a web page for the browser. */
const Act = createContext<(href: string) => void>(() => undefined);

function SectionLink({ inertia: _inertia, children, ...rest }: SectionLinkProps) {
  const act = useContext(Act);
  // A followed `<a href>` navigates the whole window (`AccountMenu.tsx`'s own note); a middle click too.
  return <a {...rest} onClick={event => { event.preventDefault(); act(rest.href); }} onAuxClick={event => event.preventDefault()}>{children}</a>;
}

export interface WorkspaceSectionProps {
  chrome: DesktopChrome;
  collapsed: boolean;
  account: string;
  online: boolean;
  workspaces: { tenantId: number; name: string }[];
  tenant: number;
  tab: WorkspaceTab;
  onPlace(tenant: number, tab: WorkspaceTab): void;
  /** The way out: the route the reader came from. */
  onBack(): void;
}

/**
 * The web's `/workspace/*` column (`Chrome::section()`'s workspace branch),
 * drawn by the web's own `SectionSidebarView` in the rail's place: the way
 * out, Collaboration, the picker, the pages (admin tabs for admins — the
 * General read decides, as the pane does), "Start another workspace" at the
 * foot, and the identity card.
 */
export function WorkspaceSection({ chrome, collapsed, account, online, workspaces, tenant, tab, onPlace, onBack }: WorkspaceSectionProps) {
  useHeld();
  const admin = adminOf(account, tenant);
  const own = personalOf(account, tenant);
  const shown = shownTab(admin, own, tab);
  const item = (row: Row): ChromeSectionItem => ({
    key: `workspace-${row.key}`, id: `workspace-page-${row.key}`, href: 'web' in row ? row.web(tenant) : `#${row.key}`,
    label: row.label(), icon: row.icon, inertia: false,
  });
  const rows = rowsFor(admin, own, freeOf(account, tenant));
  const section: ChromeSection = {
    key: 'workspace', title: t(own ? 'desktop_personal_workspace' : 'desktop_collaboration'), icon: 'fas fa-building',
    backLabel: t('desktop_section_back'), backHref: '#back',
    rows: rows.length > 0 ? [{ label: null, items: rows.map(item) }] : [],
    foot: item(NEW_ROW),
    picker: workspaces.length > 1 ? {
      label: t('prompt_workspace'), showLabel: t('desktop_workspace_which_show'), action: '',
      options: workspaces.map(one => ({ id: one.tenantId, name: one.name, disabled: false, selected: one.tenantId === tenant })),
    } : null,
  };
  const act = (href: string) => {
    if (href === '#home') chrome.onHome();
    else if (href === '#back') onBack();
    else if (href.startsWith('#')) onPlace(tenant, href.slice(1) as WorkspaceTab);
    else openWeb(href);
  };
  return <Act.Provider value={act}>
    <SectionSidebarView
      // The picker's `defaultValue` is read once: another workspace (a leave, a pick) draws it afresh.
      key={tenant}
      section={section}
      brand={{ wide: chrome.brandWide, square: '', href: '#home', label: chrome.brandLabel }}
      lit={{ keys: new Set(admin === null ? [] : [`workspace-${shown}`]), pins: new Set(), railMore: false, bottomMore: false }}
      collapsed={collapsed}
      Link={SectionLink}
      account={<AccountMenu account={chrome.account} />}
      onPick={next => onPlace(next, tab)}
      pickerDisabled={!online}
    />
  </Act.Provider>;
}

interface Host {
  tenant: number; account: string; transport: Transport; online: boolean; save: WorkspaceSaver;
  /** This tab's GET again, for the workspace this host was drawn for. */
  reread(tab: WorkspaceTab): Promise<boolean>;
  onSaved?(): void;
}

// ── General ────────────────────────────────────────────────────────────────

type GeneralData = Pick<GeneralViewProps, 'canEdit' | 'workspace' | 'isDefault' | 'locales' | 'plans' | 'waiver' | 'deleteHint' | 'deletePendingLine' | 'exportJsonHref' | 'exportCsvHref'> & {
  imageAccept: string;
  text: GeneralViewProps['text'] & { imageHint: string; imageFormats: string; imageChoose: string; imageRemove: string };
};

function General({ tenant, save, reread, onSaved, data, workspaceImage, uploadImage, onDefaultLanguage }: Host & {
  data: GeneralData;
  workspaceImage?: SettingsWorkspaceProps['workspaceImage']; uploadImage?: SettingsWorkspaceProps['uploadImage'];
  onDefaultLanguage?(): void;
}) {
  const [notices, setNotices] = useState<string[]>([]);
  const [renaming, setRenaming] = useState(false);
  const [nameError, setNameError] = useState<string | undefined>();
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [languageError, setLanguageError] = useState<string | undefined>();
  const [picture, setPicture] = useState<string | null>(null);
  const imageUrl = data.workspace.imageUrl;
  const { text } = data;

  // The mirror's `imageUrl` is the bearer route; the page's CSP wants a `data:` URL.
  useEffect(() => {
    let alive = true;
    setPicture(null);
    if (imageUrl && workspaceImage) void workspaceImage(imageUrl, tenant).then(found => { if (alive) setPicture(found); }).catch(() => undefined);
    return () => { alive = false; };
  }, [imageUrl, tenant, workspaceImage]);

  const reload = () => { void reread('general'); };
  const landed = (result: SavedResult & { kind: 'ok' }) => { said(result); reload(); onSaved?.(); };
  const here = `/workspace?workspace=${tenant}`;

  // The picture is multipart: over the uploader, never the JSON sender.
  const sendImage = async (url: string, body: Json | FormData): Promise<SavedResult> => {
    if (!(body instanceof FormData)) return save(url, body);
    const file = body.get('image');
    if (mirrorPath(tenant, url) !== `/api/v1/workspace/${tenant}/image` || !(file instanceof File) || !uploadImage) {
      return { kind: 'refused', error: null, errors: {}, body: {} };
    }
    // `WorkspaceImage::MAX_BYTES` (`SquarePhoto`'s, as the profile photo's): refused before a byte is read.
    if (file.size > MAX_PHOTO_BYTES) {
      return { kind: 'refused', error: (profileStrings[desktopLocale()] ?? profileStrings.en)!.avatar_too_large ?? null, errors: {}, body: {} };
    }
    try {
      const answer = await uploadImage(tenant, await filePickable(file));
      return readSaved(answer.status, answer.body);
    } catch {
      // No connection: `null` is the picker's own "could not be saved".
      return { kind: 'refused', error: null, errors: {}, body: {} };
    }
  };

  return <GeneralView
    {...data}
    // The form is the browser's (decision 8): drawn here it would be typed, then lost.
    waiver={{ ...data.waiver, mayApply: false, personalNote: data.waiver.mayApply ? null : data.waiver.personalNote }}
    notices={notices}
    imagePicker={<ImagePicker workspaceId={tenant} imageUrl={picture} canEdit={data.canEdit} uploadUrl="/workspace/image" removeUrl="/workspace/image/remove"
      accept={data.imageAccept} send={sendImage}
      text={{ image: text.image, imageHint: text.imageHint, imageFormats: text.imageFormats, imageChoose: text.imageChoose, imageRemove: text.imageRemove, adminOnly: text.adminOnly }}
      onSaved={message => { setNotices([]); if (message !== null) flash(message, 'success'); reload(); onSaved?.(); }}
      onError={message => setNotices([message])} />}
    waiverProofPicker={null}
    deleteDialog={null}
    imageIcon={icon('fas fa-image')} nameIcon={icon('fas fa-building')} languageIcon={icon('fas fa-globe')}
    planIcon={icon('fas fa-gem')} exportIcon={icon('fas fa-file-export')} dangerIcon={icon('fas fa-triangle-exclamation')}
    renameIcon={icon('fas fa-pen')} saveIcon={icon('fas fa-check')} createIcon={icon('fas fa-plus')} isDefaultIcon={icon('fas fa-star')}
    deleteIcon={icon('fas fa-trash-can')} deleteCancelIcon={icon('fas fa-rotate-left')}
    exportJsonIcon={icon('fas fa-download')} exportCsvIcon={icon('fas fa-file-csv')} deletePersonalIcon={icon('fas fa-circle-info')}
    waiverIcon={icon('fas fa-hand-holding-heart')} waiverApplyIcon={icon('fas fa-paper-plane')}
    onRename={name => {
      setRenaming(true);
      setNameError(undefined);
      void save('/workspace', { tenant_id: tenant, name }).then(result => {
        setRenaming(false);
        if (result.kind === 'refused') setNameError(result.error ?? t('settings_save_failed'));
        else landed(result);
      });
    }}
    renaming={renaming} nameError={nameError}
    onSaveLanguage={locale => {
      setSavingLanguage(true);
      setLanguageError(undefined);
      void save('/workspace/language', { tenant_id: tenant, locale }).then(result => {
        setSavingLanguage(false);
        if (result.kind === 'refused') { setLanguageError(result.error ?? t('settings_save_failed')); return; }
        landed(result);
        if (data.isDefault) onDefaultLanguage?.();
      });
    }}
    savingLanguage={savingLanguage} languageError={languageError}
    planElsewhere={{ label: t('desktop_settings_workspace_plan_browser'), onPress: () => openWeb(`${here}#workspace-plan`) }}
    waiverElsewhere={data.waiver.mayApply ? { label: t('desktop_settings_workspace_waiver_browser'), onPress: () => openWeb(`${here}#workspace-nonprofit`) } : undefined}
    // Browser-only (decision 8): the plan, the waiver, the default workspace and the end of a workspace.
    onSavePlan={() => openWeb(`${here}#workspace-plan`)}
    onApplyWaiver={() => openWeb(here)}
    onCreateWorkspace={() => openWeb('/workspace/new')}
    onGoToDefaultWorkspaces={() => openWeb('/workspace/new#profile-workspaces')}
    onDeleteOpen={() => openWeb(`${here}#workspace-delete`)}
    onCancelDelete={() => openWeb(`${here}#workspace-delete`)}
  />;
}

// ── People ─────────────────────────────────────────────────────────────────

type PeopleData = Pick<PeopleViewProps, 'canEdit' | 'me' | 'members' | 'memberRoles' | 'invitationsPending' | 'preassign' | 'text'> & { workspaceName: string };

function People({ tenant, account, transport, online, save, reread, onSaved, onLeft }: Host & { onLeft(): void }) {
  const read = useRead<PeopleData>(transport, account, tenant, 'people', online);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [viewKey, setViewKey] = useState(0);
  const [asked, setAsked] = useState<Asked | null>(null);
  // ⚠️ THE ONE PLACE THE LINK LIVES — see the file's own docblock.
  const [invite, setInvite] = useState<{ url: string; for: string } | null>(null);
  const data = read.data;
  if (data === null) return read.failed || read.denied ? <Failed read={read} /> : null;

  const refused = (result: SavedResult & { kind: 'refused' }) => {
    const messages = result.error !== null ? [result.error] : Object.values(result.errors).flat();
    setFormErrors(messages.length > 0 ? messages : [t('settings_save_failed')]);
  };
  const write = (path: string, body: Json, then?: (result: SavedResult & { kind: 'ok' }) => void) => save(path, body).then(result => {
    if (result.kind === 'refused') { refused(result); return; }
    setFormErrors([]);
    said(result);
    onSaved?.();
    if (then) then(result); else void reread('people');
  });

  const add = (input: Parameters<PeopleViewProps['onAddMember']>[0]) => {
    setAdding(true);
    setFormErrors([]);
    void write(`/workspace/${tenant}/people/add`, {
      person: input.person, role: input.role, teams: input.teamIds,
      spaces: input.spaceGrants.map(grant => grant.id),
      spaces_role: Object.fromEntries(input.spaceGrants.map(grant => [String(grant.id), grant.role])),
    }, result => {
      const url = result.body.invitation_url;
      if (typeof url === 'string' && url !== '') setInvite({ url, for: t('desktop_settings_workspace_invite_for', { name: data.workspaceName }) });
      setViewKey(key => key + 1);
      void reread('people');
    }).finally(() => setAdding(false));
  };

  return <>
    <PeopleView
      key={viewKey}
      me={data.me} canEdit={data.canEdit} members={data.members} memberRoles={data.memberRoles}
      invitationUrl={invite?.url ?? ''} invitationFor={invite?.for ?? null}
      onCopyInviteLink={() => {
        const url = invite?.url ?? '';
        if (url === '' || !navigator.clipboard) { flash(t('invite_copy_failed'), 'warning'); return; }
        navigator.clipboard.writeText(url).then(() => flash(t('invite_copied'), 'success'), () => flash(t('invite_copy_failed'), 'warning'));
      }}
      invitationsPending={data.invitationsPending} preassign={data.preassign}
      onAddMember={input => {
        if (input.person.trim() === '') setAsked({ title: data.text.addLinkConfirm, confirm: data.text.addDo, danger: false, run: () => add(input) });
        else add(input);
      }}
      addingMember={adding}
      onRoleSave={(memberId, role) => { void write(`/workspace/${tenant}/people/role`, { user_id: memberId, role }); }}
      onSuspendToggle={memberId => {
        const member = data.members.find(row => row.id === memberId);
        if (member) void write(`/workspace/${tenant}/people/suspend`, { user_id: memberId, suspended: !member.suspended });
      }}
      onRemoveMember={memberId => {
        const member = data.members.find(row => row.id === memberId);
        if (!member) return;
        setAsked({ title: member.removeConfirm, confirm: member.removeLabel, danger: true, run: () => {
          // Leaving: this reader is no longer this workspace's admin — the frame asks again.
          void write(`/workspace/${tenant}/people/remove`, { user_id: memberId }, memberId === data.me ? onLeft : undefined);
        } });
      }}
      onRevokeInvitation={invitationId => { void write(`/workspace/${tenant}/invitations/${invitationId}/revoke`, {}); }}
      formErrors={formErrors}
      peopleIcon={icon('fas fa-users')} addIcon={icon('fas fa-user-plus')} copyIcon={icon('fas fa-copy')} addDoIcon={icon('fas fa-user-plus')}
      text={data.text}
    />
    <Confirm asked={asked} onClose={() => setAsked(null)} />
  </>;
}

// ── Teams (the list; create and edit stay in the browser) ─────────────────

type TeamsData = Pick<TeamsViewProps, 'tierLine' | 'lockedHeading' | 'lockedLines' | 'text'> & {
  tierChangeHref: string;
  teams: Omit<TeamsViewProps['teams'][number], 'assignable'>[];
  assignable: TeamsViewProps['teams'][number]['assignable'];
  text: TeamsViewProps['text'] & { memberSearch: string; memberNoMatches: string };
};

function Teams({ tenant, account, transport, online }: Host) {
  const read = useRead<TeamsData>(transport, account, tenant, 'teams', online);
  const data = read.data;
  if (data === null) return read.failed || read.denied ? <Failed read={read} /> : null;
  const nothing = () => undefined;
  return <View style={{ gap: 16 }}>
    <View style={{ flexDirection: 'row' }}>
      <Button label={t('desktop_settings_workspace_teams_browser')} tone="ghost" icon={icon('fas fa-arrow-up-right-from-square')}
        onPress={() => openWeb(`/workspace/teams?workspace=${tenant}`)} testID="workspace-teams-browser" />
    </View>
    <TeamsView canEditTeams={false} tierLine={data.tierLine} lockedHeading={data.lockedHeading} lockedLines={data.lockedLines}
      teams={data.teams.map(team => ({ ...team, assignable: data.assignable }))} text={data.text}
      onRenameTeam={nothing} onArchiveTeam={nothing} onRestoreTeam={nothing} onDeleteTeam={nothing} onAddMember={nothing} onRemoveMember={nothing}
      onGoToPlan={() => openWeb(data.tierChangeHref)}
      lockIcon={icon('fas fa-lock')} tierIcon={icon('fas fa-gem')} emptyIcon={icon('fas fa-users')} icon={icon}
      addMemberSearchPlaceholder={data.text.memberSearch} addMemberNoMatches={data.text.memberNoMatches} />
  </View>;
}

// ── Reminders ──────────────────────────────────────────────────────────────

interface RemindersData {
  canEdit: boolean; allDayHour: number; catchUpMinutes: number; dueSoonDays: number;
  maxCatchUpMinutes: number; maxDueSoonDays: number; hours: RemindersViewHour[];
  text: Record<'allDay' | 'allDayHint' | 'allDayLabel' | 'allDayNote' | 'catchUp' | 'catchUpHint' | 'catchUpLabel' | 'catchUpNote' | 'dueSoon' | 'dueSoonHint' | 'dueSoonLabel' | 'save', string>;
}

function Reminders({ tenant, account, transport, online, save, reread, onSaved }: Host) {
  const read = useRead<RemindersData>(transport, account, tenant, 'reminders', online);
  if (read.data === null) return read.failed || read.denied ? <Failed read={read} /> : null;
  // Keyed on what was read: a re-read after a save draws what the server kept.
  return <RemindersForm key={JSON.stringify(read.data)} data={read.data} tenant={tenant} save={save} onSaved={() => { void reread('reminders'); onSaved?.(); }} />;
}

function RemindersForm({ data, tenant, save, onSaved }: { data: RemindersData; tenant: number; save: WorkspaceSaver; onSaved?(): void }) {
  const [values, setValues] = useState<RemindersViewValues>({
    allDayHour: String(data.allDayHour), catchUpMinutes: String(data.catchUpMinutes), dueSoonDays: String(data.dueSoonDays),
  });
  const [errors, setErrors] = useState<RemindersViewErrors>({});
  const [saving, setSaving] = useState(false);
  return <RemindersView canEdit={data.canEdit} hours={data.hours} maxCatchUpMinutes={data.maxCatchUpMinutes} maxDueSoonDays={data.maxDueSoonDays}
    values={values} onChange={(field, value) => setValues(was => ({ ...was, [field]: value }))} errors={errors} text={data.text}
    onSave={() => {
      if (saving) return;
      setSaving(true);
      setErrors({});
      void save(`/workspace/reminders?workspace=${tenant}`, {
        all_day_hour: values.allDayHour, catch_up_minutes: values.catchUpMinutes, due_soon_days: values.dueSoonDays,
      }).then(result => {
        setSaving(false);
        if (result.kind === 'ok') { said(result); onSaved?.(); return; }
        setErrors({ allDayHour: result.errors.all_day_hour?.[0], catchUpMinutes: result.errors.catch_up_minutes?.[0], dueSoonDays: result.errors.due_soon_days?.[0] });
        if (Object.keys(result.errors).length === 0) flash(result.error ?? t('settings_save_failed'), 'danger');
      });
    }}
    allDayIcon={icon('fas fa-clock')} catchUpIcon={icon('fas fa-clock-rotate-left')} dueSoonIcon={icon('fas fa-envelope')} saveIcon={icon('fas fa-check')} />;
}

// ── AI assist ──────────────────────────────────────────────────────────────

interface AiData {
  canEdit: boolean; aiEnabled: boolean; aiInstructions: string; aiHasApiKey: boolean; spendLine: string;
  /** D6 — absent in a mirror cached before the switch shipped: no switch drawn, none sent. */
  aiNotesEnabled?: boolean;
  noKeyNotice: string | null; instructionsMaxLength: number;
  text: Record<'intro' | 'breakHeading' | 'enabledLabel' | 'enabledHint' | 'instructionsLabel' | 'instructionsPlaceholder' | 'instructionsHint' | 'save' | 'readOnly', string>
    & { notesEnabledLabel?: string; notesEnabledHint?: string };
}

function Ai({ tenant, account, transport, online, save, reread, onSaved }: Host) {
  const read = useRead<AiData>(transport, account, tenant, 'ai', online);
  if (read.data === null) return read.failed || read.denied ? <Failed read={read} /> : null;
  return <AiForm key={JSON.stringify(read.data)} data={read.data} tenant={tenant} save={save} onSaved={() => { void reread('ai'); onSaved?.(); }} />;
}

function AiForm({ data, tenant, save, onSaved }: { data: AiData; tenant: number; save: WorkspaceSaver; onSaved?(): void }) {
  const [values, setValues] = useState<AiViewValues>({ enabled: data.aiEnabled, instructions: data.aiInstructions, notes: data.aiNotesEnabled });
  const [saving, setSaving] = useState(false);
  return <AiView canEdit={data.canEdit} aiHasApiKey={data.aiHasApiKey} noKeyNotice={data.noKeyNotice} spendLine={data.spendLine}
    instructionsMaxLength={data.instructionsMaxLength} values={values} onChange={(field, value) => setValues(was => ({ ...was, [field]: value }))}
    text={data.text}
    onSave={() => {
      if (saving) return;
      setSaving(true);
      void save(`/workspace/ai?workspace=${tenant}`, { ai_enabled: values.enabled, ai_instructions: values.instructions, ...(values.notes === undefined ? {} : { ai_notes_enabled: values.notes }) }).then(result => {
        setSaving(false);
        if (result.kind === 'ok') { said(result); onSaved?.(); } else flash(result.error ?? t('settings_save_failed'), 'danger');
      });
    }}
    introIcon={icon('fas fa-building')} breakIcon={icon('fas fa-wand-magic-sparkles')} saveIcon={icon('fas fa-check')} />;
}

// ── Templates (the Spaces page's shelf on the web: list, rename, delete) ───

interface TemplateRow { id: number; name: string; description: string | null; can_manage: boolean }

function Templates({ tenant, account, transport, online, save, reread, onSaved }: Host) {
  const read = useRead<{ templates: TemplateRow[] }>(transport, account, tenant, 'templates', online);
  const styles = useWorkStyles();
  const [asked, setAsked] = useState<Asked | null>(null);
  if (read.data === null) return read.failed || read.denied ? <Failed read={read} /> : null;
  const rows = read.data.templates ?? [];
  const write = (path: string, body: Json, done?: string) => save(path, body).then(result => {
    if (result.kind === 'refused') { flash(result.error ?? t('settings_save_failed'), 'danger'); return; }
    if (done) flash(done, 'success');
    onSaved?.();
    void reread('templates');
  });

  return <View style={{ gap: 12 }}>
    {rows.length === 0 && <Text style={styles.text}>{t('desktop_settings_workspace_templates_empty')}</Text>}
    {rows.map(row => <View key={row.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} testID={`workspace-template-${row.id}`}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.text, { fontWeight: '600' }]}>{row.name}</Text>
        {row.description ? <Text style={styles.text}>{row.description}</Text> : null}
      </View>
      {row.can_manage && <>
        <Button label={t('rename')} tone="ghost" testID={`workspace-template-rename-${row.id}`} onPress={() => {
          void askPrompt({ title: t('rename'), label: t('desktop_settings_workspace_template_name'), value: row.name, confirm: t('rename'), maxlength: 120, icon: 'fa-pen' })
            .then(answer => {
              const name = typeof answer === 'string' ? answer.trim() : '';
              if (name !== '' && name !== row.name) void write(`/workspace/templates/${row.id}/update`, { name });
            });
        }} />
        <Button label={t('delete')} tone="ghost" testID={`workspace-template-delete-${row.id}`} onPress={() => setAsked({
          title: t('delete_template_confirm'), confirm: t('delete'), danger: true,
          run: () => { void write(`/workspace/templates/${row.id}/delete`, {}, t('space_template_deleted')); },
        })} />
      </>}
    </View>)}
    <Confirm asked={asked} onClose={() => setAsked(null)} />
  </View>;
}
