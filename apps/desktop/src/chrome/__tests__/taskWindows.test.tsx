import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../../screens/DesktopWork';
import { DRAWER_PLACE_KEY } from '../../views/DrawerFrame';
import { afterFlush, flush } from '../../platform/quit';
import { keptComments } from '../../screens/keptPlace';
import { closeTaskWindows, openTaskWindow, openTrayTaskWindow } from '../taskWindows';
import { setImageSource } from '../../rich/images';
import { localDb, TODAY } from '../../views/__tests__/fixture';

/** The drawer's Centred layout on the desktop: main's side of the task window's relay. */
(globalThis as { isTauri?: boolean }).isTauri = true;
const invoked = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: Record<string, unknown>) => {
    invoked.push({ command, args });
    if (command === 'pick_attachment') return { name: 'shot.png', contentsBase64: btoa('png') };
  },
}));
const window_ = vi.hoisted(() => ({ hold: false, held: null as null | (() => void), draft: undefined as undefined | { comment: string } }));
const sent = vi.hoisted(() => [] as { target: string; event: string; payload: Record<string, unknown> }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
  emit: async () => {},
  emitTo: async (target: string, event: string, payload: Record<string, unknown>) => {
    sent.push({ target, event, payload });
    // The window as `taskWindow.tsx` is: told to close, it closes and says so (unless a test holds it);
    // told to flush, it says its writes are in.
    const closed = () => heard.get('task:closed')?.({ payload: { ...pairOf(target), draft: {} } });
    if (event === 'task:close') { if (window_.hold) window_.held = closed; else setTimeout(closed); }
    if (event === 'task:flush') setTimeout(() => heard.get('task:call')?.({ payload: { ...pairOf(target), method: 'flushed', args: [window_.draft], nonce: 999 } }));
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ show: async () => {}, setFocus: async () => {} }) }));

const pairOf = (label: string) => { const [, tenant, id] = label.split('-'); return { tenant: Number(tenant), id: Number(id) }; };
const LABEL = `task-${GALA}-6`;
const to = (event: string, target = LABEL) => sent.filter(one => one.event === event && one.target === target);
/** What the window says, stamped with its pair as Rust's `task_emit` does. */
const fromWindow = (event: string, payload: Record<string, unknown> = {}, label = LABEL) =>
  heard.get(event)!({ payload: { ...pairOf(label), ...payload } });
const reply = async (nonce: number) => {
  await waitFor(() => expect(to('task:reply').some(one => one.payload.nonce === nonce)).toBe(true));
  return to('task:reply').find(one => one.payload.nonce === nonce)!.payload;
};

const findRow = () => waitFor(() => {
  const found = document.querySelector<HTMLElement>(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`);
  if (!found) throw new Error('rows not drawn');
  return found;
});

/** Main's two token-holding edges, played by the test. */
const uploads = vi.hoisted(() => [] as { tenantId: number; taskId: number; name: string; size: number }[]);
const opened = vi.hoisted(() => [] as { id: number; name: string }[]);
const attachments = {
  upload: async (tenantId: number, taskId: number, file: { name: string; size?: number | null }) => {
    uploads.push({ tenantId, taskId, name: file.name, size: Number(file.size) });
    return { id: 901, original_name: file.name } as never;
  },
  open: async (_tenantId: number, file: { id: number; name: string }) => { opened.push(file); },
  previewBlob: async () => new Blob(['png'], { type: 'image/png' }),
  cachePreviewAsset: async () => 'asset://cached.pdf',
};

async function mineWithWindow() {
  const db = await localDb();
  await db.run("insert into attachments (tenant_id, id, task_id, filename, original_name, mime_type, size_bytes) values (?, 9900, 6, 'x', 'plan.png', 'image/png', 3)", [GALA]);
  render(<DesktopWork db={db} profileId="account-1" today={TODAY} online={false} revision={0} attachments={attachments} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  fireEvent.keyDown(await findRow(), { key: 'Enter' });
  await waitFor(() => expect(invoked.some(one => one.command === 'task_open')).toBe(true));
  return db;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(DRAWER_PLACE_KEY, 'centre');
  invoked.length = 0;
  sent.length = 0;
  uploads.length = 0;
  opened.length = 0;
  window_.hold = false;
});
// Every window closed, as a sign-out closes them: the next test starts with none.
afterEach(() => closeTaskWindows());

describe('Centred: a task in its own window', () => {
  it('opening a task asks Rust for its window, and main draws no drawer for it', async () => {
    await mineWithWindow();
    expect(invoked.filter(one => one.command === 'task_open').map(one => one.args)).toEqual([{ tenant: GALA, id: 6 }]);
    expect(document.querySelector('[data-task-panel]')).toBeNull();
  });

  it("choosing Centred in main's drawer moves the open task into its window", async () => {
    localStorage.setItem(DRAWER_PLACE_KEY, 'split');
    const db = await localDb();
    render(<DesktopWork db={db} profileId="account-1" today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    fireEvent.keyDown(await findRow(), { key: 'Enter' });
    await screen.findByRole('region', { name: 'Draft the running order' });
    fireEvent.click(screen.getByRole('button', { name: 'Where to show this' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Window' }));
    await waitFor(() => expect(invoked.filter(one => one.command === 'task_open').map(one => one.args)).toEqual([{ tenant: GALA, id: 6 }]));
    await waitFor(() => expect(document.querySelector('[data-task-panel]')).toBeNull());
  });

  it('the window is answered the task model when it asks, and nothing for a window main never opened', async () => {
    await mineWithWindow();
    await fromWindow('task:ask');
    await waitFor(() => expect(to('task:content')).toHaveLength(1));
    const content = to('task:content')[0].payload as { projection: { data: { card: { id: number; title: string } } }; today: string };
    expect(content.projection.data.card).toMatchObject({ id: 6, title: 'Draft the running order' });
    expect(content.today).toBe(TODAY);

    await fromWindow('task:ask', {}, `task-${GALA}-7`);
    await fromWindow('task:call', { method: 'command', args: [], nonce: 1 }, `task-${GALA}-7`);
    expect(sent.filter(one => one.target === `task-${GALA}-7`)).toEqual([]);
  });

  it("an attachment image in the window's prose is main's to draw, read as the window's workspace (phase I)", async () => {
    setImageSource(async (tenantId, id) => `asset://localhost/${tenantId}/${id}`);
    try {
      await mineWithWindow();
      await fromWindow('task:ask');
      await waitFor(() => expect(to('task:content').length).toBeGreaterThan(0));
      await fromWindow('task:call', { method: 'image', nonce: 31, args: [5] });
      expect((await reply(31)).value).toBe(`asset://localhost/${GALA}/5`);
    } finally {
      setImageSource(null);
    }
  });

  it("an edit from the window is main's queued command; another workspace's is refused", async () => {
    const db = await mineWithWindow();
    await fromWindow('task:call', { method: 'command', nonce: 2, args: [{ type: 'task.update', tenantId: GALA, taskId: 6, edits: { title: 'Run it twice' } }] });
    expect((await reply(2)).value).toBeNull();
    const queued = (await entries(db, GALA)).filter(one => one.type === 'task.update');
    expect(queued.map(one => one.args)).toEqual([expect.objectContaining({ task_id: 6, title: 'Run it twice' })]);

    await fromWindow('task:call', { method: 'command', nonce: 3, args: [{ type: 'task.update', tenantId: STUDIO, taskId: 6, edits: { title: 'Elsewhere' } }] });
    expect((await reply(3)).error).toBeTruthy();
    // The change reaches the open window.
    await waitFor(() => expect(to('task:content').some(one =>
      (one.payload as { projection: { data: { card: { title: string } } } }).projection.data.card.title === 'Run it twice')).toBe(true));
  });

  it('a delete closes the window', async () => {
    await mineWithWindow();
    await fromWindow('task:call', { method: 'command', nonce: 4, args: [{ type: 'task.delete', tenantId: GALA, taskId: 6 }] });
    expect((await reply(4)).value).toBeNull();
    await waitFor(() => expect(to('task:close')).toHaveLength(1));
  });

  it('a quit or a language switch (the flush) only flushes: the window stays and is still answered', async () => {
    await mineWithWindow();
    await flush();
    expect(to('task:flush')).toHaveLength(1);
    expect(to('task:close')).toHaveLength(0);
    await fromWindow('task:ask');
    await waitFor(() => expect(to('task:content')).toHaveLength(1));
  });

  it('a flush hands over the comment being written, before whatever runs after the flushers', async () => {
    const db = await mineWithWindow();
    window_.draft = { comment: 'Half a thought' };
    let seen: unknown;
    const off = afterFlush(async () => { seen = keptComments(db); });
    try { await flush(); } finally { off(); window_.draft = undefined; }
    expect(Object.values(seen as object)).toEqual([{ comment: 'Half a thought' }]);
  });

  it('a sign-out closes every task window', async () => {
    await mineWithWindow();
    await closeTaskWindows();
    expect(to('task:close')).toHaveLength(1);
    // Closed: the window is not answered any more.
    sent.length = 0;
    await fromWindow('task:ask');
    expect(sent).toEqual([]);
  });

  it('the layout menu in the window hands the task back to main, beside the list, with its unsent words', async () => {
    await mineWithWindow();
    localStorage.setItem(DRAWER_PLACE_KEY, 'split');
    await fromWindow('task:call', { method: 'place', nonce: 5, args: ['split', { title: 'Half-typed' }] });
    await reply(5);
    expect(to('task:close')).toHaveLength(1);
    await screen.findByRole('region', { name: 'Draft the running order' });
    expect((document.querySelector('[data-task-panel] textarea, [data-task-panel] input[type="text"]') as HTMLInputElement | null)?.value).toBe('Half-typed');
  });

  it('a POST goes only to the drawer\'s own paths; an unknown or inherited method is dropped', async () => {
    await mineWithWindow();
    const card = { tenantId: GALA, id: 6 };
    await fromWindow('task:call', { method: 'row', nonce: 10, args: ['post', card, 'tasks/6/delete', {}] });
    expect((await reply(10)).error).toBeTruthy();
    // Offline, an allowed path is sent nowhere and answers null — past the gate.
    await fromWindow('task:call', { method: 'row', nonce: 11, args: ['post', card, 'comments/5/pin', { pinned: true }] });
    expect((await reply(11)).error).toBeUndefined();
    await fromWindow('task:call', { method: 'row', nonce: 15, args: ['post', card, 'content-reports', { kind: 'comment', id: 5, to: 'admins' }] });
    expect((await reply(15)).error).toBeUndefined();
    for (const [nonce, method] of [[12, 'constructor'], [13, '__proto__'], [14, 'toString']] as const) {
      await fromWindow('task:call', { method, nonce, args: [] });
    }
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(to('task:reply').filter(one => [12, 13, 14].includes(one.payload.nonce as number))).toEqual([]);
  });

  it('a history page is asked only with an event id and, if any, a date stamp', async () => {
    await mineWithWindow();
    const card = { tenantId: GALA, id: 6 };
    const ask = async (nonce: number, ...cursor: unknown[]) => {
      await fromWindow('task:call', { method: 'row', nonce, args: ['history', card, ...cursor] });
      return (await reply(nonce)).error;
    };
    const refused = await ask(40, '7?x=1');

    expect(refused).toBeTruthy();
    for (const [nonce, cursor] of [[41, [0]], [42, [1.5]], [43, [7, 'not a date']], [44, [7, 5]], [45, []]] as const) {
      expect(await ask(nonce, ...cursor)).toBe(refused);
    }
    // Past the gate: offline there is no transport, which is its own error, not the refusal.
    expect(await ask(46, 7, '2026-09-01T10:00:00+00:00')).not.toBe(refused);
  });

  it('a board removal is answered only for the one the window was shown, and never while writes are held', async () => {
    await mineWithWindow();
    await fromWindow('task:call', { method: 'unlink', nonce: 20, args: [77, true] });
    expect((await reply(20)).error).toBeTruthy();
  });

  it('a task linked from the window opens in its own window while Centred holds — main on a screen with no drawer too', async () => {
    await mineWithWindow();
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
    await fromWindow('task:call', { method: 'openTask', nonce: 30, args: [7] });
    await reply(30);
    expect(invoked.filter(one => one.command === 'task_open').map(one => one.args)).toContainEqual({ tenant: GALA, id: 7 });
  });

  it('opening a task whose window is still closing waits for it, then opens afresh', async () => {
    await mineWithWindow();
    window_.hold = true;
    await fromWindow('task:call', { method: 'leave', nonce: 40, args: [] });
    await reply(40);
    const again = openTaskWindow({ tenantId: GALA, taskId: 6 });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(invoked.filter(one => one.command === 'task_open')).toHaveLength(1);
    window_.held!();
    await again;
    expect(invoked.filter(one => one.command === 'task_open')).toHaveLength(2);
  });

  it('tray task clicks replace the previous task window and never show a second one', async () => {
    await mineWithWindow();
    await openTrayTaskWindow({ tenantId: GALA, taskId: 6 });
    await openTrayTaskWindow({ tenantId: GALA, taskId: 7 });
    expect(to('task:close')).toHaveLength(1);
    expect(invoked.filter(one => one.command === 'task_open').map(one => one.args)).toEqual([
      { tenant: GALA, id: 6 }, { tenant: GALA, id: 6 }, { tenant: GALA, id: 7 },
    ]);
  });

  it('opens a tray task while Settings covers the main window', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} profileId="account-1" today={TODAY} online={false} revision={0} />);
    await waitFor(() => expect(heard.has('menu://settings') && heard.has('menu://task')).toBe(true));
    heard.get('menu://settings')!({ payload: null });
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
    heard.get('menu://task')!({ payload: { tenantId: GALA, taskId: 6 } });
    await waitFor(() => expect(invoked.filter(one => one.command === 'task_open').map(one => one.args)).toEqual([{ tenant: GALA, id: 6 }]));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('serves tray notes while Settings is open and validates a note before opening it', async () => {
    const db = await localDb();
    await db.run('update notes set postit_colour = ? where tenant_id = ? and id = 700', ['pink', GALA]);
    render(<DesktopWork db={db} profileId="account-1" today={TODAY} online={false} revision={0} />);
    await waitFor(() => expect(heard.has('menu://notes-request') && heard.has('menu://note-open')).toBe(true));
    heard.get('menu://settings')!({ payload: null });
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
    heard.get('menu://notes-request')!({ payload: '' });
    await waitFor(() => expect(sent.some(one => one.target === 'tray' && one.event === 'tray://notes')).toBe(true));
    const notes = sent.find(one => one.target === 'tray' && one.event === 'tray://notes')!.payload;
    expect(notes).toHaveProperty('latest');
    expect(JSON.stringify(notes)).toContain('"colour":"pink"');
    heard.get('menu://note-open')!({ payload: { tenantId: GALA, noteId: 700 } });
    await waitFor(() => expect(invoked.some(one => one.command === 'postit_open')).toBe(true));
    heard.get('menu://note-open')!({ payload: { tenantId: GALA, noteId: 700, action: 'pin', query: '' } });
    await waitFor(async () => expect((await entries(db, GALA)).some(one => one.type === 'note.pin')).toBe(true));
    heard.get('menu://note-open')!({ payload: { tenantId: GALA, noteId: 700, action: 'app' } });
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect((await screen.findAllByText('Doors at seven.')).length).toBeGreaterThan(0);
  });

  it("a file is opened by main's own name for it, and previewed as a data: URL", async () => {
    await mineWithWindow();
    await fromWindow('task:call', { method: 'openFile', nonce: 50, args: [{ id: 9900, name: '../../evil.app' }, {}] });
    await reply(50);
    expect(opened).toEqual([expect.objectContaining({ id: 9900, name: 'plan.png' })]);
    await fromWindow('task:call', { method: 'openFile', nonce: 51, args: [{ id: 999, name: 'x' }, {}] });
    expect((await reply(51)).error).toBeTruthy();
    await fromWindow('task:call', { method: 'preview', nonce: 52, args: [9900, {}] });
    expect((await reply(52)).value).toBe(`data:image/png;base64,${btoa('png')}`);
    await fromWindow('task:call', { method: 'thumbnail', nonce: 53, args: [9900] });
    expect((await reply(53)).value).toBe(`data:image/png;base64,${btoa('png')}`);
  });

  it("the paperclip: main picks and uploads to the window's task, answering the stored file", async () => {
    await mineWithWindow();
    await fromWindow('task:call', { method: 'pickUpload', nonce: 60, args: [6, true] });
    expect((await reply(60)).value).toEqual({ id: 901, name: 'shot.png' });
    expect(uploads).toEqual([{ tenantId: GALA, taskId: 6, name: 'shot.png', size: 3 }]);
  });

  it("files Rust read off a drop are attached to that window's task, and said in the window", async () => {
    await mineWithWindow();
    await heard.get('task:dropped')!({ payload: { tenant: GALA, id: 6, files: [{ name: 'a.txt', contentsBase64: btoa('hi') }], refused: [] } });
    await waitFor(() => expect(uploads).toEqual([{ tenantId: GALA, taskId: 6, name: 'a.txt', size: 2 }]));
    await waitFor(() => expect(to('task:flash').map(one => one.payload.tone)).toEqual(['success']));
  });

  it('a handed draft keeps only what is not saved yet', async () => {
    await mineWithWindow();
    localStorage.setItem(DRAWER_PLACE_KEY, 'split');
    await fromWindow('task:ask');
    await waitFor(() => expect(to('task:content')).toHaveLength(1));
    await fromWindow('task:call', { method: 'place', nonce: 70, args: ['split', { title: 'Draft the running order ', comment: 'Unsent' }] });
    await reply(70);
    await screen.findByRole('region', { name: 'Draft the running order' });
    localStorage.setItem(DRAWER_PLACE_KEY, 'centre');
    // Reopened as a window: the handed draft comes back without the title the task already has.
    fireEvent.keyDown(await findRow(), { key: 'Enter' });
    await waitFor(() => expect(invoked.filter(one => one.command === 'task_open')).toHaveLength(2));
    sent.length = 0;
    await fromWindow('task:ask');
    await waitFor(() => expect(to('task:content')).toHaveLength(1));
    expect(to('task:content')[0].payload.draft).toEqual({ comment: 'Unsent' });
  });

  it("a delete from another task's window leaves main's task page standing", async () => {
    await mineWithWindow();
    await fromWindow('task:call', { method: 'place', nonce: 80, args: ['page', {}] });
    await reply(80);
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLTextAreaElement).value).toBe('Draft the running order'));
    await openTaskWindow({ tenantId: GALA, taskId: 7 });
    const other = `task-${GALA}-7`;
    await fromWindow('task:call', { method: 'command', nonce: 81, args: [{ type: 'task.delete', tenantId: GALA, taskId: 7 }] }, other);
    await waitFor(() => expect(to('task:reply', other).some(one => one.payload.nonce === 81)).toBe(true));
    await waitFor(() => expect(to('task:close', other)).toHaveLength(1));
    expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLTextAreaElement).value).toBe('Draft the running order');
  });
});

describe("a task window's live room (collab plan P6)", () => {
  async function onlineWithWindow() {
    const db = await localDb();
    const transport = vi.fn(async () => ({ status: 200, headers: {}, body: { collab: false, reason: 'cohort' } }));
    render(<DesktopWork db={db} profileId="account-1" today={TODAY} online transport={transport as never} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    fireEvent.keyDown(await findRow(), { key: 'Enter' });
    await waitFor(() => expect(invoked.some(one => one.command === 'task_open')).toBe(true));
    await fromWindow('task:ask');
    return { db, transport };
  }

  it("main asks for THIS task's ticket and nothing else of the window's choosing", async () => {
    const { transport } = await onlineWithWindow();
    await fromWindow('task:call', { method: 'transport', nonce: 41, args: [{ method: 'POST', path: '/api/v1/tasks/6/collab-ticket', body: {} }] });
    expect((await reply(41)).value).toEqual({ status: 200, body: { collab: false, reason: 'cohort' } });
    for (const [nonce, request] of [[42, { method: 'POST', path: '/api/v1/tasks/7/collab-ticket' }], [43, { method: 'GET', path: '/api/v1/tasks/6/collab-ticket' }], [44, { method: 'POST', path: '/api/v1/tasks/6/complete' }]] as const) {
      await fromWindow('task:call', { method: 'transport', nonce, args: [request] });
      expect((await reply(nonce)).error).toBeTruthy();
    }
    // (main's own traffic aside) only the one ticket request went out.
    expect((transport.mock.calls as unknown as [{ path: string }][]).filter(([request]) => request.path.startsWith('/api/v1/tasks/'))).toHaveLength(1);
  });

  it("the window's outbox question is about its own task, and a room's store lands on its own row only", async () => {
    const { db } = await onlineWithWindow();
    await fromWindow('task:call', { method: 'drained', nonce: 45, args: [] });
    expect((await reply(45)).value).toBe(true);

    const fresh = { tenantId: GALA, id: 6, description: 'Stored by the room', updatedAt: '2031-01-01T00:00:00+00:00' };
    await fromWindow('task:call', { method: 'fresh', nonce: 46, args: [fresh] });
    expect((await reply(46)).value).toBe(true);
    expect(await db.get('select description from tasks where tenant_id = ? and id = 6', [GALA])).toEqual({ description: 'Stored by the room' });

    await fromWindow('task:call', { method: 'fresh', nonce: 47, args: [{ ...fresh, id: 7 }] });
    expect((await reply(47)).error).toBeTruthy();
  });
});
