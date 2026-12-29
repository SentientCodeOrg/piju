/**
 * The daily note on the phone (plan D1): which route a day opens, and the day's meetings as the header says them.
 * The store is real; nothing here draws.
 */
import { beforeEach, expect, it } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { rememberWorkspaces } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';

import type { DeviceEvent } from '../deviceEvents';
import { journalMeetings, journalRoute } from '../journal';

const DAY = '2026-10-29';
let db: Db;

const space = (tenant: number, id: number, mine: boolean) =>
  db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (?, ?, 'S', 'private', ?)", [tenant, id, mine ? 1 : null]);
const note = (tenant: number, id: number, spaceId: number, day: string | null, pinnedAt: string | null = null) =>
  db.run("insert into notes (tenant_id, id, space_id, title, body, rank, journal_day, pinned_at) values (?, ?, ?, ?, '', '', ?, ?)", [tenant, id, spaceId, `T${id}`, day, pinnedAt]);
const template = (tenant: number, id: number, name: string, body: string) =>
  db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (?, ?, ?, 'Ignored', ?, 1)", [tenant, id, name, body]);

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Home', is_default: true }, { id: 2, name: 'Work', is_default: false }]);
});

it('opens the note a workspace holds for the day, whichever it is, with the route a note row opens with', async () => {
  await note(2, 900, 20, DAY, '2026-10-29T08:00:00Z');
  await note(2, 901, 20, '2026-10-28');

  expect(await journalRoute(db, DAY, 'en')).toEqual({
    tenantId: 2, id: 900, title: 'T900', preview: null, pinned: true, updatedAt: null, folderId: null, folderName: null, canEdit: true,
  });
});

it('opens the OLDEST note when two workspaces hold the day (the server\'s rule), even outside the default workspace, and reads a viewer\'s as read-only', async () => {
  await note(2, 3, 20, DAY);
  await note(1, 5, 10, DAY);
  expect(await journalRoute(db, DAY, 'en')).toMatchObject({ tenantId: 2, id: 3 });

  await db.run("insert into space_roles (tenant_id, space_id, role) values (2, 20, 'viewer')");
  expect(await journalRoute(db, DAY, 'en')).toMatchObject({ tenantId: 2, id: 3, canEdit: false });
});

it('a note made on this device and not yet pushed (a negative id) never wins over the server\'s own', async () => {
  await note(1, -4, 10, DAY);
  expect(await journalRoute(db, DAY, 'en')).toMatchObject({ tenantId: 1, id: -4 });

  await note(2, 3, 20, DAY);
  await note(1, 5, 10, DAY);
  expect(await journalRoute(db, DAY, 'en')).toMatchObject({ tenantId: 2, id: 3 });
});

it('a day with no note is a draft on the default workspace\'s personal board, titled for the day, id 0, nothing written', async () => {
  await space(1, 10, false);
  await space(1, 11, true);
  await space(2, 20, true);

  expect(await journalRoute(db, DAY, 'en')).toEqual({
    tenantId: 1, id: 0, title: DAY, preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null, canEdit: true,
    draft: { day: DAY, spaceId: 11, body: '' },
  });
  expect(await db.all('select seq from queue')).toEqual([]);
  expect(await db.all('select id from notes')).toEqual([]);
});

it('seeds the draft from that workspace\'s Daily template: the reader\'s word or `daily`, trimmed, any case, lowest id, no other workspace\'s', async () => {
  await space(1, 11, true);
  await template(2, 1, 'Daily', 'Work words');
  await template(1, 7, ' DAILY ', 'Later');
  await template(1, 4, 'daily', '## Plan');
  await template(1, 2, 'Weekly', 'Not it');

  expect((await journalRoute(db, DAY, 'en'))?.draft?.body).toBe('## Plan');

  // The Italian word is "Giornaliera"; the English one still works there.
  await template(1, 3, 'Giornaliera', '## Piano');
  expect((await journalRoute(db, DAY, 'it'))?.draft?.body).toBe('## Piano');
  expect((await journalRoute(db, DAY, 'en'))?.draft?.body).toBe('## Plan');
});

it('says nothing can be made when the phone holds no personal board for the default workspace', async () => {
  await space(1, 10, false);
  await space(2, 20, true);

  expect(await journalRoute(db, DAY, 'en')).toBeNull();
});

const chip = (over: Partial<DeviceEvent['chip']>): DeviceEvent => ({
  key: 'k', id: 'k', startDate: '',
  chip: { title: 'Stand-up', due: DAY, start: null, time: '09:00', minutes: 30, kind: 'ics', ...over } as DeviceEvent['chip'],
});

it('writes the meetings as the header does: timed with an end, untimed all day, an earlier start all day today', () => {
  expect(journalMeetings(DAY, [
    chip({}),
    chip({ title: 'Lunch', start: DAY, time: '12:30', minutes: null }),
    chip({ title: 'Offsite', start: '2026-10-28', due: '2026-10-30', time: '10:00', minutes: 120 }),
    chip({ title: 'Holiday', time: null, minutes: null }),
    chip({ title: 'Late', time: '23:30', minutes: 90 }),
  ])).toEqual([
    { title: 'Stand-up', start: '09:00', end: '09:30' },
    { title: 'Lunch', start: '12:30', end: null },
    { title: 'Offsite', start: null, end: null },
    { title: 'Holiday', start: null, end: null },
    // Never past 23:59.
    { title: 'Late', start: '23:30', end: '23:59' },
  ]);
});

it('lists one meeting once however many doors it arrived by (title case, spacing, time and length, untimed as 60), and none the reader hid', () => {
  expect(journalMeetings(DAY, [
    chip({ title: 'Stand-up', time: '09:00', minutes: 30, kind: 'gcal' }),
    chip({ title: '  stand-up ', time: '09:00', minutes: 30 }),
    chip({ title: 'STAND-UP', time: '09:00', minutes: 30 }),
    chip({ title: 'Team\u00a0 sync', time: '11:00', minutes: 30 }),
    chip({ title: 'team sync', time: '11:00', minutes: 30 }),
    // A different time or length is a different meeting.
    chip({ title: 'Stand-up', time: '09:30', minutes: 30 }),
    chip({ title: 'Stand-up', time: '09:00', minutes: 45 }),
    chip({ title: 'Review', time: '14:00', minutes: null }),
    chip({ title: 'review', time: '14:00', minutes: 60 }),
    chip({ title: 'Quiet', time: '16:00', minutes: 30, eventHidden: true }),
  ])).toEqual([
    { title: 'Stand-up', start: '09:00', end: '09:30' },
    { title: 'Team\u00a0 sync', start: '11:00', end: '11:30' },
    { title: 'Stand-up', start: '09:30', end: '10:00' },
    { title: 'Stand-up', start: '09:00', end: '09:45' },
    { title: 'Review', start: '14:00', end: null },
  ]);
});
