// @vitest-environment jsdom
/**
 * S1: New space — the options read (and its re-read under another workspace),
 * the POST body, a refusal's own sentence, and no request with no transport.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { mobileLabels } from '@piju/ui/mobile-labels';

const held = vi.hoisted(() => ({
  offline: false,
  lens: null as number | null,
  refuse: false,
  calls: [] as { method: string; path: string; body?: unknown }[],
  syncAfter: vi.fn(async () => {}),
}));

const transport = async (request: { method: string; path: string; body?: unknown }) => {
  held.calls.push({ method: request.method, path: request.path, body: request.body });
  if (request.method === 'POST') {
    return held.refuse
      ? { status: 422, headers: {}, body: { message: 'That name is taken.' } }
      : { status: 200, headers: {}, body: { success: true, space_id: 77 } };
  }

  return { status: 200, headers: {}, body: { workspaceId: request.path.includes('tenant_id=2') ? 2 : 1, workspaces: [], labels: {} } };
};

vi.mock('react-native-svg', () => ({
  default: ({ children }: { children: React.ReactNode }) => <svg>{children}</svg>,
  Path: ({ d }: { d: string }) => <path d={d} />,
}));
vi.mock('react-native', async () => ({ ...(await import('@piju/ui')) }));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }), space: new Proxy({}, { get: () => 8 }), themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 14 } }));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({ Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p> }));
vi.mock('../../workspaceLens', () => ({ useWorkspaceLens: () => held.lens }));
vi.mock('@piju/ui/components/app/SpaceCreate', () => ({
  SpaceCreate: (props: { icon: (glyph: string) => React.ReactNode; options: { workspaceId: number }; error: string | null; busy: boolean; onCreate: (d: unknown) => void; onWorkspace: (id: number) => void }) => (
    <div>
      <p>workspace-{props.options.workspaceId}</p>
      <span data-testid="face">{props.icon('fas fa-inbox')}</span>
      <span data-testid="people">{props.icon('fas fa-users')}</span>
      {props.error ? <p>{props.error}</p> : null}
      <button onClick={() => props.onWorkspace(2)}>pick-2</button>
      <button onClick={() => props.onCreate({ name: 'Garden', visibility: 'private' })}>create</button>
      <button onClick={() => props.onCreate({ name: 'Garden', visibility: 'private', tenant_id: 2 })}>create-in-2</button>
    </div>
  ),
}));
vi.mock('../../state', () => ({
  useApp: () => ({ locale: 'en', offline: held.offline, transport, syncAfter: held.syncAfter }),
}));

import { SpaceCreateScreen } from '../SpaceCreateScreen';

afterEach(() => {
  cleanup();
  held.calls = [];
  held.offline = false;
  held.lens = null;
  held.refuse = false;
  held.syncAfter.mockClear();
});

it('says it needs a connection, and asks nothing, with no transport', () => {
  held.offline = true;
  render(<SpaceCreateScreen onClose={() => {}} onCreated={() => {}} />);

  expect(screen.getByText(mobileLabels('en').needsConnection)).toBeTruthy();
  expect(held.calls).toEqual([]);
});

it('opens on the lens workspace, and a workspace switch re-reads with tenant_id', async () => {
  held.lens = 2;
  render(<SpaceCreateScreen onClose={() => {}} onCreated={() => {}} />);

  await screen.findByText('workspace-2');
  expect(held.calls[0].path).toBe('/api/v1/spaces/create-options?tenant_id=2');

  cleanup();
  held.calls = [];
  held.lens = null;
  render(<SpaceCreateScreen onClose={() => {}} onCreated={() => {}} />);
  await screen.findByText('workspace-1');
  expect(held.calls[0].path).toBe('/api/v1/spaces/create-options');

  fireEvent.click(screen.getByText('pick-2'));
  await screen.findByText('workspace-2');
  expect(held.calls[1].path).toBe('/api/v1/spaces/create-options?tenant_id=2');
});

it('posts the draft as the body, syncs, then reports the new space under the offer\'s workspace', async () => {
  const onCreated = vi.fn();
  render(<SpaceCreateScreen onClose={() => {}} onCreated={onCreated} />);
  await screen.findByText('workspace-1');

  await act(async () => { fireEvent.click(screen.getByText('create')); });

  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ tenantId: 1, spaceId: 77 }));
  expect(held.calls.at(-1)).toMatchObject({ method: 'POST', path: '/api/v1/spaces', body: { name: 'Garden', visibility: 'private' } });
  expect(held.syncAfter).toHaveBeenCalledTimes(1);
});

// Z6: the space is made where the draft says, even while the options re-read for that workspace is still in flight.
it('opens the new space under the draft\'s workspace, not the offer\'s', async () => {
  const onCreated = vi.fn();
  render(<SpaceCreateScreen onClose={() => {}} onCreated={onCreated} />);
  await screen.findByText('workspace-1');

  await act(async () => { fireEvent.click(screen.getByText('create-in-2')); });

  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ tenantId: 2, spaceId: 77 }));
});

it('shows a refusal\'s own sentence and does not report a space', async () => {
  held.refuse = true;
  const onCreated = vi.fn();
  render(<SpaceCreateScreen onClose={() => {}} onCreated={onCreated} />);
  await screen.findByText('workspace-1');

  fireEvent.click(screen.getByText('create'));

  await screen.findByText('That name is taken.');
  expect(onCreated).not.toHaveBeenCalled();
});

it('draws the catalogue icons from their outlines, not an empty square', async () => {
  render(<SpaceCreateScreen onClose={() => {}} onCreated={() => {}} />);
  await screen.findByText('workspace-1');

  expect(screen.getByTestId('face').querySelector('path')?.getAttribute('d')).toBeTruthy();
});

// Z8: a name the catalogue carries is drawn from it (solid), never swapped for an outline glyph.
it('draws a catalogue icon from the catalogue even when the glyph map names it too', async () => {
  render(<SpaceCreateScreen onClose={() => {}} onCreated={() => {}} />);
  await screen.findByText('workspace-1');

  expect(screen.getByTestId('people').querySelector('path')?.getAttribute('d')).toBeTruthy();
});
