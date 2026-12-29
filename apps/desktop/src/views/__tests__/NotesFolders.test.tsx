/**
 * The desktop Notes screen's shelves against the web's (`App/Notes.tsx`,
 * `NotesScreen.php`): the published-shelf question on every way a note is
 * filed, the two reorders, the empty shelf, the no-drag notice and a heading's
 * own share panel. The drag engine is replaced by a catch of the handlers the
 * screen arms it with, so each drop drives the screen's real handler.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import type { Db } from '@piju/core/store/db';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { appBar, localDb, TODAY } from './fixture';

// The page bar's actions (New note, ⋯) portal into the shell's app bar.
beforeEach(appBar);
import '../../../../../resources/js/lang/en.js';
import { askConfirm } from '../../../../../resources/js/web/chrome/confirmStore';
import type { NoteDragHandlers } from '../../../../../resources/js/web/noteDrag';
import { pressItem } from '../../../../../packages/ui/__tests__/app/folderMenu';

vi.mock('../../../../../resources/js/web/chrome/confirmStore', async original => ({
  ...(await original<typeof import('../../../../../resources/js/web/chrome/confirmStore')>()), askConfirm: vi.fn(),
}));
const armed = vi.hoisted(() => ({ handlers: null as NoteDragHandlers | null }));
vi.mock('../../../../../resources/js/web/noteDrag', async original => ({
  ...(await original<typeof import('../../../../../resources/js/web/noteDrag')>()),
  armNoteDrag: async (_root: HTMLElement, handlers: NoteDragHandlers) => { armed.handlers = handlers; },
}));

const CONFIRM = 'This folder is shared. Moving this note here makes it public. Continue?';
const LABELS = {
  title: 'Share', hint: 'Share this', setHint: 'Everything in it', security: 'Anyone with the link', share: 'Share', shareFolder: 'Share the folder',
  save: 'Save', address: 'Address', open: 'Open', copy: 'Copy', copied: 'Copied', pageTitle: 'Title',
  showAuthors: 'Show authors', showAuthorsHint: '', followLinks: 'Follow links', followLinksHint: '',
  passphrase: 'Passphrase', passphrasePlaceholder: '', passphraseClear: 'Clear', lockedOn: 'Locked', lockedOff: 'Unlocked',
  regenerate: 'Regenerate', regenerateConfirm: 'Regenerate?', revoke: 'Revoke', revokeConfirm: 'Stop sharing the folder?', neverSeen: 'Never', sharedBadge: 'Shared',
};

beforeEach(() => {
  armed.handlers = null;
  vi.mocked(askConfirm).mockReset();
});

/** The screen, online through a transport that records every request, the folder shares answered for shelf 800. */
async function open(prepare?: (db: Db) => Promise<unknown>, online = true, share: object | null = null): Promise<{ db: Db; sent: WireRequest[] }> {
  const db = await localDb();
  await prepare?.(db);
  const sent: WireRequest[] = [];
  const transport = async (request: WireRequest): Promise<WireResponse> => {
    sent.push(request);
    if (request.method === 'GET' && request.path === '/api/v1/notes/folders/shares') {
      return { status: 200, headers: {}, body: { folders: [{ id: 800, share }], shareLabels: LABELS } };
    }
    return request.method === 'POST' ? { status: 200, headers: {}, body: { success: true, share: null } } : { status: 404, headers: {}, body: null };
  };
  render(<DesktopWork db={db} today={TODAY} online={online} transport={online ? transport : undefined} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  await screen.findByTestId('notes-surface');
  return { db, sent };
}

const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0)); }); };
const folderOf = (db: Db) => db.all('select folder_id from notes where id = 702');
const published = (db: Db) => db.run('update note_folders set published = 1 where id = 800');
const posted = (sent: WireRequest[], path: string) => sent.filter(request => request.method === 'POST' && request.path === path);

/** Two levels under Minutes (D4): Sub (801) and Deep (802). */
const nested = (db: Db) => db.run(`insert into note_folders (tenant_id, id, space_id, parent_id, name, rank, published) values
  (1, 801, 10, 800, 'Sub', 'b', 0), (1, 802, 10, 801, 'Deep', 'c', 0)`);

describe('nested shelves (D4)', () => {
  it('a note dropped on the deepest shelf files there, asking first when an ancestor is published', async () => {
    const { db, sent } = await open(async (one) => { await nested(one); await published(one); }, true, { url: 'https://piju.test/p/x', title: null, showAuthors: false, followLinks: false, locked: false, lastViewedAt: null, lastSeenSaid: null });
    await screen.findByTestId('notes-group-folder-802');
    await waitFor(() => expect(armed.handlers).not.toBeNull());

    vi.mocked(askConfirm).mockResolvedValueOnce(true);
    act(() => armed.handlers!.onNoteDropped({ noteId: 702, folderId: 802, noteIds: [702] }));
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: CONFIRM })));
    await waitFor(() => expect(posted(sent, '/api/v1/spaces/10/notes/reorder')).toHaveLength(1));
    expect(posted(sent, '/api/v1/spaces/10/notes/reorder')[0].body).toEqual({ folder_id: 802, note_ids: [702] });
    await waitFor(async () => expect(await folderOf(db)).toEqual([{ folder_id: 802 }]));
  });

  it('the folder filter covers the subtree, and its picker lists the shelves indented', async () => {
    await open(async (one) => { await nested(one); await one.run('update notes set folder_id = 802 where id = 702'); }, false);
    await screen.findByRole('link', { name: /Ideas/ });
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.click(screen.getByTestId('notes-toolbar-picker-folder-btn'));
    const panel = await screen.findByTestId('notes-toolbar-picker-folder-panel');
    expect(within(panel).getByText('Deep').textContent).toBe('\u2003\u2003Deep');
    fireEvent.click(within(panel).getByText('Minutes'));

    await waitFor(() => expect(screen.queryByRole('link', { name: /Running order/ })).toBeNull());
    expect(screen.getByRole('link', { name: /Ideas/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Committee, 2 Sep/ })).toBeTruthy();

    // The pane's shelf select indents the tree too.
    fireEvent.click(screen.getByRole('link', { name: /Ideas/ }));
    const select = await waitFor(() => { const found = document.querySelector<HTMLSelectElement>('select[data-note-folder]'); expect(found).not.toBeNull(); return found!; });
    expect([...select.options].map(option => option.textContent)).toEqual(expect.arrayContaining(['Minutes', '\u00a0\u00a0\u00a0Sub', '\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0Deep']));
  });
});

describe('the notes screen\'s shelves', () => {
  it('asks before the pane\'s shelf select files a note into a published shelf, and marks it shared', async () => {
    const { db } = await open(published, false);
    fireEvent.click(await screen.findByRole('link', { name: /Ideas/ }));
    const before = await folderOf(db);
    const select = await waitFor(() => { const found = document.querySelector<HTMLSelectElement>('select[data-note-folder]'); expect(found).not.toBeNull(); return found!; });
    expect([...select.options].map(option => option.textContent)).toContain('Minutes · Shared');

    vi.mocked(askConfirm).mockResolvedValueOnce(false);
    fireEvent.change(select, { target: { value: '800' } });
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: CONFIRM })));
    await flush();
    expect(await entries(db)).toEqual([]);
    expect(await folderOf(db)).toEqual(before);

    vi.mocked(askConfirm).mockResolvedValueOnce(true);
    fireEvent.change(select, { target: { value: '800' } });
    await waitFor(async () => expect(await db.all('select folder_id from notes where id = 702')).toEqual([{ folder_id: 800 }]));
  });

  it('asks before the row menu\'s Move to files a note into a published shelf', async () => {
    const { db } = await open(published, false);
    await screen.findByRole('link', { name: /Ideas/ });
    const before = await folderOf(db);
    const pick = async () => {
      fireEvent.click(document.querySelector('[data-note-row="702"] [data-note-menu-open]')!);
      fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Move to'));
      fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Minutes'));
    };
    vi.mocked(askConfirm).mockResolvedValueOnce(false);
    await pick();
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: CONFIRM })));
    await flush();
    expect(await entries(db)).toEqual([]);
    expect(await folderOf(db)).toEqual(before);

    vi.mocked(askConfirm).mockResolvedValueOnce(true);
    await pick();
    await waitFor(async () => expect(await folderOf(db)).toEqual([{ folder_id: 800 }]));
  });

  it('posts a drop\'s whole shelf order to the reorder route — asking first when it lands in a published shelf', async () => {
    // Published, as its owner's own read says too — the fresher of the two wins.
    const { sent } = await open(published, true, { url: 'https://piju.test/p/x', title: null, showAuthors: false, followLinks: false, locked: false, lastViewedAt: null, lastSeenSaid: null });
    await screen.findByRole('link', { name: /Ideas/ });
    await waitFor(() => expect(armed.handlers).not.toBeNull());

    // Within its own shelf: no question, the order posted.
    act(() => armed.handlers!.onNoteDropped({ noteId: 702, folderId: null, noteIds: [702, 700] }));
    await waitFor(() => expect(posted(sent, '/api/v1/spaces/10/notes/reorder')).toHaveLength(1));
    expect(askConfirm).not.toHaveBeenCalled();
    // 700 is pinned: it never rides in a shelf's order.
    expect(posted(sent, '/api/v1/spaces/10/notes/reorder')[0].body).toEqual({ folder_id: null, note_ids: [702] });
    expect(posted(sent, '/api/v1/spaces/10/notes/reorder')[0].headers?.['X-Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);

    // Into the published shelf: declined, nothing sent; agreed, sent.
    vi.mocked(askConfirm).mockResolvedValueOnce(false);
    act(() => armed.handlers!.onNoteDropped({ noteId: 702, folderId: 800, noteIds: [702, 701] }));
    await waitFor(() => expect(askConfirm).toHaveBeenCalledTimes(1));
    await flush();
    expect(posted(sent, '/api/v1/spaces/10/notes/reorder')).toHaveLength(1);
    vi.mocked(askConfirm).mockResolvedValueOnce(true);
    act(() => armed.handlers!.onNoteDropped({ noteId: 702, folderId: 800, noteIds: [702, 701] }));
    await waitFor(() => expect(posted(sent, '/api/v1/spaces/10/notes/reorder')).toHaveLength(2));
    expect(posted(sent, '/api/v1/spaces/10/notes/reorder')[1].body).toEqual({ folder_id: 800, note_ids: [702, 701] });
    await flush();
    expect(posted(sent, '/api/v1/spaces/10/notes/reorder')).toHaveLength(2);
  });

  it('lets a shelf be picked up where its board has two, and posts the new shelf order', async () => {
    const { sent } = await open(db => db.run("insert into note_folders (tenant_id, id, space_id, name, rank) select tenant_id, 801, 10, 'Budget', 'b' from note_folders where id = 800"));
    await waitFor(() => expect(document.querySelector('[data-folder-id="800"][data-folder-drag]')).not.toBeNull());
    await waitFor(() => expect(armed.handlers).not.toBeNull());
    act(() => armed.handlers!.onFolderDropped({ folderIds: [801, 800] }));
    await waitFor(() => expect(posted(sent, '/api/v1/spaces/10/notes/folders/reorder')).toHaveLength(1));
    expect(posted(sent, '/api/v1/spaces/10/notes/folders/reorder')[0].body).toEqual({ folder_ids: [801, 800] });
  });

  it('the folder chip\'s ✕ lets every shelf back', async () => {
    await open(async (one) => { await nested(one); await one.run('update notes set folder_id = 802 where id = 702'); }, false);
    await screen.findByRole('link', { name: /Running order/ });
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.click(screen.getByTestId('notes-toolbar-picker-folder-btn'));
    fireEvent.click(within(await screen.findByTestId('notes-toolbar-picker-folder-panel')).getByText('Minutes'));
    await waitFor(() => expect(screen.queryByRole('link', { name: /Running order/ })).toBeNull());
    fireEvent.click(screen.getByTestId('notes-toolbar-chip-folder-remove'));
    expect(await screen.findByRole('link', { name: /Running order/ })).toBeTruthy();
    expect(screen.queryByTestId('notes-toolbar-chip-folder')).toBeNull();
  });

  it('says an empty shelf is empty, and why the list cannot be dragged', async () => {
    await open(db => db.run("insert into note_folders (tenant_id, id, space_id, name, rank) select tenant_id, 801, 10, 'Budget', 'b' from note_folders where id = 800"), false);
    expect(await screen.findByText('Nothing on this shelf yet.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.click(screen.getByTestId('notes-toolbar-pinned-only'));
    expect(await screen.findByText('The list is narrowed, so notes cannot be dragged. Clear the filters to move them.')).toBeTruthy();
  });

  it('publishes a shelf from its heading through the API, then reads the shares again', async () => {
    const { sent } = await open();
    await screen.findByTestId('notes-group-folder-800-actions');
    pressItem('notes-group-folder-800-share');
    fireEvent.click(await screen.findByTestId('notes-group-folder-800-share-do'));
    await waitFor(() => expect(posted(sent, '/api/v1/notes/folders/800/share')).toHaveLength(1));
    await waitFor(() => expect(sent.filter(request => request.path === '/api/v1/notes/folders/shares')).toHaveLength(2));
  });
});
