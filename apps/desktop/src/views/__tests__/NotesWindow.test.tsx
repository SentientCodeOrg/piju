/**
 * A note in its own window from main (owner, 2026-10-02): the row's ⋯, a
 * double-click, the open pane's tool, and — with Settings' "Open notes in a
 * new window" — every pick. `openNoteWindow` itself is `noteWindows.test.tsx`'s.
 */
import { entries } from '@piju/core/store/queue';
import { richBox, typeRich } from '../../rich/__tests__/richTest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import type { Db } from '@piju/core/store/db';
import { appBar, localDb, TODAY } from './fixture';

// The page bar's actions (New note, ⋯) portal into the shell's app bar.
beforeEach(appBar);
import { GALA } from '@piju/core/view/__tests__/world';
import { setNotesInWindow } from '../../platform/notesInWindow';
import { t } from '../../../../../resources/js/lang/store.js';
import '../../../../../resources/js/lang/en.js';

// Whether main's pane still held a note (open, or a composer's box) at the moment its window was asked for.
const opened = vi.hoisted(() => vi.fn(async (_note: { tenantId: number; id: number }) => {
  paneHeld.push(document.querySelector('[data-testid="notes-pane-more-toggle"], [data-testid="notes-pane"] [contenteditable="true"]') !== null);
}));
const paneHeld = vi.hoisted((): boolean[] => []);
vi.mock('../../chrome/noteWindows', async importOriginal => ({
  ...await importOriginal<typeof import('../../chrome/noteWindows')>(),
  openNoteWindow: opened,
}));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  isTauri: () => true,
  invoke: async () => null,
}));
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => void>());
vi.mock('@tauri-apps/api/event', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/event')>(),
  listen: async (name: string, callback: (event: { payload: unknown }) => void) => { heard.set(name, callback); return () => heard.delete(name); },
  emitTo: async () => undefined,
}));

afterEach(() => { opened.mockClear(); paneHeld.length = 0; setNotesInWindow(false); });

let db: Db;
async function notes() {
  db = await localDb();
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  return (await screen.findByText(/Running order/)).closest('[data-note-row]') as HTMLElement;
}
const pane = () => screen.getByTestId('notes-pane');
const running = expect.objectContaining({ tenantId: GALA, id: 700 });

describe('a note in its own window', () => {
  it('the row ⋯ offers "Open in new window"', async () => {
    const row = await notes();
    fireEvent.click(row.querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText(t('open_in_new_window')));
    await waitFor(() => expect(opened).toHaveBeenCalledWith(running));
  });

  it('a double-click (two clicks, then dblclick) opens it in its window, the pane letting go first', async () => {
    const row = await notes();
    const link = within(row).getByRole('link');
    fireEvent.click(link);
    fireEvent.click(link);
    await within(pane()).findByTestId('notes-pane-more-toggle');
    fireEvent.dblClick(link);
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    expect(opened).toHaveBeenCalledWith(running);
    expect(paneHeld).toEqual([false]);
  });

  it('with the setting on, a double-click adds nothing to what its two clicks opened', async () => {
    setNotesInWindow(true);
    const row = await notes();
    const link = within(row).getByRole('link');
    fireEvent.click(link);
    fireEvent.click(link);
    fireEvent.dblClick(link);
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(2));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it('the open pane\'s tool lets the note go from the pane first, then opens its window', async () => {
    const row = await notes();
    fireEvent.click(within(row).getByRole('link'));
    fireEvent.click(await within(pane()).findByTestId('notes-pane-more-toggle'));
    fireEvent.click(within(pane()).getByTestId('notes-pane-open-window'));
    await waitFor(() => expect(opened).toHaveBeenCalledWith(running));
    // In that order: the pane had let go before the window was asked for.
    expect(paneHeld).toEqual([false]);
    expect(within(pane()).getByText(t('note_pick'))).toBeTruthy();
  });

  it('off (the default), a pick opens the pane and no window', async () => {
    const row = await notes();
    fireEvent.click(within(row).getByRole('link'));
    await within(pane()).findByTestId('notes-pane-more-toggle');
    expect(opened).not.toHaveBeenCalled();
  });

  it('with "Open notes in a new window", a pick opens the window and the pane stays empty', async () => {
    setNotesInWindow(true);
    const row = await notes();
    fireEvent.click(within(row).getByRole('link'));
    await waitFor(() => expect(opened).toHaveBeenCalledWith(running));
    expect(within(pane()).getByText(t('note_pick'))).toBeTruthy();
  });

  it('with the setting, the note just composed opens in its window — its last words saved, the composer ended first', async () => {
    setNotesInWindow(true);
    await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    fireEvent.change(await screen.findByLabelText(t('note_title')), { target: { value: 'Bar rota' } });
    const box = await richBox('Note');
    typeRich(box, 'Doors at seven.');
    fireEvent.blur(box);
    const made = await screen.findByText('Bar rota', { selector: '[data-note-row] *' });
    typeRich(box, 'Doors at seven, back room.');
    fireEvent.click(made.closest('[data-note-row]')!.querySelector('a[href^="#note-"]')!);
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    expect(opened.mock.calls[0][0]).toMatchObject({ tenantId: GALA, id: expect.any(Number) });
    expect(paneHeld).toEqual([false]);
    expect(within(pane()).getByText(t('note_pick'))).toBeTruthy();
    const writes = (await entries(db)).map(entry => [entry.type, entry.args.body]);
    expect(writes.at(-1)).toEqual(['note.update', 'Doors at seven, back room.']);
  });

  it('with the setting turned on while a note is open, the row ⋯ Open lets the pane go before the window opens', async () => {
    const row = await notes();
    fireEvent.click(within(row).getByRole('link'));
    await within(pane()).findByTestId('notes-pane-more-toggle');
    setNotesInWindow(true);
    fireEvent.click(row.querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText(t('note_open')));
    await waitFor(() => expect(opened).toHaveBeenCalledWith(running));
    expect(paneHeld).toEqual([false]);
  });

  it('with the setting, the tray\'s "Open in app" opens the window too', async () => {
    setNotesInWindow(true);
    await notes();
    await waitFor(() => expect(heard.has('menu://note-open')).toBe(true));
    await act(async () => { heard.get('menu://note-open')!({ payload: { tenantId: GALA, noteId: 700, action: 'app' } }); });
    await waitFor(() => expect(opened).toHaveBeenCalledWith(running));
  });
});
