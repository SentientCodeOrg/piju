/**
 * A space's settings (S4, round 3 R3): an index whose rows push one page each —
 * General and Members (from the `mast`/`access` reads), then exactly the pages
 * `GET /v1/spaces/{id}/settings`'s `tabs` lists, drawn by the web's own panes
 * over `useSpaceSettingsHandlers`.
 *
 * ⚠️ `apps/desktop/src/views/Boards.tsx:107-129` IS THE REFERENCE for the editor's
 * props and the `update` payload. No picture upload on the phone
 * (`picturePicker={null}`); removing one is a post.
 *
 * ⚠️ ONLINE-ONLY, BUT SECTIONS: every write is a bearer post to its mirror
 * (`spaceMirrorPath`), except the Sections pane's, which are queued commands
 * (`sectionCommand`) over the LOCAL `sections` rows — so that page works offline
 * once this device has read the board's settings (the pane's words are the
 * server's; `lastRead` keeps them, and a device mark across a cold start).
 * Everything else offline draws the needs-connection line.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { AccessRoster } from '@piju/ui/components/app/AccessRoster';
import type { AccessCandidate, AccessMember, AccessRoleOption, AccessRosterLabels, AccessTeamCandidate, AccessTeamGrant } from '@piju/ui/components/app/AccessRoster';
import { IdentityEditor, type IdentityCatalogue, type IdentityDraft } from '@piju/ui/components/app/IdentityEditor';
import type { MastLabels, SpaceFace } from '@piju/ui/components/app/Mast';
import { useSpaceSettingsHandlers, type SettingsConfirm, type Wrote } from '@piju/ui/components/app/spaceSettings/useSpaceSettingsHandlers';
import { SectionsPane } from '@piju/ui/components/app/spaceSettings/SectionsPane';
import { LabelsPane } from '@piju/ui/components/app/spaceSettings/LabelsPane';
import { FieldsPane } from '@piju/ui/components/app/spaceSettings/FieldsPane';
import { ViewTabsPane } from '@piju/ui/components/app/spaceSettings/ViewTabsPane';
import { SharePane } from '@piju/ui/components/app/spaceSettings/SharePane';
import { SpacePane } from '@piju/ui/components/app/spaceSettings/SpacePane';
import { CoarsePointerProvider } from '@piju/ui/components/app/spaceSettings/pointer';
import { SpaceSettingsPhoneProvider, type SpaceSettingsPhone } from '@piju/ui/components/app/spaceSettings/phone';
import { TitleMenu } from '../MoreMenu';
import type { SectionRow, SpaceSettingsData, SpaceSettingsTabKey } from '@piju/ui/components/app/spaceSettings/types';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { post, read } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { spaceMirrorPath } from '@piju/core/wire/spaceMirror';
import { sectionCommand } from '@piju/core/actions/sectionPaths';
import { append } from '@piju/core/store/queue';
import { sections as storedSections } from '@piju/core/store/store';
import { canEditBoard } from '@piju/core/view/boards';

import { SharedTokens } from '../SharedTokens';
import { Muted } from '../parts';
import { deviceRandomBytes } from '../platform';
import { openHref } from '../openHref';
import { usePersonPhotos } from '../personPhotos';
import { Glyph, ICON, type IconName } from '../icons';
import { faGlyph } from '../faGlyph';
import { RAIL_CLEARANCE } from '../surface';
import { colour, space, text, themed } from '../theme';
import { useApp, useView } from '../state';
import { readDisplay, writeDisplay } from '../nav';
import { icon, refusal } from './SpaceCreateScreen';

export type SpaceSettingsPage = 'general' | 'members' | SpaceSettingsTabKey;

/** The panes' `props.icon`: their Font Awesome names, drawn in this app's set. */
const paneIcon = (name: string): React.ReactNode => <Glyph name={faGlyph(name)} size={ICON.inline} color={colour.inkSoft} inlineIcon />;

/** The roster's icons: `icon`, but Teams in the outline set like its sibling headings (the catalogue's own `fa-users` is a filled glyph). */
const rosterIcon = (name: string): React.ReactNode => (name === 'fas fa-users' ? <Glyph name="people" size={ICON.inline} color={colour.inkSoft} /> : icon(name));

/**
 * The last settings read per board: the Sections page draws its LOCAL rows
 * offline, but its words and the index's page titles are the server's. Kept
 * in memory and as a device mark (`settings:tenant:space`), so a cold start
 * offline still has them.
 */
const lastRead = new Map<string, SpaceSettingsData>();
const settingsMark = (key: string): string => `settings:${key}`;

/** `GET /v1/spaces/{id}/settings`, kept in {@link lastRead}; `reload` resolves whether or not it could read. */
function useSettingsRead(tenantId: number, spaceId: number) {
  const app = useApp();
  const transport = app.offline ? null : app.transport;
  const key = `${tenantId}:${spaceId}`;
  const [data, setData] = useState<SpaceSettingsData | null>(() => lastRead.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  const needsConnection = mobileLabels(app.locale).needsConnection;

  // A cold start: the device mark seeds the page until (or unless) a read answers.
  useEffect(() => {
    let alive = true;

    if (!lastRead.has(key)) {
      void readDisplay(app.db, settingsMark(key)).then((held) => {
        if (!alive || held === null || lastRead.has(key)) return;
        lastRead.set(key, held as unknown as SpaceSettingsData);
        setData(held as unknown as SpaceSettingsData);
      });
    }

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(async (): Promise<void> => {
    if (transport === null) return;
    try {
      const answer = await read<SpaceSettingsData>(transport, `spaces/${spaceId}/settings`);

      lastRead.set(key, answer);
      void writeDisplay(app.db, settingsMark(key), answer as unknown as Record<string, unknown>);
      setData(answer);
      setError(null);
    } catch (failure) {
      setError(refusal(failure, needsConnection));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, spaceId, key, needsConnection]);

  useEffect(() => { void reload(); }, [reload]);

  return { data, error, reload };
}

/** The few `mast` fields read; `MastWire` is not imported (plan §2.1 SP). */
interface MastRead {
  mast: { spaceUrl: string; settingsHref: string | null; name: string; description: string; color: string | null; face: SpaceFace; canManage: boolean; personal: boolean; labels: MastLabels };
  identityCatalogue: IdentityCatalogue;
}

/** `SpaceMast::access()`'s shape (S5); `AccessWire` lives in the web bundle, so it is declared here. */
interface AccessRead {
  canManage: boolean;
  visibility: { value: string; choices: AccessRoleOption[] };
  members: AccessMember[];
  teams: AccessTeamGrant[];
  assignable: AccessCandidate[];
  grantableTeams: AccessTeamCandidate[];
  memberRoles: AccessRoleOption[];
  addMemberRoles: AccessRoleOption[];
  teamRoles: AccessRoleOption[];
  empty: { members: string; teams: string };
  lockedNote: string;
  labels: Pick<AccessRosterLabels, 'addMember' | 'addTeam' | 'role' | 'add' | 'removeMember' | 'revokeTeam'>;
}

/**
 * The index: General and Members for a non-personal board, then one row per
 * page the settings read lists — offline, only Sections (its rows are local).
 */
export function SpaceSettingsScreen({ tenantId, spaceId, onOpenPage }: {
  tenantId: number;
  spaceId: number;
  /** Push one page; `title` is the row's own label, for the page's header. */
  /** `glyph`: the row's own icon, which the page's header wears beside its name. */
  onOpenPage: (page: SpaceSettingsPage, title: string, glyph: IconName) => void;
}): React.ReactElement {
  const app = useApp();
  const words = mobileLabels(app.locale);
  const transport = app.offline ? null : app.transport;
  const settings = useSettingsRead(tenantId, spaceId);
  const [mast, setMast] = useState<MastRead['mast'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (transport === null) return;

    void read<MastRead>(transport, `spaces/${spaceId}/mast`)
      .then((answer) => setMast(answer.mast))
      .catch((failure: unknown) => setError(refusal(failure, words.needsConnection)));
  }, [transport, spaceId, words.needsConnection]);

  const rows: { page: SpaceSettingsPage; title: string; glyph: IconName }[] = [
    ...(transport !== null && mast !== null && !mast.personal ? [
      { page: 'general' as const, title: words.general, glyph: 'settings' as const },
      { page: 'members' as const, title: mast.labels.members, glyph: 'people' as const },
    ] : []),
    ...(settings.data?.tabs ?? [])
      .filter((tab) => transport !== null || tab.key === 'sections')
      // Space (duplicate, template, archive, delete) wore General's gear: it gets its own mark.
      .map((tab) => ({ page: tab.key, title: tab.label, glyph: tab.key === 'space' ? 'archive' as const : faGlyph(tab.icon) })),
  ];
  const failed = error ?? settings.error;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
      {transport === null ? <Muted>{words.needsConnection}</Muted> : null}
      {transport !== null && failed !== null && rows.length === 0 ? <Muted>{failed}</Muted> : null}
      <View style={styles.list}>
        {rows.map((row) => (
          <Pressable key={row.page} onPress={() => onOpenPage(row.page, row.title, row.glyph)} accessibilityRole="button" style={styles.row} testID={`space-settings-${row.page}`}>
            <Glyph name={row.glyph} size={ICON.inline} color={colour.inkSoft} />
            <Text style={[text.body, styles.rowLabel]}>{row.title}</Text>
            <Glyph name="forward" size={ICON.inline} color={colour.inkSoft} />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

/** One page: General and Members from the mast reads, every other page a pane. */
export function SpaceSettingsPageScreen(props: {
  tenantId: number;
  spaceId: number;
  page: SpaceSettingsPage;
  /** Off the board and everything over it: after an archive or a delete. */
  onLeave: () => void;
  /** A duplicate, once synced. */
  onOpenBoard: (board: { tenantId: number; spaceId: number }) => void;
}): React.ReactElement {
  return (
    <SpaceSettingsPhoneProvider value={PHONE}>
      {props.page === 'general' || props.page === 'members'
        ? <MastPage tenantId={props.tenantId} spaceId={props.spaceId} page={props.page} />
        : <PanePage {...props} page={props.page} />}
    </SpaceSettingsPhoneProvider>
  );
}

/** The panes' phone idiom; on iOS a dropdown is the system's own menu, its current choice ticked. */
const PHONE: SpaceSettingsPhone = Platform.OS === 'ios' ? {
  menu: ({ label, value, options, onChange, children }) => (
    <TitleMenu
      accessibilityLabel={label}
      groups={[{ key: 'choices', items: options.map((one) => ({ key: one.value, label: one.label, on: one.value === value, onPress: () => onChange(one.value) })) }]}
    >
      {children}
    </TitleMenu>
  ),
  actions: ({ label, items, children }) => (
    <TitleMenu accessibilityLabel={label} groups={[{ key: 'actions', items: items.map((one) => ({ ...one })) }]}>
      {children}
    </TitleMenu>
  ),
} : {};

/** General (the identity editor) and Members (the roster) — the S4 screen, one half each. */
function MastPage({ tenantId, spaceId, page }: { tenantId: number; spaceId: number; page: 'general' | 'members' }): React.ReactElement {
  const app = useApp();
  const words = mobileLabels(app.locale);
  const transport = app.offline ? null : app.transport;
  const [answer, setAnswer] = useState<MastRead | null>(null);
  const [access, setAccess] = useState<AccessRead | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  // General's Save, in the header — the editor's own foot sat below the whole icon picker.
  const [saveControl, setSaveControl] = useState<{ save: () => void; canSave: boolean } | null>(null);
  const navigation = useNavigation();

  useEffect(() => {
    if (transport === null) return;

    void read<MastRead>(transport, `spaces/${spaceId}/mast`)
      .then(setAnswer)
      .catch((failure: unknown) => setError(refusal(failure, words.needsConnection)));
    if (page === 'members') void read<AccessRead>(transport, `spaces/${spaceId}/access`).then(setAccess).catch(() => {});
  }, [transport, spaceId, page, words.needsConnection]);

  // ⚠️ Faces are fetched with the device's credential (`personPhotos.ts`); a stable list keeps the hook's effect quiet.
  const people = useMemo(() => [...(access?.members ?? []), ...(access?.assignable ?? [])], [access]);
  // The roster's `avatar` is the web's session-guarded route; the phone's bearer token reaches `/api/v1/people/{id}/photo`, with the same `?v=` cache key.
  const photoBase = app.pairing?.baseUrl ?? app.serverUrl;
  const apiPeople = useMemo(() => people.map((person) => (person.avatar
    ? { ...person, avatar: `${photoBase}/api/v1/people/${person.id}/photo${person.avatar.includes('?') ? person.avatar.slice(person.avatar.indexOf('?')) : ''}` }
    : person)), [people, photoBase]);
  const photos = usePersonPhotos(app.pairing, tenantId, apiPeople);
  const face = <T extends { id: number; avatar: string | null }>(person: T): T => ({ ...person, avatar: photos[person.id] ?? null });

  /** One write, then sync; a refusal's own sentence stays on screen. */
  const send = (path: string, body: Record<string, unknown>, then: () => void): void => {
    if (transport === null || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);

    void post(transport, tenantId, `spaces/${spaceId}/${path}`, body, mintIdempotencyKey(deviceRandomBytes))
      .then(async () => { await app.syncAfter(); then(); })
      .catch((failure: unknown) => setError(refusal(failure, words.needsConnection)))
      .finally(() => { sending.current = false; setBusy(false); });
  };

  const save = (draft: IdentityDraft): void => {
    const payload: Record<string, string | null> = { name: draft.name, description: draft.description, color: draft.color };

    if (draft.faceChoice === 'emoji') payload.icon_emoji = draft.emoji;
    if (draft.faceChoice === 'icon' && draft.icon !== null) payload.icon = draft.icon;
    // ⚠️ RE-READ AFTER THE WRITE: the editor is keyed on what the server now says.
    send('update', payload, () => { if (transport !== null) void read<MastRead>(transport, `spaces/${spaceId}/mast`).then(setAnswer).catch(() => {}); });
  };

  /** A roster write, then the roster re-read: a refusal (the sole-owner 422) stays on screen. */
  const rosterWrite = (path: string, body: Record<string, unknown>): void => send(path, body, () => {
    if (transport !== null) void read<AccessRead>(transport, `spaces/${spaceId}/access`).then(setAccess).catch(() => {});
  });

  const mast = answer?.mast;
  const manage = mast !== undefined && mast.canManage && !mast.personal;
  const saveLabel = mast?.labels.save;

  useLayoutEffect(() => {
    if (page !== 'general' || saveControl === null || !manage || saveLabel === undefined) return;

    // iOS: a bar item, in the system's glass (the Done style); Android: the word in the bar.
    navigation.setOptions(Platform.OS === 'ios'
      ? { unstable_headerRightItems: () => [{ type: 'button', label: saveLabel, accessibilityLabel: saveLabel, variant: 'done', tintColor: colour.accent, disabled: !saveControl.canSave, onPress: saveControl.save }] }
      : {
        headerRight: () => (
          <Pressable onPress={saveControl.save} disabled={!saveControl.canSave} hitSlop={8} accessibilityRole="button" accessibilityLabel={saveLabel} testID="space-identity-save">
            <Text style={[text.body, { color: saveControl.canSave ? colour.accentDeep : colour.faint, fontWeight: '600' }]}>{saveLabel}</Text>
          </Pressable>
        ),
      });
  }, [navigation, page, saveControl, manage, saveLabel]);

  return (
    <SharedTokens>
      <ScrollView style={styles.screen} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {transport === null ? <Muted>{words.needsConnection}</Muted> : null}
        {transport !== null && mast === undefined && error !== null ? <Muted>{error}</Muted> : null}
        {page === 'general' && mast !== undefined && !manage ? (
          <View style={styles.readOnly}>
            <Text style={text.title}>{mast.name}</Text>
            {mast.description !== '' ? <Text style={text.body}>{mast.description}</Text> : null}
          </View>
        ) : null}
        {page === 'general' && mast !== undefined && manage ? (
          <IdentityEditor
            autoFocus={false}
            key={`${mast.name}|${mast.description}|${mast.color}|${mast.face.emoji}|${mast.face.class}`}
            name={mast.name}
            description={mast.description}
            color={mast.color}
            face={mast.face}
            catalogue={answer?.identityCatalogue ?? null}
            picturePicker={null}
            onRemovePicture={() => send('icon/remove', {}, () => {})}
            onSave={save}
            onSaveControl={setSaveControl}
            busy={busy}
            error={error}
            labels={mast.labels}
            icon={icon}
            testID="space-identity"
          />
        ) : null}
        {page === 'members' && mast !== undefined && !mast.personal && access !== null ? (
          <AccessRoster
            key="loaded"
            canManage={access.canManage}
            visibilityValue={access.visibility.value}
            visibilityChoices={access.visibility.choices}
            members={access.members.map(face)}
            teams={access.teams}
            assignable={access.assignable.map(face)}
            grantableTeams={access.grantableTeams}
            memberRoles={access.memberRoles}
            addMemberRoles={access.addMemberRoles}
            teamRoles={access.teamRoles}
            emptyMembers={access.empty.members}
            emptyTeams={access.empty.teams}
            lockedNote={access.lockedNote}
            // The Share page is the phone's way to publish; the footer's browser button is the web's.
            manageHref={null}
            busy={busy}
            error={error}
            labels={{ whoCanSee: mast.labels.whoCanSee, members: mast.labels.members, teams: mast.labels.teams, copyLink: mast.labels.copyLink, publishManage: mast.labels.publishManage, ...access.labels }}
            onVisibility={(value) => rosterWrite('visibility', { visibility: value })}
            onAddMember={(id, role) => rosterWrite('members', { admin_id: id, role })}
            onMemberRole={(id, role) => rosterWrite('members', { admin_id: id, role })}
            onRemoveMember={(id) => rosterWrite('members/remove', { admin_id: id })}
            onAddTeam={(id, role) => rosterWrite('teams', { team_id: id, role })}
            onTeamRole={(id, role) => rosterWrite('teams', { team_id: id, role })}
            onRevokeTeam={(id) => rosterWrite('teams/remove', { team_id: id })}
            onCopyLink={() => { void Share.share({ message: `${app.serverUrl}${mast.spaceUrl}` }); }}
            onNavigate={(href) => openHref(href, app.serverUrl)}
            icon={rosterIcon}
            testID="space-access"
          />
        ) : null}
      </ScrollView>
    </SharedTokens>
  );
}

type PaneProps = { tenantId: number; spaceId: number; page: SpaceSettingsTabKey; onLeave: () => void; onOpenBoard: (board: { tenantId: number; spaceId: number }) => void };

/** A pane page: the settings read first (or this session's last one, offline — Sections only). */
function PanePage(props: PaneProps): React.ReactElement {
  const app = useApp();
  const words = mobileLabels(app.locale);
  const { data, error, reload } = useSettingsRead(props.tenantId, props.spaceId);
  const usable = data !== null && (!app.offline || props.page === 'sections');

  return (
    <SharedTokens>
      {usable ? <PaneHost {...props} data={data} reload={reload} /> : (
        <View style={[styles.screen, styles.body]}>
          {app.offline ? <Muted>{words.needsConnection}</Muted> : error !== null ? <Muted>{error}</Muted> : null}
        </View>
      )}
    </SharedTokens>
  );
}

/** A section's local row as the pane draws it. */
function sectionRow(row: { id: number; name: string; is_done_section: number | boolean; color?: string | null; description?: string | null }, fallback: string): SectionRow {
  return {
    id: row.id, name: row.name, isDone: !!row.is_done_section, description: (row.description ?? '').trim(),
    colour: row.color ? { hex: row.color, colored: true } : { hex: fallback, colored: false },
  };
}

function PaneHost({ tenantId, spaceId, page, data, reload, onLeave, onOpenBoard }: PaneProps & { data: SpaceSettingsData; reload: () => Promise<void> }): React.ReactElement {
  const app = useApp();
  const words = mobileLabels(app.locale);
  const cancel = taskDetailLabels(app.locale).confirmCancel;
  const transport = app.offline ? null : app.transport;
  const [notice, setNotice] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const local = useView((held) => storedSections(held.db, tenantId, spaceId), [tenantId, spaceId]);
  const canEditSections = useView((held) => canEditBoard(held.db, tenantId, spaceId), [tenantId, spaceId]) === true;

  // O19's rule: the read withholds an owner's address; it is read on demand, into state only, never kept.
  useEffect(() => {
    setAddress(null);
    if (page !== 'share' || transport === null || data.publication === null) return undefined;
    let live = true;

    void read<{ publication: { url: string } | null }>(transport, `spaces/${spaceId}/publication`)
      .then(({ publication }) => { if (live && publication !== null) setAddress(publication.url); })
      .catch(() => {});

    return () => { live = false; };
  }, [page, transport, spaceId, data]);

  // ⚠️ ONE MEMO PER ARRAY: the handlers re-seed their copy whenever a prop's identity changes.
  const sections = useMemo(() => (local ?? []).map((row) => sectionRow(row, data.defaultColour)), [local, data.defaultColour]);
  const publication = useMemo(() => (data.publication === null ? null : { ...data.publication, url: address ?? '' }), [data.publication, address]);
  const shown = useMemo<SpaceSettingsData>(() => ({ ...data, sections, publication }), [data, sections, publication]);

  /** A section path is a queued command (offline too); any other, a bearer post to its mirror. */
  const wrote = async (path: string, body: Record<string, unknown> = {}): Promise<Wrote> => {
    if (/^\/(sections\/|spaces\/\d+(?:-[^/]*)?\/sections)/.test(path)) {
      try {
        // The stored row, not the drawn one: `/update` sends only what differs from it, and a read may still be in flight.
        const was = await app.db.get<{ name: string; is_done_section: number }>(
          'select name, is_done_section from sections where tenant_id = ? and id = ?', [tenantId, Number(/^\/sections\/(\d+)\//.exec(path)?.[1])]);

        for (const one of sectionCommand(path, body, was ? { name: was.name, isDone: !!was.is_done_section } : undefined)) {
          await append(app.db, { tenantId, type: one.type, args: one.args });
        }
        app.touch();

        return { ok: true, body: {} };
      } catch {
        // ponytail: a section made offline has a `-seq` id no path names; it edits once it has synced.
        return { ok: false, error: data.text.warn.saveFailed };
      }
    }

    if (transport === null) return { ok: false, error: words.needsConnection };

    try {
      const rows = { labels: data.labels.map((one) => one.id), fields: data.fields.map((one) => one.id) };
      const answer = await post(transport, tenantId, spaceMirrorPath(spaceId, path, rows).replace(/^\/api\/v1\//, ''), body, mintIdempotencyKey(deviceRandomBytes));

      void app.syncAfter();

      return { ok: true, body: answer };
    } catch (failure) {
      return { ok: false, error: refusal(failure, words.needsConnection) };
    }
  };

  const confirm = (request: SettingsConfirm): void => {
    const detail = [request.body, ...(request.costs ?? [])].filter((line) => line !== undefined && line !== '').join('\n');

    Alert.alert(request.title, detail === '' ? undefined : detail, [
      { text: cancel, style: 'cancel', onPress: request.onCancel },
      { text: request.confirm ?? request.title, style: request.danger ? 'destructive' : 'default', onPress: request.onConfirm },
    ], { cancelable: true, onDismiss: request.onCancel });
  };

  /** A success is a line on the page; a refusal is said aloud, then the page and the store catch up. */
  const flash = (message: string, status: 'success' | 'danger'): void => {
    if (status === 'success') { setNotice(message); return; }
    Alert.alert(message);
    void reload();
    void app.syncAfter();
  };

  const handlers = useSpaceSettingsHandlers(shown, {
    wrote, confirm, flash, reload,
    onDeleted: onLeave,
    onDuplicated: (made) => {
      if (made.id === undefined) return;
      const board = { tenantId, spaceId: made.id };

      void app.syncAfter().then(() => onOpenBoard(board));
    },
  });
  const view = handlers.view;
  const shownData = handlers.data;

  /** The phone's own ask before an archive (S4), then off the board. */
  const archive = (): void => {
    Alert.alert(words.archiveSpaceConfirm, undefined, [
      { text: cancel, style: 'cancel' },
      { text: words.habitsArchive, style: 'destructive', onPress: () => {
        void wrote(`/spaces/${spaceId}/archive`).then((result) => { if (result.ok) onLeave(); else flash(result.error, 'danger'); });
      } },
    ]);
  };

  const colours = {
    openColour: view.openColour, onColourOpen: view.onColourOpen, onColourClose: view.onColourClose, colourText: shownData.text.colour,
    palette: shownData.palette, defaultColour: shownData.defaultColour, caps: shownData.caps, icon: paneIcon,
    // The web's `CustomColourInput`, as a hex field.
    renderCustom: (hex: string, onPick: (hex: string) => void) => <CustomColour hex={hex} label={shownData.text.colour.custom} onPick={onPick} />,
  };
  let pane: React.ReactElement;

  switch (page) {
    case 'sections':
      pane = (
        <SectionsPane {...colours} rows={shownData.sections} canEdit={canEditSections} text={shownData.text.sections} editingNote={view.editingNote}
          draft={view.sectionsDraft} resetKey={view.sectionsDraftResetKey} onMove={view.onSectionMove} onRename={view.onSectionRename}
          onColour={view.onSectionColour} onToggleDone={view.onSectionToggleDone} onDelete={view.onSectionDelete} onNoteOpen={view.onSectionNoteOpen}
          onNoteSave={view.onSectionNoteSave} onNoteCancel={view.onSectionNoteCancel} onDraft={view.onSectionsDraft} onAdd={view.onSectionAdd} testID="space-settings-sections" />
      );
      break;
    case 'labels':
      pane = (
        <LabelsPane {...colours} rows={shownData.labels} canEdit={shownData.canEdit} text={shownData.text.labels} draft={view.labelsDraft} resetKey={view.labelsDraftResetKey}
          onRename={view.onLabelRename} onColour={view.onLabelColour} onDelete={view.onLabelDelete} onDraft={view.onLabelsDraft} onAdd={view.onLabelAdd} testID="space-settings-labels" />
      );
      break;
    case 'fields':
      pane = (
        <FieldsPane {...colours} rows={shownData.fields} templates={shownData.fieldTemplates} fieldTypes={shownData.fieldTypes} canEdit={shownData.canEdit}
          draft={view.fieldsDraft} text={shownData.text.fields} needsChoicesText={shownData.text.warn.needsChoices} draftResetKey={view.fieldsDraftResetKey}
          choicesResetKeys={view.fieldChoicesResetKeys} onRename={view.onFieldRename} onChoices={view.onFieldChoices} onDelete={view.onFieldDelete}
          onTemplate={view.onFieldTemplate} onDraft={view.onFieldsDraft} onAdd={view.onFieldAdd} testID="space-settings-fields" />
      );
      break;
    case 'tabs':
      pane = <ViewTabsPane rows={shownData.viewTabs} text={shownData.text.viewTabs} icon={paneIcon} onToggle={view.onViewTabToggle} testID="space-settings-viewtabs" />;
      break;
    case 'share':
      pane = (
        <SharePane publication={shownData.publication} views={shownData.publishViews} draft={view.shareDraft} busy={view.shareBusy} text={shownData.text.share}
          titlePlaceholder={shownData.space.name} caps={shownData.caps} urlDomId="space-settings-share-url" passphraseResetKey={view.sharePassphraseResetKey}
          icon={paneIcon} onDraft={view.onShareDraft} onSave={view.onShareSave} onRegenerate={view.onShareRegenerate} onRevoke={view.onShareRevoke}
          // Handed to the OS sheet; never stored or logged.
          onCopy={() => { const url = shownData.publication?.url; if (url) void Share.share({ message: url, url }); }}
          onOpenLink={(url) => { void Linking.openURL(url); }}
          testID="space-settings-share" />
      );
      break;
    default:
      pane = (
        <SpacePane archived={shownData.space.archived} canSeed={shownData.canManage && !shownData.space.isPersonal && !shownData.space.isDemo && !shownData.space.archived}
          text={shownData.text.space} icon={paneIcon} onArchive={archive} onRestore={view.onSpaceRestore} onDelete={view.onSpaceDelete}
          onDuplicate={view.onSpaceDuplicate} onSaveTemplate={view.onSpaceSaveTemplate} testID="space-settings-space" />
      );
  }

  return (
    <CoarsePointerProvider coarse>
      <ScrollView style={styles.screen} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {app.offline && page !== 'sections' ? <Muted>{words.needsConnection}</Muted> : null}
        {notice !== null ? <Muted>{notice}</Muted> : null}
        {/* `renderGen`: every name field is seeded once, so a refused rename comes back through a remount. */}
        <View key={handlers.renderGen}>{pane}</View>
      </ScrollView>
    </CoarsePointerProvider>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A typed `#rrggbb`, picked once it is one. */
function CustomColour({ hex, label, onPick }: { hex: string; label: string; onPick: (hex: string) => void }): React.ReactElement {
  const [typed, setTyped] = useState(hex);
  const pick = (): void => { const value = typed.trim(); if (HEX.test(value)) onPick(value.toLowerCase()); };

  return (
    <TextInput value={typed} onChangeText={setTyped} onSubmitEditing={pick} onBlur={pick} accessibilityLabel={label}
      placeholder="#rrggbb" placeholderTextColor={colour.faint} autoCapitalize="none" autoCorrect={false} maxLength={7}
      style={[text.body, styles.hex]} testID="space-settings-colour-custom" />
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  // The floating tab bar draws over the last rows otherwise.
  body: { padding: space.lg, gap: space.lg, paddingBottom: RAIL_CLEARANCE },
  readOnly: { gap: space.sm },
  list: { gap: 0 },
  row: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md, paddingVertical: space.md },
  rowLabel: { flex: 1 },
  hex: { minWidth: 96, borderWidth: 1, borderColor: colour.lineStrong, borderRadius: 8, paddingHorizontal: space.sm, paddingVertical: space.xs, color: colour.ink },
}));
