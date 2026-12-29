import { fireEvent, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { GALA } from '@piju/core/view/__tests__/world';
import { taskProjection } from '../screens/localProjection';
import { DRAWER_PLACE_KEY } from '../views/DrawerFrame';
import { localDb, ownEverything, TODAY } from '../views/__tests__/fixture';

/** The drawer's Centred layout: `task.html`'s side of the relay, with main played by the test. */
const calls = vi.hoisted(() => [] as { event: string; method?: string; args?: unknown[]; draft?: unknown; title?: unknown }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
const main = vi.hoisted(() => ({ content: null as null | Record<string, unknown>, silent: false }));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, { event, payload }: { event: string; payload: { method?: string; args?: unknown[]; nonce?: number; draft?: unknown; title?: unknown } }) => {
    // Everything to main goes through Rust's `task_emit`; main answers as `chrome/taskWindows.ts` does.
    expect(command).toBe('task_emit');
    calls.push({ event, method: payload.method, args: payload.args, draft: payload.draft, title: payload.title });
    if (event === 'task:ask') setTimeout(() => heard.get('task:content')!({ payload: { ...main.content, draft: {} } }));
    const value = payload.method === 'row' && payload.args?.[0] === 'queued' ? { outcome: null, deletedEntries: [] }
      : payload.method === 'image' ? `asset://localhost/${payload.args?.[0]}` : null;
    // A call main never answers, while a test holds it.
    if (event === 'task:call' && !(main.silent && payload.method === 'command')) setTimeout(() => heard.get('task:reply')!({ payload: { nonce: payload.nonce, value } }));
  },
}));
// No window command of Tauri's own: the window may hear, and nothing else (`task.json`).
const win = vi.hoisted(() => ({
  label: 'task-0-6',
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }));
const said = (event: string) => calls.filter(one => one.event === event);

const commands = () => calls.filter(one => one.method === 'command').map(one => one.args?.[0]);

beforeAll(async () => {
  win.label = `task-${GALA}-6`;
  localStorage.clear();
  localStorage.setItem(DRAWER_PLACE_KEY, 'split');
  const db = await localDb();
  await ownEverything(db);
  const projection = await taskProjection(db, { tenantId: GALA, taskId: 6 }, TODAY);
  projection.data!.description = '![hall](/attachments/5/preview)';
  main.content = { projection, people: [], wiki: [], today: TODAY,
    online: false, syncing: false, locked: false, look: { theme: 'light', accent: 'indigo' } };
  document.body.innerHTML = '<div id="root"></div>';
  await (await import('../taskWindow')).started;
});

describe('a task in its own window', () => {
  it('an attachment image in the description is asked of main and drawn from its answer (phase I)', async () => {
    const img = await waitFor(() => { const found = document.querySelector<HTMLImageElement>('img[src="/attachments/5/preview"]'); if (!found) throw new Error('no image yet'); return found; }, { timeout: 10_000 });
    await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/5'));
    expect(calls.filter(one => one.method === 'image').map(one => one.args)).toContainEqual([5]);
  });

  it('opens the subtask menu from the blank part of its row', () => {
    const row = document.createElement('div');
    row.setAttribute('data-task-row', '');
    row.setAttribute('data-subtask-row', '');
    row.setAttribute('data-task-id', '8');
    const blank = document.createElement('span');
    const dots = document.createElement('button');
    dots.setAttribute('data-row-menu', '');
    dots.setAttribute('data-row-menu-for', '8');
    const open = vi.fn();
    dots.addEventListener('click', open);
    row.append(blank, dots);
    document.body.append(row);
    expect(fireEvent.contextMenu(blank, { clientX: 40, clientY: 20 })).toBe(false);
    expect(open).toHaveBeenCalledOnce();
    row.remove();
  });

  it('shows the shared tooltip on a drawer control', async () => {
    await screen.findByRole('dialog', { name: 'Draft the running order' });
    const control = document.querySelector<HTMLElement>('[data-tip]')!;
    expect(control).not.toBeNull();
    fireEvent.pointerOver(control, { pointerType: 'mouse' });
    expect((await screen.findByRole('tooltip')).textContent).toBe(control.getAttribute('data-tip'));
    fireEvent.pointerOut(control);
  });

  it("draws main's drawer for the task main pushed, and is titled with it", async () => {
    await screen.findByRole('dialog', { name: 'Draft the running order' });
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('centre');
    expect(localStorage.getItem(DRAWER_PLACE_KEY)).toBe('split');
    expect(calls[0].event).toBe('task:ask');
    // Its title goes through `task_emit`, which Rust applies to this window alone.
    await waitFor(() => expect(said('task:title').at(-1)?.title).toBe('Draft the running order'));
  });

  it("an edit goes to main as main's own command", async () => {
    const title = screen.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'Run it twice' } });
    fireEvent.blur(title);
    await waitFor(() => expect(commands()).toEqual([{ type: 'task.update', tenantId: GALA, taskId: 6, edits: { title: 'Run it twice' } }]));
  });

  it('the layout menu sends the task back to main with the unsent words', async () => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Half-typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Where to show this' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Side panel' }));
    await waitFor(() => expect(calls.find(one => one.method === 'place')?.args).toEqual(['side', { title: 'Half-typed' }]));
  });

  it('a flush (a quit, a language switch) answers main once its writes are in, and stays up', async () => {
    await heard.get('task:flush')!({ payload: {} });
    expect(calls.at(-1)).toMatchObject({ event: 'task:call', method: 'flushed' });
    expect(said('task:close')).toEqual([]);
  });

  it('a write main never answers is given up after 15 s: busy lifts and the window says so', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      main.silent = true;
      fireEvent.click(screen.getByTestId('task-detail-priority-open'));
      fireEvent.click(await screen.findByRole('button', { name: 'Low' }));
      await vi.waitFor(() => expect(commands().at(-1)).toMatchObject({ edits: { priority: 'low' } }));
      await vi.advanceTimersByTimeAsync(15_001);
      await vi.waitFor(() => expect(document.body.textContent).toContain('Your change could not be saved on this device.'));
    } finally {
      main.silent = false;
      vi.useRealTimers();
    }
  });

  // Defect 2: `dragDropEnabled: true` here (only `main` turns it off) means
  // the browser's own `dragenter`/`dragleave` never reach `DesktopTaskPanel`;
  // Rust's own `task:dragenter`/`task:dragleave` (`on_run_event`) drive the
  // same ring instead (`dropHintForced`).
  it('shows the drop ring on a Rust dragenter, and hides it on dragleave', async () => {
    expect(screen.queryByTestId('task-drop-ring')).toBeNull();
    await heard.get('task:dragenter')!({ payload: {} });
    await screen.findByTestId('task-drop-ring');
    await heard.get('task:dragleave')!({ payload: {} });
    await waitFor(() => expect(screen.queryByTestId('task-drop-ring')).toBeNull());
  });

  // Defect 4: the OS window already has a close control — the drawer's own
  // ✕ would be a second one. Escape (tested below) is untouched.
  it('draws no drawer close button of its own', () => {
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('collab P8 review S3: a close waits while a live box has edits Node has not acknowledged, then goes', async () => {
    const box = document.createElement('div');
    box.setAttribute('data-rich-room', '');
    box.setAttribute('data-rich-unsynced', '');
    document.body.append(box);
    const before = said('task:closed').length;
    const closing = heard.get('tauri://close-requested')!({ payload: {} }) as Promise<void>;
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(said('task:closed')).toHaveLength(before);
    // Node acknowledged: the box cleared its draft (`prose:acked`) and the window goes.
    box.removeAttribute('data-rich-unsynced');
    await closing;
    expect(said('task:closed')).toHaveLength(before + 1);
    box.remove();
  });

  it('collab P8 review S4: main\'s word that the server kept the description\'s fork as a comment is said here', async () => {
    await heard.get('task:forkKept')!({ payload: { tenantId: GALA, taskId: 6 } });
    await waitFor(() => expect(document.body.textContent).toContain('Your version was kept as a comment'));
  });

  it('Escape asks Rust to close it, and its close hands main the draft', async () => {
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(said('task:close')).toHaveLength(1);
    await heard.get('tauri://close-requested')!({ payload: {} });
    expect(calls.at(-1)).toMatchObject({ event: 'task:closed', draft: { title: 'Half-typed' } });
  });

  it('carries no inline style (Tauri\'s nonce would switch off \'unsafe-inline\')', () => {
    expect(readFileSync('task.html', 'utf8')).not.toMatch(/<style|style=/);
  });
});
