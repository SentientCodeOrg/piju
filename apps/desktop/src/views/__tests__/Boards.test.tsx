import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BoardsList } from '@piju/core/view/boards';
import { Boards } from '../Boards';
import { workLabels } from '../../screens/workLabels';
import type { Transport } from '@piju/core/wire/types';

vi.mock('@piju/ui/components/app/index', async importOriginal => ({
  ...await importOriginal<typeof import('@piju/ui/components/app/index')>(),
  SpaceCreate: ({ options, initialTemplateId, onCreate }: {
    options: { workspaceId: number } | null;
    initialTemplateId?: number | null;
    onCreate(draft: { name: string; visibility: string; tenant_id: number; template_id: number }): void;
  }) => <button type="button" onClick={() => onCreate({ name: 'From template', visibility: 'private', tenant_id: options!.workspaceId, template_id: initialTemplateId! })}>
    Create from {initialTemplateId} in {options?.workspaceId}
  </button>,
}));

const data: BoardsList = {
  workspaces: [{
    tenantId: 1, name: 'Acme',
    boards: [{ tenantId: 1, spaceId: 10, name: 'Launch', color: null, emoji: null, open: 3, pinned: true, pinRank: 'a' }],
  }],
};

// Bug: `Boards.tsx` passed `BoardTile` its own `pinnedIcon={<Text>◆</Text>}` —
// a black diamond after a pinned board's name the web never draws (the web's
// own caller, `packages/ui/components/app/HomeView.tsx`, passes no
// `pinnedIcon` at all — `BoardTile`'s own contract for that prop, tested in
// `packages/ui/__tests__/app/home/BoardsStrip.test.tsx`, is "draws nothing
// for a pinned board when the host passes no pinnedIcon, like the web").
describe('Boards — a pinned board matches the web, no ◆', () => {
  it('draws the pinned board with no pin glyph beside its name', () => {
    render(<Boards data={data} labels={workLabels()} onOpen={() => {}} />);
    expect(screen.getByText('Launch')).toBeTruthy();
    expect(screen.queryByText('◆')).toBeNull();
  });
});

it('creates a space from the selected workspace template through the device API', async () => {
  const requests: Array<{ method: string; path: string; body?: unknown; headers: Record<string, string> }> = [];
  const directory = {
    title: 'Spaces', spaces: [], bands: null, sort: 'team', sortTabs: [], search: '', clearHref: null,
    lens: null, empty: null, intro: '', archivedNote: null, countChip: '',
    archive: { label: 'Archived', href: '/spaces?archived=1' }, canCreate: true, defaultWorkspaceId: 1,
    labels: { newSpace: 'New space', templates: 'Templates', useTemplate: 'Use template', saveFailed: 'Could not save' },
    templates: [{ id: 7, name: 'Launch kit', description: null, can_manage: false, workspace_id: 2 }],
  };
  const transport: Transport = async request => {
    requests.push(request);
    if (request.path.startsWith('/api/v1/spaces/create-options')) return { status: 200, headers: {}, body: { workspaceId: 2, labels: { colourCustom: 'Another colour' } } };
    if (request.method === 'POST') return { status: 200, headers: {}, body: { space_id: 42 } };
    return { status: 200, headers: {}, body: directory };
  };

  document.body.innerHTML = '<span id="app-bar-page"></span><div id="app-bar-page-actions"></div>';
  render(<Boards data={data} labels={workLabels()} onOpen={() => {}} transport={transport} online />);
  // The templates are a drawer behind the app bar's toggle, closed by default — as on the web.
  expect(screen.queryByRole('button', { name: 'Use template' })).toBeNull();
  fireEvent.click(await screen.findByTestId('spaces-templates-toggle'));
  expect(document.getElementById('app-bar-page-actions')!.contains(screen.getByTestId('spaces-new-space'))).toBe(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Use template' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Create from 7 in 2' }));
  await waitFor(() => expect(requests.some(request => request.method === 'POST')).toBe(true));
  expect(requests.find(request => request.path.startsWith('/api/v1/spaces/create-options'))?.path)
    .toBe('/api/v1/spaces/create-options?tenant_id=2');
  expect(requests.find(request => request.method === 'POST')).toMatchObject({
    path: '/api/v1/spaces', body: { name: 'From template', visibility: 'private', tenant_id: 2, template_id: 7 },
  });
});
