// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { createTask, deleteTask } from '@piju/core/actions/write';
import { readMark, rememberWorkspaces, writeMark } from '@piju/core/store/store';
import { systemRandomBytes } from '@piju/core/wire/batch';
import {
  addQuickAddFiles, changeQuickAddValue, closeQuickAdd, forgetQuickAdd, openQuickAdd, readQuickAdd, submitQuickAdd,
} from '@piju/ui/components/app/quickAdd/quickAddState';

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));
vi.mock('../FlashHost', () => ({ flash }));

import {
  canHoldQuickCreateFiles, desktopQuickAddFile, holdQuickCreateFiles, QUICK_ADD_DRAFT_MARK, QUICK_ADD_HELD_FILES_MARK, quickAddBusy, useDesktopQuickAdd, whenQuickAddIdle,
  type DesktopQuickAddContext,
} from '../quickAddPort';

/** A minimal host, same shape `QuickAddSlot` wires. */
function Host({ ctx }: { ctx: DesktopQuickAddContext | undefined }) {
  useDesktopQuickAdd(ctx);
  return null;
}

const noop = () => undefined;

let db: Db;

beforeEach(async () => {
  flash.mockReset();
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 5, 'Mine', 'team', 1)");
});

afterEach(async () => {
  cleanup();
  forgetQuickAdd();
  await db.close();
});

function baseCtx(over: Partial<DesktopQuickAddContext> = {}): DesktopQuickAddContext {
  return {
    db,
    execute: async (command) => {
      if (command.type !== 'task.create') throw new Error(`unexpected command ${command.type}`);
      return createTask(db, command.tenantId, {
        ...command.task,
        due_date: command.task.due_date ?? null,
        due_time: command.task.due_time ?? null,
        duration_minutes: command.task.duration_minutes ?? null,
        priority: command.task.priority ?? null,
      }, Date.now(), systemRandomBytes);
    },
    openTask: noop,
    onChanged: noop,
    pageBoard: null,
    revision: 0,
    syncedAt: null,
    ...over,
  };
}

async function latestTask(): Promise<{ id: number; clientToken: string | null }> {
  const row = await db.get<{ id: number; client_token: string | null }>(
    'select id, client_token from tasks order by rowid desc limit 1'
  );
  if (!row) throw new Error('no task row');
  return { id: Number(row.id), clientToken: row.client_token };
}

describe('useDesktopQuickAdd — held files', () => {
  it('drops a held file once its task is undone, rather than waiting forever for a server id', async () => {
    const attach = vi.fn(async () => undefined);
    const ctx = baseCtx({ attach });

    const drawn = render(React.createElement(Host, { ctx }));
    act(() => { openQuickAdd(); });
    await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());

    act(() => { changeQuickAddValue('Ring the caterer', 17); });

    const file = await desktopQuickAddFile(new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    act(() => { addQuickAddFiles([file]); });
    act(() => { submitQuickAdd(); });

    await waitFor(() => expect(readQuickAdd().status?.tone).toBe('done'));
    // The create is still local (negative id) — held, never uploaded yet.
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toContain('a.pdf'));
    expect(attach).not.toHaveBeenCalled();
    // B2: a held file keeps the tree from remounting (a locale change waits), even with the box closed.
    act(() => { closeQuickAdd(); });
    expect(quickAddBusy()).toBe(true);
    const idle = vi.fn();
    whenQuickAddIdle(idle);
    expect(idle).not.toHaveBeenCalled();

    const task = await latestTask();
    expect(task.id).toBeLessThan(0);
    expect(task.clientToken).not.toBeNull();

    // The box's own Undo: the local row goes away before any server id ever arrives.
    await deleteTask(db, 1, task.id);

    // A pull settling is what the second effect (keyed on `syncedAt`) retries on.
    drawn.rerender(React.createElement(Host, { ctx: { ...ctx, syncedAt: 'later' } }));

    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(''));
    expect(attach).not.toHaveBeenCalled();
    expect(quickAddBusy()).toBe(false);
    expect(idle).toHaveBeenCalledOnce();
  });
});

describe('holdQuickCreateFiles — a popover create\'s files', () => {
  it('holds under the token, uploads once a sync adopted the id, and refuses with no box or no token', async () => {
    const attach = vi.fn(async () => undefined);
    const ctx = baseCtx({ attach });
    const file = new File(['x'], 'brief.pdf', { type: 'application/pdf' });

    expect(canHoldQuickCreateFiles()).toBe(false);
    expect(await holdQuickCreateFiles(1, 'tok', [file])).toBe(false);

    const drawn = render(React.createElement(Host, { ctx }));
    expect(canHoldQuickCreateFiles()).toBe(true);
    expect(await holdQuickCreateFiles(1, null, [file])).toBe(false);

    const made = await ctx.execute({ type: 'task.create', tenantId: 1, task: { title: 'Brief', spaceId: 5, parsed: true } });
    expect(made.clientToken).not.toBeNull();
    expect(await holdQuickCreateFiles(1, made.clientToken, [file])).toBe(true);
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toContain('brief.pdf'));
    expect(attach).not.toHaveBeenCalled();

    // A pull adopts the server's id under the same client token.
    await db.run('update tasks set id = 900 where client_token = ?', [made.clientToken]);
    drawn.rerender(React.createElement(Host, { ctx: { ...ctx, syncedAt: 'later' } }));

    await waitFor(() => expect(attach).toHaveBeenCalledOnce());
    expect(attach).toHaveBeenCalledWith(1, 900, expect.objectContaining({ name: 'brief.pdf', type: 'application/pdf' }));
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(''));

    drawn.unmount();
    expect(canHoldQuickCreateFiles()).toBe(false);
  });

  it('an `attach` that arrives after the box mounted turns the Attachment entry on', () => {
    const drawn = render(React.createElement(Host, { ctx: baseCtx() }));

    expect(canHoldQuickCreateFiles()).toBe(false);
    drawn.rerender(React.createElement(Host, { ctx: baseCtx({ attach: vi.fn(async () => undefined) }) }));
    expect(canHoldQuickCreateFiles()).toBe(true);
  });

  it('files all refused by name (over the ceiling) are said once each — no "no file could go" on top', async () => {
    render(React.createElement(Host, { ctx: baseCtx({ attach: vi.fn(async () => undefined) }) }));

    const huge = new File(['x'], 'huge.mov');

    Object.defineProperty(huge, 'size', { value: 26 * 1024 * 1024 });

    // `true`: nothing more to say (the caller flashes the generic line only on `false`).
    expect(await holdQuickCreateFiles(1, 'tok', [huge])).toBe(true);
    expect(flash).toHaveBeenCalledTimes(1);
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('huge.mov'), 'danger');
  });

  it('holds nothing where the box cannot attach (signed out)', async () => {
    render(React.createElement(Host, { ctx: baseCtx() }));

    expect(canHoldQuickCreateFiles()).toBe(false);
  });
});

describe('useDesktopQuickAdd — the draft race', () => {
  it('does not let the box opening before the stored draft loads erase it, and applies it once it lands', async () => {
    await writeMark(db, QUICK_ADD_DRAFT_MARK, JSON.stringify({ title: 'Half a thought', note: '' }));
    const ctx = baseCtx();

    render(React.createElement(Host, { ctx }));
    // Opened in the SAME tick the effect above kicked off `readMark()` — the
    // real race: the box draws its first empty `keepDraft()` before that
    // promise has had a chance to resolve.
    act(() => { openQuickAdd(); });

    await waitFor(() => expect(readQuickAdd().value).toBe('Half a thought'));
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_DRAFT_MARK)).toContain('Half a thought'));
  });
});

describe('useDesktopQuickAdd — the cache reset', () => {
  it('is not held back by leftover menu rows once the box itself is closed', async () => {
    await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 10, 'Gala board', 'team', 0)");
    const ctx = baseCtx();

    const drawn = render(React.createElement(Host, { ctx }));
    act(() => { openQuickAdd(); });
    await waitFor(() => expect(readQuickAdd().boards.length).toBeGreaterThan(0));

    // A pending "/" board-mention menu — `optionsFor()`'s own `vocabulary.boards`
    // reads straight off `state.boards`, so it needs no async vocabulary fetch.
    act(() => { changeQuickAddValue('Move it /', 'Move it /'.length); });
    expect(readQuickAdd().options.length).toBeGreaterThan(0);

    // Closed WITHOUT clearing the sentence — `closeQuickAdd()` never touches
    // `options`, so a stale menu can outlive the box that drew it.
    act(() => { closeQuickAdd(); });
    expect(readQuickAdd().open).toBe(false);
    expect(readQuickAdd().options.length).toBeGreaterThan(0);

    // The pull-keyed effect must reset anyway: the menu belongs to a box that
    // is no longer open, not to one still choosing from it.
    drawn.rerender(React.createElement(Host, { ctx: { ...ctx, syncedAt: 'later' } }));

    await waitFor(() => expect(readQuickAdd().boards.length).toBe(0));
  });
});
