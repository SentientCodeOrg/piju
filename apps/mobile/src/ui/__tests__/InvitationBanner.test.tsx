// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui') }));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: (_t, key) => `colour.${String(key)}` }),
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));

const app = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('../state', () => ({ useApp: () => app.value }));
const marks = vi.hoisted(() => new Map<string, string>());
vi.mock('@piju/core/store/store', () => ({
  readMark: async (_db: unknown, name: string) => marks.get(name) ?? null,
  writeMark: async (_db: unknown, name: string, at: string) => { marks.set(name, at); },
}));

import { InvitationBanner } from '../InvitationBanner';

afterEach(() => { cleanup(); marks.clear(); });

const row = { id: 7, tenant_id: 3, tenant_name: 'Acme', role: 'admin', expires_at: '2026-10-10T00:00:00+00:00' };

function setup(post: () => Promise<{ status: number; headers: object; body: unknown }>, tenantName = 'Acme') {
  const asked: { method: string; path: string; headers?: Record<string, string> }[] = [];
  const syncNow = vi.fn(async () => {});
  app.value = {
    locale: 'en', db: {}, syncedAt: 1, syncNow,
    transport: async (req: { method: string; path: string; headers?: Record<string, string> }) => {
      asked.push(req);
      return req.method === 'GET' ? { status: 200, headers: {}, body: { invitations: [{ ...row, tenant_name: tenantName }] } } : post();
    },
  };
  return { asked, syncNow };
}

it('draws the line, joins, then syncs', async () => {
  const { asked, syncNow } = setup(async () => ({ status: 200, headers: {}, body: { tenant_id: 3 } }));
  render(<InvitationBanner />);
  expect(await screen.findByText('Acme invited you to join as an admin.')).toBeTruthy();
  fireEvent.click(screen.getByText('Join'));
  await waitFor(() => expect(syncNow).toHaveBeenCalled());
  expect(asked.at(-1)!.path).toBe('/api/v1/invitations/7/accept');
  expect(screen.queryByTestId('invitation-banner')).toBeNull();
});

it('shows the server sentence on a 422', async () => {
  setup(async () => ({ status: 422, headers: {}, body: { error: 'That invitation has expired.', reason: 'x' } }));
  render(<InvitationBanner />);
  fireEvent.click(await screen.findByText('Join'));
  expect(await screen.findByText('That invitation has expired.')).toBeTruthy();
});

it('dismiss persists a mark and a remount stays hidden', async () => {
  setup(async () => ({ status: 200, headers: {}, body: {} }));
  const first = render(<InvitationBanner />);
  fireEvent.click(await screen.findByLabelText('Dismiss'));
  await waitFor(() => expect(marks.has('invitation.dismissed.7')).toBe(true));
  first.unmount();
  render(<InvitationBanner />);
  await new Promise((done) => setTimeout(done, 20));
  expect(screen.queryByTestId('invitation-banner')).toBeNull();
});

const keyOf = (req: { headers?: Record<string, string> }) => Object.entries(req.headers ?? {}).find(([name]) => /idempotency/i.test(name))![1];

it('reuses the key on a retry after a transport failure, and says so generically', async () => {
  let n = 0;
  const { asked, syncNow } = setup(async () => (++n === 1 ? { status: 500, headers: {}, body: {} } : { status: 200, headers: {}, body: { tenant_id: 3 } }));
  render(<InvitationBanner />);
  fireEvent.click(await screen.findByText('Join'));
  expect(await screen.findByText('That could not be saved. Check your connection and try again.')).toBeTruthy();
  fireEvent.click(screen.getByText('Join'));
  await waitFor(() => expect(syncNow).toHaveBeenCalled());
  const posts = asked.filter((req) => req.method === 'POST');
  expect(keyOf(posts[1])).toBe(keyOf(posts[0]));
});

it('treats "already used" on Join as joined: drops the row and syncs', async () => {
  const { syncNow } = setup(async () => ({ status: 422, headers: {}, body: { error: 'Used.', reason: 'invitation_used' } }));
  render(<InvitationBanner />);
  fireEvent.click(await screen.findByText('Join'));
  await waitFor(() => expect(syncNow).toHaveBeenCalled());
  expect(screen.queryByTestId('invitation-banner')).toBeNull();
});

it('a failing sync after a join is not shown as a refusal', async () => {
  const { syncNow } = setup(async () => ({ status: 200, headers: {}, body: { tenant_id: 3 } }));
  syncNow.mockRejectedValue(new Error('down'));
  render(<InvitationBanner />);
  fireEvent.click(await screen.findByText('Join'));
  await waitFor(() => expect(syncNow).toHaveBeenCalled());
  expect(screen.queryByText('down')).toBeNull();
});

it('does not expand $ patterns in a workspace name', async () => {
  setup(async () => ({ status: 200, headers: {}, body: {} }), "Ac$&me $'");
  render(<InvitationBanner />);
  expect(await screen.findByText("Ac$&me $' invited you to join as an admin.")).toBeTruthy();
});
