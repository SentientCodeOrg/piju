import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { editNote } from '@piju/core/actions/write';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import type { Db } from '@piju/core/store/db';
import { append, claim, entries, settle } from '@piju/core/store/queue';
import type { BatchOutcome } from '@piju/core/wire/results';
import { GALA, ME } from '@piju/core/view/__tests__/world';
import { readNote } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { richBox, richValue, typeRich } from '../../rich/__tests__/richTest';
import { DEFAULT_REGION, publishRegion } from '../../region';
import { Notes } from '../Notes';
import { FlashHost } from '../../chrome/FlashHost';
import { journalMeetings } from '../journalMeetings';
import { localDb, MY_BOARD, ownEverything, TODAY } from './fixture';
import { t } from '../../../../../resources/js/lang/store.js';
import '../../../../../resources/js/lang/en.js';

/** The daily note (D1, P3): a note with a `journal_day` draws the day's header from this device's store; any other draws none. */
afterEach(() => { cleanup(); publishRegion(DEFAULT_REGION); });

async function draw(day: string | null, prepare?: (db: Db) => Promise<unknown>) {
  const db = await localDb();
  await ownEverything(db);
  await prepare?.(db);
  if (day !== null) await db.run('update notes set journal_day = ? where tenant_id = ? and id = 700', [day, GALA]);
  const scope = { tenantId: GALA, spaceId: 10 };
  const selected = (await readNote(db, GALA, 10, 700))!;
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  const prose = { people: [], wiki: new Map(), links: async () => [] };
  const onOpenJournal = vi.fn();
  const onOpenTask = vi.fn();
  render(<Notes alone db={db} data={data} folders={folders} selectedId={700} selected={selected} today={TODAY} onOpenJournal={onOpenJournal} onOpenTask={onOpenTask}
    labels={workLabels()} prose={prose as never} onCommand={vi.fn(async () => true)} onSelect={() => {}} />);
  await richBox('Note');
  return { db, onOpenJournal, onOpenTask };
}

it('draws the day\'s header offline from the local store, with its meetings (in the reader\'s 12h clock) and due tasks, and its arrows and rows are presses', async () => {
  publishRegion({ weekStart: 'monday', timeFormat: '12h' });
  const { onOpenJournal, onOpenTask } = await draw(TODAY, async db => {
    // A Google event of the day in the month cache, and a task due that day on the reader's plate.
    await db.run('insert into calendar_feed (month, body, fetched_at) values (?, ?, ?)', [TODAY.slice(0, 7), JSON.stringify({
      google: [{ id: null, event_id: 'g1', title: 'Venue walk-through', type: 'gcal', due: TODAY, start: TODAY, time: '10:00', minutes: 60, color: null, context: null }],
      subscribed: [], blocks: {}, block_repeat_labels: null,
    }), new Date().toISOString()]);
    await db.run('update tasks set assigned_to = ?, due_date = ? where tenant_id = ? and id = 3', [ME, TODAY, GALA]);
  });

  const header = await screen.findByTestId('notes-pane-journal');
  expect(screen.getByTestId('notes-pane-journal-date').textContent).toBe('Saturday 5 September');
  await waitFor(() => expect(header.textContent).toContain('10:00 AM–11:00 AM Venue walk-through'));
  expect(screen.getByTestId('notes-pane-journal-due').textContent).toContain('Due');

  fireEvent.click(screen.getByTestId('notes-pane-journal-prev'));
  expect(onOpenJournal).toHaveBeenLastCalledWith('2026-09-04');
  fireEvent.click(screen.getByTestId('notes-pane-journal-next'));
  expect(onOpenJournal).toHaveBeenLastCalledWith('2026-09-06');

  fireEvent.click(screen.getByTestId('notes-pane-journal-due-3'));
  await waitFor(() => expect(onOpenTask).toHaveBeenCalledWith({ tenantId: GALA, taskId: 3 }));
});

it('draws no header on an ordinary note', async () => {
  await draw(null);

  // The pane is up (its title is there) and the day note's header is not.
  expect(screen.getByTestId('notes-pane')).toBeTruthy();
  expect(screen.queryByTestId('notes-pane-journal')).toBeNull();
});

it('says each meeting once however many doors it came through, and a multi-day one that began earlier as all-day', () => {
  const chip = (more: Record<string, unknown>) => ({ id: null, type: 'gcal', color: null, context: null, due: '2026-09-05', start: '2026-09-05', ...more }) as never;
  const local = { eventId: 'm', title: 'standup ', start: '2026-09-05', due: '2026-09-05', time: '09:00', minutes: 15, allDay: false, color: null, location: null, notes: null, calendar: 'Work' };

  expect(journalMeetings('2026-09-05', [
    chip({ title: 'Standup', time: '09:00', minutes: 15 }),
    chip({ title: 'Conference', time: '08:00', minutes: 600, start: '2026-09-04', due: '2026-09-06' }),
    chip({ title: 'Lunch', time: '12:30', minutes: null }),
  ], [local])).toEqual([
    { title: 'Conference', start: null, end: null },
    { title: 'Standup', start: '09:00', end: '09:15' },
    { title: 'Lunch', start: '12:30', end: null },
  ]);
});

it('leaves a muted Google event out of the day, after the same dedupe', () => {
  const chip = (more: Record<string, unknown>) => ({ id: null, type: 'gcal', color: null, context: null, due: '2026-09-05', start: '2026-09-05', time: '09:00', minutes: 30, ...more }) as never;

  expect(journalMeetings('2026-09-05', [
    chip({ title: 'Standup' }),
    chip({ title: 'Muted', time: '11:00', event_hidden: true }),
    chip({ title: 'Lunch', time: '12:30', event_hidden: false }),
  ], [])).toEqual([
    { title: 'Standup', start: '09:00', end: '09:30' },
    { title: 'Lunch', start: '12:30', end: '13:00' },
  ]);
});

/** A day with no note, asked for the way `DesktopWork.openJournal` asks: the composer is this screen's own, the create the first change's. */
async function composer(use: { db?: Db; create?: (command: { tenantId: number; spaceId: number; note: { title: string; body: string; journalDay?: string } }) => Promise<{ ok: boolean; id: number | null }>; command?: (command: never) => Promise<boolean> } = {}) {
  const db = use.db ?? await localDb();
  if (!use.db) await ownEverything(db);
  const scope = { tenantId: GALA, spaceId: 10 };
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  const prose = { people: [], wiki: new Map(), links: async () => [] };
  const onCreateNoteQuiet = vi.fn(use.create ?? (async () => ({ ok: true, id: -5 })));
  const onCommand = vi.fn(use.command ?? (async () => true));
  const onJournalRequestTaken = vi.fn();
  const element = (day: string) => <Notes alone db={db} data={data} folders={folders} selectedId={undefined} selected={null} today={TODAY} onOpenJournal={vi.fn()}
    journalRequest={{ day, body: '## Plan', tenantId: GALA, spaceId: MY_BOARD }} onJournalRequestTaken={onJournalRequestTaken}
    onCreateNoteQuiet={onCreateNoteQuiet as never} labels={workLabels()} prose={prose as never} onCommand={onCommand as never} onSelect={() => {}} />;
  const view = render(element(TODAY));
  const box = await richBox('Note');
  return { box, db, onCreateNoteQuiet, onCommand, onJournalRequestTaken, openDay: (day: string) => view.rerender(element(day)) };
}

it('opens a day\'s composer on request: the title the day, the body seeded, the header drawn, the caret in the body — and makes nothing', async () => {
  const { box, onCreateNoteQuiet, onJournalRequestTaken } = await composer();

  expect(onJournalRequestTaken).toHaveBeenCalledTimes(1);
  expect((screen.getByTestId('notes-pane-title-input') as HTMLInputElement).value).toBe(TODAY);
  expect(richValue(box)).toBe('## Plan');
  await waitFor(() => expect(document.activeElement).toBe(box));
  expect((await screen.findByTestId('notes-pane-journal-date')).textContent).toBe('Saturday 5 September');
  // No shelf and no board to pick: the server files a day's note.
  expect(screen.queryByTestId('notes-pane-filing')).toBeNull();

  fireEvent.blur(box);
  fireEvent.blur(screen.getByTestId('notes-pane-title-input'));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(onCreateNoteQuiet).not.toHaveBeenCalled();
});

it('one character makes exactly one note — the day, the board it was asked for, no shelf — and the saves after update it', async () => {
  const { box, onCreateNoteQuiet, onCommand } = await composer();

  typeRich(box, 'x');
  fireEvent.blur(box);

  await waitFor(() => expect(onCreateNoteQuiet).toHaveBeenCalledTimes(1));
  const [made] = onCreateNoteQuiet.mock.calls[0] as unknown as [{ tenantId: number; spaceId: number; note: Record<string, unknown> }];
  expect(made).toMatchObject({ tenantId: GALA, spaceId: MY_BOARD, note: { title: TODAY, body: 'x', journalDay: TODAY } });
  expect(made.note).not.toHaveProperty('folderId');

  typeRich(box, 'xy');
  fireEvent.blur(box);
  await waitFor(() => expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({ type: 'note.update', tenantId: GALA, noteId: -5, edits: expect.objectContaining({ body: 'xy' }) })));
  expect(onCreateNoteQuiet).toHaveBeenCalledTimes(1);
});

const outcome = (results: unknown[]): BatchOutcome => ({ verdict: 'applied', results, minted: new Map(), replayed: false }) as never;

it('saves a composer BASED on what it last sent: a create answered existing forks the next save, and the composer follows the copy', async () => {
  const db = await localDb();
  await ownEverything(db);
  const create = async (command: { tenantId: number; spaceId: number; note: { title: string; body: string; journalDay?: string } }) => {
    const made = await append(db, { tenantId: command.tenantId, type: 'note.create', args: { space_id: command.spaceId, title: command.note.title, body: command.note.body, journal_day: command.note.journalDay } });
    return { ok: true, id: -made.seq };
  };
  const command = async (one: { type: string; tenantId: number; noteId: number; edits: { title?: string; body?: string }; from?: { body: string } }) => {
    await editNote(db, one.tenantId, one.noteId, one.edits, undefined, one.from);
    return true;
  };
  const { box, onCommand } = await composer({ db, create, command: command as never });
  render(<FlashHost />);

  typeRich(box, 'x');
  fireEvent.blur(box);
  await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['note.create']));
  typeRich(box, 'xy');
  fireEvent.blur(box);
  await waitFor(() => expect(onCommand).toHaveBeenCalledTimes(1));

  const [made, edit] = await entries(db);
  expect(edit.args).toEqual({ note_id: -made.seq, title: TODAY, body: 'xy', base: { body: 'x' } });

  // The web made the day's note first (700, already on this device): the create is answered `existing`.
  const first = (await claim(db, { tenantId: GALA }))!;
  await act(async () => { await settle(db, first, outcome([{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 700, existing: true } }])); });
  expect((await entries(db)).map(entry => entry.args.note_id)).toEqual([700]);

  // The based update meets a body that is not the one it was based on: it forks, and the composer's note is the copy.
  const second = (await claim(db, { tenantId: GALA }))!;
  await act(async () => {
    await settle(db, second, outcome([{ id: `c${second.entries[0].seq}`, type: 'note.update', status: 'ok', data: {
      note_id: 700, forked: { note_id: 900, title: `${TODAY} (Ann's version)`, folder_id: null }, theirs: { title: TODAY, body: 'Theirs.' },
    } }]));
  });

  typeRich(box, 'xyz');
  fireEvent.blur(box);
  await waitFor(() => expect(onCommand).toHaveBeenCalledTimes(2));
  // The copy keeps the name the server gave it: the composer's heading (the day) is not sent over it — and it says the note forked.
  expect(onCommand).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'note.update', noteId: 900, from: { body: 'xy' }, edits: { body: 'xyz' } }));
  expect(await screen.findByText(t('desktop_note_forked'))).toBeTruthy();

  // A heading the reader changes after the fork is theirs, and goes.
  const title = screen.getByTestId('notes-pane-title-input') as HTMLInputElement;
  title.value = 'Mine';
  fireEvent.blur(title);
  await waitFor(() => expect(onCommand).toHaveBeenLastCalledWith(expect.objectContaining({ noteId: 900, edits: expect.objectContaining({ title: 'Mine' }) })));
});

it('files a day note whose heading was cleared under the day, never as an untitled note', async () => {
  const { box, onCreateNoteQuiet, onCommand } = await composer();
  const title = screen.getByTestId('notes-pane-title-input') as HTMLInputElement;

  title.value = '';
  typeRich(box, 'x');
  fireEvent.blur(box);

  await waitFor(() => expect(onCreateNoteQuiet).toHaveBeenCalledTimes(1));
  expect(onCreateNoteQuiet).toHaveBeenCalledWith(expect.objectContaining({ note: expect.objectContaining({ title: TODAY, body: 'x' }) }));
  await waitFor(() => expect(title.value).toBe(TODAY));

  title.value = '';
  typeRich(box, 'xy');
  fireEvent.blur(box);

  await waitFor(() => expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({ type: 'note.update', edits: expect.objectContaining({ title: TODAY, body: 'xy' }) })));
});

it('a create that fails after its composer was left says nothing on the next composer', async () => {
  let fail!: () => void;
  const { box, onCreateNoteQuiet, openDay } = await composer({ create: () => new Promise(done => { fail = () => done({ ok: false, id: null }); }) });

  typeRich(box, 'x');
  fireEvent.blur(box);
  await waitFor(() => expect(onCreateNoteQuiet).toHaveBeenCalledTimes(1));

  openDay('2026-09-04');
  await screen.findByDisplayValue('2026-09-04');
  await act(async () => { fail(); });

  expect(screen.queryByRole('alert')).toBeNull();
});
