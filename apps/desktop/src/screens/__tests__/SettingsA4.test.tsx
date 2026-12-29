/**
 * A4 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: Workspace
 * settings — every read and write names the workspace being edited, the
 * cache is per account AND workspace, admin tabs for admins only, the
 * invitation link shown once and never kept, the browser rows, offline.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { httpTransport } from '@piju/core/wire/transport';
import { rememberWorkspaces } from '@piju/core/store/store';
import { DesktopTheme } from '../../DesktopTheme';
import { DesktopWork } from '../DesktopWork';
import { settingsTransport } from '../Settings';
import { useState } from 'react';
import { SettingsWorkspace, WorkspaceSection, openWeb, peekWorkspaceCache, workspacePlace, type SettingsWorkspaceProps } from '../SettingsWorkspace';
import { mirrorPath, type WorkspaceTab } from '../workspaceWire';
import type { DesktopChrome } from '../../chrome/types';
import { chromeFixture } from '../../../../../resources/js/web/chrome/__tests__/fixture';
import { webUrl } from '../../session/session';
import { forgetSettings } from '../settingsCache';
import { flash } from '../../chrome/FlashHost';
import { DEFAULT_LOOK } from '../../look';
import { localDb, TODAY } from '../../views/__tests__/fixture';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));
vi.mock('../../chrome/FlashHost', async importOriginal => ({ ...await importOriginal<typeof import('../../chrome/FlashHost')>(), flash: vi.fn() }));

const NAMES: Record<number, string> = { 7: 'Alpha Org', 9: 'Beta Org' };

function general(tenant: number) {
  return {
    workspaceId: tenant, workspaceQuery: '', canEdit: true, title: 'Collaboration', url: '/workspace', bodyClass: 'x', flash: null,
    workspace: { id: tenant, name: NAMES[tenant], plan: 'plus', planLabel: 'Plus', personal: false,
      maxTeams: 5, maxSeats: 10, teams: 2, seats: 4, locale: 'en', imageUrl: null, deleteAfter: null },
    isDefault: tenant === 7,
    imageAccept: 'image/jpeg,image/png',
    locales: [{ value: 'en', label: 'English', current: true }, { value: 'it', label: 'Italiano', current: false }],
    plans: [{ key: 'plus', label: 'Plus', description: '', priceLine: '€10/mo', teamsLine: '5 teams', seatsLine: '10 seats', current: true }],
    waiver: { status: null, stateLine: null, renewLine: null, note: null, hint: '', mayApply: false, applyLabel: 'Apply', personalNote: null, proofHint: '', registryPlaceholder: '' },
    deleteHint: 'Deleting takes 14 days.', deletePendingLine: null,
    exportJsonHref: `https://api.piju.app/export/workspace/${tenant}`, exportCsvHref: `https://api.piju.app/export/workspace/${tenant}?format=csv`,
    text: Object.fromEntries(['image', 'imageHint', 'imageFormats', 'imageChoose', 'imageRemove', 'adminOnly', 'name', 'nameHint', 'isPersonal',
      'workspacesIntro', 'isDefaultLine', 'defaultElsewhere', 'language', 'languageHint', 'plan', 'planHint',
      'teamsUsed', 'seatsUsed', 'seatMeaning', 'planDowngradeNote', 'planChange', 'personalInviteHeading', 'personalInviteBody', 'createWorkspace', 'exportHint', 'exportJson', 'exportCsv', 'danger', 'deletePendingHint',
      'deleteCancel', 'delete', 'deletePersonal', 'waiverHeading', 'waiverOrganisation', 'waiverCountry', 'waiverRegistry', 'waiverNumber', 'waiverProof',
      'waiverNote', 'save', 'cancel'].map(key => [key, key]).concat([['rename', 'Rename'], ['exportHeading', 'Export']])),
  };
}

function people(tenant: number) {
  return {
    canEdit: true, workspaceName: NAMES[tenant], seatsChip: '4 seats', me: 1,
    members: [
      { id: 1, name: 'Ale', email: 'ale@piju.test', role: 'admin', roleLabel: 'Admin', suspended: false, seat: true, seatLine: '', lastAdmin: false,
        suspendLabel: 'Suspend', removeLabel: 'Leave', removeConfirm: 'Leave?' },
      { id: 2, name: `Bea of ${NAMES[tenant]}`, email: 'bea@piju.test', role: 'member', roleLabel: 'Member', suspended: false, seat: true, seatLine: '',
        lastAdmin: false, suspendLabel: 'Suspend', removeLabel: 'Remove', removeConfirm: 'Remove Bea?' },
    ],
    memberRoles: [{ value: 'admin', label: 'Admin' }, { value: 'member', label: 'Member' }],
    // What the server answers on `api.*`: never a link on a read.
    invitationUrl: '', invitationFor: null,
    invitationsPending: [{ id: 5, who: 'carl@piju.test', roleLabel: 'Member', grantsLine: '', untilLine: 'until 3 Oct' }],
    preassign: { teams: [], spaces: [], roles: [], roleAriaLabels: {} },
    text: Object.fromEntries(['people', 'peopleHint', 'peopleNone', 'you', 'suspendedChip', 'onlyAdmin', 'roleSave', 'add', 'addHint', 'addLinkNote',
      'seatNote', 'addPlaceholder', 'addLinkConfirm', 'inviteLinkLabel', 'inviteRoleLabel', 'invitesPending', 'invitesPendingNone', 'preassignHint',
      'preassignTeams', 'preassignSpaces'].map(key => [key, key]).concat([['addDo', 'Add'], ['inviteCopy', 'Copy link'], ['inviteRevoke', 'Revoke']])),
  };
}

const TEAMS = {
  canEditTeams: true, tierLine: 'Plus plan.', tierChangeHref: '/workspace?workspace=7#workspace-plan', lockedHeading: null, lockedLines: [],
  teams: [{ id: 4, name: 'Design', description: null, archived: false, memberCountLine: '1 member', spaceCountLine: '1 space', members: [{ id: 1, name: 'Ale' }] }],
  assignable: [{ id: 2, name: 'Bea' }],
  text: { teams: 'Teams', newTeam: 'New team', noTeams: 'None', noMembers: 'None', teamName: 'Team name', addMember: 'Add someone…', removeMember: 'Remove',
    memberSearch: 'Search', memberNoMatches: 'No matches', archive: 'Archive', restore: 'Restore', deleteTeam: 'Delete team', deleteTeamHint: '',
    archived: 'Archived', tierChangeLabel: 'Change the plan', lockedGoLabel: 'Change the plan' },
};

const REMINDERS = {
  canEdit: true, allDayHour: 9, catchUpMinutes: 60, dueSoonDays: 3, maxCatchUpMinutes: 10080, maxDueSoonDays: 30,
  hours: [{ value: '9', label: '09:00' }, { value: '10', label: '10:00' }],
  text: Object.fromEntries(['allDay', 'allDayHint', 'allDayLabel', 'allDayNote', 'catchUp', 'catchUpHint', 'catchUpLabel', 'catchUpNote', 'dueSoon',
    'dueSoonHint', 'dueSoonLabel', 'save'].map(key => [key, key])),
};

const AI = {
  canEdit: true, aiEnabled: true, aiInstructions: 'Terse.', aiNotesEnabled: false, aiHasApiKey: true, spendLine: '$1', noKeyNotice: null, instructionsMaxLength: 2000,
  text: Object.fromEntries(['intro', 'breakHeading', 'enabledLabel', 'enabledHint', 'notesEnabledLabel', 'notesEnabledHint', 'instructionsLabel', 'instructionsPlaceholder', 'instructionsHint',
    'save', 'readOnly'].map(key => [key, key])),
};

const TEMPLATES = { success: true, tenant_id: 7, templates: [{ id: 3, name: 'Launch', description: 'Sections for a launch', parts: [], can_manage: true }] };

type Sent = { url: string; method: string; body: unknown };

/** The real bearer transport over a recorded `fetch`; `admin` lists the workspaces this reader runs. */
function wire(options: { admin?: number[]; answer?: (url: string, init: RequestInit) => Response | undefined } = {}) {
  const admin = options.admin ?? [7, 9];
  const sent: Sent[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body as string) : undefined });
    const custom = options.answer?.(url, init);
    if (custom) return custom;
    const m = new URL(url).pathname.match(/^\/api\/v1\/workspace\/(\d+)\/(.+)$/);
    if (!m) return new Response('{}', { status: 404 });
    const tenant = Number(m[1]);
    const rest = m[2]!;
    if ((init.method ?? 'GET') === 'POST') return new Response(JSON.stringify({ ok: true, message: 'Saved.', status: 'success' }));
    if (rest === 'templates') return new Response(JSON.stringify(TEMPLATES));
    if (!admin.includes(tenant)) return new Response(JSON.stringify({ success: false, error: 'Not yours.' }), { status: 403 });
    const bodies: Record<string, unknown> = { general: general(tenant), people: people(tenant), teams: TEAMS, reminders: REMINDERS, ai: AI };
    return new Response(JSON.stringify(bodies[rest] ?? {}), { status: bodies[rest] ? 200 : 404 });
  });
  const bare = httpTransport({ baseUrl: 'https://web.piju.app', token: 'tok', fetch: fetch as never });
  return { sent, bare, transport: settingsTransport(bare, vi.fn()) };
}

const WORKSPACES = [{ tenantId: 7, name: 'Alpha Org', isDefault: true }, { tenantId: 9, name: 'Beta Org' }];
const paths = (sent: Sent[], method = 'GET') => sent.filter(one => one.method === method).map(one => new URL(one.url).pathname);

let accounts = 0;
beforeEach(() => { accounts += 1; });
afterEach(() => { cleanup(); vi.mocked(openUrl).mockClear(); vi.mocked(flash).mockClear(); forgetSettings(); });

const CHROME = { brandWide: '/wide.svg', brandLabel: 'PiJu', onHome: vi.fn(), account: { user: chromeFixture().user, onSignOut: vi.fn() } } as unknown as DesktopChrome;

type Drawn = Omit<SettingsWorkspaceProps, 'tenant' | 'tab' | 'onPlace'> & { ask?: number | null };

/** What `DesktopWork` does with the route (S0): the section's column and the pane, one place between them. */
function Section({ ask, ...props }: Drawn) {
  const [place, setPlace] = useState(() => workspacePlace(props.account, props.workspaces, ask));
  const onPlace = (tenantId: number, tab: WorkspaceTab) => setPlace({ tenantId, tab });
  return <DesktopTheme>
    <WorkspaceSection chrome={CHROME} collapsed={false} account={props.account} online={props.online} workspaces={props.workspaces}
      tenant={place.tenantId} tab={place.tab} onPlace={onPlace} onBack={() => undefined} />
    <SettingsWorkspace {...props} tenant={place.tenantId} tab={place.tab} onPlace={onPlace} />
  </DesktopTheme>;
}

function draw(transport: ReturnType<typeof wire>['transport'], extra: Partial<Drawn> = {}) {
  return render(<Section account={`a${accounts}`} transport={transport} online workspaces={WORKSPACES} {...extra} />);
}
const nav = () => document.querySelector('.tasks-section-sidebar') as HTMLElement;
const rail = () => [...nav().querySelectorAll('nav a, .app-sidebar-foot a')].map(one => one.textContent);
const tab = (name: string) => fireEvent.click(within(nav()).getByText(name));
const pick = (tenant: number) => fireEvent.change(within(nav()).getByRole('combobox'), { target: { value: String(tenant) } });

describe('the path map', () => {
  it('maps every web write to its mirror, explicitly, for the workspace being edited', () => {
    expect(mirrorPath(7, '/workspace')).toBe('/api/v1/workspace/7/general');
    expect(mirrorPath(7, '/workspace/language')).toBe('/api/v1/workspace/7/language');
    expect(mirrorPath(7, '/workspace/image')).toBe('/api/v1/workspace/7/image');
    expect(mirrorPath(7, '/workspace/image/remove')).toBe('/api/v1/workspace/7/image/remove');
    expect(mirrorPath(7, '/workspace/7/people/add')).toBe('/api/v1/workspace/7/people/add');
    expect(mirrorPath(7, '/workspace/7/invitations/5/revoke')).toBe('/api/v1/workspace/7/invitations/5/revoke');
    expect(mirrorPath(7, '/workspace/reminders?workspace=7')).toBe('/api/v1/workspace/7/reminders');
    expect(mirrorPath(7, '/workspace/ai?workspace=9')).toBe('/api/v1/workspace/7/ai');
    expect(mirrorPath(7, '/workspace/templates/3/delete')).toBe('/api/v1/workspace/7/templates/3/delete');
  });

  it('refuses a web path naming another workspace, and one it does not know', () => {
    expect(() => mirrorPath(7, '/workspace/9/people/role')).toThrow();
    expect(() => mirrorPath(7, '/workspace/plan')).toThrow();
    expect(() => mirrorPath(7, '/workspace/7/delete')).toThrow();
  });
});

describe('Workspace settings, an admin', () => {
  it('draws the web\'s section rail and loads each tab through its own tenant-scoped GET', async () => {
    const { sent, transport } = wire();
    draw(transport);
    await waitFor(() => expect(rail()).toEqual(['General', 'People', 'Teams', 'Reminders', 'AI assist', 'Templates', 'Payments', 'Start another workspace']));
    expect(await screen.findByTestId('workspace-general-name-row')).toBeTruthy();
    for (const [name, probe] of [['People', 'workspace-people'], ['Teams', 'teams-tier'], ['Reminders', 'reminders-save'], ['AI assist', 'ai-save'], ['Templates', 'workspace-template-3']] as const) {
      tab(name);
      expect(await screen.findByTestId(probe)).toBeTruthy();
    }
    expect(paths(sent)).toEqual(['/api/v1/workspace/7/general', '/api/v1/workspace/7/people', '/api/v1/workspace/7/teams',
      '/api/v1/workspace/7/reminders', '/api/v1/workspace/7/ai', '/api/v1/workspace/7/templates']);
    expect(sent.every(one => one.url.startsWith('https://web.piju.app/api/v1/workspace/7/'))).toBe(true);
  });

  it('each save lands on its mirror, with the body the web container sends', async () => {
    const { sent, transport } = wire();
    draw(transport);
    fireEvent.click(await screen.findByTestId('workspace-general-rename-open'));
    fireEvent.change(await screen.findByTestId('workspace-general-rename-input'), { target: { value: 'Alpha Two' } });
    fireEvent.click(screen.getByTestId('workspace-general-rename-save'));
    await waitFor(() => expect(paths(sent, 'POST')).toEqual(['/api/v1/workspace/7/general']));

    tab('Reminders');
    fireEvent.click(await screen.findByTestId('reminders-save'));
    tab('AI assist');
    // D6: the second switch, notes.
    fireEvent.click(await screen.findByLabelText('notesEnabledLabel'));
    fireEvent.click(await screen.findByTestId('ai-save'));
    tab('People');
    fireEvent.click(await screen.findByText('Revoke'));
    await waitFor(() => expect(paths(sent, 'POST')).toEqual(['/api/v1/workspace/7/general', '/api/v1/workspace/7/reminders',
      '/api/v1/workspace/7/ai', '/api/v1/workspace/7/invitations/5/revoke']));
    const posts = sent.filter(one => one.method === 'POST').map(one => one.body);
    expect(posts[0]).toMatchObject({ name: 'Alpha Two' });
    expect(posts[1]).toEqual({ all_day_hour: '9', catch_up_minutes: '60', due_soon_days: '3' });
    // Real booleans — a `FormData` would have made this "true", which Laravel's `boolean` refuses.
    expect(posts[2]).toEqual({ ai_enabled: true, ai_instructions: 'Terse.', ai_notes_enabled: true });
    expect(flash).toHaveBeenCalledWith('Saved.', 'success');
  });

  it('a template is deleted through its mirror, after the confirm', async () => {
    const { sent, transport } = wire();
    draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    tab('Templates');
    fireEvent.click(await screen.findByTestId('workspace-template-delete-3'));
    expect(paths(sent, 'POST')).toEqual([]);
    fireEvent.click(within(await screen.findByTestId('desktop-delete-confirm')).getByText('Delete'));
    await waitFor(() => expect(paths(sent, 'POST')).toEqual(['/api/v1/workspace/7/templates/3/delete']));
  });
});

describe('switching workspace', () => {
  it('changes {tenant} in every request, and nothing of A shows under B', async () => {
    const { sent, transport } = wire();
    draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    tab('People');
    expect(await screen.findByText('Bea of Alpha Org')).toBeTruthy();
    const before = sent.length;

    pick(9);
    expect(await screen.findByText('Bea of Beta Org')).toBeTruthy();
    expect(screen.queryByText('Bea of Alpha Org')).toBeNull();
    fireEvent.click(screen.getByText('Revoke'));
    await waitFor(() => expect(paths(sent, 'POST')).toEqual(['/api/v1/workspace/9/invitations/5/revoke']));
    expect(sent.slice(before).every(one => new URL(one.url).pathname.startsWith('/api/v1/workspace/9/'))).toBe(true);
    // Keyed per account AND workspace.
    expect((peekWorkspaceCache(`a${accounts}:7:people`) as { workspaceName: string }).workspaceName).toBe('Alpha Org');
    expect((peekWorkspaceCache(`a${accounts}:9:people`) as { workspaceName: string }).workspaceName).toBe('Beta Org');
  });

  it('offline, B with nothing read draws nothing of A', async () => {
    const { transport } = wire();
    const view = draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    view.rerender(<Section account={`a${accounts}`} transport={transport} online={false} workspaces={WORKSPACES} ask={9} key="b" />);
    await waitFor(() => expect(screen.queryByTestId('workspace-general-name-row')).toBeNull());
    expect(document.querySelector('[data-workspace-pane]')!.textContent).toBe('');
  });
});

describe('a member', () => {
  it('a personal workspace is "Personal workspace": no People, Teams or Payments, and General ends with the invitation', async () => {
    const own = { ...general(7), workspace: { ...general(7).workspace, plan: 'individual', personal: true } };
    const { transport } = wire({ answer: url => new URL(url).pathname === '/api/v1/workspace/7/general' ? new Response(JSON.stringify(own)) : undefined });
    draw(transport);
    await waitFor(() => expect(rail()).toEqual(['General', 'Reminders', 'AI assist', 'Templates', 'Start another workspace']));
    expect(await screen.findByTestId('workspace-general-invite')).toBeTruthy();
    expect(screen.queryByTestId('workspace-general-plan-heading')).toBeNull();
    expect(nav().textContent).toContain('Personal workspace');
  });

  it('sees no admin tab: Templates, and the browser\'s new workspace', async () => {
    const { sent, transport } = wire({ admin: [9] });
    draw(transport);
    await waitFor(() => expect(rail()).toEqual(['Templates', 'Start another workspace']));
    expect(await screen.findByTestId('workspace-template-3')).toBeTruthy();
    expect(screen.queryByTestId('workspace-general-name-row')).toBeNull();
    expect(paths(sent)).toEqual(['/api/v1/workspace/7/general', '/api/v1/workspace/7/templates']);
  });
});

describe('the invitation link', () => {
  it('is shown once, from the add\'s answer, and never kept', async () => {
    const link = 'https://web.piju.app/join/secret-token';
    const { transport } = wire({ answer: (url, init) => (init.method === 'POST' && url.endsWith('/people/add')
      ? new Response(JSON.stringify({ ok: true, message: 'Link made.', status: 'success', invitation_url: link }))
      : undefined) });
    const view = draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    tab('People');
    fireEvent.change(await screen.findByTestId('workspace-add-person'), { target: { value: 'new@piju.test' } });
    fireEvent.click(screen.getByTestId('workspace-add-do'));
    expect(((await screen.findByTestId('workspace-invite-link')) as HTMLInputElement).value).toBe(link);
    expect(screen.getByText('For Alpha Org. Send this to the person; it is not shown again.')).toBeTruthy();

    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    fireEvent.click(screen.getByTestId('workspace-invite-copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(link));

    // Not in the read cache — nor anywhere a later mount reads.
    expect(JSON.stringify(peekWorkspaceCache(`a${accounts}:7:people`))).not.toContain('secret-token');
    tab('Teams');
    await screen.findByTestId('teams-tier');
    tab('People');
    await screen.findByTestId('workspace-people');
    expect(screen.queryByTestId('workspace-invite-link')).toBeNull();
    view.unmount();
    draw(transport);
    await screen.findByTestId('workspace-people');
    expect(screen.queryByTestId('workspace-invite-link')).toBeNull();
  });
});

describe('the picture', () => {
  it('uploads through the bearer route, to the workspace being edited, with the web\'s accept list, then reads again', async () => {
    const { sent, transport } = wire();
    const uploadImage = vi.fn(async () => ({ status: 200, body: { ok: true, message: 'Picture saved.', status: 'success' } }));
    draw(transport, { ask: 9, uploadImage });
    await screen.findByTestId('workspace-general-name-row');
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.getAttribute('accept')).toBe('image/jpeg,image/png');
    const reads = paths(sent).length;
    fireEvent.change(input, { target: { files: [new File(['png'], 'mark.png', { type: 'image/png' })] } });
    await waitFor(() => expect(uploadImage).toHaveBeenCalledTimes(1));
    expect(uploadImage).toHaveBeenCalledWith(9, expect.objectContaining({ name: 'mark.png', type: 'image/png' }));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Picture saved.', 'success'));
    await waitFor(() => expect(paths(sent).slice(reads)).toEqual(['/api/v1/workspace/9/general']));
  });

  it('says the server\'s refusal', async () => {
    const { transport } = wire();
    const uploadImage = vi.fn(async () => ({ status: 422, body: { success: false, errors: { image: ['That picture is too large.'] } } }));
    draw(transport, { uploadImage });
    await screen.findByTestId('workspace-general-name-row');
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'big.png', { type: 'image/png' })] } });
    expect(await screen.findByText('That picture is too large.')).toBeTruthy();
  });
});

describe('browser rows', () => {
  it('open the web through openUrl, workspace-scoped and on this account\'s host', async () => {
    const { sent, transport } = wire();
    draw(transport, { ask: 9 });
    await screen.findByTestId('workspace-general-name-row');
    tab('Payments');
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/workspace/payments?workspace=9');
    tab('Start another workspace');
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/workspace/new');
    fireEvent.click(screen.getByTestId('workspace-general-delete-open'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/workspace?workspace=9#workspace-delete');
    // The export link names the API host; it opens on the web's, and never navigates this window.
    fireEvent.click(screen.getByTestId('workspace-general-export-csv'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/export/workspace/9?format=csv');
    tab('Teams');
    fireEvent.click(await screen.findByTestId('workspace-teams-browser'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/workspace/teams?workspace=9');
    expect(paths(sent, 'POST')).toEqual([]);
  });
});

describe('offline', () => {
  it('greys the tabs under "Needs a connection", and reads again on reconnect', async () => {
    const { sent, transport } = wire();
    const view = draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    const offline = <Section account={`a${accounts}`} transport={transport} online={false} workspaces={WORKSPACES} />;
    view.rerender(offline);
    expect(screen.getByText('Needs a connection')).toBeTruthy();
    const pane = document.querySelector('[data-workspace-pane]')!;
    expect(pane.hasAttribute('inert')).toBe(true);
    // The last values stay on screen, greyed.
    expect(screen.getByTestId('workspace-general-name-row')).toBeTruthy();
    const reads = paths(sent).length;
    view.rerender(<Section account={`a${accounts}`} transport={transport} online workspaces={WORKSPACES} />);
    await waitFor(() => expect(paths(sent).length).toBe(reads + 1));
    expect(document.querySelector('[data-workspace-pane]')!.hasAttribute('inert')).toBe(false);
  });
});

describe('in the app', () => {
  it('the account menu\'s row opens it on the default workspace; without a transport the row opens the web', async () => {
    const db = await localDb();
    await rememberWorkspaces(db, [{ id: 7, name: 'Alpha Org', is_default: true, image: null }, { id: 9, name: 'Beta Org', is_default: false, image: null }] as never);
    const { sent, bare } = wire();
    render(<DesktopWork db={db} today={TODAY} online look={DEFAULT_LOOK} onLook={() => undefined} transport={bare} profileId={`app${accounts}`} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Workspace settings' }));
    expect(await screen.findByTestId('desktop-workspace-settings')).toBeTruthy();
    await waitFor(() => expect(paths(sent)).toContain('/api/v1/workspace/7/general'));
    expect(openUrl).not.toHaveBeenCalled();
    cleanup();

    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Workspace settings' })); });
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/workspace');
  });

  // S0 of `dev-docs/2026-09-25-desktop-os-integration.md`: the web's `/workspace/*` is a section, not a tab.
  async function inApp() {
    const db = await localDb();
    await rememberWorkspaces(db, [{ id: 7, name: 'Alpha Org', is_default: true, image: null }, { id: 9, name: 'Beta Org', is_default: false, image: null }] as never);
    const { sent, bare } = wire();
    render(<DesktopWork db={db} today={TODAY} online look={DEFAULT_LOOK} onLook={() => undefined} transport={bare} profileId={`app${accounts}`} />);
    const rail = () => document.querySelector('.app-sidebar:not(.tasks-section-sidebar)');
    const lit = () => rail()?.querySelector('[aria-current="page"]')?.textContent ?? null;
    fireEvent.click(await screen.findByRole('button', { name: 'Spaces' }));
    await waitFor(() => expect(lit()).toBe('Spaces'));
    return { sent, rail, lit };
  }

  it('is a route whose column replaces the rail; Back returns to the route it was opened over', async () => {
    const { sent, rail, lit } = await inApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Workspace settings' }));

    await waitFor(() => expect(rail()).toBeNull());
    const column = within(nav());
    expect(nav().getAttribute('data-section')).toBe('workspace');
    expect(column.getByText('Collaboration')).toBeTruthy();
    await waitFor(() => expect(rail()).toBeNull());
    await waitFor(() => expect(column.getByRole('link', { name: 'General' }).getAttribute('aria-current')).toBe('page'));
    expect(screen.getByRole('link', { name: 'Back to your work' })).toBeTruthy();
    // The identity card is the column's too.
    expect(column.getByRole('button', { name: 'Signed in' })).toBeTruthy();

    tab('People');
    expect(await screen.findByTestId('workspace-people')).toBeTruthy();
    pick(9);
    await waitFor(() => expect(paths(sent)).toContain('/api/v1/workspace/9/people'));

    // Another workspace draws the column afresh (its picker's `defaultValue`): ask for it again.
    fireEvent.click(within(nav()).getByRole('link', { name: 'Back to your work' }));
    await waitFor(() => expect(lit()).toBe('Spaces'));
    expect(document.querySelector('.tasks-section-sidebar')).toBeNull();
    expect(screen.queryByTestId('desktop-workspace-settings')).toBeNull();
  });

  it('a settings search hit on a workspace page leaves the dialog for that page, as the web\'s page entries do', async () => {
    await inApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Search the settings\' tabs by name…'), { target: { value: 'reminders' } });
    fireEvent.click(dialog.getByText('Reminders'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByTestId('reminders-save')).toBeTruthy();
    expect(within(nav()).getByRole('link', { name: 'Reminders' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('review fixes (A4)', () => {
  const deferred = () => { let open!: (value: Response) => void; const promise = new Promise<Response>(resolve => { open = resolve; }); return { promise, open }; };
  const confirmWith = async (label: string) => fireEvent.click(within(await screen.findByTestId('desktop-delete-confirm')).getByText(label));

  it('M1: openWeb never leaves this account\'s web host', () => {
    openWeb('mailto:@evil.com/x');
    openWeb('javascript:@evil.com');
    openWeb('https://evil.com//evil2.com/x');
    expect(openUrl).not.toHaveBeenCalled();
    openWeb('https://evil.com/x?y=1#z');
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/x?y=1#z');
    // Without re-hosting (the calendars' links), a foreign origin is refused outright.
    expect(webUrl('https://evil.com/x')).toBeNull();
    expect(webUrl('mailto:@evil.com/x')).toBeNull();
    expect(webUrl('/account/calendar-feeds')).toBe('https://web.piju.app/account/calendar-feeds');
  });

  it('M2: the plan and the waiver are one browser button each, never a form typed here', async () => {
    const { sent, transport } = wire({ answer: (url, init) => ((init.method ?? 'GET') === 'GET' && url.endsWith('/7/general')
      ? new Response(JSON.stringify({ ...general(7), waiver: { ...general(7).waiver, mayApply: true, personalNote: 'Personal.' } }))
      : undefined) });
    draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    expect(screen.queryByText('waiverOrganisation')).toBeNull();
    expect(screen.queryByText('Personal.')).toBeNull();
    fireEvent.click(screen.getByText('Apply in your browser'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/workspace?workspace=7#workspace-nonprofit');
    fireEvent.click(screen.getByTestId('workspace-general-plan-elsewhere'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/workspace?workspace=7#workspace-plan');
    expect(paths(sent, 'POST')).toEqual([]);
  });

  it('L1: saving the DEFAULT workspace\'s language re-asks the locale; another workspace\'s does not', async () => {
    const { transport } = wire();
    const onDefaultLanguage = vi.fn();
    const saveLanguage = async () => {
      fireEvent.click(await screen.findByTestId('workspace-general-language-select-control'));
      fireEvent.click(screen.getByTestId('workspace-general-language-select-option-it'));
      fireEvent.click(screen.getByTestId('workspace-general-language-save'));
    };
    const view = draw(transport, { onDefaultLanguage });
    await saveLanguage();
    await waitFor(() => expect(onDefaultLanguage).toHaveBeenCalledTimes(1));
    view.unmount();
    draw(transport, { onDefaultLanguage, ask: 9 });
    await saveLanguage();
    await waitFor(() => expect(flash).toHaveBeenCalledTimes(2));
    expect(onDefaultLanguage).toHaveBeenCalledTimes(1);
  });

  it('L2: a member is told the other tabs are the admins\'', async () => {
    draw(wire({ admin: [] }).transport);
    expect(await screen.findByTestId('workspace-settings-member-note')).toBeTruthy();
    expect(screen.getByText('The rest of this workspace’s settings are for its admins.')).toBeTruthy();
  });

  it('removing someone asks first; leaving moves on to another workspace (L3)', async () => {
    const { sent, transport } = wire();
    draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    tab('People');
    fireEvent.click(await screen.findByText('Remove'));
    expect(paths(sent, 'POST')).toEqual([]);
    await confirmWith('Remove');
    await waitFor(() => expect(sent.filter(one => one.method === 'POST').map(one => one.body)).toEqual([{ user_id: 2 }]));

    fireEvent.click(screen.getByText('Leave'));
    await confirmWith('Leave');
    await waitFor(() => expect(paths(sent)).toContain('/api/v1/workspace/9/general'));
    expect(paths(sent, 'POST')).toEqual(['/api/v1/workspace/7/people/remove', '/api/v1/workspace/7/people/remove']);
    expect(await screen.findByText('Bea of Beta Org')).toBeTruthy();
  });

  it('L4: a failed read says so and tries again', async () => {
    let fail = true;
    const { transport } = wire({ answer: () => (fail ? new Response('oops', { status: 500 }) : undefined) });
    draw(transport);
    expect(await screen.findByText('Could not load')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByTestId('workspace-settings-retry'));
    expect(await screen.findByTestId('workspace-general-name-row')).toBeTruthy();
  });

  it('L6: a Reminders save reads again; one still in flight when the workspace changes lands on A, and B is untouched', async () => {
    const hold = deferred();
    const { sent, transport } = wire();
    draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    tab('Reminders');
    fireEvent.click(await screen.findByTestId('reminders-save'));
    await waitFor(() => expect(paths(sent).filter(one => one.endsWith('/reminders'))).toHaveLength(2));
    cleanup();
    forgetSettings();

    const slow = wire({ answer: (url, init) => (init.method === 'POST' ? hold.promise as unknown as Response : undefined) });
    draw(slow.transport);
    await screen.findByTestId('workspace-general-name-row');
    tab('Reminders');
    fireEvent.click(await screen.findByTestId('reminders-save'));
    await waitFor(() => expect(paths(slow.sent, 'POST')).toEqual(['/api/v1/workspace/7/reminders']));
    pick(9);
    await screen.findByTestId('reminders-save');
    const before = paths(slow.sent).length;
    await act(async () => { hold.open(new Response(JSON.stringify({ ok: true, message: 'Saved.', status: 'success' }))); });
    await waitFor(() => expect(paths(slow.sent).slice(before)).toEqual(['/api/v1/workspace/7/reminders']));
    expect(peekWorkspaceCache(`a${accounts}:9:reminders`)).toEqual(REMINDERS);
  });

  it('a read-only pairing\'s 403 says so', async () => {
    const { transport } = wire({ answer: (_url, init) => (init.method === 'POST' ? new Response(JSON.stringify({ message: 'Invalid ability provided.' }), { status: 403 }) : undefined) });
    draw(transport);
    fireEvent.click(await screen.findByTestId('workspace-general-rename-open'));
    fireEvent.change(screen.getByTestId('workspace-general-rename-input'), { target: { value: 'Nope' } });
    fireEvent.click(screen.getByTestId('workspace-general-rename-save'));
    expect(await screen.findByText('This device was paired to read only, so it cannot change settings.')).toBeTruthy();
  });

  it('Reminders shows the server\'s field errors', async () => {
    const { transport } = wire({ answer: (_url, init) => (init.method === 'POST'
      ? new Response(JSON.stringify({ success: false, errors: { catch_up_minutes: ['Too far back.'] } }), { status: 422 }) : undefined) });
    draw(transport);
    await screen.findByTestId('workspace-general-name-row');
    tab('Reminders');
    fireEvent.click(await screen.findByTestId('reminders-save'));
    expect(await screen.findByText('Too far back.')).toBeTruthy();
  });

  it('L7: a picture over the server\'s limit is refused unread; no connection says "could not be saved"', async () => {
    const uploadImage = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    draw(wire().transport, { uploadImage });
    await screen.findByTestId('workspace-general-name-row');
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const big = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByText('That picture is too large to use.')).toBeTruthy();
    expect(uploadImage).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { files: [new File(['x'], 'ok.png', { type: 'image/png' })] } });
    expect(await screen.findByText('That could not be saved. Check your connection and try again.')).toBeTruthy();
  });

  it('forgetSettings() clears the workspace cache', async () => {
    draw(wire().transport);
    await screen.findByTestId('workspace-general-name-row');
    expect(peekWorkspaceCache(`a${accounts}:7:general`)).toBeTruthy();
    forgetSettings();
    expect(peekWorkspaceCache(`a${accounts}:7:general`)).toBeUndefined();
  });

  it('in the app, an upload\'s 401 parks', async () => {
    const db = await localDb();
    await rememberWorkspaces(db, [{ id: 7, name: 'Alpha Org', is_default: true, image: null }] as never);
    const onCredentialRejected = vi.fn();
    const attachments = { uploadWorkspaceImage: vi.fn(async () => ({ status: 401, body: {} })) };
    render(<DesktopWork db={db} today={TODAY} online look={DEFAULT_LOOK} onLook={() => undefined} transport={wire().bare}
      profileId={`park${accounts}`} onCredentialRejected={onCredentialRejected} attachments={attachments as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Workspace settings' }));
    await screen.findByTestId('workspace-general-name-row');
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'ok.png', { type: 'image/png' })] } });
    await waitFor(() => expect(onCredentialRejected).toHaveBeenCalled());
  });
});
