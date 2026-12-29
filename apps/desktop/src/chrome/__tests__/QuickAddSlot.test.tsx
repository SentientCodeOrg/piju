import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { claim, entries, settle } from '@piju/core/store/queue';
import { readMark, writeMark } from '@piju/core/store/store';
import { world, GALA } from '@piju/core/view/__tests__/world';
import {
  changeQuickAddNote, closeQuickAdd, dismissQuickAddMenu, openQuickAdd, openQuickAddPanel, quickAddBoardGroups, readQuickAdd,
} from '@piju/ui/components/app/quickAdd/quickAddState';
import { createTaskActions } from '../../actions/commands';
import { QuickAddSlot } from '../QuickAddSlot';
import { QUICK_ADD_DRAFT_MARK, QUICK_ADD_HELD_FILES_MARK, type DesktopQuickAddContext } from '../quickAddPort';
import { flash } from '../FlashHost';
import { readFileSync } from 'node:fs';

vi.mock('../FlashHost', async (original) => ({ ...(await original<typeof import('../FlashHost')>()), flash: vi.fn() }));

const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  vi.mocked(flash).mockClear();
  await Promise.all(opened.splice(0).map((db) => db.close()));
});

/** A create this profile just queued reaches a "server id" the way a real
 * sync does — `claim()` + `settle()` against the same queue `actions.execute`
 * wrote to, so `realIdFor()` resolves exactly as it would after a real pull. */
async function drain(db: Db, tenantId: number, mintedId: number) {
  const batch = await claim(db, { tenantId });
  if (!batch) return;
  await settle(db, batch, {
    verdict: 'applied',
    replayed: false,
    results: batch.commands.map((command) => ({ id: command.id, type: command.type, status: 'ok' as const, data: {} })),
    minted: new Map([[batch.commands[0].temp_id!, mintedId]]),
  });
}

const tick = () => new Promise((wake) => setTimeout(wake, 30));

function sentence(): HTMLInputElement | null {
  return screen.queryByTestId('piju-quick-add')?.querySelector<HTMLInputElement>('input[aria-label="Add a task"]') ?? null;
}

function boardCount(): number {
  return quickAddBoardGroups().reduce((sum, group) => sum + group.boards.length, 0);
}

async function mount(db: Db, over: Partial<DesktopQuickAddContext> = {}) {
  const actions = createTaskActions({ db, locked: () => false, today: '2026-09-05' });
  const attach = vi.fn().mockResolvedValue({ id: 1 });
  const execute = vi.fn((command) => actions.execute(command));
  const ctx: DesktopQuickAddContext = {
    db, execute, openTask: vi.fn(), onChanged: vi.fn(), pageBoard: null, attach, revision: 0, syncedAt: null, ...over,
  };
  // Shell's own close — the engine is the truth, `QuickAddSlot`'s note.
  const view = render(<QuickAddSlot quickAdd={ctx} onClose={closeQuickAdd} />);
  const rerender = (next: Partial<DesktopQuickAddContext>) => view.rerender(<QuickAddSlot quickAdd={{ ...ctx, ...next }} onClose={closeQuickAdd} />);
  return { ctx, execute, view, rerender };
}

async function setup(over: Partial<DesktopQuickAddContext> = {}) {
  const db = await world();
  opened.push(db);
  const mounted = await mount(db, over);
  act(() => { openQuickAdd(); });
  const field = await waitFor(() => {
    const input = sentence();
    if (!input) throw new Error('sentence field not drawn yet');
    return input;
  });
  return { db, field, ...mounted };
}

describe('QuickAddSlot', () => {
  it('queues a parsed create with label_ids, and stays open after the save', async () => {
    const { db, field, execute } = await setup();

    fireEvent.change(field, { target: { value: 'Ring the caterer' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    // `write()` (`quickAddPort.ts`) is what admits `parsed: true` — the queue
    // itself never carries it (`NewTask.parsed`'s own docblock: client-only,
    // never sent), so the assertion is on the command the port dispatched.
    await waitFor(() => expect(execute).toHaveBeenCalled());
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({
      type: 'task.create',
      tenantId: GALA,
      task: expect.objectContaining({ title: 'Ring the caterer', parsed: true, label_ids: null }),
    }));

    await waitFor(async () => expect(await entries(db, GALA)).toHaveLength(1));

    // The box does not close on a successful save — it stays up for the next
    // one, and clears the sentence. The field remounts on a submit, so this
    // re-queries rather than trusting the stale `field` reference.
    expect(screen.getByRole('dialog', { name: 'Add a task' })).toBeTruthy();
    await waitFor(() => expect(sentence()?.value).toBe(''));
  });

  it('queues a `remind …` token as task.reminders on the minted id, right after the create', async () => {
    const { db, field } = await setup();

    fireEvent.change(field, { target: { value: 'Ring the caterer tomorrow remind 30 min before' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await waitFor(async () => expect((await entries(db, GALA)).map((one) => one.type)).toEqual(['task.create', 'task.reminders']));
    const [create, reminders] = await entries(db, GALA);
    expect(create.args).toMatchObject({ title: 'Ring the caterer' });
    expect(reminders.args).toMatchObject({ reminders: [{ offset: 30 }] });
  });

  it('keeps a token as text through the ✕ on its chip, and files the words in the title', async () => {
    const { db, field } = await setup();

    fireEvent.change(field, { target: { value: 'Ring the caterer tomorrow' } });
    // The chip's ✕ is named "<Keep as text>: <the words>".
    fireEvent.click(await screen.findByRole('button', { name: /: tomorrow$/ }));
    expect(screen.queryByRole('button', { name: /: tomorrow$/ })).toBeNull();

    fireEvent.keyDown(sentence()!, { key: 'Enter' });
    await waitFor(async () => expect(await entries(db, GALA)).toHaveLength(1));
    const [create] = await entries(db, GALA);
    expect(create.args).toMatchObject({ title: 'Ring the caterer tomorrow' });
    expect(create.args.due_date).toBeUndefined();
  });

  it('draws only what the engine says: closed from inside, it is gone, and opens again cleanly', async () => {
    await setup();

    // Escape goes through `onClose` — the engine's own close.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(readQuickAdd().open).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => { openQuickAdd(); });
    expect(screen.getByRole('dialog', { name: 'Add a task' })).toBeTruthy();

    // A close nobody in this host asked for — "Open it" calls exactly this.
    act(() => closeQuickAdd());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks for boards again after a pull — a new syncedAt, and the picker offers the new one', async () => {
    const { db, rerender } = await setup({ syncedAt: 'pull-1' });
    await waitFor(() => expect(boardCount()).toBeGreaterThan(0));
    const before = boardCount();

    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 13, 'Seating plan', 'team')", [GALA]);

    rerender({ syncedAt: 'pull-2' });

    await waitFor(() => expect(boardCount()).toBe(before + 1));
  });

  it('keeps its cached boards over a local write — revision moves, syncedAt does not', async () => {
    const { db, rerender } = await setup({ syncedAt: 'pull-1' });
    await waitFor(() => expect(boardCount()).toBeGreaterThan(0));
    const before = boardCount();

    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 13, 'Seating plan', 'team')", [GALA]);
    rerender({ syncedAt: 'pull-1', revision: 1 });
    await tick();

    expect(boardCount()).toBe(before);
  });

  it('holds a reset while the sigil menu is open, and runs it once the menu goes', async () => {
    const { db, field, rerender } = await setup({ syncedAt: 'pull-1' });
    await waitFor(() => expect(boardCount()).toBeGreaterThan(0));
    const before = boardCount();

    fireEvent.change(field, { target: { value: 'Call /' } });
    await waitFor(() => expect(readQuickAdd().options.length).toBeGreaterThan(0));

    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 13, 'Seating plan', 'team')", [GALA]);
    rerender({ syncedAt: 'pull-2' });
    await tick();
    expect(boardCount()).toBe(before);
    expect(readQuickAdd().options.length).toBeGreaterThan(0);

    act(() => dismissQuickAddMenu());
    await waitFor(() => expect(boardCount()).toBe(before + 1));
  });

  it('holds a file under its create, remembers its name, and uploads it after the pull that gives the create a server id', async () => {
    const { db, field, ctx, rerender } = await setup({ syncedAt: 'pull-1' });

    fireEvent.change(field, { target: { value: 'Bring the flowers' } });
    const fileInput = screen.getByTestId('piju-quick-add-file') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File(['hello'], 'note.txt', { type: 'text/plain' })] } });
    await waitFor(() => expect(screen.getByText('note.txt')).toBeTruthy());

    fireEvent.keyDown(field, { key: 'Enter' });

    // Held, named in the mark, and nothing uploaded: the create has no server id yet.
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(JSON.stringify(['note.txt'])));
    await tick();
    expect(ctx.attach).not.toHaveBeenCalled();
    // No sync storm of its own: only the create's one "changed" nudge.
    expect(vi.mocked(ctx.onChanged).mock.calls.length).toBeLessThanOrEqual(1);

    await drain(db, GALA, 9001);
    rerender({ syncedAt: 'pull-2' });

    await waitFor(() => expect(ctx.attach).toHaveBeenCalledOnce());
    const [tenantId, taskId, held] = vi.mocked(ctx.attach!).mock.calls[0];
    expect(tenantId).toBe(GALA);
    expect(taskId).toBe(9001);
    expect(held.name).toBe('note.txt');
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(''));
  });

  it('refuses a file over 25 MB before reading it, and says why', async () => {
    await setup();
    const big = new File(['x'], 'huge.mov');
    Object.defineProperty(big, 'size', { value: 26 * 1024 * 1024 });
    const read = vi.spyOn(big, 'arrayBuffer');

    fireEvent.change(screen.getByTestId('piju-quick-add-file'), { target: { files: [big] } });

    await waitFor(() => expect(flash).toHaveBeenCalledWith('huge.mov: That file is larger than 25 MB.', 'danger'));
    expect(read).not.toHaveBeenCalled();
    expect(readQuickAdd().files).toHaveLength(0);
  });

  it('says so when a file cannot be read, and keeps the others', async () => {
    await setup();
    const broken = new File(['x'], 'broken.pdf');
    broken.arrayBuffer = () => Promise.reject(new Error('gone'));

    fireEvent.change(screen.getByTestId('piju-quick-add-file'), {
      target: { files: [broken, new File(['ok'], 'fine.txt', { type: 'text/plain' })] },
    });

    await waitFor(() => expect(flash).toHaveBeenCalledWith('broken.pdf: That file could not be attached.', 'danger'));
    await waitFor(() => expect(readQuickAdd().files.map((held) => held.file.name)).toEqual(['fine.txt']));
  });

  it('takes files dropped anywhere on the dialog', async () => {
    await setup();
    const file = new File(['dropped'], 'plan.pdf', { type: 'application/pdf' });

    fireEvent.drop(screen.getByTestId('quick-add-slot'), { dataTransfer: { types: ['Files'], files: [file] } });

    await waitFor(() => expect(readQuickAdd().files.map((held) => held.file.name)).toEqual(['plan.pdf']));
  });

  it('continues a Markdown list on Enter in the description', async () => {
    await setup();
    act(() => changeQuickAddNote('- milk'));
    const note = await waitFor(() => {
      const found = screen.getByTestId('piju-quick-add').querySelector('textarea');
      if (!found) throw new Error('no description yet');
      return found;
    });
    note.focus();
    note.setSelectionRange(6, 6);

    fireEvent.keyDown(note, { key: 'Enter' });

    await waitFor(() => expect(readQuickAdd().note).toBe('- milk\n- '));
  });

  // The pickers' panels and the + menu hang outside the box (absolute, off the
  // last row). `.app-modal` scrolls — `overflow-y: auto` clips them to nothing
  // in the webview; the web's dialog is `overflowY: 'visible'` for this reason.
  it('lets an open panel hang outside the dialog box, as the web does', async () => {
    const style = document.createElement('style');
    style.textContent = readFileSync(`${import.meta.dirname}/../../styles.css`, 'utf8');
    document.head.appendChild(style);
    try {
      await setup();
      act(() => { openQuickAddPanel('date'); });

      const box = screen.getByTestId('piju-quick-add');
      await waitFor(() => expect(box.querySelector('[id$="-panel-date"]')).not.toBeNull());
      expect(getComputedStyle(box).overflowY).toBe('visible');
    } finally {
      style.remove();
    }
  });

  it('says the date in words on the pill', async () => {
    const { field } = await setup();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    fireEvent.change(field, { target: { value: 'Call the florist tomorrow' } });

    await waitFor(() => expect(readQuickAdd().parsed?.dueDate).not.toBeFalsy());
    expect(readQuickAdd().parsed?.dueDate).not.toBe(today);
    expect(screen.getByText('Tomorrow')).toBeTruthy();
  });

  it('keeps a draft across a relaunch', async () => {
    const { db, field, view } = await setup();

    fireEvent.change(field, { target: { value: 'Half a thought' } });
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_DRAFT_MARK)).toContain('Half a thought'));

    view.unmount();
    await mount(db);
    await tick();
    act(() => { openQuickAdd(); });

    await waitFor(() => expect(sentence()?.value).toBe('Half a thought'));
  });

  it('reads a draft another run left behind', async () => {
    const db = await world();
    opened.push(db);
    await writeMark(db, QUICK_ADD_DRAFT_MARK, JSON.stringify({ title: 'From yesterday', note: '', lines: null }));

    await mount(db);
    await tick();
    act(() => { openQuickAdd(); });

    await waitFor(() => expect(sentence()?.value).toBe('From yesterday'));
  });
});
