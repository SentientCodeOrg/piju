import { describe, expect, it } from 'vitest';

import { identifier, triggerAt } from '../reminder';
import fixture from '../../../../tests/fixtures/task-reminder-cases.json';

/**
 * `tests/fixtures/task-reminder-cases.json` is written by PHP's TaskReminder
 * (`scripts/build-reminder-fixture.php`); TaskReminderFixtureTest.php reads it
 * too. Agreement case by case is the parity proof.
 */
describe('triggerAt agrees with TaskReminder::triggerAt()', () => {
  it.each(fixture.triggerAt.map((c) => [`${c.dueDate} ${c.dueTime} −${c.offset} @${c.allDayHour} ${c.zone}`, c] as const))('%s', (_, c) => {
    const at = triggerAt(c.dueDate, c.dueTime, c.offset, c.allDayHour, c.zone);

    expect(at === null ? null : at / 1000).toBe(c.epoch);
  });
});

describe('triggerAt with a zone Intl does not know', () => {
  it('reads the wall clock in UTC instead of throwing', () => {
    expect(triggerAt('2026-09-25', '10:00', 0, 9, 'Mars/Olympus_Mons')).toBe(Date.UTC(2026, 8, 25, 10, 0));
  });
});

describe('identifier agrees with TaskReminder::identifier()', () => {
  it.each(fixture.identifier.map((c) => [String(c.clientToken), c] as const))('%s', (_, c) => {
    expect(identifier(c.clientToken, c.id, c.epoch)).toBe(c.tag);
  });

  it('never lets a web token into the tag', () => {
    expect(identifier('550e8400-e29b-41d4-a716-446655440000', 43, 1)).toBe('piju.r.i43.1');
    expect(identifier('a'.repeat(64), 45, 1)).toBe('piju.r.i45.1');
  });
});
