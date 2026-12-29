/**
 * A5 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: a board's
 * Settings and its masthead — the web's own containers (`SpaceSettingsPanes`,
 * `MastHostCore`) over `/api/v1/spaces/{id}/…`. Every write names the board
 * on screen; the published address is shown once and never kept; delete,
 * duplicate and every write wake sync; offline greys; a viewer reads.
 *
 * `SpaceSettingsView` (Tier A, covered by `packages/ui`'s own suite) is
 * stood in for by a recorder, as the web's `SpaceSettings.test.tsx` does:
 * what is under test is the container and its wire.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { httpTransport } from '@piju/core/wire/transport';
import { DesktopTheme } from '../../DesktopTheme';
import { DesktopWork } from '../DesktopWork';
import { settingsTransport } from '../Settings';
import { SpaceSettingsHost, peekSpaceSettingsCache } from '../SpaceSettingsHost';
import { spaceMirrorPath, spaceSender, writeResult } from '../spaceWire';
import { forgetSettings } from '../settingsCache';
import { ConfirmSlot } from '../../chrome/ConfirmSlot';
import { localDb, MY_BOARD, TODAY } from '../../views/__tests__/fixture';
import { setSectionDone } from '@piju/core/actions/write';
import type { DesktopCommand } from '../../actions/commands';
import { flash } from '../../../../../resources/js/web/seams';

const { captured } = vi.hoisted(() => ({ captured: { current: null as null | Record<string, any> } }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));
vi.mock('../../../../../resources/js/web/seams', async (original) => ({ ...(await original<Record<string, unknown>>()), flash: vi.fn() }));
vi.mock('@piju/ui/components/app/spaceSettings/SpaceSettingsView', () => ({
  SpaceSettingsView: (props: Record<string, any>) => {
    captured.current = props;
    return <div data-testid="space-settings-view">{props.data.tabs.map((tab: { key: string }) => tab.key).join(',')}</div>;
  },
}));

const GALA = 10;
const TENANT = 1;
const keys = (names: string[]) => Object.fromEntries(names.map(name => [name, name]));

const TEXT = {
  page: { settings: 'Settings', back: 'Space' },
  confirm: keys(['section', 'sectionCost', 'label', 'labelCost', 'field', 'fieldCost', 'space', 'spaceBody', 'choicesGone', 'choicesGoneBody', 'choicesGoneGo']),
  warn: { saveFailed: 'Could not save', needsChoices: 'Needs choices' },
  share: keys(['saved', 'regenerated', 'revoked', 'regenerateConfirm', 'regenerateGo', 'revokeConfirm', 'revokeGo', 'neverSeen', 'copied', 'copyFailed']),
  space: { templateSaved: 'Template saved' },
  colour: { custom: 'Custom' },
};
(TEXT.confirm as Record<string, string>).go = 'Go ahead';

const tabs = (manage: boolean) => [
  { key: 'sections', label: 'Sections', icon: 'fa-table-columns' },
  { key: 'labels', label: 'Labels', icon: 'fa-tag' },
  { key: 'fields', label: 'Fields', icon: 'fa-list-check' },
  ...(manage ? [{ key: 'tabs', label: 'Tabs', icon: 'x' }, { key: 'share', label: 'Share', icon: 'x' }, { key: 'space', label: 'Space', icon: 'x' }] : []),
];

function settings(over: { manage?: boolean; archived?: boolean } = {}) {
  const manage = over.manage ?? true;
  return {
    space: { id: GALA, name: 'Gala', isPersonal: false, isDemo: false, archived: over.archived ?? false },
    backHref: '/spaces/10-gala', crumb: 'Gala', visibilityLabel: 'Team', canEdit: manage, canManage: manage, tabs: tabs(manage),
    sections: [{ id: 100, name: 'To do', colour: { hex: '#667eea', colored: false }, isDone: false, description: '' }],
    labels: [{ id: 31, name: 'Urgent', colour: { hex: '#ff0000', colored: null } }],
    fields: [{ id: 41, name: 'Budget', type: 'text', typeLabel: 'Text', isSelect: false, choices: [] }],
    fieldTypes: [{ value: 'text', label: 'Text' }], fieldTemplates: [],
    viewTabs: [{ key: 'board', label: 'Board', icon: 'x', fixed: false, on: true }, { key: 'files', label: 'Files', icon: 'x', fixed: false, on: false }],
    // ⚠️ A server that DID send the address: the host must still never keep it.
    publication: { url: 'https://web.piju.app/p/STANDING', view: 'board', title: '', showAssignees: false, showCompleted: false, locked: false, seen: 'Never seen' },
    publishViews: [{ value: 'board', label: 'Board' }], palette: [], defaultColour: '#667eea',
    caps: { sectionName: 120, labelName: 60, fieldName: 60, choiceLabel: 60, publishTitle: 120, passphrase: 200, templateName: 120, templateDescription: 500 },
    text: TEXT,
  };
}

const MAST_LABELS = keys(['iconAndColour', 'spaceName', 'spaceDescription', 'descriptionPlaceholder', 'colour', 'colourCustom', 'icon', 'faceIcon', 'faceEmoji',
  'facePicture', 'emojiOwn', 'emojiNone', 'search', 'searchNone', 'pictureChoose', 'pictureRemove', 'save', 'access', 'whoCanSee', 'members', 'teams',
  'copyLink', 'publishManage', 'settings', 'spaces', 'pin', 'unpin', 'saveFailed']);

function mast(manage: boolean) {
  const web = 'https://web.piju.app';
  return {
    mast: {
      spaceId: GALA, spaceUrl: '/spaces/10-gala', name: 'Gala', description: '', face: { kind: 'class', class: 'fas fa-star', emoji: null, url: null },
      color: '#aa3355', personal: false, personalMine: false, canManage: manage, workspace: null, bin: null,
      audience: { word: 'Team', label: 'Who can see', glyph: 'fas fa-users', count: 2, countLabel: '2 people', faces: [] },
      personalNote: null, pin: { on: false, label: 'Pin', endpoint: `${web}/spaces/10/pin` },
      settingsHref: manage ? '/spaces/10-gala/settings' : null, back: { href: '/spaces', label: 'Spaces' }, quickAdd: null,
      writes: {
        update: `${web}/spaces/10/update`, icon: `${web}/spaces/10/icon`, iconRemove: `${web}/spaces/10/icon/remove`, visibility: `${web}/spaces/10/visibility`,
        members: `${web}/spaces/10/members`, membersRemove: `${web}/spaces/10/members/remove`, teams: `${web}/spaces/10/teams`, teamsRemove: `${web}/spaces/10/teams/remove`,
      },
      labels: MAST_LABELS,
    },
    identityCatalogue: { colours: [], icons: [], emoji: [], picture: { accept: 'image/png', maxMb: 2, px: 256, hint: '' } },
  };
}

function access(manage: boolean) {
  return {
    canManage: manage, visibility: { value: 'private', choices: [{ value: 'private', label: 'Only members' }, { value: 'team', label: 'The team' }] },
    members: [{ id: 1, name: 'Ale', initials: 'A', avatar: null, role: 'owner', roleLabel: 'Owner', locked: true }], teams: [],
    assignable: [], grantableTeams: [], memberRoles: [{ value: 'owner', label: 'Owner' }], addMemberRoles: [{ value: 'editor', label: 'Editor' }],
    teamRoles: [], empty: { members: 'Nobody', teams: 'No team' }, lockedNote: '',
    labels: keys(['addMember', 'addTeam', 'role', 'add', 'removeMember', 'revokeTeam']),
  };
}

type Sent = { path: string; method: string; body: unknown };

function wire(options: { manage?: boolean; answer?: (path: string, method: string) => Response | undefined } = {}) {
  const manage = options.manage ?? true;
  const sent: Sent[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    sent.push({ path, method, body: init.body ? JSON.parse(init.body as string) : undefined });
    const custom = options.answer?.(path, method);
    if (custom) return custom;
    if (method === 'GET' && path === `/api/v1/spaces/${GALA}/settings`) return new Response(JSON.stringify(settings({ manage })));
    if (method === 'GET' && path === `/api/v1/spaces/${GALA}/mast`) return new Response(JSON.stringify(mast(manage)));
    if (method === 'GET' && path === `/api/v1/spaces/${GALA}/access`) return new Response(JSON.stringify(access(manage)));
    if (method === 'POST' && path.endsWith('/publish')) {
      return new Response(JSON.stringify({ success: true, publication: { url: 'https://web.piju.app/p/ONCE', view: 'board', title: null,
        showAssignees: false, showCompleted: false, locked: false, lastViewedAt: null } }));
    }
    if (method === 'POST' && path.endsWith('/duplicate')) {
      return new Response(JSON.stringify({ success: true, space_id: 91, space: { id: 91, name: 'Gala copy', href: '/spaces/91-gala-copy' } }));
    }
    if (method === 'POST') return new Response(JSON.stringify({ success: true }));
    return new Response('{}', { status: 404 });
  });
  const bare = httpTransport({ baseUrl: 'https://web.piju.app', token: 'tok', fetch: fetch as never });
  return { sent, fetch, bare, transport: settingsTransport(bare, vi.fn()) };
}

const posts = (sent: Sent[]) => sent.filter(one => one.method === 'POST').map(one => [one.path, one.body]);
const gets = (sent: Sent[], path: string) => sent.filter(one => one.method === 'GET' && one.path === path).length;
const view = () => captured.current!;

let accounts = 0;
beforeEach(() => { accounts += 1; captured.current = null; });
afterEach(() => { cleanup(); vi.mocked(openUrl).mockClear(); forgetSettings(); });

describe('the path map', () => {
  it('maps every web write to its mirror, for the board on screen', () => {
    const rows = { labels: [31], fields: [41] };
    for (const tail of ['labels', 'fields', 'fields/template', 'fields/reorder', 'tabs', 'publish', 'publish/regenerate', 'publish/delete', 'archive',
      'restore', 'delete', 'duplicate', 'template', 'update', 'icon', 'icon/remove', 'visibility', 'members', 'members/remove', 'teams', 'teams/remove']) {
      expect(spaceMirrorPath(GALA, `/spaces/${GALA}/${tail}`, rows)).toBe(`/api/v1/spaces/${GALA}/${tail}`);
    }
    // The masthead's own: absolute, with the board's slug.
    expect(spaceMirrorPath(GALA, 'https://web.piju.app/spaces/10-gala/update')).toBe('/api/v1/spaces/10/update');
    expect(spaceMirrorPath(GALA, '/labels/31/update', rows)).toBe('/api/v1/labels/31/update');
    expect(spaceMirrorPath(GALA, '/labels/31/delete', rows)).toBe('/api/v1/labels/31/delete');
    expect(spaceMirrorPath(GALA, '/fields/41/update', rows)).toBe('/api/v1/fields/41/update');
    expect(spaceMirrorPath(GALA, '/fields/41/delete', rows)).toBe('/api/v1/fields/41/delete');
  });

  it('refuses another board, a row the board did not list, and what it does not mirror', () => {
    const rows = { labels: [31], fields: [41] };
    expect(() => spaceMirrorPath(GALA, '/spaces/99/archive', rows)).toThrow();
    expect(() => spaceMirrorPath(GALA, 'https://web.piju.app/spaces/99-other/update', rows)).toThrow();
    expect(() => spaceMirrorPath(GALA, '/labels/77/update', rows)).toThrow();
    expect(() => spaceMirrorPath(GALA, '/fields/31/delete', rows)).toThrow();
    // Sections are queued commands, the pin too.
    expect(() => spaceMirrorPath(GALA, `/spaces/${GALA}/sections`, rows)).toThrow();
    expect(() => spaceMirrorPath(GALA, '/sections/100/update', rows)).toThrow();
    expect(() => spaceMirrorPath(GALA, `/spaces/${GALA}/pin`, rows)).toThrow();
  });

  it('never sends a refused path, and reads a read-only pairing\'s 403 as such', async () => {
    const { fetch, transport } = wire();
    const send = spaceSender(transport, GALA);
    expect(await send('/spaces/99/delete', {})).toEqual({ kind: 'refused', error: null, body: {} });
    expect(fetch).not.toHaveBeenCalled();
    expect(writeResult(403, {})).toMatchObject({ kind: 'refused', error: 'This device was paired to read only, so it cannot change settings.' });
    expect(writeResult(422, { errors: { name: ['Too long.'] } })).toMatchObject({ kind: 'refused', error: 'Too long.' });
    expect(writeResult(200, { success: true, x: 1 })).toEqual({ kind: 'ok', body: { success: true, x: 1 } });
  });
});

function host(transport: ReturnType<typeof wire>['transport'], extra: Partial<Parameters<typeof SpaceSettingsHost>[0]> = {}) {
  const props = { account: `a${accounts}`, transport, online: true, spaceId: GALA, onClose: vi.fn(), onSaved: vi.fn(), onDeleted: vi.fn(), onDuplicated: vi.fn(), ...extra };
  const drawn = render(<DesktopTheme><SpaceSettingsHost {...props} /><ConfirmSlot /></DesktopTheme>);
  return { props, drawn, again: (more: Partial<typeof props>) => drawn.rerender(<DesktopTheme><SpaceSettingsHost {...props} {...more} /><ConfirmSlot /></DesktopTheme>) };
}

const confirm = async () => fireEvent.click(within(await screen.findByTestId('desktop-delete-confirm')).getByText('Go ahead'));

describe('a board\'s Settings', () => {
  it('draws the Sections tab once it can queue, and sends colour and done as commands — never over the wire', async () => {
    const { sent, transport } = wire();
    const db = await localDb();
    // The queue predicts the done flip into `sections`; the host re-reads it on the next revision.
    const onCommand = vi.fn(async (command: DesktopCommand) => {
      if (command.type === 'section.done') await setSectionDone(db, TENANT, command.sectionId, command.isDone);
      return null;
    });
    const { again } = host(transport, { tenantId: TENANT, onCommand, db, revision: 0 });
    expect((await screen.findByTestId('space-settings-view')).textContent).toBe('sections,labels,fields,tabs,share,space');
    // The store's rows, not the server read's one: 102 is a done section there.
    await waitFor(() => expect(view().data.sections.map((row: { id: number }) => row.id)).toEqual([100, 101, 102]));
    expect(view().data.sections[2]).toEqual({ id: 102, name: 'Done', colour: { hex: '#667eea', colored: false }, isDone: true, description: '' });

    await act(async () => { view().onSectionColour(100, { hex: '#3b82f6', colored: true }); });
    await act(async () => { view().onSectionToggleDone(100); });

    expect(onCommand).toHaveBeenCalledWith({ type: 'section.colour', tenantId: TENANT, sectionId: 100, color: '#3b82f6' });
    expect(onCommand).toHaveBeenCalledWith({ type: 'section.done', tenantId: TENANT, sectionId: 100, isDone: true });
    expect(posts(sent).filter(([path]) => String(path).includes('/sections'))).toEqual([]);
    again({ revision: 1 });
    await waitFor(() => expect(view().data.sections[0].isDone).toBe(true));
  });

  it('queues an edit to an unsent section, and a refusal is ONE toast — the pane\'s, in the queue\'s words', async () => {
    const { transport } = wire();
    const db = await localDb();
    await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (?, -7, ?, 'New', 'z', 0)", [TENANT, GALA]);
    const onCommand = vi.fn(async () => 'Held by the queue');
    host(transport, { tenantId: TENANT, onCommand, db, revision: 0 });
    await waitFor(() => expect(view().data.sections.map((row: { id: number }) => row.id)).toContain(-7));
    vi.mocked(flash).mockClear();

    await act(async () => { view().onSectionColour(-7, { hex: '#3b82f6', colored: true }); });

    expect(onCommand).toHaveBeenCalledWith({ type: 'section.colour', tenantId: TENANT, sectionId: -7, color: '#3b82f6' });
    expect(vi.mocked(flash).mock.calls).toEqual([['Held by the queue', 'danger']]);
  });

  it('loads through the bearer GET, without the Sections pane or the published address', async () => {
    const { sent, transport } = wire();
    host(transport);
    expect((await screen.findByTestId('space-settings-view')).textContent).toBe('labels,fields,tabs,share,space');
    expect(gets(sent, `/api/v1/spaces/${GALA}/settings`)).toBe(1);
    expect(view().data.publication.url).toBe('');
    expect(peekSpaceSettingsCache(`a${accounts}:${GALA}`)!.publication!.url).toBe('');
    // Share offers the browser, on the web's own Share tab.
    view().shareAddressElsewhere.onPress();
    expect(openUrl).toHaveBeenCalledWith(`https://web.piju.app/spaces/${GALA}/settings#tasks-publish-url`);
  });

  it('sends each pane\'s writes to its mirror, naming this board, and wakes sync after each', async () => {
    const { sent, transport } = wire();
    const { props } = host(transport);
    await screen.findByTestId('space-settings-view');
    await act(async () => { view().onLabelsDraft({ name: 'New' }); });
    await act(async () => { view().onLabelAdd(); });
    await act(async () => { view().onLabelRename(31, 'Very urgent'); });
    await act(async () => { view().onFieldRename(41, 'Cost'); });
    await act(async () => { view().onFieldTemplate('budget'); });
    await act(async () => { view().onViewTabToggle('files'); });
    await act(async () => { await view().onSpaceSaveTemplate({ name: 'Gala kit', description: '', parts: ['sections'] }); });
    await act(async () => { view().onSpaceArchive(); });
    await act(async () => { view().onSpaceRestore(); });
    await act(async () => { view().onLabelDelete(31); });
    await confirm();
    await waitFor(() => expect(posts(sent)).toEqual([
      [`/api/v1/spaces/${GALA}/labels`, { name: 'New', color: '#667eea' }],
      ['/api/v1/labels/31/update', { name: 'Very urgent', color: '#ff0000' }],
      ['/api/v1/fields/41/update', { name: 'Cost' }],
      [`/api/v1/spaces/${GALA}/fields/template`, { template: 'budget' }],
      [`/api/v1/spaces/${GALA}/tabs`, { tabs: ['board', 'files'] }],
      [`/api/v1/spaces/${GALA}/template`, { name: 'Gala kit', parts: ['sections'] }],
      [`/api/v1/spaces/${GALA}/archive`, {}],
      [`/api/v1/spaces/${GALA}/restore`, {}],
      ['/api/v1/labels/31/delete', {}],
    ]));
    expect(props.onSaved).toHaveBeenCalledTimes(9);
    // Each structural write re-read the board's settings.
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/settings`)).toBe(7));
  });

  it('shows the published address once, after publishing, and never keeps it', async () => {
    const { transport } = wire();
    host(transport);
    await screen.findByTestId('space-settings-view');
    await act(async () => { view().onShareSave(); });
    await waitFor(() => expect(view().data.publication.url).toBe('https://web.piju.app/p/ONCE'));
    expect(JSON.stringify(peekSpaceSettingsCache(`a${accounts}:${GALA}`))).not.toContain('ONCE');
    // The next re-read (any structural write) and it is gone again.
    await act(async () => { view().onSpaceArchive(); });
    await waitFor(() => expect(view().data.publication.url).toBe(''));
  });

  it('an owner reads the existing address into Share, copies it, and never publishes or keeps it', async () => {
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const { sent, transport } = wire({ answer: (path, method) => method === 'GET' && path === `/api/v1/spaces/${GALA}/publication`
      ? new Response(JSON.stringify({ publication: { url: 'https://web.piju.app/p/EXISTING' } })) : undefined });
    host(transport);
    await screen.findByTestId('space-settings-view');
    await waitFor(() => expect(view().data.publication.url).toBe('https://web.piju.app/p/EXISTING'));
    await act(async () => { view().onShareCopy(); });
    expect(write).toHaveBeenCalledWith('https://web.piju.app/p/EXISTING');
    expect(posts(sent)).toEqual([]);
    expect(JSON.stringify(peekSpaceSettingsCache(`a${accounts}:${GALA}`))).not.toContain('EXISTING');
  });

  it('asks for no address on the personal board, a viewer\'s, or a board never published', async () => {
    const asked = (sent: Sent[]) => gets(sent, `/api/v1/spaces/${GALA}/publication`);
    const none = wire({ answer: (path, method) => method === 'GET' && path === `/api/v1/spaces/${GALA}/settings`
      ? new Response(JSON.stringify({ ...settings(), publication: null })) : undefined });
    host(none.transport);
    await screen.findByTestId('space-settings-view');
    expect(asked(none.sent)).toBe(0);
    cleanup();
    const personal = wire({ answer: (path, method) => method === 'GET' && path === `/api/v1/spaces/${GALA}/settings`
      ? new Response(JSON.stringify({ ...settings(), space: { ...settings().space, isPersonal: true } })) : undefined });
    host(personal.transport, { account: 'personal' });
    await screen.findByTestId('space-settings-view');
    expect(asked(personal.sent)).toBe(0);
  });

  it('deletes after the web\'s own question, then leaves; a duplicate hands on the copy', async () => {
    const { sent, transport } = wire();
    const { props } = host(transport);
    await screen.findByTestId('space-settings-view');
    await act(async () => { view().onSpaceDelete(); });
    expect(posts(sent)).toEqual([]);
    await confirm();
    await waitFor(() => expect(props.onDeleted).toHaveBeenCalledTimes(1));
    expect(posts(sent)).toEqual([[`/api/v1/spaces/${GALA}/delete`, {}]]);
    await act(async () => { view().onSpaceDuplicate({ name: 'Gala copy', parts: ['sections'], copyAccess: false }); });
    await waitFor(() => expect(props.onDuplicated).toHaveBeenCalledWith({ id: 91, href: '/spaces/91-gala-copy' }));
    expect(props.onSaved).toHaveBeenCalledTimes(2);
  });

  // Item 5a — the web's own first focus (`ConfirmDialogHost.tsx`): a danger
  // question focuses Cancel (the safe button), not Confirm.
  it('the delete question opens focused on Cancel, the safe button', async () => {
    const { transport } = wire();
    host(transport);
    await screen.findByTestId('space-settings-view');
    await act(async () => { view().onSpaceDelete(); });
    await screen.findByTestId('desktop-delete-confirm');
    expect(document.activeElement).toBe(screen.getByTestId('desktop-delete-confirm-cancel'));
    // Answered, not left pending — `confirmStore.ts`'s "one question at a
    // time" rule would otherwise refuse the next test's own `askConfirm()`.
    fireEvent.click(screen.getByTestId('desktop-delete-confirm-cancel'));
  });

  // Item 5c — a request counter: a slow read that started FIRST must not
  // overwrite a faster one that started SECOND and answered first.
  it('a slower earlier read does not overwrite a faster later one', async () => {
    const deferredResponse = (): { promise: Promise<Response>; resolve: (r: Response) => void } => {
      let resolve!: (r: Response) => void;
      const promise = new Promise<Response>(r => { resolve = r; });
      return { promise, resolve };
    };
    const slow = deferredResponse();
    const fast = deferredResponse();
    let calls = 0;
    const { transport } = wire({
      answer: (path, method) => {
        if (method !== 'GET' || path !== `/api/v1/spaces/${GALA}/settings`) return undefined;
        calls += 1;
        return (calls === 1 ? slow.promise : fast.promise) as unknown as Response;
      },
    });
    const { again } = host(transport);
    expect(calls).toBe(1);
    // Toggling online off then on again fires a second read (`online`'s own
    // effect dep) — the same shape the "offline: the last read…" test below
    // uses, without waiting for the first to answer.
    again({ online: false });
    again({ online: true });
    await waitFor(() => expect(calls).toBe(2));

    fast.resolve(new Response(JSON.stringify(settings({ manage: true }))));
    await waitFor(() => expect(view().data.crumb).toBe('Gala'));
    // The FIRST request answers last, with a DIFFERENT crumb — proving which one wins.
    slow.resolve(new Response(JSON.stringify({ ...settings({ manage: true }), crumb: 'Stale' })));
    await new Promise(r => setTimeout(r, 0));
    expect(view().data.crumb).toBe('Gala');
  });

  it('a viewer reads what the server gives an editor-less reader', async () => {
    const { transport } = wire({ manage: false });
    host(transport);
    expect((await screen.findByTestId('space-settings-view')).textContent).toBe('labels,fields');
    expect(view().data.canEdit).toBe(false);
    expect(view().data.canManage).toBe(false);
  });

  it('offline: the last read, greyed and inert; back online, read again', async () => {
    const { sent, transport } = wire();
    const first = host(transport);
    await screen.findByTestId('space-settings-view');
    first.again({ online: false });
    const pane = document.querySelector(`[data-space-settings="${GALA}"]`) as HTMLElement;
    expect(pane.hasAttribute('inert')).toBe(true);
    expect(screen.getByText('Needs a connection')).toBeTruthy();
    expect(gets(sent, `/api/v1/spaces/${GALA}/settings`)).toBe(1);
    first.again({ online: true });
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/settings`)).toBe(2));
    expect(pane.hasAttribute('inert')).toBe(false);
  });

  it('a failed read says so and tries again', async () => {
    let fail = true;
    const { sent, transport } = wire({ answer: (path, method) => (fail && method === 'GET' ? new Response('{}', { status: 500 }) : undefined) });
    host(transport);
    await screen.findByTestId('space-settings-failed');
    fail = false;
    fireEvent.click(screen.getByTestId('space-settings-retry'));
    await screen.findByTestId('space-settings-view');
    expect(gets(sent, `/api/v1/spaces/${GALA}/settings`)).toBe(2);
  });
});

async function openGala(bare: ReturnType<typeof wire>['bare'], extra: Record<string, unknown> = {}) {
  const db = await localDb();
  const onCommitted = vi.fn();
  const props = { db, today: TODAY, online: true, transport: bare, profileId: `w${accounts}`, onCommitted, ...extra };
  const drawn = render(<DesktopWork {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }, { timeout: 5000 }));
  await waitFor(() => expect(screen.getByTestId('mast-name')).toBeTruthy(), { timeout: 5000 });
  return { db, onCommitted, props, drawn };
}

describe('the board\'s masthead and its gear', () => {
  // Item 5b — `.tasks-identity-pop` fences `apps/desktop/src/chrome/
  // shortcuts.ts`'s own `[role="dialog"]` selector, the same way `access-pop`
  // already does, so a shortcut key typed while it is open does not fire.
  it('the identity popover wears role="dialog" and a name, so shortcuts fence it', async () => {
    const { bare } = wire();
    await openGala(bare);
    // The local header appears first; identity editing is wired after /mast arrives.
    await waitFor(() => expect(screen.getByTestId('mast-name').tagName).toBe('INPUT'));
    fireEvent.click(screen.getByTestId('mast-identity-icon'));
    const pop = await screen.findByTestId('identity-pop', {}, { timeout: 5000 });
    expect(pop.getAttribute('role')).toBe('dialog');
    expect(pop.getAttribute('aria-label')).toBe('iconAndColour');
  });

  it('saves the name through the mirror, wakes sync, and reads the masthead again', async () => {
    const { sent, bare } = wire();
    const { onCommitted } = await openGala(bare);
    await waitFor(() => expect(screen.getByTestId('mast-name').tagName).toBe('INPUT'));
    const name = screen.getByTestId('mast-name');
    const woken = onCommitted.mock.calls.length;
    fireEvent.change(name, { target: { value: 'Gala 2026' } });
    await act(async () => { fireEvent.blur(name); });
    await waitFor(() => expect(posts(sent)).toEqual([[`/api/v1/spaces/${GALA}/update`, { name: 'Gala 2026', description: null, color: '#aa3355' }]]));
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/mast`)).toBe(2));
    expect(onCommitted.mock.calls.length).toBeGreaterThan(woken);
  });

  // Item 5d — a sync revision bump (another device's change, not this one's
  // own write) re-reads `/mast` — the same `revision`/`localRevision` prop
  // `Activity`/`Habits`/`SettingsFocus` already subscribe to.
  it('a sync revision bump re-reads /mast, with no write of its own', async () => {
    const { sent, bare } = wire();
    const { props, drawn } = await openGala(bare, { revision: 1 });
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/mast`)).toBe(1));
    drawn.rerender(<DesktopWork {...props} revision={2} />);
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/mast`)).toBe(2));
    expect(posts(sent)).toEqual([]);
  });

  it('opens the roster through /access and changes who can see the board through the mirror', async () => {
    const { sent, bare } = wire();
    await openGala(bare);
    fireEvent.click(await screen.findByTestId('mast-audience'));
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/access`)).toBe(1));
    fireEvent.click(await screen.findByTestId('access-visibility-control'));
    fireEvent.click(await screen.findByTestId('access-visibility-option-team'));
    await waitFor(() => expect(posts(sent)).toEqual([[`/api/v1/spaces/${GALA}/visibility`, { visibility: 'team' }]]));
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/access`)).toBe(2));
  });

  it('a viewer gets no gear, a name that is not a field, and a roster that only reads', async () => {
    const { sent, bare } = wire({ manage: false });
    await openGala(bare);
    await waitFor(() => expect(gets(sent, `/api/v1/spaces/${GALA}/mast`)).toBe(1));
    await screen.findByTestId('mast-audience');
    expect(screen.queryByTestId('mast-settings')).toBeNull();
    expect(screen.getByTestId('mast-name').tagName).not.toBe('INPUT');
    fireEvent.click(screen.getByTestId('mast-audience'));
    expect(await screen.findByTestId('access-visibility-fact')).toBeTruthy();
    expect(screen.queryByTestId('access-member-add')).toBeNull();
  });

  it('the gear opens the board\'s Settings; delete leaves for Spaces, and wakes sync', async () => {
    const { sent, bare } = wire();
    const { onCommitted } = await openGala(bare);
    fireEvent.click(await screen.findByTestId('mast-settings'));
    await screen.findByTestId('space-settings-view');
    // OVER the board, as the web's modal is: the board stays drawn under it, the account Settings untouched.
    expect(screen.getByRole('dialog', { name: 'Settings for Gala' })).toBeTruthy();
    expect(screen.getByTestId('mast-name')).toBeTruthy();
    expect(screen.queryByTestId('desktop-settings')).toBeNull();
    await act(async () => { view().onSpaceDelete(); });
    await confirm();
    await waitFor(() => expect(posts(sent)).toEqual([[`/api/v1/spaces/${GALA}/delete`, {}]]));
    expect(await screen.findByRole('button', { name: 'Open space: Gala — Gala' })).toBeTruthy();
    expect(screen.queryByTestId('desktop-space-settings')).toBeNull();
    expect(onCommitted).toHaveBeenCalled();
  });

  it('a duplicate opens once sync has brought the copy', async () => {
    const { bare } = wire();
    const { db, props, drawn } = await openGala(bare);
    fireEvent.click(await screen.findByTestId('mast-settings'));
    await screen.findByTestId('space-settings-view');
    await act(async () => { view().onSpaceDuplicate({ name: 'Gala copy', parts: ['sections'], copyAccess: false }); });
    await waitFor(() => expect(screen.queryByTestId('desktop-space-settings')).toBeNull());
    await db.run(`insert into spaces (tenant_id, id, name, color, icon, icon_emoji, icon_url, visibility, is_personal_mine, archived_at, updated_at)
      values (?,?,?,?,?,?,?,?,?,?,?)`, [TENANT, 91, 'Gala copy', null, null, null, null, 'team', 0, null, null]);
    drawn.rerender(<DesktopWork {...props} syncedAt="2026-09-25T10:00:00Z" />);
    await waitFor(() => expect((screen.getByTestId('mast-name') as HTMLInputElement).value ?? screen.getByTestId('mast-name').textContent).toMatch(/Gala copy/));
  });

  // Item 5a — the web's own opener restore (`SpaceSettingsModal.tsx:70`): the
  // gear that opened this dialog gets focus back once it closes.
  it('closing gives focus back to the gear that opened it', async () => {
    const { bare } = wire();
    await openGala(bare);
    const gear = await screen.findByTestId('mast-settings');
    gear.focus();
    fireEvent.click(gear);
    await screen.findByTestId('space-settings-view');
    fireEvent.click(screen.getByTestId('space-settings-close'));
    expect(screen.queryByTestId('desktop-space-settings')).toBeNull();
    expect(document.activeElement).toBe(gear);
  });

  it('Escape, the close button and the backdrop each shut it, back on the board', async () => {
    const { bare } = wire();
    await openGala(bare);
    for (const shut of [
      () => fireEvent.keyDown(screen.getByTestId('desktop-space-settings'), { key: 'Escape' }),
      () => fireEvent.click(screen.getByTestId('space-settings-close')),
      () => fireEvent.mouseDown(document.querySelector('.piju-space-settings-layer')!),
    ]) {
      fireEvent.click(await screen.findByTestId('mast-settings'));
      await screen.findByTestId('space-settings-view');
      await act(async () => { shut(); });
      expect(screen.queryByTestId('desktop-space-settings')).toBeNull();
      expect(screen.getByTestId('mast-name')).toBeTruthy();
    }
  });

  it('"Publish & manage" opens Settings on Share', async () => {
    const { bare } = wire({ answer: (path, method) => method === 'GET' && path === `/api/v1/spaces/${GALA}/settings`
      ? new Response(JSON.stringify({ ...settings(), publication: null })) : undefined });
    await openGala(bare);
    fireEvent.click(await screen.findByTestId('mast-audience'));
    fireEvent.click(await screen.findByText('publishManage'));
    await screen.findByTestId('space-settings-view');
    expect(document.querySelector('[data-testid="desktop-space-settings"]')).toBeTruthy();
    expect(view().active).toBe('share');
  });

  it('offline: the local masthead, no read, no gear', async () => {
    const { sent, bare } = wire();
    await openGala(bare, { online: false });
    expect(screen.getByTestId('mast-name').tagName).not.toBe('INPUT');
    expect(screen.queryByTestId('mast-settings')).toBeNull();
    expect(gets(sent, `/api/v1/spaces/${GALA}/mast`)).toBe(0);
  });
});

// A5, item 2: the gear on My tasks — the personal board's own settings, the
// same host a board's mast opens (`SpaceSettingsHost`), over `MY_BOARD` from
// the desktop's own fixture (`fixture.ts`'s own note on why it exists).
describe('the My tasks gear', () => {
  it('opens the personal board\'s Settings, and shuts it on leaving My tasks', async () => {
    const db = await localDb();
    const { sent, bare } = wire({
      answer: (path, method) => (method === 'GET' && path === `/api/v1/spaces/${MY_BOARD}/settings`
        ? new Response(JSON.stringify({ ...settings(), space: { id: MY_BOARD, name: 'My tasks', isPersonal: true, isDemo: false, archived: false }, crumb: 'My tasks' }))
        : undefined),
    });
    render(<DesktopWork db={db} today={TODAY} online transport={bare} profileId={`w${accounts}`} />);

    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    fireEvent.click(await screen.findByTestId('mine-mast-settings'));
    await screen.findByTestId('space-settings-view');
    expect(gets(sent, `/api/v1/spaces/${MY_BOARD}/settings`)).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    expect(screen.queryByTestId('desktop-space-settings')).toBeNull();
  });
});
