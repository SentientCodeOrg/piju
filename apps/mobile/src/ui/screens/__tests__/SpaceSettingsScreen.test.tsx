// @vitest-environment jsdom
/**
 * S4 + round 3 R3: the index draws General and Members, then exactly the pages
 * the settings read lists; each page is the web's pane over the shared
 * handlers — bearer posts to the mirrors, Sections as queued commands over the
 * local rows (offline too), a refusal said aloud then re-read, and the Space
 * page's archive/delete leaving the board and its duplicate opening the copy.
 * The panes are stubs (their own suites are `packages/ui`); the handlers, the
 * queue and the store are real.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import type { Db } from '@piju/core/store/db';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type P = Record<string, any>;

const held = vi.hoisted(() => ({
  db: null as unknown as Db,
  offline: false,
  spaceId: 5,
  canManage: true,
  personal: false,
  demo: false,
  archived: false,
  published: false,
  refuse: null as string | null,
  calls: [] as { method: string; path: string; body?: unknown }[],
  syncAfter: vi.fn(async () => {}),
  photoPeople: null as unknown,
  views: new Set<() => void>(),
}));

/** Every sentence of the settings read is its own dotted path. */
const words = new Proxy({}, { get: (_all, group) => new Proxy({}, { get: (_one, key) => `${String(group)}.${String(key)}` }) });

const settings = () => ({
  space: { id: held.spaceId, name: 'Garden', isPersonal: held.personal, isDemo: held.demo, archived: held.archived },
  backHref: '', crumb: 'Garden', visibilityLabel: '', canEdit: true, canManage: held.canManage && !held.personal,
  tabs: (held.personal ? ['sections', 'labels', 'fields'] : ['sections', 'labels', 'fields', 'tabs', 'share', 'space']).map((key) => ({ key, label: `Tab ${key}`, icon: 'fa-tag' })),
  sections: [],
  labels: [{ id: 31, name: 'Hot', colour: { hex: '#ff0000', colored: null }, orgWide: false }],
  fields: [{ id: 41, name: 'Size', type: 'text', typeLabel: 'Text', isSelect: false, choices: [] }],
  fieldTypes: [{ value: 'text', label: 'Text' }], fieldTemplates: [],
  viewTabs: [{ key: 'timeline', label: 'Timeline', icon: 'fa-chart-gantt', fixed: false, on: false }],
  publication: held.published ? { view: 'board', title: '', showAssignees: false, showCompleted: false, locked: false, seen: 'never' } : null,
  publishViews: [{ value: 'board', label: 'Board' }], palette: [], defaultColour: '#667eea',
  caps: { sectionName: 120, labelName: 60, fieldName: 60, choiceLabel: 60, publishTitle: 160, description: 1000 },
  text: words,
});

const publicationAnswer = (url: string) => ({ url, view: 'board', title: '', showAssignees: false, showCompleted: false, locked: false, lastViewedAt: null });

const transport = async (request: { method: string; path: string; body?: unknown }) => {
  held.calls.push({ method: request.method, path: request.path, body: request.body });
  const ok = (body: object) => ({ status: 200, headers: {}, body });

  if (request.method === 'POST') {
    if (held.refuse !== null && request.path.endsWith(held.refuse)) return { status: 422, headers: {}, body: { error: 'Nope' } };
    if (request.path.endsWith('/duplicate')) return ok({ success: true, space: { id: 88, href: '/spaces/88-garden-copy' } });
    if (request.path.endsWith('/publish') || request.path.endsWith('/regenerate')) return ok({ success: true, publication: publicationAnswer('https://x.test/p/new') });

    return ok({ success: true });
  }

  if (request.path.endsWith('/settings')) return ok(settings());
  if (request.path.endsWith('/publication')) return ok({ publication: held.published ? { url: 'https://x.test/p/old' } : null });
  if (request.path.endsWith('/access')) {
    return ok({
      canManage: true, visibility: { value: 'members', choices: [] }, members: [{ id: 7, name: 'Ann', initials: 'A', avatar: 'https://x.test/account/profile/avatar/7?v=abc', role: 'editor', roleLabel: 'Editor', locked: false }],
      teams: [], assignable: [], grantableTeams: [], memberRoles: [], addMemberRoles: [], teamRoles: [], empty: { members: '', teams: '' }, lockedNote: '',
      labels: { addMember: '', addTeam: '', role: '', add: '', removeMember: '', revokeTeam: '' },
    });
  }

  return ok({
    mast: { spaceUrl: '/spaces/5-garden', settingsHref: '/spaces/5/settings', name: 'Garden', description: 'Beds', color: null, face: { kind: 'class', class: 'fas fa-leaf', emoji: null, url: null }, canManage: held.canManage, personal: held.personal, labels: { members: 'Members', save: 'Save' } },
    identityCatalogue: { colours: [], icons: [], emoji: [], picture: { accept: '', maxMb: 1, px: 1, hint: '' } },
  });
};

vi.mock('react-native', async () => ({
  ...(await import('@piju/ui')), Alert: { alert: vi.fn() }, Share: { share: vi.fn(async () => ({})) }, Linking: { openURL: vi.fn(async () => true) },
}));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }), space: new Proxy({}, { get: () => 8 }), text: {}, themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../icons', () => ({ Glyph: ({ name }: { name: string }) => <i>{name}</i>, ICON: {} }));
vi.mock('../../personPhotos', () => ({ usePersonPhotos: (_pairing: unknown, _tenant: number, people: unknown) => { held.photoPeople = people; return {}; } }));
vi.mock('../../MoreMenu', () => ({ TitleMenu: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../openHref', () => ({ openHref: vi.fn() }));
vi.mock('@piju/ui/components/app/AccessRoster', () => ({
  AccessRoster: (props: { manageHref: string | null; members: { id: number; name: string }[]; onAddMember: (id: number, role: string) => void; onRemoveMember: (id: number) => void }) => (
    <div>
      <p>roster-{props.members.map((m) => m.name).join(',')}</p>
      <p>manage-{String(props.manageHref)}</p>
      <button onClick={() => props.onAddMember(9, 'viewer')}>add</button>
      <button onClick={() => props.onRemoveMember(7)}>remove</button>
    </div>
  ),
}));
vi.mock('@piju/ui/components/app/spaceSettings/SectionsPane', () => ({
  SectionsPane: (p: P) => (
    <div>
      <p>{`sections-${p.rows.map((r: P) => `${r.name}${r.isDone ? '✓' : ''}`).join(',')}-edit-${String(p.canEdit)}`}</p>
      <button onClick={() => p.onRename(p.rows[0].id, 'Next')}>section-rename</button>
      <button onClick={() => p.onColour(p.rows[0].id, { hex: '#112233', colored: true })}>section-colour</button>
      <button onClick={() => p.onToggleDone(p.rows[0].id)}>section-done</button>
      <button onClick={() => p.onDraft({ name: 'Later' })}>section-draft</button>
      <button onClick={p.onAdd}>section-add</button>
      <button onClick={() => p.onDelete(p.rows[0].id)}>section-delete</button>
      {p.renderCustom?.('#667eea', (hex: string) => p.onColour(p.rows[0].id, { hex, colored: true }))}
    </div>
  ),
}));
vi.mock('@piju/ui/components/app/spaceSettings/LabelsPane', () => ({
  LabelsPane: (p: P) => (
    <div>
      <p>{`labels-custom-${typeof p.renderCustom}`}</p>
      <p>{`labels-${p.rows.map((r: P) => r.name).join(',')}-edit-${String(p.canEdit)}`}</p>
      <button onClick={() => p.onRename(31, 'Warm')}>label-rename</button>
    </div>
  ),
}));
vi.mock('@piju/ui/components/app/spaceSettings/FieldsPane', () => ({
  FieldsPane: (p: P) => (
    <div>
      <p>{`fields-custom-${typeof p.renderCustom}`}</p>
      <button onClick={() => p.onTemplate('status')}>field-template</button>
      <button onClick={() => p.onRename(41, 'Weight')}>field-rename</button>
    </div>
  ),
}));
vi.mock('@piju/ui/components/app/spaceSettings/ViewTabsPane', () => ({
  ViewTabsPane: (p: P) => <button onClick={() => p.onToggle('timeline')}>tab-toggle</button>,
}));
vi.mock('@piju/ui/components/app/spaceSettings/SharePane', () => ({
  SharePane: (p: P) => (
    <div>
      <p>{`share-url-${p.publication?.url || 'none'}`}</p>
      <button onClick={p.onSave}>share-save</button>
      <button onClick={p.onRegenerate}>share-regenerate</button>
      <button onClick={p.onRevoke}>share-revoke</button>
      <button onClick={p.onCopy}>share-copy</button>
      <button onClick={() => p.onOpenLink(p.publication.url)}>share-open</button>
    </div>
  ),
}));
vi.mock('@piju/ui/components/app/spaceSettings/SpacePane', () => ({
  SpacePane: (p: P) => (
    <div>
      <p>{`space-seed-${String(p.canSeed)}-archived-${String(p.archived)}`}</p>
      <button onClick={p.onArchive}>space-archive</button>
      <button onClick={p.onRestore}>space-restore</button>
      <button onClick={p.onDelete}>space-delete</button>
      <button onClick={() => p.onDuplicate({ name: 'Garden copy', parts: ['sections'], copyAccess: true })}>space-duplicate</button>
      <button onClick={() => { void p.onSaveTemplate({ name: 'Tpl', description: '', parts: ['labels'] }); }}>space-template</button>
    </div>
  ),
}));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({ Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p> }));
vi.mock('../SpaceCreateScreen', async (original) => ({ icon: () => null, refusal: (await original<typeof import('../SpaceCreateScreen')>()).refusal }));
// The header the page sets (General's Save), kept for a test to draw.
const nav = vi.hoisted(() => ({ options: null as null | { headerRight?: () => React.ReactNode; unstable_headerRightItems?: () => Array<{ label: string; disabled?: boolean; onPress: () => void }> } }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ setOptions: (options: typeof nav.options) => { nav.options = options; } }) }));
vi.mock('@piju/ui/components/app/IdentityEditor', async () => {
  const { useEffect } = await import('react');
  // Hands the page its Save once, as the real editor's effect does (keyed on canSave).
  function Control({ onSaveControl, save }: { onSaveControl?: (c: { save: () => void; canSave: boolean }) => void; save: () => void }) {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { onSaveControl?.({ save, canSave: true }); }, []);
    return null;
  }

  return {
  IdentityEditor: (props: { name: string; description: string; error?: string | null; autoFocus?: boolean; onSave: (d: unknown) => void; onSaveControl?: (c: { save: () => void; canSave: boolean }) => void }) => (
    <div>
      <Control onSaveControl={props.onSaveControl} save={() => props.onSave({ name: 'Yard', description: 'Lawn', color: '#112233', faceChoice: 'emoji', icon: null, emoji: '🌱' })} />
      <p>error-{props.error}</p>
      <p>editor-{props.name}-{props.description}</p>
      <p>focus-{String(props.autoFocus)}</p>
      <button onClick={() => props.onSave({ name: 'Yard', description: 'Lawn', color: '#112233', faceChoice: 'emoji', icon: null, emoji: '🌱' })}>save</button>
    </div>
  ),
  };
});
vi.mock('../../state', async () => {
  const { useEffect, useState } = await import('react');

  return {
    useApp: () => ({
      locale: 'en', pairing: null, serverUrl: 'https://x.test', offline: held.offline, transport, syncAfter: held.syncAfter, db: held.db,
      touch: () => held.views.forEach((bump) => bump()),
    }),
    // The store's own reads, re-run on every `touch()`.
    useView: (load: (read: { db: Db }) => Promise<unknown>, deps: unknown[]) => {
      const [value, setValue] = useState<unknown>(undefined);
      const [tick, setTick] = useState(0);

      useEffect(() => {
        const bump = () => setTick((n) => n + 1);

        held.views.add(bump);

        return () => { held.views.delete(bump); };
      }, []);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => { void load({ db: held.db }).then(setValue); }, [...deps, tick]);

      return value;
    },
  };
});

import { Alert, Linking, Share } from 'react-native';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { SpaceSettingsPageScreen, SpaceSettingsScreen, type SpaceSettingsPage } from '../SpaceSettingsScreen';
import { readDisplay, writeDisplay } from '../../nav';

beforeEach(async () => {
  held.db = await freshDb();
  await held.db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (1, 71, 5, 'Doing', 'a', 0)");
  await held.db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section, color, description) values (1, 72, 5, 'Done', 'b', 1, '#ff0000', 'Finished')");
  await held.db.run("insert into space_roles (tenant_id, space_id, role) values (1, 5, 'owner')");
});

afterEach(() => {
  cleanup();
  Object.assign(held, { calls: [], offline: false, spaceId: 5, canManage: true, personal: false, demo: false, archived: false, published: false, refuse: null });
  held.syncAfter.mockClear();
  vi.mocked(Alert.alert).mockClear();
  vi.mocked(Share.share).mockClear();
  vi.mocked(Linking.openURL).mockClear();
});

const index = (onOpenPage = vi.fn()) => render(<SpaceSettingsScreen tenantId={1} spaceId={held.spaceId} onOpenPage={onOpenPage} />);
const page = (which: SpaceSettingsPage, onLeave = vi.fn(), onOpenBoard = vi.fn()) =>
  render(<SpaceSettingsPageScreen tenantId={1} spaceId={held.spaceId} page={which} onLeave={onLeave} onOpenBoard={onOpenBoard} />);
const posts = () => held.calls.filter((c) => c.method === 'POST');
const queued = async () => (await held.db.all<{ type: string; args: string }>('select type, args from queue order by seq')).map((row) => ({ type: row.type, args: JSON.parse(row.args) as object }));
/** The last ask's agreeing button. */
const agree = () => {
  const buttons = vi.mocked(Alert.alert).mock.calls.at(-1)![2] as { style?: string; onPress?: () => void }[];

  buttons.find((b) => b.style !== 'cancel')!.onPress!();
};

it('the index draws General, Members, then exactly the pages the read lists; a row pushes its page with its title', async () => {
  const onOpenPage = vi.fn();
  index(onOpenPage);

  await screen.findByTestId('space-settings-general');
  await screen.findByTestId('space-settings-space');
  const rows = [...document.querySelectorAll('[data-testid^="space-settings-"]')].map((el) => el.getAttribute('data-testid'));
  expect(rows).toEqual(['general', 'members', 'sections', 'labels', 'fields', 'tabs', 'share', 'space'].map((key) => `space-settings-${key}`));

  fireEvent.click(screen.getByTestId('space-settings-labels'));
  expect(onOpenPage).toHaveBeenCalledWith('labels', 'Tab labels', expect.any(String));
  fireEvent.click(screen.getByTestId('space-settings-general'));
  expect(onOpenPage).toHaveBeenCalledWith('general', mobileLabels('en').general, 'settings');
  fireEvent.click(screen.getByTestId('space-settings-members'));
  expect(onOpenPage).toHaveBeenCalledWith('members', 'Members', 'people');
});

it('a personal board lists Sections, Labels and Fields only', async () => {
  held.personal = true; held.spaceId = 70;
  index();

  await screen.findByTestId('space-settings-fields');
  await waitFor(() => expect(held.calls.filter((c) => c.path.endsWith('/mast'))).toHaveLength(1));
  for (const key of ['general', 'members', 'tabs', 'share', 'space']) expect(screen.queryByTestId(`space-settings-${key}`)).toBeNull();
  expect(screen.getByTestId('space-settings-sections')).toBeTruthy();
});

it('offline, the index says so and offers only Sections — from this session’s last read, or nothing', async () => {
  index();
  await screen.findByTestId('space-settings-space');
  cleanup();

  held.offline = true; held.calls = [];
  index();
  expect(screen.getByText(mobileLabels('en').needsConnection)).toBeTruthy();
  expect([...document.querySelectorAll('[data-testid^="space-settings-"]')].map((el) => el.getAttribute('data-testid'))).toEqual(['space-settings-sections']);
  cleanup();

  held.spaceId = 99;
  index();
  expect(document.querySelectorAll('[data-testid^="space-settings-"]')).toHaveLength(0);
  expect(held.calls).toEqual([]);
});

it('General feeds the mast read to the editor, and Save posts update with name, description, colour and emoji', async () => {
  page('general');
  await screen.findByText('editor-Garden-Beds');
  // The keyboard stays shut on open: it would cover the settings (owner, device check).
  expect(screen.getByText('focus-false')).toBeTruthy();

  fireEvent.click(screen.getByText('save'));
  await waitFor(() => expect(held.syncAfter).toHaveBeenCalled());
  expect(posts()[0]).toMatchObject({ path: '/api/v1/spaces/5/update', body: { name: 'Yard', description: 'Lawn', color: '#112233', icon_emoji: '🌱' } });
});

// The editor's own Save sat below the whole icon picker: the page puts it in the header.
it('General puts Save in the header, and pressing it posts the update', async () => {
  page('general');
  await screen.findByText('editor-Garden-Beds');
  await waitFor(() => expect(nav.options?.headerRight).toBeDefined());

  render(<>{nav.options!.headerRight!()}</>);
  expect(screen.getByTestId('space-identity-save').textContent).toBe('Save');
  fireEvent.click(screen.getByTestId('space-identity-save'));
  await waitFor(() => expect(posts().some((one) => one.path === '/api/v1/spaces/5/update')).toBe(true));
});

it('General reads the name and description to a non-manager, with no editor', async () => {
  held.canManage = false;
  page('general');
  await screen.findByText('Garden');
  expect(screen.queryByText('save')).toBeNull();
});

it('Members: adding posts { admin_id, role }, removing posts members/remove, each re-reads the roster; photos from the people route; no browser Publish', async () => {
  page('members');
  await screen.findByText('roster-Ann');
  expect(screen.getByText('manage-null')).toBeTruthy();
  expect((held.photoPeople as { avatar: string }[]).map((person) => person.avatar)).toContain('https://x.test/api/v1/people/7/photo?v=abc');
  held.calls = [];

  fireEvent.click(screen.getByText('add'));
  await waitFor(() => expect(held.calls.filter((c) => c.path.endsWith('/access')).length).toBe(1));
  expect(held.calls[0]).toMatchObject({ method: 'POST', path: '/api/v1/spaces/5/members', body: { admin_id: 9, role: 'viewer' } });

  held.calls = [];
  fireEvent.click(screen.getByText('remove'));
  await waitFor(() => expect(held.calls.filter((c) => c.path.endsWith('/access')).length).toBe(1));
  expect(held.calls[0]).toMatchObject({ path: '/api/v1/spaces/5/members/remove', body: { admin_id: 7 } });
});

it('Sections draws the LOCAL rows and queues every edit as its command — nothing is posted', async () => {
  page('sections');
  await screen.findByText('sections-Doing,Done✓-edit-true');

  fireEvent.click(screen.getByText('section-rename'));
  await screen.findByText('sections-Next,Done✓-edit-true');
  fireEvent.click(screen.getByText('section-colour'));
  fireEvent.click(screen.getByText('section-done'));
  fireEvent.click(screen.getByText('section-draft'));
  await waitFor(async () => expect(await queued()).toHaveLength(3));
  fireEvent.click(screen.getByText('section-add'));
  await waitFor(async () => expect(await queued()).toHaveLength(4));

  expect(await queued()).toEqual([
    { type: 'section.rename', args: { section_id: 71, name: 'Next' } },
    { type: 'section.colour', args: { section_id: 71, color: '#112233' } },
    { type: 'section.done', args: { section_id: 71, is_done_section: true } },
    { type: 'section.create', args: expect.objectContaining({ space_id: 5, name: 'Later', is_done_section: false }) },
  ]);
  expect(posts()).toEqual([]);
});

it('Sections: delete asks with the pane’s own words first, then queues section.delete', async () => {
  page('sections');
  await screen.findByText('sections-Doing,Done✓-edit-true');

  fireEvent.click(screen.getByText('section-delete'));
  expect(Alert.alert).toHaveBeenCalledWith('confirm.section', 'confirm.sectionCost', expect.any(Array), expect.anything());
  expect(await queued()).toEqual([]);

  agree();
  await waitFor(async () => expect(await queued()).toEqual([{ type: 'section.delete', args: { section_id: 71 } }]));
});

it('Sections works offline, queued, from this session’s last read', async () => {
  page('sections');
  await screen.findByText('sections-Doing,Done✓-edit-true');
  cleanup();

  held.offline = true; held.calls = [];
  page('sections');
  await screen.findByText('sections-Doing,Done✓-edit-true');
  fireEvent.click(screen.getByText('section-rename'));

  await waitFor(async () => expect(await queued()).toEqual([{ type: 'section.rename', args: { section_id: 71, name: 'Next' } }]));
  expect(held.calls).toEqual([]);
});

it('keeps the last settings read as a device mark, so a cold start offline still draws Sections', async () => {
  page('sections');
  await screen.findByText('sections-Doing,Done✓-edit-true');
  await waitFor(async () => expect(await readDisplay(held.db, 'settings:1:5')).toMatchObject({ space: { name: 'Garden' } }));
  cleanup();

  // A board this process never read: only the mark can answer.
  await writeDisplay(held.db, 'settings:1:77', { ...settings(), space: { ...settings().space, id: 77 } });
  held.offline = true; held.calls = []; held.spaceId = 77;
  index();
  await screen.findByTestId('space-settings-sections');
  expect(held.calls).toEqual([]);
});

it('a custom colour is a typed hex, picked only once it is one; Labels and Fields get the same field', async () => {
  page('sections');
  const field = await screen.findByTestId('space-settings-colour-custom');

  fireEvent.change(field, { target: { value: '#12' } });
  fireEvent.blur(field);
  fireEvent.change(field, { target: { value: '#ABCDEF' } });
  fireEvent.blur(field);
  await waitFor(async () => expect(await queued()).toEqual([{ type: 'section.colour', args: { section_id: 71, color: '#abcdef' } }]));
  cleanup();

  page('labels');
  expect(await screen.findByText('labels-custom-function')).toBeTruthy();
  cleanup();
  page('fields');
  expect(await screen.findByText('fields-custom-function')).toBeTruthy();
});

it('Sections is read-only to a viewer of the board', async () => {
  await held.db.run("update space_roles set role = 'viewer'");
  page('sections');

  expect(await screen.findByText('sections-Doing,Done✓-edit-false')).toBeTruthy();
});

it('Labels: a rename posts the label’s mirror, then syncs', async () => {
  page('labels');
  await screen.findByText('labels-Hot-edit-true');

  fireEvent.click(screen.getByText('label-rename'));
  await waitFor(() => expect(held.syncAfter).toHaveBeenCalled());
  expect(posts()).toEqual([expect.objectContaining({ path: '/api/v1/labels/31/update', body: { name: 'Warm', color: '#ff0000' } })]);
});

it('a refusal is said aloud, then the page is re-read and the store synced', async () => {
  held.refuse = '/labels/31/update';
  page('labels');
  await screen.findByText('labels-Hot-edit-true');
  const reads = () => held.calls.filter((c) => c.path.endsWith('/settings')).length;
  const before = reads();

  fireEvent.click(screen.getByText('label-rename'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Nope'));
  await waitFor(() => expect(reads()).toBe(before + 1));
  expect(held.syncAfter).toHaveBeenCalled();
});

it('Fields: a template and a rename post their mirrors', async () => {
  page('fields');
  await screen.findByText('field-template');

  fireEvent.click(screen.getByText('field-template'));
  fireEvent.click(screen.getByText('field-rename'));
  await waitFor(() => expect(posts()).toHaveLength(2));
  expect(posts()).toEqual([
    expect.objectContaining({ path: '/api/v1/spaces/5/fields/template', body: { template: 'status' } }),
    expect.objectContaining({ path: '/api/v1/fields/41/update', body: { name: 'Weight' } }),
  ]);
});

it('Tabs: a toggle posts the whole set that is on', async () => {
  page('tabs');
  fireEvent.click(await screen.findByText('tab-toggle'));

  await waitFor(() => expect(posts()).toEqual([expect.objectContaining({ path: '/api/v1/spaces/5/tabs', body: { tabs: ['timeline'] } })]));
});

it('Share: the address is read on demand; copy and open hand it to the OS; publish, regenerate and revoke post their mirrors', async () => {
  held.published = true;
  page('share');
  await screen.findByText('share-url-https://x.test/p/old');

  fireEvent.click(screen.getByText('share-copy'));
  expect(Share.share).toHaveBeenCalledWith({ message: 'https://x.test/p/old', url: 'https://x.test/p/old' });
  fireEvent.click(screen.getByText('share-open'));
  expect(Linking.openURL).toHaveBeenCalledWith('https://x.test/p/old');

  fireEvent.click(screen.getByText('share-save'));
  await screen.findByText('share-url-https://x.test/p/new');
  expect(posts()[0]).toMatchObject({ path: '/api/v1/spaces/5/publish', body: { view: 'board', clear_passphrase: false } });
  expect(posts()[0].body).not.toHaveProperty('passphrase');

  fireEvent.click(screen.getByText('share-regenerate'));
  expect(posts()).toHaveLength(1);
  agree();
  await waitFor(() => expect(posts()[1]?.path).toBe('/api/v1/spaces/5/publish/regenerate'));

  fireEvent.click(screen.getByText('share-revoke'));
  agree();
  await screen.findByText('share-url-none');
  expect(posts()[2].path).toBe('/api/v1/spaces/5/publish/delete');
});

it('Space: archive asks first, then posts and leaves the board', async () => {
  const onLeave = vi.fn();
  page('space', onLeave);
  fireEvent.click(await screen.findByText('space-archive'));

  expect(Alert.alert).toHaveBeenCalledWith(mobileLabels('en').archiveSpaceConfirm, undefined, expect.any(Array));
  expect(posts()).toEqual([]);
  agree();
  await waitFor(() => expect(onLeave).toHaveBeenCalled());
  expect(posts()[0].path).toBe('/api/v1/spaces/5/archive');
});

it('Space: delete asks with the pane’s words, then posts and leaves the board', async () => {
  const onLeave = vi.fn();
  page('space', onLeave);
  fireEvent.click(await screen.findByText('space-delete'));

  expect(Alert.alert).toHaveBeenCalledWith('confirm.space', 'confirm.spaceBody', expect.any(Array), expect.anything());
  expect(posts()).toEqual([]);
  agree();
  await waitFor(() => expect(onLeave).toHaveBeenCalled());
  expect(posts()[0].path).toBe('/api/v1/spaces/5/delete');
});

it('Space: duplicate posts its draft, syncs, then opens the copy', async () => {
  const onOpenBoard = vi.fn();
  page('space', vi.fn(), onOpenBoard);
  fireEvent.click(await screen.findByText('space-duplicate'));

  await waitFor(() => expect(onOpenBoard).toHaveBeenCalledWith({ tenantId: 1, spaceId: 88 }));
  expect(posts()[0]).toMatchObject({ path: '/api/v1/spaces/5/duplicate', body: { name: 'Garden copy', parts: ['sections'], copy_access: true } });
  expect(held.syncAfter).toHaveBeenCalled();
});

it('Space: save as template posts its draft and says so on the page', async () => {
  page('space');
  fireEvent.click(await screen.findByText('space-template'));

  await screen.findByText('space.templateSaved');
  expect(posts()[0]).toMatchObject({ path: '/api/v1/spaces/5/template', body: { name: 'Tpl', parts: ['labels'] } });
});

it('Space: a demo or an archived board offers no Duplicate or Template; an archived one restores', async () => {
  held.demo = true; held.spaceId = 6;
  page('space');
  await screen.findByText('space-seed-false-archived-false');
  cleanup();

  held.demo = false; held.archived = true; held.spaceId = 7;
  page('space');
  await screen.findByText('space-seed-false-archived-true');
  fireEvent.click(screen.getByText('space-restore'));
  await waitFor(() => expect(posts()[0]?.path).toBe('/api/v1/spaces/7/restore'));
});

it('an online-only page offline says so and draws no pane', async () => {
  page('labels');
  await screen.findByText('labels-Hot-edit-true');
  cleanup();

  held.offline = true; held.calls = [];
  page('labels');
  expect(screen.getByText(mobileLabels('en').needsConnection)).toBeTruthy();
  expect(screen.queryByText('label-rename')).toBeNull();
  expect(held.calls).toEqual([]);
});
