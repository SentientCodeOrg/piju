// @vitest-environment jsdom
/**
 * A day note's header on the phone (plan D1): the facts come from THIS device's store, the meetings from the calendar
 * reads, the arrows open the neighbour days and a task row opens its task. The store is real, the calendars are not.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { rememberMe, rememberWorkspaces } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { journalStrings } from '@piju/ui/generated/journal';

const held = vi.hoisted(() => ({
  db: null as unknown,
  locale: 'en',
  clock: '24h' as '24h' | '12h',
  today: '2026-10-29',
  events: [] as unknown[],
  open: vi.fn(),
  asked: [] as unknown[][],
}));

vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...await import('@piju/ui') }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../state', () => ({
  useApp: () => ({ db: held.db, locale: held.locale, clockFormat: held.clock, today: held.today, serverUrl: 'https://piju.test', revision: 0 }),
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[]) => {
    const [value, setValue] = React.useState<unknown>(null);
    React.useEffect(() => { void read({ db: held.db, today: held.today }).then(setValue); }, deps);

    return value;
  },
}));
vi.mock('../useDeviceEvents', () => ({ useDeviceEvents: (...args: unknown[]) => { held.asked.push(args); return {}; } }));
vi.mock('../screens/calendarEvents', () => ({ useCalendarEvents: (_device: unknown, ...range: unknown[]) => { held.asked.push(range); return { chipsFor: () => held.events }; } }));
vi.mock('../openHref', () => ({ openHref: held.open }));

const { NoteJournalHeader } = await import('../sheets/NoteJournalHeader');
const words = journalStrings.en;
const DAY = '2026-10-28';
let db: Db;

beforeEach(async () => {
  db = await freshDb();
  held.db = db;
  held.locale = 'en';
  held.clock = '24h';
  held.events = [];
  held.asked = [];
  await rememberWorkspaces(db, [{ id: 1, name: 'Home', is_default: true }]);
  await rememberMe(db, { id: 900, name: 'Reader', initials: 'RE' });
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 5, 'Mine', 'private', 1)");
});
afterEach(() => { cleanup(); held.open.mockClear(); });

const task = (id: number, title: string, due: string) =>
  db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, assigned_to, due_date) values (1, ?, 5, ?, 'task', 'medium', 900, ?)", [id, title, due]);

it('draws the day, what it held from the store and its meetings from the calendars, and asks for that one day only', async () => {
  await task(8, 'Call the printer', DAY);
  await db.run("insert into day_priorities (day, title) values (?, 'Send the investor update')", [DAY]);
  held.events = [{ chip: { title: 'Stand-up', due: DAY, start: null, time: '09:00', minutes: 30, kind: 'ics' } }];

  render(<NoteJournalHeader day={DAY} onOpenJournal={() => {}} />);

  expect((await screen.findByTestId('note-sheet-journal-date')).textContent).toMatch(/^Wednesday,? 28 October$/);
  expect(screen.getByTestId('note-sheet-journal-priority').textContent).toContain('Send the investor update');
  expect(screen.getByTestId('note-sheet-journal-due').textContent).toContain('Call the printer');
  expect(screen.getByTestId('note-sheet-journal-day-0').textContent).toBe('09:00–09:30 Stand-up');
  // The OS calendars are read around the day, the feed for the day alone.
  expect(held.asked).toContainEqual([DAY]);
  expect(held.asked).toContainEqual([DAY, DAY]);
});

it('draws a meeting\'s times in the reader\'s clock', async () => {
  held.clock = '12h';
  held.events = [{ chip: { title: 'Stand-up', due: DAY, start: null, time: '09:00', minutes: 30, kind: 'ics' } }];

  render(<NoteJournalHeader day={DAY} onOpenJournal={() => {}} />);

  expect((await screen.findByTestId('note-sheet-journal-day-0')).textContent).toBe('9:00 AM–9:30 AM Stand-up');
});

it('says a past day with nothing in it, and a coming one, in the reader\'s words', async () => {
  const { rerender } = render(<NoteJournalHeader day={DAY} onOpenJournal={() => {}} />);
  expect((await screen.findByTestId('note-sheet-journal-empty')).textContent).toBe(words.journal_empty_past);

  rerender(<NoteJournalHeader day="2026-10-30" onOpenJournal={() => {}} />);
  await waitFor(() => expect(screen.getByTestId('note-sheet-journal-empty').textContent).toBe(words.journal_empty_future));
});

it('the arrows open the day before and the day after, and a task opens through the link opener', async () => {
  await task(8, 'Call the printer', DAY);
  const onOpenJournal = vi.fn();

  render(<NoteJournalHeader day={DAY} onOpenJournal={onOpenJournal} />);
  fireEvent.click(await screen.findByTestId('note-sheet-journal-prev'));
  fireEvent.click(screen.getByTestId('note-sheet-journal-next'));
  expect(onOpenJournal.mock.calls).toEqual([['2026-10-27'], ['2026-10-29']]);
  // The arrows are named for the reader, not drawn as bare glyphs.
  expect(screen.getByTestId('note-sheet-journal-prev').textContent).toContain(words.journal_prev_day);

  fireEvent.click(screen.getByTestId('note-sheet-journal-due-8'));
  expect(held.open).toHaveBeenCalledExactlyOnceWith('/t/8', 'https://piju.test', db);
});

it('speaks the reader\'s language', async () => {
  held.locale = 'it';
  render(<NoteJournalHeader day={DAY} onOpenJournal={() => {}} />);

  expect((await screen.findByTestId('note-sheet-journal-empty')).textContent).toBe(journalStrings.it.journal_empty_past);
  expect(screen.getByTestId('note-sheet-journal-date').textContent).toMatch(/^mercoledì,? 28 ottobre$/);
});
