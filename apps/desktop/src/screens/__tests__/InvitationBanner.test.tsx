import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Transport, WireRequest } from '@piju/core/wire/types';
import { InvitationBanner } from '../InvitationBanner';
import '../../../../../resources/js/lang/en.js';

afterEach(() => { cleanup(); localStorage.clear(); });

const row = { id: 7, tenant_id: 3, tenant_name: 'Acme', role: 'member', expires_at: '2026-10-10T00:00:00+00:00' };
const ok = (body: unknown) => ({ status: 200, headers: {}, body });
const SYNCED = '2026-10-03T10:00:00.000Z';

function wire(post: (req: WireRequest) => ReturnType<Transport>) {
  const asked: WireRequest[] = [];
  const transport: Transport = async req => {
    asked.push(req);
    return req.method === 'GET' ? ok({ invitations: [row] }) : post(req);
  };
  return { transport, asked };
}

it('reads nothing before the session first syncs, then reads', async () => {
  const { transport, asked } = wire(async () => ok({}));
  const view = render(<InvitationBanner transport={transport} syncedAt={null} onJoined={() => {}} />);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(asked).toEqual([]);
  view.rerender(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={() => {}} />);
  expect(await screen.findByText('Acme invited you to join as a member.')).toBeTruthy();
});

it('draws the line, joins with an idempotency key and no tenant header, then re-syncs', async () => {
  const { transport, asked } = wire(async () => ok({ tenant_id: 3 }));
  const onJoined = vi.fn();
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={onJoined} />);
  expect(await screen.findByText('Acme invited you to join as a member.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  await waitFor(() => expect(onJoined).toHaveBeenCalled());
  const post = asked.find(req => req.method === 'POST')!;
  expect(post.path).toBe('/api/v1/invitations/7/accept');
  expect(post.headers['X-Tenant-Id']).toBeUndefined();
  expect(Object.keys(post.headers).length).toBeGreaterThan(1);
  expect(screen.queryByTestId('desktop-invitations')).toBeNull();
});

it('declines and drops the strip', async () => {
  const { transport, asked } = wire(async () => ok({ declined: true }));
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
  await waitFor(() => expect(screen.queryByTestId('desktop-invitations')).toBeNull());
  expect(asked.at(-1)!.path).toBe('/api/v1/invitations/7/decline');
});

it('shows the server sentence on a 422 and keeps the strip', async () => {
  const { transport } = wire(async () => ({ status: 422, headers: {}, body: { error: 'That invitation has expired.', reason: 'x' } }));
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Join' }));
  expect((await screen.findByRole('alert')).textContent).toBe('That invitation has expired.');
  expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy();
});

it('dismiss hides that invitation on this device, across a remount', async () => {
  const { transport } = wire(async () => ok({}));
  const first = render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByTestId('desktop-invitations')).toBeNull();
  first.unmount();
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={() => {}} />);
  await new Promise(done => setTimeout(done, 20));
  expect(screen.queryByTestId('desktop-invitations')).toBeNull();
});

const keyOf = (req: WireRequest) => Object.entries(req.headers).find(([name]) => /idempotency/i.test(name))![1];

it('reuses the idempotency key on a retry after a transport failure, and says so generically', async () => {
  let n = 0;
  const { transport, asked } = wire(async () => (++n === 1 ? { status: 500, headers: {}, body: {} } : ok({ tenant_id: 3 })));
  const onJoined = vi.fn();
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={onJoined} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Join' }));
  expect((await screen.findByRole('alert')).textContent).toBe('That could not be saved. Check your connection and try again.');
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  await waitFor(() => expect(onJoined).toHaveBeenCalled());
  const posts = asked.filter(req => req.method === 'POST');
  expect(keyOf(posts[1])).toBe(keyOf(posts[0]));
});

it('mints a fresh key after a 422', async () => {
  const { transport, asked } = wire(async () => ({ status: 422, headers: {}, body: { error: 'No.', reason: 'invitation_expired' } }));
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Join' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  await waitFor(() => expect(asked.filter(req => req.method === 'POST')).toHaveLength(2));
  const posts = asked.filter(req => req.method === 'POST');
  expect(keyOf(posts[1])).not.toBe(keyOf(posts[0]));
});

it('treats "already used" on Join as joined: drops the row and refreshes', async () => {
  const { transport } = wire(async () => ({ status: 422, headers: {}, body: { error: 'Used.', reason: 'invitation_used' } }));
  const onJoined = vi.fn();
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={onJoined} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Join' }));
  await waitFor(() => expect(onJoined).toHaveBeenCalled());
  expect(screen.queryByTestId('desktop-invitations')).toBeNull();
});

it('a failing refresh after a join is not shown as a refusal', async () => {
  const { transport } = wire(async () => ok({ tenant_id: 3 }));
  const onJoined = vi.fn(async () => { throw new Error('sync down'); });
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={onJoined} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Join' }));
  await waitFor(() => expect(onJoined).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).toBeNull();
});

it('disables every row while any request is in flight', async () => {
  const other = { ...row, id: 8, tenant_name: 'Beta' };
  let release!: () => void;
  const transport: Transport = async req => req.method === 'GET'
    ? ok({ invitations: [row, other] })
    : new Promise(done => { release = () => done(ok({ tenant_id: 3 })); });
  render(<InvitationBanner transport={transport} syncedAt={SYNCED} onJoined={() => {}} />);
  fireEvent.click((await screen.findAllByRole('button', { name: 'Join' }))[0]);
  await waitFor(() => expect((screen.getAllByRole('button', { name: 'Join' })[1] as HTMLButtonElement).disabled).toBe(true));
  release();
  await waitFor(() => expect((screen.getByRole('button', { name: 'Join' }) as HTMLButtonElement).disabled).toBe(false));
});
