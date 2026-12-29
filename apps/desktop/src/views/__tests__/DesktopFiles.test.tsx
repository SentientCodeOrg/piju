import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import type { Db } from '@piju/core/store/db';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import { DesktopFiles } from '../DesktopFiles';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }));

afterEach(() => { cleanup(); vi.mocked(invoke).mockReset(); });

it('shows synced names even when their bytes have never been cached', async () => {
  vi.mocked(invoke).mockResolvedValue([250, 12, [{ id: 9, name: 'plan.pdf', bytes: 12 }]]);
  const db = { all: vi.fn().mockResolvedValue([
    { id: 9, name: 'plan.pdf', task_id: 3, task_title: 'Plan' },
    { id: 10, name: 'other.pdf', task_id: 3, task_title: 'Plan' },
  ]) } as unknown as Db;
  const onOpenFile = vi.fn();
  render(<DesktopFiles db={db} tenantId={1} spaceId={42} online={false} onBack={vi.fn()} backLabel="Launch"
    onOpenFile={onOpenFile} onOpenTask={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'plan.pdf' }));
  expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ id: 9, name: 'plan.pdf' }));
  expect(screen.getByRole('button', { name: 'other.pdf' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Files' })).toBeTruthy();
});

it('uses the web file cabinet data and sends a type filter to the board endpoint', async () => {
  const requests: string[] = [];
  const transport = async (request: WireRequest): Promise<WireResponse> => {
    requests.push(request.path);
    return { status: 200, headers: {}, body: {
      tabs: { label: 'View', items: [{ key: 'board', label: 'Board', glyph: 'fas fa-table', href: '/spaces/42', current: false, inertia: false }, { key: 'files', label: 'Files', glyph: 'fas fa-paperclip', href: '/spaces/42?view=files', current: true, inertia: false }] },
      search: { action: '/spaces/42', value: '', hidden: [{ name: 'view', value: 'files' }] }, clearHref: '/spaces/42?view=files',
      files: [], truncated: false, truncatedNote: null,
      empty: { title: 'No files here', hint: 'Attach one to a task' },
      countChip: '0 files', totalChip: null,
      labels: { layoutGrid: 'Grid', layoutList: 'List', clear: 'Clear', closePanel: 'Close', search: 'Search files', download: 'Download', preview: 'Preview' },
      pickers: {
        type: { label: 'All files', title: 'Type', glyph: 'fas fa-filter', on: false, clearHref: null, choices: [{ key: '', label: 'All files', href: '/spaces/42?view=files', glyph: null, current: true }, { key: 'images', label: 'Images', href: '/spaces/42?view=files&ftype=images', glyph: null, current: false }] },
        uploader: null,
        sort: { label: 'Recent', title: 'Sort', glyph: 'fas fa-sort', on: false, clearHref: null, choices: [{ key: 'recent', label: 'Recent', href: '/spaces/42?view=files&fsort=recent', glyph: null, current: true }] },
      },
    } };
  };

  const onView = vi.fn();
  render(<DesktopFiles onView={onView} spaceId={42} transport={transport} online onBack={vi.fn()} backLabel="Launch"
    onOpenFile={vi.fn()} onOpenTask={vi.fn()} />);

  expect(await screen.findByText('No files here')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'All files' }));
  fireEvent.click(screen.getByRole('link', { name: 'Images' }));
  await waitFor(() => expect(requests.some(path => path.includes('/api/v1/spaces/42/files?') && path.includes('ftype=images'))).toBe(true));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'agenda' } });
  fireEvent.submit(screen.getByTestId('files-search'));
  await waitFor(() => expect(requests.some(path => path.includes('fq=agenda'))).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(screen.getByRole('button', { name: 'List' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByTestId('view-switch-board'));
  expect(onView).toHaveBeenCalledWith('board', undefined);
});

it('opens My tasks Files using the personal board and keeps its names after clearing the byte cache', async () => {
  const { localDb, MY_BOARD, TODAY } = await import('./fixture');
  const { GALA } = await import('@piju/core/view/__tests__/world');
  const { DesktopWork } = await import('../../screens/DesktopWork');
  const db = await localDb();
  await db.run('insert into links (tenant_id, task_id, space_id, is_home, rank) values (?, ?, ?, 0, 0)', [GALA, 6, MY_BOARD]);
  await db.run("insert into attachments (tenant_id, id, task_id, filename, original_name, mime_type, size_bytes, created_at) values (?, 999, 6, 'saved.pdf', 'Saved agenda.pdf', 'application/pdf', 12, '2026-09-27T10:00:00Z')", [GALA]);
  vi.mocked(invoke).mockImplementation(async command => command === 'attachment_cache_status' ? [250, 0, []] : null);
  render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Files' }));
  expect(await screen.findByRole('button', { name: 'Saved agenda.pdf' })).toBeTruthy();
  expect(screen.getByTestId('view-switch-files').className).toContain('active');
});

it('uses the selected workspace personal board for My tasks Files', async () => {
  const { localDb, MY_BOARD, TODAY } = await import('./fixture');
  const { GALA, STUDIO } = await import('@piju/core/view/__tests__/world');
  const { readLocal } = await import('../../screens/localProjection');
  const { windowFor } = await import('@piju/core/sync/sync');
  const db = await localDb();
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (?, 99, 'My studio tasks', 'private', 1)", [STUDIO]);
  const all = await readLocal(db, { kind: 'mine' }, TODAY, windowFor(TODAY));
  const narrowed = await readLocal(db, { kind: 'mine' }, TODAY, windowFor(TODAY), STUDIO);
  expect(all.kind === 'mine' && all.filesBoard).toEqual({ tenantId: GALA, spaceId: MY_BOARD });
  expect(narrowed.kind === 'mine' && narrowed.filesBoard).toEqual({ tenantId: STUDIO, spaceId: 99 });
});

it('A1: lists a note\'s file under its note, offline and online', async () => {
  const db = { all: vi.fn().mockResolvedValue([
    { id: 11, name: 'photo.png', task_id: null, note_id: 40, task_title: 'Minutes' },
  ]) } as unknown as Db;
  const onOpenNote = vi.fn();
  const onOpenTask = vi.fn();
  render(<DesktopFiles db={db} tenantId={1} spaceId={42} online={false} onBack={vi.fn()} backLabel="Launch"
    onOpenFile={vi.fn()} onOpenTask={onOpenTask} onOpenNote={onOpenNote} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Minutes' }));
  expect(onOpenNote).toHaveBeenCalledWith(40);
  expect(onOpenTask).not.toHaveBeenCalled();
  expect(String(vi.mocked(db.all).mock.calls[0][0])).toContain('left join notes');
});
