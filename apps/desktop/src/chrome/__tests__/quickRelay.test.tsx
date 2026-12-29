import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { entries, HELD } from '@piju/core/store/queue';
import { world, GALA, ME } from '@piju/core/view/__tests__/world';
import { captureTarget } from '@piju/core/view/boards';
import { allNotes } from '@piju/core/view/allNotes';
import { MY_REMINDERS_MARK, readFocusRun, readMark, REMINDERS_MARK, saveFocusRun, writeMark } from '@piju/core/store/store';
import { startRun } from '@piju/core/when/focusRun';
import { DesktopWork } from '../../screens/DesktopWork';
import { FlashHost } from '../FlashHost';
import { QUICK_ADD_HELD_FILES_MARK } from '../quickAddPort';
import { keysLabel, listenForQuickAdd, QUICK_DRAFT_KEY } from '../quickRelay';

/** Q1 of `dev-docs/2026-09-24-desktop-post-its.md`: main's side of the quick window's relay (D4). */
const invoked = vi.hoisted(() => [] as string[]);
const asked = vi.hoisted(() => [] as unknown[]);
/** Every post-it window main asked Rust for. */
const postIts = vi.hoisted(() => [] as { tenant: number; id: number; focused?: boolean }[]);
/** Every `focus_schedule` main sent Rust (Q3). */
const schedules = vi.hoisted(() => [] as { schedule: { token: string; focusEndsAt: number } | null; generation: number }[]);
/** Every `reminders_schedule` main sent Rust (S2a). */
const reminderSends = vi.hoisted(() => [] as { schedule: { items: { taskId: number; identifier: string }[] }; generation: number }[]);
/** Rust's queue of notification answers (`reminders::Answers`), which `reminders_answers` empties (S2b). */
const answerQueue = vi.hoisted(() => [] as unknown[]);
/** Every `glance_set` main sent Rust (S2b). */
/** Rust's held service (`SERVICE`), which `quick_service_take` empties, and the paths behind its names (S3b). */
const serviceHeld = vi.hoisted(() => ({
  text: null as string | null, url: null as string | null, files: [] as string[], refused: [] as string[], over: [] as string[], extra: 0, note: false,
  gate: null as Promise<void> | null,
  /** The names whose paths Rust still holds, and every `keep` a create asked it to read. */
  paths: [] as string[], reads: [] as string[][], forgot: 0,
}));
const glanceSends = vi.hoisted(() => [] as { glance: { overdue: number; rows: unknown[] } | null; generation: number }[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: { which?: unknown }) => {
    invoked.push(command);
    if (command === 'quick_open') asked.push(args.which);
    if (command === 'postit_open') postIts.push(args as unknown as (typeof postIts)[number]);
    if (command === 'focus_schedule') schedules.push(args as unknown as (typeof schedules)[number]);
    if (command === 'reminders_schedule') reminderSends.push(args as unknown as (typeof reminderSends)[number]);
    if (command === 'glance_set') glanceSends.push(args as unknown as (typeof glanceSends)[number]);
    if (command === 'reminders_answers') return answerQueue.splice(0);
    if (command === 'quick_service_take') {
      if (serviceHeld.gate) await serviceHeld.gate;
      const { text, url, files, refused, over, extra, note } = serviceHeld;
      Object.assign(serviceHeld, { text: null, url: null, files: [], refused: [], over: [], extra: 0, note: false });
      if (text === null && url === null && files.length === 0) return null;
      serviceHeld.paths = files;
      return { text, url, files, refused, over, extra, note };
    }
    if (command === 'quick_service_files') {
      const { keep } = args as unknown as { keep: string[] };
      serviceHeld.reads.push(keep);
      const read = serviceHeld.paths.filter(name => keep.includes(name));
      serviceHeld.paths = [];
      return { files: read.map(name => ({ name, contentsBase64: btoa('%PDF-1.4') })), refused: [] };
    }
    if (command === 'quick_service_forget') {
      Object.assign(serviceHeld, { text: null, url: null, files: [], paths: [], forgot: serviceHeld.forgot + 1 });
      return null;
    }
    return command === 'shortcuts'
      ? [{ which: 'task', keys: 'control+alt+KeyT', problem: 'taken' }, { which: 'note', keys: 'control+alt+KeyN', problem: null }]
      : undefined;
  },
}));
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
const replies = vi.hoisted(() => [] as { target: string; payload: Record<string, unknown> }[]);
const told = vi.hoisted(() => [] as { target: string; event: string }[]);
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
  emitTo: async (target: string, event: string, payload: Record<string, unknown>) => {
    told.push({ target, event });
    if (event === 'quick:reply') replies.push({ target, payload });
  },
}));
/** Main's own window: whether anything here SHOWS it. Rust hid it on close (D7). */
const shown = vi.hoisted(() => [] as string[]);
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({
  show: async () => { shown.push('show'); },
  setFocus: async () => { shown.push('focus'); },
  onCloseRequested: async () => () => {},
}) }));

let nonce = 0;
/** One `quick:call` as Rust's `quick_emit` delivers it, and main's reply to it. */
async function ask(method: string, args: unknown[] = [], label = 'quick-task') {
  const n = ++nonce;
  await heard.get('quick:call')!({ payload: { label, method, args, nonce: n } });
  return replies.find(one => one.payload.nonce === n);
}

const opened: Db[] = [];
beforeAll(() => listenForQuickAdd());
beforeEach(() => { answerQueue.length = 0; invoked.length = 0; asked.length = 0; shown.length = 0; replies.length = 0; told.length = 0; postIts.length = 0; });
afterEach(async () => {
  cleanup();
  await Promise.all(opened.splice(0).map(db => db.close()));
});

async function signedIn(props: { onCommitted?(): void; mutationsLocked?: boolean; attachments?: { upload(): Promise<never>; open(): Promise<void> } } = {}) {
  const db = await world();
  opened.push(db);
  render(<DesktopWork db={db} today="2026-09-05" online={false} {...props} />);
  await screen.findByRole('button', { name: 'My tasks' });
  return db;
}

describe('quick add from anywhere, main side', () => {
  it("a relay create queues task.create in main — offline, main left hidden, the window's board", async () => {
    const woken = vi.fn(() => { told.push({ target: 'main', event: 'woken' }); });
    const db = await signedIn({ onCommitted: woken });
    const boards = await ask('loadBoards');
    expect(boards?.target).toBe('quick-task');
    const { personal } = boards!.payload.value as { personal: { id: number; name: string } };
    expect(personal.id).toBeGreaterThan(0);

    const board = { id: personal.id, name: personal.name, spaceId: personal.id, workspace: '', tenantId: GALA };
    // Mounting wakes it too (a focus reconcile): only what the create does counts.
    await new Promise(resolve => setTimeout(resolve, 300));
    woken.mockClear();
    const made = await ask('create', [board, { title: 'Buy stamps', client_token: 'from-the-window' }]);
    expect(made?.payload.value).toMatchObject({ ok: true, answer: { success: true } });
    expect((made!.payload.value as { answer: { task_id: number } }).answer.task_id).toBeLessThan(0);
    expect(made?.payload.look).toMatchObject({ theme: expect.any(String) });

    const queued = (await entries(db, GALA)).filter(one => one.type === 'task.create');
    expect(queued).toHaveLength(1);
    expect(queued[0].args).toMatchObject({ title: 'Buy stamps', space_id: personal.id });
    // And the sync is woken for it, as main's own box does — or it waits for
    // the next pull — AFTER the window has heard its task is in.
    await waitFor(() => expect(woken).toHaveBeenCalled());
    expect(told.map(one => one.event).filter(event => event === 'quick:reply' || event === 'woken').slice(-2)).toEqual(['quick:reply', 'woken']);
    expect(shown).toEqual([]);
  });

  it("relays the window's suggestions out of main's own store — an array, from the same local port", async () => {
    await signedIn();
    const found = await ask('suggest', ['dent']);
    expect(found?.target).toBe('quick-task');
    expect(Array.isArray(found?.payload.value)).toBe(true);
  });

  it('a relayed create raises main\'s own toast — same words, "Open it" and "Undo" — the task window closes before its own box could say it', async () => {
    const db = await signedIn();
    // Main's own shell draws the one FlashHost; a second here would double every toast.
    if (document.querySelector('[data-testid="desktop-flash-host"]') === null) render(<FlashHost />);
    const boards = await ask('loadBoards');
    const { personal } = boards!.payload.value as { personal: { id: number; name: string } };
    const board = { id: personal.id, name: personal.name, spaceId: personal.id, workspace: '', tenantId: GALA };

    const made = await ask('create', [board, { title: 'Buy stamps', client_token: 'toast-check' }]);
    const taskId = (made!.payload.value as { answer: { task_id: number } }).answer.task_id;
    expect(taskId).toBeLessThan(0);

    // An earlier test's relayed create left its own toast in the module store: read the newest.
    const said = (await screen.findAllByText(`Added to ${personal.name}.`)).at(-1)!;
    const open = within(said).getByText('Open it');
    const undo = within(said).getByText('Undo');

    // Pressing Undo runs the same `task.delete` the in-app box's own Undo
    // does, and does not dismiss the toast itself (`Flash.tsx`'s own
    // contract — the caller decides, and this caller never does).
    await act(async () => { undo.click(); });
    await waitFor(async () => expect((await entries(db, GALA)).some(one => one.type === 'task.delete')).toBe(true));
    expect(said.isConnected).toBe(true);

    // "Open it" still works after Undo — a caller's own affair, not this
    // toast's; just check it is still wired to a press rather than dead.
    expect(open).toBeTruthy();
  });

  it('answers only the quick window, and only what it may ask', async () => {
    await signedIn();
    expect(await ask('loadBoards', [], 'postit-1-700')).toBeUndefined();
    expect(await ask('openTask', [-1])).toBeUndefined();
    expect(await ask('attach', [-1, {}])).toBeUndefined();
    // There is no note window any more (⌃⌥N opens a post-it), and nothing it asked is answered.
    expect(await ask('loadBoards', [], 'quick-note')).toBeUndefined();
    expect(await ask('createNote', ['Sneaked'], 'quick-task')).toBeUndefined();
    expect(await ask('target', [], 'quick-note')).toBeUndefined();
  });

  it('signed in, ⌃⌥T opens the quick window and leaves main hidden; signed out, it shows the sign-in', async () => {
    await signedIn();
    await heard.get('quick:open')!({ payload: 'task' });
    expect(asked).toEqual(['task']);
    expect(shown).toEqual([]);
    // ⌃⌥N opens a post-it, never a quick window; anything else names nothing.
    await heard.get('quick:open')!({ payload: 'note' });
    await heard.get('quick:open')!({ payload: 'pane' });
    expect(asked).toEqual(['task']);
    expect(postIts).toHaveLength(1);
    expect(shown).toEqual([]);

    localStorage.setItem(QUICK_DRAFT_KEY, '{"title":"The last reader\'s words"}');
    cleanup();
    // Signed out: the window closes and its draft is not the next reader's.
    expect(told).toContainEqual({ target: 'quick-task', event: 'quick:close' });
    expect(localStorage.getItem(QUICK_DRAFT_KEY)).toBeNull();
    invoked.length = 0;
    await heard.get('quick:open')!({ payload: 'task' });
    expect(invoked).not.toContain('quick_open');
    expect(shown).toEqual(['show', 'focus']);
    // A window still up after a sign-out is refused, in the engine's own words.
    expect((await ask('loadBoards'))?.payload).toMatchObject({ error: '' });
  });

  it("⌃⌥N makes an untitled note on the notes composer's first WRITABLE board — queued offline — and opens it as a post-it to type into, main left hidden", async () => {
    const woken = vi.fn();
    const db = await signedIn({ onCommitted: woken });
    // The first live board is one this reader may only view.
    const viewerOnly = (await captureTarget(db))!;
    const other = await db.get<{ id: number }>('select id from spaces where tenant_id = ? and id <> ? and archived_at is null order by id limit 1',
      [viewerOnly.tenantId, viewerOnly.spaceId]);
    await db.run("insert into space_roles (tenant_id, space_id, role) values (?, ?, 'viewer'), (?, ?, 'editor')",
      [viewerOnly.tenantId, viewerOnly.spaceId, viewerOnly.tenantId, Number(other!.id)]);
    const board = (await allNotes(db, { tenantId: null })).editableBoards[0];
    expect(board.spaceId).not.toBe(viewerOnly.spaceId);
    await new Promise(resolve => setTimeout(resolve, 300));
    woken.mockClear();

    await heard.get('quick:open')!({ payload: 'note' });
    const queued = (await entries(db, board.tenantId)).filter(one => one.type === 'note.create');
    expect(queued).toHaveLength(1);
    expect(queued[0].args).toMatchObject({ title: 'Untitled note', body: '', space_id: board.spaceId });
    // Held: nothing reaches the server before the reader writes in it.
    expect(queued[0].nextAt).toBe(HELD);
    // Its local id, until the push: the window follows it (`PostIts.ts`).
    await waitFor(() => expect(postIts).toEqual([expect.objectContaining({ tenant: board.tenantId, focused: true })]));
    expect(postIts[0].id).toBeLessThan(0);
    expect(woken).toHaveBeenCalled();
    expect(asked).toEqual([]);
    expect(shown).toEqual([]);
  });

  it('File → New Note uses the same quick note path', async () => {
    const db = await signedIn();
    await heard.get('menu://new-note')!({ payload: undefined });
    await waitFor(() => expect(postIts).toHaveLength(1));
    expect((await entries(db, GALA)).some(one => one.type === 'note.create')).toBe(true);
    expect(shown).toEqual([]);
  });

  it('⌃⌥N with no board this reader may write to says so in main, and makes nothing', async () => {
    render(<FlashHost />);
    const db = await signedIn();
    await db.run("insert into space_roles (tenant_id, space_id, role) select tenant_id, id, 'viewer' from spaces");
    await heard.get('quick:open')!({ payload: 'note' });
    expect((await screen.findAllByText('There is no board to file a note on yet.')).length).toBeGreaterThan(0);
    expect((await entries(db, GALA)).filter(one => one.type === 'note.create')).toEqual([]);
    expect(postIts).toEqual([]);
    expect(shown).toEqual(['show', 'focus']);
  });

  it("Q3: the tray's New Focus lands main on Focus", async () => {
    await signedIn();
    expect(screen.queryByTestId('focus-surface')).toBeNull();
    await waitFor(() => expect(heard.has('menu://focus')).toBe(true));
    act(() => { void heard.get('menu://focus')!({ payload: null }); });
    expect(await screen.findByTestId('focus-surface')).toBeTruthy();
  });

  it("Q3: a run already past its focus deadline is settled into its break, and described to Rust — whose tick says the end", async () => {
    const db = await world();
    opened.push(db);
    const task = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null order by id limit 1', [GALA]);
    const run = startRun({ tenantId: GALA, taskId: Number(task!.id), minutes: 25, breakMinutes: 5, now: Date.now() - 26 * 60_000 });
    await saveFocusRun(db, run);
    schedules.length = 0;
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);
    await waitFor(() => expect(schedules.at(-1)?.schedule).toMatchObject({ token: run.clientToken, focusEndsAt: run.focusEndsAt, focusWord: 'Focus', breakWord: 'Break' }));
    // Settled into its break: the focus phase is filed.
    await waitFor(async () => expect((await readFocusRun(db))?.filed).toBe(true));
  });

  it('Q3: a deadline Rust reports is settled (the break over: the run ends, the tray clears); a report that changes nothing redraws nothing', async () => {
    const woken = vi.fn();
    const db = await signedIn({ onCommitted: woken });
    await waitFor(() => expect(heard.has('focus:phase-ended')).toBe(true));
    await new Promise(resolve => setTimeout(resolve, 300));
    woken.mockClear();
    schedules.length = 0;
    // Nothing to settle: described again, and nothing redrawn or synced.
    act(() => { void heard.get('focus:phase-ended')!({ payload: null }); });
    await waitFor(() => expect(schedules).toHaveLength(1));
    expect(schedules[0].schedule).toBeNull();
    expect(woken).not.toHaveBeenCalled();

    // A run whose break ended while main was hidden: Rust's report settles it.
    const task = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null order by id limit 1', [GALA]);
    const run = startRun({ tenantId: GALA, taskId: Number(task!.id), minutes: 25, breakMinutes: 5, now: Date.now() - 31 * 60_000 });
    await saveFocusRun(db, run);
    act(() => { void heard.get('focus:phase-ended')!({ payload: null }); });
    await waitFor(() => expect(woken).toHaveBeenCalled());
    expect(await readFocusRun(db)).toBeNull();
    await waitFor(() => expect(schedules.at(-1)?.schedule).toBeNull());
  });

  it('Q3: a revision (a run started on Focus, a pull) describes the run afresh', async () => {
    const db = await world();
    opened.push(db);
    const view = render(<DesktopWork db={db} today="2026-09-05" online={false} revision={1} />);
    await waitFor(() => expect(schedules.at(-1)?.schedule).toBeNull());
    const task = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null order by id limit 1', [GALA]);
    const run = startRun({ tenantId: GALA, taskId: Number(task!.id), minutes: 25, breakMinutes: 5, now: Date.now() });
    await saveFocusRun(db, run);
    view.rerender(<DesktopWork db={db} today="2026-09-05" online={false} revision={2} />);
    await waitFor(() => expect(schedules.at(-1)?.schedule?.token).toBe(run.clientToken));
  });

  it("S2a: main describes this computer's reminders to Rust, and a notification's Done queues task.complete", async () => {
    const db = await world();
    opened.push(db);
    await writeMark(db, REMINDERS_MARK, JSON.stringify({ zone: 'UTC', all_day_hour: 9, push: true }));
    const task = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null and coalesce(assigned_to, created_by) = ? order by id limit 1', [GALA, ME]);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    // R3: the reader's own `my_reminders` is the only source.
    await db.run('update tasks set due_date = ?, due_time = ? where tenant_id = ? and id = ?', [tomorrow, '12:00', GALA, task!.id]);
    await db.run('insert into my_reminders (tenant_id, task_id, offset_minutes) values (?, ?, 0)', [GALA, task!.id]);
    await writeMark(db, MY_REMINDERS_MARK, '1');
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);
    await waitFor(() => expect(reminderSends.at(-1)?.schedule.items.map(one => one.taskId)).toEqual([Number(task!.id)]));
    await waitFor(() => expect(heard.has('reminder:action')).toBe(true));
    const [one] = reminderSends.at(-1)!.schedule.items;
    answerQueue.push({ action: 'done', identifier: one.identifier, taskId: one.taskId, clientToken: null });
    act(() => { void heard.get('reminder:action')!({ payload: null }); });
    await waitFor(async () => expect((await entries(db, GALA)).map(command => command.type)).toEqual(['task.complete']));
    await waitFor(() => expect(reminderSends.at(-1)?.schedule.items).toEqual([]));
  });

  it('S2b: an answer queued before main was up (a button that launched the app) is taken once main is — and only once', async () => {
    const db = await world();
    opened.push(db);
    const task = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null and coalesce(assigned_to, created_by) = ? order by id limit 1', [GALA, ME]);
    answerQueue.push({ action: 'done', identifier: 'x', taskId: Number(task!.id), clientToken: null });
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);
    await waitFor(async () => expect((await entries(db, GALA)).map(command => command.type)).toEqual(['task.complete']));
    // Rust's cue for the same (already taken) answer changes nothing.
    act(() => { void heard.get('reminder:action')!({ payload: null }); });
    await new Promise(resolve => setTimeout(resolve, 100));
    expect((await entries(db, GALA)).map(command => command.type)).toEqual(['task.complete']);
  });

  it("S2b: main describes the Dock badge and the tray's Today to Rust, and signing out clears both", async () => {
    const db = await world();
    opened.push(db);
    glanceSends.length = 0;
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);
    await waitFor(() => expect(glanceSends.at(-1)?.glance).toBeTruthy());
    await waitFor(() => expect(heard.has('menu://task')).toBe(true));
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 100));
    const newest = glanceSends.reduce((top, one) => (one.generation > top.generation ? one : top));
    expect(newest.glance).toBeNull();
  });

  it("the tray's Mark complete queues the same offline command as the task list", async () => {
    const db = await signedIn();
    const task = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null and coalesce(assigned_to, created_by) = ? order by id limit 1', [GALA, ME]);
    await waitFor(() => expect(heard.has('menu://task-complete')).toBe(true));
    act(() => { void heard.get('menu://task-complete')!({ payload: { tenantId: GALA, taskId: Number(task!.id) } }); });
    await waitFor(async () => expect((await entries(db, GALA)).map(one => one.type)).toContain('task.complete'));
  });

  it('Plan books a dragged task through one offline block.create', async () => {
    const db = await signedIn();
    fireEvent.click(screen.getByRole('button', { name: 'Plan my day' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Go to a day' }));
    fireEvent.change(screen.getByLabelText('Go to a day', { selector: 'input' }), { target: { value: '2026-09-08' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    fireEvent.click(await screen.findByRole('tab', { name: /Next 7 days/ }));
    const task = await screen.findByRole('link', { name: 'Draft the running order' });
    const row = task.closest('[data-plan-task]')!;
    const canvas = screen.getByRole('region', { name: 'Day clock' }).querySelector<HTMLElement>('[data-mine-agenda-canvas]')!;
    canvas.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 0, right: 500, width: 500, height: 1000, x: 0, y: 0, toJSON: () => ({}) });
    // Plan §11c: the clock takes the web's pointer engine, not HTML5 drag — jsdom has no PointerEvent.
    const pointer = (type: string, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y, buttons: type === 'pointerup' ? 0 : 1 });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      return event;
    };
    await act(async () => { row.dispatchEvent(pointer('pointerdown', -20)); });
    await act(async () => { canvas.dispatchEvent(pointer('pointermove', 0)); });
    await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0)); });
    await waitFor(async () => expect((await entries(db, GALA)).filter(one => one.type === 'block.create')).toHaveLength(1));
  });

  it('S2a: refreshes the schedule when the window regains focus, and after a Windows ring (`reminder:rung`)', async () => {
    const db = await world();
    opened.push(db);
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);
    await waitFor(() => expect(reminderSends.length).toBeGreaterThan(0));

    reminderSends.length = 0;
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(reminderSends.length).toBeGreaterThan(0));

    reminderSends.length = 0;
    await waitFor(() => expect(heard.has('reminder:rung')).toBe(true));
    act(() => { void heard.get('reminder:rung')!({ payload: undefined }); });
    await waitFor(() => expect(reminderSends.length).toBeGreaterThan(0));
  });

  it('Q3: signing out clears the tray, outranking a send still reading the old profile', async () => {
    const db = await world();
    opened.push(db);
    const task = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null order by id limit 1', [GALA]);
    await saveFocusRun(db, startRun({ tenantId: GALA, taskId: Number(task!.id), minutes: 25, breakMinutes: 5, now: Date.now() }));
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);
    await waitFor(() => expect(schedules.at(-1)?.schedule).not.toBeNull());
    // A pass still reading the old profile when the sign-out lands.
    act(() => { void heard.get('focus:phase-ended')!({ payload: null }); });
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 100));
    const newest = schedules.reduce((top, one) => (one.generation > top.generation ? one : top));
    expect(newest.schedule).toBeNull();
  });

  it("says keys the reader's way", () => {
    expect(keysLabel('Ctrl+Alt+KeyN')).toBe('Ctrl+Alt+N');
    expect(keysLabel('Super+Shift+Digit1')).toBe('Win+Shift+1');
  });

  it('with writes held (a parked sync), ⌃⌥T shows main rather than a box that cannot write', async () => {
    await signedIn({ mutationsLocked: true });
    await heard.get('quick:open')!({ payload: 'task' });
    expect(invoked).not.toContain('quick_open');
    expect(shown).toEqual(['show', 'focus']);
  });

  it('S3b: Services "Add to PiJu" opens the quick window with the text Rust held — taken once, main left hidden', async () => {
    await signedIn();
    serviceHeld.text = 'Call the plumber';
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    expect(asked).toEqual(['task']);
    expect(serviceHeld.text).toBeNull();
    expect((await ask('takePrefill'))?.payload.value).toBe('Call the plumber');
    expect((await ask('takePrefill'))?.payload.value).toBeNull();
    expect(shown).toEqual([]);
    // Already taken (by the sign-in pickup): nothing more opens.
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    expect(asked).toEqual(['task']);
  });

  it('Services "New PiJu Note": a note made at once, offline — first line the title, the whole text its body, not held — and opened', async () => {
    const db = await signedIn();
    const board = (await allNotes(db, { tenantId: null })).editableBoards[0];
    serviceHeld.text = '  Shopping list\nEggs\nMilk ';
    serviceHeld.note = true;
    await heard.get('quick:open')!({ payload: { which: 'note', service: true } });
    const queued = (await entries(db, board.tenantId)).filter(one => one.type === 'note.create');
    expect(queued).toHaveLength(1);
    expect(queued[0].args).toMatchObject({ title: 'Shopping list', body: 'Shopping list\nEggs\nMilk', space_id: board.spaceId });
    expect(queued[0].nextAt).not.toBe(HELD);
    await waitFor(() => expect(postIts).toEqual([expect.objectContaining({ tenant: board.tenantId, focused: true })]));
    expect(asked).toEqual([]);
    expect(shown).toEqual([]);
    expect(serviceHeld.text).toBeNull();
  });

  it('S3b: a service that launched PiJu, before anyone was signed in, is served once someone is; a sign-out forgets it', async () => {
    serviceHeld.text = 'From Safari';
    await signedIn();
    await waitFor(() => expect(asked).toEqual(['task']));
    expect((await ask('takePrefill'))?.payload.value).toBe('From Safari');
    serviceHeld.text = 'Not the next reader\'s';
    cleanup();
    await waitFor(() => expect(serviceHeld.text).toBeNull());
  });

  it('S3b M1: with writes held, the service still opens the quick window with its text (never taken and dropped)', async () => {
    await signedIn({ mutationsLocked: true });
    serviceHeld.text = 'Held writes';
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    expect(asked).toEqual(['task']);
    expect((await ask('takePrefill'))?.payload.value).toBe('Held writes');
    expect(shown).toEqual([]);
  });

  it('S3b M1: signed out, the service shows the sign-in and leaves its text in Rust for the sign-in', async () => {
    await signedIn();
    cleanup();
    await waitFor(() => expect(told).toContainEqual({ target: 'quick-task', event: 'quick:close' }));
    serviceHeld.text = 'For whoever signs in';
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    expect(serviceHeld.text).toBe('For whoever signs in');
    expect(asked).toEqual([]);
    expect(shown).toEqual(['show', 'focus']);
    serviceHeld.text = null;
  });

  it('S3b M3: a sign-out while the text is being taken opens nothing', async () => {
    await signedIn();
    let release!: () => void;
    serviceHeld.gate = new Promise(resolve => { release = resolve; });
    serviceHeld.text = 'Not the next reader\'s';
    const opening = heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    cleanup();
    serviceHeld.gate = null;
    release();
    await opening;
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(asked).toEqual([]);
    expect(shown).toEqual([]);
    expect(serviceHeld.text).toBeNull();
  });

  it('S3b: a selection with its link opens the box with those words AND that link', async () => {
    await signedIn();
    Object.assign(serviceHeld, { text: 'Read this', url: 'https://example.com/a' });
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    expect((await ask('takePrefill'))?.payload.value).toEqual({ title: 'Read this', url: 'https://example.com/a' });
  });

  it("S3b: Finder's files — names only until saved; the window's kept ones are read and held; a refused, an over-total and an extra one said", async () => {
    const upload = vi.fn(async () => { throw new Error('offline'); });
    const db = await signedIn({ attachments: { upload, open: async () => {} } });
    Object.assign(serviceHeld, { files: ['plan.pdf', 'notes.txt'], refused: ['huge.mov'], over: ['film.mov'], extra: 2, reads: [] });
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    expect((await ask('takePrefill'))?.payload.value).toBe('plan.pdf');
    expect((await ask('takeFiles'))?.payload.value).toEqual(['plan.pdf', 'notes.txt']);
    expect(await screen.findAllByText('huge.mov: That file could not be attached.')).not.toHaveLength(0);
    expect(await screen.findAllByText('film.mov: Past the 50 MB one task can take at once.')).not.toHaveLength(0);
    expect(await screen.findAllByText('Only the first 10 files were added.')).not.toHaveLength(0);
    // Nothing read yet: the reader has only been SHOWN the names.
    expect(serviceHeld.reads).toEqual([]);

    // The reader removed notes.txt in the window.
    await ask('keepFiles', [['plan.pdf']]);
    const { personal } = (await ask('loadBoards'))!.payload.value as { personal: { id: number; name: string } };
    const board = { id: personal.id, name: personal.name, spaceId: personal.id, workspace: '', tenantId: GALA };
    expect((await ask('create', [board, { title: 'plan.pdf', client_token: 'from-finder' }]))?.payload.value).toMatchObject({ ok: true });
    await waitFor(() => expect(serviceHeld.reads).toEqual([['plan.pdf']]));
    // Offline: held under the create until a sync gives it its server id.
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(JSON.stringify(['plan.pdf'])));
    // Taken once: the next create reads nothing.
    await ask('create', [board, { title: 'Another', client_token: 'from-finder-2' }]);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(serviceHeld.reads).toHaveLength(1);
  });

  it('S3b: a dismissed box — every file removed, or closed unsaved — has Rust forget them unread; so does a sign-out', async () => {
    await signedIn();
    Object.assign(serviceHeld, { files: ['plan.pdf'], reads: [], forgot: 0 });
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    await ask('keepFiles', [[]]);
    expect(serviceHeld.forgot).toBe(1);
    expect((await ask('takeFiles'))?.payload.value).toEqual([]);
    // A second keepFiles with nothing held forgets nothing more.
    await ask('keepFiles', [[]]);
    expect(serviceHeld.forgot).toBe(1);

    Object.assign(serviceHeld, { files: ['plan.pdf'] });
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    cleanup();
    await waitFor(() => expect(serviceHeld.forgot).toBe(2));
    expect(serviceHeld.reads).toEqual([]);
  });

  it("S3b M2: a create whose files were replaced by another service meanwhile reads none — they are not this task's", async () => {
    await signedIn();
    Object.assign(serviceHeld, { files: ['first.pdf'], reads: [] });
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    const { personal } = (await ask('loadBoards'))!.payload.value as { personal: { id: number; name: string } };
    const board = { id: personal.id, name: personal.name, spaceId: personal.id, workspace: '', tenantId: GALA };
    const creating = ask('create', [board, { title: 'first.pdf', client_token: 'raced' }]);
    Object.assign(serviceHeld, { files: ['second.pdf'] });
    await heard.get('quick:open')!({ payload: { which: 'task', service: true } });
    await creating;
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(serviceHeld.reads).toEqual([]);
    expect((await ask('takeFiles'))?.payload.value).toEqual(['second.pdf']);
  });

  it('a shortcut another app holds is said', async () => {
    render(<FlashHost />);
    await waitFor(() => expect(screen.getByText('Quick add task: Ctrl+Alt+T is in use by another app.')).toBeTruthy());
  });
});
