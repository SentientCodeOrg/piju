/** D6: a note's "Make tasks" through `DesktopWork`'s own `onMakeTasks` — Plan with AI opens seeded with the note. */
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

it('Make tasks opens Plan with AI with the note\'s text', async () => {
  const db = await localDb();
  const note = (await readNote(db, GALA, 10, 700))!;
  const transport = vi.fn(async (request: { path: string }) => (request.path.endsWith('/ai')
    ? { status: 200, headers: {}, body: { success: true, notes: true, tasks: true } }
    : { status: 200, headers: {}, body: { success: true } }));
  render(<DesktopWork db={db} today={TODAY} online transport={transport as never} look={DEFAULT_LOOK} onLook={() => undefined} />);
  await waitFor(() => expect(handlers.get('menu://go')?.size).toBe(1));
  act(() => { handlers.get('menu://go')?.forEach(callback => callback({ payload: 'notes' })); });
  fireEvent.click(await screen.findByText(note.title));

  fireEvent.click(await screen.findByLabelText('AI'));
  fireEvent.click(screen.getByText('Make tasks from this note'));
  expect(((await screen.findByTestId('plan-with-ai-notes')) as HTMLTextAreaElement).value).toBe(note.body ?? '');
});
