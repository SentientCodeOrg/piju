/**
 * The daily note (D1, P3): `openJournal(day)` through the tray's `menu://journal`, Home's "Today's note" line and the
 * header's arrows. A day that has a note — on whichever workspace — opens it. A day with none opens a COMPOSER on the
 * default workspace's own board, titled for the day and seeded from its "Daily" template, and writes nothing until the
 * reader changes something; the first change makes one note with `journal_day` and no shelf. Never the post-it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { claim, entries, settle } from '@piju/core/store/queue';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../DesktopWork';
import { DEFAULT_LOOK } from '../../look';
import { richBox, richValue, typeRich } from '../../rich/__tests__/richTest';
import { flash } from '../../chrome/FlashHost';
import { appBar, localDb, MY_BOARD, ownEverything, TODAY } from '../../views/__tests__/fixture';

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

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));

afterEach(() => { cleanup(); handlers.clear(); vi.mocked(flash).mockClear(); });

const YESTERDAY = '2026-09-04';
const DAY_BEFORE = '2026-09-03';

async function drawn() {
  appBar();
  const db = await localDb();
  await ownEverything(db);
  render(<DesktopWork db={db} today={TODAY} look={DEFAULT_LOOK} onLook={() => undefined} online={false} />);
  await waitFor(() => expect(handlers.get('menu://journal')?.size).toBe(1));
  return db;
}

const tray = () => act(() => { handlers.get('menu://journal')?.forEach(callback => callback({ payload: null })); });

/** The day's composer is up: its title holds the day, its header is drawn, and the editor is the one that was asked for. */
async function composerFor(day: string) {
  expect(await screen.findByDisplayValue(day)).toBeTruthy();
  expect((await screen.findByTestId('notes-pane-journal-date')).textContent).toBeTruthy();
  return richBox('Note');
}

it('opens the day note a workspace already holds, whichever it is, and writes nothing', async () => {
  const db = await drawn();
  const [studio] = await db.all<{ id: number }>('select id from spaces where tenant_id = ? order by id', [STUDIO]);
  await db.run('insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (?, 900, ?, ?, ?, ?, ?)', [STUDIO, studio.id, TODAY, 'Mine already.', '', TODAY]);

  tray();

  expect(await screen.findByDisplayValue(TODAY)).toBeTruthy();
  expect(screen.getByTestId('notes-pane')).toBeTruthy();
  expect(await entries(db)).toEqual([]);
});

it('opens a composer for a day with no note — the title the day, the body the Daily template — and queues nothing', async () => {
  const db = await drawn();
  await db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (?, 3, ' daily ', 'Ignored', '## Plan', 1)", [GALA]);
  // Another workspace's template of the same name is not this one's.
  await db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (?, 1, 'Daily', 'Ignored', 'Studio words', 1)", [STUDIO]);

  tray();

  const box = await composerFor(TODAY);
  expect(richValue(box)).toBe('## Plan');
  // Looking, leaving the box and leaving the field are not changes.
  fireEvent.blur(box);
  fireEvent.blur(screen.getByDisplayValue(TODAY));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(await entries(db)).toEqual([]);
  expect(await db.all('select id from notes where journal_day = ?', [TODAY])).toEqual([]);
});

it('makes the note on the first change: one create on the default workspace\'s own board, with the day and no shelf', async () => {
  const db = await drawn();
  await db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (?, 3, 'Daily', 'Ignored', '## Plan', 1)", [GALA]);

  tray();
  const box = await composerFor(TODAY);
  typeRich(box, 'x');
  fireEvent.blur(box);

  await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
  const [queued] = await entries(db);
  expect(queued).toMatchObject({ type: 'note.create', tenantId: GALA });
  expect(queued.args).toMatchObject({ space_id: MY_BOARD, title: TODAY, body: 'x', journal_day: TODAY });
  expect(queued.args).not.toHaveProperty('folder_id');
  expect(await db.all('select tenant_id, space_id, title, journal_day from notes where journal_day = ?', [TODAY]))
    .toEqual([{ tenant_id: GALA, space_id: MY_BOARD, title: TODAY, journal_day: TODAY }]);

  // The note exists now: a second press opens it, and queues nothing more.
  tray();
  await waitFor(() => expect(screen.getByTestId('notes-pane')).toBeTruthy());
  expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']);
});

it('opens an empty composer when the workspace has no Daily template', async () => {
  const db = await drawn();

  tray();

  const box = await composerFor(TODAY);
  expect(richValue(box)).toBe('');
  expect(await entries(db)).toEqual([]);
});

it('Home\'s Today\'s note line opens the composer, with no web address followed and nothing made', async () => {
  const db = await localDb();
  await ownEverything(db);
  appBar();
  render(<DesktopWork db={db} today={TODAY} look={DEFAULT_LOOK} onLook={() => undefined} online={false} />);

  fireEvent.click(await screen.findByText('Today\'s note'));

  await composerFor(TODAY);
  expect(await entries(db)).toEqual([]);
});

it('stepping back through days with no note opens a composer each time and leaves no note behind', async () => {
  const db = await drawn();

  tray();
  await composerFor(TODAY);
  fireEvent.click(screen.getByTestId('notes-pane-journal-prev'));
  await composerFor(YESTERDAY);
  fireEvent.click(screen.getByTestId('notes-pane-journal-prev'));
  await composerFor(DAY_BEFORE);
  fireEvent.click(screen.getByTestId('notes-pane-journal-next'));
  await composerFor(YESTERDAY);

  await new Promise(resolve => setTimeout(resolve, 50));
  expect(await entries(db)).toEqual([]);
  expect(await db.all('select id from notes where journal_day is not null')).toEqual([]);
});

it('an arrow onto a day that has a note opens that note, not a composer', async () => {
  const db = await drawn();
  await db.run('insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (?, 901, ?, ?, ?, ?, ?)', [GALA, MY_BOARD, YESTERDAY, 'Written yesterday.', '', YESTERDAY]);

  tray();
  await composerFor(TODAY);
  fireEvent.click(screen.getByTestId('notes-pane-journal-prev'));

  await waitFor(async () => expect(richValue(await richBox('Note'))).toBe('Written yesterday.'));
  expect(screen.getByDisplayValue(YESTERDAY)).toBeTruthy();
  expect(await entries(db)).toEqual([]);
});

it('opens the oldest SYNCED note of the day, never one still waiting under its local id', async () => {
  const db = await drawn();
  const [studio] = await db.all<{ id: number }>('select id from spaces where tenant_id = ? order by id', [STUDIO]);
  await db.run('insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (?, -3, ?, ?, ?, ?, ?)', [GALA, MY_BOARD, TODAY, 'Not synced yet.', '', TODAY]);
  await db.run('insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (?, 900, ?, ?, ?, ?, ?)', [STUDIO, studio.id, TODAY, 'Synced.', '', TODAY]);

  tray();

  expect(await screen.findByTestId(`desktop-${STUDIO}-900-note-rich`)).toBeTruthy();
  expect(screen.queryByTestId(`desktop-${GALA}--3-note-rich`)).toBeNull();
});

it('opens the Notes screen, with no failure toast, when the device has no personal board yet', async () => {
  const db = await drawn();
  await db.run('update spaces set is_personal_mine = 0 where tenant_id = ?', [GALA]);

  tray();

  // The list and its "pick a note" pane: no composer, no note.
  expect(await screen.findByTestId('notes-pane-pick')).toBeTruthy();
  expect(screen.queryByTestId('notes-pane-title-input')).toBeNull();
  expect(flash).not.toHaveBeenCalled();
  expect(await entries(db)).toEqual([]);
});

it('a day note opened under its local id stays open when its create syncs, under the id the server gave it', async () => {
  appBar();
  const db = await localDb();
  await ownEverything(db);
  const element = (revision: number) => <DesktopWork db={db} today={TODAY} look={DEFAULT_LOOK} onLook={() => undefined} online={false} revision={revision} />;
  const { rerender } = render(element(0));
  await waitFor(() => expect(handlers.get('menu://journal')?.size).toBe(1));

  tray();
  const box = await composerFor(TODAY);
  typeRich(box, 'x');
  fireEvent.blur(box);
  await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
  const [made] = await entries(db);

  // The day has a note now, still waiting under its local id: a press opens THAT.
  tray();
  expect(await screen.findByTestId(`desktop-${GALA}-${-made.seq}-note-rich`)).toBeTruthy();

  const claimed = (await claim(db, { tenantId: GALA }))!;
  await act(async () => {
    await settle(db, claimed, { verdict: 'applied', results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 800 } }], minted: new Map(), replayed: false } as never);
  });
  // The pull that follows a sync.
  rerender(element(1));

  expect(await screen.findByTestId(`desktop-${GALA}-800-note-rich`)).toBeTruthy();
  expect(screen.queryByTestId('desktop-note-compose-rich')).toBeNull();
});
