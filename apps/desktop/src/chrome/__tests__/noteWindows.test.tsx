import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import { forkNoteWithin } from '@piju/core/store/apply';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../../screens/DesktopWork';
import { follow } from '../../rich/links';
import { setImageSource } from '../../rich/images';
import { closeNoteWindowOf, closeNoteWindows, openNoteWindow } from '../noteWindows';
import { closeTaskWindows, openTaskWindow } from '../taskWindows';
import { workLabels } from '../../screens/workLabels';
import { localDb, ownEverything, TODAY } from '../../views/__tests__/fixture';
import '../../../../../resources/js/lang/en.js';

/** A note link's "Open" on the desktop: its own window, main's side of the relay. */
(globalThis as { isTauri?: boolean }).isTauri = true;
const invoked = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: Record<string, unknown>) => { invoked.push({ command, args }); },
}));
const sent = vi.hoisted(() => [] as { target: string; event: string; payload: Record<string, unknown> }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
  emit: async () => {},
  emitTo: async (target: string, event: string, payload: Record<string, unknown>) => {
    sent.push({ target, event, payload });
    // The window as `noteWindow.tsx` is: told to close, it closes and says so.
    if (event === 'note:close') setTimeout(() => heard.get('note:closed')?.({ payload: pairOf(target) }));
    if (event === 'task:close') setTimeout(() => heard.get('task:closed')?.({ payload: { ...pairOf(target), draft: {} } }));
  },
}));
// A PDF, picked for Image: still uploaded — the note's editor links it.
const picked = vi.hoisted(() => ({ uri: 'file:///p.pdf', name: 'p.pdf', type: 'application/pdf' }));
vi.mock('../../platform/attachments', async importOriginal => ({
  ...await importOriginal<typeof import('../../platform/attachments')>(),
  pickAttachmentFile: async () => picked,
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ show: async () => {}, setFocus: async () => {} }) }));

const pairOf = (label: string) => { const [, tenant, id] = label.split('-'); return { tenant: Number(tenant), id: Number(id) }; };
const LABEL = `note-${GALA}-701`;
const to = (event: string, target = LABEL) => sent.filter(one => one.event === event && one.target === target);
const fromWindow = (event: string, payload: Record<string, unknown> = {}, label = LABEL) =>
  heard.get(event)!({ payload: { ...pairOf(label), ...payload } });
const reply = async (nonce: number) => {
  await waitFor(() => expect(to('note:reply').some(one => one.payload.nonce === nonce)).toBe(true));
  return to('note:reply').find(one => one.payload.nonce === nonce)!.payload;
};
const opens = () => invoked.filter(one => one.command === 'note_open').map(one => one.args);

async function openFromMain() {
  const db = await localDb();
  await ownEverything(db);
  render(<DesktopWork db={db} profileId="account-1" today={TODAY} online={false} revision={0} />);
  follow('/notes/701/open');
  await waitFor(() => expect(opens()).toEqual([{ tenant: GALA, id: 701 }]));
  return db;
}

beforeEach(() => { invoked.length = 0; sent.length = 0; });
afterEach(() => Promise.all([closeNoteWindows(), closeTaskWindows()]));

/** Main's Notes pane on note 701, writing it. */
async function editInMain() {
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  fireEvent.click(await screen.findByRole('link', { name: /Committee, 2 Sep/ }));
  await screen.findByTestId('notes-pane-title-input');
}

describe('a note link opens the note in its own window', () => {
  it("main's link asks Rust for the window and stays where it is", async () => {
    await openFromMain();
    expect(document.querySelector('[data-testid="notes-pane"]')).toBeNull();
  });

  it('the window is pushed the note when it asks, with its board', async () => {
    await openFromMain();
    await fromWindow('note:ask');
    await waitFor(() => expect(to('note:content').length).toBeGreaterThan(0));
    const content = to('note:content').at(-1)!.payload as { selected: { id: number; title: string; canEdit: boolean }; data: { editableBoards: unknown[] } };
    expect(content.selected).toMatchObject({ id: 701, title: 'Committee, 2 Sep' });
    expect(content.data.editableBoards.length).toBeGreaterThan(0);
  });

  it("an edit is main's queued command; another note's, or another workspace's, is refused", async () => {
    const db = await openFromMain();
    await fromWindow('note:call', { method: 'command', nonce: 1, args: [{ type: 'note.update', tenantId: GALA, noteId: 701, edits: { title: 'Committee' } }] });
    expect((await reply(1)).value).toBeNull();
    expect((await entries(db, GALA)).filter(one => one.type === 'note.update')).toHaveLength(1);

    await fromWindow('note:call', { method: 'command', nonce: 2, args: [{ type: 'note.update', tenantId: GALA, noteId: 702, edits: { title: 'x' } }] });
    expect((await reply(2)).error).toBeTruthy();
    await fromWindow('note:call', { method: 'command', nonce: 3, args: [{ type: 'note.update', tenantId: STUDIO, noteId: 701, edits: { title: 'x' } }] });
    expect((await reply(3)).error).toBeTruthy();
    await fromWindow('note:call', { method: 'transport', nonce: 4, args: [{ method: 'GET', path: '/api/v1/notes/702/share' }] });
    expect((await reply(4)).error).toBeTruthy();
  });

  it('a fork moves the window onto the copy: told so, pushed the copy, and its pane\'s leaving save lands there (notes D3)', async () => {
    const db = await openFromMain();
    await fromWindow('note:call', { method: 'command', nonce: 11, args: [{ type: 'note.update', tenantId: GALA, noteId: 701, edits: { body: 'Mine.' }, from: { body: 'Was.' } }] });
    expect((await reply(11)).value).toBeNull();
    expect((await entries(db, GALA)).map(one => one.args)).toEqual([{ note_id: 701, body: 'Mine.', base: { body: 'Was.' } }]);
    await db.run('delete from queue');

    await db.tx(() => forkNoteWithin(db, GALA, 701, { note_id: 9003, title: 'Copy', folder_id: null }, 'Mine.', { title: 'Theirs', body: 'Theirs.' }));
    expect(to('note:forked')).toHaveLength(1);
    await fromWindow('note:ask');
    await waitFor(() => expect((to('note:content').at(-1)?.payload as { selected?: { id: number } } | undefined)?.selected?.id).toBe(9003));
    // The pane still names the original as it unmounts: main sends it to the copy.
    await fromWindow('note:call', { method: 'command', nonce: 12, args: [{ type: 'note.update', tenantId: GALA, noteId: 701, edits: { body: 'Mine, more.' }, from: { body: 'Mine.' } }] });
    expect((await reply(12)).value).toBeNull();
    expect((await entries(db, GALA)).map(one => one.args)).toEqual([{ note_id: 9003, body: 'Mine, more.', base: { body: 'Mine.' } }]);

    // The original opened again: the copy's window, which holds its label, comes down first.
    follow('/notes/701/open');
    await waitFor(() => expect(to('note:close')).toHaveLength(1));
    await waitFor(() => expect(opens()).toEqual([{ tenant: GALA, id: 701 }, { tenant: GALA, id: 701 }]));
    await fromWindow('note:ask');
    await waitFor(() => expect((to('note:content').at(-1)?.payload as { selected?: { id: number } } | undefined)?.selected?.id).toBe(701));
  });

  it("an attachment image in the window's prose is main's to draw, read as the window's workspace (phase I)", async () => {
    setImageSource(async (tenantId, id) => `asset://localhost/${tenantId}/${id}`);
    try {
      await openFromMain();
      await fromWindow('note:ask');
      await waitFor(() => expect(to('note:content').length).toBeGreaterThan(0));
      await fromWindow('note:call', { method: 'image', nonce: 21, args: [5] });
      expect((await reply(21)).value).toBe(`asset://localhost/${GALA}/5`);
    } finally {
      setImageSource(null);
    }
  });

  it("a note link inside the window opens that note's own window; the same note is raised, not doubled", async () => {
    await openFromMain();
    await fromWindow('note:call', { method: 'link', nonce: 5, args: ['note', 702] });
    await reply(5);
    await waitFor(() => expect(opens()).toEqual([{ tenant: GALA, id: 701 }, { tenant: GALA, id: 702 }]));
    follow('/notes/701/open');
    await waitFor(() => expect(opens()).toHaveLength(3));
    expect(opens()[2]).toEqual({ tenant: GALA, id: 701 });
  });

  it('a delete closes the window', async () => {
    await openFromMain();
    await fromWindow('note:call', { method: 'command', nonce: 6, args: [{ type: 'note.delete', tenantId: GALA, noteId: 701 }] });
    expect((await reply(6)).value).toBeNull();
    await waitFor(() => expect(to('note:close')).toHaveLength(1));
  });

  it("the tray's Open note and a task window's note link open the note's window", async () => {
    await openFromMain();
    await act(async () => { heard.get('menu://note-open')!({ payload: { tenantId: GALA, noteId: 702, action: 'window' } }); });
    await waitFor(() => expect(opens()).toContainEqual({ tenant: GALA, id: 702 }));

    await openTaskWindow({ tenantId: GALA, taskId: 6 });
    await fromWindow('task:call', { method: 'link', nonce: 7, args: ['note', 700] }, `task-${GALA}-6`);
    await waitFor(() => expect(opens()).toContainEqual({ tenant: GALA, id: 700 }));
  });

  it("main's pane opening on the note closes its window, flushed", async () => {
    await openFromMain();
    await editInMain();
    await waitFor(() => expect(to('note:close')).toHaveLength(1));
  });

  it('a note main\'s pane is writing never opens a window: not by a link, the tray, or a task window — main comes forward', async () => {
    await openFromMain();
    await editInMain();
    invoked.length = 0;
    follow('/notes/701/open');
    await act(async () => { heard.get('menu://note-open')!({ payload: { tenantId: GALA, noteId: 701, action: 'window' } }); });
    await openNoteWindow({ tenantId: GALA, id: 701 });
    await openTaskWindow({ tenantId: GALA, taskId: 6 });
    await fromWindow('task:call', { method: 'link', nonce: 8, args: ['note', 701] }, `task-${GALA}-6`);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(opens()).toEqual([]);
  });

  it('a post-it asked for while the window is still on its way cancels the window', async () => {
    await openFromMain();
    invoked.length = 0;
    const opening = openNoteWindow({ tenantId: GALA, id: 702 });
    await closeNoteWindowOf(702);
    await opening;
    expect(opens()).toEqual([]);
  });

  it('a second open while the first is still on its way asks Rust once, after the post-it is down', async () => {
    await openFromMain();
    invoked.length = 0;
    await Promise.all([openNoteWindow({ tenantId: GALA, id: 702 }), openNoteWindow({ tenantId: GALA, id: 702 })]);
    expect(opens()).toEqual([{ tenant: GALA, id: 702 }]);
  });
});

describe("a note window's upload (A1)", () => {
  it('main picks and uploads into the window\'s own note; offline it refuses', async () => {
    const db = await localDb();
    await ownEverything(db);
    const uploadToNote = vi.fn(async () => ({ id: 93, original_name: 'p.pdf' }));
    const view = render(<DesktopWork db={db} profileId="account-1" today={TODAY} online revision={0} attachments={{ uploadToNote } as never} />);
    follow('/notes/701/open');
    await waitFor(() => expect(opens()).toEqual([{ tenant: GALA, id: 701 }]));

    await fromWindow('note:call', { method: 'pickUpload', nonce: 21, args: [true] });
    expect((await reply(21)).value).toEqual({ id: 93, name: 'p.pdf' });
    expect(uploadToNote).toHaveBeenCalledWith(GALA, 701, picked);

    view.rerender(<DesktopWork db={db} profileId="account-1" today={TODAY} online={false} revision={0} attachments={{ uploadToNote } as never} />);
    await fromWindow('note:call', { method: 'pickUpload', nonce: 22, args: [false] });
    expect((await reply(22)).error).toBeTruthy();
    expect(uploadToNote).toHaveBeenCalledTimes(1);
  });
});

describe("a note window's fresh text (notes D5)", () => {
  it("main writes the window's own note as the presence ping answered it, pushes it, and refuses another note", async () => {
    const db = await openFromMain();
    await fromWindow('note:ask');
    const fresh = { tenantId: GALA, id: 701, title: 'Committee v2', body: 'Their words.', updatedAt: '2026-10-02T10:00:00+00:00', updatedBy: 2 };
    await fromWindow('note:call', { method: 'fresh', nonce: 31, args: [fresh] });
    expect((await reply(31)).value).toBe(true);
    expect(await db.get('select title, body from notes where tenant_id = ? and id = 701', [GALA])).toEqual({ title: 'Committee v2', body: 'Their words.' });
    await waitFor(() => expect((to('note:content').at(-1)!.payload as { selected: { title: string } }).selected.title).toBe('Committee v2'));

    await fromWindow('note:call', { method: 'fresh', nonce: 32, args: [{ ...fresh, id: 702 }] });
    expect((await reply(32)).error).toBeTruthy();
    expect(await db.get('select body from notes where tenant_id = ? and id = 702', [GALA])).not.toEqual({ body: 'Their words.' });
  });

  it('the presence ping passes for its own note only', async () => {
    const db = await localDb();
    await ownEverything(db);
    const transport = vi.fn(async () => ({ status: 200, headers: {}, body: { success: true, editors: [] } }));
    render(<DesktopWork db={db} profileId="account-1" today={TODAY} online transport={transport as never} revision={0} />);
    follow('/notes/701/open');
    await waitFor(() => expect(opens()).toEqual([{ tenant: GALA, id: 701 }]));

    await fromWindow('note:call', { method: 'transport', nonce: 33, args: [{ method: 'POST', path: '/api/v1/notes/701/presence', body: { editing: false, since: null } }] });
    expect((await reply(33)).value).toEqual({ status: 200, body: { success: true, editors: [] } });
    await fromWindow('note:call', { method: 'transport', nonce: 34, args: [{ method: 'POST', path: '/api/v1/notes/702/presence' }] });
    expect((await reply(34)).error).toBeTruthy();
  });
});

describe("main's Notes pane takes fresh text (notes D5)", () => {
  it('a clean pane takes the one row and re-reads it: the list says the new title', async () => {
    const db = await localDb();
    await ownEverything(db);
    const transport = vi.fn(async (request: { path: string }) => ({ status: 200, headers: {}, body: request.path.endsWith('/presence')
      ? { success: true, editors: [], updated_at: '2026-10-02T10:00:00+00:00', updated_by: 2, updated_by_name: 'Ana', title: 'Committee v2', body: 'Their words.' }
      : { success: true } }));
    render(<DesktopWork db={db} profileId="account-1" today={TODAY} online transport={transport as never} revision={0} />);
    await editInMain();
    (document.activeElement as HTMLElement | null)?.blur?.();
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });

    expect(await screen.findByRole('link', { name: /Committee v2/ })).toBeTruthy();
    expect(await db.get('select body from notes where tenant_id = ? and id = 701', [GALA])).toEqual({ body: 'Their words.' });
  });
});
