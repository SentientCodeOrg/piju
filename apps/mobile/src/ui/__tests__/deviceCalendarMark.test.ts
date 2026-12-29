/** `device_calendars`: read, written, and gone at sign-out (L6). */
import { expect, it } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { forgetEverything, writeMark } from '@piju/core/store/store';

import { DEVICE_CALENDARS_MARK, readDeviceCalendarsMark, writeDeviceCalendarsMark } from '../deviceCalendarMark';

it('reads as never asked, shown on Home, nothing picked, until written', async () => {
  const db = await freshDb();

  expect(await readDeviceCalendarsMark(db)).toEqual({ home: true, hidden: [], shown: [] });

  await writeDeviceCalendarsMark(db, { on: true, home: false, hidden: ['a'], shown: ['b'] });
  expect(await readDeviceCalendarsMark(db)).toEqual({ on: true, home: false, hidden: ['a'], shown: ['b'] });
});

it('reads junk as never set', async () => {
  const db = await freshDb();

  await writeMark(db, DEVICE_CALENDARS_MARK, 'not json');
  expect(await readDeviceCalendarsMark(db)).toEqual({ home: true, hidden: [], shown: [] });

  await writeMark(db, DEVICE_CALENDARS_MARK, JSON.stringify({ on: 'yes', hidden: [1, 'x'], shown: 'y' }));
  expect(await readDeviceCalendarsMark(db)).toEqual({ home: true, hidden: ['x'], shown: [] });
});

it('is forgotten at sign-out, which puts `on` back to unset (H2)', async () => {
  const db = await freshDb();

  await writeDeviceCalendarsMark(db, { on: false, home: true, hidden: [], shown: [] });
  await forgetEverything(db);

  expect((await readDeviceCalendarsMark(db)).on).toBeUndefined();
});
