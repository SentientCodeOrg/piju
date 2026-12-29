/**
 * An open note editor survives the offline retry ladder. Offline, the sync
 * coordinator changes state every 1/2/4/8/16/30 s and each change bumps
 * `revision` (and flips `online` while a retry runs): none of that may rebuild
 * the editor under the reader — an unmount loses the caret, an IME composition
 * and, collab on, forked the note (ba961e9f).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GALA } from '@piju/core/view/__tests__/world';
import { readNote } from '../localProjection';
import { DesktopWork } from '../DesktopWork';
import { DEFAULT_LOOK } from '../../look';
import { localDb, TODAY } from '../../views/__tests__/fixture';

const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, Set<(event: { payload: unknown }) => void>>() }));
vi.mock('@tauri-apps/api/event', () => ({
  emitTo: async () => {},
  listen: async (name: string, callback: (event: { payload: unknown }) => void) => {
    const set = handlers.get(name) ?? new Set();
    set.add(callback);
    handlers.set(name, set);
    return () => { set.delete(callback); };
  },
}));

afterEach(() => { cleanup(); handlers.clear(); });

/** The note's editor, once wired — the same wait `richBox()` makes. */
async function noteBox(): Promise<HTMLElement> {
  const find = () => waitFor(() => {
    const box = document.querySelector<HTMLElement>('[data-rich] [contenteditable="true"]');
    if (!box || box.getAttribute('data-rich-wired') !== '1') throw new Error('the note editor is not wired yet');
    return box;
  }, { timeout: 10_000 });
  const box = await find();
  await new Promise(resolve => setTimeout(resolve, 0));
  return box.isConnected ? box : find();
}

/** Offline → syncing → offline, five times over: one bump per state change, each re-read landing before the next. */
async function retryLadder(rerender: (online: boolean, revision: number) => void, watched: Element[]) {
  for (let revision = 1; revision <= 10; revision += 1) {
    rerender(revision % 2 === 1, revision);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    for (const node of watched) expect(node.isConnected).toBe(true);
  }
}

async function opened(where: 'notes' | 'board') {
  const db = await localDb();
  const note = (await readNote(db, GALA, 10, 700))!;
  // Laravel down: every request fails, as it did on 2026-10-06.
  const transport = vi.fn(async () => { throw new Error('offline'); });
  const props = { db, today: TODAY, look: DEFAULT_LOOK, onLook: () => undefined, transport: transport as never };
  const view = render(<DesktopWork {...props} online={false} revision={0} />);
  await waitFor(() => expect(handlers.get('menu://go')?.size).toBe(1));
  if (where === 'notes') {
    act(() => { handlers.get('menu://go')?.forEach(callback => callback({ payload: 'notes' })); });
    fireEvent.click(await screen.findByText(note.title));
  } else {
    // A board's own notes — the space page's Notes tab, under its header (My tasks has no Notes tab
    // since 2026-10-12, `MineScreen::tabs()`) — and the note opened from the tray.
    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    fireEvent.click(await screen.findByTestId('view-switch-notes'));
    await screen.findByTestId('notes-pane');
    act(() => { handlers.get('menu://note-open')?.forEach(callback => callback({ payload: { tenantId: GALA, noteId: 700, action: 'app' } })); });
  }
  const box = await noteBox();
  box.focus();
  const rerender = (online: boolean, revision: number) => view.rerender(<DesktopWork {...props} online={online} syncing={online} revision={revision} />);
  return { box, rerender };
}

it('keeps the same note editor node across the offline retry ladder', async () => {
  const { box, rerender } = await opened('notes');

  await retryLadder(rerender, [box]);

  expect(await noteBox()).toBe(box);
  expect(document.activeElement).toBe(box);
});

it('keeps a board\'s notes, its header and its tabs across the offline retry ladder', async () => {
  const { box, rerender } = await opened('board');
  const header = screen.getByTestId('mast-name');
  const tab = screen.getByTestId('view-switch-notes');

  await retryLadder(rerender, [box, header, tab]);

  expect(await noteBox()).toBe(box);
  expect(document.activeElement).toBe(box);
});
