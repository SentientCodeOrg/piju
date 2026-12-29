import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GALA } from '@piju/core/view/__tests__/world';
import { append, entries } from '@piju/core/store/queue';
import { adopt } from '@piju/core/store/apply';
import { flash } from '../../chrome/FlashHost';
import { DesktopWork } from '../DesktopWork';
import { homeDb, localDb, TODAY } from '../../views/__tests__/fixture';
import { richBox, richValue, typeRich } from '../../rich/__tests__/richTest';

/** The drawer's title — a box now that unknown rights read as editable, a heading where a role says no. */
const titleIs = (name: string) => waitFor(() => {
  const node = screen.getByTestId('task-detail-title');
  expect(node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement ? node.value : node.textContent).toBe(name);
});

// Phase 3 (D3) of `dev-docs/2026-09-23-rich-editor-on-every-client.md`: a
// revision bump — offline, one every 1–30 s — keeps drawing the task it was
// drawing, so the rich box is never rebuilt under somebody typing. A changed
// stored description reaches a mounted box only while it is clean AND
// unfocused; `fill()` under a reader would replace their text and undo stack.
vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
beforeEach(() => vi.mocked(flash).mockClear());

/** What the queue holds for one command type, args parsed. */
async function queued(db: Awaited<ReturnType<typeof localDb>>, type: string) {
  return (await entries(db)).filter(entry => entry.type === type).map(entry => entry.args as Record<string, unknown>);
}

describe('DesktopWork — a task detail survives a revision', () => {
  async function opened() {
    const db = await homeDb();
    await db.run('update tasks set description = ? where tenant_id = ? and id = 12', ['First words', GALA]);
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gala twelve' }));
    const box = await richBox('Description');
    expect(richValue(box)).toBe('First words');
    let revision = 0;
    /** A pull that changes the description, and waits until the screen has re-read it. */
    async function pull(description: string) {
      revision += 1;
      await db.run('update tasks set description = ?, title = ? where tenant_id = ? and id = 12', [description, `Pulled ${revision}`, GALA]);
      view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={revision} />);
      await titleIs(`Pulled ${revision}`);
    }
    return { db, view, box, pull };
  }

  it('keeps the same box node, and fills it while it is clean and unfocused', async () => {
    const { box, pull } = await opened();

    await pull('Second words');

    expect(screen.getByRole('textbox', { name: 'Description' })).toBe(box);
    expect(box.isConnected).toBe(true);
    expect(richValue(box)).toBe('Second words');
    expect(box.textContent?.trim()).toBe('Second words');
  });

  it('leaves a focused box alone', async () => {
    const { box, pull } = await opened();
    box.focus();
    expect(document.activeElement).toBe(box);

    await pull('Second words');

    expect(screen.getByRole('textbox', { name: 'Description' })).toBe(box);
    expect(box.textContent?.trim()).toBe('First words');
  });

  it('leaves a dirty box alone', async () => {
    const { box, pull } = await opened();
    typeRich(box, 'Mine, not yet saved');

    await pull('Second words');

    expect(screen.getByRole('textbox', { name: 'Description' })).toBe(box);
    expect(richValue(box)).toBe('Mine, not yet saved');
  });

  it('fills a focused, clean box once the reader leaves it', async () => {
    const { box, pull } = await opened();
    box.focus();
    await pull('Second words');
    expect(box.textContent?.trim()).toBe('First words');

    act(() => box.blur());

    await waitFor(() => expect(richValue(box)).toBe('Second words'));
    expect(box.textContent?.trim()).toBe('Second words');
  });

  it('names the text the reader edited FROM as the base, not what a pull put in the store', async () => {
    const { db, box, pull } = await opened();
    box.focus();
    typeRich(box, 'Mine');
    await pull('Theirs');

    act(() => box.blur());

    await waitFor(async () => expect(await queued(db, 'task.update')).toEqual([
      { task_id: 12, description: 'Mine', base: { description: 'First words' } },
    ]));
  });

  it('makes a sub-task of the selection verbatim, under a parent this device made', async () => {
    const { db, view } = await opened();
    const space = (await db.get<{ space_id: number }>('select space_id from tasks where tenant_id = ? and id = 12', [GALA]))!.space_id;
    const made = await append(db, { tenantId: GALA, type: 'task.create', args: { space_id: space, title: 'Offline child', parent_task_id: 12 } });
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open task: Offline child' }));
    await titleIs('Offline child');
    const box = await richBox('Description');

    box.closest('[data-rich]')!.dispatchEvent(new CustomEvent('tasks:rich-subtask', { detail: { title: 'Call the venue tomorrow !1' } }));

    await waitFor(async () => expect((await queued(db, 'task.create')).at(-1)).toMatchObject({
      title: 'Call the venue tomorrow !1', parent_task_id: made.mintedLocalId,
    }));
    // Nothing read out of the words: no date, no priority.
    const [made2] = (await queued(db, 'task.create')).slice(-1);
    expect([made2.due_date ?? null, made2.priority ?? null]).toEqual([null, null]);
  });

  it('keeps the box, and saves to the real id, when the create under it settles', async () => {
    const { db, view } = await opened();
    const space = (await db.get<{ space_id: number }>('select space_id from tasks where tenant_id = ? and id = 12', [GALA]))!.space_id;
    const made = await append(db, { tenantId: GALA, type: 'task.create', args: { space_id: space, title: 'Offline child', parent_task_id: 12 } });
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open task: Offline child' }));
    await titleIs('Offline child');
    const box = await richBox('Description');
    box.focus();
    typeRich(box, 'Written before it synced');

    await adopt(db, GALA, made.mintedLocalId!, 900);
    await db.run('update tasks set title = ? where tenant_id = ? and id = 900', ['Settled child', GALA]);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={2} />);
    await titleIs('Settled child');

    expect(screen.getByRole('textbox', { name: 'Description' })).toBe(box);
    act(() => box.blur());
    await waitFor(async () => expect((await queued(db, 'task.update')).map(args => args.task_id)).toEqual([900]));
    expect(flash).not.toHaveBeenCalled();
  });
});
