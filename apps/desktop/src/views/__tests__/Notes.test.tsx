import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import { adoptNoteWithin, forkNoteWithin } from '@piju/core/store/apply';
import { writeMark } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { appBar, localDb, ownEverything, TODAY } from './fixture';

// The page bar's actions (New note, ⋯) portal into the shell's app bar.
beforeEach(appBar);
import { Notes } from '../Notes';
import { readNote } from '../../screens/localProjection';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { findGroup } from './mineListDom';
import { richBox, richValue, typeRich } from '../../rich/__tests__/richTest';
import { t } from '../../../../../resources/js/lang/store.js';
import '../../../../../resources/js/lang/en.js';
import { follow } from '../../rich/links';
import { menuItem, pressItem } from '../../../../../packages/ui/__tests__/app/folderMenu';

// The native menu's ⌘1–6 (`menu://go`), heard here the way `DesktopWork` listens for it.
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => void>());
vi.mock('@tauri-apps/api/event', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/event')>(),
  listen: async (name: string, callback: (event: { payload: unknown }) => void) => { heard.set(name, callback); return () => heard.delete(name); },
}));
async function menuGo(key: string): Promise<void> {
  await waitFor(() => expect(heard.has('menu://go')).toBe(true));
  await act(async () => { heard.get('menu://go')!({ payload: key }); });
}

/** The one note a compose session minted — its tenant and local id. */
async function minted(db: Db, title: string): Promise<{ tenant_id: number; id: number }> {
  const [row] = await db.all<{ tenant_id: number; id: number }>('select tenant_id, id from notes where title = ?', [title]);
  return row;
}

/**
 * ⚠️ THE WAY IN IS THE RAIL, NOT A BOARD — `/notes` is a fixed row now
 * (`buildChrome.ts`), spanning every board the reader can see rather than one
 * board's own tab. `role: 'button'`, not `'link'`: the board's own view
 * switcher (`MineToolbar.tsx`) still draws its "Notes" tab as a link, and both
 * share the one word, so the role is what tells them apart.
 */
async function notes(prepare?: (db: Db) => Promise<unknown>): Promise<Db> {
  const db = await localDb();
  await prepare?.(db);
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  await screen.findByTestId('notes-surface');
  return db;
}

/** A shelf's own fold toggle — the heading is a button, `NoteGroup.tsx`'s own shape, not a `role="heading"`. */
function shelf(name: RegExp): HTMLElement {
  return screen.getByRole('button', { name });
}

/** Open the pane's Share menu and press the row called `label`. */
function pickShare(pane: HTMLElement, label: string): void {
  fireEvent.click(within(pane).getByRole('button', { name: t('note_share') }));
  fireEvent.click(within(pane).getByRole('menuitem', { name: label }));
}

describe('the spanning notes screen', () => {
  it('keeps the shared-only filter available offline from the last online read', async () => {
    const db = await localDb();
    await writeMark(db, 'desktop_note_shared_ids', JSON.stringify([700]));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.click(await screen.findByTestId('notes-toolbar-shared-only'));
    expect(screen.getByRole('link', { name: /Running order/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Committee, 2 Sep/ })).toBeNull();
  });

  it('shows the web share control after the online publication read', async () => {
    const db = await localDb();
    const sent: WireRequest[] = [];
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      sent.push(request);
      return {
        status: request.path === '/api/v1/notes/700/share' ? 200 : 404,
        headers: {}, body: request.method === 'POST' ? { success: true, share: null } : { canShare: true, share: null, shareLabels: {
          title: 'Share', hint: 'Share this note', security: 'Anyone with the link', share: 'Share', save: 'Save',
          address: 'Address', open: 'Open', copy: 'Copy', copied: 'Copied', pageTitle: 'Title',
          showAuthors: 'Show authors', showAuthorsHint: '', followLinks: 'Follow links', followLinksHint: '',
          passphrase: 'Passphrase', passphrasePlaceholder: '', passphraseClear: 'Clear', lockedOn: 'Locked', lockedOff: 'Unlocked',
          regenerate: 'Regenerate', regenerateConfirm: 'Regenerate?', revoke: 'Revoke', revokeConfirm: 'Revoke?', neverSeen: 'Never',
        } },
      };
    };
    render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    expect(await screen.findByRole('button', { name: 'Share' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: t('note_share_publicly') }));
    fireEvent.click(await screen.findByTestId('notes-pane-share-do'));
    await waitFor(() => expect(sent.some(request => request.method === 'POST' && request.path === '/api/v1/notes/700/share')).toBe(true));
    const write = sent.find(request => request.method === 'POST' && request.path === '/api/v1/notes/700/share');
    expect(write?.headers?.['X-Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(write?.headers?.['Idempotency-Key']).toBeUndefined();
  });

  it('/ puts the caret in the search unless typing, and a press outside the list header shuts the Filter panel', async () => {
    await notes();
    const search = screen.getByTestId('notes-toolbar-search');
    const title = document.createElement('input');
    document.body.append(title);
    title.focus();
    fireEvent.keyDown(title, { key: '/' });
    expect(document.activeElement).toBe(title);
    title.remove();
    fireEvent.keyDown(document.body, { key: '/', metaKey: true });
    expect(document.activeElement).not.toBe(search);
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(search);

    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.pointerDown(screen.getByTestId('notes-toolbar-filter-panel'));
    expect(screen.getByTestId('notes-toolbar-filter-panel')).toBeTruthy();
    fireEvent.pointerDown(screen.getByTestId('notes-pane'));
    await waitFor(() => expect(screen.queryByTestId('notes-toolbar-filter-panel')).toBeNull());
  });

  it('searches live as the reader types, no button to press', async () => {
    await notes();
    await screen.findByRole('link', { name: /Committee, 2 Sep/ });
    fireEvent.change(screen.getByTestId('notes-toolbar-search'), { target: { value: 'running' } });
    await waitFor(() => expect(screen.queryByRole('link', { name: /Committee, 2 Sep/ })).toBeNull());
    expect(screen.getByRole('link', { name: /Running order/ })).toBeTruthy();
  });

  it('imports chosen files through importNotes, says the server\'s sentence and opens the first note made', async () => {
    const db = await localDb();
    // The server makes the note on the board it was sent to; the sync that follows lands it here.
    const importNotes = vi.fn(async (spaceId: number) => {
      const [board] = await db.all<{ tenant_id: number }>('select tenant_id from spaces where id = ?', [spaceId]);
      await db.run(`insert into notes (tenant_id, id, space_id, folder_id, title, body, rank, pinned_at, updated_at)
        values (?, 900, ?, null, 'Imported rota', 'Doors at seven.', 'a', null, ?)`, [board.tenant_id, spaceId, TODAY]);
      return { status: 200, body: { success: true, made: [{ id: 900, title: 'Imported rota' }], said: 'One note imported' } };
    });
    render(<DesktopWork db={db} today={TODAY} online transport={async () => ({ status: 404, headers: {}, body: null })} attachments={{ importNotes } as never} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    // Import lives in the page bar's New note menu.
    fireEvent.click(await screen.findByTestId('notes-new-toggle'));
    const input = await screen.findByTestId('notes-import-input') as HTMLInputElement;
    const file = new File(['# Running order'], 'rota.md');
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(importNotes).toHaveBeenCalledWith(expect.any(Number), [file]));
    expect(await screen.findByText('One note imported')).toBeTruthy();
    expect(await screen.findByDisplayValue('Imported rota')).toBeTruthy();
  });

  it('imports files dropped on the list, Import\'s extensions only, and leaves an open note\'s own drop alone', async () => {
    const db = await localDb();
    const importNotes = vi.fn(async () => ({ status: 200, body: { success: true, made: [], said: 'One note imported' } }));
    render(<DesktopWork db={db} today={TODAY} online transport={async () => ({ status: 404, headers: {}, body: null })} attachments={{ importNotes } as never} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    const row = await screen.findByRole('link', { name: /Running order/ });
    const md = new File(['# Rota'], 'rota.md');
    const png = new File(['x'], 'photo.png');
    const carrying = (files: File[]) => ({ dataTransfer: { types: ['Files'], files, dropEffect: 'none' } });

    fireEvent.dragEnter(row, carrying([md, png]));
    fireEvent.dragOver(row, carrying([md, png]));
    expect(await screen.findByText(t('desktop_note_drop_hint'))).toBeTruthy();
    expect(screen.getByTestId('notes-drop-ring')).toBeTruthy();
    fireEvent.drop(row, carrying([md, png]));
    await waitFor(() => expect(importNotes).toHaveBeenCalledWith(expect.any(Number), [md]));
    expect(screen.queryByTestId('notes-drop-hint')).toBeNull();

    fireEvent.drop(row, carrying([png]));
    expect(await screen.findByText(t('desktop_note_import_nothing'))).toBeTruthy();
    expect(importNotes).toHaveBeenCalledTimes(1);

    // An open note's pane keeps its own drop: nothing imported, no ring.
    fireEvent.click(row);
    const pane = await screen.findByTestId('notes-pane');
    fireEvent.dragOver(pane, carrying([md]));
    expect(screen.queryByTestId('notes-drop-ring')).toBeNull();
    fireEvent.drop(pane, carrying([md]));
    expect(importNotes).toHaveBeenCalledTimes(1);
  });

  it('mounts the web\'s own NotesView two-column layout, grouped by board shelf', async () => {
    await notes();
    expect(await screen.findByRole('link', { name: /Running order/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Committee, 2 Sep/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Ideas/ })).toBeTruthy();
    // The pinned strip, the unfiled bucket and the "Minutes" shelf, each its own heading.
    expect(shelf(/^Pinned/)).toBeTruthy();
    expect(shelf(/^Unfiled/)).toBeTruthy();
    // The board rides in the shelf heading — `where`, `NoteGroup`'s own field.
    expect(shelf(/Minutes.*Gala/)).toBeTruthy();
    // The pane starts on "pick a note".
    expect(screen.getByText('Pick a note to read it.')).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: /Committee, 2 Sep/ }));
    const pane = await screen.findByTestId('notes-pane');
    expect(await within(pane).findByText(/Agreed the budget/)).toBeTruthy();
    expect(within(pane).getByText(/Revisit the bar in October/)).toBeTruthy();
    // ⚠️ SIDE BY SIDE, NOT LIST-THEN-PANE — the list stays mounted with the
    // pane open, `NotesView`'s own two-column shape, unlike the old per-board
    // screen's list/editor pair.
    expect(screen.getByRole('link', { name: /Running order/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Ideas/ })).toBeTruthy();
  });

  it('renders every note, not ten a page', async () => {
    const db = await notes(async database => {
      for (let i = 5; i <= 20; i++) {
        await database.run(
          `insert into notes (tenant_id, id, space_id, folder_id, title, body, rank, pinned_at, updated_at)
           values (?, ?, 10, null, ?, null, ?, null, ?)`,
          [GALA, i, `Extra ${i}`, `z${i}`, TODAY]
        );
      }
    });
    void db;
    // 16 new notes past the old 10-a-page cut all draw; counted so an empty screen cannot pass.
    expect(await screen.findByRole('link', { name: /Extra 20/ })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /^Extra \d+/ })).toHaveLength(16);
  });

  it('writes a note with no transport and holds it in the queue, from the title\'s own blur', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    fireEvent.blur(title);

    await waitFor(async () => {
      expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']);
    });
    const [made] = await db.all<{ id: number }>('select id from notes where title = ?', ['Bar rota']);
    expect(made.id).toBeLessThan(0);
    // In the list beside the composer, which stays open on it.
    fireEvent.click(await screen.findByTestId('notes-list-show')); // the title's focus folded the list (under 1200px)
    expect(await screen.findByRole('link', { name: /Bar rota/ })).toBeTruthy();
  });

  it('rewrites one, carrying both fields the editor shows, once the body box autosaves', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    fireEvent.change(await screen.findByLabelText(t('note_title')), { target: { value: 'Running order, final' } });
    const box = await richBox('Note');
    typeRich(box, 'Doors at half six.');
    fireEvent.blur(box);

    await waitFor(async () => {
      expect(await db.all('select title, body from notes where id = 700')).toEqual([
        { title: 'Running order, final', body: 'Doors at half six.' },
      ]);
    });
    const [queued] = await entries(db);
    expect(queued.type).toBe('note.update');
    // The body it was edited from rides along: a body somebody else moved forks (D3).
    expect(queued.args).toEqual({ note_id: 700, title: 'Running order, final', body: 'Doors at half six.', base: { body: 'Doors at seven.' } });
  });

  it('saves the title alone on its own blur, with no body change pending', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Running order, renamed' } });
    fireEvent.blur(title);

    await waitFor(async () => {
      expect(await db.all('select title from notes where id = 700')).toEqual([{ title: 'Running order, renamed' }]);
    });
  });

  it('creates exactly once from a pause, then updates the same new note on every save after — never a second create', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    fireEvent.blur(title);

    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
    const [made] = await db.all<{ id: number }>('select id from notes where title = ?', ['Bar rota']);

    // Open the new note from the list to keep editing it.
    fireEvent.click(await screen.findByTestId('notes-list-show')); // the title's focus folded the list (under 1200px)
    fireEvent.click(await screen.findByRole('link', { name: /Bar rota/ }));
    const box = await richBox('Note');
    typeRich(box, 'Doors at half six.');
    fireEvent.blur(box);

    await waitFor(async () => {
      const rows = await entries(db);
      expect(rows.map(row => row.type)).toEqual(['note.create', 'note.update']);
      expect(rows[1].args).toMatchObject({ note_id: made.id });
    });
  });

  it('keeps the SAME compose box mounted through its own first autosave — no jump into a freshly mounted edit pane mid-keystroke', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    const box = await richBox('Note');
    typeRich(box, 'Doors at seven.');
    fireEvent.blur(box);

    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
    const [made] = await db.all<{ id: number }>('select id from notes where title = ?', ['Bar rota']);

    // ⚠️ STILL THE COMPOSER, NOT A FRESH "edit" PANE — no navigation, no
    // click on a list row: the box a reader who never stopped typing would
    // still be looking at, the identical DOM node — no remount happened.
    expect(await richBox('Note')).toBe(box);
    box.focus();
    expect(document.activeElement).toBe(box);
    typeRich(box, 'Doors at seven, back room.');
    fireEvent.blur(box);

    await waitFor(async () => {
      const rows = await entries(db);
      expect(rows.map(row => row.type)).toEqual(['note.create', 'note.update']);
      expect(rows[1].args).toMatchObject({ note_id: made.id });
    });
    expect(richValue(box)).toContain('back room');
  });

  it('a second pause before the first note.create resolves waits for it and saves into it — one note, nothing dropped (M3)', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    const box = await richBox('Note');
    // ⚠️ NO `await` BETWEEN THE TWO BLURS — the second lands while the first
    // `note.create` (SQLite, always at least one microtask away) is in flight.
    typeRich(box, 'First pass.');
    fireEvent.blur(box);
    typeRich(box, 'First pass, and more.');
    fireEvent.blur(box);

    await waitFor(async () => {
      expect(await db.all('select title, body from notes where title = ?', ['Bar rota'])).toEqual([{ title: 'Bar rota', body: 'First pass, and more.' }]);
    });
    expect((await entries(db)).filter(entry => entry.type === 'note.create')).toHaveLength(1);
  });

  it('keeps saving into the composed note once its create syncs and it takes the server id (H2)', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    fireEvent.blur(title);
    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
    const made = await minted(db, 'Bar rota');

    // The sync: the create settles and the row becomes 1000.
    await act(async () => { await adoptNoteWithin(db, made.tenant_id, made.id, 1000); });
    fireEvent.change(title, { target: { value: 'Bar rota, final' } });
    fireEvent.blur(title);

    await waitFor(async () => expect(await db.all('select id, title from notes where id = 1000')).toEqual([{ id: 1000, title: 'Bar rota, final' }]));
    expect((await entries(db)).at(-1)!.args).toMatchObject({ note_id: 1000, title: 'Bar rota, final' });
  });

  it('saves a body-first note untitled, and writes the word back into the heading (H3)', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    const title = await screen.findByLabelText<HTMLInputElement>(t('note_title'));
    const box = await richBox('Note');
    // Out of the heading (it opens focused) and into the prose.
    box.focus();
    typeRich(box, 'Doors at seven.');
    fireEvent.blur(box);

    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
    expect((await entries(db))[0].args).toMatchObject({ title: t('note_untitled'), body: 'Doors at seven.' });
    await waitFor(() => expect(title.value).toBe(t('note_untitled')));
  });

  it('a heading cleared in the edit pane saves as untitled, written back once the caret leaves (H3)', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const title = await screen.findByLabelText<HTMLInputElement>(t('note_title'));
    title.focus();
    fireEvent.change(title, { target: { value: '' } });
    fireEvent.keyDown(title, { key: 'Enter' });

    await waitFor(async () => expect(await db.all('select title from notes where id = 700')).toEqual([{ title: t('note_untitled') }]));
    // Not under the caret…
    expect(title.value).toBe('');
    // …but the moment it leaves.
    title.blur();
    fireEvent.blur(title);
    expect(title.value).toBe(t('note_untitled'));
  });

  it('keeps the SAME editor mounted and focused through its own autosave and a sync — no "Loading" swap under the caret (H4)', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const box = await richBox('Note');
    const title = await screen.findByLabelText(t('note_title'));
    box.focus();
    typeRich(box, 'Doors at half six.');
    fireEvent.blur(box);
    await waitFor(async () => expect(await db.all('select body from notes where id = 700')).toEqual([{ body: 'Doors at half six.' }]));
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(await richBox('Note')).toBe(box);
    expect(screen.getByLabelText(t('note_title'))).toBe(title);
    expect(document.activeElement).toBe(box);
    typeRich(box, 'Doors at half six, bar at seven.');

    // A sync's revision bump re-reads the same note.
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(await richBox('Note')).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(richValue(box)).toBe('Doors at half six, bar at seven.');
  });

  it('a heading being typed when ⌘4 or ⌘1 leaves the note saves into THAT note — never a new one (H5)', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const title = await screen.findByLabelText(t('note_title'));
    title.focus();
    fireEvent.change(title, { target: { value: 'Running order, v2' } });
    // ⌘4 — Notes again: the pane flips to "pick" under the focused heading.
    await menuGo('notes');
    await waitFor(async () => expect(await db.all('select title from notes where id = 700')).toEqual([{ title: 'Running order, v2' }]));

    fireEvent.click(await screen.findByRole('link', { name: /Running order, v2/ }));
    const again = await screen.findByLabelText(t('note_title'));
    again.focus();
    fireEvent.change(again, { target: { value: 'Running order, v3' } });
    // ⌘1 — Home: the whole screen goes.
    await menuGo('home');
    await waitFor(async () => expect(await db.all('select title from notes where id = 700')).toEqual([{ title: 'Running order, v3' }]));
    expect((await entries(db)).map(entry => entry.type)).not.toContain('note.create');
  });

  it('"New note" while composing starts a clean one — the last note\'s text never seeds, or duplicates into, the next (M1)', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    const first = await screen.findByLabelText<HTMLInputElement>(t('note_title'));
    fireEvent.change(first, { target: { value: 'Bar rota' } });
    fireEvent.blur(first);
    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));

    fireEvent.click(screen.getByTestId('notes-new'));
    const second = await screen.findByLabelText<HTMLInputElement>(t('note_title'));
    expect(second.value).toBe('');
    fireEvent.change(second, { target: { value: 'Cloakroom' } });
    fireEvent.blur(second);

    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create', 'note.create']));
    expect(await db.all("select title from notes where title in ('Bar rota', 'Cloakroom') order by title")).toEqual([{ title: 'Bar rota' }, { title: 'Cloakroom' }]);
  });

  it('a shelf picked after the composer\'s note exists files that note AND shows the pick (L3)', async () => {
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    fireEvent.click(await screen.findByTestId('notes-pane-boards-control'));
    fireEvent.click(await screen.findByTestId('notes-pane-boards-panel-row-10'));
    const title = screen.getByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    fireEvent.blur(title);
    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));

    const shelf = document.querySelector<HTMLSelectElement>('select[data-note-folder]')!;
    fireEvent.change(shelf, { target: { value: '800' } });
    await waitFor(async () => expect(await db.all('select folder_id from notes where title = ?', ['Bar rota'])).toEqual([{ folder_id: 800 }]));
    expect(document.querySelector<HTMLSelectElement>('select[data-note-folder]')!.value).toBe('800');
  });

  it('a refused heading save is tried again on the next blur (M2)', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const title = await screen.findByLabelText(t('note_title'));
    const run = db.run.bind(db);
    let refuse = true;
    db.run = (async (sql: string, args?: unknown[]) => {
      if (refuse && sql.includes('insert into queue')) { refuse = false; throw new Error('disk full'); }
      return run(sql, args as never);
    }) as typeof db.run;
    fireEvent.change(title, { target: { value: 'Running order, renamed' } });
    fireEvent.blur(title);
    await waitFor(() => expect(refuse).toBe(false));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(await entries(db)).toEqual([]);

    fireEvent.blur(title);
    await waitFor(async () => expect(await db.all('select title from notes where id = 700')).toEqual([{ title: 'Running order, renamed' }]));
  });

  it('saves the heading on a pause in typing and on Enter, not only on blur (M5)', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.input(title, { target: { value: 'Running order, paused' } });
    await waitFor(async () => expect(await db.all('select title from notes where id = 700')).toEqual([{ title: 'Running order, paused' }]), { timeout: 4000 });

    fireEvent.change(title, { target: { value: 'Running order, entered' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    await waitFor(async () => expect(await db.all('select title from notes where id = 700')).toEqual([{ title: 'Running order, entered' }]), { timeout: 500 });
  });

  it('never offers "Open as post-it" for the note the composer made, once it has its server id (M4)', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByTestId('notes-new'));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    fireEvent.blur(title);
    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
    const made = await minted(db, 'Bar rota');
    await act(async () => { await adoptNoteWithin(db, made.tenant_id, made.id, 1000); });
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    const menuOf = async (id: number) => {
      fireEvent.click(await waitFor(() => document.querySelector<HTMLElement>(`[data-note-row="${id}"] [data-note-menu-open]`)!));
      const panel = await screen.findByTestId('note-menu');
      const names = [...panel.querySelectorAll('[role^="menuitem"]')].map(item => item.getAttribute('aria-label'));
      fireEvent.pointerDown(document.body);
      await waitFor(() => expect(screen.queryByTestId('note-menu')).toBeNull());
      return names;
    };

    // Any other note offers it — the gate is real — but not the one being composed.
    expect(await menuOf(700)).toContain(t('note_postit'));
    expect(screen.getByLabelText(t('note_title'))).toBe(title);
    expect(await menuOf(1000)).not.toContain(t('note_postit'));
  });

  it('draws no Save or Add button in the notes pane — pure autosave, matching the web', async () => {
    await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const pane = await screen.findByTestId('notes-pane');
    await within(pane).findByLabelText(t('note_title'));
    expect(within(pane).queryByRole('button', { name: t('habits_note_save') })).toBeNull();
    expect(within(pane).queryByRole('button', { name: workLabels().addNote })).toBeNull();

    fireEvent.click(screen.getByTestId('notes-new'));
    const composePane = await screen.findByTestId('notes-pane');
    await within(composePane).findByLabelText(t('note_title'));
    expect(within(composePane).queryByRole('button', { name: t('habits_note_save') })).toBeNull();
    expect(within(composePane).queryByRole('button', { name: workLabels().addNote })).toBeNull();
  });

  it('pins and unpins from the pane\'s own tool row, queuing note.pin as an absolute value', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Ideas/ }));
    await screen.findByLabelText(t('note_title'));
    fireEvent.click(screen.getByRole('button', { name: t('note_pin') }));
    await waitFor(async () => expect(await entries(db)).toEqual([
      expect.objectContaining({ type: 'note.pin', args: { note_id: 702, pinned: true } }),
    ]));
    fireEvent.click(await screen.findByRole('button', { name: t('note_unpin') }));
    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.pin', 'note.pin']));
  });

  it('takes a later remote body once the body box has autosaved what it says', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const box = await richBox('Note');
    typeRich(box, 'Doors at half six.');
    fireEvent.blur(box);
    await waitFor(async () => expect(await db.all('select body from notes where id = 700')).toEqual([{ body: 'Doors at half six.' }]));

    await db.run('update notes set body = ? where id = 700', ['Doors at seven, says the venue.']);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    await waitFor(() => expect(richValue(box)).toBe('Doors at seven, says the venue.'));
  });

  /**
   * ⚠️ THE SYNC THAT SAVED THE NOTE IS THE ONE THAT BREAKS THE ROUTE.
   * `adoptNoteWithin` renames `-seq` to the id the server minted, and nothing
   * on this table can follow it — `notes` has no `client_token` column, which
   * is how a TASK route survives the same event. Without the fallback the
   * reader is dropped onto the "not here any more" panel by the very event
   * they were waiting for, mid-edit.
   */
  it('lands back on the pick pane when the note it is showing is adopted away', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    await screen.findByTestId('notes-surface');
    fireEvent.click(screen.getByTestId('notes-new'));
    const title = await screen.findByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Bar rota' } });
    fireEvent.blur(title);
    fireEvent.click(await screen.findByTestId('notes-list-show')); // the title's focus folded the list (under 1200px)
    fireEvent.click(await screen.findByRole('link', { name: /Bar rota/ }));
    expect(await screen.findByLabelText(t('note_title'))).toBeTruthy();

    await db.run('update notes set id = 1000 where id < 0');
    // The host bumps `revision` after every sync; this is that sync.
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    expect(await screen.findByRole('link', { name: /Bar rota/ })).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText(t('note_title'))).toBeNull());
  });

  it('follows a fork of the open note: the save target moves to the copy, the copy opens, and it says so (D3)', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const box = await richBox('Note');
    // One save goes out (based on "Doors at seven.") and is answered as a fork…
    typeRich(box, 'Doors at half six.');
    fireEvent.blur(box);
    await waitFor(async () => expect((await entries(db)).map(entry => entry.args.base)).toEqual([{ body: 'Doors at seven.' }]));
    await waitFor(async () => expect(richValue(await richBox('Note'))).toBe('Doors at half six.'));
    await db.run('delete from queue');
    // …while more is typed, never committed: only the leaving box's unmount save carries it.
    const live = await richBox('Note');
    typeRich(live, 'Doors at half six, sharp.');
    const [{ tenant_id: tenant }] = await db.all<{ tenant_id: number }>('select tenant_id from notes where id = 700');

    await act(async () => {
      await forkNoteWithin(db, tenant, 700, { note_id: 900, title: 'Running order (your version)', folder_id: null }, 'Doors at half six.', { title: 'Running order', body: 'Doors at eight.' });
    });
    // The sync that settled it bumps the revision.
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    expect(await screen.findByText(t('desktop_note_forked'))).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText(t('note_title')) as HTMLInputElement).value).toBe('Running order (your version)'));
    await waitFor(async () => {
      const saves = (await entries(db)).filter(entry => entry.type === 'note.update');
      expect(saves.map(entry => entry.args.note_id)).toEqual([900]);
      // The body alone: the heading the pane still showed was the original's, and the copy keeps its own name.
      expect(saves[0].args).toEqual({ note_id: 900, body: 'Doors at half six, sharp.', base: { body: 'Doors at half six.' } });
    });
    // Theirs stands untouched.
    expect(await db.all('select body from notes where id = 700')).toEqual([{ body: 'Doors at eight.' }]);
  });

  it('finds a word without its accent, anywhere in the body, and centres the row on it (D6)', async () => {
    await notes(db => db.run('update notes set body = ? where id = 700', [`${'Filler words. '.repeat(400)}Then the café opens.`]));
    fireEvent.change(screen.getByPlaceholderText(t('notes_search')), { target: { value: 'cafe' } });

    const row = await screen.findByRole('link', { name: /Running order/ });
    expect(row.textContent).toContain('café opens');

    // The query folds too.
    fireEvent.change(screen.getByPlaceholderText(t('notes_search')), { target: { value: 'CAFÈ' } });
    await waitFor(() => expect(screen.getByRole('link', { name: /Running order/ }).textContent).toContain('café opens'));
  });

  it('bins one behind the shared confirmation, and clears the pane', async () => {
    const db = await notes();
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    fireEvent.click(await screen.findByTestId('notes-pane-more-toggle'));
    fireEvent.click(screen.getByTestId('notes-pane-delete'));
    fireEvent.click(await screen.findByRole('button', { name: workLabels().confirmDelete }));

    expect(await screen.findByRole('link', { name: /Ideas/ })).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText(t('note_title'))).toBeNull());
    expect(await screen.findByText(t('note_pick'))).toBeTruthy();
    await waitFor(async () => {
      expect(await db.all('select id from notes where id = 700')).toEqual([]);
    });
  });

  it('lists notes from two workspaces with board labels, and the lens narrows to one', async () => {
    await notes(async database => {
      await database.run(
        `insert into notes (tenant_id, id, space_id, folder_id, title, body, rank, pinned_at, updated_at)
         values (?, 900, 20, null, 'Studio notes', 'Call sheet.', 'a', null, ?)`,
        [STUDIO, TODAY]
      );
    });
    expect(await screen.findByRole('link', { name: /Running order/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Studio notes/ })).toBeTruthy();

    // The rail's lens (`chrome/Rail.tsx`) — narrows Home, My tasks, Spaces
    // and now this screen (`buildChrome.ts`'s own `lensFor`) to one workspace.
    fireEvent.click(document.querySelector<HTMLElement>('[data-rail-lens-btn]')!);
    fireEvent.click(within(document.querySelector<HTMLElement>('.app-rail-lens-menu')!).getByRole('link', { name: 'Gala' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: /Studio notes/ })).toBeNull());
    expect(screen.getByRole('link', { name: /Running order/ })).toBeTruthy();
  });

  it('Download hands the stored note to saveNote, offline; Print prints the window (D7)', async () => {
    const db = await localDb();
    const saveNote = vi.fn().mockResolvedValue(true);
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<DesktopWork db={db} today={TODAY} online={false} attachments={{ saveNote } as never} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    const row = (await screen.findByText(/Running order/)).closest('[data-note-row]') as HTMLElement;
    fireEvent.click(within(row).getByRole('link'));
    const pane = await screen.findByTestId('notes-pane');

    await within(pane).findByRole('button', { name: t('note_share') });
    pickShare(pane, t('note_download_md'));
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith(GALA, expect.objectContaining({ title: 'Running order', body: expect.stringContaining('Doors at seven.') }),
      expect.objectContaining({ unknown: expect.any(String) }), false, 'md'));
    // RTF, Word and OpenDocument only the server writes: no row offline.
    fireEvent.click(within(pane).getByRole('button', { name: t('note_share') }));
    for (const key of ['note_download_rtf', 'note_download_docx', 'note_download_odt']) expect(within(pane).queryByRole('menuitem', { name: t(key) })).toBeNull();
    fireEvent.click(within(pane).getByRole('menuitem', { name: t('note_print') }));
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('Download saves the box first, and asks the API only once no edit of the note is queued (G3)', async () => {
    const db = await localDb();
    const saveNote = vi.fn().mockResolvedValue(true);
    render(<DesktopWork db={db} today={TODAY} online transport={async () => ({ status: 404, headers: {}, body: null })} attachments={{ saveNote } as never} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const pane = await screen.findByTestId('notes-pane');
    typeRich(await richBox('Note'), 'Doors at half six.');

    await within(pane).findByRole('button', { name: t('note_share') });
    pickShare(pane, t('note_download_md'));
    await waitFor(() => expect(saveNote).toHaveBeenCalledTimes(1));
    // Unsaved text is saved first and exported as typed; the queued save keeps the server copy out of it.
    expect((await entries(db)).map(entry => [entry.type, entry.args.body])).toEqual([['note.update', 'Doors at half six.']]);
    expect(saveNote).toHaveBeenLastCalledWith(GALA, expect.objectContaining({ body: 'Doors at half six.' }), expect.anything(), false, 'md');

    await db.run('delete from queue');
    pickShare(pane, t('note_download_md'));
    await waitFor(() => expect(saveNote).toHaveBeenCalledTimes(2));
    expect(saveNote).toHaveBeenLastCalledWith(GALA, expect.objectContaining({ body: 'Doors at half six.' }), expect.anything(), true, 'md');
    expect(await entries(db)).toEqual([]);

    // Download as RTF: online, the same save-first path, asking for RTF.
    pickShare(pane, t('note_download_rtf'));
    await waitFor(() => expect(saveNote).toHaveBeenCalledTimes(3));
    expect(saveNote).toHaveBeenLastCalledWith(GALA, expect.objectContaining({ body: 'Doors at half six.' }), expect.anything(), true, 'rtf');
    // Word and OpenDocument take the same path.
    pickShare(pane, t('note_download_docx'));
    await waitFor(() => expect(saveNote).toHaveBeenCalledTimes(4));
    expect(saveNote).toHaveBeenLastCalledWith(GALA, expect.objectContaining({ body: 'Doors at half six.' }), expect.anything(), true, 'docx');
    pickShare(pane, t('note_download_odt'));
    await waitFor(() => expect(saveNote).toHaveBeenCalledTimes(5));
    expect(saveNote).toHaveBeenLastCalledWith(GALA, expect.objectContaining({ body: 'Doors at half six.' }), expect.anything(), true, 'odt');
  });

  it('Download as RTF with unsaved typing waits for the sync to push the edit, then asks the server', async () => {
    const db = await localDb();
    const saveNote = vi.fn().mockResolvedValue(true);
    // The coordinator's push, as App wires `onCommitted`: the queue drains a moment later, never by the test.
    const onCommitted = vi.fn(() => { setTimeout(() => { db.run('delete from queue').catch(() => undefined); }, 300); });
    render(<DesktopWork db={db} today={TODAY} online onCommitted={onCommitted} transport={async () => ({ status: 404, headers: {}, body: null })} attachments={{ saveNote } as never} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const pane = await screen.findByTestId('notes-pane');
    typeRich(await richBox('Note'), 'Doors at half six.');

    await within(pane).findByRole('button', { name: t('note_share') });
    pickShare(pane, t('note_download_rtf'));
    await waitFor(() => expect(saveNote).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(saveNote).toHaveBeenLastCalledWith(GALA, expect.objectContaining({ body: 'Doors at half six.' }), expect.anything(), true, 'rtf');
    expect(screen.queryByText(t('save_failed'))).toBeNull();
    expect(screen.queryByText(t('note_download_pending'))).toBeNull();
  });

  it('leaves RTF out of the Share menu once the edit box holds an attached image', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online transport={async () => ({ status: 404, headers: {}, body: null })} attachments={{ saveNote: vi.fn() } as never} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
    const pane = await screen.findByTestId('notes-pane');
    const share = await within(pane).findByRole('button', { name: t('note_share') });

    fireEvent.click(share);
    expect(within(pane).getByRole('menuitem', { name: t('note_download_rtf') })).toBeTruthy();
    fireEvent.click(share);

    const box = await richBox('Note');
    typeRich(box, '<img src="/attachments/5/preview" alt="pic">');
    fireEvent.click(share);
    expect(within(pane).getByRole('menuitem', { name: t('note_download_docx') })).toBeTruthy();
    expect(within(pane).queryByRole('menuitem', { name: t('note_download_rtf') })).toBeNull();
  });

  it('a box remounted before the projection catches up seeds from its own last save, and bases the next on it (G2)', async () => {
    const db = await localDb();
    await ownEverything(db);
    const scope = { tenantId: GALA, spaceId: 10 };
    const stale = (await readNote(db, GALA, 10, 700))!;
    const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
    const sent: { edits: { body?: string }; from?: { body: string } }[] = [];
    const onCommand = vi.fn(async (command: object) => { sent.push(command as typeof sent[number]); return true; });
    const prose = { people: [], wiki: new Map(), links: async () => [] };
    const draw = (on: typeof prose | null, selected = stale) => <Notes alone data={data} folders={folders} selectedId={700} selected={selected}
      labels={workLabels()} prose={on as never} onCommand={onCommand} onSelect={() => {}} />;
    const view = render(draw(prose));

    typeRich(await richBox('Note'), 'Doors at half six.');
    fireEvent.blur(await richBox('Note'));
    await waitFor(() => expect(sent.map(one => [one.edits.body, one.from?.body])).toEqual([['Doors at half six.', 'Doors at seven.']]));

    // The box goes and comes back while `selected` still says the old body (M1 queued, or landed and not yet re-read).
    view.rerender(draw(null));
    view.rerender(draw(prose));
    await waitFor(async () => expect(richValue(await richBox('Note'))).toBe('Doors at half six.'));
    typeRich(await richBox('Note'), 'Doors at half six, sharp.');
    fireEvent.blur(await richBox('Note'));
    // Based on the writer's own save: no fold over M1, no fork against it.
    await waitFor(() => expect(sent.map(one => one.from?.body)).toEqual(['Doors at seven.', 'Doors at half six.']));

    // Once the projection moves off the old body, it is the truth again — somebody else's text reaches a remount.
    view.rerender(draw(prose, { ...stale, body: 'Doors at eight.' }));
    view.rerender(draw(null, { ...stale, body: 'Doors at eight.' }));
    view.rerender(draw(prose, { ...stale, body: 'Doors at eight.' }));
    await waitFor(async () => expect(richValue(await richBox('Note'))).toBe('Doors at eight.'));
  });

  it('a read-only board\'s row offers only post-it, and its pane is read-only', async () => {
    await notes(async database => {
      await database.run("insert into space_roles (tenant_id, space_id, role) select tenant_id, id, 'owner' from spaces");
      await database.run("update space_roles set role = 'viewer' where tenant_id = ? and space_id = 10", [GALA]);
    });
    const row = await screen.findByText(/Running order/);
    const listRow = row.closest('[data-note-row]') as HTMLElement;
    expect(listRow.dataset.noteOffers).toBe('postit');

    fireEvent.click(within(listRow).getByRole('link'));
    const pane = await screen.findByTestId('notes-pane');
    expect(await within(pane).findByText(/Doors at seven\./)).toBeTruthy();
    expect(screen.queryByLabelText(t('note_title'))).toBeNull();
    expect(within(pane).queryByRole('button', { name: t('note_pin') })).toBeNull();
    // Delete lives in the ⋯ menu; a read-only note's ⋯ offers only its link.
    fireEvent.click(within(pane).getByTestId('notes-pane-more-toggle'));
    expect(within(pane).getByTestId('notes-pane-copy-link')).toBeTruthy();
    expect(within(pane).queryByTestId('notes-pane-delete')).toBeNull();
    expect(within(pane).getByText(t('note_read_only'))).toBeTruthy();
  });

  it('composes with a board picker when more than one board is editable, queuing note.create on the chosen board', async () => {
    // Gala already has a second, unarchived board — `world.ts`'s own
    // "Programme" (12) — so the composer has a real choice with no fixture of
    // this file's own to add.
    const db = await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    // Scoped to the compose picker's own chip — the rail pins "Programme" too.
    fireEvent.click(await screen.findByTestId('notes-pane-boards-control'));
    fireEvent.click(await screen.findByTestId('notes-pane-boards-panel-row-12'));
    const title = screen.getByLabelText(t('note_title'));
    fireEvent.change(title, { target: { value: 'Running sheet' } });
    fireEvent.blur(title);

    await waitFor(async () => {
      const [queued] = await entries(db);
      expect(queued.type).toBe('note.create');
      expect(queued.args).toMatchObject({ space_id: 12, title: 'Running sheet' });
    });
  });

  it('routes a [[link]] followed while composing — no note open yet — through the compose board\'s own tenant (item 18)', async () => {
    await notes();
    fireEvent.click(screen.getByTestId('notes-new'));
    // Scoped to the compose picker's own chip — the rail pins "Programme" too.
    fireEvent.click(await screen.findByTestId('notes-pane-boards-control'));
    fireEvent.click(await screen.findByTestId('notes-pane-boards-panel-row-12'));
    // ⚠️ NEITHER `selectedNote` NOR `panelRef` CAN ANSWER HERE — no note is
    // open and no task panel either, which is exactly the gap `follow()`
    // used to fall silent on; `DesktopWork`'s own `routeInApp` handler now
    // falls back to `draft.composeBoardKey`.
    follow('/notes/700/open');
    // ⚠️ THE VALUE, NOT JUST THE LABEL — the compose form draws its own
    // (empty) title box under the same label, so a bare `findByLabelText`
    // would pass whether or not `follow()` actually routed anywhere.
    await waitFor(() => expect((screen.getByLabelText(t('note_title')) as HTMLInputElement).value).toBe('Running order'));
  });

  it('draws nested shelves indented, folds a subtree, makes a subfolder and asks before a move under a shared one (D4)', async () => {
    const db = await localDb();
    await db.run(`insert into note_folders (tenant_id, id, space_id, parent_id, name, rank, published) values
      (${GALA}, 801, 10, 800, 'Sub', 'b', 0), (${GALA}, 802, 10, 801, 'Deep', 'c', 0), (${GALA}, 803, 10, null, 'Public', 'd', 1), (${GALA}, 804, 10, 803, 'Inside', 'e', 1)`);
    const sent: WireRequest[] = [];
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      sent.push(request);
      return request.method === 'POST' ? { status: 200, headers: {}, body: { success: true } } : { status: 404, headers: {}, body: null };
    };
    render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    await screen.findByTestId('notes-surface');

    // Depth-first, indented by level; the deepest shelf is a drop zone like any other.
    const deep = await screen.findByTestId('notes-group-folder-802-toggle');
    expect(deep.parentElement?.style.paddingLeft).toBe('40px');
    expect(screen.getByTestId('notes-group-folder-802-body').getAttribute('data-zone-folder')).toBe('802');
    expect(menuItem('notes-group-folder-802-subfolder')).toBeNull();
    // Public through its parent: said, not left looking private.
    expect(screen.getByTestId('notes-group-folder-804-shared-via').textContent).toContain('Shared via parent');
    expect(screen.queryByTestId('notes-group-folder-803-shared-via')).toBeNull();

    // Folding the top shelf hides its whole subtree.
    fireEvent.click(screen.getByTestId('notes-group-folder-800-toggle'));
    await waitFor(() => expect(screen.queryByTestId('notes-group-folder-802')).toBeNull());
    expect(screen.queryByTestId('notes-group-folder-801')).toBeNull();
    fireEvent.click(screen.getByTestId('notes-group-folder-800-toggle'));
    await screen.findByTestId('notes-group-folder-802');

    pressItem('notes-group-folder-801-subfolder');
    fireEvent.change(screen.getByTestId('notes-group-folder-801-subfolder-input'), { target: { value: 'Receipts' } });
    fireEvent.click(screen.getByTestId('notes-group-folder-801-subfolder-save'));
    await waitFor(() => expect(sent.some(one => one.path === '/api/v1/spaces/10/notes/folders')).toBe(true));
    expect(sent.find(one => one.path === '/api/v1/spaces/10/notes/folders')?.body).toEqual({ name: 'Receipts', parent_id: 801 });

    // Sub has a child: under Public (top level) it fits, and Public is shared — so it asks first.
    pressItem('notes-group-folder-801-move');
    expect(screen.queryByTestId('notes-group-folder-801-move-802')).toBeNull();
    fireEvent.click(screen.getByTestId('notes-group-folder-801-move-803'));
    expect(await screen.findByText('That folder is shared. Moving this folder there makes everything in it public. Continue?')).toBeTruthy();
    expect(sent.some(one => one.path === '/api/v1/notes/folders/801/update')).toBe(false);
    fireEvent.click(screen.getByTestId('desktop-delete-confirm-confirm'));
    await waitFor(() => expect(sent.find(one => one.path === '/api/v1/notes/folders/801/update')?.body).toEqual({ parent_id: 803 }));
  });

  it('draws no Notes tab on My tasks — the Notes page is the rail\'s', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().mine }));
    await findGroup('No section');
    expect(screen.queryByTestId('view-switch-notes')).toBeNull();
    expect(screen.getByTestId('view-switch-files')).toBeTruthy();
  });
});

it('keeps a space mast and actions while switching Notes, Files and task views', async () => {
  const db = await localDb();
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
  fireEvent.click(await screen.findByTestId('view-switch-notes'));
  expect(await screen.findByTestId('notes-surface')).toBeTruthy();
  const mast = await screen.findByTestId('mast-name');
  expect(mast.textContent).toContain('Gala');
  expect(screen.getByRole('button', { name: 'Add task' })).toBeTruthy();
  const tabs = screen.getByTestId('view-switch');
  expect([...tabs.querySelectorAll('[data-testid^="view-switch-"]:not([data-testid*="modes"])')].map(node => node.textContent?.trim())).toEqual(['Board', 'List', 'Month', 'Timeline', 'Notes', 'Files', 'Activity']);
  fireEvent.click(screen.getByTestId('view-switch-files'));
  await waitFor(() => expect(screen.getByTestId('view-switch-files').className).toContain('active'));
  expect(screen.getByTestId('mast-name').textContent).toContain('Gala');
  fireEvent.click(screen.getByTestId('view-switch-notes'));
  expect(await screen.findByTestId('notes-surface')).toBeTruthy();
  fireEvent.click(screen.getByTestId('view-switch-list'));
  expect(await screen.findByTestId('mine-toolbar')).toBeTruthy();
  // The Calendar tab's dropdown off the calendar lands on the mode picked.
  fireEvent.click(screen.getByTestId('mine-calendar-modes-trigger'));
  fireEvent.click(screen.getByTestId('view-switch-calendar-modes-mode-link-week'));
  await waitFor(() => expect(screen.getByTestId('mine-calendar-modes-trigger').textContent).toBe('Week'));
  // Back on the list the tab reads the last-used mode, and a plain press returns to it.
  fireEvent.click(screen.getByTestId('view-switch-list'));
  await waitFor(() => expect(screen.getByTestId('view-switch-calendar').textContent).toBe('Week'));
  expect(screen.getByTestId('view-switch-calendar').querySelector('i')?.className).toBe('fas fa-calendar-week');
  fireEvent.click(screen.getByTestId('view-switch-calendar'));
  await waitFor(() => expect(screen.getByTestId('mine-calendar-modes-trigger').textContent).toBe('Week'));
  expect(screen.queryByTestId('view-switch-calendar-modes')).toBeNull();
});
