/**
 * S0 review — the workspace route (`{kind:'workspace', tenantId, tab}`):
 * M3 (trusts a stale `tenantId`), L4 (`sectionBack` only ever set in
 * `openWorkspace`), L5 (the account card's own row inside the section).
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpTransport } from '@piju/core/wire/transport';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../DesktopWork';
import { keepPlace, forgetPlace } from '../keptPlace';
import { forgetWorkspaceCache } from '../SettingsWorkspace';
import { DEFAULT_LOOK } from '../../look';
import { localDb, TODAY } from '../../views/__tests__/fixture';

/** Records every `/api/v1/workspace/{tenant}/...` request the General read makes. */
function workspaceWire() {
  const requested: number[] = [];
  const fetch = vi.fn(async (url: string) => {
    const m = new URL(url).pathname.match(/^\/api\/v1\/workspace\/(\d+)\//);
    if (m) requested.push(Number(m[1]));
    if (url.includes('/profile')) return new Response(JSON.stringify({ profile: { id: 7, name: 'Ada', email: 'ada@example.test', timezone: null } }));
    return new Response(JSON.stringify({}), { status: 403 });
  });
  return { requested, transport: httpTransport({ baseUrl: 'https://web.piju.app', token: 'tok', fetch: fetch as never }) };
}

const { heard } = vi.hoisted(() => ({ heard: new Map<string, (event: { payload: unknown }) => void>() }));
vi.mock('@tauri-apps/api/event', () => ({
  emitTo: async () => {},
  listen: async (name: string, callback: (event: { payload: unknown }) => void) => { heard.set(name, callback); return () => heard.delete(name); },
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));

const TRANSPORT = async () => ({ status: 200, headers: {}, body: { profile: { id: 7, name: 'Ada', email: 'ada@example.test', timezone: null } } });
const menu = (name: string, payload?: unknown) => act(() => { heard.get(`menu://${name}`)?.({ payload }); });
const lit = () => document.querySelector('[aria-current="page"]')?.textContent ?? null;
const picker = () => document.getElementById('workspace-sidebar-pick') as HTMLSelectElement | null;
const openWorkspaceFromMenu = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
  fireEvent.click(screen.getByRole('link', { name: 'Workspace settings' }));
};

afterEach(() => { cleanup(); heard.clear(); forgetPlace(); forgetWorkspaceCache(); });

describe('M3 — the route trusts route.tenantId', () => {
  it('a stale tenantId (kept from a remount, a workspace since left) is replaced once the real list has loaded — the General read is asked again, this time for a real tenant', async () => {
    const db = await localDb();
    const { requested, transport } = workspaceWire();
    keepPlace(db, 'acct-m3', { kind: 'workspace', tenantId: 999999, tab: 'general' }, {});
    // `online` — the section's own General read only fires online (`SettingsWorkspace`'s `useRead`).
    render(<DesktopWork db={db} profileId="acct-m3" today={TODAY} online look={DEFAULT_LOOK} onLook={() => undefined}
      accountLabel="Signed in" transport={transport} />);

    // The read fires once for the stale tenant this route was kept with,
    // before `workspaces` loads and the correcting effect can run.
    await waitFor(() => expect(requested).toContain(999999));
    // Once corrected, a real tenant is asked for — never left stuck on the tenant that is gone.
    await waitFor(() => expect(requested.some(id => [GALA, STUDIO].includes(id))).toBe(true));
  });

  it('a route naming a tenant that is still in the list is left alone', async () => {
    const db = await localDb();
    const { requested, transport } = workspaceWire();
    keepPlace(db, 'acct-m3b', { kind: 'workspace', tenantId: STUDIO, tab: 'general' }, {});
    render(<DesktopWork db={db} profileId="acct-m3b" today={TODAY} online look={DEFAULT_LOOK} onLook={() => undefined}
      accountLabel="Signed in" transport={transport} />);

    await waitFor(() => expect(requested.length).toBeGreaterThan(0));
    expect(requested.every(id => id === STUDIO)).toBe(true);
  });
});

describe('L4 — sectionBack', () => {
  it('survives a keyed remount (a language switch), the same way route and drafts do', async () => {
    const db = await localDb();
    const draw = () => render(<DesktopWork db={db} profileId="acct-l4" today={TODAY} online={false} look={DEFAULT_LOOK} onLook={() => undefined}
      accountLabel="Signed in" transport={TRANSPORT} />);
    draw();
    await waitFor(() => expect(heard.has('menu://go')).toBe(true));
    await menu('go', 'notes');
    await waitFor(() => expect(lit()).toBe('Notes'));
    await openWorkspaceFromMenu();
    await waitFor(() => expect(picker()).toBeTruthy());
    cleanup();

    // A fresh mount (a language switch) — `route` and `sectionBack` both come
    // back from `keptPlace`, never the hardcoded `{ kind: 'home' }`.
    draw();
    await waitFor(() => expect(picker()).toBeTruthy());
    fireEvent.click(screen.getByText('Back to your work'));
    await waitFor(() => expect(lit()).toBe('Notes'));
  });

  it('entered through ⌘[/⌘] with no earlier trail place, Back goes Home rather than a stale opener', async () => {
    const db = await localDb();
    // Simulates a remount landing straight on the workspace route with a
    // sectionBack persisted from a session the fresh trail knows nothing
    // about — `mine` here, never visited in THIS mount.
    keepPlace(db, 'acct-l4b', { kind: 'workspace', tenantId: GALA, tab: 'general' }, {}, null, { kind: 'mine' } as never);
    render(<DesktopWork db={db} profileId="acct-l4b" today={TODAY} online={false} look={DEFAULT_LOOK} onLook={() => undefined}
      accountLabel="Signed in" transport={TRANSPORT} />);
    await waitFor(() => expect(picker()).toBeTruthy());
    await waitFor(() => expect(heard.has('menu://go')).toBe(true));

    // Away, then back onto the (now first-in-trail) workspace place.
    await menu('go', 'notes');
    await waitFor(() => expect(lit()).toBe('Notes'));
    await menu('back');
    await waitFor(() => expect(picker()).toBeTruthy());

    fireEvent.click(screen.getByText('Back to your work'));
    await waitFor(() => expect(lit()).toBe('Home'));
  });
});

describe('L5 — the account card\'s own row keeps the current workspace', () => {
  it('opened from inside the section, it keeps route.tenantId rather than the rail lens\'s own place', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} profileId="acct-l5" today={TODAY} online={false} look={DEFAULT_LOOK} onLook={() => undefined}
      accountLabel="Signed in" transport={TRANSPORT} />);
    await openWorkspaceFromMenu();
    await waitFor(() => expect(picker()).toBeTruthy());
    // Switch to the OTHER workspace via the section's own picker.
    const other = [GALA, STUDIO].find(id => id !== Number(picker()!.value))!;
    fireEvent.change(picker()!, { target: { value: String(other) } });
    await waitFor(() => expect(Number(picker()!.value)).toBe(other));

    // `SettingsWorkspace`'s own "last visited" memory (`workspacePlace`'s
    // `ask ?? last`) would otherwise happen to agree with `route.tenantId`
    // here too, having just been updated by the switch above — wiped so this
    // test isolates the account card's OWN fix (L5) from that other one.
    forgetWorkspaceCache();

    // The account card's own "Workspace settings" row, pressed again from inside the section.
    await openWorkspaceFromMenu();
    await waitFor(() => expect(picker()).toBeTruthy());
    expect(Number(picker()!.value)).toBe(other);
  });
});
