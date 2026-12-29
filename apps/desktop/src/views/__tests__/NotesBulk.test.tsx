/**
 * The desktop Notes screen's bulk select — the phone's `NotesScreen` bulk bar
 * (Pin/Unpin, Move on one board, Delete asked first), driven through the real
 * screen offline, so every write lands in the queue.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import { STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { appBar, localDb, TODAY } from './fixture';

// The page bar's actions (New note, ⋯) portal into the shell's app bar.
beforeEach(appBar);
import '../../../../../resources/js/lang/en.js';
import { askConfirm } from '../../../../../resources/js/web/chrome/confirmStore';

vi.mock('../../../../../resources/js/web/chrome/confirmStore', async original => ({
  ...(await original<typeof import('../../../../../resources/js/web/chrome/confirmStore')>()), askConfirm: vi.fn(),
}));

beforeEach(() => vi.mocked(askConfirm).mockReset());

async function open(prepare?: (db: Db) => Promise<unknown>): Promise<Db> {
  const db = await localDb();
  await prepare?.(db);
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  await screen.findByRole('link', { name: /Ideas/ });
  return db;
}

const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0)); }); };
/** Bulk select enters from the page bar's ⋯ → Select notes. */
const selectMode = () => { fireEvent.click(screen.getByTestId('notes-more-toggle')); fireEvent.click(screen.getByTestId('notes-select')); };
const pick = (title: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Select: ${title}` }));
const types = async (db: Db) => (await entries(db)).map(entry => entry.type);
const disabled = (testId: string) => screen.getByTestId(testId).getAttribute('aria-disabled') === 'true';

describe('the notes screen\'s bulk select', () => {
  it('starts from the ⋯ menu\'s Select, ticks rows, pins every pick, and Esc leaves', async () => {
    const db = await open();
    selectMode();
    pick('Committee, 2 Sep');
    pick('Ideas');
    expect(screen.getByTestId('notes-bulk-bar-count').textContent).toBe('2 selected');

    fireEvent.click(screen.getByTestId('notes-bulk-bar-pin'));
    await waitFor(async () => expect(await types(db)).toEqual(['note.pin', 'note.pin']));
    expect((await entries(db)).map(entry => entry.args)).toEqual([
      expect.objectContaining({ note_id: 701, pinned: true }), expect.objectContaining({ note_id: 702, pinned: true }),
    ]);
    await waitFor(() => expect(screen.getAllByText('2 updated.').length).toBeGreaterThan(0));

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('notes-bulk-bar')).toBeNull());
    expect(screen.queryByRole('checkbox', { name: /^Select: / })).toBeNull();
  });

  it('starts from a row menu\'s Select, with that row ticked', async () => {
    await open();
    fireEvent.click(document.querySelector('[data-note-row="702"] [data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Select'));
    expect(await screen.findByTestId('notes-bulk-bar-count')).toHaveProperty('textContent', '1 selected');
    expect(screen.getByRole('checkbox', { name: 'Select: Ideas' }).getAttribute('aria-checked')).toBe('true');
  });

  it('moves only picks on one board, and asks before a published shelf — declined, nothing is sent', async () => {
    const db = await open(async database => {
      await database.run('update note_folders set published = 1 where id = 800');
      await database.run(`insert into notes (tenant_id, id, space_id, folder_id, title, body, rank, pinned_at, updated_at)
        values (?, 900, 20, null, 'Studio notes', 'Call sheet.', 'a', null, ?)`, [STUDIO, TODAY]);
    });
    selectMode();
    pick('Ideas');
    pick('Studio notes');
    expect(disabled('notes-bulk-bar-move')).toBe(true);
    pick('Studio notes');
    expect(disabled('notes-bulk-bar-move')).toBe(false);

    vi.mocked(askConfirm).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByTestId('notes-bulk-bar-move'));
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Minutes'));
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringMatching(/shared/) })));
    await flush();
    expect(await entries(db)).toEqual([]);

    vi.mocked(askConfirm).mockResolvedValueOnce(true);
    fireEvent.click(screen.getByTestId('notes-bulk-bar-move'));
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Minutes'));
    await waitFor(async () => expect((await entries(db)).map(entry => [entry.type, entry.args])).toEqual([
      ['note.update', expect.objectContaining({ note_id: 702, folder_id: 800 })],
    ]));
  });

  it('asks before deleting, then deletes every pick and says so', async () => {
    const db = await open();
    selectMode();
    pick('Committee, 2 Sep');
    pick('Ideas');

    vi.mocked(askConfirm).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByTestId('notes-bulk-bar-delete'));
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete the selected notes?' })));
    await flush();
    expect(await entries(db)).toEqual([]);

    vi.mocked(askConfirm).mockResolvedValueOnce(true);
    fireEvent.click(screen.getByTestId('notes-bulk-bar-delete'));
    await waitFor(async () => expect(await types(db)).toEqual(['note.delete', 'note.delete']));
    await waitFor(() => expect(screen.getAllByText('2 deleted.').length).toBeGreaterThan(0));
  });
  it('toggles the pick from the row body, and does not open the note', async () => {
    await open();
    selectMode();
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-note-row="702"]')!).getByText('Ideas'));
    expect(screen.getByRole('checkbox', { name: 'Select: Ideas' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('notes-pane-pick-title')).toBeTruthy();
  });

  it('gives a note the reader cannot edit no tick box', async () => {
    await open(db => db.run("insert into space_roles (tenant_id, space_id, role) select tenant_id, space_id, 'viewer' from notes where id = 702"));
    selectMode();
    expect(screen.queryByRole('checkbox', { name: 'Select: Ideas' })).toBeNull();
  });

  it('closes the open note when a bulk delete removes it', async () => {
    const db = await open();
    fireEvent.click(await screen.findByRole('link', { name: /Ideas/ }));
    await waitFor(() => expect(screen.queryByTestId('notes-pane-pick-title')).toBeNull());
    selectMode();
    pick('Ideas');
    vi.mocked(askConfirm).mockResolvedValueOnce(true);
    fireEvent.click(screen.getByTestId('notes-bulk-bar-delete'));
    await waitFor(async () => expect(await types(db)).toEqual(['note.delete']));
    await waitFor(() => expect(screen.queryByTestId('notes-pane-pick-title')).not.toBeNull());
  });
});
